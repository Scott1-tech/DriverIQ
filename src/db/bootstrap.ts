import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { serviceDb } from "./repo";

/** Direct Postgres URL the Vercel ↔ Supabase integration adds (non-pooling preferred for DDL). */
const pgUrl = () => process.env.POSTGRES_URL_NON_POOLING ?? process.env.POSTGRES_URL ?? process.env.DATABASE_URL;
export const isBootstrapConfigured = () => !!pgUrl();

export async function setupState(): Promise<{ tables: boolean; hasAdmin: boolean }> {
  const sql = postgres(pgUrl()!, { ssl: "require", max: 1, prepare: false });
  try {
    const [t] = await sql`select to_regclass('public.memberships') is not null as ok`;
    if (!t.ok) return { tables: false, hasAdmin: false };
    const [m] = await sql`select exists (select 1 from public.memberships where role = 'admin') as ok`;
    return { tables: true, hasAdmin: m.ok };
  } finally { await sql.end(); }
}

/** One-time: create tables (if missing), create the owner account, make it admin of all 5 companies. Refuses once an admin exists. */
export async function bootstrap(email: string, password: string): Promise<void> {
  const state = await setupState();
  if (state.hasAdmin) throw new Error("Setup is already done. Sign in instead.");
  const sql = postgres(pgUrl()!, { ssl: "require", max: 1, prepare: false });
  try {
    if (!state.tables) {
      const script = readFileSync(path.join(process.cwd(), "supabase", "setup.sql"), "utf8");
      await sql.unsafe(script);
    }
  } finally { await sql.end(); }

  const admin = serviceDb().auth.admin;
  const { data: created, error } = await admin.createUser({ email, password, email_confirm: true });
  let userId = created?.user?.id;
  if (error) {
    if (!/already|registered|exists/i.test(error.message)) throw error;
    const { data: list } = await admin.listUsers({ perPage: 1000 });
    const u = list?.users.find((x) => x.email?.toLowerCase() === email.toLowerCase());
    if (!u) throw error;
    await admin.updateUserById(u.id, { password, email_confirm: true });
    userId = u.id;
  }
  const sql2 = postgres(pgUrl()!, { ssl: "require", max: 1, prepare: false });
  try {
    await sql2`insert into public.memberships (user_id, company_id, role) select ${userId!}::uuid, id, 'admin' from public.companies on conflict do nothing`;
  } finally { await sql2.end(); }
}
