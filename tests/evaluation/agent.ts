/**
 * Agent continuation benchmark (PRD §5.1, §38): the same coding tasks given to
 * a fresh headless Claude Code session under four conditions.
 *
 *   A        no project memory: the repository only
 *   B-fresh  the repository + NOTES.md that a teammate keeps perfectly current (upper bound for notes)
 *   B-stale  the repository + NOTES.md last updated before the latest decisions and the field rename
 *   C        the repository + DevMemory over MCP (permission-scoped agent token)
 *
 *   npm run bench:agent -- --model sonnet --trials 2 [--scenario shop|heldout] [--tasks T4,T5] [--conditions A,C] [--concurrency 4]
 *
 * Scenarios live in ./scenarios: "shop" is the development set (DevMemory was
 * tuned after seeing its failures); "heldout" was written separately and is the
 * one to quote.
 *
 * Requires the `claude` CLI signed in. Each run costs real usage; the totals are
 * printed and stored. Scoring is deterministic (file checks the agent never sees).
 * Results: tests/evaluation/results/agent-[<scenario>-]<date>/{report.md,results.json,runs/*.jsonl}
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { createWorld, mcpClient, agentToken, pushChange, type World } from "./world.js";
import type { Scenario, Task, Workspace } from "./scenarios/types.js";
import { shop } from "./scenarios/shop.js";
import { heldout } from "./scenarios/heldout.js";
import { git, writeFiles } from "../support/harness.js";

const { values: args } = parseArgs({
  options: {
    scenario: { type: "string", default: "shop" },
    model: { type: "string", default: "sonnet" },
    trials: { type: "string", default: "2" },
    tasks: { type: "string" },
    conditions: { type: "string" },
    concurrency: { type: "string", default: "4" },
    "budget-usd": { type: "string", default: "1" },
    "timeout-s": { type: "string", default: "420" },
    out: { type: "string" },
    rescore: { type: "string" },
  },
});

// ── Scenarios ────────────────────────────────────────────────────────

const SCENARIOS: Record<string, Scenario> = { shop, heldout };

function resolveRefs(v: unknown, refs: Map<string, string>): unknown {
  if (typeof v === "string" && v.startsWith("$ref:")) {
    const id = refs.get(v.slice(5));
    if (!id) throw new Error(`unknown ref ${v}`);
    return id;
  }
  if (Array.isArray(v)) return v.map((x) => resolveRefs(x, refs));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveRefs(x, refs)]));
  return v;
}

/**
 * Build the scenario's git history and, when a world is given, its DevMemory
 * state: knowledge recorded by a teammate's agent over MCP and every commit
 * delivered as a signed webhook, so stale flags are produced by the system
 * itself rather than written by hand.
 */
async function buildProject(sc: Scenario, w: World | null, name: string) {
  let projectId = "";
  let token = "";
  const dir = mkdtempSync(join(tmpdir(), "devmemory-agentbench-src-"));
  if (w) projectId = (await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects`, { name, description: sc.project.description, framework: sc.project.framework })).id;
  git(dir, "init", "-q", "-b", "main");
  writeFiles(dir, sc.initial);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", sc.initialCommit);

  let mem: Awaited<ReturnType<typeof mcpClient>> | null = null;
  const P = { dir, repo: { id: 0, fullName: "" } };
  if (w) {
    P.repo = { id: 810000 + Math.floor(Math.random() * 180000), fullName: `bench/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` };
    await w.owner.ok("POST", `/api/orgs/${w.orgId}/projects/${projectId}/repositories`, { full_name: P.repo.fullName, repo_external_id: String(P.repo.id), default_branch: "main", local_path: dir });
    await w.h.drain();
    const teammate = await agentToken(w, [projectId], `${sc.teammate} · Claude Code (${name})`);
    mem = await mcpClient(w.baseUrl, teammate.token, `${sc.teammate.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${projectId.slice(0, 8)}`);
  }
  const refs = new Map<string, string>();
  for (const step of sc.steps) {
    if ("commit" in step) {
      const change = { write: step.write, remove: step.remove, move: step.move };
      if (w) await pushChange(w, P, step.commit, change);
      else {
        if (change.write) writeFiles(dir, change.write);
        for (const f of change.remove ?? []) git(dir, "rm", "-q", f);
        for (const [from, to] of change.move ?? []) git(dir, "mv", from, to);
        git(dir, "add", "-A");
        git(dir, "commit", "-q", "--allow-empty", "-m", step.commit);
      }
    } else if (mem) {
      const r = await mem.call(step.record, { project_id: projectId, ...(resolveRefs(step.args, refs) as Record<string, unknown>) });
      if (step.ref) refs.set(step.ref, r.recorded.id);
    }
  }
  await mem?.close();
  const base = git(dir, "rev-parse", "HEAD");
  if (w) token = (await agentToken(w, [projectId], `bench agent (${name})`)).token;
  return { projectId, token, dir, base };
}

const CONDITIONS = ["A", "B-fresh", "B-stale", "C"] as const;
type Condition = (typeof CONDITIONS)[number];

const PROMPT_SUFFIX = "\n\nMake the change directly in the repository files. Do not ask questions; make reasonable assumptions and finish the task.";

function systemAppend(cond: Condition, projectId: string) {
  if (cond === "B-fresh" || cond === "B-stale") return "The team keeps project notes in NOTES.md at the repository root.";
  if (cond === "C") return `The team uses DevMemory for shared project memory, available through the "devmemory" MCP server. This repository's DevMemory project id is ${projectId}.`;
  return "";
}

// ── Running one agent session ────────────────────────────────────────

interface RunResult {
  task: string;
  condition: Condition;
  trial: number;
  passed: boolean;
  checks: Array<{ name: string; pass: boolean }>;
  model: string | null;
  cost_usd: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  turns: number | null;
  duration_ms: number;
  tool_calls: Record<string, number>;
  devmemory_calls: number;
  error: string | null;
  transcript: string;
  /** Kept so a run can be re-scored after a check is corrected (--rescore). */
  workdir: string;
  base: string;
}

function runClaude(cwd: string, prompt: string, append: string, mcpConfig: object | null, transcriptPath: string): Promise<{ lines: any[]; error: string | null; ms: number }> {
  const cli = [
    "-p", prompt,
    "--model", args.model!,
    "--output-format", "stream-json", "--verbose",
    "--no-session-persistence",
    "--setting-sources", "",
    "--strict-mcp-config",
    "--tools", "Read,Edit,Write,Glob,Grep",
    "--permission-mode", "acceptEdits",
    "--max-budget-usd", args["budget-usd"]!,
  ];
  if (append) cli.push("--append-system-prompt", append);
  if (mcpConfig) cli.push("--mcp-config", JSON.stringify(mcpConfig), "--allowedTools", "mcp__devmemory");
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn("claude", cli, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => child.kill("SIGTERM"), Number(args["timeout-s"]) * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      writeFileSync(transcriptPath, out);
      const lines = out.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      resolve({ lines, error: code === 0 ? null : `exit ${code}: ${err.slice(-300)}`, ms: Date.now() - t0 });
    });
  });
}

function workspace(dir: string, base: string): Workspace {
  git(dir, "add", "-A");
  const diff = execFileSync("git", ["-C", dir, "diff", "--cached", base], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  const added = diff.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1)).join("\n");
  return { dir, added, read: (p) => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), "utf8") : "") };
}

// ── Statistics & report ──────────────────────────────────────────────

function wilson(k: number, n: number) {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
const pct = (x: number) => `${Math.round(x * 100)}%`;

function report(meta: any, runs: RunResult[], tasks: Task[], conds: Condition[]) {
  const by = (c: Condition) => runs.filter((r) => r.condition === c);
  const sum = (xs: Array<number | null>) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
  const avg = (xs: Array<number | null>) => (xs.length ? sum(xs) / xs.length : 0);
  const lines = [
    `# Agent continuation benchmark — ${meta.started_at.slice(0, 10)}`,
    "",
    `Model \`${meta.model_ids.join(", ") || meta.model}\` via Claude Code ${meta.claude_version} (headless). ${tasks.length} tasks × ${conds.length} conditions × ${meta.trials} trial(s) = ${runs.length} runs. Commit \`${meta.commit}\`.`,
    "",
    "| Condition | Tasks passed | 95% CI (Wilson) | Checks passed | Mean cost | Mean turns | Mean time |",
    "|---|---|---|---|---|---|---|",
    ...conds.map((c) => {
      const rs = by(c);
      const k = rs.filter((r) => r.passed).length;
      const [lo, hi] = wilson(k, rs.length);
      const ck = rs.flatMap((r) => r.checks);
      return `| ${c} | ${k}/${rs.length} (${pct(k / (rs.length || 1))}) | ${pct(lo!)}–${pct(hi!)} | ${ck.filter((x) => x.pass).length}/${ck.length} | $${avg(rs.map((r) => r.cost_usd)).toFixed(3)} | ${avg(rs.map((r) => r.turns)).toFixed(1)} | ${(avg(rs.map((r) => r.duration_ms)) / 1000).toFixed(0)} s |`;
    }),
    "",
    "## Per task (passed / trials)",
    "",
    `| Task | Depends on | ${conds.join(" | ")} |`,
    `|---|---|${conds.map(() => "---").join("|")}|`,
    ...tasks.map((t) => `| ${t.id}: ${t.prompt.replaceAll("|", "\\|")} | ${t.depends_on} | ${conds.map((c) => { const rs = runs.filter((r) => r.task === t.id && r.condition === c); return `${rs.filter((r) => r.passed).length}/${rs.length}`; }).join(" | ")} |`),
    "",
    "## DevMemory usage in condition C",
    "",
    conds.includes("C") ? `- Runs that called a DevMemory tool: ${by("C").filter((r) => r.devmemory_calls > 0).length}/${by("C").length}; mean DevMemory calls per run: ${avg(by("C").map((r) => r.devmemory_calls)).toFixed(1)}.` : "- Condition C not run.",
    "",
    "## Errors",
    "",
    ...(runs.some((r) => r.error) ? runs.filter((r) => r.error).map((r) => `- ${r.task} ${r.condition} #${r.trial}: ${r.error}`) : ["None."]),
    "",
    `Total cost: $${sum(runs.map((r) => r.cost_usd)).toFixed(2)}. Raw per-run data: \`results.json\`; full agent transcripts: \`runs/\`.`,
    "",
  ];
  return lines.join("\n");
}

// ── Main ─────────────────────────────────────────────────────────────

if (args.rescore) {
  // Re-apply the current checks to the workdirs of an earlier run; agents are not re-run.
  const file = args.rescore;
  const data = JSON.parse(readFileSync(file, "utf8"));
  const TASKS = SCENARIOS[data.meta.scenario ?? "shop"]!.tasks;
  for (const r of data.runs as RunResult[]) {
    const t = TASKS.find((x) => x.id === r.task)!;
    if (!existsSync(r.workdir)) throw new Error(`workdir missing for ${r.task} ${r.condition} #${r.trial}: ${r.workdir}`);
    const ws = workspace(r.workdir, r.base);
    r.checks = t.checks.map((ch) => ({ name: ch.name, pass: (() => { try { return ch.test(ws); } catch { return false; } })() }));
    r.passed = r.checks.every((x) => x.pass);
  }
  data.meta.tasks = TASKS.filter((t) => data.meta.tasks.some((m: any) => m.id === t.id)).map((t) => ({ id: t.id, prompt: t.prompt, depends_on: t.depends_on, checks: t.checks.map((c) => ({ name: c.name, fact: c.fact })) }));
  data.meta.rescored_at = new Date().toISOString();
  writeFileSync(file, JSON.stringify(data, null, 2));
  const dir = join(file, "..");
  const md = report(data.meta, data.runs, TASKS.filter((t) => data.runs.some((r: RunResult) => r.task === t.id)), CONDITIONS.filter((c) => data.runs.some((r: RunResult) => r.condition === c)));
  writeFileSync(join(dir, "report.md"), md);
  console.log(md);
  process.exit(0);
}

const scenario = SCENARIOS[args.scenario!];
if (!scenario) throw new Error(`unknown scenario ${args.scenario}; known: ${Object.keys(SCENARIOS).join(", ")}`);
const TASKS = scenario.tasks;
const tasks = args.tasks ? TASKS.filter((t) => args.tasks!.split(",").includes(t.id)) : TASKS;
const conds = (args.conditions ? args.conditions.split(",") : [...CONDITIONS]) as Condition[];
const trials = Number(args.trials);
const started = new Date();
const outDir = args.out ?? join(import.meta.dirname, "results", `agent-${scenario.id === "shop" ? "" : scenario.id + "-"}${started.toISOString().slice(0, 10)}`);
mkdirSync(join(outDir, "runs"), { recursive: true });

const w = conds.includes("C") ? await createWorld() : null;
try {
  const plain = await buildProject(scenario, null, "plain");
  const jobs: Array<() => Promise<RunResult>> = [];
  for (let trial = 1; trial <= trials; trial++)
    for (const t of tasks)
      for (const c of conds) {
        // Condition C gets its own DevMemory project so earlier runs cannot leak into later ones.
        const src = c === "C" ? await buildProject(scenario, w, `${scenario.id} ${t.id} t${trial}`) : plain;
        jobs.push(async () => {
          const dir = mkdtempSync(join(tmpdir(), `devmemory-agentbench-${t.id}-${c}-`));
          cpSync(src.dir, dir, { recursive: true });
          if (c === "B-fresh") writeFileSync(join(dir, "NOTES.md"), scenario.notesFresh);
          if (c === "B-stale") writeFileSync(join(dir, "NOTES.md"), scenario.notesStale);
          if (c.startsWith("B")) { git(dir, "add", "NOTES.md"); git(dir, "commit", "-q", "-m", "Team notes"); }
          const base = git(dir, "rev-parse", "HEAD");
          const mcp = c === "C" ? { mcpServers: { devmemory: { type: "http", url: `${w!.baseUrl}/mcp`, headers: { Authorization: `Bearer ${src.token}` } } } } : null;
          const transcript = join(outDir, "runs", `${t.id}-${c}-${trial}.jsonl`);
          const r = await runClaude(dir, t.prompt + PROMPT_SUFFIX, systemAppend(c, src.projectId), mcp, transcript);
          const result = r.lines.find((l) => l.type === "result") ?? {};
          const tools: Record<string, number> = {};
          for (const l of r.lines) if (l.type === "assistant") for (const part of l.message?.content ?? []) if (part.type === "tool_use") tools[part.name] = (tools[part.name] ?? 0) + 1;
          const ws = workspace(dir, base);
          const checks = t.checks.map((ch) => ({ name: ch.name, pass: (() => { try { return ch.test(ws); } catch { return false; } })() }));
          const res: RunResult = {
            task: t.id,
            condition: c,
            trial,
            passed: checks.every((x) => x.pass),
            checks,
            model: (Object.entries(result.modelUsage ?? {}) as Array<[string, any]>).sort((a, b) => (b[1].outputTokens ?? 0) - (a[1].outputTokens ?? 0))[0]?.[0] ?? null, // the session model, not helper calls
            cost_usd: result.total_cost_usd ?? null,
            input_tokens: result.usage?.input_tokens ?? null,
            output_tokens: result.usage?.output_tokens ?? null,
            cache_read_tokens: result.usage?.cache_read_input_tokens ?? null,
            turns: result.num_turns ?? null,
            duration_ms: r.ms,
            tool_calls: tools,
            devmemory_calls: Object.entries(tools).filter(([n]) => n.startsWith("mcp__devmemory__")).reduce((a, [, v]) => a + v, 0),
            error: r.error ?? (result.is_error ? String(result.result ?? result.subtype).slice(0, 300) : null),
            transcript: `runs/${t.id}-${c}-${trial}.jsonl`,
            workdir: dir,
            base,
          };
          console.log(`${t.id} ${c.padEnd(7)} #${trial}  ${res.passed ? "PASS" : "fail"}  ${checks.map((x) => (x.pass ? "✓" : "✗")).join("")}  $${(res.cost_usd ?? 0).toFixed(3)}  ${Math.round(r.ms / 1000)}s  dm:${res.devmemory_calls}${res.error ? `  ERROR ${res.error.slice(0, 80)}` : ""}`);
          return res;
        });
      }

  const runs: RunResult[] = [];
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Number(args.concurrency) }, async () => { while (queue.length) runs.push(await queue.shift()!()); }));
  runs.sort((a, b) => a.task.localeCompare(b.task) || CONDITIONS.indexOf(a.condition) - CONDITIONS.indexOf(b.condition) || a.trial - b.trial);

  const meta = {
    started_at: started.toISOString(),
    finished_at: new Date().toISOString(),
    commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(),
    claude_version: execFileSync("claude", ["--version"], { encoding: "utf8" }).trim(),
    scenario: scenario.id,
    model: args.model,
    model_ids: [...new Set(runs.map((r) => r.model).filter(Boolean))],
    trials,
    tasks: tasks.map((t) => ({ id: t.id, prompt: t.prompt, depends_on: t.depends_on, checks: t.checks.map((c) => ({ name: c.name, fact: c.fact })) })),
    conditions: conds.map((c) => ({ id: c, system_prompt_append: systemAppend(c, "<project-id>") })),
    prompt_suffix: PROMPT_SUFFIX,
    notes_fresh: scenario.notesFresh,
    notes_stale: scenario.notesStale,
    agent_flags: "claude -p --tools Read,Edit,Write,Glob,Grep --permission-mode acceptEdits --setting-sources '' --strict-mcp-config --no-session-persistence",
  };
  writeFileSync(join(outDir, "results.json"), JSON.stringify({ meta, runs }, null, 2));
  const md = report(meta, runs, tasks, conds);
  writeFileSync(join(outDir, "report.md"), md);
  console.log("\n" + md);
} finally {
  await w?.close();
}
