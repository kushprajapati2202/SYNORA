# Irys Blackboard compared with other agent memory tools

*Hands-on findings from the DevMemory team, 27 December 2026. Irys Hackathon Challenge 02, "Explore & Compare".*

## Summary

We ran four memory stores on the same workload, each as its real MCP server:

- **Irys Stateful Swarms Blackboard** (`@iqidis/blackboard-mcp` 0.2.4);
- the **reference MCP memory server** (`@modelcontextprotocol/server-memory` 2.2.4);
- **Basic Memory** (1.1.0);
- **DevMemory**, our project, which uses the Blackboard as its Irys layer.

- **Where the Blackboard is strongest:** the richest record model of the four. It has typed findings, confidence, source provenance, explicit supports / contradicts / supersedes links, open questions, a convergence check and an HTML export. It is also the fastest: writes take about 1–2 ms, with no service and no API cost.
- **Where it falls short as shared memory:**
  - Its search is an exact phrase match, so a task described in a sentence finds nothing (0 of 10 tasks).
  - A retried write creates a duplicate.
  - Two processes writing to the same store lost 7–10 of 20 writes in every trial, and in an earlier run one trial crashed.
- **Search:** Basic Memory found the most (10/10 tasks, 100% of needed facts by sentence). DevMemory was second (10/10, 93%).
- **What only DevMemory does:** after a commit renamed a field, it told the next agent that the contract describing it was outdated, and it refused an agent that asked for a project it was not given.

These results explain how DevMemory uses Irys. PostgreSQL is the system of record, and every knowledge version is replicated to the Blackboard. A single elected writer and an idempotency marker work around the two write problems. This report measures why those workarounds are needed.

## What we ran

| | |
|---|---|
| Workload | 20 facts from a shop project (8 decisions/conventions, 4 API contracts, 3 implementations, 5 tasks/bugs/questions) |
| Tasks | 10 developer tasks, each with the 1–2 facts it needs (15 needed facts in total) |
| Search modes | the task as a sentence ("Harden the login endpoint against brute force attacks") and one keyword we chose per task ("login") |
| Score | "found" = at least one needed fact in the top 5; recall = needed facts in the top 5 |
| Retry | the first fact written again, as a client does after a timeout, using the store's own retry key if it has one |
| Two writers | two server processes (DevMemory: two agent sessions) on one store, writing 10 facts each at the same time; facts counted after a restart; 3 trials |
| Restart | the server is stopped and started; facts counted again |

Script: [`tests/evaluation/memory-compare.ts`](../tests/evaluation/memory-compare.ts). Run it with `npm run bench:memory`. Raw results: [`tests/evaluation/results/memory-compare-2026-12-27.json`](../tests/evaluation/results/memory-compare-2026-12-27.json).

## Results

| Store | Write ms (p50 / p95) | Found by task sentence | Found by one keyword | Retried write | Two writers (3 trials, of 20) | Survives restart |
|---|---|---|---|---|---|---|
| **Irys Blackboard** | **1 / 3** | 0/10 · 0% | 10/10 · 87% | **duplicate** (20 → 21) | **10, 13, 13** | yes |
| MCP memory server | 3 / 14 | 0/10 · 0% | 10/10 · 87% | no duplicate | 20, 20, 20 | yes |
| Basic Memory | 512 / 1,068 | **10/10 · 100%** | **10/10 · 93%** | no duplicate | 20, 20, 20 | yes |
| DevMemory | 29 / 72 | 10/10 · 93% | 10/10 · 87% | no duplicate | 20, 20, 20 | yes |

Only DevMemory was tested on the next two checks. The other three stores have no connection to git and no notion of users or projects.

| Check | DevMemory | Others |
|---|---|---|
| A commit renames `status` to `paymentStatus`; does the next agent's context warn that "Create payment" is outdated? | yes | no mechanism |
| An agent installed for one project asks for another project | refused | no access control; any process that can read the files sees everything |

## Findings about the Irys Blackboard

### 1. Search needs the exact phrase

`bb_search` escapes the query and runs it as one case-insensitive regular expression (`dist/index.js`, `bb_search`). Results come back in the order entries were written, with no ranking. A task in natural language therefore matches nothing, while a single well-chosen keyword works (87% recall). An agent has to guess the right word. In our run, "Build the checkout page that shows whether the payment went through" returned no entries, and "checkout" returned two.

### 2. A retried write is a second entry

`bb_add_entries` has no client-supplied key. A client that times out and retries cannot tell whether the first write landed. In our run the retry produced 21 entries for 20 facts.

### 3. Two writers lose data or crash

In three trials, two processes writing 10 entries each left 10, 13 and 13 entries. In an earlier run of the same benchmark, one trial failed instead with:

`ENOENT: rename '.blackboard/<id>/state.tmp' -> '.blackboard/<id>/state.json'`

There are three causes in `dist/store.js`:

- Each process keeps the whole board in memory (`loadState` caches it) and writes it all back, so the last writer overwrites the other process's entries.
- Every process writes the same temporary file name (`state.tmp`), so one process's rename can remove the file the other is about to rename.
- Entry ids come from a per-process counter (`e1`, `e2`, …), so two processes can hand out the same id.

A team where two agents share one project directory hits this directly.

### 4. What it does better than the others

- **Record model.** Typed entries (observation, analysis, calculation, strategy, gap), confidence, source document and evidence, and explicit supports / contradicts / supersedes links. The memory server stores flat strings on graph nodes. Basic Memory has observations and relations in Markdown, but no confidence or contradiction tracking.
- **Process tools.** `bb_convergence` reports what blocks a conclusion, and `bb_synthesis` assembles an answer from the recorded state. The other stores have nothing comparable.
- **Cost and speed.** It runs locally with no service, model or API calls, and is the fastest store we measured.

The Blackboard is designed for one agent (or one process) building up analysis, and it is very good at that. The problems above appear when it is used as shared team memory, which is the use DevMemory needed.

## How DevMemory works around them

| Blackboard behaviour | DevMemory's approach |
|---|---|
| No idempotent write | Each entry carries a marker `⟦dm:<id>:v<n>⟧`. Before writing, the adapter searches for it and skips the write if it exists. This costs one extra call per write. |
| Unsafe with two writers | One worker holds a PostgreSQL advisory lock and is the only process that writes to the Blackboard. |
| Phrase-only search | Agents never search the Blackboard. They read DevMemory's ranked context from PostgreSQL, and the Blackboard is a replica. |
| No access control | The Blackboard runs on the server and is never exposed to clients. Access is checked in PostgreSQL row-level security. |

## Suggestions for `@iqidis/blackboard-mcp`

1. **`idempotency_key` on `bb_add_entries`.** If an entry with the key exists, return it instead of adding another.
2. **Safe concurrent writes.** Re-read `state.json` under a file lock before applying a write, and use a unique temporary file per write. Or document that one process per directory is required.
3. **Ranked search.** Match on terms rather than the whole phrase, and rank by how many terms match. Basic Memory shows the difference this makes: 100% versus 0% on task sentences.
4. **Ids that are unique across processes.** For example, random or time-based ids instead of a per-process counter.

Items 1 and 2 were already in our upstream notes ([`docs/upstream-blackboard-notes.md`](../docs/upstream-blackboard-notes.md)). This benchmark measures them.

## The Irys workspace (core.iqidis.ai)

The Irys workspace provided to participants is a signed-in, organisation-based web product ("Sign in to your legal AI workspace", 7-day trial). Its features and any API are not visible without signing in.

**Status: to be completed by the team after a hands-on session.** It will cover:
- the features the dashboard offers;
- whether an API (such as the Long-Context API) is documented;
- the same two questions about this repository's README asked in Irys and in a general assistant, with answers, timing and correctness.

DevMemory already has a placeholder reviewer for the Irys Long-Context API ([`tests/evaluation/irys-completer.ts`](../tests/evaluation/irys-completer.ts)). Once the API format is known, it can be benchmarked against Gemini and Claude on the same change-review scenarios.

## Limits of this comparison

- **The workload is small.** It has 20 facts and 10 tasks, and we wrote the keywords ourselves. Larger stores would separate the search results further.
- **We built one of the stores.** DevMemory is our product. It did not win search: Basic Memory's local embeddings found more. The facts DevMemory still misses share no word with the task (for example "Create payment" for a checkout page), which keyword search cannot bridge.
- **Basic Memory's model download is excluded.** It downloads an embedding model on first start, so we warmed its cache before measuring. Its first run is much slower than the numbers above.
- **Mem0, Zep and Letta were not run.** They need hosted services or an LLM key, so they are not in the table. From their documentation and press coverage, Mem0 and Zep offer hosted memory layers with MCP access, and Zep keeps a temporal graph (Graphiti). We did not verify any of their behaviour ourselves.
- **Timings come from one WSL2 laptop.** They are useful for comparing stores with each other, not as absolute figures.
