import { and, desc, eq, gte, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import {
  agentSessions,
  changeEvents,
  changeImpacts,
  irysSyncRecords,
  knowledgeItems,
  knowledgeRelations,
  knowledgeSources,
  knowledgeVersions,
  users,
  type Databases,
  type Tx,
} from "@devmemory/db";
import {
  canTransition,
  type CreateKnowledgeInput,
  type KnowledgeStatus,
  type RelationType,
  type SearchKnowledgeInput,
  type SourceType,
  updateKnowledgeSchema,
  transitionKnowledgeSchema,
} from "@devmemory/shared";
import type { z } from "zod";
import { requireProject } from "./access.js";
import type { Actor } from "./actor.js";
import { audit } from "./audit.js";
import { sha256Hex } from "./crypto.js";
import { AppError, notFound } from "./errors.js";
import { enqueue } from "./outbox.js";
import { withTenant } from "@devmemory/db";

export type KnowledgeRow = typeof knowledgeItems.$inferSelect;

export function snapshot(k: KnowledgeRow) {
  return {
    type: k.type,
    title: k.title,
    summary: k.summary,
    content: k.content,
    status: k.status,
    confidence: k.confidence,
    module: k.module,
    file_paths: k.filePaths,
    tags: k.tags,
    pinned: k.pinned,
    stale_reason: k.staleReason,
    superseded_by_id: k.supersededById,
    verified_at: k.verifiedAt?.toISOString() ?? null,
    last_verified_commit: k.lastVerifiedCommit,
  };
}

function actorColumns(actor: Actor | null) {
  return {
    userId: actor?.userId ?? null,
    installationId: actor?.kind === "agent" ? actor.installationId! : null,
  };
}

export async function writeVersion(tx: Tx, k: KnowledgeRow, actor: Actor | null, reason: string) {
  const a = actorColumns(actor);
  await tx.insert(knowledgeVersions).values({
    organizationId: k.organizationId,
    projectId: k.projectId,
    knowledgeId: k.id,
    version: k.version,
    snapshot: snapshot(k),
    changedByUserId: a.userId,
    changedByInstallationId: a.installationId,
    changeReason: reason.slice(0, 500),
  });
}

export async function enqueueIrysSync(tx: Tx, k: KnowledgeRow) {
  await enqueue(tx, {
    organizationId: k.organizationId,
    projectId: k.projectId,
    aggregateType: "knowledge",
    aggregateId: k.id,
    eventType: "irys.sync_knowledge",
    payload: { knowledge_id: k.id, version: k.version },
    idempotencyKey: `irys:${k.id}:v${k.version}`,
  });
}

async function touchAgentSession(tx: Tx, actor: Actor, projectId: string): Promise<string | null> {
  if (actor.kind !== "agent" || !actor.agentSessionRef) return null;
  const [row] = await tx
    .insert(agentSessions)
    .values({ organizationId: actor.organizationId, projectId, installationId: actor.installationId!, externalSessionRef: actor.agentSessionRef.slice(0, 200), toolCalls: 1 })
    .onConflictDoUpdate({
      target: [agentSessions.installationId, agentSessions.projectId, agentSessions.externalSessionRef],
      set: { lastSeenAt: new Date(), toolCalls: sql`${agentSessions.toolCalls} + 1` },
    })
    .returning({ id: agentSessions.id });
  return row?.id ?? null;
}

export async function assertSameProject(tx: Tx, projectId: string, ids: string[]) {
  if (!ids.length) return;
  const found = await tx.select({ id: knowledgeItems.id }).from(knowledgeItems).where(and(eq(knowledgeItems.projectId, projectId), inArray(knowledgeItems.id, ids)));
  if (found.length !== new Set(ids).size) throw new AppError("validation", "related_ids must reference knowledge in the same project");
}

export interface CreateOptions {
  /** Defaults: agent → agent_report, user → human. */
  sourceType?: SourceType;
  /** Only system pipelines (repository scan) may create verified records directly. */
  status?: KnowledgeStatus;
  relationType?: RelationType;
  extraSources?: Array<{ sourceType: string; externalRef?: string; commitSha?: string; prNumber?: number; filePath?: string; contentHash?: string; note?: string }>;
}

/**
 * Create a knowledge record (FR-08). Agent claims always start as `reported`:
 * evidence over assertion. Canonical record, version 1, provenance, relations,
 * audit entry and Irys outbox event are committed in ONE transaction.
 */
export async function createKnowledgeInTx(dbs: Databases, tx: Tx, actor: Actor | null, projectId: string, input: CreateKnowledgeInput, opts: CreateOptions = {}) {
  if (actor) await requireProject(dbs, tx, actor, projectId, "knowledge.create");
  const project = await tx.query.projects.findFirst({ where: (p, { eq }) => eq(p.id, projectId) });
  if (!project) throw notFound("Project");

  if (input.idempotency_key) {
    const existing = await tx.query.knowledgeItems.findFirst({ where: and(eq(knowledgeItems.projectId, projectId), eq(knowledgeItems.idempotencyKey, input.idempotency_key)) });
    if (existing) return { item: existing, deduplicated: true as const };
  }
  // Exact-duplicate suppression: same type, title and content in a live record.
  const contentHash = sha256Hex(JSON.stringify([input.type, input.title.toLowerCase(), input.summary, input.content]));
  const dup = await tx.query.knowledgeItems.findFirst({
    where: and(eq(knowledgeItems.projectId, projectId), eq(knowledgeItems.type, input.type), sql`lower(${knowledgeItems.title}) = ${input.title.toLowerCase()}`, ne(knowledgeItems.status, "archived"), ne(knowledgeItems.status, "superseded")),
  });
  if (dup && sha256Hex(JSON.stringify([dup.type, dup.title.toLowerCase(), dup.summary, dup.content])) === contentHash) {
    return { item: dup, deduplicated: true as const };
  }

  await assertSameProject(tx, projectId, input.related_ids);
  const sourceType: SourceType = opts.sourceType ?? (actor?.kind === "agent" ? "agent_report" : actor ? "human" : "system");
  const status: KnowledgeStatus = actor?.kind === "agent" ? "reported" : (opts.status ?? "reported");
  const sessionId = actor ? await touchAgentSession(tx, actor, projectId) : null;
  const a = actorColumns(actor);

  const [item] = await tx
    .insert(knowledgeItems)
    .values({
      organizationId: project.organizationId,
      projectId,
      type: input.type,
      title: input.title,
      summary: input.summary,
      content: input.content,
      status,
      confidence: input.confidence ?? (sourceType === "repository_scan" ? 0.9 : 0.7),
      sourceType,
      module: input.module ?? null,
      filePaths: [...new Set(input.file_paths)],
      tags: [...new Set(input.tags)],
      pinned: input.pinned ?? false,
      createdByUserId: a.userId,
      createdByInstallationId: a.installationId,
      agentSessionId: sessionId,
      idempotencyKey: input.idempotency_key ?? null,
      verifiedAt: status === "verified" ? new Date() : null,
      verifiedBy: status === "verified" ? "system:repository_scan" : null,
      lastVerifiedCommit: status === "verified" ? (input.commit_sha ?? null) : null,
    })
    .returning();
  const k = item!;

  await tx.insert(knowledgeSources).values({
    organizationId: k.organizationId,
    projectId,
    knowledgeId: k.id,
    sourceType,
    externalRef: actor?.kind === "agent" ? `agent_installation:${actor.installationId}${actor.agentSessionRef ? `/session:${actor.agentSessionRef.slice(0, 100)}` : ""}` : actor ? `user:${actor.userId}` : "system",
    commitSha: input.commit_sha ?? null,
    note: actor?.kind === "agent" ? `Reported by ${actor.toolType} agent; awaiting repository or human verification` : null,
  });
  for (const s of opts.extraSources ?? []) {
    await tx.insert(knowledgeSources).values({ organizationId: k.organizationId, projectId, knowledgeId: k.id, ...s });
  }
  for (const toId of new Set(input.related_ids)) {
    await tx
      .insert(knowledgeRelations)
      .values({ organizationId: k.organizationId, projectId, fromId: k.id, toId, relationType: opts.relationType ?? "relates_to" })
      .onConflictDoNothing();
  }
  await writeVersion(tx, k, actor, "created");
  await enqueueIrysSync(tx, k);
  await audit(tx, actor, { action: "knowledge.create", organizationId: k.organizationId, projectId, targetType: "knowledge", targetId: k.id, metadata: { type: k.type, source_type: sourceType } });
  return { item: k, deduplicated: false as const };
}

export async function createKnowledge(dbs: Databases, actor: Actor, projectId: string, input: CreateKnowledgeInput, opts?: CreateOptions) {
  return withTenant(dbs.app, actor.organizationId, (tx) => createKnowledgeInTx(dbs, tx, actor, projectId, input, opts));
}

async function loadKnowledge(tx: Tx, projectId: string, knowledgeId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(knowledgeId)) throw notFound("Knowledge");
  const k = await tx.query.knowledgeItems.findFirst({ where: and(eq(knowledgeItems.id, knowledgeId), eq(knowledgeItems.projectId, projectId)) });
  if (!k) throw notFound("Knowledge");
  return k;
}

export async function updateKnowledge(dbs: Databases, actor: Actor, projectId: string, knowledgeId: string, input: z.infer<typeof updateKnowledgeSchema>) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "knowledge.update");
    const k = await loadKnowledge(tx, projectId, knowledgeId);
    if (k.status === "superseded" || k.status === "archived") throw new AppError("conflict", `Cannot edit ${k.status} knowledge; create a new record instead`);
    const contentChanged = input.content !== undefined || input.title !== undefined || input.summary !== undefined;
    const [u] = await tx
      .update(knowledgeItems)
      .set({
        title: input.title ?? k.title,
        summary: input.summary ?? k.summary,
        content: input.content ?? k.content,
        module: input.module === undefined ? k.module : input.module,
        filePaths: input.file_paths ?? k.filePaths,
        tags: input.tags ?? k.tags,
        pinned: input.pinned ?? k.pinned,
        // Editing a verified fact's substance means it must be re-verified.
        status: contentChanged && k.status === "verified" ? "reported" : k.status,
        verifiedAt: contentChanged && k.status === "verified" ? null : k.verifiedAt,
        version: k.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(knowledgeItems.id, k.id), eq(knowledgeItems.version, k.version)))
      .returning();
    if (!u) throw new AppError("conflict", "Knowledge was modified concurrently; reload and retry");
    await writeVersion(tx, u, actor, input.reason);
    await enqueueIrysSync(tx, u);
    await audit(tx, actor, { action: "knowledge.update", projectId, targetType: "knowledge", targetId: k.id, metadata: { version: u.version } });
    return u;
  });
}

/** Status transition inside an existing tenant transaction (used by API, MCP and the change pipeline). */
export async function transitionInTx(
  tx: Tx,
  actor: Actor | null,
  k: KnowledgeRow,
  to: KnowledgeStatus,
  reason: string,
  extra?: { supersededById?: string; commitSha?: string; verifiedBy?: string },
) {
  if (k.status === to) return k;
  if (!canTransition(k.status as KnowledgeStatus, to)) throw new AppError("conflict", `Cannot move knowledge from ${k.status} to ${to}`);
  const [u] = await tx
    .update(knowledgeItems)
    .set({
      status: to,
      version: k.version + 1,
      updatedAt: new Date(),
      staleReason: to === "stale" ? reason.slice(0, 500) : to === "verified" ? null : k.staleReason,
      verifiedAt: to === "verified" ? new Date() : k.verifiedAt,
      verifiedBy: to === "verified" ? (extra?.verifiedBy ?? (actor ? `${actor.kind}:${actor.kind === "agent" ? actor.installationId : actor.userId}` : "system")) : k.verifiedBy,
      lastVerifiedCommit: to === "verified" ? (extra?.commitSha ?? k.lastVerifiedCommit) : k.lastVerifiedCommit,
      supersededById: to === "superseded" ? (extra?.supersededById ?? null) : k.supersededById,
    })
    .where(and(eq(knowledgeItems.id, k.id), eq(knowledgeItems.version, k.version)))
    .returning();
  if (!u) throw new AppError("conflict", "Knowledge was modified concurrently; reload and retry");
  await writeVersion(tx, u, actor, `${k.status} → ${to}: ${reason}`);
  await enqueueIrysSync(tx, u);
  await audit(tx, actor, { action: `knowledge.${to === "verified" ? "verify" : "transition"}`, organizationId: k.organizationId, projectId: k.projectId, targetType: "knowledge", targetId: k.id, metadata: { from: k.status, to, reason } });
  return u;
}

const TRANSITION_PERMISSION: Record<KnowledgeStatus, "knowledge.verify" | "knowledge.update" | "knowledge.delete"> = {
  verified: "knowledge.verify",
  superseded: "knowledge.verify",
  archived: "knowledge.verify",
  disputed: "knowledge.update",
  stale: "knowledge.update",
  reported: "knowledge.verify",
};

export async function transitionKnowledge(dbs: Databases, actor: Actor, projectId: string, knowledgeId: string, input: z.infer<typeof transitionKnowledgeSchema>) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, TRANSITION_PERMISSION[input.status]);
    const k = await loadKnowledge(tx, projectId, knowledgeId);
    if (input.status === "superseded") {
      if (!input.superseded_by_id) throw new AppError("validation", "superseded_by_id is required");
      await assertSameProject(tx, projectId, [input.superseded_by_id]);
      await tx
        .insert(knowledgeRelations)
        .values({ organizationId: k.organizationId, projectId, fromId: input.superseded_by_id, toId: k.id, relationType: "supersedes" })
        .onConflictDoNothing();
    }
    if (input.status === "verified" && actor.kind === "user") {
      await tx.insert(knowledgeSources).values({ organizationId: k.organizationId, projectId, knowledgeId: k.id, sourceType: "human", externalRef: `user:${actor.userId}`, note: `Verified: ${input.reason}`.slice(0, 500) });
    }
    return transitionInTx(tx, actor, k, input.status, input.reason, { supersededById: input.superseded_by_id });
  });
}

/** FR-11/§11.4: preserve both records, link them, mark both disputed. */
export async function reportConflict(dbs: Databases, actor: Actor, projectId: string, input: { knowledge_ids: string[]; explanation: string; evidence?: string }) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "knowledge.update");
    const ids = [...new Set(input.knowledge_ids)];
    if (ids.length < 1 || ids.length > 5) throw new AppError("validation", "Provide 1–5 knowledge ids");
    await assertSameProject(tx, projectId, ids);
    const rows = await tx.query.knowledgeItems.findMany({ where: inArray(knowledgeItems.id, ids) });
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        await tx.insert(knowledgeRelations).values({ organizationId: rows[i]!.organizationId, projectId, fromId: rows[i]!.id, toId: rows[j]!.id, relationType: "contradicts" }).onConflictDoNothing();
      }
    }
    const updated = [];
    for (const k of rows) {
      await tx.insert(knowledgeSources).values({ organizationId: k.organizationId, projectId, knowledgeId: k.id, sourceType: actor.kind === "agent" ? "agent_report" : "human", externalRef: actor.kind === "agent" ? `agent_installation:${actor.installationId}` : `user:${actor.userId}`, note: `Conflict reported: ${input.explanation}`.slice(0, 500) });
      updated.push(canTransition(k.status as KnowledgeStatus, "disputed") ? await transitionInTx(tx, actor, k, "disputed", input.explanation) : k);
    }
    await audit(tx, actor, { action: "knowledge.conflict_reported", projectId, targetType: "knowledge", targetId: ids.join(","), metadata: { explanation: input.explanation } });
    return updated;
  });
}

export async function addRelation(dbs: Databases, actor: Actor, projectId: string, fromId: string, toId: string, relationType: RelationType) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "knowledge.update");
    if (fromId === toId) throw new AppError("validation", "A record cannot relate to itself");
    await assertSameProject(tx, projectId, [fromId, toId]);
    const p = await tx.query.projects.findFirst({ where: (t, { eq }) => eq(t.id, projectId) });
    await tx.insert(knowledgeRelations).values({ organizationId: p!.organizationId, projectId, fromId, toId, relationType }).onConflictDoNothing();
    await audit(tx, actor, { action: "knowledge.relate", projectId, targetType: "knowledge", targetId: fromId, metadata: { to: toId, relationType } });
  });
}

export async function getKnowledgeDetail(dbs: Databases, actor: Actor, projectId: string, knowledgeId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const access = await requireProject(dbs, tx, actor, projectId, "knowledge.read");
    const k = await loadKnowledge(tx, projectId, knowledgeId);
    const [sources, versions, outgoing, incoming, impacts, sync] = await Promise.all([
      tx.query.knowledgeSources.findMany({ where: eq(knowledgeSources.knowledgeId, k.id), orderBy: (s, { desc }) => desc(s.createdAt) }),
      tx.query.knowledgeVersions.findMany({ where: eq(knowledgeVersions.knowledgeId, k.id), orderBy: (v, { desc }) => desc(v.version) }),
      tx
        .select({ id: knowledgeItems.id, title: knowledgeItems.title, type: knowledgeItems.type, status: knowledgeItems.status, relationType: knowledgeRelations.relationType })
        .from(knowledgeRelations)
        .innerJoin(knowledgeItems, eq(knowledgeItems.id, knowledgeRelations.toId))
        .where(eq(knowledgeRelations.fromId, k.id)),
      tx
        .select({ id: knowledgeItems.id, title: knowledgeItems.title, type: knowledgeItems.type, status: knowledgeItems.status, relationType: knowledgeRelations.relationType })
        .from(knowledgeRelations)
        .innerJoin(knowledgeItems, eq(knowledgeItems.id, knowledgeRelations.fromId))
        .where(eq(knowledgeRelations.toId, k.id)),
      tx
        .select({ impact: changeImpacts, event: { id: changeEvents.id, title: changeEvents.title, commitSha: changeEvents.commitSha, prNumber: changeEvents.prNumber, occurredAt: changeEvents.occurredAt, url: changeEvents.url } })
        .from(changeImpacts)
        .innerJoin(changeEvents, eq(changeEvents.id, changeImpacts.changeEventId))
        .where(eq(changeImpacts.knowledgeId, k.id))
        .orderBy(desc(changeImpacts.createdAt)),
      tx.query.irysSyncRecords.findMany({ where: eq(irysSyncRecords.knowledgeId, k.id), orderBy: (s, { desc }) => desc(s.knowledgeVersion), limit: 1 }),
    ]);
    const author = k.createdByUserId ? await tx.query.users.findFirst({ where: eq(users.id, k.createdByUserId), columns: { id: true, displayName: true, email: true } }) : null;
    if (access.project.restricted) {
      await audit(tx, actor, { action: "knowledge.read", projectId, targetType: "knowledge", targetId: k.id });
    }
    return {
      item: k,
      author,
      sources,
      versions,
      relations: { outgoing, incoming },
      impacts,
      irys: { latestSynced: sync[0] ?? null, inSync: !!sync[0] && sync[0].knowledgeVersion === k.version },
      permissions: [...access.permissions],
    };
  });
}

/** Turn free text into an OR prefix tsquery: robust for long task descriptions. */
export const QUERY_STOPWORDS = new Set(["the", "and", "for", "with", "that", "this", "from", "into", "what", "when", "where", "how", "are", "was", "will", "should", "need", "needs", "have", "has", "use", "using", "make", "add", "implement", "task", "work", "about", "our", "your", "its", "can", "not",
  // Instruction verbs say what to do, not what the task is about. Left in, one incidental match
  // ("writes the explanation") made them the rarest, heaviest term and pushed out on-topic records.
  "write", "writing", "create", "build", "fix", "update", "change", "show", "help", "want", "please", "let", "also", "then", "just"]);

/** The search terms of free text: lower-case words of 3–40 characters, stopwords removed, de-duplicated. */
export function queryTerms(text: string, maxTerms = 24): string[] {
  return [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && t.length <= 40 && !QUERY_STOPWORDS.has(t)))].slice(0, maxTerms);
}

export function buildOrTsQuery(text: string, maxTerms = 24): string | null {
  const terms = queryTerms(text, maxTerms);
  if (!terms.length) return null;
  return terms.map((t) => `${t}:*`).join(" | ");
}

export const STATUS_WEIGHT: Record<string, number> = { verified: 1.0, reported: 0.75, disputed: 0.5, stale: 0.4, superseded: 0.1, archived: 0.05 };

export async function searchKnowledgeInTx(tx: Tx, projectId: string, input: SearchKnowledgeInput) {
  const conds: SQL[] = [eq(knowledgeItems.projectId, projectId)];
  if (input.type) conds.push(eq(knowledgeItems.type, input.type));
  if (input.status) conds.push(eq(knowledgeItems.status, input.status));
  else conds.push(sql`${knowledgeItems.status} not in ('archived', 'superseded')`);
  if (input.source_type) conds.push(eq(knowledgeItems.sourceType, input.source_type));
  if (input.module) conds.push(or(eq(knowledgeItems.module, input.module), sql`${input.module} = any(${knowledgeItems.tags})`)!);
  if (input.since) conds.push(gte(knowledgeItems.updatedAt, new Date(input.since)));
  const tsq = input.q ? buildOrTsQuery(input.q) : null;
  const rank = tsq ? sql<number>`ts_rank_cd(${knowledgeItems.search}, to_tsquery('english', ${tsq}))` : sql<number>`0`;
  if (tsq) conds.push(or(sql`${knowledgeItems.search} @@ to_tsquery('english', ${tsq})`, sql`exists (select 1 from unnest(${knowledgeItems.filePaths}) fp where fp ilike ${"%" + input.q!.slice(0, 100).replace(/[%_]/g, "") + "%"})`)!);
  const rows = await tx
    .select({ item: knowledgeItems, rank })
    .from(knowledgeItems)
    .where(and(...conds))
    .orderBy(tsq ? desc(rank) : desc(knowledgeItems.updatedAt), desc(knowledgeItems.updatedAt))
    .limit(input.limit)
    .offset(input.offset);
  const [{ total } = { total: 0 }] = await tx.select({ total: sql<number>`count(*)::int` }).from(knowledgeItems).where(and(...conds));
  return { total, results: rows.map((r) => ({ ...r.item, rank: Number(r.rank) })) };
}

export async function searchKnowledge(dbs: Databases, actor: Actor, projectId: string, input: SearchKnowledgeInput) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "knowledge.read");
    return searchKnowledgeInTx(tx, projectId, input);
  });
}
