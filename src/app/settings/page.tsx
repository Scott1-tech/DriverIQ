import { PrivateLink } from "./PrivateLink";
import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { loadCodeLibrary, loadCrashTypes, resetDemo, saveSettings, setRole, signOut, updateDatabase, verifyCompany } from "../actions";
import { currentLibrary } from "@/data/library";
import { DEFAULT_TYPE_RULES } from "@/domain/driverTypes";
import { CARRIERS } from "@/domain/companies";
import { Card } from "@/components/ui";
import { WeightsTotal, PatternPreview } from "./Preview";
import { CATEGORY_LABEL, COMPANIES } from "@/domain/types";
import { ROLE_LABEL } from "@/data/state";

import { I } from "@/components/icons";

const PROTECTIONS = ["No proof, no points", "Fault decides points", "Late loads need cause", "Disputes freeze points", "Truck faults → truck", "Mileage-normalised", "30 days / 10 loads", "Score never terminates", "Every point explained", "Versioned rules"];

export default async function Settings() {
  const { model, state, live, user } = await loadPageContext();
  const rs = model.rs;
  const admin = state.role === "admin";
  type Row = { id: string; name: string; dot: string; mc: string; verifiedName?: string | null; allowed?: boolean | null; mcOk?: boolean | null; at?: string | null };
  let companies: Row[] = COMPANIES.map((c) => ({ id: c, name: CARRIERS[c].legalName, dot: CARRIERS[c].dot, mc: CARRIERS[c].mc }));
  if (live) {
    const { listCompanies } = await import("@/db/repo");
    companies = (await listCompanies()).map((r) => ({ id: r.id, name: r.legal_name, dot: r.dot, mc: r.mc, verifiedName: r.verified_name, allowed: r.allowed_to_operate, mcOk: r.mc_matches, at: r.verified_at }));
  }
  let history = state.history;
  if (live && admin) {
    const { serviceDb } = await import("@/db/repo");
    const { data } = await serviceDb().from("audit_log").select("at, row_data").eq("op", "NOTE").order("at", { ascending: false }).limit(30);
    history = (data ?? []).map((x) => ({ at: x.at, by: "", what: x.row_data?.what ?? "", version: rs.version }));
  }
  const verified = companies.filter((c) => c.verifiedName && c.allowed).length;
  const hasKey = !!process.env.FMCSA_WEBKEY;
  const linkMade = live && admin ? await (await import("@/db/privateLink")).privateLinkMade(user.id) : null;
  let pending: string[] | null = null;
  if (live && admin) { try { const b = await import("@/db/bootstrap"); if (b.isBootstrapConfigured()) pending = await b.pendingMigrations(); } catch { pending = null; } }
  return (
    <div className="fade mx-auto max-w-6xl space-y-5">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Settings</h1><span className="pill bg-slate-100">Rules v{rs.version}</span></div>

      {admin && (
        <Card title="Companies · DOT and MC" right={<span className={`pill ${verified === companies.length ? "bg-green-50 text-[var(--good)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{verified} of {companies.length} verified</span>}>
          <div id="companies" className="overflow-x-auto"><table className="t"><thead><tr><th>Code</th><th>Legal name (FMCSA)</th><th>USDOT</th><th>MC</th><th>Status</th><th></th></tr></thead><tbody>
            {companies.map((c) => (
              <tr key={c.id}>
                <td className="font-bold">{c.id}</td>
                <td>{c.verifiedName ?? c.name}</td>
                <td colSpan={2}>
                  <form action={verifyCompany.bind(null, { companyId: c.id })} className="flex items-center gap-2">
                    <input name="dot" defaultValue={c.dot} className="input num w-28" aria-label="USDOT" />
                    <input name="mc" defaultValue={c.mc} className="input num w-28" aria-label="MC" />
                    <button className="btn btn-ghost px-3 py-1.5" disabled={!hasKey} title={hasKey ? "" : "Add FMCSA_WEBKEY"}>Verify</button>
                  </form>
                </td>
                <td>{c.at ? (c.allowed ? <span className="pill bg-green-50 text-[var(--good)]">Verified · authorized</span> : <span className="pill bg-red-50 text-[var(--act)]">Not authorized</span>) : <span className="pill bg-slate-100 text-slate-500">Not checked</span>}{c.mcOk === false && <span className="pill ml-1 bg-red-50 text-[var(--act)]">MC mismatch</span>}</td>
                <td className="text-xs text-slate-500">{c.at ? c.at.slice(0, 16).replace("T", " ") : ""}</td>
              </tr>
            ))}
          </tbody></table></div>
          {!hasKey && <div className="mt-2 text-xs text-slate-500">Verify turns on with FMCSA_WEBKEY</div>}
        </Card>
      )}

      {live && admin && <div id="private-link" className="scroll-mt-4"><Card title="Private link"><PrivateLink made={linkMade} /></Card></div>}
      {live ? (
      <Card title="Signed in">
        <form id="access" action={signOut} className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-medium">{user.name}</span><span className="text-slate-500">{ROLE_LABEL[state.role]} · {state.companies.join(", ")}</span>
          <button className="btn btn-ghost ml-auto">Sign out</button>
        </form>
      </Card>) : (
      <Card title="Access (demo sign-in)">
        <form id="access" action={setRole} className="flex flex-wrap items-center gap-3 text-sm">
          <select name="role" defaultValue={state.role} className="input w-48">{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {COMPANIES.map((c) => <label key={c} className="flex items-center gap-1"><input type="checkbox" name="companies" value={c} defaultChecked={state.companies.includes(c)} />{c}</label>)}
          <button className="btn">Apply</button>
        </form>
      </Card>)}

      {!admin ? <div className="card p-10 text-center text-slate-500"><I name="lock" size={14} className="mr-1 inline" />Admin only</div> : (
        <form action={saveSettings} className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Category weights"><WeightsTotal initial={rs.weights} /></Card>
            <Card title="Score bands">
              <div className="space-y-3 text-sm">
                <label className="grid grid-cols-[1fr_80px] items-center gap-3"><span><i className="mr-2 inline-block h-3 w-3 rounded-full bg-[var(--good)]" />Good ≥</span><input name="b_good" type="number" defaultValue={rs.bands.good} className="input num" /></label>
                <label className="grid grid-cols-[1fr_80px] items-center gap-3"><span><i className="mr-2 inline-block h-3 w-3 rounded-full bg-[var(--watch)]" />Watch ≥</span><input name="b_watch" type="number" defaultValue={rs.bands.watch} className="input num" /></label>
                <div><i className="mr-2 inline-block h-3 w-3 rounded-full bg-[var(--act)]" />Act below</div>
              </div>
            </Card>
          </div>
          <Card title="Point rules">
            <div className="overflow-x-auto"><table className="t"><thead><tr><th>Event</th><th>Category</th><th>Points</th><th>Expires (mo)</th></tr></thead><tbody>
              {Object.values(rs.rules).map((r) => (
                <tr key={r.id}><td>{r.label}</td><td>{CATEGORY_LABEL[r.category]}</td>
                  <td><input name={`p_${r.id}`} type="number" defaultValue={r.points} className="input num w-24" />{r.id === "csa_violation" && <span className="ml-2 text-xs text-slate-500">× severity × time</span>}</td>
                  <td><input name={`x_${r.id}`} type="number" defaultValue={r.expiresMonths} className="input num w-24" /></td></tr>
              ))}
            </tbody></table></div>
            <label className="mt-4 block text-sm font-medium">Truck-fault codes<input name="truck_codes" defaultValue={rs.truckFaultCodes.join(", ")} className="input mt-1 font-mono text-xs" /></label>
          </Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Alert thresholds"><PatternPreview hot={rs.patterns.stateHotSpot.minEvents} truck={rs.patterns.truckRepeat.minEvents} driver={rs.patterns.driverRepeat.minEvents} />
              <label className="mt-2 grid grid-cols-[1fr_80px] items-center gap-3 text-sm">Re-alert step<input name="pt_step" type="number" defaultValue={rs.patterns.alertStep} className="input num" /></label>
            </Card>
            <Card title="Notifications">
              <ul className="space-y-2 text-sm">
                <li className="flex items-center gap-2"><span className="pill bg-green-50 text-[var(--good)]">IN-APP</span>All alerts · red badge · live refresh</li>
                <li className="flex items-center gap-2"><span className="pill bg-red-50 text-[var(--act)]">24 H</span>ACT NOW untouched → Escalated to manager</li>
                <li className="flex items-center gap-2"><span className="pill bg-slate-100 text-slate-500">OFF</span>Email · SMS · push</li>
              </ul>
            </Card>
          </div>
          <Card title="Pilot · active companies" right={<Link href="/settings/backtest" className="text-xs font-semibold text-sky-700">Threshold backtest →</Link>}>
            <input type="hidden" name="active_present" value="1" />
            <div className="flex flex-wrap gap-3 text-sm">{COMPANIES.map((c) => <label key={c} className="flex items-center gap-1 rounded-xl bg-slate-50 px-3 py-2"><input type="checkbox" name="active" value={c} defaultChecked={!rs.activeCompanies || rs.activeCompanies.includes(c)} />{c}</label>)}</div>
            <div className="mt-2 text-xs text-slate-500">Pilot with PTG only: untick the other four. Only active companies are synced, scored and shown.</div>
          </Card>
          <Card title="Driver type rules">
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              {([["t_many", "Many violations · min", "manyViolations"], ["t_acc", "Accident-prone · preventable", "accidentProne"], ["t_late", "Late-load · on-time below %", "lateBelow"], ["t_out", "Long time out · days", "longOut"]] as const).map(([n, l, k]) => (
                <label key={n} className="grid gap-1">{l}<input name={n} type="number" min={1} defaultValue={(rs.typeRules ?? DEFAULT_TYPE_RULES)[k]} className="input num" /></label>
              ))}
            </div>
          </Card>
          <div className="sticky bottom-4 flex justify-end"><button className="btn shadow-lg">Save → new version, re-score all</button></div>
        </form>
      )}

      {admin && live && (
        <Card title="Database" right={<span className={`pill ${pending?.length ? "bg-amber-50 text-[var(--watch-text)]" : "bg-green-50 text-[var(--good)]"}`}>{pending == null ? "Unknown" : pending.length ? `${pending.length} update${pending.length > 1 ? "s" : ""} waiting` : "Up to date"}</span>}>
          {pending?.length ? <ul className="mb-3 font-mono text-xs text-slate-600">{pending.map((n) => <li key={n}>{n}</li>)}</ul> : null}
          <form action={updateDatabase}><button className="btn" disabled={!pending?.length}>Update database</button></form>
          <div className="mt-2 text-xs text-slate-600">Also runs once a day automatically.</div>
        </Card>
      )}

      {admin && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Code library" right={<span className="pill bg-slate-100">v{currentLibrary().version} · {currentLibrary().codes.length} codes</span>}>
            <form action={loadCodeLibrary} className="flex flex-wrap items-center gap-2 text-sm"><input type="file" name="file" accept=".csv,text/csv" required /><button className="btn" disabled={!live}>Load FMCSA Appendix A</button></form>
            <div className="mt-2 text-xs text-slate-500">New version · everyone re-scored · change logged</div>
          </Card>
          <Card title="Crash type list" right={<span className="pill bg-slate-100">{currentLibrary().crashTypes.length} types</span>}>
            <form action={loadCrashTypes} className="space-y-2"><textarea name="list" required className="input h-24 text-xs" defaultValue={currentLibrary().crashTypes.join("\n")} /><button className="btn" disabled={!live}>Save as new version</button></form>
          </Card>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Driver protection">
          <ul className="grid grid-cols-2 gap-2 text-sm">{PROTECTIONS.map((p) => <li key={p} className="flex items-center gap-2"><span className="pill bg-green-50 text-[var(--good)]">ON</span>{p}</li>)}</ul>
        </Card>
        <Card title="Change history" right={<form action={resetDemo}><button className="text-xs text-slate-500 underline">Reset demo</button></form>}>
          <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm">
            {history.map((h, i) => <li key={i} className="flex gap-3 py-2"><span className="num text-xs text-slate-500">{h.at.slice(0, 16).replace("T", " ")}</span><span className="flex-1">{h.what}</span><span className="text-xs text-slate-500">{h.by} · v{h.version}</span></li>)}
            {!history.length && <li className="py-2 text-slate-500">No changes</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
