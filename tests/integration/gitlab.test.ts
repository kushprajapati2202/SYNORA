/**
 * GitLab support end to end: connect a GitLab project with per-repository encrypted credentials,
 * authenticate Push / Merge Request hooks (secret token and signing token), run change analysis,
 * and the negative cases around secrets, allowlists and tenancy.
 */
import { repositories, webhookDeliveries } from "@devmemory/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, createSampleRepo, git, gitlabPushPayload, pushPayload, sendGitlabWebhook, sendWebhook, TestUser, writeFiles, type Harness } from "../support/harness.js";

const PROJECT = { id: 4242, path: "acme/web/shop" };
const SIGNING = `whsec_${Buffer.alloc(32, 9).toString("base64")}`;

describe("GitLab repositories", () => {
  let h: Harness;
  let owner: TestUser, dev: TestUser, mallory: TestUser;
  let orgId: string, projectId: string, repoId: string, secret: string, contractId: string;
  let repoDir: string;
  const base = () => `/api/orgs/${orgId}/projects/${projectId}`;

  async function commit(files: Record<string, string>, message: string) {
    const before = git(repoDir, "rev-parse", "HEAD");
    writeFiles(repoDir, files);
    git(repoDir, "add", "-A");
    git(repoDir, "commit", "-qm", message);
    return { before, after: git(repoDir, "rev-parse", "HEAD") };
  }

  beforeAll(async () => {
    h = await createHarness();
    owner = await TestUser.signup(h, "owner@gl.test", "Owner");
    dev = await TestUser.signup(h, "dev@gl.test", "Dev");
    mallory = await TestUser.signup(h, "mallory@other.test", "Mallory");
    orgId = (await owner.ok("POST", "/api/orgs", { name: "GL Org" })).id;
    projectId = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Shop on GitLab" })).id;
    const inv = await owner.ok("POST", `/api/orgs/${orgId}/invitations`, { email: dev.email, project_grants: [{ project_id: projectId, role: "developer" }] });
    await dev.ok("POST", "/api/invitations/accept", { token: inv.token });
    repoDir = createSampleRepo();
  });
  afterAll(() => h?.close());

  it("connects a GitLab project and returns the webhook secret exactly once", async () => {
    const r = await owner.ok("POST", `${base()}/repositories`, { provider: "gitlab", full_name: PROJECT.path, repo_external_id: String(PROJECT.id), local_path: repoDir, access_token: "glpat-supersecret-123" });
    repoId = r.id;
    secret = r.webhook.secret;
    expect(r.provider).toBe("gitlab");
    expect(secret).toMatch(/^dmwh_/);
    expect(r.webhook.url).toBe("http://localhost:4000/webhooks/gitlab");
    expect(r).toMatchObject({ hasAccessToken: true, hasWebhookSecret: true, hasSigningToken: false });
    expect(JSON.stringify(r)).not.toMatch(/glpat-supersecret|Enc"|localPath/);

    // Never again: not in the project overview…
    const overview = await owner.ok("GET", base());
    const listed = JSON.stringify(overview.repositories);
    expect(listed).not.toContain(secret);
    expect(listed).not.toMatch(/glpat|Enc"/);
    // …and not stored in plaintext.
    const [row] = await h.dbs.system.select().from(repositories).where(eq(repositories.id, repoId));
    expect(row!.accessTokenEnc).toMatch(/^v1\./);
    expect(row!.webhookSecretEnc).not.toContain(secret);
    expect(h.vault!.decrypt(row!.webhookSecretEnc!, `repository:${repoId}:webhook_secret`)).toBe(secret);
    // …and not in the audit log.
    const audit = await owner.ok("GET", `/api/orgs/${orgId}/audit?project_id=${projectId}`);
    expect(JSON.stringify(audit)).not.toMatch(/glpat-supersecret|dmwh_/);

    await h.drain(); // initial scan through the local clone
    const [scanned] = await h.dbs.system.select().from(repositories).where(eq(repositories.id, repoId));
    expect(scanned!.scannedCommitSha).toBe(git(repoDir, "rev-parse", "HEAD"));
  });

  it("a GitLab push renaming a field marks the contract stale", async () => {
    contractId = (await owner.ok("POST", `${base()}/knowledge`, { type: "api_contract", title: "Get order", summary: "GET /api/v1/orders/:id returns { id, total, items }", file_paths: ["src/routes/orders.js"] })).item.id;
    const { before, after } = await commit(
      { "src/routes/orders.js": "const router = require('express').Router();\nrouter.get('/api/v1/orders/:id', async (req, res) => {\n  res.json({ id: req.params.id, grandTotal: 100, items: [] });\n});\nmodule.exports = router;\n" },
      "Rename order total",
    );
    const payload = gitlabPushPayload(PROJECT, repoDir, before, after, "Rename order total");
    const res = await sendGitlabWebhook(h, "Push Hook", payload, { token: secret, deliveryId: "gl-1" });
    expect(res.statusCode).toBe(202);
    expect((await sendGitlabWebhook(h, "Push Hook", payload, { token: secret, deliveryId: "gl-1" })).json()).toEqual({ status: "duplicate" });
    await h.drain();

    const k = await owner.ok("GET", `${base()}/knowledge/${contractId}`);
    expect(k.item.status).toBe("stale");
    expect(k.item.staleReason).toMatch(/`total`/);
    const ev = (await owner.ok("GET", `${base()}/changes`)).find((c: any) => c.commitSha === after);
    expect(ev.analysis).toMatchObject({ provider: "local", removed_identifiers: ["total"], added_identifiers: ["grandTotal"] });
    expect(ev.url).toBe(`https://gitlab.com/${PROJECT.path}/-/compare/${before}...${after}`);
  });

  it("rejects deliveries that are not authenticated for this repository", async () => {
    const payload = { ...gitlabPushPayload(PROJECT, repoDir, git(repoDir, "rev-parse", "HEAD~1"), git(repoDir, "rev-parse", "HEAD"), "x") };
    expect((await sendGitlabWebhook(h, "Push Hook", payload, { token: "dmwh_wrong", deliveryId: "gl-x1" })).statusCode).toBe(401);
    expect((await sendGitlabWebhook(h, "Push Hook", payload, { deliveryId: "gl-x2" })).statusCode).toBe(401);
    // A GitHub-style signature is meaningless on the GitLab endpoint.
    const gh = await h.app.inject({ method: "POST", url: "/webhooks/gitlab", payload: JSON.stringify(payload), headers: { "content-type": "application/json", "x-gitlab-event": "Push Hook", "x-hub-signature-256": "sha256=00" } });
    expect(gh.statusCode).toBe(401);
    // The per-repository GitLab secret does not authenticate GitHub deliveries.
    const ghPayload = pushPayload({ id: PROJECT.id, fullName: PROJECT.path }, repoDir, git(repoDir, "rev-parse", "HEAD~1"), git(repoDir, "rev-parse", "HEAD"), "x");
    expect((await sendWebhook(h, "push", ghPayload, "gh-x", secret)).statusCode).toBe(401);
    // Unknown project: indistinguishable from a bad token.
    expect((await sendGitlabWebhook(h, "Push Hook", { ...payload, project_id: 999, project: { ...payload.project, id: 999 } }, { token: secret, deliveryId: "gl-x3" })).statusCode).toBe(401);
    expect((await h.app.inject({ method: "POST", url: "/webhooks/gitlab", payload: "{}", headers: { "content-type": "application/json" } })).statusCode).toBe(400);
    // Nothing from rejected deliveries was recorded.
    const rows = await h.dbs.system.select().from(webhookDeliveries).where(sql`${webhookDeliveries.deliveryId} like 'gl:gl-x%'`);
    expect(rows).toHaveLength(0);
  });

  it("only project leads can manage credentials", async () => {
    expect((await dev.req("PUT", `${base()}/repositories/${repoId}/credentials`, { rotate_webhook_secret: true })).statusCode).toBe(403);
    expect((await mallory.req("PUT", `${base()}/repositories/${repoId}/credentials`, { rotate_webhook_secret: true })).statusCode).toBe(403);
  });

  it("accepts GitLab ≥ 19 signed deliveries and rejects stale timestamps", async () => {
    const r = await owner.ok("PUT", `${base()}/repositories/${repoId}/credentials`, { webhook_signing_token: SIGNING });
    expect(r.repository.hasSigningToken).toBe(true);
    expect(JSON.stringify(r)).not.toContain(SIGNING);
    const { before, after } = await commit({ "docs/notes.md": "notes\n" }, "Add notes");
    const payload = gitlabPushPayload(PROJECT, repoDir, before, after, "Add notes");
    expect((await sendGitlabWebhook(h, "Push Hook", payload, { signingToken: SIGNING, deliveryId: "msg_old", timestamp: Math.floor(Date.now() / 1000) - 3600 })).statusCode).toBe(401);
    expect((await sendGitlabWebhook(h, "Push Hook", payload, { signingToken: SIGNING, deliveryId: "msg_ok" })).statusCode).toBe(202);
    await h.drain();
  });

  it("processes merged merge requests and ignores non-code MR updates", async () => {
    const head = git(repoDir, "rev-parse", "HEAD");
    const mr = (action: string, extra: Record<string, unknown> = {}) => ({
      object_kind: "merge_request",
      user: { username: "reviewer" },
      project: { id: PROJECT.id, path_with_namespace: PROJECT.path },
      object_attributes: { iid: 7, title: "Orders cleanup", action, state: action === "merge" ? "merged" : "opened", url: `https://gitlab.com/${PROJECT.path}/-/merge_requests/7`, target_branch: "main", last_commit: { id: head }, updated_at: new Date().toISOString(), ...extra },
    });
    const edited = await sendGitlabWebhook(h, "Merge Request Hook", mr("update"), { token: secret, deliveryId: "mr-1" });
    expect(edited.json()).toMatchObject({ status: "ignored" });
    const merged = await sendGitlabWebhook(h, "Merge Request Hook", mr("merge"), { token: secret, deliveryId: "mr-2" });
    expect(merged.statusCode).toBe(202);
    await h.drain();
    const ev = (await owner.ok("GET", `${base()}/changes`)).find((c: any) => c.prNumber === 7);
    expect(ev.title).toBe("MR !7 merged: Orders cleanup");
    expect(ev.analysis.authoritative).toBe(true);
  });

  it("rotating the secret invalidates the old one", async () => {
    const r = await owner.ok("PUT", `${base()}/repositories/${repoId}/credentials`, { rotate_webhook_secret: true });
    const fresh = r.webhook.secret;
    expect(fresh).toMatch(/^dmwh_/);
    expect(fresh).not.toBe(secret);
    const { before, after } = await commit({ "docs/more.md": "more\n" }, "More docs");
    const payload = gitlabPushPayload(PROJECT, repoDir, before, after, "More docs");
    expect((await sendGitlabWebhook(h, "Push Hook", payload, { token: secret, deliveryId: "rot-1" })).statusCode).toBe(401);
    expect((await sendGitlabWebhook(h, "Push Hook", payload, { token: fresh, deliveryId: "rot-2" })).statusCode).toBe(202);
    secret = fresh;
  });

  it("a GitLab project and a GitHub repository may share a numeric id", async () => {
    const p2 = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "GitHub twin" })).id;
    const gh = await owner.req("POST", `/api/orgs/${orgId}/projects/${p2}/repositories`, { provider: "github", full_name: "acme/shop", repo_external_id: String(PROJECT.id) });
    expect(gh.statusCode).toBe(200);
    const dup = await owner.req("POST", `/api/orgs/${orgId}/projects/${p2}/repositories`, { provider: "gitlab", full_name: "acme/other", repo_external_id: String(PROJECT.id) });
    expect(dup.statusCode).toBe(409);
  });

  it.each([
    [{ api_base_url: "https://169.254.169.254" }, /not allowed/],
    [{ api_base_url: "http://gitlab.com" }, /https/],
    [{ full_name: "../etc" }, /group\/project/],
    [{ full_name: "group/project.git" }, /group\/project/],
    [{ installation_external_id: "1" }, /GitHub Apps/],
    [{ default_branch: "--output=/tmp/x" }, /branch/],
    [{ webhook_signing_token: "not-a-token" }, /whsec_/],
  ])("validates GitLab connection input %o", async (patch, msg) => {
    const res = await owner.req("POST", `${base()}/repositories`, { provider: "gitlab", full_name: "acme/valid", repo_external_id: "777", ...patch });
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatch(msg);
  });

  it("accepts an allow-listed self-managed instance", async () => {
    const r = await owner.ok("POST", `${base()}/repositories`, { provider: "gitlab", full_name: "team/svc", repo_external_id: "778", api_base_url: "https://git.example.test/gitlab/" });
    expect(r.apiBaseUrl).toBe("https://git.example.test/gitlab");
    expect(r.hasAccessToken).toBe(false);
  });
});

describe("GitLab without an encryption key", () => {
  let h: Harness;
  let owner: TestUser;
  let orgId: string, projectId: string;
  beforeAll(async () => {
    h = await createHarness({ encryption: false });
    owner = await TestUser.signup(h, "o@nokey.test", "Owner");
    orgId = (await owner.ok("POST", "/api/orgs", { name: "No key" })).id;
    projectId = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Plain project" })).id;
  });
  afterAll(() => h?.close());

  it("refuses to store credentials or to connect GitLab with no way to authenticate webhooks", async () => {
    const url = `/api/orgs/${orgId}/projects/${projectId}/repositories`;
    const noSecret = await owner.req("POST", url, { provider: "gitlab", full_name: "a/b", repo_external_id: "1" });
    expect(noSecret.statusCode).toBe(400);
    expect(noSecret.body).toMatch(/DEVMEMORY_ENCRYPTION_KEY|GITLAB_WEBHOOK_SECRET/);
    const withToken = await owner.req("POST", url, { provider: "github", full_name: "a/b", repo_external_id: "2", access_token: "ghp_abcdefgh" });
    expect(withToken.statusCode).toBe(400);
    // GitHub still works with the server-wide (App) secret.
    const gh = await owner.ok("POST", url, { provider: "github", full_name: "a/b", repo_external_id: "3" });
    expect(gh.webhook).toMatchObject({ secret: null, uses_server_secret: true });
  });
});
