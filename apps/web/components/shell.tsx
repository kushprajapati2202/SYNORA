"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, useApi } from "@/lib/api";
import { cx, Loading, Mark } from "./ui";
import { announceNavigation } from "./nav-progress";
import { TourProvider, useTour } from "./tour";

export interface Me {
  user: { id: string; email: string; displayName: string };
  /** Signed in as the shared public demo account. */
  demo?: boolean;
  organizations: Array<{ id: string; name: string; slug: string; role: string }>;
}

const MeCtx = createContext<{ me: Me; org: Me["organizations"][number] } | null>(null);
export function useOrg() {
  const v = useContext(MeCtx);
  if (!v) throw new Error("useOrg outside Shell");
  return v;
}

export function Shell({ orgId, children }: { orgId: string; children: ReactNode }) {
  const { data: me, error } = useApi<Me>("/api/me");
  const { data: unread, reload } = useApi<any[]>(`/api/orgs/${orgId}/notifications?unread=1`);
  const { data: projects } = useApi<any[]>(`/api/orgs/${orgId}/projects`);
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => void reload(), 30_000);
    return () => clearInterval(t);
  }, [reload]);

  if (error) return <div className="p-8 text-rose-300">{error.message}</div>;
  if (!me) return <div className="p-8"><Loading /></div>;
  const org = me.organizations.find((o) => o.id === orgId);
  if (!org) return <div className="p-8 text-ink-300">You are not a member of this organisation. <Link className="text-brand-cyan" href="/">Go back</Link></div>;

  const base = `/o/${orgId}`;
  const nav = [
    { href: base, label: "Overview", exact: true, tour: "nav-overview" },
    { href: `${base}/projects`, label: "Clients & projects", tour: "nav-projects" },
    { href: `${base}/agents`, label: "AI agents", tour: "nav-agents" },
    { href: `${base}/members`, label: "Team & permissions", tour: "nav-members" },
    { href: `${base}/notifications`, label: "Notifications", count: unread?.length, tour: "nav-notifications" },
    ...(org.role !== "member" ? [{ href: `${base}/audit`, label: "Audit log", tour: "nav-audit" }] : []),
  ];
  const activeProjects = (projects ?? []).filter((p) => p.status === "active");
  const projectMatch = /^\/o\/[^/]+\/p\/([^/]+)/.exec(path);
  // The tour walks through the project you are in, otherwise the first active project.
  const tourProject = projectMatch?.[1] ?? activeProjects[0]?.id;

  return (
    <MeCtx.Provider value={{ me, org }}>
      <TourProvider orgId={orgId} projectId={tourProject} autoStart={Boolean(me.demo) && projects !== null}>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-ink-800 bg-ink-900/70">
          <div className="flex items-center gap-2 px-4 py-4">
            <Mark size={26} />
            <div className="leading-tight">
              <div className="text-[13px] font-bold tracking-[0.18em] text-white">SYNORA</div>
              <div className="text-[10.5px] uppercase tracking-wider text-ink-400">DevMemory</div>
            </div>
          </div>
          <div className="px-3">
            <label className="sr-only" htmlFor="org-switch">Organisation</label>
            <select
              id="org-switch"
              data-tour="org"
              value={orgId}
              onChange={(e) => {
                announceNavigation();
                router.push(e.target.value === "__new" ? "/onboarding" : `/o/${e.target.value}`);
              }}
              className="w-full rounded-lg border border-ink-700 bg-ink-850 px-2 py-1.5 text-[12.5px] text-ink-100"
            >
              {me.organizations.map((o) => (
                <option key={o.id} value={o.id}>{o.name} · {o.role}</option>
              ))}
              <option value="__new">+ New organisation</option>
            </select>
          </div>
          <nav className="mt-4 flex flex-col gap-0.5 px-2" aria-label="Workspace">
            {nav.map((n) => {
              const active = n.exact ? path === n.href : path.startsWith(n.href);
              return (
                <Link key={n.href} href={n.href} data-tour={n.tour} className={cx("flex items-center justify-between rounded-md px-2.5 py-1.5 text-ink-300 hover:bg-ink-800 hover:text-white", active && "bg-ink-800 text-white")}>
                  {n.label}
                  {!!n.count && <span className="rounded-full bg-brand-cyan/20 px-1.5 text-[10.5px] text-brand-cyan">{n.count}</span>}
                </Link>
              );
            })}
          </nav>
          <div className="mt-5 px-4 text-[10.5px] font-semibold uppercase tracking-wider text-ink-400">Projects</div>
          <nav className="scroll-thin mt-1 flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3" aria-label="Projects">
            {activeProjects.map((p) => (
              <Link key={p.id} href={`${base}/p/${p.id}`} className={cx("truncate rounded-md px-2.5 py-1.5 text-ink-300 hover:bg-ink-800 hover:text-white", projectMatch?.[1] === p.id && "bg-ink-800 text-white")}>
                <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full brand-gradient align-middle" />
                {p.name}
              </Link>
            ))}
            {projects && !projects.length && <span className="px-2.5 text-ink-400">No projects yet</span>}
          </nav>
          <TourButton />
          <div className="border-t border-ink-800 px-4 py-3">
            <Link href="/settings" className="block truncate font-medium text-ink-100 hover:text-brand-cyan">{me.user.displayName}</Link>
            <div className="truncate text-[11px] text-ink-400">{me.user.email}</div>
            <button
              className="mt-1 text-[11.5px] text-ink-400 hover:text-white"
              onClick={async () => {
                await api("/api/auth/logout", { method: "POST", body: {} });
                location.href = "/login";
              }}
            >
              Sign out
            </button>
          </div>
        </aside>
        <main className="grid-bg min-w-0 flex-1 px-8 py-6">
          {me.demo && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-cyan/40 bg-brand-cyan/10 px-4 py-2.5 text-[13px] text-ink-100">
              <span>You are exploring a <b>shared demo workspace</b> with sample data. Changes are visible to other visitors.</span>
              <span className="flex gap-3">
                <Link className="font-medium text-brand-cyan hover:underline" href="/signup">Create your own workspace</Link>
                <Link className="text-ink-300 hover:text-white" href="/login">Sign in</Link>
              </span>
            </div>
          )}
          {children}
        </main>
      </div>
      </TourProvider>
    </MeCtx.Provider>
  );
}

function TourButton() {
  const { start, active } = useTour();
  return (
    <div className="px-3 pb-3">
      <button
        onClick={start}
        disabled={active}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-brand-cyan/40 bg-brand-cyan/10 px-2 py-1.5 text-[12.5px] font-medium text-brand-cyan hover:bg-brand-cyan/20 disabled:opacity-50"
      >
        <span aria-hidden>▶</span> Take the product tour
      </button>
    </div>
  );
}

export function ProjectTabs({ orgId, projectId }: { orgId: string; projectId: string }) {
  const path = usePathname();
  const base = `/o/${orgId}/p/${projectId}`;
  const tabs = [
    { href: base, label: "Overview", exact: true, tour: "tab-overview" },
    { href: `${base}/memory`, label: "Memory explorer", tour: "tab-memory" },
    { href: `${base}/changes`, label: "Change timeline", tour: "tab-changes" },
    { href: `${base}/review`, label: "Impact review", tour: "tab-review" },
    { href: `${base}/context`, label: "Context preview", tour: "tab-context" },
    { href: `${base}/repositories`, label: "Repositories", tour: "tab-repositories" },
    { href: `${base}/irys`, label: "Irys sync", tour: "tab-irys" },
    { href: `${base}/settings`, label: "Settings", tour: "tab-settings" },
  ];
  return (
    <div className="scroll-thin mb-5 flex gap-1 overflow-x-auto border-b border-ink-800">
      {tabs.map((t) => {
        const active = t.exact ? path === t.href : path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} data-tour={t.tour} className={cx("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-ink-400 hover:text-white", active ? "border-brand-cyan text-white" : "border-transparent")}>
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

export function useProject(orgId: string, projectId: string) {
  return useApi<any>(`/api/orgs/${orgId}/projects/${projectId}`);
}

export function AuthFrame({ children, title, subtitle }: { children: ReactNode; title: string; subtitle?: string }) {
  const [year] = useState(() => new Date().getFullYear());
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-black lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(99,102,241,0.28),transparent_60%)]" />
        <div
          aria-hidden
          className="absolute left-1/2 top-[42%] h-[46%] w-[46%] -translate-x-1/2 -translate-y-1/2 bg-contain bg-center bg-no-repeat drop-shadow-[0_0_60px_rgba(56,189,248,0.45)]"
          style={{ backgroundImage: "url(/logo-mark.png)" }}
        />
        <div className="absolute inset-x-0 bottom-0 p-10">
          <div className="text-[13px] font-bold tracking-[0.3em] text-white">SYNORA</div>
          <p className="mt-2 max-w-md text-lg text-ink-100">Your team changes. Your AI tools change. Your project intelligence does not have to start from zero.</p>
          <p className="mt-6 text-[11px] text-ink-400">© {year} SYNORA DevMemory</p>
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <Mark size={28} />
            <span className="font-bold tracking-[0.2em]">SYNORA</span>
          </div>
          <h1 className="text-2xl font-semibold text-white">{title}</h1>
          {subtitle && <p className="mt-1 text-ink-400">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
