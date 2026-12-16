import { auditLogs, type Executor } from "@devmemory/db";
import type { Actor } from "./actor.js";

export interface AuditEntry {
  action: string;
  organizationId?: string | null;
  projectId?: string | null;
  targetType?: string;
  targetId?: string;
  outcome?: "success" | "denied" | "failure";
  metadata?: Record<string, unknown>;
}

const SECRET_KEYS = /token|secret|password|authorization|private_key|apikey|api_key/i;

/** Remove anything that looks like a credential before persisting audit metadata. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[depth]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEYS.test(k) ? "[redacted]" : redact(v, depth + 1);
    return out;
  }
  if (typeof value === "string") {
    return value.replace(/dm_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,}/g, "dm_[redacted]").slice(0, 2_000);
  }
  return value;
}

export async function audit(exec: Executor, actor: Actor | null, entry: AuditEntry): Promise<void> {
  await exec.insert(auditLogs).values({
    organizationId: entry.organizationId ?? actor?.organizationId ?? null,
    projectId: entry.projectId ?? null,
    actorType: actor ? actor.kind : "system",
    actorId: actor ? (actor.kind === "agent" ? actor.installationId! : actor.userId) : "system",
    onBehalfOfUserId: actor?.kind === "agent" ? actor.userId : null,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    outcome: entry.outcome ?? "success",
    metadata: redact(entry.metadata ?? {}) as Record<string, unknown>,
    requestId: actor?.requestId ?? null,
    ip: actor?.ip ?? null,
  });
}
