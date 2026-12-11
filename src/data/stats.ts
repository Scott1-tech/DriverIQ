/** Derived statistics for the screens (pure over the model). */
import { csaPoints } from "@/domain/csa";
import { driverTypes, type DriverType } from "@/domain/driverTypes";
import { isTruckFault } from "@/domain/scoring";
import { codeGroup } from "@/domain/patterns";
import type { CompanyId, DIQEvent } from "@/domain/types";
import { CODE_LIBRARY_V1 } from "@/domain/codes";
import type { getModel } from "./model";

type Model = ReturnType<typeof getModel>;
const DAY = 86_400_000;
export const within = (e: { occurredAt: string }, asOf: string, days: number) => { const t = Date.parse(asOf) - Date.parse(e.occurredAt); return t >= 0 && t < days * DAY; };
export const libEntry = (code?: string) => CODE_LIBRARY_V1.find((c) => c.code === code);
export const severity = (e: DIQEvent) => e.attributes.severity ?? libEntry(e.code)?.severity ?? 1;
export const sevBand = (s: number) => (s >= 7 ? "severe" : s >= 4 ? "moderate" : "minor") as "severe" | "moderate" | "minor";
const counted = (e: DIQEvent) => e.status === "verified" && e.attributes.dispute !== "won";

export function eventsFor(m: Model, company?: CompanyId) {
  return company ? m.verified.filter((e) => e.companyId === company) : m.verified;
}

export function driverFacts(m: Model) {
  const by = new Map<string, DIQEvent[]>();
  for (const e of m.verified) if (e.driverId) (by.get(e.driverId) ?? by.set(e.driverId, []).get(e.driverId)!).push(e);
  return new Map(m.drivers.map((d) => {
    const evs = (by.get(d.id) ?? []).filter(counted);
    const y = (e: DIQEvent) => within(e, m.asOf, 365);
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
      daysOut: Math.max(0, Math.round(d.homeDays ? 120 / Math.max(1, d.homeDays / 6) : 0)),
      csaPoints: viol.reduce((s, v) => s + csaPoints({ severity: severity(v), oos: !!v.attributes.oos, occurredAt: v.occurredAt }, m.asOf), 0),
    };
    return [d.id, { ...facts, types: driverTypes(facts) as DriverType[] }];
  }));
}

/** Company scorecard row. */
export function scorecard(m: Model, company?: CompanyId) {
  const ds = m.drivers.filter((d) => !company || d.companyId === company);
  const ev = eventsFor(m, company).filter((e) => within(e, m.asOf, 365));
  const insp = ev.filter((e) => e.type === "inspection").length;
  const viol = ev.filter((e) => e.type === "violation" && counted(e));
  const miles = ds.reduce((a, d) => a + d.miles, 0);
  const scored = ds.filter((d) => d.score != null);
  const prev = ev.filter((e) => e.type === "accident" && e.attributes.fault === "preventable").length;
  const csa = m.csa.filter((c) => !company || c.company === company);
  const csaStatus = !csa.some((c) => c.percentile != null) ? "No data" : csa.some((c) => c.percentile != null && c.percentile >= c.threshold) ? "Over line" : csa.some((c) => c.percentile != null && c.percentile >= c.threshold - 5) ? "Near line" : "OK";
  return {
    drivers: ds.length, avg: scored.length ? Math.round(scored.reduce((a, d) => a + d.score!, 0) / scored.length) : null,
    viol100: insp ? +(100 * viol.length / insp).toFixed(1) : 0, prevPerM: miles ? +(prev / (miles / 1e6)).toFixed(2) : 0,
    oos: viol.filter((e) => e.attributes.oos).length, daysOut: ds.length ? Math.round(ds.reduce((a, d) => a + Math.max(0, 70 - d.homeDays), 0) / ds.length) : 0, csaStatus,
  };
}

export function monthKeys(asOf: string, n = 12) {
  return Array.from({ length: n }, (_, i) => { const d = new Date(asOf); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (n - 1 - i)); return d.toISOString().slice(0, 7); });
}
export const monthOf = (iso: string) => iso.slice(0, 7);
