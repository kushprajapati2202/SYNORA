/**
 * Two-way Irys: an agent that keeps findings in its own local Irys Stateful
 * Swarms Blackboard (the real @iqidis/blackboard-mcp process) imports them
 * into DevMemory, where other developers' agents can retrieve them.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { BlackboardMcpAdapter } from "@devmemory/irys-adapter";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, TestUser, type Harness } from "../support/harness.js";

async function call<T = any>(client: Client, name: string, args: Record<string, unknown>): Promise<T> {
  const r = await client.callTool({ name, arguments: args });
  const text = (r.content as Array<{ text: string }>)[0]!.text;
  if (r.isError) throw new Error(text);
  return JSON.parse(text) as T;
}

describe("import_blackboard_entries (real @iqidis/blackboard-mcp)", () => {
  let h: Harness;
  let devmemory: Client;
  let blackboard: Client;
  let owner: TestUser, orgId: string;
  let projectA: string, projectB: string;
  let bbId: string;
  let state: any;

  beforeAll(async () => {
    h = await createHarness();
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    const baseUrl = `http://127.0.0.1:${(h.app.server.address() as AddressInfo).port}`;
    owner = await TestUser.signup(h, "owner@bb.test", "Owner");
    orgId = (await owner.ok("POST", "/api/orgs", { name: "BB Agency" })).id;
    projectA = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Clinic API" })).id;
    projectB = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Other" })).id;
    const agent = await owner.ok("POST", `/api/orgs/${orgId}/agents`, { name: "codex", tool_type: "codex", project_ids: [projectA] });
    devmemory = new Client({ name: "test-codex", version: "1.0.0" });
    await devmemory.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { authorization: `Bearer ${agent.token}` } } }));

    // The developer's own local Blackboard, as `claude mcp add blackboard -- npx @iqidis/blackboard-mcp` would run it.
    const dir = mkdtempSync(join(tmpdir(), "devmemory-local-bb-"));
    const def = BlackboardMcpAdapter.defaultCommand();
    blackboard = new Client({ name: "local-agent", version: "1.0.0" });
    await blackboard.connect(new StdioClientTransport({ command: def.command, args: def.args, cwd: dir, env: { PATH: process.env.PATH ?? "", HOME: dir, CLAUDE_PROJECT_DIR: dir, BLACKBOARD_MCP_OUTPUT: "json" }, stderr: "ignore" }));
    bbId = (await call(blackboard, "bb_create", { task: "Investigate slow availability endpoint" })).blackboard_id;
    const first = await call(blackboard, "bb_add_entries", {
      blackboard_id: bbId,
      worker_id: "local-agent",
      entries: [
        { type: "observation", label: "Availability scans all rows", content: "GET /api/doctors/:id/availability scans every appointment of the doctor; no index on (doctor_id, starts_at).", confidence: 0.8, tags: ["performance"], source: { document: "src/routes/availability.js", section: "query", evidence: "select … where doctor_id = $1" } },
        { type: "strategy", label: "Cache slots for 60s", content: "Cache computed slots per doctor and day for 60 seconds.", confidence: 0.5 },
        { type: "gap", label: "Peak load unknown", content: "Nobody has measured requests per second at clinic opening time.", opens_questions: ["What is the peak request rate at 09:00?"] },
      ],
    });
    const [obs, cache] = first.created_entries.map((e: any) => e.id);
    await call(blackboard, "bb_add_entries", {
      blackboard_id: bbId,
      worker_id: "local-agent",
      entries: [
        { type: "strategy", label: "Add composite index instead", content: "Add an index on appointments (doctor_id, starts_at); caching is unnecessary once the scan is gone.", confidence: 0.8, supersedes_entries: [cache] },
        { type: "analysis", label: "Index alone may not suffice", content: "The slot generator is O(slots × appointments); an index does not fix that loop.", contradicts_entries: [obs], confidence: 0.6 },
      ],
    });
    state = await call(blackboard, "bb_get_state", { blackboard_id: bbId, entry_status: "active,disputed,superseded,retracted" });
  }, 60_000);

  afterAll(async () => {
    await blackboard?.close();
    await devmemory?.close();
    await h?.close();
  });

  it("imports active and disputed entries and open questions; skips superseded ones", async () => {
    expect(state.entries.some((e: any) => e.status === "superseded")).toBe(true);
    const r = await call(devmemory, "import_blackboard_entries", { project_id: projectA, blackboard_id: bbId, entries: state.entries, open_questions: state.signals, module: "availability" });
    expect(r.skipped).toEqual(expect.arrayContaining([expect.objectContaining({ reason: "entry is superseded on the Blackboard" })]));
    const types = Object.fromEntries(r.imported.map((x: any) => [x.blackboard_ref, x.type]));
    const gap = state.entries.find((e: any) => e.type === "gap");
    expect(types[gap.id]).toBe("question");
    expect(r.imported_count).toBe(r.imported.length);
    const questions = r.imported.filter((x: any) => x.type === "question");
    expect(questions.length).toBeGreaterThanOrEqual(2); // the gap entry and its opened question signal
    // bb_add_entries marks a contradicted entry disputed; it is imported and tagged.
    const disputed = state.entries.find((e: any) => e.status === "disputed");
    expect(disputed).toBeTruthy();
    const found = await call(devmemory, "search_project_memory", { project_id: projectA, query: disputed.label });
    const hit = found.results.find((x: any) => x.title === disputed.label);
    expect(hit).toBeTruthy();
    const detail = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${hit.id}`);
    expect(detail.item.tags).toEqual(expect.arrayContaining(["blackboard", "bb:disputed"]));
    expect(detail.item.status).toBe("reported");
    expect(detail.item.content.blackboard).toMatchObject({ blackboard_id: bbId, entry_id: disputed.id, entry_status: "disputed" });
  }, 30_000);

  it("re-importing is a no-op", async () => {
    const r = await call(devmemory, "import_blackboard_entries", { project_id: projectA, blackboard_id: bbId, entries: state.entries, open_questions: state.signals });
    expect(r.imported_count).toBe(0);
    expect(r.already_present).toBe(r.imported.length);
  }, 30_000);

  it("another agent's context package now includes the findings, as reported", async () => {
    const ctx = await call(devmemory, "get_project_context", { project_id: projectA, task_description: "Speed up the doctor availability endpoint index" });
    const facts = [...ctx.modules, ...ctx.open_tasks, ...ctx.known_issues];
    const imported = facts.filter((f: any) => f.title === "Availability scans all rows" || f.title === "Add composite index instead");
    expect(imported.length).toBeGreaterThan(0);
    expect(imported.every((f: any) => f.status === "reported")).toBe(true);
  });

  it("cannot import into a project the agent is not scoped to", async () => {
    await expect(call(devmemory, "import_blackboard_entries", { project_id: projectB, blackboard_id: bbId, entries: state.entries })).rejects.toThrow(/not_found/);
  });
});
