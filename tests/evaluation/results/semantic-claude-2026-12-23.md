# Semantic stale detection: claude-sonnet (2026-12-23)

14 scenarios × 7 records, 3 trial(s). Full files sent: no (diff only). Errors: 0. Missing verdicts: 0. Cost: $0.3208. Mean latency per scenario: 5049 ms. Mean prompt: 3803 chars. Commit 1229263.

| Detector | Stale precision | Stale recall | Attention precision | Attention recall | False alarms |
|---|---|---|---|---|---|
| regex (deterministic) | 77.8% | 77.8% | 40.9% | 52.9% | 16.0% |
| llm (claude-sonnet) | 81.8% | 100.0% | 78.5% | 100.0% | 5.8% |
| hybrid (regex candidates, claude-sonnet decides) | 100.0% | 77.8% | 100.0% | 52.9% | 0.0% |

Stale = record marked untrue. Attention = marked stale or sent for review. False alarms = unaffected records that were flagged.

## Where the reviewer disagreed with the labels (17)

| Scenario | Record | Label | Regex | Reviewer | Reason |
|---|---|---|---|---|---|
| S02 t0 | Create payment (contract) | review | — | invalidated | The response now includes a 'currency' field, so the recorded response_fields [id, status, amount] no longer match the actual response. |
| S02 t1 | Create payment (contract) | review | — | invalidated | The response now includes a 'currency' field, so the recorded response_fields [id, status, amount] no longer match the actual response. |
| S02 t2 | Create payment (contract) | review | — | invalidated | The 201 response now includes a 'currency' field, so the recorded response_fields [id, status, amount] are no longer complete. |
| S02 t0 | Payment creation endpoint (implementation) | unaffected | — | invalidated | The summary says the endpoint returns { id, status, amount }, but it now also returns currency: 'INR'. |
| S02 t1 | Payment creation endpoint (implementation) | unaffected | — | invalidated | The summary says the endpoint returns { id, status, amount }, but it now also returns currency: 'INR'. |
| S02 t2 | Payment creation endpoint (implementation) | unaffected | — | invalidated | The record says the endpoint returns { id, status, amount }, but it now also returns currency: 'INR'. |
| S02 t0 | Checkout status UI (implementation) | unaffected | — | review | Checkout.jsx reads payment.status from this endpoint's response; the status field is unchanged but a new currency field was added to that response. |
| S02 t1 | Checkout status UI (implementation) | unaffected | — | review | Checkout.jsx consumes payment.status from this response; status is unchanged but a new field was added to the payload it reads. |
| S02 t2 | Checkout status UI (implementation) | unaffected | — | review | Checkout.jsx reads payment.status, which is unchanged, but it consumes the payments response that gained a currency field. |
| S08 t0 | Order summary component (implementation) | unaffected | — | review | OrderSummary.jsx likely consumes the orders endpoint, which changed its response shape, though it only renders order.total which is unchanged. |
| S08 t1 | Order summary component (implementation) | unaffected | — | review | OrderSummary.jsx renders order.total, which is still returned, but it consumes the orders endpoint whose response shape changed, so the frontend should be checked. |
| S09 t0 | Checkout status UI (implementation) | unaffected | — | review | Checkout.jsx likely calls the payments endpoint, which moved from v1 to v2, though the response shape (status) is unchanged. |
| S09 t1 | Checkout status UI (implementation) | unaffected | — | review | Checkout.jsx consumes payment status and likely calls the payments endpoint, so it may still call the old v1 path although response fields are unchanged. |
| S09 t2 | Checkout status UI (implementation) | unaffected | — | review | Checkout.jsx reads payment.status and may call the payments endpoint at the old /api/v1 path, which has now moved to /api/v2; the response shape is unchanged. |
| S10 t0 | Order summary component (implementation) | unaffected | — | review | OrderSummary.jsx renders order.total, which will be undefined or wrong if the API now exposes the renamed total_paise column instead. |
| S10 t1 | Order summary component (implementation) | unaffected | — | review | OrderSummary.jsx renders order.total, which depends on the orders.total value that the migration renamed to total_paise, so it may now receive undefined unless the API maps it. |
| S10 t2 | Order summary component (implementation) | unaffected | — | review | OrderSummary.jsx renders order.total, which depends on the orders column now renamed to total_paise; it is only still correct if the API maps the field back to total. |
