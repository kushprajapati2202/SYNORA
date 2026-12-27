# Market Sizing & Opportunity: Team-Level AI Coding Context/Memory (DevMemory)

> Research date: 23 Dec 2026. Method: web search (about 15 calls). Most figures come from search-result summaries of the linked pages. Two primary pages (Gartner May 2026 press release, JetBrains April 2026 blog) returned HTTP 403 when fetched, so their numbers are taken from search snippets only. Press-reported figures are marked **[press]**, company-disclosed ones **[company]**, and analyst estimates **[analyst]**.

## 1. How many developers are there, and how many use AI coding tools?

### Takeaway
There are about 48M active developers worldwide, about 36.5M of them professional. By mid-2026 about 90% of professional developers used AI coding tools or agents at work at least weekly. AI use is now close to universal among professionals, so DevMemory's base is roughly every professional developer.

### Cited Findings
- SlashData estimates **48.4M active software developers worldwide (Q3 2025)**. Earlier 2025 estimates were 46.05M (Q1 2025) and 47.2M. These are modelled from surveys, not a census. **[analyst]** — [SlashData developer population](https://www.slashdata.co/developer-population); [SlashData 2025 trends](https://slashdata.co/post/global-developer-population-trends-2025-how-many-developers-are-there)
- Professional developers grew **from 21.8M (early 2022) to 36.5M (early 2025)**, a rise of 70%. **[analyst]** — [SlashData 2025 trends](https://slashdata.co/post/global-developer-population-trends-2025-how-many-developers-are-there)
- GitHub Octoverse 2025 counts **180M+ developers on GitHub**. This counts platform accounts, so it can't be compared with SlashData. **[company]** — cited via [SlashData/Octoverse summary](https://slashdata.co/post/global-developer-population-trends-2025-how-many-developers-are-there)
- Stack Overflow 2025 survey: **84% use or plan to use AI tools** (76% in 2024). About 78% currently use them. **46% don't trust AI output accuracy** (31% in 2024), and only 3% "highly trust" it. **[survey]** — [Stack Overflow press release](https://stackoverflow.co/company/press/archive/stack-overflow-2025-developer-survey/); [SO survey AI section](https://survey.stackoverflow.co/2025/ai); [The New Stack](https://thenewstack.io/23-of-devs-regularly-use-ai-agents-per-stack-overflow-survey/?p=22796339)
- JetBrains, January 2026: **90% of developers regularly use at least one AI tool at work**. **[survey]** — [JetBrains Research, Apr 2026](https://blog.jetbrains.com/research/2026/04/which-ai-coding-tools-do-developers-actually-use-at-work/) (snippet only; page returned 403)
- JetBrains Developer Ecosystem survey, May–Jul 2026, 15,000+ professional developers: **90% use AI coding agents at work at least weekly and 68% daily**. **About 39% use Claude Code at work, up from 18% in Jan 2026.** **[survey]** — [JetBrains Research, Aug 2026](https://blog.jetbrains.com/research/2026/08/ai-coding-agent-adoption-2026/); [@IT summary (JP)](https://atmarkit.itmedia.co.jp/ait/spv/2609/21/news019.html)
- Gartner forecast that **90% of enterprise software engineers will use AI code assistants by 2028**, up from under 14% in early 2024. This appears in 2025 Magic Quadrant material. The earlier April 2024 forecast was **75% by 2028**. **[analyst]** — [GitHub blog on 2025 MQ](https://github.blog/ai-and-ml/github-copilot/gartner-positions-github-as-a-leader-in-the-2025-magic-quadrant-for-ai-code-assistants-for-the-second-year-in-a-row/); [Gartner 2024 press release](https://www.gartner.com/en/newsroom/press-releases/2024-04-11-gartner-says-75-percent-of-enterprise-software-engineers-will-use-ai-code-assistants-by-2028)

### Inferences
- Survey data from 2026 suggests Gartner's 2028 adoption target has already been reached among professional developers. Adoption has stopped being the bottleneck. The new problems are **trust and quality of output** (46% distrust), and that is the problem a shared, verified project memory is meant to solve.
- Working base for sizing: **about 33M professional developers using AI weekly** (36.5M × 90%).

### Gaps
- I found no 2026 Evans Data figure.
- The SlashData professional figure is from early 2025. No late-2026 update was found.

## 2. Revenue, users and seat prices of AI coding tools (proof of willingness to pay)

### Takeaway
By mid-2026, developers and companies were spending several billion dollars a year on AI coding tools. Seats cost $19–$125 per user per month. Cursor alone was reported at about $4B ARR, and Claude Code passed $2.5B run-rate in February 2026. Teams clearly pay per seat for AI developer productivity.

### Cited Findings
- **Cursor (Anysphere):**
  - Over $2B annualized revenue in Feb 2026, doubling in three months. **[press, Bloomberg]** — [Bloomberg](https://www.bloomberg.com/news/articles/2026-03-02/cursor-recurring-revenue-doubles-in-three-months-to-2-billion); [TechCrunch](https://techcrunch.com/2026/03/02/cursor-has-reportedly-surpassed-2b-in-annualized-revenue)
  - About $3B by late April and **about $4B in early June 2026**. Enterprise reportedly makes up about 75% of ARR. **[press, Forbes via Dealroom]** — [Dealroom](https://dealroom.co/news/134107-cursor-tops-4b-annualized-revenue/)
  - SpaceX reportedly agreed to acquire Anysphere for $60B in stock (June 2026). Sources disagree on whether the deal has closed. **[press]** — [tech-insider](https://tech-insider.org/cursor-60-billion-valuation-anysphere-ai-coding-2026/)
  - One source claimed more than $65B run-rate in July 2026. This conflicts with every other source and is treated as unreliable.
- **Claude Code (Anthropic):**
  - **Run-rate over $2.5B in Feb 2026**, roughly double since 1 Jan 2026. Announced with Anthropic's $30B Series G. **[company]** — [Simon Willison, 12 Feb 2026](https://simonwillison.net/2026/Feb/12/anthropic/); [VentureBeat](https://venturebeat.com/technology/anthropic-says-it-hit-a-30-billion-revenue-run-rate-after-crazy-80x-growth)
  - An estimate of about $8B by May 2026 was not confirmed by Anthropic. **[estimate]** — [FourWeekMBA](https://fourweekmba.com/ai-claude-code-run-rate-agentic-layer/); disputed by [CodeConductor](https://codeconductor.ai/blog/claude-code-anthropic-profitability/)
- **GitHub Copilot (Microsoft):**
  - **4.7M paid subscribers** reported on the FY26 Q2 earnings call (Jan 2026), up 75% year on year. **[company]** — [TechCrunch, 29 Jan 2026](https://techcrunch.com/2026/01/29/satya-nadella-insists-people-are-using-microsofts-copilot-ai-a-lot); [Nasdaq](https://www.nasdaq.com/articles/microsoft-finally-revealed-how-many-paying-copilot-customers-it-has-answer-was-shocking)
  - Microsoft earlier reported 20M+ total users, including free users. **[company]** — [TechCrunch](https://techcrunch.com/2026/01/29/satya-nadella-insists-people-are-using-microsofts-copilot-ai-a-lot)
  - About 140,000 organizations use Copilot, and Microsoft is moving it to usage-based pricing. The exact quarter is unclear. — [AlphaSense MSFT summary](https://www.alpha-sense.com/en/earnings/msft/)
- **Gartner market size:** the enterprise AI coding agent market was about **$9.8B–$11.0B annualized as of April 2026**, having "expanded rapidly since mid-2025". **[analyst]** — [Gartner press release, 20 May 2026](https://www.gartner.com/en/newsroom/press-releases/2026-05-20-gartner-says-the-market-for-enterprise-ai-coding-agents-is-entering-a-new-phase-of-expansion-and-competitive-realignment) (snippet only; page returned 403)
- **Seat prices (2026):**
  - Copilot Business: **$19/user/month**.
  - Cursor Teams: Standard **$40 monthly / $32 annual**, Premium **$120 monthly / $96 annual** (from June/July 2026).
  - Claude Team: Standard **$25 / $20**, Premium **$125 / $100**.
  - Sources: [Cursor blog: Teams pricing June 2026](https://cursor.com/blog/teams-pricing-june-2026); [Cursor docs](https://cursor.com/docs/account/teams/pricing); [CloudZero on Copilot cost](https://www.cloudzero.com/blog/github-copilot-cost); [ud.hk seat cost tracker](https://ud.hk/en/blogs/insight/article/ai-coding-seat-costs-2026-08-17). Partly third-party, so check against vendor pages.

### Inferences
- **Copilot (4.7M) + Cursor + Claude Code** together likely mean well over 10M paid AI coding seats. This is an inference, not a reported total.
- Seat prices give DevMemory a **price ceiling**. A memory/context add-on probably has to cost a fraction of the main agent seat, roughly **$8–20 per developer per month**, to be an easy purchase on top of a $20–$120 seat. This is an inference.
- About 75% of Cursor's revenue reportedly comes from enterprise. That suggests team and organization buyers, not individuals, are where the money is. This supports the Team, Agency and Enterprise tiers.

### Gaps
- I found no verified 2026 figures for OpenAI Codex, Windsurf, Replit or Lovable revenue. I did not search them separately within the call budget.
- I found no 2028–2030 forecast from Grand View, MarketsandMarkets or IDC.

## 3. Cross-tool usage (size of the "multi-agent" segment)

### Takeaway
Most developers who use AI already use more than one AI coding tool. That is the main argument for a tool-neutral memory layer. The best estimate is 85% using two or more tools, but it comes from a self-selected survey.

### Cited Findings
- Pragmatic Engineer reader survey (late Jan to mid-Feb 2026, about 1,000 respondents): **70% use 2–4 AI tools at the same time, 15% use 5 or more, and 15% use only one**. The sample is self-selected and skews towards keen early adopters. **[survey]** — [The Pragmatic Engineer: AI tooling 2026](https://newsletter.pragmaticengineer.com/p/ai-tooling-2026?open=false)
- A weaker, unverified secondary source reports that **48% use 2 or more AI coding tools**. — [baeseokjae blog](https://baeseokjae.github.io/posts/developer-ai-tool-survey-2026/)
- In the Stack Overflow 2025 survey, 81.4% used OpenAI GPT models, alongside Cursor (18%) and Claude Code (10%). Usage overlaps across tools. — [SO 2025 AI](https://survey.stackoverflow.co/2025/ai)
- Claude Code workplace use (39%, mid-2026) sits alongside Copilot and Cursor at the same companies. — [JetBrains Aug 2026](https://blog.jetbrains.com/research/2026/08/ai-coding-agent-adoption-2026/)

### Inferences
- A cautious planning range is that **50–85% of AI-using developers use multiple tools**. The low end comes from the weaker source and the high end from Pragmatic Engineer.
- Every vendor's own memory feature only works inside that vendor's tool (CLAUDE.md, Cursor rules, Copilot instructions). Those memories don't carry over when a developer switches tools, and that gap is where DevMemory fits.

### Gaps
- No large random-sample survey (JetBrains or SO) giving a "2+ tools" share was retrieved.
- I found no data on how many *teams* (as opposed to individuals) use mixed tools.

## 4. Software agency / outsourcing market (first target customer)

### Takeaway
Software development outsourcing is a market worth roughly $540–590B (2025), but the estimates vary widely. I found no reliable count of agencies or of agency developer headcount.

### Cited Findings
- 2025 market size: **$564.2B** (Mordor Intelligence, about $977B by 2031); **$540.2B** (DataHorizzon); **$591.2B** (Statista, as cited by Dreamix); **$120.4B** (Spherical Insights, narrower scope). **[analyst]** — [Mordor](https://www.mordorintelligence.com/industry-reports/software-development-outsourcing-market); [DataHorizzon](https://datahorizzonresearch.com/software-development-outsourcing-services-market-72251); [Dreamix](https://dreamix.eu/insights/2025-software-outsourcing-market-size-by-country/); [Spherical Insights](https://www.sphericalinsights.com/blogs/top-40-companies-in-global-software-development-outsourcing-market-statistics-report-till-2035)
- DesignRush lists **525 US software outsourcing companies**, 27% of its ranking. This implies about 1,950 firms in that ranking, which is a small curated subset, not a census. DesignRush also warns that headline market sizes may not reflect real contracts. — [DesignRush](https://www.designrush.com/trends/software-development-outsourcing-statistics)

### Inferences
- Agencies run many client projects with rotating developers. That makes losing project context across handovers and tools a heavier, recurring cost for them than for a single product team. This is an argument for an "Agency" tier priced per project or per client workspace.
- Agency AI tool spend is a small fraction of the $540B+ services market, so that number should **not** be used as a TAM for DevMemory. It only shows how large the end market is.

### Gaps
- No Clutch total listing count, agency headcount distribution or typical team size was found. Clutch's directory pages would need to be checked directly.
- No India or Eastern Europe developer headcount for IT services was retrieved, for example NASSCOM's figure of about 5.4M IT employees. That remains unverified here.

## 5. Adjacent markets and AI-memory startup funding

### Takeaway
Investors are funding "memory for AI agents" (seed to Series A, $2.6M–$35M rounds in 2025–26). Enterprise knowledge search (Glean) has grown to $200–300M ARR. Both show that buyers and investors pay for knowledge and context. No funded player yet owns *team-level, code-aware, cross-agent* memory.

### Cited Findings
- **Mem0:** **$24M** (seed + Series A; Basis Set leading the A, Kindred the seed; YC, Peak XV), October 2025. **[company/press]** — [TechCrunch](https://techcrunch.com/2025/10/28/mem0-raises-24m-from-yc-peak-xv-and-basis-set-to-build-the-memory-layer-for-ai-apps); [Mem0](https://mem0.ai/series-a)
- **Supermemory:** **$2.6M seed** (Susa, Browder, SF1.vc; angels including Jeff Dean), October 2025. The company blog says "$3M". **[press/company, conflicting]** — [TechCrunch](https://techcrunch.com/2025/10/06/a-19-year-old-nabs-backing-from-google-execs-for-his-ai-memory-startup-supermemory/); [Supermemory blog](https://supermemory.ai/blog/supermemory-raises-3-million-and-building-the-best-memory-engine-for-llms)
- **Letta:** **$10M seed** led by Felicis (September 2024, older). — [PR Newswire](https://prnewswire.com/news-releases/berkeley-ai-research-lab-spinout-letta-raises-10m-seed-financing-led-by-felicis-to-build-ai-with-memory-302257004.html)
- **Graphon Labs:** **$35M Series A** (RRE), $43.3M raised in total. — [The Next Web](https://thenextweb.com/news/graphon-labs-35m-series-a-ai-agent-memory)
- **Interloom:** **$16.5M seed**, enterprise memory for agents, March 2026. — [Tech.eu](https://tech.eu/2026/03/23/interloom-raises-165m-to-develop-enterprise-memory-for-ai-agents/)
- **Cognee:** $7.5M seed. — [Dealroom](https://dealroom.co/news/125999-cognee-raises-7-5m-to-build-memory-layer-for-ai-agents/)
- **Plastic Labs (Honcho):** $10M. — [citybiz](https://citybiz.co/article/947033/plastic-labs-raises-10-million-to-expand-ai-agent-memory-infrastructure)
- **Glean:**
  - $100M ARR in FY2025 Q4 (February 2025). — [Glean](https://www.glean.com/press/glean-achieves-100m-arr-in-three-years-delivering-true-ai-roi-to-the-enterprise)
  - **$200M ARR in December 2025**, subscription revenue only. — [Fortune](https://fortune.com/2025/12/08/exclusive-glean-hits-200-million-arr-up-from-100-million-nine-months-back/); [Glean](https://glean.com/press/glean-surpasses-200m-in-arr-for-enterprise-ai-doubling-revenue-in-nine-months)
  - About $300M ARR in May 2026 per a secondary source. — [KuCoin news](https://www.kucoin.com/news/flash/glean-hits-300m-arr-amid-ai-budget-cuts-valued-at-7-2b)
  - $150M Series F at a $7.2B valuation (June 2025). — [TechCrunch](https://techcrunch.com/2025/06/10/enterprise-ai-startup-glean-lands-a-7-2b-valuation)
- **Swimm** (code documentation): third-party listings put it at roughly **$11–$29/user/month**, with a free tier of up to about 15 users. The figures conflict and are not vendor-confirmed. — [SaaSworthy](https://www.saasworthy.com/product/swimm-io/pricing); [Toolradar](https://toolradar.com/tools/swimm/pricing)

### Inferences
- The memory startups listed (Mem0, Supermemory, Letta, Zep, Cognee) are mostly **developer APIs for building memory into apps**. They don't sell team project memory for coding agents. That leaves room for DevMemory's specific position: governed, permission-aware memory checked against Git.
- Glean's growth shows enterprises will pay for permission-aware retrieval of knowledge. DevMemory is a narrower, code-specific version of that.

### Gaps
- No Zep funding data was retrieved.
- Pricing for Sourcegraph, Stack Internal (Stack Overflow for Teams), Confluence and Notion was not retrieved. Search returned nothing usable.
- No data on Backstage, Port or Cortex funding or pricing was found within the call budget.

## 6. MCP ecosystem

### Takeaway
MCP has become the de facto standard for connecting agents to tools. Registry listings grew from about 2,000 (January 2026) to about 87,000–98,000 (December 2026), so distributing through MCP gives DevMemory access to every major agent.

### Cited Findings
- Official MCP Registry listings: **about 87K (9 Dec 2026), about 95.7K (17 Dec) and about 98K (18 Dec 2026)**. These are open listings, not vetted servers. **[secondary]** — [Stingrai registry census](https://www.stingrai.io/blog/mcp-server-registry-census-2026); [tray.ai MCP statistics](https://tray.ai/blog/mcp-statistics-2027/); [FourWeekMBA](https://fourweekmba.com/ai-7-in-10-mcp-servers-updated-in-december-run-hosted-only/)
- The registry passed **10,000 servers on 1 September 2026**, up from about 2,000 in January. — [dailyaiworld](https://dailyaiworld.com/blogs/mcp-registry-10000-servers-ecosystem-milestone-2026)
- SDK downloads: **97M/month (May 2026)** in one source, and "approaching half a billion" per month (October 2026) in another. The two conflict. — [dev.to / gentic_news](https://dev.to/gentic_news/mcp-hits-10k-servers-97m-monthly-sdk-downloads-by-may-2026-1jbk); [tray.ai](https://tray.ai/blog/mcp-statistics-2027/)
- A third-party catalog counts 31,486 servers, of which 19,595 are remote (15 September 2026). — [Nordic APIs](https://nordicapis.com/10-interesting-mcp-statistics/)

### Inferences
- MCP support across Claude Code, Codex, Cursor and Copilot makes "one memory server for every agent" technically realistic. This is an inference; I didn't re-verify vendor support in this session.
- With about 90K servers listed, discovery is crowded. A DevMemory MCP server needs to be distributed through specific channels, not only listed.

### Gaps
- The registry counts are from secondary blogs. The registry API itself was not queried.
- No primary vendor announcements of MCP adoption by OpenAI, Google or Microsoft were retrieved in this session.

## 7. TAM / SAM / SOM estimate (built from the figures above)

### Takeaway
A bottom-up estimate puts the global TAM for cross-tool team AI coding memory at roughly **$3–5B/yr**, the SAM (agencies and AI-heavy teams of 5–200 developers) at about **$0.5–1B/yr**, and a realistic 3-year SOM at **about $1–6M ARR**. Every step uses explicit assumptions and should be presented as an estimate.

### Cited Findings (inputs)
- 36.5M professional developers — [SlashData](https://slashdata.co/post/global-developer-population-trends-2025-how-many-developers-are-there)
- 90% use AI weekly — [JetBrains Aug 2026](https://blog.jetbrains.com/research/2026/08/ai-coding-agent-adoption-2026/)
- 50–85% use multiple tools — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/ai-tooling-2026?open=false); [baeseokjae](https://baeseokjae.github.io/posts/developer-ai-tool-survey-2026/)
- Seat prices $19–$125/month — [Cursor](https://cursor.com/blog/teams-pricing-june-2026); [CloudZero](https://www.cloudzero.com/blog/github-copilot-cost)

### Inferences (calculation; all assumptions are mine)
- **TAM:** 36.5M × 90% × 85% ≈ **28M developers** using several AI tools.
  - At $10–15 per developer per month, that is **about $3.3–5.0B/yr**.
  - With the cautious 50% multi-tool share, it is about 16M developers and **$2–3B/yr**.
  - For comparison, Gartner's $9.8–11B coding-agent market (April 2026) suggests a memory layer would be about 30–50% of agent spend. That ratio is high, so the lower TAM is more defensible.
- **SAM:** Assume about 15–25% of the TAM works in agencies or AI-heavy small and mid-size teams (5–200 developers) on GitHub/GitLab who can buy without long enterprise procurement. That gives **about 4–7M developers, or about $0.5–1.0B/yr**. The share is an assumption; I found no data on it.
- **SOM (3 years):** 0.1–0.5% of SAM gives **about 5K–35K paid seats, or about $0.6–6M ARR** at $10–15 per seat.
  - As a reality check, early memory startups raised $2.6M–$24M on smaller traction, and Swimm-like tools charge $11–29 per user.
- **Willingness to pay** is shown by:
  - the many AI coding seats already paid for (Copilot 4.7M paid);
  - Cursor (about $4B) and Claude Code (over $2.5B) run-rates;
  - Glean's $200M+ ARR from permission-aware knowledge search;
  - repeated VC funding of agent-memory infrastructure.
- What is **not** proven is willingness to pay *separately* for memory. Vendors bundle native memory features (CLAUDE.md, Cursor rules, Copilot instructions) for free.

### Gaps
- No direct survey on paying for cross-tool memory or context.
- No data on agency developer headcount, so SAM depends on an assumed share.
- No primary data on churn or expansion for context tools.
