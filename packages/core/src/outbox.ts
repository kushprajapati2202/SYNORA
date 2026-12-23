import { and, eq, sql } from "drizzle-orm";
import { outboxEvents, type Db, type Executor } from "@devmemory/db";

export type OutboxEventType =
  | "irys.sync_knowledge"
  | "irys.ensure_workspace"
  | "repo.process_event"
  | "repo.scan_repository"
  /** Optional second stage of change analysis by a language model (see semantic-stage.ts). */
  | "repo.semantic_review"
  /** Legacy names (pre-GitLab); still drained so queued jobs are not stranded. */
  | "github.process_event"
  | "github.scan_repository";

export interface OutboxInput {
  organizationId: string | null;
  projectId: string | null;
  aggregateType: string;
  aggregateId: string;
  eventType: OutboxEventType;
  /** Minimal payload: identifiers only, never secrets or source content (PRD §17). */
  payload: Record<string, unknown>;
  idempotencyKey: string;
}

/** Must be called inside the same transaction as the canonical write (PRD §11.3). */
export async function enqueue(exec: Executor, e: OutboxInput): Promise<void> {
  await exec.insert(outboxEvents).values(e).onConflictDoNothing({ target: outboxEvents.idempotencyKey });
}

export type OutboxRow = typeof outboxEvents.$inferSelect;

/** Claim due jobs. Uses the system connection; handlers then set tenant context per job. */
export async function claimJobs(system: Db, limit: number, types?: OutboxEventType[]): Promise<OutboxRow[]> {
  const typeFilter = types?.length ? sql`and event_type in (${sql.join(types.map((t) => sql`${t}`), sql`, `)})` : sql``;
  const rows = await system.execute(sql`
    update outbox_events set status = 'processing', locked_at = now(), attempts = attempts + 1
    where id in (
      select id from outbox_events
      where ((status in ('pending', 'failed') and next_attempt_at <= now())
          or (status = 'processing' and locked_at < now() - interval '5 minutes'))
      ${typeFilter}
      order by created_at
      limit ${limit}
      for update skip locked
    )
    returning id`);
  const ids = (rows as unknown as Array<{ id: string }>).map((r) => r.id);
  if (!ids.length) return [];
  return system.query.outboxEvents.findMany({ where: (t, { inArray }) => inArray(t.id, ids), orderBy: (t, { asc }) => asc(t.createdAt) });
}

export async function completeJob(system: Db, id: string): Promise<void> {
  await system
    .update(outboxEvents)
    .set({ status: "done", processedAt: new Date(), lockedAt: null, lastError: null })
    .where(and(eq(outboxEvents.id, id), eq(outboxEvents.status, "processing")));
}

/** Exponential backoff with full jitter, capped at 10 minutes. */
export function backoffMs(attempts: number, random = Math.random): number {
  const cap = 10 * 60_000;
  const base = Math.min(cap, 1_000 * 2 ** Math.max(0, attempts - 1));
  return Math.round(base / 2 + random() * (base / 2));
}

export async function failJob(system: Db, job: OutboxRow, error: unknown, maxAttempts: number): Promise<"failed" | "dead"> {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 1_000);
  const dead = job.attempts >= maxAttempts;
  await system
    .update(outboxEvents)
    .set({
      status: dead ? "dead" : "failed",
      lastError: message,
      lockedAt: null,
      nextAttemptAt: new Date(Date.now() + backoffMs(job.attempts)),
    })
    .where(eq(outboxEvents.id, job.id));
  return dead ? "dead" : "failed";
}

/** Manual reconciliation: requeue dead/failed jobs for a project (authorised callers only). */
export async function requeueJobs(exec: Executor, projectId: string, eventType?: OutboxEventType): Promise<number> {
  const res = await exec
    .update(outboxEvents)
    .set({ status: "pending", nextAttemptAt: new Date(), attempts: 0, lastError: null })
    .where(
      and(
        eq(outboxEvents.projectId, projectId),
        sql`${outboxEvents.status} in ('dead', 'failed')`,
        eventType ? eq(outboxEvents.eventType, eventType) : undefined,
      ),
    )
    .returning({ id: outboxEvents.id });
  return res.length;
}
