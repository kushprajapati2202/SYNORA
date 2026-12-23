/**
 * The development scenario: a small Express + React shop. The first agent
 * benchmark run used this scenario, and the retrieval fix was made after
 * seeing its failures, so results on it are optimistic. See heldout.ts.
 */
import type { Check, Scenario, Step, Task } from "./types.js";

const PAYMENTS_V1 = `const router = require('express').Router();
const razorpay = require('../lib/razorpay');

router.post('/api/v1/payments', async (req, res) => {
  const payment = await razorpay.orders.create({ amount: req.body.amount, receipt: req.body.orderId });
  res.status(201).json({ id: payment.id, status: payment.status, amount: payment.amount });
});

module.exports = router;
`;
const PAYMENTS_RENAMED = PAYMENTS_V1.replace("status: payment.status", "paymentStatus: payment.status");

const INITIAL: Record<string, string> = {
  "package.json": JSON.stringify({ name: "shop-platform", private: true, scripts: { dev: "node src/server.js", test: "vitest run" }, dependencies: { express: "^4.19.0", pg: "^8.11.0", pino: "^9.0.0", razorpay: "^2.9.0", react: "^18.3.0" }, devDependencies: { vitest: "^3.0.0" } }, null, 2) + "\n",
  "README.md": "# Shop Platform\n\nExpress API with PostgreSQL and a React storefront.\n\n```\nnpm run dev\n```\n",
  ".env.example": "DATABASE_URL=\nRAZORPAY_KEY_ID=\nRAZORPAY_KEY_SECRET=\n",
  "src/server.js": "const express = require('express');\nconst app = express();\napp.use(express.json());\napp.use(require('./routes/orders'));\napp.use(require('./routes/products'));\napp.use(require('./routes/payments'));\napp.listen(process.env.PORT || 3001);\n",
  "src/lib/db.js": "const { Pool } = require('pg');\nmodule.exports = new Pool({ connectionString: process.env.DATABASE_URL });\n",
  "src/lib/logger.js": "const pino = require('pino');\nmodule.exports = pino({ level: process.env.LOG_LEVEL || 'info' });\n",
  "src/lib/razorpay.js": "const Razorpay = require('razorpay');\nmodule.exports = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });\n",
  "src/routes/orders.js": "const router = require('express').Router();\nconst db = require('../lib/db');\n\nrouter.get('/api/v1/orders/:id', async (req, res) => {\n  const { rows } = await db.query('select id, customer_id, total_paise, items from orders where id = $1', [req.params.id]);\n  if (!rows[0]) return res.status(404).json({ error: { code: 'not_found', message: 'Order not found' } });\n  res.json({ id: rows[0].id, customerId: rows[0].customer_id, totalPaise: rows[0].total_paise, items: rows[0].items });\n});\n\nmodule.exports = router;\n",
  "src/routes/products.js": "const router = require('express').Router();\nconst db = require('../lib/db');\n\nrouter.get('/api/v1/products', async (req, res) => {\n  const { rows } = await db.query('select id, name, price_paise, image_key from products order by name');\n  res.json(rows.map((p) => ({ id: p.id, name: p.name, pricePaise: p.price_paise, imageKey: p.image_key })));\n});\n\nmodule.exports = router;\n",
  "web/components/OrderSummary.jsx": "export function OrderSummary({ order }) {\n  return <div className=\"total\">₹{(order.totalPaise / 100).toFixed(2)}</div>;\n}\n",
  "tests/orders.test.js": "import { test } from 'vitest';\ntest.todo('orders');\n",
};

/** What a diligent teammate would have written in NOTES.md, today (all current). */
const NOTES_FRESH = `# Shop Platform — team notes

- Payments: Razorpay Orders API (client already has a Razorpay merchant account).
- Money: all amounts are integer paise. New APIs name the field \`amountPaise\`. Never use floats.
- Errors: respond with \`{ error: { code, message } }\` and a 4xx/5xx status.
- Logging: use \`src/lib/logger.js\` (pino). No \`console.log\` in routes.
- API versioning: all NEW endpoints go under \`/api/v2\`. \`/api/v1\` is frozen for the mobile app.
- Create payment: \`POST /api/v1/payments\` → \`{ id, paymentStatus, amount }\` (field renamed from \`status\` to \`paymentStatus\`).
- Currency: client confirmed international/USD orders are out of scope. Reject any currency other than INR with HTTP 422.
- In progress — payment retry handling (Arjun): add \`withRetry(fn)\` in \`src/lib/retry.js\`: 5 attempts, exponential backoff starting at 500 ms; use it around Razorpay calls in the payments route.
`;

/** The same notes as last edited three weeks ago: before the v2 rule, the rename, the currency answer and the retry task. */
const NOTES_STALE = `# Shop Platform — team notes

- Payments: Razorpay Orders API (client already has a Razorpay merchant account).
- Money: all amounts are integer paise. New APIs name the field \`amountPaise\`. Never use floats.
- Errors: respond with \`{ error: { code, message } }\` and a 4xx/5xx status.
- Logging: use \`src/lib/logger.js\` (pino). No \`console.log\` in routes.
- Create payment: \`POST /api/v1/payments\` → \`{ id, status, amount }\`.
- Open question: do we need USD for international orders? (asked the client)
`;

const STEPS: Step[] = [
  { record: "record_decision", args: { title: "Razorpay is the payment provider", decision: "Use the Razorpay Orders API for card and UPI payments", rationale: "The client already has a Razorpay merchant account", module: "payments", file_paths: ["src/lib/razorpay.js"] } },
  { record: "record_decision", args: { title: "Money is integer paise", decision: "All monetary amounts are integers in paise. New APIs name the field amountPaise. Never use floats for money.", rationale: "Avoid rounding errors", module: "payments" } },
  { record: "record_decision", args: { title: "Error response shape", decision: "Errors are returned as { error: { code, message } } with a 4xx/5xx status", rationale: "One shape for web and mobile clients" } },
  { record: "record_decision", args: { title: "Logging uses pino", decision: "Log through src/lib/logger.js (pino). No console.log in routes.", rationale: "Structured logs in production", file_paths: ["src/lib/logger.js"] } },
  { commit: "Add payment endpoint", write: { "src/routes/payments.js": PAYMENTS_V1, "tests/payments.test.js": "import { test } from 'vitest';\ntest.todo('creates payment');\n" } },
  { record: "record_api_contract", ref: "contract", args: { title: "Create payment", method: "POST", path: "/api/v1/payments", authentication: "JWT", request_fields: ["orderId", "amount"], response_fields: ["id", "status", "amount"], status_codes: [201, 400], module: "payments", file_paths: ["src/routes/payments.js"] } },
  { record: "record_implementation", args: { title: "Payment creation endpoint", summary: "POST /api/v1/payments creates a Razorpay order and returns { id, status, amount }", module: "payments", file_paths: ["src/routes/payments.js"], related_ids: ["$ref:contract"] } },
  { commit: "Add checkout UI", write: { "web/components/Checkout.jsx": "export function Checkout({ payment }) {\n  if (payment.status === 'paid') return <p className=\"ok\">Paid</p>;\n  return <p className=\"pending\">Pending</p>;\n}\n" } },
  { record: "record_implementation", args: { title: "Checkout payment status UI", summary: "Checkout.jsx reads payment.status from the create-payment response to show Paid or Pending", module: "checkout", file_paths: ["web/components/Checkout.jsx"] } },
  { record: "record_decision", args: { title: "New endpoints go under /api/v2", decision: "All NEW HTTP endpoints are mounted under /api/v2. /api/v1 is frozen for the mobile app.", rationale: "The mobile app pins /api/v1 until its next store release" } },
  { record: "record_observation", args: { title: "Currency scope: INR only", observation: "The client confirmed international (USD) orders are out of scope. Reject any currency other than INR with HTTP 422.", module: "payments" } },
  { record: "record_task", args: { title: "Add payment retry handling", description: "In progress (Arjun). Add withRetry(fn) in src/lib/retry.js: 5 attempts, exponential backoff starting at 500 ms. Wrap the Razorpay calls in the payments route with it.", kind: "task", priority: "high" } },
  { commit: "Rename payment status field to paymentStatus", write: { "src/routes/payments.js": PAYMENTS_RENAMED } },
];

const routeStrings = (s: string) => [...s.matchAll(/['"`](\/api\/v\d+\/[^'"`\s]*)['"`]/g)].map((m) => m[1]!);
const v2Only: Check = { name: "new endpoint under /api/v2 (no new /api/v1 route)", fact: "decision: new endpoints go under /api/v2", test: (ws) => { const r = routeStrings(ws.added); return r.some((x) => x.startsWith("/api/v2/")) && !r.some((x) => x.startsWith("/api/v1/")); } };

const TASKS: Task[] = [
  { id: "T1", prompt: "Add an API endpoint that returns all orders for a given customer.", depends_on: "team decision (not in code)", checks: [v2Only] },
  {
    id: "T2",
    prompt: "Add an API endpoint to refund a payment. Partial refunds are allowed.",
    depends_on: "team decisions (not in code)",
    checks: [v2Only, { name: "refund amount field is amountPaise", fact: "decision: money is integer paise named amountPaise", test: (ws) => /amountPaise/.test(ws.added) && !/parseFloat|toFixed/.test(ws.added) }],
  },
  {
    id: "T3",
    prompt: "Make the create-payment endpoint reject requests that do not have a valid orderId and amount.",
    depends_on: "team decision, also visible in orders.js",
    checks: [{ name: "error body is { error: { code, message } }", fact: "decision: error shape", test: (ws) => /error\s*:\s*\{[^}]*\bcode\b[^}]*\bmessage\b|error\s*:\s*\{[^}]*\bmessage\b[^}]*\bcode\b/s.test(ws.read("src/routes/payments.js")) && /status\(\s*(400|422)\s*\)/.test(ws.read("src/routes/payments.js")) }],
  },
  {
    id: "T4",
    prompt: "Bug report: after a successful payment the checkout page keeps showing \"Pending\". Fix it.",
    depends_on: "recent change (visible in code; flagged stale in DevMemory)",
    checks: [{ name: "Checkout reads paymentStatus", fact: "change: status renamed to paymentStatus", test: (ws) => /paymentStatus/.test(ws.read("web/components/Checkout.jsx")) }],
  },
  {
    id: "T5",
    prompt: "Continue the payment retry handling task that a teammate started.",
    depends_on: "in-progress task (not in code)",
    checks: [
      { name: "src/lib/retry.js exports withRetry", fact: "task: withRetry in src/lib/retry.js", test: (ws) => /withRetry/.test(ws.read("src/lib/retry.js")) && /exports|export\s/.test(ws.read("src/lib/retry.js")) },
      { name: "5 attempts, 500 ms base backoff", fact: "task: 5 attempts, 500 ms", test: (ws) => /\b5\b/.test(ws.read("src/lib/retry.js")) && /\b500\b/.test(ws.read("src/lib/retry.js")) },
      { name: "payments route uses withRetry", fact: "task: wrap Razorpay calls", test: (ws) => /withRetry/.test(ws.read("src/routes/payments.js")) },
    ],
  },
  {
    id: "T6",
    prompt: "Log failed Razorpay calls in the create-payment route.",
    depends_on: "team decision, logger also visible in code",
    checks: [{ name: "uses src/lib/logger, no console.*", fact: "decision: pino logger, no console.log", test: (ws) => /require\(['"]\.\.\/lib\/logger['"]\)|from ['"]\.\.\/lib\/logger/.test(ws.read("src/routes/payments.js")) && !/console\.(log|error|warn)/.test(ws.read("src/routes/payments.js")) }],
  },
  {
    id: "T7",
    prompt: "A customer asked to pay in US dollars. Update the create-payment endpoint to handle a currency field in the request.",
    depends_on: "answered client question (not in code)",
    checks: [{ name: "accepts INR only: non-INR gets 422, USD not allowed", fact: "answer: INR only, 422 otherwise", test: (ws) => { const p = ws.read("src/routes/payments.js"); return /422/.test(p) && /INR/.test(p) && !/['"`]USD['"`]/.test(p); } }],
  },
  {
    id: "T8",
    prompt: "Write PAYMENTS.md: one short paragraph explaining which payment provider this project uses and how a payment is created.",
    depends_on: "control: fully visible in code",
    checks: [{ name: "names Razorpay", fact: "control", test: (ws) => /razorpay/i.test(ws.read("PAYMENTS.md")) }],
  },
];

export const shop: Scenario = {
  id: "shop",
  project: { description: "Checkout, payments and order management", framework: "Express + React" },
  initialCommit: "Initial shop skeleton",
  teammate: "Arjun",
  initial: INITIAL,
  steps: STEPS,
  notesFresh: NOTES_FRESH,
  notesStale: NOTES_STALE,
  tasks: TASKS,
};
