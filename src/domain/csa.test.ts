import { describe, expect, it } from "vitest";
import { basePoints, citationEffect, countdown, csaPoints, steps, timeWeight } from "./csa";
import { CODE_LIBRARY_V1, CRASH_TYPES_V1, parseAppendixA, searchCodes } from "./codes";
import { driverTypes } from "./driverTypes";

describe("CSA points", () => {
  it("severity +2 if OOS, × time weight with 3→2→1→0 steps", () => {
    expect(basePoints(7, true)).toBe(9);
    const v = { severity: 7, oos: true, occurredAt: "2026-01-15T00:00:00Z" };
    expect(csaPoints(v, "2026-03-01T00:00:00Z")).toBe(27);
    expect(csaPoints(v, "2026-08-01T00:00:00Z")).toBe(18);
    expect(csaPoints(v, "2027-03-01T00:00:00Z")).toBe(9);
    expect(csaPoints(v, "2028-02-01T00:00:00Z")).toBe(0);
    expect(timeWeight(v.occurredAt, "2026-07-14T23:59:59Z")).toBe(3);
    expect(steps(v.occurredAt).dropOff.slice(0, 10)).toBe("2028-01-15");
  });
  it("countdown only goes down without new violations and reaches 0 at 24 months", () => {
    const c = countdown([{ severity: 5, oos: false, occurredAt: "2026-12-01T00:00:00Z" }], "2026-12-01T00:00:00Z");
    expect(c).toHaveLength(25);
    for (let i = 1; i < c.length; i++) expect(c[i].points).toBeLessThanOrEqual(c[i - 1].points);
    expect(c[24].points).toBe(0);
  });
  it("citation results", () => {
    expect(citationEffect("dismissed", "392.2").counts).toBe(false);
    expect(citationEffect("reduced", "392.2-SLLS4", "392.2-SLLS3").code).toBe("392.2-SLLS3");
    expect(citationEffect("pending", "x")).toMatchObject({ counts: true, flagged: true });
    expect(citationEffect("guilty", "x").counts).toBe(true);
  });
});

describe("code library search", () => {
  it("ignores dashes, dots, brackets and case", () => {
    expect(searchCodes(CODE_LIBRARY_V1, "3922 slls4")[0]?.code).toBe("392.2-SLLS4");
    expect(searchCodes(CODE_LIBRARY_V1, "(395.8e)")[0].code).toBe("395.8E");
    expect(searchCodes(CODE_LIBRARY_V1, "brake").map((c) => c.code)).toEqual(expect.arrayContaining(["393.47", "393.48"]));
  });
  it("crash type list has 21 types", () => expect(CRASH_TYPES_V1).toHaveLength(21));
});

describe("driver types", () => {
  const base = { violations12: 0, accidents12: 0, preventable24: 0, preventable12: 0, cleanInspections12: 2, inspections12: 2, repeatCode12: false, onTimePct: 98, severeOrOos12: 0, daysOut: 10 };
  it("tags by rule", () => {
    expect(driverTypes(base)).toEqual(["clean"]);
    expect(driverTypes({ ...base, violations12: 3 })).toContain("many_violations");
    expect(driverTypes({ ...base, preventable24: 2, accidents12: 1 })).toEqual(expect.arrayContaining(["accident_prone", "accident_clean_insp"]));
    expect(driverTypes({ ...base, onTimePct: 85, daysOut: 30 })).toEqual(expect.arrayContaining(["late", "long_out"]));
  });
});

describe("Appendix A loader", () => {
  it("parses codes, keeps our meaning, marks truck codes", () => {
    const rows = parseAppendixA('Section,Description,BASIC,Severity Weight,OOS\n393.9,"Inoperable required lamp",Vehicle Maint.,2,N\n392.2-SLLS4,Speeding 15+,Unsafe Driving,10,N\n', ["393.9"]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ code: "393.9", on: "truck", severity: 2, basic: "Vehicle Maintenance" });
    expect(rows[1].meaning).toBe(CODE_LIBRARY_V1.find((c) => c.code === "392.2-SLLS4")!.meaning);
    expect(() => parseAppendixA("a,b\n1,2", [])).toThrow();
  });
});
