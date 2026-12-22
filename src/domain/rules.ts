import type { Category, IsoDateTime, Validation } from "./types";

export interface PointRule {
  id: string;
  label: string;
  category: Category;
  points: number; // negative = deduction; for CSA this is the multiplier sign
  expiresMonths: number;
}

export interface PatternThresholds {
  stateHotSpot: { windowDays: number; minEvents: number; minDrivers: number; rateMultiple: number };
  truckRepeat: { windowDays: number; minEvents: number; minDrivers: number };
  driverRepeat: { windowDays: number; minEvents: number };
  fleetTrend: { recentDays: number; baselineDays: number; minIncreasePct: number; minEvents: number };
  behaviorSpike: { windowDays: number; multiple: number; minMiles: number };
  scoreDrop: { windowDays: number; minDrop: number };
  csaLine: { margin: number };
  alertStep: number;
  cooldownDays: number;
}

export interface RuleSet {
  version: number;
  createdAt: string;
  weights: Record<Category, number>;
  bands: { good: number; watch: number }; // >= good -> good, >= watch -> watch, else act
  rules: Record<RuleId, PointRule>;
  truckFaultCodes: string[];
  patterns: PatternThresholds;
  minDays: number;
  minLoads: number;
  /** Driver type rules (editable in Settings). */
  /** Pilot: only these companies are synced, scored and shown. Empty/undefined = all. */
  activeCompanies?: string[];
  typeRules?: { manyViolations: number; accidentProne: number; lateBelow: number; longOut: number };
}

export type RuleId =
  | "csa_violation"
  | "oos_violation"
  | "clean_inspection"
  | "preventable_accident"
  | "accident_injury_towaway"
  | "late_delivery"
  | "refused_load"
  | "mvr_major"
  | "mvr_minor"
  | "severe_speeding"
  | "phone_seatbelt"
  | "harsh_braking";

export const DEFAULT_TRUCK_FAULT_CODES = [
  "393.9", "393.9A", "393.11", "393.47", "393.48", "393.75", "393.75A", "396.3A1", "396.17C", "393.45", "393.207",
  // Owner's decision (Dec 22, 2026): every other equipment part. Cargo securement (393.100–393.136), warning flags (393.87) and the driver's own trip checks (396.11, 396.13) stay with the driver.
  "393.13", "393.17", "393.19", "393.23", "393.24", "393.25", "393.26", "393.28", "393.30", "393.40", "393.41", "393.42",
  "393.43", "393.44", "393.46", "393.50", "393.51", "393.52", "393.53", "393.55", "393.60", "393.61", "393.65", "393.67",
  "393.68", "393.69", "393.70", "393.71", "393.76", "393.77", "393.78", "393.79", "393.80", "393.81", "393.82", "393.83",
  "393.84", "393.86", "393.88", "393.89", "393.90", "393.91", "393.93", "393.94", "393.95", "393.201", "393.203", "393.205",
  "393.209", "396.5", "396.7",
];

export const DEFAULT_RULESET: RuleSet = {
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  weights: { compliance: 35, accidents: 30, ontime: 15, reliability: 10, behaviour: 10 },
  bands: { good: 85, watch: 70 },
  rules: {
    csa_violation: { id: "csa_violation", label: "CSA violation", category: "compliance", points: -1, expiresMonths: 24 },
    oos_violation: { id: "oos_violation", label: "Out-of-service", category: "compliance", points: -15, expiresMonths: 24 },
    clean_inspection: { id: "clean_inspection", label: "Clean inspection", category: "compliance", points: 3, expiresMonths: 12 },
    preventable_accident: { id: "preventable_accident", label: "Preventable accident", category: "accidents", points: -20, expiresMonths: 36 },
    accident_injury_towaway: { id: "accident_injury_towaway", label: "Injury / towaway", category: "accidents", points: -10, expiresMonths: 36 },
    late_delivery: { id: "late_delivery", label: "Late delivery", category: "ontime", points: -3, expiresMonths: 12 },
    refused_load: { id: "refused_load", label: "Refused / no-show", category: "reliability", points: -4, expiresMonths: 12 },
    mvr_major: { id: "mvr_major", label: "MVR major", category: "reliability", points: -10, expiresMonths: 36 },
    mvr_minor: { id: "mvr_minor", label: "MVR minor", category: "reliability", points: -3, expiresMonths: 24 },
    severe_speeding: { id: "severe_speeding", label: "Severe speeding", category: "behaviour", points: -2, expiresMonths: 6 },
    phone_seatbelt: { id: "phone_seatbelt", label: "Phone / seatbelt", category: "behaviour", points: -5, expiresMonths: 12 },
    harsh_braking: { id: "harsh_braking", label: "Harsh brake / follow", category: "behaviour", points: -1, expiresMonths: 6 },
  },
  truckFaultCodes: DEFAULT_TRUCK_FAULT_CODES,
  patterns: {
    stateHotSpot: { windowDays: 90, minEvents: 5, minDrivers: 3, rateMultiple: 2 },
    truckRepeat: { windowDays: 90, minEvents: 3, minDrivers: 2 },
    driverRepeat: { windowDays: 365, minEvents: 3 },
    fleetTrend: { recentDays: 30, baselineDays: 90, minIncreasePct: 50, minEvents: 4 },
    behaviorSpike: { windowDays: 14, multiple: 2, minMiles: 1000 },
    scoreDrop: { windowDays: 30, minDrop: 10 },
    csaLine: { margin: 5 },
    alertStep: 3,
    cooldownDays: 14,
  },
  minDays: 30,
  minLoads: 10,
};

export function validateWeights(weights: Record<Category, number>): Validation {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  if (Object.values(weights).some((v) => v < 0 || !Number.isFinite(v))) return { ok: false, reason: "Weights must be ≥ 0" };
  return total === 100 ? { ok: true } : { ok: false, reason: `Weights total ${total}, must be 100` };
}

/** Fairness rule 10: every change produces a new version; the old one is untouched. */
export function newRuleVersion(previous: RuleSet, change: Partial<Omit<RuleSet, "version" | "createdAt">>, createdAt: IsoDateTime): RuleSet {
  const next: RuleSet = structuredClone({ ...previous, ...change, version: previous.version + 1, createdAt });
  const check = validateWeights(next.weights);
  if (!check.ok) throw new Error(check.reason);
  return next;
}
