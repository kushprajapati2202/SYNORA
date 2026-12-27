"use client";
import Link from "next/link";
import { use, useState } from "react";
import { api, useApi } from "@/lib/api";
import { useOrg } from "@/components/shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, inputCls, Loading, PageHeader, AsyncForm } from "@/components/ui";

export default function Projects({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  const { org } = useOrg();
  const projects = useApi<any[]>(`/api/orgs/${orgId}/projects`);
  const clients = useApi<any[]>(`/api/orgs/${orgId}/clients`);
  const canManage = org.role !== "member";
  const [clientName, setClientName] = useState("");
  const [form, setForm] = useState({ name: "", client_id: "", description: "", framework: "", restricted: false });
  const [error, setError] = useState<Error | null>(null);

  return (
    <>
      <PageHeader title="Clients & projects" subtitle="Each project has its own members, repositories, agent scopes, knowledge and Irys workspace." />
      {canManage && (
        <div className="mb-5 grid gap-4 lg:grid-cols-3">
          <Card title="New client">
            <AsyncForm className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); try { await api(`/api/orgs/${orgId}/clients`, { body: { name: clientName } }); setClientName(""); clients.reload(); } catch (err) { setError(err as Error); } }}>
              <input className={inputCls} required placeholder="Client name" value={clientName} onChange={(e) => setClientName(e.target.value)} />
              <Button type="submit">Add</Button>
            </AsyncForm>
          </Card>
          <Card title="New project" className="lg:col-span-2">
            <AsyncForm
              className="grid gap-3 md:grid-cols-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                try {
                  const p = await api<any>(`/api/orgs/${orgId}/projects`, { body: { ...form, client_id: form.client_id || undefined, framework: form.framework || undefined } });
                  location.href = `/o/${orgId}/p/${p.id}/repositories`;
                } catch (err) {
                  setError(err as Error);
                }
              }}
            >
              <Field label="Name"><input className={inputCls} required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Client">
                <select className={inputCls} value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })}>
                  <option value="">Internal (no client)</option>
                  {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Description"><input className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
              <Field label="Framework / stack"><input className={inputCls} placeholder="e.g. Express + React" value={form.framework} onChange={(e) => setForm({ ...form, framework: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-ink-300"><input type="checkbox" checked={form.restricted} onChange={(e) => setForm({ ...form, restricted: e.target.checked })} /> Restricted — admins need explicit membership</label>
              <div className="flex justify-end"><Button type="submit" variant="primary">Create project</Button></div>
            </AsyncForm>
          </Card>
        </div>
      )}
      <ErrorBox error={error ?? projects.error} />
      {projects.loading && !projects.data ? (
        <Loading />
      ) : !projects.data?.length ? (
        <Empty title="No projects you can access">{canManage ? "Create your first project above." : "Ask an organisation admin to add you to a project."}</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {projects.data.map((p) => {
            const k = p.knowledge ?? {};
            return (
              <Link key={p.id} href={`/o/${orgId}/p/${p.id}`} className="group rounded-xl border border-ink-700/70 bg-ink-900/80 p-4 transition hover:border-brand-cyan/50">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-ink-400">{p.clientName ?? "Internal"}</div>
                    <div className="text-[15px] font-semibold text-white group-hover:text-brand-cyan">{p.name}</div>
                  </div>
                  <div className="flex gap-1">
                    {p.restricted && <Badge>restricted</Badge>}
                    {p.status === "archived" && <Badge status="archived" />}
                  </div>
                </div>
                <p className="mt-1 line-clamp-2 min-h-[2.5em] text-ink-400">{p.description || p.framework || "—"}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge status="verified">{k.verified ?? 0} verified</Badge>
                  <Badge status="reported">{k.reported ?? 0} reported</Badge>
                  {!!k.stale && <Badge status="stale">{k.stale} stale</Badge>}
                  {!!k.disputed && <Badge status="disputed">{k.disputed} disputed</Badge>}
                </div>
                <div className="mt-3 text-[11px] text-ink-400">{p.repositories} repo(s) · your role: {p.role ?? org.role}</div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
