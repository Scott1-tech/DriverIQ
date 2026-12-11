import { describe, expect, it } from "vitest";
import { DEFAULT_RULESET as RS, newRuleVersion, validateWeights } from "./rules";
import { actionForBand, bandOf, csaTimeWeight, evaluateEvent, harshRatePenalty, scoreDriver, validateTermination } from "./scoring";
import type { FleetEvent } from "./types";

const asOf = "2026-12-01T00:00:00.000Z";
let n = 0;
const ev = (p: Partial<FleetEvent>): FleetEvent => ({
  id: `e${++n}`, companyId: "PTG", type: "violation", code: "392.2-SLLS3", source: "fmcsa", externalRef: `INSP-${n}`,
  occurredAt: "2026-10-01T00:00:00.000Z", status: "verified", driverId: "d1", attributes: { severity: 5 }, ...p,
});
const driver = { hireDate: "2024-01-01", loadCount: 200, miles: 50_000 };
const ctx = { asOf };
const pts = (e: FleetEvent) => evaluateEvent(e, RS, ctx).filter((l) => l.counted).reduce((s, l) => s + l.points, 0);

describe("Rule 1: no proof, no points", () => {
  it("event without a source record never counts", () => {
    expect(pts(ev({ externalRef: "" }))).toBe(0);
    expect(evaluateEvent(ev({ externalRef: " " }), RS, ctx)[0].reason).toBe("No proof");
  });
  it("unmatched or review-pending events never count", () => {
    expect(pts(ev({ status: "unmatched" }))).toBe(0);
    expect(pts(ev({ status: "needs_review" }))).toBe(0);
  });
});

describe("Rule 2: fault decides points", () => {
  it("only preventable accidents count", () => {
    expect(pts(ev({ type: "accident", attributes: { fault: "preventable" } }))).toBe(-20);
    expect(pts(ev({ type: "accident", attributes: { fault: "preventable", injury: true } }))).toBe(-30);
    expect(pts(ev({ type: "accident", attributes: { fault: "non_preventable", towaway: true } }))).toBe(0);
  });
  it("pending is frozen at zero", () => {
    expect(pts(ev({ type: "accident", attributes: { fault: "pending", injury: true } }))).toBe(0);
  });
});

describe("Rule 3: late loads need a cause code", () => {
  it("only driver-fault lates count", () => {
    expect(pts(ev({ type: "load", attributes: { late: true, lateCause: "driver" } }))).toBe(-3);
    for (const c of ["shipper_receiver", "breakdown", "weather", "dispatch"] as const)
      expect(pts(ev({ type: "load", attributes: { late: true, lateCause: c } }))).toBe(0);
    expect(pts(ev({ type: "load", attributes: { late: true } }))).toBe(0);
  });
});

describe("Rule 4: disputes freeze points", () => {
  it("open dispute holds at zero; won removes", () => {
    expect(pts(ev({ attributes: { severity: 7, dispute: "open", oos: true } }))).toBe(0);
    expect(pts(ev({ attributes: { severity: 7, dispute: "won" } }))).toBe(0);
    expect(pts(ev({ attributes: { severity: 7, dispute: "lost" } }))).toBeLessThan(0);
  });
});

describe("Rule 5: truck faults go to the truck", () => {
  it("equipment code lands on unit ledger, not driver", () => {
    const lines = evaluateEvent(ev({ code: "393.9", unitId: "u1", attributes: { severity: 6 } }), RS, ctx);
    expect(lines.every((l) => l.target === "unit")).toBe(true);
    const s = scoreDriver(driver, [ev({ code: "393.9", attributes: { severity: 6 } })], RS, ctx);
    expect(s.categories.compliance).toBe(100);
  });
});

describe("Rule 6: behaviour mileage-normalised vs fleet", () => {
  it("at or under fleet average costs nothing", () => {
    expect(harshRatePenalty({ harshEvents: 10, miles: 10_000, fleetRatePer1000Miles: 1 }, RS)).toBe(0);
  });
  it("one step per fleet-average over", () => {
    expect(harshRatePenalty({ harshEvents: 15, miles: 10_000, fleetRatePer1000Miles: 1 }, RS)).toBe(-1);
    expect(harshRatePenalty({ harshEvents: 30, miles: 10_000, fleetRatePer1000Miles: 1 }, RS)).toBe(-3);
  });
  it("speeding under 10 mph over is ignored; zone counts", () => {
    expect(pts(ev({ type: "safety_event", attributes: { behavior: "speeding", mphOver: 9, durationSec: 600 } }))).toBe(0);
    expect(pts(ev({ type: "safety_event", attributes: { behavior: "speeding", mphOver: 16, durationSec: 30 } }))).toBe(0);
    expect(pts(ev({ type: "safety_event", attributes: { behavior: "speeding", mphOver: 16, durationSec: 60 } }))).toBe(-2);
    expect(pts(ev({ type: "safety_event", attributes: { behavior: "speeding", mphOver: 5, zone: "school" } }))).toBe(-2);
  });
  it("camera events need reviewer confirmation", () => {
    expect(pts(ev({ type: "safety_event", attributes: { behavior: "phone" } }))).toBe(0);
    expect(pts(ev({ type: "safety_event", attributes: { behavior: "phone", reviewerConfirmed: true } }))).toBe(-5);
  });
});

describe("Rule 7: minimum data", () => {
  it("no score before 30 days or 10 loads", () => {
    const s = scoreDriver({ hireDate: "2026-11-20", loadCount: 3, miles: 2000 }, [], RS, ctx);
    expect(s.isNew).toBe(true);
    expect(s.total).toBeNull();
    expect(scoreDriver({ hireDate: "2026-11-20", loadCount: 10, miles: 2000 }, [], RS, ctx).total).toBe(100);
  });
});

describe("Rule 8: a score never terminates anyone", () => {
  it("act opens review only", () => {
    expect(actionForBand("act")).toBe("review");
  });
  it("termination needs person, written reason and second sign-off", () => {
    expect(validateTermination({}).ok).toBe(false);
    expect(validateTermination({ actorUserId: "a", reason: "short" }).ok).toBe(false);
    expect(validateTermination({ actorUserId: "a", reason: "Repeated preventable accidents", signedOffBy: "a" }).ok).toBe(false);
    expect(validateTermination({ actorUserId: "a", reason: "Repeated preventable accidents", signedOffBy: "b" })).toEqual({ ok: true });
  });
});

describe("Rule 9: explainable", () => {
  it("every counted point has a ledger line with rule + version + proof", () => {
    const events = [ev({}), ev({ type: "accident", attributes: { fault: "preventable" } }), ev({ type: "load", attributes: { late: true, lateCause: "driver" } })];
    const s = scoreDriver(driver, events, RS, ctx);
    const deducted = 100 * 3 - (s.categories.compliance + s.categories.accidents + s.categories.ontime);
    const ledgerSum = -s.ledger.filter((l) => l.counted).reduce((a, l) => a + l.points, 0);
    expect(ledgerSum).toBe(deducted);
    for (const l of s.ledger.filter((l) => l.counted)) {
      expect(l.ruleId).not.toBe("none");
      expect(l.ruleVersion).toBe(RS.version);
      expect(l.proof).toBeTruthy();
    }
  });
});

describe("Rule 10: versioned rules", () => {
  it("a change creates a new version and re-scores with it", () => {
    const v2 = newRuleVersion(RS, { weights: { compliance: 50, accidents: 20, ontime: 10, reliability: 10, behaviour: 10 } }, asOf);
    expect(v2.version).toBe(2);
    expect(RS.version).toBe(1);
    const events = [ev({ attributes: { severity: 10 } })];
    const a = scoreDriver(driver, events, RS, ctx), b = scoreDriver(driver, events, v2, ctx);
    expect(b.ruleVersion).toBe(2);
    expect(b.total).not.toBe(a.total);
  });
  it("weights must total 100", () => {
    expect(validateWeights({ compliance: 50, accidents: 30, ontime: 15, reliability: 10, behaviour: 10 })).toEqual({ ok: false, reason: expect.stringMatching(/115/) });
    expect(() => newRuleVersion(RS, { weights: { ...RS.weights, compliance: 10 } }, asOf)).toThrow();
  });
});

describe("CSA golden cases & invariants", () => {
  it("time weight", () => {
    expect(csaTimeWeight("2026-11-01", asOf)).toBe(3);
    expect(csaTimeWeight("2026-03-01", asOf)).toBe(2);
    expect(csaTimeWeight("2025-06-01", asOf)).toBe(1);
    expect(csaTimeWeight("2024-06-01", asOf)).toBe(0);
  });
  it("severity × time weight; OOS adds -15", () => {
    expect(pts(ev({ occurredAt: "2026-11-01", attributes: { severity: 5, oos: true } }))).toBe(-30);
  });
  it("clean inspection +3 but category capped at 100", () => {
    const s = scoreDriver(driver, [ev({ type: "inspection", attributes: { level: 2, violationCount: 0 } })], RS, ctx);
    expect(s.categories.compliance).toBe(100);
  });
  it("score always within 0..100 for random event sets", () => {
    for (let k = 0; k < 200; k++) {
      const events = Array.from({ length: (k % 40) + 1 }, (_, j) => ev({ attributes: { severity: ((k + j) % 10) + 1, oos: j % 3 === 0 } }));
      const s = scoreDriver(driver, events, RS, ctx);
      expect(s.total!).toBeGreaterThanOrEqual(0);
      expect(s.total!).toBeLessThanOrEqual(100);
    }
  });
  it("bands", () => {
    expect(bandOf(85, RS)).toBe("good");
    expect(bandOf(70, RS)).toBe("watch");
    expect(bandOf(69, RS)).toBe("act");
  });
});
