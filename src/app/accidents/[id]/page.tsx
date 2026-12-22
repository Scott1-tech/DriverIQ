import Link from "next/link";
import { notFound } from "next/navigation";
import { can } from "@/domain/access";
import { loadPageContext } from "@/data/session";
import { userClient } from "@/lib/supabase";
import { currentLibrary } from "@/data/library";
import { reviewAccident } from "../../actions";
import { Card, Tile } from "@/components/ui";

import { I, IT } from "@/components/icons";

const EVIDENCE = [["dashcam", "Dash cam"], ["police", "Police report"], ["other_cited", "Other driver cited"], ["photos", "Photos"], ["speed", "Speed data"], ["statement", "Driver statement"]] as const;

export default async function AccidentReview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { model, state, live, user } = await loadPageContext();
  const e = model.events.find((x) => x.id === id && x.type === "accident");
  if (!e) notFound();
  const d = model.drivers.find((x) => x.id === e.driverId);
  const fault = e.attributes.fault ?? "pending";
  let last: { reason: string; crashType?: string; at?: string } | null = state.decisions[e.id]?.reason ? { reason: state.decisions[e.id].reason!, crashType: state.decisions[e.id].crashType } : null;
  if (live) {
    const { data } = await (await userClient()).from("accident_reviews").select("*").eq("event_id", e.id).order("id", { ascending: false }).limit(1).maybeSingle();
    if (data) last = { reason: data.reason, crashType: data.crash_type ?? undefined, at: data.decided_at };
  }
  const impact = model.rs.rules.preventable_accident.points + (e.attributes.injury || e.attributes.towaway ? model.rs.rules.accident_injury_towaway.points : 0);
  const canDecide = can.decideFault(user, e.companyId);
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <Link href="/review?tab=fault" className="text-sm text-slate-500">← Review queue</Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold">{e.attributes.title ?? "Accident"} <span className="font-mono text-base text-slate-500">{e.externalRef}</span></h1>
          <div className="text-sm text-slate-500">{e.occurredAt.slice(0, 10)} · {e.attributes.place ?? e.state ?? "–"} · {d ? <Link href={`/drivers/${d.id}`} className="text-sky-700">{d.name}</Link> : "unmatched"} · {e.unitId ? <Link href={`/trucks/${e.unitId}`} className="text-sky-700"><IT name="truck">{model.unitNo(e.unitId)}</IT></Link> : "–"}</div></div>
        <span className={`pill ${fault === "preventable" ? "bg-red-50 text-[var(--act)]" : fault === "non_preventable" ? "bg-green-50 text-[var(--good)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{fault === "non_preventable" ? "Not preventable" : fault === "preventable" ? "Preventable" : "Pending"}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon="injury" label="Injury" value={e.attributes.injury ? "Yes" : "No"} /><Tile icon="towaway" label="Towaway" value={e.attributes.towaway ? "Yes" : "No"} />
        <Tile icon="claim" label="Reserve" value={e.attributes.cost ? `$${(e.attributes.cost / 1000).toFixed(0)}k` : "–"} /><Tile icon="late" label="Hours into shift" value={e.attributes.hoursIntoShift ?? "–"} />
      </div>
      {last && <Card title="Last decision" right={<span className="text-xs text-slate-500">{last.at?.slice(0, 10)}</span>}><p className="text-sm">{last.reason}</p>{last.crashType && <p className="mt-1 text-xs text-slate-500">{last.crashType}</p>}</Card>}
      {canDecide ? (
        <form action={reviewAccident.bind(null, { eventId: e.id })} className="space-y-5">
          <Card title="FMCSA crash type" right={<span className="text-xs text-slate-500">Crash Preventability Program · v{currentLibrary().version}</span>}>
            <select name="crash_type" defaultValue={last?.crashType ?? e.attributes.crashType ?? ""} className="input"><option value="">None of these fit</option>{currentLibrary().crashTypes.map((t, i) => <option key={t} value={t}>{i + 1}. {t}</option>)}</select>
            <div className="mt-2 text-xs text-slate-500">The app never decides. A person records the decision.</div>
          </Card>
          <Card title="Evidence">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{EVIDENCE.map(([k, l]) => <label key={k} className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm"><input type="checkbox" name={`ev_${k}`} />{l}</label>)}</div>
          </Card>
          <Card title="Decision" right={<span className="text-xs text-slate-500">Preventable = <b className="text-[var(--act)]">{impact}</b> accident pts</span>}>
            <div className="grid gap-2 sm:grid-cols-3">
              {[["non_preventable", "Not preventable", "var(--good)"], ["preventable", "Preventable", "var(--act)"], ["pending", "Pending", "var(--watch)"]].map(([v, l, c]) => (
                <label key={v} className="flex items-center gap-2 rounded-xl border-2 border-slate-100 p-3 font-semibold has-[:checked]:border-[var(--navy)]" style={{ color: c }}><input type="radio" name="decision" value={v} required defaultChecked={v === fault} />{l}</label>
              ))}
            </div>
            <textarea name="reason" required minLength={10} placeholder="Reason (required)" className="input mt-3 h-24" />
            <button className="btn mt-3">Save decision</button>
            <div className="mt-1 text-xs text-slate-500">Saved with your name and time</div>
          </Card>
        </form>
      ) : <Card><div className="text-sm text-slate-500"><I name="lock" size={14} className="mr-1 inline" />Safety manager decides</div></Card>}
    </div>
  );
}
