/**
 * Semantic stale-detection benchmark: regex detector vs an LLM reviewer vs both.
 *
 *   npm run bench:semantic -- --reviewer claude [--model sonnet] [--trials 1] [--with-files] [--label x]
 *   npm run bench:semantic -- --reviewer irys   # needs IRYS_LC_API_KEY (adapter: tests/evaluation/irys-completer.ts)
 *
 * Every detector sees the same 14 labelled scenarios (tests/evaluation/scenarios/stale.ts)
 * and the same diff, produced by the LocalGitProvider the product uses. The regex
 * numbers are read from the system benchmark's JSON, so run `npm run bench:system`
 * first if the stale scenarios changed. Costs real usage for LLM reviewers.
 *
 * Detectors reported:
 *   regex  – the deterministic detector in packages/core/src/changes.ts
 *   llm    – the reviewer judges every record against the diff
 *   hybrid – regex picks candidates (anything it flagged); the reviewer decides stale / review / clear
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { LocalGitProvider, semanticReview, type ReviewRecord, type SemanticVerdict, type TextCompleter } from "@devmemory/core";
import { BASE_FILES, RECORD_NAMES, STALE_RECORDS, STALE_SCENARIOS, type R, type StaleScenario } from "./scenarios/stale.js";
import { irysCompleterFromEnv } from "./irys-completer.js";

const RESULTS = join(import.meta.dirname, "results");
const today = new Date().toISOString().slice(0, 10);

const { values: args } = parseArgs({
  options: {
    reviewer: { type: "string", default: "claude" },
    model: { type: "string", default: "sonnet" },
    trials: { type: "string", default: "1" },
    concurrency: { type: "string", default: "4" },
    "with-files": { type: "boolean", default: false },
    "system-results": { type: "string" },
    label: { type: "string" },
    "timeout-s": { type: "string", default: "180" },
  },
});

// ── Reviewers ────────────────────────────────────────────────────────

function claudeCompleter(model: string): TextCompleter {
  return {
    name: `claude-${model}`,
    complete(prompt) {
      const cli = ["-p", prompt, "--model", model, "--output-format", "json", "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--tools", ""];
      return new Promise((resolve, reject) => {
        const child = spawn("claude", cli, { cwd: tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        let err = "";
        child.stdout.on("data", (d) => (out += d));
        child.stderr.on("data", (d) => (err += d));
        const timer = setTimeout(() => child.kill("SIGTERM"), Number(args["timeout-s"]) * 1000);
        child.on("close", (code) => {
          clearTimeout(timer);
          try {
            const j = JSON.parse(out);
            if (code !== 0 || j.is_error) return reject(new Error(`claude exit ${code}: ${String(j.result ?? err).slice(0, 300)}`));
            resolve({ text: String(j.result ?? ""), costUsd: j.total_cost_usd ?? null, inputTokens: j.usage?.input_tokens ?? null, outputTokens: j.usage?.output_tokens ?? null });
          } catch {
            reject(new Error(`claude exit ${code}: ${(err || out).slice(0, 300)}`));
          }
        });
      });
    },
  };
}

function reviewer(): TextCompleter {
  if (args.reviewer === "claude") return claudeCompleter(args.model!);
  if (args.reviewer === "irys") return irysCompleterFromEnv();
  throw new Error(`unknown --reviewer ${args.reviewer} (claude | irys)`);
}

// ── Scenario diffs (same provider the product uses) ──────────────────

function git(dir: string, ...a: string[]) {
  return execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "bench", GIT_AUTHOR_EMAIL: "bench@example.test", GIT_COMMITTER_NAME: "bench", GIT_COMMITTER_EMAIL: "bench@example.test" } }).trim();
}
function writeFiles(dir: string, files: Record<string, string>) {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
}

async function scenarioDiff(s: StaleScenario) {
  const dir = mkdtempSync(join(tmpdir(), "devmemory-semantic-"));
  git(dir, "init", "-q", "-b", "main");
  writeFiles(dir, BASE_FILES);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "Initial commit");
  if (s.change.write) writeFiles(dir, s.change.write);
  for (const f of s.change.remove ?? []) git(dir, "rm", "-q", f);
  for (const [from, to] of s.change.move ?? []) git(dir, "mv", from, to);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--allow-empty", "-m", s.description);
  const sha = git(dir, "rev-parse", "HEAD");
  const repo = { fullName: `bench/semantic-${s.id}`, localPath: dir };
  const provider = new LocalGitProvider();
  const diff = await provider.commit(repo, sha);
  const files = args["with-files"]
    ? await Promise.all((await provider.listFiles(repo, sha)).map(async (path) => ({ path, content: (await provider.readFile(repo, path, sha)) ?? "" })))
    : undefined;
  return { diff, files };
}

const REVIEW_RECORDS: ReviewRecord[] = STALE_RECORDS.map((r) => {
  const { title, file_paths, ...rest } = r.args as { title: string; file_paths?: string[] } & Record<string, unknown>;
  return { id: r.key, type: r.tool.replace(/^record_/, ""), title, content: rest, filePaths: file_paths };
});

// ── Scoring ──────────────────────────────────────────────────────────

type Truth = "invalidated" | "review" | "unaffected";
type Row = { scenario: string; record: R; truth: Truth; markedStale: boolean; flagged: boolean };

function ratio(a: number, b: number) {
  return b === 0 ? null : Math.round((a / b) * 1000) / 1000;
}
function metrics(rows: Row[]) {
  const c = (f: (r: Row) => boolean) => rows.filter(f).length;
  return {
    pairs: rows.length,
    stale_precision: ratio(c((r) => r.markedStale && r.truth === "invalidated"), c((r) => r.markedStale)),
    stale_recall: ratio(c((r) => r.markedStale && r.truth === "invalidated"), c((r) => r.truth === "invalidated")),
    attention_precision: ratio(c((r) => r.flagged && r.truth !== "unaffected"), c((r) => r.flagged)),
    attention_recall: ratio(c((r) => r.flagged && r.truth !== "unaffected"), c((r) => r.truth !== "unaffected")),
    false_alarm_rate: ratio(c((r) => r.flagged && r.truth === "unaffected"), c((r) => r.truth === "unaffected")),
  };
}
function truthOf(s: StaleScenario, r: R): Truth {
  return s.invalidated.includes(r) ? "invalidated" : s.review.includes(r) ? "review" : "unaffected";
}

function loadRegexRows(): Map<string, { markedStale: boolean; flagged: boolean }> {
  const path =
    args["system-results"] ??
    readdirSync(RESULTS)
      .filter((f) => /^system-\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .sort()
      .map((f) => join(RESULTS, f))
      .pop();
  if (!path || !existsSync(path)) throw new Error("No system benchmark results found: run `npm run bench:system` first");
  const j = JSON.parse(readFileSync(path, "utf8"));
  const m = new Map<string, { markedStale: boolean; flagged: boolean }>();
  for (const r of j.stale_detection.rows) m.set(`${r.scenario}/${r.record}`, { markedStale: r.markedStale, flagged: r.flagged });
  console.log(`regex rows from ${path}`);
  return m;
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]!);
  }));
}

// ── Main ─────────────────────────────────────────────────────────────

async function main() {
  const completer = reviewer();
  const regex = loadRegexRows();
  const trials = Number(args.trials);
  const jobs = STALE_SCENARIOS.flatMap((s) => Array.from({ length: trials }, (_, t) => ({ s, t })));
  const diffs = new Map<string, Awaited<ReturnType<typeof scenarioDiff>>>();
  for (const s of STALE_SCENARIOS) diffs.set(s.id, await scenarioDiff(s));

  const runs: Array<{ scenario: string; trial: number; ms: number; cost_usd: number | null; prompt_chars: number; error?: string; judgements: Array<{ id: string; verdict: SemanticVerdict; confidence: number; reason: string; missing?: boolean }> }> = [];
  await pool(jobs, Number(args.concurrency), async ({ s, t }) => {
    const d = diffs.get(s.id)!;
    try {
      const r = await semanticReview(completer, d.diff, REVIEW_RECORDS, { files: d.files });
      runs.push({ scenario: s.id, trial: t, ms: r.ms, cost_usd: r.costUsd, prompt_chars: r.promptChars, judgements: r.judgements });
      console.log(`${s.id} t${t}: ${r.judgements.map((j) => `${j.id}=${j.verdict[0]}`).join(" ")} (${r.ms} ms${r.costUsd != null ? `, $${r.costUsd.toFixed(4)}` : ""})`);
    } catch (e) {
      runs.push({ scenario: s.id, trial: t, ms: 0, cost_usd: null, prompt_chars: 0, error: (e as Error).message, judgements: [] });
      console.log(`${s.id} t${t}: ERROR ${(e as Error).message}`);
    }
  });
  runs.sort((a, b) => a.scenario.localeCompare(b.scenario) || a.trial - b.trial);

  const rows = { regex: [] as Row[], llm: [] as Row[], hybrid: [] as Row[] };
  const detail: Array<Record<string, unknown>> = [];
  for (const s of STALE_SCENARIOS) {
    for (const rec of STALE_RECORDS) {
      const truth = truthOf(s, rec.key);
      const rx = regex.get(`${s.id}/${rec.key}`) ?? { markedStale: false, flagged: false };
      rows.regex.push({ scenario: s.id, record: rec.key, truth, ...rx });
      for (const run of runs.filter((x) => x.scenario === s.id && !x.error)) {
        const j = run.judgements.find((x) => x.id === rec.key)!;
        rows.llm.push({ scenario: s.id, record: rec.key, truth, markedStale: j.verdict === "invalidated", flagged: j.verdict !== "unaffected" });
        rows.hybrid.push({ scenario: s.id, record: rec.key, truth, markedStale: rx.flagged && j.verdict === "invalidated", flagged: rx.flagged && j.verdict !== "unaffected" });
        detail.push({ scenario: s.id, trial: run.trial, record: rec.key, truth, regex: rx.markedStale ? "stale" : rx.flagged ? "review" : "—", llm: j.verdict, confidence: j.confidence, missing: j.missing ?? false, reason: j.reason });
      }
    }
  }

  const costs = runs.map((r) => r.cost_usd).filter((c): c is number => c != null);
  const ok = runs.filter((r) => !r.error);
  const result = {
    meta: {
      date: today,
      reviewer: completer.name,
      with_files: args["with-files"],
      trials,
      scenarios: STALE_SCENARIOS.length,
      records_per_scenario: STALE_RECORDS.length,
      commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(),
      errors: runs.filter((r) => r.error).length,
      missing_verdicts: detail.filter((d) => d.missing).length,
      total_cost_usd: costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) * 10000) / 10000 : null,
      mean_ms_per_scenario: ok.length ? Math.round(ok.reduce((a, r) => a + r.ms, 0) / ok.length) : null,
      mean_prompt_chars: ok.length ? Math.round(ok.reduce((a, r) => a + r.prompt_chars, 0) / ok.length) : null,
    },
    detectors: { regex: metrics(rows.regex), llm: metrics(rows.llm), hybrid: metrics(rows.hybrid) },
    detail,
    runs: runs.map(({ judgements, ...r }) => r),
  };

  mkdirSync(RESULTS, { recursive: true });
  const base = join(RESULTS, `semantic-${args.reviewer}-${today}${args.label ? `-${args.label}` : ""}`);
  writeFileSync(`${base}.json`, JSON.stringify(result, null, 2));
  writeFileSync(`${base}.md`, markdown(result));
  console.log(`\nwrote ${base}.{json,md}`);
  console.table(result.detectors);
}

function pct(x: number | null) {
  return x == null ? "—" : `${(x * 100).toFixed(1)}%`;
}
function markdown(r: any) {
  const m = r.meta;
  const line = (name: string, d: any) => `| ${name} | ${pct(d.stale_precision)} | ${pct(d.stale_recall)} | ${pct(d.attention_precision)} | ${pct(d.attention_recall)} | ${pct(d.false_alarm_rate)} |`;
  const disagreements = r.detail.filter((d: any) => (d.truth === "invalidated") !== (d.llm === "invalidated") || (d.truth === "unaffected") !== (d.llm === "unaffected"));
  return [
    `# Semantic stale detection: ${m.reviewer} (${m.date})`,
    "",
    `${m.scenarios} scenarios × ${m.records_per_scenario} records, ${m.trials} trial(s). Full files sent: ${m.with_files ? "yes" : "no (diff only)"}. Errors: ${m.errors}. Missing verdicts: ${m.missing_verdicts}. Cost: ${m.total_cost_usd == null ? "not reported" : `$${m.total_cost_usd}`}. Mean latency per scenario: ${m.mean_ms_per_scenario ?? "—"} ms. Mean prompt: ${m.mean_prompt_chars ?? "—"} chars. Commit ${m.commit}.`,
    "",
    "| Detector | Stale precision | Stale recall | Attention precision | Attention recall | False alarms |",
    "|---|---|---|---|---|---|",
    line("regex (deterministic)", r.detectors.regex),
    line(`llm (${m.reviewer})`, r.detectors.llm),
    line(`hybrid (regex candidates, ${m.reviewer} decides)`, r.detectors.hybrid),
    "",
    "Stale = record marked untrue. Attention = marked stale or sent for review. False alarms = unaffected records that were flagged.",
    "",
    `## Where the reviewer disagreed with the labels (${disagreements.length})`,
    "",
    "| Scenario | Record | Label | Regex | Reviewer | Reason |",
    "|---|---|---|---|---|---|",
    ...disagreements.map((d: any) => `| ${d.scenario} t${d.trial} | ${RECORD_NAMES[d.record as R]} | ${d.truth} | ${d.regex} | ${d.llm}${d.missing ? " (missing)" : ""} | ${String(d.reason).replaceAll("|", "\\|").replaceAll("\n", " ")} |`),
    "",
  ].join("\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
