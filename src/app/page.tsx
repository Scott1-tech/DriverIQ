import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { can } from "@/domain/access";
import { Card, Ring, ScoreBadge, Spark } from "@/components/ui";
import { CompanySwitch } from "@/components/CompanySwitch";
import { TodayStrip } from "@/components/TodayStrip";
import type { CompanyId } from "@/domain/types";

const SHOWN = 5;
const TIERS = [["low", "var(--good)"], ["medium", "var(--watch)"], ["high", "var(--act)"]] as const;

/** Answers one question: what needs doing today? Statistics live in Patterns and Companies. */
export default async function Overview({ searchParams }: { searchParams: Promise<{ co?: string }> }) {
  const { co } = await searchParams;
  const { model, user } = await loadPageContext();
  const allowed = user.memberships.map((m) => m.company);
  const company = allowed.includes(co as CompanyId) ? (co as CompanyId) : undefined;
  const inCo = <T extends { companyId: CompanyId }>(xs: T[]) => (company ? xs.filter((x) => x.companyId === company) : xs);
  const link = (path: string, params: Record<string, string> = {}, key = "co") => { const q = new URLSearchParams({ ...params, ...(company ? { [key]: company } : {}) }).toString(); return q ? `${path}?${q}` : path; };

  const drivers = inCo(model.drivers), scored = drivers.filter((d) => d.score != null);
  const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const weekly = Array.from({ length: 12 }, (_, i) => mean(drivers.map((d) => d.weekly[i]).filter((x): x is number => x != null)));
  const urgent = inCo(model.alerts).filter((a) => a.urgency === "act_now");
  const review = scored.filter((d) => d.band === "act").sort((a, b) => a.score! - b.score!);
  const more = (href: string, n: number) => <Link href={href} className="text-xs font-semibold text-sky-700">{n > SHOWN ? `All ${n}` : "Open"} →</Link>;

  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Overview</h1>
        <CompanySwitch current={company} allowed={allowed} />
      </div>

      {!drivers.length && (
        <div className="card space-y-3 p-8 text-center"><div className="font-semibold">No drivers yet{company ? ` in ${company}` : ""}</div><div className="text-sm text-slate-600">Scores and alerts start once your drivers are in.</div>
          {allowed.some((c) => (!company || c === company) && can.logCoaching(user, c)) && <Link href="/add-driver/upload" className="btn">Upload driver list</Link>}</div>
      )}

      <TodayStrip model={model} company={company} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Act now" right={more(link("/alerts"), urgent.length)}>
          <ul className="divide-y divide-slate-100">{urgent.slice(0, SHOWN).map((a) => { const [unit, who] = a.unit.includes(" · ") ? a.unit.split(" · ") : ["", a.unit.replace(`${a.companyId} `, "")]; return (
            <li key={a.id}><Link href={a.href} className="flex min-h-12 items-center gap-3 py-2 hover:bg-slate-50">
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{a.title}</div><div className="truncate text-xs text-slate-600">{a.companyId} · {who}</div></div>
              <div className="shrink-0 text-right"><b className="num text-lg leading-tight">{a.big}</b>{unit && <div className="text-xs text-slate-600">{unit}</div>}</div><span className="w-24 shrink-0 text-right text-xs font-semibold text-sky-700">{a.action}</span>
            </Link></li>
          ); })}{!urgent.length && <li className="py-3 text-sm text-[var(--good)]">✓ Nothing urgent</li>}</ul>
        </Card>
        <Card title="Driver reviews due" right={more(link("/drivers", { band: "act" }), review.length)}>
          <ul className="divide-y divide-slate-100">{review.slice(0, SHOWN).map((d) => (
            <li key={d.id}><Link href={`/drivers/${d.id}`} className="flex min-h-12 items-center gap-3 py-2 hover:bg-slate-50">
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{d.name}</div><div className="text-xs text-slate-600">{d.companyId} · truck {model.unitNo(d.unitId)}</div></div><ScoreBadge score={d.score} />
            </Link></li>
          ))}{!review.length && <li className="py-3 text-sm text-[var(--good)]">✓ No driver under {model.rs.bands.watch}</li>}</ul>
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <Card title={company ? `${company} score` : "Fleet score"}>
          <div className="flex items-center gap-4">
            <Ring score={mean(scored.map((d) => d.score!))} size={96} />
            <div className="min-w-0 flex-1"><Spark values={weekly} /><div className="text-xs text-slate-600">12 weeks</div></div>
          </div>
        </Card>
        <Card title="Driver risk">
          <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">{TIERS.map(([t, c]) => <div key={t} className="grow-x" style={{ width: `${(scored.filter((d) => d.tier === t).length / Math.max(1, scored.length)) * 100}%`, background: c }} />)}</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">{TIERS.map(([t, c]) => (
            <Link key={t} href={link("/drivers", { risk: t })} className="rounded-xl p-2 hover:bg-slate-50"><div className="num text-2xl font-bold" style={{ color: c }}>{scored.filter((d) => d.tier === t).length}</div><div className="text-xs capitalize text-slate-600">{t}</div></Link>
          ))}</div>
        </Card>
      </div>

      <nav aria-label="Statistics" className="flex flex-wrap gap-2">
        <Link href={link("/patterns", { v: "safety" })} className="btn btn-ghost">Safety statistics</Link>
        <Link href={link("/patterns", { v: "delivery" })} className="btn btn-ghost">Delivery &amp; home time</Link>
        <Link href={link("/companies", {}, "c")} className="btn btn-ghost">Companies &amp; CSA</Link>
      </nav>
    </div>
  );
}
