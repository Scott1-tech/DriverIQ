import { load } from "@/data/session";
import { resetDemo, saveSettings, setRole, signOut } from "../actions";
import { Card } from "@/components/ui";
import { WeightsTotal, PatternPreview } from "./Preview";
import { CATEGORY_LABEL, COMPANIES } from "@/domain/types";
import { ROLE_LABEL } from "@/data/state";

const PROTECTIONS = ["No proof, no points", "Fault decides points", "Late loads need cause", "Disputes freeze points", "Truck faults → truck", "Mileage-normalised", "30 days / 10 loads", "Score never terminates", "Every point explained", "Versioned rules"];

export default async function Settings() {
  const { model, state, live, user } = await load();
  const rs = model.rs;
  const admin = state.role === "admin";
  return (
    <div className="fade mx-auto max-w-6xl space-y-5">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Settings</h1><span className="pill bg-slate-100">Rules v{rs.version}</span></div>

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

      {!admin ? <div className="card p-10 text-center text-slate-500">🔒 Admin only</div> : (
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
                  <td><input name={`p_${r.id}`} type="number" defaultValue={r.points} className="input num w-24" />{r.id === "csa_violation" && <span className="ml-2 text-xs text-slate-400">× severity × time</span>}</td>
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
          <div className="sticky bottom-4 flex justify-end"><button className="btn shadow-lg">Save → new version, re-score all</button></div>
        </form>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Driver protection">
          <ul className="grid grid-cols-2 gap-2 text-sm">{PROTECTIONS.map((p) => <li key={p} className="flex items-center gap-2"><span className="pill bg-green-50 text-[var(--good)]">ON</span>{p}</li>)}</ul>
        </Card>
        <Card title="Change history" right={<form action={resetDemo}><button className="text-xs text-slate-500 underline">Reset demo</button></form>}>
          <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm">
            {state.history.map((h, i) => <li key={i} className="flex gap-3 py-2"><span className="num text-xs text-slate-500">{h.at.slice(0, 16).replace("T", " ")}</span><span className="flex-1">{h.what}</span><span className="text-xs text-slate-400">{h.by} · v{h.version}</span></li>)}
            {!state.history.length && <li className="py-2 text-slate-400">No changes</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
