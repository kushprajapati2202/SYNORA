"use client";
import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type FormHTMLAttributes, type ReactNode } from "react";

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(" ");
}

const STATUS_STYLE: Record<string, string> = {
  verified: "bg-lime-400/10 text-lime-300 ring-lime-400/30",
  reported: "bg-sky-400/10 text-sky-300 ring-sky-400/25",
  disputed: "bg-rose-500/10 text-rose-300 ring-rose-400/30",
  stale: "bg-amber-400/10 text-amber-300 ring-amber-400/30",
  superseded: "bg-ink-700/60 text-ink-400 ring-ink-600",
  archived: "bg-ink-700/60 text-ink-400 ring-ink-600",
  possible_impact: "bg-amber-400/10 text-amber-300 ring-amber-400/30",
  needs_review: "bg-violet-400/10 text-violet-300 ring-violet-400/30",
  confirmed_impact: "bg-rose-500/10 text-rose-300 ring-rose-400/30",
  no_impact: "bg-ink-700/60 text-ink-300 ring-ink-600",
  resolved: "bg-lime-400/10 text-lime-300 ring-lime-400/30",
  synced: "bg-lime-400/10 text-lime-300 ring-lime-400/30",
  pending: "bg-sky-400/10 text-sky-300 ring-sky-400/25",
  error: "bg-rose-500/10 text-rose-300 ring-rose-400/30",
  active: "bg-lime-400/10 text-lime-300 ring-lime-400/30",
  revoked: "bg-rose-500/10 text-rose-300 ring-rose-400/30",
  disabled: "bg-ink-700/60 text-ink-300 ring-ink-600",
  analysed: "bg-ink-700/60 text-ink-300 ring-ink-600",
  failed: "bg-rose-500/10 text-rose-300 ring-rose-400/30",
  dead: "bg-rose-500/10 text-rose-300 ring-rose-400/30",
  success: "bg-lime-400/10 text-lime-300 ring-lime-400/30",
  denied: "bg-rose-500/10 text-rose-300 ring-rose-400/30",
  failure: "bg-amber-400/10 text-amber-300 ring-amber-400/30",
};

export function Badge({ status, children, title }: { status?: string; children?: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset", STATUS_STYLE[status ?? ""] ?? "bg-ink-800 text-ink-300 ring-ink-600")}>
      {status && ["verified", "synced", "resolved"].includes(status) && <span aria-hidden>●</span>}
      {children ?? status?.replace(/_/g, " ")}
    </span>
  );
}

/** Marks output that came from a language model, so it is never mistaken for git evidence. */
export function AiTag({ model, title }: { model?: string; title?: string }) {
  return (
    <span title={title ?? (model ? `Produced by ${model}` : "Produced by a language model")} className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-brand-violet/15 px-1.5 py-0.5 text-[11px] font-medium text-violet-200 ring-1 ring-inset ring-brand-violet/40">
      <span aria-hidden>✦</span>AI{model ? <span className="font-mono text-[10px] text-violet-300/80">{model}</span> : null}
    </span>
  );
}

const AI_VERDICT: Record<string, string> = { invalidated: "agrees: no longer true", review: "agrees: needs a look", unaffected: "disagrees: probably still true" };

/** Why a change affects a record, with the model's second opinion on git-raised flags. */
export function ImpactReason({ impact }: { impact: { kind: string; reason: string; evidence?: any } }) {
  const ai = impact.evidence?.ai;
  if (impact.kind === "semantic") {
    return <span className="flex flex-wrap items-start gap-1.5"><AiTag model={impact.evidence?.reviewer} /><span>{String(impact.reason).replace(/^Semantic review of [^:]+:\s*/, "")}</span></span>;
  }
  return (
    <>
      <span>{impact.reason}</span>
      {ai && (
        <span className="mt-1 flex flex-wrap items-start gap-1.5 text-[12px] text-violet-200/90">
          <AiTag model={ai.model} title={`Second opinion from ${ai.model}, confidence ${ai.confidence}`} />
          <span><b className="font-medium">{AI_VERDICT[ai.verdict] ?? ai.verdict}.</b> {ai.reason}</span>
        </span>
      )}
    </>
  );
}

export function TypeTag({ type }: { type: string }) {
  return <span className="rounded bg-ink-800 px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-wide text-ink-300">{type.replace(/_/g, " ")}</span>;
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-xl border border-ink-700/70 bg-ink-900/80", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-ink-700/60 px-4 py-2.5">
          <h2 className="text-[12px] font-semibold uppercase tracking-wider text-ink-300">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "warn" | "good" | "bad" }) {
  return (
    <div className="rounded-xl border border-ink-700/70 bg-ink-900/80 px-4 py-3">
      <div className="text-[11px] uppercase tracking-wider text-ink-400">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold tabular-nums", tone === "warn" && "text-amber-300", tone === "good" && "text-lime-300", tone === "bad" && "text-rose-300")}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-ink-400">{hint}</div>}
    </div>
  );
}

/** Pending state of the closest AsyncForm, so its submit button can show progress. */
const FormPending = createContext(false);

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent", className)} />;
}

/** Tracks a promise returned by an event handler; false again once it settles (or the component unmounts). */
function usePending() {
  const [pending, setPending] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const track = (r: unknown) => {
    if (!r || typeof (r as Promise<unknown>).then !== "function") return;
    setPending(true);
    (r as Promise<unknown>).then(
      () => alive.current && setPending(false),
      () => alive.current && setPending(false),
    );
  };
  return [pending, track] as const;
}

/**
 * A <form> whose async onSubmit disables its submit button and shows a spinner until it settles,
 * so a slow request gives feedback and cannot be sent twice.
 */
export function AsyncForm({ onSubmit, children, ...rest }: Omit<FormHTMLAttributes<HTMLFormElement>, "onSubmit"> & { onSubmit: (e: FormEvent<HTMLFormElement>) => unknown }) {
  const [pending, track] = usePending();
  return (
    <form
      {...rest}
      aria-busy={pending || undefined}
      onSubmit={(e) => {
        if (pending) {
          e.preventDefault();
          return;
        }
        track(onSubmit(e));
      }}
    >
      <FormPending.Provider value={pending}>{children}</FormPending.Provider>
    </form>
  );
}

export function Button({ children, onClick, type = "button", variant = "default", disabled, small, loading }: { children: ReactNode; onClick?: () => unknown; type?: "button" | "submit"; variant?: "default" | "primary" | "danger" | "ghost"; disabled?: boolean; small?: boolean; loading?: boolean }) {
  const [clicking, track] = usePending();
  const formPending = useContext(FormPending);
  const busy = !!loading || clicking || (type === "submit" && formPending);
  return (
    <button
      type={type}
      onClick={onClick ? () => track(onClick()) : undefined}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        busy && "disabled:cursor-wait disabled:opacity-80",
        small ? "px-2 py-1 text-[11.5px]" : "px-3 py-1.5 text-[12.5px]",
        variant === "primary" && "brand-gradient text-white shadow-[0_0_20px_-6px_rgba(25,211,255,0.6)] hover:brightness-110",
        variant === "default" && "border border-ink-600 bg-ink-800 text-ink-100 hover:border-ink-400",
        variant === "danger" && "border border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20",
        variant === "ghost" && "text-ink-300 hover:bg-ink-800 hover:text-ink-100",
      )}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11.5px] font-medium text-ink-300">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-400">{hint}</span>}
    </label>
  );
}

export const inputCls = "w-full rounded-lg border border-ink-600 bg-ink-850 px-2.5 py-1.5 text-[13px] text-ink-100 placeholder:text-ink-400 focus:border-brand-cyan focus:outline-none";
/** inputCls sized to its content, for inline filters and selects (w-full and w-auto together conflict). */
export const inputAutoCls = inputCls.replace("w-full", "w-auto");

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-6 text-ink-400">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-ink-600 border-t-brand-cyan" />
      {label}…
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-200">
      <span>{error.message}</span>
      {onRetry && <Button small variant="ghost" onClick={onRetry}>Retry</Button>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-ink-600 px-4 py-8 text-center">
      <div className="font-medium text-ink-200">{title}</div>
      {children && <div className="mt-1 text-ink-400">{children}</div>}
    </div>
  );
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-ink-700 text-[11px] uppercase tracking-wider text-ink-400">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-800">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className, mono }: { children?: ReactNode; className?: string; mono?: boolean }) {
  return <td className={cx("px-3 py-2 align-top", mono && "font-mono text-[12px]", className)}>{children}</td>;
}

export function PageHeader({ title, subtitle, actions, crumbs }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: Array<{ href: string; label: string }> }) {
  return (
    <div className="mb-5">
      {crumbs && (
        <nav className="mb-1 flex gap-1.5 text-[11.5px] text-ink-400">
          {crumbs.map((c, i) => (
            <span key={c.href} className="flex gap-1.5">
              <Link className="hover:text-ink-100" href={c.href}>{c.label}</Link>
              {i < crumbs.length - 1 && <span>/</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">{title}</h1>
          {subtitle && <p className="mt-0.5 text-ink-400">{subtitle}</p>}
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Mark({ size = 22 }: { size?: number }) {
  // Official SYNORA mark (assets/logo-mark.png, transparent background).
  return <span aria-hidden className="inline-block shrink-0" style={{ width: size, height: size, backgroundImage: "url(/logo-mark.png)", backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" }} />;
}
