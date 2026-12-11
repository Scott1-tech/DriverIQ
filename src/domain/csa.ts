/** FMCSA CSA points: severity (+2 if OOS) × time weight (3: 0–6 mo, 2: 6–12, 1: 12–24, 0 after). */
const DAY = 86_400_000;
const addMonths = (iso: string, m: number) => { const d = new Date(iso); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString(); };

export function timeWeight(occurredAt: string, asOf: string): 0 | 1 | 2 | 3 {
  if (Date.parse(asOf) < Date.parse(occurredAt)) return 3;
  if (Date.parse(asOf) < Date.parse(addMonths(occurredAt, 6))) return 3;
  if (Date.parse(asOf) < Date.parse(addMonths(occurredAt, 12))) return 2;
  if (Date.parse(asOf) < Date.parse(addMonths(occurredAt, 24))) return 1;
  return 0;
}
export const basePoints = (severity: number, oos: boolean) => severity + (oos ? 2 : 0);
export const csaPoints = (v: { severity: number; oos: boolean; occurredAt: string }, asOf: string) => basePoints(v.severity, v.oos) * timeWeight(v.occurredAt, asOf);

/** Dates the points step down 3 → 2 → 1 → 0. */
export const steps = (occurredAt: string) => ({ to2: addMonths(occurredAt, 6), to1: addMonths(occurredAt, 12), dropOff: addMonths(occurredAt, 24) });

/** Month-by-month total points for the next N months if no new violations (countdown chart). */
export function countdown(vs: { severity: number; oos: boolean; occurredAt: string }[], asOf: string, months = 24) {
  return Array.from({ length: months + 1 }, (_, i) => {
    const at = addMonths(asOf, i);
    return { at, points: vs.reduce((s, v) => s + csaPoints(v, at), 0) };
  });
}

/** Citation result → does it count in DriverIQ? (CSA panels still show FMCSA's own numbers.) */
export type Citation = "dismissed" | "reduced" | "pending" | "guilty" | "warning" | undefined;
export function citationEffect(c: Citation, code: string, reducedCode?: string): { counts: boolean; code: string; flagged: boolean } {
  if (c === "dismissed") return { counts: false, code, flagged: false };
  if (c === "reduced") return { counts: true, code: reducedCode ?? code, flagged: false };
  return { counts: true, code, flagged: c === "pending" };
}
export { DAY };
