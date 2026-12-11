import Link from "next/link";
import { I, type IconName } from "./icons";
import type { FleetModel } from "@/data/model";
import type { CompanyId } from "@/domain/types";

/** "What do I do today?" — the first thing on the Overview. One tap per tile. */
export function TodayStrip({ model, company }: { model: FleetModel; company?: CompanyId }) {
  const inCo = <T extends { companyId: CompanyId }>(xs: T[]) => (company ? xs.filter((x) => x.companyId === company) : xs);
  const alerts = inCo(model.alerts);
  const actNow = alerts.filter((a) => a.urgency === "act_now").length;
  const ev = inCo(model.events);
  const waiting = ev.filter((e) => e.status === "needs_review" || e.status === "unmatched").length
    + ev.filter((e) => e.status === "verified" && ((e.type === "accident" && (!e.attributes.fault || e.attributes.fault === "pending")) || (e.type === "load" && e.attributes.late && !e.attributes.lateCause) || (e.type === "violation" && e.attributes.dispute === "open"))).length;
  const reviews = inCo(model.drivers).filter((d) => d.band === "act").length;
  const docs = alerts.filter((a) => a.kind === "license" && /expiring/i.test(a.title)).length;
  const tiles: { n: number; label: string; sub: string; href: string; icon: IconName; red: boolean }[] = [
    { n: actNow, label: "Act now", sub: `${alerts.length - actNow} this week`, href: "/alerts", icon: "alerts", red: actNow > 0 },
    { n: waiting, label: "Decisions waiting", sub: "Review queue", href: "/review", icon: "review", red: waiting > 0 },
    { n: reviews, label: "Driver reviews due", sub: "score under 70", href: `/drivers?band=act${company ? `&co=${company}` : ""}`, icon: "drivers", red: reviews > 0 },
    { n: docs, label: "Documents expiring", sub: "CDL · medical · 30 days", href: "/alerts?k=license", icon: "license", red: docs > 0 },
  ];
  return (
    <section aria-label="Today" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <Link key={t.label} href={t.href} className={`card flex min-w-0 items-center gap-3 p-3 transition sm:p-4 hover:ring-2 ${t.red ? "border-l-4 border-[var(--act)] hover:ring-red-100" : "hover:ring-slate-200"}`}>
          <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:flex ${t.red ? "bg-red-50 text-[var(--act)]" : "bg-green-50 text-[var(--good)]"}`}><I name={t.n ? t.icon : "done"} size={20} /></span>
          <div className="min-w-0"><div className={`num text-2xl font-extrabold leading-tight ${t.red ? "text-[var(--act)]" : "text-[var(--good)]"}`}>{t.n || "✓"}</div><div className="text-sm font-semibold leading-tight">{t.label}</div><div className="text-xs leading-tight text-slate-600">{t.sub}</div></div>
        </Link>
      ))}
    </section>
  );
}

export const SectionTitle = ({ children }: { children: React.ReactNode }) => <h2 className="pt-3 text-lg font-bold text-slate-800">{children}</h2>;
