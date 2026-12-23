import { describe, expect, it } from "vitest";
import { publicRecords } from "./publicRecords";
import type { FleetEvent } from "./types";

const ev = (p: Partial<FleetEvent>): FleetEvent => ({ id: "e1", companyId: "PTG", type: "violation", code: "393.75", source: "fmcsa", externalRef: "R1", occurredAt: "2026-12-01T00:00:00Z", status: "verified", attributes: {}, ...p });
describe("what visitors without sign-in can see", () => {
  it("never carries the driver, the truck, a decision or a raw identifier", () => {
    const [r] = publicRecords([ev({ driverId: "SECRET-d", unitId: "SECRET-u", matchConfidence: 0.9, proofUrl: "/proof/SECRET", attributes: { severity: 8, oos: true, dispute: "open", title: "SECRET", place: "SECRET", trailer: "SECRET", county: "SECRET", matchHints: { name: "SECRET", cdl: "SECRET", vin: "SECRET" } } })]);
    expect(JSON.stringify(r)).not.toContain("SECRET");
    expect(Object.keys(r).sort()).toEqual(["clean", "code", "companyId", "level", "occurredAt", "oos", "reportNumber", "severity", "state", "type"]);
  });
  it("leaves out accidents, license, camera and load records, and FMCSA records from other sources", () => {
    expect(publicRecords((["accident", "claim", "safety_event", "load", "refusal", "mvr_item"] as const).map((type) => ev({ type })))).toEqual([]);
    expect(publicRecords([ev({ source: "documents" }), ev({ source: "sambasafety" })])).toEqual([]);
  });
  it("leaves out records that are not ours, won disputes and inactive companies, and keeps those still waiting for a driver", () => {
    expect(publicRecords([ev({ status: "voided" }), ev({ attributes: { dispute: "won" } })])).toEqual([]);
    expect(publicRecords([ev({}), ev({ companyId: "OSY" })], ["OSY"]).map((r) => r.companyId)).toEqual(["OSY"]);
    expect(publicRecords([ev({ status: "unmatched" }), ev({ status: "needs_review" })])).toHaveLength(2);
  });
});
