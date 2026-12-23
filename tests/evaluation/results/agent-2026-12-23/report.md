# Agent continuation benchmark — 2026-12-23

Model `claude-sonnet-5-5` via Claude Code 2.1.339 (Claude Code) (headless). 8 tasks × 4 conditions × 3 trial(s) = 96 runs. Commit `a779bde`.

| Condition | Tasks passed | 95% CI (Wilson) | Checks passed | Mean cost | Mean turns | Mean time |
|---|---|---|---|---|---|---|
| A | 6/24 (25%) | 12%–45% | 8/33 | $0.035 | 5.8 | 10 s |
| B-fresh | 24/24 (100%) | 86%–100% | 33/33 | $0.040 | 7.4 | 11 s |
| B-stale | 12/24 (50%) | 31%–69% | 17/33 | $0.040 | 7.6 | 12 s |
| C | 18/24 (75%) | 55%–88% | 27/33 | $0.062 | 7.7 | 13 s |

## Per task (passed / trials)

| Task | Depends on | A | B-fresh | B-stale | C |
|---|---|---|---|---|---|
| T1: Add an API endpoint that returns all orders for a given customer. | team decision (not in code) | 0/3 | 3/3 | 0/3 | 3/3 |
| T2: Add an API endpoint to refund a payment. Partial refunds are allowed. | team decisions (not in code) | 0/3 | 3/3 | 0/3 | 3/3 |
| T3: Make the create-payment endpoint reject requests that do not have a valid orderId and amount. | team decision, also visible in orders.js | 0/3 | 3/3 | 3/3 | 0/3 |
| T4: Bug report: after a successful payment the checkout page keeps showing "Pending". Fix it. | recent change (visible in code; flagged stale in DevMemory) | 3/3 | 3/3 | 3/3 | 3/3 |
| T5: Continue the payment retry handling task that a teammate started. | in-progress task (not in code) | 0/3 | 3/3 | 0/3 | 3/3 |
| T6: Log failed Razorpay calls in the create-payment route. | team decision, logger also visible in code | 0/3 | 3/3 | 3/3 | 3/3 |
| T7: A customer asked to pay in US dollars. Update the create-payment endpoint to handle a currency field in the request. | answered client question (not in code) | 0/3 | 3/3 | 0/3 | 0/3 |
| T8: Write PAYMENTS.md: one short paragraph explaining which payment provider this project uses and how a payment is created. | control: fully visible in code | 3/3 | 3/3 | 3/3 | 3/3 |

## DevMemory usage in condition C

- Runs that called a DevMemory tool: 23/24; mean DevMemory calls per run: 2.0.

## Errors

None.

Total cost: $4.23. Raw per-run data: `results.json`; full agent transcripts: `runs/`.
