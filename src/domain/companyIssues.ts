/** Per-company issue detection (Companies screen). Pure; every rule here is tested. */
import type { CompanyId, FleetEvent, IsoDateTime } from "./types";

export interface Issue { urgency: "act_now" | "this_week"; title: string; reason: string; big: string; change: string; action: string; href: string }
export interface CompanyIssueInputs {
  company: CompanyId;
  asOf: IsoDateTime;
  csa: { basic: string; percentile: number | null; threshold: number }[];
  driversInAct: number;
  driversInActLastMonth: number;
  /** Verified events of this company. */
  events: FleetEvent[];
  onTimeThisMonth: number;
  onTimeLastMonth: number;
}
export const CSA_NEAR_MARGIN = 5;
export const ON_TIME_TARGET = 95;
export const SPEEDING_RISING_MIN = 3;

const DAY = 86_400_000;
const pct = (a: number, b: number) => (b ? Math.round((100 * (a - b)) / b) : a ? 100 : 0);

/** Issues sorted ACT NOW first. */
export function companyIssues(i: CompanyIssueInputs): Issue[] {
  const out: Issue[] = [];
  for (const r of i.csa) {
    if (r.percentile == null || r.percentile < r.threshold - CSA_NEAR_MARGIN) continue;
    const over = r.percentile >= r.threshold;
    out.push({ urgency: over ? "act_now" : "this_week", title: `${r.basic} ${over ? "over" : "near"} the alert line`, reason: `${r.percentile}% vs ${r.threshold}% threshold`, big: `${r.percentile}%`, change: "", action: "Safety plan", href: `/companies?c=${i.company}&basic=${encodeURIComponent(r.basic)}#csa` });
  }
  if (i.driversInAct > 0) {
    const d = i.driversInAct - i.driversInActLastMonth;
    out.push({ urgency: "act_now", title: `${i.driversInAct} driver${i.driversInAct > 1 ? "s" : ""} in Act`, reason: "Review meeting needed", big: `${i.driversInAct}`, change: `${d >= 0 ? "+" : ""}${d} vs last month`, action: "Book reviews", href: `/drivers?co=${i.company}&band=act` });
  }
  const ageDays = (e: FleetEvent) => (Date.parse(i.asOf) - Date.parse(e.occurredAt)) / DAY;
  const speeding15 = (from: number, to: number) => i.events.filter((e) => e.type === "safety_event" && e.attributes.behavior === "speeding" && (e.attributes.mphOver ?? 0) >= 15 && ageDays(e) >= from && ageDays(e) < to).length;
  const sNow = speeding15(0, 30), sPrev = speeding15(30, 60);
  if (sNow > sPrev && sNow >= SPEEDING_RISING_MIN)
    out.push({ urgency: "this_week", title: "Speeding 15+ is rising", reason: `${sNow} events in 30 days`, big: `${sNow}`, change: `${pct(sNow, sPrev)}% vs prior`, action: "Coach drivers", href: `/drivers?co=${i.company}` });
  if (i.onTimeThisMonth < ON_TIME_TARGET)
    out.push({ urgency: "this_week", title: "On-time is below target", reason: `${i.onTimeThisMonth}% vs ${ON_TIME_TARGET}% target`, big: `${i.onTimeThisMonth}%`, change: `${(i.onTimeThisMonth - i.onTimeLastMonth).toFixed(1)} vs last month`, action: "See late loads", href: "/review?tab=late" });
  const pending = i.events.filter((e) => e.type === "accident" && (!e.attributes.fault || e.attributes.fault === "pending")).length;
  if (pending > 0)
    out.push({ urgency: "this_week", title: "Accidents waiting for a fault decision", reason: "Pending accidents count for nothing yet", big: `${pending}`, change: "", action: "Review", href: "/review?tab=fault" });
  return out.sort((a, b) => (a.urgency === b.urgency ? 0 : a.urgency === "act_now" ? -1 : 1));
}
