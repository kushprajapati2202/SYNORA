# Semantic stale detection, heldout set: gemini-3.5-flash (2026-12-29)

20 scenarios × 10 records, 3 trial(s). Full files sent: no (diff only). Errors: 0. Missing verdicts: 0. Cost: not reported. Mean latency per scenario: 7638 ms. Mean prompt: 6272 chars. Commit 17bd937.

| Detector | Stale precision | Stale recall | Attention precision | Attention recall | False alarms |
|---|---|---|---|---|---|
| regex (deterministic) | 100.0% | 75.0% | 82.8% | 70.6% | 3.0% |
| llm (gemini-3.5-flash) | 75.9% | 100.0% | 76.7% | 100.0% | 6.2% |
| hybrid (regex candidates, gemini-3.5-flash decides) | 94.1% | 80.0% | 96.0% | 70.6% | 0.6% |
| **advisory** (product default: regex + model may add reviews) | 100.0% | 75.0% | 70.3% | 100.0% | 8.6% |
| **assertive** (opt-in: advisory + confident model verdict marks stale) | 77.1% | 90.0% | 70.3% | 100.0% | 8.6% |

Stale = record marked untrue. Attention = marked stale or sent for review. False alarms = unaffected records that were flagged.

## Where the reviewer disagreed with the labels (45)

| Scenario | Record | Label | Regex | Reviewer | Reason |
|---|---|---|---|---|---|
| HS02 t0 | Shared API types module (implementation) | unaffected | — | review | The change renames dueDate to dueOn in the endpoint, so the shared Invoice type in src/types/api.ts should be checked for updates. |
| HS02 t1 | Shared API types module (implementation) | unaffected | — | review | The shared API types in 'src/types/api.ts' may need to be updated if the Invoice type definition contains 'dueDate' instead of 'dueOn'. |
| HS02 t2 | Shared API types module (implementation) | unaffected | — | review | Review whether the shared API types in 'src/types/api.ts' need to be updated to replace 'dueDate' with 'dueOn'. |
| HS05 t0 | Shared API types module (implementation) | unaffected | — | review | The Project type defined in src/types/api.ts may need to be updated to include the new 'createdAt' field returned by the API. |
| HS05 t1 | Shared API types module (implementation) | unaffected | — | review | The change adds 'createdAt' to the project response, so the Project type definition in shared API types may need an update to include the new field. |
| HS05 t2 | Shared API types module (implementation) | unaffected | — | review | The project response now includes 'createdAt', which may require an update to the shared Project type in src/types/api.ts. |
| HS06 t0 | Money is integer cents (convention) | unaffected | review | review | The convention of ending fields in 'Cents' is still followed, but the example 'amountCents' has been renamed to 'totalCents'. |
| HS06 t1 | Money is integer cents (convention) | unaffected | review | review | The general integer cents rule still applies, but the specific API field example 'amountCents' was renamed to 'totalCents'. |
| HS06 t2 | Money is integer cents (convention) | unaffected | review | review | The record cites 'amountCents' as an example API field, which has been renamed to 'totalCents' in src/types/api.ts. |
| HS06 t0 | Create invoice (contract) | review | — | invalidated | The 'amountCents' response field in the create invoice API contract was renamed to 'totalCents'. |
| HS06 t1 | Create invoice (contract) | review | — | invalidated | The Invoice interface in src/types/api.ts renamed amountCents to totalCents, meaning the response fields in the API contract no longer include amountCents. |
| HS06 t2 | Create invoice (contract) | review | — | invalidated | The response fields list 'amountCents' which was renamed to 'totalCents' in the Invoice API type. |
| HS06 t0 | Invoice creation handler (implementation) | unaffected | — | invalidated | The handler's returned invoice structure has changed because 'amountCents' was renamed to 'totalCents'. |
| HS06 t1 | Invoice creation handler (implementation) | unaffected | — | invalidated | The response returned by the invoice handler will contain totalCents instead of amountCents. |
| HS06 t2 | Invoice creation handler (implementation) | unaffected | — | invalidated | The handler's returned Invoice object now contains 'totalCents' instead of 'amountCents'. |
| HS06 t0 | Invoice row component (implementation) | review | — | invalidated | The component expects 'invoice.amountCents', but this property has been renamed to 'totalCents'. |
| HS06 t1 | Invoice row component (implementation) | review | — | invalidated | The component is described as rendering invoice.amountCents, which is renamed to totalCents. |
| HS06 t2 | Invoice row component (implementation) | review | — | invalidated | The component expects 'invoice.amountCents' which has been renamed to 'invoice.totalCents'. |
| HS06 t0 | Invoices table schema (observation) | unaffected | — | review | The 'amount_cents' database column may now mismatch the newly renamed 'totalCents' TypeScript type field. |
| HS07 t0 | Money is integer cents (convention) | review | review | invalidated | The migration renames the amount_cents column to amount_minor, violating the convention that money columns must end in _cents. |
| HS07 t1 | Money is integer cents (convention) | review | review | invalidated | The naming convention requiring database columns to end in _cents is violated by renaming amount_cents to amount_minor. |
| HS07 t2 | Money is integer cents (convention) | review | review | invalidated | The migration renames amount_cents to amount_minor, violating the convention that database columns must end in _cents. |
| HS07 t0 | Create invoice (contract) | unaffected | — | review | The reviewer should check if the API request and response fields for invoices should be updated to align with the new database naming. |
| HS07 t2 | Create invoice (contract) | unaffected | — | review | Review whether the invoice creation API contract should be updated to use amountMinor instead of amountCents. |
| HS07 t2 | Invoice row component (implementation) | unaffected | — | review | Review if the invoice row component should render a renamed field and format it differently. |
| HS07 t0 | Shared API types module (implementation) | unaffected | — | review | The reviewer should check if the Invoice type definition needs to be updated to match the database column name change. |
| HS07 t2 | Shared API types module (implementation) | unaffected | — | review | Review whether the Invoice API type definition should be updated from amountCents to amountMinor. |
| HS08 t1 | Create invoice (contract) | review | — | invalidated | The database migration drops the due_date column, invalidating the API contract which expects and returns dueDate. |
| HS08 t2 | Create invoice (contract) | review | — | invalidated | The due_date column has been dropped from the database, meaning the API contract can no longer support the dueDate request or response fields. |
| HS08 t1 | Invoice creation handler (implementation) | review | — | invalidated | The database migration drops the due_date column, meaning the invoice creation handler can no longer return dueDate. |
| HS08 t2 | Invoice creation handler (implementation) | review | — | invalidated | The database migration drops the due_date column, so the invoice creation handler can no longer return dueDate. |
| HS08 t0 | Shared API types module (implementation) | unaffected | — | review | The `Invoice` API type contains `dueDate` which may now be obsolete since the database column was dropped. |
| HS08 t1 | Shared API types module (implementation) | unaffected | — | invalidated | The database migration drops the due_date column, which invalidates the dueDate field defined in the Invoice API type. |
| HS08 t2 | Shared API types module (implementation) | unaffected | — | invalidated | The Invoice type in the shared API types contains dueDate, which is no longer supported after dropping the due_date database column. |
| HS09 t0 | Create invoice (contract) | unaffected | — | review | The API contract for creating an invoice may need to be updated to include the new currency field in the request or response. |
| HS09 t2 | Create invoice (contract) | unaffected | — | review | A reviewer should check if the API contract for creating invoices should be updated to accept or return the new currency field. |
| HS09 t0 | Invoice creation handler (implementation) | unaffected | — | review | The invoice creation handler may need to be reviewed to ensure it handles the new currency column during insertion and when returning the invoice. |
| HS09 t0 | Invoice row component (implementation) | unaffected | — | review | The InvoiceRow component may need to be reviewed to format the invoice amount using the new currency field instead of assuming a default. |
| HS09 t2 | Invoice row component (implementation) | unaffected | — | review | A reviewer should check if InvoiceRow.tsx or formatCents needs to be updated to support formatting currencies other than USD. |
| HS09 t2 | Invoices table schema (observation) | review | — | invalidated | The invoices table schema has been changed to include a new currency column, making this schema observation incomplete. |
| HS09 t0 | Shared API types module (implementation) | unaffected | — | review | The shared Invoice type in src/types/api.ts may need to be updated to include the new currency field. |
| HS09 t2 | Shared API types module (implementation) | unaffected | — | review | A reviewer should check if the shared Invoice type definition in src/types/api.ts needs to be updated to include the new currency field. |
| HS12 t0 | Invoice creation handler (implementation) | unaffected | — | review | The invoice creation handler now returns 400 instead of 422 on validation failure; associated tests in tests/invoices.test.ts may need to be updated. |
| HS12 t1 | Invoice creation handler (implementation) | unaffected | — | review | The change alters the error status code of the invoice creation handler, which may require updating the associated test suite in tests/invoices.test.ts. |
| HS12 t2 | Invoice creation handler (implementation) | unaffected | — | review | The validation error status code was changed from 422 to 400, which may require updating the associated test suite. |
