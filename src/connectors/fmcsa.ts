/**
 * FMCSA connector.
 *  - QCMobile API (needs free FMCSA_WEBKEY): carrier census, BASICs, OOS.
 *  - data.transportation.gov (Socrata, public): roadside inspections + violations by DOT.
 *    No key needed. Dataset ids are below; FMCSA_DS_* overrides them.
 */
import { z } from "zod";
import { CARRIERS } from "@/domain/companies";
import type { CompanyId } from "@/domain/types";
import { cleanTruckNumber } from "@/domain/trucks";
import { getJson } from "./http";
import { type CanonicalEvent, type Connector, type RawRecord, type SyncContext, now } from "./types";

const QC = "https://mobile.fmcsa.dot.gov/qc/services";
/** The key as pasted into Vercel, without stray spaces or quotes. */
const webKey = () => process.env.FMCSA_WEBKEY?.trim().replace(/^["']|["']$/g, "") || undefined;
let qcDownUntil = 0;
/** One QCMobile read. Pages wait for this, so it gives up after 6 s, and after a failure page reads skip FMCSA for 5 minutes. */
async function qcGet<T extends { content?: unknown }>(path: string, f: typeof fetch, { page = false } = {}): Promise<T> {
  const key = webKey();
  if (!key) throw new Error("Add FMCSA_WEBKEY in Vercel");
  if (page && Date.now() < qcDownUntil) throw new Error("FMCSA did not answer a moment ago");
  try {
    const res = await f(`${QC}/carriers/${path}?webKey=${encodeURIComponent(key)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000), ...(page ? { next: { revalidate: 86_400 } } : {}) } as RequestInit);
    const json = (await res.json().catch(() => ({}))) as T;
    // A refused key can come back as plain text inside a normal answer ("Webkey not found").
    if (res.status === 401 || res.status === 403 || (typeof json.content === "string" && /web ?key/i.test(json.content))) throw new Error("FMCSA refused the key. Copy it again into FMCSA_WEBKEY in Vercel, then redeploy");
    if (!res.ok) throw new Error(`FMCSA answered with error ${res.status}. Try again later`);
    return json;
  } catch (e) {
    if (page) qcDownUntil = Date.now() + 5 * 60_000;
    if ((e as Error).name === "TimeoutError") throw new Error("FMCSA did not answer in time. Try again later");
    throw e;
  }
}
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
    const num = (v?: string | number) => (v == null || String(v).trim() === "" ? NaN : Number(v)); // blank is "no data", never 0%
    const p = num(basic.basicsPercentile), t = num(basic.basicsViolationThreshold);
    const hidden = typeof basic.basicsPercentile === "string" && /not public|n\/a/i.test(basic.basicsPercentile);
    return { company, basic: name, percentile: Number.isFinite(p) ? p : null, threshold: Number.isFinite(t) ? t : null, runDate: basic.basicsRunDate, status: Number.isFinite(p) ? "ok" : hidden ? "not_public" : "no_data" };
  });
}

/** FMCSA files use both ISO dates and YYYYMMDD. */
export const fmcsaDate = (d: string) => { const m = String(d).match(/^(\d{4})(\d{2})(\d{2})$/); return new Date(m ? `${m[1]}-${m[2]}-${m[3]}T00:00:00Z` : d).toISOString(); };

/** Pure: Socrata violation row → canonical event. Driver is NOT known (matched later by truck+time / report #). */
export function normalizeViolation(company: CompanyId, row: Record<string, string>): CanonicalEvent | null {
  const insp = row.inspection_id ?? row.unique_id ?? row.report_number;
  const code = row.viol_code ?? row.violation_code ?? row.part_no_section;
  const date = row.insp_date ?? row.inspection_date;
  if (!insp || !code || !date) return null;
  return {
    companyId: company, type: "violation", code: String(code).trim(), source: "fmcsa", externalRef: String(insp),
    occurredAt: fmcsaDate(date), state: (row.report_state ?? row.state ?? "").slice(0, 2) || undefined,
    status: "unmatched", attributes: { severity: Number(row.severity_weight ?? row.severity) || undefined, matchHints: { vin: row.vin ?? row.vehicle_id_number, plate: row.license_plate ?? row.unit_license, reportNumber: String(insp) }, oos: /^(y|true|1)$/i.test(row.out_of_service_indicator ?? row.oos ?? row.oos_indicator ?? ""), title: row.viol_desc ?? row.description },
  };
}

/** Change this when normalizeInspection reads more from the same record: every inspection is then read again once. */
const FORMAT = "v2";
/** DOT Open Data Portal datasets (section 9b). Override ids/columns by env if FMCSA changes them. */
export const DATASETS = {
  inspections: process.env.FMCSA_DS_INSPECTIONS || "fx4q-ay7w",
  violations: process.env.FMCSA_DS_VIOLATIONS || process.env.FMCSA_VIOLATIONS_DATASET || "876r-jsdb",
  units: process.env.FMCSA_DS_UNITS || "wt8s-2hbx",
  citations: process.env.FMCSA_DS_CITATIONS || "qbt8-7vic",
  census: process.env.FMCSA_DS_CENSUS || "az4n-8mr2",
};
const socrataHeaders = (): Record<string, string> => (process.env.SOCRATA_APP_TOKEN ? { "X-App-Token": process.env.SOCRATA_APP_TOKEN } : {});

async function* socrataRows(ds: string, where: string, f: typeof fetch, startOffset = 0, onPage?: (offset: number) => Promise<void>) {
  let offset = startOffset;
  for (;;) {
    const qs = new URLSearchParams({ $where: where, $limit: "1000", $offset: String(offset), $order: ":id" });
    const rows = await getJson<Record<string, string>[]>(`${SOCRATA}/${ds}.json?${qs}`, { headers: socrataHeaders() }, f);
    for (const r of rows) yield r;
    offset += rows.length;
    await onPage?.(offset);
    if (rows.length < 1000) return;
  }
}

/** Pure: join one inspection with its violations and units → events. Inspection event carries level, county, report #. */
export function normalizeInspection(company: CompanyId, insp: Record<string, string>, violations: Record<string, string>[], units: Record<string, string>[]): CanonicalEvent[] {
  const id = insp.inspection_id ?? insp.unique_id;
  const date = insp.insp_date ?? insp.inspection_date;
  if (!id || !date) return [];
  const when = fmcsaDate(date);
  // FMCSA unit types: 11 = truck tractor, 10 = straight truck, 9 = semi-trailer. Rows come in any order, so never just take the first.
  const byNumber = (n?: string) => units.find((u) => u.insp_unit_number === n);
  const truck = units.find((u) => /^1[01]$/.test(u.insp_unit_type_id ?? "") || /truck|tractor|power/i.test(u.insp_unit_type_desc ?? "")) ?? byNumber("1") ?? (units[0]?.insp_unit_number ? undefined : units[0]);
  const hints = { vin: truck?.insp_unit_vehicle_id_number ?? truck?.vin, plate: truck?.insp_unit_license ?? truck?.license_plate, unitNumber: cleanTruckNumber(truck?.insp_unit_company), reportNumber: insp.report_number };
  const state = (insp.report_state ?? "").slice(0, 2) || undefined;
  const out: CanonicalEvent[] = [{ companyId: company, type: "inspection", source: "fmcsa", externalRef: insp.report_number ?? id, occurredAt: when, state, status: "unmatched",
    attributes: { level: Number(insp.insp_level_id) || undefined, violationCount: violations.length, title: `Inspection L${insp.insp_level_id ?? "?"}`, matchHints: hints, county: insp.county_code_state ?? insp.county_code } }];
  for (const v of violations) {
    const e = normalizeViolation(company, { ...v, inspection_id: insp.report_number ?? id, insp_date: date, report_state: insp.report_state });
    if (!e) continue;
    e.attributes.matchHints = hints;
    // "D" = driver, "1", "2"… = the vehicle with that number.
    const unit = byNumber(v.insp_viol_unit);
    if (unit && unit !== truck) e.attributes.trailer = unit.insp_unit_license ?? unit.insp_unit_vehicle_id_number ?? "unknown";
    out.push(e);
  }
  return out;
}

export interface CarrierInfo { dot: string; legalName?: string; dbaName?: string; address?: string; allowedToOperate?: boolean; statusCode?: string; mcMatches?: boolean; checkedAt: string }
/** USDOT and MC numbers are branded so they can't be swapped by accident. */
export type Dot = string & { readonly __brand: "Dot" };
export type Mc = string & { readonly __brand: "Mc" };
export const asDot = (s: string): Dot => { if (!/^\d{5,8}$/.test(s)) throw new Error("USDOT: 5–8 digits"); return s as Dot; };
export const asMc = (s: string): Mc => { const d = s.replace(/\D/g, ""); if (!/^\d{4,8}$/.test(d)) throw new Error("MC: 4–8 digits"); return d as Mc; };
/** Verify DOT + MC with QCMobile (carriers/:dot and carriers/docket-number/:mc). */
export async function verifyCarrier(dot: Dot, mc: Mc, f: typeof fetch = fetch): Promise<CarrierInfo> {
  type C = { content?: { carrier?: Record<string, unknown> } | { carrier?: Record<string, unknown> }[] };
  const pickCarrier = (j: C) => (Array.isArray(j.content) ? j.content[0]?.carrier : j.content?.carrier) ?? {};
  const [byDot, byMc] = await Promise.all([
    qcGet<C>(encodeURIComponent(dot), f),
    qcGet<C>(`docket-number/${encodeURIComponent(mc.replace(/\D/g, ""))}`, f).catch(() => ({}) as C),
  ]);
  const c = pickCarrier(byDot), m = pickCarrier(byMc);
  if (!c.legalName && !c.dotNumber) throw new Error(`FMCSA has no company with USDOT ${dot}`);
  const str = (v: unknown) => (v == null ? undefined : String(v));
  return {
    dot, legalName: str(c.legalName), dbaName: str(c.dbaName),
    address: [c.phyStreet, c.phyCity, c.phyState, c.phyZipcode].filter(Boolean).join(", ") || undefined,
    allowedToOperate: c.allowedToOperate == null ? undefined : String(c.allowedToOperate).toUpperCase() === "Y",
    statusCode: str(c.statusCode), mcMatches: m.dotNumber == null ? undefined : String(m.dotNumber) === dot, checkedAt: new Date().toISOString(),
  };
}

export const fmcsa: Connector & { basics(c: CompanyId, f?: typeof fetch): Promise<CsaBasic[]>; carrier(c: CompanyId, f?: typeof fetch): Promise<CarrierInfo> } = {
  source: "fmcsa",
  isConfigured: () => true, // open data needs no key; QCMobile features need FMCSA_WEBKEY
  async carrier(c, f = fetch) {
    return verifyCarrier(CARRIERS[c].dot as Dot, CARRIERS[c].mc as Mc, f);
  },
  async basics(c, f = fetch) {
    if (!webKey()) return [];
    return normalizeBasics(c, await qcGet(`${CARRIERS[c].dot}/basics`, f, { page: true }));
  },
  /** Daily. Reports often reach FMCSA weeks after the inspection, so each run looks back 60 days (36 months the first time); unchanged records are skipped later. */
  async *pull(ctx: SyncContext): AsyncIterable<RawRecord> {
    const f = ctx.fetch ?? fetch;
    const dot = CARRIERS[ctx.companyId].dot;
    // A cursor from an older reading format starts over, so records saved with missing details are read again (decisions are kept).
    const last = ctx.cursor?.startsWith(`${FORMAT}|`) ? Date.parse(ctx.cursor.slice(FORMAT.length + 1)) : NaN;
    const since = new Date(Number.isNaN(last) ? Date.now() - 36 * 30.4375 * 86_400_000 : last - 60 * 86_400_000).toISOString().slice(0, 10).replaceAll("-", ""); // FMCSA stores 20261222
    const all = async (ds: string, where: string) => { const out: Record<string, string>[] = []; for await (const x of socrataRows(ds, where, f)) out.push(x); return out; };
    const flush = async function* (batch: Record<string, string>[]): AsyncIterable<RawRecord> {
      const ids = `inspection_id in(${batch.map((i) => `'${String(i.inspection_id).replaceAll("'", "")}'`).join(",")})`;
      const [violations, units] = await Promise.all([all(DATASETS.violations, ids), all(DATASETS.units, ids)]);
      for (const insp of batch) yield { source: "fmcsa", externalId: `insp:${insp.inspection_id}`, companyId: ctx.companyId, fetchedAt: now(),
        payload: { format: FORMAT, inspection: insp, violations: violations.filter((v) => v.inspection_id === insp.inspection_id), units: units.filter((u) => u.inspection_id === insp.inspection_id) } };
    };
    let batch: Record<string, string>[] = [];
    for await (const insp of socrataRows(DATASETS.inspections, `dot_number='${dot}' AND insp_date >= '${since}'`, f)) {
      batch.push(insp);
      if (batch.length === 100) { yield* flush(batch); batch = []; }
    }
    if (batch.length) yield* flush(batch);
    await ctx.saveCursor?.(`${FORMAT}|${new Date().toISOString()}`);
  },
  normalize(raw) {
    const p = raw.payload as { inspection?: Record<string, string>; violations?: Record<string, string>[]; units?: Record<string, string>[] };
    if (p.inspection) return normalizeInspection(raw.companyId, p.inspection, p.violations ?? [], p.units ?? []);
    const e = normalizeViolation(raw.companyId, raw.payload as Record<string, string>); return e ? [e] : [];
  },
  async health() {
    if (!webKey()) return { ok: true, configured: true, detail: "Open data on · add FMCSA_WEBKEY for BASICs", checkedAt: now() };
    try { await this.carrier("PTG"); return { ok: true, configured: true, detail: "Open data + QCMobile", checkedAt: now() }; }
    catch (e) { return { ok: false, configured: true, detail: (e as Error).message, checkedAt: now() }; }
  },
};

export interface CarrierSnapshot { legalName?: string; status?: string; drivers?: number; powerUnits?: number; driverOos?: number; driverOosNational?: number; vehicleOos?: number; vehicleOosNational?: number; inspections?: number; crashes?: number }
/** QCMobile carrier record + OOS rates (cached 24 h). Null without FMCSA_WEBKEY or on error. */
export async function carrierSnapshot(c: CompanyId, f: typeof fetch = fetch): Promise<CarrierSnapshot | null> {
  if (!webKey()) return null;
  try {
    const j = await qcGet<{ content?: { carrier?: Record<string, unknown> } }>(CARRIERS[c].dot, f, { page: true });
    const x = j.content?.carrier ?? {};
    const n = (k: string) => (x[k] == null || x[k] === "" ? undefined : Number(x[k]));
    return { legalName: x.legalName as string | undefined, status: String(x.allowedToOperate ?? "") === "Y" ? "Authorized" : "Not authorized", drivers: n("totalDrivers"), powerUnits: n("totalPowerUnits"),
      driverOos: n("driverOosRate"), driverOosNational: n("driverOosRateNationalAverage"), vehicleOos: n("vehicleOosRate"), vehicleOosNational: n("vehicleOosRateNationalAverage"),
      inspections: n("driverInsp"), crashes: n("crashTotal") };
  } catch { return null; }
}
