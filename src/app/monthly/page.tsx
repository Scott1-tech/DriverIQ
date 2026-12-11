import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { Card, Chip, ScoreBadge, Spark, BAND_COLOR, bandFor } from "@/components/ui";
import { CompanySwitch } from "@/components/CompanySwitch";
import { bandMatrix, DROP_LABEL, explainMove, GAIN_LABEL, whyText, type MoveLine } from "@/domain/monthly";
import { CATEGORIES, CATEGORY_LABEL, COMPANIES, type CompanyId } from "@/domain/types";
import { monthOf } from "@/data/stats";

const BANDS = ["good", "watch", "act"] as const;

export default async function Monthly({ searchParams }: { searchParams: Promise<{ m?: string; co?: string }> }) {
  const { m, co } = await searchParams;
  const { model, user } = await loadPageContext();
  const allowed = user.memberships.map((x) => x.company);
  const company = allowed.includes(co as CompanyId) ? (co as CompanyId) : undefined;
  const rs = model.rs;
  const drivers = model.drivers.filter((d) => !company || d.companyId === company);
  const ends = drivers[0]?.monthly.map((x) => x.at) ?? [];
  const idx = Math.min(11, Math.max(1, m ? ends.findIndex((a) => a.startsWith(m)) : 11)) || 11;
  const thisAt = ends[idx], lastAt = ends[idx - 1];
  const band = (s: number | null) => (s == null ? null : bandFor(s, rs.bands.good, rs.bands.watch));
  const byDriver = new Map<string, typeof model.verified>();
  for (const e of model.verified) if (e.driverId) (byDriver.get(e.driverId) ?? byDriver.set(e.driverId, []).get(e.driverId)!).push(e);

  const rows = drivers.map((d) => {
    const a = d.monthly[idx - 1]?.score ?? null, b = d.monthly[idx]?.score ?? null;
    const coached = model.notes.some((n) => n.driverId === d.id && n.at >= lastAt.slice(0, 10) && n.at <= thisAt.slice(0, 10));
    const lines: MoveLine[] = a != null && b != null ? explainMove(byDriver.get(d.id) ?? [], rs, { from: lastAt, to: thisAt, coachedBetween: coached }) : [];
    return { d, a, b, ch: a != null && b != null ? b - a : null, lines, why: whyText(lines), spark: d.monthly.slice(Math.max(0, idx - 5), idx + 1).map((x) => x.score) };
  });
  const scored = rows.filter((r) => r.ch != null);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const avgThis = Math.round(avg(rows.filter((r) => r.b != null).map((r) => r.b!))), avgLast = Math.round(avg(rows.filter((r) => r.a != null).map((r) => r.a!)));
  const improved = scored.filter((r) => r.ch! > 0), declined = scored.filter((r) => r.ch! < 0);
  const matrix = bandMatrix(scored.map((r) => ({ from: band(r.a), to: band(r.b) })));
  const newAct = scored.filter((r) => band(r.b) === "act" && band(r.a) !== "act").length;
  const newlyScored = rows.filter((r) => r.a == null && r.b != null).length;
  const catChange = CATEGORIES.map((c) => ({ c, v: scored.length ? +(scored.reduce((s, r) => s + r.lines.filter((l) => l.category === c).reduce((x, l) => x + l.delta, 0), 0) / scored.length).toFixed(1) : 0 }));
  const maxCat = Math.max(0.1, ...catChange.map((x) => Math.abs(x.v)));
  const inMonth = (iso: string, from: string, to: string) => iso > from && iso <= to;
  const types = [["violation", "Violations"], ["accident", "Accidents"], ["load", "Late loads"], ["inspection", "Inspections"], ["safety_event", "Samsara"]] as const;
  const vis = model.verified.filter((e) => !company || e.companyId === company);
  const prevAt = ends[idx - 2] ?? new Date(Date.parse(lastAt) - 31 * 86_400_000).toISOString();

  const Group = ({ list, gain }: { list: typeof scored; gain: boolean }) => {
    const all = list.flatMap((r) => r.lines.filter((l) => (gain ? l.delta > 0 : l.delta < 0)));
    const total = Math.abs(all.reduce((s, l) => s + l.delta, 0)) || 1;
    const labels = gain ? GAIN_LABEL : DROP_LABEL;
    const share = Object.entries(all.reduce<Record<string, number>>((a, l) => { a[l.reason] = (a[l.reason] ?? 0) + Math.abs(l.delta); return a; }, {})).sort((a, b) => b[1] - a[1]);
    const sorted = [...list].sort((a, b) => (gain ? b.ch! - a.ch! : a.ch! - b.ch!)).slice(0, 10);
    return (
      <Card title={`${gain ? "Biggest improvements" : "Biggest drops"} · ${list.length}`}>
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-xl bg-slate-50 p-2"><div className={`num text-xl font-bold ${gain ? "text-[var(--good)]" : "text-[var(--act)]"}`}>{gain ? "+" : ""}{avg(list.map((r) => r.ch!)).toFixed(1)}</div>avg points</div>
          <div className="rounded-xl bg-slate-50 p-2"><div className="num text-xl font-bold">{gain ? list.filter((r) => band(r.b) === "good" && band(r.a) !== "good").length : list.filter((r) => band(r.b) === "act" && band(r.a) !== "act").length}</div>{gain ? "up to Good" : "into Act"}</div>
          <div className="rounded-xl bg-slate-50 p-2"><div className="num text-xl font-bold">{list.length}</div>drivers</div>
        </div>
        <div className="mt-3 flex h-3 overflow-hidden rounded-full">{share.map(([k, v], i) => <div key={k} title={`${labels[k as keyof typeof labels]} ${Math.round((100 * v) / total)}%`} style={{ width: `${(100 * v) / total}%`, background: gain ? `hsl(142 60% ${35 + i * 10}%)` : `hsl(0 70% ${45 + i * 9}%)` }} />)}</div>
        <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-500">{share.map(([k, v]) => <span key={k}>{labels[k as keyof typeof labels]} {Math.round((100 * v) / total)}%</span>)}</div>
        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">{COMPANIES.filter((c) => allowed.includes(c)).map((c) => <span key={c} className="pill bg-slate-100">{c} {list.filter((r) => r.d.companyId === c).length}</span>)}</div>
        <ul className="mt-3 divide-y divide-slate-100">{sorted.map((r) => (
          <li key={r.d.id}><Link href={`/drivers/${r.d.id}`} className="grid grid-cols-[1fr_80px_auto_44px] items-center gap-2 py-2 text-sm">
            <div className="min-w-0"><div className="truncate font-medium">{r.d.name} <span className="text-xs text-slate-400">{r.d.companyId}</span></div><div className="truncate text-xs text-slate-500">{r.why.join(" · ") || "–"}</div></div>
            <Spark values={r.spark} w={80} h={24} />
            <span className="num text-xs text-slate-500">{r.a} → {r.b}</span>
            <b className={`num text-right ${gain ? "text-[var(--good)]" : "text-[var(--act)]"}`}>{gain ? "+" : ""}{r.ch}</b>
          </Link></li>
        ))}</ul>
      </Card>
    );
  };

  const heat = [...rows].filter((r) => r.b != null).sort((a, b) => (a.ch ?? 0) - (b.ch ?? 0));
  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Monthly changes</h1><CompanySwitch current={company} base="/monthly" allowed={allowed} /></div>
      <div className="flex gap-2 overflow-x-auto pb-1">{ends.slice(1).map((a) => <Chip key={a} href={`/monthly?m=${a.slice(0, 7)}${company ? `&co=${company}` : ""}`} active={a === thisAt}>{new Date(a).toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })}</Chip>)}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {[["Fleet avg", avgThis, avgThis - avgLast], ["Improved", improved.length], ["Declined", declined.length], ["Unchanged", scored.length - improved.length - declined.length], ["New in Act", newAct], ["Newly scored", newlyScored]].map(([l, v, ch]) => (
          <div key={String(l)} className="card p-4"><div className="num text-2xl font-extrabold">{v}{ch != null && <span className={`ml-1 text-xs ${Number(ch) >= 0 ? "text-[var(--good)]" : "text-[var(--act)]"}`}>{Number(ch) >= 0 ? "▲" : "▼"}{Math.abs(Number(ch))}</span>}</div><div className="text-xs text-slate-500">{l}</div></div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Band movement" right={<span className="text-xs text-slate-400">last → this</span>}>
          <div className="grid grid-cols-[60px_repeat(3,1fr)] gap-1 text-center text-xs">
            <span />{BANDS.map((b) => <span key={b} className="font-semibold capitalize" style={{ color: BAND_COLOR[b] }}>{b}</span>)}
            {BANDS.map((f, i) => [<span key={f} className="self-center font-semibold capitalize" style={{ color: BAND_COLOR[f] }}>{f}</span>, ...matrix[i].map((n, j) => <div key={`${f}${j}`} className={`num rounded-lg p-3 text-lg font-bold ${i === j ? "bg-slate-100" : n ? (j > i ? "bg-red-50 text-[var(--act)]" : "bg-green-50 text-[var(--good)]") : "bg-slate-50 text-slate-300"}`}>{n}</div>)])}
          </div>
        </Card>
        <Card title="Avg change by category">
          {catChange.map(({ c, v }) => (
            <div key={c} className="grid grid-cols-[90px_1fr_40px] items-center gap-2 py-1 text-sm"><span>{CATEGORY_LABEL[c]}</span>
              <div className="relative h-3"><span className="absolute left-1/2 h-3 w-px bg-slate-300" /><div className="grow-x absolute h-3 rounded" style={{ background: v < 0 ? "var(--act)" : "var(--good)", width: `${(Math.abs(v) / maxCat) * 50}%`, ...(v < 0 ? { right: "50%" } : { left: "50%" }) }} /></div>
              <span className="num text-right text-xs font-bold">{v > 0 ? "+" : ""}{v}</span></div>
          ))}
        </Card>
        <Card title="Events vs last month">
          {types.map(([t, l]) => { const now = vis.filter((e) => e.type === t && (t !== "load" || e.attributes.late) && inMonth(e.occurredAt, lastAt, thisAt)).length, prev = vis.filter((e) => e.type === t && (t !== "load" || e.attributes.late) && inMonth(e.occurredAt, prevAt, lastAt)).length; return (
            <div key={t} className="flex items-center justify-between py-1 text-sm"><span>{l}</span><span className="num"><b>{now}</b> <span className={`text-xs ${t === "inspection" ? "" : now > prev ? "text-[var(--act)]" : now < prev ? "text-[var(--good)]" : "text-slate-400"}`}>{now === prev ? "±0" : now > prev ? `▲${now - prev}` : `▼${prev - now}`}</span></span></div>
          ); })}
        </Card>
      </div>
      <div className="grid gap-5 lg:grid-cols-2"><Group list={declined} gain={false} /><Group list={improved} gain /></div>
      <Card title="Score heatmap · every driver" right={<span className="text-xs text-slate-400">sorted by this month's change</span>}>
        <div className="max-h-[480px] overflow-auto">
          <table className="text-xs"><thead><tr><th className="sticky left-0 bg-white px-2 text-left">Driver</th>{ends.map((a) => <th key={a} className="px-0.5 font-normal text-slate-400">{monthOf(a).slice(5)}</th>)}<th className="px-2">Δ</th></tr></thead>
            <tbody>{heat.map((r) => (
              <tr key={r.d.id}><td className="sticky left-0 max-w-40 truncate bg-white px-2"><Link href={`/drivers/${r.d.id}`}>{r.d.name}</Link></td>
                {r.d.monthly.map((x, i) => { const b = band(x.score); return <td key={i} className="p-0.5"><div title={`${x.score ?? "–"}`} className={`h-4 w-6 rounded-sm ${i === idx ? "ring-1 ring-black" : ""}`} style={{ background: b ? BAND_COLOR[b] : "#eef2f7", opacity: x.score == null ? 1 : 0.35 + (x.score / 100) * 0.65 }} /></td>; })}
                <td className={`num px-2 font-bold ${(r.ch ?? 0) < 0 ? "text-[var(--act)]" : (r.ch ?? 0) > 0 ? "text-[var(--good)]" : "text-slate-400"}`}>{r.ch ?? "–"}</td></tr>
            ))}</tbody></table>
        </div>
      </Card>
      <div className="text-xs text-slate-400"><ScoreBadge score={avgThis} /> frozen {thisAt?.slice(0, 10)} · rules v{rs.version}</div>
    </div>
  );
}
