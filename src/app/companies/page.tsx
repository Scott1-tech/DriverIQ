import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { Card, Chip, Spark, BAND_COLOR } from "@/components/ui";
import { CsaPanel } from "@/components/CsaPanel";
import { StateMap } from "@/components/StateMap";
import { MapView } from "@/components/MapView";
import { placePin, type Pin } from "@/components/geo";
import { libEntry, scorecard, severity, monthKeys, monthOf } from "@/data/stats";
import { basicOf, BASICS, BASIC_COLOR } from "@/lib/basic";
import { csaPoints } from "@/domain/csa";
import { isTruckFault } from "@/domain/scoring";
import { explainMove, whyText } from "@/domain/monthly";
import { liveCsa } from "@/data/live";
import { CSA_THRESHOLDS } from "@/data/seed";
import { CARRIERS } from "@/domain/companies";
import { carrierSnapshot } from "@/connectors/fmcsa";
import { COMPANIES, COMPANY_NAMES, type CompanyId, type FleetEvent } from "@/domain/types";

const DAY = 86_400_000;
const PERIODS = [["1m", "1 mo", 30], ["6m", "6 mo", 182], ["1y", "1 yr", 365], ["2y", "2 yr", 730], ["3y", "3 yr", 1095]] as const;
const pct = (a: number, b: number) => (b ? Math.round((100 * (a - b)) / b) : a ? 100 : 0);

function Delta({ now, prev, upIsBad = true, suffix = "" }: { now: number; prev: number; upIsBad?: boolean; suffix?: string }) {
  const d = +(now - prev).toFixed(1);
  if (!d) return <span className="text-[11px] text-slate-400">±0</span>;
  const bad = upIsBad ? d > 0 : d < 0;
  return <span className={`num text-[11px] font-semibold ${bad ? "text-[var(--act)]" : "text-[var(--good)]"}`}>{d > 0 ? "▲" : "▼"}{Math.abs(d)}{suffix}</span>;
}

export default async function Companies({ searchParams }: { searchParams: Promise<{ c?: string; p?: string; st?: string; m?: string; basic?: string }> }) {
  const sp = await searchParams;
  const { model, user } = await loadPageContext();
  const allowed = COMPANIES.filter((c) => user.memberships.some((m) => m.company === c));
  const co = (allowed.includes(sp.c as CompanyId) ? sp.c : allowed[0]) as CompanyId;
  if (!co) return <div className="card p-10 text-center text-slate-500">No company access</div>;
  const asOf = model.asOf, rs = model.rs;
  const q = (p: Record<string, string | undefined>) => `/companies?${new URLSearchParams(Object.entries({ c: co, p: sp.p, st: sp.st, m: sp.m, basic: sp.basic, ...p }).filter(([, v]) => v) as [string, string][])}`;
  const drivers = model.drivers.filter((d) => d.companyId === co);
  const ev = model.verified.filter((e) => e.companyId === co);
  const name = (id?: string) => model.drivers.find((d) => d.id === id)?.name ?? "Unmatched";
  const ago = (e: { occurredAt: string }, from: number, to: number) => { const t = (Date.parse(asOf) - Date.parse(e.occurredAt)) / DAY; return t >= from && t < to; };
  const months = monthKeys(asOf, 6);
  const inMonth = (e: FleetEvent, m: string) => monthOf(e.occurredAt) === m;
  const mi = (k: number) => drivers[0]?.monthly[12 - 6 + k];
  const scoreAt = (k: number) => { const xs = drivers.map((d) => d.monthly[6 + k]?.score).filter((x): x is number => x != null); return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0; };
  void mi;

  // Tiles
  const cards = allowed.map((c) => ({ c, s: scorecard(model, c) })).sort((a, b) => (b.s.avg ?? 0) - (a.s.avg ?? 0));
  const rank = cards.findIndex((x) => x.c === co) + 1;
  const sc = scorecard(model, co);
  const good = drivers.filter((d) => d.band === "good").length, act = drivers.filter((d) => d.band === "act").length;
  const actPrev = drivers.filter((d) => (d.monthly[10]?.score ?? 100) < rs.bands.watch).length;
  const vMonth = (m: string) => ev.filter((e) => e.type === "violation" && inMonth(e, m)).length;
  const loadsMonth = Math.max(1, Math.round(drivers.reduce((s, d) => s + d.loads, 0) / 12));
  const onTimeM = (m: string) => +(100 * (1 - ev.filter((e) => e.type === "load" && e.attributes.lateCause === "driver" && inMonth(e, m)).length / loadsMonth)).toFixed(1);

  // CSA
  const live = await liveCsa([co]);
  const csaRows = Object.keys(CSA_THRESHOLDS).map((b) => { const r = (live ?? model.csa).find((x) => x.company === co && x.basic === b); return { basic: b, percentile: r?.percentile ?? null, threshold: r?.threshold ?? CSA_THRESHOLDS[b] }; });

  const snap = await carrierSnapshot(co);
  // Issues
  type Issue = { u: "act_now" | "this_week"; title: string; reason: string; big: string; change: string; action: string; href: string };
  const issues: Issue[] = [];
  for (const r of csaRows) if (r.percentile != null && r.percentile >= r.threshold - 5)
    issues.push({ u: r.percentile >= r.threshold ? "act_now" : "this_week", title: `${r.basic} ${r.percentile >= r.threshold ? "over" : "near"} the alert line`, reason: `${r.percentile}% vs ${r.threshold}% threshold`, big: `${r.percentile}%`, change: "", action: "Safety plan", href: q({ basic: r.basic }) + "#csa" });
  if (act) issues.push({ u: "act_now", title: `${act} driver${act > 1 ? "s" : ""} in Act`, reason: "Review meeting needed", big: `${act}`, change: `${act - actPrev >= 0 ? "+" : ""}${act - actPrev} vs last month`, action: "Book reviews", href: `/drivers?co=${co}&band=act` });
  const sp15 = (from: number, to: number) => ev.filter((e) => e.type === "safety_event" && e.attributes.behavior === "speeding" && (e.attributes.mphOver ?? 0) >= 15 && ago(e, from, to)).length;
  if (sp15(0, 30) > sp15(30, 60) && sp15(0, 30) >= 3) issues.push({ u: "this_week", title: "Speeding 15+ is rising", reason: `${sp15(0, 30)} events in 30 days`, big: `${sp15(0, 30)}`, change: `${pct(sp15(0, 30), sp15(30, 60))}% vs prior`, action: "Coach drivers", href: `/drivers?co=${co}` });
  const ot = onTimeM(months[5]);
  if (ot < 95) issues.push({ u: "this_week", title: "On-time is below target", reason: `${ot}% vs 95% target`, big: `${ot}%`, change: `${(ot - onTimeM(months[4])).toFixed(1)} vs last month`, action: "See late loads", href: `/review?tab=late` });
  const pend = ev.filter((e) => e.type === "accident" && (!e.attributes.fault || e.attributes.fault === "pending")).length;
  if (pend) issues.push({ u: "this_week", title: "Accidents waiting for a fault decision", reason: "Pending accidents count for nothing yet", big: `${pend}`, change: "", action: "Review", href: "/review?tab=fault" });
  issues.sort((a, b) => (a.u === b.u ? 0 : a.u === "act_now" ? -1 : 1));

  // Map period
  const period = PERIODS.find((p) => p[0] === sp.p) ?? PERIODS[2];
  const days = period[2];
  const cur = (e: FleetEvent) => ago(e, 0, days), prev = (e: FleetEvent) => ago(e, days, 2 * days);
  const insp = (f: (e: FleetEvent) => boolean) => ev.filter((e) => e.type === "inspection" && f(e));
  const viol = (f: (e: FleetEvent) => boolean) => ev.filter((e) => e.type === "violation" && e.attributes.dispute !== "won" && f(e));
  const crash = (f: (e: FleetEvent) => boolean) => ev.filter((e) => e.type === "accident" && f(e));
  const pts = (l: FleetEvent[]) => l.reduce((s, e) => s + csaPoints({ severity: severity(e), oos: !!e.attributes.oos, occurredAt: e.occurredAt }, asOf), 0);
  const mapTiles = [
    ["Inspections", insp(cur).length, insp(prev).length, false], ["Violations", viol(cur).length, viol(prev).length, true],
    ["Out-of-service", viol(cur).filter((e) => e.attributes.oos).length, viol(prev).filter((e) => e.attributes.oos).length, true],
    ["CSA points", pts(viol(cur)), pts(viol(prev)), true], ["Crashes", crash(cur).length, crash(prev).length, true],
    ["States", new Set(insp(cur).map((e) => e.state)).size, new Set(insp(prev).map((e) => e.state)).size, false],
  ] as const;
  const inspByState: Record<string, number> = {}; for (const e of insp(cur)) if (e.state) inspByState[e.state] = (inspByState[e.state] ?? 0) + 1;
  const violByRef = new Map<string, FleetEvent[]>(); for (const v of viol(cur)) (violByRef.get(v.externalRef) ?? violByRef.set(v.externalRef, []).get(v.externalRef)!).push(v);
  const recs = [...insp(cur), ...crash(cur)].filter((e) => !sp.st || e.state === sp.st).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const color = (e: FleetEvent) => (e.type === "accident" ? "#7c3aed" : (violByRef.get(e.externalRef) ?? []).some((v) => v.attributes.oos) ? "#dc2626" : (violByRef.get(e.externalRef)?.length ?? 0) ? "#f59e0b" : "#14b8a6");
  const pins: Pin[] = recs.flatMap((e) => {
    const vs = violByRef.get(e.externalRef) ?? [];
    const gps = (e.attributes as { gps?: { lat: number; lng: number } }).gps;
    const p = placePin(e.id, e.state, e.attributes.county, gps);
    if (!p) return [];
    const points = pts(vs);
    return [{ id: e.id, ...p, color: color(e), size: 5 + Math.min(10, points / 6), label: `${e.occurredAt.slice(0, 10)} · ${e.state} · ${e.type === "accident" ? "Crash" : `L${e.attributes.level ?? "?"}`} · ${name(e.driverId)} · ${points} pts`, href: e.type === "accident" ? `/accidents/${e.id}` : `/inspections/${encodeURIComponent(e.externalRef)}` }];
  });

  // CSA breakdown by month
  const bm = months.includes(sp.m ?? "") ? sp.m! : months[5];
  const bmPrev = months[months.indexOf(bm) - 1] ?? monthKeys(asOf, 7)[0];
  const mv = (m: string) => viol((e) => inMonth(e, m)).filter((e) => !sp.basic || basicOf(e.code) === sp.basic);
  const mi2 = (m: string) => insp((e) => inMonth(e, m));
  const oosInsp = (m: string) => { const refs = new Set(mv(m).filter((e) => e.attributes.oos).map((e) => e.externalRef)); const n = mi2(m).length; return n ? Math.round((100 * mi2(m).filter((e) => refs.has(e.externalRef)).length) / n) : 0; };
  const allMv = viol((e) => inMonth(e, bm)), allMvPrev = viol((e) => inMonth(e, bmPrev));
  const donut = BASICS.map((b) => ({ b, n: allMv.filter((e) => basicOf(e.code) === b).length, p: allMvPrev.filter((e) => basicOf(e.code) === b).length }));
  const dTotal = Math.max(1, donut.reduce((s, x) => s + x.n, 0));
  let acc = 0;
  const arcs = donut.filter((x) => x.n).map((x) => { const a0 = (acc / dTotal) * 2 * Math.PI; acc += x.n; const a1 = (acc / dTotal) * 2 * Math.PI; const r = 40, cx = 50, cy = 50; const large = a1 - a0 > Math.PI ? 1 : 0;
    return { ...x, d: `M ${cx + r * Math.sin(a0)} ${cy - r * Math.cos(a0)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.sin(a1 - 0.0001)} ${cy - r * Math.cos(a1 - 0.0001)}` }; });
  const codeScore = (l: FleetEvent[]) => Object.entries(l.reduce<Record<string, FleetEvent[]>>((a, e) => { (a[e.code!] ??= []).push(e); return a; }, {})).map(([c, list]) => ({ c, n: list.length, sev: severity(list[0]), score: list.length * severity(list[0]) }));
  const topCodes = codeScore(mv(bm)).sort((a, b) => b.score - a.score).slice(0, 6);
  const prevScore = new Map(codeScore(mv(bmPrev)).map((x) => [x.c, x.score]));
  const maxScore = Math.max(1, ...topCodes.map((x) => x.score));

  // Performance by month
  const perf: [string, (m: string, k: number) => number, boolean, string?][] = [
    ["Average driver score", (_, k) => scoreAt(k), false], ["Drivers in Act", (_, k) => drivers.filter((d) => (d.monthly[6 + k]?.score ?? 100) < rs.bands.watch).length, true],
    ["Violations", (m) => vMonth(m), true], ["Severe violations", (m) => ev.filter((e) => e.type === "violation" && inMonth(e, m) && severity(e) >= 7).length, true],
    ["Driver OOS", (m) => ev.filter((e) => e.type === "violation" && inMonth(e, m) && e.attributes.oos && !isTruckFault(e, rs)).length, true],
    ["Clean inspections", (m) => { const l = mi2(m); return l.length ? Math.round((100 * l.filter((e) => !e.attributes.violationCount).length) / l.length) : 0; }, false, "%"],
    ["Preventable accidents", (m) => ev.filter((e) => e.type === "accident" && e.attributes.fault === "preventable" && inMonth(e, m)).length, true],
    ["On-time delivery", (m) => onTimeM(m), false, "%"], ["Late loads · driver", (m) => ev.filter((e) => e.type === "load" && e.attributes.lateCause === "driver" && inMonth(e, m)).length, true],
    ["Avg days out", () => sc.daysOut, true],
  ];

  // Samsara heatmap per 1,000 mi
  const milesMonth = Math.max(1, drivers.reduce((s, d) => s + d.miles, 0) / 12);
  const behaviours: [string, (e: FleetEvent) => boolean][] = [["Following distance", (e) => e.attributes.behavior === "following"], ["Harsh braking", (e) => e.attributes.behavior === "harsh_brake"], ["Speeding 15+", (e) => e.attributes.behavior === "speeding" && (e.attributes.mphOver ?? 0) >= 15], ["Phone use", (e) => e.attributes.behavior === "phone"], ["No seatbelt", (e) => e.attributes.behavior === "seatbelt"]];
  const heat = behaviours.map(([l, f]) => ({ l, v: months.map((m) => +((ev.filter((e) => e.type === "safety_event" && inMonth(e, m) && f(e)).length / milesMonth) * 1000).toFixed(2)) }));
  const heatMax = Math.max(0.01, ...heat.flatMap((h) => h.v));

  // Biggest change this month
  const ends = drivers[0]?.monthly.map((x) => x.at) ?? [];
  const changes = drivers.map((d) => ({ d, ch: d.monthly[11]?.score != null && d.monthly[10]?.score != null ? d.monthly[11].score! - d.monthly[10].score! : 0 }))
    .filter((x) => x.ch).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)).slice(0, 6)
    .map((x) => ({ ...x, why: whyText(explainMove(ev.filter((e) => e.driverId === x.d.id), rs, { from: ends[10], to: ends[11] }), 1)[0] ?? "" }));

  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">{COMPANY_NAMES[co]}</h1><div className="text-sm text-slate-500">{co} · {drivers.length} drivers · DOT {CARRIERS[co].dot} · MC {CARRIERS[co].mc}</div></div>
        <div className="flex gap-1 rounded-xl bg-slate-200/60 p-1">{allowed.map((c) => <Link key={c} href={`/companies?c=${c}`} className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${c === co ? "bg-white shadow" : "text-slate-600"}`}>{c}</Link>)}</div>
      </div>

      <section className="card border-l-4 border-[var(--act)] p-4 sm:p-5">
        <h2 className="mb-3 text-sm font-semibold">{issues.length} issues · {issues.filter((i) => i.u === "act_now").length} act now</h2>
        <ul className="divide-y divide-slate-100">{issues.map((i) => (
          <li key={i.title} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className={`pill ${i.u === "act_now" ? "bg-red-600 text-white" : "bg-amber-100 text-[var(--watch)]"}`}>{i.u === "act_now" ? "ACT NOW" : "THIS WEEK"}</span>
            <div className="min-w-0 flex-1"><div className="font-semibold">{i.title}</div><div className="text-xs text-slate-500">{i.reason}</div></div>
            <div className="text-right"><div className="num text-xl font-extrabold">{i.big}</div>{i.change && <div className="text-[11px] text-slate-500">{i.change}</div>}</div>
            <Link href={i.href} className="btn">{i.action}</Link>
          </li>
        ))}{!issues.length && <li className="py-3 text-sm text-[var(--good)]">✓ No issues</li>}</ul>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {[["Avg driver score", sc.avg ?? "–", `rank #${rank} of ${allowed.length}`], ["Good drivers", good, `of ${drivers.length}`], ["In Act", act, <Delta key="a" now={act} prev={actPrev} />],
          [`Violations · ${months[5].slice(5)}`, vMonth(months[5]), <Delta key="v" now={vMonth(months[5])} prev={vMonth(months[4])} />], ["On-time", `${ot}%`, <Delta key="o" now={ot} prev={onTimeM(months[4])} upIsBad={false} />], ["Open issues", issues.length, `${issues.filter((i) => i.u === "act_now").length} act now`]].map(([l, v, s]) => (
          <div key={String(l)} className="card p-4"><div className="text-[11px] font-semibold uppercase text-slate-500">{l}</div><div className="num text-2xl font-extrabold">{v}</div><div className="text-[11px] text-slate-500">{s}</div></div>
        ))}
      </div>

      <Card title="Carrier snapshot · FMCSA vs ours" right={<span className="text-xs text-slate-400">{snap ? "QCMobile" : "Add FMCSA_WEBKEY"}</span>}>
        <div className="overflow-x-auto"><table className="t"><thead><tr><th></th><th className="text-right">FMCSA</th><th className="text-right">DriverIQ</th><th className="text-right">National avg</th></tr></thead><tbody>
          <tr><td>Status</td><td className="text-right">{snap?.status ?? "–"}</td><td className="text-right">{snap?.legalName ?? CARRIERS[co].legalName}</td><td /></tr>
          <tr><td>Drivers</td><td className="num text-right">{snap?.drivers ?? "–"}</td><td className="num text-right">{drivers.length}</td><td /></tr>
          <tr><td>Power units</td><td className="num text-right">{snap?.powerUnits ?? "–"}</td><td className="num text-right">{model.units.filter((u) => u.companyId === co).length}</td><td /></tr>
          <tr><td>Driver OOS rate</td><td className="num text-right">{snap?.driverOos != null ? `${snap.driverOos}%` : "–"}</td><td className="num text-right">{(() => { const i = insp((e) => ago(e, 0, 730)).length; const o = viol((e) => ago(e, 0, 730)).filter((e) => e.attributes.oos && !isTruckFault(e, rs)).length; return i ? `${((100 * o) / i).toFixed(1)}%` : "–"; })()}</td><td className="num text-right">{snap?.driverOosNational != null ? `${snap.driverOosNational}%` : "–"}</td></tr>
          <tr><td>Vehicle OOS rate</td><td className="num text-right">{snap?.vehicleOos != null ? `${snap.vehicleOos}%` : "–"}</td><td className="num text-right">–</td><td className="num text-right">{snap?.vehicleOosNational != null ? `${snap.vehicleOosNational}%` : "–"}</td></tr>
        </tbody></table></div>
      </Card>

      <Card title={`Inspection & crash map · ${co}`} right={<div className="flex gap-1">{PERIODS.map(([k, l]) => <Chip key={k} href={q({ p: k })} active={period[0] === k}>{l}</Chip>)}</div>}>
        <div className="mb-4 grid grid-cols-3 gap-2 md:grid-cols-6">{mapTiles.map(([l, n, p, bad]) => (
          <div key={l} className="rounded-xl bg-slate-50 p-3"><div className="num text-xl font-bold">{n}</div><div className="text-[11px] uppercase text-slate-500">{l}</div>{p === 0 ? <div className="text-[11px] text-slate-400">no prior data</div> : <div className={`num text-[11px] ${n === p ? "text-slate-400" : (n > p) === bad ? "text-[var(--act)]" : "text-[var(--good)]"}`}>{n >= p ? "▲" : "▼"} {Math.abs(pct(n, p))}% vs prior</div>}</div>
        ))}</div>
        <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
          <div>
            <MapView pins={pins} fallback={<StateMap counts={inspByState} selected={sp.st} hrefFor={(s) => q({ st: s })} />} />
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">{[["#14b8a6", "clean"], ["#f59e0b", "violation"], ["#dc2626", "out of service"], ["#7c3aed", "crash"]].map(([c, l]) => <span key={l} className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />{l}</span>)}<span>· size = CSA points</span></div>
            <div className="mt-2"><StateMap counts={inspByState} selected={sp.st} hrefFor={(s) => q({ st: sp.st === s ? undefined : s })} /></div>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase text-slate-500"><span>Latest inspections & crashes{sp.st ? ` · ${sp.st}` : ""}</span>{sp.st && <Link href={q({ st: undefined })} className="normal-case text-sky-700">Clear</Link>}</div>
            <ul className="max-h-[520px] space-y-2 overflow-y-auto">{recs.slice(0, 40).map((e) => { const vs = violByRef.get(e.externalRef) ?? []; const p = pts(vs); return (
              <li key={e.id}><Link href={e.type === "accident" ? `/accidents/${e.id}` : `/inspections/${encodeURIComponent(e.externalRef)}`} className="block rounded-xl border border-slate-100 p-3 hover:border-slate-300">
                <div className="flex items-center gap-2 text-sm"><b className="num">{e.occurredAt.slice(0, 10)}</b><span>{e.state}</span><span className="text-slate-500">{e.type === "accident" ? "Crash" : `L${e.attributes.level ?? "?"}`}</span>
                  {e.type !== "accident" && (vs.length ? <><span className="pill ml-auto bg-amber-50 text-[var(--watch)]">{p} pts</span><span className="pill bg-amber-50">{vs.length} viol</span>{vs.some((v) => v.attributes.oos) && <span className="pill bg-red-50 text-[var(--act)]">OOS</span>}</> : <span className="pill ml-auto bg-teal-50 text-teal-700">clean</span>)}
                  {e.type === "accident" && <span className="pill ml-auto bg-violet-50 text-violet-700">{e.attributes.fault ?? "pending"}</span>}</div>
                <div className="text-xs text-slate-500">{name(e.driverId)} · {e.unitId?.slice(1) ?? "–"}</div>
                {vs.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{vs.map((v) => <span key={v.id} className="rounded bg-slate-100 px-1.5 font-mono text-[10px]">{v.code} · s{severity(v)}{v.attributes.oos ? " · OOS" : ""}</span>)}</div>}
              </Link></li>
            ); })}</ul>
          </div>
        </div>
        <div className="mt-2 text-[11px] text-slate-400">CSA points = severity (+2 if OOS) × time weight. FMCSA records state and county, not an exact spot; each pin's popup says how it was placed.</div>
      </Card>

      <div id="csa"><Card title={`CSA performance breakdown · ${co}`} right={<div className="flex gap-1">{months.slice(2).map((m) => <Chip key={m} href={q({ m })} active={bm === m}>{new Date(`${m}-15`).toLocaleString("en-US", { month: "short", year: "numeric" })}</Chip>)}</div>}>
        <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-5">
          {[["Inspections", mi2(bm).length, mi2(bmPrev).length, false, ""], ["Violations", mv(bm).length, mv(bmPrev).length, true, ""], ["OOS violations", mv(bm).filter((e) => e.attributes.oos).length, mv(bmPrev).filter((e) => e.attributes.oos).length, true, ""],
            ["Inspections with OOS", oosInsp(bm), oosInsp(bmPrev), true, "%"], ["Distinct codes", new Set(mv(bm).map((e) => e.code)).size, new Set(mv(bmPrev).map((e) => e.code)).size, true, ""]].map(([l, n, p, bad, s]) => (
            <div key={String(l)} className="rounded-xl bg-slate-50 p-3"><div className="num text-xl font-bold">{n}{s} <Delta now={Number(n)} prev={Number(p)} upIsBad={Boolean(bad)} /></div><div className="text-[11px] uppercase text-slate-500">{l}</div></div>
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
          <div className="flex items-center gap-4">
            <svg viewBox="0 0 100 100" className="h-40 w-40 shrink-0" role="img" aria-label="Violations by BASIC">
              {arcs.length ? arcs.map((a) => <Link key={a.b} href={q({ basic: sp.basic === a.b ? undefined : a.b })}><path d={a.d} fill="none" stroke={BASIC_COLOR[a.b]} strokeWidth={sp.basic === a.b ? 18 : 14} /></Link>) : <circle cx="50" cy="50" r="40" fill="none" stroke="#eef2f7" strokeWidth="14" />}
              <text x="50" y="50" textAnchor="middle" dominantBaseline="central" fontSize="18" fontWeight="800" className="num">{allMv.length}</text>
            </svg>
            <ul className="flex-1 space-y-1.5 text-sm">{donut.map((x) => (
              <li key={x.b}><Link href={q({ basic: sp.basic === x.b ? undefined : x.b })} className={`grid grid-cols-[12px_1fr_28px_40px_36px] items-center gap-2 ${sp.basic === x.b ? "font-bold" : ""}`}>
                <i className="h-2.5 w-2.5 rounded-full" style={{ background: BASIC_COLOR[x.b] }} /><span className="truncate">{x.b}</span><b className="num text-right">{x.n}</b><span className="num text-right text-xs text-slate-500">{Math.round((100 * x.n) / dTotal)}%</span><Delta now={x.n} prev={x.p} />
              </Link></li>
            ))}</ul>
          </div>
          <div>
            <div className="mb-2 flex justify-between text-xs font-semibold uppercase text-slate-500"><span>Top cited codes{sp.basic ? ` · ${sp.basic}` : ""}</span><span className="normal-case">score = count × severity</span></div>
            <ol className="space-y-2">{topCodes.map((x, i) => { const b = basicOf(x.c); const ch = x.score - (prevScore.get(x.c) ?? 0); return (
              <li key={x.c} className="flex items-center gap-3 rounded-xl border border-slate-100 p-2.5">
                <span className="num flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--navy)] text-xs font-bold text-white">{i + 1}</span>
                <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><Link href={`/codes?code=${encodeURIComponent(x.c)}`} className="font-mono text-sm font-semibold text-sky-700">{x.c}</Link><span className="rounded px-1.5 text-[10px] font-semibold text-white" style={{ background: BASIC_COLOR[b] }}>{b}</span></div>
                  <div className="truncate text-xs text-slate-500">{libEntry(x.c)?.description ?? ""}</div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="grow-x h-full rounded-full" style={{ width: `${(x.score / maxScore) * 100}%`, background: BASIC_COLOR[b] }} /></div></div>
                <div className="text-right"><div className="num text-lg font-extrabold">{x.score}</div><div className="num text-[10px] text-slate-500">{x.n}× · sev {x.sev}</div><Delta now={ch} prev={0} /></div>
              </li>
            ); })}{!topCodes.length && <li className="text-sm text-slate-400">No violations</li>}</ol>
          </div>
        </div>
      </Card></div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Driver bands by month" right={<span className="flex gap-2 text-xs">{(["good", "watch", "act"] as const).map((b) => <span key={b} className="flex items-center gap-1 capitalize"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: BAND_COLOR[b] }} />{b}</span>)}</span>}>
          <div className="flex h-44 items-end gap-3">{months.map((m, k) => { const s = drivers.map((d) => d.monthly[6 + k]?.score).filter((x): x is number => x != null); const g = s.filter((x) => x >= rs.bands.good).length, w = s.filter((x) => x < rs.bands.good && x >= rs.bands.watch).length, a = s.length - g - w; return (
            <div key={m} className="flex flex-1 flex-col items-center gap-1"><span className="num text-xs font-bold">{scoreAt(k)}</span>
              <div className="grow-y flex h-32 w-full flex-col-reverse overflow-hidden rounded">{[[g, "good"], [w, "watch"], [a, "act"]].map(([n, b]) => <div key={b as string} style={{ flex: n as number, background: BAND_COLOR[b as "good"] }} />)}</div>
              <span className="text-[10px] text-slate-400">{m.slice(5)}</span></div>
          ); })}</div>
        </Card>
        <Card title="CSA BASICs · now" right={<span className="text-xs text-slate-400">{live ? "● Live" : "Sample"}</span>}><CsaPanel rows={csaRows} /></Card>
      </div>

      <Card title="Performance by month" right={<span className="text-xs text-slate-400"><b className="text-[var(--act)]">red</b> worse · <b className="text-[var(--good)]">green</b> better than the month before</span>}>
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Measure</th>{months.map((m) => <th key={m} className="text-center">{m.slice(5)}</th>)}<th className="text-right">Change</th></tr></thead><tbody>
          {perf.map(([l, f, upBad, suf = ""]) => { const vals = months.map((m, k) => f(m, k)); return (
            <tr key={l}><td className="font-medium">{l}</td>{vals.map((v, k) => { const p = vals[k - 1]; const cls = k === 0 || v === p ? "" : (v > p) === upBad ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"; return <td key={k} className="p-1"><div className={`num rounded-md px-2 py-1 text-center ${cls} ${k === 5 ? "ring-1 ring-slate-800" : ""}`}>{v}{suf}</div></td>; })}
              <td className="text-right"><Delta now={vals[5]} prev={vals[4]} upIsBad={upBad} suffix={suf} /></td></tr>
          ); })}
        </tbody></table></div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Driving behavior by month · Samsara" right={<span className="text-xs text-slate-400">per 1,000 mi · darker = more</span>}>
          <table className="w-full text-sm"><thead><tr><th className="text-left text-xs font-semibold text-slate-500">Behavior</th>{months.map((m) => <th key={m} className="text-xs font-normal text-slate-400">{m.slice(5)}</th>)}<th /></tr></thead><tbody>
            {heat.map((h) => <tr key={h.l}><td className="py-1 pr-2">{h.l}</td>{h.v.map((v, i) => <td key={i} className="p-0.5"><div className="num rounded px-1 py-1 text-center text-xs" style={{ background: `rgba(99,102,241,${0.1 + (v / heatMax) * 0.8})`, color: v / heatMax > 0.5 ? "white" : "#312e81" }}>{v}</div></td>)}<td className="pl-2"><Delta now={h.v[5]} prev={h.v[4]} /></td></tr>)}
          </tbody></table>
        </Card>
        <Card title={`${co} drivers · biggest change this month`} right={<Link href={`/monthly?co=${co}`} className="text-xs font-semibold text-sky-700">All changes →</Link>}>
          <ul className="divide-y divide-slate-100">{changes.map(({ d, ch, why }) => (
            <li key={d.id}><Link href={`/drivers/${d.id}`} className="grid grid-cols-[1fr_90px_40px] items-center gap-2 py-2"><div className="min-w-0"><div className="truncate font-medium">{d.name}</div><div className="truncate text-xs text-slate-500">{why}</div></div><Spark values={d.monthly.slice(-6).map((x) => x.score)} w={90} h={26} /><b className={`num text-right ${ch < 0 ? "text-[var(--act)]" : "text-[var(--good)]"}`}>{ch > 0 ? "+" : ""}{ch}</b></Link></li>
          ))}{!changes.length && <li className="py-2 text-sm text-slate-400">No changes</li>}</ul>
        </Card>
      </div>
    </div>
  );
}
