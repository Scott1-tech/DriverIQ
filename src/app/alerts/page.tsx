import Link from "next/link";
import { isOverdue } from "@/domain/notify";
import { loadPageContext } from "@/data/session";
import { markAlertDone } from "../actions";
import { Chip, Squares, BAND_COLOR, bandFor } from "@/components/ui";

const ICON = { driver: "👤", truck: "🚚", state: "📍", license: "🪪" } as const;
const ago = (iso: string, AS_OF: string) => { const d = Math.round((Date.parse(AS_OF) - Date.parse(iso)) / 86_400_000); return d <= 0 ? "Today" : `${d}d ago`; };

export default async function Alerts({ searchParams }: { searchParams: Promise<{ k?: string }> }) {
  const { k } = await searchParams;
  const { model, state } = await loadPageContext();
  const all = model.alerts;
  const shown = k ? all.filter((a) => a.kind === k) : all;
  const n = (x?: string) => (x ? all.filter((a) => a.kind === x).length : all.length);
  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Alerts</h1>
        <span className="text-sm text-slate-500">✓ {model.doneCount} done</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[undefined, "driver", "truck", "state", "license"].map((x) => (
          <Chip key={x ?? "all"} href={x ? `/alerts?k=${x}` : "/alerts"} active={k === x}>{x ? x[0].toUpperCase() + x.slice(1) : "All"} <span className="num opacity-70">{n(x)}</span></Chip>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((a) => (
          <article key={a.id} className="card flex flex-col gap-3 p-4">
            <div className="flex items-start gap-2">
              <span className="text-xl" aria-hidden>{ICON[a.kind]}</span>
              <div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{a.title}</h3><div className="text-xs text-slate-500">{ago(a.at, model.asOf)} · {a.source} · {a.companyId}</div></div>
              {isOverdue({ urgency: a.urgency, createdAt: a.at }, model.asOf) && <span className="pill bg-red-600 text-white">Escalated</span>}
              <span className={`pill ${a.urgency === "act_now" ? "bg-red-50 text-[var(--act)]" : "bg-amber-50 text-[var(--watch)]"}`}>{a.urgency === "act_now" ? "ACT NOW" : "THIS WEEK"}</span>
            </div>
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0"><div className="num text-3xl font-extrabold leading-none">{a.big}</div><div className="mt-1 truncate text-xs text-slate-500">{a.unit}</div></div>
              {a.visual.type === "squares" && <div className="max-w-[45%]"><Squares n={a.visual.n} /></div>}
              {a.visual.type === "bars" && (
                <div className="flex h-10 items-end gap-1">{a.visual.values.map((v, i) => { const b = bandFor(v); return <span key={i} className="grow-y w-2.5 rounded-sm" style={{ height: `${Math.max(8, v)}%`, background: b ? BAND_COLOR[b] : "#cbd5e1" }} />; })}</div>
              )}
            </div>
            <div className="mt-auto flex gap-2">
              <Link href={a.href} className="btn flex-1">{a.action}</Link>
              {state.role !== "viewer" && <form action={markAlertDone.bind(null, { alertId: a.id })}><button className="btn btn-ghost" aria-label="Mark done">✓ Done</button></form>}
            </div>
          </article>
        ))}
        {!shown.length && <div className="card p-10 text-center text-slate-500">✓ All clear</div>}
      </div>
    </div>
  );
}
