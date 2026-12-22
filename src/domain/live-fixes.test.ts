/** Regression tests for defects found in the first full live run. */
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { codeGroup } from "./patterns";
import { DEFAULT_RULESET as R } from "./rules";
import { harshRatePenalty, isTruckFault, scoreDriver } from "./scoring";
import { resolveEvent } from "./pipeline";
import type { FleetEvent } from "./types";
import { datatruck } from "@/connectors/datatruck";
import { fmcsa, fmcsaDate } from "@/connectors/fmcsa";
import { packState, parseState } from "@/data/state";
import { fetchAll } from "@/db/repo";
import { getModel } from "@/data/model";
import { SAMPLE } from "@/data/dataset";
import { SYSTEM_USER } from "@/notifications/system";

const viol = (code: string) => ({ type: "violation", code }) as FleetEvent;
const ev = (o: Partial<FleetEvent>): FleetEvent => ({ id: "e", companyId: "PTG", type: "violation", source: "fmcsa", externalRef: "X", occurredAt: "2026-12-01T00:00:00Z", status: "unmatched", attributes: {}, ...o });

describe("codes", () => {
  it("groups by whole rule number", () => {
    expect(codeGroup("392.16")).not.toBe(codeGroup("392.14"));
    expect(codeGroup("392.2-SLLS3")).toBe("392.2");
    expect(codeGroup("395.8E")).toBe("395.8");
  });
  it("a truck-fault code covers its suffixes but not other rules", () => {
    const rs = { ...R, truckFaultCodes: ["393.9", "393.75"] };
    expect(["393.9TS", "393.9(a)", "393.75A3"].map((c) => isTruckFault(viol(c), rs))).toEqual([true, true, true]);
    expect(isTruckFault(viol("393.95"), rs)).toBe(false);
  });
});

describe("harsh braking uses the same months for events and miles", () => {
  it("a driver at the fleet average loses nothing; at double, one step or more", () => {
    const base = { hireDate: "2020-01-01", loadCount: 100, miles: 120_000 }; // 60,000 mi in 6 months
    const events = (n: number) => Array.from({ length: n }, (_, i) => ev({ id: `h${i}`, type: "safety_event", source: "samsara", status: "verified", attributes: { behavior: "harsh_brake" } }));
    const at = (n: number) => scoreDriver(base, events(n), R, { asOf: "2026-12-11T00:00:00Z", fleetHarshPer1k: 0.1 }).categories.behaviour;
    expect(at(6)).toBe(100);
    expect(at(12)).toBeLessThan(100);
    expect(harshRatePenalty({ harshEvents: 5, miles: 0, fleetRatePer1000Miles: 1 }, R)).toBe(0);
  });
});

describe("matching", () => {
  const units = [{ id: "u1", number: "1003", vin: "1ABC" }];
  it("a truck fault lands on the truck without needing a driver", () => {
    const u = resolveEvent(ev({ attributes: { matchHints: { vin: "1abc" } } }), [], units, [], { truckFault: true });
    expect(u).toMatchObject({ unitId: "u1", status: "verified" }); expect(u.driverId).toBeUndefined();
  });
  it("the same record about a driver still waits for a person", () => {
    expect(resolveEvent(ev({ attributes: { matchHints: { vin: "1ABC" } } }), [], units, []).status).toBe("unmatched");
  });
});

describe("DataTruck", () => {
  it("keeps reading loads on later runs, and only for the company whose token it is", async () => {
    vi.stubEnv("DATATRUCK_BASE_URL", "http://x"); vi.stubEnv("DATATRUCK_API_TOKEN", "t");
    let cursor: string | undefined;
    const f = (async (u: string) => Response.json(String(u).includes("page=1") ? [{ id: 1 }] : [])) as never;
    const run = async () => { const got: string[] = []; for await (const r of datatruck.pull({ companyId: "PTG", cursor, fetch: f, saveCursor: async (c) => { cursor = c; } })) got.push(r.externalId); return got; };
    expect(await run()).toEqual(["loads:1", "claims:1"]); expect(await run()).toEqual(["loads:1", "claims:1"]);
    expect(datatruck.companies!()).toEqual(["PTG"]);
    vi.unstubAllEnvs();
  });
});

describe("FMCSA", () => {
  it("reads both date formats", () => { expect(fmcsaDate("20261201")).toBe("2026-12-01T00:00:00.000Z"); expect(fmcsaDate("2026-12-01T00:00:00.000")).toMatch(/^2026-12-01/); });
  it("asks for violations and trucks in batches, not per inspection", async () => {
    let calls = 0;
    const f = (async (u: string) => { calls++; return Response.json(String(u).includes("fx4q-ay7w") ? Array.from({ length: 150 }, (_, i) => ({ inspection_id: String(i) })) : String(u).includes("876r-jsdb") ? [{ inspection_id: "7" }] : []); }) as never;
    const got = []; for await (const r of fmcsa.pull({ companyId: "PTG", fetch: f })) got.push(r);
    expect(got).toHaveLength(150); expect(calls).toBe(5);
    expect((got[7].payload as { violations: unknown[] }).violations.length).toBeGreaterThan(0);
  });
});

describe("storage", () => {
  it("reads past Supabase's 1,000-row limit", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i);
    expect(await fetchAll<number>(async (a, b) => ({ data: rows.slice(a, b + 1), error: null }))).toHaveLength(2500);
  });
  it("the demo cookie fits a saved ruleset, and round-trips", () => {
    const s = { ...parseState(), rules: R }; const packed = packState(s)!;
    expect(packed.length).toBeLessThan(3900); expect(parseState(packed).rules).toEqual(R);
  });
});

describe("alerts", () => {
  const today = "2026-12-11";
  it("warns about an expired CDL, not only one about to expire", () => {
    const ds = { ...SAMPLE, drivers: SAMPLE.drivers.map((d, i) => (i ? d : { ...d, cdlExpires: "2026-12-01" })) };
    const m = getModel({ ...parseState(), done: ["x-" + today] }, SYSTEM_USER, ds);
    expect(m.alerts.find((a) => a.title === "CDL expired")).toMatchObject({ urgency: "act_now", big: "10" });
  });
  it("a driver's score doesn't depend on which companies the viewer can see", () => {
    const score = (companies: ("PTG" | "OSY")[]) => getModel(parseState(), { id: "u", name: "u", memberships: companies.map((company) => ({ company, role: "viewer" })) }, SAMPLE).drivers.filter((d) => d.companyId === "PTG").map((d) => d.score);
    expect(score(["PTG"])).toEqual(score(["PTG", "OSY"]));
  });
});
