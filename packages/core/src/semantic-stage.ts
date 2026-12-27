/**
 * Second stage of change analysis: a language model reads the diff and the records
 * that could be affected, and adds what the deterministic stage cannot see (a method
 * changed from PATCH to PUT, a status code changed, a vendor was swapped).
 *
 * It runs as its own outbox job after `processChangeEvent` has committed, so a slow
 * or failing model never holds a database transaction open or blocks the
 * deterministic result, and it is retried on its own.
 *
 * PRD §14.1: no LLM is the source of truth. In the default "advisory" mode the model
 * can only ask for a human review. It never marks a record stale and never clears a
 * flag the deterministic stage raised; when it disagrees with one, that is recorded as
 * a note on the record for the reviewer. The opt-in "assertive" mode also lets a
 * confident "invalidated" verdict mark a code claim stale; a reviewer can still
 * restore it with "no impact".
 */
import { and, eq, inArray, notInArray, or, sql } from "drizzle-orm";
import { changeEvents, changeImpacts, knowledgeItems, knowledgeRelations, knowledgeSources, repositories, withTenant, type Databases } from "@devmemory/db";
import { classifyFile } from "./analysis.js";
import { INTENT_TYPES, knowledgeText, loadChangedFiles, scopeTokens } from "./changes.js";
import { notFound } from "./errors.js";
import { buildOrTsQuery, transitionInTx, type KnowledgeRow } from "./knowledge.js";
import type { ProviderResolver } from "./providers.js";
import { semanticReview, type ReviewRecord, type TextCompleter } from "./semantic-review.js";
import { pgArray } from "./sql.js";

export type SemanticMode = "advisory" | "assertive";

export interface SemanticStageOptions {
  mode?: SemanticMode;
  /** Most records sent to the model for one change. */
  maxRecords?: number;
  /** Minimum model confidence for a verdict to act on. */
  minConfidence?: number;
  /** Minimum confidence for "assertive" mode to mark a record stale. */
  staleConfidence?: number;
}

export interface SemanticStageResult {
  provider: string;
  skipped?: string;
  records_reviewed: number;
  added_reviews: number;
  marked_stale: number;
  disagreements: number;
  /** Git-raised flags the model agreed with. */
  confirmations: number;
  cost_usd: number | null;
  ms: number;
}

/**
 * Pick the records a model should judge: those citing a changed file, those the
 * deterministic stage already flagged, those whose text names a changed file's domain
 * words, and records linked to any of them. Records are ranked in that order and capped.
 */
async function candidates(tx: Parameters<Parameters<typeof withTenant>[2]>[0], projectId: string, changeEventId: string, changedPaths: string[], identifiers: string[], max: number) {
  const out = new Map<string, KnowledgeRow>();
  const add = (rows: KnowledgeRow[]) => {
    for (const r of rows) if (out.size < max && !out.has(r.id)) out.set(r.id, r);
  };
  const live = and(eq(knowledgeItems.projectId, projectId), notInArray(knowledgeItems.status, ["archived", "superseded"]));
  const dirs = [...new Set(changedPaths.map((p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "")).filter(Boolean))];
  if (changedPaths.length) {
    add(
      await tx
        .select()
        .from(knowledgeItems)
        .where(and(live, sql`(${knowledgeItems.filePaths} && ${pgArray(changedPaths)} or ${knowledgeItems.filePaths} && ${pgArray(dirs)} or exists (select 1 from unnest(${knowledgeItems.filePaths}) fp where right(fp, 1) = '/' and exists (select 1 from unnest(${pgArray(changedPaths)}) cp where cp like fp || '%')))`))
        .limit(max),
    );
  }
  const flagged = await tx.select({ id: changeImpacts.knowledgeId }).from(changeImpacts).where(eq(changeImpacts.changeEventId, changeEventId));
  if (flagged.length) add(await tx.select().from(knowledgeItems).where(and(live, inArray(knowledgeItems.id, flagged.map((f) => f.id)))));
  const words = [...new Set([...changedPaths.filter((p) => !["docs", "test"].includes(classifyFile(p))).flatMap(scopeTokens), ...identifiers.filter((i) => i.length >= 4)])].slice(0, 30);
  const tsq = buildOrTsQuery(words.map((w) => w.replace(/[^A-Za-z0-9]+/g, " ")).join(" "));
  if (tsq && out.size < max) add(await tx.select().from(knowledgeItems).where(and(live, sql`${knowledgeItems.search} @@ to_tsquery('english', ${tsq})`)).limit(max));
  if (out.size && out.size < max) {
    const ids = [...out.keys()];
    const rel = await tx
      .select({ fromId: knowledgeRelations.fromId, toId: knowledgeRelations.toId })
      .from(knowledgeRelations)
      .where(and(eq(knowledgeRelations.projectId, projectId), or(inArray(knowledgeRelations.fromId, ids), inArray(knowledgeRelations.toId, ids)), sql`${knowledgeRelations.relationType} <> 'supersedes'`));
    const more = [...new Set(rel.flatMap((r) => [r.fromId, r.toId]))].filter((id) => !out.has(id));
    if (more.length) add(await tx.select().from(knowledgeItems).where(and(live, inArray(knowledgeItems.id, more))));
  }
  return [...out.values()];
}

export async function processSemanticReview(
  dbs: Databases,
  providers: ProviderResolver,
  completer: TextCompleter,
  organizationId: string,
  changeEventId: string,
  opts: SemanticStageOptions = {},
): Promise<SemanticStageResult> {
  const mode = opts.mode ?? "advisory";
  const minConfidence = opts.minConfidence ?? 0.5;
  const staleConfidence = opts.staleConfidence ?? 0.8;
  const empty = (skipped: string): SemanticStageResult => ({ provider: completer.name, skipped, records_reviewed: 0, added_reviews: 0, marked_stale: 0, disagreements: 0, confirmations: 0, cost_usd: null, ms: 0 });

  // Read phase: no transaction is held while the model runs.
  const prep = await withTenant(dbs.app, organizationId, async (tx) => {
    const ev = await tx.query.changeEvents.findFirst({ where: eq(changeEvents.id, changeEventId) });
    if (!ev) throw notFound("Change event");
    const repo = (await tx.query.repositories.findFirst({ where: eq(repositories.id, ev.repositoryId) }))!;
    return { ev, repo };
  });
  const { ev, repo } = prep;
  const analysis = (ev.analysis ?? {}) as Record<string, any>;
  // Record why the model did not run, so the change page can say so.
  const skip = async (reason: string): Promise<SemanticStageResult> => {
    await withTenant(dbs.app, organizationId, (tx) =>
      tx.update(changeEvents).set({ analysis: sql`coalesce(${changeEvents.analysis}, '{}'::jsonb) || jsonb_build_object('semantic_review', ${JSON.stringify({ provider: completer.name, mode, skipped: reason })}::jsonb)` }).where(eq(changeEvents.id, ev.id)),
    );
    return empty(reason);
  };
  if (analysis.authoritative === false) return skip("not a default-branch change");
  let provider: ReturnType<ProviderResolver> = null;
  try {
    provider = providers(repo);
  } catch {
    provider = null;
  }
  const { files } = await loadChangedFiles(ev, repo, provider);
  const withPatch = files.filter((f) => f.patch || f.status === "removed" || f.status === "renamed");
  if (!withPatch.length) return skip("no diff available");
  // Comment-, docs- and test-only changes cannot change what a record says.
  if (withPatch.every((f) => ["docs", "test"].includes(classifyFile(f.path)))) return skip("docs or tests only");

  const changedPaths = [...new Set(files.flatMap((f) => (f.previousPath ? [f.path, f.previousPath] : [f.path])))];
  const identifiers = [...(analysis.removed_identifiers ?? []), ...(analysis.removed_routes ?? []), ...(analysis.added_identifiers ?? [])].map(String);
  const records = await withTenant(dbs.app, organizationId, (tx) => candidates(tx, ev.projectId, ev.id, changedPaths, identifiers, opts.maxRecords ?? 40));
  if (!records.length) return skip("no candidate records");

  const reviewRecords: ReviewRecord[] = records.map((k) => ({ id: k.id, type: k.type, title: k.title, summary: k.summary ?? undefined, content: k.content, filePaths: k.filePaths }));
  const review = await semanticReview(completer, files, reviewRecords);

  // Write phase.
  const shortSha = ev.commitSha?.slice(0, 7) ?? `PR #${ev.prNumber}`;
  const result: SemanticStageResult = { provider: review.provider, records_reviewed: records.length, added_reviews: 0, marked_stale: 0, disagreements: 0, confirmations: 0, cost_usd: review.costUsd, ms: review.ms };
  await withTenant(dbs.app, organizationId, async (tx) => {
    const existing = await tx.select().from(changeImpacts).where(eq(changeImpacts.changeEventId, ev.id));
    const byRecord = new Map<string, typeof existing>();
    for (const i of existing) byRecord.set(i.knowledgeId, [...(byRecord.get(i.knowledgeId) ?? []), i]);
    const current = new Map((await tx.select().from(knowledgeItems).where(inArray(knowledgeItems.id, records.map((r) => r.id)))).map((k) => [k.id, k]));
    const evidence = { commit_sha: ev.commitSha, pr_number: ev.prNumber, url: ev.url, branch: ev.branch, reviewer: review.provider };

    for (const j of review.judgements) {
      const k = current.get(j.id);
      if (!k || j.missing) continue;
      const prior = (byRecord.get(k.id) ?? []).filter((i) => i.kind !== "verification" && i.kind !== "semantic");
      const flagged = prior.length > 0;
      const reason = `Semantic review of ${shortSha}: ${j.reason}`.slice(0, 500);
      // Put the model's view next to each flag git already raised, so a reviewer sees both opinions.
      if (flagged && j.confidence >= minConfidence) {
        const ai = { model: review.provider, verdict: j.verdict, confidence: Math.round(j.confidence * 100) / 100, reason: j.reason.slice(0, 400) };
        await tx
          .update(changeImpacts)
          .set({ evidence: sql`coalesce(${changeImpacts.evidence}, '{}'::jsonb) || jsonb_build_object('ai', ${JSON.stringify(ai)}::jsonb)` })
          .where(inArray(changeImpacts.id, prior.map((i) => i.id)));
        if (j.verdict !== "unaffected") result.confirmations++;
      }

      if (j.verdict === "unaffected") {
        if (flagged && j.confidence >= staleConfidence) {
          // Never clear a deterministic flag; leave the reviewer a second opinion.
          await tx.insert(knowledgeSources).values({ organizationId, projectId: ev.projectId, knowledgeId: k.id, sourceType: "repository_evidence", externalRef: ev.url ?? `${repo.fullName}@${ev.commitSha}`, commitSha: ev.commitSha, prNumber: ev.prNumber, note: `Second opinion (${review.provider}): probably unaffected by ${shortSha}. ${j.reason}`.slice(0, 500) });
          result.disagreements++;
        }
        continue;
      }
      if (j.confidence < minConfidence) continue;

      const canMarkStale = mode === "assertive" && j.verdict === "invalidated" && j.confidence >= staleConfidence && !INTENT_TYPES.has(k.type) && ["reported", "verified", "disputed"].includes(k.status);
      if (canMarkStale) {
        await tx
          .insert(changeImpacts)
          .values({ organizationId, projectId: ev.projectId, changeEventId: ev.id, knowledgeId: k.id, impactStatus: "possible_impact", kind: "semantic", reason, confidence: Math.round(j.confidence * 0.9 * 100) / 100, evidence })
          .onConflictDoNothing();
        await transitionInTx(tx, null, k, "stale", reason);
        result.marked_stale++;
      } else if (!flagged) {
        // Only add what the deterministic stage missed; a record it already flagged needs no second ticket.
        await tx
          .insert(changeImpacts)
          .values({ organizationId, projectId: ev.projectId, changeEventId: ev.id, knowledgeId: k.id, impactStatus: "needs_review", kind: "semantic", reason: j.verdict === "invalidated" ? `${reason} (the model believes this is no longer true)` : reason, confidence: Math.round(j.confidence * 0.8 * 100) / 100, evidence })
          .onConflictDoNothing();
        result.added_reviews++;
      }
    }
    const merged = { ...analysis, semantic_review: { provider: result.provider, mode, records_reviewed: result.records_reviewed, added_reviews: result.added_reviews, marked_stale: result.marked_stale, disagreements: result.disagreements, confirmations: result.confirmations, cost_usd: result.cost_usd, ms: result.ms } };
    await tx.update(changeEvents).set({ analysis: merged }).where(eq(changeEvents.id, ev.id));
  });
  return result;
}
