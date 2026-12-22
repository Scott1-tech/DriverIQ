import type { Band, Category, FleetEvent, IsoDateTime, LedgerLine, Tier, Validation } from "./types";
import { CATEGORIES } from "./types";
import { normalizeCode } from "./codes";
import type { RuleSet, RuleId } from "./rules";

const DAY = 86_400_000;
/** Months from `from` to `to` (negative if `to` is earlier). */
export const monthsBetween = ({ from, to }: { from: IsoDateTime; to: IsoDateTime }) => (Date.parse(to) - Date.parse(from)) / (DAY * 30.4375);

/** CSA time weight: 3 (<6 mo), 2 (6-12 mo), 1 (12-24 mo), 0 after. */
export function csaTimeWeight(occurredAt: IsoDateTime, asOf: IsoDateTime): number {
  const m = monthsBetween({ from: occurredAt, to: asOf });
  if (m < 6) return 3;
  if (m < 12) return 2;
  if (m < 24) return 1;
  return 0;
}

export function isTruckFault(event: FleetEvent, rules: RuleSet): boolean {
  const e = event, rs = rules;
  if (e.type !== "violation" || !e.code) return false;
  // FMCSA adds suffixes to the same rule (393.9TS, 393.75A3, 393.9(a)). A listed code covers them; 393.95 is NOT 393.9.
  const code = normalizeCode(e.code);
  return rs.truckFaultCodes.some((c) => { const n = normalizeCode(c); return code.startsWith(n) && (/[a-z]$/.test(n) || !/^\d/.test(code.slice(n.length))); });
}

export interface ScoringContext {
  asOf: IsoDateTime;
  /** Company-average harsh events per 1,000 miles over the same window as the rule (rule 6). */
  fleetHarshPer1k?: number;
}

function line(e: FleetEvent, rs: RuleSet, ruleId: RuleId | "none", category: Category, points: number, counted: boolean, reason: string, target: LedgerLine["target"] = "driver"): LedgerLine {
  return { eventId: e.id, ruleId, ruleVersion: rs.version, category, points: counted ? points : 0, counted, reason, date: e.occurredAt, proof: e.externalRef, target: counted ? target : "none" };
}

/**
 * Turn one event into zero or more ledger lines. Every fairness rule is applied here.
 * Lines with counted=false are kept so the ledger explains "not counted".
 */
export function evaluateEvent(event: FleetEvent, rules: RuleSet, ctx: ScoringContext): LedgerLine[] {
  const e = event, rs = rules;
  const R = rs.rules;
  // Rule 1: no proof, no points.
  if (!e.externalRef?.trim()) return [line(e, rs, "none", "compliance", 0, false, "No proof")];
  // Unmatched / needs review / voided never count.
  if (e.status !== "verified") return [line(e, rs, "none", "compliance", 0, false, e.status === "voided" ? "Voided" : "Not verified")];
  if (Date.parse(e.occurredAt) > Date.parse(ctx.asOf)) return [];
  const age = monthsBetween({ from: e.occurredAt, to: ctx.asOf });
  const expired = (id: RuleId) => age >= R[id].expiresMonths;
  const a = e.attributes;

  switch (e.type) {
    case "violation": {
      // Rule 4: disputes freeze; a won dispute removes the event.
      if (a.dispute === "won") return [line(e, rs, "csa_violation", "compliance", 0, false, "Dispute won")];
      if (a.dispute === "open") return [line(e, rs, "csa_violation", "compliance", 0, false, "Disputed")];
      const out: LedgerLine[] = [];
      const truck = isTruckFault(e, rs); // Rule 5
      if (!expired("csa_violation")) {
        const pts = -Math.abs(R.csa_violation.points) * (a.severity ?? 1) * csaTimeWeight(e.occurredAt, ctx.asOf);
        out.push(line(e, rs, "csa_violation", "compliance", pts, pts !== 0, truck ? "Truck fault" : R.csa_violation.label, truck ? "unit" : "driver"));
      } else out.push(line(e, rs, "csa_violation", "compliance", 0, false, "Expired"));
      if (a.oos && !truck && !expired("oos_violation")) out.push(line(e, rs, "oos_violation", "compliance", R.oos_violation.points, true, R.oos_violation.label));
      return out;
    }
    case "inspection": {
      if (expired("clean_inspection")) return [line(e, rs, "clean_inspection", "compliance", 0, false, "Expired")];
      const clean = (a.violationCount ?? 0) === 0 && (a.level ?? 0) >= 1 && (a.level ?? 0) <= 3;
      return [line(e, rs, "clean_inspection", "compliance", R.clean_inspection.points, clean, clean ? R.clean_inspection.label : "Not clean")];
    }
    case "accident": {
      // Rule 2: only Preventable counts; Pending frozen at zero.
      if (a.fault !== "preventable") return [line(e, rs, "preventable_accident", "accidents", 0, false, a.fault === "pending" ? "Fault pending" : "Non-preventable")];
      if (expired("preventable_accident")) return [line(e, rs, "preventable_accident", "accidents", 0, false, "Expired")];
      const out = [line(e, rs, "preventable_accident", "accidents", R.preventable_accident.points, true, R.preventable_accident.label)];
      if (a.injury || a.towaway) out.push(line(e, rs, "accident_injury_towaway", "accidents", R.accident_injury_towaway.points, true, R.accident_injury_towaway.label));
      return out;
    }
    case "claim":
      return [line(e, rs, "none", "accidents", 0, false, "Counted via accident")];
    case "load": {
      if (!a.late) return [];
      // Rule 3: late loads need a cause code; only driver fault counts.
      if (!a.lateCause) return [line(e, rs, "late_delivery", "ontime", 0, false, "No cause code")];
      if (a.lateCause !== "driver") return [line(e, rs, "late_delivery", "ontime", 0, false, `Cause: ${a.lateCause}`)];
      if (expired("late_delivery")) return [line(e, rs, "late_delivery", "ontime", 0, false, "Expired")];
      return [line(e, rs, "late_delivery", "ontime", R.late_delivery.points, true, R.late_delivery.label)];
    }
    case "refusal": {
      if (a.approvedReason) return [line(e, rs, "refused_load", "reliability", 0, false, "Approved reason")];
      if (expired("refused_load")) return [line(e, rs, "refused_load", "reliability", 0, false, "Expired")];
      return [line(e, rs, "refused_load", "reliability", R.refused_load.points, true, R.refused_load.label)];
    }
    case "mvr_item": {
      const id: RuleId = a.mvrSeverity === "major" ? "mvr_major" : "mvr_minor";
      if (!a.mvrVerified) return [line(e, rs, id, "reliability", 0, false, "Not verified")];
      if (expired(id)) return [line(e, rs, id, "reliability", 0, false, "Expired")];
      return [line(e, rs, id, "reliability", R[id].points, true, R[id].label)];
    }
    case "safety_event": {
      if (a.behavior === "speeding") {
        const over = a.mphOver ?? 0;
        const zone = !!a.zone;
        if (!zone && over < 10) return [line(e, rs, "severe_speeding", "behaviour", 0, false, "<10 mph over")];
        const severe = zone || (over >= 15 && (a.durationSec ?? 0) >= 60);
        if (!severe) return [line(e, rs, "severe_speeding", "behaviour", 0, false, "Not severe")];
        if (expired("severe_speeding")) return [line(e, rs, "severe_speeding", "behaviour", 0, false, "Expired")];
        return [line(e, rs, "severe_speeding", "behaviour", R.severe_speeding.points, true, R.severe_speeding.label)];
      }
      if (a.behavior === "phone" || a.behavior === "seatbelt") {
        if (!a.reviewerConfirmed) return [line(e, rs, "phone_seatbelt", "behaviour", 0, false, "Not confirmed")];
        if (expired("phone_seatbelt")) return [line(e, rs, "phone_seatbelt", "behaviour", 0, false, "Expired")];
        return [line(e, rs, "phone_seatbelt", "behaviour", R.phone_seatbelt.points, true, R.phone_seatbelt.label)];
      }
      // harsh braking / following: scored in aggregate (rule 6), individual events are evidence only
      return [line(e, rs, "harsh_braking", "behaviour", 0, false, "Rate-based")];
    }
  }
}

/** Rule 6: harsh braking / following counted per 1,000 mi vs fleet average, -1 per step over. */
export function harshRatePenalty({ harshEvents, miles, fleetRatePer1000Miles }: { harshEvents: number; miles: number; fleetRatePer1000Miles: number }, rules: RuleSet): number {
  if (miles < 1 || fleetRatePer1000Miles <= 0) return 0;
  const rate = (harshEvents / miles) * 1000;
  if (rate <= fleetRatePer1000Miles) return 0;
  const steps = Math.floor((rate - fleetRatePer1000Miles) / fleetRatePer1000Miles) + 1; // one step per fleet-average over
  return rules.rules.harsh_braking.points * steps;
}

export interface DriverScore {
  total: number | null; // null = New driver (rule 7)
  categories: Record<Category, number>;
  ledger: LedgerLine[];
  ruleVersion: number;
  isNew: boolean;
}

export interface DriverInput {
  hireDate: string;
  loadCount: number;
  /** Miles in the last 12 months. */
  miles: number;
}

export function isNewDriver(driver: DriverInput, rules: RuleSet, asOf: IsoDateTime): boolean {
  const d = driver, rs = rules;
  const days = (Date.parse(asOf) - Date.parse(d.hireDate)) / DAY;
  return days < rs.minDays && d.loadCount < rs.minLoads;
}

export function scoreDriver(driver: DriverInput, events: FleetEvent[], rules: RuleSet, ctx: ScoringContext): DriverScore {
  const d = driver;
  const rs = rules;
  const ledger = events.flatMap((e) => evaluateEvent(e, rs, ctx));
  const harshCount = events.filter(
    (e) => e.status === "verified" && e.type === "safety_event" && (e.attributes.behavior === "harsh_brake" || e.attributes.behavior === "following") &&
      monthsBetween({ from: e.occurredAt, to: ctx.asOf }) < rules.rules.harsh_braking.expiresMonths && monthsBetween({ from: e.occurredAt, to: ctx.asOf }) >= 0,
  ).length;
  const harsh = harshRatePenalty({ harshEvents: harshCount, miles: d.miles * (Math.min(12, rs.rules.harsh_braking.expiresMonths) / 12), fleetRatePer1000Miles: ctx.fleetHarshPer1k ?? 0 }, rs);
  if (harsh) ledger.push({ eventId: "rate:harsh", ruleId: "harsh_braking", ruleVersion: rs.version, category: "behaviour", points: harsh, counted: true, reason: "Rate over fleet", date: ctx.asOf, proof: "samsara:rate", target: "driver" });

  const categories = Object.fromEntries(CATEGORIES.map((c) => [c, 100])) as Record<Category, number>;
  for (const l of ledger) if (l.counted && l.target === "driver") categories[l.category] += l.points;
  for (const c of CATEGORIES) categories[c] = Math.max(0, Math.min(100, categories[c]));
  const isNew = isNewDriver(d, rs, ctx.asOf);
  return { total: isNew ? null : weightedTotal(categories, rs), categories, ledger, ruleVersion: rs.version, isNew };
}

export function weightedTotal(categories: Record<Category, number>, rules: RuleSet): number {
  return Math.round(CATEGORIES.reduce((s, k) => s + categories[k] * rules.weights[k], 0) / 100);
}

export function bandOf(score: number, rules: RuleSet): Band {
  return score >= rules.bands.good ? "good" : score >= rules.bands.watch ? "watch" : "act";
}
export const tierOf = (score: number, rules: RuleSet): Tier => ({ good: "low", watch: "medium", act: "high" } as const)[bandOf(score, rules)];

/** Rule 8: a score never terminates anyone. "Act" only opens a review. */
export function actionForBand(band: Band): "none" | "coaching" | "review" {
  return band === "act" ? "review" : band === "watch" ? "coaching" : "none";
}

export interface TerminationRequest { actorUserId?: string; reason?: string; signedOffBy?: string }
export function validateTermination(request: TerminationRequest): Validation {
  if (!request.actorUserId) return { ok: false, reason: "A person must make the decision" };
  if (!request.reason || request.reason.trim().length < 10) return { ok: false, reason: "Written reason required" };
  if (!request.signedOffBy || request.signedOffBy === request.actorUserId) return { ok: false, reason: "Sign-off by a second person required" };
  return { ok: true };
}
/** Throws with the reason when the request is not valid. */
export function assertValidTermination(request: TerminationRequest): void {
  const check = validateTermination(request);
  if (!check.ok) throw new Error(check.reason);
}
