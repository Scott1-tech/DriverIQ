import { authorizedCron, SYSTEM_USER } from "@/notifications/system";
import { isDbConfigured, serviceDb } from "@/db/repo";
import { getModel } from "@/data/model";
import { loadDatasetService } from "@/data/dataset";
import { parseState } from "@/data/state";
import type { RuleSet } from "@/domain/rules";

export const maxDuration = 300;
/** 1st of each month: freeze every driver's score into driver_scores_monthly (Monthly changes reads these). */
export async function GET(req: Request) {
  if (!authorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  if (!isDbConfigured()) return Response.json({ skipped: "no database" });
  const db = serviceDb();
  const { data: rv } = await db.from("rule_versions").select("ruleset").order("version", { ascending: false }).limit(1).maybeSingle();
  const model = getModel({ ...parseState(), rules: rv?.ruleset as RuleSet | undefined }, SYSTEM_USER, await loadDatasetService());
  const month = new Date(); month.setUTCDate(1);
  const rows = model.drivers.filter((d) => d.score != null).map((d) => ({ company_id: d.companyId, driver_id: d.id, month: month.toISOString().slice(0, 10), rule_version: model.rs.version, total: d.score, categories: d.categories }));
  for (let i = 0; i < rows.length; i += 500) { const { error } = await db.from("driver_scores_monthly").upsert(rows.slice(i, i + 500)); if (error) return Response.json({ error: error.message }, { status: 500 }); }
  return Response.json({ frozen: rows.length, month: rows[0]?.month });
}
