import Link from "next/link";
import { notFound } from "next/navigation";
import { load } from "@/data/session";
import { addNote, uploadDocument } from "../../actions";
import { liveDocuments } from "@/data/documents";
import { Avatar, Card, Chip, Pill, Ring, Tile, Trend, BAND_COLOR, bandFor } from "@/components/ui";
import { CATEGORIES, CATEGORY_LABEL, type DIQEvent } from "@/domain/types";

const DAY = 86_400_000;
const DOT: Record<string, string> = { accident: "var(--act)", violation: "var(--watch)", load: "#7c3aed", inspection: "var(--good)", none: "#cbd5e1" };
const dotKind = (e: DIQEvent, counted: boolean) => (!counted && e.type !== "inspection" ? "none" : e.type === "accident" ? "accident" : e.type === "violation" ? "violation" : e.type === "load" ? "load" : e.type === "inspection" ? (e.attributes.violationCount ? "none" : "inspection") : "violation");

export default async function Profile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; range?: string }> }) {
  const { id } = await params;
  const { tab = "score", range = "all" } = await searchParams;
  const { model, state, live } = await load();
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
  const maxPer1k = Math.max(0.01, ...Object.values(d.per1k).flatMap((x) => [x.driver, x.fleet]));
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
                <span>{d.companyId}</span><Link href={`/trucks/${unit}`} className="text-sky-700">🚚 {unit.slice(1)}</Link><span>CDL {d.cdlState} ···{d.cdl.slice(-4)}</span><span>Hired {d.hireDate}</span>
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
        <Tile icon="🔎" label="Inspections" value={d.counts.inspections} sub={`${d.counts.clean} clean`} />
        <Tile icon="⚠" label="Violations" value={d.counts.violations} sub={`${d.counts.disputed} disputed`} />
        <Tile icon="💥" label="Accidents" value={d.counts.accidents} sub={`${d.counts.preventable} prev.`} />
        <Tile icon="📄" label="Claims" value={d.counts.claims} />
        <Tile icon="⏱" label="Late loads" value={d.counts.late} sub={`${d.counts.lateDriver} his fault`} />
        <Tile icon="🏠" label="Home time" value={`${d.homeDays}d`} href={tabHref("home")} />
        <Tile icon="🪪" label="MVR hits" value={d.counts.mvr} />
        <Tile icon="📡" label="Samsara events" value={d.counts.samsara} />
      </div>

      <div className="flex gap-2 overflow-x-auto">{[["score", "Score"], ["notes", "Notes & coaching"], ["home", "Home time"], ["documents", "Documents"]].map(([t, l]) => <Chip key={t} href={tabHref(t)} active={tab === t}>{l}</Chip>)}</div>

      {tab === "score" && (<>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Score by category" right={<span className="text-xs text-slate-400">▮ fleet avg · rules v{rs.version}</span>}>
            {CATEGORIES.map((c) => { const v = d.categories[c], b = bandFor(v, rs.bands.good, rs.bands.watch); return (
              <div key={c} className="grid grid-cols-[100px_1fr_36px_64px] items-center gap-3 py-2">
                <span className="text-sm">{CATEGORY_LABEL[c]} <span className="text-xs text-slate-400">{rs.weights[c]}%</span></span>
                <div className="relative h-3 rounded-full bg-slate-100"><div className="grow-x h-full rounded-full" style={{ width: `${v}%`, background: b ? BAND_COLOR[b] : "#94a3b8" }} /><span className="absolute -top-1 h-5 w-[3px] rounded bg-black" style={{ left: `${fleetAvg[c]}%` }} title={`Fleet avg ${fleetAvg[c]}`} /></div>
                <span className="num text-right font-bold">{v}</span><Pill band={b} />
              </div>
            ); })}
          </Card>
          <Card title="Samsara per 1,000 mi" right={<span className="flex gap-3 text-xs text-slate-500"><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[var(--navy)]" />Driver</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-slate-300" />Fleet</span></span>}>
            {Object.entries(d.per1k).map(([b, r]) => (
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
                <div className="mb-1 text-center text-[10px] text-slate-400">{dt.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}</div>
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
                    <td>{e?.attributes.title ?? "Harsh rate"}{e?.code ? <span className="ml-1 text-xs text-slate-400">{e.code}</span> : null}</td>
                    <td className="text-xs text-slate-500">{l.counted ? `${l.reason} · v${l.ruleVersion}` : l.reason}</td>
                    <td>{e ? <Link href={`/proof/${e.id}`} className="text-xs font-semibold text-sky-700">{l.proof}</Link> : <span className="text-xs text-slate-400">rate</span>}</td>
                    <td className={`num text-right font-bold ${l.counted ? (l.points < 0 ? "text-[var(--act)]" : "text-[var(--good)]") : "text-slate-400"}`}>{l.counted ? (l.target === "unit" ? "→ truck" : l.points > 0 ? `+${l.points}` : l.points) : "not counted"}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        </Card>
      </>)}

      {tab === "notes" && (
        <Card title="Notes & coaching">
          {state.role !== "viewer" && state.role !== "dispatcher" && (
            <form action={addNote.bind(null, d.id)} className="mb-4 flex flex-wrap items-center gap-2">
              <input name="topic" required placeholder="Topic" className="input max-w-xs" />
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="signed" /> Signed form</label>
              <a href={tabHref("documents")} className="text-xs font-semibold text-sky-700">Upload signed form →</a>
              <button className="btn">Log coaching</button>
            </form>
          )}
          <ul className="divide-y divide-slate-100">{notes.map((n, i) => <li key={i} className="flex items-center gap-3 py-2 text-sm"><span className="num w-24 text-slate-500">{n.at}</span><span className="flex-1 font-medium">{n.topic}</span><span className="text-xs text-slate-500">{n.by}</span>{n.signed ? <span className="pill bg-green-50 text-[var(--good)]">✓ Signed</span> : <span className="pill bg-amber-50 text-[var(--watch)]">Unsigned</span>}</li>)}{!notes.length && <li className="py-4 text-sm text-slate-400">No notes</li>}</ul>
        </Card>
      )}
      {tab === "home" && (
        <Card title="Home time · 12 months">
          <div className="flex h-32 items-end gap-2">{Array.from({ length: 12 }, (_, i) => { const v = 2 + ((d.homeDays * (i + 3)) % 7); return <div key={i} className="flex flex-1 flex-col items-center gap-1"><div className="grow-y w-full rounded-t bg-sky-500" style={{ height: `${v * 12}px` }} /><span className="num text-xs">{v}d</span></div>; })}</div>
        </Card>
      )}
      {tab === "documents" && (
        <Card title="Documents">
          <ul className="divide-y divide-slate-100">
            {[["CDL", d.cdlExpires], ["Medical card", d.medExpires]].map(([n, x]) => { const days = daysTo(x); return (
              <li key={n} className="flex items-center gap-3 py-3"><span className="text-xl">🪪</span><span className="flex-1 font-medium">{n}</span><span className="num text-sm text-slate-500">{x}</span><span className={`pill ${days <= 30 ? "bg-red-50 text-[var(--act)]" : "bg-green-50 text-[var(--good)]"}`}>{days}d</span></li>
            ); })}
            {(await liveDocuments(d.id)).map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 py-3"><span className="text-xl">📄</span><span className="flex-1"><span className="font-medium">{doc.kind.replace("_", " ")}</span> <span className="text-xs text-slate-400">{doc.file_name}{doc.report_number ? ` · #${doc.report_number}` : ""}</span></span>
                {doc.expires_on && <span className="num text-sm text-slate-500">{doc.expires_on}</span>}{doc.url && <a href={doc.url} className="text-xs font-semibold text-sky-700">Open</a>}</li>
            ))}
          </ul>
          {state.role === "admin" || state.role === "safety_manager" ? (live ? (
            <form action={uploadDocument.bind(null, d.id)} className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3">
              <select name="kind" className="input">{[["cdl", "CDL"], ["medical_card", "Medical card"], ["mvr", "MVR"], ["inspection_report", "Inspection report"], ["coaching_form", "Signed coaching form"], ["other", "Other"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <label className="text-xs text-slate-500">Expires<input name="expires" type="date" className="input" /></label>
              <input type="file" name="file" required accept="application/pdf,image/*" className="text-sm" />
              <input name="report_number" placeholder="Report #" className="input" />
              <label className="text-xs text-slate-500">Report date<input name="report_date" type="date" className="input" /></label>
              <input name="codes" placeholder="Violation codes, comma" className="input" />
              <button className="btn sm:col-span-3">Upload</button>
            </form>) : <div className="mt-4 text-xs text-slate-400">Uploads turn on with Supabase</div>) : null}
        </Card>
      )}
    </div>
  );
}
