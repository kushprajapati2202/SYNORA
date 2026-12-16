"use client";
import Link from "next/link";
import { use, useState } from "react";
import { api, useApi } from "@/lib/api";
import { AuthFrame } from "@/components/shell";
import { Button, ErrorBox, Loading } from "@/components/ui";

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const preview = useApi<{ email: string; organization: string }>(`/api/invitations/${encodeURIComponent(token)}`);
  const me = useApi<any>("/api/me");
  const [error, setError] = useState<Error | null>(null);
  const here = `/invite/${token}`;
  return (
    <AuthFrame title="Join your team" subtitle={preview.data ? `You were invited to ${preview.data.organization}.` : undefined}>
      {preview.loading && <Loading />}
      <ErrorBox error={preview.error} />
      {preview.data && !me.data && !me.loading && (
        <div className="space-y-3">
          <p className="text-ink-300">This invitation is for <b className="text-white">{preview.data.email}</b>. Sign in or create an account with that email to accept.</p>
          <div className="flex gap-2">
            <Link href={`/login?next=${encodeURIComponent(here)}`}><Button variant="primary">Sign in</Button></Link>
            <Link href={`/signup?next=${encodeURIComponent(here)}`}><Button>Create account</Button></Link>
          </div>
        </div>
      )}
      {preview.data && me.data && (
        <div className="space-y-3">
          <p className="text-ink-300">Signed in as <b className="text-white">{me.data.user.email}</b>.</p>
          <ErrorBox error={error} />
          <Button
            variant="primary"
            onClick={async () => {
              try {
                const r = await api<{ organizationId: string }>("/api/invitations/accept", { body: { token } });
                location.href = `/o/${r.organizationId}`;
              } catch (e) {
                setError(e as Error);
              }
            }}
          >
            Accept invitation
          </Button>
        </div>
      )}
    </AuthFrame>
  );
}
