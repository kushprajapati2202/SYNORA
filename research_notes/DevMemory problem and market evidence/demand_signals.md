# Demand signals for shared, persistent, trustworthy memory for AI coding agents (as of 23 Dec 2026)

Method: I pulled GitHub issue and repository numbers live from the GitHub REST API on 2026-12-23. HN numbers come from the HN Algolia API on the same day. Everything else comes from web search or page fetches. "Seen" = 2026-12-23 unless stated otherwise. Reddit's JSON API refused automated requests, and site-restricted web searches returned no reddit.com pages, so **this file has no Reddit evidence** (see Gaps). [U] = unverified, meaning I saw only a secondary source or search snippet.

## Q1. Which feature requests for team/shared memory exist in the vendor repos and forums, and how much engagement do they have?

### Takeaway
There is steady, mid-sized demand across vendors. Individual threads have tens of upvotes, not thousands. Engagement on Claude Code is highest for **portable or repo-local memory** (#25739: 55 reactions and 44 comments; #25947: 48 👍) and for **org-wide shared CLAUDE.md** (#14467: 50 👍). The specific "Shared Team Memory" request (#38536) has only 15 reactions but 43 comments, and many of those comments are vendor pitches. Codex and Cursor have similar requests with smaller numbers.

### Cited Findings
**Claude Code (anthropics/claude-code), counts seen 2026-12-23 via the API:**
- #38536 "Feature Request: Shared Team Memory for Claude Code". Opened 2026-03-25, open, **43 comments, 12 👍 (15 reactions total)**. This corrects the earlier note's "about 45 comments". The body says: "Claude Code's memory system is individual-only… Humans must manually reconstruct or relay it, which is slow, lossy, and doesn't scale. This is the single biggest efficiency bottleneck for teams adopting Claude Code seriously." — [#38536](https://github.com/anthropics/claude-code/issues/38536)
  - Commenter, 2026-04-25: "The immediate blocker though isn't where memory lives — it's that sessions don't travel at all." — [comment](https://github.com/anthropics/claude-code/issues/38536#issuecomment-4319737123)
  - The most-reacted comments are builders pitching their own MCP servers (NEXO Brain, claude-handoff, a passive-capture MCP design). Each has 0 reactions. — [#38536](https://github.com/anthropics/claude-code/issues/38536)
- #25739 "[FEATURE] Portable project memory across machines". Opened 2026-02-14, open, **44 comments, 33 👍, 55 reactions total**. Quote: "Real-world case: laptop dies, 130 sessions of memory gone… 130+ sessions of accumulated context - collaboration preferences, debugging history, arch[itecture]…" — [#25739](https://github.com/anthropics/claude-code/issues/25739); [comment 2026-04-08](https://github.com/anthropics/claude-code/issues/25739#issuecomment-4208448569)
- #25947 "Store project memory files in project-local .claude folder". Opened 2026-02-15, open, **12 comments, 48 👍**. One commenter wrote on 2026-07-04: "This is very highly-requested… would solve a _lot_ of bugs, including #54066, #62059, #14696, and #45700." Another wrote on 2026-09-11 that memory goes stale: "memories should be a part of the git itself. Memories may belong to feature branches… they are never rolled back even if a session is rolled back… Claude builds a bug, blames it on upstream, writes a memory about it." — [#25947](https://github.com/anthropics/claude-code/issues/25947); [comment](https://github.com/anthropics/claude-code/issues/25947#issuecomment-5641283900)
- #14467 "[FEATURE] Organization-wide shared CLAUDE.md via GitHub org". Opened 2025-12-18, open, **4 comments, 50 👍**. Quote: "Duplicate CLAUDE.md in every repo (gets out of sync)… None of these work well for small-to-medium teams." — [#14467](https://github.com/anthropics/claude-code/issues/14467)
- #14228 "Claude Code Should Access User's claude.ai Memory and Context". Opened 2025-12-16, open, **21 comments, 57 👍 (80 reactions)**. — [#14228](https://github.com/anthropics/claude-code/issues/14228)
- #39195 "Support shared memory across multiple projects". Opened 2026-03-26, open, **10 comments, 15 👍**. — [#39195](https://github.com/anthropics/claude-code/issues/39195)
- #38519 "project-scoped memory… inside the repository for cross-device sync". Opened 2026-03-25, **closed** (likely as a duplicate), 5 comments, 6 👍. #36561 "Global/shared memory across projects" is closed with 3 comments and 0 reactions. — [#38519](https://github.com/anthropics/claude-code/issues/38519); [#36561](https://github.com/anthropics/claude-code/issues/36561)
- Adjacent team-collaboration requests: #48322 "Team/Enterprise: shared routines" (84 👍, 2026-04-15); #110627 "Shared Claude Code Projects for Team Collaboration" (2 👍, 2026-11-17); #112020 "Shared team workspace" (4 👍, 2026-11-24). — [#48322](https://github.com/anthropics/claude-code/issues/48322); [#110627](https://github.com/anthropics/claude-code/issues/110627); [#112020](https://github.com/anthropics/claude-code/issues/112020)
- Context-file pain: #34235 "support AGENTS.md as a native context file" (114 👍, 135 reactions, closed 2026-03-14, i.e. shipped); #2544 "CLAUDE.md Mandatory Rules Consistently Ignored Across Multiple Repositories" (41 👍, 40 comments, open since 2025-06-24). — [#34235](https://github.com/anthropics/claude-code/issues/34235); [#2544](https://github.com/anthropics/claude-code/issues/2544)
- Scale reference: a GitHub search for "memory" in Claude Code issue titles returns 1,723 issues, but most are about RAM leaks rather than agent memory. — [GitHub search](https://github.com/anthropics/claude-code/issues?q=memory+in%3Atitle)

**OpenAI Codex (openai/codex):**
- #13836 "Codex app: support Projects with movable chats, shared memory, and shared uploaded files" (2026-03-07, open, 9 comments, 23 👍). — [#13836](https://github.com/openai/codex/issues/13836)
- #5152 "Sync ChatGPT Project Memory with Codex" (2025-10-13, closed, 12 comments, 20 reactions); #4268 "Shared Memory Between ChatGPT and Codex" (19 👍, closed); #8368 "Long-term Memory" (15 👍, closed 2025-12). — [#5152](https://github.com/openai/codex/issues/5152); [#4268](https://github.com/openai/codex/issues/4268); [#8368](https://github.com/openai/codex/issues/8368)
- #18343 "Scoped memory management for Codex (global, project, hybrid, per-thread)" (2026-04-17, open, 15 comments, 13 👍): "memory appears to be effectively global under the current CODEX_HOME, which can cause cross-project contamination over time." — [#18343](https://github.com/openai/codex/issues/18343)
- AGENTS.md friction: #12115 "Dynamically loading nested AGENTS.md" (131 👍, 28 comments); #6038 "Ability to include files in AGENTS.md" (42 👍); #13386 "AGENTS.md is silently truncated and instructions near the end ignored" (14 👍). — [#12115](https://github.com/openai/codex/issues/12115); [#6038](https://github.com/openai/codex/issues/6038); [#13386](https://github.com/openai/codex/issues/13386)

**GitHub Copilot:**
- microsoft/vscode-copilot-release #6007 "Agent Project Memory Request" (closed 2025-03-03, 11 👍) and #1312 "Copilot has no memory of the… coding environment" (2024). These are small numbers, but GitHub later shipped Copilot Memory (Q3). — [#6007](https://github.com/microsoft/vscode-copilot-release/issues/6007); [#1312](https://github.com/microsoft/vscode-copilot-release/issues/1312)

**Cursor forum:**
- "Shared live agent memory for teammates on the same project" (Feature Requests, 2026-07-29, about 17 replies by inference from post numbers; votes not shown). Cursor's reply on 2026-07-31 (Mohit): "We'll be tracking this thread to gauge interest… live local session sync doesn't exist today." — [forum.cursor.com/t/167009](https://forum.cursor.com/t/shared-live-agent-memory-for-teammates-on-the-same-project/167009)
- Other related threads I found but did not open (engagement unknown) [U]: "Shared projects" ([171793](https://forum.cursor.com/t/shared-projects/171793)), "Persistent Agent Knowledge Bases…" ([167880](https://forum.cursor.com/t/persistent-agent-knowledge-bases-turn-subagents-into-long-lived-engineering-teammates/167880)), "Teams share same Chat sessions" ([161432](https://forum.cursor.com/t/teams-share-same-chat-sessions-to-work-collaborate/161432)), "What are you using for AI memory across tools?" ([145359](https://forum.cursor.com/t/what-are-you-using-for-ai-memory-across-tools/145359)), "Cursor with Claude has memory of a goldfish" ([118276](https://forum.cursor.com/t/cursor-with-claude-has-memory-of-a-goldfish/118276)), "Cursor memory is very bad" ([73099](https://forum.cursor.com/t/cursor-memory-is-very-bad/73099)), "How to get rules/memories to actually work?" ([135079](https://forum.cursor.com/t/how-to-get-rules-memories-to-actually-work/135079)), "Cursorrules getting ignored" ([149416](https://forum.cursor.com/t/cursorrules-getting-ignored/149416)).
- Third-party builders are posting team-memory MCPs on the Cursor forum: "RepoMemory: a shared ledger so Cursor stops redoing changes your team already reverted" ([176792](https://forum.cursor.com/t/repomemory-a-shared-ledger-so-cursor-stops-redoing-changes-your-team-already-reverted-remote-mcp/176792)) and "Built a shared memory layer for Cursor and AI coding agent" ([173240](https://forum.cursor.com/t/built-a-shared-memory-layer-for-cursor-and-ai-coding-agent/173240)). [U] engagement.

**Hacker News (HN Algolia API, seen 2026-12-23):**
- "AGENTS.md – Open format for guiding coding agents": 837 pts, 382 comments, 2025-08-20 — [HN](https://news.ycombinator.com/item?id=44957443)
- "Writing a good Claude.md": 748 pts, 290 comments, 2025-11-30 — [HN](https://news.ycombinator.com/item?id=46098838)
- "Claude Code now reads AGENTS.md if there is no Claude.md": 741 pts, 285 comments, 2026-09-18 — [HN](https://news.ycombinator.com/item?id=49760187)
- "Claude Memory" (Anthropic launch): 559 pts, 312 comments, 2025-10-23 — [HN](https://news.ycombinator.com/item?id=45684134)
- "AGENTS.md outperforms skills in our agent evals": 524 pts, 196 comments, 2026-01-29 — [HN](https://news.ycombinator.com/item?id=46809708)
- "Show HN: Recall: Give Claude memory with Redis-backed persistent context": 171 pts, 93 comments, 2025-10-08 — [HN](https://news.ycombinator.com/item?id=45516584)
- "Open-source memory for coding agents, synced over SSH" (deja): 131 pts, 35 comments, 2026-07-15. The author wrote: "I built deja after watching Claude Code and Codex debug the same problems more than once… the answer usually already existed somewhere in my old sessions." Commenter latchattack: "How do you know what was true, what was rejected, and what's obsolete since changes in the project?" Commenter imhoguy: "does it self correct wrong memories?" — [HN](https://news.ycombinator.com/item?id=48923111)
- "Ask HN: Thinking about memory for AI coding agents" (7 pts, 10 comments, 2026-01-24). Commenter GOGOGOD: "CLIs already have strong constraint channels (CLAUDE.md / agents.md / rules), the real pain is manual upkeep + agents forgetting to read/update them. If docs can be auto-maintained, that's actually useful 'memory'." — [HN](https://news.ycombinator.com/item?id=46742800)
- A long tail of low-engagement Show HNs for coding-agent memory in H2 2026: Graphicle (48 pts), PMB (26), Shmem "shareable with your team" (9 pts, 2026-12-09), CoMemor (4), Decispher (5), MuscleMemory (7). — [Graphicle](https://news.ycombinator.com/item?id=50088713); [PMB](https://news.ycombinator.com/item?id=48720682); [Shmem](https://news.ycombinator.com/item?id=50826505); [CoMemor](https://news.ycombinator.com/item?id=50818566); [Decispher](https://news.ycombinator.com/item?id=49509142)

### Inferences
- The strongest Claude Code signal is not "team memory" by name. It is **memory that lives in the repo or travels** (#25947, #25739, #14467: about 150 👍 combined) plus AGENTS.md interoperability (#34235: 114 👍; Codex #12115: 131 👍). That maps directly onto DevMemory's "shared and agent-neutral" pitch.
- Engagement on explicit team-memory requests is modest (tens of reactions). Builders crowd these threads, so supply is running ahead of proven willingness to pay. Pitch this as "a clear, recurring pain" rather than "a massive outcry".
- HN commenters independently raise the stale-memory question ("what's obsolete since changes in the project?"). That supports git-driven staleness detection as a differentiator.

### Gaps
- No Reddit data (r/ClaudeAI, r/cursor, r/ChatGPTCoding, r/ExperiencedDevs): automated access was blocked and search engines returned no reddit.com pages. Collect these manually.
- Vote counts on Cursor forum threads aren't shown in fetched pages. Windsurf has no public issue tracker that I found, so I have no Windsurf feature-request data.
- GitHub reaction counts change daily; all counts are as of 2026-12-23.

## Q2. How many OSS "memory for coding agents" MCP servers exist, and how popular are they?

### Takeaway
Very popular. **claude-mem, a coding-agent memory plugin, has about 124k stars** in 16 months, more than mem0 (about 71k). Several others are in the 2k–34k range, and dozens of small projects appear monthly. Stars are a strong but inflatable proxy for demand.

### Cited Findings (GitHub API, stars and forks seen 2026-12-23)
- thedotmack/claude-mem: **123,958 ★**, 10,928 forks, created 2025-08-31. "Persistent Context Across Sessions for Every Agent… Works with Claude Code, OpenClaw, Codex, Gemini, Hermes, Copilot, OpenCode." — [GitHub](https://github.com/thedotmack/claude-mem)
- mem0ai/mem0 (incl. OpenMemory): **70,887 ★**, created 2023-06 — [GitHub](https://github.com/mem0ai/mem0)
- topoteretes/cognee: **34,154 ★** — [GitHub](https://github.com/topoteretes/cognee)
- getzep/graphiti: **33,857 ★**, created 2024-08 — [GitHub](https://github.com/getzep/graphiti)
- agentsmd/agents.md (spec repo): **26,187 ★** — [GitHub](https://github.com/agentsmd/agents.md)
- letta-ai/letta: **25,808 ★** — [GitHub](https://github.com/letta-ai/letta)
- basicmachines-co/basic-memory: **5,071 ★**, created 2024-12 — [GitHub](https://github.com/basicmachines-co/basic-memory)
- getzep/zep: **5,053 ★** — [GitHub](https://github.com/getzep/zep)
- campfirein/byterover-cli (formerly **Cipher**; campfirein/cipher redirects here): **4,943 ★**. "The portable memory layer for autonomous coding agents (formerly Cipher)". — [GitHub](https://github.com/campfirein/byterover-cli)
- doobidoo/mcp-memory-service: **2,231 ★** — [GitHub](https://github.com/doobidoo/mcp-memory-service)
- alioshr/memory-bank-mcp: **924 ★** (last push 2025-08) — [GitHub](https://github.com/alioshr/memory-bank-mcp)
- coleam00/mcp-mem0: **685 ★** — [GitHub](https://github.com/coleam00/mcp-mem0)
- Team-oriented OSS is tiny by comparison: gustavolira/team-memory-mcp has 18 ★ per earlier notes — [GitHub](https://github.com/gustavolira/team-memory-mcp)
- For reference, modelcontextprotocol/servers (which includes the reference "memory" server) has 93,132 ★ — [GitHub](https://github.com/modelcontextprotocol/servers)

### Inferences
- The top 10 memory repos above total roughly 330k stars. Coding-agent-specific memory (claude-mem, byterover, basic-memory, mcp-memory-service) is the fastest-growing slice: claude-mem passed general-purpose memory frameworks within about 16 months.
- Almost all of these are **individual or single-machine** memory. Team-shared, permission-aware OSS (team-memory-mcp, Shmem) has negligible traction so far. That gap is open but also unproven.

### Gaps
- I found no reliable total count of memory MCP servers. Registries such as mcp.so, Smithery and Glama were not checked.
- Star inflation (bought or bot stars) wasn't audited. claude-mem's star count is unusually high relative to its fork and issue activity, so verify before citing it as a headline.

## Q3. Did vendors ship memory features, and why?

### Takeaway
Yes, every major vendor shipped some form of persistent memory in 2025–26. GitHub said explicitly that agents otherwise waste time "rediscovering knowledge". All vendor memory is scoped to one vendor, and most of it is local or per-user. AGENTS.md is used in more than 60k OSS projects.

### Cited Findings
- **GitHub Copilot Memory:** early access for Pro and Pro+ on 2025-12-19 ([changelog](https://github.blog/changelog/2025-12-19-copilot-memory-early-access-for-pro-and-pro)); "Agentic memory" public preview on 2026-01-15 ([changelog](https://github.blog/changelog/2026-01-15-agentic-memory-for-github-copilot-is-in-public-preview/)); on by default for Pro and Pro+ on 2026-03-04 ([changelog](https://github.blog/changelog/2026-03-04-copilot-memory-now-on-by-default-for-pro-and-pro-users-in-public-preview/)); user preferences for Business and Enterprise on 2026-06-02 ([changelog](https://github.blog/changelog/2026-06-02-copilot-memory-supports-user-preferences-for-business-enterprise)); **GA on paid plans 2026-10-28**. GitHub's stated reason: "Without that context, agents spend time rediscovering knowledge and can miss your team's conventions." Preview data: in reviewed Copilot CLI sessions that used memory, "93% showed better adherence to developer preferences" and 42% showed "more efficient workflows". — [GitHub changelog 2026-10-28](https://blog.github.com/changelog/2026-10-28-github-intelligence-puts-your-code-context-and-history-to-work/)
- **Claude Code:** a project CLAUDE.md is shared through git, and auto memory is machine-local (earlier notes). Native AGENTS.md reading shipped (#34235 closed 2026-03-14) and got 741 pts on HN on 2026-09-18. Anthropic's "Claude Memory" launch drew 559 pts and 312 comments on HN. — [Claude Code memory docs](https://code.claude.com/docs/en/memory); [HN](https://news.ycombinator.com/item?id=49760187); [HN](https://news.ycombinator.com/item?id=45684134)
- **Cursor Memories:** docs say memories are "automatically generated rules based on your conversations in Chat… scoped to your project and maintain context across sessions" [U, docs page from search snippet]. The forum shows reliability complaints, and earlier notes record the UI being removed in 2.1.x. — [docs.cursor.com/context/memories](https://docs.cursor.com/context/memories); [forum](https://forum.cursor.com/t/how-to-get-rules-memories-to-actually-work/135079)
- **Windsurf Memories:** stored locally in ~/.codeium/windsurf/memories/. The docs point teams to rules or AGENTS.md for shared knowledge (earlier notes). — [Windsurf docs](https://docs.windsurf.com/windsurf/cascade/memories.md)
- **Codex:** has memories that users describe as global per CODEX_HOME (#18343). The agents.md site says AGENTS.md is "used by over 60k open-source projects" and lists more than 20 supporting tools (Codex, Jules, Gemini CLI, Devin, Windsurf, Junie, Copilot coding agent, Cursor, Aider, Zed, Warp, VS Code, Amp, Augment and others). — [agents.md](https://agents.md/) (seen 2026-12-23). InfoQ reported more than 20,000 repos in Aug 2025. — [InfoQ](https://infoq.com/news/2025/08/agents-md/)

### Inferences
- Adoption of AGENTS.md went from 20k to over 60k repos, and every vendor now ships memory. Both confirm the problem is real. They also mean "basic memory" is now a commodity, so DevMemory's case has to rest on cross-tool and cross-teammate sharing, permissions, and staleness, which no vendor ships across tools.

### Gaps
- No vendor usage numbers beyond GitHub's 93% and 42% preview figures. I didn't fetch a primary Cursor announcement explaining why it built Memories.
- The "60k" figure is self-reported by agents.md and not independently counted. GitHub code search needs authentication, which I didn't have.

## Q4. Funding for agent-memory startups, 2025–2026

### Takeaway
Investors are funding agent memory and context, but most rounds are seed or Series A in the $5–35M range. I found no 2026 rounds for Mem0, Letta, Zep, Unblocked or ByteRover.

### Cited Findings
- Mem0: $24M (seed plus Series A, led by Basis Set, with Peak XV and YC), Oct 2025 — [TechCrunch](https://techcrunch.com/2025/10/28/mem0-raises-24m-from-yc-peak-xv-and-basis-set-to-build-the-memory-layer-for-ai-apps)
- Unblocked: $20M Series A led by B Capital (with Radical and Artisanal), May 2025. No Series B found as of Dec 2026. — [Unblocked blog](https://getunblocked.com/blog/series-a/)
- Cognee: $7.5M seed led by Pebblebed, Feb 2026 — [Cognee blog](https://www.cognee.ai/blog/cognee-news/cognee-raises-seven-million-five-hundred-thousand-dollars-seed)
- Graphon Labs: $35M Series A led by RRE, Nov 2026, $43.3M total [U, secondary only] — [WOWTALE](https://en.wowtale.net/2026/11/12/235967/)
- Zeroset: $5.2M pre-seed (Gradient and 2048 Ventures), 2026-10-06. Some sources say $3.36M, so the figure conflicts [U] — [pomegra.io](https://pomegra.io/startups/zeroset-raises-5-2m-pre-seed-for-ai-agent-memory-2026-2026-10-07)
- Asymptote Labs: $5.5M seed led by Tower Research Ventures, 2026-10-20 [U] — [crowdstax](https://www.crowdstax.com/news/asymptote-labs-funding-ai-agent-memory)
- Letta: last reported round was a $10M seed in Sep 2024 (about $70M post-money) [U, secondary] — [valueaddvc](https://valueaddvc.com/blog/the-ai-memory-problem-how-startups-are-solving-for-persistent-context)
- Zep: funding sources conflict (a $500K YC W24 pre-seed vs an unspecified 2024 Series A) [U] — [agentmarketcap](https://agentmarketcap.ai/blog/2026/04/10/agent-memory-vendor-landscape-2026-letta-zep-mem0-langmem)
- ByteRover: no funding found.

### Inferences
- More than $100M has gone into agent memory and context startups from 2025 to 2026, mostly into horizontal memory layers. Among coding-specific players, only Unblocked has a sizable disclosed round. That leaves room for a coding-team-specific product, but also suggests investors haven't yet backed that niche at scale.

### Gaps
- Graphon, Zeroset and Asymptote are verified only through secondary aggregators; check them on Crunchbase or in a press release. I couldn't confirm any 2026 rounds for Mem0, Letta, Zep or ByteRover.
