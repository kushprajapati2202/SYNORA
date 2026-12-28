import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const exec = promisify(execFile);

export type RepoHost = "github" | "gitlab";

// ── Normalised webhook events (provider payloads are untrusted input) ──
export interface NormalizedPush {
  kind: "push";
  repoExternalId: string;
  fullName: string;
  branch: string | null;
  headSha: string | null;
  beforeSha: string | null;
  deleted: boolean;
  compareUrl: string | null;
  pusher: string | null;
  headMessage: string;
  timestamp: string | null;
  commits: Array<{ id: string; message: string; author: string | null; added: string[]; modified: string[]; removed: string[] }>;
}

export interface NormalizedPullRequest {
  kind: "pull_request";
  repoExternalId: string;
  fullName: string;
  action: string;
  number: number;
  title: string;
  headSha: string | null;
  baseSha: string | null;
  baseRef: string | null;
  /** The source branch of the pull/merge request. */
  headRef: string | null;
  merged: boolean;
  url: string | null;
  author: string | null;
  updatedAt: string | null;
}

export type NormalizedEvent = NormalizedPush | NormalizedPullRequest;

export const str = (v: unknown, max = 500): string | null => (typeof v === "string" ? v.slice(0, max) : null);
export const sha = (v: unknown): string | null => (typeof v === "string" && /^[0-9a-f]{40}$/i.test(v) ? v.toLowerCase() : null);
export const paths = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 1000).map((p) => p.slice(0, 400)) : []);
/** A branch/ref name that is safe to pass to git or an API path: no option injection, no traversal. */
export const isSafeRef = (ref: string) => /^[A-Za-z0-9._\/-]{1,200}$/.test(ref) && !ref.startsWith("-") && !ref.includes("..");
export const ZERO_SHA = /^0{40}$/;

// ── Repository content providers ─────────────────────────────────────
export interface ChangedFile {
  path: string;
  status: "added" | "modified" | "removed" | "renamed";
  previousPath?: string;
  additions: number;
  deletions: number;
  binary: boolean;
  /** Unified diff hunk text. Used for analysis only; never persisted. */
  patch?: string;
}

export interface RepoRef {
  provider?: string;
  fullName: string;
  repoExternalId?: string;
  installationExternalId?: string | null;
  /** GitLab only: instance base URL (validated against GITLAB_ALLOWED_HOSTS). */
  apiBaseUrl?: string | null;
  localPath?: string | null;
}

export interface RepoProvider {
  readonly name: "github" | "gitlab" | "local";
  compare(repo: RepoRef, base: string, head: string): Promise<ChangedFile[]>;
  commit(repo: RepoRef, sha: string): Promise<ChangedFile[]>;
  listFiles(repo: RepoRef, ref: string): Promise<string[]>;
  /** Resolve a branch/ref to a commit SHA. */
  resolveRef(repo: RepoRef, ref: string): Promise<string>;
  readFile(repo: RepoRef, path: string, ref: string, maxBytes?: number): Promise<string | null>;
  /** Optional: find files referencing identifiers (used for impact suggestions). */
  grep?(repo: RepoRef, ref: string, identifiers: string[]): Promise<Array<{ path: string; identifier: string }>>;
}

export const MAX_FILES = 300;
export const MAX_PATCH = 60_000;
/** Local clone provider for development, tests and offline demos. Read-only git commands only. */
export class LocalGitProvider implements RepoProvider {
  readonly name = "local" as const;

  private async git(repo: RepoRef, args: string[]): Promise<string> {
    if (!repo.localPath || !existsSync(repo.localPath)) throw new Error("Repository has no accessible local path");
    const { stdout } = await exec("git", ["-C", repo.localPath, ...args], { maxBuffer: 20 * 1024 * 1024 });
    return stdout;
  }

  private async diff(repo: RepoRef, range: string[]): Promise<ChangedFile[]> {
    const status = await this.git(repo, ["diff", "--name-status", "-M", ...range]);
    const numstat = await this.git(repo, ["diff", "--numstat", "-M", ...range]);
    const patchText = await this.git(repo, ["diff", "-M", "--unified=2", ...range]);
    const patches = new Map<string, string>();
    for (const chunk of patchText.split(/^diff --git /m).slice(1)) {
      const m = /^a\/(.+?) b\/(.+?)\n/.exec(chunk);
      if (m) patches.set(m[2]!, chunk.slice(0, MAX_PATCH));
    }
    const counts = new Map<string, { a: number; d: number; bin: boolean }>();
    for (const line of numstat.trim().split("\n").filter(Boolean)) {
      const [a, d, ...rest] = line.split("\t");
      const p = rest.join("\t").replace(/.*=> /, "").replace(/[{}]/g, "");
      counts.set(p, { a: Number(a) || 0, d: Number(d) || 0, bin: a === "-" });
    }
    return status
      .trim()
      .split("\n")
      .filter(Boolean)
      .slice(0, MAX_FILES)
      .map((line) => {
        const [code, p1, p2] = line.split("\t");
        const c = code ?? "M";
        const path = (c.startsWith("R") ? p2 : p1) ?? "";
        const n = counts.get(path);
        return {
          path,
          status: c.startsWith("A") ? "added" : c.startsWith("D") ? "removed" : c.startsWith("R") ? "renamed" : "modified",
          previousPath: c.startsWith("R") ? p1 : undefined,
          additions: n?.a ?? 0,
          deletions: n?.d ?? 0,
          binary: n?.bin ?? false,
          patch: patches.get(path),
        } satisfies ChangedFile;
      });
  }

  compare(repo: RepoRef, base: string, head: string) {
    if (!isSafeRef(base) || !isSafeRef(head)) throw new Error("invalid ref");
    return this.diff(repo, [base, head]);
  }
  async commit(repo: RepoRef, sha: string) {
    if (!isSafeRef(sha)) throw new Error("invalid ref");
    const parents = (await this.git(repo, ["rev-list", "--parents", "-n", "1", sha])).trim().split(" ");
    if (parents.length < 2) return this.diff(repo, ["4b825dc642cb6eb9a060e54bf8d69288fbee4904", sha]); // empty tree
    return this.diff(repo, [`${sha}^`, sha]);
  }
  async listFiles(repo: RepoRef, ref: string) {
    return (await this.git(repo, ["ls-tree", "-r", "--name-only", ref])).split("\n").filter(Boolean).slice(0, 20_000);
  }
  async resolveRef(repo: RepoRef, ref: string) {
    if (!isSafeRef(ref)) throw new Error("invalid ref");
    return (await this.git(repo, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();
  }
  async readFile(repo: RepoRef, path: string, ref: string, maxBytes = 100_000) {
    if (!isSafeRef(ref)) return null;
    try {
      const size = Number((await this.git(repo, ["cat-file", "-s", `${ref}:${path}`])).trim());
      if (!Number.isFinite(size) || size > maxBytes) return null;
      return await this.git(repo, ["show", `${ref}:${path}`]);
    } catch {
      return null;
    }
  }
  async grep(repo: RepoRef, ref: string, identifiers: string[]) {
    if (!isSafeRef(ref)) return [];
    const out: Array<{ path: string; identifier: string }> = [];
    for (const id of identifiers.slice(0, 10)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{1,60}$/.test(id)) continue;
      try {
        const r = await this.git(repo, ["grep", "-l", "-w", "-F", id, ref, "--"]);
        for (const line of r.split("\n").filter(Boolean).slice(0, 50)) out.push({ path: line.replace(`${ref}:`, ""), identifier: id });
      } catch {
        /* git grep exits 1 when nothing matches */
      }
    }
    return out;
  }
}
