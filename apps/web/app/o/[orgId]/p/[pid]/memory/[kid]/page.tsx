"use client";
import Link from "next/link";
import { use, useState } from "react";
import { api, shortSha, timeAgo, useApi } from "@/lib/api";
import { Badge, Button, Card, Empty, ErrorBox, inputCls, Loading, TypeTag, ImpactReason } from "@/components/ui";

const ACTIONS: Array<{ to: string; label: string; perm: string; variant?: "primary" | "danger" }> = [
  { to: "verified", label: "Verify", perm: "knowledge.verify", variant: "primary" },
  { to: "disputed", label: "Dispute", perm: "knowledge.update" },
  { to: "stale", label: "Mark stale", perm: "knowledge.update" },
  { to: "archived", label: "Archive", perm: "knowledge.verify", variant: "danger" },
];

export default function KnowledgeDetail({ params }: { params: Promise<{ orgId: string; pid: string; kid: string }> }) {
  const { orgId, pid, kid } = use(params);
  const url = `/api/orgs/${orgId}/projects/${pid}/knowledge/${kid}`;
  const { data, error, loading, reload } = useApi<any>(url);
  const [reason, setReason] = useState("");
  const [supersededBy, setSupersededBy] = useState("");
  const [actionError, setActionError] = useState<Error | null>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const k = data.item;
  const can = (p: string) => data.permissions.includes(p);
  const base = `/o/${orgId}/p/${pid}`;

  const transition = async (status: string) => {
    setActionError(null);
    try {
      await api(`${url}/transition`, { body: { status, reason: reason || `${status} from dashboard`, superseded_by_id: status === "superseded" ? supersededBy : undefined } });
      setReason("");
      reload();
    } catch (e) {
      setActionError(e as Error);
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Card>
          <div className="flex flex-wrap items-center gap-2"><TypeTag type={k.type} /><Badge status={k.status} /><span className="text-ink-400">v{k.version} · confidence {k.confidence.toFixed(2)} · {k.sourceType.replace(/_/g, " ")}</span></div>
          <h2 className="mt-2 text-lg font-semibold text-white">{k.title}</h2>
          {k.summary && <p className="mt-1 whitespace-pre-wrap text-ink-200">{k.summary}</p>}
          {k.staleReason && k.status === "stale" && <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-amber-200">⚠ {k.staleReason}</div>}
          {Object.keys(k.content ?? {}).length > 0 && <pre className="scroll-thin mt-3 max-h-80 overflow-auto rounded-lg bg-ink-950 p-3 font-mono text-[12px] text-ink-100">{JSON.stringify(k.content, null, 2)}</pre>}
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[12px] text-ink-400">
            {k.module && <span>module: <span className="text-ink-200">{k.module}</span></span>}
            {k.filePaths.length > 0 && <span>files: <span className="font-mono text-ink-200">{k.filePaths.join(", ")}</span></span>}
            {k.verifiedAt && <span>verified {timeAgo(k.verifiedAt)} by {k.verifiedBy}{k.lastVerifiedCommit ? ` @ ${shortSha(k.lastVerifiedCommit)}` : ""}</span>}
            {data.author && <span>recorded by {data.author.displayName}{k.createdByInstallationId ? " via agent" : ""}</span>}
          </div>
        </Card>

        <Card title="Provenance">
          {!data.sources.length ? <Empty title="No sources" /> : (
            <ul className="space-y-2">
              {data.sources.map((s: any) => (
                <li key={s.id} className="flex gap-3">
                  <Badge status={s.sourceType === "repository_evidence" || s.sourceType === "repository_scan" ? "verified" : "reported"}>{s.sourceType.replace(/_/g, " ")}</Badge>
                  <div className="min-w-0">
                    <div className="text-ink-200">{s.note ?? s.externalRef}</div>
                    <div className="font-mono text-[11px] text-ink-400">
                      {s.commitSha && <>commit {shortSha(s.commitSha)} · </>}{s.prNumber && <>PR #{s.prNumber} · </>}{s.filePath && <>{s.filePath} · </>}{timeAgo(s.createdAt)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Change impacts">
          {!data.impacts.length ? <Empty title="No repository changes have touched this record" /> : (
            <ul className="divide-y divide-ink-800">
              {data.impacts.map(({ impact, event }: any) => (
                <li key={impact.id} className="flex items-start justify-between gap-3 py-2">
                  <div>
                    <Link href={`${base}/changes/${event.id}`} className="hover:text-brand-cyan"><span className="mr-2 font-mono text-[12px] text-ink-400">{event.prNumber ? `#${event.prNumber}` : shortSha(event.commitSha)}</span>{event.title}</Link>
                    <div className="text-ink-400"><ImpactReason impact={impact} /></div>
                  </div>
                  <Badge status={impact.impactStatus} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={`Version history (${data.versions.length})`}>
          <ol className="relative space-y-3 border-l border-ink-700 pl-4">
            {data.versions.map((v: any) => (
              <li key={v.id}>
                <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full brand-gradient" />
                <div className="flex items-center gap-2"><span className="font-mono text-[12px] text-white">v{v.version}</span><Badge status={v.snapshot.status} /><span className="text-ink-400">{timeAgo(v.createdAt)}</span></div>
                <div className="text-ink-300">{v.changeReason}</div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="space-y-4">
        <Card title="Review">
          {k.status === "superseded" || k.status === "archived" ? (
            <p className="text-ink-400">This record is {k.status}. History is preserved.</p>
          ) : (
            <div className="space-y-2">
              <textarea className={inputCls} rows={2} placeholder="Reason (recorded in history and audit log)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex flex-wrap gap-1.5">
                {ACTIONS.filter((a) => a.to !== k.status && can(a.perm)).map((a) => <Button key={a.to} small variant={a.variant} onClick={() => transition(a.to)}>{a.label}</Button>)}
              </div>
              {can("knowledge.verify") && (
                <div className="flex gap-1.5 pt-2">
                  <input className={inputCls} placeholder="Superseding record id" value={supersededBy} onChange={(e) => setSupersededBy(e.target.value)} />
                  <Button small disabled={!supersededBy} onClick={() => transition("superseded")}>Supersede</Button>
                </div>
              )}
              {!can("knowledge.update") && <p className="text-ink-400">You have read-only access to this project.</p>}
              <ErrorBox error={actionError} />
            </div>
          )}
        </Card>
        <Card title="Relations">
          {!data.relations.outgoing.length && !data.relations.incoming.length ? <Empty title="No related records" /> : (
            <ul className="space-y-1.5">
              {data.relations.outgoing.map((r: any) => <li key={"o" + r.id + r.relationType}><span className="text-ink-400">{r.relationType.replace(/_/g, " ")} →</span> <Link className="hover:text-brand-cyan" href={`${base}/memory/${r.id}`}>{r.title}</Link> <Badge status={r.status} /></li>)}
              {data.relations.incoming.map((r: any) => <li key={"i" + r.id + r.relationType}><Link className="hover:text-brand-cyan" href={`${base}/memory/${r.id}`}>{r.title}</Link> <span className="text-ink-400">→ {r.relationType.replace(/_/g, " ")} this</span></li>)}
            </ul>
          )}
        </Card>
        <Card title="Irys state">
          {data.irys.latestSynced ? (
            <div className="space-y-1 text-[12px]">
              <div className="flex justify-between"><span className="text-ink-400">Blackboard entry</span><span className="font-mono">{data.irys.latestSynced.entryRef}</span></div>
              <div className="flex justify-between"><span className="text-ink-400">Synced version</span><span>v{data.irys.latestSynced.knowledgeVersion}</span></div>
              <div className="flex justify-between"><span className="text-ink-400">Status</span><Badge status={data.irys.inSync ? "synced" : "pending"}>{data.irys.inSync ? "in sync" : "sync pending"}</Badge></div>
            </div>
          ) : <p className="text-ink-400">Not yet written to the project Blackboard (sync pending).</p>}
        </Card>
      </div>
    </div>
  );
}
