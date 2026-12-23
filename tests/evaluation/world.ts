/**
 * Shared fixture for the benchmarks: an in-process DevMemory stack on the test
 * database (never the dev database), listening on a real port so MCP clients
 * (including external agents) can connect over Streamable HTTP.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import setupTestDb from "../support/global-setup.js";
import { createHarness, git, pushPayload, sendWebhook, TestUser, writeFiles, type Harness } from "../support/harness.js";

export interface World {
  h: Harness;
  baseUrl: string;
  owner: TestUser;
  orgId: string;
  close(): Promise<void>;
}

export async function createWorld(opts: Parameters<typeof createHarness>[0] = {}): Promise<World> {
  await setupTestDb();
  const h = await createHarness(opts);
  await h.app.listen({ port: 0, host: "127.0.0.1" });
  const baseUrl = `http://127.0.0.1:${(h.app.server.address() as AddressInfo).port}`;
  const owner = await TestUser.signup(h, "owner@bench.test", "Bench Owner");
  const orgId = (await owner.ok("POST", "/api/orgs", { name: "Bench Agency" })).id as string;
  return { h, baseUrl, owner, orgId, close: () => h.close() };
}

export async function mcpClient(baseUrl: string, token: string, session: string) {
  const client = new Client({ name: `bench-${session}`, version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}`, "x-devmemory-session": session } } }));
  const call = async <T = any>(name: string, args: Record<string, unknown>): Promise<T> => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as Array<{ text: string }>)[0]!.text;
    if (r.isError) throw new Error(`${name}: ${text}`);
    return JSON.parse(text) as T;
  };
  return { client, call, close: () => client.close() };
}

let repoSeq = 700000;

/** A project with its own git repository, connected through the local provider. */
export async function createRepoProject(w: World, name: string, files: Record<string, string>, opts: { description?: string; framework?: string } = {}) {
  const projectId = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name, description: opts.description ?? "", framework: opts.framework })).id as string;
  const dir = mkdtempSync(join(tmpdir(), "devmemory-bench-"));
  git(dir, "init", "-q", "-b", "main");
  writeFiles(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "Initial commit");
  const repo = { id: ++repoSeq, fullName: `bench/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` };
  await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects/${projectId}/repositories`, { full_name: repo.fullName, repo_external_id: String(repo.id), default_branch: "main", local_path: dir });
  await w.h.drain();
  return { projectId, dir, repo };
}

/** Commit a change and deliver it as a signed GitHub push webhook; returns the change event id. */
export async function pushChange(w: World, p: { dir: string; repo: { id: number; fullName: string } }, message: string, change: { write?: Record<string, string>; remove?: string[]; move?: Array<[string, string]> }) {
  const before = git(p.dir, "rev-parse", "HEAD");
  if (change.write) writeFiles(p.dir, change.write);
  for (const f of change.remove ?? []) git(p.dir, "rm", "-q", f);
  for (const [from, to] of change.move ?? []) git(p.dir, "mv", from, to);
  git(p.dir, "add", "-A");
  git(p.dir, "commit", "-q", "--allow-empty", "-m", message);
  const after = git(p.dir, "rev-parse", "HEAD");
  const res = await sendWebhook(w.h, "push", pushPayload(p.repo, p.dir, before, after, message), `bench-${after}`);
  if (res.statusCode !== 202) throw new Error(`webhook ${res.statusCode}: ${res.body}`);
  await w.h.drain();
  return { changeEventId: res.json().changeEventId as string, sha: after };
}

export async function agentToken(w: World, projectIds: string[], name = "bench agent") {
  const r = await w.owner.ok("POST", `/api/orgs/${w.orgId}/agents`, { name, tool_type: "claude_code", project_ids: projectIds });
  return { id: r.installation?.id ?? r.id, token: r.token as string };
}

export function percentile(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
}
