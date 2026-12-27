import { CredentialVault, contextRerankerFromEnv, gitlabAllowedHosts } from "@devmemory/core";
import { assertAppRoleRestricted, createDatabases, loadEnv } from "@devmemory/db";
import { Redis } from "ioredis";
import { buildServer } from "./server.js";

loadEnv();
const secret = process.env.GITHUB_WEBHOOK_SECRET ?? "";
const vault = CredentialVault.fromEnv();
if (secret === "change-me") console.warn("[devmemory] GITHUB_WEBHOOK_SECRET is the placeholder value — set a strong secret or leave it empty");
if (!vault) console.warn("[devmemory] DEVMEMORY_ENCRYPTION_KEY is not set — per-repository credentials and webhook secrets are disabled");
if (!vault && !secret && !process.env.GITLAB_WEBHOOK_SECRET) console.warn("[devmemory] no webhook secret of any kind is configured — all webhooks will be rejected");

/** TRUST_PROXY: unset/false = none; a number = hops; otherwise a comma-separated list of proxy IPs/CIDRs. */
function parseTrustProxy(v: string | undefined): false | number | string[] {
  if (!v || v === "false" || v === "0") return false;
  if (v === "true") throw new Error("TRUST_PROXY=true would trust client-supplied X-Forwarded-For; use a hop count (Cloud Run behind a load balancer: 2)");
  if (/^\d+$/.test(v)) return Number(v);
  return v.split(",").map((x) => x.trim()).filter(Boolean);
}

const dbs = createDatabases();
await assertAppRoleRestricted(dbs.app);
const redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false }) : undefined;
redis?.on("error", (e) => console.warn(`[devmemory] rate-limit redis: ${e.message}`));
const app = await buildServer(dbs, {
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  publicApiUrl: process.env.PUBLIC_API_URL ?? "http://localhost:4000",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  githubWebhookSecret: secret === "change-me" ? "" : secret,
  gitlabWebhookSecret: process.env.GITLAB_WEBHOOK_SECRET || undefined,
  vault,
  gitlabAllowedHosts: gitlabAllowedHosts(),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  rateLimitRedis: redis,
  allowLocalRepos: process.env.DEVMEMORY_ALLOW_LOCAL_REPOS === "true",
  demoEmail: process.env.DEVMEMORY_DEMO_EMAIL || undefined,
  logLevel: process.env.LOG_LEVEL,
  contextReranker: contextRerankerFromEnv(),
});
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000); // Cloud Run sets PORT
await app.listen({ port, host: process.env.API_HOST ?? "0.0.0.0" });

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await app.close();
    await dbs.close();
    redis?.disconnect();
    process.exit(0);
  });
}
