"use client";
import { Fragment, use, useState } from "react";
import { api, shortSha, timeAgo, useApi } from "@/lib/api";
import { useProject } from "@/components/shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Table, Td, AsyncForm } from "@/components/ui";

type Provider = "github" | "gitlab";
type WebhookSetup = { url: string; secret: string | null; uses_server_secret: boolean; instructions: string };
type ProviderInfo = { providers: Provider[]; credential_storage: boolean; gitlab_allowed_hosts: string[]; server_webhook_secret: Record<Provider, boolean>; local_repos: boolean };

const LABEL: Record<Provider, string> = { github: "GitHub", gitlab: "GitLab" };
const EMPTY = { full_name: "", repo_external_id: "", installation_external_id: "", api_base_url: "", access_token: "", webhook_signing_token: "", default_branch: "main", local_path: "" };

/** Shown once, right after connecting or rotating: the secret is never retrievable again. */
function WebhookPanel({ setup, name, onClose }: { setup: WebhookSetup; name: string; onClose: () => void }) {
  return (
    <Card title={`Webhook for ${name}`} actions={<Button small variant="ghost" onClick={onClose}>Done</Button>}>
      <div className="space-y-2 text-[12.5px] text-ink-200">
        <div>URL: <code className="select-all text-lime-300">{setup.url}</code></div>
        {setup.secret ? (
          <div>
            Secret: <code className="select-all break-all text-lime-300">{setup.secret}</code>
            <div className="mt-1 text-[11.5px] text-amber-300">Copy it now. It is stored encrypted and will not be shown again; rotate it if it is lost.</div>
          </div>
        ) : (
          <div className="text-ink-300">Uses the server-wide webhook secret configured by your administrator.</div>
        )}
        <div className="text-ink-300">{setup.instructions}</div>
      </div>
    </Card>
  );
}

function CredentialsEditor({ repo, base, onDone, onWebhook }: { repo: any; base: string; onDone: () => void; onWebhook: (s: WebhookSetup) => void }) {
  const [token, setToken] = useState("");
  const [signing, setSigning] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const send = async (body: Record<string, unknown>) => {
    setError(null);
    try {
      const r = await api(`${base}/${repo.id}/credentials`, { method: "PUT", body });
      if (r.webhook) onWebhook(r.webhook);
      setToken("");
      setSigning("");
      onDone();
    } catch (e) {
      setError(e as Error);
    }
  };
  return (
    <div className="space-y-2 rounded-lg bg-ink-950 p-3">
      <div className="grid gap-2 md:grid-cols-[1fr_auto_auto]">
        <input className={inputCls} type="password" autoComplete="off" placeholder={repo.provider === "gitlab" ? "New GitLab access token (read_repository, read_api)" : "New GitHub token (Contents: read)"} value={token} onChange={(e) => setToken(e.target.value)} />
        <Button small variant="primary" disabled={token.length < 8} onClick={() => send({ access_token: token })}>Save token</Button>
        <Button small variant="ghost" disabled={!repo.hasAccessToken} onClick={() => send({ access_token: null })}>Remove token</Button>
      </div>
      {repo.provider === "gitlab" && (
        <div className="grid gap-2 md:grid-cols-[1fr_auto_auto]">
          <input className={inputCls} type="password" autoComplete="off" placeholder="GitLab ≥ 19 signing token (whsec_…) — optional" value={signing} onChange={(e) => setSigning(e.target.value)} />
          <Button small variant="primary" disabled={!signing.startsWith("whsec_")} onClick={() => send({ webhook_signing_token: signing })}>Save signing token</Button>
          <Button small variant="ghost" disabled={!repo.hasSigningToken} onClick={() => send({ webhook_signing_token: null })}>Remove</Button>
        </div>
      )}
      <div className="flex justify-end">
        <Button small variant="danger" onClick={() => confirm("Rotate the webhook secret? The old one stops working immediately; update it in your Git host.") && send({ rotate_webhook_secret: true })}>Rotate webhook secret</Button>
      </div>
      <ErrorBox error={error} />
    </div>
  );
}

export default function Repositories({ params }: { params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const { data, reload } = useProject(orgId, pid);
  const { data: info } = useApi<ProviderInfo>(`/api/orgs/${orgId}/repository-providers`);
  const [provider, setProvider] = useState<Provider>("github");
  const [form, setForm] = useState(EMPTY);
  const [setup, setSetup] = useState<{ name: string; webhook: WebhookSetup } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  if (!data) return <Loading />;
  const canManage = data.permissions.includes("repository.manage");
  const base = `/api/orgs/${orgId}/projects/${pid}/repositories`;
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setError(e as Error);
    }
  };
  const connect = () =>
    act(async () => {
      const opt = (v: string) => v.trim() || undefined;
      const body = {
        provider,
        full_name: form.full_name.trim(),
        repo_external_id: form.repo_external_id.trim(),
        default_branch: form.default_branch.trim() || "main",
        access_token: opt(form.access_token),
        local_path: opt(form.local_path),
        ...(provider === "github" ? { installation_external_id: opt(form.installation_external_id) } : { api_base_url: opt(form.api_base_url), webhook_signing_token: opt(form.webhook_signing_token) }),
      };
      const r = await api(base, { body });
      setSetup({ name: r.fullName, webhook: r.webhook });
      setForm(EMPTY);
    });
  const storage = info?.credential_storage ?? false;

  return (
    <div className="space-y-4">
      {setup && <WebhookPanel setup={setup.webhook} name={setup.name} onClose={() => setSetup(null)} />}
      <Card title="Connected repositories">
        {!data.repositories.length ? <Empty title="No repository connected">Connect a GitHub repository or GitLab project to capture pushes, pull/merge requests and verified repository evidence.</Empty> : (
          <Table head={["Repository", "Default branch", "Credentials", "Last event", "Scanned at", "Status", ""]}>
            {data.repositories.map((r: any) => (
              <Fragment key={r.id}>
                <tr>
                  <Td mono className="text-white">
                    <Badge>{LABEL[r.provider as Provider] ?? r.provider}</Badge> {r.fullName}
                    {r.localDev && <Badge>local dev</Badge>}
                    {r.apiBaseUrl && <div className="text-[11px] text-ink-400">{r.apiBaseUrl}</div>}
                  </Td>
                  <Td mono>{r.defaultBranch}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Badge title="Repository read access">{r.hasAccessToken ? "own token" : r.installationExternalId ? "GitHub App" : "server default"}</Badge>
                      <Badge title="Webhook authentication">{r.hasWebhookSecret ? "own secret" : "server secret"}</Badge>
                      {r.hasSigningToken && <Badge title="GitLab signing token">signed</Badge>}
                    </div>
                  </Td>
                  <Td>{timeAgo(r.lastEventAt)}</Td>
                  <Td mono>{shortSha(r.scannedCommitSha)}</Td>
                  <Td><Badge status={r.status} />{r.lastError && <div className="max-w-xs text-[11px] text-amber-300">{r.lastError}</div>}</Td>
                  <Td>
                    {canManage && r.status !== "disconnected" && (
                      <div className="flex justify-end gap-1">
                        {storage && <Button small variant="ghost" onClick={() => setEditing(editing === r.id ? null : r.id)}>Credentials</Button>}
                        <Button small variant="ghost" onClick={() => act(() => api(`${base}/${r.id}/rescan`, { body: {} }))}>Re-scan</Button>
                        <Button small variant="danger" onClick={() => confirm("Disconnect this repository? Webhooks will be ignored. History is kept.") && act(() => api(`${base}/${r.id}`, { method: "DELETE" }))}>Disconnect</Button>
                      </div>
                    )}
                  </Td>
                </tr>
                {editing === r.id && (
                  <tr>
                    <td colSpan={7} className="px-3 pb-3">
                      <CredentialsEditor repo={r} base={base} onDone={reload} onWebhook={(w) => setSetup({ name: r.fullName, webhook: w })} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </Table>
        )}
      </Card>
      {canManage && (
        <Card
          title="Connect a repository"
          actions={
            <div className="flex gap-1">
              {(["github", "gitlab"] as const).map((p) => (
                <Button key={p} small variant={provider === p ? "primary" : "ghost"} onClick={() => setProvider(p)}>{LABEL[p]}</Button>
              ))}
            </div>
          }
        >
          <AsyncForm className="grid gap-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); return connect(); }}>
            <Field label={provider === "github" ? "Repository" : "Project path"} hint={provider === "github" ? "owner/name" : "group/project, subgroups allowed"}>
              <input className={inputCls} required placeholder={provider === "github" ? "acme/shop" : "acme/web/shop"} value={form.full_name} onChange={set("full_name")} />
            </Field>
            <Field label={provider === "github" ? "GitHub repository id" : "GitLab project id"} hint={provider === "github" ? "Numeric id, from the GitHub API or a webhook payload" : "Shown on the project's overview page in GitLab"}>
              <input className={inputCls} required inputMode="numeric" value={form.repo_external_id} onChange={set("repo_external_id")} />
            </Field>
            <Field label="Default branch"><input className={inputCls} value={form.default_branch} onChange={set("default_branch")} /></Field>

            {provider === "github" ? (
              <Field label="GitHub App installation id" hint="Optional; least-privilege access through the DevMemory GitHub App">
                <input className={inputCls} inputMode="numeric" value={form.installation_external_id} onChange={set("installation_external_id")} />
              </Field>
            ) : (
              <Field label="GitLab instance URL" hint={`Leave empty for gitlab.com. Allowed hosts: ${info?.gitlab_allowed_hosts.join(", ") ?? "…"}`}>
                <input className={inputCls} placeholder="https://gitlab.com" value={form.api_base_url} onChange={set("api_base_url")} />
              </Field>
            )}
            <Field label="Access token" hint={storage ? (provider === "github" ? "Fine-grained PAT, Contents: read. Optional with the GitHub App." : "Project/group access token: read_repository + read_api. Stored encrypted.") : "Unavailable: the server has no DEVMEMORY_ENCRYPTION_KEY"}>
              <input className={inputCls} type="password" autoComplete="off" disabled={!storage} value={form.access_token} onChange={set("access_token")} />
            </Field>
            {provider === "gitlab" ? (
              <Field label="Signing token (optional)" hint="GitLab ≥ 19: paste the whsec_… token after creating the webhook">
                <input className={inputCls} type="password" autoComplete="off" disabled={!storage} value={form.webhook_signing_token} onChange={set("webhook_signing_token")} />
              </Field>
            ) : <div />}
            {info?.local_repos && (
              <Field label="Local clone path (development only)" hint="Requires DEVMEMORY_ALLOW_LOCAL_REPOS=true on the API">
                <input className={inputCls} value={form.local_path} onChange={set("local_path")} />
              </Field>
            )}
            <div className="flex items-end justify-end md:col-start-3"><Button type="submit" variant="primary">Connect & analyse</Button></div>
          </AsyncForm>
          <p className="mt-3 text-[12px] text-ink-400">
            After connecting you get the webhook URL and a per-repository secret{storage ? "" : " (or the server-wide secret, since credential storage is disabled)"}. Without an access token, change analysis uses webhook metadata only: file-level verification works, field-level stale detection needs diff access.
          </p>
        </Card>
      )}
      <ErrorBox error={error} />
    </div>
  );
}
