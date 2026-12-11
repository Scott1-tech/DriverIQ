export interface CsaRow { basic: string; percentile: number | null; threshold: number }
export function CsaPanel({ rows }: { rows: CsaRow[] }) {
  return (
    <div className="divide-y divide-slate-100">
      {rows.map((r) => {
        const over = r.percentile != null && r.percentile >= r.threshold;
        return (
          <div key={r.basic} className="grid grid-cols-[minmax(110px,1fr)_2fr_48px_20px] items-center gap-3 py-2.5">
            <span className="text-sm font-medium">{r.basic}</span>
            {r.percentile == null ? <span className="text-xs text-slate-500">{r.basic === "Drugs/Alcohol" ? "None" : "No data"}</span> : (
              <div className="relative h-3 rounded-full bg-slate-100">
                <div className="grow-x h-full rounded-full" style={{ width: `${r.percentile}%`, background: over ? "var(--csa)" : r.percentile >= r.threshold - 5 ? "var(--watch)" : "#64748b" }} />
                <span className="absolute -top-1 h-5 w-[3px] rounded bg-black" style={{ left: `${r.threshold}%` }} title={`Alert line ${r.threshold}%`} />
              </div>
            )}
            <span className="num text-right text-sm font-bold">{r.percentile == null ? "–" : `${r.percentile}%`}</span>
            <span aria-label={over ? "Over alert line" : undefined} className="text-center font-black text-[var(--csa)]">{over ? "!" : ""}</span>
          </div>
        );
      })}
    </div>
  );
}
