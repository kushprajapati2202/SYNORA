import { CredentialVault, createProviderResolver, providerConfigFromEnv, pruneOAuth, semanticReviewerFromEnv } from "@devmemory/core";
import { sql } from "drizzle-orm";
import { createDatabases, loadEnv } from "@devmemory/db";
import { createIrysAdapterFromEnv } from "@devmemory/irys-adapter";
import postgres from "postgres";
import { runOnce } from "./jobs.js";

loadEnv();
const IRYS_WRITER_LOCK = 72_710_001;

const log = (level: "info" | "warn" | "error", msg: string, extra?: Record<string, unknown>) =>
  console[level === "info" ? "log" : level](JSON.stringify({ level, time: new Date().toISOString(), service: "devmemory-worker", msg, ...extra }));

const dbs = createDatabases();
const irys = createIrysAdapterFromEnv();
const vault = CredentialVault.fromEnv();
const providerConfig = providerConfigFromEnv(vault);
const providers = createProviderResolver(providerConfig);
const semantic = semanticReviewerFromEnv();

// Session-level advisory lock on a dedicated connection elects the single Irys writer.
const lockConn = postgres(process.env.DATABASE_URL_SYSTEM!, { max: 1, onnotice: () => {} });
let irysWriter = false;
async function electWriter() {
  try {
    const [r] = await lockConn`select pg_try_advisory_lock(${IRYS_WRITER_LOCK}) as ok`;
    if (r?.ok && !irysWriter) log("info", "acquired Irys writer lock", { adapter: irys.name });
    irysWriter = irysWriter || !!r?.ok;
  } catch (e) {
    irysWriter = false;
    log("warn", "writer election failed", { error: (e as Error).message });
  }
}
await electWriter();
const health = await irys.healthCheck();
log(health.healthy ? "info" : "warn", "irys adapter health", { adapter: irys.name, ...health });
log("info", "repository providers", {
  github_server_credentials: !!providerConfig.github,
  gitlab_server_token: !!providerConfig.gitlabToken,
  gitlab_allowed_hosts: providerConfig.gitlabAllowedHosts,
  per_repository_credentials: vault ? "enabled" : "disabled (DEVMEMORY_ENCRYPTION_KEY not set)",
});
log("info", "semantic review", semantic ? { mode: semantic.options.mode, reviewer: semantic.completer.name } : { mode: "off" });

let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    stopping = true;
    await irys.close();
    await lockConn.end();
    await dbs.close();
    process.exit(0);
  });
}

const pollMs = Number(process.env.WORKER_POLL_MS ?? 1000);
const maxAttempts = Number(process.env.WORKER_MAX_ATTEMPTS ?? 8);
let rounds = 0;
const MAINTENANCE_MS = 15 * 60_000;
let lastMaintenance = 0;
/** Housekeeping: expired OAuth requests/codes/tokens, old finished jobs and webhook delivery ids. */
async function maintenance() {
  await pruneOAuth(dbs.system);
  await dbs.system.execute(sql`delete from outbox_events where status = 'done' and processed_at < now() - interval '14 days'`);
  await dbs.system.execute(sql`delete from webhook_deliveries where received_at < now() - interval '30 days'`);
}
while (!stopping) {
  if (!irysWriter && ++rounds % 30 === 0) await electWriter();
  if (Date.now() - lastMaintenance > MAINTENANCE_MS) {
    lastMaintenance = Date.now();
    await maintenance().catch((e) => log("warn", "maintenance failed", { error: (e as Error).message }));
  }
  try {
    const n = await runOnce({ dbs, irys, providers, maxAttempts, isIrysWriter: () => irysWriter, log, semantic });
    if (!n) await new Promise((r) => setTimeout(r, pollMs));
  } catch (e) {
    log("error", "worker loop error", { error: (e as Error).message });
    await new Promise((r) => setTimeout(r, pollMs * 5));
  }
}

