import type { FleetEvent } from "./types";
import type { RuleSet } from "./rules";
import { isTruckFault } from "./scoring";

const DAY = 86_400_000;
export type PatternKind = "state_hot_spot" | "truck_repeat" | "driver_repeat" | "fleet_trend" | "behavior_spike" | "score_drop" | "csa_line";
export type FindingState = "open" | "acknowledged" | "snoozed" | "resolved" | "dismissed";

export interface Candidate {
  kind: PatternKind;
  keys: Record<string, string>;
  eventIds: string[];
  count: number;
  firing: boolean; // threshold met now
}

export interface Finding extends Candidate {
  fingerprint: string;
  ruleVersion: number;
  state: FindingState;
  peak: number;
  lastAlertCount: number;
  openedAt: string;
  closedAt?: string;
  notUseful?: boolean;
}

export const fingerprint = (c: Pick<Candidate, "kind" | "keys">, ruleVersion: number) =>
  [c.kind, ...Object.keys(c.keys).sort().map((k) => `${k}=${c.keys[k]}`), `v${ruleVersion}`].join("|");

const within = (e: FleetEvent, asOf: string, days: number) => {
  const t = Date.parse(asOf) - Date.parse(e.occurredAt);
  return t >= 0 && t < days * DAY;
};
const verifiedViolations = (events: FleetEvent[]) =>
  events.filter((e) => e.type === "violation" && e.status === "verified" && e.attributes.dispute !== "won");

function groupBy<T>(xs: T[], key: (x: T) => string | undefined) {
  const m = new Map<string, T[]>();
  for (const x of xs) { const k = key(x); if (k == null) continue; (m.get(k) ?? m.set(k, []).get(k)!).push(x); }
  return m;
}
const distinct = (xs: (string | undefined)[]) => new Set(xs.filter(Boolean)).size;

export interface PatternInputs {
  events: FleetEvent[];
  asOf: string;
  inspectionsByState?: Record<string, number>; // for precision guard
  workOrdersClosed?: Record<string, string>; // unitId -> ISO closed date (latest)
  scoreHistory?: Record<string, { at: string; score: number }[]>;
  behaviorMiles?: Record<string, number>; // driverId -> miles in window
  csa?: { company: string; basic: string; percentile: number | null; threshold: number }[];
}

export function stateHotSpots(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  const p = rs.patterns.stateHotSpot;
  const vs = verifiedViolations(i.events).filter((e) => within(e, i.asOf, p.windowDays) && e.state);
  const totalInsp = Object.values(i.inspectionsByState ?? {}).reduce((a, b) => a + b, 0);
  const byCode = groupBy(vs, (e) => e.code);
  const out: Candidate[] = [];
  for (const [key, list] of groupBy(vs, (e) => `${e.code}|${e.state}`)) {
    const [code, state] = key.split("|");
    const drivers = distinct(list.map((e) => e.driverId));
    let firing = list.length >= p.minEvents && drivers >= p.minDrivers;
    // precision guard: state rate ≥ multiple × fleet rate for that code
    if (firing && totalInsp > 0) {
      const stateRate = list.length / Math.max(1, i.inspectionsByState?.[state] ?? 0);
      const fleetRate = (byCode.get(code)?.length ?? 0) / totalInsp;
      firing = stateRate >= p.rateMultiple * fleetRate;
    }
    out.push({ kind: "state_hot_spot", keys: { code, state }, eventIds: list.map((e) => e.id), count: list.length, firing });
  }
  return out;
}

export function truckRepeats(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  const p = rs.patterns.truckRepeat;
  const vs = verifiedViolations(i.events).filter((e) => e.unitId && !e.attributes.trailer && isTruckFault(e, rs) && within(e, i.asOf, p.windowDays));
  const out: Candidate[] = [];
  for (const [key, list] of groupBy(vs, (e) => `${e.code}|${e.unitId}`)) {
    const [code, unit] = key.split("|");
    const last = Math.max(...list.map((e) => Date.parse(e.occurredAt)));
    const woClosed = i.workOrdersClosed?.[unit];
    // A closing date without a time means "by the end of that day".
    const quiet = woClosed != null && Date.parse(woClosed) + (woClosed.length === 10 ? DAY : 0) > last; // precision guard
    const firing = !quiet && list.length >= p.minEvents && distinct(list.map((e) => e.driverId)) >= p.minDrivers;
    out.push({ kind: "truck_repeat", keys: { code, unit }, eventIds: list.map((e) => e.id), count: list.length, firing });
  }
  return out;
}

/** The rule number without its suffix: 392.2-SLLS3 → 392.2, 395.8E → 395.8, 392.16 → 392.16. */
export const codeGroup = (code = "") => code.match(/^\d+\.\d+/)?.[0] ?? code;

export function driverRepeats(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  const p = rs.patterns.driverRepeat;
  const vs = verifiedViolations(i.events).filter((e) => e.driverId && !isTruckFault(e, rs) && within(e, i.asOf, p.windowDays));
  return [...groupBy(vs, (e) => `${codeGroup(e.code)}|${e.driverId}`)].map(([k, list]) => {
    const [group, driver] = k.split("|");
    return { kind: "driver_repeat" as const, keys: { group, driver }, eventIds: list.map((e) => e.id), count: list.length, firing: list.length >= p.minEvents };
  });
}

export function fleetTrends(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  const p = rs.patterns.fleetTrend;
  const vs = verifiedViolations(i.events);
  const out: Candidate[] = [];
  for (const [k, list] of groupBy(vs, (e) => `${e.code}|${e.companyId}`)) {
    const [code, company] = k.split("|");
    const recent = list.filter((e) => within(e, i.asOf, p.recentDays));
    const base = list.filter((e) => !within(e, i.asOf, p.recentDays) && within(e, i.asOf, p.recentDays + p.baselineDays));
    const baseRate = base.length / (p.baselineDays / p.recentDays);
    const firing = recent.length >= p.minEvents && recent.length >= baseRate * (1 + p.minIncreasePct / 100);
    out.push({ kind: "fleet_trend", keys: { code, company }, eventIds: recent.map((e) => e.id), count: recent.length, firing });
  }
  return out;
}

export function behaviorSpikes(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  const p = rs.patterns.behaviorSpike;
  const se = i.events.filter((e) => e.type === "safety_event" && e.status === "verified" && e.driverId);
  const out: Candidate[] = [];
  for (const [beh, all] of groupBy(se, (e) => e.attributes.behavior)) {
    const fleetMiles = Object.values(i.behaviorMiles ?? {}).reduce((a, b) => a + b, 0);
    const win = (off: number) => all.filter((e) => { const t = Date.parse(i.asOf) - Date.parse(e.occurredAt); return t >= off * DAY && t < (off + p.windowDays) * DAY; });
    const cur = win(0), prev = win(p.windowDays);
    const fleetCur = fleetMiles ? (cur.length / fleetMiles) * 1000 : 0;
    const fleetPrev = fleetMiles ? (prev.length / fleetMiles) * 1000 : 0;
    for (const [driver, list] of groupBy(cur, (e) => e.driverId)) {
      const miles = i.behaviorMiles?.[driver] ?? 0;
      if (miles < p.minMiles) continue; // precision guard
      const rate = (list.length / miles) * 1000;
      const prevRate = (prev.filter((e) => e.driverId === driver).length / miles) * 1000;
      const firing = fleetCur > 0 && rate >= p.multiple * fleetCur && fleetPrev > 0 && prevRate >= p.multiple * fleetPrev; // 2 weeks running
      out.push({ kind: "behavior_spike", keys: { behavior: beh, driver }, eventIds: list.map((e) => e.id), count: list.length, firing });
    }
  }
  return out;
}

export function scoreDrops(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  const p = rs.patterns.scoreDrop;
  const out: Candidate[] = [];
  for (const [driver, hist] of Object.entries(i.scoreHistory ?? {})) {
    const inWin = hist.filter((h) => { const t = Date.parse(i.asOf) - Date.parse(h.at); return t >= 0 && t <= p.windowDays * DAY; }).sort((a, b) => a.at.localeCompare(b.at));
    if (inWin.length < 2) continue;
    const first = inWin[0].score, last = inWin[inWin.length - 1].score;
    const drop = first - last;
    const crossed = (first >= rs.bands.good && last < rs.bands.good) || (first >= rs.bands.watch && last < rs.bands.watch);
    out.push({ kind: "score_drop", keys: { driver }, eventIds: [], count: Math.max(0, drop), firing: drop >= p.minDrop || crossed });
  }
  return out;
}

export function csaLines(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  return (i.csa ?? []).filter((c) => c.percentile != null).map((c) => ({
    kind: "csa_line" as const, keys: { company: c.company, basic: c.basic }, eventIds: [], count: c.percentile!,
    firing: c.percentile! >= c.threshold - rs.patterns.csaLine.margin,
  }));
}

export function runAllPatterns(inputs: PatternInputs, rules: RuleSet): Candidate[] {
  const i = inputs, rs = rules;
  return [stateHotSpots, truckRepeats, driverRepeats, fleetTrends, behaviorSpikes, scoreDrops, csaLines].flatMap((f) => f(i, rs));
}

/** Which pattern groups an instant (single verified event) run touches. */
export function groupsForEvent(event: FleetEvent, rules: RuleSet): string[] {
  const e = event, rs = rules;
  const g: string[] = [];
  if (e.type === "violation") {
    if (e.state) g.push(`state_hot_spot|${e.code}|${e.state}`);
    if (e.unitId && !e.attributes.trailer && isTruckFault(e, rs)) g.push(`truck_repeat|${e.code}|${e.unitId}`);
    if (e.driverId) g.push(`driver_repeat|${codeGroup(e.code)}|${e.driverId}`);
    g.push(`fleet_trend|${e.code}|${e.companyId}`);
  }
  if (e.type === "safety_event" && e.driverId) g.push(`behavior_spike|${e.attributes.behavior}|${e.driverId}`);
  return g;
}

/** Holds findings and enforces every precision guard. */
export class FindingStore {
  private byFp = new Map<string, Finding>();
  constructor(private readonly rules: RuleSet) {}
  private get rs() { return this.rules; }
  all() { return [...this.byFp.values()]; }
  get(fp: string) { return this.byFp.get(fp); }

  /** Returns whether an alert should go out for this candidate. */
  apply(c: Candidate, now: string): { finding?: Finding; alert: boolean } {
    const fp = fingerprint(c, this.rs.version);
    const f = this.byFp.get(fp);
    const step = this.rs.patterns.alertStep;
    if (!f) {
      if (!c.firing) return { alert: false };
      const nf: Finding = { ...c, fingerprint: fp, ruleVersion: this.rs.version, state: "open", peak: c.count, lastAlertCount: c.count, openedAt: now };
      this.byFp.set(fp, nf);
      return { finding: nf, alert: true };
    }
    const closed = f.state === "resolved" || f.state === "dismissed";
    if (closed) {
      if (!c.firing) return { finding: f, alert: false };
      const inCooldown = f.closedAt && Date.parse(now) - Date.parse(f.closedAt) < this.rs.patterns.cooldownDays * 86_400_000;
      if (inCooldown && c.count <= f.peak) return { finding: f, alert: false };
      Object.assign(f, { ...c, state: "open", closedAt: undefined, peak: Math.max(f.peak, c.count), lastAlertCount: c.count });
      return { finding: f, alert: true };
    }
    // open/ack/snoozed: update evidence; auto-resolve when below threshold
    Object.assign(f, { eventIds: c.eventIds, count: c.count, peak: Math.max(f.peak, c.count) });
    if (!c.firing) { f.state = "resolved"; f.closedAt = now; return { finding: f, alert: false }; }
    if (c.count - f.lastAlertCount >= step) { f.lastAlertCount = c.count; return { finding: f, alert: true }; }
    return { finding: f, alert: false };
  }

  setState(fp: string, state: FindingState, now: string) {
    const f = this.byFp.get(fp); if (!f) return;
    f.state = state;
    if (state === "resolved" || state === "dismissed") f.closedAt = now;
  }
  markNotUseful(fp: string) { const f = this.byFp.get(fp); if (f) f.notUseful = true; }

  /** Monthly false-alarm rate per pattern kind. */
  falseAlarmRates(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, list] of groupBy(this.all(), (f) => f.kind)) out[k] = list.filter((f) => f.notUseful).length / list.length;
    return out;
  }
}

/** Settings preview: how many findings a threshold set would have opened in the last 90 days. */
export function previewFindings(inputs: PatternInputs, rules: RuleSet): number {
  const i = inputs, rs = rules;
  const store = new FindingStore(rs);
  const start = Date.parse(i.asOf) - 90 * 86_400_000;
  let opened = 0;
  const end = Date.parse(i.asOf);
  const points: number[] = [];
  for (let t = start; t < end; t += 7 * 86_400_000) points.push(t);
  points.push(end);
  for (const t of points) {
    const at = new Date(t).toISOString();
    for (const c of runAllPatterns({ ...i, asOf: at }, rs)) {
      const before = store.get(fingerprint(c, rs.version));
      const r = store.apply(c, at);
      if (r.alert && !before) opened++;
    }
  }
  return opened;
}
