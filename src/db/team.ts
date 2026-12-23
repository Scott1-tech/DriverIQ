import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { User as AuthUser } from "@supabase/supabase-js";
import type { Membership, Role, User } from "@/domain/access";
import { adminCompanies, canIssueLink, INVITE_DAYS, isInviteOpen, planAccess, type Invite } from "@/domain/team";
import type { CompanyId } from "@/domain/types";
import { safeEqual } from "@/lib/secrets";
import { auditRow, fetchAll, serviceDb } from "./repo";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const inviteOf = (u: AuthUser) => u.app_metadata?.invite as Invite | undefined; // app_metadata: only the server can write it
const now = () => new Date().toISOString();

async function allUsers(): Promise<AuthUser[]> {
  const out: AuthUser[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await serviceDb().auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    out.push(...data.users);
    if (data.users.length < 200) break;
  }
  return out;
}
const rolesOf = async (userId: string): Promise<Membership[]> => {
  const { data, error } = await serviceDb().from("memberships").select("company_id, role").eq("user_id", userId);
  if (error) throw new Error(error.message);
  return data.map((r) => ({ company: r.company_id as CompanyId, role: r.role as Role }));
};

export interface TeamMember { id: string; email: string; name: string; roles: Partial<Record<CompanyId, Role>>; lastSignIn: string | null; linkOpen: boolean; canLink: boolean; self: boolean }
/** People with access to at least one company the actor administers. Shows only those companies. */
export async function listTeam(actor: User): Promise<TeamMember[]> {
  const mine = adminCompanies(actor);
  const [rows, users] = await Promise.all([fetchAll((a, b) => serviceDb().from("memberships").select("user_id, company_id, role").order("user_id").order("company_id").range(a, b)), allUsers()]);
  const byId = new Map(users.map((u) => [u.id, u])), people = new Map<string, Membership[]>();
  for (const r of rows) people.set(r.user_id, [...(people.get(r.user_id) ?? []), { company: r.company_id as CompanyId, role: r.role as Role }]);
  return [...people].filter(([, ms]) => ms.some((m) => mine.includes(m.company))).map(([id, ms]) => {
    const u = byId.get(id);
    return { id, email: u?.email ?? "Unknown account", name: String(u?.user_metadata?.name ?? ""), roles: Object.fromEntries(ms.filter((m) => mine.includes(m.company)).map((m) => [m.company, m.role])),
      lastSignIn: u?.last_sign_in_at ?? null, linkOpen: !!u && isInviteOpen(inviteOf(u), now()), canLink: canIssueLink(actor, id, ms), self: id === actor.id };
  }).sort((a, b) => Number(b.self) - Number(a.self) || a.email.localeCompare(b.email));
}

async function writeAccess(actor: User, target: { id: string; email: string }, current: Membership[], wanted: Partial<Record<CompanyId, Role | null>>) {
  const plan = planAccess(actor, target.id, current, wanted), sb = serviceDb();
  if (plan.set.length) {
    const { error } = await sb.from("memberships").upsert(plan.set.map((m) => ({ user_id: target.id, company_id: m.company, role: m.role })), { onConflict: "user_id,company_id" });
    if (error) throw new Error(error.message);
  }
  if (plan.remove.length) {
    const { error } = await sb.from("memberships").delete().eq("user_id", target.id).in("company_id", plan.remove);
    if (error) throw new Error(error.message);
  }
  for (const c of [...plan.set.map((m) => m.company), ...plan.remove]) await auditRow(actor.id, c, `Team access · ${target.email} · ${plan.summary.split(", ").find((w) => w.startsWith(c + " "))}`);
  return plan;
}

/** One-time link, valid 7 days. Only its fingerprint is stored; a new link cancels the old one. */
async function makeToken(userId: string): Promise<string> {
  const secret = randomBytes(32).toString("base64url");
  const invite: Invite = { hash: sha(secret), expires: new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString() };
  const { error } = await serviceDb().auth.admin.updateUserById(userId, { app_metadata: { invite } });
  if (error) throw new Error(error.message);
  return `${userId}.${secret}`;
}

/** Adds a person. Returns a link token, or null when they already have a working account. */
export async function invitePerson(actor: User, p: { email: string; name: string; role: Role; companies: CompanyId[] }): Promise<string | null> {
  const wanted = Object.fromEntries(p.companies.map((c) => [c, p.role]));
  planAccess(actor, "", [], wanted); // refuse before an account is created
  let u = (await allUsers()).find((x) => x.email?.toLowerCase() === p.email);
  if (!u) {
    const { data, error } = await serviceDb().auth.admin.createUser({ email: p.email, email_confirm: true, user_metadata: { name: p.name } });
    if (error) throw new Error(error.message);
    u = data.user;
  }
  const current = await rolesOf(u.id);
  const already = p.companies.filter((c) => current.some((m) => m.company === c));
  if (already.length) throw new Error(`${p.email} already has access to ${already.join(", ")}. Change it in the list below.`);
  await writeAccess(actor, { id: u.id, email: p.email }, current, wanted);
  return !u.last_sign_in_at && canIssueLink(actor, u.id, await rolesOf(u.id)) ? makeToken(u.id) : null;
}

async function person(userId: string) {
  const { data, error } = await serviceDb().auth.admin.getUserById(userId);
  if (error) throw new Error("This person's account was not found");
  return data.user;
}
export async function changeAccess(actor: User, userId: string, wanted: Partial<Record<CompanyId, Role | null>>) {
  const current = await rolesOf(userId);
  if (!current.some((m) => adminCompanies(actor).includes(m.company))) throw new Error("This person is not on your team");
  const u = await person(userId), plan = await writeAccess(actor, { id: userId, email: u.email ?? userId }, current, wanted);
  if (plan.remove.length && !(await rolesOf(userId)).length) await serviceDb().auth.admin.updateUserById(userId, { app_metadata: { invite: null, private_link: null } }); // no access left: an unused link must die too
  return plan;
}
export async function newLink(actor: User, userId: string): Promise<string> {
  if (!canIssueLink(actor, userId, await rolesOf(userId))) throw new Error("Only an admin of all this person's companies can make them a new link");
  const u = await person(userId), token = await makeToken(userId);
  for (const m of await rolesOf(userId)) await auditRow(actor.id, m.company, `Team · new sign-in link for ${u.email}`);
  return token;
}

/** The account an unused, unexpired link belongs to; null for anything else. */
export async function readToken(token: string): Promise<{ id: string; email: string } | null> {
  const [id, secret] = token.split(".");
  if (!/^[0-9a-f-]{36}$/.test(id ?? "") || !secret) return null;
  const { data } = await serviceDb().auth.admin.getUserById(id);
  const u = data?.user, invite = u && inviteOf(u);
  return u?.email && isInviteOpen(invite, now()) && safeEqual(sha(secret), invite.hash) ? { id, email: u.email } : null;
}
/** Sets the password and uses up the link in one write. */
export async function acceptToken(token: string, password: string): Promise<string> {
  const who = await readToken(token);
  if (!who) throw new Error("This link was already used or has expired. Ask your admin for a new one.");
  const { error } = await serviceDb().auth.admin.updateUserById(who.id, { password, email_confirm: true, app_metadata: { invite: null } });
  if (error) throw new Error(error.message);
  return who.email;
}
