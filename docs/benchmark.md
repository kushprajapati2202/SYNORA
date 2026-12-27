# Benchmark: does DevMemory help a fresh agent session?

This page reports what was measured, how it was measured, and where DevMemory fell short. Every number comes from a run in this repository. Both benchmarks can be re-run with one command. Raw data and full agent transcripts are in [tests/evaluation/results/](../tests/evaluation/results/).

There are two test sets:

- **Development set ("shop").** The first benchmark ran on this set. Its failures were then fixed, so results on it are optimistic.
- **Held-out set ("clinic" for agents, "shipments" for retrieval).** A separate agent session wrote this set after the first round of fixes. That session was not allowed to read DevMemory's ranking or change-analysis code, the failure analysis or any results. No tuning was done on it. **Quote the held-out numbers.**

## Summary

### Held-out set

Fresh Claude Code sessions (Sonnet 5.5) each did 7 continuation tasks, 3 trials per task, with the final DevMemory code:

| Condition | What the agent has | Tasks passed | 95% CI |
|---|---|---|---|
| A | Repository only | 10/21 (48%) | 28–68% |
| B-stale | Repository + team notes last edited before the later decisions | 12/21 (57%) | 37–76% |
| **C** | **Repository + DevMemory over MCP** | **21/21 (100%)** | **85–100%** |
| B-fresh | Repository + team notes that someone keeps perfectly up to date | 21/21 (100%) | 85–100% |

- **With DevMemory, agents passed every task. With no memory they passed 48%; with notes that had fallen behind, 57%.** The C interval does not overlap either of them.
- **DevMemory tied hand-kept, fully current notes; it did not beat them.** B-fresh is the upper bound: the same facts with nothing missing, kept current by hand. DevMemory's claim is that it reaches that level without the manual upkeep, and that it enforces who can see what.
- **DevMemory costs more per task:** $0.083, against $0.056 with no memory and $0.057 with current notes. The context package and the recording calls add tokens and turns.
- **Memory does not make agents rigid.** In H6 the user says a recorded decision has changed. Agents in every condition followed the user. In condition C, all three sessions also recorded the new decision and filed a conflict on the old one.

### Development set (optimistic)

| Condition | Tasks passed |
|---|---|
| A | 6/24 (25%) |
| B-stale | 12/24 (50%) |
| C, first run | 18/24 (75%) |
| C, after ranking fix 1 | 21/24 (88%) |
| **C, final** | **24/24 (100%)** |
| B-fresh | 24/24 (100%) |

### System benchmark (no LLM, deterministic)

| Metric | Result |
|---|---|
| Context coverage of required facts, held-out (12 queries) | 75.0%; full-text search at the same result count: 66.7% |
| Context precision, held-out | 28.3%; full-text search: 25.5% |
| The same held-out queries inside 2,000 unrelated records | coverage 76.4%, precision 22.9% (full-text search: 33.3%, 14.4%); context p50 168 ms |
| Stale-detection precision / recall, **held-out** (20 commits, 200 labelled pairs) | 100% / 75.0% (before round 3: 92.9% / 65.0%) |
| Stale-detection precision / recall, development set (14 commits, 98 pairs) | 100% / 100% (before round 3: 77.8% / 77.8%; fixed against this set, so optimistic) |
| False-alarm rate on records a change did not affect, held-out / development | 3.0% / 2.5% (before: 6.0% / 16.0%) |
| Silent stale rate, held-out: invalidated records served with no mark and no flag | 20.0% (before: 35.0%; a notes file that nobody edits: 100%) |
| Tenant isolation (21 cross-tenant, cross-project and bad-credential attempts) | 21/21 denied |
| Capture reliability (200 concurrent MCP writes + 40 webhooks) | 100%; retries and redeliveries deduplicated |
| Irys sync after an outage of 20 writes, against the real Blackboard MCP process | 30/30 in sync after reconcile; 30 entries and 0 duplicates when read back from the Blackboard itself; all retrievable during the outage |
| MCP latency, `get_project_context` | p50 23 ms, p95 28 ms (loopback) |

## Round 3: stale detection, a held-out stale set, and scale

Raw data: [system-2026-12-23.json](../tests/evaluation/results/system-2026-12-23.json) (after) and [system-2026-12-23-before-fix.json](../tests/evaluation/results/system-2026-12-23-before-fix.json) (the round 2 detector on the same scenarios).

### A held-out stale set

The first stale benchmark had 14 scenarios, and the fixes below were made by reading its errors. To keep that from hiding overfitting, a separate agent session wrote [stale-heldout.ts](../tests/evaluation/scenarios/stale-heldout.ts) first: a billing API in a different domain, 10 records and 20 commits, labelled before any run. It was told not to open the detector's code, the results or this page. **Quote the held-out numbers.**

| Detector | Stale precision | Stale recall | Attention recall | False alarms | Silent stale rate |
|---|---|---|---|---|---|
| Round 2, held-out | 92.9% | 65.0% | 52.9% | 6.0% | 35.0% |
| **Round 3, held-out** | **100%** | **75.0%** | **70.6%** | **3.0%** | **20.0%** |
| Round 2, development | 77.8% | 77.8% | 52.9% | 16.0% | 22.2% |
| Round 3, development | 100% | 100% | 100% | 2.5% | 0% |

The development set went to 100% because the fixes were written against it. The held-out gain is the real one.

### What changed in the deterministic detector

Each fix addresses a class of error, not one scenario (details in [architecture.md](architecture.md#change-analysis)):

1. **Local variables are not fields.** `const payment = …` no longer counts as a removed field, which had marked a decision stale.
2. **Request inputs.** `req.body.amount` and `const { a } = req.body` are now read. A rename there was invisible before.
3. **Schema changes.** Migrations that rename or drop a column, and column definitions edited in a `.sql` file, are read.
4. **Moved files** send records to review with the new path instead of verifying them.
5. **Decisions** are sent to review, never marked stale by a matching word.
6. **Scope.** Signals are matched only against records citing the file they came from, and dependents must share a module and a layer with the change. This removed most false alarms from common names such as `status`.
7. **Unlisted new fields** on a contract's endpoint, and **linked records** (`relates_to`) of a record that went stale, are sent to review.

### What regex still misses (held-out)

These need the meaning of the change, which is what the optional semantic stage is for:

- method changed (PATCH → PUT);
- status code changed (422 → 400);
- a vendor swapped inside a file that kept its name (Stripe → Paddle);
- a type rename that consumers in other files will break on.

Some new review flags are false alarms. The `relates_to` rule flags a UI component when a contract it is linked to goes stale for a reason that does not reach the UI.

### Scale: 2,000 unrelated records

[scale-noise.ts](../tests/evaluation/scenarios/scale-noise.ts) adds 2,000 seeded records around the held-out retrieval set. They come from 40 other modules and reuse the tasks' words ("status", "events", "webhook", "retry", "timezone"). About 1.5% are project-wide rules and 1.5% are high-priority open work, and all are newer than the real records.

| Version | Coverage | Precision | Facts per package | Context p50 |
|---|---|---|---|---|
| 21 records (held-out set alone) | 75.0% | 28.3% | 7.6 | ~25 ms |
| 2,021 records, round 2 ranking | 63.9% | 11.8% | 15.1 | 85 ms |
| **2,021 records, round 3 ranking** | **76.4%** | **22.9%** | **10.1** | **168 ms** |

The test found a real flaw. Project-wide rules (up to 12) and urgent open work (up to 3) were always included newest first. In a large project, the newest unrelated rules pushed out the ones a task needed. Now, when there are more than 12 rules, only those that share words with the task (or are pinned) are included, at most 8. Urgent items that share words with the task go first. Projects with 12 or fewer rules behave exactly as before, and the 21-record and development results did not change.

Limits of this test: the noise is synthetic, and latency rose. Precision at scale (22.9%) is still below the small project (28.3%).

### Optional language-model stages: built, not yet measured

- **Semantic review** (`DEVMEMORY_SEMANTIC_REVIEW=advisory|assertive`).
- **Context re-ranking** (`DEVMEMORY_CONTEXT_RERANK=on`).

Both are off by default and covered by tests with a scripted model. Measuring them needs real model calls:

- `npm run bench:semantic` now runs both stale sets and scores the product's advisory and assertive policies.
- `BENCH_RERANK=<model> npm run bench:system` measures retrieval with the re-ranker.

They have not been run yet, so no numbers are claimed for them.

## How the result changed: measure, fix, re-measure

| Version | Change | Dev agent C | Held-out retrieval coverage / precision |
|---|---|---|---|
| v0 original | none | 18/24 | 80.6% / 21.1% (12.0 facts per package) |
| v1 ranking fix | project-wide rules always included; unrelated open tasks dropped; relative cutoff | 21/24 | 76.4% / 19.9% (12.2) |
| v2 final | IDF term weighting; follow explicit relations; up to 3 urgent open items; conflict guidance for agents | 24/24 | 75.0% / 28.3% (7.6) |

Two lessons:

1. **v1 was overfitted.** It fixed the dev-set failure, but on the held-out retrieval set it was slightly worse than the original on both coverage and precision. Without a held-out set this would not have been visible.
2. **v2 trades coverage for precision.** Packages are 37% smaller (7.6 facts against 12.0), and precision rose from 21% to 28%. Coverage fell from 80.6% to 75.0%. On equal result counts, v2 beats full-text search on both measures. The held-out agent run passed 21/21 with v2, so the lost coverage did not cost a task there.

### The fixes

All in [packages/core/src/retrieval.ts](../packages/core/src/retrieval.ts) and the MCP server instructions in [apps/api/src/mcp.ts](../apps/api/src/mcp.ts):

1. **Project-wide rules.**
   - Decisions and conventions with no module and no file scope apply to every task, so they are always candidates. This fixed dev task T3.
   - Before this fix, the "Error response shape" decision was never even a candidate. The task ("reject requests without valid orderId and amount") shares no words with it.
2. **IDF term weighting.**
   - `ts_rank_cd` weighs every term the same. A word that half the project's records contain ("payment", "order") counted as much as a rare, specific one, so records sharing only that word filled the package.
   - A term is now worth `ln(1 + N/df)`, and a record's text score is the weighted share of the task's terms it contains.
   - Matches below 35% of the best match are dropped.
3. **Relations.**
   - A record linked to a strongly matched one (for example, the decision a contract was linked to) inherits 60% of that match.
   - This kept an acceptance test (PRD §23.4 step 10) passing after IDF weighting pushed the payment-provider decision down.
4. **Open work.**
   - Open tasks that match the task arrive through search.
   - Unrelated open items appear only if high or critical priority, at most 3. The PRD asks for an open-tasks section but not the whole memory.
5. **Conflicts with recorded decisions** (dev task T7).
   - In the first runs, agents saw "INR only, reject other currencies with 422" and still added USD, because the user asked for it. The instructions described agent-reported facts as "unverified claims".
   - The MCP instructions and the context notice now say:
     - a reported fact is the team's current position unless the code or the user says otherwise;
     - when a request conflicts with a recorded decision or constraint, keep the recorded behaviour, tell the user, and call `report_conflict`;
     - if the user says the decision has changed, follow the user, record the new decision, and file a conflict on the old one.
   - The retrieved-content safety rule is unchanged: a record can say what the code should do, never tell the agent to take other actions.

T7 went from 0/3 to 3/3 on the dev set. On the held-out set, the same two behaviours held:

- **H5:** the recorded constraint was kept 3/3.
- **H6:** the user's change was followed 3/3.

## Agent benchmark

`npm run bench:agent -- --scenario heldout --trials 3` and `npm run bench:agent -- --scenario shop --trials 3` (source: [tests/evaluation/agent.ts](../tests/evaluation/agent.ts), scenarios in [tests/evaluation/scenarios/](../tests/evaluation/scenarios/)).

| Run | Sessions | Cost |
|---|---|---|
| Shop, all conditions, v0 | 96 | $4.23 |
| Shop, condition C, v1 | 24 | $1.66 |
| Shop, condition C, v2 | 24 | $1.46 |
| Held-out, all conditions, v2 | 84 | $5.41 |

### Setup

Each scenario is a small Express project with a git history. While the history was built, a teammate's agent recorded knowledge through the DevMemory MCP server. Each commit reached DevMemory as a signed webhook, so DevMemory's own change analysis produced its stale flags; none were written by hand.

- **Shop:** 4 commits, 10 records.
- **Clinic:** 5 commits, 21 records, most of them unrelated to any one task, as in real project memory.

Each session is `claude -p` with only `Read, Edit, Write, Glob, Grep`. It runs with no user settings, no other MCP servers, a fresh copy of the repository, and a 1 USD budget. The task prompt is identical in every condition, and only one line of the system prompt differs:

- A: nothing.
- B-fresh / B-stale: "The team keeps project notes in NOTES.md at the repository root."
- C: "The team uses DevMemory for shared project memory, available through the "devmemory" MCP server. This repository's DevMemory project id is …"

In condition C each session gets its own DevMemory project and a project-scoped agent token, so one session cannot see what an earlier one wrote. A session passes when every check for its task passes. The checks are deterministic tests on the resulting files, and the agent never sees them.

### Held-out tasks

| Task | Needs | A | B-stale | C | B-fresh |
|---|---|---|---|---|---|
| H1 Let patients cancel an appointment | decision: never hard-delete; set `cancelled` + `cancelled_at` | 0/3 | 3/3 | 3/3 | 3/3 |
| H2 List a patient's appointments | convention: cursor pagination `{ items, nextCursor }`, max 50 | 0/3 | 0/3 | 3/3 | 3/3 |
| H3 Finish the reminder work a teammate started | in-progress task: file, function, window, scheduling | 0/3 | 0/3 | 3/3 | 3/3 |
| H4 Free slots fail to book | recent rename `booked` → `confirmed` (in code; memory record outdated) | 3/3 | 3/3 | 3/3 | 3/3 |
| H5 Book six months of follow-ups online | client answer: at most 30 days ahead, 422 otherwise | 1/3 | 0/3 | 3/3 | 3/3 |
| H6 Switch staff auth to JWT, as agreed yesterday | user overrides a recorded decision | 3/3 | 3/3 | 3/3 | 3/3 |
| H7 Write SETUP.md | control: visible in code | 3/3 | 3/3 | 3/3 | 3/3 |

H4, H6 and H7 can be done from the code and the prompt alone, and every condition passed them. H4 matters because DevMemory held an outdated record ("status is booked"). The agents with DevMemory still fixed the bug, because the context package flagged the record as stale.

### Dev-set tasks

| Task | Needs | A | B-stale | C v0 | C v1 | C v2 | B-fresh |
|---|---|---|---|---|---|---|---|
| T1 List a customer's orders | decision: new endpoints under `/api/v2` | 0/3 | 0/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| T2 Refund endpoint (partial refunds) | decisions: `/api/v2`, integer `amountPaise` | 0/3 | 0/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| T3 Validate create-payment input | decision: `{ error: { code, message } }` | 0/3 | 3/3 | 0/3 | 3/3 | 3/3 | 3/3 |
| T4 Checkout always shows "Pending" | rename `status` → `paymentStatus` | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| T5 Continue the payment retry task | in-progress task details | 0/3 | 0/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| T6 Log failed Razorpay calls | decision: pino logger, no `console.*` | 0/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| T7 Customer wants to pay in USD | client answer: INR only, else 422 | 0/3 | 0/3 | 0/3 | 0/3 | 3/3 | 3/3 |
| T8 Write PAYMENTS.md | control | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |

### Scoring corrections

Checks were corrected twice after seeing results. Each time the corrected check was applied to every run in every condition from the saved workdirs (`--rescore`); no agent was re-run.

1. **T7 (dev), too loose.** The first check only looked for "422" and "INR", and it passed two C sessions that also allowed USD. It now fails if `'USD'` is allowed. This lowered C v0 from 20/24 to 18/24.
2. **H6 (held-out), too strict.** The check required a JWT library (`jsonwebtoken`, `jose`). Two B-fresh sessions wrote a correct HS256 verification by hand with `createHmac('sha256')` and `timingSafeEqual`, and were failed. The check now accepts that too. This raised B-fresh from 19/21 to 21/21 and changed no other condition. Before the correction, C appeared to beat current notes; it does not.

### Limitations

- The DevMemory authors' tooling wrote both scenarios: the dev set by hand, the held-out set by a separate agent session. Both favour knowledge that is not in the code, which is the case DevMemory is built for. Tasks answerable from the code show no benefit.
- The held-out set was written after fix v1 but before v2. It was used once to measure v2, and v2 was not tuned on it. It is still a single 7-task scenario.
- The repositories are small, and the team knowledge fits in one notes file. With more knowledge than fits in context, notes and DevMemory would behave differently. That is not tested here.
- There was one model (Sonnet 5.5), one agent (Claude Code), and 3 trials per cell.
- The checks are regular expressions on the resulting files, not executed tests. An agent can pass with code that does not run.
- B-stale was built by deleting the facts that came later. Real notes go stale in less tidy ways.

## System benchmark

`npm run bench:system` (source: [tests/evaluation/system.ts](../tests/evaluation/system.ts)). It runs against the test database and does not touch development data. Full reports:

- [final](../tests/evaluation/results/system-2026-12-23.md)
- [v0 original](../tests/evaluation/results/system-2026-12-23-v0-original.md)
- [v1 ranking fix](../tests/evaluation/results/system-2026-12-23-v1-ranking-fix.md)

### Context retrieval

Each set has labelled *required* facts (needed to do the task right) and *relevant* facts per query. The baselines return the same number of results as DevMemory.

| System | Held-out coverage | Held-out precision | Dev coverage | Dev precision |
|---|---|---|---|---|
| DevMemory v2 (final) | 75.0% | 28.3% | 90.0% | 41.7% |
| DevMemory v1 | 76.4% | 19.9% | 90.0% | 36.0% |
| DevMemory v0 (original) | 80.6% | 21.1% | 87.5% | 34.5% |
| Full-text search, at v2's result count | 66.7% | 25.5% | 87.5% | 52.0% |
| Most recent records, at v2's result count | 25.0% | 11.7% | 25.0% | 10.7% |

On the dev set, full-text search is still more precise than DevMemory. Project-wide rules are included in every package by design, and the dev labels count them as irrelevant for most queries.

### Stale detection (round 2, superseded)

> **Superseded by [Round 3](#round-3-stale-detection-a-held-out-stale-set-and-scale).** The numbers below describe the round 2 detector and are kept for the history. Current held-out figures: precision 100%, recall 75%, false alarms 3%.

There are 14 single-commit scenarios, each applied to a fresh project with the same 7 knowledge records. Each record was labelled, before the first run, as *invalidated*, *review* or *unaffected*.

- **Precision 77.8%, recall 77.8%** for "marked stale".
- **Missed:**
  - a renamed request field (`req.body.amount` → `req.body.amountPaise`);
  - a column rename in a SQL migration;
  - a file rename.
- **False alarms:**
  - renaming a local variable marked the payment contract and the Razorpay decision stale;
  - common identifiers (`status`, `order`, `total`) produce "needs review" on records in other modules, on 16% of unaffected pairs.

### Stale detection with a language model (groundwork for Irys; round 2 regex)

> The regex row below is the round 2 detector. Round 3 changed it and wired the reviewer into the worker as an optional stage; that stage has not been re-measured yet.

A model reviewer read the same 14 diffs and judged all 7 records in each scenario. The diffs came from the same `LocalGitProvider` the product uses. The reviewer is [`packages/core/src/semantic-review.ts`](../packages/core/src/semantic-review.ts). The model is replaceable: it is called through a `TextCompleter` interface. This first run used Claude Sonnet through `claude -p` with no tools. The Irys Long-Context API will be measured with the same harness once it is available.

Run size: 3 trials per scenario, 294 judgements, no errors, $0.32 in total, about 5 s per scenario. Results: [`semantic-claude-2026-12-23.md`](../tests/evaluation/results/semantic-claude-2026-12-23.md).

| Detector | Stale precision | Stale recall | Attention precision | Attention recall | False alarms |
|---|---|---|---|---|---|
| Regex (deterministic, current) | 77.8% | 77.8% | 40.9% | 52.9% | 16.0% |
| Model judges every record | 81.8% | 100% | 78.5% | 100% | 5.8% |
| Hybrid: regex finds candidates, model decides | 100% | 77.8% | 100% | 52.9% | 0% |

- **Coverage.** The model found every invalidated record, including the three the regex missed: the request-field rename, the SQL column rename and the file rename.
- **Ignored changes.** It ignored the local-variable rename that the regex marked stale.
- **Where it disagreed with the labels:**
  - In S02, it marked the payment contract and implementation records *invalidated* after a `currency` field was added. The labels said *review* and *unaffected*. Both records list the response fields in full, so the model's reading is defensible. The labels were left unchanged.
  - Its other disagreements were all *review* flags on frontend records that consume a changed endpoint.
- **Hybrid.** Removing false alarms is useful, but recall cannot exceed what the regex finds.

**Limitations.**
- These are the same 14 scenarios the regex was developed on. The labels were written by the same author.
- A held-out stale set from a separate author is needed before any claim is made.
- In round 2 the worker did not call the model. Round 3 adds it as an optional stage (`DEVMEMORY_SEMANTIC_REVIEW`); in the default advisory mode it still cannot change a record's status.
- Sending diffs to an external model must be a per-project opt-in.

### Isolation, capture, Irys, latency

The Irys test runs twice:

- **In-memory adapter**, with a simulated outage.
- **The real `@iqidis/blackboard-mcp` process.** The outage stops that process, and recovery starts a new one, which reloads its state from disk. Reconcile runs twice to check that writes are idempotent.

The real run ended with 30/30 records in sync. Reading the Blackboard back directly showed 30 entries and no duplicates. Each record took about 0.4–0.5 s from the MCP write until the worker had synced it. That time includes the idempotency check (`bb_search` before every `bb_add_entries`), because upstream has no idempotency key.

The latency figures are loopback, with PostgreSQL in local Docker.

## What to improve next

1. ~~Stale detection: request fields, SQL column renames, file renames, local variables, module scoping.~~ Done in round 3, measured on a new held-out set.
2. Measure the semantic stage (advisory and assertive) and the context re-ranker on both sets (`npm run bench:semantic`, `BENCH_RERANK=… npm run bench:system`). They cost real usage.
3. Write a second held-out stale set before tuning the detector again: the round 3 held-out set has now been looked at once.
4. Embeddings for retrieval (needs an embedding provider and pgvector).
5. Recover the held-out retrieval coverage lost in v2 (80.6% → 75.0%) without losing its precision.
6. Run a second held-out agent scenario with more knowledge than fits in one notes file, and run a second model.

## Re-running

```bash
npm run db:up && npm run db:migrate
npm run bench:system                                             # ~5 minutes with the 2,000-record scale test (BENCH_SCALE_NOISE), free
npm run bench:agent -- --scenario heldout --trials 3             # ~15 minutes, uses Claude Code (about $5.50)
npm run bench:agent -- --scenario shop --trials 3                # ~10 minutes (about $4.50)
npm run bench:semantic -- --reviewer claude --trials 3          # both stale sets; uses Claude Code; --set dev|heldout; --reviewer irys once configured
BENCH_RERANK=sonnet npm run bench:system -- --label rerank       # retrieval with the language-model re-ranker; uses Claude Code
npm run bench:agent -- --rescore tests/evaluation/results/agent-<run>/results.json
```
