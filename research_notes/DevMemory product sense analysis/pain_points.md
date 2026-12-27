# Developer pain points with AI coding assistants in teams (evidence for DevMemory), as of Dec 2026

Notes: [S] = survey or controlled study data, [A] = anecdote or community voice, [2°] = secondary source, primary not checked. Research was capped at about 15 tool calls, so coverage is uneven. See the Gaps sections.

## 1. Adoption: how many developers use AI tools, and how many use several

### Takeaway
AI coding tools are now the default (80–90% use them; over 70% daily). Using several tools at once is the norm: 70% of engineers in one 2026 survey use 2–4 tools at the same time. This directly supports DevMemory's "agent-neutral" premise.

### Cited Findings
- [S] 2025 Stack Overflow: 80% of developers use AI tools in their workflows. 84% use them or plan to. — [Stack Overflow blog 2025](https://stackoverflow.blog/2025/07/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here); [The Register](https://www.theregister.com/2025/07/29/coders_are_using_ai_tools/)
- [S] 2025 Stack Overflow: 30.9% use AI agents at work (14.1% daily, 9% weekly, 7.8% monthly or less). 37.9% have no plans to use agents. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- [S] 2026 Stack Overflow (30,903 responses, published Oct 6, 2026): coding assistants or agents are the top AI use case (66%). 73% of those users use them daily. Over 70% of respondents use AI daily, and 31% of daily users use it 4+ hours per day. Among assistant/agent users, Claude Code is used by 66% and GitHub Copilot by 59%. Since that adds up to more than 100%, many respondents use both. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai); [Agentic Weekly summary](https://www.agenticweeklyhq.com/posts/stack-overflow-2026-survey-ai-coding-agents-what-developers-use)
- [S] 2026 Stack Overflow, tool switching in the past year: 33.7% did not switch. 25.1% switched for better output quality, 10.6% because their organization required or recommended another tool, 7.4% for better workflow integration, and 6.4% for lower cost. About two-thirds have therefore switched tools within one year, so any memory stored inside one vendor's tool is at risk of being lost. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai)
- [S] 2026 Stack Overflow notes a "notable gap" between current adoption and stated interest in AI memory and agent orchestration tools. The page gives no figures. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai)
- [S][2°] Pragmatic Engineer AI tooling survey 2026 (906 engineers, Jan–Feb 2026): 70% use 2–4 AI tools at the same time, 15% use one, and 15% use 5 or more. At companies with 10,000+ employees, Copilot (56%) leads Claude Code. At the smallest companies, Claude Code is used by 75% and Cursor by 42%. — [gu-log summary](https://gu-log.vercel.app/en/posts/en-mp-270-20260409-pragmaticengineer-2026-ai-claude-code), original at [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/ai-tooling-2026) (paywalled, not checked)
- [S][2°] JetBrains AI Pulse (10,000+ developers, Jan 2026): 90% regularly use at least one AI tool at work. Claude Code adoption at work reportedly rose from 18% to 39% during 2026. — [JetBrains Research blog](https://blog.jetbrains.com/research/2026/04/which-ai-coding-tools-do-developers-actually-use-at-work/) (seen only in a search snippet); [Agentic Weekly](https://www.agenticweeklyhq.com/posts/stack-overflow-2026-survey-ai-coding-agents-what-developers-use)
- [S][2°] Sonar State of Code 2026: development teams use 4 different AI tools on average. — [Sonar report PDF](https://www.sonarsource.com/state-of-code-developer-survey-report.pdf) (seen only in a search snippet)
- [2°] Faros AI blog, via Agentic Weekly: experienced developers run about 2.3 AI tools at once. The source is a single, unverified blog. — [Agentic Weekly](https://www.agenticweeklyhq.com/posts/stack-overflow-2026-survey-ai-coding-agents-what-developers-use)

### Inferences
- With several tools per developer and per team, plus roughly two-thirds switching tools each year, project knowledge kept in one vendor's memory (Claude auto-memory, Cursor memories) fragments. A store that works across tools over MCP addresses a real structural gap.
- Stack Overflow 2026 reports interest in memory tools running ahead of adoption. That supports demand, but it also means the category is still unproven.

### Gaps
- GitHub Octoverse 2025/2026, Google DORA 2025 (State of AI-assisted Software Development), and the Retool survey were not checked for lack of tool-call budget.
- No primary source found for the share of developers who use more than one tool *on the same project or team*, which is the exact scenario DevMemory targets.

## 2. Context loss: agents lack project context and need things re-explained

### Takeaway
Hard survey numbers that isolate "AI doesn't know my codebase" are scarce. Stack Overflow does not ask it directly. The strongest evidence is the "almost right" frustration (66%), the open GitHub feature request for shared team memory in Claude Code, and METR's slowdown result on mature codebases.

### Cited Findings
- [S] 2025 Stack Overflow: the top frustration is "AI solutions that are almost right, but not quite" (66%). Next is "Debugging AI-generated code is more time-consuming" (45.2%). Only 4% report no problems. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai). Note: the Stack Overflow blog post words this differently (it presents 45% as the top frustration and 66% as spending more time fixing). The survey results page is the primary source, so use 66% / 45.2%.
- [S] 2025 Stack Overflow: 20.8% use AI mostly, and 32.7% partly, for "Learning about a codebase". — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- [S] METR randomized trial (2025): 16 experienced open-source developers did 246 tasks on mature repositories they had worked on for 5 years on average. With AI allowed (mainly Cursor with Claude 3.5/3.7 Sonnet), they were 19% slower. They had expected a 24% speedup and afterwards still believed they had been 20% faster. METR says this is a snapshot and does not show AI is useless. — [METR blog](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/); [arXiv 2507.09089](https://arxiv.org/pdf/2507.09089)
- [A] Claude Code GitHub issue #38536, "Feature Request: Shared Team Memory for Claude Code" (opened Mar 25, 2026, still open in Dec 2026, about 45 comments, 12 👍, with duplicates such as #111973 closed into it): "Claude Code's memory system is individual-only." "This is the single biggest efficiency bottleneck for teams adopting Claude Code seriously." "Documentation is written once and goes stale. This is living memory that grows with the team." Requested features: a team pool, promotion from personal to shared memory, role-aware access, and audit of who wrote what and when. — [GitHub #38536](https://github.com/anthropics/claude-code/issues/38536)
- [A] Related open Claude Code issues: shared memory directory (#39195), memory across projects (#36561), repo-local memory in .claude/memory (#38519), portable memory across machines (#25739). — [#39195](https://github.com/anthropics/claude-code/issues/39195), [#36561](https://github.com/anthropics/claude-code/issues/36561), [#38519](https://github.com/anthropics/claude-code/issues/38519), [#25739 mirror](https://claudeissues.com/issue/25739-feature-portable-project-memory-across-machines-multi-device-workflow) (not opened directly except #38536)
- [Docs] Anthropic's docs say the project CLAUDE.md is shared with the team through source control, while auto memory is machine-local and not shared. — [Claude Code memory docs](https://docs.claude.com/en/docs/claude-code/memory)

### Inferences
- Vendors still ship per-user memory. Users ask for team memory, and in #38536 the requested design points (permissions, provenance, staleness) closely match DevMemory's design.
- METR's slowdown was largest where developers already had deep context the AI lacked. This is consistent with, but does not prove, a "missing project context" cost.

### Gaps
- No survey found with a direct "% who say AI lacks codebase context" figure from 2025–2026. Candidate sources to check: Qodo State of AI Code Quality 2025, JetBrains Developer Ecosystem 2025, DORA 2025.
- Reddit and Hacker News threads on "re-explaining to the agent every session" were not collected.

## 3. Trust and accuracy

### Takeaway
Trust is low and has been falling: in 2025, 46% distrusted AI accuracy and 33% trusted it. 87% worry about agent accuracy. In 2026, trust is conditional: 48% trust AI when they can easily check the answer.

### Cited Findings
- [S] 2025 Stack Overflow: 32.7% trust AI accuracy (3.1% highly) and 45.7% distrust it (19.6% highly). Experienced developers distrust it most (2.5% highly trust, about 20% highly distrust). — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- [S] Stack Overflow's blog says trust in AI accuracy fell from 40% to 29%. This differs from the 33% on the results page, probably because a different question or subgroup was measured. Treat the two as unreconciled. Favorable views fell from 72% to 60%. — [Stack Overflow blog 2025](https://stackoverflow.blog/2025/07/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here)
- [S] 2025 Stack Overflow, AI agent concerns: 86.9% are concerned about the accuracy of agent information, 81.4% about data security and privacy, and 46.2% say integrating agents with existing tools is difficult. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- [S] 75% would still ask another person when they don't trust the AI's answer. — [Stack Overflow blog 2025](https://stackoverflow.blog/2025/07/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here)
- [S] 2026 Stack Overflow: 48% trust AI when they can easily validate the answers. 16% trust it for most tasks other than important work decisions. Overall favorable views outnumber unfavorable ones by almost 3 to 1. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai)

### Inferences
- "Trust when it can be checked" supports DevMemory's provenance and staleness flags (who wrote it, from which commit, whether it is stale). They make agent context checkable, though that has not been measured.
- The 81% data security and privacy concern supports permission-aware scoping, especially for agencies.

### Gaps
- No 2025–2026 number found on hallucinated or outdated APIs specifically.

## 4. Team coordination: searching, handover, onboarding, knowledge silos

### Takeaway
Atlassian 2025 (3,500 developers and managers) shows the AI time savings (68% save 10+ hours a week) are cancelled out by organizational friction. Half lose 10+ hours a week, and "finding information" is the top time-waster. This is the strongest quantified team-level pain.

### Cited Findings
- [S] Atlassian State of Developer Experience 2025 (3,500 developers and managers, 6 countries): 99% report time savings from AI, and 68% save more than 10 hours a week. Yet 50% lose 10+ hours a week, and 90% lose 6+ hours, to organizational inefficiencies. The top time-wasters are finding information (services, docs, APIs), adapting to new technology, and context switching between tools. Search and finding information is the top non-coding use of GenAI. — [Atlassian blog](https://www.atlassian.com/blog/developer/developer-experience-report-2025); [Atlassian report page](https://www.atlassian.com/teams/software-development/state-of-developer-experience-2025); [ITPro](https://www.itpro.com/software/development/atlassian-says-ai-has-created-an-unexpected-paradox-for-software-developers-theyre-saving-over-10-hours-a-week-but-theyre-still-overworked-and-losing-an-equal-amount-of-time-due-to-organizational-inefficiencies)
- [2°] diginomica estimates the cost at about $7.9M a year for a company with 500 developers. This is the outlet's own extrapolation, not a figure from the report. — [diginomica](https://diginomica.com/state-developer-experience-ai-gains-organizational-blindness-says-Atlassian)
- [A] Handover scenarios listed in #38536: sprint handoffs, consulting a domain expert, investigation handoff from engineering manager to engineer, incident response, onboarding. One commenter: "sessions don't travel at all." Another warned that a receiving agent "can inherit a stale investigation as if it were still current truth." — [GitHub #38536](https://github.com/anthropics/claude-code/issues/38536)

### Inferences
- The Atlassian paradox is a good framing: AI speeds up individuals, but team knowledge flow is the bottleneck. DevMemory targets the bottleneck rather than individual speed.

### Gaps
- No 2025–2026 figures collected on onboarding time, bus factor, or the cost of tribal knowledge. Stack Overflow 2024 had "searching for answers" time figures (2024 data), and the Cortex 2024 State of Developer Productivity covers onboarding. Neither was checked.

## 5. Documentation drift: stale CLAUDE.md, AGENTS.md and rules files

### Takeaway
Since late 2026 there is controlled evidence that stale instruction files mislead agents. Agents follow stale guidance, do not repair the file, and carry stale values into patches that fail tests. This is the most direct evidence for DevMemory's "git push marks knowledge stale" feature.

### Cited Findings
- [S] Mehtiyev, Tadesse, Arkoh, Assunção, "When Instruction Files Go Stale: Documentation Debt and Hidden Cost in Coding Agents" (arXiv 2611.09802, Nov 6, 2026): 22 maintenance tasks, each run with a stale, corrected, or removed instruction file, 732 runs from 2 models. Agents "follow stale guidance when it is relevant to their tasks," sometimes even when correct information was available elsewhere. With a stale test command, Sonnet 5.5 needed about 2 extra tool calls per run (about a third more). Agents recovered from immediate failures, but none repaired the instruction file. Correcting the file eliminated operations on obsolete paths. — [arXiv 2611.09802](https://arxiv.org/abs/2611.09802)
- [S] Sheikh, "Same Stale Fact, Different Carrier" (arXiv 2612.33355, Dec 20, 2026): 24 bug-fix tasks, 8 Python repositories, 3 Claude models, 1,608 runs. A stale fact in AGENTS.md caused detectable stale influence 33 points (Haiku 5.5) to 38 points (Sonnet 5.5, adjusted p=0.015) more often than the same fact in an inline comment. The primary outcome (stale value reaching the final patch) was +12.5 points and not significant (p=0.25). All 39 patches containing stale values came from "silent drift" tasks. 25 of them failed upstream tests and passed once the stale token was replaced. A one-sentence "trust the code" instruction had no measurable effect. — [arXiv 2612.33355](https://arxiv.org/abs/2612.33355)
- [2°] Reported "Xu & Wu" October 2026 study: Claude Code and Codex followed a stale CLAUDE.md or AGENTS.md over the code in 90.1% of convention choices (40 projects, 320 runs). Claude Code flagged the conflict in 79 of 80 runs yet still followed the file 86.2% of the time. A one-sentence fix reportedly raised code-following to about 91.4%. Not verified: the blogs give inconsistent arXiv IDs, and the fix result conflicts with Sheikh's null result above. — [DEV Community](https://dev.to/seanjhkwon/why-stale-claudemd-and-agentsmd-files-override-working-code-in-901-of-runs-and-the-10i2); [stackchief](https://stackchief.com/blog/Study%3A%20Coding%20Agents%20Follow%20Stale%20Instruction%20Files%20Over%20the%20Code)
- [2°] "73.8% of AI configuration files in 441 company repositories were committed once and never modified." Seen only on a vendor blog, with no primary source found. — [graphify blog](https://graphify.com/blog/stale-claude-md-and-agents-md)
- [A] "Documentation is written once and goes stale." — [GitHub #38536](https://github.com/anthropics/claude-code/issues/38536)

### Inferences
- Peer-reviewed-style evidence now shows (a) agents trust instruction files over the code, (b) agents do not fix those files, and (c) silent drift is where harm happens. Automatic staleness detection tied to code changes targets exactly (c).
- Caution: these studies use small Python projects, as DevMemory's own evaluation does. External validity is limited on both sides.

### Gaps
- No reliable prevalence figure for how often CLAUDE.md or AGENTS.md go stale in real repositories (the 73.8% figure is unverified).

## 6. Agencies and multi-client work

### Takeaway
No direct evidence found. The nearest proxy is Stack Overflow's 81.4% concern about agent data security and privacy.

### Cited Findings
- [S] 81.4% are concerned about data security and privacy when using AI agents. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- [A] #38536 commenters ask for role-aware access, access control "enforced below the MCP layer", and offboarding, noting that revoking access "only stops future reads." — [GitHub #38536](https://github.com/anthropics/claude-code/issues/38536)
- [A] Cursor memories were unavailable for users with Privacy Mode on, which shows a tension between memory features and confidentiality. — [Cursor forum](https://forum.cursor.com/t/cant-turn-on-memories-disabled/100701)

### Gaps
- No survey or community data found on agency developers switching between client projects, or on client-confidentiality rules for AI tools. This is a real gap: the agency persona is not backed by evidence in these notes.

## 7. Counter-evidence: reasons the pain may be overstated

### Takeaway
Arguments against: vendor memory features have been unreliable and partly withdrawn (Cursor), a substantial minority does not use agents at all, CLAUDE.md is already shared through git, and some "stale context" fixes may be cheap prompt tweaks (though one study found no effect). Team memory also adds context-token cost and governance overhead.

### Cited Findings
- [A] Cursor's Memories feature: users report it switching back on after being turned off, memories not being saved, and the management UI being removed in 2.1.x. Staff gave conflicting statements on whether the feature was removed and advised moving memories into Rules. This shows that automatic memory is hard to get right and that vendors fall back to explicit rules files. — [Cursor forum: won't stay off](https://forum.cursor.com/t/1-5-6-memories-wont-stay-off/132189); [memory no longer works](https://forum.cursor.com/t/cursor-memory-doesnt-longer-work/136128); [are my memories gone](https://forum.cursor.com/t/are-my-memories-gone/144057)
- [S] 37.9% of developers in 2025 used no AI agents and had no plans to. 13.8% used AI only for autocomplete. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- [Docs] The project CLAUDE.md is already team-shared through git, so a simple, free baseline exists. — [Claude Code memory docs](https://docs.claude.com/en/docs/claude-code/memory)
- [A] #38536 commenters: "Team memory has a per-session context tax, and it's larger than the storage problem." "The hard part is governance, not picking a store." One asked whether stale shared memory had caused real problems at all. — [GitHub #38536](https://github.com/anthropics/claude-code/issues/38536)
- [S] Removing a stale instruction file prevented most obsolete-path operations, so "less context" can beat "more context". — [arXiv 2611.09802](https://arxiv.org/abs/2611.09802)
- [S] METR caveat: the 19% slowdown is a snapshot with early-2025 models and shows nothing about memory tools specifically. — [METR](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/)
- [A] Many comments on #38536 are vendor pitches, so the space is crowded and some of the "demand" signal is self-interested. — [GitHub #38536](https://github.com/anthropics/claude-code/issues/38536)

### Inferences
- An honest framing: the pain is real for teams already using several agents together, about 30–40% of developers and growing. For solo developers and teams using only autocomplete, a git-tracked CLAUDE.md may be enough.
- Since stale context actively harms agents, a memory product with weak staleness detection could make things worse. This ties back to DevMemory's own measured 78% stale recall and 16% false-alarm rate.

### Gaps
- Hacker News and Reddit (r/ClaudeAI, r/cursor, r/ExperiencedDevs) threads were not collected, for lack of budget. No community-sentiment quotes are included beyond GitHub and the Cursor forum.
- ChatGPT memory complaints and Windsurf memory complaints were not researched.
