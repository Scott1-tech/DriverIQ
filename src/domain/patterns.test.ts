import { describe, expect, it } from "vitest";
import { DEFAULT_RULESET as RS } from "./rules";
import { FindingStore, driverRepeats, fingerprint, groupsForEvent, previewFindings, stateHotSpots, truckRepeats, type Candidate } from "./patterns";
import type { FleetEvent } from "./types";

const asOf = "2026-12-01T00:00:00.000Z";
let n = 0;
const v = (p: Partial<FleetEvent>): FleetEvent => ({ id: `v${++n}`, companyId: "PTG", type: "violation", code: "395.8E", source: "fmcsa", externalRef: `I${n}`,
  occurredAt: "2026-11-01T00:00:00.000Z", status: "verified", state: "TX", driverId: "d1", attributes: { severity: 5 }, ...p });

describe("pattern rules", () => {
  it("state hot spot needs ≥5 events from ≥3 drivers", () => {
    const evs = ["d1", "d2", "d3", "d1", "d2"].map((d) => v({ driverId: d }));
    expect(stateHotSpots({ events: evs, asOf }, RS)[0].firing).toBe(true);
    expect(stateHotSpots({ events: evs.slice(0, 4), asOf }, RS)[0].firing).toBe(false);
    expect(stateHotSpots({ events: ["d1", "d1", "d1", "d2", "d2"].map((d) => v({ driverId: d })), asOf }, RS)[0].firing).toBe(false);
  });
  it("state hot spot precision guard: rate ≥2× fleet rate", () => {
    const evs = ["d1", "d2", "d3", "d1", "d2"].map((d) => v({ driverId: d }));
    const elsewhere = Array.from({ length: 5 }, (_, i) => v({ state: "CA", driverId: `x${i}` }));
    // TX has same rate as CA → not 2× fleet
    expect(stateHotSpots({ events: [...evs, ...elsewhere], asOf, inspectionsByState: { TX: 100, CA: 100 } }, RS).find((c) => c.keys.state === "TX")!.firing).toBe(false);
    expect(stateHotSpots({ events: [...evs, ...elsewhere.slice(0, 1)], asOf, inspectionsByState: { TX: 20, CA: 500 } }, RS).find((c) => c.keys.state === "TX")!.firing).toBe(true);
  });
  it("truck repeat: equipment codes only, quiet after closed work order", () => {
    const evs = ["d1", "d2", "d1"].map((d) => v({ code: "393.9", unitId: "u1", driverId: d }));
    expect(truckRepeats({ events: evs, asOf }, RS)[0].firing).toBe(true);
    expect(truckRepeats({ events: evs, asOf, workOrdersClosed: { u1: "2026-11-15T00:00:00Z" } }, RS)[0].firing).toBe(false);
    expect(truckRepeats({ events: evs.map((e) => ({ ...e, code: "395.8E" })), asOf }, RS)).toHaveLength(0);
  });
  it("driver repeat ignores unverified", () => {
    expect(driverRepeats({ events: [v({}), v({}), v({ status: "needs_review" })], asOf }, RS)[0].firing).toBe(false); // two count: below 3
    expect(driverRepeats({ events: [v({}), v({}), v({})], asOf }, RS)[0].firing).toBe(true);
  });
  it("instant run touches only the event's groups", () => {
    expect(groupsForEvent(v({ code: "393.9", unitId: "u9" }), RS)).toEqual(
      expect.arrayContaining(["state_hot_spot|393.9|TX", "truck_repeat|393.9|u9", "fleet_trend|393.9|PTG"]),
    );
  });
});

describe("precision guards", () => {
  const cand = (count: number, firing = true): Candidate => ({ kind: "state_hot_spot", keys: { code: "x", state: "TX" }, eventIds: Array.from({ length: count }, (_, i) => `e${i}`), count, firing });

  it("fingerprint = pattern + keys + version; new events update, never duplicate", () => {
    const s = new FindingStore(RS);
    s.apply(cand(5), asOf); s.apply(cand(6), asOf); s.apply(cand(7), asOf);
    expect(s.all()).toHaveLength(1);
    expect(s.all()[0].eventIds).toHaveLength(7);
    expect(fingerprint(cand(1), 1)).not.toBe(fingerprint(cand(1), 2));
  });
  it("re-alerts only when count grows by a step", () => {
    const s = new FindingStore(RS);
    expect(s.apply(cand(5), asOf).alert).toBe(true);
    expect(s.apply(cand(7), asOf).alert).toBe(false);
    expect(s.apply(cand(8), asOf).alert).toBe(true);
  });
  it("cooldown: reopens within 14 days only past old peak", () => {
    const s = new FindingStore(RS);
    s.apply(cand(6), asOf);
    const fp = s.all()[0].fingerprint;
    s.setState(fp, "resolved", asOf);
    expect(s.apply(cand(6), "2026-12-05T00:00:00Z").alert).toBe(false);
    expect(s.apply(cand(7), "2026-12-05T00:00:00Z").alert).toBe(true);
    expect(s.get(fp)!.state).toBe("open");
  });
  it("auto-resolves when count drops below threshold", () => {
    const s = new FindingStore(RS);
    s.apply(cand(5), asOf);
    s.apply(cand(4, false), asOf);
    expect(s.all()[0].state).toBe("resolved");
  });
  it("not-useful feedback feeds the false-alarm rate", () => {
    const s = new FindingStore(RS);
    s.apply(cand(5), asOf);
    s.markNotUseful(s.all()[0].fingerprint);
    expect(s.falseAlarmRates().state_hot_spot).toBe(1);
  });
  it("settings preview counts findings a threshold would open", () => {
    const evs = ["d1", "d2", "d3", "d4", "d5", "d6"].map((d, i) => v({ driverId: d, occurredAt: new Date(Date.parse(asOf) - i * 5 * 86400000).toISOString() }));
    const loose = previewFindings({ events: evs, asOf }, RS);
    const strict = previewFindings({ events: evs, asOf }, { ...RS, patterns: { ...RS.patterns, stateHotSpot: { ...RS.patterns.stateHotSpot, minEvents: 50 } } });
    expect(strict).toBeGreaterThanOrEqual(0);
    expect(loose - strict).toBe(1); // exactly the hot spot the stricter threshold suppresses
  });
});
