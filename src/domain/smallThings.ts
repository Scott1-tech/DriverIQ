/** Minor problems that are not alerts yet: things nobody has checked, possible duplicates, and faults one step from an alert. Pure. */
import { openDecision, plural, shortDate, signed } from "./explain";
import type { RuleSet } from "./rules";
import { evaluateEvent, isTruckFault } from "./scoring";
import type { CompanyId, FleetEvent, IsoDateTime } from "./types";

export const SMALL_KINDS = { confirm: "Events nobody has checked", cause: "Late loads without a cause", duplicate: "Possible duplicates", truck: "Trucks one step from an alert", dates: "Missing expiry dates" } as const;
export type SmallKind = keyof typeof SMALL_KINDS;
export interface SmallThing {
  id: string; kind: SmallKind; companyId: CompanyId; title: string; why: string; action: string; href: string;
  /** True when a person can tick it off as checked (the others go away once the missing answer is given). */
  checkable: boolean;
}
export interface SmallThingInputs {
  /** Verified events only. */
  events: FleetEvent[];
  drivers: { id: string; companyId: CompanyId; name: string; cdlExpires: string; medExpires: string; leftOn?: string }[];
  truck: (id: string) => string;
  code: (code: string) => string;
  /** Truck + code pairs ("unit|code") that already have an open alert or a finished repair. */
  handledTrucks: Set<string>;
  asOf: IsoDateTime;
}
/** Dates are stored as this when the driver list had none. */
export const NO_DATE = "2099-01-01";
export const hasDate = (iso: string) => !!iso && iso.slice(0, 10) !== NO_DATE;

const DAY = 86_400_000;
const groupBy = <T>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) { const k = key(x); (m.get(k) ?? m.set(k, []).get(k)!).push(x); } return m; };

export function smallThings(i: SmallThingInputs, rules: RuleSet): SmallThing[] {
  const out: SmallThing[] = [];
  const names = new Map(i.drivers.map((d) => [d.id, d.name]));
  const left = new Set(i.drivers.filter((d) => d.leftOn).map((d) => d.id));
  const who = (id?: string) => (id && names.get(id)) || "Unknown driver";
  const events = [...i.events].filter((e) => e.occurredAt <= i.asOf).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  for (const e of events) {
    if (e.driverId && left.has(e.driverId)) continue; // they left: nothing to coach
    const d = openDecision(e), on = shortDate(e.occurredAt, i.asOf);
    if (d?.tab === "confirm") out.push({ id: `small-confirm-${e.id}`, kind: "confirm", companyId: e.companyId, title: `${who(e.driverId)}: ${e.attributes.title ?? "record"} not checked`, why: `${on}. Costs nothing until someone checks it.`, action: d.label, href: `/proof/${e.id}`, checkable: false });
    if (d?.tab === "late") out.push({ id: `small-cause-${e.id}`, kind: "cause", companyId: e.companyId, title: `${who(e.driverId)}: late load has no cause`, why: `${e.externalRef}, ${on}. Without a cause it never counts.`, action: d.label, href: `/proof/${e.id}`, checkable: false });
  }

  const violations = events.filter((e) => e.type === "violation" && e.code && e.attributes.dispute !== "won");
  for (const same of groupBy(violations.filter((e) => e.externalRef), (e) => `${e.externalRef}|${e.code}|${e.driverId ?? ""}`).values()) {
    if (same.length < 2) continue;
    const e = same[0], pts = same.flatMap((x) => evaluateEvent(x, rules, { asOf: i.asOf })).filter((l) => l.counted).reduce((s, l) => s + l.points, 0);
    if (!pts) continue; // too old or disputed: nothing at stake
    out.push({ id: `small-dup-${e.externalRef}-${e.code}-${same.length}`, kind: "duplicate", companyId: e.companyId, title: `${i.code(e.code!)} listed ${same.length === 2 ? "twice" : `${same.length} times`} on one inspection`,
      why: `${e.externalRef}, ${who(e.driverId)}. ${signed(pts)} together, so check it isn't a mistake.`, action: "Check record", href: `/inspections/${encodeURIComponent(e.externalRef)}`, checkable: true });
  }

  const r = rules.patterns.truckRepeat, from = Date.parse(i.asOf) - r.windowDays * DAY;
  for (const [key, xs] of groupBy(violations.filter((e) => e.unitId && !e.attributes.trailer && isTruckFault(e, rules) && Date.parse(e.occurredAt) > from), (e) => `${e.unitId}|${e.code}`)) {
    if (i.handledTrucks.has(key) || xs.length < Math.max(2, r.minEvents - 1)) continue;
    const drivers = new Set(xs.map((e) => e.driverId).filter(Boolean)).size, short = r.minEvents - xs.length;
    out.push({ id: `small-truck-${key}-${xs.length}`, kind: "truck", companyId: xs[0].companyId, title: `Truck ${i.truck(xs[0].unitId!)}: ${i.code(xs[0].code!)}, ${xs.length} of ${r.minEvents}`,
      why: short > 0 ? `${short} more within ${r.windowDays} days makes it an alert.` : `All with ${plural(drivers, "driver")}. A different driver would make it an alert.`,
      action: "Check truck", href: `/trucks/${xs[0].unitId}`, checkable: true });
  }

  for (const d of i.drivers) {
    if (d.leftOn) continue;
    const missing = [!hasDate(d.cdlExpires) && "CDL", !hasDate(d.medExpires) && "medical card"].filter(Boolean);
    if (missing.length) out.push({ id: `small-dates-${d.id}`, kind: "dates", companyId: d.companyId, title: `${d.name}: no ${missing.join(" or ")} expiry date`, why: "Without a date the app can't warn you before it expires.", action: "Add date", href: `/drivers/${d.id}?tab=documents`, checkable: false });
  }
  return out;
}
