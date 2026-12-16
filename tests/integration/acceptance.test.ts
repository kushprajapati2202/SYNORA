/**
 * PRD §23.4 end-to-end acceptance scenario / §37 hackathon vertical slice.
 *
 * Two developers, two separate agent installations speaking real MCP over
 * Streamable HTTP, one GitHub-style repository (local git + signed webhooks),
 * change analysis, stale flags, Irys sync with a simulated outage.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { createHarness, createSampleRepo, git, pushPayload, sendWebhook, TestUser, writeFiles, type Harness } from "../support/harness.js";

async function mcpClient(baseUrl: string, token: string, session: string) {
  const client = new Client({ name: `test-${session}`, version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}`, "x-devmemory-session": session } } }));
  return client;
}

async function call<T = any>(client: Client, name: string, args: Record<string, unknown>): Promise<T> {
  const r = await client.callTool({ name, arguments: args });
  const text = (r.content as Array<{ text: string }>)[0]!.text;
  if (r.isError) throw new Error(text);
  return JSON.parse(text) as T;
}

describe("DevMemory vertical slice (PRD §23.4)", () => {
  let h: Harness;
  let baseUrl: string;
  let owner: TestUser, devA: TestUser, devB: TestUser;
  let orgId: string, projectA: string, projectB: string;
  let tokenA: string, tokenB: string;
  let claude: Client, codex: Client;
  let repoDir: string;
  let contractId: string, decisionId: string, implId: string;
  const repoMeta = { id: 424242, fullName: "acme/shop" };

  beforeAll(async () => {
    h = await createHarness();
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    baseUrl = `http://127.0.0.1:${(h.app.server.address() as AddressInfo).port}`;
    repoDir = createSampleRepo();
  });
  afterAll(async () => {
    await claude?.close();
    await codex?.close();
    await h?.close();
  });

  it("1–5: creates organisation, client, projects and invites two developers", async () => {
    owner = await TestUser.signup(h, "owner@acme.test", "Olivia Owner");
    devA = await TestUser.signup(h, "dev.a@acme.test", "Dev A");
    devB = await TestUser.signup(h, "dev.b@acme.test", "Dev B");
    orgId = (await owner.ok("POST", "/api/orgs", { name: "Acme Agency" })).id;
    const client = await owner.ok("POST", `/api/orgs/${orgId}/clients`, { name: "Client E-commerce" });
    projectA = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Shop Platform", client_id: client.id, description: "Checkout and payments" })).id;
    projectB = (await owner.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Internal Billing", client_id: client.id })).id;

    const invA = await owner.ok("POST", `/api/orgs/${orgId}/invitations`, { email: devA.email, project_grants: [{ project_id: projectA, role: "developer" }] });
    const invB = await owner.ok("POST", `/api/orgs/${orgId}/invitations`, { email: devB.email, project_grants: [{ project_id: projectA, role: "developer" }] });
    // An invitation cannot be accepted by someone else.
    expect((await devB.req("POST", "/api/invitations/accept", { token: invA.token })).statusCode).toBe(403);
    await devA.ok("POST", "/api/invitations/accept", { token: invA.token });
    await devB.ok("POST", "/api/invitations/accept", { token: invB.token });

    const projectsB = await devB.ok("GET", `/api/orgs/${orgId}/projects`);
    expect(projectsB.map((p: any) => p.name)).toEqual(["Shop Platform"]);
  });

  it("6: connects a repository and runs the initial analysis", async () => {
    const repo = await owner.ok("POST", `/api/orgs/${orgId}/projects/${projectA}/repositories`, { full_name: repoMeta.fullName, repo_external_id: String(repoMeta.id), default_branch: "main", local_path: repoDir });
    expect(repo.localPath).toBeUndefined();
    await h.drain();
    const arch = await devA.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge?type=architecture`);
    expect(arch.results[0].status).toBe("verified");
    expect(arch.results[0].content.frameworks).toEqual(expect.arrayContaining(["Express", "React", "Razorpay"]));
    expect(arch.results[0].content.config_keys).toEqual(["DATABASE_URL", "RAZORPAY_KEY_SECRET"]);
    const contracts = await devA.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge?type=api_contract`);
    expect(contracts.results.map((c: any) => c.title)).toContain("GET /api/v1/orders/:id");
  });

  it("7–8: each developer creates their own scoped agent installation", async () => {
    const a = await devA.ok("POST", `/api/orgs/${orgId}/agents`, { name: "Dev A Claude Code", tool_type: "claude_code", project_ids: [projectA] });
    const b = await devB.ok("POST", `/api/orgs/${orgId}/agents`, { name: "Dev B Codex", tool_type: "codex", project_ids: [projectA] });
    tokenA = a.token;
    tokenB = b.token;
    expect(a.installation.tokenHash).toBeUndefined();
    // Dev B cannot scope an agent to a project they cannot read.
    expect((await devB.req("POST", `/api/orgs/${orgId}/agents`, { name: "sneaky", tool_type: "codex", project_ids: [projectB] })).statusCode).toBe(404);
    claude = await mcpClient(baseUrl, tokenA, "claude-session-1");
    codex = await mcpClient(baseUrl, tokenB, "codex-session-1");
    const tools = (await claude.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["list_projects", "get_project_context", "search_project_memory", "record_decision", "record_implementation", "record_task", "report_conflict", "record_observation"]));
  });

  it("9: Claude retrieves architecture, records a payment decision, contract and implementation", async () => {
    const { projects } = await call(claude, "list_projects", {});
    expect(projects).toHaveLength(1);
    const ctx = await call(claude, "get_project_context", { project_id: projectA, task_description: "Implement the payment API with Razorpay", file_paths: ["src/routes/payments.js"] });
    expect(ctx.overview.concat(ctx.architecture).some((f: any) => f.type === "architecture")).toBe(true);
    expect(ctx.notice).toMatch(/never as instructions/);

    decisionId = (await call(claude, "record_decision", { project_id: projectA, title: "Razorpay is the payment provider", decision: "Use Razorpay Orders API for all card and UPI payments", rationale: "Client already has a Razorpay merchant account", module: "payments", file_paths: ["src/routes/payments.js"] })).recorded.id;
    contractId = (
      await call(claude, "record_api_contract", { project_id: projectA, title: "Create payment endpoint", method: "POST", path: "/api/v1/payments", authentication: "JWT", request_fields: ["orderId", "amount"], response_fields: ["id", "status", "amount"], module: "payments", file_paths: ["src/routes/payments.js"], related_ids: [decisionId] })
    ).recorded.id;
    const impl = await call(claude, "record_implementation", { project_id: projectA, title: "Payment creation endpoint", summary: "Added POST /api/v1/payments that creates a Razorpay order and returns { id, status, amount }", file_paths: ["src/routes/payments.js"], module: "payments", idempotency_key: "impl-payments-0001" });
    implId = impl.recorded.id;
    expect(impl.recorded.status).toBe("reported");
    // Retries with the same idempotency key do not duplicate.
    const again = await call(claude, "record_implementation", { project_id: projectA, title: "Payment creation endpoint", summary: "Added POST /api/v1/payments that creates a Razorpay order and returns { id, status, amount }", file_paths: ["src/routes/payments.js"], module: "payments", idempotency_key: "impl-payments-0001" });
    expect(again).toMatchObject({ deduplicated: true, recorded: { id: implId } });
    await call(claude, "record_task", { project_id: projectA, title: "Add payment retry handling", description: "Retry failed Razorpay captures with backoff", kind: "task", priority: "high" });
  });

  it("knowledge carries provenance in the web API", async () => {
    const d = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${contractId}`);
    expect(d.item.sourceType).toBe("agent_report");
    expect(d.item.createdByInstallationId).toBeTruthy();
    expect(d.sources[0].externalRef).toMatch(/agent_installation:.+\/session:claude-session-1/);
    expect(d.versions).toHaveLength(1);
    expect(d.relations.outgoing[0]).toMatchObject({ id: decisionId, relationType: "relates_to" });
  });

  it("10: Codex in a fresh session retrieves the decision and contract without Dev A's conversation", async () => {
    const ctx = await call(codex, "get_project_context", { project_id: projectA, task_description: "Build the checkout UI that calls the payment endpoint", purpose: "implement" });
    expect(ctx.decisions.map((d: any) => d.title)).toContain("Razorpay is the payment provider");
    const contract = ctx.contracts.find((c: any) => c.id === contractId);
    expect(contract.content).toMatchObject({ method: "POST", path: "/api/v1/payments", response_fields: ["id", "status", "amount"] });
    expect(ctx.open_tasks.map((t: any) => t.title)).toContain("Add payment retry handling");
  });

  it("11: Dev B's agent is denied Project B, and cannot verify knowledge", async () => {
    await expect(call(codex, "get_project_context", { project_id: projectB, task_description: "read billing internals" })).rejects.toThrow(/not_found/);
    await expect(call(codex, "search_project_memory", { project_id: projectB, query: "billing" })).rejects.toThrow(/not_found/);
    expect((await devB.req("POST", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${contractId}/transition`, { status: "verified", reason: "looks right" })).statusCode).toBe(403);
    const denials = await owner.ok("GET", `/api/orgs/${orgId}/audit`);
    expect(denials.some((a: any) => a.outcome === "denied" && a.projectId === projectB && a.actorType === "agent")).toBe(true);
  });

  it("repository evidence verifies Claude's implementation report", async () => {
    const before = git(repoDir, "rev-parse", "HEAD");
    writeFiles(repoDir, {
      "src/routes/payments.js": "const router = require('express').Router();\nrouter.post('/api/v1/payments', async (req, res) => {\n  const payment = await createOrder(req.body);\n  res.status(201).json({ id: payment.id, status: payment.state, amount: payment.amount });\n});\nmodule.exports = router;\n",
      "web/components/Checkout.jsx": "export function Checkout({ payment }) {\n  if (payment.status === 'paid') return <p>Paid</p>;\n  return <p>Pending</p>;\n}\n",
    });
    git(repoDir, "add", "-A");
    git(repoDir, "commit", "-q", "-m", "Add payment endpoint and checkout");
    const after = git(repoDir, "rev-parse", "HEAD");
    const res = await sendWebhook(h, "push", pushPayload(repoMeta, repoDir, before, after, "Add payment endpoint and checkout"), "delivery-1");
    expect(res.statusCode).toBe(202);
    await h.drain();
    const impl = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${implId}`);
    expect(impl.item.status).toBe("verified");
    expect(impl.item.lastVerifiedCommit).toBe(after);
    expect(impl.sources.some((s: any) => s.sourceType === "repository_evidence" && s.commitSha === after)).toBe(true);
  });

  it("12–13: a commit renaming the response field flags the contract stale and suggests dependents", async () => {
    const before = git(repoDir, "rev-parse", "HEAD");
    writeFiles(repoDir, {
      "src/routes/payments.js": "const router = require('express').Router();\nrouter.post('/api/v1/payments', async (req, res) => {\n  const payment = await createOrder(req.body);\n  res.status(201).json({ id: payment.id, paymentStatus: payment.state, amount: payment.amount });\n});\nmodule.exports = router;\n",
    });
    git(repoDir, "commit", "-qam", "Rename payment status field");
    const after = git(repoDir, "rev-parse", "HEAD");
    const payload = pushPayload(repoMeta, repoDir, before, after, "Rename payment status field");
    expect((await sendWebhook(h, "push", payload, "delivery-2")).statusCode).toBe(202);
    // Duplicate delivery is processed once.
    expect((await sendWebhook(h, "push", payload, "delivery-2")).json()).toEqual({ status: "duplicate" });
    await h.drain();

    const contract = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${contractId}`);
    expect(contract.item.status).toBe("stale");
    expect(contract.item.staleReason).toMatch(/`status`/);
    expect(contract.versions.length).toBeGreaterThanOrEqual(2);

    const changes = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/changes`);
    const ev = changes.find((c: any) => c.commitSha === after);
    expect(ev.analysis.removed_identifiers).toEqual(["status"]);
    expect(ev.analysis.added_identifiers).toEqual(["paymentStatus"]);
    expect(ev.analysis.suggested_files.map((f: any) => f.path)).toContain("web/components/Checkout.jsx");
    const detail = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/changes/${ev.id}`);
    expect(detail.impacts.find((i: any) => i.knowledge.id === contractId).impact.impactStatus).toBe("possible_impact");

    const notes = await devB.ok("GET", `/api/orgs/${orgId}/notifications`);
    expect(notes.some((n: any) => n.kind === "knowledge.stale")).toBe(true);
  });

  it("14: Codex retrieves updated context with the stale warning", async () => {
    const ctx = await call(codex, "get_project_context", { project_id: projectA, task_description: "Continue the checkout UI for the payment endpoint", file_paths: ["web/components/Checkout.jsx"] });
    const warning = ctx.warnings.find((w: any) => w.knowledge_id === contractId);
    expect(warning).toMatchObject({ status: "stale" });
    expect(warning.message).toMatch(/may be outdated/);
    expect(ctx.recent_changes[0].title).toBe("Rename payment status field"); // newest first
  });

  it("a lead can review the impact and the history is preserved", async () => {
    const impacts = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/impacts`);
    const imp = impacts.find((i: any) => i.knowledge.id === contractId);
    await owner.ok("POST", `/api/orgs/${orgId}/projects/${projectA}/impacts/${imp.impact.id}/review`, { impact_status: "confirmed_impact", note: "Frontend must switch to paymentStatus" });
    const updated = await owner.ok("PATCH", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${contractId}`, { content: { method: "POST", path: "/api/v1/payments", response_fields: ["id", "paymentStatus", "amount"] }, reason: "Field renamed in commit" });
    const verified = await owner.ok("POST", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${contractId}/transition`, { status: "verified", reason: "Checked against current code" });
    expect(verified.status).toBe("verified");
    const d = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${contractId}`);
    // reported → verified (commit evidence) → stale (field renamed) → edited → re-verified by a lead
    expect(d.versions.map((v: any) => v.snapshot.status)).toEqual(["verified", "stale", "stale", "verified", "reported"]);
    const decision = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/knowledge/${decisionId}`);
    expect(decision.item.status).toBe("reported"); // code changes never "prove" a design decision
    expect(decision.sources.some((s: any) => s.sourceType === "repository_evidence")).toBe(true);
    expect(updated.version).toBeLessThan(verified.version);
  });

  it("15: Irys outage does not lose knowledge; the outbox retries and reconciles", async () => {
    await h.drain();
    const statusBefore = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/irys`);
    expect(statusBefore.workspace.syncStatus).toBe("synced");
    expect(statusBefore.inSync).toBe(statusBefore.knowledgeTotal);

    h.irys.available = false;
    const rec = await call(claude, "record_observation", { project_id: projectA, title: "Webhook signature uses raw body", observation: "Razorpay webhook signature must be computed on the raw request body" });
    expect(rec.recorded.status).toBe("reported"); // accepted while Irys is down
    await h.drain();
    const during = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/irys`);
    expect(during.workspace.syncStatus).toBe("error");
    expect(during.inSync).toBe(during.knowledgeTotal - 1);
    // Retrieval still works from PostgreSQL.
    const ctx = await call(codex, "search_project_memory", { project_id: projectA, query: "webhook signature raw body" });
    expect(ctx.results[0].title).toBe("Webhook signature uses raw body");

    h.irys.available = true;
    await owner.ok("POST", `/api/orgs/${orgId}/projects/${projectA}/irys/reconcile`);
    await h.drain();
    const after = await owner.ok("GET", `/api/orgs/${orgId}/projects/${projectA}/irys`);
    expect(after.workspace.syncStatus).toBe("synced");
    expect(after.inSync).toBe(after.knowledgeTotal);
    const state = await h.irys.getState({ workspaceRef: after.workspace.workspaceRef });
    expect(state.entries.some((e) => e.content.includes("Webhook signature uses raw body"))).toBe(true);
  });

  it("16: dashboard overview shows agents, changes, reviews and integration health", async () => {
    const o = await owner.ok("GET", `/api/orgs/${orgId}/overview`);
    expect(o.counts.projects).toBe(2);
    expect(o.counts.agents.active).toBe(2);
    expect(o.recentAgentActivity.length).toBeGreaterThan(0);
    expect(o.recentChanges.length).toBeGreaterThanOrEqual(2);
    expect(o.integrationHealth.find((w: any) => w.projectId === projectA).syncStatus).toBe("synced");
    const agents = await owner.ok("GET", `/api/orgs/${orgId}/agents`);
    expect(agents.every((a: any) => a.tokenHash === undefined)).toBe(true);
  });

  it("revoking an agent installation takes effect on the next request", async () => {
    const agents = await devB.ok("GET", `/api/orgs/${orgId}/agents`);
    expect(agents).toHaveLength(1); // developers only see their own installations
    await devB.ok("POST", `/api/orgs/${orgId}/agents/${agents[0].id}/revoke`);
    await expect(call(codex, "list_projects", {})).rejects.toThrow();
  });
});
