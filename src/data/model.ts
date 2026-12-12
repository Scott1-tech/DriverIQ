/** Builds every read model the screens need from seed + decisions + rules. */
import { scoreDriver, bandOf, tierOf, evaluateEvent, type DriverScore } from "@/domain/scoring";
import { FindingStore, runAllPatterns, type Finding } from "@/domain/patterns";
import type { RuleSet } from "@/domain/rules";
import { CATEGORIES, type Band, type Category, type CompanyId, type FleetEvent, type Tier } from "@/domain/types";
import { scopeRows, type User } from "@/domain/access";
import { AS_OF as SAMPLE_AS_OF, CSA, CSA_THRESHOLDS, codeInfo, type Driver } from "./seed";
import type { Dataset } from "./dataset";
import type { AppState } from "./state";
import { rulesOf } from "./state";

const DAY = 86_400_000;
/** End of the month k months before asOf (k = 0 → asOf itself). */
const monthEnd = (asOf: string, k: number) => { const d = new Date(asOf); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k + 1); d.setUTCDate(0); return k === 0 ? asOf : d.toISOString(); };

export interface DriverView extends Driver {
  score: number | null; isNew: boolean; band: Band | null; tier: Tier | null; trend: number;
  categories: Record<Category, number>; monthly: { at: string; score: number | null }[]; result: DriverScore;
  counts: { inspections: number; clean: number; violations: number; disputed: number; accidents: number; preventable: number; claims: number; late: number; lateDriver: number; mvr: number; samsara: number };
  ratePer1000Miles: Record<string, { driver: number; fleet: number }>;
}

export interface Alert {
  id: string; kind: "driver" | "truck" | "state" | "license"; urgency: "act_now" | "this_week"; title: string; at: string; source: string;
  big: string; unit: string; visual: { type: "squares"; n: number } | { type: "bars"; values: number[] } | { type: "none" };
  action: string; href: string; companyId: CompanyId; finding?: string;
}

function applyDecisions(events: FleetEvent[], s: AppState): FleetEvent[] {
  return events.map((e) => {
    const d = s.decisions[e.id];
    if (!d) return e;
    const n: FleetEvent = { ...e, attributes: { ...e.attributes } };
    if (d.fault) n.attributes.fault = d.fault;
    if (d.lateCause) n.attributes.lateCause = d.lateCause;
    if (d.dispute) { n.attributes.dispute = d.dispute; if (d.dispute === "won") n.status = "voided"; }
    if (d.match) { n.driverId = d.match; n.status = "verified"; n.matchConfidence = 1; }
    if (d.reject) n.status = "voided";
    return n;
  });
}

const cache = new Map<string, ReturnType<typeof compute>>();
/**
 * The read model every screen uses. Key fields:
 * - `findings`: open + acknowledged only (what screens show); `allFindings`: every state.
 * - `events`: everything the user may see incl. unmatched; `verified`: only what can count.
 * - `alerts`: open alerts not marked done.
 */
export type FleetModel = ReturnType<typeof compute>;

export function getModel(s: AppState, user: User, ds: Dataset): FleetModel {
  if (ds.source === "db") return compute(s, user, ds); // live data: always fresh
  const key = JSON.stringify([s.rules, s.decisions, s.done, s.findings, user.memberships]);
  if (!cache.has(key)) { if (cache.size > 50) cache.clear(); cache.set(key, compute(s, user, ds)); }
  return cache.get(key)!;
}

function compute(s: AppState, user: User, ds: Dataset) {
  const AS_OF = ds.source === "db" ? new Date().toISOString() : SAMPLE_AS_OF; // per call, never shared
  const rs = rulesOf(s);
  if (rs.activeCompanies?.length) user = { ...user, memberships: user.memberships.filter((m) => rs.activeCompanies!.includes(m.company)) };
  const allEvents = applyDecisions(ds.events, s);
  const events = scopeRows(user, allEvents);
  const drivers = scopeRows(user, ds.drivers);
  const units = scopeRows(user, ds.units);
  const byDriver = new Map<string, FleetEvent[]>();
  for (const e of events) if (e.driverId) (byDriver.get(e.driverId) ?? byDriver.set(e.driverId, []).get(e.driverId)!).push(e);

  const harsh = events.filter((e) => e.status === "verified" && e.type === "safety_event" && (e.attributes.behavior === "harsh_brake" || e.attributes.behavior === "following")).length;
  const fleetMiles = drivers.reduce((a, d) => a + d.miles, 0) || 1;
  const fleetHarshPer1k = ((harsh / fleetMiles) * 1000) * 2; // 6-month window vs 12-month miles

  const behaviorRate = (list: FleetEvent[], b: string, miles: number) => (list.filter((e) => e.type === "safety_event" && e.attributes.behavior === b).length / Math.max(1, miles)) * 1000;
  const fleetRates = Object.fromEntries(["speeding", "harsh_brake", "following", "phone"].map((b) => [b, behaviorRate(events, b, fleetMiles)]));

  const views: DriverView[] = drivers.map((d) => {
    const evs = byDriver.get(d.id) ?? [];
    const scoreAt = (asOf: string) => {
      const months = Math.max(0, (Date.parse(AS_OF) - Date.parse(asOf)) / (30.4 * DAY));
      const frac = Math.max(0.05, 1 - months / 12);
      return scoreDriver({ hireDate: d.hireDate, loadCount: Math.round(d.loads * frac), miles: Math.round(d.miles * frac) }, evs, rs, { asOf, fleetHarshPer1k });
    };
    const result = scoreAt(AS_OF);
    const monthly = Array.from({ length: 12 }, (_, i) => { const at = monthEnd(AS_OF, 11 - i); return { at, score: Date.parse(at) < Date.parse(d.hireDate) ? null : scoreAt(at).total }; });
    const prev = scoreAt(new Date(Date.parse(AS_OF) - 30 * DAY).toISOString()).total;
    const v = (t: string) => evs.filter((e) => e.type === t && e.status === "verified");
    const viol = v("violation"), acc = v("accident"), loads = v("load");
    return {
      ...d, result, score: result.total, isNew: result.isNew, categories: result.categories,
      band: result.total == null ? null : bandOf(result.total, rs), tier: result.total == null ? null : tierOf(result.total, rs),
      trend: result.total != null && prev != null ? result.total - prev : 0, monthly,
      counts: {
        inspections: v("inspection").length, clean: v("inspection").filter((e) => !e.attributes.violationCount).length,
        violations: viol.length, disputed: viol.filter((e) => e.attributes.dispute === "open").length,
        accidents: acc.length, preventable: acc.filter((e) => e.attributes.fault === "preventable").length, claims: acc.length,
        late: loads.length, lateDriver: loads.filter((e) => e.attributes.lateCause === "driver").length,
        mvr: v("mvr_item").length, samsara: v("safety_event").length,
      },
      ratePer1000Miles: Object.fromEntries(Object.keys(fleetRates).map((b) => [b, { driver: behaviorRate(evs, b, d.miles), fleet: fleetRates[b] }])),
    };
  });

  // Patterns
  const verified = events.filter((e) => e.status === "verified");
  const inspectionsByState: Record<string, number> = {};
  for (const e of verified) if (e.type === "inspection" && e.state) inspectionsByState[e.state] = (inspectionsByState[e.state] ?? 0) + 1;
  const workOrdersClosed = Object.fromEntries(ds.workOrders.filter((w) => w.closedAt).map((w) => [w.unitId, w.closedAt!]));
  const scoreHistory = Object.fromEntries(views.map((v) => [v.id, v.monthly.slice(-2).filter((m) => m.score != null).map((m) => ({ at: m.at, score: m.score! }))]));
  const behaviorMiles = Object.fromEntries(views.map((v) => [v.id, Math.round(v.miles / 26)]));
  const csa = ds.source === "db" ? [] : CSA.filter((c) => user.memberships.some((m) => m.company === c.company)).map((c) => ({ ...c, threshold: CSA_THRESHOLDS[c.basic] }));
  const store = new FindingStore(rs);
  for (const c of runAllPatterns({ events: verified, asOf: AS_OF, inspectionsByState, workOrdersClosed, scoreHistory, behaviorMiles, csa }, rs)) store.apply(c, AS_OF);
  for (const [fp, st] of Object.entries(s.findings ?? {})) { store.setState(fp, st.state, st.at); if (st.notUseful) store.markNotUseful(fp); }
  const allFindings = store.all();
  const findings = allFindings.filter((f) => f.state === "open" || f.state === "acknowledged");

  const alerts = buildAlerts(AS_OF, views, verified, findings.filter((f) => f.state === "open"), units.map((u) => u.id));
  const unitLedger = verified.flatMap((e) => evaluateEvent(e, rs, { asOf: AS_OF }).filter((l) => l.target === "unit").map((l) => ({ ...l, unitId: e.unitId!, event: e })));
  return {
    /** Every pattern finding in every state (open, acknowledged, snoozed, resolved, dismissed). */
    allFindings,
    /** Share of findings marked "Not useful", per pattern kind (0–1). */
    falseAlarm: store.falseAlarmRates(),
    /** The reference date for every age/window calculation ("today"). */
    asOf: AS_OF, source: ds.source, workOrders: ds.workOrders, notes: ds.notes, homeTrips: ds.homeTrips.filter((h) => drivers.some((d) => d.id === h.driverId)), rs, events, verified, drivers: views, units, findings, alerts: alerts.filter((a) => !s.done.includes(a.id)), doneCount: alerts.filter((a) => s.done.includes(a.id)).length, unitLedger, csa, fleetRates };
}

function buildAlerts(AS_OF: string, views: DriverView[], verified: FleetEvent[], findings: Finding[], unitIds: string[]): Alert[] {
  const out: Alert[] = [];
  const dv = new Map(views.map((v) => [v.id, v]));
  const recent = (e: FleetEvent, days: number) => Date.parse(AS_OF) - Date.parse(e.occurredAt) < days * DAY;
  // Instant triggers
  for (const e of verified) {
    const d = e.driverId ? dv.get(e.driverId) : undefined;
    if (!d || !recent(e, 30)) continue;
    if (e.type === "accident" && e.attributes.fault === "preventable")
      out.push({ id: `acc-${e.id}`, kind: "driver", urgency: "act_now", title: "Preventable accident", at: e.occurredAt, source: "Claims", big: d.name.split(" ")[0], unit: `${d.score ?? "New"} score`, visual: { type: "bars", values: d.monthly.slice(-6).map((m) => m.score ?? 0) }, action: "Open review", href: `/drivers/${d.id}`, companyId: d.companyId });
    if (e.type === "violation" && e.attributes.oos)
      out.push({ id: `oos-${e.id}`, kind: "driver", urgency: "act_now", title: "Driver out-of-service", at: e.occurredAt, source: "FMCSA", big: d.name.split(" ")[0], unit: `${e.code}`, visual: { type: "squares", n: 1 }, action: "Open review", href: `/drivers/${d.id}`, companyId: d.companyId });
    if (e.type === "mvr_item" && e.attributes.mvrSeverity === "major")
      out.push({ id: `mvr-${e.id}`, kind: "license", urgency: "act_now", title: "MVR major violation", at: e.occurredAt, source: "SambaSafety", big: d.name.split(" ")[0], unit: "major MVR hit", visual: { type: "squares", n: 1 }, action: "Open review", href: `/drivers/${d.id}`, companyId: d.companyId });
  }
  for (const d of views) {
    for (const [doc, date] of [["CDL", d.cdlExpires], ["Medical card", d.medExpires]] as const) {
      const days = Math.ceil((Date.parse(date) - Date.parse(AS_OF)) / DAY);
      if (days <= 30 && days >= 0)
        out.push({ id: `exp-${doc}-${d.id}`, kind: "license", urgency: days <= 7 ? "act_now" : "this_week", title: `${doc} expiring`, at: AS_OF, source: "Documents", big: `${days}`, unit: `days · ${d.name}`, visual: { type: "none" }, action: "Request renewal", href: `/drivers/${d.id}?tab=documents`, companyId: d.companyId });
    }
  }
  // Pattern findings
  for (const f of findings) {
    const first = verified.find((e) => e.id === f.eventIds[0]);
    const companyId = (first?.companyId ?? (f.keys.company as CompanyId)) || "PTG";
    const base = { id: `f-${f.fingerprint}`, at: AS_OF, finding: f.fingerprint, companyId };
    if (f.kind === "state_hot_spot")
      out.push({ ...base, kind: "state", urgency: "this_week", title: `Hot spot · ${f.keys.state}`, source: "Pattern", big: `${f.count}`, unit: `${codeInfo(f.keys.code)?.label ?? f.keys.code} in ${f.keys.state}`, visual: { type: "squares", n: f.count }, action: "Warn drivers", href: `/findings/${encodeURIComponent(f.fingerprint)}` });
    else if (f.kind === "truck_repeat" && unitIds.includes(f.keys.unit))
      out.push({ ...base, kind: "truck", urgency: "act_now", title: `Truck ${f.keys.unit.slice(1)} repeat`, source: "Pattern", big: `${f.count}`, unit: `${codeInfo(f.keys.code)?.label ?? f.keys.code} violations`, visual: { type: "squares", n: f.count }, action: "Open work order", href: `/trucks/${f.keys.unit}` });
    else if (f.kind === "driver_repeat" && dv.get(f.keys.driver)) {
      const d = dv.get(f.keys.driver)!;
      out.push({ ...base, kind: "driver", urgency: "this_week", title: "Repeat violation", source: "Pattern", big: `${f.count}×`, unit: `${f.keys.group} · ${d.name}`, visual: { type: "squares", n: f.count }, action: "Start coaching", href: `/drivers/${d.id}` });
    } else if (f.kind === "score_drop" && dv.get(f.keys.driver)) {
      const d = dv.get(f.keys.driver)!;
      out.push({ ...base, kind: "driver", urgency: d.band === "act" ? "act_now" : "this_week", title: "Score drop", source: "Score", big: `−${f.count}`, unit: `points · ${d.name}`, visual: { type: "bars", values: d.monthly.slice(-6).map((m) => m.score ?? 0) }, action: d.band === "act" ? "Open review" : "Start coaching", href: `/drivers/${d.id}` });
    } else if (f.kind === "fleet_trend")
      out.push({ ...base, kind: "state", urgency: "this_week", title: `${f.keys.company} code trend`, source: "Pattern", big: `${f.count}`, unit: `${codeInfo(f.keys.code)?.label ?? f.keys.code} in 30d`, visual: { type: "squares", n: f.count }, action: "Toolbox talk", href: `/findings/${encodeURIComponent(f.fingerprint)}` });
    else if (f.kind === "csa_line")
      out.push({ ...base, kind: "state", urgency: f.count >= (CSA_THRESHOLDS[f.keys.basic] ?? 65) ? "act_now" : "this_week", title: `CSA · ${f.keys.basic}`, source: "FMCSA", big: `${f.count}%`, unit: `${f.keys.company} percentile`, visual: { type: "bars", values: [f.count, CSA_THRESHOLDS[f.keys.basic]] }, action: "Safety plan", href: `/?co=${f.keys.company}` });
    else if (f.kind === "behavior_spike" && dv.get(f.keys.driver)) {
      const d = dv.get(f.keys.driver)!;
      out.push({ ...base, kind: "driver", urgency: "this_week", title: "Behaviour spike", source: "Samsara", big: `${f.count}`, unit: `${f.keys.behavior} · ${d.name}`, visual: { type: "squares", n: f.count }, action: "Coach with video", href: `/drivers/${d.id}` });
    }
  }
  return out.sort((a, b) => (a.urgency === b.urgency ? b.at.localeCompare(a.at) : a.urgency === "act_now" ? -1 : 1));
}

export { CATEGORIES };
