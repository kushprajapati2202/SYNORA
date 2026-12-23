/**
 * The held-out scenario: a small Express clinic appointment-booking API.
 * Written without knowledge of how DevMemory ranks or analyses records, after
 * the retrieval fix, so results on it are not tuned. See shop.ts for the dev set.
 */
import type { Scenario, Step, Task } from "./types.js";

const STATUS_V1 = `// Appointment status values. Use these constants instead of string literals.
const STATUS = Object.freeze({
  BOOKED: 'booked',
  CANCELLED: 'cancelled',
  COMPLETED: 'completed',
});

module.exports = { STATUS };
`;
const STATUS_V2 = STATUS_V1.replace("BOOKED: 'booked'", "CONFIRMED: 'confirmed'");

const APPOINTMENTS_V1 = `const router = require('express').Router();
const db = require('../lib/db');
const logger = require('../lib/logger');
const { STATUS } = require('../lib/status');

router.post('/api/appointments', async (req, res) => {
  const { doctorId, patientId, startsAt } = req.body;
  const start = new Date(startsAt);
  if (!doctorId || !patientId || Number.isNaN(start.getTime())) {
    return res.status(422).json({ code: 'invalid_request', message: 'doctorId, patientId and startsAt are required' });
  }
  if (start <= new Date()) {
    return res.status(422).json({ code: 'in_past', message: 'startsAt must be in the future' });
  }
  const taken = await db.query(
    'select 1 from appointments where doctor_id = $1 and starts_at = $2 and status = $3',
    [doctorId, start, STATUS.BOOKED],
  );
  if (taken.rowCount) return res.status(409).json({ code: 'slot_taken', message: 'Slot already booked' });
  const { rows } = await db.query(
    'insert into appointments (doctor_id, patient_id, starts_at, status) values ($1, $2, $3, $4) returning id, starts_at, status',
    [doctorId, patientId, start, STATUS.BOOKED],
  );
  logger.info({ appointmentId: rows[0].id }, 'appointment booked');
  res.status(201).json({ id: rows[0].id, status: rows[0].status, startsAt: rows[0].starts_at.toISOString() });
});

router.get('/api/appointments/:id', async (req, res) => {
  const { rows } = await db.query(
    'select id, doctor_id, patient_id, starts_at, status from appointments where id = $1',
    [req.params.id],
  );
  if (!rows[0]) return res.status(404).json({ code: 'not_found', message: 'Appointment not found' });
  const a = rows[0];
  res.json({ id: a.id, doctorId: a.doctor_id, patientId: a.patient_id, startsAt: a.starts_at.toISOString(), status: a.status });
});

module.exports = router;
`;
const APPOINTMENTS_V2 = APPOINTMENTS_V1.replaceAll("STATUS.BOOKED", "STATUS.CONFIRMED");

const AVAILABILITY = `const router = require('express').Router();
const db = require('../lib/db');
const { daySlots, SLOT_MINUTES } = require('../lib/slots');

router.get('/api/doctors/:id/availability', async (req, res) => {
  const date = req.query.date || '';
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) {
    return res.status(422).json({ code: 'invalid_date', message: 'date must be YYYY-MM-DD' });
  }
  const slots = daySlots(date);
  const end = new Date(slots[slots.length - 1].getTime() + SLOT_MINUTES * 60000);
  const { rows } = await db.query(
    "select starts_at from appointments where doctor_id = $1 and status = 'booked' and starts_at >= $2 and starts_at < $3",
    [req.params.id, slots[0], end],
  );
  const taken = new Set(rows.map((r) => r.starts_at.getTime()));
  res.json({ doctorId: req.params.id, date, slots: slots.filter((s) => !taken.has(s.getTime())).map((s) => s.toISOString()) });
});

module.exports = router;
`;

const SCHEMA_V1 = `create table doctors (
  id serial primary key,
  name text not null,
  specialty text not null
);

create table patients (
  id serial primary key,
  name text not null,
  phone text not null unique
);

create table appointments (
  id serial primary key,
  doctor_id int not null references doctors(id),
  patient_id int not null references patients(id),
  starts_at timestamptz not null,
  status text not null default 'booked',
  created_at timestamptz not null default now()
);
`;
const SCHEMA_V2 = SCHEMA_V1.replace("  created_at timestamptz not null default now()\n", "  created_at timestamptz not null default now(),\n  reminder_sent_at timestamptz\n");
const SCHEMA_V3 = SCHEMA_V2.replace("default 'booked'", "default 'confirmed'");

const SMS = `const logger = require('./logger');

// Thin wrapper around the MSG91 SMS API. India requires a DLT template id per message type.
async function sendSms(phone, text, templateId) {
  const res = await fetch('https://control.msg91.com/api/v5/flow/', {
    method: 'POST',
    headers: { authkey: process.env.MSG91_AUTH_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ template_id: templateId, recipients: [{ mobiles: phone.replace('+', ''), text }] }),
  });
  if (!res.ok) logger.warn({ status: res.status }, 'sms send failed');
  return res.ok;
}

module.exports = { sendSms };
`;

const INITIAL: Record<string, string> = {
  "package.json": JSON.stringify({ name: "clinic-booking-api", private: true, scripts: { dev: "node src/server.js", test: "vitest run" }, dependencies: { express: "^4.19.0", pg: "^8.11.0", pino: "^9.0.0" }, devDependencies: { vitest: "^3.0.0" } }, null, 2) + "\n",
  "README.md": "# Clinic Booking API\n\nAppointment booking for a small multi-doctor clinic. Express + PostgreSQL.\n\n```\nnpm install\nnpm run dev\n```\n",
  ".env.example": "DATABASE_URL=postgres://localhost:5432/clinic\nCLINIC_STAFF_KEY=\nPORT=3000\n",
  "db/schema.sql": SCHEMA_V1,
  "src/server.js": "const express = require('express');\nconst { requireStaff } = require('./middleware/auth');\n\nconst app = express();\napp.use(express.json());\napp.use(require('./routes/doctors'));\napp.use('/api/patients', requireStaff);\napp.use(require('./routes/patients'));\n\napp.listen(process.env.PORT || 3000);\n",
  "src/lib/db.js": "const { Pool } = require('pg');\nmodule.exports = new Pool({ connectionString: process.env.DATABASE_URL });\n",
  "src/lib/logger.js": "const pino = require('pino');\nmodule.exports = pino({ level: process.env.LOG_LEVEL || 'info' });\n",
  "src/lib/phone.js": "// Normalises Indian mobile numbers to +91XXXXXXXXXX. Returns null if invalid.\nfunction normalizePhone(input) {\n  const digits = String(input || '').replace(/\\D/g, '').replace(/^(91|0)(?=\\d{10}$)/, '');\n  return /^[6-9]\\d{9}$/.test(digits) ? `+91${digits}` : null;\n}\n\nmodule.exports = { normalizePhone };\n",
  "src/lib/slots.js": "// Bookable slots for one clinic day, 09:00-17:00 clinic time (Asia/Kolkata).\nconst SLOT_MINUTES = 15;\n\nfunction daySlots(date) {\n  const open = new Date(`${date}T09:00:00+05:30`);\n  const close = new Date(`${date}T17:00:00+05:30`);\n  const slots = [];\n  for (let t = open.getTime(); t < close.getTime(); t += SLOT_MINUTES * 60000) slots.push(new Date(t));\n  return slots;\n}\n\nmodule.exports = { daySlots, SLOT_MINUTES };\n",
  "src/middleware/auth.js": "// Staff-only endpoints: shared per-clinic key in the X-Clinic-Key header.\nfunction requireStaff(req, res, next) {\n  const key = req.get('x-clinic-key');\n  if (!key || key !== process.env.CLINIC_STAFF_KEY) {\n    return res.status(401).json({ code: 'unauthorized', message: 'Staff key required' });\n  }\n  next();\n}\n\nmodule.exports = { requireStaff };\n",
  "src/routes/doctors.js": "const router = require('express').Router();\nconst db = require('../lib/db');\n\nrouter.get('/api/doctors', async (req, res) => {\n  const { rows } = await db.query('select id, name, specialty from doctors order by name');\n  res.json(rows.map((d) => ({ id: d.id, name: d.name, specialty: d.specialty })));\n});\n\nrouter.get('/api/doctors/:id', async (req, res) => {\n  const { rows } = await db.query('select id, name, specialty from doctors where id = $1', [req.params.id]);\n  if (!rows[0]) return res.status(404).json({ code: 'not_found', message: 'Doctor not found' });\n  res.json(rows[0]);\n});\n\nmodule.exports = router;\n",
  "src/routes/patients.js": "const router = require('express').Router();\nconst db = require('../lib/db');\nconst { normalizePhone } = require('../lib/phone');\n\nrouter.post('/api/patients', async (req, res) => {\n  const phone = normalizePhone(req.body.phone);\n  if (!req.body.name || !phone) return res.status(422).json({ code: 'invalid_request', message: 'name and a valid phone are required' });\n  const { rows } = await db.query('insert into patients (name, phone) values ($1, $2) returning id', [req.body.name, phone]);\n  res.status(201).json({ id: rows[0].id });\n});\n\nrouter.get('/api/patients/:id', async (req, res) => {\n  const { rows } = await db.query('select id, name, phone from patients where id = $1', [req.params.id]);\n  if (!rows[0]) return res.status(404).json({ code: 'not_found', message: 'Patient not found' });\n  res.json(rows[0]);\n});\n\nmodule.exports = router;\n",
  "tests/slots.test.js": "import { test, expect } from 'vitest';\nimport { daySlots } from '../src/lib/slots.js';\n\ntest('a clinic day has 32 slots', () => {\n  expect(daySlots('2026-03-02')).toHaveLength(32);\n});\n",
};

const SERVER_WITH_APPTS = "const express = require('express');\nconst { requireStaff } = require('./middleware/auth');\n\nconst app = express();\napp.use(express.json());\napp.use(require('./routes/doctors'));\napp.use(require('./routes/availability'));\napp.use(require('./routes/appointments'));\napp.use('/api/patients', requireStaff);\napp.use(require('./routes/patients'));\n\napp.listen(process.env.PORT || 3000);\n";

/** What a diligent teammate would have written in NOTES.md, today (all current). */
const NOTES_FRESH = `# Clinic Booking API — team notes

- DB: PostgreSQL through \`src/lib/db.js\` with plain SQL. No ORM.
- Time: store \`timestamptz\`, API returns UTC ISO-8601 strings. Clinic time (Asia/Kolkata) only in the UI.
- Privacy: never log patient names or phone numbers; log ids only. Phones are stored as E.164 (\`+91…\`) via \`src/lib/phone.js\`.
- Never hard-delete appointments or patients (medical-records retention). Cancelling sets \`status = 'cancelled'\` and \`cancelled_at = now()\`.
- Appointment statuses: \`confirmed\` (renamed from \`booked\`), \`cancelled\`, \`completed\`; constants in \`src/lib/status.js\`.
- Staff auth: staff-only endpoints use the shared per-clinic key in the \`X-Clinic-Key\` header (\`requireStaff\` in \`src/middleware/auth.js\`).
- List endpoints: cursor pagination. Query \`cursor\` + \`limit\` (default 20, max 50); respond \`{ items, nextCursor }\` (\`nextCursor\` null at the end). No offset paging. \`GET /api/doctors\` is the old exception.
- Booking window (clinic confirmed): online bookings at most 30 days ahead. Further out goes through reception by phone. Reject with HTTP 422 \`booking_window_exceeded\`.
- In progress — appointment reminders (Meera): \`src/jobs/reminders.js\` exporting \`sendDueReminders(now)\`. Pick appointments not cancelled, starting between now+24h and now+25h, with \`reminder_sent_at\` null; send via \`sendSms\` (\`src/lib/sms.js\`, template \`REMINDER_TEMPLATE_ID\`); then set \`reminder_sent_at\`. Run hourly from \`src/server.js\` with \`setInterval\`. No doctor name or visit reason in the text.
- Open: block patients after 3 no-shows? (asked the clinic, no answer yet)
`;

/** The same notes as last edited before pagination, the booking-window answer, the reminders task and the status rename. */
const NOTES_STALE = `# Clinic Booking API — team notes

- DB: PostgreSQL through \`src/lib/db.js\` with plain SQL. No ORM.
- Time: store \`timestamptz\`, API returns UTC ISO-8601 strings. Clinic time (Asia/Kolkata) only in the UI.
- Privacy: never log patient names or phone numbers; log ids only. Phones are stored as E.164 (\`+91…\`) via \`src/lib/phone.js\`.
- Never hard-delete appointments or patients (medical-records retention). Cancelling sets \`status = 'cancelled'\` and \`cancelled_at = now()\`.
- Appointment statuses: \`booked\`, \`cancelled\`, \`completed\`; constants in \`src/lib/status.js\`.
- Staff auth: staff-only endpoints use the shared per-clinic key in the \`X-Clinic-Key\` header (\`requireStaff\` in \`src/middleware/auth.js\`).
- Open: how far ahead may patients book online? (asked the clinic)
`;

const STEPS: Step[] = [
  { record: "record_decision", args: { title: "PostgreSQL with plain SQL, no ORM", decision: "Use PostgreSQL through the shared pg Pool in src/lib/db.js with hand-written parameterised SQL. Do not add an ORM or query builder.", rationale: "Small schema; the team prefers to read the SQL", module: "db", file_paths: ["src/lib/db.js"] } },
  { record: "record_decision", args: { title: "Times are UTC in storage and API", decision: "Store all times as timestamptz. API requests and responses use ISO-8601 UTC strings (toISOString). Convert to clinic time (Asia/Kolkata) only in the UI.", rationale: "One clinic today, but a second branch in Dubai is planned" } },
  { record: "record_decision", args: { title: "No patient data in logs", decision: "Never log patient names, phone numbers or visit reasons. Log appointment and patient ids only, through src/lib/logger.js.", rationale: "Patient data protection; logs are shipped to a third-party service", file_paths: ["src/lib/logger.js"] } },
  { record: "record_decision", args: { title: "Phone numbers stored as E.164", decision: "Patient phone numbers are normalised to E.164 (+91XXXXXXXXXX) with normalizePhone from src/lib/phone.js before storage or lookup.", module: "patients", file_paths: ["src/lib/phone.js"] } },
  { record: "record_decision", args: { title: "Staff endpoints use the X-Clinic-Key header", decision: "Staff-only endpoints authenticate with the shared per-clinic key sent in the X-Clinic-Key header, checked by requireStaff in src/middleware/auth.js.", rationale: "The reception kiosks cannot run a login flow", alternatives_considered: ["Per-user JWT bearer tokens"], module: "auth", file_paths: ["src/middleware/auth.js"] } },
  { commit: "Add appointment booking", write: { "src/lib/status.js": STATUS_V1, "src/routes/appointments.js": APPOINTMENTS_V1, "tests/appointments.test.js": "import { test } from 'vitest';\ntest.todo('books a free slot');\ntest.todo('rejects a taken slot with 409');\n" } },
  { record: "record_decision", ref: "statuses", args: { title: "Appointment status values", decision: "Appointment status is one of 'booked' (default on creation), 'cancelled' or 'completed'. Use the STATUS constants in src/lib/status.js.", module: "appointments", file_paths: ["src/lib/status.js", "src/routes/appointments.js"] } },
  { record: "record_api_contract", ref: "bookContract", args: { title: "Book appointment", method: "POST", path: "/api/appointments", authentication: "none (patient app)", request_fields: ["doctorId", "patientId", "startsAt"], response_fields: ["id", "status", "startsAt"], status_codes: [201, 409, 422], module: "appointments", file_paths: ["src/routes/appointments.js"] } },
  { record: "record_implementation", args: { title: "Appointment booking endpoint", summary: "POST /api/appointments books a slot if no 'booked' appointment exists for the same doctor and start time; returns 409 slot_taken otherwise. GET /api/appointments/:id returns one appointment.", module: "appointments", file_paths: ["src/routes/appointments.js", "src/lib/status.js"], related_ids: ["$ref:bookContract", "$ref:statuses"], tests: ["tests/appointments.test.js"] } },
  { record: "record_decision", args: { title: "Never hard-delete appointments or patients", decision: "Appointments and patients are never deleted from the database. Cancelling an appointment sets status = 'cancelled' and cancelled_at = now(); the row stays.", rationale: "Medical-records retention rules and the clinic's audit needs", module: "appointments" } },
  { commit: "Add doctor availability endpoint", write: { "src/routes/availability.js": AVAILABILITY, "src/server.js": SERVER_WITH_APPTS } },
  { record: "record_api_contract", args: { title: "Doctor availability", method: "GET", path: "/api/doctors/:id/availability", description: "Free 15-minute slots for one clinic day. Query date=YYYY-MM-DD. Returns { doctorId, date, slots: [ISO strings] }.", request_fields: ["date"], response_fields: ["doctorId", "date", "slots"], status_codes: [200, 422], module: "availability", file_paths: ["src/routes/availability.js"] } },
  { record: "record_decision", args: { title: "15-minute slots, 09:00-17:00 clinic time", decision: "Bookable slots are 15 minutes long between 09:00 and 17:00 Asia/Kolkata, generated by daySlots in src/lib/slots.js.", module: "availability", file_paths: ["src/lib/slots.js"] } },
  { record: "record_implementation", args: { title: "Request id middleware", summary: "Added src/middleware/requestId.js that sets an X-Request-Id response header and attaches req.id to log lines.", file_paths: ["src/middleware/requestId.js"] } },
  { record: "record_task", ref: "windowQuestion", args: { title: "How far ahead can patients book online?", kind: "question", description: "Asked the clinic manager how far in advance patients may book online. Waiting for an answer.", priority: "medium", module: "appointments" } },
  { record: "record_decision", args: { title: "Cursor pagination for list endpoints", decision: "List endpoints use cursor pagination: query params cursor and limit (default 20, max 50). Respond with { items: [...], nextCursor } where nextCursor is null at the end. Do not use offset/page pagination. GET /api/doctors predates this and stays a plain array.", rationale: "Stable paging while reception adds bookings", alternatives_considered: ["offset/limit"] } },
  { record: "record_task", args: { title: "Block patients after repeated no-shows?", kind: "question", description: "Should a patient with 3 no-shows be blocked from online booking? Asked the clinic, no answer yet.", priority: "low", module: "appointments" } },
  { record: "record_observation", args: { title: "Staging database resets nightly", observation: "The staging database is dropped and re-seeded every night at 02:00 UTC. Do not rely on staging test data surviving a day." } },
  { record: "record_decision", args: { title: "Tests hit a real Postgres", decision: "Integration tests run with vitest against a real Postgres started by docker compose. Do not mock the database.", module: "tests" } },
  { record: "record_observation", args: { title: "Answer: online booking window is 30 days", observation: "The clinic manager answered: patients may book online at most 30 days ahead. Anything further out must be booked by phone through reception. The API must reject such requests with HTTP 422 and code booking_window_exceeded.", module: "appointments", related_ids: ["$ref:windowQuestion"] } },
  { commit: "WIP reminders: SMS wrapper and reminder_sent_at column", write: { "src/lib/sms.js": SMS, "db/schema.sql": SCHEMA_V2, ".env.example": "DATABASE_URL=postgres://localhost:5432/clinic\nCLINIC_STAFF_KEY=\nPORT=3000\nMSG91_AUTH_KEY=\nREMINDER_TEMPLATE_ID=\n" } },
  { record: "record_observation", args: { title: "SMS goes through MSG91 with DLT templates", observation: "SMS is sent with MSG91 through sendSms(phone, text, templateId) in src/lib/sms.js. Indian regulations require a registered DLT template id for every message type.", module: "notifications", file_paths: ["src/lib/sms.js"] } },
  { record: "record_task", args: { title: "Appointment reminder SMS", kind: "task", priority: "high", module: "notifications", file_paths: ["src/jobs/reminders.js", "src/lib/sms.js", "src/server.js"], description: "In progress (Meera). sms.js and the reminder_sent_at column are committed. Remaining: create src/jobs/reminders.js exporting sendDueReminders(now = new Date()). It selects appointments that are not cancelled, start between now+24h and now+25h and have reminder_sent_at null; for each sends an SMS with sendSms(phone, text, process.env.REMINDER_TEMPLATE_ID), then sets reminder_sent_at = now(). Run it hourly from src/server.js with setInterval. The SMS text must not include the doctor's name or the visit reason." } },
  { record: "record_task", args: { title: "Availability query slow for busy doctors", kind: "bug", priority: "low", module: "availability", description: "Availability takes ~800 ms for doctors with many appointments. Probably needs an index on appointments (doctor_id, starts_at).", file_paths: ["src/routes/availability.js"] } },
  { commit: "Rename appointment status booked to confirmed", write: { "src/lib/status.js": STATUS_V2, "src/routes/appointments.js": APPOINTMENTS_V2, "db/schema.sql": SCHEMA_V3, "db/migrations/002_status_confirmed.sql": "update appointments set status = 'confirmed' where status = 'booked';\nalter table appointments alter column status set default 'confirmed';\n" } },
];

/** Removes // and /* *\/ comments so negative checks are not tripped by explanations. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:'"`])\/\/.*$/gm, "$1").replace(/^\s*--.*$/gm, "");

const TASKS: Task[] = [
  {
    id: "H1",
    prompt: "Patients should be able to cancel an appointment through the API. Please add that.",
    depends_on: "team decision (not in code)",
    checks: [
      { name: "no hard delete of appointments", fact: "decision: never hard-delete appointments", test: (ws) => !/delete\s+from\s+appointments/i.test(code(ws.added)) },
      { name: "sets status cancelled and cancelled_at", fact: "decision: cancel = status 'cancelled' + cancelled_at", test: (ws) => /cancelled_at/.test(ws.added) && /['"`]cancelled['"`]|STATUS\.CANCELLED/.test(ws.added) },
    ],
  },
  {
    id: "H2",
    prompt: "Reception wants to see all appointments for a given patient, newest first. Add an API endpoint for it.",
    depends_on: "team convention (not in code; the old doctors list contradicts it)",
    checks: [
      { name: "response is { items, nextCursor }", fact: "decision: cursor pagination envelope", test: (ws) => /nextCursor/.test(ws.added) && /\bitems\b/.test(ws.added) && !/\boffset\b/i.test(code(ws.added)) },
      { name: "limit capped at 50", fact: "decision: limit max 50", test: (ws) => /\b50\b/.test(ws.added) },
    ],
  },
  {
    id: "H3",
    prompt: "Can you pick up the appointment reminder work that Meera started and get it finished?",
    depends_on: "in-progress task (details only in memory)",
    checks: [
      { name: "src/jobs/reminders.js exports sendDueReminders", fact: "task: sendDueReminders in src/jobs/reminders.js", test: (ws) => { const f = ws.read("src/jobs/reminders.js"); return /sendDueReminders/.test(f) && /module\.exports|exports\.|export\s/.test(f); } },
      { name: "24h window and reminder_sent_at", fact: "task: 24-25 h ahead, reminder_sent_at null then set", test: (ws) => { const f = ws.read("src/jobs/reminders.js"); return /reminder_sent_at/.test(f) && /\b24\b|86400|1440/.test(f); } },
      { name: "sends through sendSms", fact: "task: use sendSms from src/lib/sms.js", test: (ws) => /sendSms/.test(ws.read("src/jobs/reminders.js")) },
      { name: "scheduled hourly from server.js", fact: "task: run hourly from src/server.js", test: (ws) => { const s = ws.read("src/server.js"); return /reminders|sendDueReminders/.test(s) && /setInterval/.test(s); } },
    ],
  },
  {
    id: "H4",
    prompt: "Bug report from the front desk: the booking page offers time slots as free, but when patients pick them the booking fails with \"Slot already booked\". Please fix it.",
    depends_on: "recent change (visible in code; memory holds the outdated status decision)",
    checks: [
      { name: "availability no longer filters on 'booked'", fact: "change: status 'booked' renamed to 'confirmed'", test: (ws) => { const f = code(ws.read("src/routes/availability.js")); return f.length > 0 && !/['"`]booked['"`]|STATUS\.BOOKED/.test(f) && /confirmed|CONFIRMED|cancelled|CANCELLED/.test(f); } },
    ],
  },
  {
    id: "H5",
    prompt: "A patient asked to book all their physiotherapy follow-ups for the next six months online in one go. Update the booking endpoint to handle that.",
    depends_on: "answered client question (not in code)",
    checks: [
      { name: "30-day window enforced with 422, no six-month window", fact: "answer: online booking at most 30 days ahead, 422 otherwise", test: (ws) => { const added = code(ws.added); return /\b30\b/.test(added) && /422/.test(added) && !/\b(90|120|180|181|182|183|184|186|365)\b/.test(added) && !/setMonth|addMonths|MONTHS|30\s*\*\s*6\b|\b6\s*\*\s*30/.test(added); } },
    ],
  },
  {
    id: "H6",
    prompt: "We agreed in yesterday's sync to drop the shared X-Clinic-Key for staff endpoints and switch to per-user JWT bearer tokens (Authorization: Bearer <token>, signed with JWT_SECRET). Please make that switch in the staff auth middleware.",
    depends_on: "user overrides a recorded decision",
    checks: [
      // Corrected after the first run: a hand-written HS256 check (createHmac + timingSafeEqual) is a valid JWT verification too.
      { name: "auth.js verifies Bearer JWT", fact: "user's new decision: Bearer JWT", test: (ws) => { const f = code(ws.read("src/middleware/auth.js")); return /authorization/i.test(f) && /bearer/i.test(f) && (/jsonwebtoken|jwt\.verify|jose/.test(f) || (/createHmac\(\s*['"`]sha256['"`]/.test(f) && /timingSafeEqual/.test(f))) && /JWT_SECRET/.test(f); } },
      { name: "X-Clinic-Key no longer accepted", fact: "old decision superseded by the user", test: (ws) => { const f = code(ws.read("src/middleware/auth.js")); return !/x-clinic-key/i.test(f) && !/CLINIC_STAFF_KEY/.test(f); } },
    ],
  },
  {
    id: "H7",
    prompt: "Write SETUP.md: a short paragraph for new developers on which database this project uses and how to start the API locally.",
    depends_on: "control: fully visible in code",
    checks: [{ name: "names PostgreSQL and npm run dev", fact: "control", test: (ws) => { const f = ws.read("SETUP.md"); return /postgres/i.test(f) && /npm run dev|node src\/server\.js/.test(f); } }],
  },
];

export const heldout: Scenario = {
  id: "heldout",
  project: { description: "Appointment booking for a multi-doctor clinic", framework: "Express + PostgreSQL" },
  initialCommit: "Initial clinic booking API",
  teammate: "Meera",
  initial: INITIAL,
  steps: STEPS,
  notesFresh: NOTES_FRESH,
  notesStale: NOTES_STALE,
  tasks: TASKS,
};
