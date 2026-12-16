/**
 * OAuth 2.1 authorization server for MCP clients (MCP spec 2025-11-25, "Authorization").
 *
 *   claude mcp add --transport http devmemory https://api.example.com/mcp
 *
 * 1. The client calls /mcp without a token → 401 + WWW-Authenticate: resource_metadata=…
 * 2. It reads Protected Resource Metadata (RFC 9728) and Authorization Server Metadata (RFC 8414).
 * 3. It identifies itself with a Client ID Metadata Document (client_id is an https URL) or
 *    registers dynamically (RFC 7591).
 * 4. Browser: /oauth/authorize → DevMemory consent page (sign in, pick organisation + projects).
 * 5. Code + PKCE (S256) → access token (1 h) + rotating refresh token (30 d), audience-bound to /mcp.
 *
 * Every approval is an agent installation owned by the user, so OAuth agents get exactly the same
 * permission ceiling, revocation and audit trail as token-based ones.
 */
import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { agentInstallations, agentProjectScopes, oauthClients, oauthCodes, oauthRequests, oauthTokens, withTenant, type Databases, type Db } from "@devmemory/db";
import { AGENT_SCOPES, TOOL_TYPES, type ToolType } from "@devmemory/shared";
import { z } from "zod";
import { listAccessibleProjects, requireProject } from "./access.js";
import { audit } from "./audit.js";
import { generateAgentToken, randomToken, safeEqual, sha256Hex } from "./crypto.js";
import { AppError } from "./errors.js";
import { buildUserActor, listMemberships, type SessionUser } from "./identity.js";

export const OAUTH_SCOPE = "devmemory";
const ACCESS_TTL_S = 3600;
const REFRESH_TTL_S = 30 * 86_400;
const CODE_TTL_MS = 5 * 60_000;
const REQUEST_TTL_MS = 10 * 60_000;
const CIMD_CACHE_MS = 60 * 60_000;

export interface OAuthConfig {
  /** Authorization server issuer = PUBLIC_API_URL (no trailing slash). */
  issuer: string;
  /** Canonical MCP resource URI: `${issuer}/mcp`. */
  resource: string;
  /** Where the consent page lives (the dashboard). */
  webOrigin: string;
  /** Fetches a Client ID Metadata Document. Defaults to an SSRF-guarded HTTPS fetch. */
  fetchClientMetadata?: (url: string) => Promise<unknown>;
}

export function oauthConfig(publicApiUrl: string, webOrigin: string, fetchClientMetadata?: OAuthConfig["fetchClientMetadata"]): OAuthConfig {
  const issuer = publicApiUrl.replace(/\/+$/, "");
  return { issuer, resource: `${issuer}/mcp`, webOrigin: webOrigin.replace(/\/+$/, ""), fetchClientMetadata };
}

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
  toJSON() {
    return { error: this.error, error_description: this.description };
  }
}

// ── Discovery ────────────────────────────────────────────────────────

export function protectedResourceMetadata(cfg: OAuthConfig) {
  return {
    resource: cfg.resource,
    authorization_servers: [cfg.issuer],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "DevMemory",
    resource_documentation: `${cfg.webOrigin}/`,
  };
}

export function authorizationServerMetadata(cfg: OAuthConfig) {
  return {
    issuer: cfg.issuer,
    authorization_endpoint: `${cfg.issuer}/oauth/authorize`,
    token_endpoint: `${cfg.issuer}/oauth/token`,
    registration_endpoint: `${cfg.issuer}/oauth/register`,
    revocation_endpoint: `${cfg.issuer}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [OAUTH_SCOPE],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/** The 401 challenge on /mcp: tells the client where to start. */
export function wwwAuthenticate(cfg: OAuthConfig, error?: "invalid_token") {
  const parts = [`resource_metadata="${cfg.issuer}/.well-known/oauth-protected-resource/mcp"`, `scope="${OAUTH_SCOPE}"`];
  if (error) parts.push(`error="${error}"`);
  return `Bearer ${parts.join(", ")}`;
}

// ── Redirect URIs: https, or http on a loopback host (RFC 8252 §7.3, any port) ──

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isAllowedRedirectUri(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && LOOPBACK.has(u.hostname);
}

export function redirectUriMatches(registered: string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  let r: URL;
  try {
    r = new URL(requested);
  } catch {
    return false;
  }
  if (r.protocol !== "http:" || !LOOPBACK.has(r.hostname)) return false;
  // Loopback redirects may use any port: native clients pick a free one at run time.
  return registered.some((reg) => {
    try {
      const g = new URL(reg);
      return g.protocol === "http:" && g.hostname === r.hostname && g.pathname === r.pathname && g.search === r.search;
    } catch {
      return false;
    }
  });
}

// ── Client registration ──────────────────────────────────────────────

const registrationSchema = z.object({
  client_name: z.string().trim().min(1).max(100).optional(),
  redirect_uris: z.array(z.string().max(500)).min(1).max(10),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
  scope: z.string().max(200).optional(),
  client_uri: z.string().max(500).optional(),
  logo_uri: z.string().max(500).optional(),
  software_id: z.string().max(200).optional(),
  software_version: z.string().max(100).optional(),
});

/** Dynamic Client Registration (RFC 7591). Public clients only: no secrets are issued. */
export async function registerClient(system: Db, body: unknown) {
  const parsed = registrationSchema.safeParse(body);
  if (!parsed.success) throw new OAuthError("invalid_client_metadata", parsed.error.issues[0]?.message ?? "invalid metadata");
  const m = parsed.data;
  const bad = m.redirect_uris.find((u) => !isAllowedRedirectUri(u));
  if (bad) throw new OAuthError("invalid_redirect_uri", "Redirect URIs must use https, or http on localhost / 127.0.0.1 / [::1]");
  if (m.token_endpoint_auth_method && m.token_endpoint_auth_method !== "none") throw new OAuthError("invalid_client_metadata", "Only public clients (token_endpoint_auth_method=none) are supported");
  if (m.grant_types && m.grant_types.some((g) => !["authorization_code", "refresh_token"].includes(g))) throw new OAuthError("invalid_client_metadata", "Unsupported grant type");
  const clientId = `dmc_${randomToken(18)}`;
  const clientName = m.client_name ?? "MCP client";
  await system.insert(oauthClients).values({ clientId, kind: "dcr", clientName, redirectUris: m.redirect_uris, metadata: { software_id: m.software_id, software_version: m.software_version, client_uri: m.client_uri } });
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: clientName,
    redirect_uris: m.redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

const cimdSchema = z.object({
  client_id: z.string(),
  client_name: z.string().trim().min(1).max(100),
  redirect_uris: z.array(z.string().max(500)).min(1).max(20),
  client_uri: z.string().max(500).optional(),
  token_endpoint_auth_method: z.string().optional(),
});

function isCimdClientId(clientId: string) {
  try {
    const u = new URL(clientId);
    return u.protocol === "https:" && u.pathname.length > 1 && !u.hash && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Find (or, for a Client ID Metadata Document, fetch and cache) the client. */
export async function resolveClient(system: Db, cfg: OAuthConfig, clientId: string) {
  if (!clientId || clientId.length > 500) return null;
  const cached = await system.query.oauthClients.findFirst({ where: eq(oauthClients.clientId, clientId) });
  if (!isCimdClientId(clientId)) return cached ?? null;
  if (cached && cached.fetchedAt && Date.now() - cached.fetchedAt.getTime() < CIMD_CACHE_MS) return cached;
  let doc: z.infer<typeof cimdSchema>;
  try {
    doc = cimdSchema.parse(await (cfg.fetchClientMetadata ?? fetchClientMetadataDocument)(clientId));
  } catch {
    return cached ?? null; // keep using a previously validated document if the host is briefly down
  }
  if (doc.client_id !== clientId) return null;
  if (doc.token_endpoint_auth_method && doc.token_endpoint_auth_method !== "none") return null;
  if (doc.redirect_uris.some((u) => !isAllowedRedirectUri(u))) return null;
  const values = { clientId, kind: "cimd", clientName: doc.client_name, redirectUris: doc.redirect_uris, metadata: { client_uri: doc.client_uri }, fetchedAt: new Date() };
  const [row] = await system.insert(oauthClients).values(values).onConflictDoUpdate({ target: oauthClients.clientId, set: values }).returning();
  return row!;
}

/** Reject addresses an attacker could use to reach internal services (SSRF). */
export function isPublicAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) {
    const [a, b] = address.split(".").map(Number) as [number, number];
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
  }
  if (v === 6) {
    const x = address.toLowerCase();
    if (x === "::" || x === "::1") return false;
    if (x.startsWith("::ffff:")) return isPublicAddress(x.slice(7));
    return !(/^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith("ff"));
  }
  return false;
}

/**
 * GET a Client ID Metadata Document: https only, no redirects, 5 s timeout, 64 KB cap.
 * The DNS answer is validated inside the socket's own lookup, so the address checked is the
 * address connected to (no DNS-rebinding gap).
 */
export function fetchClientMetadataDocument(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: "GET",
        headers: { accept: "application/json", "user-agent": "devmemory-oauth" },
        timeout: 5_000,
        lookup: (hostname, _opts, cb) => {
          lookup(hostname, { all: true })
            .then((addrs) => {
              const ok = addrs.find((a) => isPublicAddress(a.address));
              if (!ok || addrs.some((a) => !isPublicAddress(a.address))) return cb(new Error("client metadata host resolves to a non-public address"), "", 4);
              cb(null, ok.address, ok.family);
            })
            .catch((e: Error) => cb(e, "", 4));
        },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`client metadata fetch failed: ${res.statusCode}`));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > 64 * 1024) req.destroy(new Error("client metadata too large"));
          else chunks.push(c);
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("client metadata fetch timed out")));
    req.on("error", reject);
    req.end();
  });
}

// ── Authorization endpoint ───────────────────────────────────────────

export type AuthorizeOutcome = { kind: "consent"; url: string } | { kind: "redirect"; url: string } | { kind: "error"; status: number; message: string };

function withParams(base: string, params: Record<string, string | undefined | null>) {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  return u.toString();
}

const sameResource = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

export async function startAuthorization(system: Db, cfg: OAuthConfig, q: Record<string, string | undefined>): Promise<AuthorizeOutcome> {
  // Client and redirect URI are checked first: until both are trusted, errors are shown, never redirected.
  const client = await resolveClient(system, cfg, q.client_id ?? "");
  if (!client) return { kind: "error", status: 400, message: "Unknown or invalid client_id." };
  if (!q.redirect_uri || !redirectUriMatches(client.redirectUris, q.redirect_uri)) return { kind: "error", status: 400, message: "redirect_uri is not registered for this client." };
  const fail = (error: string, description: string): AuthorizeOutcome => ({ kind: "redirect", url: withParams(q.redirect_uri!, { error, error_description: description, state: q.state, iss: cfg.issuer }) });

  if (q.response_type !== "code") return fail("unsupported_response_type", "response_type must be code");
  if (q.code_challenge_method !== "S256" || !q.code_challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(q.code_challenge)) return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
  if (q.resource && !sameResource(q.resource, cfg.resource)) return fail("invalid_target", `resource must be ${cfg.resource}`);
  const scopes = (q.scope ?? OAUTH_SCOPE).split(" ").filter(Boolean);
  if (scopes.some((s) => s !== OAUTH_SCOPE)) return fail("invalid_scope", `Supported scope: ${OAUTH_SCOPE}`);
  if (q.state && q.state.length > 1000) return fail("invalid_request", "state is too long");

  const id = randomToken(24);
  await system.insert(oauthRequests).values({ id, clientId: client.clientId, redirectUri: q.redirect_uri, state: q.state ?? null, codeChallenge: q.code_challenge, resource: cfg.resource, scope: OAUTH_SCOPE, expiresAt: new Date(Date.now() + REQUEST_TTL_MS) });
  return { kind: "consent", url: `${cfg.webOrigin}/connect/${id}` };
}

async function pendingRequest(system: Db, id: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(id)) return null;
  const r = await system.query.oauthRequests.findFirst({ where: and(eq(oauthRequests.id, id), eq(oauthRequests.status, "pending"), gt(oauthRequests.expiresAt, new Date())) });
  return r ?? null;
}

function guessToolType(name: string): ToolType {
  const n = name.toLowerCase();
  if (n.includes("claude")) return "claude_code";
  if (n.includes("codex")) return "codex";
  if (n.includes("antigravity")) return "antigravity";
  return "other";
}

/** What the consent page shows: who is asking, where the code goes, and what the user can grant. */
export async function describeAuthorization(dbs: Databases, cfg: OAuthConfig, session: SessionUser, id: string) {
  const r = await pendingRequest(dbs.system, id);
  if (!r) throw new AppError("not_found", "This connection request has expired or was already used. Start again from your tool.");
  const client = await dbs.system.query.oauthClients.findFirst({ where: eq(oauthClients.clientId, r.clientId) });
  const redirect = new URL(r.redirectUri);
  const orgs = [];
  for (const m of await listMemberships(dbs.system, session.userId)) {
    const actor = await buildUserActor(dbs.system, session, m.id, {});
    const projects = await withTenant(dbs.app, m.id, (tx) => listAccessibleProjects(tx, actor));
    orgs.push({ id: m.id, name: m.name, role: m.role, projects: projects.map((p) => ({ id: p.project.id, name: p.project.name, role: p.projectRole, readOnly: p.project.status === "archived" })) });
  }
  return {
    client: {
      name: client?.clientName ?? "MCP client",
      verified_by_url: client?.kind === "cimd" ? client.clientId : null,
      tool_type: guessToolType(client?.clientName ?? ""),
    },
    redirect: { host: redirect.host, local: LOOPBACK.has(redirect.hostname) },
    resource: r.resource,
    expires_at: r.expiresAt,
    user: { email: session.email, displayName: session.displayName },
    organizations: orgs,
  };
}

export const authorizationDecisionSchema = z.discriminatedUnion("approve", [
  z.object({ approve: z.literal(false) }),
  z.object({
    approve: z.literal(true),
    organization_id: z.string().uuid(),
    project_ids: z.array(z.string().uuid()).min(1).max(50),
    name: z.string().trim().min(2).max(80).optional(),
  }),
]);

/** Approve or deny. Returns the client's redirect URL (with code or error). */
export async function decideAuthorization(dbs: Databases, cfg: OAuthConfig, session: SessionUser, id: string, decision: z.infer<typeof authorizationDecisionSchema>, meta: { requestId?: string; ip?: string } = {}) {
  const r = await pendingRequest(dbs.system, id);
  if (!r) throw new AppError("not_found", "This connection request has expired or was already used. Start again from your tool.");
  // Validate the grant before consuming the request, so a mistake on the page can be corrected.
  let actor: Awaited<ReturnType<typeof buildUserActor>> | null = null;
  if (decision.approve) {
    actor = await buildUserActor(dbs.system, session, decision.organization_id, meta);
    await withTenant(dbs.app, actor.organizationId, async (tx) => {
      for (const pid of new Set(decision.project_ids)) await requireProject(dbs, tx, actor!, pid, "project.read");
    });
  }
  const [claimed] = await dbs.system
    .update(oauthRequests)
    .set({ status: decision.approve ? "approved" : "denied", userId: session.userId })
    .where(and(eq(oauthRequests.id, r.id), eq(oauthRequests.status, "pending")))
    .returning();
  if (!claimed) throw new AppError("conflict", "This connection request was already answered");
  if (!decision.approve || !actor) {
    return { redirect_to: withParams(r.redirectUri, { error: "access_denied", error_description: "The user denied access", state: r.state, iss: cfg.issuer }) };
  }

  const client = (await dbs.system.query.oauthClients.findFirst({ where: eq(oauthClients.clientId, r.clientId) }))!;
  const projectIds = [...new Set(decision.project_ids)];
  const scopes = [...AGENT_SCOPES];
  const installationId = await withTenant(dbs.app, actor.organizationId, async (tx) => {
    // Reconnecting the same tool reuses its installation (and replaces the project selection).
    const existing = await tx.query.agentInstallations.findFirst({
      where: and(eq(agentInstallations.ownerUserId, session.userId), eq(agentInstallations.oauthClientId, client.clientId), eq(agentInstallations.authMethod, "oauth"), eq(agentInstallations.status, "active")),
    });
    let instId: string;
    if (existing) {
      instId = existing.id;
      await tx.delete(agentProjectScopes).where(eq(agentProjectScopes.installationId, instId));
    } else {
      const placeholder = generateAgentToken(); // never revealed: OAuth installations authenticate with access tokens
      const toolType = guessToolType(client.clientName);
      const [inst] = await tx
        .insert(agentInstallations)
        .values({
          organizationId: actor!.organizationId,
          ownerUserId: session.userId,
          name: (decision.name ?? `${client.clientName}`).slice(0, 80),
          toolType: (TOOL_TYPES as readonly string[]).includes(toolType) ? toolType : "other",
          scopes,
          tokenHash: placeholder.hash,
          tokenPrefix: "oauth",
          authMethod: "oauth",
          oauthClientId: client.clientId,
        })
        .returning();
      instId = inst!.id;
    }
    for (const pid of projectIds) await tx.insert(agentProjectScopes).values({ installationId: instId, organizationId: actor!.organizationId, projectId: pid, scopes });
    await audit(tx, actor!, { action: existing ? "agent.oauth_reauthorize" : "agent.oauth_authorize", targetType: "agent_installation", targetId: instId, metadata: { client_name: client.clientName, client_kind: client.kind, projects: projectIds, redirect_host: new URL(r.redirectUri).host } });
    return instId;
  });

  const code = `dmac_${randomToken(32)}`;
  await dbs.system.insert(oauthCodes).values({
    codeHash: sha256Hex(code),
    clientId: client.clientId,
    userId: session.userId,
    organizationId: actor.organizationId,
    installationId,
    redirectUri: r.redirectUri,
    codeChallenge: r.codeChallenge,
    resource: r.resource,
    scope: r.scope,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  return { redirect_to: withParams(r.redirectUri, { code, state: r.state, iss: cfg.issuer }) };
}

// ── Token endpoint ───────────────────────────────────────────────────

const pkceOk = (verifier: string | undefined, challenge: string) =>
  !!verifier && /^[A-Za-z0-9._~-]{43,128}$/.test(verifier) && safeEqual(createHash("sha256").update(verifier).digest("base64url"), challenge);

async function issueTokens(system: Db, grant: { grantId: string; clientId: string; organizationId: string; installationId: string; resource: string; scope: string }) {
  const access = `dmo_${randomToken(32)}`;
  const refresh = `dmr_${randomToken(32)}`;
  await system.insert(oauthTokens).values({
    ...grant,
    accessHash: sha256Hex(access),
    accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
    refreshHash: sha256Hex(refresh),
    refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_S * 1000),
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: grant.scope };
}

async function installationActive(system: Db, installationId: string) {
  const inst = await system.query.agentInstallations.findFirst({ where: eq(agentInstallations.id, installationId) });
  return !!inst && inst.status === "active" && !inst.revokedAt;
}

export async function exchangeToken(system: Db, cfg: OAuthConfig, p: Record<string, string | undefined>) {
  if (p.resource && !sameResource(p.resource, cfg.resource)) throw new OAuthError("invalid_target", `resource must be ${cfg.resource}`);

  if (p.grant_type === "authorization_code") {
    if (!p.code || !p.client_id) throw new OAuthError("invalid_request", "code and client_id are required");
    const codeHash = sha256Hex(p.code);
    const row = await system.query.oauthCodes.findFirst({ where: eq(oauthCodes.codeHash, codeHash) });
    if (!row || row.clientId !== p.client_id) throw new OAuthError("invalid_grant", "Invalid authorization code");
    if (row.usedAt) {
      // A replayed code means it leaked: revoke everything issued from it (RFC 6749 §4.1.2).
      await system.update(oauthTokens).set({ revokedAt: new Date() }).where(and(eq(oauthTokens.installationId, row.installationId), eq(oauthTokens.clientId, row.clientId), isNull(oauthTokens.revokedAt)));
      throw new OAuthError("invalid_grant", "Authorization code was already used");
    }
    if (row.expiresAt.getTime() < Date.now()) throw new OAuthError("invalid_grant", "Authorization code expired");
    if (p.redirect_uri !== row.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri does not match the authorization request");
    if (!pkceOk(p.code_verifier, row.codeChallenge)) throw new OAuthError("invalid_grant", "PKCE verification failed");
    const [used] = await system.update(oauthCodes).set({ usedAt: new Date() }).where(and(eq(oauthCodes.codeHash, codeHash), isNull(oauthCodes.usedAt))).returning();
    if (!used) throw new OAuthError("invalid_grant", "Authorization code was already used");
    if (!(await installationActive(system, row.installationId))) throw new OAuthError("invalid_grant", "The connection was revoked");
    return issueTokens(system, { grantId: randomUUID(), clientId: row.clientId, organizationId: row.organizationId, installationId: row.installationId, resource: row.resource, scope: row.scope });
  }

  if (p.grant_type === "refresh_token") {
    if (!p.refresh_token || !p.client_id) throw new OAuthError("invalid_request", "refresh_token and client_id are required");
    const row = await system.query.oauthTokens.findFirst({ where: eq(oauthTokens.refreshHash, sha256Hex(p.refresh_token)) });
    if (!row || row.clientId !== p.client_id) throw new OAuthError("invalid_grant", "Invalid refresh token");
    if (row.rotatedAt && !row.revokedAt) {
      // Refresh token reuse: someone else holds a copy. Kill the whole grant.
      await system.update(oauthTokens).set({ revokedAt: new Date() }).where(and(eq(oauthTokens.grantId, row.grantId), isNull(oauthTokens.revokedAt)));
      await audit(system, null, { action: "agent.oauth_refresh_reuse", outcome: "denied", organizationId: row.organizationId, targetType: "agent_installation", targetId: row.installationId });
      throw new OAuthError("invalid_grant", "Refresh token was already used");
    }
    if (row.revokedAt || row.rotatedAt) throw new OAuthError("invalid_grant", "Refresh token revoked");
    if (row.refreshExpiresAt.getTime() < Date.now()) throw new OAuthError("invalid_grant", "Refresh token expired");
    const [rotated] = await system.update(oauthTokens).set({ rotatedAt: new Date() }).where(and(eq(oauthTokens.id, row.id), isNull(oauthTokens.rotatedAt))).returning();
    if (!rotated) throw new OAuthError("invalid_grant", "Refresh token was already used");
    if (!(await installationActive(system, row.installationId))) throw new OAuthError("invalid_grant", "The connection was revoked");
    return issueTokens(system, { grantId: row.grantId, clientId: row.clientId, organizationId: row.organizationId, installationId: row.installationId, resource: row.resource, scope: row.scope });
  }

  throw new OAuthError("unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
}

/** RFC 7009: revoking either token ends the whole grant. Always succeeds from the caller's view. */
export async function revokeOAuthToken(system: Db, token: string | undefined) {
  if (!token || token.length > 200) return;
  const h = sha256Hex(token);
  const row = await system.query.oauthTokens.findFirst({ where: sql`${oauthTokens.accessHash} = ${h} or ${oauthTokens.refreshHash} = ${h}` });
  if (row) await system.update(oauthTokens).set({ revokedAt: new Date() }).where(and(eq(oauthTokens.grantId, row.grantId), isNull(oauthTokens.revokedAt)));
}

/** Remove expired requests, codes and tokens (called opportunistically). */
export async function pruneOAuth(system: Db) {
  const now = new Date();
  await system.delete(oauthRequests).where(sql`${oauthRequests.expiresAt} < ${now}`);
  await system.delete(oauthCodes).where(sql`${oauthCodes.expiresAt} < ${now}`);
  await system.delete(oauthTokens).where(sql`${oauthTokens.refreshExpiresAt} < ${now}`);
}

