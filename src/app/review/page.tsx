import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { codeInfo } from "@/data/seed";
import { confirmDriverMatch, rejectRecord, setDisputeStatus, setLateCause } from "../actions";
import { Card, Chip } from "@/components/ui";

import { I } from "@/components/icons";

export default async function Review({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "match" } = await searchParams;
  const { model, state } = await loadPageContext();
  const ro = state.role === "viewer";
  const canDecide = state.role === "admin" || state.role === "safety_manager"; // match, fault, disputes
  const canCause = canDecide || state.role === "dispatcher"; // late-load causes
  const matches = model.events.filter((e) => e.status === "needs_review" || e.status === "unmatched");
  const faults = model.verified.filter((e) => e.type === "accident" && e.attributes.fault === "pending");
  const lates = model.verified.filter((e) => e.type === "load" && e.attributes.late && !e.attributes.lateCause);
  const disputes = model.verified.filter((e) => e.type === "violation" && e.attributes.dispute === "open");
  const name = (id?: string) => model.drivers.find((d) => d.id === id)?.name ?? "–";
  const tasks = state.tasks ?? [];
  const tabs = [["match", "Unsure matches", matches.length], ["fault", "Accident fault", faults.length], ["late", "Late-load cause", lates.length], ["dispute", "Open disputes", disputes.length], ["tasks", "Tasks", tasks.length]] as const;
  const Btn = ({ action, label, ghost, allowed = canDecide }: { action: () => Promise<void>; label: string; ghost?: boolean; allowed?: boolean }) => ro || !allowed ? null : <form action={action}><button className={`btn ${ghost ? "btn-ghost" : ""} px-3 py-1.5`}>{label}</button></form>;
  return (
    <div className="fade mx-auto max-w-6xl space-y-5">
      <h1 className="text-2xl font-bold">Review queue</h1>
      <div className="flex items-center gap-2 rounded-xl bg-sky-50 px-4 py-2 text-sm text-sky-800"><I name="lock" size={14} className="mr-1 inline" />Nothing here counts until a person decides</div>
      <div className="flex gap-2 overflow-x-auto">{tabs.map(([t, l, n]) => <Chip key={t} href={`/review?tab=${t}`} active={tab === t}>{l} <span className="num opacity-70">{n}</span></Chip>)}</div>
      <Card>
        <div className="overflow-x-auto"><table className="t"><tbody>
          {tab === "match" && matches.map((e) => {
            const candidates = model.drivers.filter((d) => d.unitId === e.unitId || d.id === e.driverId).slice(0, 2);
            return (
              <tr key={e.id}>
                <td className="num">{e.occurredAt.slice(0, 10)}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.externalRef}</Link><div className="text-xs text-slate-500">{codeInfo(e.code)?.label} · {e.state} · truck {e.unitId?.slice(1)}</div></td>
                <td><span className={`pill ${(e.matchConfidence ?? 0) >= 0.7 ? "bg-amber-50 text-[var(--watch-text)]" : "bg-slate-100 text-slate-500"}`}>{(e.matchConfidence ?? 0).toFixed(2)}</span></td>
                <td><div className="flex flex-wrap gap-2">{candidates.map((c) => <Btn key={c.id} action={confirmDriverMatch.bind(null, { eventId: e.id, driverId: c.id })} label={`Confirm ${c.name}`} />)}<Btn action={rejectRecord.bind(null, { eventId: e.id })} label="Not ours" ghost /></div></td>
              </tr>
            );
          })}
          {tab === "fault" && faults.map((e) => (
            <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.externalRef}</Link><div className="text-xs text-slate-500">{name(e.driverId)} · {e.attributes.injury ? "injury " : ""}{e.attributes.towaway ? "towaway" : ""}</div></td>
              <td><Link href={`/accidents/${e.id}`} className="btn px-3 py-1.5">Review →</Link></td></tr>
          ))}
          {tab === "late" && lates.map((e) => (
            <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td><b>{e.externalRef}</b><div className="text-xs text-slate-500">{name(e.driverId)}</div></td>
              <td><div className="flex flex-wrap gap-2">{(["driver", "shipper_receiver", "breakdown", "weather", "dispatch"] as const).map((c) => <Btn key={c} action={setLateCause.bind(null, { eventId: e.id, cause: c })} label={c.replace("_", "/")} ghost={c !== "driver"} allowed={canCause} />)}</div></td></tr>
          ))}
          {tab === "dispute" && disputes.map((e) => (
            <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.externalRef}</Link><div className="text-xs text-slate-500">{name(e.driverId)} · {e.code} · DataQs</div></td>
              <td><div className="flex gap-2"><Btn action={setDisputeStatus.bind(null, { eventId: e.id, status: "won" })} label="Driver won" /><Btn action={setDisputeStatus.bind(null, { eventId: e.id, status: "lost" })} label="Upheld" ghost /></div></td></tr>
          ))}
          {tab === "tasks" && tasks.map((t, i) => (
            <tr key={i}><td className="num">{t.at.slice(0, 10)}</td><td><span className="pill bg-slate-100">{t.kind.replace("_", " ")}</span></td><td>{t.title}</td><td>{t.finding && <Link href={`/findings/${encodeURIComponent(t.finding)}`} className="text-xs font-semibold text-sky-700">Evidence</Link>}</td></tr>
          ))}
        </tbody></table></div>
      </Card>
    </div>
  );
}
