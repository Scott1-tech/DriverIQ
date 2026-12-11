/** 12-month backtest: replay the pattern engine month by month with a threshold set. Pure. */
import { FindingStore, fingerprint, runAllPatterns, type PatternInputs, type PatternKind } from "./patterns";
import type { RuleSet } from "./rules";

export interface BacktestRow { kind: PatternKind; perMonth: number[]; total: number; avgEvents: number }

export function backtest(inputs: PatternInputs, rs: RuleSet, months = 12): { labels: string[]; rows: BacktestRow[] } {
  const end = Date.parse(inputs.asOf);
  const store = new FindingStore(rs);
  const labels: string[] = [];
  const opened = new Map<PatternKind, number[]>();
  const sizes = new Map<PatternKind, number[]>();
  for (let m = months - 1; m >= 0; m--) {
    const at = new Date(end - m * 30.4 * 86_400_000);
    labels.push(at.toISOString().slice(0, 7));
    const idx = months - 1 - m;
    // weekly steps inside the month so short windows still fire
    for (let w = 3; w >= 0; w--) {
      const asOf = new Date(at.getTime() - w * 7 * 86_400_000).toISOString();
      for (const c of runAllPatterns({ ...inputs, asOf, csa: [] }, rs)) {
        const before = store.get(fingerprint(c, rs.version));
        const r = store.apply(c, asOf);
        if (r.alert && (!before || before.state === "open")) {
          if (!opened.has(c.kind)) { opened.set(c.kind, Array(months).fill(0)); sizes.set(c.kind, []); }
          opened.get(c.kind)![idx]++; sizes.get(c.kind)!.push(c.count);
        }
      }
    }
  }
  const rows = [...opened.entries()].map(([kind, perMonth]) => {
    const s = sizes.get(kind)!;
    return { kind, perMonth, total: perMonth.reduce((a, b) => a + b, 0), avgEvents: s.length ? +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1) : 0 };
  }).sort((a, b) => b.total - a.total);
  return { labels, rows };
}

/** Freshness targets (minutes) and stale check. */
export const FRESHNESS_MIN: Record<string, number> = { samsara: 15, datatruck: 30, sambasafety: 120, fmcsa: 24 * 60 };
export const isStale = (source: string, lastSuccess: string | null | undefined, now: string, slack = 1) =>
  !lastSuccess || Date.parse(now) - Date.parse(lastSuccess) > (FRESHNESS_MIN[source] ?? 60) * 60_000 * slack;
