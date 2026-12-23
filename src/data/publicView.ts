import "server-only";
import { publicRecords, type PublicRecord } from "@/domain/publicRecords";
import { DEFAULT_RULESET, type RuleSet } from "@/domain/rules";
import { COMPANIES, type CompanyId } from "@/domain/types";
import { fetchAll, isDbConfigured, serviceDb } from "@/db/repo";
import { refreshLibrary } from "./session";

export interface PublicView { asOf: string; records: PublicRecord[]; rules: RuleSet; companies: CompanyId[] }
const KEEP_MS = 5 * 60_000;
let kept: { at: number; view: Promise<PublicView> } | null = null;

/** The only data the page without sign-in reads. Kept for 5 minutes, so many visitors can't overload the database. */
export function loadPublicView(): Promise<PublicView> {
  if (!kept || Date.now() - kept.at > KEEP_MS) {
    const mine = (kept = { at: Date.now(), view: read() });
    mine.view.catch(() => { if (kept === mine) kept = null; });
  }
  return kept.view;
}

async function read(): Promise<PublicView> {
  if (!isDbConfigured()) throw new Error("No database");
  const db = serviceDb(), since = new Date(Date.now() - 2 * 365 * 86_400_000).toISOString();
  await refreshLibrary();
  const [{ data: rv, error }, rows] = await Promise.all([
    db.from("rule_versions").select("ruleset").order("version", { ascending: false }).limit(1).maybeSingle(),
    fetchAll((a, b) => db.from("events").select("company_id, type, code, source, external_ref, occurred_at, state, status, attributes")
      .eq("source", "fmcsa").in("type", ["inspection", "violation"]).gte("occurred_at", since).order("occurred_at").order("id").range(a, b)),
  ]);
  if (error) throw new Error(error.message);
  const rules = (rv?.ruleset as RuleSet | undefined) ?? DEFAULT_RULESET, active = rules.activeCompanies;
  return {
    asOf: new Date().toISOString(), rules, companies: COMPANIES.filter((c) => !active?.length || active.includes(c)),
    records: publicRecords(rows.map((r) => ({ companyId: r.company_id, type: r.type, code: r.code ?? undefined, source: r.source, externalRef: r.external_ref, occurredAt: r.occurred_at, state: r.state ?? undefined, status: r.status, attributes: r.attributes ?? {} })), active),
  };
}
