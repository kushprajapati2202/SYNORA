/**
 * Words inside an API path are searchable. Postgres reads "/api/v1/auth/login" as a single
 * file token, so without splitting on "/" a search for "login" missed a contract titled "Log in".
 */
import { afterEach, describe, expect, it } from "vitest";
import { agentToken, createRepoProject, createWorld, mcpClient, type World } from "../evaluation/world.js";

describe("search over API paths", () => {
  let w: World | undefined;
  afterEach(async () => {
    await w?.close();
    w = undefined;
  });

  it("finds a contract by a word that appears only in its path", async () => {
    w = await createWorld();
    const p = await createRepoProject(w, "paths", { "src/routes/auth.js": "module.exports = {};\n" });
    const { token } = await agentToken(w, [p.projectId], "agent-paths");
    const m = await mcpClient(w.baseUrl, token, "s-paths");
    const id = (await m.call("record_api_contract", { project_id: p.projectId, title: "Log in", method: "POST", path: "/api/v1/auth/login", request_fields: ["email", "password"], response_fields: ["user"], module: "auth", file_paths: ["src/routes/auth.js"] })).recorded.id as string;
    await m.close();

    const found = await w.owner.ok("GET", `/api/orgs/${w.orgId}/projects/${p.projectId}/knowledge?q=login`);
    expect((found.results as any[]).map((r) => r.id)).toContain(id);
  });
});
