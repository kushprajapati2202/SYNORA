"use client";
import Link from "next/link";
import { use } from "react";
import { shortSha, useApi } from "@/lib/api";
import { ImpactActions } from "@/components/impact-actions";
import { AiTag, Badge, Card, Empty, ErrorBox, ImpactReason, Loading, Table, Td, TypeTag } from "@/components/ui";

function AiReview({ review, findings }: { review: any; findings: number }) {
  if (!review) {
    return <p className="text-ink-400">No AI review for this change. It is off for this workspace, or still running.</p>;
  }
  if (review.skipped) {
    return <p className="text-ink-400"><span className="font-mono text-[12px] text-ink-300">{review.provider}</span> did not review this change: {review.skipped}.</p>;
  }
  const stat = (label: string, value: string | number) => (
    <div><div className="text-[11px] uppercase tracking-wider text-ink-400">{label}</div><div className="font-mono text-white">{value}</div></div>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {stat("Records read", review.records_reviewed)}
        {stat("Found", findings ? `${findings} to review` : "nothing new")}
        {stat("Agreed with git", review.confirmations ?? 0)}
        {stat("Time", `${((review.ms ?? 0) / 1000).toFixed(1)} s${review.cost_usd != null ? ` · $${review.cost_usd}` : ""}`)}
      </div>
      <p className="text-[11px] text-ink-400">
        {review.provider} read the diff and the records it could affect, looking for what rules cannot see: changed logic, units, methods or behaviour.{" "}
        {review.mode === "assertive" ? "Confident verdicts may mark code records stale; a reviewer can restore them." : "It can only ask for a human review. It never marks a record stale or clears a git-based flag."}
      </p>
    </div>
  );
}

export default function ChangeDetail({ params }: { params: Promise<{ orgId: string; pid: string; eid: string }> }) {
  const { orgId, pid, eid } = use(params);
  const { data, error, reload } = useApi<any>(`/api/orgs/${orgId}/projects/${pid}/changes/${eid}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const e = data.event;
  const a = e.analysis ?? {};
  const aiFindings = data.impacts.filter(({ impact }: any) => impact.kind === "semantic").length;
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-white"><span className="mr-2 font-mono text-ink-400">{e.eventType === "pull_request" ? `PR #${e.prNumber}` : shortSha(e.commitSha)}</span>{e.title}</h2>
          {e.url && <a className="text-brand-cyan" href={e.url} target="_blank" rel="noreferrer noopener">View on GitHub ↗</a>}
        </div>
        <div className="mt-1 text-ink-400">{e.author} · branch {e.branch} · {new Date(e.occurredAt).toLocaleString()} · analysis via {a.provider ?? "—"}{a.authoritative === false ? " · non-default branch (no automatic stale flags)" : ""}</div>
        {e.error && <div className="mt-2 text-amber-300">Provider note: {e.error}</div>}
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div><div className="text-[11px] uppercase tracking-wider text-ink-400">Removed / renamed identifiers</div><div className="font-mono text-rose-300">{[...(a.removed_identifiers ?? []), ...(a.removed_routes ?? [])].join(", ") || "—"}</div></div>
          <div><div className="text-[11px] uppercase tracking-wider text-ink-400">Added identifiers</div><div className="font-mono text-lime-300">{[...(a.added_identifiers ?? []), ...(a.added_routes ?? [])].join(", ") || "—"}</div></div>
        </div>
      </Card>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Related knowledge & impact" className="xl:col-span-2">
          {!data.impacts.length ? <Empty title="No knowledge records linked to this change" /> : (
            <Table head={["Knowledge", "Impact", "Reason", "Conf.", ""]}>
              {data.impacts.map(({ impact, knowledge }: any) => (
                <tr key={impact.id}>
                  <Td><Link className="hover:text-brand-cyan" href={`/o/${orgId}/p/${pid}/memory/${knowledge.id}`}><TypeTag type={knowledge.type} /> {knowledge.title}</Link><div className="mt-0.5"><Badge status={knowledge.status} /></div></Td>
                  <Td><Badge status={impact.impactStatus} /><div className="mt-0.5 text-[11px] text-ink-400">{impact.kind === "semantic" ? "AI finding" : impact.kind}</div></Td>
                  <Td className="max-w-sm text-ink-300"><ImpactReason impact={impact} /></Td>
                  <Td mono>{impact.confidence.toFixed(2)}</Td>
                  <Td><ImpactActions orgId={orgId} pid={pid} impact={impact} onDone={reload} /></Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <div className="space-y-4">
          <Card title={<span className="flex items-center gap-2">AI review <AiTag /></span>} className="border-brand-violet/30">
            <AiReview review={a.semantic_review} findings={aiFindings} />
          </Card>
          <Card title="Likely affected code (suggestions)">
            {!a.suggested_files?.length ? <span className="text-ink-400">None detected.</span> : <ul className="space-y-1">{a.suggested_files.map((f: any) => <li key={f.path}><span className="font-mono text-[12px] text-white">{f.path}</span><div className="text-[11px] text-ink-400">{f.reason}</div></li>)}</ul>}
            {!!a.suggested_tests?.length && <><div className="mt-3 text-[11px] uppercase tracking-wider text-ink-400">Related tests</div><ul>{a.suggested_tests.map((t: string) => <li key={t} className="font-mono text-[12px]">{t}</li>)}</ul></>}
            <p className="mt-3 text-[11px] text-ink-400">Suggestions are deterministic (diff + identifier search) and never modify code.</p>
          </Card>
          <Card title={`Changed files (${(e.changedFiles ?? []).length})`}>
            <ul className="scroll-thin max-h-80 space-y-0.5 overflow-y-auto">
              {(e.changedFiles ?? []).map((f: any) => (
                <li key={f.path} className="flex justify-between gap-2 font-mono text-[12px]">
                  <span className="truncate" title={f.path}>{f.status === "removed" ? <s>{f.path}</s> : f.path}</span>
                  <span className="whitespace-nowrap text-ink-400">{f.category} <span className="text-lime-400">+{f.additions}</span> <span className="text-rose-400">−{f.deletions}</span></span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
