"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can } from "@/domain/access";
import { newRuleVersion, validateWeights, type RuleSet } from "@/domain/rules";
import { CATEGORIES, COMPANIES, type CompanyId } from "@/domain/types";
import { SEED } from "@/data/seed";
import { COOKIE, DecisionSchema, rulesOf, type AppState } from "@/data/state";
import { currentUser, getState } from "@/data/session";
import * as repo from "@/db/repo";

/** Every change: Zod-validated input → permission check → write → audit (DB trigger in live mode, history in demo). */
async function save(s: AppState) {
  const { notes, history, decisions, done, role, companies, rules, tasks, findings } = s;
  (await cookies()).set(COOKIE, JSON.stringify({ notes: notes.slice(0, 30), history: history.slice(0, 30), decisions, done, role, companies, rules, tasks: tasks.slice(0, 20), findings }), { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 30 });
  revalidatePath("/", "layout");
}
const audit = (s: AppState, what: string) => s.history.unshift({ at: new Date().toISOString(), by: s.role, what, version: rulesOf(s).version });

export async function setRole(fd: FormData) {
  const { live } = await currentUser();
  if (live) throw new Error("Roles come from memberships in live mode");
  const s = await getState();
  s.role = z.enum(["admin", "safety_manager", "dispatcher", "viewer"]).parse(fd.get("role"));
  const co = fd.getAll("companies").map(String).filter((c): c is CompanyId => (COMPANIES as readonly string[]).includes(c));
  s.companies = co.length ? co : [...COMPANIES];
  audit(s, `Signed in as ${s.role} · ${s.companies.join(",")}`);
  await save(s);
}

export async function markDone(id: string) {
  const { user, state, live } = await currentUser();
  if (state.role === "viewer") throw new Error("Read only");
  if (live) { await repo.markAlertDone(id, user.id); }
  const s = await getState();
  if (!s.done.includes(id)) s.done.push(id);
  audit(s, `Alert done · ${id}`);
  await save(s);
}

export async function decide(eventId: string, decision: unknown) {
  const d = DecisionSchema.parse(decision);
  const { user, live } = await currentUser();
  const companyId = (live ? await repo.eventCompany(eventId) : SEED.events.find((x) => x.id === eventId)?.companyId) as CompanyId | null;
  if (!companyId) throw new Error("Unknown event");
  const ok = d.lateCause && Object.keys(d).length === 1 ? can.assignCause(user, companyId) : can.decideFault(user, companyId);
  if (!ok) throw new Error("Not allowed");
  if (live) { await repo.applyDecision(eventId, companyId, user.id, d); revalidatePath("/", "layout"); return; }
  const s = await getState();
  s.decisions[eventId] = { ...s.decisions[eventId], ...d };
  audit(s, `Decision ${eventId}: ${JSON.stringify(d)}`);
  await save(s);
}

export async function addNote(driverId: string, fd: FormData) {
  const topic = z.string().trim().min(2).max(80).parse(fd.get("topic"));
  const signed = fd.get("signed") === "on";
  const { user, live, state } = await currentUser();
  const companyId = (live ? await repo.driverCompany(driverId) : SEED.drivers.find((x) => x.id === driverId)?.companyId) as CompanyId | null;
  if (!companyId || !can.logCoaching(user, companyId)) throw new Error("Not allowed");
  if (live) { await repo.insertNote(companyId, driverId, user.id, topic, signed); revalidatePath("/", "layout"); return; }
  const s = await getState();
  s.notes.unshift({ driverId, at: new Date().toISOString().slice(0, 10), by: state.role, topic, signed });
  audit(s, `Coaching logged · ${driverId}`);
  await save(s);
}

export async function saveSettings(fd: FormData) {
  const { user, state, live } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  const prev = rulesOf(state);
  const num = (k: string, fallback: number) => { const raw = fd.get(k); const v = Number(raw); return raw !== null && raw !== "" && Number.isFinite(v) ? v : fallback; };
  const weights = Object.fromEntries(CATEGORIES.map((c) => [c, num(`w_${c}`, prev.weights[c])])) as RuleSet["weights"];
  const err = validateWeights(weights);
  if (err) throw new Error(err);
  const rules = structuredClone(prev.rules);
  for (const r of Object.values(rules)) { r.points = num(`p_${r.id}`, r.points); r.expiresMonths = num(`x_${r.id}`, r.expiresMonths); }
  const patterns = structuredClone(prev.patterns);
  patterns.stateHotSpot.minEvents = num("pt_hot_min", patterns.stateHotSpot.minEvents);
  patterns.truckRepeat.minEvents = num("pt_truck_min", patterns.truckRepeat.minEvents);
  patterns.driverRepeat.minEvents = num("pt_driver_min", patterns.driverRepeat.minEvents);
  patterns.alertStep = num("pt_step", patterns.alertStep);
  const bands = { good: num("b_good", prev.bands.good), watch: num("b_watch", prev.bands.watch) };
  const tr = prev.typeRules ?? { manyViolations: 3, accidentProne: 2, lateBelow: 90, longOut: 28 };
  const typeRules = { manyViolations: num("t_many", tr.manyViolations), accidentProne: num("t_acc", tr.accidentProne), lateBelow: num("t_late", tr.lateBelow), longOut: num("t_out", tr.longOut) };
  if (bands.watch >= bands.good) throw new Error("Watch band must be below Good");
  const codes = String(fd.get("truck_codes") ?? prev.truckFaultCodes.join(",")).split(",").map((x) => x.trim()).filter(Boolean);
  const active = fd.getAll("active").map(String).filter((c) => (COMPANIES as readonly string[]).includes(c));
  const activeCompanies = fd.get("active_present") ? (active.length === COMPANIES.length ? undefined : active) : prev.activeCompanies;
  if (activeCompanies && !activeCompanies.length) throw new Error("Keep at least one company active");
  const next = newRuleVersion(prev, { weights, rules, patterns, bands, truckFaultCodes: codes, typeRules, activeCompanies }, new Date().toISOString());
  if (live) { await repo.insertRuleVersion(next.version, next, user.id); revalidatePath("/", "layout"); return; }
  const s = await getState();
  s.rules = next;
  s.history.unshift({ at: next.createdAt, by: s.role, what: "Rules changed · all drivers re-scored", version: next.version });
  await save(s);
}

export async function resetDemo() {
  (await cookies()).delete(COOKIE);
  revalidatePath("/", "layout");
}

export async function previewThresholds(hotMin: number, truckMin: number, driverMin: number): Promise<number> {
  const { previewFindings } = await import("@/domain/patterns");
  const { load } = await import("@/data/session");
  const { model } = await load();
  const rs = structuredClone(model.rs);
  rs.patterns.stateHotSpot.minEvents = hotMin; rs.patterns.truckRepeat.minEvents = truckMin; rs.patterns.driverRepeat.minEvents = driverMin;
  return previewFindings({ events: model.verified.filter((e) => e.type === "violation"), asOf: model.asOf }, rs);
}

export async function signOut() {
  const { authConfigured, userClient } = await import("@/lib/supabase");
  if (authConfigured()) await (await userClient()).auth.signOut();
  const { redirect } = await import("next/navigation");
  redirect("/login");
}

const KINDS = ["cdl", "medical_card", "mvr", "inspection_report", "coaching_form", "other"] as const;
export async function uploadDocument(driverId: string, fd: FormData) {
  const { user, live } = await currentUser();
  if (!live) throw new Error("Document storage needs Supabase (live mode)");
  const companyId = (await repo.driverCompany(driverId)) as CompanyId | null;
  if (!companyId || !can.logCoaching(user, companyId)) throw new Error("Not allowed");
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) throw new Error("Choose a file");
  if (file.size > 4 * 1024 * 1024) throw new Error("Max 4 MB");
  if (!/^(application\/pdf|image\/(png|jpe?g|heic))$/.test(file.type)) throw new Error("PDF or image only");
  const kind = z.enum(KINDS).parse(fd.get("kind"));
  const opt = (k: string) => { const v = String(fd.get(k) ?? "").trim(); return v || undefined; };
  await repo.uploadDocument(file, { companyId, driverId, kind, expiresOn: opt("expires"), reportNumber: opt("report_number"), reportDate: opt("report_date"),
    violationCodes: opt("codes")?.split(",").map((c) => c.trim()).filter(Boolean) }, user.id);
  revalidatePath(`/drivers/${driverId}`);
}

export async function uploadCsaCsv(fd: FormData) {
  const { user, live } = await currentUser();
  const companyId = z.enum(COMPANIES).parse(fd.get("company"));
  if (!can.decideFault(user, companyId)) throw new Error("Not allowed");
  if (!live) throw new Error("Saving needs Supabase (live mode)");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size > 1024 * 1024) throw new Error("CSV up to 1 MB");
  const { parseCsaCsv } = await import("@/domain/csaUpload");
  await repo.saveCsaSnapshots(companyId, parseCsaCsv(await file.text(), new Date().toISOString()), user.id);
  revalidatePath("/", "layout");
}

export async function openDispute(eventId: string, fd: FormData) {
  const caseNumber = z.string().trim().min(3).max(40).parse(fd.get("case"));
  await decide(eventId, { dispute: "open", caseNumber });
}

export async function verifyCompany(code: string, fd: FormData) {
  const { user, live } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  const id = z.enum(COMPANIES).parse(code);
  const dot = z.string().regex(/^\d{5,8}$/, "USDOT: 5–8 digits").parse(String(fd.get("dot") ?? "").trim());
  const mc = z.string().regex(/^(MC-?)?\d{4,8}$/i, "MC: digits").parse(String(fd.get("mc") ?? "").trim()).replace(/\D/g, "");
  const { verifyCarrier } = await import("@/connectors/fmcsa");
  const info = await verifyCarrier(dot, mc);
  if (live) await repo.saveCompanyVerification(id, { ...info, mc });
  const s = await getState();
  s.history.unshift({ at: info.checkedAt, by: s.role, what: `Verified ${id} with FMCSA: ${info.legalName ?? "?"} · ${info.allowedToOperate ? "authorized" : "NOT authorized"}`, version: rulesOf(s).version });
  await save(s);
}

const ReviewSchema = z.object({ decision: z.enum(["preventable", "non_preventable", "pending"]), reason: z.string().trim().min(10, "Reason: at least 10 characters").max(1000), crashType: z.string().max(120).optional() });
export async function reviewAccident(eventId: string, fd: FormData) {
  const r = ReviewSchema.parse({ decision: fd.get("decision"), reason: fd.get("reason"), crashType: fd.get("crash_type") || undefined });
  const evidence = Object.fromEntries(["dashcam", "police", "other_cited", "photos", "speed", "statement"].map((k) => [k, fd.get(`ev_${k}`) === "on"]));
  const { user, live } = await currentUser();
  if (live) {
    const companyId = await repo.eventCompany(eventId);
    if (!companyId || !can.decideFault(user, companyId as CompanyId)) throw new Error("Not allowed");
    await repo.saveAccidentReview(companyId, eventId, user.id, { ...r, evidence });
  }
  await decide(eventId, { fault: r.decision });
}

export async function createCoachingSheet(code: string, driverId: string | null) {
  const { user, live } = await currentUser();
  const companyId = (driverId ? (live ? await repo.driverCompany(driverId) : SEED.drivers.find((d) => d.id === driverId)?.companyId) : user.memberships[0]?.company) as CompanyId | undefined;
  if (!companyId || !can.logCoaching(user, companyId)) throw new Error("Not allowed");
  if (live) await repo.saveCoachingSheet(companyId, driverId, code, user.id);
  const s = await getState();
  if (driverId && !live) s.notes.unshift({ driverId, at: new Date().toISOString().slice(0, 10), by: s.role, topic: `Coaching sheet · ${code}`, signed: false });
  audit(s, `Coaching sheet ${code}${driverId ? ` · ${driverId}` : ""}`);
  await save(s);
}

/** Fairness rule 8: termination needs a person, a written reason and a second sign-off, all logged. */
export async function requestTermination(driverId: string, fd: FormData) {
  const { user, state } = await currentUser();
  if (state.role !== "admin") throw new Error("Admin only");
  const { validateTermination } = await import("@/domain/scoring");
  const reason = String(fd.get("reason") ?? "").trim(), signedOffBy = String(fd.get("signoff") ?? "").trim();
  const err = validateTermination({ actorUserId: user.name, reason, signedOffBy });
  if (err) throw new Error(err);
  const s = await getState();
  if ((await currentUser()).live) await repo.auditRow(user.id, (await repo.driverCompany(driverId)) ?? null, `Termination request · ${driverId} · sign-off ${signedOffBy} · ${reason}`);
  audit(s, `Termination request · ${driverId} · by ${user.name} · sign-off ${signedOffBy} · ${reason.slice(0, 120)}`);
  await save(s);
}

const FindingState = z.enum(["open", "acknowledged", "snoozed", "resolved", "dismissed"]);
export async function setFindingState(fingerprint: string, companyId: string, state: string, notUseful: boolean) {
  notUseful = notUseful === true;
  const st = FindingState.parse(state);
  const { user, live } = await currentUser();
  if (!can.decideFault(user, companyId as CompanyId)) throw new Error("Not allowed");
  if (live) await repo.insertFindingAction({ fingerprint, company_id: companyId, state: st, not_useful: notUseful, by_user: user.id });
  const s = await getState();
  s.findings[fingerprint] = { state: st, notUseful: notUseful || !!s.findings[fingerprint]?.notUseful, at: new Date().toISOString() };
  audit(s, `Finding ${st}${notUseful ? " · not useful" : ""} · ${fingerprint.slice(0, 40)}`);
  await save(s);
}

/** Pattern actions (Warn drivers, Notify shop, Toolbox talk…) create a task; nothing is sent outside the app. */
export async function createTask(companyId: string, kind: string, title: string, finding: string | undefined) {
  if (typeof finding !== "string") finding = undefined;
  const { user, live } = await currentUser();
  if (!can.logCoaching(user, companyId as CompanyId)) throw new Error("Not allowed");
  const t = z.object({ kind: z.string().min(2).max(40), title: z.string().min(2).max(160) }).parse({ kind, title });
  if (live) await repo.insertTask({ company_id: companyId, kind: t.kind, title: t.title, finding, created_by: user.id });
  const s = await getState();
  s.tasks.unshift({ at: new Date().toISOString(), kind: t.kind, title: t.title, finding });
  audit(s, `Task · ${t.kind} · ${t.title}`);
  await save(s);
}

export async function loadCodeLibrary(fd: FormData) {
  const { user, live, state } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  if (!live) throw new Error("Loading the library needs Supabase (live mode)");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size > 5 * 1024 * 1024) throw new Error("CSV up to 5 MB");
  const { parseAppendixA, activeLibrary, setActiveLibrary } = await import("@/domain/codes");
  const codes = parseAppendixA(await file.text(), rulesOf(state).truckFaultCodes);
  const version = activeLibrary().version + 1;
  await repo.saveLibrary(version, codes);
  setActiveLibrary({ version, codes });
  await repo.auditRow(user.id, null, `Code library v${version} loaded · ${codes.length} codes · all drivers re-scored`);
  revalidatePath("/", "layout");
}

export async function loadCrashTypes(fd: FormData) {
  const { user, live } = await currentUser();
  if (!can.editSettings(user)) throw new Error("Admin only");
  if (!live) throw new Error("Needs Supabase (live mode)");
  const list = String(fd.get("list") ?? "").split(/\r?\n/).map((x) => x.replace(/^\d+[.)]\s*/, "").trim()).filter(Boolean);
  if (list.length < 5 || list.length > 40) throw new Error("Paste 5–40 crash types, one per line");
  const { activeLibrary, setActiveLibrary } = await import("@/domain/codes");
  const version = activeLibrary().version + 1;
  await repo.saveCrashTypes(version, list);
  setActiveLibrary({ version, crashTypes: list });
  await repo.auditRow(user.id, null, `Crash type list v${version} loaded · ${list.length} types`);
  revalidatePath("/", "layout");
}
