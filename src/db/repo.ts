import "server-only";
import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CanonicalEvent, RawRecord } from "@/domain/pipeline-types";
import { SB_SERVICE, SB_URL } from "@/lib/env";

/** Server-only writer for connectors. Uses the service role (bypasses RLS) — never import in client code. */
let client: SupabaseClient | null = null;
export const isDbConfigured = () => !!(SB_URL() && SB_SERVICE());
function db() {
  if (!isDbConfigured()) throw new Error("Supabase not configured");
  return (client ??= createClient(SB_URL()!, SB_SERVICE()!, { auth: { persistSession: false } }));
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

export async function logRun(run: { source: string; companyId: string; rawCount: number; eventCount: number; quarantined: number; error?: string }) {
  await db().from("sync_runs").insert({ source: run.source, company_id: run.companyId, raw_count: run.rawCount, event_count: run.eventCount, quarantined: run.quarantined, error: run.error ?? null, finished_at: new Date().toISOString() });
}

// ── Writes made on behalf of a person (permission already checked by the caller) ──
/** Applies one change to an event row (attributes merged, columns patched). */
async function patchEvent(eventId: string, companyId: string, change: { attributes?: Record<string, unknown>; columns?: Record<string, unknown> }) {
  const sb = db();
  const { data: ev, error } = await sb.from("events").select("id, occurred_at, attributes").eq("id", eventId).eq("company_id", companyId).single();
  if (error || !ev) throw new Error("Event not found");
  const { error: e2 } = await sb.from("events").update({ ...change.columns, attributes: { ...ev.attributes, ...change.attributes } }).eq("id", eventId).eq("occurred_at", ev.occurred_at);
  if (e2) throw e2;
}
export async function recordAccidentFault(input: { eventId: string; companyId: string; userId: string; fault: string }) {
  const { error } = await db().from("fault_decisions").insert({ company_id: input.companyId, event_id: input.eventId, fault: input.fault, decided_by: input.userId });
  if (error) throw error;
  await patchEvent(input.eventId, input.companyId, { attributes: { fault: input.fault } });
}
export async function recordLateCause(input: { eventId: string; companyId: string; userId: string; cause: string }) {
  const { error } = await db().from("late_causes").insert({ company_id: input.companyId, event_id: input.eventId, cause: input.cause, decided_by: input.userId });
  if (error) throw error;
  await patchEvent(input.eventId, input.companyId, { attributes: { lateCause: input.cause } });
}
export async function recordDisputeStatus(input: { eventId: string; companyId: string; status: "open" | "won" | "lost"; caseNumber?: string }) {
  const { error } = await db().from("disputes").insert({ company_id: input.companyId, event_id: input.eventId, kind: "dataqs", case_number: input.caseNumber ?? null, status: input.status, closed_at: input.status === "open" ? null : new Date().toISOString() });
  if (error) throw error;
  await patchEvent(input.eventId, input.companyId, { attributes: { dispute: input.status }, columns: input.status === "won" ? { status: "voided" } : {} });
}
export async function recordDriverMatch(input: { eventId: string; companyId: string; driverId: string }) {
  await patchEvent(input.eventId, input.companyId, { columns: { driver_id: input.driverId, status: "verified", match_method: "person", match_confidence: 1 } });
}
export async function recordRejection(input: { eventId: string; companyId: string }) {
  await patchEvent(input.eventId, input.companyId, { columns: { status: "voided" } });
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

export async function uploadDocument(file: File, meta: { companyId: string; driverId?: string; kind: string; expiresOn?: string; reportNumber?: string; reportDate?: string; violationCodes?: string[] }, userId: string) {
  const sb = db();
  const path = `${meta.companyId}/${meta.driverId ?? "fleet"}/${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
  const { error: upErr } = await sb.storage.from("documents").upload(path, file, { contentType: file.type, upsert: false });
  if (upErr) throw upErr;
  const { error } = await sb.from("documents").insert({ company_id: meta.companyId, driver_id: meta.driverId ?? null, kind: meta.kind, storage_path: path, file_name: file.name,
    expires_on: meta.expiresOn || null, report_number: meta.reportNumber || null, report_date: meta.reportDate || null, violation_codes: meta.violationCodes?.length ? meta.violationCodes : null, uploaded_by: userId });
  if (error) throw error;
  if (meta.kind === "cdl" && meta.expiresOn && meta.driverId) await sb.from("drivers").update({ cdl_expires: meta.expiresOn }).eq("id", meta.driverId);
  if (meta.kind === "medical_card" && meta.expiresOn && meta.driverId) await sb.from("drivers").update({ med_expires: meta.expiresOn }).eq("id", meta.driverId);
  return path;
}
export async function signedUrl(path: string) {
  const { data } = await db().storage.from("documents").createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}
export async function saveCsaSnapshots(companyId: string, rows: { basic: string; percentile: number | null; threshold: number | null; measure: number | null; runDate: string }[], userId: string) {
  const { error } = await db().from("csa_snapshots").upsert(rows.map((r) => ({ company_id: companyId, basic: r.basic, run_date: r.runDate, percentile: r.percentile, threshold: r.threshold, measure: r.measure, uploaded_by: userId })));
  if (error) throw error;
}
export async function saveCompanyVerification(code: string, v: { dot: string; mc: string; legalName?: string; address?: string; allowedToOperate?: boolean; mcMatches?: boolean; checkedAt: string }) {
  const sb = db();
  const { data: prev } = await sb.from("companies").select("verified_name, address, allowed_to_operate").eq("id", code).maybeSingle();
  await sb.from("companies").update({ dot: v.dot, mc: v.mc, verified_name: v.legalName ?? null, address: v.address ?? null, allowed_to_operate: v.allowedToOperate ?? null, mc_matches: v.mcMatches ?? null, verified_at: v.checkedAt }).eq("id", code);
  const changed = prev?.verified_name && ((v.legalName && prev.verified_name !== v.legalName) || (v.address && prev.address !== v.address) || (prev.allowed_to_operate && v.allowedToOperate === false));
  if (changed) await sb.from("alerts").upsert({ id: `company-${code}-${v.checkedAt.slice(0, 10)}`, company_id: code, kind: "license", urgency: "act_now", title: `FMCSA record changed · ${code}`,
    payload: { big: code, unit: v.allowedToOperate === false ? "authority inactive" : "name/address changed", action: "Check Settings", href: "/settings#companies" } });
}
export async function listCompanies() {
  const { data } = await db().from("companies").select("*").order("id");
  return data ?? [];
}
export async function saveAccidentReview(companyId: string, eventId: string, userId: string, r: { crashType?: string; evidence: Record<string, boolean>; decision: string; reason: string }) {
  const { error } = await db().from("accident_reviews").insert({ company_id: companyId, event_id: eventId, crash_type: r.crashType ?? null, evidence: r.evidence, decision: r.decision, reason: r.reason, decided_by: userId });
  if (error) throw error;
}
export async function saveCoachingSheet(companyId: string, driverId: string | null, code: string, userId: string) {
  const { error } = await db().from("coaching_sheets").insert({ company_id: companyId, driver_id: driverId, code, created_by: userId });
  if (error) throw error;
}
export async function insertTask(t: { companyId: string; kind: string; title: string; findingFingerprint?: string; createdBy: string }) {
  const { error } = await db().from("tasks").insert({ company_id: t.companyId, kind: t.kind, title: t.title, finding: t.findingFingerprint ?? null, created_by: t.createdBy }); if (error) throw error;
}
export async function insertFindingAction(a: { fingerprint: string; companyId: string; state: string; notUseful: boolean; userId: string }) {
  const { error } = await db().from("finding_actions").insert({ fingerprint: a.fingerprint, company_id: a.companyId, state: a.state, not_useful: a.notUseful, by_user: a.userId }); if (error) throw error;
}
export async function auditRow(actor: string, company: string | null, what: string) {
  await db().from("audit_log").insert({ actor: /^[0-9a-f-]{36}$/.test(actor) ? actor : null, company_id: company, table_name: "app", op: "NOTE", row_data: { what } });
}
export async function latestLibrary() {
  const sb = db();
  const { data: v } = await sb.from("code_library").select("version").order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: cv } = await sb.from("crash_type_list").select("version").order("version", { ascending: false }).limit(1).maybeSingle();
  const codes = v ? (await sb.from("code_library").select("*").eq("version", v.version).limit(5000)).data ?? [] : [];
  const crash = cv ? (await sb.from("crash_type_list").select("*").eq("version", cv.version).order("idx")).data ?? [] : [];
  return { version: Math.max(v?.version ?? 1, cv?.version ?? 1), codes, crash };
}
export async function saveLibrary(version: number, codes: { code: string; description: string; basic: string; severity: number; oos: boolean; on: string; meaning: string; tips: string[] }[]) {
  const rows = codes.map((c) => ({ version, code: c.code, description: c.description, basic: c.basic, severity: c.severity, oos: c.oos, counts_on: c.on, meaning: c.meaning, tips: c.tips }));
  for (let i = 0; i < rows.length; i += 500) { const { error } = await db().from("code_library").upsert(rows.slice(i, i + 500)); if (error) throw error; }
}
export async function saveCrashTypes(version: number, list: string[]) {
  const { error } = await db().from("crash_type_list").upsert(list.map((label, idx) => ({ version, idx, label }))); if (error) throw error;
}
export async function syncHealth() {
  const sb = db();
  const [{ data: conns }, { data: runs }, { count: quarantined }] = await Promise.all([
    sb.from("connections").select("source, company_id, last_success_at, last_error"),
    sb.from("sync_runs").select("source, company_id, started_at, error, raw_count, event_count").order("started_at", { ascending: false }).limit(500),
    sb.from("raw_records").select("*", { count: "exact", head: true }).eq("quarantined", true),
  ]);
  return { conns: conns ?? [], runs: runs ?? [], quarantined: quarantined ?? 0 };
}
/** Dead-letter: the last 5 runs for this source+company all failed. */
export async function failedFiveTimes(source: string, companyId: string) {
  const { data } = await db().from("sync_runs").select("error").eq("source", source).eq("company_id", companyId).order("started_at", { ascending: false }).limit(5);
  return (data?.length ?? 0) >= 5 && data!.every((r) => r.error);
}
