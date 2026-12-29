/**
 * Exports the shared benchmark inputs as JSON so tools outside this repo (Mem0, Graphiti, …)
 * get exactly the same data as DevMemory:
 *   - the 20 held-out stale-detection commits (message + unified diff from `git show`) with their labels,
 *   - the 10 held-out records those commits are judged against,
 *   - the 20 facts and 10 tasks of the memory-compare search benchmark.
 *
 *   npx tsx tests/evaluation/market/export.ts > /tmp/market-inputs.json
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { HELDOUT_BASE_FILES, HELDOUT_RECORD_NAMES, HELDOUT_RECORDS, HELDOUT_SCENARIOS } from "../scenarios/stale-heldout.js";

const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "bench", GIT_AUTHOR_EMAIL: "bench@example.test", GIT_COMMITTER_NAME: "bench", GIT_COMMITTER_EMAIL: "bench@example.test" };
const git = (dir: string, ...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", env }).trim();
const write = (dir: string, files: Record<string, string>) => {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
};

/** A record as one plain-English memory, the way a user would store it in a general memory tool. */
function recordText(r: (typeof HELDOUT_RECORDS)[number]): string {
  const a = r.args as Record<string, unknown>;
  const parts = Object.entries(a)
    .filter(([k]) => k !== "title" && k !== "module" && k !== "tags")
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  return `${a.title}. ${parts.join(". ")}.`;
}

const commits = HELDOUT_SCENARIOS.map((s) => {
  const dir = mkdtempSync(join(tmpdir(), "market-export-"));
  git(dir, "init", "-q", "-b", "main");
  write(dir, HELDOUT_BASE_FILES);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "Initial commit");
  if (s.change.write) write(dir, s.change.write);
  for (const f of s.change.remove ?? []) git(dir, "rm", "-q", f);
  for (const [from, to] of s.change.move ?? []) git(dir, "mv", from, to);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--allow-empty", "-m", s.description);
  return { id: s.id, message: s.description, diff: git(dir, "show", "--format=commit %H%n%n    %s%n", "HEAD"), invalidated: s.invalidated, review: s.review };
});

// FACTS / TASKS live in memory-compare.ts, which runs its benchmark on import; read the literals instead.
const src = readFileSync(join(import.meta.dirname, "..", "memory-compare.ts"), "utf8");
const literal = (name: string) => {
  const start = src.indexOf(`const ${name}`);
  const open = src.indexOf("[", src.indexOf("=", start));
  const close = src.indexOf("\n];", open);
  return new Function(`return ${src.slice(open, close + 2)}`)();
};

console.log(JSON.stringify({
  records: HELDOUT_RECORDS.map((r) => ({ key: r.key, name: HELDOUT_RECORD_NAMES[r.key], type: r.tool.replace(/^record_/, ""), text: recordText(r) })),
  commits,
  facts: literal("FACTS"),
  tasks: literal("TASKS"),
}, null, 2));
