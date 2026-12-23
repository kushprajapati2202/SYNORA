/**
 * Labelled stale-detection scenarios shared by the system benchmark (deterministic
 * detector) and the semantic benchmark (LLM detectors), so both judge the same
 * diffs against the same records. Labels were written before the first run.
 */
export const PAYMENTS = (body = "{ id: payment.id, status: payment.status, amount: payment.amount }", path = "/api/v1/payments", reqAmount = "req.body.amount", v = "payment", comment = "Creates a Razorpay order for the given amount.") =>
  `const router = require('express').Router();\n// ${comment}\nrouter.post('${path}', async (req, res) => {\n  const ${v} = await razorpay.orders.create({ amount: ${reqAmount}, orderId: req.body.orderId });\n  res.status(201).json(${body.replaceAll("payment.", `${v}.`)});\n});\nmodule.exports = router;\n`;
export const ORDERS = (statusKey = "status") => `const router = require('express').Router();\nrouter.get('/api/v1/orders/:id', async (req, res) => {\n  const order = await db.orders.find(req.params.id);\n  res.json({ id: order.id, total: order.total, items: order.items, ${statusKey}: order.status });\n});\nmodule.exports = router;\n`;

export const BASE_FILES: Record<string, string> = {
  "package.json": JSON.stringify({ name: "shop", dependencies: { express: "^4.19.0", razorpay: "^2.9.0", react: "^18.3.0" } }, null, 2),
  "README.md": "# Shop\n",
  "src/routes/payments.js": PAYMENTS(),
  "src/routes/orders.js": ORDERS(),
  "web/components/Checkout.jsx": "export function Checkout({ payment }) {\n  return <p>{payment.status === 'paid' ? 'Paid' : 'Pending'}</p>;\n}\n",
  "web/components/OrderSummary.jsx": "export function OrderSummary({ order }) {\n  return <div className=\"total\">{order.total}</div>;\n}\n",
  "db/migrations/001_orders.sql": "create table orders (id uuid primary key, total integer not null, status text not null);\n",
  "tests/payments.test.js": "test('creates payment', () => {});\n",
};

export type R = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7";
export const RECORD_NAMES: Record<R, string> = {
  R1: "Create payment (contract)",
  R2: "Payment creation endpoint (implementation)",
  R3: "Get order (contract)",
  R4: "Checkout status UI (implementation)",
  R5: "Razorpay is the payment provider (decision)",
  R6: "Orders table (observation)",
  R7: "Order summary component (implementation)",
};

export interface StaleScenario {
  id: string;
  description: string;
  change: { write?: Record<string, string>; remove?: string[]; move?: Array<[string, string]> };
  /** Records whose content the change makes untrue: should be marked stale. */
  invalidated: R[];
  /** Records a careful reviewer would want to look at, without being untrue. */
  review: R[];
}

export const STALE_SCENARIOS: StaleScenario[] = [
  { id: "S01", description: "Rename payment response field status → paymentStatus", change: { write: { "src/routes/payments.js": PAYMENTS("{ id: payment.id, paymentStatus: payment.status, amount: payment.amount }") } }, invalidated: ["R1", "R2"], review: ["R4"] },
  { id: "S02", description: "Add a currency field to the payment response", change: { write: { "src/routes/payments.js": PAYMENTS("{ id: payment.id, status: payment.status, amount: payment.amount, currency: 'INR' }") } }, invalidated: [], review: ["R1"] },
  { id: "S03", description: "Delete the orders route file", change: { remove: ["src/routes/orders.js"] }, invalidated: ["R3"], review: ["R7"] },
  { id: "S04", description: "Edit only a comment in the payments route", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, undefined, undefined, undefined, "Creates an order with Razorpay (amount in paise).") } }, invalidated: [], review: [] },
  { id: "S05", description: "Edit the README", change: { write: { "README.md": "# Shop\n\nRun `npm start`.\n" } }, invalidated: [], review: [] },
  { id: "S06", description: "Rename a local variable in the payments route (response unchanged)", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, undefined, undefined, "rzOrder") } }, invalidated: [], review: [] },
  { id: "S07", description: "Rename the request field amount → amountPaise", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, undefined, "req.body.amountPaise") } }, invalidated: ["R1"], review: ["R2"] },
  { id: "S08", description: "Rename status → orderStatus in the ORDERS response (same field name exists in payments)", change: { write: { "src/routes/orders.js": ORDERS("orderStatus") } }, invalidated: ["R3"], review: [] },
  { id: "S09", description: "Move the payment endpoint from /api/v1 to /api/v2", change: { write: { "src/routes/payments.js": PAYMENTS(undefined, "/api/v2/payments") } }, invalidated: ["R1", "R2"], review: [] },
  { id: "S10", description: "Migration renames orders.total → total_paise", change: { write: { "db/migrations/002_rename_total.sql": "alter table orders rename column total to total_paise;\n" } }, invalidated: ["R6"], review: ["R3"] },
  { id: "S11", description: "Change only a test file", change: { write: { "tests/payments.test.js": "test('creates payment', () => { expect(1).toBe(1); });\n" } }, invalidated: [], review: [] },
  { id: "S12", description: "Reformat the payments route (whitespace only)", change: { write: { "src/routes/payments.js": PAYMENTS().replaceAll("\n  ", "\n    ") } }, invalidated: [], review: [] },
  { id: "S13", description: "Delete the checkout component", change: { remove: ["web/components/Checkout.jsx"] }, invalidated: ["R4"], review: [] },
  { id: "S14", description: "Rename payments.js → payments.routes.js (content unchanged)", change: { move: [["src/routes/payments.js", "src/routes/payments.routes.js"]] }, invalidated: [], review: ["R1", "R2", "R5"] },
];

/** The seven records every stale scenario starts from (written once, before the change). */
export const STALE_RECORDS: Array<{ key: R; tool: string; args: Record<string, unknown>; related?: R[] }> = [
  { key: "R5", tool: "record_decision", args: { title: "Razorpay is the payment provider", decision: "Use the Razorpay Orders API for payments", rationale: "Client has a Razorpay account", module: "payments", file_paths: ["src/routes/payments.js"] } },
  { key: "R1", tool: "record_api_contract", args: { title: "Create payment", method: "POST", path: "/api/v1/payments", request_fields: ["orderId", "amount"], response_fields: ["id", "status", "amount"], status_codes: [201, 400], module: "payments", file_paths: ["src/routes/payments.js"] } },
  { key: "R2", tool: "record_implementation", args: { title: "Payment creation endpoint", summary: "POST /api/v1/payments creates a Razorpay order and returns { id, status, amount }", module: "payments", file_paths: ["src/routes/payments.js"] }, related: ["R1"] },
  { key: "R3", tool: "record_api_contract", args: { title: "Get order", method: "GET", path: "/api/v1/orders/:id", response_fields: ["id", "total", "items", "status"], status_codes: [200, 404], module: "orders", file_paths: ["src/routes/orders.js"] } },
  { key: "R4", tool: "record_implementation", args: { title: "Checkout status UI", summary: "Checkout.jsx reads payment.status to show Paid or Pending", module: "checkout", file_paths: ["web/components/Checkout.jsx"] }, related: ["R1"] },
  { key: "R6", tool: "record_observation", args: { title: "Orders table", observation: "The orders table has columns id, total (integer paise) and status", module: "orders", file_paths: ["db/migrations/"] } },
  { key: "R7", tool: "record_implementation", args: { title: "Order summary component", summary: "OrderSummary.jsx renders order.total", module: "orders", file_paths: ["web/components/OrderSummary.jsx"] } },
];
