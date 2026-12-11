import Link from "next/link";
import { loadPageContext } from "@/data/session";
import { codeInfo } from "@/data/seed";
import { Card, MiniBar, Ring, ScoreBadge, Spark, Avatar, Chip, Trend } from "@/components/ui";
import { CsaPanel } from "@/components/CsaPanel";
import { StateMap } from "@/components/StateMap";
import { CompanySwitch } from "@/components/CompanySwitch";
import { CSA_THRESHOLDS } from "@/data/seed";
import type { CompanyId } from "@/domain/types";
import { liveCsa } from "@/data/live";
import { OverviewMore } from "@/components/OverviewMore";
import { DeliveryStats } from "@/components/HomeAndDelivery";
import { CARRIERS } from "@/domain/companies";

const DAY = 86_400_000;
type SP = Promise<{ co?: string; tab?: string }>;

export default async function Overview({ searchParams }: { searchParams: SP }) {
  const { co, tab } = await searchParams;
  const { model, user } = await loadPageContext();
  const AS_OF = model.asOf;
  const allowed = user.memberships.map((m) => m.company);
  const company = allowed.includes(co as CompanyId) ? (co as CompanyId) : undefined;
  const inCo = <T extends { companyId: CompanyId }>(xs: T[]) => (company ? xs.filter((x) => x.companyId === company) : xs);
  const drivers = inCo(model.drivers);
  const scored = drivers.filter((d) => d.score != null);
  const fleet = (i?: number) => { const xs = scored.map((d) => (i == null ? d.score! : d.monthly[i].score)).filter((x): x is number => x != null); return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null; };
  const fleetScore = fleet();
  const weekly = Array.from({ length: 12 }, (_, i) => fleet(Math.min(11, Math.round(i * (11 / 11)))));
  const tiers = { low: scored.filter((d) => d.tier === "low").length, medium: scored.filter((d) => d.tier === "medium").length, high: scored.filter((d) => d.tier === "high").length };
  const alerts = inCo(model.alerts);
  const ak = (k: string) => alerts.filter((a) => a.kind === k).length;
  const ev = inCo(model.verified);
  const age = (iso: string) => (Date.parse(AS_OF) - Date.parse(iso)) / DAY;

  const behaviours = ["speeding", "harsh_brake", "following", "phone", "seatbelt"].map((b) => {
    const se = ev.filter((e) => e.type === "safety_event" && e.attributes.behavior === b);
    return { b, now: se.filter((e) => age(e.occurredAt) < 30).length, prev: se.filter((e) => age(e.occurredAt) >= 30 && age(e.occurredAt) < 60).length };
  }).sort((a, b) => b.now - a.now);
  const maxB = Math.max(1, ...behaviours.map((b) => b.now));
  const BL: Record<string, string> = { speeding: "Speeding", harsh_brake: "Harsh braking", following: "Following distance", phone: "Phone use", seatbelt: "No seatbelt" };

  const v90 = ev.filter((e) => e.type === "violation" && age(e.occurredAt) < 90 && e.attributes.dispute !== "won");
  const byState: Record<string, number> = {};
  for (const e of v90) if (e.state) byState[e.state] = (byState[e.state] ?? 0) + 1;
  const hot = Object.entries(v90.reduce<Record<string, number>>((m, e) => { const k = `${e.state}|${e.code}`; m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);

  const csaCo = company ?? "PTG";
  const live = await liveCsa([csaCo]);
  const csaRows = live
    ? Object.keys(CSA_THRESHOLDS).map((b) => { const r = live.find((x) => x.basic === b); return { basic: b, percentile: r?.percentile ?? null, threshold: r?.threshold ?? CSA_THRESHOLDS[b] }; })
    : model.csa.filter((c) => c.company === csaCo).map((c) => ({ basic: c.basic, percentile: c.percentile, threshold: CSA_THRESHOLDS[c.basic] }));
  const attention = [...scored].sort((a, b) => a.score! - b.score!).slice(0, 6);
  const top = [...scored].sort((a, b) => b.score! - a.score!).slice(0, 5);
  const list = tab === "top" ? top : attention;
  const q = (extra: string) => `/?${new URLSearchParams({ ...(company ? { co: company } : {}), ...Object.fromEntries(new URLSearchParams(extra)) })}`;

  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Overview</h1>
        <CompanySwitch current={company} allowed={allowed} />
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <Card title="Fleet score">
          <div className="flex items-center gap-4">
            <Ring score={fleetScore} size={112} />
            <div className="min-w-0 flex-1"><Spark values={weekly} /><div className="text-xs text-slate-500">12 weeks</div></div>
          </div>
        </Card>
        <Card title="Driver risk">
          <div className="flex h-5 overflow-hidden rounded-full">
            {(["low", "medium", "high"] as const).map((t) => <div key={t} className="grow-x" style={{ width: `${(tiers[t] / Math.max(1, scored.length)) * 100}%`, background: t === "low" ? "var(--good)" : t === "medium" ? "var(--watch)" : "var(--act)" }} />)}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {(["low", "medium", "high"] as const).map((t) => (
              <Link key={t} href={`/drivers?risk=${t}${company ? `&co=${company}` : ""}`} className="rounded-xl p-2 hover:bg-slate-50">
                <div className="num text-2xl font-bold" style={{ color: t === "low" ? "var(--good)" : t === "medium" ? "var(--watch)" : "var(--act)" }}>{tiers[t]}</div>
                <div className="text-xs capitalize text-slate-500">{t}</div>
              </Link>
            ))}
          </div>
        </Card>
        <Card title="Open alerts" right={<Link href="/alerts" className="text-xs font-semibold text-sky-700">All →</Link>}>
          <div className="grid grid-cols-2 gap-2">
            {[["driver", "👤", "Drivers"], ["truck", "🚚", "Trucks"], ["state", "📍", "States"], ["license", "🪪", "Licenses"]].map(([k, i, l]) => (
              <Link key={k} href={`/alerts?k=${k}`} className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 hover:bg-slate-100">
                <span className="text-lg" aria-hidden>{i}</span><span className={`num text-xl font-bold ${ak(k) ? "text-[var(--act)]" : ""}`}>{ak(k)}</span><span className="text-xs text-slate-500">{l}</span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <OverviewMore model={model} company={company} allowed={allowed} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={`CSA BASICs · ${csaCo}`} right={<span className={`text-xs ${live ? "text-[var(--good)]" : "text-slate-400"}`}>{live ? "● Live" : "Sample"} · DOT {CARRIERS[csaCo].dot}</span>}><CsaPanel rows={csaRows} /></Card>
        <Card title="Top risky behaviours · 30d" right={<span className="text-xs text-slate-400">Samsara</span>}>
          <div className="space-y-3">
            {behaviours.map((b) => (
              <div key={b.b} className="grid grid-cols-[130px_1fr_40px_44px] items-center gap-3 text-sm">
                <span>{BL[b.b]}</span><MiniBar value={b.now} max={maxB} color="var(--navy)" className="h-3" />
                <span className="num text-right font-bold">{b.now}</span><Trend delta={b.now - b.prev} upIsBad />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Violations by state · 90d">
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <StateMap counts={byState} />
            <div>
              <div className="mb-2 text-xs font-semibold uppercase text-slate-500">Hot spots</div>
              <ul className="space-y-2">
                {hot.map(([k, n]) => { const [st, code] = k.split("|"); return (
                  <li key={k} className="flex items-center gap-2 text-sm"><b className="w-7">{st}</b><span className="truncate text-slate-600" title={code}>{codeInfo(code)?.label ?? code}</span><span className="num ml-auto rounded-md bg-red-50 px-2 font-bold text-[var(--act)]">{n}</span></li>
                ); })}
              </ul>
            </div>
          </div>
        </Card>
        <DeliveryStats model={model} company={company} allowed={allowed} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Drivers" right={<div className="flex gap-1"><Chip href={q("tab=attention")} active={tab !== "top"}>Needs attention</Chip><Chip href={q("tab=top")} active={tab === "top"}>Top 5</Chip></div>}>
          <ul className="space-y-2">
            {list.map((d) => (
              <li key={d.id}><Link href={`/drivers/${d.id}`} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-slate-50">
                <Avatar initials={d.initials} size={32} /><div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{d.name}</div><MiniBar value={d.score!} /></div><ScoreBadge score={d.score} />
              </Link></li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
