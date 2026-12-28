import { createHmac } from "node:crypto";
import { safeEqual } from "./crypto.js";
import { MAX_FILES, MAX_PATCH, paths, sha, str, ZERO_SHA, type ChangedFile, type NormalizedPullRequest, type NormalizedPush, type RepoProvider, type RepoRef } from "./repo-provider.js";

// ── Webhook payload normalisation (payloads are untrusted input) ─────
// Push Hook:          object_kind "push"; project.{id,path_with_namespace,web_url}; commits[] (newest 20)
// Merge Request Hook: object_kind "merge_request"; object_attributes.{iid,action,...}; user.username

export function normalizeGitlabPush(p: any): NormalizedPush | null {
  const projectId = p?.project?.id ?? p?.project_id;
  if (p?.object_kind !== "push" || projectId === undefined || projectId === null) return null;
  const ref = str(p.ref, 300);
  const after = sha(p.after);
  const before = sha(p.before);
  const deleted = !!after && ZERO_SHA.test(after);
  const commits = (Array.isArray(p.commits) ? p.commits : []).slice(0, 100);
  const head = commits.find((c: any) => sha(c?.id) === after) ?? commits[commits.length - 1];
  const webUrl = str(p.project?.web_url, 300);
  return {
    kind: "push",
    repoExternalId: String(projectId),
    fullName: str(p.project?.path_with_namespace, 200) ?? "unknown",
    branch: ref?.startsWith("refs/heads/") ? ref.slice(11) : ref,
    headSha: deleted ? null : after,
    beforeSha: before,
    deleted,
    compareUrl: webUrl && /^https?:\/\//.test(webUrl) && before && after ? `${webUrl}/-/compare/${before}...${after}` : null,
    pusher: str(p.user_username ?? p.user_name, 100),
    headMessage: str(head?.message, 1_000) ?? "",
    timestamp: str(head?.timestamp, 40),
    commits: commits.map((c: any) => ({
      id: sha(c?.id) ?? "",
      message: str(c?.message, 1_000) ?? "",
      author: str(c?.author?.name, 100),
      added: paths(c?.added),
      modified: paths(c?.modified),
      removed: paths(c?.removed),
    })),
  };
}

/** Map GitLab MR actions onto the GitHub-style vocabulary the pipeline understands. */
const MR_ACTIONS: Record<string, string> = { open: "opened", reopen: "reopened", close: "closed", merge: "closed" };

export function normalizeGitlabMergeRequest(p: any): NormalizedPullRequest | null {
  const a = p?.object_attributes;
  const projectId = p?.project?.id ?? a?.target_project_id;
  if (p?.object_kind !== "merge_request" || !a || projectId === undefined || projectId === null) return null;
  const iid = Number(a.iid);
  if (!Number.isInteger(iid)) return null;
  const rawAction = str(a.action, 40) ?? "unknown";
  // "update" carries `oldrev` only when new commits were pushed; other updates (title, labels) are not code changes.
  const action = rawAction === "update" ? (sha(a.oldrev) ? "synchronize" : "edited") : (MR_ACTIONS[rawAction] ?? rawAction);
  return {
    kind: "pull_request",
    repoExternalId: String(projectId),
    fullName: str(p.project?.path_with_namespace, 200) ?? "unknown",
    action,
    number: iid,
    title: str(a.title, 300) ?? "",
    headSha: sha(a.last_commit?.id),
    baseSha: sha(a.diff_refs?.base_sha),
    baseRef: str(a.target_branch, 200),
    headRef: str(a.source_branch, 200),
    merged: rawAction === "merge" || a.state === "merged",
    url: str(a.url, 500),
    author: str(p.user?.username, 100),
    updatedAt: str(a.updated_at, 40),
  };
}

/** The project id a GitLab payload belongs to, used to find the repository's secret before trusting anything else. */
export function gitlabProjectId(p: any): string | null {
  const id = p?.project?.id ?? p?.project_id ?? p?.object_attributes?.target_project_id;
  return typeof id === "number" || (typeof id === "string" && /^\d{1,20}$/.test(id)) ? String(id) : null;
}

// ── Webhook authentication ───────────────────────────────────────────

type Headers = Record<string, string | string[] | undefined>;
const header = (h: Headers, name: string) => {
  const v = h[name];
  return typeof v === "string" ? v : undefined;
};
const SIGNATURE_TOLERANCE_S = 300;

/**
 * GitLab offers two mechanisms:
 *  - secret token: sent verbatim in `X-Gitlab-Token` (all versions);
 *  - signing token (GitLab ≥ 19.0): `webhook-signature: v1,<base64 HMAC-SHA256 of "{webhook-id}.{webhook-timestamp}.{body}">`,
 *    keyed with the base64-decoded token after its `whsec_` prefix. The timestamp is checked to limit replay.
 */
export function verifyGitlabWebhook(headers: Headers, rawBody: Buffer | string, creds: { secretTokens: string[]; signingTokens: string[] }, nowMs = Date.now()): boolean {
  const token = header(headers, "x-gitlab-token");
  if (token && creds.secretTokens.some((s) => s && safeEqual(s, token))) return true;

  const sig = header(headers, "webhook-signature");
  const id = header(headers, "webhook-id");
  const ts = header(headers, "webhook-timestamp");
  if (!sig || !id || !ts || !/^\d{1,12}$/.test(ts)) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > SIGNATURE_TOLERANCE_S) return false;
  const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
  for (const t of creds.signingTokens) {
    if (!t) continue;
    const expected = gitlabSignature(t, id, ts, body);
    if (sig.split(" ").some((part) => part.startsWith("v1,") && safeEqual(part.slice(3), expected))) return true;
  }
  return false;
}

export function gitlabSignature(signingToken: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(signingToken.replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

/** GitLab's per-delivery id: `webhook-id` (≥19.0) / `Idempotency-Key` (≥17.4, same across retries) / `X-Gitlab-Event-UUID`. */
export function gitlabDeliveryId(headers: Headers): string | undefined {
  return header(headers, "webhook-id") ?? header(headers, "idempotency-key") ?? header(headers, "x-gitlab-event-uuid");
}

// ── Instance URL policy (SSRF guard) ─────────────────────────────────

export const DEFAULT_GITLAB_URL = "https://gitlab.com";

/** Hosts the server may call. Operators extend it for self-managed GitLab: GITLAB_ALLOWED_HOSTS=gitlab.com,git.example.com */
export function gitlabAllowedHosts(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.GITLAB_ALLOWED_HOSTS ?? "gitlab.com")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Normalise a GitLab instance URL and enforce the allowlist: https only, no credentials,
 * no query/fragment, host must be listed. Returns e.g. "https://git.example.com/gitlab".
 */
export function normalizeGitlabUrl(input: string, allowedHosts: string[]): string {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    throw new Error("GitLab URL is not a valid URL");
  }
  if (u.protocol !== "https:") throw new Error("GitLab URL must use https");
  if (u.username || u.password || u.search || u.hash) throw new Error("GitLab URL must not contain credentials, a query or a fragment");
  if (!allowedHosts.includes(u.host.toLowerCase())) throw new Error(`GitLab host '${u.host}' is not allowed on this server (GITLAB_ALLOWED_HOSTS)`);
  return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
}

// ── GitLab REST provider ─────────────────────────────────────────────

type FetchFn = typeof fetch;

export class GitLabApiProvider implements RepoProvider {
  readonly name = "gitlab" as const;
  private readonly api: string;
  private readonly fetchImpl: FetchFn;

  /** `baseUrl` must already have passed normalizeGitlabUrl. Token: project/group/personal access token with read_repository (+ read_api). */
  constructor(private cfg: { baseUrl: string; token: string; fetchImpl?: FetchFn }) {
    this.api = `${cfg.baseUrl.replace(/\/+$/, "")}/api/v4`;
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  private project(repo: RepoRef) {
    if (!repo.repoExternalId || !/^\d{1,20}$/.test(repo.repoExternalId)) throw new Error("GitLab repository has no numeric project id");
    return `/projects/${repo.repoExternalId}`;
  }

  private async request(url: string): Promise<Response> {
    // Never follow redirects: they could point outside the allowlisted host.
    const res = await this.fetchImpl(url, { headers: { "private-token": this.cfg.token, accept: "application/json", "user-agent": "devmemory" }, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`GitLab API ${new URL(url).pathname.replace(/\/projects\/\d+/, "/projects/:id")} failed: ${res.status}`);
    return res;
  }

  private async get<T>(path: string): Promise<T> {
    return (await (await this.request(`${this.api}${path}`)).json()) as T;
  }

  /** Follow `Link: <…>; rel="next"` (keyset or offset pagination), only within this instance's API. */
  private async *pages<T>(path: string, maxPages: number): AsyncGenerator<T[]> {
    let url: string | null = `${this.api}${path}`;
    for (let i = 0; url && i < maxPages; i++) {
      const res = await this.request(url);
      yield (await res.json()) as T[];
      const next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get("link") ?? "")?.[1] ?? null;
      url = next && next.startsWith(`${this.api}/`) ? next : null;
    }
  }

  private mapDiffs(diffs: any[]): ChangedFile[] {
    return (diffs ?? []).slice(0, MAX_FILES).map((d) => {
      const patch = typeof d.diff === "string" ? d.diff.slice(0, MAX_PATCH) : "";
      let additions = 0;
      let deletions = 0;
      for (const line of patch.split("\n")) {
        if (line.startsWith("+") && !line.startsWith("+++")) additions++;
        else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
      }
      return {
        path: String(d.new_path ?? d.old_path),
        status: d.new_file ? "added" : d.deleted_file ? "removed" : d.renamed_file ? "renamed" : "modified",
        previousPath: d.renamed_file ? String(d.old_path) : undefined,
        additions,
        deletions,
        binary: !patch && !d.too_large && !d.collapsed && !d.new_file && !d.deleted_file,
        patch: patch || undefined,
      } satisfies ChangedFile;
    });
  }

  async compare(repo: RepoRef, base: string, head: string) {
    const j = await this.get<{ diffs: any[] }>(`${this.project(repo)}/repository/compare?from=${encodeURIComponent(base)}&to=${encodeURIComponent(head)}`);
    return this.mapDiffs(j.diffs);
  }
  async commit(repo: RepoRef, commitSha: string) {
    const all: any[] = [];
    for await (const page of this.pages<any>(`${this.project(repo)}/repository/commits/${encodeURIComponent(commitSha)}/diff?per_page=100`, 5)) {
      all.push(...page);
      if (all.length >= MAX_FILES) break;
    }
    return this.mapDiffs(all);
  }
  async listFiles(repo: RepoRef, ref: string) {
    const out: string[] = [];
    for await (const page of this.pages<{ path: string; type: string }>(`${this.project(repo)}/repository/tree?recursive=true&per_page=100&pagination=keyset&ref=${encodeURIComponent(ref)}`, 200)) {
      for (const t of page) if (t.type === "blob") out.push(t.path);
      if (out.length >= 20_000) break;
    }
    return out.slice(0, 20_000);
  }
  async resolveRef(repo: RepoRef, ref: string) {
    const j = await this.get<{ id: string }>(`${this.project(repo)}/repository/commits/${encodeURIComponent(ref)}`);
    return j.id;
  }
  async readFile(repo: RepoRef, path: string, ref: string, maxBytes = 100_000) {
    try {
      const res = await this.request(`${this.api}${this.project(repo)}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(ref)}`);
      const declared = Number(res.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > maxBytes) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length > maxBytes ? null : buf.toString("utf8");
    } catch {
      return null;
    }
  }
}
