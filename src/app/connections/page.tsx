import Link from "next/link";
import { load } from "@/data/session";
import { Card } from "@/components/ui";

const SOURCES = [
  { id: "samsara", name: "Samsara", what: "Safety events · IFTA", target: "15 min", env: "SAMSARA_API_TOKEN" },
  { id: "datatruck", name: "DataTruck", what: "Loads · home time", target: "30 min", env: "DATATRUCK_API_KEY" },
  { id: "fmcsa", name: "FMCSA", what: "Inspections · BASICs", target: "24 h", env: "FMCSA_WEBKEY" },
  { id: "sambasafety", name: "SambaSafety", what: "MVR · license", target: "2 h", env: "SAMBASAFETY_CLIENT_ID" },
  { id: "claims_sheet", name: "Claims sheet", what: "Accidents · claims", target: "30 min", env: "GOOGLE_SERVICE_ACCOUNT" },
  { id: "documents", name: "Documents", what: "Uploads", target: "–", env: "" },
];

export default async function Connections() {
  const { model } = await load();
  const status = SOURCES.map((s) => ({ ...s, ok: s.env === "" || !!process.env[s.env] }));
  const bad = status.filter((s) => !s.ok);
  const unmatched = model.events.filter((e) => e.status === "unmatched" || e.status === "needs_review");
  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <h1 className="text-2xl font-bold">Connections</h1>
      {bad.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">⚠ <b>{bad.length} need attention</b> · sample data shown<span className="ml-auto text-xs">Add keys in Vercel → Environment Variables</span></div>}
      <Card>
        <ul className="divide-y divide-slate-100">
          {status.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className={`h-3 w-3 rounded-full ${s.ok ? "bg-[var(--good)]" : "bg-[var(--watch)]"}`} />
              <div className="min-w-0 flex-1"><div className="font-semibold">{s.name}</div><div className="text-xs text-slate-500">{s.what} · target {s.target}</div></div>
              <span className={`pill ${s.ok ? "bg-green-50 text-[var(--good)]" : "bg-amber-50 text-[var(--watch)]"}`}>{s.ok ? "Working" : "Needs attention"}</span>
              <span className="w-24 text-right text-xs text-slate-500">{s.ok ? "Synced" : "Never"}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card title={`Not matched to a driver · ${unmatched.length}`} right={<Link href="/review?tab=match" className="text-xs font-semibold text-sky-700">Confirm / Assign →</Link>}>
        <div className="text-xs text-slate-500">🔒 Never counts toward a score</div>
      </Card>
    </div>
  );
}
