# Competitive landscape: team memory / project context for AI coding agents (as of Dec 2026)

Scope note: about 18 tool calls were made. Primary docs were fetched for GitHub Copilot Memory, Claude Code memory, ByteRover, Unblocked, Windsurf memories, team-memory-mcp and Stack Internal. Many items in the brief (Augment, Sourcegraph/Amp, Greptile, CodeRabbit, Tabnine, Qodo, Devin Wiki, Context7, Pieces, Letta, Supermemory, Cognee, Basic Memory, Glean, Rovo, Notion, Mintlify, ADR tools) were **not** verified from primary sources. They are listed under Gaps rather than asserted.

## Q1. Which products offer team-shared memory across multiple AI coding tools today?

### Takeaway
"Shared memory across developers and across Claude Code, Cursor, Codex and other MCP clients" is **not unoccupied**. Funded vendors (Unblocked, ByteRover) and a crowd of small MCP startups and OSS projects already claim it. Platform vendors keep their own memory inside their ecosystem (Copilot), on one machine (Claude Code auto memory, Windsurf), or in git-committed files (CLAUDE.md/AGENTS.md).

### Cited Findings
**Static instruction files**
- Claude Code: the project `./CLAUDE.md` is "Team-shared instructions for the project" and is shared with "Team members via source control". A managed-policy CLAUDE.md can be deployed org-wide via MDM. — [Claude Code docs: memory](https://code.claude.com/docs/en/memory)
- Claude Code now reads `AGENTS.md` natively: "a repository already set up for other coding agents works without adding a CLAUDE.md, an import, or a setting". — [Claude Code docs](https://code.claude.com/docs/en/memory). This contradicts secondary 2026 blogs that say a symlink is still needed ([codersera](https://codersera.com/blog/agents-md-vs-claude-md-vs-cursor-rules-comparison-2026/)). The official docs win.
- Secondary sources say AGENTS.md was donated to the Linux Foundation's Agentic AI Foundation alongside MCP in Dec 2025, and they cite adoption by more than 60,000 OSS projects. — [tianpan.co](https://tianpan.co/blog/2026-02-25-claude-md-agents-md-ai-coding-agent-instruction-files); [hackernoon guide](https://hackernoon.com/the-complete-guide-to-ai-agent-memory-files-claudemd-agentsmd-and-beyond). These are secondary and not verified on agents.md or linuxfoundation.org.
- Cursor reads AGENTS.md. Its own rules live in `.cursor/rules/*.mdc`, and `.cursorrules` is legacy. — [codersera comparison](https://codersera.com/blog/agents-md-vs-claude-md-vs-cursor-rules-comparison-2026/) (secondary)

**Built-in assistant memories**
- Claude Code auto memory is written by Claude and stored at `~/.claude/projects/<project>/memory/`, "per repository, shared across worktrees". In other words it is local to the machine and not team-shared by default. The location can be redirected with `autoMemoryDirectory`. — [Claude Code docs](https://code.claude.com/docs/en/memory)
- Windsurf/Cascade memories are auto-generated and "stored locally in ~/.codeium/windsurf/memories/". Memories from one workspace are not available in another. Windsurf's docs tell teams to put shareable knowledge in `.windsurf/rules/` or AGENTS.md instead. — [Windsurf docs: memories](https://docs.windsurf.com/windsurf/cascade/memories.md)
- GitHub Copilot Memory stores repository facts and user preferences. Repository facts are visible to users with read access, "are not pooled across an organization's repositories", and are not inherited by forks. Memory works across the Copilot app, CLI, Chat, VS Code, code review, cloud agent, Agentic Autofix, Mobile, Slack and Teams, so it is cross-surface **within GitHub/Copilot only**. It needs a paid Copilot plan. — [GitHub docs: Copilot Memory](https://docs.github.com/en/copilot/concepts/agents/copilot-memory). Public preview of agentic memory began Jan 15 2026 ([GitHub changelog](https://github.blog/changelog/2026-01-15-agentic-memory-for-github-copilot-is-in-public-preview/)), and it was on by default for Pro/Pro+ from Mar 4 2026 ([changelog](https://github.blog/changelog/2026-03-04-copilot-memory-now-on-by-default-for-pro-and-pro-users-in-public-preview/)).
- Cursor memories: no primary documentation was found. One secondary source says the Cursor docs it checked do not document a memory store. — see the [search summary sources](https://flaviocopes.com/ai-glossary/agent-memory/) (unverified)

**Cross-tool team context/memory vendors**
- Unblocked offers an MCP server that "works with any agent that supports MCP": Claude Code, Cursor, GitHub Copilot in VS Code, Codex, JetBrains, OpenCode, Claude Desktop, plus a ChatGPT/Codex plugin. It ingests GitHub, GitLab, Slack, Confluence, Notion, Jira, Linear, Google Docs, Datadog and Sentry. All of its MCP tools are read-only. — [Unblocked: rules files](https://getunblocked.com/unblocked-mcp/rules-files/)
- ByteRover (byterover.dev now redirects to byterover.ai) offers team "drives". "Each person sees only the drives they are given", and API keys can be scoped to chosen drives. Any MCP agent can connect (named: Claude, ChatGPT, Cursor and others). Updating means re-uploading a file, and the homepage does not mention git integration. — [byterover.ai](https://www.byterover.ai/)
- team-memory-mcp (OSS) offers shared PostgreSQL mode for Claude Code, Devin, Cursor and any MCP client, with Bayesian confidence and a 90-day half-life decay. It has 18 GitHub stars. — [GitHub](https://github.com/gustavolira/team-memory-mcp)
- Other self-described "shared team memory for AI coding agents" products found in Dec 2026 searches (all vendor claims, none verified):
  - threadctx: OSS MCP server with a paid cloud tier for repo-wide sharing — [threadctx.dev](https://threadctx.dev/); [GitHub](https://github.com/threadctx-dev/threadctx-mcp)
  - Agent Stash: Claude Code, Cursor and Codex across machines and teammates — [agentstash.ai](https://agentstash.ai/)
  - Vibsync — [vibsync.com](https://vibsync.com/shared-memory)
  - Palace (self-hosted Postgres) — [palacememory.com](https://palacememory.com/)
  - KoalaFix — [koalafix.com](https://www.koalafix.com/)
  - Harbor — [gethrbr.com](https://gethrbr.com/coding-agents)
  - ContextForge — [contextforge.dev](https://contextforge.dev/blog/shared-memory-for-multiple-ai-coding-agents)
- Stack Internal (Stack Overflow) MCP server was announced Sep 30 2026 to feed enterprise knowledge to Claude Code, Codex and GitHub Copilot. It is hosted by Stack Overflow, uses OAuth 2.0 with PKCE, and is currently a "free trial for a limited time" tied to the Stack Internal contract. HP is a named user. — [InfoWorld](https://www.infoworld.com/article/4229132/stack-overflow-expands-stack-internal-to-give-ai-agents-trusted-enterprise-knowledge.html); [Stack support docs](https://support.stackenterprise.co/support/solutions/articles/22000294548); [Stack Overflow blog (HP)](https://stackoverflow.blog/2025/12/12/how-stack-overflow-s-mcp-server-is-helping-hp-modernize-the-software-development-lifecycle/)
- Generic memory layers: Mem0 raised $24M (seed plus Series A) in Oct 2025 — [TechCrunch](https://techcrunch.com/2025/10/28/mem0-raises-24m-from-yc-peak-xv-and-basis-set-to-build-the-memory-layer-for-ai-apps). Zep is a managed service built on Graphiti, its OSS temporal graph engine, and an MCP server lets coding agents read and write memory — [atlan](https://atlan.com/know/mem0-alternatives/) / [geekflare](https://geekflare.com/open-source/ai-agent-memory/) (secondary). Star counts conflict across secondary sources (Mem0 about 65.6k; Graphiti about 31k, though another source says about 54k), so treat them as unverified.

### Inferences
- DevMemory's claim (1), "shared across devs AND tools via MCP", is table stakes for the third-party category. At least two funded vendors and many seed or OSS projects already make it. It is not a differentiator on its own.
- Platform memories (Copilot, Claude Code auto memory, Windsurf) are siloed by vendor or by machine. That fragmentation is the real pain point DevMemory addresses, but competitors make the same pitch.
- A real distinction against Unblocked: Unblocked *synthesizes from existing sources* and is read-only, while DevMemory has agents *write* structured records. That is a different product philosophy, not necessarily a better one.

### Gaps
- No primary docs were found for Cursor memories, Augment Context Engine, Sourcegraph/Amp, Pieces, Letta, Supermemory, Cognee, Basic Memory, the official MCP memory server, Context7, Devin Wiki/DeepWiki, CodeRabbit learnings, Tabnine, Glean, Confluence/Rovo or Notion AI within the tool budget.
- No YC or Product Hunt launch list was verified for this category.

## Q2. Which detect that remembered facts are outdated because the code changed?

### Takeaway
This is DevMemory's most defensible-sounding claim, and it is **partially occupied**. GitHub Copilot Memory already stores code citations with each fact and re-validates them against the current branch before use. Swimm has done code-coupled doc drift detection in CI for years. Unblocked claims freshness through continuous re-synthesis. What appears unoccupied is the combination: push/PR-triggered invalidation with explicit trust states and human review, across tools and outside the GitHub/Copilot ecosystem.

### Cited Findings
- Copilot Memory: "Repository facts cite the supporting code." Before relying on a fact, Copilot checks its citations against the current branch. "Copilot does not treat a memory as permanently true once it has been stored." Validated memories are upvoted and wrong or outdated ones downvoted, and heavily downvoted memories stop being used and are deleted. The default expiry is 90 days, and owners can set 7–180 days. GitHub notes the check "is a judgment, not a guarantee." — [GitHub docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory)
- GitHub's engineering blog: if code contradicts the memory or citations point to nonexistent locations, the agent is encouraged to store a corrected memory. — [GitHub blog, Jan 2026](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/)
- Conflict: an earlier summary said memories auto-delete after 28 days. The current docs say the default is 90 days and configurable. — [GitHub docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory)
- Swimm couples docs to code through snippets, smart tokens and paths. A CI check compares them to the latest code. Auto-sync fixes routine changes (e.g., renames), and significant changes mark the doc "potentially out of date" and notify the owner. — [Swimm docs: auto-sync](https://docs.swimm.io/features/keep-docs-updated-with-auto-sync); [Swimm VS Code docs](https://docs.swimm.io/ide-integrations/vs-code/ide-plugins-vscode-keep-docs-up-to-date)
- Unblocked argues rules files "work until they don't" and that "the layer is only as good as the last time a human touched it". Its answer is continuous synthesis from live sources that "resolves contradictions between sources". — [Unblocked](https://getunblocked.com/unblocked-mcp/rules-files/)
- team-memory-mcp uses time-based decay (90-day half-life) and does not detect code changes. Git is used only to identify the project and the author. — [GitHub](https://github.com/gustavolira/team-memory-mcp)
- ByteRover: freshness means re-uploading a file, and the homepage mentions no git integration. — [byterover.ai](https://www.byterover.ai/)
- Claude Code auto memory and Windsurf memories: their docs describe no code-change invalidation. — [Claude Code](https://code.claude.com/docs/en/memory); [Windsurf](https://docs.windsurf.com/windsurf/cascade/memories.md)
- ContextForge's blog: "Static files like CLAUDE.md have the same problem, just slower". — [ContextForge, Oct 29 2026](https://contextforge.dev/blog/shared-memory-for-multiple-ai-coding-agents)

### Inferences
- A skeptical judge can say "Copilot Memory already does citation-validated memory." DevMemory's credible answers are:
  - Copilot's validation is lazy (at read time) and silent. DevMemory's is eager (at push/PR time) and gives humans review states.
  - Copilot is GitHub/Copilot-only. Its repository facts are per repo and can't be pooled across an org's repos.
  - Copilot users cannot create or edit memories directly, so "decisions / API contracts" can't be curated.
- Swimm proves both the demand and the technique (code-coupled tokens) for human docs. DevMemory applies it to agent-written facts. The novelty is the application, not the mechanism.
- Detection quality is decisive. Copilot uses an LLM judgment over citations, while DevMemory's own eval (in this session's context) reports regex/token matching with 78% recall and 16% false positives. A judge would compare that to semantic checks.

### Gaps
- No public accuracy numbers were found for Copilot's citation validation or Swimm's drift detection.
- Not verified: whether Augment, Greptile, CodeRabbit learnings or Devin Wiki re-validate stored knowledge on code change.

## Q3. Which enforce per-project/per-client access control for agents?

### Takeaway
Basic scoping exists everywhere: Copilot by repo permissions, ByteRover per drive, Unblocked by source-system permissions on Enterprise. I found no competitor that markets **agency-style org → client → project tenancy enforced in the database** for agent memory. That niche looks unoccupied, but it is also narrow, and its demand is unproven.

### Cited Findings
- Copilot: repository facts are visible to users with read access, and viewing them in settings requires write access. Admins set retention, can export or delete user preferences, and can disable memory per repo. The most restrictive policy applies across enterprises. — [GitHub docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory)
- Unblocked: on Enterprise, "Data Shield" limits answers to "what each person can access in supported source systems". This applies only with per-user OAuth, not org-wide API keys. — [Unblocked](https://getunblocked.com/unblocked-mcp/rules-files/)
- ByteRover: per-drive access, scoped API keys, and SAML SSO plus audit log on Enterprise. No custom roles are described. — [byterover.ai](https://www.byterover.ai/)
- team-memory-mcp: patterns can be scoped by project or globally, with no access control or tenant isolation documented. — [GitHub](https://github.com/gustavolira/team-memory-mcp)
- Comparison by Unblocked, a biased source: Augment, Greptile and Qodo are "repo-scoped", and Onyx has "connector-level controls". — [Unblocked blog, Jul 8 2026](https://getunblocked.com/blog/best-engineering-knowledge-platforms-ai-coding-agents-2026/)

### Inferences
- DevMemory's claim (4) is most defensible as a wedge for **agencies and consultancies serving many clients**, where cross-client leakage is a contractual risk. Mainstream tools scope by repo or org, not by client boundary inside one org.
- Mapping memory to repo permissions (Copilot) covers most in-house teams adequately. For them, a judge may see DB-level tenancy as over-engineering.

### Gaps
- No market-size data was found for agencies using AI coding agents.
- Not verified: Glean, Rovo or Tabnine permission models for agent memory.

## Q4. Pricing and traction signals for the closest competitors

### Takeaway
The closest paid competitors price at roughly $19–35 per user per month (Unblocked) or by usage (ByteRover). Copilot Memory is bundled with paid Copilot plans. Traction for the small "team memory MCP" startups is negligible or unverified (e.g., 18 stars).

### Cited Findings
- Unblocked: Platform plan at $29/user/mo annual or $35 monthly, custom Enterprise, 21-day trial — per [Unblocked pricing](https://getunblocked.com/pricing/index.md) (search snippet). This conflicts with $19/user/mo annual in [Unblocked's Jul 2026 blog](https://getunblocked.com/blog/best-engineering-knowledge-platforms-ai-coding-agents-2026/). Verify on the live pricing page.
- ByteRover (current homepage): $2.00 per 1,000 searches, $0.30/GB/mo storage beyond 1 GB, "No seats: people, API keys and agents are free", $5 free credit, custom Enterprise. — [byterover.ai](https://www.byterover.ai/). Older directory listings show seat/tier plans ($14.9–$149/mo, or $19 Pro and $35/user Team), so the pricing has changed over time. — [ai-tools directory](https://ai-tools-3td.pages.dev/tool/byterover)
- Copilot Memory requires a paid Copilot plan. — [GitHub docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory)
- Stack Internal MCP: free trial, continued use via the Stack Internal contract. — [Stack support](https://support.stackenterprise.co/support/solutions/articles/22000294548)
- Other comparators per Unblocked's blog:
  - Augment: $20/mo Indie
  - Greptile: free Developer, $30/user/mo Pro
  - Qodo: free Developer, $30/user/mo Teams
  - Onyx: free self-host, cloud from $16/seat/mo
  - — [Unblocked blog](https://getunblocked.com/blog/best-engineering-knowledge-platforms-ai-coding-agents-2026/)
- Mem0: $24M raised in Oct 2025. — [TechCrunch](https://techcrunch.com/2025/10/28/mem0-raises-24m-from-yc-peak-xv-and-basis-set-to-build-the-memory-layer-for-ai-apps)
- team-memory-mcp: 18 stars. — [GitHub](https://github.com/gustavolira/team-memory-mcp)

### Inferences
- A plausible DevMemory price anchor is about $20–30 per seat per month (Unblocked/Greptile/Qodo range). Copilot bundling sets a price ceiling for GitHub-centric teams.
- The many sub-scale "team memory MCP" launches suggest the idea is crowded and cheap to copy. Distribution and detection quality, not the concept, will decide winners.

### Gaps
- No funding or revenue data was verified for Unblocked, ByteRover, Swimm or the small startups.
- Swimm pricing was not checked.

## Q5. Skeptic's test: "Isn't this just CLAUDE.md / AGENTS.md in git?"

### Takeaway
It is a strong objection. Committed files are already team-shared, cross-tool (AGENTS.md is read natively by Claude Code, Cursor and Windsurf), versioned with provenance via git blame, and permissioned by repo access. DevMemory wins only on automatic capture, staleness detection tied to code changes, cross-repo/client scoping and structured queryability. And per its own eval, its staleness detection is currently weak.

### Cited Findings
- **For "it's just CLAUDE.md":**
  - The project CLAUDE.md is team-shared via source control, and Claude Code reads AGENTS.md natively. — [Claude Code docs](https://code.claude.com/docs/en/memory)
  - Windsurf itself recommends AGENTS.md or rules for team-shareable knowledge. — [Windsurf docs](https://docs.windsurf.com/windsurf/cascade/memories.md)
  - Git gives commit, author and history provenance for free (inference from git semantics).
  - ContextForge concedes "if you use one tool on one machine, built-in memory may cover you". — [ContextForge](https://contextforge.dev/blog/shared-memory-for-multiple-ai-coding-agents)
- **Against:**
  - Committed notes "tend to record what was decided, not why", go stale ("same problem, just slower"), and can't show live activity. — [ContextForge](https://contextforge.dev/blog/shared-memory-for-multiple-ai-coding-agents)
  - Rules files are "only as good as the last time a human touched it". — [Unblocked](https://getunblocked.com/unblocked-mcp/rules-files/)
  - Claude Code loads auto memory only "up to the first 200 lines or 25KB of MEMORY.md", and it treats CLAUDE.md as context, not enforced configuration. This limits how much flat-file knowledge scales. — [Claude Code docs](https://code.claude.com/docs/en/memory)
  - GitHub built Copilot Memory with citation validation precisely because static memory goes stale. This is validation from an incumbent that the problem is real. — [GitHub docs](https://docs.github.com/en/copilot/concepts/agents/copilot-memory)

### Inferences
- What is **not differentiated**:
  - (1) cross-tool/cross-dev sharing via MCP: Unblocked, ByteRover and many startups do it, and AGENTS.md does it for free.
  - (2) agents explicitly writing records: Copilot, Claude auto memory, Windsurf, threadctx and ByteRover all have write paths.
  - (5) provenance: git and Copilot citations provide it.
- What is **plausibly differentiated**, as a combination rather than any single feature:
  - eager, push/PR-triggered invalidation of agent-written facts, with explicit trust states (reported/verified/stale/disputed) and human review,
  - working across vendors, not just inside Copilot,
  - plus client-level tenancy for agencies.
  - No found competitor documents all three together.
- The strongest honest pitch is "Swimm-style drift detection for agent memory, vendor-neutral". It is undermined if detection accuracy (78% recall / 16% FP per DevMemory's own eval) is worse than Copilot's LLM-judged citation check. That comparison has not been measured.

### Gaps
- No head-to-head benchmark exists of staleness detection: DevMemory vs Copilot Memory vs Swimm.
- No user research was found quantifying how often stale CLAUDE.md/AGENTS.md content causes agent errors.
