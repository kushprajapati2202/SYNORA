# Bottom-up market sizing inputs for DevMemory: developers, teams, agencies and AI-agent adoption

> Research date: 23 Dec 2026. About 20 tool calls: web search, page fetches, and direct queries to the Eurostat public API.
> Replaces the assumed inputs in `../DevMemory product sense analysis/market_sizing.md`.
>
> Tags used below:
> - **[primary]**: read from the publisher's own page or API.
> - **[snippet]**: taken from a search-result summary; the page itself was not read.
> - **[unverified]**: from a third party, or conflicting with another source.
> - **[OLD]**: older than 2025.

## 1. How many developers are there, globally and in India?

### Takeaway
- **Global:** about 47–48M developers, of whom 36.5M are professional (SlashData, early 2025). No professional-developer figure for 2026 was found.
- **India:** 21.9M GitHub accounts (Octoverse 2025). Nasscom counts 5.95M tech-industry employees in FY26, but that includes BPM staff, so it is not a developer count.

### Cited Findings
- **SlashData:** 48.4M active developers worldwide (Q3 2025) — [SlashData developer population](https://www.slashdata.co/developer-population) [snippet]
- **SlashData:** 47.2M developers in early 2025, of whom **36.5M are professional** (up from 21.8M in early 2022, +70%) — [SlashData 2025 trends](https://www.slashdata.co/post/global-developer-population-trends-2025-how-many-developers-are-there) [snippet]
- **SlashData, Q1 2026:** 19.9M cloud-native developers, described as about 39% of the global developer population. That implies roughly 51M developers in total; this is my back-calculation, not a SlashData headline number — [SlashData Q1 2026](https://www.slashdata.co/post/there-are-19-9m-cloud-native-developers-in-q1-2026) [snippet]
- **GitHub, global:** Octoverse 2025 (28 Oct 2025) reports 180M+ developers on GitHub. These are platform accounts, not employed developers, so they cannot be compared with SlashData — [GitHub Octoverse 2025](https://github.blog/news-insights/octoverse/octoverse-a-new-developer-joins-github-every-second-as-ai-leads-typescript-to-1/) [snippet]
- **GitHub, India:** 21.9M developers in India, +31% year on year. India added 5.2M developers in 2025 (14% of new developers globally) and is the second-largest country after the US. GitHub projects 57.5M Indian developers by 2030 — [BusinessWorld](https://www.businessworld.in/article/github-developer-count-in-india-crosses-21-9-mn-up-31-yoy-577531); [Business Standard](https://www.business-standard.com/industry/news/github-india-57-million-developers-2030-ai-growth-125102801381_1.html) [snippet]
- **Digit "Octoverse 2026" claim:** 32M Indian developers (September 2026). This is a single secondary source and I did not confirm it on GitHub — [Digit](https://www.digit.in/features/general/github-octoverse-2026-india-is-the-second-largest-developer-hub-and-growing-faster-than-the-us.html/amp/) [unverified]
- **Nasscom Strategic Review 2026 (24 Feb 2026):** Indian tech-industry employees rose from 5.82M (FY25E) to **5.95M (FY26E)**, a net addition of about 135K. This covers IT services, BPM, ER&D, products and hardware, so it is not a developer count — [Nasscom SR 2026 press release (PDF)](https://d3r3sr3o54kk15.cloudfront.net/s3fs-public/media_pdf/India%E2%80%99s%20tech%20industry%20continues%20to%20redefine%20AI-led%20transformation%2C%20efficiency%20and%20skilling--%20Nasscom%20Annual%20Strategic%20Review%202026.pdf); [YourStory](https://yourstory.com/enterprise-story/2026/02/india-tech-industry-revenue-to-touch-315-billion-in-fy26-nasscom) [snippet]
- **Evans Data:** no 2025 or 2026 figure was found.

### Inferences
- **Sizing base:** use **36.5M professional developers**. It is the only sourced professional count, but it dates from early 2025, so treat it as a floor for Dec 2026.
- **India:** the 21.9M GitHub accounts include students and hobbyists. For the paying population, 5.95M (Nasscom) is a better upper bound, and the professional-developer subset is smaller still.

### Gaps
- No SlashData professional-developer count for 2026 was found.
- No Evans Data figure was found.
- The SlashData and Octoverse pages were read only through search summaries, not fetched directly.

## 2. What share of developers use AI coding tools, and agentic tools specifically?

### Takeaway
Use of AI agents roughly doubled between mid-2025 and mid-2026:
- Stack Overflow 2025: 31% use agents, 23% at least weekly.
- Stack Overflow pulse, April 2026: 59%.
- JetBrains, mid-2026: 90% use agents weekly, but I only saw this in a snippet because the page returned 403.

The sizing below uses **59% as the base case**, with 31% and 90% as the low and high bounds. The Stack Overflow 2026 annual survey had not been published as of 21 Dec 2026.

### Cited Findings
- **Stack Overflow 2025 annual survey:** 84% use or plan to use AI tools. Agent use: 14.1% daily, 9% weekly, 7.8% monthly or less, about **31% in total**. Another 17.4% plan to adopt and 37.9% have no plans — [SO 2025 survey](https://survey.stackoverflow.co/2025/); [SO press release](https://stackoverflow.co/company/press/archive/stack-overflow-2025-developer-survey/); [The New Stack](https://thenewstack.io/23-of-devs-regularly-use-ai-agents-per-stack-overflow-survey/) [snippet]
- **Stack Overflow pulse survey, April 2026:** agent use of **59%**, "almost double" the 2025 figure. Claude Code use among respondents rose from 41% to 55%. Use is concentrated among daily users and executives. The sample size was not stated. The blog post dated 21 Dec 2026 says the 2026 annual results are "dropping in the next days" — [Stack Overflow blog, 21 Dec 2026](https://stackoverflow.blog/2026/12/21/getting-ready-for-2026-results-a-look-back-on-developer-survey-findings/) [primary]
- **JetBrains, May–Jul 2026 (15K+ professional developers):** 90% use AI coding agents at work at least weekly and 68% daily. This comes from the earlier notes and a search snippet; the page returned 403 — [JetBrains Research, Aug 2026](https://blog.jetbrains.com/research/2026/08/ai-coding-agent-adoption-2026/) [snippet, unverified]
- **JetBrains State of Developer Ecosystem 2026:** published Nov 2026, but the fetch returned 403 — [JetBrains Research](https://blog.jetbrains.com/research/2026/11/state-of-developer-ecosystem-2026/) [not read]
- **Multi-tool use:** 70% use 2–4 AI tools and 15% use 5 or more, per the Pragmatic Engineer reader survey of about 1,000 people (Jan–Feb 2026). The sample is self-selected — [Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/ai-tooling-2026)

### Inferences
- **Developers using agents:**
  - 36.5M × 31% ≈ **11.3M** (2025 Stack Overflow floor)
  - 36.5M × 59% ≈ **21.5M** (April 2026 pulse, base case)
  - 36.5M × 90% ≈ **32.9M** (JetBrains, snippet only)
- The pulse survey is probably skewed towards enthusiasts, which is why the base case is not set higher.

### Gaps
- Stack Overflow 2026 annual figures are not yet released. Re-check after late Dec 2026.
- No large random-sample survey gives the share of developers using **two or more agents**, which is DevMemory's core segment.

## 3. How many software agencies and IT services firms are there, and how big are they?

### Takeaway
**The EU has the best official data.** Eurostat (2024) counts 1,027,378 computer-programming and consultancy enterprises (NACE J62). Of these, **44,159 have 10–249 people**, employing about **1.6M people**.

Other counts:
- **Clutch** lists **63,241** custom software development companies (23 Dec 2026).
- **US** NAICS 541511 has about 68K establishments (CBP 2023, from a third party; I could not query the Census API directly).
- **India** has no reliable firm count. Nasscom has about 3,200 members (Jan 2024).

### Cited Findings
- **Eurostat, EU27, NACE J62** (Computer programming, consultancy and related activities). Dataset `sbs_sc_ovw`, updated 30 Sep 2026, queried directly through the Eurostat API — [Eurostat sbs_sc_ovw](https://ec.europa.eu/eurostat/databrowser/view/sbs_sc_ovw/default/table) [primary]

  | Size class (persons employed) | Enterprises 2024 | Persons employed 2024 |
  |---|---|---|
  | 0–1 | 820,700 | 657,140 |
  | 2–9 | 160,621 | ~510,000 |
  | 10–19 | 20,789 | ~300,000 |
  | 20–49 | 14,989 | 454,550 |
  | 50–249 | 8,381 | 842,443 |
  | 250+ | 1,897 | ~1,800,000 |
  | Total | 1,027,378 | ~4.5M (2023; 2024 total not published) |

  Values marked ~ are rounded by Eurostat, which indicates they are estimates.
- **Eurostat growth:** J62 enterprises grew from 821,036 (2021) to 1,027,378 (2024) — [Eurostat sbs_ovw_act](https://ec.europa.eu/eurostat/databrowser/view/sbs_ovw_act/default/table) [primary]
- **Clutch:** the custom software development directory shows **"63,241 Companies"**, with ratings updated 23 Dec 2026. It covers all countries and has no size breakdown, though each profile shows a team-size band such as "50–249". It is a listing, not a census, and includes paid placement — [Clutch /developers](https://clutch.co/developers) [primary]
- **US, NAICS 541511 (Custom Computer Programming Services):**
  - Vanta Insights, citing CBP 2023: 68,051 establishments and 1,012,250 employees — [Vanta Insights](https://vantainsights.com/industry/541511-custom-computer-programming-services.md) [unverified]
  - Vertical IQ: 62,773 firms and 1.1M+ workers, year not stated — [Vertical IQ](https://verticaliq.com/product/computer-programming-services) [unverified]
  - 2002 Economic Census: 48,920 establishments — [Census 2002](https://webarchive.library.unt.edu/eot2008/20081007201204/http://www.census.gov/prod/ec02/ec0254i05t.pdf) [OLD]
  - The Census API (`api.census.gov/data/2023/cbp`) now redirects to "Missing Key", so I could not verify these directly.
- **India:** Nasscom had about 3,200 members, of which 2,000+ were IT services firms (Jan 2024). That counts members, not all firms — [Wikipedia: NASSCOM](https://www.wikipedia.org/wiki/NASSCOM) [OLD, secondary]
- **Global capability centres (GCCs):** India has 1,750+ — [YourStory, Feb 2025](https://yourstory.com/enterprise-story/2025/02/gccs-engg-rd-driving-indias-tech-industry-nasscom) [snippet]

### Inferences
- **The EU's 10–249 band (44,159 firms, about 1.6M people) is the cleanest sourced proxy for the agency beachhead.** Most of these firms will have 5–50-person engineering teams.
- J62 also includes in-house product software companies and IT consultancies, not only agencies. It is an upper bound for "agencies".
- The Clutch figure (63K worldwide) is a practical lower bound for agencies that actively market themselves. The EU alone has 44K firms of 10–249 people, so many firms are not on Clutch.

### Gaps
- I found no official count of Indian IT services firms or software agencies, either by size or in total. This would need MCA company registrations under NIC code 62 or Nasscom's member directory.
- The US CBP size-class breakdown for 541511 is unverified. A Census API key is needed.
- No figures on agency employees by role, such as the share who are engineers.

## 4. How are developers distributed across team and company sizes?

### Takeaway
- **Company size:** about **39% of Stack Overflow 2025 respondents work at organisations with 20–499 employees**, and 17% at organisations with fewer than 20.
- **Team size:** the only sourced distribution is JetBrains 2017, where 54% of developers were in project teams of 2–7 people and about 29% in teams of 8–40. That figure is old.

### Cited Findings
- **Stack Overflow 2025, organisation size** (n = 28,488) — [SO 2025 Work](https://survey.stackoverflow.co/2025/work) [primary]
  - Freelancer/sole proprietor: 3.9%
  - Fewer than 20 employees: 17.2%
  - 20–99: 20.8%
  - 100–499: 18.5%
  - 500–999: 7.0%
  - 1,000–4,999: 11.8%
  - 5,000–9,999: 4.4%
  - 10,000+: 14.2%
  - Don't know: 2.1%
  - Stack Overflow summarises this as "57% of employed respondents work at companies with fewer than 500 employees."
- **JetBrains Developer Ecosystem 2017, project team size:** independent 13%, 2–7 people 54%, 8–12 people 17%, 13–20 people 8%, 21–40 people 4%, more than 40 people 3% — [JetBrains DevEco 2017](https://jetbrains.com/research/devecosystem-2017/demographics) [snippet, OLD]
- The JetBrains 2018 and 2019 surveys asked the same question, but the snippets did not include percentages — [JetBrains 2019](https://jetbrains.com/lp/devecosystem-2019/demographics)

### Inferences
- **Share of developers in DevMemory's target organisations (20–499 employees): 39.3%.**
- About 80% of developers work in project teams of 2–40 people, so the 5–50 team-size target covers most teams. This rests on the 2017 data.
- **Working assumption: about 10 developers per buying team.** Teams of 2–7 dominate, but agencies often buy at company level.

### Gaps
- No 2024–2026 team-size distribution was found. The team-size table on the JetBrains 2025 or 2026 demographics page, or in its raw data, would fill this.

## 5. How big are the IT services markets that agency buyers sit in?

### Takeaway
- **India's tech industry:** $315B revenue in FY26, of which IT services is $149B. Exports were $246B.
- **Global custom software development:** about $45–54B (2025–26). Estimates vary widely depending on how the market is defined.

### Cited Findings
- **Nasscom SR 2026 (24 Feb 2026):**
  - FY26E revenue **$315B**, up 6.1% from a revised $297B in FY25.
  - Segments: **IT services $149B** (from $143B), ER&D $63B, BPM $59B, products $23B, hardware $21B.
  - Exports **$246B** (+5.6%).
  - AI revenue $10–12B.
  - Sources: [YourStory](https://yourstory.com/enterprise-story/2026/02/india-tech-industry-revenue-to-touch-315-billion-in-fy26-nasscom); [Business Standard](https://www.business-standard.com/industry/news/it-services-to-cross-300-bn-milestone-in-revenue-for-fy26-126022400801_1.html); [DQ India](https://www.dqindia.com/news/nasscom-outlook-indias-tech-industry-to-grow-61-to-315-bn-in-fy26-11151228) [snippet]
- **RBI balance of payments:** India's software services exports were $203.7B in FY2025-26 (+12.8%). RBI uses a different definition from Nasscom — [PolicyCircle](https://www.policycircle.org/economy/software-exports-boom-it-industry/) [snippet]
- **Global custom software development market:**
  - Grand View Research: $45.4B (2025), $53.5B (2026E), $178.9B by 2033 (18.8% CAGR) — [GVR](https://www.grandviewresearch.com/industry-analysis/custom-software-development-market-report)
  - Mordor Intelligence: $43.2B (2025), $50.9B (2026) — [Mordor](https://www.mordorintelligence.com/industry-reports/custom-software-development-market)
  - Global Market Insights: $44.2B (2025), with a separate page giving $260B on a broader definition — [GMI](https://gminsights.com/industry-analysis/custom-software-development-market)
  - All three are [snippet]
- **Software development outsourcing (from the earlier notes):** about $540–590B (2025) — [Mordor](https://www.mordorintelligence.com/industry-reports/software-development-outsourcing-market)

### Inferences
- These figures describe what agency clients spend on services. They are context, not DevMemory's TAM.
- Indian IT services alone is $149B. A tool that saves even 1% of rework and handover time is worth far more than its seat cost, but that 1% is an assumption.

### Gaps
- No FY26 export split by segment for IT services alone.
- No breakdown of the Indian market by firm size, which would show the size of the mid-tier agency segment.

---

### Bottom-up SAM arithmetic

**These are inferences.** Every input is sourced above, unless it is labelled **ASSUMPTION**.

**Price (stated separately): ASSUMPTION of $12 per seat per month, or $144 per seat per year.** This sits well below the $19–$125 seats of the AI coding tools themselves; the seat prices are in the earlier market_sizing.md. Results at other prices scale linearly: at $8/month multiply by 0.67, at $20/month by 1.67.

**A. Developer-led SAM: small and mid-size organisations worldwide**

| Step | Value | Source / label |
|---|---|---|
| Professional developers | 36.5M | SlashData (early 2025) |
| × share in organisations of 20–499 employees | 39.3% → 14.34M | SO 2025 |
| × use AI agents | 59% → 8.46M | SO pulse, Apr 2026 |
| × use two or more tools, so need cross-tool memory | **ASSUMPTION 50%** → **4.23M seats** | low end of the Pragmatic Engineer 85% |
| ≈ teams at about 10 seats each | **ASSUMPTION** → ~423K teams | |
| × $144/yr | **≈ $609M/yr SAM** | |

Sensitivity on agent adoption, other inputs unchanged:

| Agent adoption | Seats | SAM |
|---|---|---|
| 31% | 2.22M | ≈ $320M |
| 90% | 6.45M | ≈ $929M |

**B. Agency beachhead SAM: EU only, the only official firm-size data**

| Step | Value | Source / label |
|---|---|---|
| J62 firms with 10–249 people (2024) | 44,159 firms; 1,596,993 people | Eurostat |
| × share of staff who are engineers | **ASSUMPTION 65%** → 1.04M | |
| × use AI agents | 59% → 612K seats | SO pulse 2026 |
| × $144/yr | **≈ $88M/yr** | |
| Range at 31%–90% adoption | ≈ $46M–$135M | |

- Average about 14 seats per firm (612K ÷ 44,159).

**Rough global extension of B. Low confidence, not sourced as a total.**
- The US has about 68K 541511 establishments (unverified) and India has 5.95M tech employees. If the US and India together are about 1.5–2× the EU agency pool (**ASSUMPTION**), the global agency SAM is roughly **$200–260M/yr**.
- Treat this as directional only.

**SOM check (ASSUMPTION):**
- Winning 0.5% of the EU agency SAM gives about 3,060 seats, about 220 firms, and **≈ $0.44M ARR**.
- Winning 1% of developer-led SAM A gives about 42K seats and **≈ $6.1M ARR**.

### Remaining gaps for the SAM
- **Stack Overflow 2026 annual survey:** results are due in late Dec 2026. Swap in its agent-use percentage when published.
- **US CBP 541511 by size class:** needs a Census API key, or the data.census.gov table CB2300CBP.
- **India firm counts:** MCA registrations under NIC 62.
- **Teams using two or more agents:** no team-level measure exists. The 50% multi-tool factor is the largest single assumption.
