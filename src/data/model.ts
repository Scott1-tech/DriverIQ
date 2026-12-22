/** Builds every read model the screens need from seed + decisions + rules. */
import { scoreDriver, bandOf, tierOf, evaluateEvent, isTruckFault, type DriverScore } from "@/domain/scoring";
import { FindingStore, runAllPatterns, type Finding } from "@/domain/patterns";
import type { RuleSet } from "@/domain/rules";
import { CATEGORIES, type Band, type Category, type CompanyId, type FleetEvent, type Tier } from "@/domain/types";
import { scopeRows, type User } from "@/domain/access";
import { AS_OF as SAMPLE_AS_OF, CSA, CSA_THRESHOLDS, type Driver } from "./seed";
import type { Dataset } from "./dataset";
import { codeLabel } from "./library";
import { companyRecords, explainFinding, openDecision, plural, type FindingNames } from "@/domain/explain";
import { hasDate, smallThings } from "@/domain/smallThings";
import type { AppState } from "./state";
import { rulesOf } from "./state";

const DAY = 86_400_000;
/** End of the month k months before asOf (k = 0 → asOf itself). */
const monthEnd = (asOf: string, k: number) => { const d = new Date(asOf); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k + 1); d.setUTCDate(0); return k === 0 ? asOf : d.toISOString(); };

export interface DriverView extends Driver {
  score: number | null; isNew: boolean; band: Band | null; tier: Tier | null; trend: number;
  categories: Record<Category, number>; monthly: { at: string; score: number | null }[]; weekly: (number | null)[]; score30: number | null; result: DriverScore;
  counts: { inspections: number; clean: number; violations: number; disputed: number; accidents: number; preventable: number; claims: number; late: number; lateDriver: number; mvr: number; samsara: number };
  ratePer1000Miles: Record<string, { driver: number; fleet: number }>;
}

export interface Alert {
  id: string; kind: "driver" | "truck" | "state" | "license"; urgency: "act_now" | "this_week";
  /** Short type, the same for every alert of its kind (used to group). `headline` + `why` say what is wrong in plain words. */
  title: string; headline: string; why: string; at: string; source: string;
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
    if (d.confirmed) { if (n.type === "mvr_item") n.attributes.mvrVerified = true; else n.attributes.reviewerConfirmed = true; }
    if (d.crashType) n.attributes.crashType = d.crashType;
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
  const key = JSON.stringify([s.rules, s.decisions, s.done, s.findings, s.workOrders, s.closedOrders, s.left, user.memberships]);
  if (!cache.has(key)) { if (cache.size > 50) cache.clear(); cache.set(key, compute(s, user, ds)); }
  return cache.get(key)!;
}

function compute(s: AppState, user: User, ds: Dataset) {
  const AS_OF = ds.source === "db" ? new Date().toISOString() : SAMPLE_AS_OF; // per call, never shared
  const rs = rulesOf(s);
  if (rs.activeCompanies?.length) user = { ...user, memberships: user.memberships.filter((m) => rs.activeCompanies!.includes(m.company)) };
  const allEvents = applyDecisions(ds.events, s);
  const events = scopeRows(user, allEvents);
  const drivers = scopeRows(user, ds.drivers).map((d) => (s.left[d.id] ? { ...d, leftOn: s.left[d.id], unitId: "" } : d)); // everyone, also those who left
  const units = scopeRows(user, ds.units);
  const byDriver = new Map<string, FleetEvent[]>();
  for (const e of events) if (e.driverId) (byDriver.get(e.driverId) ?? byDriver.set(e.driverId, []).get(e.driverId)!).push(e);

  const fleetMiles = drivers.reduce((a, d) => a + d.miles, 0) || 1;
  // Rule 6: compare a driver with their own company's average, over the same months the rule counts. Using "all companies this
  // user may see" would give the same driver a different score depending on who is looking.
  const windowMonths = Math.min(12, rs.rules.harsh_braking.expiresMonths);
  const isHarsh = (e: FleetEvent) => e.status === "verified" && e.type === "safety_event" && (e.attributes.behavior === "harsh_brake" || e.attributes.behavior === "following");
  const harshEvents = events.filter(isHarsh);
  const companyMiles = new Map<string, number>(); for (const d of drivers) companyMiles.set(d.companyId, (companyMiles.get(d.companyId) ?? 0) + d.miles);
  const harshRateCache = new Map<string, number>();
  const companyHarshRate = (company: CompanyId, asOf: string) => {
    const key = `${company}|${asOf}`;
    if (!harshRateCache.has(key)) {
      const to = Date.parse(asOf), from = to - windowMonths * 30.4375 * DAY;
      const n = harshEvents.filter((e) => e.companyId === company && Date.parse(e.occurredAt) > from && Date.parse(e.occurredAt) <= to).length;
      const miles = (companyMiles.get(company) ?? 0) * (windowMonths / 12);
      harshRateCache.set(key, miles > 0 ? (n / miles) * 1000 : 0);
    }
    return harshRateCache.get(key)!;
  };

  const behaviorRate = (list: FleetEvent[], b: string, miles: number) => (list.filter((e) => e.status === "verified" && Date.parse(AS_OF) - Date.parse(e.occurredAt) < 365 * DAY && e.type === "safety_event" && e.attributes.behavior === b).length / Math.max(1, miles)) * 1000;
  const fleetRates = Object.fromEntries(["speeding", "harsh_brake", "following", "phone"].map((b) => [b, behaviorRate(events, b, fleetMiles)]));

  const everyone: DriverView[] = drivers.map((d) => {
    const evs = byDriver.get(d.id) ?? [];
    const scoreAt = (asOf: string) => {
      return scoreDriver({ hireDate: d.hireDate, loadCount: d.loads, miles: d.miles }, evs, rs, { asOf, fleetHarshPer1k: companyHarshRate(d.companyId, asOf) });
    };
    const scoredAt = (asOf: string) => (Date.parse(asOf) < Date.parse(d.hireDate) ? null : scoreAt(asOf).total);
    const result = scoreAt(AS_OF);
    const monthly = Array.from({ length: 12 }, (_, i) => { const at = monthEnd(AS_OF, 11 - i); const frozen = i < 11 ? ds.frozenScores?.get(`${d.id}|${at.slice(0, 7)}`) : undefined; return { at, score: frozen ?? scoredAt(at) }; });
    const weekly = Array.from({ length: 12 }, (_, i) => scoredAt(new Date(Date.parse(AS_OF) - (11 - i) * 7 * DAY).toISOString()));
    const prev = scoredAt(new Date(Date.parse(AS_OF) - 30 * DAY).toISOString());
    const v = (t: string) => evs.filter((e) => e.type === t && e.status === "verified");
    const viol = v("violation"), acc = v("accident"), loads = v("load").filter((e) => e.attributes.late);
    return {
      ...d, result, score: result.total, isNew: result.isNew, categories: result.categories,
      band: result.total == null ? null : bandOf(result.total, rs), tier: result.total == null ? null : tierOf(result.total, rs),
      trend: result.total != null && prev != null ? result.total - prev : 0, monthly, weekly, score30: prev,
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

  // People who left keep their history (it still counts for the company and the truck), but nothing asks for action on them.
  const views = everyone.filter((d) => !d.leftOn), former = everyone.filter((d) => d.leftOn).sort((a, b) => b.leftOn!.localeCompare(a.leftOn!));
  const byId = new Map(everyone.map((v) => [v.id, v])), hasLeft = (id?: string) => !!id && !!byId.get(id)?.leftOn;
  // Patterns
  const verified = events.filter((e) => e.status === "verified");
  const inspectionsByState: Record<string, number> = {};
  for (const e of verified) if (e.type === "inspection" && e.state && Date.parse(AS_OF) - Date.parse(e.occurredAt) < rs.patterns.stateHotSpot.windowDays * DAY) inspectionsByState[e.state] = (inspectionsByState[e.state] ?? 0) + 1;
  const workOrders = [...ds.workOrders, ...s.workOrders].map((w) => ({ ...w, closedAt: s.closedOrders[w.id] ?? w.closedAt }));
  const workOrdersClosed: Record<string, string> = {}; // latest closing date per truck
  for (const w of workOrders) if (w.closedAt && w.closedAt > (workOrdersClosed[w.unitId] ?? "")) workOrdersClosed[w.unitId] = w.closedAt;
  const scoreHistory = Object.fromEntries(views.map((v) => [v.id, [{ at: new Date(Date.parse(AS_OF) - 30 * DAY).toISOString(), score: v.score30 }, { at: AS_OF, score: v.score }].filter((x): x is { at: string; score: number } => x.score != null)]));
  const behaviorMiles = Object.fromEntries(views.map((v) => [v.id, Math.round(v.miles / 26)]));
  const csa = ds.source === "db" ? ds.csa.filter((c) => user.memberships.some((m) => m.company === c.company)) : CSA.filter((c) => user.memberships.some((m) => m.company === c.company)).map((c) => ({ ...c, threshold: CSA_THRESHOLDS[c.basic] }));
  const store = new FindingStore(rs);
  for (const c of runAllPatterns({ events: verified, asOf: AS_OF, inspectionsByState, workOrdersClosed, scoreHistory, behaviorMiles, csa }, rs)) if (!hasLeft(c.keys.driver)) store.apply(c, AS_OF);
  for (const [fp, st] of Object.entries(s.findings ?? {})) { store.setState(fp, st.state, st.at); if (st.notUseful) store.markNotUseful(fp); }
  const allFindings = store.all();
  const findings = allFindings.filter((f) => f.state === "open" || f.state === "acknowledged");

  const unitLedger = verified.filter((e) => !e.attributes.trailer).flatMap((e) => evaluateEvent(e, rs, { asOf: AS_OF }).filter((l) => l.target === "unit").map((l) => ({ ...l, unitId: e.unitId!, event: e })));
  const unitNumber = new Map(units.map((u) => [u.id, u.number]));
  const viewById = byId, eventById = new Map(verified.map((e) => [e.id, e]));
  const names: FindingNames = {
    asOf: AS_OF, driver: (id) => viewById.get(id)?.name ?? "Unknown driver", truck: (id) => unitNumber.get(id) ?? "–", code: codeLabel,
    csaLine: (company, basic) => csa.find((c) => c.company === company && c.basic === basic)?.threshold ?? CSA_THRESHOLDS[basic] ?? 65,
    score: (id) => ({ before: viewById.get(id)?.score30 ?? null, now: viewById.get(id)?.score ?? null }),
  };
  /** Headline, one-line reason and full answer sheet of a finding. */
  const explain = (f: Finding) => explainFinding(f, f.eventIds.map((id) => eventById.get(id)).filter((e): e is FleetEvent => !!e), rs, names);
  const alerts = buildAlerts(AS_OF, views, verified, findings.filter((f) => f.state === "open"), unitNumber, rs, explain, new Set(workOrders.filter((w) => !w.closedAt).map((w) => w.unitId)));
  // Trucks already alerted, or repaired since their last fault, are not "one step away".
  const handledTrucks = new Set(allFindings.filter((f) => f.kind === "truck_repeat").map((f) => `${f.keys.unit}|${f.keys.code}`));
  const lastFault = new Map<string, string>();
  for (const e of verified) if (e.type === "violation" && e.unitId) { const k = `${e.unitId}|${e.code}`; if (e.occurredAt > (lastFault.get(k) ?? "")) lastFault.set(k, e.occurredAt); }
  for (const [k, at] of lastFault) if ((workOrdersClosed[k.split("|")[0]] ?? "") >= at.slice(0, 10)) handledTrucks.add(k);
  const small = smallThings({ events: verified, drivers: everyone, truck: names.truck, code: codeLabel, handledTrucks, asOf: AS_OF }, rs).filter((x) => !s.done.includes(x.id));
  /** Questions only a person can answer. A late load or camera clip of someone who left no longer changes anything. */
  const waiting = events.filter((e) => { const q = openDecision(e); return q && !(hasLeft(e.driverId) && (q.tab === "late" || q.tab === "confirm")); });
  return {
    explain, small, waiting,
    /** Company-level numbers: `verified` plus FMCSA inspections whose driver is not known yet (no driver on them). */
    companyRecords: companyRecords(events),
    /** Any driver by id, including one who left. `drivers` holds only people who work here now. */
    driver: (id?: string) => (id ? byId.get(id) : undefined),
    formerDrivers: former,
    /** Truck number people know ("1003") for an internal id. */
    unitNo: (id?: string) => (id ? unitNumber.get(id) ?? "–" : "–"),
    /** One part of a pattern (driver, truck, code, state…) in words people know, never an internal id. */
    keyLabel: (k: string) => byId.get(k)?.name ?? (unitNumber.has(k) ? `Truck ${unitNumber.get(k)}` : /^\d+\./.test(k) ? codeLabel(k) : k),
    /** Every pattern finding in every state (open, acknowledged, snoozed, resolved, dismissed). */
    allFindings,
    /** Share of findings marked "Not useful", per pattern kind (0–1). */
    falseAlarm: store.falseAlarmRates(),
    /** The reference date for every age/window calculation ("today"). */
    asOf: AS_OF, source: ds.source, workOrders, notes: ds.notes, homeTrips: ds.homeTrips.filter((h) => byId.has(h.driverId) && !hasLeft(h.driverId)), rs, events, verified, drivers: views, units, findings, alerts: alerts.filter((a) => !s.done.includes(a.id)), doneCount: alerts.filter((a) => s.done.includes(a.id)).length, unitLedger, csa, fleetRates };
}

function buildAlerts(AS_OF: string, views: DriverView[], verified: FleetEvent[], findings: Finding[], unitNumbers: Map<string, string>, rs: RuleSet, explain: (f: Finding) => { headline: string; why: string }, inRepair: Set<string>): Alert[] {
  const out: Alert[] = [];
  const dv = new Map(views.map((v) => [v.id, v]));
  const recent = (e: FleetEvent, days: number) => Date.parse(AS_OF) - Date.parse(e.occurredAt) < days * DAY;
  // Instant triggers
  for (const e of verified) {
    const d = e.driverId ? dv.get(e.driverId) : undefined;
    if (!d || !recent(e, 30)) continue;
    if (e.type === "accident" && e.attributes.fault === "preventable")
      out.push({ id: `acc-${e.id}`, kind: "driver", urgency: "act_now", title: "Preventable accident", headline: `${d.name}: preventable accident`, why: `${e.attributes.place ?? e.externalRef}. ${e.attributes.injury ? "Someone was hurt. " : ""}${d.score == null ? "New driver, no score yet." : `Score is now ${d.score}.`}`, at: e.occurredAt, source: "Claims", big: d.name.split(" ")[0], unit: `${d.score ?? "New"} score`, visual: { type: "bars", values: d.monthly.slice(-6).map((m) => m.score ?? 0) }, action: "Open review", href: `/proof/${e.id}`, companyId: d.companyId });
    if (e.type === "violation" && e.attributes.oos && !isTruckFault(e, rs) && e.attributes.dispute !== "open")
      out.push({ id: `oos-${e.id}`, kind: "driver", urgency: "act_now", title: "Driver out-of-service", headline: `${d.name}: put out of service`, why: `${codeLabel(e.code)}${e.state ? ` in ${e.state}` : ""}, inspection ${e.externalRef}.`, at: e.occurredAt, source: "FMCSA", big: d.name.split(" ")[0], unit: `${e.code}`, visual: { type: "squares", n: 1 }, action: "Open review", href: `/proof/${e.id}`, companyId: d.companyId });
    if (e.type === "mvr_item" && e.attributes.mvrSeverity === "major" && e.attributes.mvrVerified)
      out.push({ id: `mvr-${e.id}`, kind: "license", urgency: "act_now", title: "MVR major violation", headline: `${d.name}: major license violation`, why: `${e.attributes.title ?? "Major violation"} on the license record.`, at: e.occurredAt, source: "SambaSafety", big: d.name.split(" ")[0], unit: "major MVR hit", visual: { type: "squares", n: 1 }, action: "Open review", href: `/proof/${e.id}`, companyId: d.companyId });
  }
  for (const d of views) {
    for (const [doc, date] of [["CDL", d.cdlExpires], ["Medical card", d.medExpires]] as const) {
      const days = Math.ceil((Date.parse(date) - Date.parse(AS_OF)) / DAY);
      if (hasDate(date) && days <= 30)
        // 30 / 14 / 7 days are separate alerts, and a renewed document starts over (the date is part of the id).
        out.push({ id: `exp-${doc}-${d.id}-${date}-${days <= 7 ? 7 : days <= 14 ? 14 : 30}`, kind: "license", urgency: days <= 7 ? "act_now" : "this_week", title: days < 0 ? `${doc} expired` : `${doc} expiring`,
          headline: `${d.name}: ${doc === "CDL" ? "CDL" : "medical card"} ${days < 0 ? `expired ${plural(-days, "day")} ago` : days === 0 ? "expires today" : `expires in ${plural(days, "day")}`}`, why: days < 0 ? "This driver can't legally drive until it is renewed." : "After that date this driver can't legally drive.", at: AS_OF, source: "Documents", big: `${Math.abs(days)}`, unit: `${days < 0 ? "days ago" : "days"} · ${d.name}`, visual: { type: "none" }, action: "Request renewal", href: `/drivers/${d.id}?tab=documents`, companyId: d.companyId });
    }
  }
  // Pattern findings
  for (const f of findings) {
    const first = verified.find((e) => e.id === f.eventIds[0]);
    const companyId = (first?.companyId ?? (f.keys.company as CompanyId)) || "PTG";
    // "Done" silences a finding until its count grows by another step (alertStep), then it alerts again.
    const { headline, why } = explain(f);
    const base = { id: `f-${f.fingerprint}#${Math.floor(f.count / Math.max(1, rs.patterns.alertStep))}`, at: AS_OF, finding: f.fingerprint, companyId, headline, why, href: `/findings/${encodeURIComponent(f.fingerprint)}` };
    if (f.kind === "state_hot_spot")
      out.push({ ...base, kind: "state", urgency: "this_week", title: `Hot spot · ${f.keys.state}`, source: "Pattern", big: `${f.count}`, unit: `${codeLabel(f.keys.code)} in ${f.keys.state}`, visual: { type: "squares", n: f.count }, action: "Warn drivers" });
    else if (f.kind === "truck_repeat" && unitNumbers.has(f.keys.unit))
      out.push({ ...base, kind: "truck", urgency: "act_now", title: `Truck ${unitNumbers.get(f.keys.unit)} repeat`, source: "Pattern", big: `${f.count}`, unit: `${codeLabel(f.keys.code)} violations`, visual: { type: "squares", n: f.count }, action: inRepair.has(f.keys.unit) ? "Finish the repair" : "Open work order" });
    else if (f.kind === "driver_repeat" && dv.get(f.keys.driver)) {
      const d = dv.get(f.keys.driver)!;
      out.push({ ...base, kind: "driver", urgency: "this_week", title: "Repeat violation", source: "Pattern", big: `${f.count}×`, unit: `${f.keys.group} · ${d.name}`, visual: { type: "squares", n: f.count }, action: "Start coaching" });
    } else if (f.kind === "score_drop" && dv.get(f.keys.driver)) {
      const d = dv.get(f.keys.driver)!;
      out.push({ ...base, kind: "driver", urgency: d.band === "act" ? "act_now" : "this_week", title: "Score drop", source: "Score", big: `−${f.count}`, unit: `points · ${d.name}`, visual: { type: "bars", values: d.monthly.slice(-6).map((m) => m.score ?? 0) }, action: d.band === "act" ? "Open review" : "Start coaching" });
    } else if (f.kind === "fleet_trend")
      out.push({ ...base, kind: "state", urgency: "this_week", title: `${f.keys.company} code trend`, source: "Pattern", big: `${f.count}`, unit: `${codeLabel(f.keys.code)} in 30d`, visual: { type: "squares", n: f.count }, action: "Toolbox talk" });
    else if (f.kind === "csa_line")
      out.push({ ...base, kind: "state", urgency: f.count >= (CSA_THRESHOLDS[f.keys.basic] ?? 65) ? "act_now" : "this_week", title: `CSA · ${f.keys.basic}`, source: "FMCSA", big: `${f.count}%`, unit: `${f.keys.company} percentile`, visual: { type: "bars", values: [f.count, CSA_THRESHOLDS[f.keys.basic]] }, action: "Safety plan" });
    else if (f.kind === "behavior_spike" && dv.get(f.keys.driver)) {
      const d = dv.get(f.keys.driver)!;
      out.push({ ...base, kind: "driver", urgency: "this_week", title: "Behaviour spike", source: "Samsara", big: `${f.count}`, unit: `${f.keys.behavior} · ${d.name}`, visual: { type: "squares", n: f.count }, action: "Coach with video" });
    }
  }
  return out.sort((a, b) => (a.urgency === b.urgency ? b.at.localeCompare(a.at) : a.urgency === "act_now" ? -1 : 1));
}

export { CATEGORIES };
