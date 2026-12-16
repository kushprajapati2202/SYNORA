import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, afterAll } from "vitest";
import { BlackboardMcpAdapter, InMemoryIrysAdapter, IrysUnavailableError, type IrysEntryInput } from "../src/index.js";

const entry = (key: string, extra: Partial<IrysEntryInput> = {}): IrysEntryInput => ({
  idempotencyKey: key,
  type: "observation",
  label: "Payments use Razorpay",
  content: "[decision] Payments use Razorpay",
  source: { document: "devmemory:knowledge/x", section: "v1", evidence: "agent_report" },
  confidence: 0.8,
  tags: ["dm-type:decision"],
  ...extra,
});

describe("InMemoryIrysAdapter", () => {
  it("is idempotent per key and supports supersession", async () => {
    const a = new InMemoryIrysAdapter();
    const { workspaceRef } = await a.createProjectWorkspace({ projectId: "p1", projectName: "P" });
    const r1 = await a.addEntry({ workspaceRef, entry: entry("dm:x:v1") });
    const r2 = await a.addEntry({ workspaceRef, entry: entry("dm:x:v1") });
    expect(r2).toMatchObject({ reference: r1.reference, deduplicated: true });
    await a.addEntry({ workspaceRef, entry: entry("dm:x:v2", { supersedes: [r1.reference] }) });
    const s = await a.getState({ workspaceRef });
    expect(s.entries.map((e) => e.status)).toEqual(["superseded", "active"]);
  });
  it("simulates outages", async () => {
    const a = new InMemoryIrysAdapter();
    a.available = false;
    await expect(a.createProjectWorkspace({ projectId: "p", projectName: "P" })).rejects.toBeInstanceOf(IrysUnavailableError);
  });
});

// Real upstream integration: spawns @iqidis/blackboard-mcp over stdio.
describe("BlackboardMcpAdapter (real @iqidis/blackboard-mcp)", () => {
  const dir = mkdtempSync(join(tmpdir(), "devmemory-irys-"));
  const a = new BlackboardMcpAdapter({ dataDir: dir });
  afterAll(() => a.close());

  it("creates a workspace, writes idempotently, supersedes and reads state back", async () => {
    expect((await a.healthCheck()).healthy).toBe(true);
    const { workspaceRef } = await a.createProjectWorkspace({ organizationId: "o", projectId: "p", projectName: "Shop" });
    const r1 = await a.addEntry({ workspaceRef, entry: entry("dm:k1:v1"), workerId: "devmemory:test" });
    const dup = await a.addEntry({ workspaceRef, entry: entry("dm:k1:v1"), workerId: "devmemory:test" });
    expect(dup).toMatchObject({ reference: r1.reference, deduplicated: true });
    const r2 = await a.addEntry({ workspaceRef, entry: entry("dm:k1:v2", { content: "[decision] v2", supersedes: [r1.reference] }), workerId: "devmemory:test" });
    expect(r2.reference).not.toBe(r1.reference);
    const state = await a.getState({ workspaceRef });
    expect(state.totalEntries).toBe(2);
    expect(state.entries.find((e) => e.id === r1.reference)?.status).toBe("superseded");
    expect(state.task).toContain("Shop");
  }, 30_000);
});
