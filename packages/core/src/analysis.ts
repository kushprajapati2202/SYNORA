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
  /** Request inputs the handler stopped reading (`req.body.amount`, `const { a } = req.query`). */
  removedRequestFields: string[];
  addedRequestFields: string[];
  /** Columns and tables a migration renamed or dropped, or a schema file no longer defines. */
  removedColumns: string[];
  addedColumns: string[];
  /** For every removed identifier above, the files it was removed from. */
  origins: Record<string, string[]>;
  /** For every added identifier above, the files it was added to. */
  addedOrigins: Record<string, string[]>;
}

const KEY_RE = /(?:^|[\s{,(])["']?([A-Za-z_][A-Za-z0-9_]{1,60})["']?\s*[:=](?![:=])/g;
const ROUTE_RE = /["'`](\/[A-Za-z0-9_\-/:{}.]{2,120})["'`]/g;
const NOISE = new Set(["const", "let", "var", "return", "type", "interface", "export", "import", "default", "case", "http", "https", "true", "false", "null", "undefined", "this", "self", "async", "await", "function", "class", "new", "else", "then"]);
/** A name that a declaration introduces is a local variable, not a field: `const payment = …`, `let x: T = …`. */
const DECL_BEFORE = /(?:^|[^A-Za-z0-9_$.])(?:const|let|var|function|class|def|val|for\s*\(\s*(?:const|let|var))\s+$/;
const REQUEST_MEMBER_RE = /\b(?:req|request|ctx\.request|ctx)\??\.(?:body|query|params)\??\.([A-Za-z_][A-Za-z0-9_]{0,60})\b/g;
const REQUEST_DESTRUCTURE_RE = /\{([^{}]{1,400})\}\s*=\s*(?:await\s+)?(?:req|request|ctx\.request|ctx)\.(?:body|query|params)\b/g;
const SQL_TYPES = "integer|int|int2|int4|int8|bigint|smallint|text|varchar|character|char|uuid|boolean|bool|timestamp|timestamptz|date|time|numeric|decimal|json|jsonb|serial|bigserial|real|double|float|money|bytea|citext|inet";
const SQL_COLUMN_DEF_RE = new RegExp(`(?:^|[(,])\\s*"?([a-z_][a-z0-9_]{0,62})"?\\s+(?:${SQL_TYPES})\\b`, "gi");
const SQL_KEYWORDS = new Set(["primary", "foreign", "constraint", "unique", "check", "references", "key", "index", "create", "table", "alter", "add", "drop", "column"]);

function collect(lines: string[], re: RegExp, skipDeclarations = false): Set<string> {
  const out = new Set<string>();
  for (const line of lines) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const name = m[1]!;
      if (NOISE.has(name)) continue;
      if (skipDeclarations && DECL_BEFORE.test(line.slice(0, m.index + m[0].indexOf(name)))) continue;
      out.add(name);
    }
  }
  return out;
}

function requestFields(lines: string[]): Set<string> {
  const out = collect(lines, REQUEST_MEMBER_RE);
  for (const line of lines) {
    REQUEST_DESTRUCTURE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = REQUEST_DESTRUCTURE_RE.exec(line))) {
      for (const part of m[1]!.split(",")) {
        const name = part.trim().replace(/^\.\.\./, "").split(/[:=\s]/)[0]!;
        if (/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(name)) out.add(name);
      }
    }
  }
  return out;
}

/**
 * Schema changes in SQL and migration code. A migration states a removal on a line it adds
 * (`ALTER TABLE orders RENAME COLUMN total TO total_paise`), so statements are read from
 * added lines. Column definitions are compared between removed and added lines, which
 * catches a schema file edited in place.
 */
function schemaSignals(removed: string[], added: string[], isSql: boolean) {
  const gone = new Set<string>();
  const born = new Set<string>();
  const all = (line: string, re: RegExp) => [...line.matchAll(re)];
  for (const line of added) {
    for (const m of all(line, /\brename\s+column\s+"?(\w+)"?\s+to\s+"?(\w+)"?/gi)) (gone.add(m[1]!), born.add(m[2]!));
    for (const m of all(line, /\bdrop\s+column\s+(?:if\s+exists\s+)?"?(\w+)"?/gi)) gone.add(m[1]!);
    for (const m of all(line, /\badd\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?"?(\w+)"?\s+(?:\w+)/gi)) if (!SQL_KEYWORDS.has(m[1]!.toLowerCase())) born.add(m[1]!);
    for (const m of all(line, /\balter\s+table\s+(?:if\s+exists\s+)?"?(\w+)"?\s+rename\s+to\s+"?(\w+)"?/gi)) (gone.add(m[1]!), born.add(m[2]!));
    for (const m of all(line, /\bdrop\s+table\s+(?:if\s+exists\s+)?"?(\w+)"?/gi)) gone.add(m[1]!);
    // Knex / Sequelize / TypeORM style migrations.
    for (const m of all(line, /\brenameColumn\(\s*(?:["'`]\w+["'`]\s*,\s*)?["'`](\w+)["'`]\s*,\s*["'`](\w+)["'`]/g)) (gone.add(m[1]!), born.add(m[2]!));
    for (const m of all(line, /\b(?:dropColumn|removeColumn)\(\s*(?:["'`]\w+["'`]\s*,\s*)?["'`](\w+)["'`]\s*\)/g)) gone.add(m[1]!);
  }
  if (isSql) {
    const before = new Set<string>();
    const after = new Set<string>();
    for (const line of removed) for (const m of all(line, SQL_COLUMN_DEF_RE)) if (!SQL_KEYWORDS.has(m[1]!.toLowerCase())) before.add(m[1]!);
    for (const line of added) for (const m of all(line, SQL_COLUMN_DEF_RE)) if (!SQL_KEYWORDS.has(m[1]!.toLowerCase())) after.add(m[1]!);
    for (const c of before) if (!after.has(c)) gone.add(c);
    for (const c of after) if (!before.has(c)) born.add(c);
  }
  return { gone, born };
}

/**
 * Extract field/route names that disappeared or appeared in a diff. A key that
 * exists only on '-' lines is treated as removed or renamed, e.g.
 * `status: p.state` → `paymentStatus: p.state` yields removed=[status].
 * Names a declaration introduces (`const payment = …`) are local variables and are ignored.
 */
export function extractPatchSignals(files: ChangedFile[]): PatchSignals {
  const removed: string[] = [];
  const added: string[] = [];
  const keyFiles = new Map<string, Set<string>>();
  const addFiles = new Map<string, Set<string>>();
  const put = (m: Map<string, Set<string>>, id: string, path: string) => {
    if (!m.has(id)) m.set(id, new Set());
    m.get(id)!.add(path);
  };
  const note = (id: string, path: string) => put(keyFiles, id, path);
  const noteAdded = (id: string, path: string) => put(addFiles, id, path);
  const reqRemoved = new Set<string>();
  const reqAdded = new Set<string>();
  const colRemoved = new Set<string>();
  const colAdded = new Set<string>();
  for (const f of files) {
    if (!f.patch || f.binary) continue;
    const fr: string[] = [];
    const fa: string[] = [];
    for (const line of f.patch.split("\n")) {
      if (line.startsWith("---") || line.startsWith("+++")) continue;
      if (line.startsWith("-")) fr.push(line.slice(1));
      else if (line.startsWith("+")) fa.push(line.slice(1));
    }
    removed.push(...fr);
    added.push(...fa);
    for (const id of [...collect(fr, KEY_RE, true), ...collect(fr, ROUTE_RE)]) note(id, f.path);
    for (const id of [...collect(fa, KEY_RE, true), ...collect(fa, ROUTE_RE)]) noteAdded(id, f.path);
    const rq = requestFields(fr);
    const aq = requestFields(fa);
    for (const id of rq) if (!aq.has(id)) (reqRemoved.add(id), note(id, f.path));
    for (const id of aq) if (!rq.has(id)) (reqAdded.add(id), noteAdded(id, f.path));
    const category = classifyFile(f.path);
    if (category === "db_migration" || category === "db_model") {
      const { gone, born } = schemaSignals(fr, fa, /\.sql$/i.test(f.path) || category === "db_migration");
      for (const c of gone) if (!born.has(c)) (colRemoved.add(c), note(c, f.path));
      for (const c of born) if (!gone.has(c)) colAdded.add(c);
    }
  }
  const rk = collect(removed, KEY_RE, true);
  const ak = collect(added, KEY_RE, true);
  const rr = collect(removed, ROUTE_RE);
  const ar = collect(added, ROUTE_RE);
  const removedKeys = [...rk].filter((k) => !ak.has(k)).slice(0, 30);
  const removedRoutes = [...rr].filter((r) => !ar.has(r)).slice(0, 20);
  const removedRequestFields = [...reqRemoved].slice(0, 20);
  const removedColumns = [...colRemoved].slice(0, 20);
  const origins: Record<string, string[]> = {};
  for (const id of [...removedKeys, ...removedRoutes, ...removedRequestFields, ...removedColumns]) origins[id] = [...(keyFiles.get(id) ?? [])];
  const addedKeys = [...ak].filter((k) => !rk.has(k)).slice(0, 30);
  const addedRoutes = [...ar].filter((r) => !rr.has(r)).slice(0, 20);
  const addedRequestFields = [...reqAdded].slice(0, 20);
  const addedOrigins: Record<string, string[]> = {};
  for (const id of [...addedKeys, ...addedRoutes, ...addedRequestFields]) addedOrigins[id] = [...(addFiles.get(id) ?? [])];
  return {
    removedKeys,
    addedKeys,
    removedRoutes,
    addedRoutes,
    removedRequestFields,
    addedRequestFields,
    removedColumns,
    addedColumns: [...colAdded].slice(0, 20),
    origins,
    addedOrigins,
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
  /** The handler's source as the scan sliced it (used to tell whether a change touched this endpoint). */
  handler?: string;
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
      out.push({ method: m[1]!, path: "/api/" + nextApp[3], file, responseFields: [], handler: text });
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
      out.push({ method: m[1]!.toUpperCase(), path: m[2] || "/", file, responseFields: [...fields].slice(0, 30), handler });
    }
  }
  const seen = new Set<string>();
  return out.filter((r) => (seen.has(r.method + r.path) ? false : (seen.add(r.method + r.path), true)));
}

const joinRoute = (...parts: string[]) => "/" + parts.map((p) => p.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");

/**
 * FastAPI mount prefixes. `APIRouter(prefix="/cases")` prefixes the routes of its own file;
 * `app.include_router(x.router, prefix="/api")` mounts routers elsewhere. When every include_router
 * call in the repository uses the same prefix it is applied to all router files; when they differ the
 * mapping is ambiguous for a static scan and no shared prefix is applied.
 */
export function fastapiPrefixes(texts: Record<string, string>): { shared: string; local: Record<string, string> } {
  const included = new Set<string>();
  const local: Record<string, string> = {};
  for (const [file, text] of Object.entries(texts)) {
    if (!file.endsWith(".py")) continue;
    for (const m of text.matchAll(/\binclude_router\(([^)]*)\)/g)) {
      const p = /\bprefix\s*=\s*["']([^"']*)["']/.exec(m[1]!);
      included.add(p ? p[1]! : "");
    }
    const r = /\bAPIRouter\(([^)]*)\)/.exec(text);
    if (r) local[file] = /\bprefix\s*=\s*["']([^"']*)["']/.exec(r[1]!)?.[1] ?? "";
  }
  return { shared: included.size === 1 ? [...included][0]! : "", local };
}

/** Apply FastAPI mount prefixes to routes detected in router files (routes on `@app` are left as they are). */
export function withFastapiPrefixes(routes: DetectedRoute[], prefixes: { shared: string; local: Record<string, string> }): DetectedRoute[] {
  return routes.map((r) => (r.file in prefixes.local ? { ...r, path: joinRoute(prefixes.shared, prefixes.local[r.file]!, r.path) } : r));
}

/** Route templates compared without parameter names: `/cases/{case_id}` matches `/cases/:id`. */
function routeShape(path: string): string {
  return path.replace(/\{[^}]*\}|:[A-Za-z_][A-Za-z0-9_]*|\[[^\]]*\]|<[^>]*>/g, "{}").replace(/\/+$/, "") || "/";
}

/**
 * Whether a recorded route and a detected one are the same endpoint. A framework prefix (FastAPI
 * `include_router(prefix="/api")`, an Express mount) may be on either side, so one path may end with the other.
 */
export function routePathsMatch(recorded: string, detected: string): boolean {
  const a = routeShape(recorded);
  const b = routeShape(detected);
  if (a === b) return true;
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  // `short` starts with "/", so the suffix match always ends on a path-segment boundary.
  return short !== "/" && long.endsWith(short);
}

/** The detected route for a recorded contract, if the file defines it. */
export function findRoute(routes: DetectedRoute[], method: string | undefined, path: string): DetectedRoute | undefined {
  return routes.find((r) => (!method || r.method === method.toUpperCase()) && routePathsMatch(path, r.path));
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
