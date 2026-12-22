"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentUser } from "@/data/session";
import { canManageTeam, ROLES } from "@/domain/team";
import { COMPANIES } from "@/domain/types";
import * as team from "@/db/team";

export interface TeamResult { error?: string; ok?: string; link?: string }
const UserId = z.string().uuid();
const RoleSchema = z.enum(ROLES);

async function admin() {
  const { user, live } = await currentUser();
  if (!canManageTeam(user)) throw new Error("Admin only");
  if (!live) throw new Error("This is sample data, so nothing is saved.");
  return user;
}
/** Always the main address: links to a single deployment stop working or ask for a Vercel login. */
async function joinLink(token: string) {
  const h = await headers();
  const site = process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : (h.get("origin") ?? `https://${h.get("host")}`);
  return `${site}/join?t=${token}`;
}
async function run(work: () => Promise<TeamResult>): Promise<TeamResult> {
  try { const r = await work(); revalidatePath("/team"); return r; }
  catch (e) { if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e; return { error: e instanceof z.ZodError ? e.issues[0].message : (e as Error).message }; }
}

const InviteInput = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80), email: z.string().trim().toLowerCase().email("That email doesn't look right").max(200),
  role: RoleSchema, companies: z.array(z.enum(COMPANIES)).min(1, "Choose at least one company"),
});
export async function invite(_prev: TeamResult, fd: FormData): Promise<TeamResult> {
  return run(async () => {
    const user = await admin();
    const p = InviteInput.parse({ name: fd.get("name"), email: fd.get("email"), role: fd.get("role"), companies: fd.getAll("companies") });
    const token = await team.invitePerson(user, p);
    return token ? { ok: `${p.name} added`, link: await joinLink(token) } : { ok: `${p.email} already has an account. They can sign in and see the new company now.` };
  });
}
export async function setAccess(userId: string, _prev: TeamResult, fd: FormData): Promise<TeamResult> {
  return run(async () => {
    const user = await admin(), all = fd.get("remove") === "1";
    const wanted = Object.fromEntries(COMPANIES.filter((c) => fd.has(`role_${c}`)).map((c) => [c, all || fd.get(`role_${c}`) === "none" ? null : RoleSchema.parse(fd.get(`role_${c}`))]));
    const plan = await team.changeAccess(user, UserId.parse(userId), wanted);
    return { ok: plan.summary ? "Saved" : "Nothing changed" };
  });
}
export async function makeLink(userId: string, _prev: TeamResult): Promise<TeamResult> {
  return run(async () => ({ ok: "New link ready", link: await joinLink(await team.newLink(await admin(), UserId.parse(userId))) }));
}
