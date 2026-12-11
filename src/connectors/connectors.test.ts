import { describe, expect, it } from "vitest";
import { normalizeBasics, normalizeViolation } from "./fmcsa";
import { normalizeLoad, authHeaders } from "./datatruck";
import { normalizeMvr } from "./sambasafety";
import { getJson, redact } from "./http";
import { CARRIERS } from "@/domain/companies";

describe("FMCSA", () => {
  const sample = { content: [
    { basic: { basicsType: { basicsShortDesc: "Unsafe Driving" }, basicsPercentile: "72", basicsViolationThreshold: "65", basicsRunDate: "2026-11-28" } },
    { basic: { basicsType: { basicsShortDesc: "Vehicle Maint." }, basicsPercentile: "Not Public", basicsViolationThreshold: "80" } },
    { basic: { basicsType: { basicsShortDesc: "Crash Indicator" }, basicsViolationThreshold: "65" } },
  ] };
  it("maps BASICs, keeps hidden percentiles null", () => {
    const rows = normalizeBasics("PTG", sample);
    expect(rows[0]).toMatchObject({ basic: "Unsafe Driving", percentile: 72, threshold: 65, status: "ok" });
    expect(rows[1]).toMatchObject({ basic: "Vehicle Maintenance", percentile: null, status: "not_public" });
    expect(rows[2].status).toBe("no_data");
  });
  it("rejects malformed payloads (quarantine)", () => expect(() => normalizeBasics("PTG", { content: "x" })).toThrow());
  it("violations arrive unmatched (no driver names in FMCSA data)", () => {
    const e = normalizeViolation("OSY", { inspection_id: "TX123", viol_code: "393.9", insp_date: "2026-10-01", report_state: "TX", oos: "N" })!;
    expect(e).toMatchObject({ status: "unmatched", code: "393.9", externalRef: "TX123", state: "TX" });
    expect(e.driverId).toBeUndefined();
    expect(normalizeViolation("OSY", { viol_code: "1" })).toBeNull();
  });
  it("carriers carry the real DOT numbers", () => expect(CARRIERS.PTG.dot).toBe("3688109"));
});

describe("DataTruck", () => {
  it("late = actual > appointment + 15 min; missing cause goes to review", () => {
    const [e] = normalizeLoad("PTG", { id: 9, delivery_appointment: "2026-10-01T10:00:00Z", delivery_actual: "2026-10-01T11:00:00Z" });
    expect(e).toMatchObject({ type: "load", externalRef: "LD-9", attributes: { late: true, lateCause: undefined } });
    expect(normalizeLoad("PTG", { id: 1, delivery_appointment: "2026-10-01T10:00:00Z", delivery_actual: "2026-10-01T10:10:00Z" })).toHaveLength(0);
  });
  it("auth scheme configurable", () => {
    expect(authHeaders("t")).toEqual({ Authorization: "Bearer t" });
    expect(authHeaders("t", "header:X-Api-Key")).toEqual({ "X-Api-Key": "t" });
  });
});

describe("SambaSafety", () => {
  it("MVR items are never pre-verified", () => {
    const e = normalizeMvr("RMR", { id: "1", violationDate: "2026-09-01", description: "DUI" });
    expect(e.attributes).toMatchObject({ mvrSeverity: "major", mvrVerified: false });
  });
});

describe("http", () => {
  it("retries 429 with Retry-After then succeeds; secrets redacted", async () => {
    let n = 0;
    const f = (async () => (++n < 2 ? new Response("", { status: 429, headers: { "retry-after": "0.01" } }) : Response.json({ ok: 1 }))) as typeof fetch;
    expect(await getJson("https://x.test/a", {}, f)).toEqual({ ok: 1 });
    expect(redact("https://x/y?webKey=abc&a=1")).toBe("https://x/y?webKey=***&a=1");
  });
});
