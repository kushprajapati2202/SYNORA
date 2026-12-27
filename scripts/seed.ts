/**
 * Seed a demo workspace through the PUBLIC interfaces of a running stack
 * (REST API + MCP + signed GitHub webhooks), reproducing PRD §30 scenes 1–4.
 *
 *   DEVMEMORY_ALLOW_LOCAL_REPOS=true npm run start:api   (terminal 1)
 *   npm run start:worker                                 (terminal 2)
 *   npm run db:seed                                      (terminal 3)
 *
 * Development only: prints demo credentials and agent tokens.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadEnv } from "@devmemory/db";
import { signGithubPayload } from "@devmemory/core";

loadEnv();
const API = process.env.PUBLIC_API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:3000";
const SECRET = process.env.GITHUB_WEBHOOK_SECRET ?? "change-me";
const PASSWORD = "devmemory-demo-pass";
// DEVMEMORY_SEED_DIR keeps a second demo workspace's sample repositories apart from the default one.
const SEED_DIR = process.env.DEVMEMORY_SEED_DIR ?? "data";
const REPO_DIR = resolve(SEED_DIR, "demo-repo");
const REPO = { id: 880001, fullName: "acme-agency/shop-platform" };
const BILLING_REPO_DIR = resolve(SEED_DIR, "demo-billing-repo");
const GL_PROJECT = { id: 990001, path: "acme-agency/finance/billing-service" };

class Session {
  cookie = "";
  constructor(readonly email: string, readonly name: string) {}
  async req<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(API + path, { method, headers: { "content-type": "application/json", origin: ORIGIN, cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("dm_session="));
    if (set) this.cookie = set.split(";")[0]!;
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
    return text ? JSON.parse(text) : (undefined as T);
  }
  async signIn() {
    try {
      await this.req("POST", "/api/auth/signup", { email: this.email, password: PASSWORD, display_name: this.name });
    } catch {
      await this.req("POST", "/api/auth/login", { email: this.email, password: PASSWORD });
    }
    return this;
  }
}

const git = (...args: string[]) => execFileSync("git", ["-C", REPO_DIR, ...args], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Dev A", GIT_AUTHOR_EMAIL: "dev.a@acme.test", GIT_COMMITTER_NAME: "Dev A", GIT_COMMITTER_EMAIL: "dev.a@acme.test" } }).trim();
function write(files: Record<string, string>) {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(REPO_DIR, p)), { recursive: true });
    writeFileSync(join(REPO_DIR, p), c);
  }
}
async function push(message: string, files: Record<string, string>) {
  const before = git("rev-parse", "HEAD");
  write(files);
  git("add", "-A");
  git("commit", "-q", "-m", message);
  const after = git("rev-parse", "HEAD");
  const changes = git("diff", "--name-status", before, after).split("\n").filter(Boolean).map((l) => l.split("\t"));
  const payload = JSON.stringify({
    ref: "refs/heads/main", before, after, compare: `https://github.com/${REPO.fullName}/compare/${before.slice(0, 12)}...${after.slice(0, 12)}`,
    pusher: { name: "dev-a" }, repository: { id: REPO.id, full_name: REPO.fullName }, head_commit: { id: after, message, timestamp: new Date().toISOString() },
    commits: [{ id: after, message, author: { username: "dev-a" }, added: changes.filter((c) => c[0] === "A").map((c) => c[1]), modified: changes.filter((c) => c[0] === "M").map((c) => c[1]), removed: changes.filter((c) => c[0] === "D").map((c) => c[1]) }],
  });
  const res = await fetch(`${API}/webhooks/github`, { method: "POST", body: payload, headers: { "content-type": "application/json", "x-github-event": "push", "x-github-delivery": `seed-${after}`, "x-hub-signature-256": signGithubPayload(payload, SECRET) } });
  console.log(`  push ${after.slice(0, 7)} "${message}" → ${res.status} ${await res.text()}`);
}

async function mcp(token: string, session: string) {
  const c = new Client({ name: `seed-${session}`, version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${API}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}`, "x-devmemory-session": session } } }));
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await c.callTool({ name, arguments: args });
    const text = (r.content as Array<{ text: string }>)[0]!.text;
    if (r.isError) throw new Error(`${name}: ${text}`);
    return JSON.parse(text);
  };
  return { call, close: () => c.close() };
}

const PAYMENTS_RENAMED = "const router = require('express').Router();\n// Clients send rupees; Razorpay takes paise.\nrouter.post('/api/v1/payments', async (req, res) => {\n  const payment = await razorpay.orders.create({ amount: Math.round(req.body.amount * 100) });\n  res.status(201).json({ id: payment.id, paymentStatus: payment.status, amount: payment.amount / 100 });\n});\nmodule.exports = router;\n";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log(`Seeding demo workspace via ${API}`);
const owner = await new Session("owner@acme.test", "Olivia Owner").signIn();
const devA = await new Session("dev.a@acme.test", "Arjun (Dev A)").signIn();
const devB = await new Session("dev.b@acme.test", "Bea (Dev B)").signIn();

const existing = (await owner.req<any>("GET", "/api/me")).organizations.find((o: any) => o.name === "Acme Agency");
if (existing) {
  console.log(`Demo organisation already exists (${existing.id}). Drop the database or rename it to reseed.`);
  process.exit(0);
}

console.log("Scene 1 — organisation, client, projects, team");
const org = await owner.req("POST", "/api/orgs", { name: "Acme Agency" });
const client = await owner.req("POST", `/api/orgs/${org.id}/clients`, { name: "Client E-commerce" });
const shop = await owner.req("POST", `/api/orgs/${org.id}/projects`, { name: "Shop Platform", client_id: client.id, description: "Checkout, payments and order management", framework: "Express + React" });
const billing = await owner.req("POST", `/api/orgs/${org.id}/projects`, { name: "Internal Billing", description: "Restricted finance tooling", restricted: true });
for (const dev of [devA, devB]) {
  const inv = await owner.req("POST", `/api/orgs/${org.id}/invitations`, { email: dev.email, project_grants: [{ project_id: shop.id, role: "developer" }] });
  await dev.req("POST", "/api/invitations/accept", { token: inv.token });
}

console.log("Scene 1 — sample repository + initial analysis");
if (existsSync(REPO_DIR)) rmSync(REPO_DIR, { recursive: true, force: true });
mkdirSync(REPO_DIR, { recursive: true });
execFileSync("git", ["init", "-q", "-b", "main", REPO_DIR]);
write({
  "package.json": JSON.stringify({ name: "shop-platform", scripts: { dev: "node src/server.js", test: "vitest run" }, dependencies: { express: "^4.19.0", pg: "^8.11.0", razorpay: "^2.9.0", react: "^18.3.0" }, devDependencies: { vitest: "^3.0.0" } }, null, 2),
  "README.md": "# Shop Platform\nExpress API with PostgreSQL and a React storefront for Client E-commerce.\n",
  ".env.example": "DATABASE_URL=\nRAZORPAY_KEY_ID=\nRAZORPAY_KEY_SECRET=\n",
  "src/server.js": "const express = require('express');\nconst app = express();\napp.use(express.json());\napp.use(require('./routes/orders'));\napp.listen(3001);\n",
  "src/routes/orders.js": "const router = require('express').Router();\nrouter.get('/api/v1/orders/:id', async (req, res) => {\n  const order = await db.orders.find(req.params.id);\n  res.json({ id: order.id, total: order.total, items: order.items });\n});\nmodule.exports = router;\n",
  "web/components/OrderSummary.jsx": "export function OrderSummary({ order }) {\n  return <div className=\"total\">{order.total}</div>;\n}\n",
  "tests/orders.test.js": "test('orders', () => {});\n",
});
git("add", "-A");
git("commit", "-q", "-m", "Initial shop skeleton");
await owner.req("POST", `/api/orgs/${org.id}/projects/${shop.id}/repositories`, { full_name: REPO.fullName, repo_external_id: String(REPO.id), default_branch: "main", local_path: REPO_DIR });
await wait(4000);

console.log("Scene 2 — Dev A connects Claude Code and records knowledge");
const agentA = await devA.req("POST", `/api/orgs/${org.id}/agents`, { name: "Arjun · Claude Code", tool_type: "claude_code", project_ids: [shop.id] });
const agentB = await devB.req("POST", `/api/orgs/${org.id}/agents`, { name: "Bea · Codex", tool_type: "codex", project_ids: [shop.id] });
const claude = await mcp(agentA.token, "claude-demo-session");
await claude.call("get_project_context", { project_id: shop.id, task_description: "Implement the payment API with Razorpay", file_paths: ["src/routes/payments.js"] });
const decision = await claude.call("record_decision", { project_id: shop.id, title: "Razorpay is the payment provider", decision: "Use the Razorpay Orders API for card and UPI payments", rationale: "The client already has a Razorpay merchant account; INR settlement", alternatives_considered: ["Stripe", "PayU"], module: "payments", file_paths: ["src/routes/payments.js"] });
await claude.call("record_decision", { project_id: shop.id, title: "Payment amounts are in rupees", decision: "POST /api/v1/payments takes and returns amount in rupees (499.50); only the Razorpay call uses paise", rationale: "The storefront and invoices work in rupees; one conversion point avoids 100x mistakes", module: "payments", file_paths: ["src/routes/payments.js"] });
const contract = await claude.call("record_api_contract", { project_id: shop.id, title: "Create payment", method: "POST", path: "/api/v1/payments", authentication: "JWT", request_fields: ["orderId", "amount"], response_fields: ["id", "status", "amount"], status_codes: [201, 400, 401], module: "payments", file_paths: ["src/routes/payments.js"], related_ids: [decision.recorded.id] });
await claude.call("record_implementation", { project_id: shop.id, title: "Payment creation endpoint", summary: "POST /api/v1/payments creates a Razorpay order and returns { id, status, amount }", file_paths: ["src/routes/payments.js"], module: "payments", tests: ["tests/payments.test.js"], related_ids: [contract.recorded.id] });
await claude.call("record_task", { project_id: shop.id, title: "Add payment retry handling", description: "Retry failed Razorpay captures with exponential backoff", kind: "task", priority: "high" });
await claude.call("record_task", { project_id: shop.id, title: "Which currency for international orders?", description: "Client has not confirmed whether USD orders are in scope", kind: "question", priority: "medium" });
await claude.close();
await push("Add payment endpoint", {
  "src/routes/payments.js": "const router = require('express').Router();\n// Clients send rupees; Razorpay takes paise.\nrouter.post('/api/v1/payments', async (req, res) => {\n  const payment = await razorpay.orders.create({ amount: Math.round(req.body.amount * 100) });\n  res.status(201).json({ id: payment.id, status: payment.status, amount: payment.amount / 100 });\n});\nmodule.exports = router;\n",
  "tests/payments.test.js": "test('creates payment', () => {});\n",
});
await wait(3000);

console.log("Scene 3 — Dev B, fresh Codex session, continues the frontend");
const codex = await mcp(agentB.token, "codex-demo-session");
const ctx = await codex.call("get_project_context", { project_id: shop.id, task_description: "Build the checkout UI that calls the payment endpoint", purpose: "implement" });
console.log(`  Codex sees decisions: ${ctx.decisions.map((d: any) => d.title).join("; ")}`);
console.log(`  Codex sees contracts: ${ctx.contracts.map((d: any) => `${d.title} [${d.status}]`).join("; ")}`);
await codex.call("record_implementation", { project_id: shop.id, title: "Checkout payment status UI", summary: "Checkout.jsx reads payment.status to show Paid / Pending", file_paths: ["web/components/Checkout.jsx"], module: "checkout", related_ids: [contract.recorded.id] });
await codex.close();
await push("Add checkout UI", { "web/components/Checkout.jsx": "export function Checkout({ payment }) {\n  if (payment.status === 'paid') return <p>Paid</p>;\n  return <p>Pending</p>;\n}\n" });
await wait(3000);

console.log("Scene 4 — a commit renames the payment response field");
await push("Rename payment status field to paymentStatus", {
  "src/routes/payments.js": PAYMENTS_RENAMED,
});
await wait(3000);

console.log("Scene 6 — a logic change that keeps every field name (for the AI review, when on)");
await push("Pass payment amount straight to Razorpay", {
  "src/routes/payments.js": PAYMENTS_RENAMED.replace("// Clients send rupees; Razorpay takes paise.\n", "").replace("Math.round(req.body.amount * 100)", "req.body.amount").replace("payment.amount / 100", "payment.amount"),
});
await wait(process.env.DEVMEMORY_SEMANTIC_REVIEW && process.env.DEVMEMORY_SEMANTIC_REVIEW !== "off" ? 20000 : 3000);

console.log("Scene 5 — the restricted billing project lives on GitLab");
if (existsSync(BILLING_REPO_DIR)) rmSync(BILLING_REPO_DIR, { recursive: true, force: true });
mkdirSync(join(BILLING_REPO_DIR, "src"), { recursive: true });
const bgit = (...args: string[]) => execFileSync("git", ["-C", BILLING_REPO_DIR, ...args], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Olivia", GIT_AUTHOR_EMAIL: "owner@acme.test", GIT_COMMITTER_NAME: "Olivia", GIT_COMMITTER_EMAIL: "owner@acme.test" } }).trim();
execFileSync("git", ["init", "-q", "-b", "main", BILLING_REPO_DIR]);
writeFileSync(join(BILLING_REPO_DIR, "package.json"), JSON.stringify({ name: "billing-service", scripts: { start: "node src/invoices.js" }, dependencies: { express: "^4.19.0" } }, null, 2));
writeFileSync(join(BILLING_REPO_DIR, "src/invoices.js"), "const router = require('express').Router();\nrouter.get('/api/v1/invoices/:id', async (req, res) => {\n  res.json({ id: req.params.id, amountDue: 0, currency: 'INR' });\n});\nmodule.exports = router;\n");
bgit("add", "-A");
bgit("commit", "-q", "-m", "Billing service skeleton");
const glRepo = await owner.req("POST", `/api/orgs/${org.id}/projects/${billing.id}/repositories`, { provider: "gitlab", full_name: GL_PROJECT.path, repo_external_id: String(GL_PROJECT.id), default_branch: "main", local_path: BILLING_REPO_DIR });
await wait(3000);
await owner.req("POST", `/api/orgs/${org.id}/projects/${billing.id}/knowledge`, { type: "api_contract", title: "Get invoice", summary: "GET /api/v1/invoices/:id returns { id, amountDue, currency }", file_paths: ["src/invoices.js"], module: "invoices" });
const glBefore = bgit("rev-parse", "HEAD");
writeFileSync(join(BILLING_REPO_DIR, "src/invoices.js"), "const router = require('express').Router();\nrouter.get('/api/v1/invoices/:id', async (req, res) => {\n  res.json({ id: req.params.id, balance: 0, currency: 'INR' });\n});\nmodule.exports = router;\n");
bgit("commit", "-qam", "Rename amountDue to balance");
const glAfter = bgit("rev-parse", "HEAD");
if (glRepo.webhook?.secret) {
  const glPayload = JSON.stringify({ object_kind: "push", before: glBefore, after: glAfter, ref: "refs/heads/main", checkout_sha: glAfter, user_username: "olivia", project_id: GL_PROJECT.id, project: { id: GL_PROJECT.id, path_with_namespace: GL_PROJECT.path, web_url: `https://gitlab.com/${GL_PROJECT.path}` }, commits: [{ id: glAfter, message: "Rename amountDue to balance", timestamp: new Date().toISOString(), author: { name: "Olivia" }, added: [], modified: ["src/invoices.js"], removed: [] }], total_commits_count: 1 });
  const res = await fetch(`${API}/webhooks/gitlab`, { method: "POST", body: glPayload, headers: { "content-type": "application/json", "x-gitlab-event": "Push Hook", "idempotency-key": `seed-${glAfter}`, "x-gitlab-token": glRepo.webhook.secret } });
  console.log(`  GitLab push ${glAfter.slice(0, 7)} → ${res.status} ${await res.text()}`);
} else {
  console.log("  (skipped GitLab push: set DEVMEMORY_ENCRYPTION_KEY so the repository gets its own webhook secret)");
}
await wait(3000);

console.log(`
Done. Open ${ORIGIN} and sign in (password: ${PASSWORD}):
  owner@acme.test   organisation owner
  dev.a@acme.test   developer on Shop Platform (Claude Code)
  dev.b@acme.test   developer on Shop Platform (Codex) — no access to "${billing.name}"

Agent tokens (development only — shown once):
  Dev A Claude Code: ${agentA.token}
  Dev B Codex:       ${agentB.token}
`);
