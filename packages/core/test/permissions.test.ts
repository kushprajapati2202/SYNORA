import { describe, expect, it } from "vitest";
import { agentProjectPermissions, userProjectPermissions } from "../src/permissions.js";
import { canTransition } from "@devmemory/shared";

describe("userProjectPermissions", () => {
  it("denies everything to non-members of the organisation", () => {
    expect(userProjectPermissions({ orgRole: null, projectRole: "lead", restricted: false, archived: false }).size).toBe(0);
  });
  it("denies org members without project membership", () => {
    expect(userProjectPermissions({ orgRole: "member", projectRole: null, restricted: false, archived: false }).size).toBe(0);
  });
  it("gives developers read/create/update but not verify", () => {
    const p = userProjectPermissions({ orgRole: "member", projectRole: "developer", restricted: false, archived: false });
    expect(p.has("knowledge.create")).toBe(true);
    expect(p.has("knowledge.verify")).toBe(false);
    expect(p.has("repository.manage")).toBe(false);
  });
  it("viewers are read-only", () => {
    const p = userProjectPermissions({ orgRole: "member", projectRole: "viewer", restricted: false, archived: false });
    expect([...p].sort()).toEqual(["knowledge.read", "project.read"]);
  });
  it("admins need explicit membership on restricted projects; owners do not", () => {
    expect(userProjectPermissions({ orgRole: "admin", projectRole: null, restricted: true, archived: false }).size).toBe(0);
    expect(userProjectPermissions({ orgRole: "admin", projectRole: null, restricted: false, archived: false }).has("knowledge.verify")).toBe(true);
    expect(userProjectPermissions({ orgRole: "owner", projectRole: null, restricted: true, archived: false }).has("knowledge.read")).toBe(true);
  });
  it("archived projects are read-only", () => {
    const p = userProjectPermissions({ orgRole: "owner", projectRole: null, restricted: false, archived: true });
    expect(p.has("knowledge.read")).toBe(true);
    expect(p.has("knowledge.create")).toBe(false);
    expect(p.has("project.update")).toBe(true); // to reactivate
  });
});

describe("agentProjectPermissions", () => {
  const lead = userProjectPermissions({ orgRole: "member", projectRole: "lead", restricted: false, archived: false });
  it("is the intersection of user, installation and project scopes", () => {
    const p = agentProjectPermissions(lead, ["knowledge.read", "knowledge.create"], ["knowledge.read"]);
    expect([...p]).toEqual(["knowledge.read"]);
  });
  it("never grants verify or admin permissions even to a lead's agent", () => {
    const p = agentProjectPermissions(lead, ["knowledge.verify", "member.manage", "knowledge.read"], ["knowledge.verify", "member.manage", "knowledge.read"]);
    expect([...p]).toEqual(["knowledge.read"]);
  });
  it("denies projects outside the installation scope", () => {
    expect(agentProjectPermissions(lead, ["knowledge.read"], null).size).toBe(0);
  });
  it("never exceeds its human owner", () => {
    const viewer = userProjectPermissions({ orgRole: "member", projectRole: "viewer", restricted: false, archived: false });
    expect(agentProjectPermissions(viewer, ["knowledge.create"], ["knowledge.create"]).has("knowledge.create")).toBe(false);
  });
});

describe("knowledge state transitions", () => {
  it("allows reported → verified and verified → stale", () => {
    expect(canTransition("reported", "verified")).toBe(true);
    expect(canTransition("verified", "stale")).toBe(true);
  });
  it("superseded records can only be archived", () => {
    expect(canTransition("superseded", "verified")).toBe(false);
    expect(canTransition("superseded", "archived")).toBe(true);
  });
});
