/** Runs only when DIQ_TEST_PG points at a throwaway Postgres with Supabase stubs (see docs). */
import { describe, expect, it } from "vitest";
import postgres from "postgres";
import { readFileSync } from "node:fs";
const STUB = process.env.DIQ_TEST_STUB_SQL ?? readFileSync(new URL("../../supabase/tests/supabase-stub.sql", import.meta.url), "utf8");
import { applyPendingMigrations } from "./migrate";
import { DEFAULT_RULESET } from "@/domain/rules";
import { MIGRATIONS } from "./migrations.generated";

const url = process.env.DIQ_TEST_PG;
const files = MIGRATIONS;

describe.skipIf(!url)("migration runner (real Postgres)", () => {
  const admin = () => postgres(url!, { max: 1, onnotice: () => {} });
  async function freshDb(name: string) {
    const a = admin(); await a.unsafe(`drop database if exists ${name} with (force)`); await a.unsafe(`create database ${name}`); await a.end();
    const db = postgres(url!.replace(/\/[^/]*$/, `/${name}`), { max: 1, onnotice: () => {} });
    await db.unsafe(STUB);
    return db;
  }
  it("empty database: applies every file, then nothing on the second run", async () => {
    const db = await freshDb("diq_mig_fresh");
    const r1 = await applyPendingMigrations(db, files);
    expect(r1.applied).toEqual(files.map((f) => f.name));
    const r2 = await applyPendingMigrations(db, files);
    expect(r2.applied).toEqual([]);
    expect(r2.alreadyApplied.sort()).toEqual(files.map((f) => f.name).sort());
    await db.end();
  });
  it("database set up by hand with the first 3 files: baselines those, applies the rest", async () => {
    const db = await freshDb("diq_mig_manual");
    for (const f of files.slice(0, 3)) await db.unsafe(f.sql);
    const r = await applyPendingMigrations(db, files);
    expect(r.baselined).toEqual(files.slice(0, 3).map((f) => f.name));
    expect(r.applied).toEqual(files.slice(3).map((f) => f.name));
    const [{ n }] = await db`select count(*)::int as n from public.schema_migrations`;
    expect(n).toBe(files.length);
    await db.end();
  });
  it("saved rules: the repeat alert moves from 2 to 3 once, and a number chosen on purpose stays", async () => {
    const last = "20261222000000_repeat_three.sql", before = files.filter((f) => f.name < last);
    for (const [saved, versions, now] of [[2, 2, 3], [5, 1, 5]] as const) {
      const db = await freshDb(`diq_mig_rule${saved}`);
      await applyPendingMigrations(db, before);
      const rules = structuredClone(DEFAULT_RULESET); rules.patterns.driverRepeat.minEvents = saved;
      await db`insert into public.rule_versions (version, ruleset) values (1, ${db.json(rules as never)})`;
      await applyPendingMigrations(db, files);
      const rows = await db`select version, ruleset from public.rule_versions order by version desc`;
      expect(rows).toHaveLength(versions);
      expect(rows[0].ruleset.patterns.driverRepeat.minEvents).toBe(now);
      expect(rows[0].ruleset.version).toBe(versions);
      expect({ ...rows[0].ruleset, patterns: 0, version: 0, createdAt: 0 }).toEqual({ ...rules, patterns: 0, version: 0, createdAt: 0 }); // nothing else changed
      await db.end();
    }
  });
  it("a broken file stops the run and is not recorded", async () => {
    const db = await freshDb("diq_mig_broken");
    await expect(applyPendingMigrations(db, [...files, { name: "99999999999999_bad.sql", sql: "select * from no_such_table;" }])).rejects.toThrow(/99999999999999_bad/);
    const rows = await db`select name from public.schema_migrations where name like '9999%'`;
    expect(rows).toHaveLength(0);
    await db.end();
  });
});
