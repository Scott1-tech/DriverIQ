import { describe, expect, it } from "vitest";
import { explainEvent, explainFinding, explainLine, nextChange, openDecision, shortDate, type FindingNames } from "./explain";
import { fingerprint, truckRepeats, driverRepeats, csaLines, type Candidate, type Finding } from "./patterns";
import { DEFAULT_RULESET as RS } from "./rules";
import { evaluateEvent } from "./scoring";
import { hasDate, smallThings, type SmallThingInputs } from "./smallThings";
import type { FleetEvent } from "./types";

const asOf = "2026-12-11T12:00:00.000Z";
let n = 0;
const ev = (p: Partial<FleetEvent>): FleetEvent => ({ id: `e${++n}`, companyId: "PTG", type: "violation", source: "fmcsa", externalRef: `TX${n}`, occurredAt: "2026-08-28T10:00:00.000Z", state: "TX", driverId: "d1", unitId: "u1", status: "verified", ...p, attributes: { ...p.attributes } });
const text = (e: FleetEvent) => Object.fromEntries(explainEvent(e, RS, asOf, { title: e.attributes.title ?? "False log", driver: "Victor Baker", truck: "1128" }).map((f) => [f.label, f.text]));
const names: FindingNames = { asOf, driver: (x) => ({ d1: "Ann", d2: "Bob", d3: "Cy" })[x] ?? x, truck: () => "1003", code: (c) => ({ "393.47": "Brake lining", "395.8E": "False log" })[c] ?? c, csaLine: () => 65, score: () => ({ before: 77, now: 56 }) };
const finding = (c: Candidate): Finding => ({ ...c, fingerprint: fingerprint(c, 1), ruleVersion: 1, state: "open", peak: c.count, lastAlertCount: c.count, openedAt: asOf });

describe("explaining one event", () => {
  it("shows how violation points are made and when they drop", () => {
    const e = ev({ code: "395.8E", attributes: { severity: 7 } }), t = text(e);
    expect(t["Why it counts"]).toBe("Severity 7 × 3 because it is under 6 months old.");
    expect(t["What it costs"]).toBe("−21 for Victor Baker.");
    expect(nextChange(e, RS, asOf)).toMatchObject({ points: -14 });
    expect(nextChange(e, RS, asOf)!.at.slice(0, 10)).toBe("2027-02-27");
    expect(t["When it changes"]).toBe("Becomes −14 on Feb 27, 2027.");
  });
  it("says a truck fault costs the driver nothing", () => {
    const t = text(ev({ code: "393.47", attributes: { severity: 4, title: "Brake lining" } }));
    expect(t["Whose fault"]).toBe("The truck (1128). Victor Baker loses no points.");
    expect(t["What it costs"]).toBe("−12 on the truck. Nothing for the driver.");
  });
  it("explains every reason for not counting in words, never the internal shorthand", () => {
    const cases: FleetEvent[] = [
      ev({ externalRef: "" }), ev({ status: "needs_review" }), ev({ status: "voided" }), ev({ code: "395.8E", attributes: { dispute: "open" } }), ev({ code: "395.8E", attributes: { dispute: "won" } }),
      ev({ code: "395.8E", occurredAt: "2024-01-01T00:00:00Z" }), ev({ type: "inspection", attributes: { level: 1, violationCount: 2 } }), ev({ type: "inspection", attributes: { level: 4 } }), ev({ type: "accident", attributes: { fault: "pending" } }), ev({ type: "accident", attributes: { fault: "non_preventable" } }),
      ev({ type: "claim" }), ev({ type: "load", attributes: { late: true } }), ev({ type: "load", attributes: { late: true, lateCause: "weather" } }), ev({ type: "refusal", attributes: { approvedReason: true } }), ev({ type: "mvr_item" }),
      ev({ type: "safety_event", attributes: { behavior: "speeding", mphOver: 5 } }), ev({ type: "safety_event", attributes: { behavior: "speeding", mphOver: 12 } }), ev({ type: "safety_event", attributes: { behavior: "phone" } }), ev({ type: "safety_event", attributes: { behavior: "harsh_brake" } }),
    ];
    for (const e of cases) for (const l of evaluateEvent(e, RS, { asOf })) {
      expect(l.counted).toBe(false);
      const why = explainLine(l, e, RS, asOf);
      expect(why, l.reason).not.toBe(l.reason);
      expect(why.length, l.reason).toBeGreaterThan(15);
    }
  });
  it("names the decision a person still has to make", () => {
    expect(openDecision(ev({ type: "load", attributes: { late: true } }))?.tab).toBe("late");
    expect(openDecision(ev({ type: "accident" }))?.tab).toBe("fault");
    expect(openDecision(ev({ code: "395.8E" }))).toBeNull();
    expect(openDecision(ev({ type: "load", status: "voided", attributes: { late: true } }))).toBeNull();
  });
  it("adds the year only when it is not this year", () => { expect(shortDate("2026-08-28", asOf)).toBe("Aug 28"); expect(shortDate("2027-02-01", asOf)).toBe("Feb 1, 2027"); });
});

describe("explaining a pattern", () => {
  const brake = (at: string, d: string) => ev({ code: "393.47", occurredAt: at, driverId: d, attributes: { severity: 4 } });
  it("a repeat truck fault: the numbers are the real ones", () => {
    const evs = [brake("2026-10-21T10:00:00Z", "d1"), brake("2026-11-11T10:00:00Z", "d2"), brake("2026-12-01T10:00:00Z", "d3")];
    const x = explainFinding(finding(truckRepeats({ events: evs, asOf }, RS)[0]), evs, RS, names), t = Object.fromEntries(x.facts.map((f) => [f.label, f.text]));
    expect(x.headline).toBe("Truck 1003: Brake lining, 3 times");
    expect(t["What happened"]).toContain("Oct 21, Nov 11 and Dec 1");
    expect(t["Why it was flagged"]).toContain("3 in 41 days with 3 drivers");
    expect(t["What it costs"]).toContain("−36 on the truck");
    expect(t["When it clears"]).toContain("Jan 19, 2027"); // Oct 21 + 90 days leaves two
  });
  it("two violations on one inspection are called out as a possible duplicate", () => {
    const evs = [1, 2].map(() => ev({ code: "395.8E", externalRef: "TXSAME", attributes: { severity: 7 } }));
    expect(explainFinding(finding(driverRepeats({ events: evs, asOf }, RS)[0]), evs, RS, names).why).toBe("2 violations in 1 inspection. Check it isn't a duplicate.");
  });
  it("CSA at the line is not described as below it", () => {
    const c = csaLines({ events: [], asOf, csa: [{ company: "OSY", basic: "Hours of Service", percentile: 65, threshold: 65 }] }, RS)[0];
    expect(explainFinding(finding(c), [], RS, names).why).toBe("At or over the FMCSA alert line of 65%.");
  });
});

describe("small things", () => {
  const base: SmallThingInputs = { events: [], drivers: [{ id: "d1", companyId: "PTG", name: "Ann", cdlExpires: "2028-01-01", medExpires: "2028-01-01" }], truck: () => "1128", code: (c) => c, handledTrucks: new Set(), asOf };
  const run = (p: Partial<SmallThingInputs>) => smallThings({ ...base, ...p }, RS).map((x) => x.kind);
  const tire = (at: string) => ev({ code: "393.75", occurredAt: at, attributes: { severity: 8 } });
  it("lists unchecked events, missing causes and duplicates", () => {
    expect(run({ events: [ev({ type: "safety_event", attributes: { behavior: "phone" } }), ev({ type: "load", attributes: { late: true } }), ...[1, 2].map(() => ev({ code: "395.8E", externalRef: "A1" }))] }).sort()).toEqual(["cause", "confirm", "duplicate"]);
  });
  it("a won dispute or an old violation is not a duplicate worth checking", () => {
    expect(run({ events: [ev({ code: "395.8E", externalRef: "A2" }), ev({ code: "395.8E", externalRef: "A2", attributes: { dispute: "won" } })] })).toEqual([]);
    expect(run({ events: [1, 2].map(() => ev({ code: "395.8E", externalRef: "A3", occurredAt: "2024-01-01T00:00:00Z" })) })).toEqual([]);
  });
  it("a truck shows up one step before its alert, not earlier, and not once handled", () => {
    const two = [tire("2026-11-01T00:00:00Z"), tire("2026-11-20T00:00:00Z")];
    expect(run({ events: two.slice(1) })).toEqual([]);
    expect(run({ events: two })).toEqual(["truck"]);
    expect(run({ events: two, handledTrucks: new Set(["u1|393.75"]) })).toEqual([]);
  });
  it("a missing expiry date is reported instead of hidden", () => {
    expect(hasDate("2099-01-01")).toBe(false);
    expect(smallThings({ ...base, drivers: [{ ...base.drivers[0], medExpires: "2099-01-01" }] }, RS)[0].title).toBe("Ann: no medical card expiry date");
  });
});
