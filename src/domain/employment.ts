/** Who still works here. Pure. */

/** YYYY-MM-DD */
type IsoDate = string;
export interface Employment { driverId: string; ended?: IsoDate }

/** Last day of every driver who left. An open period means they work here; no period at all does too (nobody marked them). */
export function leftDates(periods: Employment[]): Map<string, IsoDate> {
  const open = new Set(periods.filter((p) => !p.ended).map((p) => p.driverId)), out = new Map<string, IsoDate>();
  for (const p of periods) if (p.ended && !open.has(p.driverId) && p.ended > (out.get(p.driverId) ?? "")) out.set(p.driverId, p.ended);
  return out;
}

/** Why a last day can't be saved, or null when it is fine. Dates are YYYY-MM-DD. */
export function leavingProblem(lastDay: IsoDate, hireDate: IsoDate, today: IsoDate): string | null {
  if (lastDay > today) return "The last day can't be in the future.";
  if (lastDay < hireDate.slice(0, 10)) return "The last day can't be before the hire date.";
  return null;
}
