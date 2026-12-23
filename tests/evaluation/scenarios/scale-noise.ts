/**
 * Scale test: unrelated project memory added around the held-out retrieval set
 * (heldout-retrieval.ts) to see whether ranking and latency hold when a project has
 * thousands of records instead of twenty.
 *
 * The noise is deterministic (seeded) and deliberately hard: it comes from other parts
 * of a large product and reuses the words the held-out tasks use ("status", "events",
 * "webhook", "retry", "timezone", "rate limit", "carrier", "token"). It also contains
 * project-wide decisions and high-priority open work, as a large real project would,
 * and is written after the held-out records, so it is always the most recent.
 */
import type { CreateKnowledgeInput } from "@devmemory/shared";

const MODULES = [
  "auth", "invoices", "emails", "notifications", "inventory", "search", "analytics", "reports", "users", "teams",
  "files", "audit", "payments", "subscriptions", "feature-flags", "i18n", "admin", "exports", "imports", "scheduler",
  "pricing", "coupons", "reviews", "catalog", "warehouse", "returns-portal", "support", "chat", "sso", "mobile-api",
  "partners", "affiliates", "loyalty", "gift-cards", "tax", "fraud", "kyc", "onboarding", "billing-portal", "status-page",
];
const NOUNS = ["status", "events", "webhook", "retry", "timezone", "rate limit", "token", "carrier", "label", "address", "queue", "cache", "export", "report", "batch", "schema", "field", "endpoint", "job", "signature"];
const VERBS = ["stores", "validates", "sends", "polls", "normalises", "caches", "retries", "signs", "paginates", "deduplicates", "archives", "encrypts"];
const FIELDS = ["id", "status", "createdAt", "updatedAt", "ownerId", "events", "token", "amount", "currency", "locale", "timezone", "retryCount", "signature", "url", "state", "priority"];

/** Small deterministic PRNG (mulberry32), so every run builds the same noise. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function scaleNoise(count: number, seed = 20261223): CreateKnowledgeInput[] {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const out: CreateKnowledgeInput[] = [];
  for (let i = 0; i < count; i++) {
    const mod = pick(MODULES);
    const noun = pick(NOUNS);
    const noun2 = pick(NOUNS);
    const verb = pick(VERBS);
    const file = `src/${mod}/${noun.replace(/\s+/g, "-")}-${i % 7}.js`;
    const roll = r();
    const base = { module: mod, file_paths: [file], tags: [], related_ids: [], idempotency_key: `noise-${seed}-${i}` };
    if (roll < 0.015) {
      // Project-wide rule from another area: no module, no files.
      out.push({ ...base, module: undefined, file_paths: [], type: "decision", title: `Global rule ${i}: ${noun} handling in ${mod}`, summary: `All services must treat ${noun} and ${noun2} consistently; the ${mod} team owns the shared helper.`, content: { decision: `Every ${noun} is ${verb} through the shared ${mod} helper`, rationale: "Consistency across teams" }, pinned: false } as CreateKnowledgeInput);
    } else if (roll < 0.03) {
      out.push({ ...base, type: "task", title: `Urgent: ${mod} ${noun} ${i}`, summary: `The ${mod} ${noun} ${verb} incorrectly when the ${noun2} changes.`, content: { kind: "bug", priority: r() < 0.5 ? "high" : "critical", state: "open" }, pinned: false } as CreateKnowledgeInput);
    } else if (roll < 0.25) {
      out.push({ ...base, type: "decision", title: `${mod}: ${noun} policy ${i}`, summary: `${mod} ${verb} each ${noun} and keeps its ${noun2} for 30 days.`, content: { decision: `${mod} ${verb} ${noun}`, rationale: `Needed by ${pick(MODULES)}` }, pinned: false } as CreateKnowledgeInput);
    } else if (roll < 0.45) {
      const f = [pick(FIELDS), pick(FIELDS), pick(FIELDS)];
      out.push({ ...base, type: "api_contract", title: `${pick(["GET", "POST", "PATCH"])} /v1/${mod}/${noun.replace(/\s+/g, "-")}s ${i}`, summary: `Returns the ${mod} ${noun} with its ${noun2}.`, content: { method: "GET", path: `/v1/${mod}/${i}`, response_fields: [...new Set(f)] }, pinned: false } as CreateKnowledgeInput);
    } else if (roll < 0.75) {
      out.push({ ...base, type: "implementation", title: `${mod} ${noun} ${verb.replace(/s$/, "")}er ${i}`, summary: `${file} ${verb} the ${noun} for ${mod} and updates the ${noun2} on every change.`, content: {}, pinned: false } as CreateKnowledgeInput);
    } else if (roll < 0.9) {
      out.push({ ...base, type: "observation", title: `${mod} ${noun} note ${i}`, summary: `In ${mod}, the ${noun} ${verb} slower when the ${noun2} queue is long.`, content: {}, pinned: false } as CreateKnowledgeInput);
    } else {
      out.push({ ...base, type: "task", title: `${mod}: improve ${noun} ${i}`, summary: `Refactor how ${mod} ${verb} ${noun2}.`, content: { kind: "task", priority: r() < 0.5 ? "low" : "medium", state: "open" }, pinned: false } as CreateKnowledgeInput);
    }
  }
  return out;
}
