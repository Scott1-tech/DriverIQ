import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { findCompany, parseDay, parseRoster, planAssignments, planRoster, type DriverRecord } from "./roster";
import { COMPANIES } from "./types";

const opts = { allowed: [...COMPANIES], today: "2026-12-22" };
const read = (csv: string, o = {}) => parseRoster(parseCsv(csv), { ...opts, ...o });
const deps = { hash: (c: string, s: string) => `${c}|${s}`, newId: () => "new", unitId: (_: string, t: string) => (t === "1003" ? "u1003" : t === "1004" ? "u1004" : undefined) };
const rec = (o: Partial<DriverRecord>): DriverRecord => ({ id: "d1", company_id: "PTG", full_name: "Jane Roe", cdl_hash: "A12345|TX", cdl_last4: "2345", cdl_state: "TX", hire_date: "2024-01-05", cdl_expires: "2027-01-01", med_expires: null, phone: "555", current_unit_id: "u1003", loads_12m: 9, miles_12m: 10, ...o });

describe("csv", () => {
  it("handles quotes, line breaks, BOM, semicolons and tabs", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n')).toEqual([["a", "b"], ['x, "y"', "1\n2"]]);
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]); expect(parseCsv("a\tb")).toEqual([["a", "b"]]);
  });
});

describe("reading the list", () => {
  it("understands common headers, a title line, Last-comma-First, and US dates", () => {
    const r = read('PTG drivers,,,,,\nDriver Name,Carrier,License #,License State,Hired,Unit #,Notes\n"Roe, Jane",Premier Trucking Group Inc,A-123 45,tx,1/5/2024,#1003,hi\n');
    expect(r.problems).toEqual([]); expect(r.ignored).toEqual(["Notes"]);
    expect(r.rows[0]).toMatchObject({ line: 3, name: "Jane Roe", companyId: "PTG", cdl: "A12345", cdlState: "TX", hireDate: "2024-01-05", truck: "1003" });
  });
  it("keeps Jr./Sr. and joins first + last name columns", () => {
    expect(read('Name,Company,Hire date\n"John Doe, Jr",OSY,2024-01-01').rows[0].name).toBe("John Doe, Jr");
    expect(read("First name,Last name,Company,Hire date\nJohn,Doe,OSY,2024-01-01").rows[0].name).toBe("John Doe");
  });
  it("skips bad lines with a reason and keeps the good ones", () => {
    const r = read("Name,Company,CDL,CDL state,Hire date\nGood One,PTG,A12345,TX,2024-01-01\nBad Date,PTG,,,31/31/2024\nNo Co,XYZ,,,2024-01-01\nNo State,PTG,B12345,,2024-01-01\nTwice,PTG,A12345,TX,2024-01-01\nFuture,PTG,,,2027-05-05\n");
    expect(r.rows.map((x) => x.name)).toEqual(["Good One"]);
    expect(r.problems.map((p) => [p.line, p.message])).toEqual([[3, "hire date “31/31/2024” is not a date"], [4, "unknown company “XYZ”"], [5, "CDL state is missing"], [6, "same driver as line 2"], [7, "hire date is in the future"]]);
  });
  it("a manager can only upload for their own company", () => {
    expect(read("Name,Company,Hire date\nJohn Doe,OSY,2024-01-01", { allowed: ["PTG"] }).problems[0].message).toMatch(/can't add drivers to OSY/);
  });
  it("says which column is missing", () => {
    expect(() => read("a,b\n1,2")).toThrow(/Name/); expect(() => read("Name,Company\nx,y")).toThrow(/Hire date/); expect(() => read("Name,Hire date\nx,y")).toThrow(/Company/);
  });
  it("dates and companies", () => {
    expect(parseDay(new Date("2024-02-29T00:00:00Z"))).toBe("2024-02-29"); expect(parseDay("2/30/2024")).toBeNull(); expect(parseDay("12/1/26")).toBe("2026-12-01"); expect(parseDay("")).toBeUndefined();
    expect(findCompany("3866068")).toBe("OSY"); expect(findCompany("g1")).toBe("G1"); expect(findCompany("nope")).toBeUndefined();
  });
});

describe("comparing with the database", () => {
  const head = "Name,Company,CDL,CDL state,Hire date,Truck,Truck since,Phone\n";
  const plan = (line: string, have: DriverRecord[]) => planRoster(read(head + line).rows, have, deps);
  it("the same list twice changes nothing, and blank cells erase nothing", () => {
    const p = plan("Jane Roe,PTG,A12345,TX,2024-01-05,1003,,", [rec({})]).planned[0];
    expect(p.status).toBe("same"); expect(p.record).toMatchObject({ phone: "555", cdl_expires: "2027-01-01", loads_12m: 9 });
  });
  it("finds the driver by CDL even when the name changed", () => { expect(plan("Jane Smith,PTG,A12345,TX,2024-01-05,,,", [rec({})]).planned[0]).toMatchObject({ status: "update", record: { id: "d1", full_name: "Jane Smith" } }); });
  it("never moves a driver out of another company", () => { const r = plan("Jane Roe,PTG,A12345,TX,2024-01-05,,,", [rec({ company_id: "OSY" })]); expect(r.planned).toEqual([]); expect(r.problems[0].message).toMatch(/another company/); });
  it("same name with a different CDL is a separate person, with a note", () => { expect(plan("Jane Roe,PTG,Z99999,TX,2024-01-05,,,", [rec({})]).planned[0]).toMatchObject({ status: "new", note: expect.stringMatching(/different CDL/) }); });
  it("changing trucks ends the old one; uploading again adds nothing", () => {
    const { planned } = plan("Jane Roe,PTG,A12345,TX,2024-01-05,1004,2026-06-01,", [rec({})]);
    const old = { id: "a1", driver_id: "d1", unit_id: "u1003", starts_at: "2025-01-01T00:00:00Z" };
    expect(planAssignments(planned, [old])).toEqual({ add: [{ company_id: "PTG", driver_id: "d1", unit_id: "u1004", starts_at: "2026-06-01T00:00:00.000Z" }], end: [{ id: "a1", ends_at: "2026-06-01T00:00:00.000Z" }] });
    expect(planAssignments(planned, [{ ...old, unit_id: "u1004" }])).toEqual({ add: [], end: [] });
  });
});

describe("a driver who left", () => {
  it("is skipped with the reason, never quietly put back to work", () => {
    const { rows } = read("Name,Company,Hire date,CDL,CDL state\nJane Roe,PTG,2024-01-05,A12345,TX\n");
    const p = planRoster(rows, [rec({})], { ...deps, leftOn: (id) => (id === "d1" ? "2026-11-30" : undefined) });
    expect(p.planned).toEqual([]);
    expect(p.problems[0].message).toContain("marked as left on 2026-11-30");
  });
});
