import Link from "next/link";
import { notFound } from "next/navigation";
import { can, hasRole } from "@/domain/access";
import { loadPageContext } from "@/data/session";
import { addCoachingNote, bringDriverBack, createTask, markDriverLeft, uploadDocument } from "../../actions";
import { liveDocuments } from "@/data/documents";
import { countdown, csaPoints, steps } from "@/domain/csa";
import { isTruckFault } from "@/domain/scoring";
import { driverFacts, homeStats, severity, severityBand } from "@/data/stats";
import { explainLine, explainNextChange, mainReason, shortDate, signed } from "@/domain/explain";
import { hasDate } from "@/domain/smallThings";
import { codeLabel } from "@/data/library";
import { Points, ProblemList, ProblemRow } from "@/components/Problem";
import { codeGroup } from "@/domain/patterns";
import { requestTermination } from "../../actions";
import { Avatar, Card, Chip, Pill, Tile, BAND_COLOR, bandFor } from "@/components/ui";
import { CATEGORIES, CATEGORY_LABEL, type FleetEvent } from "@/domain/types";

import { I } from "@/components/icons";

const DAY = 86_400_000;
const DOT: Record<string, string> = { accident: "var(--act)", violation: "var(--watch)", load: "#7c3aed", inspection: "var(--good)", none: "#cbd5e1" };
const dotKind = (e: FleetEvent, counted: boolean) => (!counted && e.type !== "inspection" ? "none" : e.type === "accident" ? "accident" : e.type === "violation" ? "violation" : e.type === "load" ? "load" : e.type === "inspection" ? (e.attributes.violationCount ? "none" : "inspection") : "violation");

export default async function Profile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { tab: asked = "why" } = await searchParams;
  const { model, state, live, user } = await loadPageContext();
  const AS_OF = model.asOf;
  const d = model.driver(id);
  if (!d) notFound();
  const rs = model.rs;
  const evMap = new Map(model.events.map((e) => [e.id, e]));
  const scored = model.drivers.filter((x) => x.score != null);
  const fleetAvg = Object.fromEntries(CATEGORIES.map((c) => [c, Math.round(scored.reduce((a, x) => a + x.categories[c], 0) / Math.max(1, scored.length))]));
  const bars = d.monthly;
  const ledger = d.result.ledger.filter((l) => l.eventId !== "rate:harsh" ? evMap.has(l.eventId) : true).sort((a, b) => b.date.localeCompare(a.date));
  const title = (eventId: string) => { const e = evMap.get(eventId); return e ? e.attributes.title ?? (e.code ? codeLabel(e.code) : e.type.replace("_", " ")) : "Harsh braking rate"; };
  const tab = ["events", "notcounted", "details", "notes", "home", "documents"].includes(asked) ? asked : "why";
  const onDriver = ledger.filter((l) => l.counted && l.target === "driver"), notOnDriver = ledger.filter((l) => !l.counted || l.target !== "driver");
  const reason = d.isNew ? null : mainReason(d.result, rs, title);
  // What cost the most: the same problem is added up, biggest first.
  const causes = [...onDriver.filter((l) => l.points < 0).reduce((m, l) => { const k = `${l.ruleId}|${title(l.eventId)}`; (m.get(k) ?? m.set(k, []).get(k)!).push(l); return m; }, new Map<string, typeof ledger>()).values()]
    .map((ls) => ({ ls, points: ls.reduce((s, l) => s + l.points, 0), twice: ls.some((l, i) => ls.findIndex((x) => x.proof === l.proof) !== i && l.ruleId === "csa_violation") })).sort((a, b) => a.points - b.points);
  const eventRow = (l: (typeof ledger)[number]) => { const e = evMap.get(l.eventId); return (
    <ProblemRow key={l.eventId + l.ruleId} href={e && `/proof/${e.id}`} title={<>{title(l.eventId)} <span className="font-normal text-slate-600">{shortDate(l.date, AS_OF)}</span></>} why={`${explainLine(l, e, rs, AS_OF)}${e ? ` ${l.proof}` : ""}`} right={<Points n={l.points} text={l.counted && l.target === "unit" ? `${signed(l.points)} truck` : undefined} />} />); };
  const canCoach = can.logCoaching(user, d.companyId), task = (kind: "review" | "coaching", label: string, main: boolean) => <form action={createTask.bind(null, { companyId: d.companyId, kind, title: `${label} · ${d.name}` })}><button className={`btn min-h-11 ${main ? "" : "btn-ghost"}`}>{label}</button></form>;
  const planned = (state.tasks ?? []).filter((t) => t.title.endsWith(` · ${d.name}`));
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
    <div className="fade mx-auto max-w-5xl space-y-5">
      <Link href="/drivers" className="text-sm text-slate-600">← Drivers</Link>
      <div className="flex items-center gap-4">
        <Avatar initials={d.initials} size={52} />
        <div className="min-w-0"><h1 className="text-2xl font-bold">{d.name}</h1>
          <div className="flex flex-wrap gap-x-3 text-sm text-slate-600"><span>{d.companyId}</span>{unit && <Link href={`/trucks/${unit}`} className="text-sky-700">truck {model.unitNo(unit)}</Link>}{d.cdl && <span>CDL {d.cdlState} ···{d.cdl.slice(-4)}</span>}<span>hired {shortDate(d.hireDate, AS_OF)}</span></div></div>
      </div>
      {d.leftOn ? (
        <section className="card flex flex-wrap items-center gap-4 p-4 sm:p-5">
          <div className="min-w-0 flex-1"><div className="font-semibold">Left the company on {shortDate(d.leftOn, AS_OF)}</div><p className="text-sm text-slate-600">No score, alerts or tasks any more. The history below stays, and inspections and accidents still count for {d.companyId}.</p></div>
          {canCoach && <form action={bringDriverBack.bind(null, { driverId: d.id })}><button className="btn btn-ghost min-h-11">Bring back</button></form>}
        </section>
      ) : (<>
      <section className="card flex items-center gap-4 p-4 sm:gap-5 sm:p-5">
        <div className="num shrink-0 text-5xl font-extrabold leading-none" style={{ color: d.band === "watch" ? "var(--watch-text)" : d.band ? BAND_COLOR[d.band] : "#475569" }}>{d.score ?? "New"}</div>
        <div className="min-w-0">
          <div className="font-semibold">{d.isNew ? "New driver" : `${d.tier === "low" ? "Low" : d.tier === "medium" ? "Medium" : "High"} risk.`} {!d.isNew && (d.score30 == null ? "" : d.trend ? `${d.trend < 0 ? "Down" : "Up"} ${Math.abs(d.trend)} in 30 days.` : "Same as 30 days ago.")}</div>
          <p className="text-sm text-slate-600">{d.isNew ? `The score starts after ${rs.minDays} days or ${rs.minLoads} loads.` : reason ? `Mostly ${CATEGORY_LABEL[reason.category]}: ${d.categories[reason.category]} of 100, which takes ${reason.costs} points off the score.` : "Nothing is pulling the score down."}{d.band === "act" && " A review meeting is needed."}{d.band === "watch" && " Coaching is the next step."}</p>
        </div>
      </section>
      {canCoach && <div className="flex flex-wrap items-center gap-2">{d.band === "act" && task("review", "Book review", true)}{task("coaching", "Start coaching", d.band === "watch")}<Link href={tabHref("notes")} className="btn btn-ghost min-h-11">Log a coaching talk</Link>{planned[0] && <span className="text-sm text-slate-600">On the task list: {planned[0].title.split(" · ")[0]}, {shortDate(planned[0].at, AS_OF)}</span>}</div>}
      </>)}

      <nav aria-label="Driver" className="flex flex-wrap gap-2">{([["why", d.leftOn ? "What counted" : d.score == null ? "What counts" : `Why ${d.score}`], ["events", "Every event"], ["notcounted", "Not counted"], ["details", "Details"], ["notes", "Notes"], ["home", "Home time"], ["documents", "Documents"]] as const).map(([t, l]) => <Chip key={t} href={tabHref(t)} active={tab === t}>{l}</Chip>)}</nav>

      {tab === "why" && (<>
        {causes.length ? <ProblemList label="What costs the most">{causes.slice(0, 8).map(({ ls, points, twice }) => { const l = ls[0], e = evMap.get(l.eventId), change = e && explainNextChange(e, rs, AS_OF); return (
          <ProblemRow key={l.ruleId + l.eventId} href={e && (ls.length === 1 ? `/proof/${e.id}` : tabHref("events"))} title={<>{title(l.eventId)}{ls.length > 1 && `, ${ls.length} times`}</>}
            why={ls.length === 1 ? `${shortDate(l.date, AS_OF)}. ${explainLine(l, e, rs, AS_OF)}${change ? ` ${change}` : ""}` : `${[...new Set(ls.map((x) => shortDate(x.date, AS_OF)))].slice(0, 5).join(", ")}.${twice ? " Listed more than once on one inspection, so check it isn't a duplicate." : ""}`} right={<Points n={points} />} />); })}</ProblemList>
          : <div className="card p-8 text-center text-[var(--good)]">✓ No points lost</div>}
        {causes.length > 8 && <Link href={tabHref("events")} className="text-sm font-semibold text-sky-700">See all {causes.length} reasons</Link>}
        {reason && !d.leftOn && <p className="text-sm text-slate-600">Each area starts at 100 and can&apos;t go below 0. {CATEGORY_LABEL[reason.category]} lost {reason.lost}{reason.lost > 100 ? ", so it stays at 0 until older points expire" : ""}. It is {rs.weights[reason.category]}% of the score.</p>}
      </>)}

      {tab === "events" && (<>
        <Card title="Last 12 months">
          <div className="overflow-x-auto"><div className="grid min-w-[560px] grid-cols-12 gap-1">
            {Array.from({ length: 12 }, (_, i) => { const dt = new Date(Date.parse(AS_OF) - (11 - i) * 30.4 * DAY); return (
              <div key={i} className="rounded-lg bg-slate-50 p-1.5">
                <div className="mb-1 text-center text-xs text-slate-500">{dt.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}</div>
                <div className="flex min-h-6 flex-wrap justify-center gap-1">{strip.filter((l) => monthIdx(l.date) === i).map((l) => <i key={l.eventId + l.ruleId} className="h-2.5 w-2.5 rounded-full" style={{ background: DOT[dotKind(evMap.get(l.eventId)!, l.counted)] }} />)}</div>
              </div>
            ); })}
          </div></div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">{[["accident", "Accident"], ["violation", "Violation"], ["load", "Late load"], ["inspection", "Clean insp."], ["none", "Not counted"]].map(([k, l]) => <span key={k} className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: DOT[k] }} />{l}</span>)}</div>
        </Card>
        {ledger.length ? <ProblemList label="Every event">{ledger.slice(0, 100).map(eventRow)}</ProblemList> : <div className="card p-8 text-center text-slate-600">No events yet</div>}
        {ledger.length > 100 && <div className="text-sm text-slate-600">Showing the newest 100 of {ledger.length}</div>}
      </>)}

      {tab === "notcounted" && (notOnDriver.length ? <><p className="text-sm text-slate-600">These did not cost {d.name} any points. Each one says why.</p><ProblemList label="Not counted">{notOnDriver.slice(0, 100).map(eventRow)}</ProblemList></> : <div className="card p-8 text-center text-slate-600">Everything counted</div>)}

      {tab === "details" && (<>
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
        <Card title="Score by month">
          <div className="flex h-28 items-end gap-1">{bars.map((m) => { const b = bandFor(m.score, rs.bands.good, rs.bands.watch); return <div key={m.at} className="flex h-full flex-1 flex-col items-center justify-end gap-1"><span className="num text-xs text-slate-600">{m.score ?? "–"}</span><div className="grow-y w-full rounded-t" style={{ height: `${(m.score ?? 4) * 0.7}%`, background: b ? BAND_COLOR[b] : "#e2e8f0" }} /><span className="text-xs text-slate-600">{shortDate(m.at, m.at).split(" ")[0]}</span></div>; })}</div>
        </Card>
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
      </>)}

      {tab === "details" && (() => {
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
                <tr><td>On-time</td><td className="num text-right font-bold">{f.onTimePct == null ? "–" : `${f.onTimePct}%`}</td><td className="num text-right">–</td></tr>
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
              <div className="flex flex-wrap gap-2 text-sm"><span className="pill bg-slate-100">CDL {d.cdlState} ···{d.cdl.slice(-4)}</span><span className={`pill ${(Date.parse(d.cdlExpires) - Date.parse(model.asOf)) / DAY <= 30 ? "bg-red-50 text-[var(--act)]" : "bg-green-50 text-[var(--good)]"}`}>{!hasDate(d.cdlExpires) ? "No expiry date" : Date.parse(d.cdlExpires) < Date.parse(model.asOf) ? `Expired ${d.cdlExpires}` : `Expires ${d.cdlExpires}`}</span></div>
              <ul className="mt-3 divide-y divide-slate-100 text-sm">{mine.filter((e) => e.type === "mvr_item").map((e) => <li key={e.id} className="flex items-center gap-2 py-2"><span className="num text-slate-500">{e.occurredAt.slice(0, 10)}</span><span className="flex-1">{e.attributes.title}</span><span className={`pill ${e.attributes.mvrSeverity === "major" ? "bg-red-50 text-[var(--act)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{e.attributes.mvrSeverity}</span>{!e.attributes.mvrVerified && <span className="pill bg-slate-100 text-slate-500">not verified</span>}</li>)}
                {!mine.some((e) => e.type === "mvr_item") && <li className="py-2 text-slate-500">No MVR hits</li>}</ul>
            </Card>
            {!d.leftOn && hasRole(user, d.companyId, ["admin"]) && (
              <Card title="Termination request" right={<span className="text-xs text-slate-500">a score never terminates anyone</span>}>
                <form action={requestTermination.bind(null, { driverId: d.id })} className="space-y-2">
                  <textarea name="reason" required minLength={10} placeholder="Written reason (required)" className="input h-20" />
                  <input name="signoff" required placeholder="Sign-off by (second person, name)" className="input" />
                  <button className="btn btn-ghost">Log request</button>
                </form>
              </Card>
            )}
          </div>
          {canCoach && !d.leftOn && (
            <Card title="Left the company?">
              <p className="mb-3 text-sm text-slate-600">Removes {d.name} from the driver list, scores and alerts. The history stays, and you can bring them back.</p>
              <form action={markDriverLeft.bind(null, { driverId: d.id })} className="flex flex-wrap items-end gap-2 text-sm">
                <label className="grid gap-1">Last day<input type="date" name="lastDay" required min={d.hireDate.slice(0, 10)} max={AS_OF.slice(0, 10)} defaultValue={AS_OF.slice(0, 10)} className="input" /></label>
                <button className="btn btn-ghost min-h-11">Mark as left</button>
              </form>
            </Card>
          )}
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
              <li key={n} className="flex items-center gap-3 py-3"><I name="license" size={20} className="text-slate-500" /><span className="flex-1 font-medium">{n}</span>{hasDate(x) ? <><span className="num text-sm text-slate-500">{x}</span><span className={`pill ${days <= 30 ? "bg-red-50 text-[var(--act)]" : "bg-green-50 text-[var(--good)]"}`}>{days < 0 ? `expired ${-days} days ago` : `${days} days left`}</span></> : <span className="pill bg-amber-50 text-[var(--watch-text)]">No date yet: upload it below</span>}</li>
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
