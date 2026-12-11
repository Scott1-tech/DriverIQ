import { describe, expect, it } from "vitest";
import { normalizeBasics, normalizeViolation, normalizeInspection, verifyCarrier, asDot, asMc } from "./fmcsa";
import { normalizeLoad, normalizeClaim, authHeaders, datatruck } from "./datatruck";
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

import { createHmac } from "node:crypto";
import { normalizeSafetyEvent, verifySamsaraSignature } from "./samsara";
describe("Samsara", () => {
  const secret = Buffer.from("topsecret").toString("base64");
  it("verifies Webhooks 2.0 signature and rejects tampering / stale", () => {
    const body = '{"x":1}', ts = "1765000000";
    const sig = "v1=" + createHmac("sha256", Buffer.from(secret, "base64")).update(`v1:${ts}:${body}`).digest("hex");
    expect(verifySamsaraSignature(body, ts, sig, secret, 1765000010)).toBe(true);
    expect(verifySamsaraSignature(body + " ", ts, sig, secret, 1765000010)).toBe(false);
    expect(verifySamsaraSignature(body, ts, sig, secret, 1765009999)).toBe(false);
  });
  it("maps speeding with mph over, phone starts unconfirmed", () => {
    const [s] = normalizeSafetyEvent("PTG", { id: "1", time: "2026-10-01T00:00:00Z", driver: { id: "77" }, behaviorLabels: [{ label: "Speeding" }], speedingMetadata: { postedSpeedLimitMilesPerHour: 55, maxSpeedMilesPerHour: 72, durationMs: 90000 } });
    expect(s.attributes).toMatchObject({ behavior: "speeding", mphOver: 17, durationSec: 90 });
    const [p] = normalizeSafetyEvent("PTG", { id: "2", time: "2026-10-01T00:00:00Z", behaviorLabels: [{ label: "Mobile Usage" }] });
    expect(p.attributes).toMatchObject({ behavior: "phone", reviewerConfirmed: false });
    expect(normalizeSafetyEvent("PTG", { id: "3", time: "2026-10-01T00:00:00Z", behaviorLabels: [{ label: "Other" }] })).toHaveLength(0);
  });
});

describe("DataTruck claims", () => {
  it("claim → accident, fault pending until a person decides", () => {
    const [e] = normalizeClaim("PTG", { id: 5, claim_number: "C-88", driver_id: 77, incident_date: "2026-09-01", towaway: true });
    expect(e).toMatchObject({ type: "accident", externalRef: "CLM-C-88", attributes: { fault: "pending", towaway: true } });
    expect(normalizeClaim("PTG", { id: 6, date: "2026-09-01", preventable: true })[0].attributes.fault).toBe("preventable");
    expect(normalizeClaim("PTG", { id: 7 })).toHaveLength(0);
  });
  it("routes by resource kind", () => {
    const raw = { source: "datatruck" as const, externalId: "claims:5", companyId: "PTG" as const, fetchedAt: "", payload: { kind: "claims", id: 5, date: "2026-09-01" } };
    expect(datatruck.normalize(raw)[0].type).toBe("accident");
  });
});

describe("FMCSA open data join", () => {
  it("inspection + violations + units → events with VIN hint for matching", () => {
    const evs = normalizeInspection("PTG", { inspection_id: "1", report_number: "TX01", insp_date: "2026-10-01", report_state: "TX", insp_level_id: "2" },
      [{ viol_code: "393.9", severity_weight: "2" }], [{ insp_unit_type_desc: "Truck Tractor", insp_unit_vehicle_id_number: "VIN9" }]);
    expect(evs.map((e) => e.type)).toEqual(["inspection", "violation"]);
    expect(evs[1]).toMatchObject({ externalRef: "TX01", code: "393.9", attributes: { matchHints: { vin: "VIN9", reportNumber: "TX01" } } });
  });
  it("verifies DOT + MC via QCMobile", async () => {
    process.env.FMCSA_WEBKEY = "k";
    const f = (async (u: string) => Response.json(String(u).includes("docket-number")
      ? { content: [{ carrier: { dotNumber: 3688109 } }] }
      : { content: { carrier: { legalName: "PREMIER TRUCKING GROUP INC", allowedToOperate: "Y", phyCity: "Chicago", phyState: "IL" } } })) as typeof fetch;
    const r = await verifyCarrier(asDot("3688109"), asMc("MC-1285564"), f);
    expect(() => asDot("12")).toThrow();
    expect(r).toMatchObject({ legalName: "PREMIER TRUCKING GROUP INC", allowedToOperate: true, mcMatches: true });
    delete process.env.FMCSA_WEBKEY;
  });
});
