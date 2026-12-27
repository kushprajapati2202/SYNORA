"use client";
import Link from "next/link";
import { use } from "react";
import { shortSha, timeAgo, useApi } from "@/lib/api";
import { AiTag, Badge, Card, Empty, ErrorBox, Loading } from "@/components/ui";

export default function Changes({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const { data, error, reload } = useApi<any[]>(`/api/orgs/${orgId}/projects/${pid}/changes`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty title="No repository events yet">Pushes and pull requests appear here once a connected repository sends webhooks.</Empty>;
  return (
    <Card title="Change timeline">
      <ol className="relative space-y-4 border-l border-ink-700 pl-5">
        {data.map((c) => {
          const a = c.analysis ?? {};
          return (
            <li key={c.id}>
              <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full brand-gradient" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/o/${orgId}/p/${pid}/changes/${c.id}`} className="font-medium text-white hover:text-brand-cyan">
                  <span className="mr-2 font-mono text-[12px] text-ink-400">{c.eventType === "pull_request" ? `PR #${c.prNumber}` : shortSha(c.commitSha)}</span>{c.title}
                </Link>
                <span className="text-ink-400">{c.author} · {c.branch} · {timeAgo(c.occurredAt)}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {c.status !== "analysed" && <Badge status={c.status} />}
                <span className="text-[12px] text-ink-400">{(c.changedFiles ?? []).length} file(s)</span>
                {(a.change_types ?? []).map((t: string) => <Badge key={t}>{t.replace(/_/g, " ")}</Badge>)}
                {!!a.verified && <Badge status="verified">{a.verified} verified</Badge>}
                {!!a.stale && <Badge status="stale">{a.stale} stale</Badge>}
                {!!c.impactCounts?.needs_review && <Badge status="needs_review">{c.impactCounts.needs_review} to review</Badge>}
                {a.authoritative === false && <Badge>non-default branch</Badge>}
                {a.semantic_review && !a.semantic_review.skipped && <AiTag title={`Reviewed by ${a.semantic_review.provider}: ${a.semantic_review.added_reviews} finding(s) added`} />}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
