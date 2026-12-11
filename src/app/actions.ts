"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can } from "@/domain/access";
import { newRuleVersion, validateWeights, type RuleSet } from "@/domain/rules";
import { CATEGORIES, COMPANIES, type CompanyId } from "@/domain/types";
import { SEED } from "@/data/seed";
import { COOKIE, DecisionSchema, rulesOf, type AppState } from "@/data/state";
import { getState, userOf } from "@/data/session";

async function save(s: AppState) {
  (await cookies()).set(COOKIE, JSON.stringify(s), { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
  revalidatePath("/", "layout");
}
const audit = (s: AppState, what: string) => s.history.unshift({ at: new Date().toISOString(), by: s.role, what, version: rulesOf(s).version });

export async function setRole(fd: FormData) {
  const s = await getState();
  s.role = z.enum(["admin", "safety_manager", "dispatcher", "viewer"]).parse(fd.get("role"));
  const co = fd.getAll("companies").map(String).filter((c): c is CompanyId => (COMPANIES as readonly string[]).includes(c));
  s.companies = co.length ? co : [...COMPANIES];
  audit(s, `Signed in as ${s.role} · ${s.companies.join(",")}`);
  await save(s);
}

export async function markDone(id: string) {
  const s = await getState();
  if (s.role === "viewer") throw new Error("Read only");
  if (!s.done.includes(id)) s.done.push(id);
  audit(s, `Alert done · ${id}`);
  await save(s);
}

export async function decide(eventId: string, decision: unknown) {
  const s = await getState();
  const d = DecisionSchema.parse(decision);
  const e = SEED.events.find((x) => x.id === eventId);
  if (!e) throw new Error("Unknown event");
  const u = userOf(s);
  const ok = d.lateCause ? can.assignCause(u, e.companyId) : can.decideFault(u, e.companyId);
  if (!ok) throw new Error("Not allowed");
  s.decisions[eventId] = { ...s.decisions[eventId], ...d };
  audit(s, `Decision ${eventId}: ${JSON.stringify(d)}`);
  await save(s);
}

export async function saveSettings(fd: FormData) {
  const s = await getState();
  if (!can.editSettings(userOf(s))) throw new Error("Admin only");
  const prev = rulesOf(s);
  const num = (k: string, fallback: number) => { const v = Number(fd.get(k)); return Number.isFinite(v) && fd.get(k) !== null ? v : fallback; };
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
  const codes = String(fd.get("truck_codes") ?? prev.truckFaultCodes.join(",")).split(",").map((x) => x.trim()).filter(Boolean);
  const next = newRuleVersion(prev, { weights, rules, patterns, bands, truckFaultCodes: codes }, new Date().toISOString());
  s.rules = next;
  s.history.unshift({ at: next.createdAt, by: s.role, what: "Rules changed · all drivers re-scored", version: next.version });
  await save(s);
}

export async function resetDemo() {
  (await cookies()).delete(COOKIE);
  revalidatePath("/", "layout");
}

export async function addNote(driverId: string, fd: FormData) {
  const s = await getState();
  const d = SEED.drivers.find((x) => x.id === driverId);
  if (!d || !can.logCoaching(userOf(s), d.companyId)) throw new Error("Not allowed");
  const topic = z.string().trim().min(2).max(80).parse(fd.get("topic"));
  s.notes.unshift({ driverId, at: new Date().toISOString().slice(0, 10), by: s.role, topic, signed: fd.get("signed") === "on" });
  audit(s, `Coaching logged · ${driverId}`);
  await save(s);
}

export async function previewThresholds(hotMin: number, truckMin: number, driverMin: number): Promise<number> {
  const { previewFindings } = await import("@/domain/patterns");
  const { AS_OF } = await import("@/data/seed");
  const s = await getState();
  const rs = structuredClone(rulesOf(s));
  rs.patterns.stateHotSpot.minEvents = hotMin; rs.patterns.truckRepeat.minEvents = truckMin; rs.patterns.driverRepeat.minEvents = driverMin;
  const companies = new Set(userOf(s).memberships.map((m) => m.company));
  const events = SEED.events.filter((e) => e.status === "verified" && companies.has(e.companyId) && e.type === "violation");
  return previewFindings({ events, asOf: AS_OF }, rs);
}
