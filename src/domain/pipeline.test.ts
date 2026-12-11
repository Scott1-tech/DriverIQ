import { describe, expect, it } from "vitest";
import { resolveEvent } from "./pipeline";
import type { FleetEvent } from "./types";

const drivers = [{ id: "d1", name: "Ann Lee", cdl: "C1", cdlState: "TX", sourceIds: { datatruck: "77" } }];
const units = [{ id: "u1", number: "1001", vin: "VIN1", plate: "TX-1" }];
const ev = (p: Partial<FleetEvent>): FleetEvent => ({ id: "e", companyId: "PTG", type: "violation", source: "fmcsa", externalRef: "R1", occurredAt: "2026-05-01T12:00:00Z", status: "unmatched", attributes: {}, ...p });

describe("pipeline", () => {
  it("FMCSA row (VIN only) matches via truck + HOS assignment", () => {
    const r = resolveEvent(ev({ attributes: { matchHints: { vin: "VIN1" } } }), drivers, units, [{ driverId: "d1", unitId: "u1", from: "2026-05-01", to: "2026-05-02", hosLoggedIn: true }]);
    expect(r).toMatchObject({ driverId: "d1", unitId: "u1", status: "verified", confidence: 0.95 });
  });
  it("DataTruck driver id → auto", () => {
    expect(resolveEvent(ev({ source: "datatruck", attributes: { matchHints: { sourceDriverId: "77" } } }), drivers, units, []).status).toBe("verified");
  });
  it("no identifiers → stays unmatched and never counts", () => {
    expect(resolveEvent(ev({}), drivers, units, []).status).toBe("unmatched");
  });
});
