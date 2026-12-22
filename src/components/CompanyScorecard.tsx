import Link from "next/link";
import { Card } from "./ui";
import { scorecard } from "@/data/stats";
import type { FleetModel } from "@/data/model";
import { COMPANIES, type CompanyId } from "@/domain/types";

/** All companies the user can see, side by side. */
export function CompanyScorecard({ model, allowed, current }: { model: FleetModel; allowed: CompanyId[]; current?: CompanyId }) {
  const cards = COMPANIES.filter((c) => allowed.includes(c)).map((c) => ({ c, s: scorecard(model, c) }));
  type Key = "avg" | "viol100" | "prevPerM" | "oos" | "daysOut";
  const worst = (k: Key) => { const vals = cards.map((x) => x.s[k] ?? 0); return k === "avg" ? Math.min(...vals) : Math.max(...vals); };
  const rows = [...cards.map((x) => ({ c: x.c as string, s: x.s, link: `/companies?c=${x.c}` as string | undefined })), { c: "Fleet", s: scorecard(model), link: undefined }];
  return (
    <Card title="Company scorecard · 12 mo" right={<span className="text-xs text-slate-600"><span className="font-extrabold underline decoration-2 decoration-[var(--act)] underline-offset-4">underlined</span> = worst</span>}>
      <div className="overflow-x-auto"><table className="t"><thead><tr><th>Company</th><th className="text-right">Drivers</th><th className="text-right">Avg score</th><th className="text-right">Viol. / 100 insp.</th><th className="text-right">Prev. / 1M mi</th><th className="text-right">Driver OOS</th><th className="text-right">Days out</th><th>CSA</th></tr></thead><tbody>
        {rows.map(({ c, s, link }) => {
          const red = (k: Key) => (c !== "Fleet" && cards.length > 1 && (s[k] ?? 0) === worst(k) ? "font-extrabold underline decoration-2 decoration-[var(--act)] underline-offset-4" : "");
          return (
            <tr key={c} className={c === "Fleet" ? "bg-slate-50 font-semibold" : c === current ? "bg-sky-50" : ""}><td>{link ? <Link href={link} className="font-semibold text-sky-700">{c}</Link> : c}</td><td className="num text-right">{s.drivers}</td><td className={`num text-right ${red("avg")}`}>{s.avg ?? "–"}</td><td className={`num text-right ${red("viol100")}`}>{s.viol100}</td><td className={`num text-right ${red("prevPerM")}`}>{s.prevPerM}</td><td className={`num text-right ${red("oos")}`}>{s.oos}</td><td className={`num text-right ${red("daysOut")}`}>{s.daysOut}</td>
              <td><span className={`pill ${s.csaStatus === "Over line" ? "bg-orange-50 text-[var(--csa)]" : s.csaStatus === "Near line" ? "bg-amber-50 text-[var(--watch-text)]" : s.csaStatus === "OK" ? "bg-green-50 text-[var(--good)]" : "bg-slate-100 text-slate-500"}`}>{s.csaStatus}</span></td></tr>
          ); })}
      </tbody></table></div>
    </Card>
  );
}
