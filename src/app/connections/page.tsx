import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { Card } from "@/components/ui";
import { uploadCsaCsv } from "../actions";
import { CONNECTORS } from "@/connectors";
import { CARRIERS } from "@/domain/companies";
import type { ConnectorHealth } from "@/connectors/types";
import { FRESHNESS_MIN, isStale } from "@/domain/backtest";

import { I } from "@/components/icons";

export const dynamic = "force-dynamic";
const SOURCES = [
  { id: "fmcsa", name: "FMCSA", what: "BASICs · inspections", target: "24 h" },
  { id: "datatruck", name: "DataTruck", what: "Loads · claims · home time", target: "15 min" },
  { id: "sambasafety", name: "SambaSafety", what: "MVR · license", target: "2 h" },
  { id: "samsara", name: "Samsara", what: "Safety events · webhook", target: "10 min" },
  { id: "documents", name: "Documents", what: "Uploads", target: "–" },
] as const;

export default async function Connections() {
  const { model, user } = await loadPageContext();
  const health = await Promise.all(SOURCES.map(async (s) => {
    const c = CONNECTORS[s.id as keyof typeof CONNECTORS];
    const h: ConnectorHealth = c ? await c.health() : { ok: s.id === "documents", configured: s.id === "documents", detail: s.id === "documents" ? "Built in" : "Not built yet", checkedAt: new Date().toISOString() };
    return { ...s, ...h };
  }));
  const { live } = await loadPageContext();
  let sync: Awaited<ReturnType<typeof import("@/db/repo").syncHealth>> | null = null;
  if (live) { const repo = await import("@/db/repo"); if (repo.isDbConfigured()) sync = await repo.syncHealth().catch(() => null); }
  const now = new Date().toISOString();
  const last = (src: string) => sync?.conns.filter((c) => c.source === src).map((c) => c.last_success_at).filter(Boolean).sort().reverse()[0] as string | undefined;
  const streak = (src: string) => { const rs = (sync?.runs ?? []).filter((r) => r.source === src).slice(0, 5); return rs.length >= 5 && rs.every((r) => r.error); };
  const stale = sync ? health.filter((h) => FRESHNESS_MIN[h.id] && h.configured && isStale(h.id, last(h.id), now, 2)) : [];
  const bad = health.filter((h) => !h.ok);
  const unmatched = model.events.filter((e) => e.status === "unmatched" || e.status === "needs_review");
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <h1 className="text-2xl font-bold">Connections</h1>
      {stale.length > 0 && <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-[var(--act)]">⏱ <b>Stale:</b> {stale.map((h) => h.name).join(", ")} · past freshness target</div>}
      {sync && <div className="grid grid-cols-3 gap-3"><div className="card p-4"><div className="num text-2xl font-bold">{sync.runs.length}</div><div className="text-xs text-slate-500">Recent sync runs</div></div><div className="card p-4"><div className={`num text-2xl font-bold ${sync.quarantined ? "text-[var(--watch-text)]" : ""}`}>{sync.quarantined}</div><div className="text-xs text-slate-500">Quarantined records</div></div><div className="card p-4"><div className="num text-2xl font-bold">{sync.runs.filter((r) => r.error).length}</div><div className="text-xs text-slate-500">Failed runs</div></div></div>}
      {bad.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900"><I name="violation" size={16} /> <b>{bad.length} need attention</b><span className="ml-auto text-xs">Vercel → Settings → Environment Variables</span></div>}
      <Card>
        <ul className="divide-y divide-slate-100">
          {health.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className={`h-3 w-3 rounded-full ${s.ok ? "bg-[var(--good)]" : "bg-[var(--watch)]"}`} />
              <div className="min-w-0 flex-1"><div className="font-semibold">{s.name}</div><div className="text-xs text-slate-500">{s.what} · target {s.target}</div></div>
              <span className="text-xs text-slate-500">{s.detail}</span>
              {sync && <span className="w-36 text-right text-xs text-slate-500">{last(s.id) ? `Last ${last(s.id)!.slice(5, 16).replace("T", " ")}` : "Never synced"}{streak(s.id) && <b className="block text-[var(--act)]">Paused · 5 failures</b>}</span>}
              <span className={`pill ${s.ok ? "bg-green-50 text-[var(--good)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{s.ok ? "Working" : "Needs attention"}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Carriers">
        <div className="overflow-x-auto"><table className="t"><thead><tr><th></th><th>Legal name</th><th>MC</th><th>DOT</th></tr></thead><tbody>
          {user.memberships.map((m) => m.company).map((c) => <tr key={c}><td className="font-bold">{c}</td><td>{CARRIERS[c].legalName}</td><td className="num">{CARRIERS[c].mc}</td><td className="num">{CARRIERS[c].dot}</td></tr>)}
        </tbody></table></div>
      </Card>
      <Card title="FMCSA Portal · monthly SMS file" right={<span className="text-xs text-slate-500">Real percentiles</span>}>
        <form action={uploadCsaCsv} className="flex flex-wrap items-center gap-2 text-sm">
          <select name="company" className="input max-w-28">{user.memberships.map((m) => <option key={m.company}>{m.company}</option>)}</select>
          <input type="file" name="file" accept=".csv,text/csv" required className="text-sm" />
          <button className="btn">Upload</button>
        </form>
      </Card>
      <Card title={`Not matched to a driver · ${unmatched.length}`} right={<Link href="/review?tab=match" className="text-xs font-semibold text-sky-700">Confirm / Assign →</Link>}>
        <div className="text-xs text-slate-500"><I name="lock" size={14} className="mr-1 inline" />Never counts toward a score</div>
      </Card>
    </div>
  );
}
