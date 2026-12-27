"use client";
import { use, useState } from "react";
import { api, timeAgo, useApi } from "@/lib/api";
import { useOrg } from "@/components/shell";
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, inputCls, Loading, PageHeader, Table, Td, AsyncForm } from "@/components/ui";

const TOOLS = [
  { id: "claude_code", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "antigravity", label: "Antigravity (unvalidated)" },
  { id: "other", label: "Other MCP client" },
];
const SCOPES = ["project.read", "knowledge.read", "knowledge.create", "knowledge.update"];

function configFor(tool: string, url: string, token: string) {
  switch (tool) {
    case "claude_code":
      return { title: "Claude Code (terminal)", lang: "bash", body: `claude mcp add --transport http devmemory ${url} \\\n  --header "Authorization: Bearer ${token}"` };
    case "codex":
      return {
        title: "Codex — ~/.codex/config.toml (Streamable HTTP; check your Codex version supports remote servers)",
        lang: "toml",
        body: `[mcp_servers.devmemory]\nurl = "${url}"\nbearer_token_env_var = "DEVMEMORY_TOKEN"\n\n# then: export DEVMEMORY_TOKEN=${token}`,
      };
    default:
      return { title: "Generic MCP client (Streamable HTTP)", lang: "json", body: JSON.stringify({ mcpServers: { devmemory: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2) };
  }
}

export default function Agents({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  const { org } = useOrg();
  const list = useApi<any[]>(`/api/orgs/${orgId}/agents`);
  const projects = useApi<any[]>(`/api/orgs/${orgId}/projects`);
  const [form, setForm] = useState({ name: "", tool_type: "claude_code", project_ids: [] as string[], scopes: [...SCOPES], expires_in_days: 90 });
  const [created, setCreated] = useState<{ token: string; mcp_url: string; tool: string; name: string } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [copied, setCopied] = useState(false);

  const act = async (id: string, action: string) => {
    if (action === "revoke" && !confirm("Revoke this installation? Its token stops working immediately. History is kept.")) return;
    try {
      const r = await api<any>(`/api/orgs/${orgId}/agents/${id}/${action}`, { body: {} });
      if (action === "rotate") {
        const inst = list.data?.find((a) => a.id === id);
        setCreated({ token: r.token, mcp_url: r.mcp_url, tool: inst?.toolType ?? "other", name: inst?.name ?? "" });
      }
      list.reload();
    } catch (e) {
      setError(e as Error);
    }
  };

  return (
    <>
      <PageHeader title="AI agent installations" subtitle="Each developer connects their own coding agent with a project-scoped, revocable token. Agents never exceed their owner's permissions." />
      {created && (
        <Card title={`Token for “${created.name}” — shown once`} className="mb-5 border-brand-cyan/40">
          <p className="mb-2 text-amber-200">Copy it now. DevMemory stores only a hash and cannot show it again.</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded-lg bg-ink-950 px-3 py-2 font-mono text-[12px] text-lime-300">{created.token}</code>
            <Button onClick={() => { void navigator.clipboard.writeText(created.token); setCopied(true); }}>{copied ? "Copied" : "Copy"}</Button>
          </div>
          {(() => {
            const c = configFor(created.tool, created.mcp_url, created.token);
            return (
              <div className="mt-4">
                <div className="mb-1 text-[11.5px] text-ink-400">{c.title}</div>
                <pre className="overflow-x-auto rounded-lg bg-ink-950 p-3 font-mono text-[12px] text-ink-100">{c.body}</pre>
              </div>
            );
          })()}
          <div className="mt-3 flex justify-end"><Button variant="ghost" onClick={() => { setCreated(null); setCopied(false); }}>I have stored the token</Button></div>
        </Card>
      )}

      <QuickConnect />

      <Card title="Manual token (tools without sign-in support)" className="mb-5">
        <AsyncForm
          className="grid gap-3 lg:grid-cols-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              const r = await api<any>(`/api/orgs/${orgId}/agents`, { body: form });
              setCreated({ token: r.token, mcp_url: r.mcp_url, tool: form.tool_type, name: form.name });
              setForm({ ...form, name: "" });
              list.reload();
            } catch (err) {
              setError(err as Error);
            }
          }}
        >
          <Field label="Name"><input className={inputCls} required minLength={2} placeholder="My Claude Code on laptop" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Tool">
            <select className={inputCls} value={form.tool_type} onChange={(e) => setForm({ ...form, tool_type: e.target.value })}>
              {TOOLS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Expires after (days)"><input className={inputCls} type="number" min={1} max={365} value={form.expires_in_days} onChange={(e) => setForm({ ...form, expires_in_days: Number(e.target.value) })} /></Field>
          <div />
          <Field label="Project scope">
            <div className="flex flex-wrap gap-1.5">
              {projects.data?.filter((p) => p.status === "active").map((p) => {
                const on = form.project_ids.includes(p.id);
                return (
                  <button type="button" key={p.id} onClick={() => setForm({ ...form, project_ids: on ? form.project_ids.filter((x) => x !== p.id) : [...form.project_ids, p.id] })} className={cx("rounded-md border px-2 py-1 text-[12px]", on ? "border-brand-cyan bg-brand-cyan/10 text-white" : "border-ink-600 text-ink-300")}>
                    {p.name}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Scopes" hint="Agent claims are always stored as 'reported'. Verification is reserved for repository evidence and project leads.">
            <div className="flex flex-wrap gap-1.5">
              {SCOPES.map((s) => {
                const on = form.scopes.includes(s);
                return (
                  <button type="button" key={s} onClick={() => setForm({ ...form, scopes: on ? form.scopes.filter((x) => x !== s) : [...form.scopes, s] })} className={cx("rounded-md border px-2 py-1 font-mono text-[11px]", on ? "border-lime-400/60 bg-lime-400/10 text-lime-200" : "border-ink-600 text-ink-400")}>
                    {s}
                  </button>
                );
              })}
            </div>
          </Field>
          <div className="flex items-end justify-end lg:col-span-2"><Button type="submit" variant="primary" disabled={!form.project_ids.length || !form.scopes.length}>Create installation</Button></div>
        </AsyncForm>
      </Card>

      <ErrorBox error={error ?? list.error} onRetry={list.reload} />
      <Card title={org.role === "member" ? "Your installations" : "All installations"}>
        {list.loading && !list.data ? (
          <Loading />
        ) : !list.data?.length ? (
          <Empty title="No agents connected yet" />
        ) : (
          <Table head={["Name", "Tool", "Owner", "Projects", "Scopes", "Last seen", "Status", ""]}>
            {list.data.map((a) => (
              <tr key={a.id} className="hover:bg-ink-850">
                <Td><div className="font-medium text-white">{a.name}</div><div className="font-mono text-[11px] text-ink-400">{a.authMethod === "oauth" ? "signed in (OAuth)" : `dm_${a.tokenPrefix}_…`}</div></Td>
                <Td>{TOOLS.find((t) => t.id === a.toolType)?.label ?? a.toolType}</Td>
                <Td>{a.ownerName}</Td>
                <Td>{a.projects.map((p: any) => p.name).join(", ")}</Td>
                <Td><div className="flex max-w-[16rem] flex-wrap gap-1">{a.scopes.map((s: string) => <span key={s} className="font-mono text-[10.5px] text-ink-300">{s}</span>)}</div></Td>
                <Td><div>{timeAgo(a.lastSeenAt)}</div><div className="text-[11px] text-ink-400">{a.sessions} session(s)</div></Td>
                <Td><Badge status={a.expired ? "error" : a.status}>{a.expired ? "expired" : a.status}</Badge></Td>
                <Td>
                  {a.status !== "revoked" && (
                    <div className="flex justify-end gap-1">
                      {a.authMethod !== "oauth" && <Button small variant="ghost" onClick={() => act(a.id, "rotate")}>Rotate</Button>}
                      <Button small variant="ghost" onClick={() => act(a.id, a.status === "disabled" ? "enable" : "disable")}>{a.status === "disabled" ? "Enable" : "Disable"}</Button>
                      <Button small variant="danger" onClick={() => act(a.id, "revoke")}>Revoke</Button>
                    </div>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

/** The easy path: one command, then sign in in the browser. No token to copy. */
function QuickConnect() {
  const info = useApi<{ mcp_url: string }>("/api/mcp-info");
  const [tab, setTab] = useState<"claude" | "codex" | "other">("claude");
  const [copied, setCopied] = useState(false);
  const url = info.data?.mcp_url ?? "…";
  const snippets = {
    claude: { cmd: `claude mcp add --transport http devmemory ${url}`, then: "Then run /mcp inside Claude Code, choose devmemory → Authenticate. Your browser opens; sign in and click Allow." },
    codex: { cmd: `codex mcp add devmemory --url ${url}\ncodex mcp login devmemory`, then: "The login command opens your browser; sign in and click Allow." },
    other: { cmd: url, then: "Add this URL as a remote (Streamable HTTP) MCP server. Clients that support MCP sign-in open the browser automatically; otherwise create a manual token below." },
  } as const;
  const s = snippets[tab];
  return (
    <Card title="Connect your coding agent in one step" className="mb-5 border-brand-cyan/40">
      <div className="mb-3 flex gap-1">
        {(["claude", "codex", "other"] as const).map((t) => (
          <Button key={t} small variant={tab === t ? "primary" : "ghost"} onClick={() => { setTab(t); setCopied(false); }}>
            {t === "claude" ? "Claude Code" : t === "codex" ? "Codex" : "Other MCP clients"}
          </Button>
        ))}
      </div>
      <div className="flex items-start gap-2">
        <pre className="flex-1 overflow-x-auto rounded-lg bg-ink-950 px-3 py-2 font-mono text-[12.5px] text-lime-300">{s.cmd}</pre>
        <Button onClick={() => { void navigator.clipboard.writeText(s.cmd); setCopied(true); }}>{copied ? "Copied" : "Copy"}</Button>
      </div>
      <p className="mt-2 text-[12.5px] text-ink-300">{s.then}</p>
      <p className="mt-1 text-[11.5px] text-ink-400">You choose the organisation and projects on the sign-in page. The connection appears in the list below and can be revoked at any time.</p>
    </Card>
  );
}
