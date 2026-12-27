"use client";
import { use, useState } from "react";
import { api, timeAgo, useApi } from "@/lib/api";
import { useOrg } from "@/components/shell";
import { Badge, Button, Card, ErrorBox, Field, inputCls, Loading, PageHeader, Table, Td, AsyncForm } from "@/components/ui";

export default function Members({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  const { org, me } = useOrg();
  const data = useApi<any>(`/api/orgs/${orgId}/members`);
  const projects = useApi<any[]>(`/api/orgs/${orgId}/projects`);
  const isAdmin = org.role !== "member";
  const [invite, setInvite] = useState({ email: "", org_role: "member", project_id: "", project_role: "developer" });
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const update = async (userId: string, body: object) => {
    try {
      await api(`/api/orgs/${orgId}/members/${userId}`, { method: "PATCH", body });
      data.reload();
    } catch (e) {
      setError(e as Error);
    }
  };

  return (
    <>
      <PageHeader title="Team & permissions" subtitle="Organisation roles: owner, admin, member. Project roles: lead, developer, viewer." />
      {isAdmin && (
        <Card title="Invite a developer" className="mb-5">
          <AsyncForm
            className="grid gap-3 md:grid-cols-5"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              try {
                const r = await api<any>(`/api/orgs/${orgId}/invitations`, { body: { email: invite.email, org_role: invite.org_role, project_grants: invite.project_id ? [{ project_id: invite.project_id, role: invite.project_role }] : [] } });
                setLink(r.accept_url);
                setInvite({ ...invite, email: "" });
                data.reload();
              } catch (err) {
                setError(err as Error);
              }
            }}
          >
            <Field label="Email"><input className={inputCls} type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} /></Field>
            <Field label="Organisation role">
              <select className={inputCls} value={invite.org_role} onChange={(e) => setInvite({ ...invite, org_role: e.target.value })}>
                <option value="member">member</option>
                {org.role === "owner" && <option value="admin">admin</option>}
              </select>
            </Field>
            <Field label="Grant project">
              <select className={inputCls} value={invite.project_id} onChange={(e) => setInvite({ ...invite, project_id: e.target.value })}>
                <option value="">— none —</option>
                {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Project role">
              <select className={inputCls} value={invite.project_role} onChange={(e) => setInvite({ ...invite, project_role: e.target.value })} disabled={!invite.project_id}>
                <option>developer</option><option>lead</option><option>viewer</option>
              </select>
            </Field>
            <div className="flex items-end"><Button type="submit" variant="primary">Create invitation</Button></div>
          </AsyncForm>
          {link && (
            <div className="mt-3 rounded-lg border border-brand-cyan/30 bg-ink-950 p-3">
              <div className="mb-1 text-[11.5px] text-ink-400">Send this single-use link to the invitee (expires in 7 days). Email delivery is not configured in this MVP.</div>
              <code className="break-all font-mono text-[12px] text-lime-300">{link}</code>
            </div>
          )}
        </Card>
      )}
      <ErrorBox error={error ?? data.error} />
      {!data.data ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <Card title={`Members (${data.data.members.length})`}>
            <Table head={["Member", "Org role", "Projects", "Status", ""]}>
              {data.data.members.map((m: any) => (
                <tr key={m.userId}>
                  <Td><div className="font-medium text-white">{m.displayName}</div><div className="text-ink-400">{m.email}</div></Td>
                  <Td><Badge>{m.role}</Badge></Td>
                  <Td>{m.projects.map((p: any) => <span key={p.projectId} className="mr-2 inline-block">{p.projectName} <span className="text-ink-400">({p.role})</span></span>)}</Td>
                  <Td><Badge status={m.status === "active" ? "active" : "disabled"}>{m.status}</Badge></Td>
                  <Td>
                    {isAdmin && m.role !== "owner" && m.userId !== me.user.id && (
                      <div className="flex justify-end gap-1">
                        {org.role === "owner" && <Button small variant="ghost" onClick={() => update(m.userId, { role: m.role === "admin" ? "member" : "admin" })}>{m.role === "admin" ? "Make member" : "Make admin"}</Button>}
                        <Button small variant={m.status === "active" ? "danger" : "default"} onClick={() => update(m.userId, { status: m.status === "active" ? "deactivated" : "active" })}>{m.status === "active" ? "Deactivate" : "Reactivate"}</Button>
                      </div>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
          {isAdmin && !!data.data.invitations.length && (
            <Card title="Pending invitations">
              <Table head={["Email", "Role", "Expires", ""]}>
                {data.data.invitations.map((i: any) => (
                  <tr key={i.id}>
                    <Td>{i.email}</Td>
                    <Td>{i.orgRole}</Td>
                    <Td>{new Date(i.expiresAt).toLocaleDateString()}</Td>
                    <Td><div className="flex justify-end"><Button small variant="ghost" onClick={async () => { await api(`/api/orgs/${orgId}/invitations/${i.id}`, { method: "DELETE" }); data.reload(); }}>Revoke</Button></div></Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
      )}
      <p className="mt-3 text-[11px] text-ink-400">Deactivating a member immediately blocks their sessions' organisation access and every agent token they own. Last refreshed {timeAgo(new Date().toISOString())}.</p>
    </>
  );
}
