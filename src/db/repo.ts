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
