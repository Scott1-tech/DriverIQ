/** Shapes copied from data.transportation.gov (Dec 2026), with made-up plates and VINs. */
import { describe, expect, it } from "vitest";
import { fmcsa, normalizeInspection } from "./fmcsa";
import { BUILT_IN_LIBRARY, findCode } from "@/domain/codes";
import { truckRepeats } from "@/domain/patterns";
import { DEFAULT_RULESET as RS } from "@/domain/rules";
import { isTruckFault } from "@/domain/scoring";
import type { FleetEvent } from "@/domain/types";

const insp = { inspection_id: "80972127", report_number: "XX00000001", insp_date: "20261117", report_state: "CA", insp_level_id: "1" };
const trailer = { inspection_id: "80972127", insp_unit_type_id: "9", insp_unit_number: "2", insp_unit_license: "TRL222", insp_unit_vehicle_id_number: "VINTRAILER" };
const tractor = { inspection_id: "80972127", insp_unit_type_id: "11", insp_unit_number: "1", insp_unit_license: "TRK111", insp_unit_vehicle_id_number: "VINTRUCK" };
const viol = (viol_code: string, insp_viol_unit: string, oos = "N") => ({ inspection_id: "80972127", viol_code, insp_viol_unit, out_of_service_indicator: oos, viol_desc: "text" });

describe("real FMCSA records", () => {
  const evs = normalizeInspection("PTG", insp, [viol("395.8E-HOSPD", "D", "Y"), viol("393.75A3-TAOL", "2"), viol("393.47E", "1")], [trailer, tractor]);
  it("reads out-of-service", () => expect(evs.slice(1).map((e) => e.attributes.oos)).toEqual([true, false, false]));
  it("the truck is the tractor even when the trailer is listed first", () => expect(evs.every((e) => e.attributes.matchHints?.vin === "VINTRUCK")).toBe(true));
  it("knows a trailer fault from a truck fault", () => expect(evs.slice(1).map((e) => e.attributes.trailer)).toEqual([undefined, "TRL222", undefined]));
  it("trailer faults never add up to a truck alert", () => {
    const at = (trailer?: string) => ["a", "b", "c"].map((d, i) => ({ id: d, companyId: "PTG", type: "violation", code: "393.75A3", source: "fmcsa", externalRef: d, occurredAt: `2026-11-0${i + 1}T00:00:00Z`, driverId: d, unitId: "u", status: "verified", attributes: { trailer } })) as FleetEvent[];
    const fires = (x: FleetEvent[]) => truckRepeats({ events: x, asOf: "2026-11-20T00:00:00Z" }, RS).some((c) => c.firing);
    expect([fires(at()), fires(at("TRL222"))]).toEqual([true, false]);
  });
  it("finds the severity of a longer real code, and doesn't mix up neighbours", () => {
    const of = (c: string) => findCode(BUILT_IN_LIBRARY, c)?.code;
    expect([of("393.75A3-TAOL"), of("395.8E-HOSPDOOS"), of("396.3A1-BOS"), of("393.95A1"), of("392.2-SLLS2"), of("392.2-SLLS4")]).toEqual(["393.75", "395.8E", "396.3A1", undefined, undefined, "392.2-SLLS4"]);
  });
  it("asks for dates the way FMCSA stores them; an old cursor reads all three years again", async () => {
    const asked = async (cursor?: string) => { let url = ""; const f = (async (u: string) => { url ||= decodeURIComponent(String(u)).replaceAll("+", " "); return Response.json([]); }) as typeof fetch;
      for await (const _ of fmcsa.pull({ companyId: "PTG", cursor, fetch: f } as never)) void _; return url.match(/insp_date >= '(\d{8})'/)![1]; };
    const year = new Date().getUTCFullYear();
    expect(+(await asked()).slice(0, 4)).toBeLessThanOrEqual(year - 2);
    expect(await asked("2026-12-01T00:00:00.000Z")).toBe(await asked());
    expect(await asked("v2|2026-12-01T00:00:00.000Z")).toBe("20261002");
  });
  it.each([["393.55E-B", true], ["396.5B-HWSL", true], ["393.60E-WS", true], ["393.95A1", true], ["393.9A-LTSI", true], ["393.100C-C", false], ["393.104B", false], ["396.11", false], ["396.13C", false], ["392.2-SLLEWA1", false], ["395.8E-HOSPD", false]])("%s counts on the truck: %s", (code, truck) => expect(isTruckFault({ type: "violation", code } as FleetEvent, RS)).toBe(truck));
});
