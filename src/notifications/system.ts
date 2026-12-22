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
export { isAuthorizedCron as authorizedCron } from "@/lib/secrets";

/** Recompute alerts from verified data, upsert into `alerts`, return open ones with DB timestamps. */
export async function refreshAlerts(): Promise<AlertLike[]> {
  const db = serviceDb();
  const { data: rv } = await db.from("rule_versions").select("ruleset").order("version", { ascending: false }).limit(1).maybeSingle();
  const state = { ...parseState(), rules: rv?.ruleset as RuleSet | undefined };
  const model = getModel(state, SYSTEM_USER, await loadDatasetService());
  // Admin alert when a source is past its freshness target (×2)
  const { data: conns } = await db.from("connections").select("source, company_id, last_success_at");
  const { FRESHNESS_MIN, isStale } = await import("@/domain/backtest");
  const nowIso = new Date().toISOString();
  const staleAlerts = (conns ?? []).filter((c) => FRESHNESS_MIN[c.source as keyof typeof FRESHNESS_MIN] && isStale(c.source, c.last_success_at, nowIso, 2))
    .map((c) => ({ id: `stale-${c.source}-${c.company_id}-${nowIso.slice(0, 10)}`, company_id: c.company_id, kind: "license", urgency: "this_week", title: `${c.source} data is stale`, payload: { big: c.source, unit: "past freshness target", action: "Open Connections", href: "/connections" } }));
  if (staleAlerts.length) await db.from("alerts").upsert(staleAlerts, { onConflict: "id", ignoreDuplicates: true });
  const rows = model.alerts.map((a) => ({ id: a.id, company_id: a.companyId, kind: a.kind, urgency: a.urgency, title: a.title, payload: a }));
  for (let i = 0; i < rows.length; i += 500) await db.from("alerts").upsert(rows.slice(i, i + 500), { onConflict: "id", ignoreDuplicates: true });
  const { data } = await db.from("alerts").select("id, company_id, urgency, title, payload, created_at, done_at").is("done_at", null);
  // Skip alerts that are no longer true (score recovered, document renewed, finding closed).
  const current = new Set([...rows, ...staleAlerts].map((r) => r.id));
  return (data ?? []).filter((r) => current.has(r.id) || r.id.startsWith("company-")).map((r) => ({ id: r.id, companyId: r.company_id, urgency: r.urgency, title: r.title, big: r.payload.big, unit: r.payload.unit, action: r.payload.action, href: r.payload.href, createdAt: r.created_at, doneAt: r.done_at }));
}
