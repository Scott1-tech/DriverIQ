import Link from "next/link";
import { notFound } from "next/navigation";
import { loadPageContext } from "@/data/session";
import { codeLabel } from "@/data/library";
import { Card, Tile } from "@/components/ui";
import { can } from "@/domain/access";
import { signed } from "@/domain/explain";
import { closeWorkOrder, openWorkOrder } from "../../actions";

import { I } from "@/components/icons";

export default async function Truck({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { model, user } = await loadPageContext();
  const u = model.units.find((x) => x.id === id);
  if (!u) notFound();
  const lines = model.unitLedger.filter((l) => l.unitId === id);
  const findings = model.findings.filter((f) => f.kind === "truck_repeat" && f.keys.unit === id);
  const wos = model.workOrders.filter((w) => w.unitId === id);
  const driver = model.drivers.find((d) => d.unitId === id);
  const canAct = can.logCoaching(user, u.companyId);
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <Link href="/drivers" className="text-sm text-slate-500">← Drivers</Link>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><I name="truck" size={24} /> {u.number}</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon="company" label="Company" value={u.companyId} />
        <Tile icon="vin" label={`VIN · ${u.plate}`} value={<span className="break-all text-sm">{u.vin}</span>} />
        <Tile icon="violation" label="Truck points" value={signed(lines.reduce((a, l) => a + l.points, 0))} />
        <Tile icon="driver" label="Driver" value={<span className="text-sm">{driver?.name ?? "–"}</span>} href={driver ? `/drivers/${driver.id}` : undefined} />
      </div>
      <Card title="Problems on this truck">
        {findings.length ? findings.map((f) => <Link key={f.fingerprint} href={`/findings/${encodeURIComponent(f.fingerprint)}`} className="flex items-center gap-3 rounded-xl bg-red-50 p-3"><span className="min-w-0 flex-1"><span className="block font-medium">{model.explain(f).headline}</span><span className="text-sm text-slate-600">{model.explain(f).why}</span></span><span className="text-sm font-semibold text-sky-700">Open</span></Link>) : <div className="text-sm text-slate-500">None</div>}
      </Card>
      <Card title="Violations that count on the truck, not the driver">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Date</th><th>Code</th><th>State</th><th>Driver</th><th>Proof</th><th className="text-right">Points</th></tr></thead><tbody>
          {lines.map((l) => <tr key={l.eventId}><td className="num">{l.date.slice(0, 10)}</td><td>{codeLabel(l.event.code)} <span className="text-xs text-slate-500">{l.event.code}</span></td><td>{l.event.state}</td><td>{model.drivers.find((d) => d.id === l.event.driverId)?.name}</td><td><Link href={`/proof/${l.eventId}`} className="text-xs font-semibold text-sky-700">{l.proof}</Link></td><td className="num text-right font-bold text-[var(--act)]">{signed(l.points)}</td></tr>)}
        </tbody></table></div>
      </Card>
      <Card title="Shop work orders" right={canAct && <form action={openWorkOrder.bind(null, { unitId: u.id, title: findings[0] ? `${codeLabel(findings[0].keys.code)} (${findings[0].keys.code})`.slice(0, 160) : "Inspection" })}><button className="btn min-h-10">Open work order</button></form>}>
        <ul className="divide-y divide-slate-100">{wos.map((w) => <li key={w.id} className="flex flex-wrap items-center gap-3 py-2 text-sm"><b>{w.id}</b><span className="flex-1">{w.title}</span><span className="num text-slate-500">{w.openedAt}</span><span className={`pill ${w.closedAt ? "bg-green-50 text-[var(--good)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{w.closedAt ? "Closed" : "Open"}</span>{canAct && !w.closedAt && <form action={closeWorkOrder.bind(null, { id: w.id })}><button className="btn btn-ghost min-h-10">Close</button></form>}</li>)}{!wos.length && <li className="py-2 text-sm text-slate-500">None</li>}</ul>
      </Card>
    </div>
  );
}
