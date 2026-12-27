import { describe, expect, it } from "vitest";
import { filePathOverlap, scoreFact } from "../src/retrieval.js";
import { buildOrTsQuery, queryTerms } from "../src/knowledge.js";
import { redactSecrets, toBlackboardEntry } from "../src/irys.js";

const base = { textMatch: 0.2, fileMatch: 0, moduleMatch: false, pinned: false, sourceType: "agent_report", ageDays: 1, hasOpenImpact: false };

describe("context ranking", () => {
  it("ranks a verified contract above an equally relevant reported one", () => {
    expect(scoreFact({ ...base, status: "verified" })).toBeGreaterThan(scoreFact({ ...base, status: "reported" }));
  });
  it("ranks a current verified record above an old one", () => {
    expect(scoreFact({ ...base, status: "verified", ageDays: 1 })).toBeGreaterThan(scoreFact({ ...base, status: "verified", ageDays: 365 }));
  });
  it("penalises stale and superseded records", () => {
    expect(scoreFact({ ...base, status: "stale" })).toBeLessThan(scoreFact({ ...base, status: "reported" }));
    expect(scoreFact({ ...base, status: "superseded" })).toBeLessThan(scoreFact({ ...base, status: "stale" }));
  });
  it("boosts file-path matches", () => {
    expect(scoreFact({ ...base, status: "reported", fileMatch: 1 })).toBeGreaterThan(scoreFact({ ...base, status: "verified" }));
  });
  it("computes file overlap for exact, directory and sibling paths", () => {
    expect(filePathOverlap(["src/routes/payments.js"], ["src/routes/payments.js"])).toBe(1);
    expect(filePathOverlap(["src/routes/"], ["src/routes/payments.js"])).toBe(0.8);
    expect(filePathOverlap(["src/routes/orders.js"], ["src/routes/payments.js"])).toBe(0.6);
    expect(filePathOverlap(["web/a.tsx"], ["src/b.js"])).toBe(0);
  });
  it("builds a safe OR prefix query", () => {
    expect(buildOrTsQuery("Implement the checkout UI for payments!")).toBe("checkout:* | payments:*");
    expect(buildOrTsQuery("'; drop table x; --")).toBe("drop:* | table:*");
    expect(buildOrTsQuery("a an")).toBeNull();
  });
});

describe("Irys mapping", () => {
  const k: any = { id: "11111111-1111-1111-1111-111111111111", type: "decision", title: "Use Razorpay", summary: "api_key: sk-live-abcdefghijklmnopqrstuvwx", content: {}, status: "reported", sourceType: "agent_report", confidence: 0.8, version: 3, filePaths: [], module: null, staleReason: null, lastVerifiedCommit: null };
  it("maps decisions to strategy entries with an idempotency marker and lineage", () => {
    const e = toBlackboardEntry(k, "e7");
    expect(e.type).toBe("strategy");
    expect(e.idempotencyKey).toBe(`dm:${k.id}:v3`);
    expect(e.supersedes).toEqual(["e7"]);
    expect(e.source.document).toBe(`devmemory:knowledge/${k.id}`);
  });
  it("never sends secrets to Irys", () => {
    expect(toBlackboardEntry(k, null).content).not.toContain("sk-live");
    expect(redactSecrets("-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----")).toBe("[REDACTED]");
    expect(redactSecrets("token=ghp_" + "a".repeat(36))).toBe("token=[REDACTED]");
  });
});

describe("queryTerms", () => {
  it("keeps the topic of a task and drops instruction verbs", () => {
    expect(queryTerms("Write tests for the rules endpoint")).toEqual(["tests", "rules", "endpoint"]);
    expect(queryTerms("Please fix and update the checkout payment flow")).toEqual(["checkout", "payment", "flow"]);
  });
});
