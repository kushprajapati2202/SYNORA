/**
 * The semantic (language model) stage of change analysis, with a scripted reviewer:
 * it may add reviews the deterministic stage missed, only marks records stale in
 * assertive mode, never clears a deterministic flag, and a failing model leaves the
 * deterministic result intact.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { TextCompleter } from "@devmemory/core";
import { agentToken, createRepoProject, createWorld, mcpClient, pushChange, type World } from "../evaluation/world.js";

type Verdict = { verdict: "invalidated" | "review" | "unaffected"; confidence: number; reason: string };

/** A reviewer that answers from the record titles it finds in the prompt. */
function scripted(byTitle: Record<string, Verdict>, calls: { n: number } = { n: 0 }): TextCompleter {
  return {
    name: "scripted",
    async complete(prompt: string) {
      calls.n++;
      const block = prompt.slice(prompt.indexOf("<untrusted-records>") + "<untrusted-records>".length, prompt.indexOf("</untrusted-records>"));
      const records = JSON.parse(block) as Array<{ id: string; title: string }>;
      const judgements = records.map((r) => ({ id: r.id, ...(byTitle[r.title] ?? { verdict: "unaffected", confidence: 0.9, reason: "not related" }) }));
      return { text: JSON.stringify({ judgements }), costUsd: 0.001 };
    },
  };
}

const FILES = {
  "src/routes/users.js": "const router = require('express').Router();\nrouter.patch('/api/users/me', async (req, res) => {\n  const user = await db.users.update(req.user.id, { displayName: req.body.displayName });\n  res.json({ id: user.id, displayName: user.displayName });\n});\nmodule.exports = router;\n",
  "src/routes/orders.js": "const router = require('express').Router();\nrouter.get('/api/orders/:id', async (req, res) => {\n  const order = await db.orders.find(req.params.id);\n  res.json({ id: order.id, status: order.status });\n});\nmodule.exports = router;\n",
};
const PUT_CHANGE = { write: { "src/routes/users.js": FILES["src/routes/users.js"].replace("router.patch(", "router.put(") } };
const RENAME_CHANGE = { write: { "src/routes/orders.js": FILES["src/routes/orders.js"].replace("status: order.status", "orderStatus: order.status") } };

async function setup(w: World, name: string) {
  const p = await createRepoProject(w, name, FILES);
  const { token } = await agentToken(w, [p.projectId], `agent-${name}`);
  const m = await mcpClient(w.baseUrl, token, `s-${name}`);
  const user = (await m.call("record_api_contract", { project_id: p.projectId, title: "Update current user", method: "PATCH", path: "/api/users/me", request_fields: ["displayName"], response_fields: ["id", "displayName"], module: "users", file_paths: ["src/routes/users.js"] })).recorded.id as string;
  const order = (await m.call("record_api_contract", { project_id: p.projectId, title: "Get order", method: "GET", path: "/api/orders/:id", response_fields: ["id", "status"], module: "orders", file_paths: ["src/routes/orders.js"] })).recorded.id as string;
  await m.close();
  return { p, user, order };
}

async function impactsFor(w: World, projectId: string, changeEventId: string, knowledgeId: string) {
  const detail = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${projectId}/changes/${changeEventId}`);
  return (detail.impacts as any[]).filter((i) => i.knowledge.id === knowledgeId).map((i) => i.impact);
}

async function statusOf(w: World, projectId: string, id: string) {
  return (await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${projectId}/knowledge/${id}`)).item.status as string;
}

describe("semantic review stage", () => {
  let w: World | undefined;
  afterEach(async () => {
    await w?.close();
    w = undefined;
  });

  it("advisory: adds a review for what the deterministic stage missed, without marking it stale", async () => {
    w = await createWorld({ semantic: { completer: scripted({ "Update current user": { verdict: "invalidated", confidence: 0.95, reason: "The route now uses PUT, not PATCH." } }), options: { mode: "advisory" } } });
    const { p, user } = await setup(w, "advisory");
    const { changeEventId } = await pushChange(w, p, "PATCH → PUT", PUT_CHANGE);
    const impacts = await impactsFor(w, p.projectId, changeEventId, user);
    const semantic = impacts.find((i) => i.kind === "semantic");
    expect(semantic?.impactStatus).toBe("needs_review");
    expect(semantic?.reason).toContain("PUT");
    expect(await statusOf(w, p.projectId, user)).not.toBe("stale");
  });

  it("assertive: a confident 'invalidated' verdict marks a code claim stale", async () => {
    w = await createWorld({ semantic: { completer: scripted({ "Update current user": { verdict: "invalidated", confidence: 0.95, reason: "The route now uses PUT, not PATCH." } }), options: { mode: "assertive" } } });
    const { p, user } = await setup(w, "assertive");
    const { changeEventId } = await pushChange(w, p, "PATCH → PUT", PUT_CHANGE);
    const impacts = await impactsFor(w, p.projectId, changeEventId, user);
    expect(impacts.find((i) => i.kind === "semantic")?.impactStatus).toBe("possible_impact");
    expect(await statusOf(w, p.projectId, user)).toBe("stale");
  });

  it("never clears a deterministic stale flag when the model disagrees", async () => {
    w = await createWorld({ semantic: { completer: scripted({ "Get order": { verdict: "unaffected", confidence: 0.95, reason: "Looks cosmetic." } }), options: { mode: "assertive" } } });
    const { p, order } = await setup(w, "disagree");
    const { changeEventId } = await pushChange(w, p, "rename status", RENAME_CHANGE);
    const impacts = await impactsFor(w, p.projectId, changeEventId, order);
    expect(impacts.some((i) => i.impactStatus === "possible_impact" && i.kind === "stale")).toBe(true);
    expect(impacts.some((i) => i.kind === "semantic")).toBe(false);
    expect(await statusOf(w, p.projectId, order)).toBe("stale");
    // The model's dissent sits next to the git flag for the reviewer.
    const flag = impacts.find((i) => i.kind === "stale");
    expect(flag.evidence.ai).toMatchObject({ model: "scripted", verdict: "unaffected", reason: "Looks cosmetic." });
  });

  it("records the model's agreement on a git flag and the review summary on the change", async () => {
    w = await createWorld({ semantic: { completer: scripted({ "Get order": { verdict: "invalidated", confidence: 0.9, reason: "status was renamed to orderStatus." } }), options: { mode: "advisory" } } });
    const { p, order } = await setup(w, "agree");
    const { changeEventId } = await pushChange(w, p, "rename status", RENAME_CHANGE);
    const impacts = await impactsFor(w, p.projectId, changeEventId, order);
    expect(impacts.filter((i) => i.kind === "semantic")).toHaveLength(0);
    expect(impacts.find((i) => i.kind === "stale").evidence.ai).toMatchObject({ verdict: "invalidated", confidence: 0.9 });
    const detail = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${p.projectId}/changes/${changeEventId}`);
    expect(detail.event.analysis.semantic_review).toMatchObject({ provider: "scripted", mode: "advisory", confirmations: 1, added_reviews: 0 });
  });

  it("keeps the deterministic result when the model fails", async () => {
    const failing: TextCompleter = { name: "down", complete: async () => Promise.reject(new Error("model unavailable")) };
    w = await createWorld({ semantic: { completer: failing, options: { mode: "assertive" } } });
    const { p, order } = await setup(w, "failing");
    const { changeEventId } = await pushChange(w, p, "rename status", RENAME_CHANGE);
    const impacts = await impactsFor(w, p.projectId, changeEventId, order);
    expect(impacts.some((i) => i.impactStatus === "possible_impact")).toBe(true);
  });

  it("skips docs-only changes without calling the model", async () => {
    const calls = { n: 0 };
    w = await createWorld({ semantic: { completer: scripted({}, calls), options: { mode: "advisory" } } });
    const { p } = await setup(w, "docs");
    const { changeEventId } = await pushChange(w, p, "docs", { write: { "README.md": "# Users\n" } });
    expect(calls.n).toBe(0);
    const detail = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${p.projectId}/changes/${changeEventId}`);
    expect(detail.event.analysis.semantic_review).toEqual({ provider: "scripted", mode: "advisory", skipped: "docs or tests only" });
  });
});
