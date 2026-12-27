"use client";
import { use, useState } from "react";
import { api, useApi } from "@/lib/api";
import { useProject } from "@/components/shell";
import { Button, Card, ErrorBox, Field, inputCls, Loading, Table, Td, AsyncForm } from "@/components/ui";

export default function ProjectSettings({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const { data, reload } = useProject(orgId, pid);
  const members = useApi<any>(`/api/orgs/${orgId}/members`);
  const [add, setAdd] = useState({ user_id: "", role: "developer" });
  const [edit, setEdit] = useState<{ description?: string; framework?: string } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  if (!data) return <Loading />;
  const can = (p: string) => data.permissions.includes(p);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setError(e as Error);
    }
  };
  const base = `/api/orgs/${orgId}/projects/${pid}`;
  const candidates = (members.data?.members ?? []).filter((m: any) => m.status === "active" && !data.members.some((pm: any) => pm.userId === m.userId));
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="Project members">
        <Table head={["Member", "Role", ""]}>
          {data.members.map((m: any) => (
            <tr key={m.userId}>
              <Td><div className="text-white">{m.displayName}</div><div className="text-ink-400">{m.email}</div></Td>
              <Td>
                {can("member.manage") ? (
                  <select className={inputCls + " w-auto"} value={m.role} onChange={(e) => run(() => api(`${base}/members`, { method: "PUT", body: { user_id: m.userId, role: e.target.value } }))}>
                    <option>lead</option><option>developer</option><option>viewer</option>
                  </select>
                ) : m.role}
              </Td>
              <Td>{can("member.manage") && <div className="flex justify-end"><Button small variant="ghost" onClick={() => run(() => api(`${base}/members/${m.userId}`, { method: "DELETE" }))}>Remove</Button></div>}</Td>
            </tr>
          ))}
        </Table>
        {can("member.manage") && (
          <AsyncForm className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); return run(() => api(`${base}/members`, { method: "PUT", body: add })); }}>
            <select className={inputCls} required value={add.user_id} onChange={(e) => setAdd({ ...add, user_id: e.target.value })}>
              <option value="">Add organisation member…</option>
              {candidates.map((m: any) => <option key={m.userId} value={m.userId}>{m.displayName} ({m.email})</option>)}
            </select>
            <select className={inputCls + " w-auto"} value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}><option>developer</option><option>lead</option><option>viewer</option></select>
            <Button type="submit">Add</Button>
          </AsyncForm>
        )}
      </Card>
      <div className="space-y-4">
        {can("project.update") && (
          <Card title="Details">
            <div className="space-y-3">
              <Field label="Description"><textarea className={inputCls} rows={2} defaultValue={data.project.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
              <Field label="Framework / stack"><input className={inputCls} defaultValue={data.project.framework ?? ""} onChange={(e) => setEdit({ ...edit, framework: e.target.value })} /></Field>
              <Button disabled={!edit} onClick={() => run(() => api(base, { method: "PATCH", body: edit }))}>Save</Button>
            </div>
          </Card>
        )}
        {can("project.update") && (
          <Card title="Lifecycle">
            <p className="mb-3 text-ink-300">{data.project.status === "archived" ? "This project is archived and read-only for people and agents." : "Archiving makes the project read-only. Knowledge, history and audit records are preserved."}</p>
            <Button variant={data.project.status === "archived" ? "primary" : "danger"} onClick={() => run(() => api(base, { method: "PATCH", body: { status: data.project.status === "archived" ? "active" : "archived" } }))}>
              {data.project.status === "archived" ? "Reactivate project" : "Archive project"}
            </Button>
          </Card>
        )}
        <ErrorBox error={error} />
      </div>
    </div>
  );
}
