import Link from "next/link";
import { isOverdue } from "@/domain/notify";
import { can } from "@/domain/access";
import { loadPageContext } from "@/data/session";
import { markAlertDone } from "../actions";
import { CompanySwitch } from "@/components/CompanySwitch";
import { Chip, Squares, BAND_COLOR, bandFor } from "@/components/ui";
import { I, type IconName } from "@/components/icons";
import type { Alert } from "@/data/model";

const ICON: Record<Alert["kind"], IconName> = { driver: "driver", truck: "truck", state: "state", license: "license" };
const ago = (iso: string, asOf: string) => { const d = Math.round((Date.parse(asOf) - Date.parse(iso)) / 86_400_000); return d <= 0 ? "Today" : `${d}d ago`; };
const GROUP_AT = 3; // THIS WEEK alerts with the same title fold into one card from this many

export default async function Alerts({ searchParams }: { searchParams: Promise<{ k?: string; g?: string; co?: string }> }) {
  const { k, g, co } = await searchParams;
  const { model, user } = await loadPageContext();
  const allowed = user.memberships.map((m) => m.company);
  const company = allowed.find((c) => c === co);
  const all = model.alerts.filter((a) => !company || a.companyId === company);
  const act = all.filter((a) => a.urgency === "act_now").length;
  const shown = all.filter((a) => (!k || a.kind === k) && (!g || a.title === g));
  const n = (x?: string) => (x ? all.filter((a) => a.kind === x).length : all.length);
  // Group THIS WEEK alerts by title (unless a group is opened with ?g=)
  const groups = new Map<string, Alert[]>();
  if (!g) for (const a of shown) if (a.urgency === "this_week") (groups.get(a.title) ?? groups.set(a.title, []).get(a.title)!).push(a);
  const folded = new Set([...groups.entries()].filter(([, l]) => l.length >= GROUP_AT).map(([t]) => t));
  const cards = shown.filter((a) => !folded.has(a.title) || a.urgency === "act_now");
  const urgent = cards.filter((a) => a.urgency === "act_now"), rest = cards.filter((a) => a.urgency !== "act_now");
  const qs = (p: Record<string, string | undefined>) => `/alerts?${new URLSearchParams(Object.entries({ k, co: company, ...p }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold">Alerts</h1>
        <div className="text-sm"><b className="num text-[var(--act)]">{act} act now</b> · <b className="num text-[var(--watch-text)]">{all.length - act} this week</b> · <span className="text-slate-500">{model.doneCount} done</span></div>
      </div>
      <CompanySwitch current={company} base="/alerts" allowed={allowed} params={{ k }} />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[undefined, "driver", "truck", "state", "license"].map((x) => (
          <Chip key={x ?? "all"} href={qs({ k: x })} active={k === x && !g}>{x ? x[0].toUpperCase() + x.slice(1) : "All"} <span className="num opacity-80">{n(x)}</span></Chip>
        ))}
        {g && <Chip href={qs({ g: undefined })} active>{g} ✕</Chip>}
      </div>
      {(() => { const Grid = ({ list }: { list: Alert[] }) => list.length ? (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((a) => (
          <article key={a.id} className="card flex min-w-0 flex-col gap-3 p-4">
            <div className="flex min-w-0 flex-wrap items-start gap-2">
              <I name={ICON[a.kind]} size={20} className="mt-0.5 text-slate-500" />
              <div className="min-w-0 flex-1 basis-40"><h3 className="font-semibold leading-snug">{a.title}</h3><div className="text-xs text-slate-600">{ago(a.at, model.asOf)} · {a.source} · {a.companyId}</div></div>
              <div className="flex flex-wrap gap-1">
                {isOverdue({ urgency: a.urgency, createdAt: a.at }, model.asOf) && <span className="pill bg-red-600 text-white">Escalated</span>}
                <span className={`pill ${a.urgency === "act_now" ? "bg-red-50 text-[var(--act)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>{a.urgency === "act_now" ? "ACT NOW" : "THIS WEEK"}</span>
              </div>
            </div>
            <div className="flex min-w-0 items-end justify-between gap-3">
              <div className="min-w-0"><div className="num text-3xl font-extrabold leading-none">{a.big}</div><div className="mt-1 truncate text-xs text-slate-600">{a.unit}</div></div>
              {a.visual.type === "squares" && <div className="max-w-[45%]"><Squares n={a.visual.n} /></div>}
              {a.visual.type === "bars" && (
                <div className="flex h-10 items-end gap-1">{a.visual.values.map((v, i) => { const b = bandFor(v); return <span key={i} title={String(v)} className="grow-y w-2.5 rounded-sm" style={{ height: `${Math.max(8, v)}%`, background: b ? BAND_COLOR[b] : "#cbd5e1" }} />; })}</div>
              )}
            </div>
            <div className="mt-auto grid grid-cols-[1fr_auto] gap-2">
              <Link href={a.href} className="btn min-w-0">{a.action}</Link>
              {can.assignCause(user, a.companyId) && <form action={markAlertDone.bind(null, { alertId: a.id })}><button className="btn btn-ghost h-full" aria-label="Mark done"><I name="done" size={16} /> Done</button></form>}
            </div>
          </article>
        ))}
      </div>) : null;
      return (<>
        <Grid list={urgent} />
      {folded.size > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-3">
          {[...folded].map((t) => { const l = groups.get(t)!; return (
            <Link key={t} href={qs({ g: t })} className="card flex min-w-0 items-center gap-3 p-4 hover:ring-2 hover:ring-slate-200">
              <I name={ICON[l[0].kind]} className="text-slate-500" />
              <div className="min-w-0 flex-1"><div className="truncate font-semibold">{t}</div><div className="text-xs text-slate-600">THIS WEEK · {l[0].source}</div></div>
              <b className="num text-2xl">{l.length}</b><span className="text-xs font-semibold text-sky-700">See all</span>
            </Link>
          ); })}
        </div>
      )}
        <Grid list={rest} />
        {!cards.length && !folded.size && <div className="card p-10 text-center text-slate-500">✓ All clear</div>}
      </>); })()}
    </div>
  );
}
