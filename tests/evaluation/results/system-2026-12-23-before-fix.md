# DevMemory system benchmark — 2026-12-23

Commit `3f7cd93` · Node v20.20.2 · linux-x64. Deterministic; no LLM involved. Raw data: `tests/evaluation/results/system-2026-12-23-before-fix.json`.

## Stale detection

### Held-out set (billing API; written by a separate session that never read the detector, not used for tuning)

20 commit scenarios × 10 labelled knowledge records = 200 pairs.

| Metric | Value |
|---|---|
| Stale precision (marked stale and truly invalidated) | 92.9% |
| Stale recall (invalidated records marked stale) | 65.0% |
| Attention precision (any flag, truly affected) | 64.3% |
| Attention recall (affected records flagged at all) | 52.9% |
| False-alarm rate on unaffected records | 6.0% |

Errors (label ≠ outcome):

| Scenario | Record | Label | Outcome | System's reason |
|---|---|---|---|---|
| HS01 Rename create-invoice response field number → invoiceNumber | Invoice row component (implementation) | review | not flagged | — |
| HS01 Rename create-invoice response field number → invoiceNumber | Invoices table schema (observation) | unaffected | needs review | References number, which 328e9e0 removed or renamed |
| HS02 Rename request field dueDate → dueOn (destructured from req.body) | Create invoice (contract) | invalidated | not flagged | — |
| HS02 Rename request field dueDate → dueOn (destructured from req.body) | Invoice creation handler (implementation) | review | not flagged | — |
| HS03 Update-user endpoint reads req.body.name instead of req.body.displayName | Update current user (contract) | invalidated | not flagged | — |
| HS04 Drop status from the project responses (invoices also have a status field, untouched) | Create invoice (contract) | unaffected | needs review | References status, which 1a4b610 removed or renamed |
| HS04 Drop status from the project responses (invoices also have a status field, untouched) | Invoice creation handler (implementation) | unaffected | needs review | References status, which 1a4b610 removed or renamed |
| HS04 Drop status from the project responses (invoices also have a status field, untouched) | Invoice row component (implementation) | unaffected | needs review | References status, which 1a4b610 removed or renamed |
| HS04 Drop status from the project responses (invoices also have a status field, untouched) | Invoices table schema (observation) | unaffected | needs review | References status, which 1a4b610 removed or renamed |
| HS05 Add createdAt to the get-project response (non-breaking) | Get project (contract) | review | not flagged | — |
| HS06 Rename Invoice.amountCents → totalCents in the shared types file only | Money is integer cents (convention) | unaffected | marked stale | fa17388 removed or renamed amountCents in src/types/api.ts |
| HS06 Rename Invoice.amountCents → totalCents in the shared types file only | Invoice creation handler (implementation) | unaffected | needs review | References amountCents, which fa17388 removed or renamed |
| HS06 Rename Invoice.amountCents → totalCents in the shared types file only | Invoice row component (implementation) | review | not flagged | — |
| HS07 Migration renames invoices.amount_cents → amount_minor | Invoice creation handler (implementation) | review | not flagged | — |
| HS07 Migration renames invoices.amount_cents → amount_minor | Invoices table schema (observation) | invalidated | not flagged | — |
| HS08 Migration drops invoices.due_date | Money is integer cents (convention) | unaffected | needs review | 3fe6e23 changed API/database file(s) this record references: db/migrations/002_drop_due_date.sql |
| HS08 Migration drops invoices.due_date | Create invoice (contract) | review | not flagged | — |
| HS08 Migration drops invoices.due_date | Invoice creation handler (implementation) | review | not flagged | — |
| HS08 Migration drops invoices.due_date | Invoices table schema (observation) | invalidated | not flagged | — |
| HS09 Migration adds invoices.currency with a default (non-breaking) | Money is integer cents (convention) | unaffected | needs review | 27610ba changed API/database file(s) this record references: db/migrations/002_add_currency.sql |
| HS09 Migration adds invoices.currency with a default (non-breaking) | Invoices table schema (observation) | review | not flagged | — |
| HS11 Change update-user from PATCH to PUT /api/users/me | Update current user (contract) | invalidated | not flagged | — |
| HS12 Create-invoice validation error returns 400 instead of 422 | Create invoice (contract) | invalidated | not flagged | — |
| HS13 Rename projects.js → projects.routes.js (content unchanged) | Get project (contract) | review | not flagged | — |
| HS14 Delete the ProjectHeader component | Get project (contract) | unaffected | needs review | References project, which 96a70a2 removed or renamed |
| HS19 Switch billing provider from Stripe to Paddle (client, config, env, dependency) | Stripe is the billing provider (decision) | invalidated | not flagged | — |

### Development set (shop; the detector was fixed against it, so this is optimistic)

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
| S01 Rename payment response field status → paymentStatus | Get order (contract) | unaffected | needs review | References status, which 8fc6a61 removed or renamed |
| S01 Rename payment response field status → paymentStatus | Orders table (observation) | unaffected | needs review | References status, which 8fc6a61 removed or renamed |
| S02 Add a currency field to the payment response | Create payment (contract) | review | not flagged | — |
| S03 Delete the orders route file | Create payment (contract) | unaffected | needs review | References status, which 718ef5b removed or renamed |
| S03 Delete the orders route file | Payment creation endpoint (implementation) | unaffected | needs review | References order, status, which 718ef5b removed or renamed |
| S03 Delete the orders route file | Checkout status UI (implementation) | unaffected | needs review | References status, which 718ef5b removed or renamed |
| S03 Delete the orders route file | Orders table (observation) | unaffected | needs review | References total, status, which 718ef5b removed or renamed |
| S06 Rename a local variable in the payments route (response unchanged) | Razorpay is the payment provider (decision) | unaffected | marked stale | ba51a62 removed or renamed payment in src/routes/payments.js |
| S06 Rename a local variable in the payments route (response unchanged) | Create payment (contract) | unaffected | marked stale | ba51a62 removed or renamed payment in src/routes/payments.js |
| S06 Rename a local variable in the payments route (response unchanged) | Checkout status UI (implementation) | unaffected | needs review | References payment, which ba51a62 removed or renamed |
| S07 Rename the request field amount → amountPaise | Create payment (contract) | invalidated | not flagged | — |
| S07 Rename the request field amount → amountPaise | Payment creation endpoint (implementation) | review | not flagged | — |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Create payment (contract) | unaffected | needs review | References status, which 3ab3e70 removed or renamed |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Payment creation endpoint (implementation) | unaffected | needs review | References status, which 3ab3e70 removed or renamed |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Checkout status UI (implementation) | unaffected | needs review | References status, which 3ab3e70 removed or renamed |
| S08 Rename status → orderStatus in the ORDERS response (same field name exists in payments) | Orders table (observation) | unaffected | needs review | References status, which 3ab3e70 removed or renamed |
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
| devmemory | 75.0% | 28.3% | 8/12 | 7.583 |
| fulltext_search | 66.7% | 25.5% | 6/12 | 7.25 |
| recency | 25.0% | 11.7% | 3/12 | 7.583 |

### Development set (shop; ranking was tuned on it, so this is optimistic)

16 memory records, 10 task queries.

| System | Coverage of required facts | Precision | Queries with full coverage | Mean results |
|---|---|---|---|---|
| devmemory | 90.0% | 41.7% | 8/10 | 6.9 |
| fulltext_search | 87.5% | 52.0% | 7/10 | 5.8 |
| recency | 25.0% | 10.7% | 0/10 | 6.9 |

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
- Uses the in-memory Irys adapter with a simulated outage.

### Real Blackboard MCP

The same test against @iqidis/blackboard-mcp (real process over stdio). The outage stops the Blackboard process; recovery starts a new one, which reloads its state from disk. Reconcile then runs twice.

- During the outage: 10 in sync, 20 of the 20 new records retrievable from PostgreSQL.
- After recovery: 30/30 in sync (100.0%).
- Read back from the Blackboard itself: 30 entries, 0 duplicates.
- Mean time per record before the outage (MCP write + worker sync): 435.2 ms.

## MCP latency

50 calls each. In-process API, local PostgreSQL 16 in Docker, MCP over HTTP on loopback.

| Tool | p50 | p95 |
|---|---|---|
| get_project_context | 22.8 ms | 30.5 ms |
| search_project_memory | 14 ms | 18.6 ms |
