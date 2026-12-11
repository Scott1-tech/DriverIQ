import { describe, expect, it } from "vitest";
import { matchRecord, type DriverRef } from "./matching";
import { canSee, scopeRows, type User } from "./access";

const drivers: DriverRef[] = [
  { id: "d1", name: "John Carter", cdl: "C1", cdlState: "TX", sourceIds: { samsara: "s1" } },
  { id: "d2", name: "Jon Cartier", cdl: "C2", cdlState: "TX", sourceIds: {} },
  { id: "d3", name: "Maria Lopez", cdl: "C3", cdlState: "IL", sourceIds: {} },
];

describe("matching chain", () => {
  it("source id and CDL+state are 1.00 auto", () => {
    expect(matchRecord({ source: "samsara", sourceDriverId: "s1" }, { drivers, assignments: [] })).toMatchObject({ driverId: "d1", confidence: 1, decision: "auto" });
    expect(matchRecord({ source: "fmcsa", cdl: "C3", cdlState: "IL" }, { drivers, assignments: [] })).toMatchObject({ driverId: "d3", decision: "auto" });
  });
  it("truck+time prefers HOS log-in; team truck unclear goes to a person", () => {
    const asg = [
      { driverId: "d1", unitId: "u1", from: "2026-01-01", to: "2026-01-02", hosLoggedIn: true },
      { driverId: "d2", unitId: "u1", from: "2026-01-01", to: "2026-01-02", hosLoggedIn: false },
    ];
    expect(matchRecord({ source: "fmcsa", unitId: "u1", at: "2026-01-01T12:00:00Z" }, { drivers, assignments: asg })).toMatchObject({ driverId: "d1", confidence: 0.95, decision: "auto" });
    const team = asg.map((a) => ({ ...a, hosLoggedIn: true }));
    expect(matchRecord({ source: "fmcsa", unitId: "u1", at: "2026-01-01T12:00:00Z" }, { drivers, assignments: team }).decision).toBe("review");
  });
  it("two fuzzy candidates within 0.05 always go to a person", () => {
    expect(matchRecord({ source: "datatruck", name: "John Carte" }, { drivers, assignments: [] }).decision).toBe("review");
  });
  it("weak fuzzy stays unmatched", () => {
    expect(matchRecord({ source: "datatruck", name: "Zed Q" }, { drivers, assignments: [] }).decision).toBe("unmatched");
  });
});

describe("company isolation", () => {
  const u: User = { id: "u", name: "x", memberships: [{ company: "PTG", role: "safety_manager" }] };
  it("users never see other companies' rows", () => {
    const rows = [{ companyId: "PTG" as const }, { companyId: "OSY" as const }, { companyId: "G1" as const }];
    expect(scopeRows(u, rows)).toEqual([{ companyId: "PTG" }]);
    expect(canSee(u, "OSY")).toBe(false);
  });
});
