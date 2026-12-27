import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import {
  acceptInvitation,
  acceptInvitationSchema,
  addRelation,
  AppError,
  buildUserActor,
  connectRepoSchema,
  connectRepository,
  createAgentInstallation,
  createAgentSchema,
  createClient,
  createClientSchema,
  createKnowledge,
  createOrganization,
  createOrgSchema,
  createProject,
  createProjectSchema,
  disconnectRepository,
  getChangeEvent,
  getInvitationPreview,
  getIrysStatus,
  getKnowledgeDetail,
  getProjectContext,
  getProjectOverview,
  getWorkspaceOverview,
  inviteMember,
  inviteSchema,
  listAgentInstallations,
  listAudit,
  listChangeEvents,
  listClients,
  listMembers,
  listMemberships,
  listNotifications,
  listOpenImpacts,
  listProjects,
  login,
  demoLogin,
  loginSchema,
  markNotificationsRead,
  projectMemberSchema,
  reconcileIrys,
  removeProjectMember,
  reportConflict,
  rescanRepository,
  resolveSession,
  reviewImpact,
  revokeAgentInstallation,
  revokeAllSessions,
  revokeInvitation,
  revokeSession,
  rotateAgentToken,
  searchKnowledge,
  setProjectMember,
  signup,
  signupSchema,
  transferOwnership,
  transitionKnowledge,
  updateKnowledge,
  updateMember,
  updateMemberSchema,
  updateProject,
  updateProjectSchema,
  receiveWebhook,
  oauthConfig,
  updateRepoCredentialsSchema,
  updateRepositoryCredentials,
  type CredentialVault,
  type RepositoryOptions,
  SESSION_TTL_MS,
  type Actor,
  type SessionUser,
} from "@devmemory/core";
import { sql } from "drizzle-orm";
import type { Databases } from "@devmemory/db";
import {
  contextRequestSchema,
  createKnowledgeSchema,
  RELATION_TYPES,
  reviewImpactSchema,
  searchKnowledgeSchema,
  transitionKnowledgeSchema,
  updateKnowledgeSchema,
} from "@devmemory/shared";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { registerMcpRoutes } from "./mcp.js";
import type { ContextReranker } from "@devmemory/core";
import { registerOAuthRoutes } from "./oauth.js";

export interface ApiConfig {
  webOrigin: string;
  publicApiUrl: string;
  cookieSecure: boolean;
  /** GitHub App webhook secret (server-wide). Per-repository secrets are used when DEVMEMORY_ENCRYPTION_KEY is set. */
  githubWebhookSecret: string;
  /** Optional shared GitLab secret token (single-team / development). */
  gitlabWebhookSecret?: string;
  /** Encrypts per-repository credentials; null disables storing them. */
  vault: CredentialVault | null;
  gitlabAllowedHosts: string[];
  allowLocalRepos: boolean;
  /** One-click demo sign-in as this account (public demos only). Unset = disabled. */
  demoEmail?: string;
  /**
   * Which proxies may set X-Forwarded-For. false (default): use the socket address.
   * A number trusts that many hops (Cloud Run behind an HTTPS load balancer: 2). Never `true`:
   * that would take the left-most, client-controlled address.
   */
  trustProxy?: false | number | string[];
  /** Shared rate-limit counters across instances (e.g. Memorystore). In-memory per instance when absent. */
  rateLimitRedis?: import("ioredis").Redis;
  /** Tests only: replaces the SSRF-guarded fetch of OAuth Client ID Metadata Documents. */
  fetchClientMetadata?: (url: string) => Promise<unknown>;
  logLevel?: string;
  /** Optional language-model re-ranking of context packages (DEVMEMORY_CONTEXT_RERANK). */
  contextReranker?: ContextReranker;
}

export const SESSION_COOKIE = "dm_session";

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: Buffer;
    session?: SessionUser;
  }
}

export async function buildServer(dbs: Databases, cfg: ApiConfig) {
  const app = Fastify({
    logger: cfg.logLevel === "silent" ? false : { level: cfg.logLevel ?? "info", redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'] },
    genReqId: (req) => (typeof req.headers["x-request-id"] === "string" && /^[\w-]{8,64}$/.test(req.headers["x-request-id"]) ? req.headers["x-request-id"] : randomUUID()),
    bodyLimit: 1024 * 1024,
    // A hop count becomes proxy-addr's "trust the first n hops" function (index 0 is the socket peer).
    trustProxy: typeof cfg.trustProxy === "number" ? ((_addr: string, hop: number) => hop < (cfg.trustProxy as number)) : (cfg.trustProxy ?? false),
  });

  // Keep the raw bytes for webhook HMAC verification.
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    req.rawBody = body as Buffer;
    if (!(body as Buffer).length) return done(null, undefined);
    try {
      done(null, JSON.parse((body as Buffer).toString("utf8")));
    } catch {
      done(new AppError("validation", "Invalid JSON body"), undefined);
    }
  });

  await app.register(cookie);
  await app.register(cors, { origin: [cfg.webOrigin], credentials: true });
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: "1 minute",
    ...(cfg.rateLimitRedis ? { redis: cfg.rateLimitRedis, nameSpace: "devmemory-rl:", skipOnError: true } : {}),
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.code, message: err.message, details: err.details });
    if (err instanceof z.ZodError) return reply.code(400).send({ error: "validation", message: "Invalid input", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: "request_error", message: (err as Error).message });
    req.log.error({ err }, "unhandled error");
    return reply.code(500).send({ error: "internal", message: "Internal server error", request_id: req.id });
  });

  // CSRF defence for cookie-authenticated mutations: same-origin + JSON only.
  app.addHook("onRequest", async (req) => {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method) || !req.url.startsWith("/api/")) return;
    const origin = req.headers.origin;
    if (origin && origin !== cfg.webOrigin && origin !== cfg.publicApiUrl) throw new AppError("forbidden", "Cross-origin request rejected");
  });

  // Shared public demo account: everything that shows the product works, but actions that would
  // break the demo for the next visitor (or expose a visitor's own repository) are refused.
  const DEMO_BLOCKED = new Set([
    "POST /api/auth/logout-all",
    "PATCH /api/orgs/:orgId/members/:userId",
    "POST /api/orgs/:orgId/transfer-ownership",
    "PATCH /api/orgs/:orgId/projects/:pid",
    "PUT /api/orgs/:orgId/projects/:pid/members",
    "DELETE /api/orgs/:orgId/projects/:pid/members/:userId",
    "POST /api/orgs/:orgId/projects/:pid/repositories",
    "PUT /api/orgs/:orgId/projects/:pid/repositories/:rid/credentials",
    "DELETE /api/orgs/:orgId/projects/:pid/repositories/:rid",
  ]);
  const demoEmail = cfg.demoEmail?.trim().toLowerCase();
  if (demoEmail) {
    app.addHook("preHandler", async (req) => {
      if (!DEMO_BLOCKED.has(`${req.method} ${req.routeOptions.url}`)) return;
      const s = await resolveSession(dbs.system, req.cookies[SESSION_COOKIE]);
      if (s?.email === demoEmail) throw new AppError("forbidden", "This is disabled in the shared demo workspace. Create your own workspace to try it.");
    });
  }

  // ── helpers ──
  const meta = (req: FastifyRequest) => ({ requestId: req.id, ip: req.ip });
  const requireSession = async (req: FastifyRequest): Promise<SessionUser> => {
    const s = await resolveSession(dbs.system, req.cookies[SESSION_COOKIE]);
    if (!s) throw new AppError("unauthenticated", "Sign in required");
    req.session = s;
    return s;
  };
  const orgActor = async (req: FastifyRequest): Promise<Actor> => {
    const session = await requireSession(req);
    const { orgId } = req.params as { orgId: string };
    return buildUserActor(dbs.system, session, orgId, meta(req));
  };
  const setSessionCookie = (reply: FastifyReply, token: string) =>
    reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: cfg.cookieSecure, path: "/", maxAge: Math.floor(SESSION_TTL_MS / 1000) });
  const P = (req: FastifyRequest) => req.params as Record<string, string>;

  // ── health ──
  app.get("/health", async () => {
    await dbs.system.execute(sql`select 1`);
    return { status: "ok", service: "devmemory-api", time: new Date().toISOString() };
  });
  // Shows the caller its own address as the API sees it: verifies TRUST_PROXY after a deployment.
  app.get("/health/ip", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) => ({ ip: req.ip }));
  app.get("/health/integrations", async () => {
    const rows = (await dbs.system.execute(sql`
      select event_type, status, count(*)::int as n, min(created_at) as oldest
      from outbox_events where status <> 'done' group by event_type, status`)) as unknown as Array<Record<string, unknown>>;
    const ws = (await dbs.system.execute(sql`select sync_status, count(*)::int as n from irys_workspaces group by sync_status`)) as unknown as Array<Record<string, unknown>>;
    return { outbox: rows, irys_workspaces: ws };
  });

  // ── auth ──
  app.post("/api/auth/signup", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const r = await signup(dbs, signupSchema.parse(req.body), req.headers["user-agent"]);
    setSessionCookie(reply, r.token);
    return { user: { id: r.user.id, email: r.user.email, displayName: r.user.displayName } };
  });
  app.post("/api/auth/login", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const r = await login(dbs, loginSchema.parse(req.body), req.headers["user-agent"]);
    setSessionCookie(reply, r.token);
    return { user: { id: r.user.id, email: r.user.email, displayName: r.user.displayName } };
  });
  app.get("/api/auth/demo", async () => ({ enabled: Boolean(cfg.demoEmail) }));
  app.post("/api/auth/demo", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    if (!cfg.demoEmail) throw new AppError("not_found", "Demo sign-in is not enabled");
    const r = await demoLogin(dbs, cfg.demoEmail, req.headers["user-agent"]);
    setSessionCookie(reply, r.token);
    return { user: { id: r.user.id, email: r.user.email, displayName: r.user.displayName } };
  });
  app.post("/api/auth/logout", async (req, reply) => {
    const s = await resolveSession(dbs.system, req.cookies[SESSION_COOKIE]);
    if (s) await revokeSession(dbs.system, s.sessionId, s.userId);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });
  app.post("/api/auth/logout-all", async (req, reply) => {
    const s = await requireSession(req);
    await revokeAllSessions(dbs.system, s.userId);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });
  app.get("/api/me", async (req) => {
    const s = await requireSession(req);
    const demo = Boolean(demoEmail) && s.email === demoEmail;
    return { user: { id: s.userId, email: s.email, displayName: s.displayName }, demo, organizations: await listMemberships(dbs.system, s.userId) };
  });
  app.get("/api/invitations/:token", async (req) => {
    const preview = await getInvitationPreview(dbs.system, P(req).token!);
    if (!preview) throw new AppError("not_found", "Invitation is invalid or has expired");
    return preview;
  });
  app.post("/api/invitations/accept", async (req) => {
    const s = await requireSession(req);
    return acceptInvitation(dbs, s, acceptInvitationSchema.parse(req.body).token);
  });

  // ── organisations ──
  app.post("/api/orgs", async (req) => createOrganization(dbs, await requireSession(req), createOrgSchema.parse(req.body)));
  app.get("/api/orgs/:orgId/overview", async (req) => getWorkspaceOverview(dbs, await orgActor(req)));
  app.get("/api/orgs/:orgId/members", async (req) => listMembers(dbs, await orgActor(req)));
  app.post("/api/orgs/:orgId/invitations", async (req) => {
    const r = await inviteMember(dbs, await orgActor(req), inviteSchema.parse(req.body));
    return { ...r, accept_url: `${cfg.webOrigin}/invite/${r.token}` };
  });
  app.delete("/api/orgs/:orgId/invitations/:id", async (req) => (await revokeInvitation(dbs, await orgActor(req), P(req).id!), { ok: true }));
  app.patch("/api/orgs/:orgId/members/:userId", async (req) => (await updateMember(dbs, await orgActor(req), P(req).userId!, updateMemberSchema.parse(req.body)), { ok: true }));
  app.post("/api/orgs/:orgId/transfer-ownership", async (req) => (await transferOwnership(dbs, await orgActor(req), z.object({ user_id: z.string().uuid() }).parse(req.body).user_id), { ok: true }));

  app.get("/api/orgs/:orgId/clients", async (req) => listClients(dbs, await orgActor(req)));
  app.post("/api/orgs/:orgId/clients", async (req) => createClient(dbs, await orgActor(req), createClientSchema.parse(req.body)));

  // ── projects ──
  app.get("/api/orgs/:orgId/projects", async (req) => listProjects(dbs, await orgActor(req)));
  app.post("/api/orgs/:orgId/projects", async (req) => createProject(dbs, await orgActor(req), createProjectSchema.parse(req.body)));
  app.get("/api/orgs/:orgId/projects/:pid", async (req) => getProjectOverview(dbs, await orgActor(req), P(req).pid!));
  app.patch("/api/orgs/:orgId/projects/:pid", async (req) => updateProject(dbs, await orgActor(req), P(req).pid!, updateProjectSchema.parse(req.body)));
  app.put("/api/orgs/:orgId/projects/:pid/members", async (req) => (await setProjectMember(dbs, await orgActor(req), P(req).pid!, projectMemberSchema.parse(req.body)), { ok: true }));
  app.delete("/api/orgs/:orgId/projects/:pid/members/:userId", async (req) => (await removeProjectMember(dbs, await orgActor(req), P(req).pid!, P(req).userId!), { ok: true }));

  // ── knowledge ──
  app.get("/api/orgs/:orgId/projects/:pid/knowledge", async (req) => searchKnowledge(dbs, await orgActor(req), P(req).pid!, searchKnowledgeSchema.parse(req.query)));
  app.post("/api/orgs/:orgId/projects/:pid/knowledge", async (req, reply) => {
    const r = await createKnowledge(dbs, await orgActor(req), P(req).pid!, createKnowledgeSchema.parse(req.body));
    return reply.code(r.deduplicated ? 200 : 201).send(r);
  });
  app.get("/api/orgs/:orgId/projects/:pid/knowledge/:kid", async (req) => getKnowledgeDetail(dbs, await orgActor(req), P(req).pid!, P(req).kid!));
  app.patch("/api/orgs/:orgId/projects/:pid/knowledge/:kid", async (req) => updateKnowledge(dbs, await orgActor(req), P(req).pid!, P(req).kid!, updateKnowledgeSchema.parse(req.body)));
  app.post("/api/orgs/:orgId/projects/:pid/knowledge/:kid/transition", async (req) => transitionKnowledge(dbs, await orgActor(req), P(req).pid!, P(req).kid!, transitionKnowledgeSchema.parse(req.body)));
  app.post("/api/orgs/:orgId/projects/:pid/knowledge/:kid/relations", async (req) => {
    const b = z.object({ to_id: z.string().uuid(), relation_type: z.enum(RELATION_TYPES) }).parse(req.body);
    await addRelation(dbs, await orgActor(req), P(req).pid!, P(req).kid!, b.to_id, b.relation_type);
    return { ok: true };
  });
  app.post("/api/orgs/:orgId/projects/:pid/conflicts", async (req) =>
    reportConflict(dbs, await orgActor(req), P(req).pid!, z.object({ knowledge_ids: z.array(z.string().uuid()).min(1).max(5), explanation: z.string().min(5).max(1_000) }).parse(req.body)),
  );
  app.post("/api/orgs/:orgId/projects/:pid/context", async (req) => getProjectContext(dbs, await orgActor(req), P(req).pid!, contextRequestSchema.parse(req.body), { reranker: cfg.contextReranker }));

  // ── change intelligence ──
  app.get("/api/orgs/:orgId/projects/:pid/changes", async (req) => listChangeEvents(dbs, await orgActor(req), P(req).pid!));
  app.get("/api/orgs/:orgId/projects/:pid/changes/:eid", async (req) => getChangeEvent(dbs, await orgActor(req), P(req).pid!, P(req).eid!));
  app.get("/api/orgs/:orgId/projects/:pid/impacts", async (req) => listOpenImpacts(dbs, await orgActor(req), P(req).pid!));
  app.post("/api/orgs/:orgId/projects/:pid/impacts/:iid/review", async (req) => reviewImpact(dbs, await orgActor(req), P(req).pid!, P(req).iid!, reviewImpactSchema.parse(req.body)));

  // ── repositories ──
  const repoOpts: RepositoryOptions = {
    allowLocalPath: cfg.allowLocalRepos,
    vault: cfg.vault,
    publicApiUrl: cfg.publicApiUrl,
    gitlabAllowedHosts: cfg.gitlabAllowedHosts,
    serverWebhookSecret: { github: !!cfg.githubWebhookSecret, gitlab: !!cfg.gitlabWebhookSecret },
  };
  app.get("/api/orgs/:orgId/repository-providers", async (req) => {
    await orgActor(req);
    return {
      providers: ["github", "gitlab"],
      credential_storage: !!cfg.vault,
      gitlab_allowed_hosts: cfg.gitlabAllowedHosts,
      server_webhook_secret: repoOpts.serverWebhookSecret,
      local_repos: cfg.allowLocalRepos,
    };
  });
  app.post("/api/orgs/:orgId/projects/:pid/repositories", async (req) => connectRepository(dbs, await orgActor(req), P(req).pid!, connectRepoSchema.parse(req.body), repoOpts));
  app.put("/api/orgs/:orgId/projects/:pid/repositories/:rid/credentials", async (req) => updateRepositoryCredentials(dbs, await orgActor(req), P(req).pid!, P(req).rid!, updateRepoCredentialsSchema.parse(req.body), repoOpts));
  app.post("/api/orgs/:orgId/projects/:pid/repositories/:rid/rescan", async (req) => (await rescanRepository(dbs, await orgActor(req), P(req).pid!, P(req).rid!), { ok: true }));
  app.delete("/api/orgs/:orgId/projects/:pid/repositories/:rid", async (req) => (await disconnectRepository(dbs, await orgActor(req), P(req).pid!, P(req).rid!), { ok: true }));

  // ── Irys ──
  app.get("/api/orgs/:orgId/projects/:pid/irys", async (req) => getIrysStatus(dbs, await orgActor(req), P(req).pid!));
  app.post("/api/orgs/:orgId/projects/:pid/irys/reconcile", async (req) => reconcileIrys(dbs, await orgActor(req), P(req).pid!));

  // ── agents ──
  app.get("/api/orgs/:orgId/agents", async (req) => listAgentInstallations(dbs, await orgActor(req)));
  app.get("/api/mcp-info", async (req) => {
    await requireSession(req);
    return { mcp_url: `${cfg.publicApiUrl.replace(/\/+$/, "")}/mcp`, oauth: true };
  });
  app.post("/api/orgs/:orgId/agents", async (req) => {
    const r = await createAgentInstallation(dbs, await orgActor(req), createAgentSchema.parse(req.body));
    return { ...r, mcp_url: `${cfg.publicApiUrl}/mcp`, notice: "Copy this token now. It is shown only once and stored only as a hash." };
  });
  for (const action of ["revoke", "disable", "enable"] as const) {
    app.post(`/api/orgs/:orgId/agents/:id/${action}`, async (req) => (await revokeAgentInstallation(dbs, await orgActor(req), P(req).id!, action), { ok: true }));
  }
  app.post("/api/orgs/:orgId/agents/:id/rotate", async (req) => {
    const r = await rotateAgentToken(dbs, await orgActor(req), P(req).id!);
    return { ...r, mcp_url: `${cfg.publicApiUrl}/mcp`, notice: "Copy this token now. It is shown only once and stored only as a hash." };
  });

  // ── audit & notifications ──
  app.get("/api/orgs/:orgId/audit", async (req) => {
    const q = z.object({ project_id: z.string().uuid().optional(), before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(200).optional() }).parse(req.query);
    return listAudit(dbs, await orgActor(req), { projectId: q.project_id, before: q.before, limit: q.limit });
  });
  app.get("/api/orgs/:orgId/notifications", async (req) => listNotifications(dbs, await orgActor(req), { unreadOnly: (req.query as { unread?: string }).unread === "1" }));
  app.post("/api/orgs/:orgId/notifications/read", async (req) => {
    const b = z.object({ ids: z.union([z.array(z.string()).max(200), z.literal("all")]) }).parse(req.body);
    await markNotificationsRead(dbs, await orgActor(req), b.ids);
    return { ok: true };
  });

  // ── Repository webhooks (FR-09): GitHub and GitLab ──
  const secrets = { vault: cfg.vault, githubSecret: cfg.githubWebhookSecret, gitlabSecret: cfg.gitlabWebhookSecret };
  for (const provider of ["github", "gitlab"] as const) {
    app.post(`/webhooks/${provider}`, { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } }, async (req, reply) => {
      if (!req.rawBody) return reply.code(400).send({ error: "missing_body" });
      const r = await receiveWebhook(dbs, secrets, { provider, headers: req.headers, rawBody: req.rawBody, payload: req.body });
      switch (r.status) {
        case "unauthorized":
          req.log.warn({ event: "webhook.signature_invalid", provider }, "rejected webhook");
          return reply.code(401).send({ error: "invalid_signature" });
        case "bad_request":
          return reply.code(400).send({ error: "bad_request", reason: r.reason });
        case "queued":
          return reply.code(202).send(r);
        default:
          return reply.code(200).send(r);
      }
    });
  }

  const oauth = oauthConfig(cfg.publicApiUrl, cfg.webOrigin, cfg.fetchClientMetadata);
  registerOAuthRoutes(app, dbs, oauth, requireSession);
  registerMcpRoutes(app, dbs, oauth, { reranker: cfg.contextReranker });
  return app;
}
