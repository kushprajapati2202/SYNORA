import { describe, expect, it } from "vitest";
import {
  createProviderResolver,
  CredentialVault,
  GitLabApiProvider,
  gitlabSignature,
  normalizeGitlabMergeRequest,
  normalizeGitlabPush,
  normalizeGitlabUrl,
  repoAad,
  verifyGitlabWebhook,
  type RepositoryCredentials,
} from "../src/index.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
const Z = "0".repeat(40);

describe("GitLab webhook normalisation", () => {
  const push = {
    object_kind: "push",
    before: A,
    after: B,
    ref: "refs/heads/main",
    user_username: "dev",
    project_id: 15,
    project: { id: 15, path_with_namespace: "acme/web/shop", web_url: "https://gitlab.com/acme/web/shop" },
    commits: [
      { id: A, message: "older", timestamp: "2026-01-01T00:00:00Z", author: { name: "X" }, added: [], modified: ["a.js"], removed: [] },
      { id: B, message: "Rename status\n\nbody", timestamp: "2026-01-02T00:00:00Z", author: { name: "Dev" }, added: ["n.js"], modified: [], removed: ["o.js"] },
    ],
  };

  it("maps a push hook, taking the head commit by id", () => {
    const n = normalizeGitlabPush(push)!;
    expect(n).toMatchObject({ kind: "push", repoExternalId: "15", fullName: "acme/web/shop", branch: "main", headSha: B, beforeSha: A, deleted: false, pusher: "dev" });
    expect(n.headMessage).toMatch(/^Rename status/);
    expect(n.compareUrl).toBe(`https://gitlab.com/acme/web/shop/-/compare/${A}...${B}`);
    expect(n.commits[1]).toMatchObject({ added: ["n.js"], removed: ["o.js"] });
  });

  it("treats an all-zero `after` as branch deletion and rejects non-push payloads", () => {
    expect(normalizeGitlabPush({ ...push, after: Z })).toMatchObject({ deleted: true, headSha: null });
    expect(normalizeGitlabPush({ ...push, object_kind: "tag_push" })).toBeNull();
    expect(normalizeGitlabPush({ object_kind: "push" })).toBeNull();
  });

  it("does not trust javascript: web URLs for compare links", () => {
    expect(normalizeGitlabPush({ ...push, project: { ...push.project, web_url: "javascript:alert(1)" } })!.compareUrl).toBeNull();
  });

  const mr = (action: string, extra: Record<string, unknown> = {}) => ({
    object_kind: "merge_request",
    user: { username: "rev" },
    project: { id: 15, path_with_namespace: "acme/web/shop" },
    object_attributes: { iid: 7, title: "Payments", action, state: "opened", url: "https://gitlab.com/acme/web/shop/-/merge_requests/7", target_branch: "main", last_commit: { id: B }, updated_at: "2026-01-02T00:00:00Z", ...extra },
  });

  it("maps merge request actions onto the pull-request vocabulary", () => {
    expect(normalizeGitlabMergeRequest(mr("open"))).toMatchObject({ kind: "pull_request", action: "opened", number: 7, headSha: B, baseRef: "main", merged: false, author: "rev" });
    expect(normalizeGitlabMergeRequest(mr("update", { oldrev: A }))!.action).toBe("synchronize");
    expect(normalizeGitlabMergeRequest(mr("update"))!.action).toBe("edited"); // title/label edits are not code changes
    expect(normalizeGitlabMergeRequest(mr("merge", { state: "merged" }))).toMatchObject({ action: "closed", merged: true });
    expect(normalizeGitlabMergeRequest(mr("close", { state: "closed" }))).toMatchObject({ action: "closed", merged: false });
    expect(normalizeGitlabMergeRequest({ ...mr("open"), object_attributes: { iid: "x" } })).toBeNull();
  });
});

describe("GitLab webhook authentication", () => {
  const body = '{"object_kind":"push"}';
  const signing = `whsec_${Buffer.alloc(32, 3).toString("base64")}`;

  it("accepts a matching X-Gitlab-Token and rejects others", () => {
    expect(verifyGitlabWebhook({ "x-gitlab-token": "s3cret-token" }, body, { secretTokens: ["s3cret-token"], signingTokens: [] })).toBe(true);
    expect(verifyGitlabWebhook({ "x-gitlab-token": "wrong" }, body, { secretTokens: ["s3cret-token"], signingTokens: [] })).toBe(false);
    expect(verifyGitlabWebhook({}, body, { secretTokens: ["s3cret-token"], signingTokens: [] })).toBe(false);
    expect(verifyGitlabWebhook({ "x-gitlab-token": "" }, body, { secretTokens: [""], signingTokens: [] })).toBe(false);
  });

  it("verifies webhook-signature over id.timestamp.body and enforces the time window", () => {
    const now = 1_800_000_000_000;
    const ts = String(now / 1000);
    const sig = gitlabSignature(signing, "msg_1", ts, body);
    const headers = { "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` };
    expect(verifyGitlabWebhook(headers, body, { secretTokens: [], signingTokens: [signing] }, now)).toBe(true);
    // several signatures, space separated (key rotation)
    expect(verifyGitlabWebhook({ ...headers, "webhook-signature": `v1,AAAA v1,${sig}` }, body, { secretTokens: [], signingTokens: [signing] }, now)).toBe(true);
    expect(verifyGitlabWebhook(headers, body + " ", { secretTokens: [], signingTokens: [signing] }, now)).toBe(false);
    expect(verifyGitlabWebhook({ ...headers, "webhook-id": "msg_2" }, body, { secretTokens: [], signingTokens: [signing] }, now)).toBe(false);
    expect(verifyGitlabWebhook(headers, body, { secretTokens: [], signingTokens: [signing] }, now + 10 * 60_000)).toBe(false);
  });
});

describe("GitLab instance URL policy", () => {
  const allowed = ["gitlab.com", "git.example.com"];
  it("normalises allowed https URLs, keeping a relative-root path", () => {
    expect(normalizeGitlabUrl("https://git.example.com/gitlab/", allowed)).toBe("https://git.example.com/gitlab");
    expect(normalizeGitlabUrl("https://GitLab.com", allowed)).toBe("https://gitlab.com");
  });
  it.each([
    ["http://gitlab.com", /https/],
    ["https://169.254.169.254", /not allowed/],
    ["https://localhost:8080", /not allowed/],
    ["https://user:pw@gitlab.com", /credentials/],
    ["https://gitlab.com/?x=1", /query/],
    ["not a url", /valid URL/],
  ])("rejects %s", (url, msg) => {
    expect(() => normalizeGitlabUrl(url, allowed)).toThrow(msg);
  });
});

describe("GitLabApiProvider", () => {
  function fakeFetch(routes: Record<string, { body: unknown; headers?: Record<string, string>; status?: number }>) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      const r = routes[url];
      if (!r) return new Response("not found", { status: 404 });
      return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers });
    }) as typeof fetch;
    return { f, calls };
  }
  const api = "https://gitlab.com/api/v4/projects/15";
  const repo = { fullName: "acme/shop", repoExternalId: "15" };

  it("maps compare diffs, counts lines and sends the token as PRIVATE-TOKEN without following redirects", async () => {
    const { f, calls } = fakeFetch({
      [`${api}/repository/compare?from=${A}&to=${B}`]: {
        body: {
          diffs: [
            { old_path: "src/p.js", new_path: "src/p.js", diff: "@@ -1,2 +1,2 @@\n-  status: s,\n+  paymentStatus: s,\n", new_file: false, renamed_file: false, deleted_file: false },
            { old_path: "a.txt", new_path: "b.txt", diff: "", new_file: false, renamed_file: true, deleted_file: false },
            { old_path: "gone.js", new_path: "gone.js", diff: "@@ -1 +0,0 @@\n-x\n", new_file: false, renamed_file: false, deleted_file: true },
          ],
        },
      },
    });
    const files = await new GitLabApiProvider({ baseUrl: "https://gitlab.com", token: "glpat-xyz", fetchImpl: f }).compare(repo, A, B);
    expect(files[0]).toMatchObject({ path: "src/p.js", status: "modified", additions: 1, deletions: 1 });
    expect(files[0]!.patch).toContain("paymentStatus");
    expect(files[1]).toMatchObject({ path: "b.txt", previousPath: "a.txt", status: "renamed" });
    expect(files[2]).toMatchObject({ status: "removed", deletions: 1 });
    expect((calls[0]!.init.headers as Record<string, string>)["private-token"]).toBe("glpat-xyz");
    expect(calls[0]!.init.redirect).toBe("manual");
  });

  it("follows keyset pagination only within the same instance API", async () => {
    const first = `${api}/repository/tree?recursive=true&per_page=100&pagination=keyset&ref=main`;
    const { f, calls } = fakeFetch({
      [first]: { body: [{ path: "a.js", type: "blob" }, { path: "src", type: "tree" }], headers: { link: `<${api}/repository/tree?page_token=2>; rel="next"` } },
      [`${api}/repository/tree?page_token=2`]: { body: [{ path: "src/b.js", type: "blob" }], headers: { link: `<https://evil.test/steal>; rel="next"` } },
    });
    const files = await new GitLabApiProvider({ baseUrl: "https://gitlab.com", token: "t", fetchImpl: f }).listFiles(repo, "main");
    expect(files).toEqual(["a.js", "src/b.js"]);
    expect(calls.map((c) => c.url)).not.toContain("https://evil.test/steal");
  });

  it("refuses files above the size limit and reports API failures without the token", async () => {
    const { f } = fakeFetch({ [`${api}/repository/files/package.json/raw?ref=main`]: { body: "x".repeat(50), headers: { "content-length": "50" } } });
    const p = new GitLabApiProvider({ baseUrl: "https://gitlab.com", token: "glpat-secret", fetchImpl: f });
    expect(await p.readFile(repo, "package.json", "main", 10)).toBeNull();
    expect(await p.readFile(repo, "package.json", "main", 100)).toBe("x".repeat(50));
    const err = await p.resolveRef(repo, "main").catch((e: Error) => e.message);
    expect(err).toMatch(/failed: 404/);
    expect(err).not.toContain("glpat-secret");
  });
});

describe("CredentialVault", () => {
  const vault = new CredentialVault(Buffer.alloc(32, 1).toString("base64"));

  it("round-trips and binds ciphertext to its row and field", () => {
    const ct = vault.encrypt("glpat-123", repoAad("r1", "access_token"));
    expect(ct).not.toContain("glpat");
    expect(vault.decrypt(ct, repoAad("r1", "access_token"))).toBe("glpat-123");
    expect(() => vault.decrypt(ct, repoAad("r2", "access_token"))).toThrow();
    expect(() => vault.decrypt(ct, repoAad("r1", "webhook_secret"))).toThrow();
    expect(vault.tryDecrypt(ct.slice(0, -2) + "AA", repoAad("r1", "access_token"))).toBeNull();
    expect(new CredentialVault("ab".repeat(32)).tryDecrypt(ct, repoAad("r1", "access_token"))).toBeNull();
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => new CredentialVault("short")).toThrow(/32 bytes/);
    expect(CredentialVault.fromEnv({})).toBeNull();
  });
});

describe("provider resolution", () => {
  const vault = new CredentialVault(Buffer.alloc(32, 2).toString("base64"));
  const base: RepositoryCredentials = { id: "r1", provider: "gitlab", fullName: "g/p", repoExternalId: "1", installationExternalId: null, apiBaseUrl: null, localPath: null, accessTokenEnc: null };

  it("prefers local clones, then the repository token, then server credentials", () => {
    const resolve = createProviderResolver({ vault, github: null, gitlabToken: null, gitlabAllowedHosts: ["gitlab.com"] });
    expect(resolve({ ...base, localPath: "/tmp/x" })!.name).toBe("local");
    expect(resolve(base)).toBeNull();
    expect(resolve({ ...base, accessTokenEnc: vault.encrypt("glpat-1", repoAad("r1", "access_token")) })!.name).toBe("gitlab");
    expect(resolve({ ...base, provider: "github", accessTokenEnc: vault.encrypt("ghp-1", repoAad("r1", "access_token")) })!.name).toBe("github");
    expect(resolve({ ...base, provider: "github" })).toBeNull();
    const withServer = createProviderResolver({ vault, github: null, gitlabToken: "server-token", gitlabAllowedHosts: ["gitlab.com"] });
    expect(withServer(base)!.name).toBe("gitlab");
  });

  it("re-applies the host allowlist at use time", () => {
    const resolve = createProviderResolver({ vault, github: null, gitlabToken: "t", gitlabAllowedHosts: ["gitlab.com"] });
    expect(() => resolve({ ...base, apiBaseUrl: "https://git.removed-from-allowlist.test" })).toThrow(/not allowed/);
  });

  it("ignores a token encrypted for a different repository", () => {
    const resolve = createProviderResolver({ vault, github: null, gitlabAllowedHosts: ["gitlab.com"] });
    expect(resolve({ ...base, accessTokenEnc: vault.encrypt("glpat-1", repoAad("other", "access_token")) })).toBeNull();
  });
});
