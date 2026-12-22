import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { codeLabel } from "@/data/library";
import { SafetyStats } from "@/components/SafetyStats";
import { DeliveryStats, HomeTime, OnTime } from "@/components/HomeAndDelivery";
import { StateMap } from "@/components/StateMap";
import { Card, Chip, Squares, Trend } from "@/components/ui";
import { HBars, StackBars } from "@/components/Charts";
import { CompanySwitch } from "@/components/CompanySwitch";
import { isTruckFault } from "@/domain/scoring";
import { libEntry, monthKeys, monthOf, scorecard, severity, within } from "@/data/stats";
import { COMPANIES, type CompanyId } from "@/domain/types";
import type { PatternKind } from "@/domain/patterns";
import { createTask } from "../actions";

import { IT } from "@/components/icons";

const KINDS: { k: PatternKind; label: string; rule: (m: ReturnType<typeof Object>) => string }[] = [
  { k: "state_hot_spot", label: "State hot spots", rule: (p) => `≥${p.stateHotSpot.minEvents} · ≥${p.stateHotSpot.minDrivers} drivers · 90d` },
  { k: "truck_repeat", label: "Truck repeats", rule: (p) => `≥${p.truckRepeat.minEvents} · ≥${p.truckRepeat.minDrivers} drivers · 90d` },
  { k: "driver_repeat", label: "Driver repeats", rule: (p) => `≥${p.driverRepeat.minEvents} same group · 12 mo` },
  { k: "fleet_trend", label: "Fleet code trends", rule: (p) => `+${p.fleetTrend.minIncreasePct}% · ≥${p.fleetTrend.minEvents} · 30d` },
  { k: "behavior_spike", label: "Behavior spikes", rule: (p) => `${p.behaviorSpike.multiple}× fleet · 2 weeks` },
  { k: "csa_line", label: "CSA alert line", rule: (p) => `within ${p.csaLine.margin} pts` },
];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const VIEWS = [["safety", "Safety statistics"], ["delivery", "Delivery & home time"]] as const;

export default async function Patterns({ searchParams }: { searchParams: Promise<{ co?: string; state?: string; kind?: string; v?: string }> }) {
  const { co, state: st, kind, v } = await searchParams;
  const view = VIEWS.some(([k]) => k === v) ? v : undefined;
  const { model, user } = await loadPageContext();
  const allowed = user.memberships.map((m) => m.company);
  const company = allowed.includes(co as CompanyId) ? (co as CompanyId) : undefined;
  const ev = model.verified.filter((e) => !company || e.companyId === company);
  const findings = model.findings.filter((f) => !company || f.eventIds.some((id) => ev.some((e) => e.id === id)) || f.keys.company === company);
  const asOf = model.asOf;
  const v12 = ev.filter((e) => e.type === "violation" && e.attributes.dispute !== "won" && within(e, asOf, 365));
  const v90 = v12.filter((e) => within(e, asOf, 90));
  const insp12 = ev.filter((e) => e.type === "inspection" && within(e, asOf, 365));
  const acc12 = ev.filter((e) => e.type === "accident" && within(e, asOf, 365));
  const byState: Record<string, number> = {}; for (const e of v90) if (e.state) byState[e.state] = (byState[e.state] ?? 0) + 1;
  const months = monthKeys(asOf);
  const name = (id?: string) => model.drivers.find((d) => d.id === id)?.name ?? "–";
  const q = (p: Record<string, string | undefined>) => `/patterns?${new URLSearchParams(Object.entries({ co: company, v: view, state: st, kind, ...p }).filter(([, v]) => v) as [string, string][])}`;

  const hot = Object.entries(v90.filter((e) => e.state).reduce<Record<string, number>>((m, e) => { const k = `${e.state}|${e.code}`; m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Selected state
  const sv = st ? v90.filter((e) => e.state === st) : [];
  const sInsp = st ? ev.filter((e) => e.type === "inspection" && e.state === st && within(e, asOf, 90)).length : 0;
  const fleetInsp = ev.filter((e) => e.type === "inspection" && within(e, asOf, 90)).length;
  const sCodes = Object.entries(sv.reduce<Record<string, number>>((a, e) => { a[e.code!] = (a[e.code!] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  const rate = (n: number, d: number) => (d ? +(100 * n / d).toFixed(1) : 0);

  // Stats
  const topCodes = Object.entries(v12.reduce<Record<string, typeof v12>>((a, e) => { (a[e.code!] ??= []).push(e); return a; }, {})).sort((a, b) => b[1].length - a[1].length).slice(0, 10);
  const repeats = Object.entries(v12.filter((e) => e.driverId && !isTruckFault(e, model.rs)).reduce<Record<string, typeof v12>>((a, e) => { (a[`${e.driverId}|${e.code}`] ??= []).push(e); return a; }, {})).filter(([, l]) => l.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 8);
  const states = Object.entries(insp12.reduce<Record<string, typeof insp12>>((a, e) => { if (e.state) (a[e.state] ??= []).push(e); return a; }, {})).map(([s, list]) => {
    const vs = v12.filter((e) => e.state === s);
    const top = Object.entries(vs.reduce<Record<string, number>>((a, e) => { a[e.code!] = (a[e.code!] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1])[0];
    const county = Object.entries(list.reduce<Record<string, number>>((a, e) => { const c = e.attributes.county; if (c) a[c] = (a[c] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1])[0];
    return { s, n: list.length, clean: rate(list.filter((e) => !e.attributes.violationCount).length, list.length), dOos: vs.filter((e) => e.attributes.oos && !isTruckFault(e, model.rs)).length, tOos: vs.filter((e) => isTruckFault(e, model.rs) && libEntry(e.code)?.oos).length,
      lv: [1, 2, 3].map((l) => list.filter((e) => e.attributes.level === l).length), top: top?.[0], county: county?.[0] };
  }).sort((a, b) => b.n - a.n).slice(0, 12);
  const fleetClean = rate(insp12.filter((e) => !e.attributes.violationCount).length, insp12.length);

  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Patterns</h1><div className="flex min-w-0 flex-wrap items-center gap-2"><form action="/inspections" className="w-full sm:w-auto"><input name="q" placeholder="Find inspection · report, VIN, plate" className="input sm:w-64" /></form><CompanySwitch current={company} base="/patterns" allowed={allowed} params={{ v: view }} /></div></div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        <Chip href={q({ v: undefined, state: undefined, kind: undefined })} active={!view}>Findings</Chip>
        {VIEWS.map(([k, l]) => <Chip key={k} href={q({ v: k, state: undefined, kind: undefined })} active={view === k}>{l}</Chip>)}
      </div>

      {view === "delivery" && <><OnTime model={model} company={company} /><DeliveryStats model={model} company={company} allowed={allowed} /><HomeTime model={model} company={company} /></>}

      {!view && <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {KINDS.map((k) => { const n = findings.filter((f) => f.kind === k.k).length; return (
          <Link key={k.k} href={q({ kind: kind === k.k ? undefined : k.k })} className={`card p-4 ${kind === k.k ? "ring-2 ring-[var(--navy)]" : ""}`}>
            <div className={`num text-3xl font-extrabold ${n ? "text-[var(--act)]" : "text-slate-300"}`}>{n}</div><div className="text-sm font-semibold">{k.label}</div><div className="text-xs text-slate-500">{k.rule(model.rs.patterns)}</div>
          </Link>
        ); })}
      </div>

      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <Card title="Violations by state · 90d" right={st && <Link href={q({ state: undefined })} className="text-xs text-sky-700">Clear</Link>}><StateMap counts={byState} selected={st} hrefFor={(s) => q({ state: s })} /></Card>
        <Card title={st ? `${st} · 90 days` : "Pick a state"}>
          {st ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div><div className="num text-2xl font-bold">{sv.length}</div><div className="text-xs text-slate-500">violations</div></div>
                <div><div className="num text-2xl font-bold">{rate(sv.length, sInsp)}</div><div className="text-xs text-slate-500">per 100 insp.</div></div>
                <div><div className="num text-2xl font-bold text-slate-500">{rate(v90.length, fleetInsp)}</div><div className="text-xs text-slate-500">fleet</div></div>
              </div>
              <HBars rows={sCodes.slice(0, 5).map(([c, n]) => ({ label: libEntry(c)?.description.split("–")[0] ?? c, value: n, href: `/codes?code=${encodeURIComponent(c)}` }))} />
              <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">{sv.map((e) => <li key={e.id} className="flex gap-2"><span className="num text-slate-500">{e.occurredAt.slice(0, 10)}</span><Link href={`/inspections/${encodeURIComponent(e.externalRef)}`} className="font-mono text-sky-700">{e.externalRef}</Link><span className="truncate">{name(e.driverId)}</span></li>)}</ul>
              <div className="flex gap-2"><form action={createTask.bind(null, { companyId: company ?? sv[0]?.companyId ?? "PTG", kind: "warn_drivers", title: `Warn drivers who run ${st} · ${sCodes[0]?.[0] ?? ""}` })}><button className="btn">Warn drivers</button></form>{sv.some((e) => isTruckFault(e, model.rs)) && <form action={createTask.bind(null, { companyId: company ?? sv[0]?.companyId ?? "PTG", kind: "notify_shop", title: `Shop: equipment violations in ${st}` })}><button className="btn btn-ghost">Notify shop</button></form>}</div>
            </div>
          ) : (
            <div><div className="mb-2 text-sm text-slate-600">Click a state on the map{hot.length > 0 && ". Hot spots now:"}</div>
              <ul className="space-y-1">{hot.map(([k, n]) => { const [s, code] = k.split("|"); return (
                <li key={k}><Link href={q({ state: s })} className="flex min-h-10 items-center gap-2 rounded-lg px-1 text-sm hover:bg-slate-50"><b className="w-7">{s}</b><span className="truncate text-slate-600" title={code}>{codeLabel(code)}</span><span className="num ml-auto rounded-md bg-red-50 px-2 font-bold text-[var(--act)]">{n}</span></Link></li>
              ); })}</ul></div>
          )}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Truck repeats">
          <ul className="space-y-2">{findings.filter((f) => f.kind === "truck_repeat").map((f) => { const evs = ev.filter((e) => f.eventIds.includes(e.id)); return (
            <li key={f.fingerprint}><Link href={`/trucks/${f.keys.unit}`} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3"><b><IT name="truck">{model.unitNo(f.keys.unit)}</IT></b><span className="text-sm">{libEntry(f.keys.code)?.description ?? f.keys.code}</span><span className="ml-auto"><Squares n={f.count} /></span><span className="text-xs text-slate-500">{new Set(evs.map((e) => e.driverId)).size} drivers</span></Link></li>
          ); })}{!findings.some((f) => f.kind === "truck_repeat") && <li className="text-sm text-slate-500">None</li>}</ul>
        </Card>
        <Card title="Fleet code trends · 30d vs 90d">
          <ul className="space-y-2">{findings.filter((f) => f.kind === "fleet_trend").map((f) => (
            <li key={f.fingerprint} className="flex items-center gap-3 text-sm"><b>{f.keys.company}</b><Link href={`/codes?code=${encodeURIComponent(f.keys.code)}`} className="font-mono text-sky-700">{f.keys.code}</Link><span className="num ml-auto font-bold text-[var(--act)]">{f.count}</span><form action={createTask.bind(null, { companyId: f.keys.company as CompanyId, kind: "toolbox_talk", title: `Toolbox talk · ${f.keys.code}`, findingFingerprint: f.fingerprint })}><button className="pill bg-amber-50 text-[var(--watch-text)]">Toolbox talk</button></form></li>
          ))}{!findings.some((f) => f.kind === "fleet_trend") && <li className="text-sm text-slate-500">None</li>}</ul>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Repeat violations · same driver">
          <ul className="space-y-2">{repeats.map(([k, l]) => { const [d, c] = k.split("|"); return (
            <li key={k}><Link href={`/drivers/${d}`} className="grid min-h-11 grid-cols-[1fr_auto_auto] items-center gap-3 rounded-lg px-1 text-sm hover:bg-slate-50"><span className="truncate font-medium">{name(d)}</span><span className="font-mono text-xs">{c}</span>
              <span className="flex gap-1" aria-label={`${l.length} times`}>{l.map((e) => <span key={e.id} title={e.occurredAt.slice(0, 10)} className="h-3 w-3 rounded-full bg-[var(--act)]" />)}</span></Link></li>
          ); })}</ul>
        </Card>
        <Card title="Open findings" right={<span className="text-xs text-slate-500">false alarms: {Object.entries(model.falseAlarm).filter(([, v]) => v > 0).map(([k, v]) => `${k.split("_")[0]} ${Math.round(v * 100)}%`).join(" · ") || "none"}</span>}>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-sm">{findings.filter((f) => !kind || f.kind === kind).slice(0, 60).map((f) => (
            <li key={f.fingerprint} className="flex items-center gap-2 py-2"><span className="pill bg-slate-100 text-xs">{f.kind.replace("_", " ")}</span><span className="truncate">{Object.values(f.keys).map(model.keyLabel).join(" · ")}</span><b className="num ml-auto">{f.count}</b><Link href={`/findings/${encodeURIComponent(f.fingerprint)}`} className="text-xs font-semibold text-sky-700">Evidence</Link></li>
          ))}</ul>
        </Card>
      </div>

      <div className="flex gap-2"><Chip href="/settings" active={false}>Thresholds in Settings</Chip></div>
      </>}

      {view === "safety" && <>
      <SafetyStats model={model} company={company} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Violations by month"><StackBars labels={months.map((m) => m.slice(5))} series={[
          { name: "Driver", color: "var(--watch)", values: months.map((m) => v12.filter((e) => monthOf(e.occurredAt) === m && !isTruckFault(e, model.rs)).length) },
          { name: "Truck fault", color: "#64748b", values: months.map((m) => v12.filter((e) => monthOf(e.occurredAt) === m && isTruckFault(e, model.rs)).length) }]} /></Card>
        <Card title="Accidents by month"><StackBars labels={months.map((m) => m.slice(5))} series={[
          { name: "Preventable", color: "var(--act)", values: months.map((m) => acc12.filter((e) => monthOf(e.occurredAt) === m && e.attributes.fault === "preventable").length) },
          { name: "Not preventable", color: "var(--good)", values: months.map((m) => acc12.filter((e) => monthOf(e.occurredAt) === m && e.attributes.fault === "non_preventable").length) },
          { name: "Pending", color: "#cbd5e1", values: months.map((m) => acc12.filter((e) => monthOf(e.occurredAt) === m && (!e.attributes.fault || e.attributes.fault === "pending")).length) }]} /></Card>
        <Card title="Violations per 100 inspections"><HBars rows={COMPANIES.filter((c) => allowed.includes(c)).map((c) => { const s = scorecard(model, c); return { label: `${c} · OOS ${s.oos}`, value: s.viol100 }; })} line={scorecard(model).viol100} /></Card>
        <Card title="Violations by day of week"><StackBars labels={DOW} series={[{ name: "Violations", color: "var(--navy)", values: DOW.map((_, i) => v12.filter((e) => new Date(e.occurredAt).getUTCDay() === i).length) }]} height={72} /></Card>
        <Card title="Accidents by hours into shift"><StackBars labels={["0–2", "3–5", "6–8", "9–11", "12+"]} series={[{ name: "Accidents", color: "var(--act)", values: [[0, 2], [3, 5], [6, 8], [9, 11], [12, 99]].map(([a, b]) => acc12.filter((e) => (e.attributes.hoursIntoShift ?? -1) >= a && (e.attributes.hoursIntoShift ?? -1) <= b).length) }]} height={72} /></Card>
      </div>

      <Card title="Top violation codes · 12 mo">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Code</th><th>Violation</th><th>Sev.</th><th className="text-right">Count</th><th className="text-right">Drivers</th><th className="text-right">Trucks</th><th className="text-right">States</th><th>Trend</th></tr></thead><tbody>
          {topCodes.map(([c, l]) => { const now = l.filter((e) => within(e, asOf, 90)).length, before = l.filter((e) => !within(e, asOf, 90) && within(e, asOf, 180)).length; return (
            <tr key={c}><td><Link href={`/codes?code=${encodeURIComponent(c)}`} className="font-mono text-sky-700">{c}</Link></td><td>{libEntry(c)?.description ?? "–"}</td><td className="num">{severity(l[0])}</td>
              <td className="num text-right font-bold">{l.length}</td><td className="num text-right">{new Set(l.map((e) => e.driverId)).size}</td><td className="num text-right">{new Set(l.map((e) => e.unitId)).size}</td><td className="num text-right">{new Set(l.map((e) => e.state)).size}</td><td><Trend delta={now - before} upIsBad /></td></tr>
          ); })}
        </tbody></table></div>
      </Card>

      <Card title="Inspection risk by state · 12 mo" right={<span className="text-xs text-slate-500">red = worse than fleet</span>}>
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>State</th><th className="text-right">Insp.</th><th className="text-right">Clean</th><th className="text-right">Driver OOS</th><th className="text-right">Truck OOS</th><th>L1 / L2 / L3</th><th>Top code</th><th>Hot county</th></tr></thead><tbody>
          {states.map((r) => (
            <tr key={r.s}><td><Link href={q({ v: undefined, state: r.s })} className="font-bold text-sky-700">{r.s}</Link></td><td className="num text-right">{r.n}</td>
              <td className={`num text-right ${r.clean < fleetClean ? "font-bold text-[var(--act)]" : ""}`}>{r.clean}%</td><td className={`num text-right ${r.dOos ? "text-[var(--act)]" : ""}`}>{r.dOos}</td><td className="num text-right">{r.tOos}</td>
              <td className="num text-xs">{r.lv.join(" / ")}</td><td className="font-mono text-xs">{r.top ?? "–"}</td><td className="text-xs">{r.county ?? "–"}</td></tr>
          ))}
        </tbody></table></div>
      </Card>
      </>}
    </div>
  );
}
