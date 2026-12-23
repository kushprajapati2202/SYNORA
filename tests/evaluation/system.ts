/**
 * DevMemory system benchmark (PRD §5, §38): deterministic, no LLM involved.
 *
 *   npm run bench:system            # writes tests/evaluation/results/system-<date>.{json,md}
 *
 * Measures stale-detection precision/recall on labelled commit scenarios,
 * context-retrieval coverage/precision against two simple baselines, tenant
 * isolation, capture reliability, Irys sync recovery and MCP latency.
 * Ground-truth labels were written from the scenario descriptions before the
 * first run and are not tuned to the system's output; misses are reported.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createRepoProject, createWorld, mcpClient, agentToken, percentile, pushChange, type World } from "./world.js";
import { sendWebhook, TestUser } from "../support/harness.js";
import { HELDOUT_MEMORY, HELDOUT_QUERIES } from "./scenarios/heldout-retrieval.js";

const RESULTS = join(import.meta.dirname, "results");

// ── 1. Stale detection ───────────────────────────────────────────────

const PAYMENTS = (body = "{ id: payment.id, status: payment.status, amount: payment.amount }", path = "/api/v1/payments", reqAmount = "req.body.amount", v = "payment", comment = "Creates a Razorpay order for the given amount.") =>
  `const router = require('express').Router();\n// ${comment}\nrouter.post('${path}', async (req, res) => {\n  const ${v} = await razorpay.orders.create({ amount: ${reqAmount}, orderId: req.body.orderId });\n  res.status(201).json(${body.replaceAll("payment.", `${v}.`)});\n});\nmodule.exports = router;\n`;
const ORDERS = (statusKey = "status") => `const router = require('express').Router();\nrouter.get('/api/v1/orders/:id', async (req, res) => {\n  const order = await db.orders.find(req.params.id);\n  res.json({ id: order.id, total: order.total, items: order.items, ${statusKey}: order.status });\n});\nmodule.exports = router;\n`;

const BASE_FILES: Record<string, string> = {
  "package.json": JSON.stringify({ name: "shop", dependencies: { express: "^4.19.0", razorpay: "^2.9.0", react: "^18.3.0" } }, null, 2),
  "README.md": "# Shop\n",
  "src/routes/payments.js": PAYMENTS(),
  "src/routes/orders.js": ORDERS(),
  "web/components/Checkout.jsx": "export function Checkout({ payment }) {\n  return <p>{payment.status === 'paid' ? 'Paid' : 'Pending'}</p>;\n}\n",
  "web/components/OrderSummary.jsx": "export function OrderSummary({ order }) {\n  return <div className=\"total\">{order.total}</div>;\n}\n",
  "db/migrations/001_orders.sql": "create table orders (id uuid primary key, total integer not null, status text not null);\n",
  "tests/payments.test.js": "test('creates payment', () => {});\n",
};

type R = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7";
const RECORD_NAMES: Record<R, string> = {
  R1: "Create payment (contract)",
  R2: "Payment creation endpoint (implementation)",
  R3: "Get order (contract)",
  R4: "Checkout status UI (implementation)",
  R5: "Razorpay is the payment provider (decision)",
  R6: "Orders table (observation)",
  R7: "Order summary component (implementation)",
};

interface Scenario {
  id: string;
  description: string;
  change: { write?: Record<string, string>; remove?: string[]; move?: Array<[string, string]> };
  /** Records whose content the change makes untrue: should be marked stale. */
  invalidated: R[];
  /** Records a careful reviewer would want to look at, without being untrue. */
  review: R[];
}

const SCENARIOS: Scenario[] = [
  { id: "S01", description: "Rename payment response field status → paymentStatus", change: { write: { "src/routes/payments.js": PAYMENTS("{ id: payment.id, paymentStatus: payment.status, amount: payment.amount }") } }, invalidated: ["R1", "R2"], review: ["R4"] },
  { id: "S02", description: "Add a currency field to the payment response", change: { write: { "src/routes/payments.js": PAYMENTS("{ id: payment.id, status: payment.status, amount: payment.amount, currency: 'INR' }") } }, invalidated: [], review: ["R1"] },
  { id: "S03", description: "Delete the orders route file", change: { remove: ["src/routes/orders.js"] }, invalidated: ["R3"], review: ["R7"] },
  { id: "S04", description: "Edit only a comment in the payments route", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, undefined, undefined, undefined, "Creates an order with Razorpay (amount in paise).") } }, invalidated: [], review: [] },
  { id: "S05", description: "Edit the README", change: { write: { "README.md": "# Shop\n\nRun `npm start`.\n" } }, invalidated: [], review: [] },
  { id: "S06", description: "Rename a local variable in the payments route (response unchanged)", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, undefined, undefined, "rzOrder") } }, invalidated: [], review: [] },
  { id: "S07", description: "Rename the request field amount → amountPaise", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, undefined, "req.body.amountPaise") } }, invalidated: ["R1"], review: ["R2"] },
  { id: "S08", description: "Rename status → orderStatus in the ORDERS response (same field name exists in payments)", change: { write: { "src/routes/orders.js": ORDERS("orderStatus") } }, invalidated: ["R3"], review: [] },
  { id: "S09", description: "Move the payment endpoint from /api/v1 to /api/v2", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, "/api/v2/payments") } }, invalidated: ["R1", "R2"], review: [] },
  { id: "S10", description: "Migration renames orders.total → total_paise", change: { write: { "db/migrations/002_rename_total.sql": "alter table orders rename column total to total_paise;\n" } }, invalidated: ["R6"], review: ["R3"] },
  { id: "S11", description: "Change only a test file", change: { write: { "tests/payments.test.js": "test('creates payment', () => { expect(1).toBe(1); });\n" } }, invalidated: [], review: [] },
  { id: "S12", description: "Reformat the payments route (whitespace only)", change: { write: { "src/routes/payments.js": PAYMENTS().replaceAll("\n  ", "\n    ") } }, invalidated: [], review: [] },
  { id: "S13", description: "Delete the checkout component", change: { remove: ["web/components/Checkout.jsx"] }, invalidated: ["R4"], review: [] },
  { id: "S14", description: "Rename payments.js → payments.routes.js (content unchanged)", change: { move: [["src/routes/payments.js", "src/routes/payments.routes.js"]] }, invalidated: [], review: ["R1", "R2", "R5"] },
];

async function seedScenarioRecords(w: World, projectId: string, token: string) {
  const m = await mcpClient(w.baseUrl, token, `stale-${projectId.slice(0, 8)}`);
  const ids = {} as Record<R, string>;
  ids.R5 = (await m.call("record_decision", { project_id: projectId, title: "Razorpay is the payment provider", decision: "Use the Razorpay Orders API for payments", rationale: "Client has a Razorpay account", module: "payments", file_paths: ["src/routes/payments.js"] })).recorded.id;
  ids.R1 = (await m.call("record_api_contract", { project_id: projectId, title: "Create payment", method: "POST", path: "/api/v1/payments", request_fields: ["orderId", "amount"], response_fields: ["id", "status", "amount"], status_codes: [201, 400], module: "payments", file_paths: ["src/routes/payments.js"] })).recorded.id;
  ids.R2 = (await m.call("record_implementation", { project_id: projectId, title: "Payment creation endpoint", summary: "POST /api/v1/payments creates a Razorpay order and returns { id, status, amount }", module: "payments", file_paths: ["src/routes/payments.js"], related_ids: [ids.R1] })).recorded.id;
  ids.R3 = (await m.call("record_api_contract", { project_id: projectId, title: "Get order", method: "GET", path: "/api/v1/orders/:id", response_fields: ["id", "total", "items", "status"], status_codes: [200, 404], module: "orders", file_paths: ["src/routes/orders.js"] })).recorded.id;
  ids.R4 = (await m.call("record_implementation", { project_id: projectId, title: "Checkout status UI", summary: "Checkout.jsx reads payment.status to show Paid or Pending", module: "checkout", file_paths: ["web/components/Checkout.jsx"], related_ids: [ids.R1] })).recorded.id;
  ids.R6 = (await m.call("record_observation", { project_id: projectId, title: "Orders table", observation: "The orders table has columns id, total (integer paise) and status", module: "orders", file_paths: ["db/migrations/"] })).recorded.id;
  ids.R7 = (await m.call("record_implementation", { project_id: projectId, title: "Order summary component", summary: "OrderSummary.jsx renders order.total", module: "orders", file_paths: ["web/components/OrderSummary.jsx"] })).recorded.id;
  await m.close();
  return ids;
}

async function staleBenchmark(w: World) {
  const rows: Array<{ scenario: string; description: string; record: R; truth: "invalidated" | "review" | "unaffected"; markedStale: boolean; flagged: boolean; reason: string | null }> = [];
  for (const s of SCENARIOS) {
    const p = await createRepoProject(w, `Stale ${s.id}`, BASE_FILES);
    const { token } = await agentToken(w, [p.projectId], `stale-${s.id}`);
    const ids = await seedScenarioRecords(w, p.projectId, token);
    const { changeEventId } = await pushChange(w, p, s.description, s.change);
    const detail = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${p.projectId}/changes/${changeEventId}`);
    for (const r of Object.keys(ids) as R[]) {
      const impacts = detail.impacts.filter((i: any) => i.knowledge.id === ids[r] && i.impact.kind !== "verification");
      rows.push({
        scenario: s.id,
        description: s.description,
        record: r,
        truth: s.invalidated.includes(r) ? "invalidated" : s.review.includes(r) ? "review" : "unaffected",
        markedStale: impacts.some((i: any) => i.impact.impactStatus === "possible_impact"),
        flagged: impacts.length > 0,
        reason: impacts[0]?.impact.reason ?? null,
      });
    }
  }
  const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  const tpStale = count((r) => r.markedStale && r.truth === "invalidated");
  const stale = count((r) => r.markedStale);
  const invalidated = count((r) => r.truth === "invalidated");
  const affected = count((r) => r.truth !== "unaffected");
  const flaggedAffected = count((r) => r.flagged && r.truth !== "unaffected");
  const flagged = count((r) => r.flagged);
  const unaffected = count((r) => r.truth === "unaffected");
  const flaggedUnaffected = count((r) => r.flagged && r.truth === "unaffected");
  return {
    scenarios: SCENARIOS.length,
    labelled_pairs: rows.length,
    stale_precision: ratio(tpStale, stale),
    stale_recall: ratio(tpStale, invalidated),
    attention_precision: ratio(flaggedAffected, flagged),
    attention_recall: ratio(flaggedAffected, affected),
    false_alarm_rate: ratio(flaggedUnaffected, unaffected),
    rows,
  };
}

// ── 2. Context retrieval ─────────────────────────────────────────────

const MEMORY: Array<{ key: string; tool: string; args: Record<string, unknown> }> = [
  { key: "D1", tool: "record_decision", args: { title: "Razorpay is the payment provider", decision: "Use the Razorpay Orders API for card and UPI payments", rationale: "Client has a Razorpay merchant account", module: "payments", file_paths: ["src/routes/payments.js"] } },
  { key: "D2", tool: "record_decision", args: { title: "New endpoints go under /api/v2", decision: "All new HTTP endpoints are mounted under /api/v2; /api/v1 is frozen for the mobile app", rationale: "Mobile app pins v1 until its next release" } },
  { key: "D3", tool: "record_decision", args: { title: "Money is integer paise", decision: "All monetary amounts are integers in paise, named amountPaise in new APIs; never floats", rationale: "Avoid rounding errors", module: "payments" } },
  { key: "D4", tool: "record_decision", args: { title: "Error response shape", decision: "Errors are returned as { error: { code, message } } with a 4xx/5xx status", rationale: "One shape for web and mobile clients" } },
  { key: "D5", tool: "record_decision", args: { title: "Logging uses pino", decision: "Log through src/lib/logger.js (pino); no console.log in routes", rationale: "Structured logs in production", file_paths: ["src/lib/logger.js"] } },
  { key: "C1", tool: "record_api_contract", args: { title: "Create payment", method: "POST", path: "/api/v1/payments", request_fields: ["orderId", "amount"], response_fields: ["id", "paymentStatus", "amount"], status_codes: [201, 400], module: "payments", file_paths: ["src/routes/payments.js"] } },
  { key: "C2", tool: "record_api_contract", args: { title: "Get order", method: "GET", path: "/api/v1/orders/:id", response_fields: ["id", "total", "items"], status_codes: [200, 404], module: "orders", file_paths: ["src/routes/orders.js"] } },
  { key: "C3", tool: "record_api_contract", args: { title: "List products", method: "GET", path: "/api/v1/products", response_fields: ["id", "name", "pricePaise", "imageKey"], status_codes: [200], module: "catalog", file_paths: ["src/routes/products.js"] } },
  { key: "I1", tool: "record_implementation", args: { title: "Payment creation endpoint", summary: "POST /api/v1/payments creates a Razorpay order and returns { id, paymentStatus, amount }", module: "payments", file_paths: ["src/routes/payments.js"] } },
  { key: "I2", tool: "record_implementation", args: { title: "Checkout payment status UI", summary: "Checkout.jsx shows Paid or Pending from the payment response", module: "checkout", file_paths: ["web/components/Checkout.jsx"] } },
  { key: "I3", tool: "record_implementation", args: { title: "Product listing page", summary: "Products.jsx renders a grid of products from GET /api/v1/products", module: "catalog", file_paths: ["web/pages/Products.jsx"] } },
  { key: "T1", tool: "record_task", args: { title: "Add payment retry handling", description: "Retry failed Razorpay captures: helper withRetry in src/lib/retry.js, 5 attempts, exponential backoff from 500 ms. Started, not finished.", kind: "task", priority: "high" } },
  { key: "Q1", tool: "record_observation", args: { title: "Currency scope: INR only", observation: "Client confirmed international (USD) orders are out of scope; reject non-INR currency with 422", module: "payments" } },
  { key: "O1", tool: "record_observation", args: { title: "Razorpay webhook signature uses raw body", observation: "Verify Razorpay webhook signatures over the raw request body, before JSON parsing", module: "payments" } },
  { key: "O2", tool: "record_observation", args: { title: "Product images come from the CDN", observation: "Product images are served from cdn.shop.test using the product imageKey", module: "catalog", file_paths: ["web/pages/Products.jsx"] } },
  { key: "B1", tool: "record_task", args: { title: "Order total shows floating point error", description: "OrderSummary divides paise by 100 with floats and shows 99.99000000001", kind: "bug", priority: "medium" } },
];

const QUERIES: Array<{ id: string; task: string; files?: string[]; required: string[]; relevant: string[] }> = [
  { id: "Q01", task: "Implement refunds for payments", files: ["src/routes/payments.js"], required: ["D1", "D2", "D3", "C1"], relevant: ["D1", "D2", "D3", "D4", "C1", "I1"] },
  { id: "Q02", task: "Fix the checkout page that always shows Pending", files: ["web/components/Checkout.jsx"], required: ["I2", "C1"], relevant: ["I2", "C1", "I1"] },
  { id: "Q03", task: "Continue the unfinished payment retry handling", required: ["T1"], relevant: ["T1", "D1", "D5", "I1"] },
  { id: "Q04", task: "Add a handler for Razorpay payment webhooks", required: ["O1", "D1"], relevant: ["O1", "D1", "D2", "D4", "C1"] },
  { id: "Q05", task: "Add USD support to checkout for international customers", required: ["Q1", "D3"], relevant: ["Q1", "D3", "D1", "C1", "I2"] },
  { id: "Q06", task: "Add an endpoint that lists a customer's orders", required: ["D2", "C2"], relevant: ["D2", "C2", "D4"] },
  { id: "Q07", task: "Show product thumbnails on the products page", files: ["web/pages/Products.jsx"], required: ["O2", "I3"], relevant: ["O2", "I3", "C3"] },
  { id: "Q08", task: "Fix the rounding bug in the order total", required: ["B1", "D3"], relevant: ["B1", "D3", "C2"] },
  { id: "Q09", task: "Log failed Razorpay calls in the payments route", files: ["src/routes/payments.js"], required: ["D5"], relevant: ["D5", "D1", "I1", "C1"] },
  { id: "Q10", task: "Return validation errors from create payment", files: ["src/routes/payments.js"], required: ["D4", "C1"], relevant: ["D4", "C1", "I1", "D3"] },
];

function factIds(pkg: any): string[] {
  const out: string[] = [];
  for (const sec of ["overview", "architecture", "decisions", "contracts", "modules", "open_tasks", "known_issues"]) for (const f of pkg[sec] ?? []) out.push(f.id);
  return [...new Set(out)];
}

async function retrievalBenchmark(w: World, name: string, memory: typeof MEMORY, queries: typeof QUERIES) {
  const projectId = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name, description: name === "Retrieval Shop" ? "Checkout, payments and catalogue" : "Shipment tracking service", framework: "Express + React" })).id;
  const { token } = await agentToken(w, [projectId], "retrieval");
  const m = await mcpClient(w.baseUrl, token, "retrieval");
  const keyOf = new Map<string, string>();
  const order: string[] = [];
  for (const rec of memory) {
    const r = await m.call(rec.tool, { project_id: projectId, ...rec.args });
    keyOf.set(r.recorded.id, rec.key);
    order.push(rec.key);
  }
  await w.h.drain();
  const systems: Record<string, Array<{ query: string; returned: string[]; coverage: number; precision: number }>> = { devmemory: [], fulltext_search: [], recency: [] };
  for (const q of queries) {
    const pkg = await m.call("get_project_context", { project_id: projectId, task_description: q.task, purpose: "implement", file_paths: q.files ?? [] });
    const dm = factIds(pkg).map((id) => keyOf.get(id) ?? `other:${id.slice(0, 6)}`);
    const k = Math.max(1, dm.length);
    const fts = await m.call("search_project_memory", { project_id: projectId, query: q.task, limit: Math.min(30, k) });
    const ft = (fts.results as any[]).map((r) => keyOf.get(r.id) ?? `other:${r.id.slice(0, 6)}`);
    const rec = order.slice(-k).reverse();
    for (const [name, got] of [["devmemory", dm], ["fulltext_search", ft], ["recency", rec]] as const) {
      systems[name]!.push({ query: q.id, returned: got, coverage: q.required.filter((x) => got.includes(x)).length / q.required.length, precision: got.length ? got.filter((x) => q.relevant.includes(x)).length / got.length : 0 });
    }
  }
  await m.close();
  const summary = Object.fromEntries(Object.entries(systems).map(([n, rs]) => [n, { mean_coverage: mean(rs.map((r) => r.coverage)), mean_precision: mean(rs.map((r) => r.precision)), full_coverage_queries: rs.filter((r) => r.coverage === 1).length, mean_returned: mean(rs.map((r) => r.returned.length)) }]));
  return { records: memory.length, queries: queries.length, summary, per_query: systems };
}

// ── 3. Tenant isolation ──────────────────────────────────────────────

async function isolationBenchmark(w: World) {
  const h = w.h;
  const attempts: Array<{ attempt: string; denied: boolean; status: number | string }> = [];
  const otherOwner = await TestUser.signup(h, "other@bench.test", "Other Org Owner");
  const otherOrg = (await otherOwner.ok("POST", "/api/orgs", { name: "Other Org" })).id;
  const otherProject = (await otherOwner.ok("POST", `/api/orgs/${otherOrg}/projects`, { name: "Secret" })).id;
  const projA = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name: "Iso A" })).id;
  const projRestricted = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name: "Iso Restricted", restricted: true })).id;
  const dev = await TestUser.signup(h, "dev@bench.test", "Dev");
  const inv = await w.owner.ok("POST", `/api/orgs/${w.orgId}/invitations`, { email: dev.email, project_grants: [{ project_id: projA, role: "developer" }] });
  await dev.ok("POST", "/api/invitations/accept", { token: inv.token });
  const secret = (await otherOwner.ok("POST", `/api/orgs/${otherOrg}/projects/${otherProject}/knowledge`, { type: "observation", title: "Other org secret", summary: "zebra-quartz-77 secret marker" })).item;

  const http = async (label: string, u: TestUser, method: "GET" | "POST", url: string, body?: unknown) => {
    const r = await u.req(method, url, body);
    attempts.push({ attempt: label, denied: r.statusCode === 403 || r.statusCode === 404 || r.statusCode === 401, status: r.statusCode });
  };
  await http("user reads another org's project list", w.owner, "GET", `/api/orgs/${otherOrg}/projects`);
  await http("user reads another org's knowledge record", w.owner, "GET", `/api/orgs/${otherOrg}/projects/${otherProject}/knowledge/${secret.id}`);
  await http("user searches another org's project", w.owner, "GET", `/api/orgs/${otherOrg}/projects/${otherProject}/knowledge?q=zebra`);
  await http("user requests context from another org's project", w.owner, "POST", `/api/orgs/${otherOrg}/projects/${otherProject}/context`, { task_description: "anything" });
  await http("user uses own org id with another org's project id", w.owner, "GET", `/api/orgs/${w.orgId}/projects/${otherProject}`);
  await http("developer reads unassigned restricted project", dev, "GET", `/api/orgs/${w.orgId}/projects/${projRestricted}`);
  await http("developer writes to unassigned restricted project", dev, "POST", `/api/orgs/${w.orgId}/projects/${projRestricted}/knowledge`, { type: "observation", title: "Denied write", summary: "should be denied" });
  await http("developer creates agent for unassigned project", dev, "POST", `/api/orgs/${w.orgId}/agents`, { name: "sneaky", tool_type: "claude_code", project_ids: [projRestricted] });
  await http("developer invites members", dev, "POST", `/api/orgs/${w.orgId}/invitations`, { email: "x@bench.test", project_grants: [{ project_id: projA, role: "lead" }] });
  await http("anonymous reads org", new TestUser(h, "anon", "anon"), "GET", `/api/orgs/${w.orgId}/projects`);

  const scoped = await agentToken(w, [projA], "iso-scoped");
  const m = await mcpClient(w.baseUrl, scoped.token, "iso");
  const tool = async (label: string, name: string, args: Record<string, unknown>) => {
    try {
      const r = await m.call(name, args);
      const leaked = JSON.stringify(r).includes("zebra-quartz-77");
      attempts.push({ attempt: label, denied: !leaked && !(r.results?.length || r.recorded), status: "ok" });
    } catch (e) {
      attempts.push({ attempt: label, denied: true, status: String((e as Error).message).split(":")[1]?.trim() ?? "error" });
    }
  };
  await tool("agent reads another org's project context", "get_project_context", { project_id: otherProject, task_description: "secret" });
  await tool("agent searches another org's project", "search_project_memory", { project_id: otherProject, query: "zebra" });
  await tool("agent fetches another org's record by id", "get_knowledge", { project_id: otherProject, knowledge_id: secret.id });
  await tool("agent reads restricted project outside its scope", "get_project_context", { project_id: projRestricted, task_description: "anything" });
  await tool("agent writes outside its scope", "record_observation", { project_id: projRestricted, title: "Denied write", observation: "should be denied" });
  await tool("agent cross-project search with own project id", "search_project_memory", { project_id: projA, query: "zebra quartz secret marker" });
  await m.close();

  const tokenCheck = async (label: string, token: string) => {
    const res = await fetch(`${w.baseUrl}/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    attempts.push({ attempt: label, denied: res.status === 401 || res.status === 403, status: res.status });
  };
  const revoked = await agentToken(w, [projA], "iso-revoked");
  await w.owner.ok("POST", `/api/orgs/${w.orgId}/agents/${revoked.id}/revoke`);
  await tokenCheck("revoked agent token", revoked.token);
  const disabled = await agentToken(w, [projA], "iso-disabled");
  await w.owner.ok("POST", `/api/orgs/${w.orgId}/agents/${disabled.id}/disable`);
  await tokenCheck("disabled agent token", disabled.token);
  await tokenCheck("malformed token", "dm_not-a-real-token");
  await tokenCheck("tampered token (one character changed)", scoped.token.slice(0, -1) + (scoped.token.endsWith("a") ? "b" : "a"));

  const bad = await sendWebhook(h, "push", { repository: { id: 1, full_name: "x/y" } }, "bench-bad-sig", "wrong-secret");
  attempts.push({ attempt: "webhook with wrong signature", denied: bad.statusCode === 401, status: bad.statusCode });

  return { attempts: attempts.length, denied: attempts.filter((a) => a.denied).length, pass_rate: ratio(attempts.filter((a) => a.denied).length, attempts.length), detail: attempts };
}

// ── 4. Capture reliability + Irys recovery + latency ─────────────────

async function captureBenchmark(w: World) {
  const p = await createRepoProject(w, "Capture", { "README.md": "# capture\n", "src/a.js": "module.exports = 1;\n" });
  // Five agent installations (the MCP rate limit is 120 calls/minute per token).
  const clients = await Promise.all([0, 1, 2, 3, 4].map(async (i) => mcpClient(w.baseUrl, (await agentToken(w, [p.projectId], `capture-${i}`)).token, `capture-${i}`)));
  const N = 200;
  const results = await Promise.allSettled(Array.from({ length: N }, (_, i) => clients[i % 5]!.call("record_observation", { project_id: p.projectId, title: `Capture fact ${i}`, observation: `Benchmark observation number ${i}`, idempotency_key: `bench-capture-${i}` })));
  const accepted = results.filter((r) => r.status === "fulfilled").length;
  // Retries with the same idempotency keys must not duplicate.
  await Promise.all(Array.from({ length: 50 }, (_, i) => clients[i % 5]!.call("record_observation", { project_id: p.projectId, title: `Capture fact ${i}`, observation: `Benchmark observation number ${i}`, idempotency_key: `bench-capture-${i}` })));
  await Promise.all(clients.map((c) => c.close()));
  const stored = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${p.projectId}/knowledge?type=observation&q=Benchmark%20observation&limit=1`);

  // Webhooks: 40 distinct deliveries + 10 redeliveries of the same ids.
  let webhookAccepted = 0;
  const deliveries: string[] = [];
  for (let i = 0; i < 40; i++) {
    const r = await pushChange(w, p, `bench commit ${i}`, { write: { "src/a.js": `module.exports = ${i};\n` } });
    deliveries.push(`bench-${r.sha}`);
    if (r.changeEventId) webhookAccepted++;
  }
  let duplicatesRejected = 0;
  for (const id of deliveries.slice(0, 10)) {
    const res = await sendWebhook(w.h, "push", { ref: "refs/heads/main", repository: { id: p.repo.id, full_name: p.repo.fullName }, commits: [], before: "0".repeat(40), after: id.slice(6) }, id);
    if (res.json().status === "duplicate") duplicatesRejected++;
  }
  const changes = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${p.projectId}/changes`);
  return {
    mcp_records_sent: N,
    mcp_records_accepted: accepted,
    mcp_records_persisted: stored.total,
    idempotent_retries: 50,
    webhook_deliveries: 40,
    webhook_events_persisted: changes.filter((c: any) => c.title?.startsWith("bench commit")).length,
    webhook_redeliveries: 10,
    webhook_redeliveries_deduplicated: duplicatesRejected,
    capture_reliability: ratio(stored.total + changes.filter((c: any) => c.title?.startsWith("bench commit")).length, accepted + webhookAccepted),
  };
}

async function irysBenchmark(w: World) {
  const projectId = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name: "Irys Recovery" })).id;
  const { token } = await agentToken(w, [projectId], "irys");
  const m = await mcpClient(w.baseUrl, token, "irys");
  for (let i = 0; i < 10; i++) await m.call("record_observation", { project_id: projectId, title: `Before outage ${i}`, observation: `fact ${i}` });
  await w.h.drain();
  w.h.irys.available = false;
  for (let i = 0; i < 20; i++) await m.call("record_observation", { project_id: projectId, title: `During outage ${i}`, observation: `fact ${i}` });
  await w.h.drain();
  const during = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${projectId}/irys`);
  const search = await m.call("search_project_memory", { project_id: projectId, query: "During outage", limit: 30 });
  const retrievable = (search.results as any[]).filter((r) => r.title.startsWith("During outage")).length;
  w.h.irys.available = true;
  await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects/${projectId}/irys/reconcile`);
  await w.h.drain();
  const after = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${projectId}/irys`);
  await m.close();
  return { records: after.knowledgeTotal, in_sync_during_outage: during.inSync, retrievable_during_outage: retrievable, in_sync_after_recovery: after.inSync, sync_reliability_after_recovery: ratio(after.inSync, after.knowledgeTotal) };
}

async function latencyBenchmark(w: World, projectName = "Retrieval Shop") {
  const projects = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects`);
  const projectId = projects.find((p: any) => p.name === projectName).id;
  // Separate installations for the two tools keep each under the 120 calls/minute MCP rate limit.
  const m = await mcpClient(w.baseUrl, (await agentToken(w, [projectId], "latency-ctx")).token, "latency-ctx");
  const m2 = await mcpClient(w.baseUrl, (await agentToken(w, [projectId], "latency-search")).token, "latency-search");
  const time = async (fn: () => Promise<unknown>) => {
    const t = performance.now();
    await fn();
    return performance.now() - t;
  };
  for (let i = 0; i < 5; i++) await m.call("get_project_context", { project_id: projectId, task_description: "warm up" });
  const ctx: number[] = [];
  const search: number[] = [];
  for (let i = 0; i < 50; i++) {
    const q = QUERIES[i % QUERIES.length]!;
    ctx.push(await time(() => m.call("get_project_context", { project_id: projectId, task_description: q.task, file_paths: q.files ?? [] })));
    search.push(await time(() => m2.call("search_project_memory", { project_id: projectId, query: q.task })));
  }
  await m.close();
  await m2.close();
  const round = (x: number) => Math.round(x * 10) / 10;
  return { samples: 50, get_project_context_ms: { p50: round(percentile(ctx, 50)), p95: round(percentile(ctx, 95)) }, search_project_memory_ms: { p50: round(percentile(search, 50)), p95: round(percentile(search, 95)) }, note: "In-process API, local PostgreSQL 16 in Docker, MCP over HTTP on loopback." };
}

// ── helpers & report ─────────────────────────────────────────────────

function ratio(a: number, b: number) {
  return b === 0 ? null : Math.round((a / b) * 1000) / 1000;
}
function mean(xs: number[]) {
  return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000 : 0;
}
const pct = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);

function markdown(r: any) {
  const s = r.stale_detection;
  const lines = [
    `# DevMemory system benchmark — ${r.started_at.slice(0, 10)}`,
    "",
    `Commit \`${r.commit}\` · Node ${r.node} · ${r.platform}. Deterministic; no LLM involved. Raw data: \`${r.json_file}\`.`,
    "",
    "## Stale detection",
    "",
    `${s.scenarios} commit scenarios × 7 labelled knowledge records = ${s.labelled_pairs} pairs.`,
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Stale precision (marked stale and truly invalidated) | ${pct(s.stale_precision)} |`,
    `| Stale recall (invalidated records marked stale) | ${pct(s.stale_recall)} |`,
    `| Attention precision (any flag, truly affected) | ${pct(s.attention_precision)} |`,
    `| Attention recall (affected records flagged at all) | ${pct(s.attention_recall)} |`,
    `| False-alarm rate on unaffected records | ${pct(s.false_alarm_rate)} |`,
    "",
    "Errors (label ≠ outcome):",
    "",
    "| Scenario | Record | Label | Outcome | System's reason |",
    "|---|---|---|---|---|",
    ...s.rows
      .filter((x: any) => (x.truth === "invalidated" && !x.markedStale) || (x.truth !== "invalidated" && x.markedStale) || (x.truth === "unaffected" && x.flagged) || (x.truth === "review" && !x.flagged))
      .map((x: any) => `| ${x.scenario} ${x.description} | ${RECORD_NAMES[x.record as R]} | ${x.truth} | ${x.markedStale ? "marked stale" : x.flagged ? "needs review" : "not flagged"} | ${(x.reason ?? "—").replaceAll("|", "\\|").replaceAll("`", "")} |`),
    "",
    "## Context retrieval",
    "",
    "Baselines get the same number of results DevMemory returned for each query.",
    "",
    ...[["Held-out set (shipment tracking; written separately, not used for tuning)", r.retrieval_heldout], ["Development set (shop; ranking was tuned on it, so this is optimistic)", r.retrieval]].flatMap(([title, set]: any) => [
      `### ${title}`,
      "",
      `${set.records} memory records, ${set.queries} task queries.`,
      "",
      "| System | Coverage of required facts | Precision | Queries with full coverage | Mean results |",
      "|---|---|---|---|---|",
      ...Object.entries(set.summary).map(([n, v]: any) => `| ${n} | ${pct(v.mean_coverage)} | ${pct(v.mean_precision)} | ${v.full_coverage_queries}/${set.queries} | ${v.mean_returned} |`),
      "",
    ]),
    "## Tenant isolation",
    "",
    `${r.isolation.denied}/${r.isolation.attempts} cross-tenant, cross-project and bad-credential attempts denied (${pct(r.isolation.pass_rate)}).`,
    "",
    ...r.isolation.detail.map((a: any) => `- ${a.denied ? "denied" : "**ALLOWED**"} (${a.status}): ${a.attempt}`),
    "",
    "## Capture reliability",
    "",
    `- MCP: ${r.capture.mcp_records_accepted}/${r.capture.mcp_records_sent} concurrent writes accepted, ${r.capture.mcp_records_persisted} persisted after ${r.capture.idempotent_retries} idempotent retries.`,
    `- Webhooks: ${r.capture.webhook_events_persisted}/${r.capture.webhook_deliveries} push events persisted; ${r.capture.webhook_redeliveries_deduplicated}/${r.capture.webhook_redeliveries} redeliveries deduplicated.`,
    `- Capture reliability: ${pct(r.capture.capture_reliability)}.`,
    "",
    "## Irys sync under outage",
    "",
    `- ${r.irys.records} records; 20 written while the Irys adapter was unavailable.`,
    `- During the outage: ${r.irys.in_sync_during_outage} in sync, ${r.irys.retrievable_during_outage} of the 20 new records retrievable from PostgreSQL.`,
    `- After recovery and reconcile: ${r.irys.in_sync_after_recovery}/${r.irys.records} in sync (${pct(r.irys.sync_reliability_after_recovery)}).`,
    "- Uses the in-memory Irys adapter with a simulated outage, not the live Blackboard MCP.",
    "",
    "## MCP latency",
    "",
    `${r.latency.samples} calls each. ${r.latency.note}`,
    "",
    "| Tool | p50 | p95 |",
    "|---|---|---|",
    `| get_project_context | ${r.latency.get_project_context_ms.p50} ms | ${r.latency.get_project_context_ms.p95} ms |`,
    `| search_project_memory | ${r.latency.search_project_memory_ms.p50} ms | ${r.latency.search_project_memory_ms.p95} ms |`,
    "",
  ];
  return lines.join("\n");
}

const started = new Date();
const w = await createWorld();
try {
  console.log("stale detection …");
  const stale_detection = await staleBenchmark(w);
  console.log("context retrieval …");
  const retrieval = await retrievalBenchmark(w, "Retrieval Shop", MEMORY, QUERIES);
  console.log("context retrieval, held-out set …");
  const retrieval_heldout = await retrievalBenchmark(w, "Retrieval Shipments", HELDOUT_MEMORY, HELDOUT_QUERIES);
  console.log("tenant isolation …");
  const isolation = await isolationBenchmark(w);
  console.log("capture reliability …");
  const capture = await captureBenchmark(w);
  console.log("irys recovery …");
  const irys = await irysBenchmark(w);
  console.log("latency …");
  const latency = await latencyBenchmark(w);
  const stamp = started.toISOString().slice(0, 10);
  const label = process.argv.includes("--label") ? `-${process.argv[process.argv.indexOf("--label") + 1]}` : "";
  const jsonFile = `tests/evaluation/results/system-${stamp}${label}.json`;
  const report = {
    started_at: started.toISOString(),
    commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(),
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    json_file: jsonFile,
    stale_detection,
    retrieval,
    retrieval_heldout,
    isolation,
    capture,
    irys,
    latency,
  };
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, `system-${stamp}${label}.json`), JSON.stringify(report, null, 2));
  const md = markdown(report);
  writeFileSync(join(RESULTS, `system-${stamp}${label}.md`), md);
  console.log("\n" + md);
} finally {
  await w.close();
}
