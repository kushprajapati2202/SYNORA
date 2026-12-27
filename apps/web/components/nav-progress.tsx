"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const NAVIGATE_EVENT = "dm:navigate";

/** Call before router.push so the progress bar shows for navigations that are not link clicks. */
export function announceNavigation() {
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/**
 * A thin bar at the top of the window from the moment an internal link is clicked until the new page
 * is on screen, so a slow navigation never looks like a click that did nothing.
 */
export function NavProgress() {
  const path = usePathname();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const timers = useRef<number[]>([]);
  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      clear();
      setState("loading");
      // Never leave the bar stuck if the navigation is abandoned.
      timers.current.push(window.setTimeout(() => setState("idle"), 20_000));
    };
    // Programmatic navigation (router.push) announces itself with this event.
    const onNavigate = () => {
      clear();
      setState("loading");
      timers.current.push(window.setTimeout(() => setState("idle"), 20_000));
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener(NAVIGATE_EVENT, onNavigate);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(NAVIGATE_EVENT, onNavigate);
    };
  }, []);

  useEffect(() => {
    setState((s) => {
      if (s !== "loading") return s;
      clear();
      timers.current.push(window.setTimeout(() => setState("idle"), 300));
      return "done";
    });
  }, [path]);

  if (state === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[200] h-0.5">
      <div
        className="brand-gradient h-full shadow-[0_0_10px_rgba(25,211,255,0.7)]"
        style={
          state === "loading"
            ? { width: "85%", animation: "nav-progress 8s cubic-bezier(0.1, 0.7, 0.2, 1)" }
            : { width: "100%", opacity: 0, transition: "opacity 300ms ease 100ms" }
        }
      />
    </div>
  );
}
