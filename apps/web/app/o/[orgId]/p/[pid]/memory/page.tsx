"use client";
import Link from "next/link";
import { use, useState } from "react";
import { KNOWLEDGE_STATUSES, KNOWLEDGE_TYPES, SOURCE_TYPES } from "@devmemory/shared";
import { api, timeAgo, useApi } from "@/lib/api";
import { useProject } from "@/components/shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Table, Td, TypeTag, AsyncForm } from "@/components/ui";

export default function Memory({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const project = useProject(orgId, pid);
  const [q, setQ] = useState({ q: "", type: "", status: "", source_type: "" });
  const [applied, setApplied] = useState(q);
  const qs = new URLSearchParams(Object.entries({ ...applied, limit: "50" }).filter(([, v]) => v)).toString();
  const { data, error, loading, reload } = useApi<any>(`/api/orgs/${orgId}/projects/${pid}/knowledge?${qs}`);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ type: "decision", title: "", summary: "", module: "", file_paths: "" });
  const [formError, setFormError] = useState<Error | null>(null);
  const canCreate = project.data?.permissions.includes("knowledge.create");

  return (
    <div className="space-y-4">
      <AsyncForm className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setApplied(q); }}>
        <div className="min-w-[16rem] flex-1"><input aria-label="Search" className={inputCls} placeholder="Search decisions, contracts, modules, files…" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value })} /></div>
        <select aria-label="Type" className={inputCls + " w-auto"} value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}><option value="">All types</option>{KNOWLEDGE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <select aria-label="Status" className={inputCls + " w-auto"} value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value })}><option value="">Live statuses</option>{KNOWLEDGE_STATUSES.map((t) => <option key={t}>{t}</option>)}</select>
        <select aria-label="Source" className={inputCls + " w-auto"} value={q.source_type} onChange={(e) => setQ({ ...q, source_type: e.target.value })}><option value="">All sources</option>{SOURCE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <Button type="submit">Search</Button>
        {canCreate && <Button variant="primary" onClick={() => setShowNew(!showNew)}>+ Record knowledge</Button>}
      </AsyncForm>

      {showNew && (
        <Card title="Record knowledge manually">
          <AsyncForm
            className="grid gap-3 md:grid-cols-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setFormError(null);
              try {
                const r = await api<any>(`/api/orgs/${orgId}/projects/${pid}/knowledge`, { body: { type: form.type, title: form.title, summary: form.summary, module: form.module || undefined, file_paths: form.file_paths.split(",").map((s) => s.trim()).filter(Boolean) } });
                location.href = `/o/${orgId}/p/${pid}/memory/${r.item.id}`;
              } catch (err) {
                setFormError(err as Error);
              }
            }}
          >
            <Field label="Type"><select className={inputCls} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{KNOWLEDGE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            <div className="md:col-span-3"><Field label="Title"><input className={inputCls} required minLength={3} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field></div>
            <div className="md:col-span-4"><Field label="Summary"><textarea className={inputCls} rows={3} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></Field></div>
            <Field label="Module"><input className={inputCls} value={form.module} onChange={(e) => setForm({ ...form, module: e.target.value })} /></Field>
            <div className="md:col-span-2"><Field label="File paths" hint="Comma-separated, repository-relative. Used for change-impact detection."><input className={inputCls} value={form.file_paths} onChange={(e) => setForm({ ...form, file_paths: e.target.value })} /></Field></div>
            <div className="flex items-end justify-end"><Button type="submit" variant="primary">Save as reported</Button></div>
            <div className="md:col-span-4"><ErrorBox error={formError} /></div>
          </AsyncForm>
        </Card>
      )}

      <ErrorBox error={error} onRetry={reload} />
      <Card title={data ? `${data.total} record(s)` : "Knowledge"}>
        {loading && !data ? <Loading /> : !data?.results.length ? <Empty title="No knowledge matches">Try a broader search or include stale/archived statuses.</Empty> : (
          <Table head={["Record", "Status", "Source", "Module / files", "Conf.", "Updated"]}>
            {data.results.map((k: any) => (
              <tr key={k.id} className="hover:bg-ink-850">
                <Td>
                  <Link href={`/o/${orgId}/p/${pid}/memory/${k.id}`} className="group block">
                    <div className="flex items-center gap-2"><TypeTag type={k.type} /><span className="font-medium text-white group-hover:text-brand-cyan">{k.title}</span>{k.pinned && <span title="pinned">📌</span>}</div>
                    <div className="mt-0.5 line-clamp-1 max-w-xl text-ink-400">{k.summary}</div>
                  </Link>
                </Td>
                <Td><Badge status={k.status} /></Td>
                <Td className="whitespace-nowrap text-ink-300">{k.sourceType.replace(/_/g, " ")}</Td>
                <Td className="max-w-[14rem]"><div>{k.module ?? ""}</div><div className="truncate font-mono text-[11px] text-ink-400">{k.filePaths.join(", ")}</div></Td>
                <Td mono>{k.confidence.toFixed(2)}</Td>
                <Td className="whitespace-nowrap text-ink-400">{timeAgo(k.updatedAt)} · v{k.version}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
