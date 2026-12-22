import Link from "next/link";
import type { ReactNode } from "react";
import { decisionImpact, openDecision, shortDate } from "@/domain/explain";
import { can } from "@/domain/access";
import type { FleetEvent } from "@/domain/types";
import { loadPageContext } from "@/data/session";
import { codeLabel } from "@/data/library";
import { confirmDriverMatch, confirmRecord, rejectRecord, setDisputeStatus, setLateCause } from "../actions";
import { CompanySwitch } from "@/components/CompanySwitch";
import { Chip } from "@/components/ui";
import { ProblemRow } from "@/components/Problem";

import { I } from "@/components/icons";

const MAX = 100;
const CAUSES = { driver: "Driver", shipper_receiver: "Shipper or receiver", breakdown: "Breakdown", weather: "Weather", dispatch: "Dispatch" } as const;
export default async function Review({ searchParams }: { searchParams: Promise<{ tab?: string; co?: string }> }) {
  const { tab = "match", co } = await searchParams;
  const { model, state, user } = await loadPageContext();
  const allowed = user.memberships.map((m) => m.company);
  const company = allowed.find((c) => c === co);
  const inCo = (e: FleetEvent) => !company || e.companyId === company;
  const events = model.events.filter(inCo);
  // Nothing here counts until a person decides. Tap a question to see the full record.. MVR hits and phone/seatbelt events are worth nothing until checked.
  const waiting = (t: string) => events.filter((e) => openDecision(e)?.tab === t).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const matches = waiting("match"), faults = waiting("fault"), lates = waiting("late"), confirms = waiting("confirm"), disputes = waiting("dispute");
  const name = (id?: string) => model.drivers.find((d) => d.id === id)?.name ?? "–";
  const tasks = state.tasks ?? [];
  const tabs = [["match", "Which driver", matches.length], ["fault", "Accidents", faults.length], ["late", "Late loads", lates.length], ["confirm", "License and camera", confirms.length], ["dispute", "Disputes", disputes.length], ["tasks", "Tasks", tasks.length]] as const;
  const shownOf = tabs.find(([t]) => t === tab)?.[2] ?? 0;
  const Btn = ({ action, label, ghost, e, allowed = can.decideFault }: { action: () => Promise<void>; label: string; ghost?: boolean; e: FleetEvent; allowed?: typeof can.decideFault }) => !allowed(user, e.companyId) ? null : <form action={action}><button className={`btn ${ghost ? "btn-ghost" : ""} min-h-10`}>{label}</button></form>;
  /** One question: what it is about, what each answer changes, and the answers. */
  const Item = ({ e, title, about, children }: { e: FleetEvent; title: string; about: string; children: ReactNode }) => (
    <li id={e.id} className="scroll-mt-20 space-y-2 border-b border-slate-100 p-4 last:border-0 target:bg-sky-50 sm:px-5">
      <div><Link href={`/proof/${e.id}`} className="font-medium leading-snug hover:underline">{title}</Link><div className="mt-0.5 text-sm text-slate-600">{shortDate(e.occurredAt, model.asOf)} · {e.companyId} · {about}</div><div className="mt-0.5 text-sm text-slate-600">{decisionImpact(e, model.rs, model.asOf)}</div></div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </li>
  );
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Review</h1><CompanySwitch current={company} base="/review" allowed={allowed} params={{ tab }} /></div>
      <div className="flex items-center gap-2 rounded-xl bg-sky-50 px-4 py-2 text-sm text-sky-800"><I name="lock" size={14} className="mr-1 inline" />Nothing here counts until a person decides. Tap a question to see the full record.</div>
      <div className="flex gap-2 overflow-x-auto">{tabs.map(([t, l, n]) => <Chip key={t} href={`/review?tab=${t}${company ? `&co=${company}` : ""}`} active={tab === t}>{l} <span className="num opacity-70">{n}</span></Chip>)}</div>
      {shownOf > 0 && (
        <ul className="card overflow-hidden">
          {tab === "match" && matches.slice(0, MAX).map((e) => <Item key={e.id} e={e} title={`Who was the driver on ${e.externalRef}?`} about={`${codeLabel(e.code)}${e.state ? ` in ${e.state}` : ""}, truck ${model.unitNo(e.unitId)}. ${Math.round((e.matchConfidence ?? 0) * 100)}% sure.`}>
            {model.drivers.filter((d) => (e.unitId && d.unitId === e.unitId) || d.id === e.driverId).slice(0, 2).map((c) => <Btn key={c.id} e={e} action={confirmDriverMatch.bind(null, { eventId: e.id, driverId: c.id })} label={c.name} />)}<Btn e={e} action={rejectRecord.bind(null, { eventId: e.id })} label="Not ours" ghost /></Item>)}
          {tab === "fault" && faults.slice(0, MAX).map((e) => <Item key={e.id} e={e} title={`Could ${name(e.driverId)} have prevented this accident?`} about={`${e.externalRef}${e.attributes.place ? `, ${e.attributes.place}` : ""}.${e.attributes.injury ? " Someone was hurt." : ""}${e.attributes.towaway ? " A vehicle was towed." : ""}`}><Link href={`/accidents/${e.id}`} className="btn min-h-10">Look at the evidence</Link></Item>)}
          {tab === "late" && lates.slice(0, MAX).map((e) => <Item key={e.id} e={e} title={`Why was load ${e.externalRef} late?`} about={`${name(e.driverId)}.`}>
            {(Object.keys(CAUSES) as (keyof typeof CAUSES)[]).map((c) => <Btn key={c} e={e} action={setLateCause.bind(null, { eventId: e.id, cause: c })} label={CAUSES[c]} ghost={c !== "driver"} allowed={can.assignCause} />)}</Item>)}
          {tab === "confirm" && confirms.slice(0, MAX).map((e) => <Item key={e.id} e={e} title={`Is this right? ${e.attributes.title ?? e.attributes.behavior ?? "Record"}, ${name(e.driverId)}`} about={`${e.source === "samsara" ? "Samsara" : "SambaSafety"} ${e.externalRef}. Look at it there first.`}>
            <Btn e={e} action={confirmRecord.bind(null, { eventId: e.id, confirmed: true })} label="Correct" /><Btn e={e} action={confirmRecord.bind(null, { eventId: e.id, confirmed: false })} label="Not correct" ghost /></Item>)}
          {tab === "dispute" && disputes.slice(0, MAX).map((e) => <Item key={e.id} e={e} title={`What did DataQs answer on ${e.externalRef}?`} about={`${e.attributes.title ?? codeLabel(e.code)}, ${name(e.driverId)}.`}>
            <Btn e={e} action={setDisputeStatus.bind(null, { eventId: e.id, status: "won" })} label="Driver won" /><Btn e={e} action={setDisputeStatus.bind(null, { eventId: e.id, status: "lost" })} label="Upheld" ghost /></Item>)}
          {tab === "tasks" && tasks.slice(0, MAX).map((t, i) => <ProblemRow key={i} href={t.finding ? `/findings/${encodeURIComponent(t.finding)}` : undefined} title={t.title} why={`${t.kind.replaceAll("_", " ")}, added ${shortDate(t.at, model.asOf)}`} />)}
        </ul>
      )}
        {shownOf > MAX && <div className="text-sm text-slate-600">Showing the first {MAX} of {shownOf}</div>}
        {!shownOf && <div className="card p-8 text-center text-[var(--good)]">✓ Nothing waiting</div>}
    </div>
  );
}
