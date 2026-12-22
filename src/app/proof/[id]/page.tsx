import Link from "next/link";
import { notFound } from "next/navigation";
import { can } from "@/domain/access";
import { decisionImpact, explainEvent, explainLine, openDecision } from "@/domain/explain";
import { loadPageContext } from "@/data/session";
import { codeLabel } from "@/data/library";
import { evaluateEvent } from "@/domain/scoring";
import { Facts, Points, ProblemList, ProblemRow } from "@/components/Problem";
import { Card } from "@/components/ui";
import { openDispute } from "../../actions";

const SOURCE: Record<string, string> = { samsara: "Samsara", datatruck: "DataTruck", fmcsa: "FMCSA", sambasafety: "SambaSafety", claims_sheet: "Claims", documents: "Documents" };

export default async function Proof({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { model, user } = await loadPageContext();
  const e = model.events.find((x) => x.id === id);
  if (!e) notFound();
  const lines = evaluateEvent(e, model.rs, { asOf: model.asOf });
  const d = model.drivers.find((x) => x.id === e.driverId);
  const title = e.attributes.title ?? (e.code ? codeLabel(e.code) : e.type.replace("_", " "));
  const todo = openDecision(e);
  const facts = explainEvent(e, model.rs, model.asOf, { title, driver: d?.name, truck: e.unitId ? model.unitNo(e.unitId) : undefined });
  if (todo) facts.push({ label: "What your answer changes", text: decisionImpact(e, model.rs, model.asOf) });
  const record = [["Source", SOURCE[e.source] ?? e.source], ["Record number", e.externalRef || "none"], ["Date and time", e.occurredAt.slice(0, 16).replace("T", " ")], ["Code", e.code ?? "–"], ["State", e.state ?? "–"], ["Truck", model.unitNo(e.unitId)], ["How sure we are of the driver", e.matchConfidence == null ? "–" : `${Math.round(e.matchConfidence * 100)}%`]];
  return (
    <div className="fade mx-auto max-w-4xl space-y-5">
      {d ? <Link href={`/drivers/${d.id}`} className="text-sm text-slate-600">← {d.name}</Link> : <Link href="/" className="text-sm text-slate-600">← Today</Link>}
      <h1 className="text-2xl font-bold first-letter:uppercase">{d ? `${d.name}: ${title}` : title}</h1>
      <Facts facts={facts} />
      <div className="flex flex-wrap gap-2">
        {todo && <Link href={todo.tab === "fault" ? `/accidents/${e.id}` : `/review?tab=${todo.tab}#${e.id}`} className="btn min-h-11">{todo.label}</Link>}
        {e.type === "accident" && !todo && <Link href={`/accidents/${e.id}`} className="btn btn-ghost min-h-11">See the decision</Link>}
        {(e.type === "violation" || e.type === "inspection") && <Link href={`/inspections/${encodeURIComponent(e.externalRef)}`} className="btn btn-ghost min-h-11">Full inspection</Link>}
        {d && <Link href={`/drivers/${d.id}`} className="btn btn-ghost min-h-11">Open driver</Link>}
      </div>
      {lines.length > 1 && <section className="space-y-2"><h2 className="font-semibold">Points, line by line</h2><ProblemList>{lines.map((l) => <ProblemRow key={l.ruleId} title={model.rs.rules[l.ruleId as keyof typeof model.rs.rules]?.label ?? l.reason} why={explainLine(l, e, model.rs, model.asOf)} right={<Points n={l.points} />} />)}</ProblemList></section>}
      {e.type === "violation" && e.status === "verified" && !e.attributes.dispute && can.decideFault(user, e.companyId) && (
        <Card title="Is this record wrong?">
          <p className="mb-3 text-sm text-slate-600">File it with FMCSA DataQs first, then enter the case number. The points freeze until there is an answer.</p>
          <form action={openDispute.bind(null, { eventId: e.id })} className="flex flex-wrap gap-2">
            <input name="case" required minLength={3} placeholder="DataQs case #" aria-label="DataQs case number" className="input max-w-xs" />
            <button className="btn">Freeze points</button>
          </form>
        </Card>
      )}
      <Card title="Proof">
        <dl className="grid grid-cols-[minmax(0,160px)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">{record.map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-600">{k}</dt><dd className="num break-words font-medium">{v}</dd></div>)}</dl>
        <details className="mt-4 text-sm"><summary className="cursor-pointer text-slate-600">Raw data from the source</summary><pre className="mt-2 overflow-x-auto rounded-xl bg-slate-50 p-3 text-xs">{JSON.stringify({ ...e.attributes, matchHints: undefined }, null, 2)}</pre></details>
      </Card>
    </div>
  );
}
