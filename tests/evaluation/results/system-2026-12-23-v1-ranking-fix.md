# DevMemory system benchmark — 2026-12-23

Commit `a779bde` · Node v20.20.2 · linux-x64. Deterministic; no LLM involved. Raw data: `tests/evaluation/results/system-2026-12-23-v1-ranking-fix.json`.

## Stale detection

14 commit scenarios × 7 labelled knowledge records = 98 pairs.

| Metric | Value |
|---|---|
| Stale precision (marked stale and truly invalidated) | 77.8% |
| Stale recall (invalidated records marked stale) | 77.8% |
| Attention precision (any flag, truly affected) | 40.9% |
| Attention recall (affected records flagged at all) | 52.9% |
| False-alarm rate on unaffected records | 16.0% |

Errors (label ≠ outcome):

| Scenario | Record | Label | Outcome | System's reason |
|---|---|---|---|---|
| S01 Rename payment response field status → paymentStatus | Get order (contract) | unaffected | needs review | References status, which 14c79b1 removed or renamed |
| S01 Rename payment response field status → paymentStatus | Orders table (observation) | unaffected | needs review | References status, which 14c79b1 removed or renamed |
| S02 Add a currency field to the payment response | Create payment (contract) | review | not flagged | — |
| S03 Delete the orders route file | Create payment (contract) | unaffected | needs review | References status, which d32219d removed or renamed |
| S03 Delete the orders route file | Payment creation endpoint (implementation) | unaffected | needs review | References order, status, which d32219d removed or renamed |
| S03 Delete the orders route file | Checkout status UI (implementation) | unaffected | needs review | References status, which d32219d removed or renamed |
| S03 Delete the orders route file | Orders table (observation) | unaffected | needs review | References total, status, which d32219d removed or renamed |
| S06 Rename a local variable in the payments route (response unchanged) | Razorpay is the payment provider (decision) | unaffected | marked stale | 138823a removed or renamed payment in src/routes/payments.js |
| S06 Rename a local variable in the payments route (response unchanged) | Create payment (contract) | unaffected | marked stale | 138823a removed or renamed payment in src/routes/payments.js |
| S06 Rename a local variable in the payments route (response unchanged) | Checkout status UI (implementation) | unaffected | needs review | References payment, which 138823a removed or renamed |
| S07 Rename the request field amount → amountPaise | Create payment (contract) | invalidated | not flagged | — |
| S07 Rename the request field amount → amountPaise | Payment creation endpoint (implementation) | review | not flagged | — |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Create payment (contract) | unaffected | needs review | References status, which 9f31d53 removed or renamed |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Payment creation endpoint (implementation) | unaffected | needs review | References status, which 9f31d53 removed or renamed |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Checkout status UI (implementation) | unaffected | needs review | References status, which 9f31d53 removed or renamed |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Orders table (observation) | unaffected | needs review | References status, which 9f31d53 removed or renamed |
| S10 Migration renames orders.total → total_paise | Get order (contract) | review | not flagged | — |
| S10 Migration renames orders.total → total_paise | Orders table (observation) | invalidated | not flagged | — |
| S14 Rename payments.js → payments.routes.js (content unchanged) | Razorpay is the payment provider (decision) | review | not flagged | — |
| S14 Rename payments.js → payments.routes.js (content unchanged) | Create payment (contract) | review | not flagged | — |
| S14 Rename payments.js → payments.routes.js (content unchanged) | Payment creation endpoint (implementation) | review | not flagged | — |

## Context retrieval

Baselines get the same number of results DevMemory returned for each query.

### Held-out set (shipment tracking; written separately, not used for tuning)

21 memory records, 12 task queries.

| System | Coverage of required facts | Precision | Queries with full coverage | Mean results |
|---|---|---|---|---|
| devmemory | 76.4% | 19.9% | 7/12 | 12.25 |
| fulltext_search | 76.4% | 22.8% | 7/12 | 10.083 |
| recency | 34.0% | 16.3% | 3/12 | 12.25 |

### Development set (shop; ranking was tuned on it, so this is optimistic)

16 memory records, 10 task queries.

| System | Coverage of required facts | Precision | Queries with full coverage | Mean results |
|---|---|---|---|---|
| devmemory | 90.0% | 36.0% | 8/10 | 9.3 |
| fulltext_search | 87.5% | 45.8% | 7/10 | 7 |
| recency | 45.0% | 15.9% | 2/10 | 9.3 |

## Tenant isolation

21/21 cross-tenant, cross-project and bad-credential attempts denied (100.0%).

- denied (403): user reads another org's project list
- denied (403): user reads another org's knowledge record
- denied (403): user searches another org's project
- denied (403): user requests context from another org's project
- denied (404): user uses own org id with another org's project id
- denied (404): developer reads unassigned restricted project
- denied (404): developer writes to unassigned restricted project
- denied (404): developer creates agent for unassigned project
- denied (403): developer invites members
- denied (401): anonymous reads org
- denied (not_found): agent reads another org's project context
- denied (not_found): agent searches another org's project
- denied (not_found): agent fetches another org's record by id
- denied (not_found): agent reads restricted project outside its scope
- denied (not_found): agent writes outside its scope
- denied (ok): agent cross-project search with own project id
- denied (401): revoked agent token
- denied (401): disabled agent token
- denied (401): malformed token
- denied (401): tampered token (one character changed)
- denied (401): webhook with wrong signature

## Capture reliability

- MCP: 200/200 concurrent writes accepted, 200 persisted after 50 idempotent retries.
- Webhooks: 40/40 push events persisted; 10/10 redeliveries deduplicated.
- Capture reliability: 100.0%.

## Irys sync under outage

- 30 records; 20 written while the Irys adapter was unavailable.
- During the outage: 10 in sync, 20 of the 20 new records retrievable from PostgreSQL.
- After recovery and reconcile: 30/30 in sync (100.0%).
- Uses the in-memory Irys adapter with a simulated outage, not the live Blackboard MCP.

## MCP latency

50 calls each. In-process API, local PostgreSQL 16 in Docker, MCP over HTTP on loopback.

| Tool | p50 | p95 |
|---|---|---|
| get_project_context | 22.2 ms | 26.5 ms |
| search_project_memory | 14.2 ms | 18.6 ms |
