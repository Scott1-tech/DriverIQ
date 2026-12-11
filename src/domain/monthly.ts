/** Month-over-month score movement and its reasons (pure). */
import { evaluateEvent } from "./scoring";
import type { RuleSet } from "./rules";
import type { FleetEvent, IsoDateTime, LedgerLine } from "./types";

export type DropReason = "preventable_accident" | "severe_oos" | "late_loads" | "other_violations" | "samsara" | "other";
export type GainReason = "aged_out" | "clean_month" | "ruled_not_preventable" | "on_time" | "after_coaching" | "other";
export const DROP_LABEL: Record<DropReason, string> = { preventable_accident: "Preventable accident", severe_oos: "Severe / OOS", late_loads: "Late loads", other_violations: "Other violations", samsara: "Samsara", other: "Other" };
export const GAIN_LABEL: Record<GainReason, string> = { aged_out: "Violations aged out", clean_month: "Clean inspections", ruled_not_preventable: "Ruled not preventable", on_time: "On-time improved", after_coaching: "After coaching", other: "Other" };

export interface MoveLine { eventId: string; title: string; delta: number; reason: DropReason | GainReason; category: LedgerLine["category"] }

const sum = (ls: LedgerLine[]) => ls.filter((l) => l.counted && l.target === "driver").reduce((s, l) => s + l.points, 0);

/** Per-event change in counted points between two dates, labelled with a reason. */
export function explainMove(events: FleetEvent[], rules: RuleSet, { from, to, coachedBetween = false }: { from: IsoDateTime; to: IsoDateTime; coachedBetween?: boolean }): MoveLine[] {
  const rs = rules;
  const out: MoveLine[] = [];
  for (const e of events) {
    const lb = Date.parse(e.occurredAt) <= Date.parse(from) ? evaluateEvent(e, rs, { asOf: from }) : [];
    const la = Date.parse(e.occurredAt) <= Date.parse(to) ? evaluateEvent(e, rs, { asOf: to }) : [];
    const before = sum(lb), after = sum(la);
    const category = (la[0] ?? lb[0])?.category ?? "compliance";
    const delta = after - before;
    if (!delta) continue;
    const title = e.attributes.title ?? e.type;
    let reason: DropReason | GainReason;
    if (delta < 0) {
      reason = e.type === "accident" ? "preventable_accident" : e.type === "violation" ? ((e.attributes.severity ?? 0) >= 7 || e.attributes.oos ? "severe_oos" : "other_violations")
        : e.type === "load" ? "late_loads" : e.type === "safety_event" ? "samsara" : "other";
    } else {
      reason = e.type === "inspection" ? "clean_month" : e.type === "violation" ? "aged_out" : e.type === "load" ? "on_time"
        : e.type === "accident" ? "ruled_not_preventable" : coachedBetween ? "after_coaching" : "other";
    }
    out.push({ eventId: e.id, title, delta, reason, category });
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

/** Short "why" text, e.g. "Preventable accident −24", "2 violations aged out +6". */
export function whyText(lines: MoveLine[], max = 2): string[] {
  const groups = new Map<string, { n: number; d: number; title: string }>();
  for (const l of lines) {
    const k = l.reason === "aged_out" ? "aged" : l.eventId;
    const g = groups.get(k) ?? { n: 0, d: 0, title: l.title };
    g.n++; g.d += l.delta; groups.set(k, g);
  }
  return [...groups.entries()].sort((a, b) => Math.abs(b[1].d) - Math.abs(a[1].d)).slice(0, max)
    .map(([k, g]) => `${k === "aged" ? `${g.n} violation${g.n > 1 ? "s" : ""} aged out` : g.title} ${g.d > 0 ? "+" : "−"}${Math.abs(g.d)}`);
}

export function bandMatrix(pairs: { from: string | null; to: string | null }[]) {
  const B = ["good", "watch", "act"] as const;
  return B.map((f) => B.map((t) => pairs.filter((p) => p.from === f && p.to === t).length));
}
