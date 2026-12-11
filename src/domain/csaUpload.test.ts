import { describe, expect, it } from "vitest";
import { parseCsaCsv } from "./csaUpload";
describe("FMCSA Portal CSV", () => {
  it("parses BASIC rows, hidden values → null", () => {
    const rows = parseCsaCsv('﻿BASIC,Measure,Percentile,Intervention Threshold,Run Date\nUnsafe Driving,2.1,72%,65%,11/28/2026\n"HOS Compliance",0.4,,65,11/28/2026\nTotal,,,,', "2026-12-01");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ basic: "Unsafe Driving", percentile: 72, threshold: 65, runDate: "2026-11-28" });
    expect(rows[1]).toMatchObject({ basic: "Hours of Service", percentile: null });
  });
  it("rejects files without the needed columns", () => expect(() => parseCsaCsv("a,b\n1,2", "2026-12-01")).toThrow());
});
