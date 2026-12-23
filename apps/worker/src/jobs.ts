import {
  claimJobs,
  completeJob,
  enqueue,
  failJob,
  processChangeEvent,
  processSemanticReview,
  recordIrysFailure,
  scanRepository,
  syncKnowledgeToIrys,
  type OutboxEventType,
  type OutboxRow,
  type ProviderResolver,
  type SemanticStageOptions,
  type TextCompleter,
} from "@devmemory/core";
import type { Databases } from "@devmemory/db";
import type { IrysAdapter } from "@devmemory/irys-adapter";

export interface WorkerDeps {
  dbs: Databases;
  irys: IrysAdapter;
  providers: ProviderResolver;
  maxAttempts: number;
  /** Only the elected Irys writer processes irys.* jobs (single-writer Blackboard). */
  isIrysWriter: () => boolean;
  /** Optional language-model reviewer; when set, every analysed change also gets a semantic review job. */
  semantic?: { completer: TextCompleter; options?: SemanticStageOptions };
  log?: (level: "info" | "warn" | "error", msg: string, extra?: Record<string, unknown>) => void;
}

async function handle(deps: WorkerDeps, job: OutboxRow): Promise<unknown> {
  const p = job.payload as Record<string, string>;
  if (!job.organizationId) throw new Error("job has no tenant context");
  switch (job.eventType as OutboxEventType) {
    case "irys.sync_knowledge":
      return syncKnowledgeToIrys(deps.dbs, deps.irys, job.organizationId, p.knowledge_id!);
    case "repo.process_event":
    case "github.process_event": {
      const result = await processChangeEvent(deps.dbs, deps.providers, job.organizationId, p.change_event_id!);
      if (deps.semantic) {
        // A separate job, so the model call is retried on its own and never holds the analysis transaction.
        await enqueue(deps.dbs.system, {
          organizationId: job.organizationId,
          projectId: job.projectId,
          aggregateType: "change_event",
          aggregateId: p.change_event_id!,
          eventType: "repo.semantic_review",
          payload: { change_event_id: p.change_event_id! },
          idempotencyKey: `semantic:${p.change_event_id}`,
        });
      }
      return result;
    }
    case "repo.semantic_review":
      if (!deps.semantic) return { skipped: "no semantic reviewer configured" };
      return processSemanticReview(deps.dbs, deps.providers, deps.semantic.completer, job.organizationId, p.change_event_id!, deps.semantic.options);
    case "repo.scan_repository":
    case "github.scan_repository":
      return scanRepository(deps.dbs, deps.providers, job.organizationId, p.repository_id!);
    default:
      throw new Error(`unknown job type ${job.eventType}`);
  }
}

/** Claim and run one batch. Returns the number of jobs processed. */
export async function runOnce(deps: WorkerDeps, batch = 10): Promise<number> {
  const repoJobs: OutboxEventType[] = ["repo.process_event", "repo.scan_repository", "repo.semantic_review", "github.process_event", "github.scan_repository"];
  const types: OutboxEventType[] = deps.isIrysWriter() ? ["irys.sync_knowledge", ...repoJobs] : repoJobs;
  const jobs = await claimJobs(deps.dbs.system, batch, types);
  for (const job of jobs) {
    const started = Date.now();
    try {
      const result = await handle(deps, job);
      await completeJob(deps.dbs.system, job.id);
      deps.log?.("info", "job done", { job_id: job.id, type: job.eventType, ms: Date.now() - started, result: summarize(result) });
    } catch (e) {
      const outcome = await failJob(deps.dbs.system, job, e, deps.maxAttempts);
      deps.log?.(outcome === "dead" ? "error" : "warn", "job failed", { job_id: job.id, type: job.eventType, attempts: job.attempts, outcome, error: (e as Error).message });
      if (job.eventType.startsWith("irys.") && job.projectId && job.organizationId) {
        await recordIrysFailure(deps.dbs, job.organizationId, job.projectId, deps.irys.name, (e as Error).message, outcome === "dead").catch(() => {});
      }
    }
  }
  return jobs.length;
}

function summarize(r: unknown) {
  if (!r || typeof r !== "object") return r;
  return Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v !== "object").slice(0, 10));
}

/** Drain the queue (tests/demos): run until no due jobs remain. */
export async function drain(deps: WorkerDeps, maxRounds = 50): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxRounds; i++) {
    const n = await runOnce(deps);
    total += n;
    if (!n) break;
  }
  return total;
}
