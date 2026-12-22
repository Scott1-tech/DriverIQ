import { fmcsa, type CsaBasic } from "@/connectors/fmcsa";
import { COMPANIES, type CompanyId } from "@/domain/types";
import { isAuthConfigured, userClient } from "@/lib/supabase";

/** CSA rows for the panel: QCMobile percentile where FMCSA publishes it, else latest uploaded Portal snapshot. null → sample. */
export async function liveCsa(companies: CompanyId[] = [...COMPANIES]) {
  return csaFrom(isAuthConfigured() ? await userClient() : null, companies);
}
/** Same, for a given database client (null = no database). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function csaFrom(sb: any, companies: CompanyId[] = [...COMPANIES]): Promise<CsaBasic[] | null> {
  const qc = fmcsa.isConfigured() ? (await Promise.allSettled(companies.map((c) => fmcsa.basics(c)))).flatMap((r) => (r.status === "fulfilled" ? r.value : [])) : [];
  let snaps: CsaBasic[] = [];
  if (sb) {
    const { data } = await sb.from("csa_snapshots").select("company_id, basic, percentile, threshold, run_date").in("company_id", companies).order("run_date", { ascending: false });
    const seen = new Set<string>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    snaps = ((data ?? []) as any[]).filter((r) => !seen.has(`${r.company_id}|${r.basic}`) && seen.add(`${r.company_id}|${r.basic}`))
      .map((r) => ({ company: r.company_id, basic: r.basic, percentile: r.percentile == null ? null : Number(r.percentile), threshold: r.threshold == null ? null : Number(r.threshold), runDate: r.run_date, status: r.percentile == null ? "no_data" : "ok" }));
  }
  if (!qc.length && !snaps.length) return null;
  const keys = new Set([...qc, ...snaps].map((r) => `${r.company}|${r.basic}`));
  return [...keys].map((k) => {
    const q = qc.find((r) => `${r.company}|${r.basic}` === k), s = snaps.find((r) => `${r.company}|${r.basic}` === k);
    return q?.percentile != null ? q : s ?? q!;
  });
}
