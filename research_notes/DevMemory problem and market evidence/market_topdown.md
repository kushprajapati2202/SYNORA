# Top-Down Market Size Evidence for DevMemory (AI coding tools + developer knowledge tools)

> Research date: 23 Dec 2026, about 15 tool calls. This builds on `../DevMemory product sense analysis/market_sizing.md` and does not repeat what is there.
>
> Source labels: **[primary]** means a company statement, filing, vendor page or the analyst's own press release. **[secondary]** means press reporting of a primary source. **[estimate]** means a third-party model such as Sacra. **[unverified]** means the source was a snippet only or conflicts with others.
>
> Fetch problems: Gartner newsroom pages and the MarketsandMarkets press release returned HTTP 403. Those figures come from search-result summaries and are marked as such.

## 1. Analyst market-size estimates for AI code assistants and tools

### Takeaway
Analyst estimates of the **2025–26 market sit in a tight band of about $7–12B**. Forecasts for 2030–33 spread widely, from **$24B to $127B**, depending on how each firm defines the market. The most defensible single anchor is **Gartner's ~$9.8–11.0B annualized enterprise AI coding agent market (April 2026)**. It is the only figure that is clearly built from vendor revenue, not a paid syndicated model.

### Cited Findings
- **Gartner, 20 May 2026:** the enterprise AI coding agent market is about **$9.8B–$11.0B annualized as of April 2026**. The release describes a shift from "AI-assisted" to "agentic" software development across the SDLC. **[primary press release; seen only as a snippet, page returned 403]** — [Gartner newsroom](https://www.gartner.com/en/newsroom/press-releases/2026-05-20-gartner-says-the-market-for-enterprise-ai-coding-agents-is-entering-a-new-phase-of-expansion-and-competitive-realignment); repeated by [Enterprise DNA](https://enterprisedna.co/resources/news/gartner-enterprise-ai-coding-agents-10-billion-market-2026/) and [Insurance-Canada](https://insurance-canada.ca/2026/06/15/gartner-enterprise-ai-coding-agents-phase/)
- **Gartner 2026 Magic Quadrant for Enterprise AI Coding Agents** (its first):
  - Leaders: Anthropic, Cursor, GitHub and OpenAI.
  - Challengers: AWS, Google, Alibaba Cloud and Cognition.
  - **[secondary]** — [Virtualization Review, 5 Jun 2026](https://virtualizationreview.com/articles/2026/06/05/ai-firms-push-cloud-giants-from-leaders-quadrant-in-gartner-ai-coding-report.aspx)
- **MarketsandMarkets, "AI code assistants":** **$8.14B (2025) to $127.05B (2032), 48.1% CAGR.** This is the most aggressive estimate found. It is a paid syndicated report and the methodology is not public. **[analyst; snippet only, page returned 403]** — [MarketsandMarkets report page](https://www.marketsandmarkets.com/Market-Reports/ai-code-assistants-market-53503659.html); [MarketsandMarkets press release](https://www.marketsandmarkets.com/PressReleases/ai-code-assistants.asp)
- **Grand View Research, "AI code assistants":** **$8.5B (2025) and $10.3B (2026), reaching $42.8B by 2033, 22.5% CAGR.** **[analyst; snippet]** — [Grand View Research](https://www.grandviewresearch.com/industry-analysis/ai-code-assistants-market-report)
- **Grand View Research, "AI code tools"** (older 2024-base report): **$26.03B by 2030, 27.1% CAGR (2024–2030).** **[analyst; older]** — [Grand View press release](https://www.grandviewresearch.com/press-release/global-ai-code-tools-market)
- **Mordor Intelligence, "AI code tools":** **$7.37B (2025) and $9.35B (2026), reaching $29.96B by 2031, 26.2% CAGR.** **[analyst; snippet]** — [Mordor](https://www.mordorintelligence.com/industry-reports/artificial-intelligence-code-tools-market)
- **Mordor Intelligence, "AI code generation":** **$11.8B (2025) and $16.13B (2026), reaching $78.97B by 2031, 37.4% CAGR.** **[analyst; snippet]** — [Mordor](https://www.mordorintelligence.com/industry-reports/ai-code-generation-and-developer-assistant-market)
- **AI code tools, via MarketResearch.com:** **$7.4B (2025) to $24.0B (2030), 26.6% CAGR.** **[analyst; snippet]** — [MarketResearch.com](https://www.marketresearch.com/Prof-Research-v4036/AI-Coding-Assistant-Tools-Global-42469312)
- **Outlier: "Generative AI coding assistants"** at only **$18.7M (2023) to $92.5M (2030)** (Grand View) and **$25.9M (2024) to $97.9M (2030)** (Research and Markets).
  - These are in *millions* and are clearly wrong given Cursor alone was at billions in ARR.
  - Business Wire's headline for the Research and Markets report says "$97.9 *Billion*", so the publisher's own units are inconsistent.
  - **Do not cite these.** — [Grand View](https://www.grandviewresearch.com/industry-analysis/generative-ai-coding-assistants-market-report); [Business Wire / ResearchAndMarkets, Mar 2025](https://www.businesswire.com/news/home/20250319490646/en/)
- **Gartner adoption forecasts:**
  - **75% of enterprise software engineers will use AI code assistants by 2028, up from <10% in early 2023.** **[primary; Apr 2024, older]** — [Gartner, 11 Apr 2024](https://www.gartner.com/en/newsroom/press-releases/2024-04-11-gartner-says-75-percent-of-enterprise-software-engineers-will-use-ai-code-assistants-by-2028)
  - The 2025 Magic Quadrant material raised this to **90% by 2028.** **[secondary, via GitHub blog]** — [GitHub blog](https://github.blog/ai-and-ml/github-copilot/gartner-positions-github-as-a-leader-in-the-2025-magic-quadrant-for-ai-code-assistants-for-the-second-year-in-a-row/)
  - The 2026 coding-agent material says **more than 70% of enterprise software engineers will rely on AI coding *agents* for synchronous and asynchronous tasks by 2028.** **[secondary]** — [Virtualization Review](https://virtualizationreview.com/articles/2026/06/05/ai-firms-push-cloud-giants-from-leaders-quadrant-in-gartner-ai-coding-report.aspx)
  - **24 Jun 2026:** Gartner predicts **AI coding costs will surpass the average developer's salary by 2028** as token consumption surges. Only the headline was seen; the page returned 403. **[primary headline]** — [Gartner](https://gartner.com/en/newsroom/press-releases/2026-06-24-gartner-predicts-ai-coding-costs-will-surpass-average-developer-salary-by-2028-as-token-consumption-surges)
  - **18 Nov 2026:** Gartner predicts **70% of enterprises will sandbox agentic development workflows in preproduction by 2030, up from 10% in 2026.** **[primary; snippet]** — [Gartner](https://www.gartner.com/en/newsroom/press-releases/2026-11-18-gartner-identifies-the-top-strategic-technology-trends-in-software-engineering-for-2026-and-beyond)

### Inferences
- **The 2025–26 market figure is well corroborated.** Gartner, Grand View, Mordor and MarketsandMarkets all land between $7B and $12B. Bottom-up vendor revenue (Section 2) roughly matches: Cursor about $4B, Claude Code ≥$2.5B, Copilot, Cognition about $1B, Replit and Lovable about $0.5B each. The total may now be higher than the analyst figures.
- **The long-range forecasts are not reliable.** They spread 5x ($24B–$127B), and every vendor's 2026 growth is already above the CAGRs used in the 22–27% reports. For a pitch, use Gartner's ~$10B (2026) as the anchor and give the range of forecasts, not a single CAGR.
- **Gartner's "AI coding costs > developer salary by 2028" is the strongest story for DevMemory.** If token spend becomes the main cost, a memory layer that stops agents re-reading context and repeating stale mistakes is a cost-reduction purchase, not only a productivity one. The cost-saving size is an inference that has not been measured.

### Gaps
- The full Gartner press-release text and methodology were not readable (403).
- No IDC or Forrester market-size figure for AI coding tools was found in this session.
- No analyst sizes "AI agent memory/context" for developers as its own segment.

## 2. Company revenue and usage anchors (latest 2026)

### Takeaway
Six vendors alone reached roughly **$10–15B in combined run-rate during 2026**. The figures come mostly from press reporting and Sacra estimates, and only a few are company-confirmed. They show teams pay a lot for AI coding. The fastest growth is in enterprise and agent use.

### Cited Findings
| Company | Latest figure | Date | Type | Source |
|---|---|---|---|---|
| Cursor (Anysphere) | >$2B annualized revenue | Feb 2026 | [secondary, Bloomberg] | [Bloomberg](https://www.bloomberg.com/news/articles/2026-03-02/cursor-recurring-revenue-doubles-in-three-months-to-2-billion) |
| Cursor | ~$4B annualized revenue | early Jun 2026 | [secondary, anonymous source] | [Dealroom](https://dealroom.co/news/134107-cursor-tops-4b-annualized-revenue/) |
| Cursor | $1.2B (end 2025) to $4B (May 2026); internal forecast >$6B by end of 2026; listed as acquired by SpaceX in Aug 2026 | 2026 | [estimate] / [unverified] | [Sacra](https://sacra.com/research/cursor) |
| Claude Code | **>$2.5B run-rate**, more than double since 1 Jan 2026 | 12 Feb 2026 | **[primary, Anthropic Series G announcement]** | [Simon Willison](https://simonwillison.net/2026/Feb/12/anthropic/); [VentureBeat](https://venturebeat.com/technology/anthropic-says-it-hit-a-30-billion-revenue-run-rate-after-crazy-80x-growth) |
| Claude Code | ~$8B run-rate | May 2026 | [estimate, not confirmed by Anthropic] | [FourWeekMBA](https://fourweekmba.com/ai-claude-code-run-rate-agentic-layer/) |
| Anthropic (whole company) | ~$30B run-rate | Apr 2026 | [secondary] | [VentureBeat](https://venturebeat.com/technology/anthropic-says-it-hit-a-30-billion-revenue-run-rate-after-crazy-80x-growth) |
| GitHub Copilot | 4.7M paid subscribers, +75% YoY; ~140K organizations | FY26 Q2 call, Jan 2026 | [primary, Microsoft earnings call, via press] | [TechCrunch, 29 Jan 2026](https://techcrunch.com/2026/01/29/satya-nadella-insists-people-are-using-microsofts-copilot-ai-a-lot); [iTWire](https://itwire.com/business-it-news/enterprise-solutions/github-copilot-booms-smashing-4-7-million-subscriber-milestone.html) |
| GitHub Copilot | 20M+ all-time users | Jul 2025 | [primary via press; older] | [TechCrunch](https://techcrunch.com/2025/07/30/github-copilot-crosses-20-million-all-time-users/) |
| OpenAI Codex | 600K weekly users (Jan 2026), then 3M (8 Apr), 4M (21 Apr), **>5M WAU (2 Jun)**; about 1/5 of users are knowledge workers | 2026 | [primary statements via press] | [Business Today](https://businesstoday.in/technology/story/openai-codex-celebrates-3-million-weekly-users-ceo-sam-altman-resets-usage-limits-524717-2026-04-08); [Axios](https://axios.com/2026/06/02/openai-codex-knowledge-workers); [Constellation](https://constellationr.com/insights/news/openai-touts-broadening-codex-usage-5-million-weekly-active-users) |
| OpenAI Codex + ChatGPT Work | >8M combined WAU | 14 Jul 2026 | [primary via press; combined figure] | [The New Stack](https://thenewstack.io/tns-daily/july-14-2026/); [CIOL](https://ciol.com/news/openais-codex-crosses-8-million-users-as-ai-coding-enters-a-new-phase-12165200) |
| Cognition (Devin + Windsurf) | $492M annualized | May 2026 | [company-reported per secondary] | [ValueAddVC](https://valueaddvc.com/blog/how-does-cognition-make-money-devin-pricing-windsurf-enterprise-and-the-492m-arr-breakdown) |
| Cognition | ~$900M (Aug), >$1B (25 Sep), **~$1.4B (Nov 2026)** | 2026 | [secondary] / [estimate] | [Crypto Briefing](https://cryptobriefing.com/cognition-900m-arr-800m-cash-burn/); [Crypto Briefing](https://cryptobriefing.com/cognition-ai-billion-revenue-run-rate/); [Sacra](https://sacra.com/research/cognition) |
| Windsurf at acquisition | ~$82M ARR, 350+ enterprise customers | Jul 2025 | [primary, Cognition; older] | [Cognition blog](https://cognition.ai/blog/funding-growth-and-the-next-frontier-of-ai-coding-agents) |
| Replit | $300M (end 2025) to **~$525M annualized (Apr 2026)**; company goal $1B ARR by end of 2026 | 2026 | [estimate] | [Sacra](https://sacra.com/research/replit-passes-500m-year/) |
| Lovable | **~$400M ARR** (Feb–Mar 2026); Sacra lists $600M for 2026 without saying what it measures | 2026 | [secondary] / [estimate] | [DEV Community](https://dev.to/andrew-ooo/lovable-hits-400m-arr-with-146-employees-274-million-per-person-1i63); [Sacra](https://www.sacra.com/c/lovable) |

- **Microsoft FY27 Q1 call (28 Oct 2026):**
  - No updated GitHub Copilot subscriber count was found.
  - Coverage reports Microsoft 365 Copilot passing 30M paid seats (Nadella letter, 21 Oct). That is the broad M365 product, not GitHub Copilot.
  - **[secondary; unverified]** — [FourWeekMBA](https://fourweekmba.com/ai-microsoft-takes-copilot-past-per-seat-usage-buyers-up-75/); [Microsoft IR FY27 Q1](https://microsoft.com/en-us/investor/events/fy-2027/earnings-fy-2027-q1)

### Inferences
- **Combined run-rate.** Adding the most conservative figures gives a **combined 2026 run-rate of roughly $10B+** before Copilot revenue: Cursor $4B, Claude Code $2.5B, Cognition $1B, Replit $0.5B, Lovable $0.4B. That is consistent with, and probably above, Gartner's April 2026 figure.
- **Seat count.** Copilot (4.7M paid) and Codex (5M+ WAU) together show **10M+ developers on paid or active AI coding agents**. Many use more than one, which is the cross-agent gap DevMemory targets.

### Gaps
- No GitHub Copilot revenue figure or late-2026 subscriber count was found.
- No company-confirmed Claude Code figure after February 2026 was found.
- No company-confirmed Cursor figure was found; all Cursor numbers come from press or Sacra.
- Whether SpaceX acquired Cursor is unverified.

## 3. Adjacent comparables: companies pay for knowledge management

### Takeaway
Enterprises already spend billions a year on team knowledge and documentation tools. Atlassian alone has **$6.6B subscription ARR**, and Glean grew from $100M to $300M ARR in 15 months. Permission-aware enterprise context (Glean's pitch) is the closest analog to DevMemory and is growing fast.

### Cited Findings
- **Atlassian FY2026 (year ended 30 Jun 2026):**
  - Revenue **$6,572M, +26%**. Subscription ARR **$6,606M, +23%**.
  - Q4 cloud revenue **$1,213M, +31%**.
  - No Confluence-only revenue split is disclosed.
  - Customers using Rovo (Atlassian's AI) create or edit **25% more Confluence pages**.
  - **[primary, earnings release and shareholder letter]** — [Business Wire, 6 Aug 2026](https://secure.businesswire.com/news/home/20260806396002/en/Atlassian-Announces-Fourth-Quarter-and-Fiscal-Year-2026-Results); [Atlassian Q4 FY26 shareholder letter](https://s206.q4cdn.com/270053503/files/doc_financials/2026/q4/TEAM-Q4-2026-Shareholder-Letter.pdf)
- **Glean:**
  - **Passed $300M ARR (28 May 2026)**, 15 months after $100M. **[primary]** — [Glean press release](https://glean.com/press/glean-surpasses-300m-arr-unrivaled-enterprise-context-fuels-ai-adoption)
  - TechCrunch notes that part of it is consumption revenue, so it is "not fully traditional ARR". **[secondary]** — [TechCrunch, 28 May 2026](https://techcrunch.com/2026/05/28/gleans-top-line-crosses-300m-as-ai-budget-cutting-becomes-its-major-selling-point/)
  - Earlier milestone: $200M ARR in Dec 2025, subscription only. **[primary]** — [Business Wire](https://www.businesswire.com/news/home/20251208127913/en/)
  - Valuation $7.2B (Jun 2025).
- **Notion:**
  - Over $500M annual revenue (Sep 2025). **[company, older]**
  - $600M+ ARR in 2026, reported by The Information on 30 Aug. **[secondary]** — [BitsFromBytes citing The Information](https://bitsfrombytes.com/notion-statistics/)
  - About **$865M ARR (Jul 2026)**. **[estimate]** — [Sacra](https://sacra.com/research/notion-at-865m-year-growing-82-yoy/)
- **Swimm** (code documentation): about $11–29/user/month according to third-party listings. Not vendor-confirmed and carried over from earlier notes. — see `market_sizing.md`

### Inferences
- **Atlassian's ~$6.6B ARR is the ceiling comparable** for "teams pay for shared knowledge". **Glean's $300M is the closest growth comparable:** permission-aware context for AI, sold to enterprises. DevMemory is in effect "Glean for coding agents", scoped to code and checked against Git.
- **Benchmark for a pitch.** If cross-agent coding memory reached even 1–3% of the ~$10B coding-agent market, it would be a **$100–300M category**. That matches Glean's current size and is more defensible than the earlier $2–5B bottom-up TAM. The 1–3% attach rate is an assumption.

### Gaps
- No public revenue figure for Swimm, Unblocked or Sourcegraph.
- No Confluence-only revenue.
- No company-confirmed Notion ARR for 2026.

## 4. Comparable price points (to justify per-seat pricing)

### Takeaway
AI coding seats cost about **$10–$125 per user per month**, and pricing is moving to base seat plus usage credits. Memory and context products charge **about $19–$79/month** at entry tiers, though those figures are not vendor-confirmed. A team add-on at **about $10–20 per developer per month** sits well below the main agent seat.

### Cited Findings
- **GitHub Copilot individual plans** (vendor page, read 23 Dec 2026). Usage is now counted in "AI Credits" (1 credit = $0.01). Completions do not use credits. **[primary]** — [GitHub Copilot plans](https://github.com/features/copilot/plans)

  | Plan | Price per month | AI credits included |
  |---|---|---|
  | Free | $0 | limited |
  | Pro | $10 | $15 |
  | Pro+ | $39 | $70 |
  | Max | $100 | $200 |

- **Copilot Business and Enterprise:** the vendor page does not show these prices. It points to sales, and admins set usage limits. Third-party sources and earlier notes give Business at **$19/user/month**. **[unverified this session]** — [GitHub plans page](https://github.com/features/copilot/plans?plans=business); [CloudZero](https://www.cloudzero.com/blog/github-copilot-cost)
- **Cursor Teams (from Jun/Jul 2026):** Standard **$40 monthly / $32 annual**, Premium **$120 / $96** per user. **[primary, carried from earlier notes]** — [Cursor blog](https://cursor.com/blog/teams-pricing-june-2026)
- **Claude Team:** Standard $25/$20, Premium $125/$100. **[from earlier notes; partly third-party]** — see `market_sizing.md`
- **Augment Code:**
  - Moved to credit-pool pricing on 20 Oct 2025. **[primary]** — [Augment blog](https://www.augmentcode.com/blog/augment-codes-pricing-is-changing)
  - Third-party 2026 figures conflict: $60/developer Standard and $200 Max (June 2026), against flat-price tiers of up to 50 seats (Sept 2026). **[unverified]** — [Activepieces](https://www.activepieces.com/blog/augment-code-pricing-2026-plans-credits-costs.md); [Augment pricing](https://www.augmentcode.com/pricing?utm_category=agents)
- **Mem0:**
  - The vendor page shows a free tier plus "talk to us". **[primary]** — [Mem0 pricing](https://mem0.ai/pricing)
  - A third-party tracker lists Starter **$19/mo**, Growth **$79/mo**, Pro **$250/mo**. These are per-account API tiers, not per seat. **[unverified]** — [CostBench](https://costbench.com/software/ai-memory-context/mem0/calculator/)
- **Unblocked:** no pricing found. **[gap]**
- **Glean:** no public list price found this session. **[gap]**

### Inferences
- **Price band for DevMemory.** Agent seats now run $20–$125 with usage on top. A shared memory add-on at **$10–20 per developer per month** would be about 10–50% of a Copilot Business or Cursor Teams seat. That is plausible for a team-level line item, but it needs validation with buyers.
- **Pricing model.** The whole category is moving to credit and usage pricing (GitHub AI Credits, Augment credits, Microsoft "past per-seat"). DevMemory could consider **per seat plus a usage tier** (memory reads/writes, repos), or pitch itself as reducing token spend.

### Gaps
- Copilot Business/Enterprise, Glean and Unblocked prices could not be confirmed on vendor pages.
- No survey data on willingness to pay specifically for cross-agent memory.
