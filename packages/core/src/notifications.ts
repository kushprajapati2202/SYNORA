import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { notifications, organizationMembers, projectMembers, projects, withTenant, type Databases, type Tx } from "@devmemory/db";
import type { Actor } from "./actor.js";

/**
 * Fan out an in-app notification to everyone who can read the project:
 * project members plus organisation owners/admins (admins only for
 * non-restricted projects).
 */
export async function notifyProject(tx: Tx, organizationId: string, projectId: string, n: { kind: string; title: string; body?: string; link?: string }) {
  const project = await tx.query.projects.findFirst({ where: eq(projects.id, projectId) });
  if (!project) return;
  const members = await tx.query.projectMembers.findMany({ where: and(eq(projectMembers.projectId, projectId), eq(projectMembers.status, "active")) });
  const admins = await tx.query.organizationMembers.findMany({
    where: and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.status, "active"), project.restricted ? eq(organizationMembers.role, "owner") : inArray(organizationMembers.role, ["owner", "admin"])),
  });
  const userIds = [...new Set([...members.map((m) => m.userId), ...admins.map((a) => a.userId)])];
  if (!userIds.length) return;
  await tx.insert(notifications).values(userIds.map((userId) => ({ organizationId, projectId, userId, kind: n.kind, title: n.title.slice(0, 200), body: (n.body ?? "").slice(0, 500), link: n.link ?? null })));
}

export async function notifyOrgAdmins(tx: Tx, organizationId: string, n: { kind: string; title: string; body?: string; link?: string; projectId?: string }) {
  const admins = await tx.query.organizationMembers.findMany({ where: and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.status, "active"), inArray(organizationMembers.role, ["owner", "admin"])) });
  if (!admins.length) return;
  await tx.insert(notifications).values(admins.map((a) => ({ organizationId, projectId: n.projectId ?? null, userId: a.userId, kind: n.kind, title: n.title.slice(0, 200), body: (n.body ?? "").slice(0, 500), link: n.link ?? null })));
}

export async function listNotifications(dbs: Databases, actor: Actor, opts: { unreadOnly?: boolean } = {}) {
  return withTenant(dbs.app, actor.organizationId, (tx) =>
    tx.query.notifications.findMany({
      where: and(or(eq(notifications.userId, actor.userId), isNull(notifications.userId)), opts.unreadOnly ? isNull(notifications.readAt) : undefined),
      orderBy: desc(notifications.createdAt),
      limit: 100,
    }),
  );
}

export async function markNotificationsRead(dbs: Databases, actor: Actor, ids: string[] | "all") {
  return withTenant(dbs.app, actor.organizationId, (tx) =>
    tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, actor.userId), isNull(notifications.readAt), ids === "all" ? undefined : inArray(notifications.id, ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i))))),
  );
}
