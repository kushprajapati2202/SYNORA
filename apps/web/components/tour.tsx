"use client";
/**
 * Guided product tour. Walks a visitor through the dashboard (sidebar → a project's tabs → agents,
 * team, audit), navigating between pages and spotlighting elements marked with data-tour="…".
 * Starts automatically on a demo visitor's first visit; anyone can restart it from the sidebar.
 */
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { announceNavigation } from "./nav-progress";

interface Step {
  title: string;
  body: ReactNode;
  /** data-tour value to spotlight; omitted = centred card. */
  target?: string;
  /** Page the step belongs to; the tour navigates there first. */
  path?: (ids: { orgId: string; projectId?: string }) => string | null;
}

const org = ({ orgId }: { orgId: string }) => `/o/${orgId}`;
const proj = (sub = "") => ({ orgId, projectId }: { orgId: string; projectId?: string }) => (projectId ? `/o/${orgId}/p/${projectId}${sub}` : null);

const STEPS: Step[] = [
  {
    title: "Welcome to DevMemory",
    body: (
      <>
        <p>DevMemory is shared project memory for a team and all of its AI coding agents — Claude Code, Codex, Cursor or any MCP client.</p>
        <p className="mt-2">Agents record what they learn, people verify it, and every git push checks whether that knowledge is still true.</p>
        <p className="mt-2 text-ink-400">This two-minute tour uses a sample software agency, <b>Acme Agency</b>.</p>
      </>
    ),
    path: org,
  },
  {
    title: "Organisations and clients",
    body: <p>An agency works for many clients. Each organisation, client and project is isolated in the database itself (row-level security), so one client's knowledge never reaches another client's agents.</p>,
    target: "org",
    path: org,
  },
  {
    title: "Clients & projects",
    body: <p>Projects are grouped by client. Access is granted per project, and a restricted project is invisible to anyone without a grant — people and agents alike.</p>,
    target: "nav-projects",
    path: org,
  },
  {
    title: "A project's memory",
    body: <p>Let's open a project. Each one has its own memory, change timeline, review queue and agent context.</p>,
    target: "tab-overview",
    path: proj(),
  },
  {
    title: "Memory explorer",
    body: (
      <>
        <p>Decisions, API contracts, implementations, client answers and unfinished work — each with a <b>trust state</b> and its source.</p>
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-ink-300">
          <li><b>reported</b> — an agent or person said it</li>
          <li><b>verified</b> — git or a human confirmed it</li>
          <li><b>stale</b> — a later commit made it untrue</li>
          <li><b>disputed</b> — two sources disagree</li>
        </ul>
        <p className="mt-2 text-ink-400">Agents can report knowledge but can never mark their own claims verified.</p>
      </>
    ),
    target: "tab-memory",
    path: proj("/memory"),
  },
  {
    title: "Change timeline",
    body: <p>Every push is analysed. When a commit renames a field, drops a column or deletes a file, the knowledge that cited it is marked <b>stale</b> or flagged for review — before an agent relies on it.</p>,
    target: "tab-changes",
    path: proj("/changes"),
  },
  {
    title: "Impact review",
    body: <p>Uncertain impacts land here. A project lead confirms each one or marks it as no impact. Decisions and client answers are never invalidated automatically — a person decides.</p>,
    target: "tab-review",
    path: proj("/review"),
  },
  {
    title: "Context preview",
    body: <p>This is exactly what an agent receives when it starts a task: the relevant facts for the files and question at hand, with stale knowledge withheld or clearly marked. Try a question here.</p>,
    target: "tab-context",
    path: proj("/context"),
  },
  {
    title: "Irys sync",
    body: <p>Every knowledge version is also written to the Irys Stateful Swarms Blackboard, giving a durable, append-only history of what the team knew and when.</p>,
    target: "tab-irys",
    path: proj("/irys"),
  },
  {
    title: "Connect your AI agents",
    body: (
      <>
        <p>One command connects an agent over MCP. The developer signs in, picks projects, and the agent never gets more access than that developer has.</p>
        <code className="mt-2 block rounded bg-ink-950 px-2 py-1 text-[11.5px] text-brand-cyan">claude mcp add --transport http devmemory {typeof window !== "undefined" ? `${location.origin}/mcp` : "<url>/mcp"}</code>
      </>
    ),
    target: "nav-agents",
    path: (ids) => `/o/${ids.orgId}/agents`,
  },
  {
    title: "Team & permissions",
    body: <p>Organisation roles and per-project roles decide who can read, record, verify and review knowledge.</p>,
    target: "nav-members",
    path: (ids) => `/o/${ids.orgId}/members`,
  },
  {
    title: "Audit log",
    body: <p>Every read and write by a person or an agent is recorded — including denied attempts — so you can see exactly which agent used which knowledge.</p>,
    target: "nav-audit",
    path: (ids) => `/o/${ids.orgId}/audit`,
  },
  {
    title: "You're all set",
    body: (
      <>
        <p>Things to try next:</p>
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-ink-300">
          <li>Open a <b>stale</b> record in the Memory explorer and see which commit invalidated it.</li>
          <li>Confirm or dismiss an impact in <b>Impact review</b>.</li>
          <li>Connect your own Claude Code with the command from <b>AI agents</b>.</li>
        </ul>
        <p className="mt-2 text-ink-400">You can restart this tour any time from the sidebar.</p>
      </>
    ),
  },
];

const STORE = "dm:tour"; // sessionStorage: current step while a tour runs
export const TOUR_SEEN = "dm:tour:seen"; // localStorage: finished or skipped once

const TourCtx = createContext<{ start: () => void; active: boolean }>({ start: () => {}, active: false });
export const useTour = () => useContext(TourCtx);

export function TourProvider({ orgId, projectId, autoStart, children }: { orgId: string; projectId?: string; autoStart: boolean; children: ReactNode }) {
  const [step, setStep] = useState<number | null>(null);
  const router = useRouter();
  const path = usePathname();

  // Resume a running tour after a reload, or start once for first-time demo visitors.
  useEffect(() => {
    const saved = sessionStorage.getItem(STORE);
    if (saved !== null) setStep(Math.min(Number(saved) || 0, STEPS.length - 1));
    else if (autoStart && !localStorage.getItem(TOUR_SEEN)) setStep(0);
  }, [autoStart]);

  useEffect(() => {
    if (step === null) sessionStorage.removeItem(STORE);
    else sessionStorage.setItem(STORE, String(step));
  }, [step]);

  const ids = useMemo(() => ({ orgId, projectId }), [orgId, projectId]);
  // Steps that need a project are skipped when the organisation has none.
  const usable = useCallback((i: number) => !STEPS[i]!.path || STEPS[i]!.path!(ids) !== null, [ids]);
  const go = useCallback(
    (from: number, dir: 1 | -1) => {
      let i = from + dir;
      while (i >= 0 && i < STEPS.length && !usable(i)) i += dir;
      if (i < 0) return;
      if (i >= STEPS.length) return finish();
      setStep(i);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [usable],
  );
  const finish = () => {
    localStorage.setItem(TOUR_SEEN, "1");
    setStep(null);
  };

  const current = step === null ? null : STEPS[step]!;
  const want = current?.path?.(ids) ?? null;
  useEffect(() => {
    if (want && path !== want) {
      announceNavigation();
      router.push(want);
    }
  }, [want, path, router]);

  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight") go(step, 1);
      else if (e.key === "ArrowLeft") go(step, -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, go]);

  const ctx = useMemo(() => ({ start: () => setStep(0), active: step !== null }), [step]);
  const total = STEPS.filter((_, i) => usable(i)).length;
  const position = step === null ? 0 : STEPS.slice(0, step + 1).filter((_, i) => usable(i)).length;

  return (
    <TourCtx.Provider value={ctx}>
      {children}
      {current && (
        <TourOverlay
          key={step}
          step={current}
          ready={!want || path === want}
          position={position}
          total={total}
          onBack={step! > 0 ? () => go(step!, -1) : undefined}
          onNext={() => go(step!, 1)}
          onSkip={finish}
          last={position === total}
        />
      )}
    </TourCtx.Provider>
  );
}

function TourOverlay({ step, ready, position, total, onBack, onNext, onSkip, last }: { step: Step; ready: boolean; position: number; total: number; onBack?: () => void; onNext: () => void; onSkip: () => void; last: boolean }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [vp, setVp] = useState({ w: 1280, h: 800 });

  // Wait for the target to render on the new page, then keep the spotlight on it.
  useLayoutEffect(() => {
    setRect(null);
    if (!ready || !step.target) return;
    let el: Element | null = null;
    let tries = 0;
    const measure = () => {
      if (el) setRect(el.getBoundingClientRect());
      setVp({ w: window.innerWidth, h: window.innerHeight });
    };
    const find = setInterval(() => {
      el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el || ++tries > 40) {
        clearInterval(find);
        if (el) {
          el.scrollIntoView({ block: "nearest", inline: "nearest" });
          measure();
        }
      }
    }, 75);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearInterval(find);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [ready, step.target]);
  useEffect(() => setVp({ w: window.innerWidth, h: window.innerHeight }), []);

  const pad = 6;
  const W = 360;
  let card: React.CSSProperties;
  if (rect) {
    // Prefer the right of the target (sidebar), else below it (tabs), clamped to the viewport.
    const right = rect.right + pad + 14;
    const left = right + W < vp.w ? right : Math.min(Math.max(12, rect.left), vp.w - W - 12);
    const top = right + W < vp.w ? Math.min(Math.max(12, rect.top - 8), vp.h - 300) : Math.min(rect.bottom + pad + 12, vp.h - 300);
    card = { position: "fixed", left, top, width: W };
  } else {
    card = { position: "fixed", left: "50%", top: "50%", transform: "translate(-50%, -50%)", width: 420 };
  }

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div
          className="pointer-events-none fixed rounded-lg ring-2 ring-brand-cyan transition-all duration-200"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: "0 0 0 9999px rgba(5,8,20,0.72)" }}
        />
      ) : (
        <div className="fixed inset-0 bg-[rgba(5,8,20,0.72)]" />
      )}
      <div style={card} className="rounded-xl border border-ink-700 bg-ink-900 p-5 text-[13.5px] leading-relaxed text-ink-100 shadow-2xl">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-brand-cyan">
          Tour · {position} of {total}
        </div>
        <h2 id="tour-title" className="mb-2 text-[16px] font-semibold text-white">{step.title}</h2>
        <div aria-live="polite">{step.body}</div>
        <div className="mt-4 h-1 overflow-hidden rounded bg-ink-800">
          <div className="h-full brand-gradient transition-all" style={{ width: `${(position / total) * 100}%` }} />
        </div>
        <div className="mt-4 flex items-center justify-between">
          <button className="text-[12.5px] text-ink-400 hover:text-white" onClick={onSkip}>{last ? "Close" : "Skip tour"}</button>
          <div className="flex gap-2">
            {onBack && <button className="rounded-md border border-ink-700 px-3 py-1.5 text-[12.5px] text-ink-100 hover:bg-ink-800" onClick={onBack}>Back</button>}
            <button autoFocus className="rounded-md bg-brand-cyan px-3 py-1.5 text-[12.5px] font-semibold text-ink-950 hover:opacity-90" onClick={onNext}>
              {last ? "Finish" : position === 1 ? "Start tour" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
