import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { backtest } from "@/domain/backtest";
import { Card } from "@/components/ui";
import { SEED } from "@/data/seed";

import { I } from "@/components/icons";

const LABEL: Record<string, string> = { state_hot_spot: "State hot spot", truck_repeat: "Truck repeat", driver_repeat: "Driver repeat", fleet_trend: "Fleet code trend", behavior_spike: "Behavior spike", score_drop: "Score drop", csa_line: "CSA alert line" };

export default async function Backtest({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { model, state } = await loadPageContext();
  if (state.role !== "admin") return <div className="card p-10 text-center text-slate-500"><I name="lock" size={14} className="mr-1 inline" />Admin only</div>;
  const rs = model.rs;
  const n = (k: string, d: number) => (sp[k] && Number.isFinite(Number(sp[k])) ? Math.max(1, Number(sp[k])) : d);
  const proposed = structuredClone(rs);
  proposed.patterns.stateHotSpot.minEvents = n("hot", rs.patterns.stateHotSpot.minEvents);
  proposed.patterns.truckRepeat.minEvents = n("truck", rs.patterns.truckRepeat.minEvents);
  proposed.patterns.driverRepeat.minEvents = n("driver", rs.patterns.driverRepeat.minEvents);
  proposed.patterns.fleetTrend.minEvents = n("trend", rs.patterns.fleetTrend.minEvents);
  const co = sp.co;
  const events = model.verified.filter((e) => !co || e.companyId === co);
  const inputs = { events, asOf: model.asOf, workOrdersClosed: Object.fromEntries((model.source === "sample" ? SEED.workOrders : model.workOrders).filter((w) => w.closedAt).map((w) => [w.unitId, w.closedAt!])) };
  const now = backtest(inputs, rs), next = backtest(inputs, proposed);
  const kinds = [...new Set([...now.rows, ...next.rows].map((r) => r.kind))];
  const max = Math.max(1, ...[...now.rows, ...next.rows].flatMap((r) => r.perMonth));
  const changed = JSON.stringify(rs.patterns) !== JSON.stringify(proposed.patterns);
  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <Link href="/settings" className="text-sm text-slate-500">← Settings</Link>
      <div className="flex flex-wrap items-end justify-between gap-3"><h1 className="text-2xl font-bold">Threshold backtest · 12 months</h1><span className="text-sm text-slate-500">{events.length.toLocaleString()} verified events{co ? ` · ${co}` : ""} · rules v{rs.version}</span></div>
      <Card title="Try thresholds">
        <form className="flex flex-wrap items-end gap-3 text-sm">
          {[["hot", "Hot spot · min", rs.patterns.stateHotSpot.minEvents], ["truck", "Truck repeat · min", rs.patterns.truckRepeat.minEvents], ["driver", "Driver repeat · min", rs.patterns.driverRepeat.minEvents], ["trend", "Code trend · min", rs.patterns.fleetTrend.minEvents]].map(([k, l, d]) => (
            <label key={String(k)} className="grid gap-1">{l}<input name={String(k)} type="number" min={1} defaultValue={sp[k as string] ?? d} className="input num w-28" /></label>
          ))}
          <label className="grid gap-1">Company<select name="co" defaultValue={co ?? ""} className="input w-28"><option value="">All</option>{["PTG", "OSY", "CFT", "RMR", "G1"].map((c) => <option key={c}>{c}</option>)}</select></label>
          <button className="btn">Run</button>
        </form>
        <div className="mt-2 text-xs text-slate-500">Nothing is saved here. Save thresholds in Settings when they look right.</div>
      </Card>
      <Card title="Findings opened per month" right={<span className="flex gap-3 text-xs"><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-slate-300" />current</span>{changed && <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[var(--navy)]" />proposed</span>}</span>}>
        <div className="overflow-x-auto"><table className="t"><thead><tr><th>Pattern</th>{now.labels.map((l) => <th key={l} className="text-center">{l.slice(5)}</th>)}<th className="text-right">Total</th><th className="text-right">Avg events</th><th className="text-right">False alarms</th></tr></thead><tbody>
          {kinds.map((k) => { const a = now.rows.find((r) => r.kind === k), b = next.rows.find((r) => r.kind === k); return (
            <tr key={k}><td className="font-medium">{LABEL[k] ?? k}</td>
              {now.labels.map((_, i) => <td key={i} className="p-1"><div className="flex h-10 items-end justify-center gap-0.5"><div className="w-2 rounded-t bg-slate-300" style={{ height: `${((a?.perMonth[i] ?? 0) / max) * 100}%` }} title={`current ${a?.perMonth[i] ?? 0}`} />{changed && <div className="w-2 rounded-t bg-[var(--navy)]" style={{ height: `${((b?.perMonth[i] ?? 0) / max) * 100}%` }} title={`proposed ${b?.perMonth[i] ?? 0}`} />}</div></td>)}
              <td className="num text-right font-bold">{a?.total ?? 0}{changed && <span className="text-[var(--navy)]"> → {b?.total ?? 0}</span>}</td>
              <td className="num text-right">{a?.avgEvents ?? 0}</td>
              <td className="num text-right">{model.falseAlarm[k] != null ? `${Math.round(model.falseAlarm[k] * 100)}%` : "–"}</td></tr>
          ); })}
        </tbody></table></div>
      </Card>
    </div>
  );
}
