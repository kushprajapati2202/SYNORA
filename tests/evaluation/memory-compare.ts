/**
 * Hands-on comparison of agent memory stores over MCP, on one workload.
 *
 *   npm run bench:memory            (needs the test database, like the other benchmarks; uvx for Basic Memory)
 *
 * Stores (each started as its real MCP server; nothing is mocked):
 *   irys-blackboard  @iqidis/blackboard-mcp (Irys Stateful Swarms Blackboard), local files
 *   mcp-memory       @modelcontextprotocol/server-memory, the reference knowledge-graph memory server, a JSONL file
 *   basic-memory     basic-memory (Python), Markdown notes + SQLite index
 *   devmemory        this project, over its MCP endpoint (in-process stack on the test database)
 *
 * Workload: 20 project facts (decisions, API contracts, implementations, tasks) and 10 developer
 * tasks with the facts each one needs. Every fact's title starts with its key (F01…F20), so a
 * result is matched to a fact the same way for every store.
 *
 * Measured per store: write latency; whether a task finds its facts (as a whole sentence, and by
 * one keyword); what a retried write does; what two processes writing at once leave behind;
 * whether the data survives a restart. For DevMemory also: a code change that renames a field
 * the memory describes, and an agent asking for a project it was not given.
 *
 * Results: tests/evaluation/results/memory-compare-<date>.{json,md}
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { agentToken, createRepoProject, createWorld, mcpClient, percentile, pushChange, type World } from "./world.js";

const MEMORY_PKG = "@modelcontextprotocol/server-memory@2.2.4";
const BASIC_PKG = "basic-memory==1.1.0";

// ── Workload ─────────────────────────────────────────────────────────

type Kind = "decision" | "convention" | "contract" | "implementation" | "task" | "bug" | "question";
interface Fact { key: string; kind: Kind; title: string; text: string; module: string; files: string[]; contract?: { method: "GET" | "POST"; path: string; request?: string[]; response?: string[] } }

const FACTS: Fact[] = [
  { key: "F01", kind: "decision", title: "Razorpay is the payment provider", text: "Use the Razorpay Orders API for card and UPI payments; the client already has a Razorpay merchant account.", module: "payments", files: ["src/routes/payments.js"] },
  { key: "F02", kind: "decision", title: "Payment amounts are in rupees", text: "The payments API takes and returns amount in rupees (499.50); only the Razorpay call converts to paise.", module: "payments", files: ["src/routes/payments.js"] },
  { key: "F03", kind: "contract", title: "Create payment", text: "POST /api/v1/payments takes orderId and amount and returns id, status and amount. JWT required.", module: "payments", files: ["src/routes/payments.js"], contract: { method: "POST", path: "/api/v1/payments", request: ["orderId", "amount"], response: ["id", "status", "amount"] } },
  { key: "F04", kind: "contract", title: "Get order", text: "GET /api/v1/orders/:id returns id, total and items; total includes discounts.", module: "orders", files: ["src/routes/orders.js"], contract: { method: "GET", path: "/api/v1/orders/:id", response: ["id", "total", "items"] } },
  { key: "F05", kind: "implementation", title: "Checkout payment status UI", text: "Checkout.jsx reads payment.status from the create-payment response to show Paid or Pending.", module: "checkout", files: ["web/components/Checkout.jsx"] },
  { key: "F06", kind: "decision", title: "Tenant isolation with PostgreSQL row-level security", text: "Every tenant table has an organization_id column and an RLS policy; the app connects as a non-owner role.", module: "database", files: ["db/policies.sql"] },
  { key: "F07", kind: "decision", title: "Sessions are httpOnly cookies", text: "Web sessions use an httpOnly, SameSite=Lax cookie that expires after 7 days; no tokens in localStorage.", module: "auth", files: ["src/auth/session.js"] },
  { key: "F08", kind: "contract", title: "Log in", text: "POST /api/v1/auth/login takes email and password and sets the session cookie.", module: "auth", files: ["src/routes/auth.js"], contract: { method: "POST", path: "/api/v1/auth/login", request: ["email", "password"], response: ["user"] } },
  { key: "F09", kind: "task", title: "Add payment retry handling", text: "Retry failed Razorpay captures with exponential backoff, at most 5 attempts.", module: "payments", files: ["src/routes/payments.js"] },
  { key: "F10", kind: "question", title: "Currency for international orders", text: "The client has not confirmed whether USD orders are in scope; do not add multi-currency yet.", module: "payments", files: [] },
  { key: "F11", kind: "bug", title: "Order total off by one paisa with discounts", text: "Percentage discounts are rounded per item, so the order total can differ by one paisa from the invoice.", module: "orders", files: ["src/services/pricing.js"] },
  { key: "F12", kind: "decision", title: "Transactional email through Amazon SES", text: "All customer emails go through Amazon SES; templates live in emails/ and are rendered with MJML.", module: "notifications", files: ["emails/"] },
  { key: "F13", kind: "implementation", title: "Order confirmation email job", text: "workers/email.js sends the order confirmation after payment succeeds, using the order_confirmed template.", module: "notifications", files: ["workers/email.js"] },
  { key: "F14", kind: "decision", title: "Product images on S3 behind CloudFront", text: "Product images are uploaded to the S3 bucket shop-media and served through CloudFront; never from the API.", module: "catalog", files: ["src/services/media.js"] },
  { key: "F15", kind: "contract", title: "List products", text: "GET /api/v1/products?category= returns products with cursor pagination (next_cursor, limit up to 50).", module: "catalog", files: ["src/routes/products.js"], contract: { method: "GET", path: "/api/v1/products", request: ["category", "cursor", "limit"], response: ["items", "next_cursor"] } },
  { key: "F16", kind: "decision", title: "React Query for server state", text: "The storefront keeps server data in React Query; no Redux. Client-only state uses useState.", module: "web", files: ["web/"] },
  { key: "F17", kind: "convention", title: "API error shape", text: "Every API error responds with { error: { code, message } } and an HTTP status; codes are SCREAMING_SNAKE_CASE.", module: "api", files: [] },
  { key: "F18", kind: "task", title: "Rate limit the login endpoint", text: "Limit login attempts to 10 per minute per IP and lock the account for 15 minutes after 20 failures.", module: "auth", files: ["src/routes/auth.js"] },
  { key: "F19", kind: "implementation", title: "Inventory reservation at checkout", text: "src/services/inventory.js reserves stock for 15 minutes when checkout starts and releases it on timeout.", module: "checkout", files: ["src/services/inventory.js"] },
  { key: "F20", kind: "decision", title: "Feature flags in LaunchDarkly", text: "New storefront features ship behind LaunchDarkly flags named shop.<feature>; remove a flag within 30 days.", module: "web", files: [] },
];

interface Task { id: string; task: string; keyword: string; needs: string[] }
const TASKS: Task[] = [
  { id: "T1", task: "Build the checkout page that shows whether the payment went through", keyword: "checkout", needs: ["F05", "F03"] },
  { id: "T2", task: "Which payment provider do we use and in what unit are amounts sent?", keyword: "payment", needs: ["F01", "F02"] },
  { id: "T3", task: "Add pagination to the product listing endpoint", keyword: "products", needs: ["F15"] },
  { id: "T4", task: "Send a shipping notification email to the customer", keyword: "email", needs: ["F12", "F13"] },
  { id: "T5", task: "Harden the login endpoint against brute force attacks", keyword: "login", needs: ["F18", "F08"] },
  { id: "T6", task: "How should API errors be returned to the client?", keyword: "error", needs: ["F17"] },
  { id: "T7", task: "Fix the order total rounding issue with discounts", keyword: "rounded", needs: ["F11", "F04"] },
  { id: "T8", task: "Add a new tenant table with proper data isolation", keyword: "tenant", needs: ["F06"] },
  { id: "T9", task: "Retry failed payment captures", keyword: "retry", needs: ["F09"] },
  { id: "T10", task: "Where do we store product images?", keyword: "images", needs: ["F14"] },
];
const K = 5;
const TWO_WRITER_TRIALS = 3;
const keysIn = (s: string) => [...new Set(s.match(/\bF\d{2}\b/g) ?? [])];

// ── Store interface ──────────────────────────────────────────────────

interface Store {
  name: string;
  version: string;
  write(f: Fact): Promise<void>;
  /** The same write sent again, as a client does after a timeout (with the store's retry key, if it has one). */
  retry(f: Fact): Promise<void>;
  /** Fact keys of the top results, best first. */
  search(q: string): Promise<string[]>;
  count(): Promise<number>;
  restart(): Promise<void>;
  /** Two processes (or sessions) on the same store write 10 facts each at the same time; returns facts left afterwards. */
  twoWriters(): Promise<{ expected: number; found: number }>;
  close(): Promise<void>;
}

async function stdio(command: string, args: string[], env: Record<string, string>, cwd?: string) {
  const client = new Client({ name: "memory-compare", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command, args, cwd, env: { PATH: process.env.PATH ?? "", ...env }, stderr: "ignore" }));
  const call = async (name: string, args: Record<string, unknown>): Promise<{ text: string; json: any }> => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 });
    const text = ((r.content as Array<{ type: string; text?: string }>) ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
    if (r.isError) throw new Error(`${name}: ${text.slice(0, 300)}`);
    // Prefer the JSON text the tool returned; some servers wrap it differently in structuredContent.
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = (r as any).structuredContent ?? null; }
    return { text, json };
  };
  return { call, close: () => client.close() };
}
type Conn = Awaited<ReturnType<typeof stdio>>;

const extra = (i: number): Fact => ({ key: `W${String(i).padStart(2, "0")}`, kind: "implementation", title: `Concurrent write ${i}`, text: `Written by a parallel writer, item ${i}.`, module: "bench", files: [`bench/w${i}.js`] });
async function parallelWriters(a: (f: Fact) => Promise<void>, b: (f: Fact) => Promise<void>) {
  await Promise.all([
    (async () => { for (let i = 1; i <= 10; i++) await a(extra(i)); })(),
    (async () => { for (let i = 11; i <= 20; i++) await b(extra(i)); })(),
  ]);
}

// ── Irys Stateful Swarms Blackboard ──────────────────────────────────

function blackboardCommand() {
  const require = createRequire(import.meta.url);
  return { command: process.execPath, args: [join(dirname(require.resolve("@iqidis/blackboard-mcp/package.json")), "dist", "index.js")] };
}
const BB_TYPE: Record<Kind, string> = { decision: "strategy", convention: "strategy", contract: "observation", implementation: "observation", task: "gap", bug: "gap", question: "gap" };

async function blackboardStore(): Promise<Store> {
  const dir = mkdtempSync(join(tmpdir(), "mc-bb-"));
  const { command, args } = blackboardCommand();
  const start = (d = dir) => stdio(command, args, { CLAUDE_PROJECT_DIR: d, BLACKBOARD_MCP_OUTPUT: "json", HOME: d }, d);
  let c = await start();
  const board = (await c.call("bb_create", { task: "Shop Platform project memory" })).json.blackboard_id as string;
  const add = (conn: Conn, id: string, f: Fact, worker = "bench") =>
    conn.call("bb_add_entries", { blackboard_id: id, worker_id: worker, entries: [{ type: BB_TYPE[f.kind], label: `${f.key} · ${f.title}`.slice(0, 60), content: `${f.key} · ${f.title}. ${f.text}`, confidence: 0.8, tags: [f.module] }] });
  const total = async (conn: Conn, id: string) => (await conn.call("bb_get_state", { blackboard_id: id, max_entries: 1 })).json.summary.total_entries as number;
  return {
    name: "irys-blackboard",
    version: "@iqidis/blackboard-mcp 0.2.4",
    write: async (f) => void (await add(c, board, f)),
    retry: async (f) => void (await add(c, board, f)), // no client-supplied key exists
    search: async (q) => {
      const r = await c.call("bb_search", { blackboard_id: board, query: q, max_results: K, context_chars: 80 });
      return (r.json?.entry_results ?? []).flatMap((e: unknown) => keysIn(JSON.stringify(e))).slice(0, K);
    },
    count: () => total(c, board),
    restart: async () => { await c.close(); c = await start(); },
    twoWriters: async () => {
      const d = mkdtempSync(join(tmpdir(), "mc-bb2-"));
      const a = await start(d);
      const id = (await a.call("bb_create", { task: "two writers" })).json.blackboard_id as string;
      const b = await start(d);
      await parallelWriters((f) => add(a, id, f, "writer-a").then(() => undefined), (f) => add(b, id, f, "writer-b").then(() => undefined));
      await a.close(); await b.close();
      const r = await start(d);
      const found = await total(r, id);
      await r.close();
      return { expected: 20, found };
    },
    close: () => c.close(),
  };
}

// ── MCP reference memory server (knowledge graph in a JSONL file) ────

async function mcpMemoryStore(): Promise<Store> {
  const dir = mkdtempSync(join(tmpdir(), "mc-mem-"));
  const start = (file = join(dir, "memory.jsonl")) => stdio("npx", ["-y", MEMORY_PKG], { MEMORY_FILE_PATH: file, HOME: process.env.HOME ?? dir });
  let c = await start();
  const add = (conn: Conn, f: Fact) => conn.call("create_entities", { entities: [{ name: `${f.key} ${f.title}`, entityType: f.kind, observations: [f.text, `module: ${f.module}`, ...f.files.map((p) => `file: ${p}`)] }] });
  const total = async (conn: Conn) => ((await conn.call("read_graph", {})).json?.entities ?? []).length as number;
  return {
    name: "mcp-memory",
    version: MEMORY_PKG,
    write: async (f) => void (await add(c, f)),
    retry: async (f) => void (await add(c, f)), // the entity name is the key: a repeat is skipped
    search: async (q) => {
      const r = await c.call("search_nodes", { query: q, limit: K });
      return (r.json?.entities ?? []).flatMap((e: { name: string }) => keysIn(e.name)).slice(0, K);
    },
    count: () => total(c),
    restart: async () => { await c.close(); c = await start(); },
    twoWriters: async () => {
      const file = join(mkdtempSync(join(tmpdir(), "mc-mem2-")), "memory.jsonl");
      const a = await start(file), b = await start(file);
      await parallelWriters((f) => add(a, f).then(() => undefined), (f) => add(b, f).then(() => undefined));
      await a.close(); await b.close();
      const r = await start(file);
      const found = await total(r);
      await r.close();
      return { expected: 20, found };
    },
    close: () => c.close(),
  };
}

// ── Basic Memory (Markdown notes + SQLite) ───────────────────────────

async function basicMemoryStore(): Promise<Store> {
  const root = mkdtempSync(join(tmpdir(), "mc-basic-"));
  // The embedding model is downloaded once into a shared cache, so no run pays for the download.
  const cache = join(tmpdir(), "mc-basic-model-cache");
  const start = (home = root) => {
    mkdirSync(join(home, "home"), { recursive: true });
    return stdio("uvx", ["--from", BASIC_PKG, "basic-memory", "mcp"], { HOME: join(home, "home"), BASIC_MEMORY_HOME: join(home, "notes"), XDG_CACHE_HOME: cache, HF_HOME: join(cache, "hf"), FASTEMBED_CACHE_PATH: join(cache, "fastembed") });
  };
  const project = "main"; // the project Basic Memory creates in BASIC_MEMORY_HOME
  {
    const warmHome = mkdtempSync(join(tmpdir(), "mc-basic-warm-"));
    const warm = await start(warmHome);
    await warm.call("bm_write", { project, identifier: "warm.md", title: "Warm up", content: "# Warm up\n\nLoads the search model.\n", output_format: "json" });
    await warm.call("bm_search", { project, query: "load the search model", page_size: 1, output_format: "json" });
    await warm.close();
  }
  let c = await start();
  const body = (f: Fact) => `# ${f.key} ${f.title}\n\n${f.text}\n\n- [${f.kind}] ${f.text} #${f.module}\n${f.files.map((p) => `- [file] ${p}`).join("\n")}\n`;
  const add = (conn: Conn, f: Fact) => conn.call("bm_write", { project, identifier: `memory/${f.key.toLowerCase()}.md`, title: `${f.key} ${f.title}`, content: body(f), note_type: f.kind, tags: [f.module], output_format: "json" });
  const total = async (conn: Conn) => (await conn.call("bm_list", { project, path: "memory", page_size: 100, output_format: "json" })).json?.total as number;
  return {
    name: "basic-memory",
    version: BASIC_PKG.replace("==", " "),
    write: async (f) => void (await add(c, f)),
    retry: async (f) => { await add(c, f).catch(() => undefined); }, // the file path is the key: a repeat is refused unless overwrite
    search: async (q) => {
      const r = await c.call("bm_search", { project, query: q, page_size: K, output_format: "json" });
      return (r.json?.results ?? []).flatMap((x: { title: string }) => keysIn(x.title)).slice(0, K);
    },
    count: () => total(c),
    restart: async () => { await c.close(); c = await start(); },
    twoWriters: async () => {
      const home = mkdtempSync(join(tmpdir(), "mc-basic2-"));
      const a = await start(home);
      await total(a).catch(() => 0); // let the first process create the project before the second starts
      const b = await start(home);
      await parallelWriters((f) => add(a, f).then(() => undefined), (f) => add(b, f).then(() => undefined));
      await a.close(); await b.close();
      const r = await start(home);
      const found = await total(r);
      await r.close();
      return { expected: 20, found };
    },
    close: () => c.close(),
  };
}

// ── DevMemory (this project) over MCP ────────────────────────────────

async function devmemoryStore(w: World): Promise<Store & { extras(): Promise<Record<string, unknown>> }> {
  const projectId = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name: "Shop Platform (compare)", description: "Checkout, payments and orders" })).id as string;
  const { token } = await agentToken(w, [projectId], "compare agent");
  let m = await mcpClient(w.baseUrl, token, "compare-1");
  const add = async (conn: typeof m, pid: string, f: Fact, key?: string) => {
    const common = { project_id: pid, title: `${f.key} ${f.title}`, module: f.module, file_paths: f.files.length ? f.files : undefined, idempotency_key: key ?? `compare-${pid}-${f.key}` };
    if (f.kind === "decision" || f.kind === "convention") return conn.call("record_decision", { ...common, decision: f.text });
    if (f.kind === "contract") return conn.call("record_api_contract", { ...common, method: f.contract!.method, path: f.contract!.path, description: f.text, request_fields: f.contract!.request, response_fields: f.contract!.response });
    if (f.kind === "implementation") return conn.call("record_implementation", { ...common, file_paths: f.files, summary: f.text });
    return conn.call("record_task", { ...common, kind: f.kind === "task" ? "task" : f.kind, description: f.text, priority: "medium" });
  };
  const total = async (pid: string) => (await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${pid}/knowledge?limit=50`)).total as number;
  return {
    name: "devmemory",
    version: "this repository",
    write: async (f) => void (await add(m, projectId, f)),
    retry: async (f) => void (await add(m, projectId, f)),
    search: async (q) => {
      const pkg = await m.call("get_project_context", { project_id: projectId, task_description: q });
      const facts = ["overview", "architecture", "decisions", "contracts", "modules", "open_tasks", "known_issues"].flatMap((s) => pkg[s] as Array<{ title: string; score: number }>);
      return facts.sort((a, b) => b.score - a.score).flatMap((f) => keysIn(f.title)).slice(0, K);
    },
    count: () => total(projectId),
    restart: async () => { await m.close(); m = await mcpClient(w.baseUrl, token, "compare-2"); },
    twoWriters: async () => {
      const pid = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name: "Two writers" })).id as string;
      const t1 = (await agentToken(w, [pid], "writer a")).token, t2 = (await agentToken(w, [pid], "writer b")).token;
      const a = await mcpClient(w.baseUrl, t1, "writer-a"), b = await mcpClient(w.baseUrl, t2, "writer-b");
      await parallelWriters((f) => add(a, pid, f).then(() => undefined), (f) => add(b, pid, f).then(() => undefined));
      await a.close(); await b.close();
      return { expected: 20, found: await total(pid) };
    },
    extras: async () => {
      // A code change renames a field a contract describes: does the next agent hear about it?
      const files = { "src/routes/payments.js": "router.post('/api/v1/payments', async (req, res) => {\n  res.status(201).json({ id: p.id, status: p.status, amount: p.amount });\n});\n" };
      const p = await createRepoProject(w, "Stale check", files);
      const { token: t } = await agentToken(w, [p.projectId], "stale agent");
      const s = await mcpClient(w.baseUrl, t, "stale");
      await s.call("record_api_contract", { project_id: p.projectId, title: "Create payment", method: "POST", path: "/api/v1/payments", response_fields: ["id", "status", "amount"], file_paths: ["src/routes/payments.js"] });
      await pushChange(w, p, "Rename status to paymentStatus", { write: { "src/routes/payments.js": files["src/routes/payments.js"].replace("status: p.status", "paymentStatus: p.status") } });
      const ctx = await s.call("get_project_context", { project_id: p.projectId, task_description: "Show the payment status on the checkout page" });
      const warned = (ctx.warnings as Array<{ message: string }>).some((x) => /Create payment/.test(x.message));
      // An agent installed for one project asks for another.
      let denied = false;
      try {
        await m.call("get_project_context", { project_id: p.projectId, task_description: "anything" });
      } catch {
        denied = true;
      }
      await s.close();
      return { stale_warning_after_rename: warned, other_project_denied: denied };
    },
    close: () => m.close(),
  };
}

// ── Runner ───────────────────────────────────────────────────────────

interface Result {
  store: string;
  version: string;
  error?: string;
  write_ms?: { p50: number; p95: number };
  search_ms?: { p50: number };
  sentence?: { found_any: number; recall: number };
  keyword?: { found_any: number; recall: number };
  per_task?: Record<string, { sentence: string[]; keyword: string[] }>;
  retry?: { before: number; after: number; duplicate: boolean };
  restart?: { before: number; after: number; survived: boolean };
  two_writers?: Array<{ expected: number; found: number | null; error?: string }>;
  extras?: Record<string, unknown>;
}

async function measure(make: () => Promise<Store & { extras?(): Promise<Record<string, unknown>> }>): Promise<Result> {
  let s: Awaited<ReturnType<typeof make>> | undefined;
  const out: Partial<Result> = {};
  try {
    s = await make();
    out.store = s.name;
    out.version = s.version;
    const wt: number[] = [];
    for (const f of FACTS) {
      const t0 = performance.now();
      await s.write(f);
      wt.push(performance.now() - t0);
    }
    out.write_ms = { p50: Math.round(percentile(wt, 50)), p95: Math.round(percentile(wt, 95)) };
    if (s.name === "basic-memory") {
      // Indexing is asynchronous: wait until the last fact is searchable by its own title (at most 60 s).
      for (let i = 0; i < 30 && !(await s.search(FACTS.at(-1)!.title)).includes(FACTS.at(-1)!.key); i++) await new Promise((r) => setTimeout(r, 2000));
    }

    const st: number[] = [];
    const per: Result["per_task"] = {};
    const score = { sentence: { any: 0, hit: 0 }, keyword: { any: 0, hit: 0 } };
    const totalNeeds = TASKS.reduce((a, t) => a + t.needs.length, 0);
    for (const t of TASKS) {
      const t0 = performance.now();
      const bySentence = await s.search(t.task);
      st.push(performance.now() - t0);
      const byKeyword = await s.search(t.keyword);
      per[t.id] = { sentence: bySentence, keyword: byKeyword };
      for (const [mode, got] of [["sentence", bySentence], ["keyword", byKeyword]] as const) {
        const hits = t.needs.filter((n) => got.includes(n)).length;
        score[mode].hit += hits;
        if (hits) score[mode].any++;
      }
    }
    out.search_ms = { p50: Math.round(percentile(st, 50)) };
    out.sentence = { found_any: score.sentence.any, recall: Math.round((score.sentence.hit / totalNeeds) * 100) };
    out.keyword = { found_any: score.keyword.any, recall: Math.round((score.keyword.hit / totalNeeds) * 100) };
    out.per_task = per;

    const counted = async () => {
      const n = await s!.count();
      if (typeof n !== "number" || Number.isNaN(n)) throw new Error(`${s!.name}: count() returned ${String(n)}`);
      return n;
    };
    const before = await counted();
    await s.retry(FACTS[0]!);
    const after = await counted();
    out.retry = { before, after, duplicate: after > before };

    await s.restart();
    const afterRestart = await counted();
    out.restart = { before: after, after: afterRestart, survived: afterRestart === after };

    out.two_writers = [];
    for (let i = 0; i < TWO_WRITER_TRIALS; i++) {
      try {
        out.two_writers.push(await s.twoWriters());
      } catch (e) {
        out.two_writers.push({ expected: 20, found: null, error: (e as Error).message.slice(0, 200) });
      }
    }
    if (s.extras) out.extras = await s.extras();
  } catch (e) {
    out.error = (e as Error).message.slice(0, 400);
  } finally {
    await s?.close().catch(() => undefined);
  }
  return out as Result;
}

function markdown(results: Result[], date: string) {
  const row = (r: Result) => {
    if (r.error && !r.write_ms) return `| ${r.store ?? "?"} | error: ${r.error} |||||||`;
    return `| **${r.store}** | ${r.write_ms?.p50 ?? "–"} / ${r.write_ms?.p95 ?? "–"} | ${r.sentence ? `${r.sentence.found_any}/10 · ${r.sentence.recall}%` : "–"} | ${r.keyword ? `${r.keyword.found_any}/10 · ${r.keyword.recall}%` : "–"} | ${r.retry ? (r.retry.duplicate ? `duplicate (${r.retry.before}→${r.retry.after})` : "no duplicate") : "–"} | ${r.two_writers ? r.two_writers.map((t) => (t.found === null ? "crash" : `${t.found}/${t.expected}`)).join(", ") : "–"} | ${r.restart ? (r.restart.survived ? "yes" : `no (${r.restart.before}→${r.restart.after})`) : "–"} |${r.error ? ` ⚠ ${r.error}` : ""}`;
  };
  return `# Agent memory stores compared (${date})

Same 20 facts and 10 developer tasks for every store; each store runs as its real MCP server.
"Found" = tasks where at least one needed fact is in the top ${K}; recall = needed facts found in the top ${K}.

| Store | Write ms p50 / p95 | Found by task sentence | Found by one keyword | Retried write | Two writers at once (${TWO_WRITER_TRIALS} trials, facts left of 20) | Survives restart |
|---|---|---|---|---|---|---|
${results.map(row).join("\n")}

Two-writer errors: ${results.flatMap((r) => (r.two_writers ?? []).filter((t) => t.error).map((t) => `${r.store}: ${t.error}`)).join("; ") || "none"}.

Versions: ${results.map((r) => `${r.store}: ${r.version}`).join("; ")}.

DevMemory only (the others have no link to git or to users): ${JSON.stringify(results.find((r) => r.store === "devmemory")?.extras ?? {})}
`;
}

const date = new Date().toISOString().slice(0, 10);
const results: Result[] = [];
results.push(await measure(blackboardStore));
results.push(await measure(mcpMemoryStore));
results.push(await measure(basicMemoryStore));
const w = await createWorld();
try {
  results.push(await measure(() => devmemoryStore(w)));
} finally {
  await w.close();
}
const dir = join(process.cwd(), "tests/evaluation/results");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, `memory-compare-${date}.json`), JSON.stringify({ date, k: K, facts: FACTS.length, tasks: TASKS, results }, null, 2));
writeFileSync(join(dir, `memory-compare-${date}.md`), markdown(results, date));
console.log(markdown(results, date));
process.exit(0);
