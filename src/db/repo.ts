import "server-only";
import { leftDates } from "@/domain/employment";
import { createHash, randomUUID } from "node:crypto";
import { planAssignments, planRoster, type DriverRecord, type OpenAssignment, type RosterRow } from "@/domain/roster";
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
/** Supabase returns at most 1,000 rows per request, silently. Read page by page. `page` must apply a stable order. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAll<T = any>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const size = 1000, out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < size) return out;
  }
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
export async function recordSuccess(source: string, companyId: string) {
  const { error } = await db().from("connections").upsert({ source, company_id: companyId, last_success_at: new Date().toISOString(), last_error: null });
  if (error) throw error;
}

/** Has this record changed since we last stored it? Compares with the LATEST copy, so A → B → A counts as a change. */
export async function isNewOrChanged(r: RawRecord) {
  const { data, error } = await db().from("raw_records").select("content_hash, quarantined").eq("source", r.source).eq("external_id", r.externalId).eq("company_id", r.companyId).order("fetched_at", { ascending: false }).limit(1);
  if (error) throw error;
  return !data?.length || data[0].quarantined || data[0].content_hash !== contentHash(r.payload);
}
/** Store the raw copy. Call it AFTER its events are saved: if a run dies in between, the record is simply processed again. */
export async function saveRaw(r: RawRecord, quarantineReason?: string) {
  const { error } = await db().from("raw_records").insert(
    { source: r.source, external_id: r.externalId, content_hash: contentHash(r.payload), company_id: r.companyId, payload: r.payload, fetched_at: r.fetchedAt, quarantined: !!quarantineReason, quarantine_reason: quarantineReason ?? null });
  if (error) throw error;
}
/** One record: events first, then the raw copy. Returns how many events it produced (0 = unchanged). */
export async function ingest(r: RawRecord, events: CanonicalEvent[]) {
  if (!(await isNewOrChanged(r))) return 0;
  const n = await upsertEvents(r, events);
  await saveRaw(r);
  return n;
}

/** What a person decided; a later sync of the same record must never overwrite these. */
const DECIDED = ["fault", "lateCause", "dispute", "reviewerConfirmed", "mvrVerified"] as const;

/**
 * One source record → its events. The key is stable per record (not per content), so when the source corrects a record
 * the SAME event is updated instead of a second one being added (which would charge the driver twice).
 * Events the record no longer produces are voided; people's decisions are kept.
 */
export async function upsertEvents(r: RawRecord, events: CanonicalEvent[]) {
  const sb = db(), prefix = `${r.source}:${r.companyId}:${r.externalId}`;
  // A full CDL number is never kept on an event: only its hash, which is what matching needs.
  events = events.map((e) => { const h = e.attributes.matchHints; return h?.cdl && h.cdlState ? { ...e, attributes: { ...e.attributes, matchHints: { ...h, cdl: cdlHash(h.cdl, h.cdlState), cdlState: h.cdlState.toUpperCase() } } } : e; });
  const seen = new Map<string, number>();
  const wanted = events.map((e) => {
    const base = `${prefix}:${e.type}:${e.code ?? ""}`, n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { key: `${base}:${n}`, e };
  });
  const { data: old, error } = await sb.from("events").select("id, dedupe_key, attributes").eq("record_key", prefix).limit(200);
  if (error) throw error;
  const byKey = new Map((old ?? []).map((o) => [o.dedupe_key as string, o]));
  const fresh: Record<string, unknown>[] = [];
  for (const { key, e } of wanted) {
    const row = { company_id: e.companyId, type: e.type, code: e.code ?? null, source: e.source, external_ref: e.externalRef, dedupe_key: key, record_key: prefix, proof_url: e.proofUrl ?? null, occurred_at: e.occurredAt, state: e.state ?? null };
    const prev = byKey.get(key);
    byKey.delete(key);
    if (!prev) { fresh.push({ ...row, status: e.status ?? "unmatched", attributes: e.attributes }); continue; }
    const kept = Object.fromEntries(DECIDED.filter((k) => prev.attributes?.[k] != null && (k !== "fault" || prev.attributes[k] !== "pending")).map((k) => [k, prev.attributes[k]]));
    const { error: e2 } = await sb.from("events").update({ ...row, attributes: { ...e.attributes, ...kept } }).eq("id", prev.id);
    if (e2) throw e2;
  }
  for (const gone of byKey.values()) {
    const { error: e3 } = await sb.from("events").update({ status: "voided" }).eq("id", gone.id);
    if (e3) throw e3;
  }
  if (fresh.length) { const { error: e4 } = await sb.from("events").insert(fresh); if (e4) throw e4; }
  return wanted.length;
}

export async function logRun(run: { source: string; companyId: string; rawCount: number; eventCount: number; quarantined: number; error?: string }) {
  await db().from("sync_runs").insert({ source: run.source, company_id: run.companyId, raw_count: run.rawCount, event_count: run.eventCount, quarantined: run.quarantined, error: run.error ?? null, finished_at: new Date().toISOString() });
}

// ── Writes made on behalf of a person (permission already checked by the caller) ──
/** Applies one change to an event row (attributes merged, columns patched). */
async function patchEvent(eventId: string, companyId: string, change: { attributes?: Record<string, unknown>; columns?: Record<string, unknown> }) {
  const sb = db();
  const { data: ev, error } = await sb.from("events").select("id, attributes").eq("id", eventId).eq("company_id", companyId).single();
  if (error || !ev) throw new Error("Event not found");
  const { data: saved, error: e2 } = await sb.from("events").update({ ...change.columns, attributes: { ...ev.attributes, ...change.attributes } }).eq("id", eventId).select("id");
  if (e2) throw e2;
  if (!saved?.length) throw new Error("The decision was not saved. Try again."); // an update that matches nothing is not an error by itself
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
  await decideWholeRecord(input.eventId, input.companyId, { driver_id: input.driverId, status: "verified", match_method: "person", match_confidence: 1 });
}
/** One inspection is one question: the answer goes to every line of it that still waits. Lines already decided stay as they are. */
async function decideWholeRecord(eventId: string, companyId: string, columns: Record<string, unknown>) {
  const sb = db();
  const { data: ev, error } = await sb.from("events").select("source, external_ref").eq("id", eventId).eq("company_id", companyId).single();
  if (error || !ev) throw new Error("Event not found");
  const { data: saved, error: e2 } = await sb.from("events").update(columns).eq("company_id", companyId).eq("source", ev.source).eq("external_ref", ev.external_ref).in("status", ["unmatched", "needs_review"]).select("id");
  if (e2) throw e2;
  if (!saved?.length) await patchEvent(eventId, companyId, { columns });
}
export async function recordRejection(input: { eventId: string; companyId: string }) {
  await decideWholeRecord(input.eventId, input.companyId, { status: "voided" });
}
export async function insertNote(companyId: string, driverId: string, userId: string, topic: string, signed: boolean) {
  const { error } = await db().from("coaching_notes").insert({ company_id: companyId, driver_id: driverId, topic, signed, created_by: userId });
  if (error) throw error;
}
export async function insertRuleVersion(version: number, ruleset: unknown, userId: string) {
  const { error } = await db().from("rule_versions").insert({ version, ruleset, created_by: userId });
  if (error) throw error;
}
/** Done is shared by the whole team, so it lives in the database (the alert row may not exist yet: the job runs on a schedule). */
export async function markAlertDone(a: { id: string; companyId: string; kind: string; urgency: string; title: string }, userId: string) {
  const { error } = await db().from("alerts").upsert({ id: a.id, company_id: a.companyId, kind: a.kind, urgency: a.urgency, title: a.title, payload: a, done_by: userId, done_at: new Date().toISOString() });
  if (error) throw error;
}
/** Confirm or reject something only a person can judge: an MVR hit or a camera event. */
export async function recordConfirmation(input: { eventId: string; companyId: string; field: "mvrVerified" | "reviewerConfirmed"; confirmed: boolean }) {
  await patchEvent(input.eventId, input.companyId, input.confirmed ? { attributes: { [input.field]: true } } : { columns: { status: "voided" } });
}
export const cdlHash = (cdl: string, state: string) => createHash("sha256").update(`${cdl.replace(/[^a-z0-9]/gi, "").toUpperCase()}|${state.toUpperCase()}`).digest("hex");

export interface NewDriver { companyId: string; name: string; truck: string; truckSince: string; cdl: string; cdlState: string; hireDate: string; cdlExpires?: string; medExpires?: string }
/** Adds one driver, the truck if it's new, and "drives this truck since". Refuses a CDL that already exists (in any company). */
export async function createDriver(d: NewDriver): Promise<string> {
  const sb = db(), hash = cdlHash(d.cdl, d.cdlState);
  const { data: dup, error: e0 } = await sb.from("drivers").select("id").eq("cdl_hash", hash).limit(1);
  if (e0) throw new Error(e0.message);
  if (dup?.length) throw new Error((await driversWhoLeft()).has(dup[0].id) ? "This driver worked here before and is marked as left. Open Drivers, then Left, and press Bring back on their page." : "A driver with this CDL already exists");
  const { data: unit, error: e1 } = await sb.from("units").upsert({ company_id: d.companyId, number: d.truck }, { onConflict: "company_id,number" }).select("id").single();
  if (e1) throw new Error(e1.message);
  const { data: driver, error: e2 } = await sb.from("drivers").insert({ company_id: d.companyId, full_name: d.name, cdl_hash: hash, cdl_last4: d.cdl.slice(-4), cdl_state: d.cdlState,
    hire_date: d.hireDate, cdl_expires: d.cdlExpires ?? null, med_expires: d.medExpires ?? null, current_unit_id: unit.id }).select("id").single();
  if (e2) throw new Error(e2.message);
  const { error: e3 } = await sb.from("driver_unit_assignments").insert({ company_id: d.companyId, driver_id: driver.id, unit_id: unit.id, starts_at: d.truckSince });
  if (e3) throw new Error(e3.message);
  return driver.id;
}
/** Everyone marked as left, with their last day. */
export async function driversWhoLeft() {
  const rows = await fetchAll((a, b) => db().from("employments").select("driver_id, ended").order("id").range(a, b));
  return leftDates(rows.map((r) => ({ driverId: r.driver_id, ended: r.ended ?? undefined })));
}
/** Ends the job and the truck on that day. Nothing is deleted. */
export async function endEmployment(d: { driverId: string; companyId: string; hireDate: string; lastDay: string }) {
  const sb = db(), must = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };
  const open = await sb.from("employments").update({ ended: d.lastDay }).eq("driver_id", d.driverId).is("ended", null).select("id");
  must(open);
  if (!open.data?.length) must(await sb.from("employments").insert({ driver_id: d.driverId, company_id: d.companyId, started: d.hireDate, ended: d.lastDay }));
  const end = `${d.lastDay}T23:59:59Z`; // they drove until the end of that day
  // A truck given to them after the last day was never theirs to drive: close it where it began.
  const trucks = await sb.from("driver_unit_assignments").select("id, starts_at").eq("driver_id", d.driverId).is("ends_at", null);
  must(trucks);
  for (const t of trucks.data ?? []) must(await sb.from("driver_unit_assignments").update({ ends_at: Date.parse(t.starts_at) > Date.parse(end) ? t.starts_at : end }).eq("id", t.id));
  must(await sb.from("drivers").update({ current_unit_id: null }).eq("id", d.driverId));
}
/** They work here again. The earlier period stays on record. */
export async function restartEmployment(d: { driverId: string; companyId: string; from: string }) {
  const { error } = await db().from("employments").insert({ driver_id: d.driverId, company_id: d.companyId, started: d.from });
  if (error) throw new Error(error.message);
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
export async function insertWorkOrder(w: { id: string; companyId: string; unitId: string; title: string; openedAt: string }) {
  const { error } = await db().from("work_orders").insert({ id: w.id, company_id: w.companyId, unit_id: w.unitId, title: w.title, opened_at: w.openedAt }); if (error) throw error;
}
export async function closeWorkOrder(w: { id: string; companyId: string; closedAt: string }) {
  const { data, error } = await db().from("work_orders").update({ closed_at: w.closedAt }).eq("id", w.id).eq("company_id", w.companyId).select("id"); if (error) throw error;
  if (!data?.length) throw new Error("Work order not found");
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
  const codes = v ? await fetchAll((a, b) => sb.from("code_library").select("*").eq("version", v.version).order("code").range(a, b)) : [];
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

const ROSTER_FIELDS = "id, company_id, full_name, cdl_hash, cdl_last4, cdl_state, hire_date, cdl_expires, med_expires, phone, current_unit_id, loads_12m, miles_12m";
/** Compares an uploaded list with the database. `save: true` also writes it. Problems are skipped, never half-saved. */
export async function applyRoster(rows: RosterRow[], { save }: { save: boolean }) {
  const sb = db();
  const existing = await fetchAll<DriverRecord>((a, b) => sb.from("drivers").select(ROSTER_FIELDS).order("id").range(a, b) as never);
  const units = await fetchAll((a, b) => sb.from("units").select("id, company_id, number").order("id").range(a, b));
  const left = await driversWhoLeft();
  const key = (c: string, n: string) => `${c}|${n}`;
  const unitIds = new Map<string, string>(units.map((u) => [key(u.company_id, u.number), u.id]));
  const plan = () => planRoster(rows, existing, { hash: cdlHash, newId: randomUUID, unitId: (c, n) => unitIds.get(key(c, n)), leftOn: (id) => left.get(id) });
  let p = plan();
  if (!save) return p;
  // Trucks first (drivers point at them), then drivers, then who-drives-what.
  const missing = [...new Map(p.planned.filter((x) => x.row.truck && !unitIds.has(key(x.row.companyId, x.row.truck))).map((x) => [key(x.row.companyId, x.row.truck!), { company_id: x.row.companyId as string, number: x.row.truck! }])).values()];
  for (let i = 0; i < missing.length; i += 500) {
    const { data, error } = await sb.from("units").upsert(missing.slice(i, i + 500), { onConflict: "company_id,number" }).select("id, company_id, number");
    if (error) throw new Error(`Trucks: ${error.message}`);
    for (const u of data) unitIds.set(key(u.company_id, u.number), u.id);
  }
  const before = new Map(p.planned.map((x) => [x.row.line, x.status]));
  p = plan();
  p.planned.forEach((x) => { x.status = before.get(x.row.line) ?? x.status; });
  const write = p.planned.filter((x) => x.status !== "same").map((x) => x.record);
  for (let i = 0; i < write.length; i += 500) { const { error } = await sb.from("drivers").upsert(write.slice(i, i + 500), { onConflict: "id" }); if (error) throw new Error(`Drivers: ${error.message}`); }
  const open = await fetchAll<OpenAssignment>((a, b) => sb.from("driver_unit_assignments").select("id, driver_id, unit_id, starts_at").is("ends_at", null).order("id").range(a, b));
  const { add, end } = planAssignments(p.planned, open);
  for (let i = 0; i < end.length; i += 20) {
    const res = await Promise.all(end.slice(i, i + 20).map((x) => sb.from("driver_unit_assignments").update({ ends_at: x.ends_at }).eq("id", x.id)));
    const bad = res.find((r) => r.error); if (bad?.error) throw new Error(`Trucks per driver: ${bad.error.message}`);
  }
  for (let i = 0; i < add.length; i += 500) { const { error } = await sb.from("driver_unit_assignments").insert(add.slice(i, i + 500)); if (error) throw new Error(`Trucks per driver: ${error.message}`); }
  return p;
}
