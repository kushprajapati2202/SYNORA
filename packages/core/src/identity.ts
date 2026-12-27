import { and, eq, gt, isNull, sql } from "drizzle-orm";
import {
  agentInstallations,
  oauthTokens,
  invitations,
  organizationMembers,
  organizations,
  projectMembers,
  projects,
  users,
  userSessions,
  type Databases,
  type Db,
} from "@devmemory/db";
import type { OrgRole, ProjectRole, ToolType } from "@devmemory/shared";
import { z } from "zod";
import type { Actor } from "./actor.js";
import { audit } from "./audit.js";
import { hashPassword, randomToken, sha256Hex, verifyPassword } from "./crypto.js";
import { AppError } from "./errors.js";

export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(10).max(200),
  display_name: z.string().trim().min(1).max(100),
});
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
});

export interface SessionUser {
  userId: string;
  email: string;
  displayName: string;
  sessionId: string;
}

async function systemAudit(system: Db, action: string, outcome: "success" | "denied" | "failure", meta: Record<string, unknown>, ids?: { organizationId?: string; userId?: string }) {
  await audit(system, null, { action, outcome, organizationId: ids?.organizationId ?? null, metadata: { ...meta, user_id: ids?.userId } });
}

async function newSession(system: Db, userId: string, userAgent?: string) {
  const token = randomToken(32);
  const [row] = await system
    .insert(userSessions)
    .values({ userId, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + SESSION_TTL_MS), userAgent: userAgent?.slice(0, 300) })
    .returning();
  return { token, session: row! };
}

export async function signup(dbs: Databases, input: z.infer<typeof signupSchema>, userAgent?: string) {
  const existing = await dbs.system.query.users.findFirst({ where: eq(users.email, input.email) });
  if (existing) throw new AppError("conflict", "An account with this email already exists");
  const [user] = await dbs.system
    .insert(users)
    .values({ email: input.email, displayName: input.display_name, passwordHash: await hashPassword(input.password) })
    .returning();
  await systemAudit(dbs.system, "auth.signup", "success", {}, { userId: user!.id });
  return { user: user!, ...(await newSession(dbs.system, user!.id, userAgent)) };
}

export async function login(dbs: Databases, input: z.infer<typeof loginSchema>, userAgent?: string) {
  const user = await dbs.system.query.users.findFirst({ where: eq(users.email, input.email) });
  const ok = await verifyPassword(input.password, user?.passwordHash);
  if (!user || !ok || user.status !== "active") {
    await systemAudit(dbs.system, "auth.login", "failure", { email_hash: sha256Hex(input.email).slice(0, 16) });
    throw new AppError("unauthenticated", "Invalid email or password");
  }
  await systemAudit(dbs.system, "auth.login", "success", {}, { userId: user.id });
  return { user, ...(await newSession(dbs.system, user.id, userAgent)) };
}

/**
 * One-click demo sign-in (hackathon / public demo only). Signs in as the configured demo
 * account without a password. Enabled only when the operator sets DEVMEMORY_DEMO_EMAIL;
 * never point it at a real user.
 */
export async function demoLogin(dbs: Databases, email: string, userAgent?: string) {
  const user = await dbs.system.query.users.findFirst({ where: eq(users.email, email.trim().toLowerCase()) });
  if (!user || user.status !== "active") throw new AppError("not_found", "The demo workspace is not set up");
  await systemAudit(dbs.system, "auth.demo_login", "success", {}, { userId: user.id });
  return { user, ...(await newSession(dbs.system, user.id, userAgent)) };
}

export async function resolveSession(system: Db, token: string | undefined): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const rows = await system
    .select({ sessionId: userSessions.id, userId: users.id, email: users.email, displayName: users.displayName, lastUsedAt: userSessions.lastUsedAt })
    .from(userSessions)
    .innerJoin(users, eq(users.id, userSessions.userId))
    .where(and(eq(userSessions.tokenHash, sha256Hex(token)), isNull(userSessions.revokedAt), gt(userSessions.expiresAt, new Date()), eq(users.status, "active")))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  if (!r.lastUsedAt || Date.now() - r.lastUsedAt.getTime() > 60_000) {
    await system.update(userSessions).set({ lastUsedAt: new Date() }).where(eq(userSessions.id, r.sessionId));
  }
  return { userId: r.userId, email: r.email, displayName: r.displayName, sessionId: r.sessionId };
}

export async function revokeSession(system: Db, sessionId: string, userId: string) {
  await system.update(userSessions).set({ revokedAt: new Date() }).where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, userId)));
  await systemAudit(system, "auth.logout", "success", { session_id: sessionId }, { userId });
}

export async function revokeAllSessions(system: Db, userId: string) {
  await system.update(userSessions).set({ revokedAt: new Date() }).where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
  await systemAudit(system, "auth.sessions_revoked", "success", {}, { userId });
}

export async function listMemberships(system: Db, userId: string) {
  return system
    .select({ id: organizations.id, name: organizations.name, slug: organizations.slug, role: organizationMembers.role })
    .from(organizationMembers)
    .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
    .where(and(eq(organizationMembers.userId, userId), eq(organizationMembers.status, "active")))
    .orderBy(organizations.name);
}

/** Resolve the caller's role in an organisation, or null when not an active member. */
export async function resolveOrgRole(system: Db, userId: string, organizationId: string): Promise<OrgRole | null> {
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return null;
  const m = await system.query.organizationMembers.findFirst({
    where: and(eq(organizationMembers.userId, userId), eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.status, "active")),
  });
  return (m?.role as OrgRole | undefined) ?? null;
}

export async function buildUserActor(system: Db, session: SessionUser, organizationId: string, meta: { requestId?: string; ip?: string }): Promise<Actor> {
  const role = await resolveOrgRole(system, session.userId, organizationId);
  if (!role) {
    await audit(system, null, { action: "org.access", outcome: "denied", metadata: { user_id: session.userId, organization_id_requested: organizationId } });
    throw new AppError("forbidden", "You are not a member of this organisation");
  }
  return { kind: "user", userId: session.userId, organizationId, orgRole: role, requestId: meta.requestId, ip: meta.ip };
}

/**
 * Resolve an agent bearer token to an Actor. Rejects revoked, disabled or
 * expired installations and installations whose human owner has lost
 * organisation membership (FR-02: removing a member revokes future access).
 */
/** Resolve an OAuth access token (MCP OAuth flow) to its installation, enforcing expiry, revocation and audience. */
async function oauthInstallationId(system: Db, token: string, resource: string | undefined): Promise<string | null> {
  if (!resource || !/^dmo_[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const row = await system.query.oauthTokens.findFirst({ where: eq(oauthTokens.accessHash, sha256Hex(token)) });
  if (!row || row.revokedAt || row.accessExpiresAt.getTime() < Date.now()) return null;
  // Audience binding: a token issued for another resource is never accepted here.
  if (row.resource.replace(/\/+$/, "") !== resource.replace(/\/+$/, "")) return null;
  return row.installationId;
}

/**
 * Authenticate an agent: either a static installation token (dm_…) or an OAuth access token (dmo_…)
 * issued for `opts.resource`. Both end in the same installation checks below.
 */
export async function resolveAgentToken(system: Db, token: string | undefined, meta: { requestId?: string; ip?: string }, opts: { resource?: string } = {}): Promise<Actor | null> {
  if (!token) return null;
  let inst: typeof agentInstallations.$inferSelect | undefined;
  if (token.startsWith("dmo_")) {
    const id = await oauthInstallationId(system, token, opts.resource);
    if (!id) return null;
    inst = await system.query.agentInstallations.findFirst({ where: eq(agentInstallations.id, id) });
  } else {
    if (!/^dm_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
    inst = await system.query.agentInstallations.findFirst({ where: eq(agentInstallations.tokenHash, sha256Hex(token)) });
    // OAuth installations hold an unrevealed placeholder token; refuse it outright regardless.
    if (inst?.authMethod === "oauth") return null;
  }
  if (!inst) return null;
  const deny = async (reason: string) => {
    await audit(system, null, { action: "agent.auth", outcome: "denied", organizationId: inst.organizationId, targetType: "agent_installation", targetId: inst.id, metadata: { reason } });
    return null;
  };
  if (inst.status !== "active" || inst.revokedAt) return deny(`installation ${inst.status}`);
  if (inst.expiresAt && inst.expiresAt.getTime() < Date.now()) return deny("token expired");
  const role = await resolveOrgRole(system, inst.ownerUserId, inst.organizationId);
  if (!role) return deny("owner is no longer an organisation member");
  const owner = await system.query.users.findFirst({ where: eq(users.id, inst.ownerUserId), columns: { status: true } });
  if (owner?.status !== "active") return deny("owner account inactive");
  if (!inst.lastSeenAt || Date.now() - inst.lastSeenAt.getTime() > 30_000) {
    await system.update(agentInstallations).set({ lastSeenAt: new Date() }).where(eq(agentInstallations.id, inst.id));
  }
  return {
    kind: "agent",
    userId: inst.ownerUserId,
    organizationId: inst.organizationId,
    orgRole: role,
    installationId: inst.id,
    installationScopes: inst.scopes,
    toolType: inst.toolType as ToolType,
    requestId: meta.requestId,
    ip: meta.ip,
  };
}

// ── Invitations ──────────────────────────────────────────────────────

export const acceptInvitationSchema = z.object({ token: z.string().min(20).max(200) });

export async function acceptInvitation(dbs: Databases, session: SessionUser, token: string) {
  const inv = await dbs.system.query.invitations.findFirst({ where: eq(invitations.tokenHash, sha256Hex(token)) });
  if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt.getTime() < Date.now()) {
    throw new AppError("not_found", "Invitation is invalid or has expired");
  }
  if (inv.email.toLowerCase() !== session.email.toLowerCase()) {
    await audit(dbs.system, null, { action: "invitation.accept", outcome: "denied", organizationId: inv.organizationId, metadata: { user_id: session.userId, reason: "email mismatch" } });
    throw new AppError("forbidden", "This invitation was issued to a different email address");
  }
  await dbs.system.transaction(async (tx) => {
    await tx
      .insert(organizationMembers)
      .values({ organizationId: inv.organizationId, userId: session.userId, role: inv.orgRole })
      .onConflictDoUpdate({ target: [organizationMembers.organizationId, organizationMembers.userId], set: { status: "active" } });
    const grants = (inv.projectGrants as Array<{ projectId: string; role: ProjectRole }>) ?? [];
    for (const g of grants) {
      const p = await tx.query.projects.findFirst({ where: and(eq(projects.id, g.projectId), eq(projects.organizationId, inv.organizationId)) });
      if (!p) continue;
      await tx
        .insert(projectMembers)
        .values({ organizationId: inv.organizationId, projectId: g.projectId, userId: session.userId, role: g.role })
        .onConflictDoUpdate({ target: [projectMembers.projectId, projectMembers.userId], set: { role: g.role, status: "active" } });
    }
    await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, inv.id));
    await audit(tx, null, { action: "invitation.accepted", organizationId: inv.organizationId, targetType: "invitation", targetId: inv.id, metadata: { user_id: session.userId } });
  });
  return { organizationId: inv.organizationId };
}

export async function getInvitationPreview(system: Db, token: string) {
  const rows = await system
    .select({ email: invitations.email, orgName: organizations.name, expiresAt: invitations.expiresAt, acceptedAt: invitations.acceptedAt, revokedAt: invitations.revokedAt })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .where(eq(invitations.tokenHash, sha256Hex(token)))
    .limit(1);
  const r = rows[0];
  if (!r || r.acceptedAt || r.revokedAt || r.expiresAt.getTime() < Date.now()) return null;
  return { email: r.email, organization: r.orgName };
}

export async function countActiveSessions(system: Db, userId: string) {
  const [r] = await system
    .select({ n: sql<number>`count(*)::int` })
    .from(userSessions)
    .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt), gt(userSessions.expiresAt, new Date())));
  return r?.n ?? 0;
}
