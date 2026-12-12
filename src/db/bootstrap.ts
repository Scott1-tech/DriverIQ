import "server-only";
import postgres from "postgres";
import { serviceDb } from "./repo";
import { applyPendingMigrations, readMigrations, type MigrationResult } from "./migrate";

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
  await migrateDatabase();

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

/** Apply any migration files the database hasn't run yet (safe to call any time). */
export async function migrateDatabase(): Promise<MigrationResult> {
  const sql = postgres(pgUrl()!, { ssl: "require", max: 1, prepare: false, onnotice: () => {} });
  try { return await applyPendingMigrations(sql, await readMigrations()); } finally { await sql.end(); }
}
/** Names of migration files not yet recorded (for the Settings screen). */
export async function pendingMigrations(): Promise<string[]> {
  const sql = postgres(pgUrl()!, { ssl: "require", max: 1, prepare: false, onnotice: () => {} });
  try {
    const [{ ok }] = await sql`select to_regclass('public.schema_migrations') is not null as ok`;
    const done = ok ? new Set((await sql`select name from public.schema_migrations`).map((r) => r.name as string)) : new Set<string>();
    return (await readMigrations()).map((f) => f.name).filter((n) => !done.has(n));
  } finally { await sql.end(); }
}

/** Setup-code protected password reset for an EXISTING admin (the owner lost or never knew the password). */
export async function resetAdminPassword(email: string, password: string): Promise<void> {
  const sql = postgres(pgUrl()!, { ssl: "require", max: 1, prepare: false, onnotice: () => {} });
  let userId: string | undefined;
  try {
    const rows = await sql`select u.id from auth.users u where lower(u.email) = lower(${email})
      and exists (select 1 from public.memberships m where m.user_id = u.id and m.role = 'admin') limit 1`;
    userId = rows[0]?.id;
  } finally { await sql.end(); }
  if (!userId) throw new Error("No admin account with that email.");
  const { error } = await serviceDb().auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (error) throw error;
}
