"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { AuthFrame } from "@/components/shell";
import { Button, ErrorBox, Field, inputCls, AsyncForm } from "@/components/ui";

export default function Onboarding() {
  const [name, setName] = useState("");
  const [error, setError] = useState<Error | null>(null);
  return (
    <AuthFrame title="Create an organisation" subtitle="Organisations isolate clients, projects, members and agents from each other.">
      <AsyncForm
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const org = await api<{ id: string }>("/api/orgs", { body: { name } });
            location.href = `/o/${org.id}/projects`;
          } catch (err) {
            setError(err as Error);
          }
        }}
      >
        <Field label="Organisation name"><input className={inputCls} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Agency" /></Field>
        <ErrorBox error={error} />
        <Button type="submit" variant="primary">Create organisation</Button>
      </AsyncForm>
    </AuthFrame>
  );
}
