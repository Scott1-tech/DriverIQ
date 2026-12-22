import { describe, expect, it } from "vitest";
import type { Membership, User } from "./access";
import { canIssueLink, canManageTeam, isInviteOpen, planAccess } from "./team";

const user = (id: string, memberships: Membership[]): User => ({ id, name: id, memberships });
const owner = user("owner", [{ company: "PTG", role: "admin" }, { company: "OSY", role: "admin" }]);
const ptgAdmin = user("p", [{ company: "PTG", role: "admin" }, { company: "OSY", role: "viewer" }]);

describe("team access", () => {
  it("only admins manage the team", () => {
    expect(canManageTeam(owner)).toBe(true); expect(canManageTeam(user("x", [{ company: "PTG", role: "safety_manager" }]))).toBe(false);
  });
  it("plans only real changes", () => {
    expect(planAccess(owner, "t", [{ company: "PTG", role: "viewer" }, { company: "OSY", role: "viewer" }], { PTG: "safety_manager", OSY: null })).toEqual({ set: [{ company: "PTG", role: "safety_manager" }], remove: ["OSY"], summary: "PTG viewer → safety_manager, OSY viewer → no access" });
    expect(planAccess(owner, "t", [{ company: "PTG", role: "viewer" }], { PTG: "viewer", OSY: null })).toEqual({ set: [], remove: [], summary: "" });
  });
  it("an admin can't give or take access in a company they don't run", () => {
    expect(() => planAccess(ptgAdmin, "t", [], { OSY: "viewer" })).toThrow(/not an admin of OSY/);
    expect(() => planAccess(ptgAdmin, "t", [{ company: "OSY", role: "viewer" }], { OSY: null })).toThrow(/OSY/);
  });
  it("nobody changes their own access", () => { expect(() => planAccess(owner, "owner", owner.memberships, { PTG: "viewer" })).toThrow(/your own/); });
  it("a one-company admin can't take over the account of someone with wider access", () => {
    expect(canIssueLink(ptgAdmin, "owner", owner.memberships)).toBe(false);
    expect(canIssueLink(owner, "p", ptgAdmin.memberships)).toBe(true);
    expect(canIssueLink(owner, "owner", owner.memberships)).toBe(false); expect(canIssueLink(owner, "nobody", [])).toBe(false);
  });
  it("links expire", () => {
    const i = { hash: "h", expires: "2026-12-29T00:00:00Z" };
    expect(isInviteOpen(i, "2026-12-28T00:00:00Z")).toBe(true); expect(isInviteOpen(i, "2026-12-29T00:00:01Z")).toBe(false); expect(isInviteOpen(null, "2026-12-28T00:00:00Z")).toBe(false);
  });
});
