import Link from "next/link";
import { can } from "@/domain/access";
import { shortDate } from "@/domain/explain";
import { evaluateEvent } from "@/domain/scoring";
import { loadPageContext } from "@/data/session";
import { codeLabel } from "@/data/library";
import { Facts, Points, ProblemList, ProblemRow } from "@/components/Problem";
import { closeWorkOrder, createTask, openWorkOrder, setFindingState } from "../../actions";
import type { TaskKind } from "@/domain/tasks";
import type { CompanyId } from "@/domain/types";

const ACTION: Record<string, [TaskKind, string]> = { state_hot_spot: ["warn_drivers", "Warn drivers"], driver_repeat: ["coaching", "Start coaching"], fleet_trend: ["toolbox_talk", "Plan a toolbox talk"], behavior_spike: ["coaching_video", "Coach with video"], score_drop: ["review", "Book review"], csa_line: ["safety_plan", "Start safety plan"] };
const STATE: Record<string, string> = { open: "Open", acknowledged: "Seen", snoozed: "Snoozed", resolved: "Resolved", dismissed: "Dismissed" };

export default async function FindingPage({ params }: { params: Promise<{ fp: string }> }) {
  const fp = decodeURIComponent((await params).fp);
  const { model, state, user } = await loadPageContext();
  const f = model.allFindings.find((x) => x.fingerprint === fp);
  if (!f) return ( // closed work order, new rules, or it simply stopped
    <div className="fade mx-auto max-w-4xl space-y-5"><Link href="/" className="text-sm text-slate-600">← Today</Link>
      <div className="card space-y-3 p-8 text-center"><h1 className="text-xl font-bold text-[var(--good)]">✓ This problem is cleared</h1><p className="text-sm text-slate-600">It no longer meets your alert rules. It comes back if it happens again.</p><Link href="/" className="btn min-h-11">Back to Today</Link></div></div>);
  const ids = new Set(f.eventIds), evs = model.events.filter((e) => ids.has(e.id)).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const driver = model.drivers.find((d) => d.id === f.keys.driver), unit = model.units.find((u) => u.id === f.keys.unit);
  const company = (evs[0]?.companyId ?? f.keys.company ?? driver?.companyId ?? user.memberships[0]?.company) as CompanyId;
  const { headline, facts } = model.explain(f);
  const orders = unit ? model.workOrders.filter((w) => w.unitId === unit.id && !w.closedAt) : [];
  const task = ACTION[f.kind], planned = (state.tasks ?? []).filter((t) => t.finding === fp);
  const doing = [...orders.map((w) => `Work order ${w.id}, ${w.title}, opened ${shortDate(w.openedAt, model.asOf)}. Still open.`), ...planned.map((t) => `${t.title}, added ${shortDate(t.at, model.asOf)}.`)];
  const sheet = [...facts.slice(0, -1), { label: "What is being done", text: doing.length ? doing.join(" ") : "Nothing yet." }, facts[facts.length - 1]];
  const canAct = can.decideFault(user, company);
  const state_ = (st: string, l: string, notUseful = false) => <form action={setFindingState.bind(null, { fingerprint: fp, companyId: company, state: st as "open", notUseful })}><button className="btn btn-ghost min-h-11">{l}</button></form>;
  return (
    <div className="fade mx-auto max-w-4xl space-y-5">
      <Link href="/" className="text-sm text-slate-600">← Today</Link>
      <div><h1 className="text-2xl font-bold">{headline}</h1><div className="mt-1 text-sm text-slate-600">{company} · {STATE[f.state]}{f.notUseful && " · marked not useful"} · your rules, version {f.ruleVersion}</div></div>
      <Facts facts={sheet} />
      <div className="flex flex-wrap gap-2">
        {canAct && unit && (orders.length
          ? orders.map((w) => <form key={w.id} action={closeWorkOrder.bind(null, { id: w.id })}><button className="btn min-h-11">Close {orders.length > 1 ? w.id : "work order"}</button></form>)
          : <form action={openWorkOrder.bind(null, { unitId: unit.id, title: `${codeLabel(f.keys.code)} (${f.keys.code})`.slice(0, 160) })}><button className="btn min-h-11">Open work order</button></form>)}
        {canAct && task && <form action={createTask.bind(null, { companyId: company, kind: task[0], title: `${task[1]} · ${headline}`.slice(0, 160), findingFingerprint: fp })}><button className={`btn min-h-11 ${planned.length ? "btn-ghost" : ""}`}>{planned.length ? `${task[1]} again` : task[1]}</button></form>}
        {driver && <Link href={`/drivers/${driver.id}`} className="btn btn-ghost min-h-11">Open driver</Link>}
        {unit && <Link href={`/trucks/${unit.id}`} className="btn btn-ghost min-h-11">Open truck</Link>}
        {f.kind === "csa_line" && <Link href={`/companies?c=${f.keys.company}&basic=${encodeURIComponent(f.keys.basic)}#csa`} className="btn btn-ghost min-h-11">See CSA details</Link>}
      </div>
      {evs.length > 0 && (
        <section className="space-y-2"><h2 className="font-semibold">Proof</h2>
          <ProblemList label="Proof">{evs.map((e) => { const ls = evaluateEvent(e, model.rs, { asOf: model.asOf }).filter((l) => l.counted), pts = ls.reduce((s, l) => s + l.points, 0); return (
            <ProblemRow key={e.id} href={`/proof/${e.id}`} title={<>{shortDate(e.occurredAt, model.asOf)} · {e.externalRef}</>} why={[e.attributes.title ?? codeLabel(e.code), model.drivers.find((d) => d.id === e.driverId)?.name, e.unitId && `truck ${model.unitNo(e.unitId)}`, e.state].filter(Boolean).join(" · ")} right={<Points n={pts} text={pts && ls.every((l) => l.target === "unit") ? `−${-pts} truck` : undefined} />} />); })}</ProblemList>
        </section>
      )}
      {canAct && (
        <details className="text-sm"><summary className="cursor-pointer py-2 text-slate-600">Not a real problem, or not now?</summary>
          <div className="mt-2 flex flex-wrap gap-2">{f.state !== "open" && state_("open", "Reopen")}{f.state !== "acknowledged" && state_("acknowledged", "Mark as seen")}{state_("snoozed", "Snooze")}{state_("resolved", "Resolved")}{state_("dismissed", "Dismiss")}{state_(f.state, "Not useful", true)}</div>
        </details>
      )}
    </div>
  );
}
