"use client";
import { use, useState } from "react";
import { api, timeAgo, useApi } from "@/lib/api";
import { useProject } from "@/components/shell";
import { Badge, Button, Card, Empty, ErrorBox, Loading, Stat, Table, Td } from "@/components/ui";

export default function Irys({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const project = useProject(orgId, pid);
  const { data, error, reload } = useApi<any>(`/api/orgs/${orgId}/projects/${pid}/irys`);
  const [msg, setMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Error | null>(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const ws = data.workspace;
  const summary = ws?.stateSummary;
  const canReconcile = project.data?.permissions.includes("project.update");
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Sync status" value={<Badge status={ws?.syncStatus ?? "pending"} />} hint={ws?.lastSyncedAt ? `last success ${timeAgo(ws.lastSyncedAt)}` : "never synced"} />
        <Stat label="Records in sync" value={`${data.inSync}/${data.knowledgeTotal}`} tone={data.inSync === data.knowledgeTotal ? "good" : "warn"} />
        <Stat label="Blackboard entries written" value={data.entriesWritten} />
        <Stat label="Queued / failed jobs" value={`${(data.jobs.pending ?? 0) + (data.jobs.processing ?? 0)} / ${(data.jobs.failed ?? 0) + (data.jobs.dead ?? 0)}`} tone={(data.jobs.dead ?? 0) ? "bad" : undefined} />
      </div>
      <Card
        title="Project Blackboard (Irys Stateful Swarms)"
        actions={canReconcile && <Button small onClick={async () => { setActionError(null); try { const r = await api<any>(`/api/orgs/${orgId}/projects/${pid}/irys/reconcile`, { body: {} }); setMsg(`Requeued ${r.requeued} failed job(s) and enqueued ${r.enqueued} unsynchronised record(s).`); reload(); } catch (e) { setActionError(e as Error); } }}>Reconcile now</Button>}
      >
        <div className="grid gap-2 text-[12.5px] md:grid-cols-2">
          <div><span className="text-ink-400">Adapter:</span> {ws?.adapter ?? "—"}</div>
          <div><span className="text-ink-400">Workspace ref:</span> <span className="font-mono">{ws?.workspaceRef ?? "created on first sync"}</span></div>
          <div><span className="text-ink-400">State version:</span> <span className="font-mono">{ws?.stateVersion ?? "—"}</span></div>
          {summary && <div><span className="text-ink-400">Blackboard:</span> {summary.totalEntries} entries, {summary.activeEntries} active, iteration {summary.iteration}</div>}
        </div>
        {ws?.lastError && <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-200">Last error: {ws.lastError}</div>}
        {msg && <div className="mt-3 text-lime-300">{msg}</div>}
        <ErrorBox error={actionError} />
        <p className="mt-3 text-[11px] text-ink-400">PostgreSQL is the system of record. Knowledge is accepted there first and mirrored to the Blackboard through a durable outbox with retries, so an Irys outage never loses or blocks knowledge. Only redacted, structured summaries are written: no secrets or source code.</p>
      </Card>
      <Card title="Latest Blackboard entries (read back from Irys)">
        {!summary?.entries?.length ? <Empty title="No entries read back yet" /> : (
          <Table head={["Entry", "Type", "Label", "Status", "Confidence"]}>
            {[...summary.entries].reverse().map((e: any) => (
              <tr key={e.id}><Td mono>{e.id}</Td><Td>{e.type}</Td><Td>{e.label}</Td><Td><Badge status={e.status === "active" ? "verified" : e.status === "superseded" ? "superseded" : "disputed"}>{e.status}</Badge></Td><Td mono>{Number(e.confidence).toFixed(2)}</Td></tr>
            ))}
          </Table>
        )}
      </Card>
      {!!data.recentErrors.length && (
        <Card title="Recent sync failures">
          <Table head={["Job", "Attempts", "Status", "Next retry", "Error"]}>
            {data.recentErrors.map((j: any) => <tr key={j.id}><Td mono>{j.id.slice(0, 8)}</Td><Td>{j.attempts}</Td><Td><Badge status={j.status} /></Td><Td>{j.status === "dead" ? "—" : timeAgo(j.nextAttemptAt)}</Td><Td className="max-w-md text-rose-200">{j.lastError}</Td></tr>)}
          </Table>
        </Card>
      )}
    </div>
  );
}
