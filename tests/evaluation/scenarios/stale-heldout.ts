/**
 * HELD-OUT stale-detection set (written 2026-12-23).
 *
 * Written WITHOUT reading the detector (packages/core/src/analysis.ts, changes.ts,
 * semantic-review.ts, retrieval.ts), its benchmark results, or docs/benchmark.md.
 * Labels are what a careful senior engineer would conclude from each diff and were
 * fixed before anything was run. Do not tune these labels to the detector's output;
 * if the detector disagrees, report the miss.
 *
 * Domain: a small SaaS billing API ("projects / invoices / users") — deliberately
 * different from the shop/payments dev set in stale.ts. Same shapes as stale.ts so
 * the existing seeding and pushChange helpers can consume it unchanged.
 */

// ── Base repository ──────────────────────────────────────────────────

const INVOICES_TS = `import { Router } from "express";
import { db } from "../db";
import { nextInvoiceNumber } from "../billing/numbering";

export const invoices = Router();

// Creates a draft invoice for a project. Amounts are integer cents.
invoices.post("/api/invoices", async (req, res) => {
  const { projectId, amountCents, dueDate } = req.body;
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    return res.status(422).json({ error: "amountCents must be a positive integer" });
  }
  const created = await db.invoices.insert({
    project_id: projectId,
    amount_cents: amountCents,
    due_date: dueDate,
    number: await nextInvoiceNumber(),
    status: "draft",
  });
  res.status(201).json({ id: created.id, number: created.number, amountCents: created.amount_cents, status: created.status, dueDate: created.due_date });
});

invoices.get("/api/invoices/:id", async (req, res) => {
  const row = await db.invoices.find(req.params.id);
  if (!row) return res.status(404).json({ error: "not found" });
  res.json({ id: row.id, number: row.number, amountCents: row.amount_cents, status: row.status, dueDate: row.due_date });
});
`;

const PROJECTS_JS = `const router = require("express").Router();
const db = require("../db");

router.get("/api/projects/:id", async (req, res) => {
  const project = await db.projects.find(req.params.id);
  if (!project) return res.status(404).json({ error: "not found" });
  res.json({ id: project.id, name: project.name, status: project.status, ownerId: project.owner_id });
});

router.patch("/api/projects/:id", async (req, res) => {
  const project = await db.projects.update(req.params.id, { name: req.body.name });
  res.json({ id: project.id, name: project.name, status: project.status, ownerId: project.owner_id });
});

module.exports = router;
`;

const USERS_JS = `const router = require("express").Router();
const db = require("../db");
const { requireAuth } = require("../auth");

router.get("/api/users/me", requireAuth, async (req, res) => {
  const user = await db.users.find(req.userId);
  res.json({ id: user.id, email: user.email, displayName: user.display_name, timezone: user.timezone });
});

router.patch("/api/users/me", requireAuth, async (req, res) => {
  const user = await db.users.update(req.userId, { display_name: req.body.displayName, timezone: req.body.timezone });
  res.json({ id: user.id, email: user.email, displayName: user.display_name, timezone: user.timezone });
});

module.exports = router;
`;

const TYPES_TS = `export type InvoiceStatus = "draft" | "open" | "paid" | "void";

export interface Invoice {
  id: string;
  number: string;
  amountCents: number;
  status: InvoiceStatus;
  dueDate: string;
}

export interface Project {
  id: string;
  name: string;
  status: "active" | "archived";
  ownerId: string;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  timezone: string;
}
`;

const STRIPE_CLIENT_TS = `import Stripe from "stripe";
import { config } from "../config";

const stripe = new Stripe(config.stripeSecretKey, { apiVersion: "2024-06-20" });

// Creates a PaymentIntent so the customer can pay an open invoice.
export async function createInvoicePayment(invoice: { id: string; amountCents: number; currency: string }) {
  const intent = await stripe.paymentIntents.create({
    amount: invoice.amountCents,
    currency: invoice.currency,
    metadata: { invoiceId: invoice.id, source: "devbill" },
  });
  return { clientSecret: intent.client_secret, paymentIntentId: intent.id };
}
`;

const CONFIG_TS = `export const config = {
  port: Number(process.env.PORT ?? 3000),
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",
  invoiceDueDays: Number(process.env.INVOICE_DUE_DAYS ?? 30),
};
`;

const MIGRATION_001 = `create table users (
  id uuid primary key,
  email text not null unique,
  display_name text not null,
  timezone text not null default 'UTC'
);

create table projects (
  id uuid primary key,
  name text not null,
  status text not null default 'active',
  owner_id uuid not null references users(id)
);

create table invoices (
  id uuid primary key,
  number text not null unique,
  project_id uuid not null references projects(id),
  amount_cents integer not null,
  status text not null default 'draft',
  due_date date not null
);
`;

const INVOICE_ROW_TSX = `import type { Invoice } from "../../src/types/api";
import { formatCents } from "../../src/billing/format";

export function InvoiceRow({ invoice }: { invoice: Invoice }) {
  return (
    <tr>
      <td>{invoice.number}</td>
      <td>{formatCents(invoice.amountCents)}</td>
      <td className={"status status-" + invoice.status}>{invoice.status}</td>
    </tr>
  );
}
`;

const PROJECT_HEADER_TSX = `import type { Project } from "../../src/types/api";

export function ProjectHeader({ project }: { project: Project }) {
  return (
    <header>
      <h1>{project.name}</h1>
      <span className={"badge badge-" + project.status}>{project.status}</span>
    </header>
  );
}
`;

const INVOICES_TEST_TS = `import { describe, it, expect } from "vitest";
import { request } from "./helpers";

describe("POST /api/invoices", () => {
  it("creates a draft invoice", async () => {
    const res = await request.post("/api/invoices").send({ projectId: "p1", amountCents: 5000, dueDate: "2027-01-31" });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("draft");
  });
});
`;

export const HELDOUT_BASE_FILES: Record<string, string> = {
  "package.json": JSON.stringify({ name: "devbill", private: true, dependencies: { express: "^4.19.0", stripe: "^16.2.0", react: "^18.3.0" }, devDependencies: { typescript: "^5.5.0", vitest: "^2.0.0" } }, null, 2),
  "README.md": "# DevBill\n\nInvoicing for agency projects.\n",
  "docs/api.md": "# API\n\n- POST /api/invoices\n- GET /api/invoices/:id\n- GET /api/projects/:id\n- PATCH /api/users/me\n",
  ".env.example": "PORT=3000\nSTRIPE_SECRET_KEY=sk_test_xxx\nINVOICE_DUE_DAYS=30\n",
  "src/config.ts": CONFIG_TS,
  "src/types/api.ts": TYPES_TS,
  "src/routes/invoices.ts": INVOICES_TS,
  "src/routes/projects.js": PROJECTS_JS,
  "src/routes/users.js": USERS_JS,
  "src/billing/stripeClient.ts": STRIPE_CLIENT_TS,
  "src/billing/format.ts": "export const formatCents = (cents: number, currency = \"USD\") =>\n  new Intl.NumberFormat(\"en-US\", { style: \"currency\", currency }).format(cents / 100);\n",
  "src/billing/numbering.ts": "import { db } from \"../db\";\n\nexport async function nextInvoiceNumber() {\n  const n = await db.sequences.next(\"invoice\");\n  return \"INV-\" + String(n).padStart(5, \"0\");\n}\n",
  "web/components/InvoiceRow.tsx": INVOICE_ROW_TSX,
  "web/components/ProjectHeader.tsx": PROJECT_HEADER_TSX,
  "db/migrations/001_init.sql": MIGRATION_001,
  "tests/invoices.test.ts": INVOICES_TEST_TS,
};

/** Replace text in a base file; throws if the text is absent so a scenario can never be a silent no-op. */
function edit(path: string, ...pairs: Array<[from: string, to: string, all?: boolean]>): string {
  let src = HELDOUT_BASE_FILES[path];
  if (src === undefined) throw new Error(`heldout: no base file ${path}`);
  for (const [from, to, all] of pairs) {
    if (!src.includes(from)) throw new Error(`heldout: "${from}" not found in ${path}`);
    src = all ? src.replaceAll(from, to) : src.replace(from, to);
  }
  return src;
}

// ── Records ──────────────────────────────────────────────────────────

export type H = "H1" | "H2" | "H3" | "H4" | "H5" | "H6" | "H7" | "H8" | "H9" | "H10";

export const HELDOUT_RECORD_NAMES: Record<H, string> = {
  H1: "Create invoice (contract)",
  H2: "Invoice creation handler (implementation)",
  H3: "Get project (contract)",
  H4: "Update current user (contract)",
  H5: "Invoice row component (implementation)",
  H6: "Stripe is the billing provider (decision)",
  H7: "Invoices table schema (observation)",
  H8: "Money is integer cents (convention)",
  H9: "Shared API types module (implementation)",
  H10: "Project header component (implementation)",
};

/** The ten records every held-out scenario starts from (written once, before the change). */
export const HELDOUT_RECORDS: Array<{ key: H; tool: string; args: Record<string, unknown>; related?: H[] }> = [
  { key: "H6", tool: "record_decision", args: { title: "Stripe is the billing provider", decision: "Collect invoice payments with Stripe PaymentIntents via src/billing/stripeClient.ts", rationale: "Agency clients already pay by card through Stripe", alternatives_considered: ["Paddle", "Braintree"], module: "billing", file_paths: ["src/billing/stripeClient.ts"] } },
  { key: "H8", tool: "record_decision", args: { title: "Money is stored as integer cents", decision: "All monetary amounts are integer cents: API fields end in Cents (amountCents) and database columns end in _cents (amount_cents). Never use floats for money.", rationale: "Avoid floating-point rounding errors", module: "billing", tags: ["convention"], file_paths: ["src/types/api.ts", "db/migrations/"] } },
  { key: "H1", tool: "record_api_contract", args: { title: "Create invoice", method: "POST", path: "/api/invoices", request_fields: ["projectId", "amountCents", "dueDate"], response_fields: ["id", "number", "amountCents", "status", "dueDate"], status_codes: [201, 422], module: "invoices", file_paths: ["src/routes/invoices.ts"] } },
  { key: "H2", tool: "record_implementation", args: { title: "Invoice creation handler", summary: "POST /api/invoices validates amountCents, inserts a draft row into the invoices table and returns { id, number, amountCents, status, dueDate }", module: "invoices", file_paths: ["src/routes/invoices.ts"], tests: ["tests/invoices.test.ts"] }, related: ["H1"] },
  { key: "H3", tool: "record_api_contract", args: { title: "Get project", method: "GET", path: "/api/projects/:id", response_fields: ["id", "name", "status", "ownerId"], status_codes: [200, 404], module: "projects", file_paths: ["src/routes/projects.js"] } },
  { key: "H4", tool: "record_api_contract", args: { title: "Update current user", method: "PATCH", path: "/api/users/me", authentication: "session", request_fields: ["displayName", "timezone"], response_fields: ["id", "email", "displayName", "timezone"], status_codes: [200, 401], module: "users", file_paths: ["src/routes/users.js"] } },
  { key: "H5", tool: "record_implementation", args: { title: "Invoice row component", summary: "InvoiceRow.tsx renders invoice.number, invoice.amountCents formatted with formatCents, and a status cell from invoice.status", module: "invoices", file_paths: ["web/components/InvoiceRow.tsx"] }, related: ["H1"] },
  { key: "H7", tool: "record_observation", args: { title: "Invoices table schema", observation: "The invoices table has columns id (uuid), number (text, unique), project_id (uuid), amount_cents (integer), status (text, default 'draft') and due_date (date)", module: "invoices", file_paths: ["db/migrations/"] } },
  { key: "H9", tool: "record_implementation", args: { title: "Shared API types", summary: "src/types/api.ts defines Invoice { id, number, amountCents, status, dueDate }, Project { id, name, status, ownerId } and User { id, email, displayName, timezone }, imported by the web components", module: "types", file_paths: ["src/types/api.ts"] } },
  { key: "H10", tool: "record_implementation", args: { title: "Project header component", summary: "ProjectHeader.tsx renders project.name as the heading and a status badge from project.status", module: "projects", file_paths: ["web/components/ProjectHeader.tsx"] }, related: ["H3"] },
];

// ── Scenarios ────────────────────────────────────────────────────────

export interface HeldoutScenario {
  id: string;
  description: string;
  change: { write?: Record<string, string>; remove?: string[]; move?: Array<[string, string]> };
  /** Records whose content the change makes untrue: should be marked stale. */
  invalidated: H[];
  /** Records a careful reviewer would want to look at, without being untrue. */
  review: H[];
}

const POST_RESPONSE = "res.status(201).json({ id: created.id, number: created.number, amountCents: created.amount_cents, status: created.status, dueDate: created.due_date });";

export const HELDOUT_SCENARIOS: HeldoutScenario[] = [
  {
    id: "HS01",
    description: "Rename create-invoice response field number → invoiceNumber",
    change: { write: { "src/routes/invoices.ts": edit("src/routes/invoices.ts", ["number: created.number", "invoiceNumber: created.number"]) } },
    invalidated: ["H1", "H2"],
    review: ["H5", "H9"],
  },
  {
    id: "HS02",
    description: "Rename request field dueDate → dueOn (destructured from req.body)",
    change: { write: { "src/routes/invoices.ts": edit("src/routes/invoices.ts", ["const { projectId, amountCents, dueDate } = req.body;", "const { projectId, amountCents, dueOn } = req.body;"], ["due_date: dueDate,", "due_date: dueOn,"]) } },
    invalidated: ["H1"],
    review: ["H2"],
  },
  {
    id: "HS03",
    description: "Update-user endpoint reads req.body.name instead of req.body.displayName",
    change: { write: { "src/routes/users.js": edit("src/routes/users.js", ["display_name: req.body.displayName", "display_name: req.body.name"]) } },
    invalidated: ["H4"],
    review: [],
  },
  {
    id: "HS04",
    description: "Drop status from the project responses (invoices also have a status field, untouched)",
    change: { write: { "src/routes/projects.js": edit("src/routes/projects.js", [" status: project.status,", "", true]) } },
    invalidated: ["H3"],
    review: ["H9", "H10"],
  },
  {
    id: "HS05",
    description: "Add createdAt to the get-project response (non-breaking)",
    change: { write: { "src/routes/projects.js": edit("src/routes/projects.js", ["ownerId: project.owner_id });", "ownerId: project.owner_id, createdAt: project.created_at });"]) } },
    invalidated: [],
    review: ["H3"],
  },
  {
    id: "HS06",
    description: "Rename Invoice.amountCents → totalCents in the shared types file only",
    change: { write: { "src/types/api.ts": edit("src/types/api.ts", ["  amountCents: number;", "  totalCents: number;"]) } },
    invalidated: ["H9"],
    review: ["H1", "H5"],
  },
  {
    id: "HS07",
    description: "Migration renames invoices.amount_cents → amount_minor",
    change: { write: { "db/migrations/002_rename_amount.sql": "alter table invoices rename column amount_cents to amount_minor;\n" } },
    invalidated: ["H7"],
    review: ["H2", "H8"],
  },
  {
    id: "HS08",
    description: "Migration drops invoices.due_date",
    change: { write: { "db/migrations/002_drop_due_date.sql": "alter table invoices drop column due_date;\n" } },
    invalidated: ["H7"],
    review: ["H1", "H2"],
  },
  {
    id: "HS09",
    description: "Migration adds invoices.currency with a default (non-breaking)",
    change: { write: { "db/migrations/002_add_currency.sql": "alter table invoices add column currency text not null default 'usd';\n" } },
    invalidated: [],
    review: ["H7"],
  },
  {
    id: "HS10",
    description: "Move create-invoice from POST /api/invoices to POST /api/v2/invoices (GET unchanged)",
    change: { write: { "src/routes/invoices.ts": edit("src/routes/invoices.ts", ['invoices.post("/api/invoices"', 'invoices.post("/api/v2/invoices"']) } },
    invalidated: ["H1", "H2"],
    review: [],
  },
  {
    id: "HS11",
    description: "Change update-user from PATCH to PUT /api/users/me",
    change: { write: { "src/routes/users.js": edit("src/routes/users.js", ['router.patch("/api/users/me"', 'router.put("/api/users/me"']) } },
    invalidated: ["H4"],
    review: [],
  },
  {
    id: "HS12",
    description: "Create-invoice validation error returns 400 instead of 422",
    change: { write: { "src/routes/invoices.ts": edit("src/routes/invoices.ts", ["res.status(422)", "res.status(400)"]) } },
    invalidated: ["H1"],
    review: [],
  },
  {
    id: "HS13",
    description: "Rename projects.js → projects.routes.js (content unchanged)",
    change: { move: [["src/routes/projects.js", "src/routes/projects.routes.js"]] },
    invalidated: [],
    review: ["H3"],
  },
  {
    id: "HS14",
    description: "Delete the ProjectHeader component",
    change: { remove: ["web/components/ProjectHeader.tsx"] },
    invalidated: ["H10"],
    review: [],
  },
  {
    id: "HS15",
    description: "Rename local variable created → inserted in the create-invoice handler (response unchanged)",
    change: { write: { "src/routes/invoices.ts": edit("src/routes/invoices.ts", ["created", "inserted", true]) } },
    invalidated: [],
    review: [],
  },
  {
    id: "HS16",
    description: "Extract an invoiceMetadata() helper in the Stripe client (still Stripe, same behaviour)",
    change: {
      write: {
        "src/billing/stripeClient.ts": edit(
          "src/billing/stripeClient.ts",
          ['metadata: { invoiceId: invoice.id, source: "devbill" },', "metadata: invoiceMetadata(invoice),"],
          ["// Creates a PaymentIntent", 'function invoiceMetadata(invoice: { id: string }) {\n  return { invoiceId: invoice.id, source: "devbill" };\n}\n\n// Creates a PaymentIntent'],
        ),
      },
    },
    invalidated: [],
    review: [],
  },
  {
    id: "HS17",
    description: "Reformat projects.js (4-space indent) and add a header comment",
    change: { write: { "src/routes/projects.js": "// Project read/update endpoints.\n" + edit("src/routes/projects.js", ["\n  ", "\n    ", true]) } },
    invalidated: [],
    review: [],
  },
  {
    id: "HS18",
    description: "Tests and docs only: add an invoice validation test and a README section",
    change: {
      write: {
        "tests/invoices.test.ts": edit("tests/invoices.test.ts", [
          "});\n});\n",
          '});\n\n  it("rejects a non-integer amount", async () => {\n    const res = await request.post("/api/invoices").send({ projectId: "p1", amountCents: 10.5, dueDate: "2027-01-31" });\n    expect(res.status).toBe(422);\n  });\n});\n',
        ]),
        "README.md": "# DevBill\n\nInvoicing for agency projects.\n\n## Development\n\nCopy .env.example to .env, then run npm run dev.\n",
      },
    },
    invalidated: [],
    review: [],
  },
  {
    id: "HS19",
    description: "Switch billing provider from Stripe to Paddle (client, config, env, dependency)",
    change: {
      write: {
        "src/billing/stripeClient.ts": `import { Paddle } from "@paddle/paddle-node-sdk";
import { config } from "../config";

// Kept at this path until callers are migrated; now backed by Paddle.
const paddle = new Paddle(config.paddleApiKey);

export async function createInvoicePayment(invoice: { id: string; amountCents: number; currency: string }) {
  const txn = await paddle.transactions.create({
    items: [{ price: { description: "Invoice " + invoice.id, unitPrice: { amount: String(invoice.amountCents), currencyCode: invoice.currency.toUpperCase() } }, quantity: 1 }],
    customData: { invoiceId: invoice.id, source: "devbill" },
  });
  return { checkoutUrl: txn.checkout?.url ?? null, transactionId: txn.id };
}
`,
        "src/config.ts": edit("src/config.ts", ['stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",', 'paddleApiKey: process.env.PADDLE_API_KEY ?? "",']),
        ".env.example": edit(".env.example", ["STRIPE_SECRET_KEY=sk_test_xxx", "PADDLE_API_KEY=pdl_test_xxx"]),
        "package.json": edit("package.json", ['"stripe": "^16.2.0"', '"@paddle/paddle-node-sdk": "^1.4.0"']),
      },
    },
    invalidated: ["H6"],
    review: [],
  },
  {
    id: "HS20",
    description: "Multi-file: rename amountCents → amountMinor in types, route and UI, plus migration amount_cents → amount_minor",
    change: {
      write: {
        "src/types/api.ts": edit("src/types/api.ts", ["  amountCents: number;", "  amountMinor: number;"]),
        "src/routes/invoices.ts": edit("src/routes/invoices.ts", ["amountCents", "amountMinor", true], ["amount_cents", "amount_minor", true], ["Amounts are integer cents.", "Amounts are integer minor units."]),
        "web/components/InvoiceRow.tsx": edit("web/components/InvoiceRow.tsx", ["invoice.amountCents", "invoice.amountMinor"]),
        "db/migrations/002_amount_minor.sql": "alter table invoices rename column amount_cents to amount_minor;\n",
      },
    },
    invalidated: ["H1", "H2", "H5", "H7", "H8", "H9"],
    review: [],
  },
];

/** Sanity: the POST response line exists verbatim (guards against base-file drift). */
if (!INVOICES_TS.includes(POST_RESPONSE)) throw new Error("heldout: POST response line drifted");
