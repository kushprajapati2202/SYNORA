import { describe, expect, it } from "vitest";
import { classifyFile, detectRoutes, extractPatchSignals, mentionedIdentifiers, parseManifests } from "../src/analysis.js";
import { layersConnect, recordLayers, scopeTokens } from "../src/changes.js";
import { signGithubPayload, verifyGithubSignature, generateAgentToken, hashPassword, verifyPassword } from "../src/crypto.js";
import { backoffMs } from "../src/outbox.js";
import { redact } from "../src/audit.js";
import { normalizePush } from "../src/github.js";

describe("classifyFile", () => {
  it.each([
    ["src/routes/payments.js", "api_route"],
    ["app/api/payments/route.ts", "api_route"],
    ["db/migrations/001_init.sql", "db_migration"],
    ["src/models/payment.ts", "db_model"],
    ["web/components/Checkout.tsx", "frontend"],
    ["src/routes/payments.test.js", "test"],
    [".github/workflows/ci.yml", "ci"],
    ["docs/architecture.md", "docs"],
    ["openapi.yaml", "api_schema"],
  ])("%s → %s", (path, cat) => expect(classifyFile(path)).toBe(cat));
});

describe("extractPatchSignals", () => {
  it("detects a renamed response field", () => {
    const s = extractPatchSignals([
      { path: "src/routes/payments.js", status: "modified", additions: 1, deletions: 1, binary: false, patch: "@@ -3 +3 @@\n-  res.json({ id, status: payment.state, amount });\n+  res.json({ id, paymentStatus: payment.state, amount });" },
    ]);
    expect(s.removedKeys).toEqual(["status"]);
    expect(s.addedKeys).toEqual(["paymentStatus"]);
  });
  it("detects removed routes and ignores binary files", () => {
    const s = extractPatchSignals([
      { path: "a.js", status: "modified", additions: 1, deletions: 1, binary: false, patch: "-router.post('/api/v1/pay', h)\n+router.post('/api/v2/pay', h)" },
      { path: "logo.png", status: "modified", additions: 0, deletions: 0, binary: true, patch: "-status: x" },
    ]);
    expect(s.removedRoutes).toEqual(["/api/v1/pay"]);
    expect(s.removedKeys).toEqual([]);
  });
  const mod = (path: string, patch: string) => ({ path, status: "modified" as const, additions: 1, deletions: 1, binary: false, patch });
  it("ignores names a declaration introduces (local variables)", () => {
    const s = extractPatchSignals([mod("src/routes/payments.js", "-  const payment = await create({ amount: 1 });\n-  res.json({ id: payment.id });\n+  const rzOrder = await create({ amount: 1 });\n+  res.json({ id: rzOrder.id });")]);
    expect(s.removedKeys).toEqual([]);
  });
  it("detects request inputs read through req.body and destructuring", () => {
    const a = extractPatchSignals([mod("src/routes/payments.js", "-  create({ amount: req.body.amount });\n+  create({ amount: req.body.amountPaise });")]);
    expect(a.removedRequestFields).toEqual(["amount"]);
    expect(a.addedRequestFields).toEqual(["amountPaise"]);
    expect(a.origins.amount).toEqual(["src/routes/payments.js"]);
    const b = extractPatchSignals([mod("src/users.ts", "-  const { name, email } = req.body;\n+  const { fullName, email } = req.body;")]);
    expect(b.removedRequestFields).toEqual(["name"]);
  });
  it("reads schema changes from migrations and schema files", () => {
    const added = (patch: string) => extractPatchSignals([{ path: "db/migrations/002.sql", status: "added", additions: 1, deletions: 0, binary: false, patch }]);
    expect(added("+alter table orders rename column total to total_paise;").removedColumns).toEqual(["total"]);
    expect(added("+ALTER TABLE invoices DROP COLUMN IF EXISTS due_date;").removedColumns).toEqual(["due_date"]);
    expect(added("+alter table invoices add column currency text not null default 'INR';").removedColumns).toEqual([]);
    expect(added("+alter table invoices add column currency text;").addedColumns).toEqual(["currency"]);
    const edited = extractPatchSignals([mod("db/schema.sql", "-create table orders (id uuid primary key, total integer not null);\n+create table orders (id uuid primary key, total_paise integer not null);")]);
    expect(edited.removedColumns).toEqual(["total"]);
    const knex = extractPatchSignals([{ path: "migrations/003_rename.js", status: "added", additions: 1, deletions: 0, binary: false, patch: "+  t.renameColumn('total', 'total_paise');" }]);
    expect(knex.removedColumns).toEqual(["total"]);
  });
  it("matches identifiers as whole words only", () => {
    expect(mentionedIdentifiers('{"response_fields":["id","status"]}', ["status"])).toEqual(["status"]);
    expect(mentionedIdentifiers("paymentStatus is returned", ["status"])).toEqual([]);
  });
});

describe("change scoping", () => {
  it("extracts domain words from paths and module names", () => {
    expect(scopeTokens("web/components/OrderSummary.jsx")).toEqual(["order", "summary"]);
    expect(scopeTokens("src/routes/payments.js")).toEqual(["payment"]);
    expect(scopeTokens("orders")).toEqual(["order"]);
  });
  it("connects layers along the data flow only", () => {
    const L = (...x: Array<"api" | "db" | "frontend" | "other">) => new Set(x);
    expect(layersConnect(L("api"), L("db"))).toBe(false);
    expect(layersConnect(L("db"), L("frontend"))).toBe(false);
    expect(layersConnect(L("db"), L("api"))).toBe(true);
    expect(layersConnect(L("api"), L("frontend"))).toBe(true);
    expect(layersConnect(L("other"), L("db"))).toBe(true);
    expect(layersConnect(L("api"), L())).toBe(true);
  });
  it("derives a record's layers from its type and files", () => {
    expect([...recordLayers("observation", ["db/migrations/"])]).toEqual(["db"]);
    expect([...recordLayers("api_contract", [])]).toEqual(["api"]);
  });
});

describe("detectRoutes", () => {
  it("finds Express routes and response fields", () => {
    const r = detectRoutes("src/routes/payments.js", "router.post('/api/v1/payments', async (req, res) => {\n  res.status(201).json({ id: p.id, status: p.state, amount: p.amount });\n});");
    expect(r).toEqual([{ method: "POST", path: "/api/v1/payments", file: "src/routes/payments.js", responseFields: ["id", "status", "amount"] }]);
  });
  it("finds Next.js app router handlers", () => {
    expect(detectRoutes("app/api/orders/route.ts", "export async function GET() {}\nexport async function POST() {}").map((r) => `${r.method} ${r.path}`)).toEqual(["GET /api/orders", "POST /api/orders"]);
  });
});

describe("parseManifests", () => {
  it("detects frameworks and scripts without reading values", () => {
    const m = parseManifests({ "package.json": JSON.stringify({ dependencies: { express: "1", razorpay: "1" }, scripts: { test: "vitest" } }) });
    expect(m.frameworks).toEqual(expect.arrayContaining(["Express", "Razorpay"]));
    expect(m.scripts.test).toBe("vitest");
  });
});

describe("webhook signatures", () => {
  it("accepts a valid signature and rejects tampering", () => {
    const body = JSON.stringify({ a: 1 });
    const sig = signGithubPayload(body, "s3cret");
    expect(verifyGithubSignature(body, sig, "s3cret")).toBe(true);
    expect(verifyGithubSignature(body + " ", sig, "s3cret")).toBe(false);
    expect(verifyGithubSignature(body, sig, "other")).toBe(false);
    expect(verifyGithubSignature(body, undefined, "s3cret")).toBe(false);
    expect(verifyGithubSignature(body, sig, "")).toBe(false);
  });
});

describe("credentials", () => {
  it("agent tokens are high-entropy with a public prefix and only the hash is stored", () => {
    const t = generateAgentToken();
    expect(t.token).toMatch(/^dm_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{40,}$/);
    expect(t.token.startsWith(`dm_${t.prefix}_`)).toBe(true);
    expect(t.hash).toHaveLength(64);
    expect(t.hash).not.toContain(t.token);
  });
  it("hashes and verifies passwords", async () => {
    const h = await hashPassword("a-long-password");
    expect(await verifyPassword("a-long-password", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await verifyPassword("x", null)).toBe(false);
  });
  it("redacts secrets from audit metadata", () => {
    const r = redact({ token: "abc", nested: { password: "p", ok: "dm_abcdefgh_" + "x".repeat(30) } }) as any;
    expect(r.token).toBe("[redacted]");
    expect(r.nested.password).toBe("[redacted]");
    expect(r.nested.ok).toBe("dm_[redacted]");
  });
});

describe("outbox backoff", () => {
  it("grows exponentially with jitter and is capped", () => {
    expect(backoffMs(1, () => 0)).toBe(500);
    expect(backoffMs(4, () => 1)).toBe(8_000);
    expect(backoffMs(30, () => 1)).toBe(600_000);
  });
});

describe("normalizePush", () => {
  it("rejects malformed payloads and bounds untrusted fields", () => {
    expect(normalizePush({})).toBeNull();
    const n = normalizePush({ ref: "refs/heads/main", after: "A".repeat(40), before: "not-a-sha", repository: { id: 7, full_name: "o/r" }, commits: [{ id: "x", message: "m".repeat(5000), added: ["a", 1] }] })!;
    expect(n.headSha).toBe("a".repeat(40));
    expect(n.beforeSha).toBeNull();
    expect(n.commits[0]!.message.length).toBe(1000);
    expect(n.commits[0]!.added).toEqual(["a"]);
  });
});
