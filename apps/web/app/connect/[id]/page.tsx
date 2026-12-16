"use client";
import { use, useEffect, useMemo, useState } from "react";
import { api, useApi } from "@/lib/api";
import { AuthFrame } from "@/components/shell";
import { Button, ErrorBox, Field, inputCls, Loading } from "@/components/ui";

type Org = { id: string; name: string; role: string; projects: Array<{ id: string; name: string; role: string; readOnly: boolean }> };
type Request = {
  client: { name: string; verified_by_url: string | null; tool_type: string };
  redirect: { host: string; local: boolean };
  user: { email: string; displayName: string };
  organizations: Org[];
};

/**
 * OAuth consent for MCP clients. Reached from /oauth/authorize after `claude mcp add …` / `codex mcp login …`.
 * Framing is forbidden (X-Frame-Options: DENY), so the buttons below cannot be clickjacked.
 */
export default function Connect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const req = useApi<Request>(`/api/oauth/requests/${id}`);
  const [orgId, setOrgId] = useState<string>("");
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"approved" | "denied" | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const org = useMemo(() => req.data?.organizations.find((o) => o.id === orgId), [req.data, orgId]);
  // Sensible defaults: first organisation, all of its writable projects.
  useEffect(() => {
    const first = req.data?.organizations[0];
    if (first && !orgId) {
      setOrgId(first.id);
      setProjectIds(first.projects.filter((p) => !p.readOnly).map((p) => p.id));
    }
  }, [req.data, orgId]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ redirect_to: string }>(`/api/oauth/requests/${id}/decision`, { body: approve ? { approve, organization_id: orgId, project_ids: projectIds } : { approve } });
      setDone(approve ? "approved" : "denied");
      location.href = r.redirect_to; // back to the tool's local callback
    } catch (e) {
      setError(e as Error);
      setBusy(false);
    }
  };

  if (done) {
    return (
      <AuthFrame title={done === "approved" ? "Connected" : "Request denied"} subtitle={done === "approved" ? "You can close this tab and return to your terminal." : "Nothing was shared. You can close this tab."}>
        <p className="text-ink-300">{done === "approved" ? "Your agent now reads and records project memory for the projects you selected. Manage or revoke it any time under Agents." : ""}</p>
      </AuthFrame>
    );
  }
  if (req.error) {
    return (
      <AuthFrame title="Connection request unavailable">
        <ErrorBox error={req.error} />
      </AuthFrame>
    );
  }
  if (!req.data) return <Loading />;
  const r = req.data;

  return (
    <AuthFrame title={`Connect ${r.client.name} to DevMemory`} subtitle={`Signed in as ${r.user.displayName} (${r.user.email})`}>
      <div className="space-y-4">
        <div className="rounded-lg border border-ink-700 bg-ink-900 p-3 text-[12.5px] text-ink-300">
          <div>
            <span className="text-ink-100">{r.client.name}</span> wants to read your team&apos;s project memory and record what it learns and builds.
          </div>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[12px]">
            <li>It acts as you, but never with more access than you have.</li>
            <li>What it records is marked <em>reported</em> until repository evidence or a project lead verifies it.</li>
            <li>It cannot manage members, repositories or tokens. You can revoke it any time under Agents.</li>
          </ul>
          <div className="mt-2 text-[11.5px] text-ink-400">
            {r.client.verified_by_url ? <>Client identified by <code>{r.client.verified_by_url}</code>. </> : <>The client named itself; this name is not verified. </>}
            After you approve, the browser returns to <code className={r.redirect.local ? "" : "text-amber-300"}>{r.redirect.host}</code>
            {r.redirect.local ? " (this computer)." : "."}
          </div>
          {!r.redirect.local && <div className="mt-2 text-[12px] text-amber-300">This sends access to a website, not to a tool on this computer. Only continue if you started this connection yourself.</div>}
        </div>

        {!r.organizations.length ? (
          <p className="text-amber-200">You are not a member of any organisation yet. Create one or accept an invitation first.</p>
        ) : (
          <>
            <Field label="Organisation">
              <select
                className={inputCls}
                value={orgId}
                onChange={(e) => {
                  const o = r.organizations.find((x) => x.id === e.target.value);
                  setOrgId(e.target.value);
                  setProjectIds(o?.projects.filter((p) => !p.readOnly).map((p) => p.id) ?? []);
                }}
              >
                {r.organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
            <Field label="Projects the agent may use" hint="Only projects you can access are listed.">
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-ink-700 p-2">
                {org?.projects.length ? (
                  org.projects.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-[13px] text-ink-100">
                      <input type="checkbox" checked={projectIds.includes(p.id)} onChange={(e) => setProjectIds(e.target.checked ? [...projectIds, p.id] : projectIds.filter((x) => x !== p.id))} />
                      {p.name}
                      <span className="text-[11px] text-ink-400">{p.readOnly ? "archived · read-only" : p.role}</span>
                    </label>
                  ))
                ) : (
                  <div className="text-[12px] text-ink-400">No projects in this organisation yet.</div>
                )}
              </div>
            </Field>
          </>
        )}
        <ErrorBox error={error} />
        <div className="flex gap-2">
          <Button variant="primary" disabled={busy || !orgId || !projectIds.length} onClick={() => decide(true)}>{busy ? "Connecting…" : "Allow"}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => decide(false)}>Deny</Button>
        </div>
      </div>
    </AuthFrame>
  );
}
