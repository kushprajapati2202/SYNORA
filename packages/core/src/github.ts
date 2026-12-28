import { createSign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { MAX_FILES, MAX_PATCH, paths, sha, str, type ChangedFile, type NormalizedPullRequest, type NormalizedPush, type RepoProvider, type RepoRef } from "./repo-provider.js";

// ── GitHub webhook payload normalisation ─────────────────────────────

export function normalizePush(p: any): NormalizedPush | null {
  if (!p?.repository?.id) return null;
  const ref = str(p.ref, 300);
  return {
    kind: "push",
    repoExternalId: String(p.repository.id),
    fullName: str(p.repository.full_name, 200) ?? "unknown",
    branch: ref?.startsWith("refs/heads/") ? ref.slice(11) : ref,
    headSha: sha(p.after),
    beforeSha: sha(p.before),
    deleted: p.deleted === true,
    compareUrl: str(p.compare, 500),
    pusher: str(p.pusher?.name, 100),
    headMessage: str(p.head_commit?.message, 1_000) ?? "",
    timestamp: str(p.head_commit?.timestamp, 40),
    commits: (Array.isArray(p.commits) ? p.commits : []).slice(0, 100).map((c: any) => ({
      id: sha(c?.id) ?? "",
      message: str(c?.message, 1_000) ?? "",
      author: str(c?.author?.username ?? c?.author?.name, 100),
      added: paths(c?.added),
      modified: paths(c?.modified),
      removed: paths(c?.removed),
    })),
  };
}

export function normalizePullRequest(p: any): NormalizedPullRequest | null {
  if (!p?.repository?.id || !p?.pull_request) return null;
  const pr = p.pull_request;
  const number = Number(pr.number);
  if (!Number.isInteger(number)) return null;
  return {
    kind: "pull_request",
    repoExternalId: String(p.repository.id),
    fullName: str(p.repository.full_name, 200) ?? "unknown",
    action: str(p.action, 40) ?? "unknown",
    number,
    title: str(pr.title, 300) ?? "",
    headSha: sha(pr.head?.sha),
    baseSha: sha(pr.base?.sha),
    baseRef: str(pr.base?.ref, 200),
    headRef: str(pr.head?.ref, 200),
    merged: pr.merged === true,
    url: str(pr.html_url, 500),
    author: str(pr.user?.login, 100),
    updatedAt: str(pr.updated_at, 40),
  };
}

/** GitHub REST provider. Auth via GitHub App installation token (preferred) or a PAT (dev). */
export class GitHubApiProvider implements RepoProvider {
  readonly name = "github" as const;
  private tokens = new Map<string, { token: string; expires: number }>();
  constructor(private cfg: { appId?: string; privateKey?: string; pat?: string; apiUrl?: string }) {}

  static fromEnv(): GitHubApiProvider | null {
    const appId = process.env.GITHUB_APP_ID || undefined;
    const keyPath = process.env.GITHUB_APP_PRIVATE_KEY_PATH;
    const privateKey = keyPath && existsSync(keyPath) ? readFileSync(keyPath, "utf8") : undefined;
    const pat = process.env.GITHUB_TOKEN || undefined;
    if (!(appId && privateKey) && !pat) return null;
    return new GitHubApiProvider({ appId, privateKey, pat });
  }

  private appJwt(): string {
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const body = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iat: now - 60, exp: now + 540, iss: this.cfg.appId })}`;
    const sig = createSign("RSA-SHA256").update(body).sign(this.cfg.privateKey!, "base64url");
    return `${body}.${sig}`;
  }

  private async token(repo: RepoRef): Promise<string> {
    if (this.cfg.appId && this.cfg.privateKey && repo.installationExternalId) {
      const cached = this.tokens.get(repo.installationExternalId);
      if (cached && cached.expires > Date.now() + 60_000) return cached.token;
      const res = await fetch(`${this.api}/app/installations/${encodeURIComponent(repo.installationExternalId)}/access_tokens`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.appJwt()}`, accept: "application/vnd.github+json", "user-agent": "devmemory" },
      });
      if (!res.ok) throw new Error(`GitHub installation token request failed: ${res.status}`);
      const j = (await res.json()) as { token: string; expires_at: string };
      this.tokens.set(repo.installationExternalId, { token: j.token, expires: Date.parse(j.expires_at) });
      return j.token;
    }
    if (this.cfg.pat) return this.cfg.pat;
    throw new Error("No GitHub credentials available for this repository");
  }

  private get api() {
    return this.cfg.apiUrl ?? "https://api.github.com";
  }

  private async get<T>(repo: RepoRef, path: string): Promise<T> {
    const res = await fetch(`${this.api}${path}`, {
      headers: { authorization: `Bearer ${await this.token(repo)}`, accept: "application/vnd.github+json", "user-agent": "devmemory", "x-github-api-version": "2022-11-28" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`GitHub API ${path.split("?")[0]} failed: ${res.status}`);
    return (await res.json()) as T;
  }

  private mapFiles(files: any[]): ChangedFile[] {
    return (files ?? []).slice(0, MAX_FILES).map((f) => ({
      path: String(f.filename),
      status: (["added", "removed", "renamed"].includes(f.status) ? f.status : "modified") as ChangedFile["status"],
      previousPath: f.previous_filename ?? undefined,
      additions: Number(f.additions) || 0,
      deletions: Number(f.deletions) || 0,
      binary: f.patch === undefined && (Number(f.changes) || 0) > 0,
      patch: typeof f.patch === "string" ? f.patch.slice(0, MAX_PATCH) : undefined,
    }));
  }

  async compare(repo: RepoRef, base: string, head: string) {
    const j = await this.get<{ files: any[] }>(repo, `/repos/${repo.fullName}/compare/${base}...${head}`);
    return this.mapFiles(j.files);
  }
  async commit(repo: RepoRef, sha: string) {
    const j = await this.get<{ files: any[] }>(repo, `/repos/${repo.fullName}/commits/${sha}`);
    return this.mapFiles(j.files);
  }
  async listFiles(repo: RepoRef, ref: string) {
    const j = await this.get<{ tree: Array<{ path: string; type: string }> }>(repo, `/repos/${repo.fullName}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
    return j.tree.filter((t) => t.type === "blob").map((t) => t.path).slice(0, 20_000);
  }
  async resolveRef(repo: RepoRef, ref: string) {
    const j = await this.get<{ sha: string }>(repo, `/repos/${repo.fullName}/commits/${encodeURIComponent(ref)}`);
    return j.sha;
  }
  async readFile(repo: RepoRef, path: string, ref: string, maxBytes = 100_000) {
    try {
      const j = await this.get<{ content?: string; size: number; encoding: string }>(repo, `/repos/${repo.fullName}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`);
      if (!j.content || j.size > maxBytes) return null;
      return Buffer.from(j.content, "base64").toString("utf8");
    } catch {
      return null;
    }
  }
}
