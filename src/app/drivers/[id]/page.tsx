import Link from "next/link";
import { notFound } from "next/navigation";
import { can, hasRole } from "@/domain/access";
import { loadPageContext } from "@/data/session";
import { addCoachingNote, uploadDocument } from "../../actions";
import { liveDocuments } from "@/data/documents";
import { countdown, csaPoints, steps } from "@/domain/csa";
import { isTruckFault } from "@/domain/scoring";
import { driverFacts, homeStats, severity, severityBand } from "@/data/stats";
import { codeGroup } from "@/domain/patterns";
import { requestTermination } from "../../actions";
import { Avatar, Card, Chip, Pill, Ring, Tile, Trend, BAND_COLOR, bandFor } from "@/components/ui";
import { CATEGORIES, CATEGORY_LABEL, type FleetEvent } from "@/domain/types";

import { I, IT } from "@/components/icons";

const DAY = 86_400_000;
const DOT: Record<string, string> = { accident: "var(--act)", violation: "var(--watch)", load: "#7c3aed", inspection: "var(--good)", none: "#cbd5e1" };
const dotKind = (e: FleetEvent, counted: boolean) => (!counted && e.type !== "inspection" ? "none" : e.type === "accident" ? "accident" : e.type === "violation" ? "violation" : e.type === "load" ? "load" : e.type === "inspection" ? (e.attributes.violationCount ? "none" : "inspection") : "violation");

export default async function Profile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; range?: string }> }) {
  const { id } = await params;
  const { tab = "score", range = "all" } = await searchParams;
  const { model, state, live, user } = await loadPageContext();
  const AS_OF = model.asOf;
  const d = model.drivers.find((x) => x.id === id);
  if (!d) notFound();
  const rs = model.rs;
  const evMap = new Map(model.events.map((e) => [e.id, e]));
  const scored = model.drivers.filter((x) => x.score != null);
  const fleetAvg = Object.fromEntries(CATEGORIES.map((c) => [c, Math.round(scored.reduce((a, x) => a + x.categories[c], 0) / Math.max(1, scored.length))]));
  const months = range === "30d" ? 1 : range === "90d" ? 3 : 12;
  const bars = d.monthly.slice(-months);
  const change = d.score != null && bars[0]?.score != null ? d.score - bars[0].score : d.trend;
  const ledger = d.result.ledger.filter((l) => l.eventId !== "rate:harsh" ? evMap.has(l.eventId) : true).sort((a, b) => b.date.localeCompare(a.date));
  const yearAgo = Date.parse(AS_OF) - 365 * DAY;
  const strip = ledger.filter((l) => Date.parse(l.date) >= yearAgo && l.eventId !== "rate:harsh" && ["accident", "violation", "load", "inspection"].includes(evMap.get(l.eventId)!.type));
  const monthIdx = (iso: string) => 11 - Math.floor((Date.parse(AS_OF) - Date.parse(iso)) / (30.4 * DAY));
  const notes = [...state.notes.filter((n) => n.driverId === d.id), ...model.notes.filter((n) => n.driverId === d.id)];
  const unit = d.unitId;
  const tabHref = (t: string) => `/drivers/${d.id}?tab=${t}`;
  const per1kLabels: Record<string, string> = { speeding: "Speeding", harsh_brake: "Harsh braking", following: "Following", phone: "Phone use" };
  const maxPer1k = Math.max(0.01, ...Object.values(d.ratePer1000Miles).flatMap((x) => [x.driver, x.fleet]));
  const daysTo = (iso: string) => Math.ceil((Date.parse(iso) - Date.parse(AS_OF)) / DAY);

  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <Link href="/drivers" className="text-sm text-slate-500">← Drivers</Link>
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <Card>
          <div className="flex flex-wrap items-center gap-4">
            <Avatar initials={d.initials} size={64} />
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold">{d.name}</h1>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
                <span>{d.companyId}</span><Link href={`/trucks/${unit}`} className="text-sky-700"><IT name="truck">{model.unitNo(unit)}</IT></Link><span>CDL {d.cdlState} ···{d.cdl.slice(-4)}</span><span>Hired {d.hireDate}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {d.isNew ? <span className="pill bg-sky-50 text-sky-700">New driver</span> : <Pill band={d.band}>{d.tier === "low" ? "Low risk" : d.tier === "medium" ? "Medium risk" : "High risk"}</Pill>}
                <span className="pill bg-slate-100 text-slate-600">Review {d.nextReview}</span>
                {d.band === "act" && <span className="pill bg-red-50 text-[var(--act)]">Review open</span>}
              </div>
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-4">
            <div className="text-center"><Ring score={d.score} size={104} /><Trend delta={change} /></div>
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex justify-end gap-1">{["30d", "90d", "all"].map((r) => <Chip key={r} href={`/drivers/${d.id}?range=${r}`} active={range === r}>{r === "all" ? "All" : r}</Chip>)}</div>
              <div className="flex h-20 items-end gap-1">
                {bars.map((m) => { const b = bandFor(m.score, rs.bands.good, rs.bands.watch); return <div key={m.at} title={`${m.at.slice(0, 7)}: ${m.score ?? "–"}`} className="grow-y flex-1 rounded-t" style={{ height: `${m.score ?? 4}%`, background: b ? BAND_COLOR[b] : "#e2e8f0" }} />; })}
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile icon="inspection" label="Inspections" value={d.counts.inspections} sub={`${d.counts.clean} clean`} />
        <Tile icon="violation" label="Violations" value={d.counts.violations} sub={`${d.counts.disputed} disputed`} />
        <Tile icon="accident" label="Accidents" value={d.counts.accidents} sub={`${d.counts.preventable} prev.`} />
        <Tile icon="claim" label="Claims" value={d.counts.claims} />
        <Tile icon="late" label="Late loads" value={d.counts.late} sub={`${d.counts.lateDriver} driver's fault`} />
        <Tile icon="home" label="Home time" value={`${d.homeDays}d`} href={tabHref("home")} />
        <Tile icon="mvr" label="MVR hits" value={d.counts.mvr} />
        <Tile icon="samsara" label="Samsara events" value={d.counts.samsara} />
      </div>

      <div className="flex gap-2 overflow-x-auto">{[["score", "Score"], ["notes", "Notes & coaching"], ["home", "Home time"], ["documents", "Documents"]].map(([t, l]) => <Chip key={t} href={tabHref(t)} active={tab === t}>{l}</Chip>)}</div>

      {tab === "score" && (<>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Score by category" right={<span className="text-xs text-slate-500">▮ fleet avg · rules v{rs.version}</span>}>
            {CATEGORIES.map((c) => { const v = d.categories[c], b = bandFor(v, rs.bands.good, rs.bands.watch); return (
              <div key={c} className="grid grid-cols-[100px_1fr_36px_64px] items-center gap-3 py-2">
                <span className="text-sm">{CATEGORY_LABEL[c]} <span className="text-xs text-slate-500">{rs.weights[c]}%</span></span>
                <div className="relative h-3 rounded-full bg-slate-100"><div className="grow-x h-full rounded-full" style={{ width: `${v}%`, background: b ? BAND_COLOR[b] : "#94a3b8" }} /><span className="absolute -top-1 h-5 w-[3px] rounded bg-black" style={{ left: `${fleetAvg[c]}%` }} title={`Fleet avg ${fleetAvg[c]}`} /></div>
                <span className="num text-right font-bold">{v}</span><Pill band={b} />
              </div>
            ); })}
          </Card>
          <Card title="Samsara per 1,000 mi" right={<span className="flex gap-3 text-xs text-slate-500"><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[var(--navy)]" />Driver</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-slate-300" />Fleet</span></span>}>
            {Object.entries(d.ratePer1000Miles).map(([b, r]) => (
              <div key={b} className="grid grid-cols-[100px_1fr_44px] items-center gap-3 py-1.5">
                <span className="text-sm">{per1kLabels[b]}</span>
                <div className="space-y-1"><div className="grow-x h-2.5 rounded-full bg-[var(--navy)]" style={{ width: `${Math.max(2, (r.driver / maxPer1k) * 100)}%` }} /><div className="grow-x h-2.5 rounded-full bg-slate-300" style={{ width: `${Math.max(2, (r.fleet / maxPer1k) * 100)}%` }} /></div>
                <span className={`num text-right text-sm font-bold ${r.driver > r.fleet * 1.5 ? "text-[var(--act)]" : ""}`}>{r.driver.toFixed(2)}</span>
              </div>
            ))}
          </Card>
        </div>
        <Card title="Events · last 12 months">
          <div className="overflow-x-auto"><div className="grid min-w-[560px] grid-cols-12 gap-1">
            {Array.from({ length: 12 }, (_, i) => { const dt = new Date(Date.parse(AS_OF) - (11 - i) * 30.4 * DAY); return (
              <div key={i} className="rounded-lg bg-slate-50 p-1.5">
                <div className="mb-1 text-center text-xs text-slate-500">{dt.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}</div>
                <div className="flex min-h-6 flex-wrap justify-center gap-1">{strip.filter((l) => monthIdx(l.date) === i).map((l) => <i key={l.eventId + l.ruleId} className="h-2.5 w-2.5 rounded-full" style={{ background: DOT[dotKind(evMap.get(l.eventId)!, l.counted)] }} />)}</div>
              </div>
            ); })}
          </div></div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">{[["accident", "Accident"], ["violation", "Violation"], ["load", "Late load"], ["inspection", "Clean insp."], ["none", "Not counted"]].map(([k, l]) => <span key={k} className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: DOT[k] }} />{l}</span>)}</div>
          <div className="mt-4 overflow-x-auto">
            <table className="t">
              <thead><tr><th>Date</th><th></th><th>Event</th><th>Rule</th><th>Proof</th><th className="text-right">Points</th></tr></thead>
              <tbody>
                {ledger.slice(0, 60).map((l) => { const e = evMap.get(l.eventId); return (
                  <tr key={l.eventId + l.ruleId}>
                    <td className="num">{l.date.slice(0, 10)}</td>
                    <td><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: e ? DOT[dotKind(e, l.counted)] : "#cbd5e1" }} /></td>
                    <td>{e?.attributes.title ?? "Harsh rate"}{e?.code ? <span className="ml-1 text-xs text-slate-500">{e.code}</span> : null}</td>
                    <td className="text-xs text-slate-500">{l.counted ? `${l.reason} · v${l.ruleVersion}` : l.reason}</td>
                    <td>{e ? <Link href={e.type === "inspection" || e.type === "violation" ? `/inspections/${encodeURIComponent(e.externalRef)}` : e.type === "accident" ? `/accidents/${e.id}` : `/proof/${e.id}`} className="text-xs font-semibold text-sky-700">{l.proof}</Link> : <span className="text-xs text-slate-500">rate</span>}</td>
                    <td className={`num text-right font-bold ${l.counted ? (l.points < 0 ? "text-[var(--act)]" : "text-[var(--good)]") : "text-slate-500"}`}>{l.counted ? (l.target === "unit" ? "→ truck" : l.points > 0 ? `+${l.points}` : l.points) : "not counted"}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        </Card>
      </>)}

      {tab === "score" && (() => {
        const mine = model.verified.filter((e) => e.driverId === d.id);
        const viol = mine.filter((e) => e.type === "violation" && e.attributes.dispute !== "won" && !isTruckFault(e, rs));
        const pts = viol.map((e) => ({ severity: severity(e), oos: !!e.attributes.oos, occurredAt: e.occurredAt, e }));
        const cd = countdown(pts, model.asOf, 24), maxCd = Math.max(1, ...cd.map((c) => c.points));
        const acc = mine.filter((e) => e.type === "accident");
        const f = driverFacts(model).get(d.id)!;
        const insp = mine.filter((e) => e.type === "inspection").length;
        const fleetViolPerInsp = (() => { const v = model.verified.filter((e) => e.type === "violation").length, i = model.verified.filter((e) => e.type === "inspection").length; return i ? v / i : 0; })();
        const late = mine.filter((e) => e.type === "load");
        return (<>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="CSA points countdown · 24 mo" right={<span className="text-xs text-slate-500">if no new violations</span>}>
              <div className="flex h-24 items-end gap-0.5">{cd.map((c) => <div key={c.at} title={`${c.at.slice(0, 7)}: ${c.points}`} className="grow-y flex-1 rounded-t bg-[var(--csa)]" style={{ height: `${(c.points / maxCd) * 100}%`, opacity: c.points ? 1 : 0.15 }} />)}</div>
              <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-xs">{pts.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).map(({ e, ...p }) => (
                <li key={e.id} className="flex gap-2"><Link href={`/inspections/${encodeURIComponent(e.externalRef)}`} className="font-mono text-sky-700">{e.code}</Link><span className="num ml-auto font-bold">{csaPoints(p, model.asOf)} pts</span><span className="num text-slate-500">off {steps(e.occurredAt).dropOff.slice(0, 10)}</span></li>
              ))}</ul>
            </Card>
            <Card title="Since hire">
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                {(["severe", "moderate", "minor"] as const).map((b) => <div key={b} className="rounded-xl bg-slate-50 p-2"><div className={`num text-lg font-bold ${b === "severe" ? "text-[var(--act)]" : ""}`}>{viol.filter((e) => severityBand(severity(e)) === b).length}</div>{b}</div>)}
              </div>
              <table className="t mt-3"><thead><tr><th></th><th className="text-right">Driver</th><th className="text-right">Fleet</th></tr></thead><tbody>
                <tr><td>Violations / inspection</td><td className="num text-right font-bold">{insp ? (viol.length / insp).toFixed(2) : "–"}</td><td className="num text-right">{fleetViolPerInsp.toFixed(2)}</td></tr>
                <tr><td>Preventable / 1M mi</td><td className="num text-right font-bold">{d.miles ? (acc.filter((e) => e.attributes.fault === "preventable").length / (d.miles / 1e6)).toFixed(2) : "–"}</td><td className="num text-right">{(model.verified.filter((e) => e.type === "accident" && e.attributes.fault === "preventable").length / Math.max(1, model.drivers.reduce((s, x) => s + x.miles, 0) / 1e6)).toFixed(2)}</td></tr>
                <tr><td>On-time</td><td className="num text-right font-bold">{f.onTimePct ?? "–"}%</td><td className="num text-right">–</td></tr>
                <tr><td>Late by driver / other</td><td className="num text-right">{late.filter((e) => e.attributes.lateCause === "driver").length} / {late.filter((e) => e.attributes.lateCause !== "driver").length}</td><td></td></tr>
                <tr><td>Claims $</td><td className="num text-right">${acc.reduce((s, e) => s + (e.attributes.cost ?? 0), 0).toLocaleString()}</td><td></td></tr>
              </tbody></table>
              <div className="mt-3 flex flex-wrap gap-1 text-xs">{(() => { const groups = new Map<string, number>(); for (const v of viol) groups.set(codeGroup(v.code), (groups.get(codeGroup(v.code)) ?? 0) + 1);
                const allV = mine.filter((e) => e.type === "violation");
                return [["Repeat", [...groups.values()].filter((n) => n >= 2).length, "bg-red-50 text-[var(--act)]"], ["Severe", viol.filter((e) => severity(e) >= 7).length, "bg-red-50 text-[var(--act)]"], ["OOS", viol.filter((e) => e.attributes.oos).length, "bg-red-50 text-[var(--act)]"], ["Disputed", allV.filter((e) => e.attributes.dispute).length, "bg-sky-50 text-sky-700"], ["Truck fault", allV.filter((e) => isTruckFault(e, rs)).length, "bg-slate-100 text-slate-600"]].map(([l, n, c]) => <span key={String(l)} className={`pill ${c}`}>{l} {n}</span>); })()}</div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                {[["Refused", mine.filter((e) => e.type === "refusal" && !e.attributes.noShow).length], ["No-shows", mine.filter((e) => e.type === "refusal" && e.attributes.noShow).length], ["Late pickups", late.filter((e) => e.attributes.stop === "pickup").length]].map(([l, n]) => <div key={String(l)} className="rounded-xl bg-slate-50 p-2"><div className="num text-lg font-bold">{n}</div>{l}</div>)}
              </div>
              <ul className="mt-3 space-y-1 text-sm">{acc.map((e) => <li key={e.id}><Link href={`/accidents/${e.id}`} className="flex gap-2"><span className="num text-slate-500">{e.occurredAt.slice(0, 10)}</span><span className="truncate">{e.attributes.place ?? e.state}</span><span className={`pill ml-auto ${e.attributes.fault === "preventable" ? "bg-red-50 text-[var(--act)]" : e.attributes.fault === "non_preventable" ? "bg-green-50 text-[var(--good)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{e.attributes.fault ?? "pending"}</span></Link></li>)}</ul>
            </Card>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="License & MVR" right={<span className="text-xs text-slate-500">SambaSafety</span>}>
              <div className="flex flex-wrap gap-2 text-sm"><span className="pill bg-slate-100">CDL {d.cdlState} ···{d.cdl.slice(-4)}</span><span className={`pill ${(Date.parse(d.cdlExpires) - Date.parse(model.asOf)) / DAY <= 30 ? "bg-red-50 text-[var(--act)]" : "bg-green-50 text-[var(--good)]"}`}>Expires {d.cdlExpires}</span><span className="pill bg-green-50 text-[var(--good)]">Valid</span></div>
              <ul className="mt-3 divide-y divide-slate-100 text-sm">{mine.filter((e) => e.type === "mvr_item").map((e) => <li key={e.id} className="flex items-center gap-2 py-2"><span className="num text-slate-500">{e.occurredAt.slice(0, 10)}</span><span className="flex-1">{e.attributes.title}</span><span className={`pill ${e.attributes.mvrSeverity === "major" ? "bg-red-50 text-[var(--act)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{e.attributes.mvrSeverity}</span>{!e.attributes.mvrVerified && <span className="pill bg-slate-100 text-slate-500">not verified</span>}</li>)}
                {!mine.some((e) => e.type === "mvr_item") && <li className="py-2 text-slate-500">No MVR hits</li>}</ul>
            </Card>
            {hasRole(user, d.companyId, ["admin"]) && (
              <Card title="Termination request" right={<span className="text-xs text-slate-500">a score never terminates anyone</span>}>
                <form action={requestTermination.bind(null, { driverId: d.id })} className="space-y-2">
                  <textarea name="reason" required minLength={10} placeholder="Written reason (required)" className="input h-20" />
                  <input name="signoff" required placeholder="Sign-off by (second person, name)" className="input" />
                  <button className="btn btn-ghost">Log request</button>
                </form>
              </Card>
            )}
          </div>
        </>);
      })()}

      {tab === "notes" && (
        <Card title="Notes & coaching">
          {can.logCoaching(user, d.companyId) && (
            <form action={addCoachingNote.bind(null, { driverId: d.id })} className="mb-4 flex flex-wrap items-center gap-2">
              <input name="topic" required placeholder="Topic" className="input max-w-xs" />
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="signed" /> Signed form</label>
              <a href={tabHref("documents")} className="text-xs font-semibold text-sky-700">Upload signed form →</a>
              <button className="btn">Log coaching</button>
            </form>
          )}
          <ul className="divide-y divide-slate-100">{notes.map((n, i) => <li key={i} className="flex items-center gap-3 py-2 text-sm"><span className="num w-24 text-slate-500">{n.at}</span><span className="flex-1 font-medium">{n.topic}</span><span className="text-xs text-slate-500">{n.by}</span>{n.signed ? <span className="pill bg-green-50 text-[var(--good)]">✓ Signed</span> : <span className="pill bg-amber-50 text-[var(--watch-text)]">Unsigned</span>}</li>)}{!notes.length && <li className="py-4 text-sm text-slate-500">No notes</li>}</ul>
        </Card>
      )}
      {tab === "home" && (() => {
        const hs = homeStats(model), me = hs.per.get(d.id);
        const trips = me?.sorted ?? [];
        const span = 120, t0 = Date.parse(model.asOf) - span * DAY;
        const x = (iso: string) => Math.max(0, Math.min(100, ((Date.parse(iso) - t0) / (span * DAY)) * 100));
        return (
          <Card title="Home time · 120 days">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {[["Home trips · 90d", me?.trips90 ?? 0, hs.tripsPerDriver], ["Avg days out", (me?.avgOut ?? 0).toFixed(1), hs.avgOut], ["Avg days home", (me?.avgHome ?? 0).toFixed(1), hs.avgHome], ["Out now", me?.daysOutNow ? `${me.daysOutNow}d` : "Home", null]].map(([l, v, f]) => (
                <div key={String(l)} className="rounded-xl bg-slate-50 p-3"><div className="num text-xl font-bold">{v}</div><div className="text-xs text-slate-500">{l}{f != null && <> · fleet {f}</>}</div></div>
              ))}
            </div>
            <div className="mt-4 text-xs font-semibold text-slate-500">On road vs home</div>
            <div className="relative mt-1 h-6 rounded-full bg-green-100">{trips.filter((t) => !t.back || Date.parse(t.back) > t0).map((t) => <div key={t.left} title={`${t.left} → ${t.back ?? "now"}`} className="absolute h-6 rounded-full bg-[var(--navy)]" style={{ left: `${x(t.left)}%`, width: `${x(t.back ?? model.asOf) - x(t.left)}%` }} />)}</div>
            <div className="mt-1 flex justify-between text-xs text-slate-500"><span>−120d</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[var(--navy)]" />on road <i className="mx-1 inline-block h-2 w-2 rounded-sm bg-green-200" />home</span><span>today</span></div>
            <div className="mt-4 overflow-x-auto"><table className="t"><thead><tr><th>Left home</th><th>Back</th><th className="text-right">Days out</th><th>Request</th></tr></thead><tbody>
              {[...trips].reverse().map((t) => <tr key={t.left}><td className="num">{t.left}</td><td className="num">{t.back ?? "on road"}</td><td className="num text-right">{Math.round(((t.back ? Date.parse(t.back) : Date.parse(model.asOf)) - Date.parse(t.left)) / DAY)}</td>
                <td><span className={`pill ${t.request === "on_time" ? "bg-green-50 text-[var(--good)]" : t.request === "moved_later" ? "bg-amber-50 text-[var(--watch-text)]" : "bg-slate-100 text-slate-500"}`}>{t.request.replace("_", " ")}</span></td></tr>)}
            </tbody></table></div>
          </Card>
        );
      })()}
      {tab === "documents" && (
        <Card title="Documents">
          <ul className="divide-y divide-slate-100">
            {[["CDL", d.cdlExpires], ["Medical card", d.medExpires]].map(([n, x]) => { const days = daysTo(x); return (
              <li key={n} className="flex items-center gap-3 py-3"><I name="license" size={20} className="text-slate-500" /><span className="flex-1 font-medium">{n}</span><span className="num text-sm text-slate-500">{x}</span><span className={`pill ${days <= 30 ? "bg-red-50 text-[var(--act)]" : "bg-green-50 text-[var(--good)]"}`}>{days}d</span></li>
            ); })}
            {(await liveDocuments(d.id)).map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 py-3"><I name="claim" size={20} className="text-slate-500" /><span className="flex-1"><span className="font-medium">{doc.kind.replace("_", " ")}</span> <span className="text-xs text-slate-500">{doc.file_name}{doc.report_number ? ` · #${doc.report_number}` : ""}</span></span>
                {doc.expires_on && <span className="num text-sm text-slate-500">{doc.expires_on}</span>}{doc.url && <a href={doc.url} className="text-xs font-semibold text-sky-700">Open</a>}</li>
            ))}
          </ul>
          {can.logCoaching(user, d.companyId) ? (live ? (
            <form action={uploadDocument.bind(null, { driverId: d.id })} className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3">
              <select name="kind" className="input">{[["cdl", "CDL"], ["medical_card", "Medical card"], ["mvr", "MVR"], ["inspection_report", "Inspection report"], ["coaching_form", "Signed coaching form"], ["other", "Other"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <label className="text-xs text-slate-500">Expires<input name="expires" type="date" className="input" /></label>
              <input type="file" name="file" required accept="application/pdf,image/*" className="text-sm" />
              <input name="report_number" placeholder="Report #" className="input" />
              <label className="text-xs text-slate-500">Report date<input name="report_date" type="date" className="input" /></label>
              <input name="codes" placeholder="Violation codes, comma" className="input" />
              <button className="btn sm:col-span-3">Upload</button>
            </form>) : <div className="mt-4 text-xs text-slate-500">Uploads turn on with Supabase</div>) : null}
        </Card>
      )}
    </div>
  );
}
