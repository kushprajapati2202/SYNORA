"use client";
import Link from "next/link";
import { use, useState } from "react";
import { api } from "@/lib/api";
import { AiTag, Badge, Button, Card, Empty, ErrorBox, Field, inputCls, TypeTag, AsyncForm } from "@/components/ui";

const FILTER_NOTE: Record<string, string> = {
  skipped: "Too few matched facts to be worth filtering; everything retrieval found is shown.",
  failed: "The model call failed, so nothing was removed.",
  timeout: "The model did not answer in time, so nothing was removed.",
};

function AiFilter({ f, orgId, pid }: { f: any; orgId: string; pid: string }) {
  return (
    <Card title={<span className="flex items-center gap-2">AI relevance filter <AiTag model={f.model} /></span>} className="border-brand-violet/30 xl:col-span-2">
      {f.status !== "applied" ? <p className="text-ink-400">{FILTER_NOTE[f.status] ?? f.status}</p> : !f.removed.length ? (
        <p className="text-ink-300">{f.model} read every matched fact against the task and kept all of them ({(f.ms / 1000).toFixed(1)} s).</p>
      ) : (
        <>
          <p className="mb-2 text-ink-300">Retrieval matched these by words or files, but {f.model} rated them unrelated to this task, so the agent does not receive them ({(f.ms / 1000).toFixed(1)} s):</p>
          <ul className="space-y-1">
            {f.removed.map((r: any) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <TypeTag type={r.type} />
                <Link className="text-ink-300 line-through decoration-ink-600 hover:text-brand-cyan" href={`/o/${orgId}/p/${pid}/memory/${r.id}`}>{r.title}</Link>
                <span className="font-mono text-[11px] text-ink-400">{r.section.replace("_", " ")} · relevance {r.relevance.toFixed(2)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-2 text-[11px] text-ink-400">The filter can only remove facts. It never adds or edits them, and never removes the overview, project-wide decisions or urgent open work.</p>
    </Card>
  );
}

const SECTIONS = ["overview", "architecture", "decisions", "contracts", "modules", "open_tasks", "known_issues"] as const;

export default function ContextPreview({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const [task, setTask] = useState("");
  const [files, setFiles] = useState("");
  const [pkg, setPkg] = useState<any>(null);
  const [error, setError] = useState<Error | null>(null);
  const [raw, setRaw] = useState(false);
  return (
    <div className="space-y-4">
      <Card title="Preview what an agent receives from get_project_context">
        <AsyncForm
          className="grid gap-3 md:grid-cols-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              setPkg(await api(`/api/orgs/${orgId}/projects/${pid}/context`, { body: { task_description: task, file_paths: files.split(",").map((s) => s.trim()).filter(Boolean) } }));
            } catch (err) {
              setError(err as Error);
            }
          }}
        >
          <div className="md:col-span-2"><Field label="Task description"><input className={inputCls} required minLength={3} placeholder="Build the checkout UI that calls the payment API" value={task} onChange={(e) => setTask(e.target.value)} /></Field></div>
          <Field label="File paths (optional)"><input className={inputCls} placeholder="web/components/Checkout.jsx" value={files} onChange={(e) => setFiles(e.target.value)} /></Field>
          <div className="flex items-end"><Button type="submit" variant="primary">Retrieve context</Button></div>
        </AsyncForm>
      </Card>
      <ErrorBox error={error} />
      {pkg && (
        <>
          <div className="flex items-center justify-between">
            <p className="text-ink-400">{JSON.stringify(pkg).length.toLocaleString()} characters{pkg.truncated ? " · truncated to budget" : ""}</p>
            <Button small variant="ghost" onClick={() => setRaw(!raw)}>{raw ? "Structured view" : "Raw JSON"}</Button>
          </div>
          {raw ? <pre className="scroll-thin max-h-[70vh] overflow-auto rounded-xl bg-ink-950 p-4 font-mono text-[12px]">{JSON.stringify(pkg, null, 2)}</pre> : (
            <div className="grid gap-4 xl:grid-cols-2">
              {pkg.ai_filter && <AiFilter f={pkg.ai_filter} orgId={orgId} pid={pid} />}
              {!!pkg.warnings.length && (
                <Card title="Warnings" className="border-amber-400/30 xl:col-span-2">
                  <ul className="space-y-1">{pkg.warnings.map((w: any, i: number) => <li key={i} className="flex gap-2"><Badge status={w.status} /><span className="text-amber-100">{w.message}</span></li>)}</ul>
                </Card>
              )}
              {SECTIONS.map((s) => (
                <Card key={s} title={s.replace("_", " ")}>
                  {!pkg[s].length ? <span className="text-ink-400">—</span> : (
                    <ul className="space-y-2">
                      {pkg[s].map((f: any) => (
                        <li key={f.id}>
                          <div className="flex flex-wrap items-center gap-2"><TypeTag type={f.type} /><Link className="text-white hover:text-brand-cyan" href={`/o/${orgId}/p/${pid}/memory/${f.id}`}>{f.title}</Link><Badge status={f.status} /><span className="font-mono text-[11px] text-ink-400">score {f.score}</span></div>
                          {f.summary && <div className="text-ink-400">{f.summary}</div>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              ))}
              <Card title="Recent changes">
                {!pkg.recent_changes.length ? <Empty title="None" /> : <ul>{pkg.recent_changes.map((c: any) => <li key={c.id}><span className="font-mono text-[12px] text-ink-400">{c.commit_sha?.slice(0, 7) ?? `#${c.pr_number}`}</span> {c.title}</li>)}</ul>}
              </Card>
            </div>
          )}
          <p className="text-[11px] text-ink-400">{pkg.notice}</p>
        </>
      )}
    </div>
  );
}
