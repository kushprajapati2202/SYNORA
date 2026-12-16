import {
  authorizationDecisionSchema,
  authorizationServerMetadata,
  decideAuthorization,
  describeAuthorization,
  exchangeToken,
  OAuthError,
  protectedResourceMetadata,
  registerClient,
  revokeOAuthToken,
  startAuthorization,
  type OAuthConfig,
  type SessionUser,
} from "@devmemory/core";
import type { Databases } from "@devmemory/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function errorPage(reply: FastifyReply, status: number, message: string) {
  return reply
    .code(status)
    .header("content-type", "text/html; charset=utf-8")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'")
    .send(`<!doctype html><meta charset="utf-8"><title>DevMemory · connection error</title><body style="font:15px system-ui;background:#0b0f17;color:#e6e9ef;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:28rem"><h1 style="font-size:18px">Could not start the connection</h1><p>${escapeHtml(message)}</p><p style="color:#8b93a7">Start again from your coding tool (for example <code>/mcp</code> in Claude Code).</p></div>`);
}

const noStore = (reply: FastifyReply) => reply.header("cache-control", "no-store").header("pragma", "no-cache");

function oauthFailure(reply: FastifyReply, e: unknown) {
  if (e instanceof OAuthError) return noStore(reply).code(e.status).send(e.toJSON());
  throw e;
}

/** Body of /oauth/token and /oauth/revoke: form-encoded per RFC 6749, JSON tolerated. */
const params = (req: FastifyRequest) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === "string" ? v : undefined])) as Record<string, string | undefined>;
};

export function registerOAuthRoutes(app: FastifyInstance, dbs: Databases, cfg: OAuthConfig, requireSession: (req: FastifyRequest) => Promise<SessionUser>) {
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 16 * 1024 }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  // ── Discovery (RFC 9728 / RFC 8414) ──
  const prm = async () => protectedResourceMetadata(cfg);
  app.get("/.well-known/oauth-protected-resource", prm);
  app.get("/.well-known/oauth-protected-resource/mcp", prm);
  app.get("/.well-known/oauth-authorization-server", async () => authorizationServerMetadata(cfg));

  // ── Dynamic Client Registration (RFC 7591) ──
  app.post("/oauth/register", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    try {
      return noStore(reply).code(201).send(await registerClient(dbs.system, req.body));
    } catch (e) {
      return oauthFailure(reply, e);
    }
  });

  // ── Authorization endpoint: validate, then hand over to the dashboard's consent page ──
  app.get("/oauth/authorize", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    const q = Object.fromEntries(Object.entries(req.query as Record<string, unknown>).map(([k, v]) => [k, typeof v === "string" ? v : undefined]));
    const out = await startAuthorization(dbs.system, cfg, q);
    if (out.kind === "error") return errorPage(reply, out.status, out.message);
    return reply.redirect(out.url, 302);
  });

  // ── Token endpoint ──
  app.post("/oauth/token", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    try {
      return noStore(reply).send(await exchangeToken(dbs.system, cfg, params(req)));
    } catch (e) {
      return oauthFailure(reply, e);
    }
  });

  app.post("/oauth/revoke", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    await revokeOAuthToken(dbs.system, params(req).token);
    return noStore(reply).code(200).send({});
  });

  // ── Consent page API (dashboard, cookie session; Origin-checked like every /api route) ──
  app.get("/api/oauth/requests/:id", async (req) => describeAuthorization(dbs, cfg, await requireSession(req), (req.params as { id: string }).id));
  app.post("/api/oauth/requests/:id/decision", async (req) =>
    decideAuthorization(dbs, cfg, await requireSession(req), (req.params as { id: string }).id, authorizationDecisionSchema.parse(req.body), { requestId: req.id, ip: req.ip }),
  );
}
