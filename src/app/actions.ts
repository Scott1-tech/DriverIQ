"use server";
/**
 * Server actions. Convention (API-001): every action takes ONE named input object, validated with Zod,
 * plus `formData` when a form submits it. Pages bind the whole object: `action.bind(null, { ... })`.
 * Flow for every change: validate → permission check → write → audit.
 */
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can, hasRole } from "@/domain/access";
import { newRuleVersion, validateWeights, type RuleSet } from "@/domain/rules";
import { assertValidTermination } from "@/domain/scoring";
import { CATEGORIES, COMPANIES, type CompanyId } from "@/domain/types";
import { leavingProblem } from "@/domain/employment";
import { TASK_KINDS } from "@/domain/tasks";
import { SEED } from "@/data/seed";
import { COOKIE, packState, rulesOf, type AppState, type Decision } from "@/data/state";
import { currentUser, getState } from "@/data/session";
import { isAuthConfigured, userClient } from "@/lib/supabase";
import * as repo from "@/db/repo";

// ── shared helpers ───────────────────────────────────────────────────────────
/** Demo mode only: live mode keeps everything in the database. */
async function save(s: AppState) {
  if (isAuthConfigured()) return refresh();
  const { notes, history, decisions, done, role, companies, rules, tasks, findings, workOrders, closedOrders, left } = s;
  const size = (n: number) => packState({ notes: notes.slice(0, n), history: history.slice(0, n), decisions, done, role, companies, rules, tasks: tasks.slice(0, n), findings, workOrders, closedOrders, left });
  const packed = size(30) ?? size(10) ?? size(3);
  if (!packed) throw new Error("Demo storage is full. Press Reset demo in Settings.");
  (await cookies()).set(COOKIE, packed, { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 30 });
  refresh();
}
const audit = (s: AppState, what: string) => s.history.unshift({ at: new Date().toISOString(), by: s.role, what, version: rulesOf(s).version });
const refresh = () => revalidatePath("/", "layout");

const CompanySchema = z.enum(COMPANIES);
const EventId = z.string().min(1).max(64);
const DriverId = z.string().min(1).max(64);

async function companyOfEvent(eventId: string, live: boolean): Promise<CompanyId> {
  const c = live ? await repo.eventCompany(eventId) : SEED.events.find((x) => x.id === eventId)?.companyId;
  if (!c) throw new Error("Unknown event");
  return c as CompanyId;
}
async function companyOfDriver(driverId: string, live: boolean): Promise<CompanyId> {
  const c = live ? await repo.driverCompany(driverId) : SEED.drivers.find((x) => x.id === driverId)?.companyId;
  if (!c) throw new Error("Unknown driver");
  return c as CompanyId;
}
/** Demo mode keeps decisions in the cookie; live mode writes the decision tables. */
async function recordDemoDecision(eventId: string, patch: Decision, what: string) {
  const s = await getState();
  s.decisions[eventId] = { ...s.decisions[eventId], ...patch };
  audit(s, what);
  await save(s);
}

// ── sign-in / demo ───────────────────────────────────────────────────────────
export async function setRole(formData: FormData) {
  const { live } = await currentUser();
  if (live) throw new Error("Roles come from memberships in live mode");
  const s = await getState();
  s.role = z.enum(["admin", "safety_manager", "dispatcher", "viewer"]).parse(formData.get("role"));
  const co = formData.getAll("companies").map(String).filter((c): c is CompanyId => (COMPANIES as readonly string[]).includes(c));
  s.companies = co.length ? co : [...COMPANIES];
  audit(s, `Signed in as ${s.role} · ${s.companies.join(",")}`);
  await save(s);
}
export async function resetDemo() {
  (await cookies()).delete(COOKIE);
  refresh();
}
export async function signOut() {
  if (isAuthConfigured()) await (await userClient()).auth.signOut();
  const { redirect } = await import("next/navigation");
  redirect("/public");
}

// ── alerts ───────────────────────────────────────────────────────────────────
export async function markAlertDone(input: { alertId: string }) {
  const { alertId } = z.object({ alertId: z.string().min(1).max(200) }).parse(input);
  const { user, live, model } = await (await import("@/data/session")).loadPageContext();
  const minor = model.small.find((x) => x.id === alertId && x.checkable);
  const alert = model.alerts.find((x) => x.id === alertId) ?? (minor && { ...minor, urgency: "small" }); // only what this user can see
  if (!alert) return refresh(); // already done, or no longer true
  if (!can.assignCause(user, alert.companyId)) throw new Error("Read only");
  if (live) { await repo.markAlertDone(alert, user.id); return refresh(); }
  const s = await getState();
  if (!s.done.includes(alertId)) s.done.push(alertId);
  audit(s, `Alert done · ${alertId}`);
  await save(s);
}

// ── decisions (API-002: one action per decision, each with its own permission) ──
const FaultInput = z.object({ eventId: EventId, fault: z.enum(["preventable", "non_preventable", "pending"]) });
export async function setAccidentFault(input: z.input<typeof FaultInput>) {
  const { eventId, fault } = FaultInput.parse(input);
  const { user, live } = await currentUser();
  const companyId = await companyOfEvent(eventId, live);
  if (!can.decideFault(user, companyId)) throw new Error("Only an admin or safety manager decides fault");
  if (live) { await repo.recordAccidentFault({ eventId, companyId, userId: user.id, fault }); return refresh(); }
  await recordDemoDecision(eventId, { fault }, `Fault ${fault} · ${eventId}`);
}

const LateCauseInput = z.object({ eventId: EventId, cause: z.enum(["driver", "shipper_receiver", "breakdown", "weather", "dispatch"]) });
export async function setLateCause(input: z.input<typeof LateCauseInput>) {
  const { eventId, cause } = LateCauseInput.parse(input);
  const { user, live } = await currentUser();
  const companyId = await companyOfEvent(eventId, live);
  if (!can.assignCause(user, companyId)) throw new Error("Not allowed to set late-load causes");
  if (live) { await repo.recordLateCause({ eventId, companyId, userId: user.id, cause }); return refresh(); }
  await recordDemoDecision(eventId, { lateCause: cause }, `Late cause ${cause} · ${eventId}`);
}

const DisputeInput = z.object({ eventId: EventId, status: z.enum(["open", "won", "lost"]), caseNumber: z.string().trim().min(3).max(40).optional() });
export async function setDisputeStatus(input: z.input<typeof DisputeInput>) {
  const { eventId, status, caseNumber } = DisputeInput.parse(input);
  const { user, live } = await currentUser();
  const companyId = await companyOfEvent(eventId, live);
  if (!can.decideFault(user, companyId)) throw new Error("Only an admin or safety manager handles disputes");
  if (live) { await repo.recordDisputeStatus({ eventId, companyId, status, caseNumber }); return refresh(); }
  await recordDemoDecision(eventId, { dispute: status, caseNumber }, `Dispute ${status}${caseNumber ? ` #${caseNumber}` : ""} · ${eventId}`);
}
/** Form wrapper: reads the DataQs case number from the form. */
export async function openDispute(input: { eventId: string }, formData: FormData) {
  await setDisputeStatus({ eventId: input.eventId, status: "open", caseNumber: String(formData.get("case") ?? "") });
}

const MatchInput = z.object({ eventId: EventId, driverId: DriverId });
export async function confirmDriverMatch(input: z.input<typeof MatchInput>) {
  const { eventId, driverId } = MatchInput.parse(input);
  const { user, live } = await currentUser();
  const companyId = await companyOfEvent(eventId, live);
  if (!can.decideFault(user, companyId)) throw new Error("Not allowed to confirm matches");
  if ((await companyOfDriver(driverId, live)) !== companyId) throw new Error("Driver belongs to another company");
  if (live) { await repo.recordDriverMatch({ eventId, companyId, driverId }); return refresh(); }
  for (const id of waitingWith(eventId)) await recordDemoDecision(id, { match: driverId }, `Match confirmed · ${id} → ${driverId}`);
}
/** The "Another driver" list on Review. */
export async function pickDriver(eventId: string, form: FormData) {
  await confirmDriverMatch({ eventId, driverId: String(form.get("driverId") ?? "") });
}
/** Sample data: every waiting line of the same inspection. */
function waitingWith(eventId: string): string[] {
  const e = SEED.events.find((x) => x.id === eventId);
  return SEED.events.filter((x) => x.id === eventId || (e && x.companyId === e.companyId && x.source === e.source && x.externalRef === e.externalRef && (x.status === "unmatched" || x.status === "needs_review"))).map((x) => x.id);
}

export async function rejectRecord(input: { eventId: string }) {
  const { eventId } = z.object({ eventId: EventId }).parse(input);
  const { user, live } = await currentUser();
  const companyId = await companyOfEvent(eventId, live);
  if (!can.decideFault(user, companyId)) throw new Error("Not allowed to reject records");
  if (live) { await repo.recordRejection({ eventId, companyId }); return refresh(); }
  for (const id of waitingWith(eventId)) await recordDemoDecision(id, { reject: true }, `Record rejected · ${id}`);
}

const ReviewSchema = z.object({ decision: z.enum(["preventable", "non_preventable", "pending"]), reason: z.string().trim().min(10, "Reason: at least 10 characters").max(1000), crashType: z.string().max(120).optional() });
export async function reviewAccident(input: { eventId: string }, formData: FormData) {
  const eventId = EventId.parse(input.eventId);
  const r = ReviewSchema.parse({ decision: formData.get("decision"), reason: formData.get("reason"), crashType: formData.get("crash_type") || undefined });
  const evidence = Object.fromEntries(["dashcam", "police", "other_cited", "photos", "speed", "statement"].map((k) => [k, formData.get(`ev_${k}`) === "on"]));
  const { user, live } = await currentUser();
  if (live) {
    const companyId = await companyOfEvent(eventId, live);
    if (!can.decideFault(user, companyId)) throw new Error("Not allowed");
    await repo.saveAccidentReview(companyId, eventId, user.id, { ...r, evidence });
  }
  if (!live) await recordDemoDecision(eventId, { reason: r.reason.slice(0, 300), crashType: r.crashType }, `Accident review · ${eventId}`);
  await setAccidentFault({ eventId, fault: r.decision });
}

const ConfirmInput = z.object({ eventId: EventId, confirmed: z.boolean() });
/** An MVR hit or a phone/seatbelt camera event counts only after a person has looked at it. */
export async function confirmRecord(input: z.input<typeof ConfirmInput>) {
  const { eventId, confirmed } = ConfirmInput.parse(input);
  const { user, live, model } = await (await import("@/data/session")).loadPageContext();
  const e = model.events.find((x) => x.id === eventId);
  if (!e || (e.type !== "mvr_item" && e.type !== "safety_event")) throw new Error("Unknown record");
  if (!can.decideFault(user, e.companyId)) throw new Error("Not allowed");
  if (live) {
    await repo.recordConfirmation({ eventId, companyId: e.companyId, field: e.type === "mvr_item" ? "mvrVerified" : "reviewerConfirmed", confirmed });
    await repo.auditRow(user.id, e.companyId, `${confirmed ? "Confirmed" : "Rejected"} · ${e.externalRef}`);
    return refresh();
  }
  await recordDemoDecision(eventId, confirmed ? { confirmed } : { reject: true }, `${confirmed ? "Confirmed" : "Rejected"} · ${e.externalRef}`);
}

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const DriverInput = z.object({
  companyId: CompanySchema, name: z.string().trim().min(3, "Full name is too short").max(80), truck: z.string().trim().min(1, "Truck number is required").max(12), truckSince: Day,
  cdl: z.string().trim().regex(/^[A-Za-z0-9 -]{5,20}$/, "CDL number: 5–20 letters and digits").transform((x) => x.replace(/[ -]/g, "").toUpperCase()), cdlState: z.string().regex(/^[A-Z]{2}$/),
  hireDate: Day, cdlExpires: Day.optional(), medExpires: Day.optional(),
});
export type AddDriverResult = { error?: string; id?: string; name?: string };
export async function addDriver(_prev: AddDriverResult, formData: FormData): Promise<AddDriverResult> {
  const { user, live } = await currentUser();
  const parsed = DriverInput.safeParse(Object.fromEntries([...formData].filter(([k, v]) => !k.startsWith("$") && v !== "")));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can.logCoaching(user, parsed.data.companyId)) return { error: "You can't add drivers to this company" };
  if (!live) return { error: "This is sample data, so nothing is saved. Sign in to your own database to add drivers." };
  try {
    const id = await repo.createDriver(parsed.data);
    await repo.auditRow(user.id, parsed.data.companyId, `Driver added · ${parsed.data.name} · truck ${parsed.data.truck}`);
    refresh();
    return { id, name: parsed.data.name };
  } catch (e) { return { error: (e as Error).message }; }
}

export interface RosterResult {
  error?: string; saved?: boolean; counts?: { new: number; update: number; same: number }; problems?: { line: number; name: string; message: string }[]; used?: string[]; ignored?: string[];
  preview?: { line: number; name: string; company: string; truck?: string; cdl?: string; hired: string; status: "new" | "update" | "same"; note?: string }[];
}
/** Driver list upload. step=check only compares; step=save reads the same file again and writes it. */
export async function uploadRoster(_prev: RosterResult, formData: FormData): Promise<RosterResult> {
  const { user, live } = await currentUser();
  const allowed = COMPANIES.filter((c) => can.logCoaching(user, c));
  const file = formData.get("file"), save = formData.get("step") === "save";
  const company = CompanySchema.safeParse(formData.get("company")).data;
  if (!allowed.length) return { error: "You can't add drivers" };
  if (!(file instanceof File) || !file.size) return { error: "Choose a file" };
  if (file.size > 4 * 1024 * 1024) return { error: "The file is over 4 MB" };
  if (save && !live) return { error: "This is sample data, so nothing is saved. Sign in to your own database to add drivers." };
  try {
    const { parseRoster } = await import("@/domain/roster");
    let table: unknown[][];
    if (/\.xlsx$/i.test(file.name)) {
      const { readSheet } = await import("read-excel-file/node");
      try { table = await readSheet(Buffer.from(await file.arrayBuffer())); } catch { return { error: "This Excel file can't be opened. Save it again as .xlsx or CSV." }; }
    } else if (/\.csv$/i.test(file.name)) table = (await import("@/domain/csv")).parseCsv(await file.text());
    else return { error: "Use an Excel .xlsx or a CSV file" };
    const list = parseRoster(table, { defaultCompany: company, allowed, today: new Date().toISOString().slice(0, 10) });
    const { planned, problems } = live ? await repo.applyRoster(list.rows, { save }) : { planned: list.rows.map((row) => ({ row, status: "new" as const, note: undefined })), problems: [] };
    const n = (s: string) => planned.filter((p) => p.status === s).length;
    if (save) {
      for (const c of allowed) { const k = planned.filter((p) => p.row.companyId === c && p.status !== "same").length; if (k) await repo.auditRow(user.id, c, `Driver list uploaded · ${k} added or updated`); }
      refresh();
    }
    return { saved: save, counts: { new: n("new"), update: n("update"), same: n("same") }, problems: [...list.problems, ...problems].sort((a, b) => a.line - b.line), used: list.used, ignored: list.ignored,
      preview: planned.slice(0, 50).map(({ row, status, note }) => ({ line: row.line, name: row.name, company: row.companyId, truck: row.truck, cdl: row.cdl && `${row.cdlState} ···${row.cdl.slice(-4)}`, hired: row.hireDate, status, note })) };
  } catch (e) { return { error: (e as Error).message }; }
}

// ── coaching, documents, termination ─────────────────────────────────────────
export async function addCoachingNote(input: { driverId: string }, formData: FormData) {
  const driverId = DriverId.parse(input.driverId);
  const topic = z.string().trim().min(2).max(80).parse(formData.get("topic"));
  const signed = formData.get("signed") === "on";
  const { user, live, state } = await currentUser();
  const companyId = await companyOfDriver(driverId, live);
  if (!can.logCoaching(user, companyId)) throw new Error("Not allowed");
  if (live) { await repo.insertNote(companyId, driverId, user.id, topic, signed); return refresh(); }
  const s = await getState();
  s.notes.unshift({ driverId, at: new Date().toISOString().slice(0, 10), by: state.role, topic, signed });
  audit(s, `Coaching logged · ${driverId}`);
  await save(s);
}

export async function createCoachingSheet(input: { code: string; driverId: string | null }) {
  const { code, driverId } = z.object({ code: z.string().min(1).max(40), driverId: DriverId.nullable() }).parse(input);
  const { user, live } = await currentUser();
  const companyId = driverId ? await companyOfDriver(driverId, live) : user.memberships[0]?.company;
  if (!companyId || !can.logCoaching(user, companyId)) throw new Error("Not allowed");
  if (live) { await repo.saveCoachingSheet(companyId, driverId, code, user.id); await repo.auditRow(user.id, companyId, `Coaching sheet ${code}`); }
  const s = await getState();
  if (driverId && !live) s.notes.unshift({ driverId, at: new Date().toISOString().slice(0, 10), by: s.role, topic: `Coaching sheet · ${code}`, signed: false });
  audit(s, `Coaching sheet ${code}${driverId ? ` · ${driverId}` : ""}`);
  await save(s);
}

const KINDS = ["cdl", "medical_card", "mvr", "inspection_report", "coaching_form", "other"] as const;
export async function uploadDocument(input: { driverId: string }, formData: FormData) {
  const driverId = DriverId.parse(input.driverId);
  const { user, live } = await currentUser();
  if (!live) throw new Error("Document storage needs Supabase (live mode)");
  const companyId = await companyOfDriver(driverId, live);
  if (!can.logCoaching(user, companyId)) throw new Error("Not allowed");
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) throw new Error("Choose a file");
  if (file.size > 4 * 1024 * 1024) throw new Error("Max 4 MB");
  if (!/^(application\/pdf|image\/(png|jpe?g|heic))$/.test(file.type)) throw new Error("PDF or image only");
  const kind = z.enum(KINDS).parse(formData.get("kind"));
  const opt = (k: string) => { const v = String(formData.get(k) ?? "").trim(); return v || undefined; };
  await repo.uploadDocument(file, { companyId, driverId, kind, expiresOn: opt("expires"), reportNumber: opt("report_number"), reportDate: opt("report_date"),
    violationCodes: opt("codes")?.split(",").map((c) => c.trim()).filter(Boolean) }, user.id);
  revalidatePath(`/drivers/${driverId}`);
}

/** Fairness rule 8: a person, a written reason and a second sign-off, all logged. */
export async function requestTermination(input: { driverId: string }, formData: FormData) {
  const driverId = DriverId.parse(input.driverId);
  const { user, live } = await currentUser();
  const companyId = await companyOfDriver(driverId, live);
  if (!hasRole(user, companyId, ["admin"])) throw new Error("Admin only");
  const reason = String(formData.get("reason") ?? "").trim(), signedOffBy = String(formData.get("signoff") ?? "").trim();
  assertValidTermination({ actorUserId: user.name, reason, signedOffBy });
  if (live) await repo.auditRow(user.id, companyId, `Termination request · ${driverId} · sign-off ${signedOffBy} · ${reason}`);
  const s = await getState();
  audit(s, `Termination request · ${driverId} · by ${user.name} · sign-off ${signedOffBy} · ${reason.slice(0, 120)}`);
  await save(s);
}

// ── findings and tasks ───────────────────────────────────────────────────────
const FindingStateInput = z.object({ fingerprint: z.string().min(1).max(300), companyId: CompanySchema, state: z.enum(["open", "acknowledged", "snoozed", "resolved", "dismissed"]), notUseful: z.boolean().default(false) });
export async function setFindingState(input: z.input<typeof FindingStateInput>) {
  const { fingerprint, companyId, state, notUseful } = FindingStateInput.parse(input);
  const { user, live } = await currentUser();
  if (!can.decideFault(user, companyId)) throw new Error("Not allowed");
  if (live) { await repo.insertFindingAction({ fingerprint, companyId, state, notUseful, userId: user.id }); await repo.auditRow(user.id, companyId, `Finding ${state}${notUseful ? " · not useful" : ""} · ${fingerprint.slice(0, 60)}`); }
  const s = await getState();
  s.findings[fingerprint] = { state, notUseful: notUseful || !!s.findings[fingerprint]?.notUseful, at: new Date().toISOString() };
  audit(s, `Finding ${state}${notUseful ? " · not useful" : ""} · ${fingerprint.slice(0, 40)}`);
  await save(s);
}

const TaskInput = z.object({ companyId: CompanySchema, kind: z.enum(TASK_KINDS), title: z.string().min(2).max(160), findingFingerprint: z.string().max(300).optional() });
/** Pattern actions (Warn drivers, Notify shop, Toolbox talk…) create a task; nothing is sent outside the app. */
export async function createTask(input: z.input<typeof TaskInput>) {
  const t = TaskInput.parse(input);
  const { user, live } = await currentUser();
  if (!can.logCoaching(user, t.companyId)) throw new Error("Not allowed");
  if (live) await repo.insertTask({ companyId: t.companyId, kind: t.kind, title: t.title, findingFingerprint: t.findingFingerprint, createdBy: user.id });
  const s = await getState();
  s.tasks.unshift({ at: new Date().toISOString(), kind: t.kind, title: t.title, finding: t.findingFingerprint });
  audit(s, `Task · ${t.kind} · ${t.title}`);
  await save(s);
}

// ── shop work orders ─────────────────────────────────────────────────────────
/** Opens a work order for a truck. Closing it after the last fault is what clears a repeat-fault alert. */
/** Records that a driver no longer works here. It only records it: the app never decides who leaves. */
export async function markDriverLeft(input: { driverId: string }, formData: FormData) {
  const driverId = DriverId.parse(input.driverId), lastDay = z.iso.date().parse(formData.get("lastDay"));
  const { user, live, model } = await (await import("@/data/session")).loadPageContext();
  const d = model.driver(driverId); // only drivers this user can see
  if (!d || !can.logCoaching(user, d.companyId)) throw new Error("Not allowed");
  if (d.leftOn) return refresh(); // double click
  const problem = leavingProblem(lastDay, d.hireDate, model.asOf.slice(0, 10));
  if (problem) throw new Error(problem);
  if (live) { await repo.endEmployment({ driverId, companyId: d.companyId, hireDate: d.hireDate, lastDay }); await repo.auditRow(user.id, d.companyId, `Driver marked as left · ${d.name} · last day ${lastDay}`); return refresh(); }
  const s = await getState();
  s.left[driverId] = lastDay;
  audit(s, `Driver marked as left · ${d.name} · last day ${lastDay}`);
  await save(s);
}

export async function bringDriverBack(input: { driverId: string }) {
  const driverId = DriverId.parse(input.driverId);
  const { user, live, model } = await (await import("@/data/session")).loadPageContext();
  const d = model.driver(driverId);
  if (!d || !can.logCoaching(user, d.companyId)) throw new Error("Not allowed");
  if (!d.leftOn) return refresh();
  if (live) { await repo.restartEmployment({ driverId, companyId: d.companyId, from: model.asOf.slice(0, 10) }); await repo.auditRow(user.id, d.companyId, `Driver brought back · ${d.name}`); return refresh(); }
  const s = await getState();
  delete s.left[driverId];
  audit(s, `Driver brought back · ${d.name}`);
  await save(s);
}

export async function openWorkOrder(input: { unitId: string; title: string }) {
  const { unitId, title } = z.object({ unitId: z.string().min(1).max(80), title: z.string().min(2).max(160) }).parse(input);
  const { user, live, model } = await (await import("@/data/session")).loadPageContext();
  const unit = model.units.find((u) => u.id === unitId); // only trucks this user can see
  if (!unit || !can.logCoaching(user, unit.companyId)) throw new Error("Not allowed");
  if (model.workOrders.some((w) => w.unitId === unitId && w.title === title && !w.closedAt)) return refresh(); // double click
  const order = { id: `WO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, unitId, title, openedAt: model.asOf.slice(0, 10) };
  if (live) { await repo.insertWorkOrder({ ...order, companyId: unit.companyId }); await repo.auditRow(user.id, unit.companyId, `Work order opened · ${order.id} · truck ${unit.number}`); return refresh(); }
  const s = await getState();
  s.workOrders.push(order);
  audit(s, `Work order opened · ${order.id}`);
  await save(s);
}
export async function closeWorkOrder(input: { id: string }) {
  const { id } = z.object({ id: z.string().min(1).max(80) }).parse(input);
  const { user, live, model } = await (await import("@/data/session")).loadPageContext();
  const order = model.workOrders.find((w) => w.id === id), unit = model.units.find((u) => u.id === order?.unitId);
  if (!order || !unit || !can.logCoaching(user, unit.companyId)) throw new Error("Not allowed");
  if (order.closedAt) return refresh();
  const closedAt = model.asOf.slice(0, 10);
  if (live) { await repo.closeWorkOrder({ id, companyId: unit.companyId, closedAt }); await repo.auditRow(user.id, unit.companyId, `Work order closed · ${id} · truck ${unit.number}`); return refresh(); }
  const s = await getState();
  s.closedOrders[id] = closedAt;
  audit(s, `Work order closed · ${id}`);
  await save(s);
}

// ── settings ─────────────────────────────────────────────────────────────────
export async function saveSettings(formData: FormData) {
  const { user, state, live } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  const prev = rulesOf(state);
  const num = (k: string, fallback: number) => { const raw = formData.get(k); const v = Number(raw); return raw !== null && raw !== "" && Number.isFinite(v) ? v : fallback; };
  const weights = Object.fromEntries(CATEGORIES.map((c) => [c, num(`w_${c}`, prev.weights[c])])) as RuleSet["weights"];
  const check = validateWeights(weights);
  if (!check.ok) throw new Error(check.reason);
  const rules = structuredClone(prev.rules);
  for (const r of Object.values(rules)) { r.points = num(`p_${r.id}`, r.points); r.expiresMonths = num(`x_${r.id}`, r.expiresMonths); }
  const patterns = structuredClone(prev.patterns);
  patterns.stateHotSpot.minEvents = num("pt_hot_min", patterns.stateHotSpot.minEvents);
  patterns.truckRepeat.minEvents = num("pt_truck_min", patterns.truckRepeat.minEvents);
  patterns.driverRepeat.minEvents = num("pt_driver_min", patterns.driverRepeat.minEvents);
  patterns.alertStep = num("pt_step", patterns.alertStep);
  const bands = { good: num("b_good", prev.bands.good), watch: num("b_watch", prev.bands.watch) };
  if (bands.watch >= bands.good) throw new Error("Watch band must be below Good");
  const tr = prev.typeRules ?? { manyViolations: 3, accidentProne: 2, lateBelow: 90, longOut: 28 };
  const typeRules = { manyViolations: num("t_many", tr.manyViolations), accidentProne: num("t_acc", tr.accidentProne), lateBelow: num("t_late", tr.lateBelow), longOut: num("t_out", tr.longOut) };
  const codes = String(formData.get("truck_codes") ?? prev.truckFaultCodes.join(",")).split(",").map((x) => x.trim()).filter(Boolean);
  const active = formData.getAll("active").map(String).filter((c) => (COMPANIES as readonly string[]).includes(c));
  const activeCompanies = formData.get("active_present") ? (active.length === COMPANIES.length ? undefined : active) : prev.activeCompanies;
  if (activeCompanies && !activeCompanies.length) throw new Error("Keep at least one company active");
  const next = newRuleVersion(prev, { weights, rules, patterns, bands, truckFaultCodes: codes, typeRules, activeCompanies }, new Date().toISOString());
  if (live) { await repo.insertRuleVersion(next.version, next, user.id); await repo.auditRow(user.id, null, `Rules v${next.version} saved · all drivers re-scored`); return refresh(); }
  const s = await getState();
  s.rules = next;
  s.history.unshift({ at: next.createdAt, by: s.role, what: "Rules changed · all drivers re-scored", version: next.version });
  await save(s);
}

const PreviewInput = z.object({ stateHotSpot: z.number().int().min(1), truckRepeat: z.number().int().min(1), driverRepeat: z.number().int().min(1) });
/** How many findings these thresholds would have opened in the last 90 days. */
export async function previewThresholds(input: z.input<typeof PreviewInput>): Promise<number> {
  const t = PreviewInput.parse(input);
  const { previewFindings } = await import("@/domain/patterns");
  const { loadPageContext } = await import("@/data/session");
  const { model } = await loadPageContext();
  const rules = structuredClone(model.rs);
  rules.patterns.stateHotSpot.minEvents = t.stateHotSpot; rules.patterns.truckRepeat.minEvents = t.truckRepeat; rules.patterns.driverRepeat.minEvents = t.driverRepeat;
  return previewFindings({ events: model.verified.filter((e) => e.type === "violation"), asOf: model.asOf }, rules);
}

export async function verifyCompany(input: { companyId: string }, formData: FormData) {
  const companyId = CompanySchema.parse(input.companyId);
  const { user, live } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  const { verifyCarrier, asDot, asMc } = await import("@/connectors/fmcsa");
  const dot = asDot(String(formData.get("dot") ?? "").trim()), mc = asMc(String(formData.get("mc") ?? "").trim());
  const info = await verifyCarrier(dot, mc);
  if (live) await repo.saveCompanyVerification(companyId, { ...info, mc });
  if (live) await repo.auditRow(user.id, companyId, `Verified ${companyId} with FMCSA · ${info.legalName ?? "?"}`);
  const s = await getState();
  s.history.unshift({ at: info.checkedAt, by: s.role, what: `Verified ${companyId} with FMCSA: ${info.legalName ?? "?"} · ${info.allowedToOperate ? "authorized" : "NOT authorized"}`, version: rulesOf(s).version });
  await save(s);
}

export async function uploadCsaCsv(formData: FormData) {
  const { user, live } = await currentUser();
  const companyId = CompanySchema.parse(formData.get("company"));
  if (!can.decideFault(user, companyId)) throw new Error("Not allowed");
  if (!live) throw new Error("Saving needs Supabase (live mode)");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size > 1024 * 1024) throw new Error("CSV up to 1 MB");
  const { parseCsaCsv } = await import("@/domain/csaUpload");
  await repo.saveCsaSnapshots(companyId, parseCsaCsv(await file.text(), new Date().toISOString()), user.id);
  refresh();
}

export async function loadCodeLibrary(formData: FormData) {
  const { user, live, state } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  if (!live) throw new Error("Loading the library needs Supabase (live mode)");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size > 5 * 1024 * 1024) throw new Error("CSV up to 5 MB");
  const { parseAppendixA } = await import("@/domain/codes");
  const { currentLibrary, replaceLibrary } = await import("@/data/library");
  const codes = parseAppendixA(await file.text(), rulesOf(state).truckFaultCodes);
  const version = currentLibrary().version + 1;
  await repo.saveLibrary(version, codes);
  replaceLibrary({ version, codes });
  await repo.auditRow(user.id, null, `Code library v${version} loaded · ${codes.length} codes · all drivers re-scored`);
  refresh();
}

export async function loadCrashTypes(formData: FormData) {
  const { user, live } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  if (!live) throw new Error("Needs Supabase (live mode)");
  const list = String(formData.get("list") ?? "").split(/\r?\n/).map((x) => x.replace(/^\d+[.)]\s*/, "").trim()).filter(Boolean);
  if (list.length < 5 || list.length > 40) throw new Error("Paste 5–40 crash types, one per line");
  const { currentLibrary, replaceLibrary } = await import("@/data/library");
  const version = currentLibrary().version + 1;
  await repo.saveCrashTypes(version, list);
  replaceLibrary({ version, crashTypes: list });
  await repo.auditRow(user.id, null, `Crash type list v${version} loaded · ${list.length} types`);
  refresh();
}

/** Admin: apply database migrations that haven't run yet. */
export async function updateDatabase() {
  const { user, live } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  if (!live) throw new Error("Needs Supabase (live mode)");
  const { migrateDatabase } = await import("@/db/bootstrap");
  const r = await migrateDatabase();
  await repo.auditRow(user.id, null, `Database updated · applied ${r.applied.join(", ") || "none"}${r.baselined.length ? ` · baselined ${r.baselined.join(", ")}` : ""}`);
  refresh();
}
