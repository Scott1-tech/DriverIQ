import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { Avatar, MiniBar, ScoreBadge, Trend } from "@/components/ui";
import { CompanySwitch } from "@/components/CompanySwitch";
import { driverFacts } from "@/data/stats";
import { TYPE_LABEL, TYPE_RULE, DEFAULT_TYPE_RULES, type DriverType } from "@/domain/driverTypes";
import { CATEGORY_LABEL, type CompanyId } from "@/domain/types";
import { can } from "@/domain/access";
import { ProblemList, ProblemRow } from "@/components/Problem";
import { mainReason, shortDate } from "@/domain/explain";
import { codeLabel } from "@/data/library";

const TYPES = Object.keys(TYPE_LABEL) as DriverType[];

export default async function Drivers({ searchParams }: { searchParams: Promise<{ band?: string; risk?: string; co?: string; type?: string; min?: string; max?: string }> }) {
  const sp = await searchParams;
  const band = sp.band ?? ({ high: "act", medium: "watch", low: "good" } as Record<string, string>)[sp.risk ?? ""];
  const { co, type, min, max } = sp;
  const { model, user } = await loadPageContext();
  const allowed = user.memberships.map((m) => m.company);
  const canAdd = allowed.some((c) => can.logCoaching(user, c));
  const events = new Map(model.events.map((e) => [e.id, e]));
  /** The main thing pulling the score down, in words. */
  const reason = (d: (typeof model.drivers)[number]) => { const r = d.isNew ? null : mainReason(d.result, model.rs, (id) => { const e = events.get(id); return e ? e.attributes.title ?? codeLabel(e.code) : "Harsh braking rate"; }); return r && `${CATEGORY_LABEL[r.category]}: ${r.top.join(", ")}`; };
  const facts = driverFacts(model);
  const base = model.drivers.filter((d) => !co || d.companyId === (co as CompanyId));
  const lo = Number(min ?? 0), hi = Number(max ?? 100);
  const rows = base.filter((d) => !band || d.band === band).filter((d) => !type || facts.get(d.id)?.types.includes(type as DriverType))
    .filter((d) => (min || max ? d.score != null && d.score >= lo && d.score <= hi : true));
  const attention = rows.filter((d) => d.score != null && d.score < model.rs.bands.good).sort((a, b) => a.score! - b.score!);
  const good = rows.filter((d) => d.score != null && d.score >= model.rs.bands.good).sort((a, b) => b.score! - a.score!);
  const fresh = rows.filter((d) => d.score == null);
  const q = (p: Record<string, string | undefined>) => `/drivers?${new URLSearchParams(Object.entries({ co, band, type, ...p }).filter(([, v]) => v) as [string, string][])}`;
  const nBand = (b?: string) => base.filter((d) => !b || d.band === b).length;

  const Table = ({ list, title }: { list: typeof rows; title: string }) => (
    <section className="card overflow-x-auto">
      <h2 className="px-5 pt-4 text-sm font-semibold text-slate-700">{title} · {list.length}</h2>
      <table className="t">
        <thead><tr><th>#</th><th>Driver</th><th>Score</th><th>Type</th><th className="text-right">Viol.</th><th className="text-right">Severe · OOS</th><th className="text-right">Acc. P / NP</th><th className="text-right">On-time</th><th className="text-right">Days out</th></tr></thead>
        <tbody>
          {list.map((d, i) => { const f = facts.get(d.id)!; return (
            <tr key={d.id}>
              <td className="num text-slate-500">{i + 1}</td>
              <td><Link href={`/drivers/${d.id}`} className="flex items-center gap-3"><Avatar initials={d.initials} size={30} /><div><div className="font-medium">{d.name}</div><div className="text-xs text-slate-600">{d.companyId} · truck {model.unitNo(d.unitId)}</div>{d.band !== "good" && reason(d) && <div className="max-w-64 truncate text-xs text-[var(--watch-text)]">{reason(d)}</div>}</div></Link></td>
              <td><div className="flex items-center gap-2"><ScoreBadge score={d.score} /><div className="w-16">{d.score != null && <MiniBar value={d.score} />}</div><Trend delta={d.trend} /></div></td>
              <td><div className="flex max-w-56 flex-wrap gap-1">{f.types.filter((t) => t !== "clean").slice(0, 3).map((t) => <Link key={t} href={q({ type: t })} className="pill bg-slate-100 text-xs text-slate-600">{TYPE_LABEL[t]}</Link>)}{f.types.includes("clean") && <span className="pill bg-green-50 text-xs text-[var(--good)]">Clean</span>}</div></td>
              <td className="num text-right">{f.violations12}</td>
              <td className="num text-right">{f.severe12 ? <b className="text-[var(--act)]">{f.severe12}</b> : 0} · {f.oos12 ? <b className="text-[var(--act)]">{f.oos12}</b> : 0}</td>
              <td className="num text-right">{f.preventable12 ? <b className="text-[var(--act)]">{f.preventable12}</b> : 0} / {f.nonPreventable12}</td>
              <td className={`num text-right ${f.onTimePct != null && f.onTimePct < 90 ? "font-bold text-[var(--act)]" : ""}`}>{f.onTimePct == null ? "–" : `${f.onTimePct}%`}</td>
              <td className={`num text-right ${f.daysOut >= 28 ? "font-bold text-[var(--watch-text)]" : ""}`}>{f.daysOut}</td>
            </tr>
          ); })}
        </tbody>
      </table>
    </section>
  );

  const former = model.formerDrivers.filter((d) => !co || d.companyId === co);
  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Drivers</h1>{canAdd && model.drivers.length > 0 && <div className="flex gap-2"><Link href="/add-driver" className="btn btn-ghost min-h-10">Add driver</Link><Link href="/add-driver/upload" className="btn btn-ghost min-h-10">Upload a list</Link></div>}</div>
      <CompanySwitch current={co} base="/drivers" allowed={allowed} params={{ band, type }} />
      {!model.drivers.length && <div className="card space-y-3 p-8 text-center"><div className="font-semibold">No drivers yet</div><div className="text-sm text-slate-600">Upload your driver list from Excel, or add one driver at a time.</div><div className="flex flex-wrap justify-center gap-2"><Link href="/add-driver/upload" className="btn">Upload driver list</Link><Link href="/add-driver" className="btn btn-ghost">Add one driver</Link></div></div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([[undefined, "All", "#0f1e3d"], ["act", "Act · under 70", "var(--act)"], ["watch", "Watch · 70–84", "var(--watch)"], ["good", "Good · 85+", "var(--good)"]] as const).map(([b, l, c]) => (
          <Link key={l} href={q({ band: b })} className={`card p-4 ${band === b ? "ring-2 ring-[var(--navy)]" : ""}`}><div className="num text-3xl font-extrabold" style={{ color: c }}>{nBand(b)}</div><div className="text-sm text-slate-500">{l}</div></Link>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {TYPES.map((t) => { const n = base.filter((d) => facts.get(d.id)?.types.includes(t)).length; return (
          <Link key={t} href={q({ type: type === t ? undefined : t })} className={`rounded-xl border bg-white p-3 ${type === t ? "border-[var(--navy)] ring-1 ring-[var(--navy)]" : "border-slate-100"} ${n === 0 ? "opacity-50" : ""}`}>
            <div className="flex items-baseline justify-between"><b className="num text-xl">{n}</b><span className="num text-xs text-slate-500">{base.length ? Math.round((100 * n) / base.length) : 0}%</span></div>
            <div className="text-sm font-medium">{TYPE_LABEL[t]}</div><div className="text-xs text-slate-500">{TYPE_RULE[t](model.rs.typeRules ?? DEFAULT_TYPE_RULES)}</div>
          </Link>
        ); })}
      </div>
      <form className="flex flex-wrap items-center gap-2 text-sm" action="/drivers">
        {band && <input type="hidden" name="band" value={band} />}{co && <input type="hidden" name="co" value={co} />}{type && <input type="hidden" name="type" value={type} />}
        <span className="text-slate-500">Score</span><input name="min" type="number" min={0} max={100} defaultValue={min} placeholder="0" className="input w-20" />–<input name="max" type="number" min={0} max={100} defaultValue={max} placeholder="100" className="input w-20" /><button className="btn btn-ghost">Filter</button>
      </form>
      <Table list={attention} title="Needs attention" />
      <Table list={good} title="Good performance" />
      {fresh.length > 0 && <Table list={fresh} title="New drivers" />}
      {former.length > 0 && !band && !type && <section className="space-y-2"><h2 className="text-sm font-semibold text-slate-700">Left · {former.length}</h2><ProblemList label="Drivers who left">{former.map((d) => <ProblemRow key={d.id} href={`/drivers/${d.id}`} title={d.name} why={`${d.companyId}, last day ${shortDate(d.leftOn!, model.asOf)}`} />)}</ProblemList></section>}
    </div>
  );
}
