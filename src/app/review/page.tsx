import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { codeLabel } from "@/data/library";
import { confirmDriverMatch, confirmRecord, rejectRecord, setDisputeStatus, setLateCause } from "../actions";
import { Card, Chip } from "@/components/ui";

import { I } from "@/components/icons";

const MAX = 100;
export default async function Review({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "match" } = await searchParams;
  const { model, state } = await loadPageContext();
  const ro = state.role === "viewer";
  const canDecide = state.role === "admin" || state.role === "safety_manager"; // match, fault, disputes
  const canCause = canDecide || state.role === "dispatcher"; // late-load causes
  const matches = model.events.filter((e) => e.status === "needs_review" || e.status === "unmatched");
  const faults = model.verified.filter((e) => e.type === "accident" && e.attributes.fault === "pending");
  const lates = model.verified.filter((e) => e.type === "load" && e.attributes.late && !e.attributes.lateCause);
  // MVR hits, and phone/seatbelt camera events: worth nothing until a person has checked them.
  const confirms = model.verified.filter((e) => (e.type === "mvr_item" && !e.attributes.mvrVerified) || (e.type === "safety_event" && (e.attributes.behavior === "phone" || e.attributes.behavior === "seatbelt") && !e.attributes.reviewerConfirmed));
  const disputes = model.verified.filter((e) => e.type === "violation" && e.attributes.dispute === "open");
  const name = (id?: string) => model.drivers.find((d) => d.id === id)?.name ?? "–";
  const tasks = state.tasks ?? [];
  const tabs = [["match", "Unsure matches", matches.length], ["fault", "Accident fault", faults.length], ["late", "Late-load cause", lates.length], ["confirm", "MVR & camera", confirms.length], ["dispute", "Open disputes", disputes.length], ["tasks", "Tasks", tasks.length]] as const;
  const shownOf = tabs.find(([t]) => t === tab)?.[2] ?? 0;
  const Btn = ({ action, label, ghost, allowed = canDecide }: { action: () => Promise<void>; label: string; ghost?: boolean; allowed?: boolean }) => ro || !allowed ? null : <form action={action}><button className={`btn ${ghost ? "btn-ghost" : ""} px-3 py-1.5`}>{label}</button></form>;
  return (
    <div className="fade mx-auto max-w-6xl space-y-5">
      <h1 className="text-2xl font-bold">Review queue</h1>
      <div className="flex items-center gap-2 rounded-xl bg-sky-50 px-4 py-2 text-sm text-sky-800"><I name="lock" size={14} className="mr-1 inline" />Nothing here counts until a person decides</div>
      <div className="flex gap-2 overflow-x-auto">{tabs.map(([t, l, n]) => <Chip key={t} href={`/review?tab=${t}`} active={tab === t}>{l} <span className="num opacity-70">{n}</span></Chip>)}</div>
      <Card>
        <div className="overflow-x-auto"><table className="t"><tbody>
          {tab === "match" && matches.slice(0, MAX).map((e) => {
            const candidates = model.drivers.filter((d) => d.unitId === e.unitId || d.id === e.driverId).slice(0, 2);
            return (
              <tr key={e.id}>
                <td className="num">{e.occurredAt.slice(0, 10)}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.externalRef}</Link><div className="text-xs text-slate-500">{codeLabel(e.code)} · {e.state} · truck {model.unitNo(e.unitId)}</div></td>
                <td><span className={`pill ${(e.matchConfidence ?? 0) >= 0.7 ? "bg-amber-50 text-[var(--watch-text)]" : "bg-slate-100 text-slate-500"}`}>{(e.matchConfidence ?? 0).toFixed(2)}</span></td>
                <td><div className="flex flex-wrap gap-2">{candidates.map((c) => <Btn key={c.id} action={confirmDriverMatch.bind(null, { eventId: e.id, driverId: c.id })} label={`Confirm ${c.name}`} />)}<Btn action={rejectRecord.bind(null, { eventId: e.id })} label="Not ours" ghost /></div></td>
              </tr>
            );
          })}
          {tab === "fault" && faults.slice(0, MAX).map((e) => (
            <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.externalRef}</Link><div className="text-xs text-slate-500">{name(e.driverId)} · {e.attributes.injury ? "injury " : ""}{e.attributes.towaway ? "towaway" : ""}</div></td>
              <td><Link href={`/accidents/${e.id}`} className="btn px-3 py-1.5">Review →</Link></td></tr>
          ))}
          {tab === "late" && lates.slice(0, MAX).map((e) => (
            <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td><b>{e.externalRef}</b><div className="text-xs text-slate-500">{name(e.driverId)}</div></td>
              <td><div className="flex flex-wrap gap-2">{(["driver", "shipper_receiver", "breakdown", "weather", "dispatch"] as const).map((c) => <Btn key={c} action={setLateCause.bind(null, { eventId: e.id, cause: c })} label={c.replace("_", "/")} ghost={c !== "driver"} allowed={canCause} />)}</div></td></tr>
          ))}
          {tab === "confirm" && confirms.slice(0, MAX).map((e) => (
            <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.attributes.title ?? e.attributes.behavior ?? "Record"}</Link><div className="text-xs text-slate-500">{name(e.driverId)} · {e.source === "samsara" ? "Samsara" : "SambaSafety"} · {e.externalRef}</div></td>
              <td><div className="flex gap-2"><Btn action={confirmRecord.bind(null, { eventId: e.id, confirmed: true })} label="It's correct" /><Btn action={confirmRecord.bind(null, { eventId: e.id, confirmed: false })} label="Not correct" ghost /></div></td></tr>
          ))}
          {tab === "dispute" && disputes.slice(0, MAX).map((e) => (
            <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.externalRef}</Link><div className="text-xs text-slate-500">{name(e.driverId)} · {e.code} · DataQs</div></td>
              <td><div className="flex gap-2"><Btn action={setDisputeStatus.bind(null, { eventId: e.id, status: "won" })} label="Driver won" /><Btn action={setDisputeStatus.bind(null, { eventId: e.id, status: "lost" })} label="Upheld" ghost /></div></td></tr>
          ))}
          {tab === "tasks" && tasks.slice(0, MAX).map((t, i) => (
            <tr key={i}><td className="num">{t.at.slice(0, 10)}</td><td><span className="pill bg-slate-100">{t.kind.replace("_", " ")}</span></td><td>{t.title}</td><td>{t.finding && <Link href={`/findings/${encodeURIComponent(t.finding)}`} className="text-xs font-semibold text-sky-700">Evidence</Link>}</td></tr>
          ))}
        </tbody></table></div>
        {shownOf > MAX && <div className="mt-3 text-xs text-slate-500">Showing the first {MAX} of {shownOf}</div>}
        {!shownOf && <div className="py-6 text-center text-sm text-slate-500">Nothing waiting</div>}
      </Card>
    </div>
  );
}
