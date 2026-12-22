import Link from "next/link";
import { notFound } from "next/navigation";
import { can } from "@/domain/access";
import { loadPageContext } from "@/data/session";
import { evaluateEvent } from "@/domain/scoring";
import { Card } from "@/components/ui";
import { openDispute } from "../../actions";

export default async function Proof({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { model, user } = await loadPageContext();
  const AS_OF = model.asOf;
  const e = model.events.find((x) => x.id === id);
  if (!e) notFound();
  const lines = evaluateEvent(e, model.rs, { asOf: AS_OF });
  const d = model.drivers.find((x) => x.id === e.driverId);
  return (
    <div className="fade mx-auto max-w-3xl space-y-5">
      {d && <Link href={`/drivers/${d.id}`} className="text-sm text-slate-500">← {d.name}</Link>}
      <h1 className="text-2xl font-bold">{e.attributes.title ?? e.type} <span className="text-base text-slate-500">{e.externalRef}</span></h1>
      <Card title="Source record">
        <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
          {([["Source", e.source], ["Record", e.externalRef], ["Date", e.occurredAt.slice(0, 16).replace("T", " ")], ["Code", e.code ?? "–"], ["State", e.state ?? "–"], ["Truck", model.unitNo(e.unitId)], ["Status", e.status], ["Match", e.matchConfidence?.toFixed(2) ?? "–"]] as const).map(([k, v]) => <><dt className="text-slate-500">{k}</dt><dd className="num font-medium">{v}</dd></>)}
        </dl>
        <pre className="mt-4 overflow-x-auto rounded-xl bg-slate-50 p-3 text-xs">{JSON.stringify({ ...e.attributes, matchHints: undefined }, null, 2)}</pre>
      </Card>
      {e.type === "violation" && !e.attributes.dispute && can.decideFault(user, e.companyId) && (
        <Card title="Open DataQs dispute">
          <form action={openDispute.bind(null, { eventId: e.id })} className="flex flex-wrap gap-2">
            <input name="case" required minLength={3} placeholder="DataQs case #" className="input max-w-xs" />
            <button className="btn">Freeze points</button>
          </form>
        </Card>
      )}
      <Card title="Ledger">
        {lines.map((l) => <div key={l.ruleId} className="flex items-center gap-3 py-1 text-sm"><span className="flex-1">{l.reason}</span><span className="text-xs text-slate-500">{l.ruleId} · v{l.ruleVersion}</span><b className={l.counted ? "text-[var(--act)]" : "text-slate-500"}>{l.counted ? `${l.points} → ${l.target}` : "not counted"}</b></div>)}
      </Card>
    </div>
  );
}
