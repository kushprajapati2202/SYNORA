"use client";
import Link from "next/link";
import { use } from "react";
import { api, timeAgo, useApi } from "@/lib/api";
import { Button, Card, cx, Empty, ErrorBox, Loading, PageHeader } from "@/components/ui";

export default function Notifications({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  const { data, error, reload } = useApi<any[]>(`/api/orgs/${orgId}/notifications`);
  return (
    <>
      <PageHeader title="Notifications" actions={<Button onClick={async () => { await api(`/api/orgs/${orgId}/notifications/read`, { body: { ids: "all" } }); reload(); }}>Mark all read</Button>} />
      <ErrorBox error={error} onRetry={reload} />
      {!data ? (error ? null : <Loading />) : !data.length ? <Empty title="You're all caught up" /> : (
        <Card>
          <ul className="divide-y divide-ink-800">
            {data.map((n) => (
              <li key={n.id} className={cx("flex items-start justify-between gap-3 py-2.5", !n.readAt && "font-medium")}>
                <div>
                  {!n.readAt && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand-cyan" />}
                  {n.link ? <Link className="text-white hover:text-brand-cyan" href={`/o/${orgId}${n.link.replace("/projects/", "/p/")}`}>{n.title}</Link> : <span className="text-white">{n.title}</span>}
                  {n.body && <div className="ml-4 text-ink-400">{n.body}</div>}
                </div>
                <span className="whitespace-nowrap text-ink-400">{timeAgo(n.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
