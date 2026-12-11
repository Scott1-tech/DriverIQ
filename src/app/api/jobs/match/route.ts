import { resolveEvent } from "@/domain/pipeline";
import { isDbConfigured, serviceDb } from "@/db/repo";

export const maxDuration = 300;
const authorized = (req: Request) => !!process.env.CRON_SECRET && req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`;

/** Matches unmatched events to drivers/trucks. ≥0.95 auto-verifies; 0.70–0.94 → review queue; lower stays unmatched. */
export async function GET(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  if (!isDbConfigured()) return Response.json({ skipped: "no database" });
  const db = serviceDb();
  const [{ data: evs }, { data: drv }, { data: un }, { data: asg }] = await Promise.all([
    db.from("events").select("*").eq("status", "unmatched").limit(5000),
    db.from("drivers").select("id, company_id, full_name, cdl_state, cdl_hash, source_ids"),
    db.from("units").select("id, company_id, number, vin, plate"),
    db.from("driver_unit_assignments").select("driver_id, unit_id, starts_at, ends_at, hos_logged_in"),
  ]);
  const tally = { verified: 0, needs_review: 0, unmatched: 0 };
  for (const r of evs ?? []) {
    const company = r.company_id;
    const drivers = (drv ?? []).filter((d) => d.company_id === company).map((d) => ({ id: d.id, name: d.full_name, cdlState: d.cdl_state, cdl: undefined, sourceIds: d.source_ids ?? {} }));
    const units = (un ?? []).filter((u) => u.company_id === company);
    const assignments = (asg ?? []).map((a) => ({ driverId: a.driver_id, unitId: a.unit_id, from: a.starts_at, to: a.ends_at ?? new Date().toISOString(), hosLoggedIn: a.hos_logged_in }));
    const e = { id: r.id, companyId: r.company_id, type: r.type, source: r.source, externalRef: r.external_ref, occurredAt: r.occurred_at, status: r.status, unitId: r.unit_id ?? undefined, attributes: r.attributes ?? {} };
    const u = resolveEvent(e, drivers, units, assignments);
    tally[u.status as keyof typeof tally]++;
    if (u.status === "unmatched" && !u.unitId) continue;
    await db.from("events").update({ driver_id: u.driverId ?? null, unit_id: u.unitId ?? null, match_method: u.method, match_confidence: u.confidence, status: u.status })
      .eq("id", r.id).eq("occurred_at", r.occurred_at);
  }
  return Response.json({ processed: evs?.length ?? 0, ...tally });
}
