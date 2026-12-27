/**
 * Findings from running DevMemory against a real FastAPI repository (fraudgraph-ai):
 *  1. a disconnected repository could never be connected again;
 *  2. renaming a field in one handler marked every contract in the same file stale;
 *  3. the scan kept only 40 routes and ignored FastAPI mount prefixes (include_router / APIRouter);
 *  4. a well-matched reported contract was cut from the context by a verified record sharing one rare word;
 *  5. reverting a commit left the records it had marked stale as stale.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, git, pushPayload, sendWebhook, TestUser, writeFiles, type Harness } from "../support/harness.js";

const ROUTES_IN_BULK = 42;

function healthPy(rulesField: string) {
  return [
    "from fastapi import APIRouter",
    "",
    'router = APIRouter(tags=["health"])',
    "",
    '@router.get("/health")',
    "def health() -> dict:",
    '    return {"status": "ok", "rule_version": RULE_VERSION, "data_loaded": True}',
    "",
    '@router.get("/rules")',
    "def rules() -> dict:",
    `    return {"${rulesField}": RULE_VERSION, "bands": BANDS, "case_min_score": 40}`,
    "",
  ].join("\n");
}

function createFastApiRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "dm-fastapi-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "dev@example.test");
  git(dir, "config", "user.name", "Dev");
  const bulk = ["from fastapi import APIRouter", "", 'router = APIRouter(prefix="/cases")', ""];
  for (let i = 0; i < ROUTES_IN_BULK; i++) bulk.push(`@router.get("/c${i}")`, `def c${i}() -> dict:`, `    return {"id": ${i}}`, "");
  writeFiles(dir, {
    "requirements.txt": "fastapi==0.115.0\nuvicorn==0.30.0\n",
    "backend/main.py": [
      "from fastapi import FastAPI",
      "from backend.api import audit, cases, health",
      "",
      "app = FastAPI()",
      "for module in (audit, cases, health):",
      '    app.include_router(module.router, prefix="/api")',
      "",
      '@app.get("/{full_path:path}")',
      "def spa(full_path: str) -> dict:",
      '    return {"page": full_path}',
      "",
    ].join("\n"),
    "backend/api/health.py": healthPy("rule_version"),
    "backend/api/cases.py": bulk.join("\n"),
    "backend/api/audit.py": ['from fastapi import APIRouter', "", "router = APIRouter()", "", '@router.get("/audit")', "def audit_log() -> dict:", '    return {"items": [], "guardrail_test": 0}', ""].join("\n"),
  });
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "FastAPI skeleton");
  return dir;
}

describe("repository precision (findings from a real FastAPI repository)", () => {
  let h: Harness;
  let owner: TestUser;
  let other: TestUser;
  let orgId: string, projectId: string, repoId: string;
  let otherOrg: string, otherProject: string;
  let dir: string;
  let rulesId: string, healthId: string;
  const repoMeta = { id: 777001, fullName: "acme/fraud-api" };
  const base = () => `/api/orgs/${orgId}/projects/${projectId}`;
  const knowledge = async (id: string) => (await owner.ok("GET", `${base()}/knowledge/${id}`)).item;

  async function push(message: string, files?: Record<string, string>) {
    const before = git(dir, "rev-parse", "HEAD");
    if (files) {
      writeFiles(dir, files);
      git(dir, "commit", "-qam", message);
    }
    const after = git(dir, "rev-parse", "HEAD");
    const full = git(dir, "log", "-1", "--format=%B");
    const res = await sendWebhook(h, "push", pushPayload(repoMeta, dir, before, after, full), `push-${after}`);
    expect(res.statusCode).toBe(202);
    await h.drain();
    return after;
  }

  beforeAll(async () => {
    h = await createHarness();
    dir = createFastApiRepo();
    owner = await TestUser.signup(h, "owner@fraud.test", "Owner");
    other = await TestUser.signup(h, "other@elsewhere.test", "Other Owner");
    orgId = (await owner.ok("POST", "/api/orgs", { name: "Fraud Labs" })).id;
    projectId = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Fraud API" })).id;
    otherOrg = (await other.ok("POST", "/api/orgs", { name: "Elsewhere" })).id;
    otherProject = (await other.ok("POST", `/api/orgs/${otherOrg}/projects`, { name: "Elsewhere API" })).id;
  });
  afterAll(async () => {
    await h?.close();
  });

  it("scans every route (beyond 40) and applies FastAPI mount prefixes", async () => {
    const repo = await owner.ok("POST", `${base()}/repositories`, { full_name: repoMeta.fullName, repo_external_id: String(repoMeta.id), default_branch: "main", local_path: dir });
    repoId = repo.id;
    await h.drain();
    const all: string[] = [];
    for (const q of ["/api/cases/c", "health", "rules", "audit", "full_path"]) {
      const r = await owner.ok("GET", `${base()}/knowledge?type=api_contract&limit=50&q=${encodeURIComponent(q)}`);
      all.push(...r.results.map((k: any) => k.title));
    }
    const titles = new Set(all);
    expect([...titles].filter((t) => t.startsWith("GET /api/cases/c"))).toHaveLength(ROUTES_IN_BULK);
    expect(titles).toContain("GET /api/health");
    expect(titles).toContain("GET /api/rules");
    expect(titles).toContain("GET /api/audit");
    // A route on the app itself is not under the router prefix.
    expect(titles).toContain("GET /{full_path:path}");
    expect([...titles].some((t) => t === "GET /health" || t === "GET /cases/c1")).toBe(false);
  });

  it("a rescan archives route records whose route no longer exists", async () => {
    const lines = git(dir, "show", "HEAD:backend/api/cases.py").split("\n");
    const at = lines.indexOf('@router.get("/c0")');
    lines.splice(at, 4);
    await push("Remove case route c0", { "backend/api/cases.py": lines.join("\n") });
    await owner.ok("POST", `${base()}/repositories/${repoId}/rescan`, {});
    await h.drain();
    const live = await owner.ok("GET", `${base()}/knowledge?type=api_contract&limit=50&q=${encodeURIComponent("/api/cases/c0")}`);
    expect(live.results.map((k: any) => k.title)).not.toContain("GET /api/cases/c0");
    const archived = await owner.ok("GET", `${base()}/knowledge?type=api_contract&status=archived&limit=50`);
    expect(archived.results.map((k: any) => k.title)).toContain("GET /api/cases/c0");
  });

  it("context keeps a well-matched reported contract next to a verified record sharing a rare word", async () => {
    rulesId = (await owner.ok("POST", `${base()}/knowledge`, { type: "api_contract", title: "Get risk rules", summary: "GET /api/rules returns rule_version, bands and case_min_score", content: { method: "GET", path: "/api/rules", response_fields: ["rule_version", "bands", "case_min_score"] }, file_paths: ["backend/api/health.py"], module: "health" })).item.id;
    healthId = (await owner.ok("POST", `${base()}/knowledge`, { type: "api_contract", title: "Health check", summary: "GET /api/health returns status, rule_version and data_loaded", content: { method: "GET", path: "/api/health", response_fields: ["status", "rule_version", "data_loaded"] }, file_paths: ["backend/api/health.py"], module: "health" })).item.id;
    expect((await knowledge(rulesId)).status).not.toBe("verified");
    const ctx = await owner.ok("POST", `${base()}/context`, { task_description: "Write tests for the rules endpoint" });
    expect(ctx.contracts.map((c: any) => c.title)).toContain("Get risk rules");
  });

  it("the context cut compares relevance, not trust: a matched stale contract is kept with its warning", async () => {
    const pid = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Retrieval only" })).id;
    const kb = `/api/orgs/${orgId}/projects/${pid}/knowledge`;
    const create = async (body: Record<string, unknown>) => (await owner.ok("POST", kb, body)).item.id as string;
    // One verified record shares the task's rarest word ("tests") and nothing else.
    const audit = await create({ type: "api_contract", title: "GET /audit", summary: "Returns items and guardrail_test counts", content: { method: "GET", path: "/audit" } });
    await owner.ok("POST", `${kb}/${audit}/transition`, { status: "verified", reason: "checked against the code" });
    // "rules" is common in this project, so it weighs little.
    for (const t of ["Risk rules are deterministic", "Tune the rules on new data", "Rules run before Gemini explains", "Document the rules bands", "Rules version is shown in settings"]) await create({ type: "observation", title: t, summary: t });
    const target = await create({ type: "api_contract", title: "Get risk rules", summary: "GET /api/rules returns the active rules", content: { method: "GET", path: "/api/rules" } });
    await owner.ok("POST", `${kb}/${target}/transition`, { status: "stale", reason: "a rename touched it" });
    const ctx = await owner.ok("POST", `/api/orgs/${orgId}/projects/${pid}/context`, { task_description: "Write tests for the rules endpoint" });
    expect(ctx.contracts.map((c: any) => c.title)).toEqual(expect.arrayContaining(["GET /audit", "Get risk rules"]));
    expect(ctx.warnings.some((w: any) => w.knowledge_id === target && w.status === "stale")).toBe(true);
  });

  it("a field renamed in one handler makes only that endpoint's contract stale", async () => {
    const healthBefore = (await knowledge(healthId)).status;
    await push("Rename rule_version to rules_version in /api/rules", { "backend/api/health.py": healthPy("rules_version") });
    const rules = await knowledge(rulesId);
    expect(rules.status).toBe("stale");
    expect(rules.staleReason).toMatch(/rule_version/);
    expect((await knowledge(healthId)).status).toBe(healthBefore);
    // An agent about to work on that endpoint gets the stale contract with a warning: low trust ranks
    // it lower but must not cut it from the package in favour of a record sharing one rare word.
    const ctx = await owner.ok("POST", `${base()}/context`, { task_description: "Write tests for the rules endpoint" });
    expect(ctx.contracts.map((c: any) => c.title)).toContain("Get risk rules");
    expect(ctx.warnings.some((w: any) => w.knowledge_id === rulesId && w.status === "stale")).toBe(true);
    const impacts = await owner.ok("GET", `${base()}/impacts`);
    const list = impacts.items ?? impacts.results ?? impacts;
    expect(list.filter((i: any) => (i.knowledgeId ?? i.impact?.knowledgeId) === healthId && ["possible_impact", "needs_review"].includes(i.impactStatus ?? i.impact?.impactStatus))).toHaveLength(0);
  });

  it("reverting that commit restores the record and resolves the impact", async () => {
    git(dir, "revert", "--no-edit", "HEAD");
    const sha = await push("revert");
    const rules = await knowledge(rulesId);
    expect(rules.status).not.toBe("stale");
    const d = await owner.ok("GET", `${base()}/knowledge/${rulesId}`);
    expect(d.versions[0].changeReason).toMatch(new RegExp(`${sha.slice(0, 7)} reverted`));
    const impacts = await owner.ok("GET", `${base()}/impacts`);
    const list = impacts.items ?? impacts.results ?? impacts;
    const open = list.filter((i: any) => (i.knowledgeId ?? i.impact?.knowledgeId) === rulesId && ["possible_impact", "needs_review", "confirmed_impact"].includes(i.impactStatus ?? i.impact?.impactStatus));
    expect(open).toHaveLength(0);
  });

  it("a disconnected repository can be connected again, keeping its row and history", async () => {
    await owner.ok("DELETE", `${base()}/repositories/${repoId}`);
    const again = await owner.ok("POST", `${base()}/repositories`, { full_name: repoMeta.fullName, repo_external_id: String(repoMeta.id), default_branch: "main", local_path: dir });
    expect(again.id).toBe(repoId);
    expect(again.status).toBe("active");
    expect(again.webhook.secret).toBeTruthy();
    // While it is connected, nobody else can connect it.
    expect((await other.req("POST", `/api/orgs/${otherOrg}/projects/${otherProject}/repositories`, { full_name: repoMeta.fullName, repo_external_id: String(repoMeta.id), default_branch: "main", local_path: dir })).statusCode).toBe(409);
    const changes = await owner.ok("GET", `${base()}/changes`);
    expect((changes.items ?? changes.results ?? changes).length).toBeGreaterThan(0);
  });

  it("after a disconnect another organisation can connect it, and webhooks go to the live connection", async () => {
    await owner.ok("DELETE", `${base()}/repositories/${repoId}`);
    const theirs = await other.ok("POST", `/api/orgs/${otherOrg}/projects/${otherProject}/repositories`, { full_name: repoMeta.fullName, repo_external_id: String(repoMeta.id), default_branch: "main", local_path: dir });
    expect(theirs.id).not.toBe(repoId);
    await h.drain();
    const before = git(dir, "rev-parse", "HEAD");
    writeFiles(dir, { "README.md": "# Fraud API\n" });
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "Add readme");
    const after = git(dir, "rev-parse", "HEAD");
    const res = await sendWebhook(h, "push", pushPayload(repoMeta, dir, before, after, "Add readme"), `push-${after}`, theirs.webhook.secret);
    expect(res.statusCode).toBe(202);
    const mine = await owner.ok("GET", `${base()}/changes`);
    expect((mine.items ?? mine.results ?? mine).some((c: any) => c.title === "Add readme")).toBe(false);
    const ours = await other.ok("GET", `/api/orgs/${otherOrg}/projects/${otherProject}/changes`);
    expect((ours.items ?? ours.results ?? ours).some((c: any) => c.title === "Add readme")).toBe(true);
  });
});
