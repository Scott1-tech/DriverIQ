import Link from "next/link";
import { notFound } from "next/navigation";
import { loadPageContext } from "@/data/session";
import { evaluateEvent, isTruckFault } from "@/domain/scoring";
import { countdown, csaPoints, steps, basePoints } from "@/domain/csa";
import { libEntry, severity } from "@/data/stats";
import { Card, Tile } from "@/components/ui";

import { IT } from "@/components/icons";

export default async function Inspection({ params }: { params: Promise<{ ref: string }> }) {
  const ref = decodeURIComponent((await params).ref);
  const { model } = await loadPageContext();
  const evs = model.events.filter((e) => e.externalRef === ref && (e.type === "inspection" || e.type === "violation"));
  if (!evs.length) notFound();
  const insp = evs.find((e) => e.type === "inspection") ?? evs[0];
  const viol = evs.filter((e) => e.type === "violation");
  const d = insp.status === "verified" ? model.driver(insp.driverId) : undefined; // a guess is not shown as the driver
  const pts = (e: (typeof viol)[number]) => ({ severity: severity(e), oos: !!e.attributes.oos, occurredAt: e.occurredAt });
  const ours = (e: (typeof viol)[number]) => evaluateEvent(e, model.rs, { asOf: model.asOf }).filter((l) => l.counted && l.target === "driver").reduce((s, l) => s + l.points, 0);
  const chart = countdown(viol.filter((e) => e.attributes.dispute !== "won").map(pts), model.asOf, 24);
  const max = Math.max(1, ...chart.map((c) => c.points));
  const driverAll = model.verified.filter((e) => e.type === "violation" && e.driverId && e.driverId === insp.driverId);
  return (
    <div className="fade mx-auto max-w-6xl space-y-5">
      {d && <Link href={`/drivers/${d.id}`} className="text-sm text-slate-500">← {d.name}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Inspection <span className="font-mono">{ref}</span></h1>
          <div className="text-sm text-slate-500">Level {insp.attributes.level ?? "–"} · {insp.occurredAt.slice(0, 16).replace("T", " ")} · {insp.state ?? "–"}{insp.attributes.county ? ` · ${insp.attributes.county} Co.` : ""}</div></div>
        <div className="text-sm">{d ? <Link href={`/drivers/${d.id}`} className="font-semibold text-sky-700"><IT name="driver">{d.name}</IT></Link> : "Driver unmatched"} · {insp.unitId ? <Link href={`/trucks/${insp.unitId}`} className="text-sky-700"><IT name="truck">{model.unitNo(insp.unitId)}</IT></Link> : "–"} <span className="pill ml-2 bg-slate-100">match {(insp.matchConfidence ?? 0).toFixed(2)}</span></div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon="violation" label="Violations" value={viol.length} />
        <Tile icon="oos" label="Driver OOS" value={viol.filter((e) => e.attributes.oos).length} />
        <Tile icon="codes" label="CSA points now" value={viol.reduce((s, e) => s + csaPoints(pts(e), model.asOf), 0)} />
        <Tile icon="driver" label="Counted on driver" value={viol.reduce((s, e) => s + ours(e), 0)} />
      </div>
      <Card title="Violations">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Code</th><th>Violation</th><th>Counts on</th><th>Sev.</th><th>OOS</th><th className="text-right">CSA pts</th><th className="text-right">Our pts</th><th>Citation</th><th>Drops off</th></tr></thead><tbody>
          {viol.map((e) => (
            <tr key={e.id}>
              <td><Link href={`/codes?code=${encodeURIComponent(e.code ?? "")}`} className="font-mono text-sky-700">{e.code}</Link></td>
              <td>{libEntry(e.code)?.description ?? e.attributes.title}</td>
              <td>{isTruckFault(e, model.rs) ? <IT name="truck">Truck</IT> : <IT name="driver">Driver</IT>}</td>
              <td className="num">{severity(e)}</td><td>{e.attributes.oos ? "Yes" : "–"}</td>
              <td className="num text-right">{csaPoints(pts(e), model.asOf)} <span className="text-xs text-slate-500">({basePoints(severity(e), !!e.attributes.oos)}×)</span></td>
              <td className="num text-right font-bold text-[var(--act)]">{ours(e) || <span className="text-slate-500">0</span>}</td>
              <td className="text-xs">{e.attributes.dispute ? `DataQs ${e.attributes.dispute}` : "–"}</td>
              <td className="num text-xs">{steps(e.occurredAt).dropOff.slice(0, 10)}</td>
            </tr>
          ))}
        </tbody></table></div>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="CSA points · next 24 months" right={<span className="text-xs text-slate-500">3 → 2 → 1 → 0</span>}>
          <div className="flex h-28 items-end gap-0.5">{chart.map((c) => <div key={c.at} title={`${c.at.slice(0, 7)}: ${c.points}`} className="grow-y flex-1 rounded-t bg-[var(--csa)]" style={{ height: `${(c.points / max) * 100}%`, opacity: c.points ? 1 : 0.15 }} />)}</div>
          <div className="mt-1 flex justify-between text-xs text-slate-500"><span>Now</span><span>+6</span><span>+12</span><span>+18</span><span>+24 mo</span></div>
        </Card>
        <Card title="Citation rules">
          <ul className="space-y-1 text-sm"><li>Dismissed → <b>0</b> in DriverIQ</li><li>Reduced → lower code</li><li>Pending → counts · flagged</li><li>Guilty / warning → counts</li></ul>
          {d && <div className="mt-3 text-sm text-slate-600">{d.name}: <b className="num">{driverAll.length}</b> violations · <b className="num">{driverAll.filter((e) => e.attributes.dispute).length}</b> disputed</div>}
        </Card>
      </div>
    </div>
  );
}
