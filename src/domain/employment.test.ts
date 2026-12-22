import { describe, expect, it } from "vitest";
import { leavingProblem, leftDates } from "./employment";
import { matchRecord } from "./matching";
import { DEFAULT_RULESET as RS } from "./rules";
import { smallThings } from "./smallThings";
import type { FleetEvent } from "./types";

describe("drivers who left", () => {
  it("left = every period has ended; an open period or none means they work here", () => {
    const m = leftDates([{ driverId: "gone", ended: "2026-03-01" }, { driverId: "gone", ended: "2026-11-30" }, { driverId: "back", ended: "2026-03-01" }, { driverId: "back" }]);
    expect([...m]).toEqual([["gone", "2026-11-30"]]);
  });
  it("the last day is between the hire date and today", () => {
    expect(leavingProblem("2026-12-22", "2024-01-05", "2026-12-22")).toBeNull();
    expect(leavingProblem("2026-12-23", "2024-01-05", "2026-12-22")).toMatch(/future/);
    expect(leavingProblem("2024-01-04", "2024-01-05", "2026-12-22")).toMatch(/hire date/);
  });
  it("a name alone doesn't match after they left, but a late record from before does, and a CDL always does", () => {
    const drivers = [{ id: "d1", name: "Jane Roe", cdl: "A1", cdlState: "TX", sourceIds: {}, leftOn: "2026-11-30" }];
    const at = (day: string, o = {}) => matchRecord({ source: "fmcsa", name: "Jane Roe", at: `${day}T10:00:00Z`, ...o }, { drivers, assignments: [] }).driverId;
    expect(at("2026-12-05")).toBeUndefined();
    expect(at("2026-11-30")).toBe("d1");
    expect(at("2026-12-05", { cdl: "A1", cdlState: "TX" })).toBe("d1");
  });
  it("small things: nothing to coach or renew, but the truck still counts", () => {
    const base = { companyId: "PTG", source: "samsara", externalRef: "r", proofUrl: "", occurredAt: "2026-12-01T10:00:00Z", driverId: "d1", status: "verified" } as const;
    const events = [{ ...base, id: "1", type: "safety_event", attributes: { behavior: "phone" } },
      ...[2, 3].map((n) => ({ ...base, id: `${n}`, externalRef: `r${n}`, type: "violation", code: "393.47", unitId: "u1", attributes: { severity: 4 } }))] as FleetEvent[];
    const run = (leftOn?: string) => smallThings({ events, drivers: [{ id: "d1", companyId: "PTG", name: "Jane", cdlExpires: "2099-01-01", medExpires: "2028-01-01", leftOn }], truck: () => "1003", code: (c) => c, handledTrucks: new Set(), asOf: "2026-12-11T00:00:00Z" }, RS).map((x) => x.kind);
    expect(run().sort()).toEqual(["confirm", "dates", "truck"]);
    expect(run("2026-12-05")).toEqual(["truck"]);
  });
});
