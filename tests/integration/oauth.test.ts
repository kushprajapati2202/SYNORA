/**
 * MCP OAuth: "claude mcp add --transport http devmemory <url>" → browser sign-in → connected.
 * The first test drives the official MCP SDK OAuth client (discovery, DCR, PKCE, resource) against the
 * real server; the rest exercise the authorization server's negative paths directly.
 */
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, freePort, TestUser, WEB_ORIGIN, type Harness } from "../support/harness.js";

const REDIRECT = "http://localhost:33418/callback";
const CIMD_URL = "https://tools.example.test/devmemory-client.json";

/** An MCP client's credential store, as Claude Code / Codex would keep it. */
class MemoryProvider implements OAuthClientProvider {
  client?: OAuthClientInformationMixed;
  saved?: OAuthTokens;
  verifier = "";
  authUrl?: URL;
  get redirectUrl() {
    return REDIRECT;
  }
  get clientMetadata(): OAuthClientMetadata {
    return { client_name: "Claude Code (test)", redirect_uris: [REDIRECT], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  }
  clientInformation() {
    return this.client;
  }
  saveClientInformation(c: OAuthClientInformationMixed) {
    this.client = c;
  }
  tokens() {
    return this.saved;
  }
  saveTokens(t: OAuthTokens) {
    this.saved = t;
  }
  redirectToAuthorization(url: URL) {
    this.authUrl = url;
  }
  saveCodeVerifier(v: string) {
    this.verifier = v;
  }
  codeVerifier() {
    return this.verifier;
  }
}

type JsonResponse = Omit<Response, "json"> & { json(): Promise<any> };
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

describe("MCP OAuth sign-in", () => {
  let h: Harness;
  let base: string;
  let alice: TestUser, bob: TestUser;
  let orgId: string, p1: string, p2: string, secret: string;

  beforeAll(async () => {
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    h = await createHarness({
      publicApiUrl: base,
      fetchClientMetadata: async (url) => {
        if (url === CIMD_URL) return { client_id: CIMD_URL, client_name: "Example IDE", redirect_uris: ["http://127.0.0.1/callback"] };
        if (url === "https://tools.example.test/liar.json") return { client_id: "https://someone-else.test/x.json", client_name: "Liar", redirect_uris: [REDIRECT] };
        throw new Error("not found");
      },
    });
    await h.app.listen({ port, host: "127.0.0.1" });
    alice = await TestUser.signup(h, "alice@oauth.test", "Alice");
    bob = await TestUser.signup(h, "bob@oauth.test", "Bob");
    orgId = (await alice.ok("POST", "/api/orgs", { name: "OAuth Org" })).id;
    p1 = (await alice.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Payments" })).id;
    p2 = (await alice.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Secret ops", restricted: true })).id;
    secret = (await alice.ok("POST", `/api/orgs/${orgId}/projects/${p2}/knowledge`, { type: "decision", title: "Restricted heron decision", summary: "heron" })).item.id;
    const inv = await alice.ok("POST", `/api/orgs/${orgId}/invitations`, { email: bob.email, project_grants: [{ project_id: p1, role: "developer" }] });
    await bob.ok("POST", "/api/invitations/accept", { token: inv.token });
  });
  afterAll(() => h?.close());

  /** The browser half: follow /oauth/authorize to the consent page and answer it as `user`. */
  async function consent(user: TestUser, authUrl: string | URL, decision: Record<string, unknown>) {
    const res = await fetch(authUrl, { redirect: "manual" });
    expect(res.status).toBe(302);
    const loc = res.headers.get("location")!;
    expect(loc.startsWith(`${WEB_ORIGIN}/connect/`)).toBe(true);
    const id = loc.split("/connect/")[1]!;
    const view = await user.ok("GET", `/api/oauth/requests/${id}`);
    const out = await user.ok("POST", `/api/oauth/requests/${id}/decision`, decision);
    return { id, view, redirect: new URL(out.redirect_to) };
  }

  async function manualCode(user: TestUser, clientId: string, projectIds: string[], redirect = REDIRECT) {
    const { verifier, challenge } = pkce();
    const u = new URL(`${base}/oauth/authorize`);
    Object.entries({ response_type: "code", client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state: "xyz", resource: `${base}/mcp`, scope: "devmemory" }).forEach(([k, v]) => u.searchParams.set(k, v));
    const { redirect: back } = await consent(user, u, { approve: true, organization_id: orgId, project_ids: projectIds });
    return { code: back.searchParams.get("code")!, verifier };
  }

  const token = (body: Record<string, string>): Promise<JsonResponse> => fetch(`${base}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  const register = async () => (await ((await fetch(`${base}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Codex", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }) })) as JsonResponse).json()).client_id as string;
  const mcpCall = (accessToken: string) =>
    fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });

  it("advertises itself to MCP clients", async () => {
    const challenge = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(challenge.status).toBe(401);
    expect(challenge.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp", scope="devmemory"`);
    const prm = await ((await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)) as JsonResponse).json();
    expect(prm).toMatchObject({ resource: `${base}/mcp`, authorization_servers: [base] });
    const as = await ((await fetch(`${base}/.well-known/oauth-authorization-server`)) as JsonResponse).json();
    expect(as).toMatchObject({ issuer: base, code_challenge_methods_supported: ["S256"], client_id_metadata_document_supported: true, registration_endpoint: `${base}/oauth/register` });
  });

  it("the official MCP SDK client signs in end to end and only sees the approved project", async () => {
    const provider = new MemoryProvider();
    const url = new URL(`${base}/mcp`);
    // 1. First connect: 401 → discovery → dynamic registration → PKCE authorization URL.
    await expect(new Client({ name: "t", version: "1" }).connect(new StreamableHTTPClientTransport(url, { authProvider: provider }))).rejects.toThrow(/Unauthorized/i);
    expect(provider.client?.client_id).toMatch(/^dmc_/);
    expect(provider.authUrl!.searchParams.get("resource")).toBe(`${base}/mcp`);
    // 2. Browser: Bob signs in and allows "Payments".
    const { view, redirect } = await consent(bob, provider.authUrl!, { approve: true, organization_id: orgId, project_ids: [p1] });
    expect(view.client.name).toBe("Claude Code (test)");
    expect(view.redirect).toEqual({ host: "localhost:33418", local: true });
    expect(view.organizations[0].projects.map((p: any) => p.name)).toEqual(["Payments"]); // restricted project not offered
    expect(redirect.searchParams.get("iss")).toBe(base);
    // 3. Back in the tool: code → tokens; reconnect.
    const transport = new StreamableHTTPClientTransport(url, { authProvider: provider });
    await transport.finishAuth(redirect.searchParams.get("code")!);
    expect(provider.saved?.access_token).toMatch(/^dmo_/);
    const client = new Client({ name: "t", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(url, { authProvider: provider }));
    const r = await client.callTool({ name: "list_projects", arguments: {} });
    const text = (r.content as Array<{ text: string }>)[0]!.text;
    expect(text).toContain("Payments");
    expect(text).not.toContain("Secret ops");
    const leak = await client.callTool({ name: "get_knowledge", arguments: { project_id: p2, knowledge_id: secret } });
    expect(leak.isError).toBe(true);
    await client.close();

    const agents = await bob.ok("GET", `/api/orgs/${orgId}/agents`);
    expect(agents.find((a: any) => a.authMethod === "oauth")).toMatchObject({ toolType: "claude_code", status: "active" });
  });

  it("supports Client ID Metadata Documents and rejects documents that lie about their URL", async () => {
    const { code, verifier } = await manualCode(alice, CIMD_URL, [p1], "http://127.0.0.1:50123/callback"); // any loopback port
    const res = await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: CIMD_URL, redirect_uri: "http://127.0.0.1:50123/callback", resource: `${base}/mcp` });
    expect(res.status).toBe(200);
    const liar = await fetch(`${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent("https://tools.example.test/liar.json")}&redirect_uri=${encodeURIComponent(REDIRECT)}&code_challenge=${pkce().challenge}&code_challenge_method=S256`, { redirect: "manual" });
    expect(liar.status).toBe(400);
  });

  it("never redirects to an unverified client or redirect URI", async () => {
    const clientId = await register();
    const q = (extra: Record<string, string>) => `${base}/oauth/authorize?` + new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: pkce().challenge, code_challenge_method: "S256", ...extra });
    expect((await fetch(q({ client_id: "dmc_unknown" }), { redirect: "manual" })).status).toBe(400);
    expect((await fetch(q({ redirect_uri: "https://evil.test/cb" }), { redirect: "manual" })).status).toBe(400);
    // Once the client and redirect are trusted, errors go back to the client.
    const noPkce = await fetch(q({ code_challenge_method: "plain" }), { redirect: "manual" });
    expect(new URL(noPkce.headers.get("location")!).searchParams.get("error")).toBe("invalid_request");
    const wrongResource = await fetch(q({ resource: "https://other.test/mcp" }), { redirect: "manual" });
    expect(new URL(wrongResource.headers.get("location")!).searchParams.get("error")).toBe("invalid_target");
  });

  it("registration only accepts https or loopback redirect URIs for public clients", async () => {
    const reg = (body: unknown) => fetch(`${base}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await reg({ client_name: "x", redirect_uris: ["http://evil.test/cb"] })).status).toBe(400);
    expect((await reg({ client_name: "x", redirect_uris: ["javascript:alert(1)"] })).status).toBe(400);
    expect((await reg({ client_name: "x", redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_basic" })).status).toBe(400);
  });

  it("users cannot grant projects they cannot access, and a request is answered once", async () => {
    const clientId = await register();
    const { challenge } = pkce();
    const res = await fetch(`${base}/oauth/authorize?` + new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256" }), { redirect: "manual" });
    const id = res.headers.get("location")!.split("/connect/")[1]!;
    const grab = await bob.req("POST", `/api/oauth/requests/${id}/decision`, { approve: true, organization_id: orgId, project_ids: [p2] });
    expect([403, 404]).toContain(grab.statusCode);
    const denied = await bob.ok("POST", `/api/oauth/requests/${id}/decision`, { approve: false });
    expect(new URL(denied.redirect_to).searchParams.get("error")).toBe("access_denied");
    expect((await bob.req("POST", `/api/oauth/requests/${id}/decision`, { approve: true, organization_id: orgId, project_ids: [p1] })).statusCode).toBe(404);
    // Signed-out users are sent to sign in.
    expect((await h.app.inject({ method: "GET", url: `/api/oauth/requests/${id}` })).statusCode).toBe(401);
  });

  it("enforces PKCE, redirect binding and single-use codes (replay revokes issued tokens)", async () => {
    const clientId = await register();
    const { code, verifier } = await manualCode(alice, clientId, [p1]);
    const bad = await token({ grant_type: "authorization_code", code, code_verifier: pkce().verifier, client_id: clientId, redirect_uri: REDIRECT });
    expect(await bad.json()).toMatchObject({ error: "invalid_grant" });
    const wrongRedirect = await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: "http://localhost:1/other" });
    expect(wrongRedirect.status).toBe(400);
    const ok = await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT });
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const t = await ok.json();
    expect((await mcpCall(t.access_token)).status).toBe(200);
    const replay = await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT });
    expect(await replay.json()).toMatchObject({ error: "invalid_grant" });
    expect((await mcpCall(t.access_token)).status).toBe(401);
  });

  it("rotates refresh tokens and kills the grant when an old one is reused", async () => {
    const clientId = await register();
    const { code, verifier } = await manualCode(alice, clientId, [p1]);
    const first = await (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT })).json();
    const second = await (await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: clientId })).json();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect((await mcpCall(second.access_token)).status).toBe(200);
    const reuse = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: clientId });
    expect(await reuse.json()).toMatchObject({ error: "invalid_grant" });
    expect((await mcpCall(second.access_token)).status).toBe(401);
    expect(await (await token({ grant_type: "refresh_token", refresh_token: second.refresh_token, client_id: clientId })).json()).toMatchObject({ error: "invalid_grant" });
  });

  it("revoking the connection in the dashboard ends access immediately", async () => {
    const clientId = await register();
    const { code, verifier } = await manualCode(alice, clientId, [p1]);
    const t = await (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT })).json();
    expect((await mcpCall(t.access_token)).status).toBe(200);
    const inst = (await alice.ok("GET", `/api/orgs/${orgId}/agents`)).find((a: any) => a.authMethod === "oauth" && a.ownerName === "Alice" && a.name === "Codex");
    expect((await alice.req("POST", `/api/orgs/${orgId}/agents/${inst.id}/rotate`, {})).statusCode).toBe(409);
    await alice.ok("POST", `/api/orgs/${orgId}/agents/${inst.id}/revoke`, {});
    expect((await mcpCall(t.access_token)).status).toBe(401);
    expect(await (await token({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: clientId })).json()).toMatchObject({ error: "invalid_grant" });
  });

  it("RFC 7009 revocation ends the grant", async () => {
    const clientId = await register();
    const { code, verifier } = await manualCode(alice, clientId, [p1]);
    const t = await (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT })).json();
    await fetch(`${base}/oauth/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.refresh_token }) });
    expect((await mcpCall(t.access_token)).status).toBe(401);
  });
});
