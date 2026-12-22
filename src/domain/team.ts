/** Who may give access to whom. Pure: no database, no network. */
import { hasRole, type Membership, type Role, type User } from "./access";
import { COMPANIES, type CompanyId } from "./types";

export const ROLES = ["viewer", "dispatcher", "safety_manager", "admin"] as const satisfies readonly Role[];
export const ROLE_CAN: Record<Role, string> = {
  viewer: "Sees everything in their companies, changes nothing",
  dispatcher: "Also marks alerts done and sets late-load causes",
  safety_manager: "Also decides fault, matches and disputes, coaches, adds drivers",
  admin: "Also manages the team and Settings. Scoring rules apply to all companies",
};

export const adminCompanies = (u: User): CompanyId[] => COMPANIES.filter((c) => hasRole(u, c, ["admin"]));
export const canManageTeam = (u: User) => adminCompanies(u).length > 0;

export interface AccessPlan { set: Membership[]; remove: CompanyId[]; summary: string }
/** Changes only companies where the actor is admin. Nobody changes their own access, so a company always keeps its admin. */
export function planAccess(actor: User, targetId: string, current: Membership[], wanted: Partial<Record<CompanyId, Role | null>>): AccessPlan {
  if (actor.id === targetId) throw new Error("You can't change your own access. Ask another admin.");
  const mine = adminCompanies(actor), set: Membership[] = [], remove: CompanyId[] = [], words: string[] = [];
  for (const company of COMPANIES) {
    const want = wanted[company];
    if (want === undefined) continue;
    if (!mine.includes(company)) throw new Error(`You are not an admin of ${company}`);
    const have = current.find((m) => m.company === company)?.role ?? null;
    if (want === have) continue;
    if (want) set.push({ company, role: want }); else remove.push(company);
    words.push(`${company} ${have ?? "no access"} → ${want ?? "no access"}`);
  }
  return { set, remove, summary: words.join(", ") };
}

/** A sign-in link takes over the whole account, so the actor must be admin of EVERY company that person can open. */
export const canIssueLink = (actor: User, targetId: string, target: Membership[]) => actor.id !== targetId && target.length > 0 && target.every((m) => adminCompanies(actor).includes(m.company));

export const INVITE_DAYS = 7;
export interface Invite { hash: string; expires: string }
export const isInviteOpen = (i: Invite | null | undefined, now: string): i is Invite => !!i?.hash && Date.parse(i.expires) > Date.parse(now);
