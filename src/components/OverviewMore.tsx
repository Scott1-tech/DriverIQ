import Link from "next/link";
import { Card, ScoreBadge } from "./ui";
import { HBars, SplitBar, StackBars } from "./Charts";
import { driverFacts, libEntry, scorecard, severity, sevBand, within } from "@/data/stats";
import { isTruckFault } from "@/domain/scoring";
import { COMPANIES, type CompanyId } from "@/domain/types";
import type { getModel } from "@/data/model";

type Model = ReturnType<typeof getModel>;
const $k = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1000)}k`);

export function OverviewMore({ model, company, allowed }: { model: Model; company?: CompanyId; allowed: CompanyId[] }) {
  const asOf = model.asOf;
  const ev = model.verified.filter((e) => !company || e.companyId === company);
  const drivers = model.drivers.filter((d) => !company || d.companyId === company);
  const y = (e: { occurredAt: string }) => within(e, asOf, 365);
  const insp = ev.filter((e) => e.type === "inspection" && y(e));
  const viol = ev.filter((e) => e.type === "violation" && y(e) && e.attributes.dispute !== "won");
  const dViol = viol.filter((e) => !isTruckFault(e, model.rs));
  const acc = ev.filter((e) => e.type === "accident" && y(e));
  const prev = acc.filter((e) => e.attributes.fault === "preventable"), np = acc.filter((e) => e.attributes.fault === "non_preventable"), pend = acc.filter((e) => !e.attributes.fault || e.attributes.fault === "pending");
  const cost = (l: typeof acc) => l.reduce((s, e) => s + (e.attributes.cost ?? 0), 0);
  const late30 = ev.filter((e) => e.type === "load" && within(e, asOf, 30));
  const lateDriver = late30.filter((e) => e.attributes.lateCause === "driver");
  const loads30 = Math.max(1, Math.round(drivers.reduce((s, d) => s + d.loads, 0) / 12));
  const onTime = +(100 * (1 - lateDriver.length / loads30)).toFixed(1);
  const facts = driverFacts(model);
  const cleanPct = insp.length ? Math.round((100 * insp.filter((e) => !e.attributes.violationCount).length) / insp.length) : 0;
  const oosRate = insp.length ? +((100 * dViol.filter((e) => e.attributes.oos).length) / insp.length).toFixed(1) : 0;
  const sev = { severe: dViol.filter((e) => sevBand(severity(e)) === "severe"), moderate: dViol.filter((e) => sevBand(severity(e)) === "moderate"), minor: dViol.filter((e) => sevBand(severity(e)) === "minor") };
  const topSevere = Object.entries(sev.severe.reduce<Record<string, number>>((a, e) => { a[e.code!] = (a[e.code!] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const causes = ["driver", "shipper_receiver", "breakdown", "weather", "dispatch"] as const;
  const lowestOnTime = drivers.map((d) => ({ d, f: facts.get(d.id)! })).filter((x) => x.f.onTimePct != null).sort((a, b) => a.f.onTimePct! - b.f.onTimePct!).slice(0, 4);
  const review = drivers.filter((d) => d.score != null && d.score < model.rs.bands.watch).sort((a, b) => a.score! - b.score!).slice(0, 8);
  const cos = COMPANIES.filter((c) => allowed.includes(c));
  const cards = cos.map((c) => ({ c, s: scorecard(model, c) }));
  const fleet = scorecard(model);
  const worst = (k: "avg" | "viol100" | "prevPerM" | "oos" | "daysOut") => { const vals = cards.map((x) => x.s[k] ?? 0); return k === "avg" ? Math.min(...vals) : Math.max(...vals); };
  const bandAt = (s: number | null) => (s == null ? null : s >= model.rs.bands.good ? "Good" : s >= model.rs.bands.watch ? "Watch" : "Act");
  const changes = drivers.map((d) => ({ d, from: bandAt(d.monthly[10]?.score ?? null), to: bandAt(d.score) })).filter((x) => x.from && x.to && x.from !== x.to);
  const moved = (from: string, to: string) => changes.filter((x) => x.from === from && x.to === to);

  const Num = ({ v, l, sub, href, red }: { v: string | number; l: string; sub?: string; href?: string; red?: boolean }) => {
    const body = <div className="card h-full p-4"><div className={`num text-2xl font-extrabold ${red ? "text-[var(--act)]" : ""}`}>{v}</div><div className="text-xs font-medium text-slate-600">{l}</div>{sub && <div className="text-[11px] text-slate-400">{sub}</div>}</div>;
    return href ? <Link href={href}>{body}</Link> : body;
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Num v={insp.length} l="Inspections · 12 mo" sub={`${cleanPct}% clean`} href="/patterns" />
        <Num v={`${oosRate}%`} l="Driver OOS rate" sub="per inspection" red={oosRate > 5} />
        <Num v={prev.length} l="Claims · preventable" sub={`${$k(cost(prev))} · our fault`} red={prev.length > 0} href="/review?tab=fault" />
        <Num v={np.length} l="Claims · not preventable" sub={`${np.filter((e) => e.attributes.what === "other_hit_us").length} hit us · ${$k(cost(np))}`} />
        <Num v={lateDriver.length} l="Late · driver caused" sub="30 days" red={lateDriver.length > 0} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title={`Accidents · 12 mo · ${acc.length}`}>
          <SplitBar parts={[{ label: "Preventable", value: prev.length, color: "var(--act)" }, { label: "Not prev.", value: np.length, color: "var(--good)" }, { label: "Pending", value: pend.length, color: "#cbd5e1", href: "/review?tab=fault" }]} />
          <div className="mt-4"><HBars color="var(--good)" rows={[["Other party hit us", "other_hit_us"], ["Hit while parked", "parked"], ["Road / weather", "road_weather"]].map(([l, k]) => ({ label: l, value: np.filter((e) => e.attributes.what === k).length }))} /></div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">{[["Injury", acc.filter((e) => e.attributes.injury).length], ["Towaway", acc.filter((e) => e.attributes.towaway).length], ["Property", acc.filter((e) => !e.attributes.injury && !e.attributes.towaway).length]].map(([l, n]) => <div key={l} className="rounded-xl bg-slate-50 p-2"><div className="num text-lg font-bold">{n}</div>{l}</div>)}</div>
        </Card>
        <Card title={`Violations · 12 mo · ${dViol.length}`}>
          <SplitBar parts={[{ label: "Severe 7–10", value: sev.severe.length, color: "var(--act)" }, { label: "Moderate 4–6", value: sev.moderate.length, color: "var(--watch)" }, { label: "Minor 1–3", value: sev.minor.length, color: "#94a3b8" }]} />
          <div className="mt-3 text-sm">OOS <b className="num text-[var(--act)]">{dViol.filter((e) => e.attributes.oos).length}</b></div>
          <ul className="mt-2 space-y-1.5 text-sm">{topSevere.map(([c, n]) => <li key={c} className="flex items-center gap-2"><Link href={`/codes?code=${encodeURIComponent(c)}`} className="font-mono text-xs text-sky-700">{c}</Link><span className="truncate">{libEntry(c)?.description.split("–")[0]}</span><span className="pill ml-auto bg-red-50 text-[var(--act)]">{libEntry(c)?.severity ?? 7}</span><b className="num">{n}</b></li>)}</ul>
        </Card>
        <Card title="On-time · 30 days">
          <div className="flex items-baseline gap-2"><span className={`num text-3xl font-extrabold ${onTime < 95 ? "text-[var(--act)]" : "text-[var(--good)]"}`}>{onTime}%</span><span className="text-xs text-slate-500">target 95%</span></div>
          <div className="relative mt-2 h-3 rounded-full bg-slate-100"><div className="grow-x h-full rounded-full bg-[var(--navy)]" style={{ width: `${onTime}%` }} /><span className="absolute -top-1 h-5 w-[2px] bg-black" style={{ left: "95%" }} /></div>
          <div className="mt-4"><HBars rows={causes.map((c) => ({ label: c === "shipper_receiver" ? "Shipper/receiver" : c[0].toUpperCase() + c.slice(1), value: late30.filter((e) => e.attributes.lateCause === c).length, red: c === "driver" }))} /></div>
          <ul className="mt-3 space-y-1 text-sm">{lowestOnTime.map(({ d, f }) => <li key={d.id}><Link href={`/drivers/${d.id}`} className="flex justify-between"><span className="truncate">{d.name}</span><b className="num text-[var(--act)]">{f.onTimePct}%</b></Link></li>)}</ul>
        </Card>
      </div>

      <Card title="Drivers to review">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Driver</th><th>Co.</th><th className="text-right">Prev.</th><th className="text-right">NP · hit us</th><th className="text-right">Severe</th><th className="text-right">OOS</th><th className="text-right">On-time</th><th>Score</th></tr></thead><tbody>
          {review.map((d) => { const f = facts.get(d.id)!; return (
            <tr key={d.id}><td><Link href={`/drivers/${d.id}`} className="font-medium">{d.name}</Link></td><td>{d.companyId}</td><td className="num text-right">{f.preventable12 ? <b className="text-[var(--act)]">{f.preventable12}</b> : 0}</td><td className="num text-right">{f.nonPreventable12}</td>
              <td className="num text-right">{f.severe12}</td><td className="num text-right">{f.oos12}</td><td className="num text-right">{f.onTimePct}%</td><td><ScoreBadge score={d.score} /></td></tr>
          ); })}
        </tbody></table></div>
      </Card>

      <Card title="Company scorecard · 12 mo" right={<span className="text-xs text-slate-400">red = worst of five</span>}>
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Company</th><th className="text-right">Drivers</th><th className="text-right">Avg score</th><th className="text-right">Viol. / 100 insp.</th><th className="text-right">Prev. / 1M mi</th><th className="text-right">Driver OOS</th><th className="text-right">Days out</th><th>CSA</th></tr></thead><tbody>
          {[...cards.map((x) => ({ c: x.c as string, s: x.s, link: `/?co=${x.c}` })), { c: "Fleet", s: fleet, link: "/" }].map(({ c, s, link }) => { const red = (k: Parameters<typeof worst>[0]) => c !== "Fleet" && cards.length > 1 && (s[k] ?? 0) === worst(k) ? "font-bold text-[var(--act)]" : ""; return (
            <tr key={c} className={c === "Fleet" ? "bg-slate-50 font-semibold" : ""}><td><Link href={link}>{c}</Link></td><td className="num text-right">{s.drivers}</td><td className={`num text-right ${red("avg")}`}>{s.avg ?? "–"}</td><td className={`num text-right ${red("viol100")}`}>{s.viol100}</td><td className={`num text-right ${red("prevPerM")}`}>{s.prevPerM}</td><td className={`num text-right ${red("oos")}`}>{s.oos}</td><td className={`num text-right ${red("daysOut")}`}>{s.daysOut}</td>
              <td><span className={`pill ${s.csaStatus === "Over line" ? "bg-orange-50 text-[var(--csa)]" : s.csaStatus === "Near line" ? "bg-amber-50 text-[var(--watch)]" : s.csaStatus === "OK" ? "bg-green-50 text-[var(--good)]" : "bg-slate-100 text-slate-500"}`}>{s.csaStatus}</span></td></tr>
          ); })}
        </tbody></table></div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="This month · band changes" right={<Link href="/monthly" className="text-xs font-semibold text-sky-700">Monthly →</Link>}>
          <div className="grid grid-cols-2 gap-2">{([["Good", "Watch", "var(--watch)"], ["Watch", "Act", "var(--act)"], ["Watch", "Good", "var(--good)"], ["Act", "Watch", "var(--watch)"]] as const).map(([a, b, c]) => (
            <div key={a + b} className="rounded-xl bg-slate-50 p-3"><div className="num text-2xl font-bold" style={{ color: c }}>{moved(a, b).length}</div><div className="text-xs text-slate-500">{a} → {b}</div></div>
          ))}</div>
        </Card>
        <Card title="Follow-up">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Link href="/drivers?band=act" className="rounded-xl bg-slate-50 p-3"><div className="num text-2xl font-bold">{drivers.filter((d) => d.band === "act").length}</div><div className="text-xs text-slate-500">Reviews due</div></Link>
            <div className="rounded-xl bg-slate-50 p-3"><div className="num text-2xl font-bold">{model.notes.filter((n) => drivers.some((d) => d.id === n.driverId) && Date.parse(asOf) - Date.parse(n.at) < 31 * 86_400_000).length}</div><div className="text-xs text-slate-500">Coaching done</div></div>
            <Link href="/review?tab=dispute" className="rounded-xl bg-slate-50 p-3"><div className="num text-2xl font-bold">{ev.filter((e) => e.attributes.dispute === "open").length}</div><div className="text-xs text-slate-500">Disputes open</div></Link>
          </div>
        </Card>
      </div>

      <Card title="Delivery statistics · 12 weeks">
        <StackBars labels={Array.from({ length: 12 }, (_, i) => `W${i + 1}`)} series={[
          { name: "Driver", color: "var(--act)", values: Array.from({ length: 12 }, (_, i) => ev.filter((e) => e.type === "load" && e.attributes.lateCause === "driver" && Math.floor((Date.parse(asOf) - Date.parse(e.occurredAt)) / (7 * 86_400_000)) === 11 - i).length) },
          { name: "Other cause", color: "#cbd5e1", values: Array.from({ length: 12 }, (_, i) => ev.filter((e) => e.type === "load" && e.attributes.late && e.attributes.lateCause !== "driver" && Math.floor((Date.parse(asOf) - Date.parse(e.occurredAt)) / (7 * 86_400_000)) === 11 - i).length) },
        ]} height={80} />
      </Card>
    </>
  );
}
