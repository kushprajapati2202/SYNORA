"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { AuthFrame } from "@/components/shell";
import { Button, ErrorBox, Field, inputCls, AsyncForm } from "@/components/ui";

function SignupForm() {
  const next = useSearchParams().get("next");
  const [form, setForm] = useState({ display_name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  return (
    <AsyncForm
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await api("/api/auth/signup", { body: form });
          location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/onboarding";
        } catch (err) {
          setError(err as Error);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Name"><input className={inputCls} required value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></Field>
      <Field label="Work email"><input className={inputCls} type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
      <Field label="Password" hint="At least 10 characters."><input className={inputCls} type="password" autoComplete="new-password" minLength={10} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
      <ErrorBox error={error} />
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "Creating…" : "Create account"}</Button>
      <p className="text-ink-400">Already registered? <Link className="text-brand-cyan" href="/login">Sign in</Link></p>
    </AsyncForm>
  );
}

export default function SignupPage() {
  return (
    <AuthFrame title="Create your account">
      <Suspense><SignupForm /></Suspense>
    </AuthFrame>
  );
}
