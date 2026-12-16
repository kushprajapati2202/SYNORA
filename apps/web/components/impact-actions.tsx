"use client";
import { useState } from "react";
import { api, timeAgo } from "@/lib/api";
import { Button } from "./ui";

export function ImpactActions({ orgId, pid, impact, onDone }: { orgId: string; pid: string; impact: any; onDone: () => void }) {
  const [err, setErr] = useState<Error | null>(null);
  if (!["possible_impact", "needs_review"].includes(impact.impactStatus)) return <span className="text-[11px] text-ink-400">{impact.reviewedAt ? `reviewed ${timeAgo(impact.reviewedAt)}` : ""}</span>;
  const review = async (impact_status: string) => {
    try {
      await api(`/api/orgs/${orgId}/projects/${pid}/impacts/${impact.id}/review`, { body: { impact_status, note: prompt("Optional note for the record") ?? undefined } });
      onDone();
    } catch (e) {
      setErr(e as Error);
    }
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        <Button small variant="danger" onClick={() => review("confirmed_impact")}>Confirm</Button>
        <Button small onClick={() => review("no_impact")}>No impact</Button>
        <Button small variant="ghost" onClick={() => review("resolved")}>Resolved</Button>
      </div>
      {err && <span className="text-[11px] text-rose-300">{err.message}</span>}
    </div>
  );
}
