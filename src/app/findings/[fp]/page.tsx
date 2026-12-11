import Link from "next/link";
import { notFound } from "next/navigation";
import { load } from "@/data/session";
import { codeInfo } from "@/data/seed";
import { Card } from "@/components/ui";

export default async function FindingPage({ params }: { params: Promise<{ fp: string }> }) {
  const fp = decodeURIComponent((await params).fp);
  const { model } = await load();
  const f = model.findings.find((x) => x.fingerprint === fp);
  if (!f) notFound();
  const evs = model.events.filter((e) => f.eventIds.includes(e.id));
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <Link href="/alerts" className="text-sm text-slate-500">← Alerts</Link>
      <h1 className="text-2xl font-bold">{f.kind.replaceAll("_", " ")} · {Object.values(f.keys).map((k) => codeInfo(k)?.label ?? k).join(" · ")}</h1>
      <div className="flex gap-3"><span className="pill bg-red-50 text-[var(--act)]">{f.count} events</span><span className="pill bg-slate-100">peak {f.peak}</span><span className="pill bg-slate-100">rules v{f.ruleVersion}</span><span className="pill bg-slate-100">{f.state}</span></div>
      <Card title="Evidence">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Date</th><th>Code</th><th>State</th><th>Driver</th><th>Truck</th><th>Inspection #</th></tr></thead><tbody>
          {evs.map((e) => <tr key={e.id}><td className="num">{e.occurredAt.slice(0, 10)}</td><td>{e.code}</td><td>{e.state}</td><td>{model.drivers.find((d) => d.id === e.driverId)?.name ?? "–"}</td><td>{e.unitId && <Link className="text-sky-700" href={`/trucks/${e.unitId}`}>{e.unitId.slice(1)}</Link>}</td><td><Link href={`/proof/${e.id}`} className="font-semibold text-sky-700">{e.externalRef}</Link></td></tr>)}
        </tbody></table></div>
      </Card>
    </div>
  );
}
