/**
 * Deterministic repository analysis (PRD §14.1). No LLM is the source of truth:
 * everything here is explainable from file paths and diff text.
 */
import type { ChangedFile } from "./repo-provider.js";

export type FileCategory = "api_route" | "api_schema" | "db_migration" | "db_model" | "frontend" | "test" | "ci" | "config" | "docs" | "source" | "other";

const RULES: Array<[FileCategory, RegExp]> = [
  ["ci", /^\.github\/workflows\/|^\.gitlab-ci|^\.circleci\//],
  ["test", /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py)$|^test_.*\.py$/i],
  ["docs", /\.(md|mdx|rst|adoc)$|(^|\/)docs?\//i],
  ["db_migration", /(^|\/)migrations?\/|\.sql$|(^|\/)alembic\//i],
  ["db_model", /(^|\/)(models?|entities|entity)\/|schema\.prisma$|(^|\/)db\/schema|\.model\.[a-z]+$|\.entity\.[a-z]+$/i],
  ["api_schema", /openapi|swagger|\.proto$|\.graphql$|(^|\/)(schemas?|dto|dtos|contracts?)\/|\.schema\.[a-z]+$|\.dto\.[a-z]+$/i],
  ["api_route", /(^|\/)(routes?|controllers?|handlers?|endpoints?|api)\/|\.(controller|route|routes|router|handler)\.[a-z]+$|(^|\/)app\/api\/.*route\.[jt]s$/i],
  ["frontend", /\.(tsx|jsx|vue|svelte|css|scss)$|(^|\/)(components?|pages|views|frontend|client|ui|hooks)\//i],
  ["config", /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle|Dockerfile|docker-compose\.ya?ml|tsconfig.*\.json|\.env\.example)$|\.(ya?ml|toml|ini)$/i],
  ["source", /\.(ts|js|mjs|cjs|py|go|rb|java|kt|rs|cs|php|swift|scala)$/i],
];

export function classifyFile(path: string): FileCategory {
  for (const [cat, re] of RULES) if (re.test(path)) return cat;
  return "other";
}

export const SENSITIVE_CATEGORIES: ReadonlySet<FileCategory> = new Set(["api_route", "api_schema", "db_migration", "db_model"]);

export interface PatchSignals {
  removedKeys: string[];
  addedKeys: string[];
  removedRoutes: string[];
  addedRoutes: string[];
}

const KEY_RE = /(?:^|[\s{,(])["']?([A-Za-z_][A-Za-z0-9_]{1,60})["']?\s*[:=](?![:=])/g;
const ROUTE_RE = /["'`](\/[A-Za-z0-9_\-/:{}.]{2,120})["'`]/g;
const NOISE = new Set(["const", "let", "var", "return", "type", "interface", "export", "import", "default", "case", "http", "https", "true", "false", "null", "undefined", "this", "self", "async", "await", "function", "class", "new", "else", "then"]);

function collect(lines: string[], re: RegExp): Set<string> {
  const out = new Set<string>();
  for (const line of lines) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) if (!NOISE.has(m[1]!)) out.add(m[1]!);
  }
  return out;
}

/**
 * Extract field/route names that disappeared or appeared in a diff. A key that
 * exists only on '-' lines is treated as removed or renamed, e.g.
 * `status: p.state` → `paymentStatus: p.state` yields removed=[status].
 */
export function extractPatchSignals(files: ChangedFile[]): PatchSignals {
  const removed: string[] = [];
  const added: string[] = [];
  for (const f of files) {
    if (!f.patch || f.binary) continue;
    for (const line of f.patch.split("\n")) {
      if (line.startsWith("---") || line.startsWith("+++")) continue;
      if (line.startsWith("-")) removed.push(line.slice(1));
      else if (line.startsWith("+")) added.push(line.slice(1));
    }
  }
  const rk = collect(removed, KEY_RE);
  const ak = collect(added, KEY_RE);
  const rr = collect(removed, ROUTE_RE);
  const ar = collect(added, ROUTE_RE);
  return {
    removedKeys: [...rk].filter((k) => !ak.has(k)).slice(0, 30),
    addedKeys: [...ak].filter((k) => !rk.has(k)).slice(0, 30),
    removedRoutes: [...rr].filter((r) => !ar.has(r)).slice(0, 20),
    addedRoutes: [...ar].filter((r) => !rr.has(r)).slice(0, 20),
  };
}

/** Whole-word, case-sensitive mention check against a knowledge record's text. */
export function mentionedIdentifiers(text: string, identifiers: string[]): string[] {
  return identifiers.filter((id) => {
    if (id.startsWith("/")) return text.includes(id);
    return new RegExp(`(^|[^A-Za-z0-9_])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9_]|$)`).test(text);
  });
}

// ── Initial repository scan helpers (FR-10) ──────────────────────────

const LANG_EXT: Record<string, string> = { ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", py: "Python", go: "Go", rb: "Ruby", java: "Java", kt: "Kotlin", rs: "Rust", cs: "C#", php: "PHP", swift: "Swift", vue: "Vue", svelte: "Svelte", sql: "SQL" };

export function detectLanguages(files: string[]): Array<{ language: string; files: number }> {
  const counts = new Map<string, number>();
  for (const f of files) {
    const lang = LANG_EXT[f.split(".").pop()?.toLowerCase() ?? ""];
    if (lang) counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([language, files]) => ({ language, files }));
}

const FRAMEWORKS: Array<[string, string]> = [
  ["next", "Next.js"], ["react", "React"], ["vue", "Vue"], ["svelte", "Svelte"], ["@angular/core", "Angular"],
  ["express", "Express"], ["fastify", "Fastify"], ["@nestjs/core", "NestJS"], ["koa", "Koa"], ["hono", "Hono"],
  ["prisma", "Prisma"], ["@prisma/client", "Prisma"], ["drizzle-orm", "Drizzle"], ["typeorm", "TypeORM"], ["sequelize", "Sequelize"], ["mongoose", "Mongoose"],
  ["pg", "PostgreSQL client"], ["mysql2", "MySQL client"], ["redis", "Redis"], ["ioredis", "Redis"],
  ["stripe", "Stripe"], ["razorpay", "Razorpay"], ["jest", "Jest"], ["vitest", "Vitest"], ["mocha", "Mocha"], ["@playwright/test", "Playwright"],
  ["tailwindcss", "Tailwind CSS"], ["zod", "Zod"],
];
const PY_FRAMEWORKS: Array<[RegExp, string]> = [[/^django/i, "Django"], [/^fastapi/i, "FastAPI"], [/^flask/i, "Flask"], [/^sqlalchemy/i, "SQLAlchemy"], [/^pytest/i, "pytest"]];

export interface ManifestInfo {
  frameworks: string[];
  dependencies: string[];
  scripts: Record<string, string>;
  packageManager: string | null;
}

export function parseManifests(manifests: Record<string, string>): ManifestInfo {
  const frameworks = new Set<string>();
  const deps = new Set<string>();
  let scripts: Record<string, string> = {};
  let packageManager: string | null = null;
  for (const [path, text] of Object.entries(manifests)) {
    const name = path.split("/").pop();
    if (name === "package.json") {
      try {
        const j = JSON.parse(text);
        const all = { ...(j.dependencies ?? {}), ...(j.devDependencies ?? {}) };
        for (const d of Object.keys(all)) deps.add(d);
        for (const [dep, fw] of FRAMEWORKS) if (dep in all) frameworks.add(fw);
        if (path === "package.json") scripts = Object.fromEntries(Object.entries(j.scripts ?? {}).filter(([, v]) => typeof v === "string").slice(0, 20)) as Record<string, string>;
        packageManager ??= typeof j.packageManager === "string" ? j.packageManager.split("@")[0] : "npm";
      } catch {
        /* malformed manifest: ignore */
      }
    } else if (name === "requirements.txt" || name === "pyproject.toml") {
      packageManager ??= name === "pyproject.toml" ? "poetry/pip" : "pip";
      for (const line of text.split("\n")) {
        const dep = line.trim().split(/[=<>~\s\[;"]/)[0];
        if (!dep || dep.startsWith("#") || dep.startsWith("[")) continue;
        deps.add(dep);
        for (const [re, fw] of PY_FRAMEWORKS) if (re.test(dep)) frameworks.add(fw);
      }
    } else if (name === "go.mod") {
      packageManager ??= "go modules";
      frameworks.add("Go modules");
    }
  }
  return { frameworks: [...frameworks], dependencies: [...deps].slice(0, 80), scripts, packageManager };
}

export interface DetectedRoute {
  method: string;
  path: string;
  file: string;
  responseFields: string[];
}

const ROUTE_PATTERNS: RegExp[] = [
  /\b(?:router|app|server|fastify|api)\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/gi, // Express/Fastify/Koa
  /@(?:app|router|api)\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']/gi, // FastAPI
  /@(Get|Post|Put|Patch|Delete)\(\s*["']([^"']*)["']\s*\)/g, // NestJS method decorators
];

/** Heuristic route detection with response keys from the handler body. */
export function detectRoutes(file: string, text: string): DetectedRoute[] {
  const out: DetectedRoute[] = [];
  const nextApp = /(^|\/)app\/(.*\/)?api\/(.+)\/route\.[jt]s$/.exec(file);
  if (nextApp) {
    for (const m of text.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) {
      out.push({ method: m[1]!, path: "/api/" + nextApp[3], file, responseFields: [] });
    }
  }
  for (const re of ROUTE_PATTERNS) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      if (!m[2]!.startsWith("/") && m[2] !== "") continue;
      const start = m.index ?? 0;
      const body = text.slice(start, start + 2_500);
      const next = body.slice(10).search(/\b(?:router|app|server|fastify|api)\.(get|post|put|patch|delete)\(/i);
      const handler = next > 0 ? body.slice(0, next + 10) : body;
      const fields = new Set<string>();
      for (const j of handler.matchAll(/(?:\.json|\.send|return)\(?\s*\{([^{}]{0,800})\}/g)) {
        for (const k of j[1]!.matchAll(/(?:^|[,{\s])["']?([A-Za-z_][A-Za-z0-9_]*)["']?\s*(?::|,|$)/g)) if (!NOISE.has(k[1]!)) fields.add(k[1]!);
      }
      out.push({ method: m[1]!.toUpperCase(), path: m[2] || "/", file, responseFields: [...fields].slice(0, 30) });
    }
  }
  const seen = new Set<string>();
  return out.filter((r) => (seen.has(r.method + r.path) ? false : (seen.add(r.method + r.path), true)));
}

export function topLevelModules(files: string[]): Array<{ dir: string; files: number }> {
  const counts = new Map<string, number>();
  for (const f of files) {
    const parts = f.split("/");
    if (parts.length < 2) continue;
    const top = ["src", "app", "apps", "packages", "lib", "services"].includes(parts[0]!) && parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0]!;
    if (/^(\.|node_modules|dist|build|vendor|coverage)/.test(top)) continue;
    counts.set(top, (counts.get(top) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([dir, files]) => ({ dir, files }));
}

/** Config key names only — values are never read or stored. */
export function configKeys(envExample: string): string[] {
  return envExample
    .split("\n")
    .map((l) => /^\s*([A-Z][A-Z0-9_]{1,60})\s*=/.exec(l)?.[1])
    .filter((k): k is string => !!k)
    .slice(0, 60);
}
