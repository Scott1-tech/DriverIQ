"use client";
import { useEffect, useState, useTransition } from "react";
import { previewThresholds } from "../actions";
import { CATEGORIES, CATEGORY_LABEL } from "@/domain/types";

export function WeightsTotal({ initial }: { initial: Record<string, number> }) {
  const [w, setW] = useState(initial);
  const total = Object.values(w).reduce((a, b) => a + Number(b || 0), 0);
  return (
    <div className="space-y-2">
      {CATEGORIES.map((c) => (
        <label key={c} className="grid grid-cols-[110px_1fr_64px] items-center gap-3 text-sm">
          {CATEGORY_LABEL[c]}
          <input type="range" min={0} max={60} value={w[c]} onChange={(e) => setW({ ...w, [c]: Number(e.target.value) })} />
          <input name={`w_${c}`} type="number" className="input num" value={w[c]} onChange={(e) => setW({ ...w, [c]: Number(e.target.value) })} />
        </label>
      ))}
      <div className={`num text-right text-sm font-bold ${total === 100 ? "text-[var(--good)]" : "text-[var(--act)]"}`}>Total {total}{total === 100 ? " ✓" : " ≠ 100"}</div>
    </div>
  );
}

export function PatternPreview({ hot, truck, driver }: { hot: number; truck: number; driver: number }) {
  const [v, setV] = useState({ hot, truck, driver });
  const [n, setN] = useState<number | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { start(async () => setN(await previewThresholds({ stateHotSpot: v.hot, truckRepeat: v.truck, driverRepeat: v.driver }))); }, [v]);
  return (
    <div className="space-y-2">
      {([["hot", "pt_hot_min", "State hot spot · min events"], ["truck", "pt_truck_min", "Truck repeat · min events"], ["driver", "pt_driver_min", "Driver repeat · min events"]] as const).map(([k, name, label]) => (
        <label key={k} className="grid grid-cols-[1fr_80px] items-center gap-3 text-sm">{label}<input name={name} type="number" min={1} className="input num" value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) || 1 })} /></label>
      ))}
      <div className="rounded-xl bg-slate-50 p-3 text-sm">Last 90 days: <b className="num text-lg">{pending || n == null ? "…" : n}</b> findings</div>
    </div>
  );
}
