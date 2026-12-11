import Link from "next/link";
import { Card } from "./ui";
import { HBars, StackBars } from "./Charts";
import { homeStats, within } from "@/data/stats";
import { COMPANIES, type CompanyId } from "@/domain/types";
import type { getModel } from "@/data/model";

type Model = ReturnType<typeof getModel>;
const DAY = 86_400_000;

export function HomeTime({ model, company }: { model: Model; company?: CompanyId }) {
  const ids = new Set(model.drivers.filter((d) => !company || d.companyId === company).map((d) => d.id));
  const h = homeStats(model, ids);
  const name = (id: string) => model.drivers.find((d) => d.id === id)?.name ?? id;
  const tiles: [string, string | number, boolean?][] = [["At home now", h.atHome], ["Avg days out", h.avgOut], ["Avg home days", h.avgHome], ["Home trips / driver", h.tripsPerDriver], ["Out 28+ days", h.out28, h.out28 > 0], ["Not home 60+", h.notHome60, h.notHome60 > 0]];
  const reqTotal = Math.max(1, h.requests.on_time + h.requests.moved_later + h.requests.open);
  return (
    <Card title="Home time · 90 days" right={<span className="text-xs text-slate-400">DataTruck</span>}>
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6">{tiles.map(([l, v, red]) => <div key={l} className="rounded-xl bg-slate-50 p-3"><div className={`num text-xl font-bold ${red ? "text-[var(--act)]" : ""}`}>{v}</div><div className="text-[11px] text-slate-500">{l}</div></div>)}</div>
      <div className="mt-4 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <div><div className="mb-1 text-xs font-semibold text-slate-500">Home trips per driver</div><StackBars labels={["0", "1", "2", "3", "4+"]} series={[{ name: "Drivers", color: "var(--navy)", values: h.tripHist }]} height={64} /></div>
        <div><div className="mb-1 text-xs font-semibold text-slate-500">Days home per visit</div><StackBars labels={["<2", "2–3", "3–4", "4+"]} series={[{ name: "Drivers", color: "#0ea5e9", values: h.homeHist }]} height={64} /></div>
        <div><div className="mb-1 text-xs font-semibold text-slate-500">Safety events / 1,000 mi · week on road</div><StackBars labels={["W1", "W2", "W3", "W4", "W5+"]} series={[{ name: "per 1,000 mi", color: "var(--act)", values: h.perWeek }]} height={64} /></div>
        <div><div className="mb-1 text-xs font-semibold text-slate-500">Home time requests</div>
          <div className="flex h-4 overflow-hidden rounded-full">{[["on_time", "var(--good)"], ["moved_later", "var(--watch)"], ["open", "#cbd5e1"]].map(([k, c]) => <div key={k} style={{ width: `${(100 * h.requests[k as "open"]) / reqTotal}%`, background: c }} />)}</div>
          <div className="mt-1 flex gap-3 text-xs"><span><b className="num">{h.requests.on_time}</b> on time</span><span><b className="num">{h.requests.moved_later}</b> moved later</span><span><b className="num">{h.requests.open}</b> open</span></div>
          <div className="mt-3 text-xs font-semibold text-slate-500">Drivers to watch</div>
          <ul className="text-sm">{h.watch.map((p) => <li key={p.id}><Link href={`/drivers/${p.id}?tab=home`} className="flex justify-between"><span className="truncate">{name(p.id)}</span><b className="num text-[var(--watch)]">{p.daysOutNow ? `${p.daysOutNow}d out` : `${p.sinceHome}d since home`}</b></Link></li>)}</ul>
        </div>
      </div>
    </Card>
  );
}

export function DeliveryStats({ model, company, allowed }: { model: Model; company?: CompanyId; allowed: CompanyId[] }) {
  const ev = model.verified.filter((e) => e.type === "load" && e.attributes.late && (!company || e.companyId === company) && within(e, model.asOf, 84));
  const ds = model.drivers.filter((d) => !company || d.companyId === company);
  const week = (e: { occurredAt: string }) => 11 - Math.floor((Date.parse(model.asOf) - Date.parse(e.occurredAt)) / (7 * DAY));
  const loadsPerWeek = Math.max(1, ds.reduce((s, d) => s + d.loads, 0) / 52);
  const onTimeWeek = Array.from({ length: 12 }, (_, i) => +(100 * (1 - ev.filter((e) => week(e) === i && e.attributes.lateCause === "driver").length / loadsPerWeek)).toFixed(1));
  const driverLate = ev.filter((e) => e.attributes.lateCause === "driver");
  const avgLate = ev.length ? Math.round(ev.reduce((s, e) => s + (e.attributes.minutesLate ?? 0), 0) / ev.length) : 0;
  const receivers = Object.entries(ev.filter((e) => e.attributes.receiver).reduce<Record<string, number>>((a, e) => { a[e.attributes.receiver!] = (a[e.attributes.receiver!] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const minOT = Math.min(...onTimeWeek, 95) - 1;
  return (
    <Card title="Delivery statistics · 12 weeks" right={<span className="text-xs text-slate-400">DataTruck</span>}>
      <div className="grid grid-cols-3 gap-2"><div className="rounded-xl bg-slate-50 p-3"><div className="num text-xl font-bold">{ev.length}</div><div className="text-[11px] text-slate-500">Late loads</div></div><div className="rounded-xl bg-slate-50 p-3"><div className="num text-xl font-bold text-[var(--act)]">{driverLate.length}</div><div className="text-[11px] text-slate-500">Driver-caused</div></div><div className="rounded-xl bg-slate-50 p-3"><div className="num text-xl font-bold">{Math.floor(avgLate / 60)}h {avgLate % 60}m</div><div className="text-[11px] text-slate-500">Average late</div></div></div>
      <div className="mt-4 text-xs font-semibold text-slate-500">On-time % by week · target 95</div>
      <div className="relative mt-1 flex h-20 items-end gap-1">
        <span className="absolute inset-x-0 border-t border-dashed border-black" style={{ bottom: `${((95 - minOT) / (100 - minOT)) * 100}%` }} />
        {onTimeWeek.map((v, i) => <div key={i} title={`${v}%`} className="grow-y flex-1 rounded-t" style={{ height: `${((v - minOT) / (100 - minOT)) * 100}%`, background: v < 95 ? "var(--act)" : "var(--good)" }} />)}
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div><div className="mb-1 text-xs font-semibold text-slate-500">Driver-caused late · by company</div><HBars color="var(--act)" rows={COMPANIES.filter((c) => allowed.includes(c) && (!company || c === company)).map((c) => ({ label: c, value: driverLate.filter((e) => e.companyId === c).length }))} /></div>
        <div><div className="mb-1 text-xs font-semibold text-slate-500">Pickup vs delivery</div><HBars rows={[{ label: "Pickup", value: ev.filter((e) => e.attributes.stop === "pickup").length }, { label: "Delivery", value: ev.filter((e) => e.attributes.stop !== "pickup").length }]} /></div>
        <div><div className="mb-1 text-xs font-semibold text-slate-500">Receivers · most late loads</div><HBars color="#64748b" rows={receivers.map(([r, n]) => ({ label: r, value: n }))} /></div>
      </div>
    </Card>
  );
}
