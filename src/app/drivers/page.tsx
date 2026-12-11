import Link from "next/link";
import { load } from "@/data/session";
import { Avatar, MiniBar, Pill, ScoreBadge, Trend, bandFor } from "@/components/ui";
import { CompanySwitch } from "@/components/CompanySwitch";
import { CATEGORIES, CATEGORY_LABEL, type CompanyId } from "@/domain/types";

export default async function Drivers({ searchParams }: { searchParams: Promise<{ risk?: string; co?: string; min?: string; max?: string }> }) {
  const { risk, co, min, max } = await searchParams;
  const { model, user } = await load();
  const allowed = user.memberships.map((m) => m.company);
  const base = model.drivers.filter((d) => !co || d.companyId === (co as CompanyId));
  const count = (t?: string) => (t ? base.filter((d) => d.tier === t).length : base.length);
  const lo = Number(min ?? 0), hi = Number(max ?? 100);
  const rows = base.filter((d) => !risk || d.tier === risk).filter((d) => (min || max ? d.score != null && d.score >= lo && d.score <= hi : true)).sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
  const href = (t?: string) => `/drivers?${new URLSearchParams({ ...(t ? { risk: t } : {}), ...(co ? { co } : {}) })}`;
  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Drivers</h1><CompanySwitch current={co} base="/drivers" allowed={allowed} /></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([[undefined, "All", "#0f1e3d"], ["high", "High risk", "var(--act)"], ["medium", "Medium", "var(--watch)"], ["low", "Low", "var(--good)"]] as const).map(([t, l, c]) => (
          <Link key={l} href={href(t)} className={`card p-4 ${risk === t ? "ring-2 ring-[var(--navy)]" : ""}`}>
            <div className="num text-3xl font-extrabold" style={{ color: c }}>{count(t)}</div><div className="text-sm text-slate-500">{l}</div>
          </Link>
        ))}
      </div>
      <form className="flex flex-wrap items-center gap-2 text-sm" action="/drivers">
        {risk && <input type="hidden" name="risk" value={risk} />}{co && <input type="hidden" name="co" value={co} />}
        <span className="text-slate-500">Score</span>
        <input name="min" type="number" min={0} max={100} defaultValue={min} placeholder="0" className="input w-20" />–
        <input name="max" type="number" min={0} max={100} defaultValue={max} placeholder="100" className="input w-20" />
        <button className="btn btn-ghost">Filter</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="t">
          <thead><tr><th>Driver</th><th>Company</th><th>Score</th>{CATEGORIES.map((c) => <th key={c}>{CATEGORY_LABEL[c]}</th>)}</tr></thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id}>
                <td><Link href={`/drivers/${d.id}`} className="flex items-center gap-3"><Avatar initials={d.initials} size={32} /><div><div className="font-medium">{d.name}</div><div className="text-xs text-slate-500">Truck {d.unitId.slice(1)}</div></div></Link></td>
                <td>{d.companyId}</td>
                <td><div className="flex items-center gap-2"><ScoreBadge score={d.score} /><div className="w-20">{d.score != null && <MiniBar value={d.score} />}</div><Trend delta={d.trend} /></div></td>
                {CATEGORIES.map((c) => <td key={c}>{d.isNew ? <span className="text-xs text-slate-400">–</span> : <Pill band={bandFor(d.categories[c])}><span className="num">{d.categories[c]}</span></Pill>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
