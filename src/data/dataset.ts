import "server-only";
import type { FleetEvent } from "@/domain/types";
import { SEED, type Driver, type HomeTrip, type Note, type Unit, type WorkOrder } from "./seed";
import { isAuthConfigured, userClient } from "@/lib/supabase";

export interface Dataset { drivers: Driver[]; units: Unit[]; events: FleetEvent[]; workOrders: WorkOrder[]; notes: Note[]; homeTrips: HomeTrip[]; source: "db" | "sample" }
export const SAMPLE: Dataset = { ...SEED, source: "sample" };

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
  const [d, u, e, w, n] = await Promise.all([
    sb.from("drivers").select("*"), sb.from("units").select("*"),
    sb.from("events").select("*").gte("occurred_at", since).limit(100_000),
    sb.from("work_orders").select("*"), sb.from("coaching_notes").select("*"),
  ]);
  const err = d.error ?? u.error ?? e.error ?? w.error ?? n.error;
  if (err) throw new Error(`Database read failed: ${err.message}`);
  return {
    source: "db",
    homeTrips: [], // filled from DataTruck home-time once its endpoint is confirmed
    drivers: (d.data ?? []).map((r: any) => ({
      id: r.id, companyId: r.company_id, name: r.full_name, initials: initials(r.full_name), unitId: r.current_unit_id ?? "", cdl: "", cdlState: r.cdl_state ?? "",
      hireDate: r.hire_date ?? new Date().toISOString().slice(0, 10), nextReview: r.next_review ?? "", loads: r.loads_12m, miles: r.miles_12m, homeDays: r.home_days,
      cdlExpires: r.cdl_expires ?? "2099-01-01", medExpires: r.med_expires ?? "2099-01-01", phone: r.phone ?? "", sourceIds: r.source_ids ?? {},
    })),
    units: (u.data ?? []).map((r: any) => ({ id: r.id, companyId: r.company_id, number: r.number, vin: r.vin ?? "", plate: r.plate ?? "", year: 0 })),
    events: (e.data ?? []).map((r: any) => ({
      id: r.id, companyId: r.company_id, type: r.type, code: r.code ?? undefined, source: r.source, externalRef: r.external_ref, proofUrl: `/proof/${r.id}`,
      occurredAt: r.occurred_at, state: r.state ?? undefined, driverId: r.driver_id ?? undefined, unitId: r.unit_id ?? undefined,
      matchConfidence: r.match_confidence == null ? undefined : Number(r.match_confidence), status: r.status, attributes: r.attributes ?? {},
    })),
    workOrders: (w.data ?? []).map((r: any) => ({ id: r.id, unitId: r.unit_id, title: r.title, openedAt: r.opened_at, closedAt: r.closed_at ?? undefined })),
    notes: (n.data ?? []).map((r: any) => ({ id: String(r.id), driverId: r.driver_id, at: r.created_at.slice(0, 10), by: "Safety", topic: r.topic, signed: r.signed })),
  };
}
