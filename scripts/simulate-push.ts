/**
 * Send an authenticated push webhook for the latest commit of a local clone.
 *
 *   npm run simulate:push -- <repo-dir> <repo-or-project-id> <full-name> [--gitlab] [--secret <webhook-secret>]
 *
 * GitHub deliveries are HMAC-signed; GitLab deliveries carry X-Gitlab-Token.
 * The secret defaults to GITHUB_WEBHOOK_SECRET / GITLAB_WEBHOOK_SECRET; pass the
 * per-repository secret shown when the repository was connected otherwise.
 */
import { execFileSync } from "node:child_process";
import { loadEnv } from "@devmemory/db";
import { signGithubPayload } from "@devmemory/core";

loadEnv();
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const gitlab = args.includes("--gitlab");
if (gitlab) args.splice(args.indexOf("--gitlab"), 1);
const secret = flag("--secret") ?? (gitlab ? process.env.GITLAB_WEBHOOK_SECRET : process.env.GITHUB_WEBHOOK_SECRET) ?? "";
const [dir, repoId, fullName] = args;
if (!dir || !repoId || !fullName || !secret) {
  console.error("usage: simulate-push <repo-dir> <repo-or-project-id> <full-name> [--gitlab] [--secret <webhook-secret>]");
  process.exit(1);
}
const git = (...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
const after = git("rev-parse", "HEAD");
const before = git("rev-parse", "HEAD~1");
const message = git("log", "-1", "--format=%s");
const author = git("log", "-1", "--format=%an");
const ref = `refs/heads/${git("rev-parse", "--abbrev-ref", "HEAD")}`;
const files = git("diff", "--name-status", before, after).split("\n").filter(Boolean).map((l) => l.split("\t"));
const changed = { added: files.filter((f) => f[0] === "A").map((f) => f[1]), modified: files.filter((f) => f[0] === "M").map((f) => f[1]), removed: files.filter((f) => f[0] === "D").map((f) => f[1]) };
const timestamp = new Date().toISOString();

const payload = JSON.stringify(
  gitlab
    ? { object_kind: "push", before, after, ref, checkout_sha: after, user_username: author, project_id: Number(repoId), project: { id: Number(repoId), path_with_namespace: fullName, web_url: `https://gitlab.com/${fullName}` }, commits: [{ id: after, message, timestamp, author: { name: author }, ...changed }], total_commits_count: 1 }
    : { ref, before, after, repository: { id: Number(repoId), full_name: fullName }, head_commit: { id: after, message, timestamp }, pusher: { name: author }, commits: [{ id: after, message, ...changed }] },
);
const delivery = `sim-${after}-${Date.now()}`;
const headers: Record<string, string> = gitlab
  ? { "content-type": "application/json", "x-gitlab-event": "Push Hook", "idempotency-key": delivery, "x-gitlab-token": secret }
  : { "content-type": "application/json", "x-github-event": "push", "x-github-delivery": delivery, "x-hub-signature-256": signGithubPayload(payload, secret) };
const api = process.env.PUBLIC_API_URL ?? "http://localhost:4000";
const res = await fetch(`${api}/webhooks/${gitlab ? "gitlab" : "github"}`, { method: "POST", body: payload, headers });
console.log(res.status, await res.text());
