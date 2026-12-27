"use client";
import Link from "next/link";
import { use } from "react";
import { shortSha, timeAgo, useApi } from "@/lib/api";
import { Badge, Card, Empty, ErrorBox, Loading, Table, Td, TypeTag, ImpactReason } from "@/components/ui";
import { ImpactActions } from "@/components/impact-actions";

export default function Review({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const { data, error, reload } = useApi<any[]>(`/api/orgs/${orgId}/projects/${pid}/impacts`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <Card title={`Open impact reviews (${data.length})`}>
      {!data.length ? <Empty title="Nothing to review">When a commit may invalidate a contract, decision or module, it shows up here with evidence.</Empty> : (
        <Table head={["Knowledge", "Change", "Impact", "Evidence", ""]}>
          {data.map(({ impact, knowledge, event }) => (
            <tr key={impact.id}>
              <Td><Link className="hover:text-brand-cyan" href={`/o/${orgId}/p/${pid}/memory/${knowledge.id}`}><TypeTag type={knowledge.type} /> {knowledge.title}</Link><div className="mt-0.5"><Badge status={knowledge.status} /></div></Td>
              <Td><Link className="hover:text-brand-cyan" href={`/o/${orgId}/p/${pid}/changes/${event.id}`}><span className="font-mono text-[12px] text-ink-400">{event.prNumber ? `#${event.prNumber}` : shortSha(event.commitSha)}</span> {event.title}</Link><div className="text-[11px] text-ink-400">{timeAgo(event.occurredAt)}</div></Td>
              <Td><Badge status={impact.impactStatus} /><div className="text-[11px] text-ink-400">confidence {impact.confidence.toFixed(2)}</div></Td>
              <Td className="max-w-sm text-ink-300"><ImpactReason impact={impact} /></Td>
              <Td><ImpactActions orgId={orgId} pid={pid} impact={impact} onDone={reload} /></Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}
