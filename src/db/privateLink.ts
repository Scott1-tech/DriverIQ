import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { User } from "@/domain/access";
import { adminCompanies, canManageTeam } from "@/domain/team";
import { safeEqual } from "@/lib/secrets";
import { auditRow, serviceDb } from "./repo";

/** An admin's own bookmark that signs them in. Works until replaced or turned off; only its fingerprint is stored. */
interface PrivateLink { hash: string; made: string }
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function account(id: string) {
  const { data, error } = await serviceDb().auth.admin.getUserById(id);
  return error ? null : data.user;
}
const linkOf = (u: { app_metadata?: Record<string, unknown> } | null) => (u?.app_metadata?.private_link ?? null) as PrivateLink | null; // app_metadata: only the server can write it

async function write(actor: User, link: PrivateLink | null, what: string) {
  if (!canManageTeam(actor)) throw new Error("Only an admin can have a private link");
  const { error } = await serviceDb().auth.admin.updateUserById(actor.id, { app_metadata: { private_link: link } });
  if (error) throw new Error(error.message);
  for (const c of adminCompanies(actor)) await auditRow(actor.id, c, `${what} · ${actor.name}`);
}
/** The day the current link was made, or null when there is none. */
export const privateLinkMade = async (userId: string) => linkOf(await account(userId))?.made ?? null;

export async function makePrivateLink(actor: User): Promise<string> {
  const secret = randomBytes(32).toString("base64url");
  await write(actor, { hash: sha(secret), made: new Date().toISOString() }, "New private sign-in link");
  return `${actor.id}.${secret}`;
}
export const removePrivateLink = (actor: User) => write(actor, null, "Private sign-in link turned off");

/** A one-time sign-in ticket for the link's owner; null when the link is wrong, replaced, turned off, or they are no longer an admin. */
export async function openPrivateLink(token: string): Promise<string | null> {
  const [id, secret] = token.split(".");
  if (!/^[0-9a-f-]{36}$/.test(id ?? "") || !secret) return null;
  const u = await account(id), link = linkOf(u);
  if (!u?.email || !link || !safeEqual(sha(secret), link.hash)) return null;
  const { data: roles, error } = await serviceDb().from("memberships").select("role").eq("user_id", id).eq("role", "admin").limit(1);
  if (error) throw new Error(error.message);
  if (!roles.length) return null;
  const { data, error: e2 } = await serviceDb().auth.admin.generateLink({ type: "magiclink", email: u.email }); // sends no email
  if (e2) throw new Error(e2.message);
  return data.properties.hashed_token;
}
