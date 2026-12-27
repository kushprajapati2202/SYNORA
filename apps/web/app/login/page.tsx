"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { AuthFrame } from "@/components/shell";
import { Button, ErrorBox, Field, inputCls, AsyncForm } from "@/components/ui";

function LoginForm() {
  const next = useSearchParams().get("next");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    api<{ enabled: boolean }>("/api/auth/demo").then((r) => setDemo(r.enabled)).catch(() => setDemo(false));
  }, []);
  const go = () => (location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
  return (
    <div className="space-y-6">
    {demo && (
      <div className="space-y-2 rounded-lg border border-brand-cyan/40 p-4">
        <p className="text-ink-300">Evaluating DevMemory? Open the pre-loaded demo agency workspace — no sign-up needed.</p>
        <Button
          type="button"
          variant="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api("/api/auth/demo", { body: {} });
              go();
            } catch (err) {
              setError(err as Error);
              setBusy(false);
            }
          }}
        >
          {busy ? "Opening demo…" : "Try the live demo"}
        </Button>
      </div>
    )}
    <AsyncForm
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await api("/api/auth/login", { body: { email, password } });
          go();
        } catch (err) {
          setError(err as Error);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Email"><input className={inputCls} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Password"><input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <ErrorBox error={error} />
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
      <p className="text-ink-400">No account? <Link className="text-brand-cyan" href={`/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`}>Create one</Link></p>
    </AsyncForm>
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthFrame title="Sign in" subtitle="Shared project intelligence for your team and its AI agents.">
      <Suspense><LoginForm /></Suspense>
    </AuthFrame>
  );
}
