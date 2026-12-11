/** Small SVG-free chart primitives (CSS bars) for "show, don't write". */
export function StackBars({ labels, series, height = 96 }: { labels: string[]; series: { name: string; color: string; values: number[] }[]; height?: number }) {
  const totals = labels.map((_, i) => series.reduce((s, x) => s + x.values[i], 0));
  const max = Math.max(1, ...totals);
  return (
    <div>
      {labels.length <= 14 && <div className="flex gap-1 text-[12px]">{labels.map((l, i) => <span key={l} className="num flex-1 text-center font-semibold text-slate-600">{Number.isInteger(totals[i]) ? totals[i] : totals[i].toFixed(1)}</span>)}</div>}
      <div className="flex items-end gap-1" style={{ height }}>
        {labels.map((l, i) => (
          <div key={l} className="grow-y flex flex-1 flex-col-reverse overflow-hidden rounded-t" style={{ height: `${(totals[i] / max) * 100}%`, minHeight: 2 }} title={`${l}: ${series.map((s) => `${s.name} ${s.values[i]}`).join(" · ")}`}>
            {series.map((s) => <div key={s.name} style={{ flex: s.values[i], background: s.color }} />)}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-xs text-slate-500">{labels.map((l) => <span key={l} className="flex-1 truncate text-center">{l}</span>)}</div>
      <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">{series.map((s) => <span key={s.name} className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>)}</div>
    </div>
  );
}
export function HBars({ rows, color = "var(--navy)", line, suffix = "" }: { rows: { label: string; value: number; href?: string; red?: boolean }[]; color?: string; line?: number; suffix?: string }) {
  const max = Math.max(1, line ?? 0, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(0,96px)_1fr_36px] items-center gap-2 text-sm">
          {r.href ? <a href={r.href} className="truncate text-sky-700">{r.label}</a> : <span className="truncate">{r.label}</span>}
          <div className="relative h-3 rounded-full bg-slate-100">
            <div className="grow-x h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: r.red ? "var(--act)" : color }} />
            {line != null && <span className="absolute -top-1 h-5 w-[2px] bg-black" style={{ left: `${(line / max) * 100}%` }} />}
          </div>
          <span className="num text-right font-bold">{r.value}{suffix}</span>
        </div>
      ))}
    </div>
  );
}
export function SplitBar({ parts }: { parts: { label: string; value: number; color: string; href?: string }[] }) {
  const total = Math.max(1, parts.reduce((s, p) => s + p.value, 0));
  return (
    <div>
      <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">{parts.map((p) => <div key={p.label} className="grow-x" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}</div>
      <div className="mt-2 flex flex-wrap gap-3 text-xs">{parts.map((p) => { const body = <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} /><b className="num">{p.value}</b> {p.label}</span>; return p.href ? <a key={p.label} href={p.href}>{body}</a> : <span key={p.label}>{body}</span>; })}</div>
    </div>
  );
}
