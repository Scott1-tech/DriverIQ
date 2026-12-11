import "server-only";
import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CanonicalEvent, RawRecord } from "@/connectors/types";

/** Server-only writer for connectors. Uses the service role (bypasses RLS) — never import in client code. */
let client: SupabaseClient | null = null;
export const dbConfigured = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
function db() {
  if (!dbConfigured()) throw new Error("Supabase not configured");
  return (client ??= createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }));
}
export const contentHash = (payload: unknown) => createHash("sha256").update(JSON.stringify(payload)).digest("hex");

export async function getCursor(source: string, companyId: string): Promise<string | undefined> {
  const { data } = await db().from("connections").select("cursor").eq("source", source).eq("company_id", companyId).maybeSingle();
  return data?.cursor ?? undefined;
}
export async function saveCursor(source: string, companyId: string, cursor: string) {
  const { error } = await db().from("connections").upsert({ source, company_id: companyId, cursor, last_success_at: new Date().toISOString(), last_error: null });
  if (error) throw error;
}
export async function recordError(source: string, companyId: string, message: string) {
  await db().from("connections").upsert({ source, company_id: companyId, last_error: message.slice(0, 500) });
}

/** Idempotent: same source + external id + content hash is stored once. */
export async function saveRaw(r: RawRecord, quarantineReason?: string) {
  const hash = contentHash(r.payload);
  const { error } = await db().from("raw_records").upsert(
    { source: r.source, external_id: r.externalId, content_hash: hash, company_id: r.companyId, payload: r.payload, fetched_at: r.fetchedAt, quarantined: !!quarantineReason, quarantine_reason: quarantineReason ?? null },
    { onConflict: "source,external_id,content_hash,fetched_at", ignoreDuplicates: true },
  );
  if (error) throw error;
  return hash;
}

export async function upsertEvents(r: RawRecord, hash: string, events: CanonicalEvent[]) {
  if (!events.length) return 0;
  const rows = events.map((e, i) => ({
    company_id: e.companyId, type: e.type, code: e.code ?? null, source: e.source, external_ref: e.externalRef,
    dedupe_key: `${r.source}:${r.externalId}:${hash}:${i}`, proof_url: e.proofUrl ?? null, occurred_at: e.occurredAt, state: e.state ?? null,
    status: e.status ?? "unmatched", attributes: e.attributes,
  }));
  const { error } = await db().from("events").upsert(rows, { onConflict: "dedupe_key,occurred_at", ignoreDuplicates: true });
  if (error) throw error;
  return rows.length;
}

export async function logRun(run: { source: string; company_id: string; raw_count: number; event_count: number; quarantined: number; error?: string }) {
  await db().from("sync_runs").insert({ ...run, finished_at: new Date().toISOString() });
}

// ── Writes made on behalf of a person (permission already checked by the caller) ──
export async function applyDecision(eventId: string, companyId: string, userId: string, d: { fault?: string; lateCause?: string; dispute?: string; match?: string; reject?: boolean }) {
  const sb = db();
  const { data: ev, error } = await sb.from("events").select("id, occurred_at, attributes").eq("id", eventId).eq("company_id", companyId).single();
  if (error || !ev) throw new Error("Event not found");
  const attributes = { ...ev.attributes };
  const patch: Record<string, unknown> = {};
  if (d.fault) { attributes.fault = d.fault; await sb.from("fault_decisions").insert({ company_id: companyId, event_id: eventId, fault: d.fault, decided_by: userId }); }
  if (d.lateCause) { attributes.lateCause = d.lateCause; await sb.from("late_causes").insert({ company_id: companyId, event_id: eventId, cause: d.lateCause, decided_by: userId }); }
  if (d.dispute) { attributes.dispute = d.dispute; await sb.from("disputes").insert({ company_id: companyId, event_id: eventId, kind: "dataqs", status: d.dispute, closed_at: d.dispute === "open" ? null : new Date().toISOString() }); if (d.dispute === "won") patch.status = "voided"; }
  if (d.match) Object.assign(patch, { driver_id: d.match, status: "verified", match_method: "person", match_confidence: 1 });
  if (d.reject) patch.status = "voided";
  const { error: e2 } = await sb.from("events").update({ ...patch, attributes }).eq("id", eventId).eq("occurred_at", ev.occurred_at);
  if (e2) throw e2;
}
export async function insertNote(companyId: string, driverId: string, userId: string, topic: string, signed: boolean) {
  const { error } = await db().from("coaching_notes").insert({ company_id: companyId, driver_id: driverId, topic, signed, created_by: userId });
  if (error) throw error;
}
export async function insertRuleVersion(version: number, ruleset: unknown, userId: string) {
  const { error } = await db().from("rule_versions").insert({ version, ruleset, created_by: userId });
  if (error) throw error;
}
export async function markAlertDone(alertId: string, userId: string) {
  await db().from("alerts").update({ done_by: userId, done_at: new Date().toISOString() }).eq("id", alertId);
}
export async function eventCompany(eventId: string): Promise<string | null> {
  const { data } = await db().from("events").select("company_id").eq("id", eventId).limit(1).maybeSingle();
  return data?.company_id ?? null;
}
export async function driverCompany(driverId: string): Promise<string | null> {
  const { data } = await db().from("drivers").select("company_id").eq("id", driverId).maybeSingle();
  return data?.company_id ?? null;
}
export function serviceDb() { return db(); }
