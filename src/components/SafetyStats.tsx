import Link from "next/link";
import { Card, MiniBar, Trend } from "./ui";
import { HBars, SplitBar } from "./Charts";
import { libEntry, severity, severityBand, within } from "@/data/stats";
import { isTruckFault } from "@/domain/scoring";
import type { FleetModel } from "@/data/model";
import type { CompanyId } from "@/domain/types";

const $k = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1000)}k`);

/** Inspections, accidents, violations (12 months) and risky driving (30 days). */
export function SafetyStats({ model, company }: { model: FleetModel; company?: CompanyId }) {
  const asOf = model.asOf;
  const ev = model.companyRecords.filter((e) => !company || e.companyId === company);
  const drivers = model.drivers.filter((d) => !company || d.companyId === company);
  const y = (e: { occurredAt: string }) => within(e, asOf, 365);
  const age = (iso: string) => (Date.parse(asOf) - Date.parse(iso)) / 86_400_000;
  const insp = ev.filter((e) => e.type === "inspection" && y(e));
  const dViol = ev.filter((e) => e.type === "violation" && y(e) && e.attributes.dispute !== "won" && !isTruckFault(e, model.rs));
  const acc = ev.filter((e) => e.type === "accident" && y(e));
  const prev = acc.filter((e) => e.attributes.fault === "preventable"), np = acc.filter((e) => e.attributes.fault === "non_preventable"), pend = acc.filter((e) => !e.attributes.fault || e.attributes.fault === "pending");
  const cost = (l: typeof acc) => l.reduce((s, e) => s + (e.attributes.cost ?? 0), 0);
  const cleanPct = insp.length ? Math.round((100 * insp.filter((e) => !e.attributes.violationCount).length) / insp.length) : 0;
  const oosRate = insp.length ? +((100 * new Set(dViol.filter((e) => e.attributes.oos).map((e) => e.externalRef)).size) / insp.length).toFixed(1) : 0;
  const sev = { severe: dViol.filter((e) => severityBand(severity(e)) === "severe"), moderate: dViol.filter((e) => severityBand(severity(e)) === "moderate"), minor: dViol.filter((e) => severityBand(severity(e)) === "minor") };
  const topSevere = Object.entries(sev.severe.reduce<Record<string, number>>((a, e) => { a[e.code!] = (a[e.code!] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const coached = model.notes.filter((n) => drivers.some((d) => d.id === n.driverId) && Date.parse(asOf) - Date.parse(n.at) < 31 * 86_400_000).length;
  const behaviours = ["speeding", "harsh_brake", "following", "phone", "seatbelt"].map((b) => {
    const se = ev.filter((e) => e.type === "safety_event" && e.attributes.behavior === b);
    return { b, now: se.filter((e) => age(e.occurredAt) < 30).length, prev: se.filter((e) => age(e.occurredAt) >= 30 && age(e.occurredAt) < 60).length };
  }).sort((a, b) => b.now - a.now);
  const maxB = Math.max(1, ...behaviours.map((b) => b.now));
  const BL: Record<string, string> = { speeding: "Speeding", harsh_brake: "Harsh braking", following: "Following distance", phone: "Phone use", seatbelt: "No seatbelt" };

  const Num = ({ v, l, sub, href, red }: { v: string | number; l: string; sub?: string; href?: string; red?: boolean }) => {
    const body = <div className="card h-full p-4"><div className={`num text-2xl font-extrabold ${red ? "text-[var(--act)]" : ""}`}>{v}</div><div className="text-xs font-medium text-slate-600">{l}</div>{sub && <div className="text-xs text-slate-500">{sub}</div>}</div>;
    return href ? <Link href={href}>{body}</Link> : body;
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Num v={insp.length} l="Inspections · 12 mo" sub={`${cleanPct}% clean`} href="/inspections" />
        <Num v={`${oosRate}%`} l="Driver OOS rate" sub="per inspection" red={oosRate > 5} />
        <Num v={prev.length} l="Claims · preventable" sub={`${$k(cost(prev))} · our fault`} red={prev.length > 0} href="/review?tab=fault" />
        <Num v={np.length} l="Claims · not preventable" sub={`${np.filter((e) => e.attributes.what === "other_hit_us").length} hit us · ${$k(cost(np))}`} />
        <Num v={coached} l="Coaching done · 31 days" />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title={`Accidents · 12 mo · ${acc.length}`}>
          <SplitBar parts={[{ label: "Preventable", value: prev.length, color: "var(--act)" }, { label: "Not prev.", value: np.length, color: "var(--good)" }, { label: "Pending", value: pend.length, color: "#cbd5e1", href: "/review?tab=fault" }]} />
          <div className="mt-4"><HBars color="var(--good)" rows={[["Other party hit us", "other_hit_us"], ["Hit while parked", "parked"], ["Road / weather", "road_weather"]].map(([l, k]) => ({ label: l, value: np.filter((e) => e.attributes.what === k).length }))} /></div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">{[["Injury", acc.filter((e) => e.attributes.injury).length], ["Towaway", acc.filter((e) => e.attributes.towaway).length], ["Property", acc.filter((e) => !e.attributes.injury && !e.attributes.towaway).length]].map(([l, n]) => <div key={l} className="rounded-xl bg-slate-50 p-2"><div className="num text-lg font-bold">{n}</div>{l}</div>)}</div>
        </Card>
        <Card title={`Violations · 12 mo · ${dViol.length}`}>
          <SplitBar parts={[{ label: "Severe 7–10", value: sev.severe.length, color: "var(--act)" }, { label: "Moderate 4–6", value: sev.moderate.length, color: "var(--watch)" }, { label: "Minor 1–3", value: sev.minor.length, color: "#94a3b8" }]} />
          <div className="mt-3 text-sm">OOS <b className="num text-[var(--act)]">{dViol.filter((e) => e.attributes.oos).length}</b></div>
          <ul className="mt-2 space-y-1.5 text-sm">{topSevere.map(([c, n]) => <li key={c} className="flex items-center gap-2"><Link href={`/codes?code=${encodeURIComponent(c)}`} className="font-mono text-xs text-sky-700">{c}</Link><span className="truncate">{libEntry(c)?.description.split("–")[0]}</span><span className="pill ml-auto bg-red-50 text-[var(--act)]">{libEntry(c)?.severity ?? 7}</span><b className="num">{n}</b></li>)}</ul>
        </Card>
        <Card title="Top risky behaviours · 30d" right={<span className="text-xs text-slate-500">Samsara</span>}>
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
    </>
  );
}
