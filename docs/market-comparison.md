# DevMemory compared with other AI memory tools

*Measured 27 and 29 December 2026. Every number below comes from a run in this repository; the scripts and raw results are linked at the end.*

## Summary

Many tools already give AI agents memory. We ran the open-source ones on the same data as DevMemory and checked the closed ones against their documentation.

- **Keeping memory true after the code changes.** Over 20 real commits, DevMemory flagged **all 20** memories that a commit made wrong, and an agent never got one of them without a warning. Graphiti, the engine behind Zep, caught **13 of 20**. Mem0 caught **none**: it adds the new fact next to the old one and never marks either. Files such as AGENTS.md, the MCP memory server, Basic Memory and the Irys Blackboard have no way to notice.
- **Where others win.** Mem0 and Basic Memory found slightly more of the right facts from a plain task sentence (100% against DevMemory's 93%). Graphiti raised far fewer false alarms (0.6% against 8.6%).
- **What only DevMemory does.** It reads the commit from git itself, sends doubtful memories to a person to review, and refuses an agent that asks for a project it was not given.

## What we ran

| | |
|---|---|
| Tools run | **Mem0** (open source, 2.2.1), **Graphiti** (Zep's open-source temporal graph engine, 1.0.1, on FalkorDB), **DevMemory**. From the 27 December benchmark: **Basic Memory** 1.1.0, the **reference MCP memory server** 2.2.4, the **Irys Blackboard** 0.2.4 |
| AI model | Gemini 3.5 Flash on Vertex AI for every tool that uses one, with `gemini-embedding-001` for embeddings |
| Staleness data | The held-out set: 10 memories about a small billing API and 20 commits (renamed fields, removed routes, a vendor swap, and so on). It was written by a separate session that never saw DevMemory's detector. For each commit, the memories it makes wrong and the ones worth a second look were labelled before anything was run |
| How other tools got the commit | Each commit, with its message and full diff, was added to the tool as a new memory. No tool does this by itself, so this is the most generous setup we could give them |
| Search data | 20 facts from a shop project and 10 developer tasks written as sentences (the 27 December benchmark). "Found" means at least one needed fact is in the top 5 |
| Trials | DevMemory's AI review: 3 trials, averaged. Mem0 and Graphiti: 1 trial each |

## Result 1: does the memory notice when the code changes?

20 commits × 10 memories = 200 cases. In 20 of them the commit made the memory wrong. In 34 the memory was affected: either wrong, or worth a second look. The remaining 166 were not affected.

| Tool | Wrong memories caught (of 20) | Affected memories flagged (of 34) | False alarms (of 166) | Agent handed a wrong memory with no warning (of 20) | Time per commit |
|---|---|---|---|---|---|
| **DevMemory**, git rules + Gemini review (the live default) | **20 (100%)** | **34 (100%)** | 14 (8.6%) | **0** | rules: instant; review: 7.4 s median |
| DevMemory, git rules only (no AI) | 16 (80%) | 24 (71%) | 5 (3.0%) | 4 | instant |
| Graphiti (Zep engine) | 13 (65%) | 15 (44%) | **1 (0.6%)** | 13 | 22.5 s median |
| Mem0 | 0 | 0 | 0 | 20 | 8.5 s median |
| AGENTS.md / CLAUDE.md, MCP memory server, Basic Memory, Irys Blackboard | no mechanism | no mechanism | – | 20 | – |

What the numbers mean:

- **DevMemory** marks a memory *stale* when the diff removes or renames something it names (15 of the 20, always correctly). Anything else the Gemini review doubts goes to a *needs review* queue for a project lead. Both states reach the next agent as a warning in its context.
- **Graphiti** turns each memory into several small facts and marks a fact invalid when a later message contradicts it. It invalidated the right fact in 13 commits. But when an agent searched for that memory, 13 times out of 20 it still received another, unmarked fact from the same memory, so the agent saw the outdated information anyway.
- **Mem0** (since its April 2026 algorithm) only adds memories when new information arrives. Every commit produced a new memory, such as "renamed the response field `number` to `invoiceNumber`", and the old memory stayed exactly as it was. In 11 of 20 searches the agent got both, with nothing saying which one is current.
- **DevMemory's cost of catching everything** is more false alarms: about 14 of 166 unaffected memories were sent to review. Without the AI review, false alarms drop to 3%, but 4 wrong memories get through.

## Result 2: does the agent find the right memory?

The same 20 facts and 10 task sentences for every tool.

| Tool | Tasks with a needed fact in the top 5 | Needed facts found | Time to save one memory (p50) |
|---|---|---|---|
| Mem0 | **10/10** | **100%** | 5.2 s |
| Basic Memory | **10/10** | **100%** | 0.5 s |
| **DevMemory** | **10/10** | 93% | **29 ms** |
| Graphiti (Zep engine) | 6/10 | 53% | 12.3 s |
| MCP memory server | 0/10 | 0% | 3 ms |
| Irys Blackboard | 0/10 | 0% | 1 ms |

Mem0 and Basic Memory are slightly better at search. Graphiti found fewer of the facts because some never made it into its graph: the payment-retry and product-pagination facts were not in any of its results. DevMemory saves a memory about 180 times faster than Mem0 because it does not call an AI model on write.

## Result 3: who can read what?

| Tool | Access control |
|---|---|
| **DevMemory** | Organisations, projects and roles, enforced by PostgreSQL row-level security. In the 27 December test, an agent asking for a project it was not given was refused |
| Mem0, Graphiti (open source) | Memories are separated by a `user_id` or `group_id` that the caller passes in. There is no sign-in or role check, so any code with access to the store can read everything |
| MCP memory server, Basic Memory, Irys Blackboard | None. Anyone who can read the files sees everything |

## Tools we could not run

These are paid or closed. The notes come from their own documentation, read in December 2026.

| Tool | What it does | Limitation compared with DevMemory |
|---|---|---|
| GitHub Copilot Memory | Saves repository facts with code citations and re-checks them when it reads them | Works only inside GitHub Copilot and only per repository. The check is silent: nobody is told what broke, and users cannot record decisions or contracts themselves |
| Claude Code auto memory, Windsurf memories | Automatic notes | Stored on one machine, not shared with the team |
| Unblocked | Answers from Slack, Jira, Confluence and code for any MCP agent | Read-only: agents cannot record decisions. Freshness depends on re-reading sources, not on checking commits |
| ByteRover | Shared team "drives" for any MCP agent | Updates only when someone uploads a file again; no git link |
| Swimm | Checks human-written docs against code in CI | For documentation, not for agents' decisions and API contracts |

## Limits of this comparison

- Mem0 and Graphiti ran once each. LLM output varies, so expect their numbers to move by a commit or two between runs.
- Feeding commits into Mem0 and Graphiti as text is our own setup; neither product watches git. In normal use they would see no commits at all and catch nothing.
- The held-out commits were written without reading DevMemory's detector, but DevMemory's review prompt is ours, while the other tools ran with their default prompts.
- All tools used one model, Gemini 3.5 Flash. Results with other models may differ.
- 20 commits is a small set. Treat the differences of one or two cases as noise.

## Files

- Shared inputs: [`tests/evaluation/market/export.ts`](../tests/evaluation/market/export.ts)
- Mem0 and Graphiti runs: [`run_mem0.py`](../tests/evaluation/market/run_mem0.py), [`run_graphiti.py`](../tests/evaluation/market/run_graphiti.py), scoring in [`score.py`](../tests/evaluation/market/score.py), how to run in [`README.md`](../tests/evaluation/market/README.md)
- Raw results: [`market-mem0-2026-12-29.json`](../tests/evaluation/results/market-mem0-2026-12-29.json), [`market-graphiti-2026-12-29.json`](../tests/evaluation/results/market-graphiti-2026-12-29.json), DevMemory: [`semantic-gemini-heldout-2026-12-29-gemini-heldout.json`](../tests/evaluation/results/semantic-gemini-heldout-2026-12-29-gemini-heldout.json)
- Search benchmark and the Irys Blackboard findings: [Irys Blackboard compared with other agent memory tools](../reports/Irys%20Blackboard%20compared%20with%20other%20agent%20memory%20tools.md)
