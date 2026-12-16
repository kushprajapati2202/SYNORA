/**
 * Deployment hardening: client IP behind load balancers, and the RLS role guard.
 */
import { assertAppRoleRestricted, createDatabases } from "@devmemory/db";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../apps/api/src/server.js";
import { TEST_APP_URL, TEST_SYSTEM_URL } from "../support/global-setup.js";

const dbs = createDatabases({ systemUrl: TEST_SYSTEM_URL, appUrl: TEST_APP_URL, max: 2 });
afterAll(() => dbs.close());

async function loginAttempts(trustProxy: false | number, xff: (i: number) => string) {
  const app = await buildServer(dbs, { webOrigin: "http://localhost:3000", publicApiUrl: "http://localhost:4000", cookieSecure: false, githubWebhookSecret: "x", vault: null, gitlabAllowedHosts: [], allowLocalRepos: false, logLevel: "silent", trustProxy });
  const codes: number[] = [];
  for (let i = 0; i < 12; i++) {
    const r = await app.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json", "x-forwarded-for": xff(i) }, payload: { email: "nobody@example.test", password: "wrong-password-123" } });
    codes.push(r.statusCode);
  }
  await app.close();
  return codes;
}

describe("client IP behind proxies", () => {
  it("cannot dodge the login rate limit by forging X-Forwarded-For (Cloud Run + load balancer: 2 hops)", async () => {
    // What arrives at Cloud Run behind an HTTPS LB: "<client-supplied…>, <real client>, <lb>".
    const codes = await loginAttempts(2, (i) => `198.51.100.${i}, 203.0.113.7, 35.191.0.1`);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });

  it("distinct real clients behind the load balancer are limited separately", async () => {
    const codes = await loginAttempts(2, (i) => `203.0.113.${i}, 35.191.0.1`);
    expect(codes.every((c) => c === 401)).toBe(true);
  });

  it("ignores X-Forwarded-For entirely when no proxy is trusted", async () => {
    const codes = await loginAttempts(false, (i) => `203.0.113.${i}`);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
});

describe("row-level security role guard", () => {
  it("accepts the restricted application role", async () => {
    await expect(assertAppRoleRestricted(dbs.app)).resolves.toBeUndefined();
  });
  it("refuses to start when DATABASE_URL_APP points at the table owner", async () => {
    await expect(assertAppRoleRestricted(dbs.system)).rejects.toThrow(/bypasses row-level security/);
  });
});
