import "server-only";
import type { CompanyId, FleetEvent } from "@/domain/types";
import { leftDates } from "@/domain/employment";
import { CSA_THRESHOLDS, SEED, type Driver, type HomeTrip, type Note, type Unit, type WorkOrder } from "./seed";
import { isAuthConfigured, userClient } from "@/lib/supabase";
import { findCode } from "@/domain/codes";
import { currentLibrary, learnCodeText } from "./library";
import { csaFrom } from "./live";

export interface Dataset { drivers: Driver[]; units: Unit[]; events: FleetEvent[]; workOrders: WorkOrder[]; notes: Note[]; homeTrips: HomeTrip[]; source: "db" | "sample";
  /** "driverId|YYYY-MM" → score frozen at the end of that month. */
  frozenScores?: Map<string, number>;
  /** CSA percentiles (live only; sample rows are built in). */
  csa: { company: CompanyId; basic: string; percentile: number | null; threshold: number }[] }
export const SAMPLE: Dataset = { ...SEED, source: "sample", csa: [] };

const initials = (n: string) => n.split(/\s+/).map((p) => p[0] ?? "").join("").slice(0, 2).toUpperCase();

/** Reads everything the signed-in user may see (RLS enforces company limits). Falls back to sample data in demo mode. */
export async function loadDataset(): Promise<Dataset> {
  if (!isAuthConfigured()) return SAMPLE;
  return readAll(await userClient());
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** System read (service role) for scheduled jobs. */
export async function loadDatasetService(): Promise<Dataset> {
  const { serviceDb } = await import("@/db/repo");
  return readAll(serviceDb());
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readAll(sb: any): Promise<Dataset> {
  const since = new Date(Date.now() - 36 * 30 * 86_400_000).toISOString();
  const { fetchAll } = await import("@/db/repo");
  const all = (table: string, cols = "*", key = "id") => fetchAll((a, b) => sb.from(table).select(cols).order(key).range(a, b)).catch((e: Error) => { throw new Error(`Database read failed: ${e.message}`); });
  const [d, u, e, w, n, f, csa, emp] = await Promise.all([
    all("drivers"), all("units"),
    fetchAll((a, b) => sb.from("events").select("*").gte("occurred_at", since).order("occurred_at").order("id").range(a, b)).catch((x: Error) => { throw new Error(`Database read failed: ${x.message}`); }),
    all("work_orders"), all("coaching_notes"),
    fetchAll((a, b) => sb.from("driver_scores_monthly").select("driver_id, month, total").order("driver_id").order("month").range(a, b)),
    csaFrom(sb),
    all("employments"),
  ]);
  const left = leftDates(emp.map((r: any) => ({ driverId: r.driver_id, ended: r.ended ?? undefined })));
  // The job runs on the 1st, so the row stamped "December 1" is the score at the END of November.
  const endOf = (month: string) => new Date(Date.parse(month) - 86_400_000).toISOString().slice(0, 7);
  learnCodeText(e.filter((r: any) => r.type === "violation" && r.source === "fmcsa"));
  return {
    source: "db",
    frozenScores: new Map(f.filter((r: any) => r.total != null).map((r: any) => [`${r.driver_id}|${endOf(r.month)}`, r.total])),
    csa: (csa ?? []).map((c) => ({ company: c.company, basic: c.basic, percentile: c.percentile, threshold: c.threshold ?? CSA_THRESHOLDS[c.basic] ?? 65 })),
    homeTrips: [], // filled from DataTruck home-time once its endpoint is confirmed
    drivers: d.map((r: any) => ({
      id: r.id, companyId: r.company_id, name: r.full_name, initials: initials(r.full_name), unitId: r.current_unit_id ?? "", cdl: r.cdl_last4 ?? "", cdlState: r.cdl_state ?? "",
      hireDate: r.hire_date ?? new Date().toISOString().slice(0, 10), nextReview: r.next_review ?? "", loads: r.loads_12m, miles: r.miles_12m, homeDays: r.home_days,
      cdlExpires: r.cdl_expires ?? "2099-01-01", medExpires: r.med_expires ?? "2099-01-01", phone: r.phone ?? "", sourceIds: r.source_ids ?? {}, leftOn: left.get(r.id),
    })),
    units: u.map((r: any) => ({ id: r.id, companyId: r.company_id, number: r.number, vin: r.vin ?? "", plate: r.plate ?? "", year: 0 })),
    events: e.map((r: any) => ({
      id: r.id, companyId: r.company_id, type: r.type, code: r.code ?? undefined, source: r.source, externalRef: r.external_ref, proofUrl: `/proof/${r.id}`,
      occurredAt: r.occurred_at, state: r.state ?? undefined, driverId: r.driver_id ?? undefined, unitId: r.unit_id ?? undefined,
      matchConfidence: r.match_confidence == null ? undefined : Number(r.match_confidence), status: r.status,
      // FMCSA's public records carry no severity: take it from the code library, so scores and screens use the same number.
      attributes: r.type === "violation" && r.attributes?.severity == null ? { ...r.attributes, severity: findCode(currentLibrary(), r.code ?? undefined)?.severity } : r.attributes ?? {},
    })),
    workOrders: w.map((r: any) => ({ id: r.id, unitId: r.unit_id, title: r.title, openedAt: r.opened_at, closedAt: r.closed_at ?? undefined })),
    notes: n.map((r: any) => ({ id: String(r.id), driverId: r.driver_id, at: r.created_at.slice(0, 10), by: "Safety", topic: r.topic, signed: r.signed })),
  };
}
