import Link from "next/link";
import { redirect } from "next/navigation";
import { HBars, StackBars } from "@/components/Charts";
import { StateMap } from "@/components/StateMap";
import { Card, Chip } from "@/components/ui";
import { loadPublicView, type PublicView } from "@/data/publicView";
import { libEntry, monthKeys, monthOf, within } from "@/data/stats";
import type { PublicRecord } from "@/domain/publicRecords";
import { isTruckFault } from "@/domain/scoring";
import { COMPANY_NAMES } from "@/domain/types";
import { isAuthConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const count = <T,>(rows: T[], key: (r: T) => string | undefined) => { const m = new Map<string, number>(); for (const r of rows) { const k = key(r); if (k) m.set(k, (m.get(k) ?? 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
const per100 = (violations: number, inspections: number) => (inspections ? Math.round((100 * violations) / inspections) : 0);
const label = (code?: string) => libEntry(code)?.description ?? "Not in the code list yet";

/** Opens without sign-in: company totals from FMCSA's public records. View only; it never loads drivers (see domain/publicRecords). */
export default async function Public({ searchParams }: { searchParams: Promise<{ c?: string; st?: string }> }) {
  if (!isAuthConfigured()) redirect("/");
  const sp = await searchParams;
  let view: PublicView | null = null;
  try { view = await loadPublicView(); } catch (e) { console.error("public view", (e as Error).message); }
  return (
    <div className="fade mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <header className="flex items-center justify-between gap-3">
        <Link href="/public" className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span></Link>
        <a href="/login" className="inline-flex min-h-11 items-center text-sm font-semibold text-sky-700">Sign in to see drivers</a>
      </header>
      {view ? <Numbers view={view} c={sp.c} st={sp.st} /> : <Card><p className="text-sm">The numbers can&apos;t be loaded right now. Try again in a few minutes.</p></Card>}
    </div>
  );
}

function Numbers({ view, c, st }: { view: PublicView; c?: string; st?: string }) {
  const { asOf, records, rules, companies } = view;
  const co = companies.find((x) => x === c);
  const year = records.filter((r) => within(r, asOf, 365)), mine = year.filter((r) => !co || r.companyId === co);
  const insp = mine.filter((r) => r.type === "inspection"), viol = mine.filter((r) => r.type === "violation");
  const state = st && insp.concat(viol).some((r) => r.state === st) ? st : undefined;
  const onTruck = (r: PublicRecord) => isTruckFault({ id: "", companyId: r.companyId, type: r.type, code: r.code, source: "fmcsa", externalRef: "", occurredAt: r.occurredAt, status: "unmatched", attributes: {} }, rules);
  const q = (p: { c?: string; st?: string }) => { const s = new URLSearchParams(Object.entries({ c: co, st: state, ...p }).filter((x): x is [string, string] => !!x[1])).toString(); return s ? `/public?${s}` : "/public"; };
  const months = monthKeys(asOf), byMonth = (rows: PublicRecord[]) => months.map((m) => rows.filter((r) => monthOf(r.occurredAt) === m).length);
  const latest = insp.filter((r) => !state || r.state === state).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 30);
  const found = new Map<string, PublicRecord[]>(); for (const v of viol) { const k = `${v.companyId}|${v.reportNumber}`; found.set(k, [...(found.get(k) ?? []), v]); }
  const tiles: [string, string | number][] = [["Inspections", insp.length], ["Clean inspections", insp.length ? `${Math.round((100 * insp.filter((r) => r.clean).length) / insp.length)}%` : "–"], ["Violations", viol.length], ["Out-of-service violations", viol.filter((r) => r.oos).length]];
  return (
    <>
      <div><h1 className="text-xl font-bold">{co ? COMPANY_NAMES[co] : "All companies"}</h1><p className="text-sm text-slate-600">Last 12 months, from FMCSA&apos;s public records. View only. Driver details are hidden.</p></div>
      <nav aria-label="Company" className="flex gap-2 overflow-x-auto pb-1"><Chip href={q({ c: undefined, st: undefined })} active={!co}>All</Chip>{companies.map((x) => <Chip key={x} href={q({ c: x, st: undefined })} active={x === co}>{x}</Chip>)}</nav>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{tiles.map(([l, v]) => <div key={l} className="card p-4"><div className="num text-3xl font-extrabold">{v}</div><div className="text-sm text-slate-600">{l}</div></div>)}</div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Violations per 100 inspections"><HBars rows={companies.map((x) => ({ label: x, href: q({ c: x, st: undefined }), value: per100(year.filter((r) => r.companyId === x && r.type === "violation").length, year.filter((r) => r.companyId === x && r.type === "inspection").length) }))} /></Card>
        <Card title="Violations by month"><StackBars labels={months.map((m) => m.slice(5))} series={[{ name: "Driver", color: "var(--watch)", values: byMonth(viol.filter((r) => !onTruck(r))) }, { name: "Truck fault", color: "#64748b", values: byMonth(viol.filter(onTruck)) }]} /></Card>
      </div>
      <Card title="Most common violations">
        <ul className="divide-y divide-slate-100 text-sm">{count(viol, (r) => libEntry(r.code)?.code ?? r.code).slice(0, 10).map(([code, n]) => <li key={code} className="flex items-center gap-3 py-2"><span className="w-28 shrink-0 break-all font-mono text-xs">{code}</span><span className="min-w-0 flex-1">{label(code)}</span><b className="num">{n}</b></li>)}{!viol.length && <li className="py-2 text-slate-500">None</li>}</ul>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Violations by state"><StateMap counts={Object.fromEntries(count(viol, (r) => r.state))} selected={state} hrefFor={(s) => q({ st: s === state ? undefined : s })} /></Card>
        <Card title={`Latest inspections${state ? ` · ${state}` : ""}`} right={state && <Link href={q({ st: undefined })} className="text-xs text-sky-700">Clear</Link>}>
          <ul className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto text-sm">{latest.map((r) => { const vs = found.get(`${r.companyId}|${r.reportNumber}`) ?? []; return (
            <li key={`${r.companyId}|${r.reportNumber}`} className="py-2.5">
              <div className="flex flex-wrap items-center gap-2"><b className="num">{r.occurredAt.slice(0, 10)}</b><span>{r.companyId}</span><span>{r.state}</span><span className="font-mono text-xs text-slate-500">{r.reportNumber}</span>
                {vs.some((v) => v.oos) && <span className="pill ml-auto bg-red-50 text-[var(--act)]">Out of service</span>}{!vs.length && <span className="pill ml-auto bg-teal-50 text-teal-700">clean</span>}</div>
              {vs.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{vs.map((v, i) => <li key={i}><span className="font-mono">{v.code}</span> {label(v.code)}</li>)}</ul>}
            </li>); })}{!latest.length && <li className="py-2 text-slate-500">No inspections</li>}</ul>
        </Card>
      </div>
    </>
  );
}
