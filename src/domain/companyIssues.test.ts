import { describe, expect, it } from "vitest";
import { companyIssues, type CompanyIssueInputs } from "./companyIssues";
import type { FleetEvent } from "./types";

const asOf = "2026-12-01T00:00:00Z";
const base: CompanyIssueInputs = { company: "OSY", asOf, csa: [], driversInAct: 0, driversInActLastMonth: 0, events: [], onTimeThisMonth: 98, onTimeLastMonth: 97 };
let n = 0;
const ev = (p: Partial<FleetEvent>): FleetEvent => ({ id: `e${++n}`, companyId: "OSY", type: "safety_event", source: "samsara", externalRef: `s${n}`, occurredAt: "2026-11-20T00:00:00Z", status: "verified", attributes: {}, ...p });
const daysAgo = (d: number) => new Date(Date.parse(asOf) - d * 86_400_000).toISOString();

describe("company issues", () => {
  it("nothing wrong → no issues", () => expect(companyIssues(base)).toEqual([]));
  it("CSA over the line is ACT NOW; within 5 points is THIS WEEK; further away is nothing", () => {
    const r = companyIssues({ ...base, csa: [{ basic: "Unsafe Driving", percentile: 72, threshold: 65 }, { basic: "Hours of Service", percentile: 61, threshold: 65 }, { basic: "Driver Fitness", percentile: 50, threshold: 80 }, { basic: "Crash Indicator", percentile: null, threshold: 65 }] });
    expect(r.map((x) => [x.urgency, x.title])).toEqual([["act_now", "Unsafe Driving over the alert line"], ["this_week", "Hours of Service near the alert line"]]);
  });
  it("drivers in Act is ACT NOW with the change vs last month", () => {
    const [i] = companyIssues({ ...base, driversInAct: 3, driversInActLastMonth: 2 });
    expect(i).toMatchObject({ urgency: "act_now", title: "3 drivers in Act", change: "+1 vs last month" });
  });
  it("speeding 15+ fires only when rising and at least 3 in 30 days", () => {
    const s = (d: number, mph = 16) => ev({ attributes: { behavior: "speeding", mphOver: mph }, occurredAt: daysAgo(d) });
    expect(companyIssues({ ...base, events: [s(1), s(2), s(3), s(40)] })[0]?.title).toBe("Speeding 15+ is rising");
    expect(companyIssues({ ...base, events: [s(1), s(2)] })).toHaveLength(0);
    expect(companyIssues({ ...base, events: [s(1), s(2), s(3), s(31), s(32), s(33)] })).toHaveLength(0); // not rising
    expect(companyIssues({ ...base, events: [s(1, 12), s(2, 12), s(3, 12)] })).toHaveLength(0); // under 15 mph over
  });
  it("on-time under 95% and pending accidents are THIS WEEK; ACT NOW always sorts first", () => {
    const r = companyIssues({ ...base, onTimeThisMonth: 93.4, driversInAct: 1, events: [ev({ type: "accident", attributes: { fault: "pending" } })] });
    expect(r.map((x) => x.urgency)).toEqual(["act_now", "this_week", "this_week"]);
    expect(r[1]).toMatchObject({ title: "On-time is below target", change: "-3.6 vs last month" });
    expect(r[2].big).toBe("1");
  });
});
