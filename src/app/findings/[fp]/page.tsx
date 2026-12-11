import Link from "next/link";
import { notFound } from "next/navigation";
import { loadPageContext } from "@/data/session";
import { codeInfo } from "@/data/seed";
import { Card } from "@/components/ui";
import { createTask, setFindingState } from "../../actions";
import type { TaskKind } from "@/domain/tasks";
import type { CompanyId } from "@/domain/types";

const ACTION: Record<string, [string, string]> = { state_hot_spot: ["warn_drivers", "Warn drivers"], truck_repeat: ["work_order", "Open work order"], driver_repeat: ["coaching", "Coaching task"], fleet_trend: ["toolbox_talk", "Toolbox talk"], behavior_spike: ["coaching_video", "Coach with video"], score_drop: ["review", "Open review"], csa_line: ["safety_plan", "Safety plan"] };

export default async function FindingPage({ params }: { params: Promise<{ fp: string }> }) {
  const fp = decodeURIComponent((await params).fp);
  const { model, state } = await loadPageContext();
  const f = model.allFindings.find((x) => x.fingerprint === fp);
  if (!f) notFound();
  const evs = model.events.filter((e) => f.eventIds.includes(e.id));
  const company = (evs[0]?.companyId ?? f.keys.company ?? model.drivers.find((d) => d.id === f.keys.driver)?.companyId ?? "PTG") as CompanyId;
  const [kind, label] = ACTION[f.kind] ?? ["task", "Create task"];
  const title = `${label} · ${Object.values(f.keys).map((k) => codeInfo(k)?.label ?? k).join(" · ")}`;
  const canAct = state.role === "admin" || state.role === "safety_manager";
  const btn = (st: string, l: string, notUseful = false) => <form key={l} action={setFindingState.bind(null, { fingerprint: fp, companyId: company, state: st as "open", notUseful })}><button className="btn btn-ghost px-3 py-1.5">{l}</button></form>;
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <Link href="/patterns" className="text-sm text-slate-500">← Patterns</Link>
      <h1 className="text-2xl font-bold capitalize">{f.kind.replaceAll("_", " ")} · {Object.values(f.keys).map((k) => codeInfo(k)?.label ?? model.drivers.find((d) => d.id === k)?.name ?? k).join(" · ")}</h1>
      <div className="flex flex-wrap gap-2"><span className="pill bg-red-50 text-[var(--act)]">{f.count} events</span><span className="pill bg-slate-100">peak {f.peak}</span><span className="pill bg-slate-100">rules v{f.ruleVersion}</span><span className="pill bg-sky-50 text-sky-700">{f.state}</span>{f.notUseful && <span className="pill bg-slate-100">marked not useful</span>}</div>
      {canAct && (
        <div className="flex flex-wrap gap-2">
          <form action={createTask.bind(null, { companyId: company, kind: kind as TaskKind, title, findingFingerprint: fp })}><button className="btn">{label}</button></form>
          {btn("acknowledged", "Acknowledge")}{btn("snoozed", "Snooze")}{btn("resolved", "Resolve")}{btn("dismissed", "Dismiss")}{btn(f.state, "Not useful", true)}
        </div>
      )}
      <Card title="Evidence">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Date</th><th>Code</th><th>State</th><th>Driver</th><th>Truck</th><th>Inspection #</th></tr></thead><tbody>
          {evs.map((e) => <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td>{e.code}</td><td>{e.state}</td><td>{model.drivers.find((d) => d.id === e.driverId)?.name ?? "–"}</td><td>{e.unitId && <Link className="text-sky-700" href={`/trucks/${e.unitId}`}>{e.unitId.slice(1)}</Link>}</td><td><Link href={`/inspections/${encodeURIComponent(e.externalRef)}`} className="font-semibold text-sky-700">{e.externalRef}</Link></td></tr>)}
        </tbody></table></div>
      </Card>
    </div>
  );
}
