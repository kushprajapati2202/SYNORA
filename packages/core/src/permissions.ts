import { AGENT_SCOPES, type Permission, type OrgRole, type ProjectRole, PERMISSIONS } from "@devmemory/shared";

const PROJECT_ROLE_PERMISSIONS: Record<ProjectRole, readonly Permission[]> = {
  lead: [
    "project.read",
    "project.update",
    "knowledge.read",
    "knowledge.create",
    "knowledge.update",
    "knowledge.verify",
    "knowledge.delete",
    "repository.manage",
    "agent.manage",
    "member.manage",
    "audit.read",
  ],
  developer: ["project.read", "knowledge.read", "knowledge.create", "knowledge.update"],
  viewer: ["project.read", "knowledge.read"],
};

const WRITE_PERMISSIONS: readonly Permission[] = [
  "knowledge.create",
  "knowledge.update",
  "knowledge.verify",
  "knowledge.delete",
  "repository.manage",
];

export interface ProjectAccessFacts {
  orgRole: OrgRole | null; // null = not an active organisation member
  projectRole: ProjectRole | null; // null = no active project membership
  restricted: boolean;
  archived: boolean;
}

/**
 * Pure permission decision for a human user on a project (FR-04).
 * Deny by default. Restricted projects require explicit membership for
 * admins; only the organisation owner retains implicit access.
 */
export function userProjectPermissions(f: ProjectAccessFacts): Set<Permission> {
  const perms = new Set<Permission>();
  if (!f.orgRole) return perms;

  if (f.orgRole === "owner" || (f.orgRole === "admin" && !f.restricted)) {
    PERMISSIONS.forEach((p) => perms.add(p));
  } else if (f.projectRole) {
    PROJECT_ROLE_PERMISSIONS[f.projectRole].forEach((p) => perms.add(p));
  }
  if (f.orgRole === "admin" && f.restricted && f.projectRole) {
    PROJECT_ROLE_PERMISSIONS[f.projectRole].forEach((p) => perms.add(p));
  }
  if (f.archived) WRITE_PERMISSIONS.forEach((p) => perms.delete(p));
  return perms;
}

/**
 * An agent never exceeds its human owner: effective = user ∩ installation ∩ project scope ∩ AGENT_SCOPES.
 */
export function agentProjectPermissions(
  userPerms: Set<Permission>,
  installationScopes: readonly string[],
  projectScopes: readonly string[] | null,
): Set<Permission> {
  const out = new Set<Permission>();
  if (!projectScopes) return out;
  for (const s of AGENT_SCOPES) {
    if (userPerms.has(s) && installationScopes.includes(s) && projectScopes.includes(s)) out.add(s);
  }
  return out;
}

export function orgPermissions(orgRole: OrgRole | null) {
  return {
    manageOrg: orgRole === "owner" || orgRole === "admin",
    manageMembers: orgRole === "owner" || orgRole === "admin",
    readAudit: orgRole === "owner" || orgRole === "admin",
    transferOwnership: orgRole === "owner",
    createProjects: orgRole === "owner" || orgRole === "admin",
  };
}
