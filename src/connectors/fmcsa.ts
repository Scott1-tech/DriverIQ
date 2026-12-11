/**
 * FMCSA connector.
 *  - QCMobile API (needs free FMCSA_WEBKEY): carrier census, BASICs, OOS.
 *  - data.transportation.gov (Socrata, public): roadside inspections + violations by DOT.
 *    Dataset ids are set by env (FMCSA_INSPECTIONS_DATASET / FMCSA_VIOLATIONS_DATASET).
 */
import { z } from "zod";
import { CARRIERS } from "@/domain/companies";
import type { CompanyId } from "@/domain/types";
import { getJson } from "./http";
import { type CanonicalEvent, type Connector, type RawRecord, type SyncContext, now } from "./types";

const QC = "https://mobile.fmcsa.dot.gov/qc/services";
const SOCRATA = "https://data.transportation.gov/resource";

export const BASIC_NAMES: Record<string, string> = {
  "Unsafe Driving": "Unsafe Driving", "HOS Compliance": "Hours of Service", "Hours-of-Service Compliance": "Hours of Service",
  "Driver Fitness": "Driver Fitness", "Drugs/Alcohol": "Drugs/Alcohol", "Controlled Substances/Alcohol": "Drugs/Alcohol",
  "Vehicle Maint.": "Vehicle Maintenance", "Vehicle Maintenance": "Vehicle Maintenance", "Crash Indicator": "Crash Indicator",
};

const BasicItem = z.object({
  basic: z.object({
    basicsType: z.object({ basicsShortDesc: z.string().optional(), basicsCodeMcmis: z.string().optional() }).passthrough(),
    basicsPercentile: z.union([z.string(), z.number()]).optional(),
    basicsViolationThreshold: z.union([z.string(), z.number()]).optional(),
    basicsRunDate: z.string().optional(),
    measureValue: z.union([z.string(), z.number()]).optional(),
  }).passthrough(),
}).passthrough();
const BasicsResponse = z.object({ content: z.array(BasicItem).nullable().optional() }).passthrough();

export interface CsaBasic { company: CompanyId; basic: string; percentile: number | null; threshold: number | null; runDate?: string; status: "ok" | "not_public" | "no_data" }

/** Pure: QCMobile BASICs payload → rows for the CSA panel. Percentiles FMCSA hides from the public stay null. */
export function normalizeBasics(company: CompanyId, payload: unknown): CsaBasic[] {
  const parsed = BasicsResponse.safeParse(payload);
  if (!parsed.success) throw new Error("FMCSA basics payload failed validation");
  return (parsed.data.content ?? []).map(({ basic }) => {
    const name = BASIC_NAMES[basic.basicsType.basicsShortDesc ?? ""] ?? basic.basicsType.basicsShortDesc ?? "Unknown";
    const p = Number(basic.basicsPercentile);
    const t = Number(basic.basicsViolationThreshold);
    const hidden = typeof basic.basicsPercentile === "string" && /not public|n\/a/i.test(basic.basicsPercentile);
    return { company, basic: name, percentile: Number.isFinite(p) ? p : null, threshold: Number.isFinite(t) ? t : null, runDate: basic.basicsRunDate, status: Number.isFinite(p) ? "ok" : hidden ? "not_public" : "no_data" };
  });
}

/** Pure: Socrata violation row → canonical event. Driver is NOT known (matched later by truck+time / report #). */
export function normalizeViolation(company: CompanyId, row: Record<string, string>): CanonicalEvent | null {
  const insp = row.inspection_id ?? row.unique_id ?? row.report_number;
  const code = row.viol_code ?? row.violation_code ?? row.part_no_section;
  const date = row.insp_date ?? row.inspection_date;
  if (!insp || !code || !date) return null;
  return {
    companyId: company, type: "violation", code: String(code).trim(), source: "fmcsa", externalRef: String(insp),
    occurredAt: new Date(date).toISOString(), state: (row.report_state ?? row.state ?? "").slice(0, 2) || undefined,
    status: "unmatched", attributes: { matchHints: { vin: row.vin ?? row.vehicle_id_number, plate: row.license_plate ?? row.unit_license, reportNumber: String(insp) }, severity: Number(row.severity_weight ?? row.severity) || 1, oos: /^(y|true|1)$/i.test(row.oos ?? row.oos_indicator ?? ""), title: row.viol_desc ?? row.description },
  };
}

export const fmcsa: Connector & { basics(c: CompanyId, f?: typeof fetch): Promise<CsaBasic[]>; carrier(c: CompanyId, f?: typeof fetch): Promise<unknown> } = {
  source: "fmcsa",
  configured: () => !!process.env.FMCSA_WEBKEY,
  async carrier(c, f = fetch) {
    return getJson(`${QC}/carriers/${CARRIERS[c].dot}?webKey=${process.env.FMCSA_WEBKEY}`, {}, f);
  },
  async basics(c, f = fetch) {
    const json = await getJson(`${QC}/carriers/${CARRIERS[c].dot}/basics?webKey=${process.env.FMCSA_WEBKEY}`, { next: { revalidate: 86_400 } } as RequestInit, f);
    return normalizeBasics(c, json);
  },
  async *pull(ctx: SyncContext): AsyncIterable<RawRecord> {
    const ds = process.env.FMCSA_VIOLATIONS_DATASET;
    if (!ds) return;
    const f = ctx.fetch ?? fetch;
    const headers: Record<string, string> = process.env.SOCRATA_APP_TOKEN ? { "X-App-Token": process.env.SOCRATA_APP_TOKEN } : {};
    let offset = Number(ctx.cursor ?? 0);
    for (;;) {
      const url = `${SOCRATA}/${ds}.json?dot_number=${CARRIERS[ctx.companyId].dot}&$limit=1000&$offset=${offset}&$order=:id`;
      const rows = await getJson<Record<string, string>[]>(url, { headers }, f);
      for (const r of rows) yield { source: "fmcsa", externalId: `${r.inspection_id ?? r.unique_id}:${r.viol_code ?? r.violation_code}`, companyId: ctx.companyId, payload: r, fetchedAt: now() };
      offset += rows.length;
      await ctx.saveCursor?.(String(offset)); // cursor saved after every page
      if (rows.length < 1000) return;
    }
  },
  normalize(raw) { const e = normalizeViolation(raw.companyId, raw.payload as Record<string, string>); return e ? [e] : []; },
  async health() {
    if (!this.configured()) return { ok: false, configured: false, detail: "Add FMCSA_WEBKEY", checkedAt: now() };
    try { await this.carrier("PTG"); return { ok: true, configured: true, detail: "QCMobile reachable", checkedAt: now() }; }
    catch (e) { return { ok: false, configured: true, detail: (e as Error).message, checkedAt: now() }; }
  },
};
