import { describe, expect, it } from "vitest";
import { backtest, isStale } from "./backtest";
import { DEFAULT_RULESET as RS } from "./rules";
import type { FleetEvent } from "./types";

const v = (i: number, driver: string, daysAgo: number): FleetEvent => ({ id: `v${i}`, companyId: "PTG", type: "violation", code: "395.8E", source: "fmcsa", externalRef: `I${i}`,
  occurredAt: new Date(Date.parse("2026-12-01") - daysAgo * 86_400_000).toISOString(), status: "verified", state: "TN", driverId: driver, attributes: { severity: 7 } });

describe("backtest", () => {
  const events = ["a", "b", "c", "a", "b", "c"].map((d, i) => v(i, d, 40 + i * 3));
  it("counts findings a threshold set would have opened, by month", () => {
    const r = backtest({ events, asOf: "2026-12-01T00:00:00Z" }, RS);
    expect(r.labels).toHaveLength(12);
    expect(r.rows.find((x) => x.kind === "state_hot_spot")?.total).toBeGreaterThan(0);
  });
  it("stricter thresholds open fewer findings", () => {
    const loose = backtest({ events, asOf: "2026-12-01T00:00:00Z" }, RS).rows.reduce((s, r) => s + r.total, 0);
    const strict = backtest({ events, asOf: "2026-12-01T00:00:00Z" }, { ...RS, patterns: { ...RS.patterns, stateHotSpot: { ...RS.patterns.stateHotSpot, minEvents: 50 }, driverRepeat: { ...RS.patterns.driverRepeat, minEvents: 50 }, fleetTrend: { ...RS.patterns.fleetTrend, minEvents: 50 } } }).rows.reduce((s, r) => s + r.total, 0);
    expect(strict).toBeLessThan(loose);
  });
  it("freshness targets", () => {
    expect(isStale("samsara", "2026-12-01T00:00:00Z", "2026-12-01T00:20:00Z")).toBe(true);
    expect(isStale("fmcsa", "2026-12-01T00:00:00Z", "2026-12-01T20:00:00Z")).toBe(false);
    expect(isStale("datatruck", null, "2026-12-01T00:00:00Z")).toBe(true);
  });
});
