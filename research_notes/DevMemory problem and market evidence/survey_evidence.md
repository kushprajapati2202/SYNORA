# Survey and study evidence for DevMemory's problem: context loss, trust, multiple tools, and handover (verified against primary sources, Dec 2026)

Legend: **VERIFIED** means I read the figure on the publisher's own page during this session (Dec 23, 2026). **UNVERIFIED** means it came only from a search snippet or a secondary source, or the primary page blocked fetching. Fetches were done with a summarising web fetch tool, so the wording is exact where it is in quotes and paraphrased otherwise.

## 1. Stack Overflow Developer Survey 2025 and 2026: adoption, agents, trust, frustrations

### Takeaway
Stack Overflow 2025 (about 49k respondents; around 31–34k answered the AI questions) shows near-universal AI use (84% use it or plan to), about 31% using agents, more distrust (45.7%) than trust (32.7%), and "almost right, but not quite" as the top frustration (66%). The 2026 survey shows more than 70% using AI daily, Claude Code at 66% and Copilot at 59% among agent users (overlapping, so many developers use more than one tool), and two-thirds switching tools within a year. Neither year asks a direct question about lack of codebase context.

### Cited Findings
- **VERIFIED.** SO 2025, "Do you currently use AI tools in your development process?" (33,662 responses): daily 47.1%, weekly 17.7%, monthly or infrequently 13.7%, plan to soon 5.3%, no plans 16.2%. That gives about 84% using or planning to use AI tools. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- **VERIFIED.** SO 2025, "Are you using AI agents in your work (development or otherwise)?" (31,877 responses): daily 14.1%, weekly 9%, monthly or infrequently 7.8%. That is 30.9% using agents. 17.4% plan to, 13.8% use "copilot/autocomplete mode only", and 37.9% have no plans. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- **VERIFIED.** SO 2025, "How much do you trust the accuracy of the output from AI tools as part of your development workflow?": highly trust 3.1%, somewhat trust 29.6% (32.7% trust); somewhat distrust 26.1%, highly distrust 19.6% (45.7% distrust). — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- **VERIFIED.** SO 2025, "When using AI tools, which of the following problems or frustrations have you encountered?" (31,476 responses): "AI solutions that are almost right, but not quite" 66%; "Debugging AI-generated code is more time-consuming" 45.2%; "I've become less confident in my own problem-solving" 20%; "It's hard to understand how or why the code works" 16.3%; "I haven't encountered any problems" 4%. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- **VERIFIED.** SO 2025 statements about AI agents, strongly plus somewhat agree:
  - "I am concerned about the accuracy of the information provided by AI agents": 57.1% + 29.8%, about 87%.
  - Security and privacy of data: 56.1% + 25.3%, about 81%.
  - "Integrating AI agents with my existing tools and workflows can be difficult": 16.5% + 29.7%, about 46%.
  — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- **VERIFIED.** SO 2025, "Learning about a codebase": 20.8% currently mostly use AI and 32.7% partially, so 53.5% already use AI to learn a codebase. "Creating or maintaining documentation": 24.8% mostly and 27.3% partially. — [survey.stackoverflow.co/2025/ai](https://survey.stackoverflow.co/2025/ai)
- **VERIFIED (blog, primary publisher).** The SO blog headline figures: 80% use AI tools, trust fell to 29% (from 40%), and positive sentiment fell to 60% (from 72%). The 29% versus the 32.7% on the results page is unreconciled, so prefer the results page. — [Stack Overflow blog, Jul 29 2025](https://stackoverflow.blog/2025/07/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here) (read in an earlier session, not re-fetched today)
- **VERIFIED.** SO 2026: "Of the over 70% of respondents who use AI daily, 31% use it over four hours per day." Coding assistants and agents are the top AI use case at 66%, and 73% of their users use them daily. Claude Code (66%) and GitHub Copilot (59%) are "the leaders for coding agents"; Cursor and Codex are not named on the page. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai)
- **VERIFIED.** SO 2026, tool switching in the past year (n=13,144): 33.7% did not switch; 25.1% switched for better output quality; 10.6% because the organisation required or recommended another tool; 6.4% for lower cost. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai)
- **VERIFIED.** SO 2026: 48% trust AI "when they can easily validate the answers", and 16% trust it for most tasks other than important work decisions. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai)
- **VERIFIED (no number).** SO 2026: "AI memory and agent orchestration tools show a notable gap between current adoption and stated interest." The page gives no percentages for memory tools. — [survey.stackoverflow.co/2026/ai](https://survey.stackoverflow.co/2026/ai)
- **Not found.** SO 2026 has no frustrations or challenges question on its AI page. Its earlier summary in pain_points.md does not claim one, which is correct.

### Inferences
- "Almost right, but not quite" (66%) and 87% concern about agent accuracy are consistent with missing project knowledge, but SO does not attribute them to context. Present them to judges as "trust/accuracy pain", not as "context pain".
- Claude Code at 66% and Copilot at 59% among agent users must overlap, which implies a large share of developers use more than one agent. Together with about 66% switching tools within a year, that supports agent-neutral memory.

### Gaps
- SO gives no figure for "AI lacks knowledge of my codebase". Qodo (section 3) is the best substitute.
- The SO 2026 total sample size is not shown on the AI page. pain_points.md says 30,903 responses, but I did not re-verify it.

## 2. Atlassian State of Developer Experience 2025 and 2026: time lost to finding information

### Takeaway
Both years rank "finding information" as the top source of friction. In 2025, 50% of developers lost 10+ hours a week to organisational inefficiencies even as 68% saved 10+ hours with AI. In 2026, 87% say AI helps them ship faster, yet 72% face the same or more friction, and the share saving 10+ hours fell to 25%.

### Cited Findings
- **VERIFIED.** Atlassian 2025 (blog by Andrew Boyagi, Jul 9, 2025; 3,500 developers and managers in 6 countries):
  - "Almost all developers (99%) now report time savings by using AI tools", and 68% save more than 10 hours a week.
  - 50% lose 10+ hours a week and 90% lose 6+ hours, "largely due to organizational inefficiencies".
  - The top time-wasters are finding information (services, docs, APIs), adapting to new technology, and context switching between tools. No percentages are given.
  - 63% say leaders don't understand their pain points, up from 44%.
  — [Atlassian blog 2025](https://www.atlassian.com/blog/developer/developer-experience-report-2025)
- **VERIFIED.** Atlassian 2026 (blog dated Oct 20, 2026):
  - 87% of developers say AI helps them ship faster, yet 72% face the same or more friction than before AI.
  - 68% saved 10+ hours a week in 2025, against 25% in 2026.
  - 65% regularly spend time fixing AI-generated output.
  - The top friction points, in order: finding information, meetings, context switching, technical debt, unclear requirements. No percentages are given.
  - 17% of developers and 23% of leaders say their organisation has a clearly communicated and implemented AI strategy.
  - 41% use AI more than necessary because they feel expected to.
  — [Atlassian blog 2026](https://www.atlassian.com/blog/development/developer-experience-report-2026)
- **UNVERIFIED.** The 2026 sample size is "1,500+ software practitioners" (search snippet of the Atlassian report page). CXOToday gives 28% noticeably less friction and 26% (not 25%) saving 10+ hours. — [Atlassian report page](https://www.atlassian.com/teams/software-development/state-of-developer-experience-2026); [CXOToday](https://cxotoday.com/others/atlassian-2026-devex-report-87-of-developers-code-faster-with-ai-but-72-face-same-or-higher-friction/)
- **UNVERIFIED.** diginomica's estimate of about $7.9M a year for a 500-developer company is the outlet's own extrapolation. — [diginomica](https://diginomica.com/state-developer-experience-ai-gains-organizational-blindness-says-Atlassian)

### Inferences
- This is the strongest team-level evidence: AI speeds up individual coding, but knowledge flow ("finding information") remains the bottleneck two years running. That is DevMemory's thesis.

### Gaps
- Neither blog gives a percentage for "finding information". The full PDFs (behind a download form) may have one; I did not fetch them.

## 3. Direct "AI misses context" evidence (Qodo) and persistent context

### Takeaway
Qodo's 2025 survey of 609 developers is the only primary survey found that directly measures missing context: 65% (refactoring) to about 58% (reviews) say the AI "misses relevant context". The most-requested improvement is better contextual understanding. Its most useful figure for DevMemory: the miss rate falls from 54% (manual context) to 33% (tool-selected) to **16% when context is persistently stored and reused**. Caveat: Qodo is a vendor whose product is built on context.

### Cited Findings
- **VERIFIED.** Qodo, "2025 State of AI Code Quality" (609 developers; survey and publication dates not shown on the page; the PDF is hosted under /2025/06/, which suggests June 2025):
  - Share saying AI "misses relevant context": refactoring 65%, boilerplate 64%, writing or testing 60%, code review and explanation about 58%.
  - 44% of those who say AI degraded code quality blame missing context.
  - "Improved contextual understanding" got 26% of improvement votes, the top request.
  — [Qodo report](https://www.qodo.ai/reports/state-of-ai-Code-quality/)
- **VERIFIED.** Qodo 2025, the context miss rate by how context is supplied:
  - 54% when developers select context manually.
  - 33% when the tool selects it autonomously.
  - 16% when context is "persistently stored and reused".
  — [Qodo report](https://www.qodo.ai/reports/state-of-ai-Code-quality/)
- **VERIFIED.** Qodo 2025, other findings:
  - 76.4% fall in the "frequent hallucinations and low confidence" quadrant; only 3.8% report both low hallucinations and high confidence.
  - 59% regularly run 3 or more AI tools, and 20% run 5 or more.
  — [Qodo report](https://www.qodo.ai/reports/state-of-ai-Code-quality/)
- **VERIFIED.** Qodo 2026 (blog, Sep 23, 2026; Censuswide survey of 500 US developers and 300 US engineering leaders):
  - Only 35% of developers say agents always follow organisational standards.
  - 43% of leaders name insufficient agent context as one of their biggest quality and governance gaps.
  - 42.6% of developers work with a centralised context or rules system.
  - 89% of organisations report an AI-related production incident.
  - Only 45% of leaders have traceability from AI activity to code changes.
  — [Qodo blog 2026](https://www.qodo.ai/blog/state-of-ai-code-quality-report-2026/)

### Inferences
- The 54% → 16% gradient is the single most on-target statistic for DevMemory's "persistent, shared memory" pitch. Cite it with the vendor caveat.
- Only 42.6% have a centralised context or rules system, so most teams lack one. This is a market-gap indicator.

### Gaps
- The Qodo 2025 page does not report the share of developers who supply context manually, nor the exact survey dates.

## 4. JetBrains, DORA, Pragmatic Engineer, Sonar, GitHub Octoverse

### Takeaway
DORA 2025 is verified: 90% use AI, only 24% trust it a lot or a great deal, and the median use is 2 hours a day. The JetBrains blog pages returned HTTP 403, so the JetBrains figures stay UNVERIFIED. Pragmatic Engineer (paywalled), Sonar and Octoverse were not verified.

### Cited Findings
- **VERIFIED.** Google DORA 2025, State of AI-assisted Software Development (Google blog, Sep 23, 2025; nearly 5,000 technology professionals):
  - AI adoption is 90%, up 14%, with a median of 2 hours a day.
  - 65% rely heavily on AI.
  - Over 80% say it increased their productivity, and 59% report a positive effect on code quality.
  - Trust: "a great deal" 4% + "a lot" 20% = 24%; "a little" 23% + "not at all" 7% = 30%.
  - AI is described as a "mirror and a multiplier" of the organisation.
  — [Google blog](https://blog.google/technology/developers/dora-report-2025/); full report [PDF](https://services.google.com/fh/files/misc/2025_state_of_ai_assisted_software_development.pdf) (not opened)
- **UNVERIFIED.** JetBrains State of Developer Ecosystem 2025: 24,534 developers in 194 countries, surveyed April–June 2025 (per an @IT article). Its top concern is inconsistent quality of AI code; the other four top concerns were not captured. The 2026 edition reportedly has 58% spending more time reviewing AI code. — [JetBrains blog (403)](https://blog.jetbrains.com/research/2025/10/state-of-developer-ecosystem-2025/); [@IT](https://atmarkit.itmedia.co.jp/ait/articles/2510/20/news030.html); [SD Times 2026](https://sdtimes.com/softwaredev/state-of-developer-ecosystem-report-2026/)
- **UNVERIFIED.** JetBrains AI Pulse (Jan 2026, 10k+ respondents): 90% regularly use at least one AI tool, and Claude Code use at work went from 18% to 39%. The page returned 403. — [JetBrains blog](https://blog.jetbrains.com/research/2026/04/which-ai-coding-tools-do-developers-actually-use-at-work/)
- **UNVERIFIED.** Pragmatic Engineer 2026 (906 engineers): 70% use 2–4 AI tools at once. Paywalled; only a secondary summary was seen. — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/ai-tooling-2026)
- **UNVERIFIED.** Sonar State of Code 2026: teams use 4 AI tools on average (search snippet only). — [Sonar PDF](https://www.sonarsource.com/state-of-code-developer-survey-report.pdf)
- **UNVERIFIED.** Gartner figures in earlier notes: I found no primary Gartner page in this session. Drop them, or cite them only with an "unverified" label.

### Inferences
- For "multiple tools", the strongest verified figure is Qodo's 59% running 3+ tools. The SO 2026 overlap between Claude Code and Copilot is a verified but indirect signal.

### Gaps
- GitHub Octoverse 2025/2026 was not checked (tool budget).
- The DORA PDF sections on AI-accessible internal data and documentation (the "AI Capabilities Model") were not read. They likely contain a relevant capability on internal data access, but this is unverified.

## 5. Controlled studies: METR, and stale AGENTS.md/CLAUDE.md files

### Takeaway
METR's 2025 RCT (19% slowdown on large, mature repositories) is verified, but METR itself marks it as out of date. Its Feb 2026 follow-up was judged unreliable by METR. Two late-2026 arXiv papers are verified at the abstract level and show agents following stale instruction files.

### Cited Findings
- **VERIFIED.** METR (Jul 10, 2025): 16 experienced developers, 246 issues (about 2 hours each), repositories averaging "22k+ stars and 1M+ lines of code".
  - With AI allowed, developers took 19% longer.
  - They had forecast a 24% speedup, and after the study still believed they had been 20% faster.
  - The page notes that high-quality settings have "many implicit requirements (e.g. relating to documentation, testing coverage, or linting/formatting)" that AI may handle less well. This is a hypothesis, not a measured factor.
  - The page is now marked as out of date.
  — [METR blog](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/); [arXiv 2507.09089](https://arxiv.org/abs/2507.09089)
- **UNVERIFIED (could not read the PDF text).** The paper's list of 5 contributing factors reportedly includes "implicit repository context". I could not confirm the wording.
- **UNVERIFIED in its numbers.** METR's Feb 24, 2026 update says its late-2025 follow-up "gives an unreliable signal" because of task-selection effects. A secondary source reports about 18% less time for returning developers, which I did not verify. — [METR update](https://metr.org/blog/2026-02-24-uplift-update/)
- **VERIFIED (abstract).** Mehtiyev, Tadesse, Arkoh, Assunção, "When Instruction Files Go Stale: Documentation Debt and Hidden Cost in Coding Agents" (arXiv 2611.09802, Nov 6, 2026):
  - Design: 22 maintenance tasks under three conditions (stale, corrected, or removed instruction file), 732 trajectories, 2 models.
  - Agents followed stale guidance when it was relevant, sometimes even when correct information was available.
  - With the stale test command, Sonnet 5.5 needed about 2 extra tool calls per run.
  - Agents never repaired the instruction file. Correcting the file eliminated obsolete-path operations, and removing it prevented most of them.
  - "Task success alone can hide these costs."
  — [arXiv 2611.09802](https://arxiv.org/abs/2611.09802)
- **VERIFIED (abstract).** Sheikh, "Same Stale Fact, Different Carrier: Where Outdated Repository Context Misleads Coding Agents" (arXiv 2612.33355, Dec 20, 2026):
  - Design: 24 bug-fix tasks in 8 Python repositories, 3 Claude models, 1,608 trials.
  - Primary outcome: the stale value reached the final patch 12.5 points more often from AGENTS.md than from an inline comment. This is not significant (p=0.25).
  - Detected stale influence was higher from AGENTS.md by 33 points (Haiku) and 38 points (Sonnet, significant after correction).
  - All stale-value patches came from tasks where the code had changed silently. 25 of 39 such patches failed upstream tests and passed once the stale token was replaced.
  - A "trust the code" instruction had no effect.
  — [arXiv 2612.33355](https://arxiv.org/abs/2612.33355)
- **UNVERIFIED.** The "Xu & Wu" 90.1% stale-file-followed figure and the "73.8% of AI config files never modified" figure come from blogs only. Do not use them with judges.

### Inferences
- The two arXiv papers are the most direct evidence for git-driven stale detection: staleness that arises silently from code changes is where harm occurs, and agents do not fix the files themselves.

### Gaps
- No verified prevalence data on how often AGENTS.md or CLAUDE.md files go stale in real repositories.

## 6. Time spent re-explaining context, onboarding, and handover

### Takeaway
I found no verified 2025–2026 survey that measures time spent re-explaining context to AI agents. The closest verified proxies are Atlassian's "finding information" ranking first in both years, and Qodo's finding that manual context selection still misses relevant context 54% of the time.

### Cited Findings
- **VERIFIED (proxy).** Finding information is the #1 friction point in both 2025 and 2026. — [Atlassian 2025](https://www.atlassian.com/blog/developer/developer-experience-report-2025); [Atlassian 2026](https://www.atlassian.com/blog/development/developer-experience-report-2026)
- **VERIFIED (proxy).** 54% context miss rate under manual context selection. — [Qodo](https://www.qodo.ai/reports/state-of-ai-Code-quality/)
- **VERIFIED (anecdote; seen in an earlier session).** GitHub issue anthropics/claude-code #38536, "Shared Team Memory": "This is the single biggest efficiency bottleneck for teams adopting Claude Code seriously." — [GitHub #38536](https://github.com/anthropics/claude-code/issues/38536)

### Inferences
- With judges, describe re-explaining as an implied cost (shown by the Qodo gradient and the Atlassian ranking), not as a measured hours figure.

### Gaps
- Stripe Developer Coefficient (2018, old), Cortex State of Developer Productivity (2024), Port and Swimm onboarding surveys were not checked within the budget. Any onboarding-time figure from them is unverified and pre-2025.
