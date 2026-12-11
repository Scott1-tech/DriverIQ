/** Driver type tags (rules editable in Settings). Pure. */
export interface DriverFacts { violations12: number; accidents12: number; preventable24: number; preventable12: number; cleanInspections12: number; inspections12: number; repeatCode12: boolean; onTimePct: number | null; severeOrOos12: number; daysOut: number }
export interface TypeRules { manyViolations: number; accidentProne: number; lateBelow: number; longOut: number }
export const DEFAULT_TYPE_RULES: TypeRules = { manyViolations: 3, accidentProne: 2, lateBelow: 90, longOut: 28 };
export type DriverType = "many_violations" | "accident_prone" | "accident_clean_insp" | "repeat" | "late" | "severe_oos" | "long_out" | "clean";
export const TYPE_LABEL: Record<DriverType, string> = { many_violations: "Many violations", accident_prone: "Accident-prone", accident_clean_insp: "Accident, clean insp.", repeat: "Repeat offender", late: "Late loads", severe_oos: "Severe / OOS", long_out: "Long time out", clean: "Clean record" };
export const TYPE_RULE: Record<DriverType, (r: TypeRules) => string> = {
  many_violations: (r) => `${r.manyViolations}+ viol., 0 acc. · 12 mo`, accident_prone: (r) => `${r.accidentProne}+ preventable · 24 mo`, accident_clean_insp: () => "Accident + clean insp.",
  repeat: () => "Same code 2+ · 12 mo", late: (r) => `On-time < ${r.lateBelow}%`, severe_oos: () => "Severe 7–10 or OOS", long_out: (r) => `Out ${r.longOut}+ days`, clean: () => "0 viol., 0 acc.",
};
export function driverTypes(f: DriverFacts, r: TypeRules = DEFAULT_TYPE_RULES): DriverType[] {
  const t: DriverType[] = [];
  if (f.violations12 >= r.manyViolations && f.accidents12 === 0) t.push("many_violations");
  if (f.preventable24 >= r.accidentProne) t.push("accident_prone");
  if (f.accidents12 > 0 && f.inspections12 > 0 && f.cleanInspections12 === f.inspections12) t.push("accident_clean_insp");
  if (f.repeatCode12) t.push("repeat");
  if (f.onTimePct != null && f.onTimePct < r.lateBelow) t.push("late");
  if (f.severeOrOos12 > 0) t.push("severe_oos");
  if (f.daysOut >= r.longOut) t.push("long_out");
  if (f.violations12 === 0 && f.accidents12 === 0) t.push("clean");
  return t;
}
