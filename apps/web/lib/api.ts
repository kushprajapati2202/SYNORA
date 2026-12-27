"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
  }
}

let entering: Promise<void> | null = null;
/**
 * Signed-out visitor outside the auth pages: open the public demo workspace when the server
 * offers one (hackathon / judging), otherwise go to sign-in. Runs once even if many requests 401.
 */
function enterDemoOrLogin() {
  entering ??= (async () => {
    const toLogin = () => (location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    try {
      const st = await fetch("/api/auth/demo", { credentials: "same-origin", cache: "no-store" }).then((r) => r.json());
      if (!st?.enabled) return void toLogin();
      const r = await fetch("/api/auth/demo", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", credentials: "same-origin" });
      if (!r.ok) return void toLogin();
      location.reload();
    } catch {
      toLogin();
    }
  })();
  return entering;
}

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
    cache: "no-store",
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/login") && !location.pathname.startsWith("/signup") && !location.pathname.startsWith("/invite")) {
      void enterDemoOrLogin();
    }
    const details = json?.details;
    const detailMsg = Array.isArray(details) ? details.map((d: any) => `${d.path ? d.path + ": " : ""}${d.message}`).join("; ") : "";
    throw new ApiError(res.status, json?.error ?? "error", detailMsg || json?.message || res.statusText, details);
  }
  return json as T;
}

export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (n === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError(e as Error);
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.max(s, 0)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export const shortSha = (s?: string | null) => (s ? s.slice(0, 7) : "—");
