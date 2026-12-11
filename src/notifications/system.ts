import "server-only";
import { COMPANIES } from "@/domain/types";
import type { User } from "@/domain/access";
import type { RuleSet } from "@/domain/rules";
import { getModel } from "@/data/model";
import { loadDatasetService } from "@/data/dataset";
import { parseState } from "@/data/state";
import { serviceDb } from "@/db/repo";
import type { AlertLike } from "@/domain/notify";

export const SYSTEM_USER: User = { id: "system", name: "system", memberships: COMPANIES.map((company) => ({ company, role: "admin" as const })) };
export const authorizedCron = (req: Request) => !!process.env.CRON_SECRET && req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`;
export const appBase = () => process.env.APP_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");

/** Recompute alerts from verified data, upsert into `alerts`, return open ones with DB timestamps. */
export async function refreshAlerts(): Promise<AlertLike[]> {
  const db = serviceDb();
  const { data: rv } = await db.from("rule_versions").select("ruleset").order("version", { ascending: false }).limit(1).maybeSingle();
  const state = { ...parseState(), rules: rv?.ruleset as RuleSet | undefined };
  const model = getModel(state, SYSTEM_USER, await loadDatasetService());
  const rows = model.alerts.map((a) => ({ id: a.id, company_id: a.companyId, kind: a.kind, urgency: a.urgency, title: a.title, payload: a }));
  for (let i = 0; i < rows.length; i += 500) await db.from("alerts").upsert(rows.slice(i, i + 500), { onConflict: "id", ignoreDuplicates: true });
  const { data } = await db.from("alerts").select("id, company_id, urgency, title, payload, created_at, done_at").is("done_at", null);
  return (data ?? []).map((r) => ({ id: r.id, companyId: r.company_id, urgency: r.urgency, title: r.title, big: r.payload.big, unit: r.payload.unit, action: r.payload.action, href: r.payload.href, createdAt: r.created_at, doneAt: r.done_at }));
}
