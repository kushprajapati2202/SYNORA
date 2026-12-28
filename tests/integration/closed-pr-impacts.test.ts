/**
 * Review items from code that will never land are closed: a pull request closed without merging,
 * or a deleted branch, resolves the advisory impacts it raised, and nothing on the default branch.
 */
import { afterEach, describe, expect, it } from "vitest";
import { pushPayload, sendWebhook } from "../support/harness.js";
import { agentToken, createRepoProject, createWorld, mcpClient, pushChange, type World } from "../evaluation/world.js";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const git = (dir: string, ...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
const FILES = {
  "src/routes/plan.js": "const router = require('express').Router();\nrouter.post('/api/plan', async (req, res) => {\n  res.json({ status: 'ok', mealPlan: [] });\n});\nmodule.exports = router;\n",
  "src/routes/users.js": "const router = require('express').Router();\nrouter.get('/api/users/me', async (req, res) => res.json({ id: req.user.id, displayName: req.user.displayName }));\nmodule.exports = router;\n",
};

async function setup(w: World, name: string) {
  const p = await createRepoProject(w, name, FILES);
  const { token } = await agentToken(w, [p.projectId], `agent-${name}`);
  const m = await mcpClient(w.baseUrl, token, `s-${name}`);
  const plan = (await m.call("record_api_contract", { project_id: p.projectId, title: "Generate meal plan", method: "POST", path: "/api/plan", response_fields: ["status", "mealPlan"], module: "plan", file_paths: ["src/routes/plan.js"] })).recorded.id as string;
  const users = (await m.call("record_api_contract", { project_id: p.projectId, title: "Current user", method: "GET", path: "/api/users/me", response_fields: ["id", "displayName"], module: "users", file_paths: ["src/routes/users.js"] })).recorded.id as string;
  await m.close();
  return { p, plan, users };
}

/** Commit on a feature branch and deliver the push; returns the sha. */
async function pushBranch(w: World, dir: string, repo: { id: number; fullName: string }, branch: string, file: string, content: string) {
  const before = git(dir, "rev-parse", "HEAD");
  git(dir, "checkout", "-q", "-B", branch);
  writeFileSync(join(dir, file), content);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", `Change ${file} on ${branch}`);
  const after = git(dir, "rev-parse", "HEAD");
  const payload = { ...pushPayload(repo, dir, before, after, `Change ${file} on ${branch}`), ref: `refs/heads/${branch}` };
  const res = await sendWebhook(w.h, "push", payload, `branch-${after}`);
  expect(res.statusCode).toBe(202);
  await w.h.drain();
  git(dir, "checkout", "-q", "main");
  return { before, after };
}

function prPayload(repo: { id: number; fullName: string }, n: number, action: string, head: { ref: string; sha: string }, baseSha: string, merged = false) {
  return {
    action,
    repository: { id: repo.id, full_name: repo.fullName },
    pull_request: { number: n, title: `PR ${n}`, merged, head: { ref: head.ref, sha: head.sha }, base: { ref: "main", sha: baseSha }, html_url: `https://github.com/${repo.fullName}/pull/${n}`, user: { login: "dev-a" }, updated_at: new Date().toISOString() },
  };
}

async function openImpacts(w: World, projectId: string) {
  const r = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${projectId}/impacts`);
  return (r.impacts ?? r.items ?? r) as Array<{ impact: { id: string; impactStatus: string; reviewNote: string | null }; knowledge: { id: string; status: string } }>;
}

describe("advisory review items from abandoned work", () => {
  let w: World | undefined;
  afterEach(async () => {
    await w?.close();
    w = undefined;
  });

  it("closing a pull request without merging resolves only its own review items", async () => {
    w = await createWorld();
    const { p, plan, users } = await setup(w, "closed-pr");
    // Default-branch change that touches the users route: its item must survive.
    await pushChange(w, p, "Rename displayName to name", { write: { "src/routes/users.js": FILES["src/routes/users.js"].replace("displayName: req.user.displayName", "name: req.user.displayName") } });
    const { before, after } = await pushBranch(w, p.dir, p.repo, "feature/servings", "src/routes/plan.js", FILES["src/routes/plan.js"].replace("mealPlan: []", "mealPlan: [], servings: 2"));
    const opened = await sendWebhook(w.h, "pull_request", prPayload(p.repo, 7, "opened", { ref: "feature/servings", sha: after }, before), "pr-7-opened");
    expect(opened.statusCode).toBe(202);
    await w.h.drain();

    const beforeClose = await openImpacts(w, p.projectId);
    expect(beforeClose.some((i) => i.knowledge.id === plan)).toBe(true);
    expect(beforeClose.some((i) => i.knowledge.id === users)).toBe(true);

    const closed = await sendWebhook(w.h, "pull_request", prPayload(p.repo, 7, "closed", { ref: "feature/servings", sha: after }, before), "pr-7-closed");
    expect(closed.json().reason).toMatch(/closed without merge; closed \d+ open review item/);

    const afterClose = await openImpacts(w, p.projectId);
    expect(afterClose.some((i) => i.knowledge.id === plan)).toBe(false); // PR and its branch pushes resolved
    expect(afterClose.some((i) => i.knowledge.id === users)).toBe(true); // default-branch item untouched
    const k = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${p.projectId}/knowledge/${plan}`);
    expect(k.item.status).toBe("reported"); // advisory work never changed the record
    const audit = await w.owner.ok("GET", `/api/orgs/${w.orgId}/audit`);
    expect((audit as any[]).some((a) => a.action === "change_impact.auto_resolved")).toBe(true);
  });

  it("deleting a branch resolves the review items its pushes raised", async () => {
    w = await createWorld();
    const { p, plan } = await setup(w, "deleted-branch");
    const { after } = await pushBranch(w, p.dir, p.repo, "spike/plan", "src/routes/plan.js", FILES["src/routes/plan.js"].replace("'ok'", "'done'"));
    expect((await openImpacts(w, p.projectId)).some((i) => i.knowledge.id === plan)).toBe(true);

    const del = await sendWebhook(w.h, "push", { ref: "refs/heads/spike/plan", before: after, after: "0".repeat(40), deleted: true, repository: { id: p.repo.id, full_name: p.repo.fullName }, commits: [], pusher: { name: "dev-a" } }, "delete-spike");
    expect(del.json().reason).toMatch(/branch deletion; closed \d+ open review item/);
    expect((await openImpacts(w, p.projectId)).some((i) => i.knowledge.id === plan)).toBe(false);
  });
});
