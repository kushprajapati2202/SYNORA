"use client";
import Link from "next/link";
import { use } from "react";
import { shortSha, timeAgo, useApi } from "@/lib/api";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Stat } from "@/components/ui";

export default function Overview({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  const { data, error, loading, reload } = useApi<any>(`/api/orgs/${orgId}/overview`);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const k = data.knowledgeByStatus ?? {};
  const totalK = Object.values(k).reduce((a: number, b: any) => a + b, 0) as number;
  return (
    <>
      <PageHeader title={data.organization?.name ?? "Workspace"} subtitle="Project intelligence across your developers, AI agents and repositories." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Clients" value={data.counts.clients} />
        <Stat label="Projects" value={data.counts.projects} />
        <Stat label="Active devs (7d)" value={data.counts.activeDevelopers7d} hint={`${data.counts.members} members`} />
        <Stat label="AI installations" value={data.counts.agents.active ?? 0} hint={data.counts.agents.revoked ? `${data.counts.agents.revoked} revoked` : undefined} />
        <Stat label="Pending reviews" value={data.counts.pendingReviews} tone={data.counts.pendingReviews ? "warn" : undefined} />
        <Stat label="Stale / disputed" value={(k.stale ?? 0) + (k.disputed ?? 0)} hint={`of ${totalK} records`} tone={(k.stale ?? 0) + (k.disputed ?? 0) ? "warn" : "good"} />
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-3">
        <Card title="Recent agent activity" className="xl:col-span-2">
          {!data.recentAgentActivity.length ? (
            <Empty title="No agent activity yet">Create an agent installation and connect Claude Code or Codex over MCP.</Empty>
          ) : (
            <ul className="divide-y divide-ink-800">
              {data.recentAgentActivity.map((a: any) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[12px] text-brand-cyan">{a.action}</span>
                    <span className="ml-2 text-ink-300">{a.projectName}</span>
                    {a.metadata?.type && <span className="ml-2 text-ink-400">· {a.metadata.type}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {a.outcome !== "success" && <Badge status={a.outcome} />}
                    <span className="whitespace-nowrap text-ink-400">{timeAgo(a.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Integration health">
          {!data.integrationHealth.length ? (
            <Empty title="No projects yet" />
          ) : (
            <ul className="space-y-2">
              {data.integrationHealth.map((w: any) => (
                <li key={w.projectId} className="flex items-center justify-between gap-2">
                  <Link className="truncate hover:text-brand-cyan" href={`/o/${orgId}/p/${w.projectId}/irys`}>{w.projectName}</Link>
                  <span className="flex items-center gap-2"><span className="text-[11px] text-ink-400">Irys {timeAgo(w.lastSyncedAt)}</span><Badge status={w.syncStatus} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Recent repository changes" className="mt-4">
        {!data.recentChanges.length ? (
          <Empty title="No repository events yet">Connect a GitHub repository to a project to capture pushes and pull requests.</Empty>
        ) : (
          <ul className="divide-y divide-ink-800">
            {data.recentChanges.map((c: any) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/o/${orgId}/p/${c.projectId}/changes/${c.id}`} className="min-w-0 truncate hover:text-brand-cyan">
                  <span className="mr-2 font-mono text-[12px] text-ink-400">{c.prNumber ? `#${c.prNumber}` : shortSha(c.commitSha)}</span>
                  {c.title}
                </Link>
                <span className="flex items-center gap-3 whitespace-nowrap text-ink-400">
                  {c.analysis?.stale ? <Badge status="stale">{c.analysis.stale} stale</Badge> : null}
                  {c.analysis?.verified ? <Badge status="verified">{c.analysis.verified} verified</Badge> : null}
                  {c.projectName} · {timeAgo(c.occurredAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
