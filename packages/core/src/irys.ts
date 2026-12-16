import { and, desc, eq, sql } from "drizzle-orm";
import { irysSyncRecords, irysWorkspaces, knowledgeItems, knowledgeRelations, outboxEvents, projects, withTenant, type Databases } from "@devmemory/db";
import type { BlackboardEntryType, IrysAdapter, IrysEntryInput } from "@devmemory/irys-adapter";
import { requireProject } from "./access.js";
import type { Actor } from "./actor.js";
import { audit } from "./audit.js";
import { notifyOrgAdmins } from "./notifications.js";
import { enqueue, requeueJobs } from "./outbox.js";
import type { KnowledgeRow } from "./knowledge.js";

const ENTRY_TYPE: Record<string, BlackboardEntryType> = {
  decision: "strategy",
  convention: "strategy",
  risk: "analysis",
  bug: "analysis",
  question: "gap",
  task: "gap",
};

const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bdm_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /((?:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*)["']?[^\s"',}]{6,}/gi,
];

/** Never place secrets in Irys (PRD §12.3). */
export function redactSecrets(text: string): string {
  let out = text;
  for (const re of SECRET_PATTERNS) out = out.replace(re, (_m, p1) => (typeof p1 === "string" ? `${p1}[REDACTED]` : "[REDACTED]"));
  return out;
}

/** Map a canonical record to a redacted Blackboard entry. Source code is never copied. */
export function toBlackboardEntry(k: KnowledgeRow, previousRef: string | null, contradicts: string[] = []): IrysEntryInput {
  const content = JSON.stringify(k.content);
  const body = [
    `[${k.type}] [${k.status}] ${k.title}`,
    k.summary,
    content !== "{}" ? `content: ${content.length > 1_200 ? content.slice(0, 1_200) + "…" : content}` : "",
    k.filePaths.length ? `files: ${k.filePaths.slice(0, 10).join(", ")}` : "",
    k.staleReason ? `stale: ${k.staleReason}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    idempotencyKey: `dm:${k.id}:v${k.version}`,
    type: ENTRY_TYPE[k.type] ?? "observation",
    label: k.title.slice(0, 60),
    content: redactSecrets(body),
    source: {
      document: `devmemory:knowledge/${k.id}`,
      section: `v${k.version}`,
      evidence: `${k.sourceType}${k.lastVerifiedCommit ? ` @ ${k.lastVerifiedCommit.slice(0, 12)}` : ""}`,
    },
    confidence: k.status === "stale" || k.status === "disputed" ? Math.min(k.confidence, 0.4) : k.confidence,
    tags: [`dm-type:${k.type}`, `dm-status:${k.status}`, `dm-source:${k.sourceType}`, ...(k.module ? [`dm-module:${k.module}`] : [])],
    supersedes: previousRef ? [previousRef] : [],
    contradicts,
  };
}

/**
 * Outbox handler for irys.sync_knowledge. Idempotent: re-running for an
 * already-synchronised version is a no-op; Blackboard writes carry a marker
 * so a crash between the remote write and our commit cannot duplicate entries.
 */
export async function syncKnowledgeToIrys(dbs: Databases, adapter: IrysAdapter, organizationId: string, knowledgeId: string) {
  return withTenant(dbs.app, organizationId, async (tx) => {
    const k = await tx.query.knowledgeItems.findFirst({ where: eq(knowledgeItems.id, knowledgeId) });
    if (!k) return { skipped: "knowledge deleted" };
    const done = await tx.query.irysSyncRecords.findFirst({ where: and(eq(irysSyncRecords.knowledgeId, k.id), eq(irysSyncRecords.knowledgeVersion, k.version)) });
    if (done) return { skipped: "already synchronised", reference: done.entryRef };

    // Workspace mapping is created server-side only; clients can never choose it.
    await tx.insert(irysWorkspaces).values({ projectId: k.projectId, organizationId, adapter: adapter.name }).onConflictDoNothing();
    const [ws] = await tx.execute(sql`select * from irys_workspaces where project_id = ${k.projectId} for update`) as unknown as Array<{ workspace_ref: string | null }>;
    let workspaceRef = ws?.workspace_ref ?? null;
    if (!workspaceRef) {
      const project = (await tx.query.projects.findFirst({ where: eq(projects.id, k.projectId) }))!;
      workspaceRef = (await adapter.createProjectWorkspace({ organizationId, projectId: k.projectId, projectName: project.name })).workspaceRef;
      await tx.update(irysWorkspaces).set({ workspaceRef, adapter: adapter.name }).where(eq(irysWorkspaces.projectId, k.projectId));
      await audit(tx, null, { action: "irys.workspace_created", organizationId, projectId: k.projectId, targetType: "irys_workspace", targetId: workspaceRef });
    }

    const prev = await tx.query.irysSyncRecords.findFirst({ where: eq(irysSyncRecords.knowledgeId, k.id), orderBy: desc(irysSyncRecords.knowledgeVersion) });
    let contradicts: string[] = [];
    if (k.status === "disputed") {
      const rel = await tx
        .select({ ref: irysSyncRecords.entryRef })
        .from(knowledgeRelations)
        .innerJoin(irysSyncRecords, eq(irysSyncRecords.knowledgeId, knowledgeRelations.toId))
        .where(and(eq(knowledgeRelations.fromId, k.id), eq(knowledgeRelations.relationType, "contradicts")));
      contradicts = rel.map((r) => r.ref).filter((r): r is string => !!r).slice(0, 5);
    }
    const entry = toBlackboardEntry(k, prev?.workspaceRef === workspaceRef ? (prev?.entryRef ?? null) : null, contradicts);
    const res = await adapter.addEntry({ workspaceRef, entry, workerId: `devmemory:${k.sourceType}` });

    await tx.insert(irysSyncRecords).values({ organizationId, projectId: k.projectId, knowledgeId: k.id, knowledgeVersion: k.version, workspaceRef, entryRef: res.reference, stateVersion: res.stateVersion }).onConflictDoNothing();
    let summary: unknown = undefined;
    try {
      const state = await adapter.getState({ workspaceRef, maxEntries: 15 });
      summary = { ...state, entries: state.entries.slice(-15), captured_at: new Date().toISOString() };
    } catch {
      /* summary is informational only */
    }
    await tx
      .update(irysWorkspaces)
      .set({ syncStatus: "synced", lastSyncedAt: new Date(), lastError: null, stateVersion: res.stateVersion, ...(summary ? { stateSummary: summary } : {}) })
      .where(eq(irysWorkspaces.projectId, k.projectId));
    return { reference: res.reference, deduplicated: res.deduplicated, workspaceRef };
  });
}

/** Record a sync failure without touching canonical knowledge (PRD §12.4). */
export async function recordIrysFailure(dbs: Databases, organizationId: string, projectId: string, adapterName: string, message: string, dead: boolean) {
  await withTenant(dbs.app, organizationId, async (tx) => {
    await tx.insert(irysWorkspaces).values({ projectId, organizationId, adapter: adapterName }).onConflictDoNothing();
    const ws = await tx.query.irysWorkspaces.findFirst({ where: eq(irysWorkspaces.projectId, projectId) });
    await tx.update(irysWorkspaces).set({ syncStatus: "error", lastError: message.slice(0, 500) }).where(eq(irysWorkspaces.projectId, projectId));
    if (ws?.syncStatus !== "error" || dead) {
      await notifyOrgAdmins(tx, organizationId, { kind: "irys.sync_failed", title: dead ? "Irys sync gave up after repeated failures" : "Irys sync failing — retrying", body: message.slice(0, 300), projectId, link: `/projects/${projectId}/irys` });
      await audit(tx, null, { action: "irys.sync_failed", organizationId, projectId, outcome: "failure", metadata: { message: message.slice(0, 300), dead } });
    }
  });
}

export async function getIrysStatus(dbs: Databases, actor: Actor, projectId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "project.read");
    const ws = await tx.query.irysWorkspaces.findFirst({ where: eq(irysWorkspaces.projectId, projectId) });
    const [counts] = await tx.execute(sql`
      select
        (select count(*)::int from knowledge_items k where k.project_id = ${projectId}) as knowledge_total,
        (select count(*)::int from knowledge_items k where k.project_id = ${projectId}
           and exists (select 1 from irys_sync_records s where s.knowledge_id = k.id and s.knowledge_version = k.version)) as in_sync,
        (select count(*)::int from irys_sync_records s where s.project_id = ${projectId}) as entries_written`) as unknown as Array<Record<string, number>>;
    const jobs = await tx
      .select({ status: outboxEvents.status, n: sql<number>`count(*)::int` })
      .from(outboxEvents)
      .where(and(eq(outboxEvents.projectId, projectId), sql`${outboxEvents.eventType} like 'irys.%'`, sql`${outboxEvents.status} <> 'done'`))
      .groupBy(outboxEvents.status);
    const recentErrors = await tx
      .select({ id: outboxEvents.id, attempts: outboxEvents.attempts, lastError: outboxEvents.lastError, status: outboxEvents.status, nextAttemptAt: outboxEvents.nextAttemptAt })
      .from(outboxEvents)
      .where(and(eq(outboxEvents.projectId, projectId), sql`${outboxEvents.eventType} like 'irys.%'`, sql`${outboxEvents.lastError} is not null`, sql`${outboxEvents.status} <> 'done'`))
      .orderBy(desc(outboxEvents.createdAt))
      .limit(10);
    return {
      workspace: ws ?? null,
      knowledgeTotal: counts?.knowledge_total ?? 0,
      inSync: counts?.in_sync ?? 0,
      entriesWritten: counts?.entries_written ?? 0,
      jobs: Object.fromEntries(jobs.map((j) => [j.status, j.n])),
      recentErrors,
    };
  });
}

/** Manual reconciliation: requeue failed jobs and enqueue any record whose current version is unsynchronised. */
export async function reconcileIrys(dbs: Databases, actor: Actor, projectId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const { project } = await requireProject(dbs, tx, actor, projectId, "project.update");
    const requeued = await requeueJobs(tx, projectId, "irys.sync_knowledge");
    const missing = (await tx.execute(sql`
      select k.id, k.version from knowledge_items k
      where k.project_id = ${projectId}
        and not exists (select 1 from irys_sync_records s where s.knowledge_id = k.id and s.knowledge_version = k.version)
        and not exists (select 1 from outbox_events o where o.aggregate_id = k.id::text and o.event_type = 'irys.sync_knowledge' and o.status in ('pending', 'processing', 'failed'))`)) as unknown as Array<{ id: string; version: number }>;
    for (const m of missing) {
      await enqueue(tx, { organizationId: project.organizationId, projectId, aggregateType: "knowledge", aggregateId: m.id, eventType: "irys.sync_knowledge", payload: { knowledge_id: m.id, version: m.version }, idempotencyKey: `irys:${m.id}:v${m.version}:reconcile:${Date.now()}` });
    }
    await audit(tx, actor, { action: "irys.reconcile", projectId, targetType: "project", targetId: projectId, metadata: { requeued, enqueued: missing.length } });
    return { requeued, enqueued: missing.length };
  });
}
