/** One-click demo sign-in: off by default, signs in only as the configured demo account. */
import { afterEach, describe, expect, it } from "vitest";
import { createHarness, TestUser, WEB_ORIGIN, type Harness } from "../support/harness.js";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const post = (url: string) => h!.app.inject({ method: "POST", url, headers: { origin: WEB_ORIGIN, "content-type": "application/json" }, payload: "{}" });

describe("demo sign-in", () => {
  it("is disabled unless DEVMEMORY_DEMO_EMAIL is set", async () => {
    h = await createHarness();
    expect((await h.app.inject({ method: "GET", url: "/api/auth/demo" })).json()).toEqual({ enabled: false });
    const r = await post("/api/auth/demo");
    expect(r.statusCode).toBe(404);
    expect(r.headers["set-cookie"]).toBeUndefined();
  });

  it("fails cleanly when the demo account does not exist", async () => {
    h = await createHarness({ demoEmail: "demo@acme.test" });
    expect((await h.app.inject({ method: "GET", url: "/api/auth/demo" })).json()).toEqual({ enabled: true });
    const r = await post("/api/auth/demo");
    expect(r.statusCode).toBe(404);
    expect(r.headers["set-cookie"]).toBeUndefined();
  });

  it("signs in as the demo account, and only that account", async () => {
    h = await createHarness({ demoEmail: "Demo@Acme.test" });
    await h.app.inject({ method: "POST", url: "/api/auth/signup", headers: { origin: WEB_ORIGIN }, payload: { email: "demo@acme.test", password: "demo-password-123", display_name: "Demo" } });
    await h.app.inject({ method: "POST", url: "/api/auth/signup", headers: { origin: WEB_ORIGIN }, payload: { email: "other@acme.test", password: "other-password-123", display_name: "Other" } });
    const r = await post("/api/auth/demo");
    expect(r.statusCode).toBe(200);
    const cookie = String(r.headers["set-cookie"]).split(";")[0]!;
    const me = (await h.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
    expect(me.user.email).toBe("demo@acme.test");
    expect(me.demo).toBe(true);
    const login = await h.app.inject({ method: "POST", url: "/api/auth/login", headers: { origin: WEB_ORIGIN }, payload: { email: "other@acme.test", password: "other-password-123" } });
    const otherCookie = String(login.headers["set-cookie"]).split(";")[0]!;
    expect((await h.app.inject({ method: "GET", url: "/api/me", headers: { cookie: otherCookie } })).json().demo).toBe(false);
  });

  it("rejects cross-origin demo sign-in", async () => {
    h = await createHarness({ demoEmail: "demo@acme.test" });
    const r = await h.app.inject({ method: "POST", url: "/api/auth/demo", headers: { origin: "https://evil.example", "content-type": "application/json" }, payload: "{}" });
    expect(r.statusCode).toBe(403);
  });

  it("keeps the product usable for demo visitors but refuses actions that would break the shared demo", async () => {
    h = await createHarness({ demoEmail: "owner@acme.test" });
    const demo = await TestUser.signup(h, "owner@acme.test", "Demo Owner");
    const real = await TestUser.signup(h, "real@acme.test", "Real Owner");
    const orgId = (await demo.ok("POST", "/api/orgs", { name: "Acme Agency" })).id;
    const client = await demo.ok("POST", `/api/orgs/${orgId}/clients`, { name: "Client" });
    const pid = (await demo.ok("POST", `/api/orgs/${orgId}/projects`, { name: "Shop Platform", client_id: client.id })).id;

    // Works: the things an evaluator needs to see.
    await demo.ok("POST", `/api/orgs/${orgId}/projects/${pid}/knowledge`, { type: "decision", title: "Use Razorpay", summary: "Payments go through Razorpay" });
    await demo.ok("POST", `/api/orgs/${orgId}/agents`, { name: "Judge Claude Code", tool_type: "claude_code", project_ids: [pid] });

    // Refused for the demo account only.
    const blocked: Array<["POST" | "PATCH" | "PUT" | "DELETE", string, unknown]> = [
      ["POST", "/api/auth/logout-all", {}],
      ["PATCH", `/api/orgs/${orgId}/projects/${pid}`, { name: "Renamed" }],
      ["POST", `/api/orgs/${orgId}/projects/${pid}/repositories`, { full_name: "someone/private-repo", repo_external_id: "1", default_branch: "main" }],
      ["DELETE", `/api/orgs/${orgId}/projects/${pid}/members/${real.id}`, undefined],
    ];
    for (const [m, url, body] of blocked) {
      const r = await demo.req(m, url, body);
      expect(r.statusCode, `${m} ${url}`).toBe(403);
      expect(r.json().message).toMatch(/shared demo/);
    }
    // The demo session survived the refused logout-all.
    expect((await demo.req("GET", "/api/me")).statusCode).toBe(200);

    // A real account is not affected by the demo guard.
    const ownOrg = (await real.ok("POST", "/api/orgs", { name: "Real Co" })).id;
    const ownPid = (await real.ok("POST", `/api/orgs/${ownOrg}/projects`, { name: "Own Project" })).id;
    expect((await real.req("PATCH", `/api/orgs/${ownOrg}/projects/${ownPid}`, { name: "Own Project 2" })).statusCode).toBe(200);
  });
});
