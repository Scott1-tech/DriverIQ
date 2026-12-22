import { resolveEvent } from "@/domain/pipeline";
import { leftDates } from "@/domain/employment";
import { isTruckFault } from "@/domain/scoring";
import { DEFAULT_RULESET, type RuleSet } from "@/domain/rules";
import { COMPANIES } from "@/domain/types";
import { fetchAll, isDbConfigured, serviceDb } from "@/db/repo";

export const maxDuration = 300;
import { learnVins } from "@/domain/trucks";
import { isAuthorizedCron as authorized } from "@/lib/secrets";

/** Matches unmatched events to drivers/trucks. ≥0.95 auto-verifies; 0.70–0.94 → review queue; lower stays unmatched. */
export async function GET(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  if (!isDbConfigured()) return Response.json({ skipped: "no database" });
  const db = serviceDb();
  const [evs, drv, un, asg, docs, { data: rv }, emp, insp] = await Promise.all([
    fetchAll((a, b) => db.from("events").select("*").eq("status", "unmatched").order("occurred_at", { ascending: false }).order("id").range(a, b)),
    fetchAll((a, b) => db.from("drivers").select("id, company_id, full_name, cdl_state, cdl_hash, source_ids").order("id").range(a, b)),
    fetchAll((a, b) => db.from("units").select("id, company_id, number, vin, plate").order("id").range(a, b)),
    fetchAll((a, b) => db.from("driver_unit_assignments").select("driver_id, unit_id, starts_at, ends_at, hos_logged_in").order("id").range(a, b)),
    fetchAll((a, b) => db.from("documents").select("id, company_id, driver_id, report_number").order("id").range(a, b)),
    db.from("rule_versions").select("ruleset").order("version", { ascending: false }).limit(1).maybeSingle(),
    fetchAll((a, b) => db.from("employments").select("driver_id, ended").order("id").range(a, b)),
    fetchAll((a, b) => db.from("events").select("company_id, external_ref, attributes").eq("type", "inspection").eq("source", "fmcsa").order("id").range(a, b)),
  ]);
  const left = leftDates(emp.map((x) => ({ driverId: x.driver_id, ended: x.ended ?? undefined })));
  const rules = (rv?.ruleset as RuleSet | undefined) ?? DEFAULT_RULESET;
  const nowIso = new Date().toISOString();
  const assignments = asg.map((a) => ({ driverId: a.driver_id, unitId: a.unit_id, from: a.starts_at, to: a.ends_at ?? nowIso, hosLoggedIn: a.hos_logged_in }));
  // Everything a record is matched against stays inside its own company.
  const byCompany = Object.fromEntries(COMPANIES.map((c) => [c, {
    drivers: drv.filter((d) => d.company_id === c).map((d) => ({ id: d.id, name: d.full_name, cdlState: d.cdl_state ?? undefined, cdl: d.cdl_hash ?? undefined, sourceIds: d.source_ids ?? {}, leftOn: left.get(d.id) })),
    units: un.filter((u) => u.company_id === c),
    vins: learnVins(insp.filter((x) => x.company_id === c).map((x) => ({ externalRef: x.external_ref, attributes: x.attributes ?? {} })), un.filter((u) => u.company_id === c)),
    reportOwners: Object.fromEntries(docs.filter((x) => x.company_id === c && x.report_number && x.driver_id).map((x) => [x.report_number, x.driver_id])),
  }]));
  const tally = { verified: 0, needs_review: 0, unmatched: 0 };
  for (const r of evs) {
    const { drivers, units, reportOwners, vins } = byCompany[r.company_id];
    const e = { id: r.id, companyId: r.company_id, type: r.type, code: r.code ?? undefined, source: r.source, externalRef: r.external_ref, occurredAt: r.occurred_at, status: r.status, unitId: r.unit_id ?? undefined, attributes: r.attributes ?? {} };
    const u = resolveEvent(e, drivers, units, assignments, { reportOwners, truckFault: isTruckFault(e, rules), vins });
    tally[u.status as keyof typeof tally]++;
    if (u.status === "unmatched" && !u.unitId) continue;
    const { error } = await db.from("events").update({ driver_id: u.driverId ?? null, unit_id: u.unitId ?? null, match_method: u.method, match_confidence: u.confidence, status: u.status })
      .eq("id", r.id);
    if (error) throw new Error(error.message);
  }
  return Response.json({ processed: evs.length, ...tally });
}
