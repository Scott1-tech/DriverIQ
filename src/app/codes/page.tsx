import { COMPANIES } from "@/domain/types";
import Link from "next/link";
import { can } from "@/domain/access";
import { loadPageContext } from "@/data/session";
import { findCode, searchCodes } from "@/domain/codes";
import { currentLibrary } from "@/data/library";
import { monthKeys, monthOf, within } from "@/data/stats";
import { createCoachingSheet } from "../actions";
import { Card, Chip, Trend } from "@/components/ui";

import { IT } from "@/components/icons";

const CATS = ["Unsafe Driving", "Hours of Service", "Driver Fitness", "Drugs/Alcohol", "Vehicle Maintenance"] as const;

export default async function Codes({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; code?: string }> }) {
  const { q = "", cat, code } = await searchParams;
  const { model, user } = await loadPageContext();
  const LIB = currentLibrary();
  // Longer FMCSA codes (393.75A3-TAOL) count under the rule they belong to.
  const viol = model.companyRecords.filter((e) => e.type === "violation").map((e) => ({ ...e, code: findCode(LIB, e.code)?.code ?? e.code }));
  const count = (c: string, days: number, offset = 0) => viol.filter((e) => e.code === c && !within(e, model.asOf, offset) && within(e, model.asOf, days + offset)).length;
  const list = searchCodes(LIB.codes, q).filter((c) => !cat || c.basic === cat);
  const sel = findCode(LIB, code);
  const selEv = sel ? viol.filter((e) => e.code === sel.code && within(e, model.asOf, 365)) : [];
  const months = monthKeys(model.asOf);
  const byMonth = months.map((m) => selEv.filter((e) => monthOf(e.occurredAt) === m).length);
  const tally = (key: (e: (typeof selEv)[number]) => string | undefined) => Object.entries(selEv.reduce<Record<string, number>>((a, e) => { const k = key(e); if (k) a[k] = (a[k] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const name = (id: string) => model.driver(id)?.name ?? id;
  const href = (p: Record<string, string | undefined>) => `/codes?${new URLSearchParams(Object.entries({ q, cat, code, ...p }).filter(([, v]) => v) as [string, string][])}`;
  const canCoach = COMPANIES.some((c) => can.logCoaching(user, c));

  return (
    <div className="fade mx-auto max-w-7xl space-y-5">
      <h1 className="text-2xl font-bold">Codes</h1>
      <form action="/codes" className="flex gap-2">{cat && <input type="hidden" name="cat" value={cat} />}<input name="q" defaultValue={q} placeholder="Code or words · e.g. 3922 or brake" className="input max-w-md" /><button className="btn">Search</button></form>
      <div className="flex gap-2 overflow-x-auto pb-1"><Chip href={href({ cat: undefined })} active={!cat}>All</Chip>{CATS.map((c) => <Chip key={c} href={href({ cat: c })} active={cat === c}>{c}</Chip>)}</div>
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <Card>
          <div className="overflow-x-auto"><table className="t"><thead><tr><th>Code</th><th>Violation</th><th>Category</th><th>Sev.</th><th>OOS</th><th>On</th><th className="text-right">Ours 12 mo</th><th>Trend</th></tr></thead><tbody>
            {list.slice(0, 300).map((c) => { const n = count(c.code, 365), now = count(c.code, 90), before = count(c.code, 90, 90); return (
              <tr key={c.code} className={code === c.code ? "bg-sky-50" : ""}>
                <td><Link href={href({ code: c.code })} className="font-mono font-semibold text-sky-700">{c.code}</Link></td>
                <td className="max-w-64 truncate" title={c.description}>{c.description}</td><td className="text-xs">{c.basic}</td>
                <td><span className={`pill ${c.severity >= 7 ? "bg-red-50 text-[var(--act)]" : c.severity >= 4 ? "bg-amber-50 text-[var(--watch-text)]" : "bg-slate-100 text-slate-600"}`}>{c.severity}</span></td>
                <td>{c.oos ? "Yes" : "–"}</td><td className="text-xs">{c.on === "truck" ? <IT name="truck">Truck</IT> : <IT name="driver">Driver</IT>}</td>
                <td className="num text-right font-bold">{n}</td><td><Trend delta={now - before} upIsBad /></td>
              </tr>
            ); })}
          </tbody></table></div>
          <div className="mt-2 text-xs text-slate-500">Library v{LIB.version} · {LIB.codes.length} codes{LIB.codes.length < 100 ? " · load FMCSA Appendix A in Settings" : ""}</div>
        </Card>
        {sel ? (
          <Card title={<span className="font-mono">{sel.code}</span>} right={<span className={`pill ${sel.severity >= 7 ? "bg-red-50 text-[var(--act)]" : "bg-amber-50 text-[var(--watch-text)]"}`}>Severity {sel.severity}{sel.oos ? " · OOS" : ""}</span>}>
            <div className="space-y-4">
              <div className="text-sm font-medium">{sel.meaning}</div>
              <div className="flex flex-wrap gap-2 text-xs"><span className="pill bg-slate-100">{sel.basic}</span><span className="pill bg-slate-100">{sel.on === "truck" ? "Truck fault" : "Driver"}</span><span className="pill bg-slate-100 num">{selEv.length} in 12 mo</span></div>
              <div className="flex h-16 items-end gap-1">{byMonth.map((n, i) => <div key={i} title={`${months[i]}: ${n}`} className="grow-y flex-1 rounded-t bg-[var(--navy)]" style={{ height: `${Math.max(4, (n / Math.max(1, ...byMonth)) * 100)}%`, opacity: n ? 1 : 0.15 }} />)}</div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><div className="mb-1 text-xs font-semibold uppercase text-slate-500">Top states</div>{tally((e) => e.state).map(([k, n]) => <div key={k} className="flex justify-between"><b>{k}</b><span className="num">{n}</span></div>)}</div>
                <div><div className="mb-1 text-xs font-semibold uppercase text-slate-500">Drivers</div>{tally((e) => e.driverId).map(([k, n]) => <Link key={k} href={`/drivers/${k}`} className="flex justify-between"><span className="truncate">{name(k)}</span><span className="num">{n}</span></Link>)}</div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 text-sm">
                <div className="mb-1 font-semibold">Coaching sheet · {sel.code}</div>
                <ol className="list-decimal pl-5 text-slate-700">{sel.tips.map((t) => <li key={t}>{t}</li>)}</ol>
                <div className="mt-3 grid grid-cols-2 gap-4 text-xs text-slate-500"><div className="border-t pt-1">Driver signature</div><div className="border-t pt-1">Manager signature</div></div>
              </div>
              <div className="flex gap-2">
                {canCoach && <form action={createCoachingSheet.bind(null, { code: sel.code, driverId: null })}><button className="btn">Create coaching sheet</button></form>}
                {selEv[0] && <Link href={`/inspections/${encodeURIComponent(selEv[0].externalRef)}`} className="btn btn-ghost">See inspections</Link>}
              </div>
            </div>
          </Card>
        ) : <Card><div className="py-10 text-center text-sm text-slate-500">Pick a code</div></Card>}
      </div>
    </div>
  );
}
