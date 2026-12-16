"use client";
import Link from "next/link";
import { api, useApi } from "@/lib/api";
import { Button, Card, Loading, PageHeader } from "@/components/ui";

export default function Settings() {
  const { data } = useApi<any>("/api/me");
  if (!data) return <div className="p-8"><Loading /></div>;
  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <PageHeader title="Account settings" crumbs={[{ href: "/", label: "Workspace" }]} />
      <div className="space-y-4">
        <Card title="Profile">
          <div className="text-white">{data.user.displayName}</div>
          <div className="text-ink-400">{data.user.email}</div>
        </Card>
        <Card title="Organisations">
          <ul className="space-y-1">
            {data.organizations.map((o: any) => (
              <li key={o.id}><Link className="text-brand-cyan" href={`/o/${o.id}`}>{o.name}</Link> <span className="text-ink-400">· {o.role}</span></li>
            ))}
          </ul>
        </Card>
        <Card title="Security">
          <p className="mb-3 text-ink-300">Sign out of every browser session. Agent tokens are managed per installation on the AI agents page.</p>
          <Button variant="danger" onClick={async () => { await api("/api/auth/logout-all", { body: {} }); location.href = "/login"; }}>Sign out everywhere</Button>
        </Card>
      </div>
    </div>
  );
}
