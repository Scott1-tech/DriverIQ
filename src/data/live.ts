import { fmcsa, type CsaBasic } from "@/connectors/fmcsa";
import { COMPANIES, type CompanyId } from "@/domain/types";

/** Live FMCSA BASICs when FMCSA_WEBKEY is set; null means "use sample". Failures never break the page. */
export async function liveCsa(companies: CompanyId[] = [...COMPANIES]): Promise<CsaBasic[] | null> {
  if (!fmcsa.configured()) return null;
  const res = await Promise.allSettled(companies.map((c) => fmcsa.basics(c)));
  const rows = res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  return rows.length ? rows : null;
}
