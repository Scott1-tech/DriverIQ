/** Derived statistics for the screens (pure over the model). */
import { csaPoints } from "@/domain/csa";
import { driverTypes, type DriverType } from "@/domain/driverTypes";
import { isTruckFault } from "@/domain/scoring";
import { codeGroup } from "@/domain/patterns";
import type { CompanyId, FleetEvent } from "@/domain/types";
import { basicOf as basicOfIn, findCode } from "@/domain/codes";
import { currentLibrary } from "./library";
import type { FleetModel } from "./model";

type Model = FleetModel;
const DAY = 86_400_000;
export const within = (e: { occurredAt: string }, asOf: string, days: number) => { const t = Date.parse(asOf) - Date.parse(e.occurredAt); return t >= 0 && t < days * DAY; };
export const libEntry = (code?: string) => findCode(currentLibrary(), code);
export const basicOf = (code?: string) => basicOfIn(code, currentLibrary());
export { BASICS } from "@/domain/codes";
export const severity = (e: FleetEvent) => e.attributes.severity ?? libEntry(e.code)?.severity ?? 1;
export const severityBand = (s: number) => (s >= 7 ? "severe" : s >= 4 ? "moderate" : "minor") as "severe" | "moderate" | "minor";
const counted = (e: FleetEvent) => e.status === "verified" && e.attributes.dispute !== "won";

export function eventsFor(m: Model, company?: CompanyId) {
  return company ? m.companyRecords.filter((e) => e.companyId === company) : m.companyRecords;
}

export function driverFacts(m: Model) {
  const home = homeStats(m).per;
  const by = new Map<string, FleetEvent[]>();
  for (const e of m.verified) if (e.driverId) (by.get(e.driverId) ?? by.set(e.driverId, []).get(e.driverId)!).push(e);
  return new Map([...m.drivers, ...m.formerDrivers].map((d) => {
    const evs = (by.get(d.id) ?? []).filter(counted);
    const y = (e: FleetEvent) => within(e, m.asOf, 365);
    const viol = evs.filter((e) => e.type === "violation" && y(e) && !isTruckFault(e, m.rs));
    const acc12 = evs.filter((e) => e.type === "accident" && y(e));
    const insp = evs.filter((e) => e.type === "inspection" && y(e));
    const groups = new Map<string, number>(); for (const v of viol) groups.set(codeGroup(v.code), (groups.get(codeGroup(v.code)) ?? 0) + 1);
    const lateDriver = evs.filter((e) => e.type === "load" && e.attributes.lateCause === "driver" && within(e, m.asOf, 365)).length;
    const onTimePct = d.loads ? Math.round(100 * (1 - lateDriver / d.loads)) : null;
    const facts = {
      violations12: viol.length, accidents12: acc12.length,
      preventable24: evs.filter((e) => e.type === "accident" && e.attributes.fault === "preventable" && within(e, m.asOf, 730)).length,
      preventable12: acc12.filter((e) => e.attributes.fault === "preventable").length,
      nonPreventable12: acc12.filter((e) => e.attributes.fault === "non_preventable").length,
      cleanInspections12: insp.filter((e) => !e.attributes.violationCount).length, inspections12: insp.length,
      repeatCode12: [...groups.values()].some((n) => n >= 2),
      onTimePct, severeOrOos12: viol.filter((e) => severity(e) >= 7 || e.attributes.oos).length,
      severe12: viol.filter((e) => severity(e) >= 7).length, oos12: viol.filter((e) => e.attributes.oos).length,
      daysOut: home.get(d.id)?.daysOutNow ?? 0,
      csaPoints: viol.reduce((s, v) => s + csaPoints({ severity: severity(v), oos: !!v.attributes.oos, occurredAt: v.occurredAt }, m.asOf), 0),
    };
    return [d.id, { ...facts, types: driverTypes(facts, m.rs.typeRules) as DriverType[] }];
  }));
}

/** Company scorecard row. */
export function scorecard(m: Model, company?: CompanyId) {
  const ds = m.drivers.filter((d) => !company || d.companyId === company);
  const ev = eventsFor(m, company).filter((e) => within(e, m.asOf, 365));
  const insp = ev.filter((e) => e.type === "inspection").length;
  const viol = ev.filter((e) => e.type === "violation" && e.attributes.dispute !== "won");
  const miles = ds.reduce((a, d) => a + d.miles, 0);
  const scored = ds.filter((d) => d.score != null);
  const prev = ev.filter((e) => e.type === "accident" && e.attributes.fault === "preventable").length;
  const csa = m.csa.filter((c) => !company || c.company === company);
  const csaStatus = !csa.some((c) => c.percentile != null) ? "No data" : csa.some((c) => c.percentile != null && c.percentile >= c.threshold) ? "Over line" : csa.some((c) => c.percentile != null && c.percentile >= c.threshold - 5) ? "Near line" : "OK";
  return {
    drivers: ds.length, avg: scored.length ? Math.round(scored.reduce((a, d) => a + d.score!, 0) / scored.length) : null,
    viol100: insp ? +(100 * viol.length / insp).toFixed(1) : 0, prevPerM: miles ? +(prev / (miles / 1e6)).toFixed(2) : 0,
    oos: viol.filter((e) => e.attributes.oos && !isTruckFault(e, m.rs)).length, daysOut: homeStats(m, new Set(ds.map((d) => d.id))).avgOut, csaStatus,
  };
}

export function monthKeys(asOf: string, n = 12) {
  return Array.from({ length: n }, (_, i) => { const d = new Date(asOf); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (n - 1 - i)); return d.toISOString().slice(0, 7); });
}
export const monthOf = (iso: string) => iso.slice(0, 7);

/** Home time from DataTruck trips (left home → back home). */
/** Needs only trips, drivers, verified events and asOf. */
export function homeStats(m: Pick<Model, "homeTrips" | "drivers" | "verified" | "asOf">, driverIds?: Set<string>) {
  const now = Date.parse(m.asOf);
  const trips = m.homeTrips.filter((t) => !driverIds || driverIds.has(t.driverId));
  const byDriver = new Map<string, typeof trips>();
  for (const t of trips) (byDriver.get(t.driverId) ?? byDriver.set(t.driverId, []).get(t.driverId)!).push(t);
  const per = [...byDriver.entries()].map(([id, ts]) => {
    const sorted = [...ts].sort((a, b) => a.left.localeCompare(b.left));
    const current = sorted[sorted.length - 1];
    const lastBack = sorted.filter((t) => t.back).map((t) => Date.parse(t.back!)).sort((a, b) => b - a)[0];
    const atHome = !!current?.back && Date.parse(current.back) <= now;
    const daysOutNow = current && !current.back ? Math.round((now - Date.parse(current.left)) / DAY) : 0;
    const in90 = sorted.filter((t) => t.back && now - Date.parse(t.back) < 90 * DAY);
    const outDays = in90.map((t) => (Date.parse(t.back!) - Date.parse(t.left)) / DAY);
    const homeGaps = sorted.slice(1).map((t, i) => (sorted[i].back ? (Date.parse(t.left) - Date.parse(sorted[i].back!)) / DAY : null)).filter((x): x is number => x != null && x >= 0);
    return { id, atHome: atHome && daysOutNow === 0, daysOutNow, sinceHome: lastBack ? Math.round((now - lastBack) / DAY) : 999, trips90: in90.length,
      avgOut: outDays.length ? outDays.reduce((a, b) => a + b, 0) / outDays.length : 0, avgHome: homeGaps.length ? homeGaps.reduce((a, b) => a + b, 0) / homeGaps.length : 0, sorted };
  });
  const avg = (xs: number[]) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : 0);
  // safety events per 1,000 mi by week on the road
  const weekly = [0, 0, 0, 0, 0], exposure = [0, 0, 0, 0, 0];
  for (const p of per) {
    const d = m.drivers.find((x) => x.id === p.id); if (!d) continue;
    const milesPerWeek = d.miles / 52;
    for (const t of p.sorted) {
      const end = t.back ? Date.parse(t.back) : now, start = Date.parse(t.left);
      for (let w = 0; w < 5; w++) if (start + w * 7 * DAY < end) exposure[w] += milesPerWeek;
    }
  }
  const perMap = new Map(per.map((p) => [p.id, p]));
  for (const e of m.verified) {
    if (e.type !== "safety_event" || !e.driverId || (driverIds && !driverIds.has(e.driverId))) continue;
    const p = perMap.get(e.driverId); if (!p) continue;
    const t = Date.parse(e.occurredAt);
    const trip = p.sorted.find((x) => Date.parse(x.left) <= t && t <= (x.back ? Date.parse(x.back) : now));
    if (trip) weekly[Math.min(4, Math.floor((t - Date.parse(trip.left)) / (7 * DAY)))]++;
  }
  const req = trips.filter((t) => now - Date.parse(t.left) < 90 * DAY);
  return {
    per: perMap,
    atHome: per.filter((p) => p.atHome).length, avgOut: avg(per.map((p) => p.avgOut)), avgHome: avg(per.map((p) => p.avgHome)),
    tripsPerDriver: avg(per.map((p) => p.trips90)), out28: per.filter((p) => p.daysOutNow >= 28).length, notHome60: per.filter((p) => p.sinceHome >= 60).length,
    tripHist: [0, 1, 2, 3, 4].map((n) => per.filter((p) => (n === 4 ? p.trips90 >= 4 : p.trips90 === n)).length),
    homeHist: [[0, 2], [2, 3], [3, 4], [4, 99]].map(([a, b]) => per.filter((p) => p.avgHome >= a && p.avgHome < b).length),
    perWeek: weekly.map((n, i) => +(exposure[i] ? (1000 * n) / exposure[i] : 0).toFixed(2)),
    requests: { on_time: req.filter((t) => t.request === "on_time").length, moved_later: req.filter((t) => t.request === "moved_later").length, open: req.filter((t) => t.request === "open").length },
    watch: per.filter((p) => p.daysOutNow >= 28 || p.sinceHome >= 60).sort((a, b) => b.daysOutNow - a.daysOutNow).slice(0, 6),
  };
}
