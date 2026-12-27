import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import {
  agentInstallations,
  agentProjectScopes,
  agentSessions,
  auditLogs,
  changeEvents,
  changeImpacts,
  clients,
  invitations,
  irysWorkspaces,
  knowledgeItems,
  organizationMembers,
  organizations,
  projectMembers,
  projects,
  repositories,
  users,
  withTenant,
  type Databases,
} from "@devmemory/db";
import { AGENT_SCOPES, ORG_ROLES, PROJECT_ROLES, TOOL_TYPES } from "@devmemory/shared";
import { z } from "zod";
import { listAccessibleProjects, requireProject } from "./access.js";
import type { Actor } from "./actor.js";
import { audit } from "./audit.js";
import { randomUUID } from "node:crypto";
import { generateAgentToken, randomToken, sha256Hex } from "./crypto.js";
import { DEFAULT_GITLAB_URL, normalizeGitlabUrl } from "./gitlab.js";
import { isSafeRef } from "./repo-provider.js";
import { repoAad, type CredentialVault } from "./vault.js";
import { AppError, forbidden, notFound } from "./errors.js";
import { enqueue } from "./outbox.js";
import { pgArray } from "./sql.js";
import { orgPermissions } from "./permissions.js";
import type { SessionUser } from "./identity.js";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "item";

const uuid = z.string().uuid();

// ── Organisations ────────────────────────────────────────────────────

export const createOrgSchema = z.object({ name: z.string().trim().min(2).max(100) });

export async function createOrganization(dbs: Databases, session: SessionUser, input: z.infer<typeof createOrgSchema>) {
  return dbs.system.transaction(async (tx) => {
    let slug = slugify(input.name);
    if (await tx.query.organizations.findFirst({ where: eq(organizations.slug, slug) })) slug = `${slug}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    const [org] = await tx.insert(organizations).values({ name: input.name, slug }).returning();
    await tx.insert(organizationMembers).values({ organizationId: org!.id, userId: session.userId, role: "owner" });
    await audit(tx, null, { action: "org.create", organizationId: org!.id, targetType: "organization", targetId: org!.id, metadata: { user_id: session.userId } });
    return org!;
  });
}

function requireOrgAdmin(actor: Actor) {
  if (actor.kind !== "user" || !orgPermissions(actor.orgRole).manageMembers) throw forbidden("Organisation admin role required");
}

export async function listMembers(dbs: Databases, actor: Actor) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const rows = await tx
      .select({ userId: users.id, email: users.email, displayName: users.displayName, role: organizationMembers.role, status: organizationMembers.status, joinedAt: organizationMembers.createdAt })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .orderBy(users.displayName);
    const pms = await tx
      .select({ userId: projectMembers.userId, projectId: projectMembers.projectId, role: projectMembers.role, projectName: projects.name })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(eq(projectMembers.status, "active"));
    const invites = orgPermissions(actor.orgRole).manageMembers
      ? await tx.query.invitations.findMany({ where: and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt)), orderBy: desc(invitations.createdAt) })
      : [];
    return {
      members: rows.map((r) => ({ ...r, projects: pms.filter((p) => p.userId === r.userId) })),
      invitations: invites.map(({ tokenHash: _t, ...i }) => i),
    };
  });
}

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  org_role: z.enum(ORG_ROLES).exclude(["owner"]).default("member"),
  project_grants: z.array(z.object({ project_id: uuid, role: z.enum(PROJECT_ROLES) })).max(50).default([]),
});

export async function inviteMember(dbs: Databases, actor: Actor, input: z.infer<typeof inviteSchema>) {
  requireOrgAdmin(actor);
  if (input.org_role === "admin" && actor.orgRole !== "owner") throw forbidden("Only the owner can invite admins");
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    for (const g of input.project_grants) {
      if (!(await tx.query.projects.findFirst({ where: eq(projects.id, g.project_id) }))) throw notFound("Project");
    }
    const token = randomToken(24);
    const [inv] = await tx
      .insert(invitations)
      .values({
        organizationId: actor.organizationId,
        email: input.email,
        orgRole: input.org_role,
        projectGrants: input.project_grants.map((g) => ({ projectId: g.project_id, role: g.role })),
        tokenHash: sha256Hex(token),
        invitedBy: actor.userId,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      })
      .returning();
    await audit(tx, actor, { action: "member.invite", targetType: "invitation", targetId: inv!.id, metadata: { email: input.email, org_role: input.org_role, projects: input.project_grants.length } });
    // The token is returned once; only its hash is stored.
    return { invitation: { id: inv!.id, email: inv!.email, expiresAt: inv!.expiresAt }, token };
  });
}

export async function revokeInvitation(dbs: Databases, actor: Actor, invitationId: string) {
  requireOrgAdmin(actor);
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const r = await tx.update(invitations).set({ revokedAt: new Date() }).where(and(eq(invitations.id, invitationId), isNull(invitations.acceptedAt))).returning({ id: invitations.id });
    if (!r.length) throw notFound("Invitation");
    await audit(tx, actor, { action: "member.invite_revoked", targetType: "invitation", targetId: invitationId });
  });
}

export const updateMemberSchema = z.object({ role: z.enum(["admin", "member"]).optional(), status: z.enum(["active", "deactivated"]).optional() });

export async function updateMember(dbs: Databases, actor: Actor, userId: string, input: z.infer<typeof updateMemberSchema>) {
  requireOrgAdmin(actor);
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const m = await tx.query.organizationMembers.findFirst({ where: eq(organizationMembers.userId, userId) });
    if (!m) throw notFound("Member");
    if (m.role === "owner") throw forbidden("The owner cannot be changed here; use ownership transfer");
    if (m.role === "admin" && actor.orgRole !== "owner") throw forbidden("Only the owner can change an admin");
    if (input.role === "admin" && actor.orgRole !== "owner") throw forbidden("Only the owner can grant admin");
    await tx.update(organizationMembers).set({ role: input.role ?? m.role, status: input.status ?? m.status }).where(eq(organizationMembers.userId, userId));
    if (input.status === "deactivated") {
      // Future access is revoked immediately: org membership gates sessions and agent tokens.
      await tx.update(projectMembers).set({ status: "deactivated" }).where(eq(projectMembers.userId, userId));
    }
    await audit(tx, actor, { action: "member.update", targetType: "user", targetId: userId, metadata: { from: { role: m.role, status: m.status }, to: input } });
  });
}

export async function transferOwnership(dbs: Databases, actor: Actor, newOwnerId: string) {
  if (actor.orgRole !== "owner") throw forbidden("Only the owner can transfer ownership");
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const m = await tx.query.organizationMembers.findFirst({ where: and(eq(organizationMembers.userId, newOwnerId), eq(organizationMembers.status, "active")) });
    if (!m) throw notFound("Member");
    await tx.update(organizationMembers).set({ role: "owner" }).where(eq(organizationMembers.userId, newOwnerId));
    await tx.update(organizationMembers).set({ role: "admin" }).where(eq(organizationMembers.userId, actor.userId));
    await audit(tx, actor, { action: "org.ownership_transferred", targetType: "user", targetId: newOwnerId });
  });
}

// ── Clients and projects ─────────────────────────────────────────────

export const createClientSchema = z.object({ name: z.string().trim().min(1).max(120) });

export async function createClient(dbs: Databases, actor: Actor, input: z.infer<typeof createClientSchema>) {
  if (!orgPermissions(actor.orgRole).createProjects || actor.kind !== "user") throw forbidden("Organisation admin role required");
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const [c] = await tx.insert(clients).values({ organizationId: actor.organizationId, name: input.name }).returning();
    await audit(tx, actor, { action: "client.create", targetType: "client", targetId: c!.id, metadata: { name: input.name } });
    return c!;
  });
}

export async function listClients(dbs: Databases, actor: Actor) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const visible = await listAccessibleProjects(tx, actor, { includeArchived: true });
    const all = await tx.query.clients.findMany({ orderBy: (c, { asc }) => asc(c.name) });
    return all.map((c) => ({ ...c, projects: visible.filter((v) => v.project.clientId === c.id).map((v) => ({ id: v.project.id, name: v.project.name, status: v.project.status })) }));
  });
}

export const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  client_id: uuid.optional(),
  description: z.string().trim().max(2_000).default(""),
  framework: z.string().trim().max(120).optional(),
  restricted: z.boolean().default(false),
});

export async function createProject(dbs: Databases, actor: Actor, input: z.infer<typeof createProjectSchema>) {
  if (actor.kind !== "user" || !orgPermissions(actor.orgRole).createProjects) throw forbidden("Organisation admin role required");
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    if (input.client_id && !(await tx.query.clients.findFirst({ where: eq(clients.id, input.client_id) }))) throw notFound("Client");
    let slug = slugify(input.name);
    if (await tx.query.projects.findFirst({ where: eq(projects.slug, slug) })) slug = `${slug}-${Date.now().toString(36)}`;
    const [p] = await tx
      .insert(projects)
      .values({ organizationId: actor.organizationId, clientId: input.client_id ?? null, name: input.name, slug, description: input.description, framework: input.framework ?? null, restricted: input.restricted })
      .returning();
    await tx.insert(projectMembers).values({ organizationId: actor.organizationId, projectId: p!.id, userId: actor.userId, role: "lead" });
    await tx.insert(irysWorkspaces).values({ projectId: p!.id, organizationId: actor.organizationId, adapter: process.env.IRYS_ADAPTER ?? "blackboard" }).onConflictDoNothing();
    await audit(tx, actor, { action: "project.create", projectId: p!.id, targetType: "project", targetId: p!.id, metadata: { name: input.name, restricted: input.restricted } });
    return p!;
  });
}

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(2_000).optional(),
  framework: z.string().trim().max(120).nullable().optional(),
  status: z.enum(["active", "archived"]).optional(),
  restricted: z.boolean().optional(),
});

export async function updateProject(dbs: Databases, actor: Actor, projectId: string, input: z.infer<typeof updateProjectSchema>) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const { project } = await requireProject(dbs, tx, actor, projectId, "project.update");
    if (input.restricted !== undefined && !orgPermissions(actor.orgRole).manageOrg) throw forbidden("Only organisation admins can change project restriction");
    const [u] = await tx
      .update(projects)
      .set({ name: input.name ?? project.name, description: input.description ?? project.description, framework: input.framework === undefined ? project.framework : input.framework, status: input.status ?? project.status, restricted: input.restricted ?? project.restricted, updatedAt: new Date() })
      .where(eq(projects.id, projectId))
      .returning();
    await audit(tx, actor, { action: input.status === "archived" ? "project.archive" : input.status === "active" && project.status === "archived" ? "project.reactivate" : "project.update", projectId, targetType: "project", targetId: projectId, metadata: input });
    return u!;
  });
}

export async function listProjects(dbs: Databases, actor: Actor) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const access = await listAccessibleProjects(tx, actor, { includeArchived: actor.kind === "user" });
    if (!access.length) return [];
    const ids = access.map((a) => a.project.id);
    const stats = await tx
      .select({ projectId: knowledgeItems.projectId, status: knowledgeItems.status, n: sql<number>`count(*)::int` })
      .from(knowledgeItems)
      .where(inArray(knowledgeItems.projectId, ids))
      .groupBy(knowledgeItems.projectId, knowledgeItems.status);
    const repoCounts = await tx.select({ projectId: repositories.projectId, n: sql<number>`count(*)::int` }).from(repositories).where(inArray(repositories.projectId, ids)).groupBy(repositories.projectId);
    const clientRows = await tx.query.clients.findMany();
    return access.map((a) => ({
      ...a.project,
      clientName: clientRows.find((c) => c.id === a.project.clientId)?.name ?? null,
      role: a.projectRole,
      permissions: [...a.permissions],
      knowledge: Object.fromEntries(stats.filter((s) => s.projectId === a.project.id).map((s) => [s.status, s.n])),
      repositories: repoCounts.find((r) => r.projectId === a.project.id)?.n ?? 0,
    }));
  });
}

export async function getProjectOverview(dbs: Databases, actor: Actor, projectId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const access = await requireProject(dbs, tx, actor, projectId, "project.read");
    const [statusCounts, typeCounts, recentDecisions, recentChanges, openTasks, repos, members, agents, ws, openImpacts] = await Promise.all([
      tx.select({ status: knowledgeItems.status, n: sql<number>`count(*)::int` }).from(knowledgeItems).where(eq(knowledgeItems.projectId, projectId)).groupBy(knowledgeItems.status),
      tx.select({ type: knowledgeItems.type, n: sql<number>`count(*)::int` }).from(knowledgeItems).where(and(eq(knowledgeItems.projectId, projectId), sql`${knowledgeItems.status} not in ('archived','superseded')`)).groupBy(knowledgeItems.type),
      tx.query.knowledgeItems.findMany({ where: and(eq(knowledgeItems.projectId, projectId), inArray(knowledgeItems.type, ["decision", "api_contract", "architecture"]), sql`${knowledgeItems.status} not in ('archived','superseded')`), orderBy: desc(knowledgeItems.updatedAt), limit: 8 }),
      tx.query.changeEvents.findMany({ where: eq(changeEvents.projectId, projectId), orderBy: desc(changeEvents.occurredAt), limit: 6 }),
      tx.query.knowledgeItems.findMany({ where: and(eq(knowledgeItems.projectId, projectId), inArray(knowledgeItems.type, ["task", "question", "bug"]), sql`${knowledgeItems.status} not in ('archived','superseded')`, sql`coalesce(${knowledgeItems.content}->>'state','open') not in ('done','closed','resolved')`), orderBy: desc(knowledgeItems.updatedAt), limit: 8 }),
      tx.query.repositories.findMany({ where: eq(repositories.projectId, projectId) }),
      tx
        .select({ userId: users.id, displayName: users.displayName, email: users.email, role: projectMembers.role, status: projectMembers.status })
        .from(projectMembers)
        .innerJoin(users, eq(users.id, projectMembers.userId))
        .where(eq(projectMembers.projectId, projectId)),
      tx
        .select({ id: agentInstallations.id, name: agentInstallations.name, toolType: agentInstallations.toolType, status: agentInstallations.status, lastSeenAt: agentInstallations.lastSeenAt, owner: users.displayName })
        .from(agentProjectScopes)
        .innerJoin(agentInstallations, eq(agentInstallations.id, agentProjectScopes.installationId))
        .innerJoin(users, eq(users.id, agentInstallations.ownerUserId))
        .where(eq(agentProjectScopes.projectId, projectId)),
      tx.query.irysWorkspaces.findFirst({ where: eq(irysWorkspaces.projectId, projectId) }),
      tx.select({ n: sql<number>`count(*)::int` }).from(changeImpacts).where(and(eq(changeImpacts.projectId, projectId), inArray(changeImpacts.impactStatus, ["possible_impact", "needs_review"]))),
    ]);
    const client = access.project.clientId ? await tx.query.clients.findFirst({ where: eq(clients.id, access.project.clientId) }) : null;
    return {
      project: access.project,
      client,
      role: access.projectRole,
      permissions: [...access.permissions],
      knowledgeByStatus: Object.fromEntries(statusCounts.map((s) => [s.status, s.n])),
      knowledgeByType: Object.fromEntries(typeCounts.map((s) => [s.type, s.n])),
      recentDecisions,
      recentChanges,
      openTasks,
      repositories: repos.map(toPublicRepository),
      members,
      agents,
      irys: ws ? { syncStatus: ws.syncStatus, lastSyncedAt: ws.lastSyncedAt, workspaceRef: ws.workspaceRef, lastError: ws.lastError, adapter: ws.adapter } : null,
      openImpacts: openImpacts[0]?.n ?? 0,
    };
  });
}

export const projectMemberSchema = z.object({ user_id: uuid, role: z.enum(PROJECT_ROLES) });

export async function setProjectMember(dbs: Databases, actor: Actor, projectId: string, input: z.infer<typeof projectMemberSchema>) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "member.manage");
    const om = await tx.query.organizationMembers.findFirst({ where: and(eq(organizationMembers.userId, input.user_id), eq(organizationMembers.status, "active")) });
    if (!om) throw new AppError("validation", "User must be an active organisation member first");
    await tx
      .insert(projectMembers)
      .values({ organizationId: actor.organizationId, projectId, userId: input.user_id, role: input.role })
      .onConflictDoUpdate({ target: [projectMembers.projectId, projectMembers.userId], set: { role: input.role, status: "active" } });
    await audit(tx, actor, { action: "project_member.set", projectId, targetType: "user", targetId: input.user_id, metadata: { role: input.role } });
  });
}

export async function removeProjectMember(dbs: Databases, actor: Actor, projectId: string, userId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "member.manage");
    await tx.delete(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    await audit(tx, actor, { action: "project_member.remove", projectId, targetType: "user", targetId: userId });
  });
}

// ── Agent installations (FR-05) ──────────────────────────────────────

export const createAgentSchema = z.object({
  name: z.string().trim().min(2).max(80),
  tool_type: z.enum(TOOL_TYPES),
  project_ids: z.array(uuid).min(1).max(50),
  scopes: z.array(z.enum(AGENT_SCOPES)).min(1).default(["project.read", "knowledge.read", "knowledge.create", "knowledge.update"]),
  expires_in_days: z.number().int().min(1).max(365).default(90),
});

export async function createAgentInstallation(dbs: Databases, actor: Actor, input: z.infer<typeof createAgentSchema>) {
  if (actor.kind !== "user") throw forbidden("Agents cannot create agent installations");
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    // The installation can only be scoped to projects its owner can read.
    for (const pid of input.project_ids) await requireProject(dbs, tx, actor, pid, "project.read");
    const { token, prefix, hash } = generateAgentToken();
    const [inst] = await tx
      .insert(agentInstallations)
      .values({ organizationId: actor.organizationId, ownerUserId: actor.userId, name: input.name, toolType: input.tool_type, scopes: input.scopes, tokenHash: hash, tokenPrefix: prefix, expiresAt: new Date(Date.now() + input.expires_in_days * 86_400_000) })
      .returning();
    for (const pid of new Set(input.project_ids)) {
      await tx.insert(agentProjectScopes).values({ installationId: inst!.id, organizationId: actor.organizationId, projectId: pid, scopes: input.scopes });
    }
    await audit(tx, actor, { action: "agent.create", targetType: "agent_installation", targetId: inst!.id, metadata: { tool_type: input.tool_type, projects: input.project_ids, scopes: input.scopes } });
    const { tokenHash: _h, ...safe } = inst!;
    return { installation: safe, token };
  });
}

export async function listAgentInstallations(dbs: Databases, actor: Actor) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const isAdmin = orgPermissions(actor.orgRole).manageOrg;
    const rows = await tx
      .select({
        id: agentInstallations.id,
        name: agentInstallations.name,
        toolType: agentInstallations.toolType,
        scopes: agentInstallations.scopes,
        status: agentInstallations.status,
        tokenPrefix: agentInstallations.tokenPrefix,
        authMethod: agentInstallations.authMethod,
        expiresAt: agentInstallations.expiresAt,
        lastSeenAt: agentInstallations.lastSeenAt,
        createdAt: agentInstallations.createdAt,
        ownerUserId: agentInstallations.ownerUserId,
        ownerName: users.displayName,
      })
      .from(agentInstallations)
      .innerJoin(users, eq(users.id, agentInstallations.ownerUserId))
      .where(isAdmin ? undefined : eq(agentInstallations.ownerUserId, actor.userId))
      .orderBy(desc(agentInstallations.createdAt));
    const scopes = rows.length
      ? await tx
          .select({ installationId: agentProjectScopes.installationId, projectId: projects.id, projectName: projects.name })
          .from(agentProjectScopes)
          .innerJoin(projects, eq(projects.id, agentProjectScopes.projectId))
          .where(inArray(agentProjectScopes.installationId, rows.map((r) => r.id)))
      : [];
    const sessions = rows.length
      ? await tx
          .select({ installationId: agentSessions.installationId, n: sql<number>`count(*)::int`, calls: sql<number>`coalesce(sum(${agentSessions.toolCalls}),0)::int` })
          .from(agentSessions)
          .where(inArray(agentSessions.installationId, rows.map((r) => r.id)))
          .groupBy(agentSessions.installationId)
      : [];
    return rows.map((r) => ({
      ...r,
      projects: scopes.filter((s) => s.installationId === r.id).map((s) => ({ id: s.projectId, name: s.projectName })),
      sessions: sessions.find((s) => s.installationId === r.id)?.n ?? 0,
      expired: !!r.expiresAt && r.expiresAt.getTime() < Date.now(),
    }));
  });
}

async function loadOwnedInstallation(tx: Parameters<Parameters<Databases["app"]["transaction"]>[0]>[0], actor: Actor, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("Agent installation");
  const inst = await tx.query.agentInstallations.findFirst({ where: eq(agentInstallations.id, id) });
  if (!inst) throw notFound("Agent installation");
  if (inst.ownerUserId !== actor.userId && !orgPermissions(actor.orgRole).manageOrg) throw forbidden("Only the owner or an organisation admin can manage this installation");
  return inst;
}

export async function revokeAgentInstallation(dbs: Databases, actor: Actor, id: string, mode: "revoke" | "disable" | "enable" = "revoke") {
  if (actor.kind !== "user") throw forbidden();
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const inst = await loadOwnedInstallation(tx, actor, id);
    if (inst.status === "revoked") throw new AppError("conflict", "Installation already revoked");
    const status = mode === "revoke" ? "revoked" : mode === "disable" ? "disabled" : "active";
    await tx.update(agentInstallations).set({ status, revokedAt: mode === "revoke" ? new Date() : null }).where(eq(agentInstallations.id, id));
    await audit(tx, actor, { action: `agent.${mode}`, targetType: "agent_installation", targetId: id });
  });
}

export async function rotateAgentToken(dbs: Databases, actor: Actor, id: string) {
  if (actor.kind !== "user") throw forbidden();
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const inst = await loadOwnedInstallation(tx, actor, id);
    if (inst.status === "revoked") throw new AppError("conflict", "Installation is revoked");
    if (inst.authMethod === "oauth") throw new AppError("conflict", "Signed-in (OAuth) connections have no token to rotate. Revoke it and sign in again from the tool.");
    const { token, prefix, hash } = generateAgentToken();
    await tx.update(agentInstallations).set({ tokenHash: hash, tokenPrefix: prefix }).where(eq(agentInstallations.id, id));
    await audit(tx, actor, { action: "agent.rotate", targetType: "agent_installation", targetId: id });
    return { token, tokenPrefix: prefix };
  });
}

// ── Repositories (FR-09) ─────────────────────────────────────────────

const GITHUB_FULL_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
/** GitLab namespace path: group[/subgroup…]/project. Segments start with an alphanumeric or underscore (rules out "." and ".."). */
const GITLAB_FULL_NAME = /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,254}\/){1,20}[A-Za-z0-9_][A-Za-z0-9_.-]{0,254}$/;
const SIGNING_TOKEN = /^whsec_[A-Za-z0-9+/=]{16,300}$/;

export const connectRepoSchema = z
  .object({
    provider: z.enum(["github", "gitlab"]).default("github"),
    full_name: z.string().trim().max(1000),
    repo_external_id: z.string().trim().regex(/^\d{1,20}$/, "Numeric repository id (GitHub) or project id (GitLab)"),
    installation_external_id: z.string().trim().regex(/^\d{1,20}$/).optional(),
    /** GitLab only: self-managed instance URL; must be on the server's GITLAB_ALLOWED_HOSTS list. */
    api_base_url: z.string().trim().max(300).optional(),
    /** Write-only. GitHub fine-grained PAT (Contents: read) or GitLab access token (read_repository, read_api). */
    access_token: z.string().trim().min(8).max(500).optional(),
    /** Write-only. GitLab ≥ 19.0 webhook signing token (whsec_…), as shown by GitLab. */
    webhook_signing_token: z.string().trim().regex(SIGNING_TOKEN, "Expected the whsec_… signing token shown by GitLab").optional(),
    default_branch: z.string().trim().min(1).max(200).refine(isSafeRef, "Invalid branch name").default("main"),
    local_path: z.string().trim().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.provider === "github") {
      // GitHub owner: alphanumeric/hyphen, no leading hyphen; repo: no "." or ".." (used in API URL paths).
      if (!GITHUB_FULL_NAME.test(v.full_name)) issue("full_name", "Use owner/repository");
      if (v.api_base_url) issue("api_base_url", "Only used for GitLab");
      if (v.webhook_signing_token) issue("webhook_signing_token", "Only used for GitLab");
    } else {
      if (!GITLAB_FULL_NAME.test(v.full_name) || /\.(git|atom)$/.test(v.full_name)) issue("full_name", "Use group/project (subgroups allowed)");
      if (v.installation_external_id) issue("installation_external_id", "Only used for GitHub Apps");
    }
  });

export const updateRepoCredentialsSchema = z.object({
  /** New token, or null to remove the stored token (falls back to server credentials). */
  access_token: z.string().trim().min(8).max(500).nullable().optional(),
  webhook_signing_token: z.string().trim().regex(SIGNING_TOKEN).nullable().optional(),
  rotate_webhook_secret: z.boolean().optional(),
});

export interface RepositoryOptions {
  allowLocalPath: boolean;
  vault: CredentialVault | null;
  publicApiUrl: string;
  gitlabAllowedHosts: string[];
  /** Whether a server-wide webhook secret exists for the provider (GitHub App secret / shared GitLab token). */
  serverWebhookSecret: { github: boolean; gitlab: boolean };
}

type RepositoryRow = typeof repositories.$inferSelect;

/** The only shape in which repositories leave the server: credentials and local paths never do. */
export function toPublicRepository(r: RepositoryRow) {
  const { localPath, accessTokenEnc, webhookSecretEnc, webhookSigningTokenEnc, ...rest } = r;
  return { ...rest, localDev: !!localPath, hasAccessToken: !!accessTokenEnc, hasWebhookSecret: !!webhookSecretEnc, hasSigningToken: !!webhookSigningTokenEnc };
}

function requireVault(vault: CredentialVault | null): CredentialVault {
  if (!vault) throw new AppError("validation", "Storing repository credentials requires DEVMEMORY_ENCRYPTION_KEY to be configured on the server");
  return vault;
}

function webhookSetup(provider: string, opts: RepositoryOptions, secret: string | null) {
  const url = `${opts.publicApiUrl.replace(/\/+$/, "")}/webhooks/${provider}`;
  return provider === "gitlab"
    ? { url, secret, uses_server_secret: !secret, instructions: "GitLab → Settings → Webhooks: URL above, Secret token = secret, triggers: Push events + Merge request events. Optionally paste GitLab's signing token (whsec_…) here as well." }
    : { url, secret, uses_server_secret: !secret, instructions: "GitHub → Settings → Webhooks: Payload URL above, Content type application/json, Secret = secret, events: push + pull request. Not needed when the DevMemory GitHub App is installed." };
}

export async function connectRepository(dbs: Databases, actor: Actor, projectId: string, input: z.infer<typeof connectRepoSchema>, opts: RepositoryOptions) {
  if (input.local_path && !opts.allowLocalPath) throw new AppError("validation", "local_path is only allowed when DEVMEMORY_ALLOW_LOCAL_REPOS=true (development)");
  let apiBaseUrl: string | null = null;
  if (input.provider === "gitlab" && input.api_base_url) {
    try {
      apiBaseUrl = normalizeGitlabUrl(input.api_base_url, opts.gitlabAllowedHosts);
    } catch (e) {
      throw new AppError("validation", (e as Error).message);
    }
    if (apiBaseUrl === DEFAULT_GITLAB_URL) apiBaseUrl = null;
  }
  if ((input.access_token || input.webhook_signing_token) && !opts.vault) requireVault(null);
  // A per-repository webhook secret is generated whenever credentials can be stored; otherwise the server-wide secret must exist.
  if (!opts.vault && !opts.serverWebhookSecret[input.provider]) {
    throw new AppError("validation", `No way to authenticate ${input.provider} webhooks: set DEVMEMORY_ENCRYPTION_KEY (per-repository secrets) or ${input.provider === "github" ? "GITHUB_WEBHOOK_SECRET" : "GITLAB_WEBHOOK_SECRET"}`);
  }
  const taken = await dbs.system.query.repositories.findFirst({ where: and(eq(repositories.provider, input.provider), eq(repositories.repoExternalId, input.repo_external_id), ne(repositories.status, "disconnected")) });
  if (taken) throw new AppError("conflict", "This repository is already connected to a project");
  // Reconnecting a repository this organisation disconnected earlier reuses its row, so its change
  // history and repository-scan records continue instead of being duplicated.
  const previous = await dbs.system.query.repositories.findFirst({
    where: and(eq(repositories.provider, input.provider), eq(repositories.repoExternalId, input.repo_external_id), eq(repositories.organizationId, actor.organizationId), eq(repositories.status, "disconnected")),
    orderBy: (r, { desc }) => [desc(r.createdAt)],
  });

  const id = previous?.id ?? randomUUID();
  const webhookSecret = opts.vault ? `dmwh_${randomToken(24)}` : null;
  const enc = (v: string | undefined | null, field: "access_token" | "webhook_secret" | "webhook_signing_token") => (v && opts.vault ? opts.vault.encrypt(v, repoAad(id, field)) : null);
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "repository.manage");
    const values = {
      projectId,
      fullName: input.full_name,
      defaultBranch: input.default_branch,
      installationExternalId: input.installation_external_id ?? null,
      apiBaseUrl,
      accessTokenEnc: enc(input.access_token, "access_token"),
      webhookSecretEnc: enc(webhookSecret, "webhook_secret"),
      webhookSigningTokenEnc: enc(input.webhook_signing_token, "webhook_signing_token"),
      credentialsUpdatedAt: input.access_token || webhookSecret ? new Date() : null,
      localPath: input.local_path ?? null,
    };
    const [repo] = previous
      ? await tx
          .update(repositories)
          // Old credentials are replaced, never carried over: a reconnect starts with what was given now.
          .set({ ...values, status: "active", lastError: null, scannedCommitSha: null })
          .where(and(eq(repositories.id, previous.id), eq(repositories.status, "disconnected")))
          .returning()
      : await tx
          .insert(repositories)
          .values({ id, organizationId: actor.organizationId, provider: input.provider, repoExternalId: input.repo_external_id, ...values })
          .returning();
    if (!repo) throw new AppError("conflict", "This repository is already connected to a project");
    await enqueue(tx, { organizationId: actor.organizationId, projectId, aggregateType: "repository", aggregateId: repo!.id, eventType: "repo.scan_repository", payload: { repository_id: repo!.id }, idempotencyKey: `scan:${repo!.id}:${Date.now()}` });
    await audit(tx, actor, { action: "repository.connect", projectId, targetType: "repository", targetId: repo!.id, metadata: { provider: input.provider, full_name: input.full_name, api_base_url: apiBaseUrl, access_token: !!input.access_token, reconnected: !!previous } });
    // The webhook secret is returned exactly once, here.
    return { ...toPublicRepository(repo!), webhook: webhookSetup(input.provider, opts, webhookSecret) };
  });
}

export async function updateRepositoryCredentials(dbs: Databases, actor: Actor, projectId: string, repositoryId: string, input: z.infer<typeof updateRepoCredentialsSchema>, opts: RepositoryOptions) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "repository.manage");
    const repo = await tx.query.repositories.findFirst({ where: and(eq(repositories.id, repositoryId), eq(repositories.projectId, projectId)) });
    if (!repo) throw notFound("Repository");
    if (input.webhook_signing_token !== undefined && repo.provider !== "gitlab") throw new AppError("validation", "Signing tokens are only used for GitLab");
    const needsVault = !!input.access_token || !!input.webhook_signing_token || !!input.rotate_webhook_secret;
    const vault = needsVault ? requireVault(opts.vault) : opts.vault;
    const set: Partial<RepositoryRow> = { credentialsUpdatedAt: new Date() };
    let newSecret: string | null = null;
    if (input.access_token !== undefined) set.accessTokenEnc = input.access_token ? vault!.encrypt(input.access_token, repoAad(repo.id, "access_token")) : null;
    if (input.webhook_signing_token !== undefined) set.webhookSigningTokenEnc = input.webhook_signing_token ? vault!.encrypt(input.webhook_signing_token, repoAad(repo.id, "webhook_signing_token")) : null;
    if (input.rotate_webhook_secret) {
      newSecret = `dmwh_${randomToken(24)}`;
      set.webhookSecretEnc = vault!.encrypt(newSecret, repoAad(repo.id, "webhook_secret"));
    }
    const [u] = await tx.update(repositories).set(set).where(eq(repositories.id, repo.id)).returning();
    await audit(tx, actor, {
      action: "repository.credentials_update",
      projectId,
      targetType: "repository",
      targetId: repo.id,
      metadata: { access_token: input.access_token === undefined ? "unchanged" : input.access_token ? "replaced" : "removed", signing_token: input.webhook_signing_token === undefined ? "unchanged" : input.webhook_signing_token ? "replaced" : "removed", webhook_secret_rotated: !!input.rotate_webhook_secret },
    });
    return { repository: toPublicRepository(u!), webhook: newSecret ? webhookSetup(repo.provider, opts, newSecret) : null };
  });
}

export async function rescanRepository(dbs: Databases, actor: Actor, projectId: string, repositoryId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "repository.manage");
    const repo = await tx.query.repositories.findFirst({ where: and(eq(repositories.id, repositoryId), eq(repositories.projectId, projectId)) });
    if (!repo) throw notFound("Repository");
    await enqueue(tx, { organizationId: actor.organizationId, projectId, aggregateType: "repository", aggregateId: repo.id, eventType: "repo.scan_repository", payload: { repository_id: repo.id }, idempotencyKey: `scan:${repo.id}:${Date.now()}` });
    await audit(tx, actor, { action: "repository.rescan", projectId, targetType: "repository", targetId: repo.id });
  });
}

export async function disconnectRepository(dbs: Databases, actor: Actor, projectId: string, repositoryId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "repository.manage");
    const r = await tx.update(repositories).set({ status: "disconnected" }).where(and(eq(repositories.id, repositoryId), eq(repositories.projectId, projectId))).returning({ id: repositories.id });
    if (!r.length) throw notFound("Repository");
    await audit(tx, actor, { action: "repository.disconnect", projectId, targetType: "repository", targetId: repositoryId });
  });
}

// ── Audit & overview ─────────────────────────────────────────────────

export async function listAudit(dbs: Databases, actor: Actor, opts: { projectId?: string; before?: string; limit?: number }) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    if (opts.projectId) await requireProject(dbs, tx, actor, opts.projectId, "audit.read");
    else if (!orgPermissions(actor.orgRole).readAudit) throw forbidden("Organisation admin role required to read the audit log");
    return tx.query.auditLogs.findMany({
      where: and(opts.projectId ? eq(auditLogs.projectId, opts.projectId) : undefined, opts.before ? lt(auditLogs.createdAt, new Date(opts.before)) : undefined),
      orderBy: desc(auditLogs.createdAt),
      limit: Math.min(opts.limit ?? 100, 200),
    });
  });
}

export async function getWorkspaceOverview(dbs: Databases, actor: Actor) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    const access = await listAccessibleProjects(tx, actor);
    const ids = access.map((a) => a.project.id);
    const org = await tx.query.organizations.findFirst();
    const none = ids.length === 0;
    const [clientCount, members, agents, statusCounts, recentAgent, recentChanges, pending, irys] = await Promise.all([
      tx.select({ n: sql<number>`count(*)::int` }).from(clients),
      tx.select({ n: sql<number>`count(*)::int` }).from(organizationMembers).where(eq(organizationMembers.status, "active")),
      tx.select({ status: agentInstallations.status, n: sql<number>`count(*)::int` }).from(agentInstallations).groupBy(agentInstallations.status),
      none ? [] : tx.select({ status: knowledgeItems.status, n: sql<number>`count(*)::int` }).from(knowledgeItems).where(inArray(knowledgeItems.projectId, ids)).groupBy(knowledgeItems.status),
      none
        ? []
        : tx.query.auditLogs.findMany({ where: and(eq(auditLogs.actorType, "agent"), inArray(auditLogs.projectId, ids), gte(auditLogs.createdAt, new Date(Date.now() - 14 * 86_400_000))), orderBy: desc(auditLogs.createdAt), limit: 15 }),
      none ? [] : tx.query.changeEvents.findMany({ where: inArray(changeEvents.projectId, ids), orderBy: desc(changeEvents.occurredAt), limit: 8 }),
      none ? [] : tx.select({ n: sql<number>`count(*)::int` }).from(changeImpacts).where(and(inArray(changeImpacts.projectId, ids), inArray(changeImpacts.impactStatus, ["possible_impact", "needs_review"]))),
      none ? [] : tx.query.irysWorkspaces.findMany({ where: inArray(irysWorkspaces.projectId, ids) }),
    ]);
    const activeDevs = none
      ? 0
      : ((await tx.execute(sql`select count(distinct coalesce(on_behalf_of_user_id::text, actor_id))::int as n from audit_logs where created_at > now() - interval '7 days' and actor_type in ('user','agent') and project_id = any(${pgArray(ids, "uuid")})`)) as unknown as Array<{ n: number }>)[0]?.n ?? 0;
    const names = new Map(access.map((a) => [a.project.id, a.project.name]));
    return {
      organization: org,
      role: actor.orgRole,
      counts: { clients: clientCount[0]?.n ?? 0, projects: ids.length, members: members[0]?.n ?? 0, activeDevelopers7d: activeDevs, agents: Object.fromEntries(agents.map((a) => [a.status, a.n])), pendingReviews: pending[0]?.n ?? 0 },
      knowledgeByStatus: Object.fromEntries(statusCounts.map((s) => [s.status, s.n])),
      recentAgentActivity: recentAgent.map((a) => ({ ...a, projectName: a.projectId ? names.get(a.projectId) : null })),
      recentChanges: recentChanges.map((c) => ({ ...c, projectName: names.get(c.projectId) })),
      integrationHealth: irys.map((w) => ({ projectId: w.projectId, projectName: names.get(w.projectId), syncStatus: w.syncStatus, lastSyncedAt: w.lastSyncedAt, lastError: w.lastError })),
      projects: access.map((a) => ({ id: a.project.id, name: a.project.name, role: a.projectRole })),
    };
  });
}
