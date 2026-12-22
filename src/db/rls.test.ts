/** Company isolation at the DATABASE level (row-level security), on real Postgres. Runs when DIQ_TEST_PG is set. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { readFileSync } from "node:fs";
const STUB = process.env.DIQ_TEST_STUB_SQL ?? readFileSync(new URL("../../supabase/tests/supabase-stub.sql", import.meta.url), "utf8");
import { applyPendingMigrations } from "./migrate";
import { MIGRATIONS } from "./migrations.generated";

const url = process.env.DIQ_TEST_PG;
const PTG = "11111111-1111-1111-1111-111111111111", OSY = "22222222-2222-2222-2222-222222222222";

describe.skipIf(!url)("row-level security (real Postgres)", () => {
  let db: postgres.Sql;
  beforeAll(async () => {
    const a = postgres(url!, { max: 1, onnotice: () => {} });
    await a.unsafe("drop database if exists diq_rls with (force)"); await a.unsafe("create database diq_rls"); await a.end();
    db = postgres(url!.replace(/\/[^/]*$/, "/diq_rls"), { max: 1, onnotice: () => {} });
    await db.unsafe(STUB);
    await applyPendingMigrations(db, MIGRATIONS);
    await db.unsafe(`grant usage on schema public, auth to authenticated; grant select, insert, update on all tables in schema public to authenticated; grant usage on all sequences in schema public to authenticated;
      insert into auth.users (id, email) values ('${PTG}','ptg@x.co'), ('${OSY}','osy@x.co');
      insert into memberships values ('${PTG}','PTG','safety_manager'), ('${OSY}','OSY','viewer');
      insert into events (company_id,type,source,external_ref,dedupe_key,occurred_at,status) values
        ('PTG','violation','fmcsa','A','a','2026-10-01','verified'), ('OSY','violation','fmcsa','B','b','2026-10-01','verified'), ('G1','violation','fmcsa','C','c','2026-10-01','verified');`);
  });
  afterAll(async () => { await db?.end(); });

  /** Runs `query` as a signed-in user, the way Supabase does (role authenticated + JWT claims). */
  const asUser = (userId: string, query: string) => db.begin(async (tx) => {
    await tx.unsafe(`set local role authenticated`);
    await tx.unsafe(`select set_config('request.jwt.claim.sub', '${userId}', true)`);
    return tx.unsafe(query);
  });

  it("each user sees only their own company's events", async () => {
    expect((await asUser(PTG, "select company_id from events")).map((r) => r.company_id)).toEqual(["PTG"]);
    expect((await asUser(OSY, "select company_id from events")).map((r) => r.company_id)).toEqual(["OSY"]);
  });
  it("partitions can't be read around the company rule", async () => {
    expect(await asUser(PTG, "select * from events_default")).toHaveLength(0);
  });
  it("audit rows without a company need a signed-in user", async () => {
    await db`insert into audit_log (table_name, op) values ('app','NOTE')`;
    const anon = await db.begin(async (tx) => { await tx.unsafe("grant usage on schema public to authenticated; set local role authenticated"); return tx.unsafe("select * from audit_log"); });
    expect(anon).toHaveLength(0);
  });
  it("the migrations alone let signed-in users read and the server write", async () => {
    const [g] = await db`select has_table_privilege('service_role','public.events','insert') w, has_table_privilege('anon','public.events','select') a`;
    expect(g).toMatchObject({ w: true, a: false });
  });
  it("a user with no membership sees nothing", async () => {
    expect(await asUser("33333333-3333-3333-3333-333333333333", "select * from events")).toHaveLength(0);
  });
  it("a viewer cannot record a fault decision, even for their own company", async () => {
    await expect(asUser(OSY, "insert into fault_decisions (company_id,event_id,fault,decided_by) values ('OSY', gen_random_uuid(), 'preventable', '" + OSY + "')")).rejects.toThrow(/row-level security/);
  });
  it("a safety manager cannot write into another company", async () => {
    await expect(asUser(PTG, "insert into fault_decisions (company_id,event_id,fault,decided_by) values ('OSY', gen_random_uuid(), 'preventable', '" + PTG + "')")).rejects.toThrow(/row-level security/);
  });
  it("the audit log cannot be changed", async () => {
    await db`insert into audit_log (table_name, op) values ('t','NOTE')`;
    await expect(db`delete from audit_log`).rejects.toThrow(/append-only/);
  });
});
