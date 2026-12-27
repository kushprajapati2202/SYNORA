import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { createDatabases, type Databases } from "@devmemory/db";
import { CredentialVault, createProviderResolver, gitlabSignature, signGithubPayload, type ContextReranker } from "@devmemory/core";
import { InMemoryIrysAdapter } from "@devmemory/irys-adapter";
import { sql } from "drizzle-orm";
import { buildServer } from "../../apps/api/src/server.js";
import { drain, type WorkerDeps } from "../../apps/worker/src/jobs.js";
import { TEST_APP_URL, TEST_SYSTEM_URL } from "./global-setup.js";

export const WEBHOOK_SECRET = "test-webhook-secret";
export const WEB_ORIGIN = "http://localhost:3000";

/** Fixed 32-byte test key (base64). Never used outside tests. */
export const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

export async function createHarness(opts: { allowLocalRepos?: boolean; encryption?: boolean; gitlabWebhookSecret?: string; gitlabAllowedHosts?: string[]; fetchImpl?: typeof fetch; publicApiUrl?: string; fetchClientMetadata?: (url: string) => Promise<unknown>; semantic?: WorkerDeps["semantic"]; contextReranker?: ContextReranker; demoEmail?: string } = {}) {
  const dbs: Databases = createDatabases({ systemUrl: TEST_SYSTEM_URL, appUrl: TEST_APP_URL, max: 4 });
  await resetDb(dbs);
  const vault = opts.encryption === false ? null : new CredentialVault(TEST_ENCRYPTION_KEY);
  const gitlabAllowedHosts = opts.gitlabAllowedHosts ?? ["gitlab.com", "git.example.test"];
  const app = await buildServer(dbs, {
    webOrigin: WEB_ORIGIN,
    publicApiUrl: opts.publicApiUrl ?? "http://localhost:4000",
    fetchClientMetadata: opts.fetchClientMetadata,
    cookieSecure: false,
    githubWebhookSecret: WEBHOOK_SECRET,
    gitlabWebhookSecret: opts.gitlabWebhookSecret,
    vault,
    gitlabAllowedHosts,
    allowLocalRepos: opts.allowLocalRepos ?? true,
    logLevel: process.env.TEST_LOG_LEVEL ?? "silent",
    contextReranker: opts.contextReranker,
    demoEmail: opts.demoEmail,
  });
  const irys = new InMemoryIrysAdapter();
  const providers = createProviderResolver({ vault, github: null, gitlabAllowedHosts, fetchImpl: opts.fetchImpl });
  const worker: WorkerDeps = { dbs, irys, providers, maxAttempts: 3, isIrysWriter: () => true, semantic: opts.semantic, log: (level, msg, extra) => { if (level === "error" || process.env.TEST_LOG_LEVEL) console.error(level, msg, extra); } };
  return {
    dbs,
    app,
    irys,
    vault,
    worker,
    drain: () => drain(worker),
    async close() {
      await app.close();
      await dbs.close();
    },
  };
}
export type Harness = Awaited<ReturnType<typeof createHarness>>;

export async function resetDb(dbs: Databases) {
  const rows = (await dbs.system.execute(sql`select tablename from pg_tables where schemaname = 'public'`)) as unknown as Array<{ tablename: string }>;
  const names = rows.map((r) => `"${r.tablename}"`).join(", ");
  for (let attempt = 0; names && attempt < 5; attempt++) {
    try {
      await dbs.system.execute(sql.raw(`truncate ${names} cascade`));
      return;
    } catch (e) {
      if (attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1))); // lingering connections from a previous suite
    }
  }
}

/** A tiny HTTP client around app.inject that keeps a session cookie. */
export class TestUser {
  cookie = "";
  id = "";
  constructor(private h: Harness, readonly email: string, readonly name: string) {}

  static async signup(h: Harness, email: string, name: string) {
    const u = new TestUser(h, email, name);
    const res = await u.req("POST", "/api/auth/signup", { email, password: "correct-horse-battery", display_name: name });
    if (res.statusCode !== 200) throw new Error(`signup failed: ${res.body}`);
    u.id = res.json().user.id;
    return u;
  }

  async req(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown) {
    const res = await this.h.app.inject({ method, url, payload: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", origin: WEB_ORIGIN, ...(this.cookie ? { cookie: this.cookie } : {}) } });
    const set = res.headers["set-cookie"];
    const c = (Array.isArray(set) ? set : set ? [set] : []).find((x) => x.startsWith("dm_session="));
    if (c) this.cookie = c.split(";")[0]!;
    return res;
  }
  async ok<T = any>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown): Promise<T> {
    const res = await this.req(method, url, body);
    if (res.statusCode >= 300) throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body}`);
    return res.json() as T;
  }
}

export async function sendWebhook(h: Harness, event: string, payload: unknown, deliveryId: string, secret = WEBHOOK_SECRET) {
  const body = JSON.stringify(payload);
  return h.app.inject({ method: "POST", url: "/webhooks/github", payload: body, headers: { "content-type": "application/json", "x-github-event": event, "x-github-delivery": deliveryId, "x-hub-signature-256": signGithubPayload(body, secret) } });
}

/** A free TCP port, for tests whose server must know its own public URL before listening. */
export async function freePort(): Promise<number> {
  const { createServer } = await import("node:net");
  return new Promise((resolve) => {
    const srv = createServer().listen(0, "127.0.0.1", () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
  });
}

export async function sendGitlabWebhook(h: Harness, event: string, payload: unknown, auth: { token?: string; signingToken?: string; deliveryId?: string; timestamp?: number }) {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = { "content-type": "application/json", "x-gitlab-event": event };
  if (auth.deliveryId) headers["idempotency-key"] = auth.deliveryId;
  if (auth.token) headers["x-gitlab-token"] = auth.token;
  if (auth.signingToken) {
    const id = auth.deliveryId ?? `msg_${Math.random().toString(36).slice(2)}`;
    const ts = String(auth.timestamp ?? Math.floor(Date.now() / 1000));
    Object.assign(headers, { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${gitlabSignature(auth.signingToken, id, ts, body)}` });
  }
  return h.app.inject({ method: "POST", url: "/webhooks/gitlab", payload: body, headers });
}

/** A GitLab "Push Hook" payload for the commit range before..after of a local clone. */
export function gitlabPushPayload(project: { id: number; path: string }, dir: string, before: string, after: string, message: string, ref = "refs/heads/main") {
  const files = git(dir, "diff", "--name-status", before, after).split("\n").filter(Boolean).map((l) => l.split("\t"));
  return {
    object_kind: "push",
    event_name: "push",
    before,
    after,
    ref,
    checkout_sha: after,
    user_username: "dev-gl",
    user_name: "Dev GitLab",
    project_id: project.id,
    project: { id: project.id, path_with_namespace: project.path, web_url: `https://gitlab.com/${project.path}`, default_branch: "main" },
    commits: [
      {
        id: after,
        message,
        title: message,
        timestamp: new Date().toISOString(),
        author: { name: "Dev GitLab", email: "gl@example.test" },
        added: files.filter((f) => f[0] === "A").map((f) => f[1]),
        modified: files.filter((f) => f[0] === "M").map((f) => f[1]),
        removed: files.filter((f) => f[0] === "D").map((f) => f[1]),
      },
    ],
    total_commits_count: 1,
  };
}

// ── Sample repository (small e-commerce app) ─────────────────────────

export function git(dir: string, ...args: string[]) {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Dev A", GIT_AUTHOR_EMAIL: "a@example.test", GIT_COMMITTER_NAME: "Dev A", GIT_COMMITTER_EMAIL: "a@example.test" } }).trim();
}

export function writeFiles(dir: string, files: Record<string, string>) {
  for (const [p, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), content);
  }
}

export function createSampleRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "devmemory-repo-"));
  git(dir, "init", "-q", "-b", "main");
  writeFiles(dir, {
    "package.json": JSON.stringify({ name: "shop", scripts: { test: "vitest run", dev: "node src/server.js" }, dependencies: { express: "^4.19.0", pg: "^8.11.0", razorpay: "^2.9.0", react: "^18.3.0" }, devDependencies: { vitest: "^3.0.0" } }, null, 2),
    "README.md": "# Shop\nSmall e-commerce demo with an Express API and a React frontend.\n",
    ".env.example": "DATABASE_URL=\nRAZORPAY_KEY_SECRET=\n",
    "src/server.js": "const express = require('express');\nconst app = express();\napp.use('/api/v1/orders', require('./routes/orders'));\napp.listen(3001);\n",
    "src/routes/orders.js": "const router = require('express').Router();\nrouter.get('/api/v1/orders/:id', async (req, res) => {\n  res.json({ id: req.params.id, total: 100, items: [] });\n});\nmodule.exports = router;\n",
    "web/components/OrderSummary.jsx": "export function OrderSummary({ order }) {\n  return <div>{order.total}</div>;\n}\n",
  });
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "Initial shop skeleton");
  return dir;
}

export function pushPayload(repo: { id: number; fullName: string }, dir: string, before: string, after: string, message: string) {
  const files = git(dir, "diff", "--name-status", before, after).split("\n").filter(Boolean).map((l) => l.split("\t"));
  return {
    ref: "refs/heads/main",
    before,
    after,
    deleted: false,
    compare: `https://github.com/${repo.fullName}/compare/${before.slice(0, 12)}...${after.slice(0, 12)}`,
    pusher: { name: "dev-a" },
    repository: { id: repo.id, full_name: repo.fullName },
    head_commit: { id: after, message, timestamp: new Date().toISOString() },
    commits: [
      {
        id: after,
        message,
        author: { username: "dev-a" },
        added: files.filter((f) => f[0] === "A").map((f) => f[1]),
        modified: files.filter((f) => f[0] === "M").map((f) => f[1]),
        removed: files.filter((f) => f[0] === "D").map((f) => f[1]),
      },
    ],
  };
}
