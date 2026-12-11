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

/** Recompute alerts from verified data, upsert into `alerts`, return open ones with DB timestamps. */
export async function refreshAlerts(): Promise<AlertLike[]> {
  const db = serviceDb();
  const { data: rv } = await db.from("rule_versions").select("ruleset").order("version", { ascending: false }).limit(1).maybeSingle();
  const state = { ...parseState(), rules: rv?.ruleset as RuleSet | undefined };
  const model = getModel(state, SYSTEM_USER, await loadDatasetService());
  // Admin alert when a source is past its freshness target (×2)
  const { data: conns } = await db.from("connections").select("source, last_success_at");
  const { FRESHNESS_MIN, isStale } = await import("@/domain/backtest");
  const nowIso = new Date().toISOString();
  const staleAlerts = Object.keys(FRESHNESS_MIN).filter((src) => (conns ?? []).some((c) => c.source === src) && isStale(src, (conns ?? []).filter((c) => c.source === src).map((c) => c.last_success_at).sort().reverse()[0], nowIso, 2))
    .map((src) => ({ id: `stale-${src}-${nowIso.slice(0, 10)}`, company_id: "PTG", kind: "license", urgency: "this_week", title: `${src} data is stale`, payload: { big: src, unit: "past freshness target", action: "Open Connections", href: "/connections" } }));
  if (staleAlerts.length) await db.from("alerts").upsert(staleAlerts, { onConflict: "id", ignoreDuplicates: true });
  const rows = model.alerts.map((a) => ({ id: a.id, company_id: a.companyId, kind: a.kind, urgency: a.urgency, title: a.title, payload: a }));
  for (let i = 0; i < rows.length; i += 500) await db.from("alerts").upsert(rows.slice(i, i + 500), { onConflict: "id", ignoreDuplicates: true });
  const { data } = await db.from("alerts").select("id, company_id, urgency, title, payload, created_at, done_at").is("done_at", null);
  return (data ?? []).map((r) => ({ id: r.id, companyId: r.company_id, urgency: r.urgency, title: r.title, big: r.payload.big, unit: r.payload.unit, action: r.payload.action, href: r.payload.href, createdAt: r.created_at, doneAt: r.done_at }));
}
