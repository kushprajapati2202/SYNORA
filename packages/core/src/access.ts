import { and, eq, inArray } from "drizzle-orm";
import { agentProjectScopes, projectMembers, projects, type Databases, type Tx } from "@devmemory/db";
import type { Permission, ProjectRole } from "@devmemory/shared";
import type { Actor } from "./actor.js";
import { audit } from "./audit.js";
import { AppError } from "./errors.js";
import { agentProjectPermissions, userProjectPermissions } from "./permissions.js";

export type ProjectRow = typeof projects.$inferSelect;

export interface ProjectAccess {
  project: ProjectRow;
  permissions: Set<Permission>;
  projectRole: ProjectRole | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Compute permissions on a project the tenant transaction can already see (RLS-scoped). */
export async function projectPermissionsFor(tx: Tx, actor: Actor, project: ProjectRow): Promise<ProjectAccess> {
  const membership = await tx.query.projectMembers.findFirst({
    where: and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, actor.userId), eq(projectMembers.status, "active")),
  });
  const projectRole = (membership?.role as ProjectRole | undefined) ?? null;
  let perms = userProjectPermissions({
    orgRole: actor.orgRole,
    projectRole,
    restricted: project.restricted,
    archived: project.status === "archived",
  });
  if (actor.kind === "agent") {
    const scope = await tx.query.agentProjectScopes.findFirst({
      where: and(eq(agentProjectScopes.installationId, actor.installationId!), eq(agentProjectScopes.projectId, project.id)),
    });
    perms = agentProjectPermissions(perms, actor.installationScopes ?? [], scope?.scopes ?? null);
  }
  return { project, permissions: perms, projectRole };
}

/**
 * Permission gate for every project read/write (PRD §9.3). Runs inside a
 * tenant transaction, so projects from other organisations are invisible and
 * yield the same "not found" as non-existent ones. Denials are audited on the
 * system connection so they survive the rolled-back transaction.
 */
export async function requireProject(dbs: Databases, tx: Tx, actor: Actor, projectId: string, permission: Permission): Promise<ProjectAccess> {
  const deny = async (reason: string, err: AppError) => {
    await audit(dbs.system, actor, { action: `permission.${permission}`, outcome: "denied", projectId: UUID.test(projectId) ? projectId : null, targetType: "project", targetId: projectId.slice(0, 64), metadata: { reason } });
    throw err;
  };
  if (!UUID.test(projectId)) return deny("invalid project id", new AppError("not_found", "Project not found"));
  const project = await tx.query.projects.findFirst({ where: eq(projects.id, projectId) });
  if (!project) return deny("project not visible to tenant", new AppError("not_found", "Project not found"));
  const access = await projectPermissionsFor(tx, actor, project);
  if (!access.permissions.has("project.read")) return deny("no project access", new AppError("not_found", "Project not found"));
  if (!access.permissions.has(permission)) {
    return deny(
      project.status === "archived" ? "project archived" : "missing permission",
      new AppError("forbidden", project.status === "archived" ? "Project is archived and read-only" : `Missing permission: ${permission}`),
    );
  }
  return access;
}

/** Projects the actor can read, with effective permissions. */
export async function listAccessibleProjects(tx: Tx, actor: Actor, opts?: { includeArchived?: boolean }): Promise<ProjectAccess[]> {
  let rows = await tx.query.projects.findMany({ orderBy: (p, { asc }) => asc(p.name) });
  if (!opts?.includeArchived) rows = rows.filter((p) => p.status !== "archived");
  if (actor.kind === "agent") {
    const scoped = await tx.query.agentProjectScopes.findMany({ where: eq(agentProjectScopes.installationId, actor.installationId!) });
    const ids = new Set(scoped.map((s) => s.projectId));
    rows = rows.filter((p) => ids.has(p.id));
  }
  const out: ProjectAccess[] = [];
  for (const p of rows) {
    const a = await projectPermissionsFor(tx, actor, p);
    if (a.permissions.has("project.read")) out.push(a);
  }
  return out;
}

export async function projectIdsWithMembers(tx: Tx, projectIds: string[]) {
  if (!projectIds.length) return [];
  return tx.query.projectMembers.findMany({ where: inArray(projectMembers.projectId, projectIds) });
}
