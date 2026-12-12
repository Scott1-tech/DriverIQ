/**
 * Migration runner. Applies every file in supabase/migrations that is not yet recorded in
 * public.schema_migrations, in name order, each in its own transaction.
 *
 * Baseline: databases set up by hand with the old setup.sql have tables but no record of which files ran.
 * The first time the runner sees such a database it tries each file; a file failing ONLY because its objects
 * already exist is recorded as "baseline" (already applied). Any other error stops the run.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type postgres from "postgres";

export interface MigrationFile { name: string; sql: string }
export interface MigrationResult { applied: string[]; baselined: string[]; alreadyApplied: string[] }

/** Postgres "already exists" error codes: duplicate table/object/column/schema/function, and seed rows. */
const ALREADY_EXISTS = new Set(["42P07", "42710", "42701", "42P06", "42723", "23505"]);

export function readMigrations(dir = path.join(process.cwd(), "supabase", "migrations")): MigrationFile[] {
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((name) => ({ name, sql: readFileSync(path.join(dir, name), "utf8") }));
}

export async function applyPendingMigrations(sql: postgres.Sql, files: MigrationFile[]): Promise<MigrationResult> {
  const [{ had_table }] = await sql`select to_regclass('public.schema_migrations') is not null as had_table`;
  const [{ has_schema }] = await sql`select to_regclass('public.companies') is not null as has_schema`;
  await sql`create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now(), how text not null default 'applied')`;
  await sql`alter table public.schema_migrations enable row level security`; // no policies: service role only
  const baseline = !had_table && has_schema;
  const done = new Set((await sql`select name from public.schema_migrations`).map((r) => r.name as string));
  const result: MigrationResult = { applied: [], baselined: [], alreadyApplied: [...done] };
  for (const f of files) {
    if (done.has(f.name)) continue;
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(f.sql);
        await tx`insert into public.schema_migrations (name, how) values (${f.name}, 'applied')`;
      });
      result.applied.push(f.name);
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      if (baseline && ALREADY_EXISTS.has(code)) {
        await sql`insert into public.schema_migrations (name, how) values (${f.name}, 'baseline')`;
        result.baselined.push(f.name);
        continue;
      }
      throw new Error(`Migration ${f.name} failed (${code || "error"}): ${(e as Error).message}`);
    }
  }
  return result;
}
