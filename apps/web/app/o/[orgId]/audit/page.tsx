"use client";
import { use, useState } from "react";
import { useApi } from "@/lib/api";
import { Badge, Card, Empty, ErrorBox, inputCls, Loading, PageHeader, Table, Td } from "@/components/ui";

export default function Audit({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  const [filter, setFilter] = useState("");
  const { data, error, reload } = useApi<any[]>(`/api/orgs/${orgId}/audit?limit=200`);
  const rows = (data ?? []).filter((a) => !filter || JSON.stringify(a).toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <PageHeader title="Audit log" subtitle="Append-only record of authentication, permission denials, membership, agent, repository, knowledge and Irys events." actions={<input className={inputCls} placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />} />
      <ErrorBox error={error} onRetry={reload} />
      {!data ? (error ? null : <Loading />) : !rows.length ? <Empty title="No audit events match" /> : (
        <Card>
          <Table head={["Time", "Actor", "Action", "Target", "Outcome", "Details"]}>
            {rows.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-ink-400">{new Date(a.createdAt).toLocaleString()}</Td>
                <Td><Badge>{a.actorType}</Badge> <span className="font-mono text-[11px] text-ink-400">{a.actorId?.slice(0, 8)}</span></Td>
                <Td mono className="text-brand-cyan">{a.action}</Td>
                <Td mono className="text-ink-300">{a.targetType ? `${a.targetType}:${a.targetId?.slice(0, 8)}` : "—"}</Td>
                <Td><Badge status={a.outcome} /></Td>
                <Td mono className="max-w-md truncate text-[11px] text-ink-400">{JSON.stringify(a.metadata)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
