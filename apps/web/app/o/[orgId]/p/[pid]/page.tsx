"use client";
import Link from "next/link";
import { use } from "react";
import { shortSha, timeAgo } from "@/lib/api";
import { useProject } from "@/components/shell";
import { Badge, Card, Empty, Loading, Stat, TypeTag } from "@/components/ui";

export default function ProjectOverview({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const { data } = useProject(orgId, pid);
  if (!data) return <Loading />;
  const base = `/o/${orgId}/p/${pid}`;
  const s = data.knowledgeByStatus;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Verified" value={s.verified ?? 0} tone="good" />
        <Stat label="Reported" value={s.reported ?? 0} />
        <Stat label="Stale" value={s.stale ?? 0} tone={s.stale ? "warn" : undefined} />
        <Stat label="Disputed" value={s.disputed ?? 0} tone={s.disputed ? "bad" : undefined} />
        <Stat label="Open reviews" value={<Link href={`${base}/review`}>{data.openImpacts}</Link>} tone={data.openImpacts ? "warn" : undefined} />
        <Stat label="Irys" value={<Badge status={data.irys?.syncStatus ?? "pending"} />} hint={data.irys?.lastSyncedAt ? `synced ${timeAgo(data.irys.lastSyncedAt)}` : "not yet synced"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Architecture, decisions & contracts" className="xl:col-span-2" actions={<Link className="text-[12px] text-brand-cyan" href={`${base}/memory`}>Explore all →</Link>}>
          {!data.recentDecisions.length ? <Empty title="No architecture knowledge yet">Connect a repository or let an agent record decisions.</Empty> : (
            <ul className="divide-y divide-ink-800">
              {data.recentDecisions.map((k: any) => (
                <li key={k.id} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`${base}/memory/${k.id}`} className="flex min-w-0 items-center gap-2 hover:text-brand-cyan"><TypeTag type={k.type} /><span className="truncate">{k.title}</span></Link>
                  <span className="flex items-center gap-2"><span className="text-ink-400">{timeAgo(k.updatedAt)}</span><Badge status={k.status} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Open tasks & questions">
          {!data.openTasks.length ? <Empty title="No open tasks" /> : (
            <ul className="space-y-2">
              {data.openTasks.map((t: any) => (
                <li key={t.id}><Link href={`${base}/memory/${t.id}`} className="hover:text-brand-cyan"><TypeTag type={t.type} /> {t.title}</Link>{t.content?.priority && <span className="ml-2 text-[11px] text-ink-400">{t.content.priority}</span>}</li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent changes" className="xl:col-span-2" actions={<Link className="text-[12px] text-brand-cyan" href={`${base}/changes`}>Timeline →</Link>}>
          {!data.recentChanges.length ? <Empty title="No repository events yet" /> : (
            <ul className="divide-y divide-ink-800">
              {data.recentChanges.map((c: any) => (
                <li key={c.id} className="flex justify-between gap-3 py-2">
                  <Link href={`${base}/changes/${c.id}`} className="min-w-0 truncate hover:text-brand-cyan"><span className="mr-2 font-mono text-[12px] text-ink-400">{c.prNumber ? `#${c.prNumber}` : shortSha(c.commitSha)}</span>{c.title}</Link>
                  <span className="whitespace-nowrap text-ink-400">{c.author} · {timeAgo(c.occurredAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Team & agents">
          <div className="space-y-1">
            {data.members.map((m: any) => <div key={m.userId} className="flex justify-between"><span>{m.displayName}</span><span className="text-ink-400">{m.role}</span></div>)}
          </div>
          <div className="mt-3 border-t border-ink-800 pt-3">
            {!data.agents.length ? <span className="text-ink-400">No agents scoped to this project.</span> : data.agents.map((a: any) => (
              <div key={a.id} className="flex justify-between gap-2"><span className="truncate">{a.name} <span className="text-ink-400">({a.owner})</span></span><span className="whitespace-nowrap text-[11px] text-ink-400">{a.status === "active" ? timeAgo(a.lastSeenAt) : a.status}</span></div>
            ))}
          </div>
          <div className="mt-3 border-t border-ink-800 pt-3 text-ink-400">
            {data.repositories.length ? data.repositories.map((r: any) => <div key={r.id} className="font-mono text-[12px]">{r.fullName} <Badge status={r.status} /></div>) : <Link className="text-brand-cyan" href={`${base}/repositories`}>Connect a repository →</Link>}
          </div>
        </Card>
      </div>
    </div>
  );
}
