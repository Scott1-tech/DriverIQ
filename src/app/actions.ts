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
  const { notes, history, decisions, done, role, companies, rules } = s;
  (await cookies()).set(COOKIE, JSON.stringify({ notes, history: history.slice(0, 40), decisions, done, role, companies, rules }), { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 30 });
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
  if (bands.watch >= bands.good) throw new Error("Watch band must be below Good");
  const codes = String(fd.get("truck_codes") ?? prev.truckFaultCodes.join(",")).split(",").map((x) => x.trim()).filter(Boolean);
  const next = newRuleVersion(prev, { weights, rules, patterns, bands, truckFaultCodes: codes }, new Date().toISOString());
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
