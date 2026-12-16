/**
 * IrysAdapter — DevMemory's boundary to Irys Stateful Swarms persistent state
 * (PRD §12). PostgreSQL stays authoritative; this adapter only mirrors
 * redacted, structured knowledge into a per-project Blackboard.
 *
 * Validated against @iqidis/blackboard-mcp 0.2.4 (dl1683/irys-stateful-swarms):
 *  - stdio MCP server, 14 bb_* tools, JSON output via BLACKBOARD_MCP_OUTPUT=json
 *  - state persisted as JSON files under $CLAUDE_PROJECT_DIR/.blackboard/<id>/
 *  - no authentication or tenant isolation → DevMemory enforces access before
 *    every call and never lets MCP clients pick a blackboard id
 *  - no idempotency key on bb_add_entries → we embed a marker and check it
 *  - in-process state cache → exactly ONE writer process per data directory
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export type BlackboardEntryType = "observation" | "analysis" | "calculation" | "strategy" | "gap";

export interface IrysEntryInput {
  /** Stable marker used to make retries idempotent, e.g. dm:<knowledgeId>:v<version>. */
  idempotencyKey: string;
  type: BlackboardEntryType;
  label: string;
  content: string;
  source: { document: string; section: string; evidence: string };
  confidence: number;
  tags: string[];
  supersedes?: string[];
  contradicts?: string[];
}

export interface IrysWorkspaceState {
  workspaceRef: string;
  task: string;
  iteration: number;
  totalEntries: number;
  activeEntries: number;
  openSignals: number;
  entries: Array<{ id: string; type: string; label: string; status: string; confidence: number; content: string }>;
}

export interface IrysAdapter {
  readonly name: string;
  createProjectWorkspace(input: { organizationId: string; projectId: string; projectName: string }): Promise<{ workspaceRef: string }>;
  /** Returns the entry reference; when the idempotency marker already exists, returns the existing entry. */
  addEntry(input: { workspaceRef: string; entry: IrysEntryInput; workerId: string }): Promise<{ reference: string; stateVersion: string; deduplicated: boolean }>;
  getState(input: { workspaceRef: string; maxEntries?: number }): Promise<IrysWorkspaceState>;
  healthCheck(): Promise<{ healthy: boolean; detail: string }>;
  close(): Promise<void>;
}

export class IrysUnavailableError extends Error {}

const MARKER = (key: string) => `⟦${key}⟧`;

// ── Real implementation: Blackboard MCP over stdio ───────────────────

export interface BlackboardOptions {
  /** Server-side directory for persisted state (never exposed to clients). */
  dataDir: string;
  command?: string;
  args?: string[];
  callTimeoutMs?: number;
}

export class BlackboardMcpAdapter implements IrysAdapter {
  readonly name = "blackboard-mcp";
  private client: Client | null = null;
  private connecting: Promise<Client> | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private opts: BlackboardOptions) {}

  static defaultCommand(): { command: string; args: string[] } {
    const require = createRequire(import.meta.url);
    const pkg = require.resolve("@iqidis/blackboard-mcp/package.json");
    return { command: process.execPath, args: [join(dirname(pkg), "dist", "index.js")] };
  }

  private async connect(): Promise<Client> {
    if (this.client) return this.client;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const dataDir = resolve(this.opts.dataDir);
      mkdirSync(dataDir, { recursive: true });
      const def = BlackboardMcpAdapter.defaultCommand();
      const transport = new StdioClientTransport({
        command: this.opts.command ?? def.command,
        args: this.opts.args ?? def.args,
        cwd: dataDir,
        // Minimal environment: no DevMemory secrets reach the child process.
        env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? dataDir, CLAUDE_PROJECT_DIR: dataDir, BLACKBOARD_MCP_OUTPUT: "json" },
        stderr: "ignore",
      });
      const client = new Client({ name: "devmemory-irys-adapter", version: "0.1.0" });
      transport.onclose = () => {
        this.client = null;
      };
      await client.connect(transport);
      this.client = client;
      return client;
    })();
    try {
      return await this.connecting;
    } catch (e) {
      throw new IrysUnavailableError(`Blackboard MCP failed to start: ${(e as Error).message}`);
    } finally {
      this.connecting = null;
    }
  }

  /** Serialise calls: the upstream server keeps in-memory state per process. */
  private call<T>(tool: string, args: Record<string, unknown>): Promise<T> {
    const run = async () => {
      const client = await this.connect();
      let res;
      try {
        res = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: this.opts.callTimeoutMs ?? 15_000 });
      } catch (e) {
        await this.close().catch(() => {});
        throw new IrysUnavailableError(`${tool} failed: ${(e as Error).message}`);
      }
      const text = (res.content as Array<{ type: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "{}";
      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(`${tool}: unexpected non-JSON response`);
      }
      if (json?.error) throw new Error(`${tool}: ${json.error}`);
      return json as T;
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  async createProjectWorkspace(input: { organizationId: string; projectId: string; projectName: string }) {
    const r = await this.call<{ blackboard_id: string }>("bb_create", {
      task: `DevMemory project knowledge: ${input.projectName.slice(0, 120)}`,
      metadata: JSON.stringify({ devmemory_project_id: input.projectId, devmemory_organization_id: input.organizationId, schema: 1 }),
    });
    if (!r.blackboard_id) throw new Error("bb_create returned no blackboard_id");
    return { workspaceRef: r.blackboard_id };
  }

  async addEntry(input: { workspaceRef: string; entry: IrysEntryInput; workerId: string }) {
    const marker = MARKER(input.entry.idempotencyKey);
    const existing = await this.call<{ entry_results: Array<{ entry_id: string }> }>("bb_search", { blackboard_id: input.workspaceRef, query: marker, max_results: 1, context_chars: 10 });
    if (existing.entry_results?.length) {
      return { reference: existing.entry_results[0]!.entry_id, stateVersion: "unchanged", deduplicated: true };
    }
    const e = input.entry;
    const r = await this.call<{ created_entries: Array<{ id: string }>; summary: { total_entries: number; iteration: number } }>("bb_add_entries", {
      blackboard_id: input.workspaceRef,
      worker_id: input.workerId,
      entries: [
        {
          type: e.type,
          label: e.label.slice(0, 60),
          content: `${e.content}\n${marker}`,
          source: e.source,
          confidence: Math.max(0, Math.min(1, e.confidence)),
          tags: e.tags.slice(0, 20),
          supersedes_entries: e.supersedes ?? [],
          contradicts_entries: e.contradicts ?? [],
        },
      ],
    });
    const ref = r.created_entries?.[0]?.id;
    if (!ref) throw new Error("bb_add_entries returned no entry id");
    return { reference: ref, stateVersion: `i${r.summary?.iteration ?? 0}.n${r.summary?.total_entries ?? 0}`, deduplicated: false };
  }

  async getState(input: { workspaceRef: string; maxEntries?: number }): Promise<IrysWorkspaceState> {
    const r = await this.call<any>("bb_get_state", { blackboard_id: input.workspaceRef, entry_status: "active,disputed,superseded", max_entries: input.maxEntries ?? 50 });
    return {
      workspaceRef: r.blackboard_id,
      task: r.task,
      iteration: r.summary?.iteration ?? 0,
      totalEntries: r.summary?.total_entries ?? 0,
      activeEntries: r.summary?.active_entries ?? 0,
      openSignals: r.summary?.open_signals ?? 0,
      entries: (r.entries ?? []).map((x: any) => ({ id: x.id, type: x.type, label: x.label, status: x.status, confidence: x.confidence, content: String(x.content ?? "").slice(0, 500) })),
    };
  }

  async healthCheck() {
    try {
      await this.call("bb_list", {});
      return { healthy: true, detail: `blackboard-mcp reachable (data dir ${resolve(this.opts.dataDir)})` };
    } catch (e) {
      return { healthy: false, detail: (e as Error).message };
    }
  }

  async close() {
    const c = this.client;
    this.client = null;
    await c?.close().catch(() => {});
  }
}

// ── In-memory implementation (tests and outage simulation) ───────────

export class InMemoryIrysAdapter implements IrysAdapter {
  readonly name = "memory";
  available = true;
  private boards = new Map<string, { task: string; entries: Array<{ id: string; key: string; type: string; label: string; status: string; confidence: number; content: string }> }>();
  private seq = 0;

  private check() {
    if (!this.available) throw new IrysUnavailableError("Irys adapter unavailable (simulated outage)");
  }
  async createProjectWorkspace(input: { projectId: string; projectName: string }) {
    this.check();
    const ref = `mem-${input.projectId.slice(0, 8)}-${++this.seq}`;
    this.boards.set(ref, { task: input.projectName, entries: [] });
    return { workspaceRef: ref };
  }
  async addEntry(input: { workspaceRef: string; entry: IrysEntryInput }) {
    this.check();
    const b = this.boards.get(input.workspaceRef);
    if (!b) throw new Error("Blackboard not found");
    const found = b.entries.find((e) => e.key === input.entry.idempotencyKey);
    if (found) return { reference: found.id, stateVersion: "unchanged", deduplicated: true };
    for (const s of input.entry.supersedes ?? []) {
      const t = b.entries.find((e) => e.id === s);
      if (t) t.status = "superseded";
    }
    const id = `e${b.entries.length + 1}`;
    b.entries.push({ id, key: input.entry.idempotencyKey, type: input.entry.type, label: input.entry.label, status: "active", confidence: input.entry.confidence, content: input.entry.content });
    return { reference: id, stateVersion: `n${b.entries.length}`, deduplicated: false };
  }
  async getState(input: { workspaceRef: string }) {
    this.check();
    const b = this.boards.get(input.workspaceRef);
    if (!b) throw new Error("Blackboard not found");
    return { workspaceRef: input.workspaceRef, task: b.task, iteration: 0, totalEntries: b.entries.length, activeEntries: b.entries.filter((e) => e.status === "active").length, openSignals: 0, entries: b.entries.map(({ key: _k, ...e }) => e) };
  }
  async healthCheck() {
    return { healthy: this.available, detail: this.available ? "in-memory adapter" : "simulated outage" };
  }
  async close() {}
}

export class DisabledIrysAdapter implements IrysAdapter {
  readonly name = "disabled";
  private fail(): never {
    throw new IrysUnavailableError("Irys integration is disabled (IRYS_ADAPTER=disabled)");
  }
  async createProjectWorkspace(): Promise<{ workspaceRef: string }> {
    this.fail();
  }
  async addEntry(): Promise<{ reference: string; stateVersion: string; deduplicated: boolean }> {
    this.fail();
  }
  async getState(): Promise<IrysWorkspaceState> {
    this.fail();
  }
  async healthCheck() {
    return { healthy: false, detail: "disabled" };
  }
  async close() {}
}

export function createIrysAdapterFromEnv(): IrysAdapter {
  const kind = process.env.IRYS_ADAPTER ?? "blackboard";
  if (kind === "memory") return new InMemoryIrysAdapter();
  if (kind === "disabled") return new DisabledIrysAdapter();
  const custom = process.env.IRYS_BLACKBOARD_COMMAND && process.env.IRYS_BLACKBOARD_COMMAND !== "node-local";
  return new BlackboardMcpAdapter({
    dataDir: process.env.IRYS_BLACKBOARD_DIR ?? "./data/irys",
    command: custom ? process.env.IRYS_BLACKBOARD_COMMAND : undefined,
    args: custom ? (process.env.IRYS_BLACKBOARD_ARGS ?? "").split(" ").filter(Boolean) : undefined,
  });
}
