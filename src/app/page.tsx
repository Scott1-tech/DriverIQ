import Link from "next/link";
import { loadPageContext } from "@/data/session";
import type { Alert } from "@/data/model";
import { can } from "@/domain/access";
import { openDecision } from "@/domain/explain";
import { isOverdue } from "@/domain/notify";
import { SMALL_KINDS, type SmallKind } from "@/domain/smallThings";
import type { CompanyId } from "@/domain/types";
import { CompanySwitch } from "@/components/CompanySwitch";
import { I, type IconName } from "@/components/icons";
import { ProblemList, ProblemRow } from "@/components/Problem";
import { Card, Chip, Ring, Spark } from "@/components/ui";
import { markAlertDone } from "./actions";

const GROUP_AT = 3; // this many of the same kind fold into one row
const SHOWN = 5, MAX = 100;
const TIERS = [["low", "var(--good)"], ["medium", "var(--watch)"], ["high", "var(--act)"]] as const;
const KIND: Record<string, string> = { license: "Licenses and documents", driver: "Drivers", truck: "Trucks", state: "States and companies" };

/** What needs doing today? Every problem says what happened, why, and the next step. */
export default async function Today({ searchParams }: { searchParams: Promise<{ co?: string; t?: string; k?: string; g?: string; s?: string }> }) {
  const sp = await searchParams;
  const { model, user } = await loadPageContext();
  const allowed = user.memberships.map((m) => m.company);
  const company = allowed.find((c) => c === sp.co);
  const inCo = <T extends { companyId: CompanyId }>(xs: T[]) => (company ? xs.filter((x) => x.companyId === company) : xs);
  const link = (path: string, params: Record<string, string | undefined> = {}) => { const q = new URLSearchParams(Object.entries({ ...params, co: company }).filter(([, v]) => v) as [string, string][]).toString(); return q ? `${path}?${q}` : path; };

  const drivers = inCo(model.drivers), alerts = inCo(model.alerts), small = inCo(model.small);
  const urgent = alerts.filter((a) => a.urgency === "act_now"), week = alerts.filter((a) => a.urgency === "this_week");
  const kind = sp.k && KIND[sp.k] ? sp.k : undefined, tab = kind ? "kind" : sp.t === "week" || sp.t === "small" ? sp.t : "now";

  const done = (id: string, co: CompanyId, label: string) => can.assignCause(user, co) && (
    <form action={markAlertDone.bind(null, { alertId: id })}><button className="btn btn-ghost min-h-10 px-3" aria-label={`Mark ${label.toLowerCase()}`}><I name="done" size={16} /><span className="hidden sm:inline">{label}</span></button></form>);
  const row = (a: Alert) => (
    <ProblemRow key={a.id} href={a.href} title={<>{a.headline}{isOverdue({ urgency: a.urgency, createdAt: a.at }, model.asOf) && <span className="pill ml-2 bg-red-50 text-[var(--act)]">Overdue</span>}</>}
      why={<>{a.why} <span className="text-slate-500">{a.companyId}</span></>} next={a.action} extra={done(a.id, a.companyId, "Done")} />);
  const clear = (text: string) => <div className="card p-8 text-center text-[var(--good)]">✓ {text}</div>;

  const groups = new Map<string, Alert[]>();
  for (const a of week) (groups.get(a.title) ?? groups.set(a.title, []).get(a.title)!).push(a);
  const opened = sp.g ? groups.get(sp.g) : undefined;
  const list = tab === "kind" ? alerts.filter((a) => a.kind === kind) : tab === "now" ? urgent : (opened ?? week.filter((a) => groups.get(a.title)!.length < GROUP_AT));
  const folded = tab === "week" && !opened ? [...groups].filter(([, l]) => l.length >= GROUP_AT).sort((a, b) => b[1].length - a[1].length) : [];

  const scored = drivers.filter((d) => d.score != null);
  const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const weekly = Array.from({ length: 12 }, (_, i) => mean(drivers.map((d) => d.weekly[i]).filter((x): x is number => x != null)));
  const tiles: { n: number; label: string; href: string; icon: IconName }[] = [
    { n: inCo(model.events).filter((e) => openDecision(e)).length, label: "Decisions waiting", href: link("/review"), icon: "review" },
    { n: scored.filter((d) => d.band === "act").length, label: `Drivers under ${model.rs.bands.watch}`, href: link("/drivers", { band: "act" }), icon: "drivers" },
    { n: alerts.filter((a) => a.kind === "license").length, label: "Licenses and documents", href: link("/", { k: "license" }), icon: "license" },
  ];

  return (
    <div className="fade mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Today</h1><CompanySwitch current={company} allowed={allowed} params={{ t: sp.t, k: kind }} /></div>

      {!drivers.length && (
        <div className="card space-y-3 p-8 text-center"><div className="font-semibold">No drivers yet{company ? ` in ${company}` : ""}</div><div className="text-sm text-slate-600">Scores and alerts start once your drivers are in.</div>
          {allowed.some((c) => (!company || c === company) && can.logCoaching(user, c)) && <Link href="/add-driver/upload" className="btn">Upload driver list</Link>}</div>
      )}

      <nav aria-label="Urgency" className="flex flex-wrap gap-2">
        {([["now", "Act now", urgent.length], ["week", "This week", week.length], ["small", "Small things", small.length]] as const).map(([t, l, n]) => <Chip key={t} href={link("/", { t: t === "now" ? undefined : t })} active={tab === t}>{l} <span className="num opacity-80">{n}</span></Chip>)}
        {kind && <Chip href={link("/")} active>{KIND[kind]} ✕</Chip>}
        {opened && tab === "week" && <Chip href={link("/", { t: "week" })} active>{sp.g} ✕</Chip>}
      </nav>

      {tab === "small" ? (small.length ? (Object.keys(SMALL_KINDS) as SmallKind[]).map((k) => {
        const xs = small.filter((x) => x.kind === k), all = sp.s === k;
        return xs.length > 0 && (
          <section key={k} className="space-y-2">
            <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{SMALL_KINDS[k]} <span className="num font-normal text-slate-600">{xs.length}</span></h2>{xs.length > SHOWN && <Link scroll={false} href={link("/", { t: "small", s: all ? undefined : k })} className="text-sm font-semibold text-sky-700">{all ? "Show fewer" : `Show all ${xs.length}`}</Link>}</div>
            <ProblemList label={SMALL_KINDS[k]}>{xs.slice(0, all ? MAX : SHOWN).map((x) => <ProblemRow key={x.id} href={x.href} title={x.title} why={<>{x.why} <span className="text-slate-500">{x.companyId}</span></>} next={x.action} extra={x.checkable ? done(x.id, x.companyId, "Checked") : undefined} />)}</ProblemList>
            {all && xs.length > MAX && <div className="text-sm text-slate-600">Showing the newest {MAX} of {xs.length}</div>}
          </section>);
      }) : clear("No small things to check")) : (<>
        {folded.length > 0 && <ProblemList label="Grouped alerts">{folded.map(([t, l]) => <ProblemRow key={t} href={link("/", { t: "week", g: t })} title={t} why={`${l.slice(0, 2).map((a) => a.headline).join(" · ")} and ${l.length - 2} more`} next="See all" right={<b className="num text-xl">{l.length}</b>} />)}</ProblemList>}
        {list.length > 0 && <ProblemList label="Alerts">{list.slice(0, MAX).map(row)}</ProblemList>}
        {list.length > MAX && <div className="text-sm text-slate-600">Showing the first {MAX} of {list.length}</div>}
        {!list.length && !folded.length && drivers.length > 0 && clear(tab === "now" ? "Nothing urgent" : tab === "week" ? "Nothing else this week" : "Nothing here")}
      </>)}

      {tab === "now" && drivers.length > 0 && (<>
        <section aria-label="Also waiting" className="grid gap-3 sm:grid-cols-3">
          {tiles.map((t) => (
            <Link key={t.label} href={t.href} className="card flex min-w-0 items-center gap-3 p-4 hover:ring-2 hover:ring-slate-200">
              <I name={t.n ? t.icon : "done"} size={20} className={t.n ? "text-slate-500" : "text-[var(--good)]"} /><b className="num text-2xl leading-none">{t.n}</b><span className="text-sm leading-tight">{t.label}</span>
            </Link>
          ))}
        </section>
        <div className="grid gap-5 md:grid-cols-2">
          <Card title={company ? `${company} score` : "Fleet score"}>
            <div className="flex items-center gap-4"><Ring score={mean(scored.map((d) => d.score!))} size={96} /><div className="min-w-0 flex-1"><Spark values={weekly} /><div className="text-xs text-slate-600">12 weeks</div></div></div>
          </Card>
          <Card title="Driver risk">
            <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">{TIERS.map(([t, c]) => <div key={t} className="grow-x" style={{ width: `${(scored.filter((d) => d.tier === t).length / Math.max(1, scored.length)) * 100}%`, background: c }} />)}</div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">{TIERS.map(([t, c]) => (
              <Link key={t} href={link("/drivers", { risk: t })} className="rounded-xl p-2 hover:bg-slate-50"><div className="num text-2xl font-bold" style={{ color: c }}>{scored.filter((d) => d.tier === t).length}</div><div className="text-xs capitalize text-slate-600">{t}</div></Link>
            ))}</div>
          </Card>
        </div>
      </>)}
    </div>
  );
}
