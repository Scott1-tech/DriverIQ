import { describe, expect, it } from "vitest";
import { companyRecords, questions } from "./explain";
import type { FleetEvent } from "./types";
import { cleanTruckNumber, learnVins } from "./trucks";

describe("truck numbers written by officers", () => {
  it.each([["227", "227"], ["UNIT 1260", "1260"], ["TRK1260", "1260"], ["WHT/218", "218"], ["300 - WHI", "300"], ["205WHT", "205"], ["UNIT-919", "919"], ["001", "001"], ["T1003", "T1003"], ["WHT", undefined], ["", undefined], [undefined, undefined]])("%s → %s", (a, b) => expect(cleanTruckNumber(a)).toBe(b));
});
describe("learnVins", () => {
  const units = [{ id: "a", number: "227" }, { id: "b", number: "301" }];
  const ev = (externalRef: string, vin: string, unitNumber?: string) => ({ externalRef, attributes: { matchHints: { vin, unitNumber } } });
  it("links a VIN to the truck it is written with most often", () => {
    const m = learnVins([ev("1", "V1", "227"), ev("2", "V1", "227"), ev("3", "V1", "301"), ev("4", "V1")], units);
    expect(m.get("V1")).toBe("a");
  });
  it("leaves out a tie and trucks we don't have", () => {
    const m = learnVins([ev("1", "V1", "227"), ev("2", "V1", "301"), ev("3", "V2", "999")], units);
    expect(m.size).toBe(0);
  });
});
describe("questions", () => {
  it("asks once per inspection and once per other record", () => {
    const e = (id: string, externalRef: string, companyId = "PTG") => ({ id, externalRef, companyId, source: "fmcsa", type: "violation", status: "unmatched", occurredAt: "2026-01-01", attributes: {} }) as FleetEvent;
    expect(questions([e("1", "A"), e("2", "A"), e("3", "B"), e("4", "A", "OSY")]).map((q) => q.map((x) => x.id))).toEqual([["1", "2"], ["3"], ["4"]]);
  });
});
describe("companyRecords", () => {
  const e = (id: string, status: string, source = "fmcsa", type = "violation") => ({ id, status, source, type, driverId: "guess", companyId: "PTG", externalRef: id, occurredAt: "2026-01-01", attributes: {} }) as FleetEvent;
  it("counts waiting FMCSA records for the company without a driver, and nothing else that waits", () => {
    const r = companyRecords([e("ok", "verified"), e("w", "unmatched"), e("g", "needs_review", "fmcsa", "inspection"), e("x", "voided"), e("load", "unmatched", "datatruck", "load")]);
    expect(r.map((x) => [x.id, x.driverId])).toEqual([["ok", "guess"], ["w", undefined], ["g", undefined]]);
  });
});
