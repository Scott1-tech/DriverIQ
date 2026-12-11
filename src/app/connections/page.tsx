import Link from "next/link";
import { load } from "@/data/session";
import { Card } from "@/components/ui";
import { CONNECTORS } from "@/connectors";
import { CARRIERS } from "@/domain/companies";
import type { ConnectorHealth } from "@/connectors/types";

export const dynamic = "force-dynamic";
const SOURCES = [
  { id: "fmcsa", name: "FMCSA", what: "BASICs · inspections", target: "24 h" },
  { id: "datatruck", name: "DataTruck", what: "Loads · home time", target: "30 min" },
  { id: "sambasafety", name: "SambaSafety", what: "MVR · license", target: "2 h" },
  { id: "samsara", name: "Samsara", what: "Safety events · IFTA", target: "15 min" },
  { id: "claims_sheet", name: "Claims sheet", what: "Accidents · claims", target: "30 min" },
  { id: "documents", name: "Documents", what: "Uploads", target: "–" },
] as const;

export default async function Connections() {
  const { model, user } = await load();
  const health = await Promise.all(SOURCES.map(async (s) => {
    const c = CONNECTORS[s.id as keyof typeof CONNECTORS];
    const h: ConnectorHealth = c ? await c.health() : { ok: s.id === "documents", configured: s.id === "documents", detail: s.id === "documents" ? "Built in" : "Not built yet", checkedAt: new Date().toISOString() };
    return { ...s, ...h };
  }));
  const bad = health.filter((h) => !h.ok);
  const unmatched = model.events.filter((e) => e.status === "unmatched" || e.status === "needs_review");
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <h1 className="text-2xl font-bold">Connections</h1>
      {bad.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">⚠ <b>{bad.length} need attention</b><span className="ml-auto text-xs">Vercel → Settings → Environment Variables</span></div>}
      <Card>
        <ul className="divide-y divide-slate-100">
          {health.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className={`h-3 w-3 rounded-full ${s.ok ? "bg-[var(--good)]" : "bg-[var(--watch)]"}`} />
              <div className="min-w-0 flex-1"><div className="font-semibold">{s.name}</div><div className="text-xs text-slate-500">{s.what} · target {s.target}</div></div>
              <span className="text-xs text-slate-500">{s.detail}</span>
              <span className={`pill ${s.ok ? "bg-green-50 text-[var(--good)]" : "bg-amber-50 text-[var(--watch)]"}`}>{s.ok ? "Working" : "Needs attention"}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Carriers">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th></th><th>Legal name</th><th>MC</th><th>DOT</th></tr></thead><tbody>
          {user.memberships.map((m) => m.company).map((c) => <tr key={c}><td className="font-bold">{c}</td><td>{CARRIERS[c].legalName}</td><td className="num">{CARRIERS[c].mc}</td><td className="num">{CARRIERS[c].dot}</td></tr>)}
        </tbody></table></div>
      </Card>
      <Card title={`Not matched to a driver · ${unmatched.length}`} right={<Link href="/review?tab=match" className="text-xs font-semibold text-sky-700">Confirm / Assign →</Link>}>
        <div className="text-xs text-slate-500">🔒 Never counts toward a score</div>
      </Card>
    </div>
  );
}
