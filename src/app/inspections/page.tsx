import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { Card } from "@/components/ui";
import { normalizeCode } from "@/domain/codes";

/** Inspection lookup by report number, VIN or plate. */
export default async function InspectionLookup({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const { model } = await loadPageContext();
  const n = normalizeCode(q);
  const units = model.units.filter((u) => n && (normalizeCode(u.vin).includes(n) || normalizeCode(u.plate).includes(n) || u.number === q.trim()));
  const hits = n ? model.events.filter((e) => e.type === "inspection" && (normalizeCode(e.externalRef).includes(n) || units.some((u) => u.id === e.unitId)
    || [e.attributes.matchHints?.vin, e.attributes.matchHints?.plate].some((x) => x && normalizeCode(x).includes(n)))).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 100) : [];
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <h1 className="text-2xl font-bold">Inspection lookup</h1>
      <form className="flex gap-2"><input name="q" defaultValue={q} autoFocus placeholder="Report number, VIN or plate" className="input max-w-md" /><button className="btn">Find</button></form>
      {q && <Card title={`${hits.length} inspections`}>
        <ul className="divide-y divide-slate-100">{hits.map((e) => (
          <li key={e.id}><Link href={`/inspections/${encodeURIComponent(e.externalRef)}`} className="flex items-center gap-3 py-2 text-sm"><b className="font-mono">{e.externalRef}</b><span className="num text-slate-500">{e.occurredAt.slice(0, 10)}</span><span>{e.state}</span><span className="text-slate-500">L{e.attributes.level ?? "?"}</span>
            <span className="ml-auto">{e.attributes.violationCount ? <span className="pill bg-amber-50 text-[var(--watch-text)]">{e.attributes.violationCount} viol</span> : <span className="pill bg-teal-50 text-teal-700">clean</span>}</span></Link></li>
        ))}{!hits.length && <li className="py-3 text-sm text-slate-500">No match</li>}</ul>
      </Card>}
    </div>
  );
}
