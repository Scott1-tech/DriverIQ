import { SB_ANON, SB_SERVICE, SB_URL } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Public diagnostics: only yes/no answers, never values. */
export default async function Status() {
  const checks: [string, boolean | null, string?][] = [
    ["Supabase URL set", !!SB_URL()],
    ["Supabase publishable key set", !!SB_ANON()],
    ["Supabase secret key set", !!SB_SERVICE()],
    ["POSTGRES_URL set", !!(process.env.POSTGRES_URL_NON_POOLING ?? process.env.POSTGRES_URL)],
    ["CRON_SECRET set", !!process.env.CRON_SECRET],
  ];
  let db: [string, boolean | null, string?][] = [];
  try {
    const { isBootstrapConfigured } = await import("@/db/bootstrap");
    if (isBootstrapConfigured()) {
      const postgres = (await import("postgres")).default;
      const sql = postgres((process.env.POSTGRES_URL_NON_POOLING ?? process.env.POSTGRES_URL)!, { ssl: "require", max: 1, prepare: false, connect_timeout: 8 });
      try {
        const [r] = await sql`select to_regclass('public.memberships') is not null as tables,
          (select count(*) from auth.users)::int as users,
          case when to_regclass('public.memberships') is null then 0 else (select count(*) from public.memberships where role = 'admin') end::int as admins`;
        db = [["Database reachable", true], ["Tables created", r.tables], ["Any user accounts", r.users > 0, `${r.users}`], ["Admin access granted", r.admins > 0, `${r.admins} company memberships`]];
      } finally { await sql.end(); }
    }
  } catch (e) { db = [["Database reachable", false, (e as Error).message.slice(0, 120)]]; }
  let auth: [string, boolean | null, string?] = ["Supabase sign-in service reachable", null];
  try {
    if (SB_URL() && SB_ANON()) {
      const r = await fetch(`${SB_URL()}/auth/v1/settings`, { headers: { apikey: SB_ANON()! }, cache: "no-store" });
      auth = ["Supabase sign-in service accepts the key", r.ok, r.ok ? undefined : `HTTP ${r.status}`];
    }
  } catch (e) { auth = ["Supabase sign-in service reachable", false, (e as Error).message.slice(0, 120)]; }
  const rows = [...checks, ...db, auth];
  return (
    <div className="mx-auto max-w-lg p-6">
      <h1 className="mb-4 text-2xl font-bold">DriverIQ · status</h1>
      <ul className="card divide-y divide-slate-100 p-2">
        {rows.map(([label, ok, note]) => (
          <li key={label} className="flex items-center gap-3 p-2 text-sm">
            <span className={`pill ${ok ? "bg-green-50 text-[var(--good)]" : ok === null ? "bg-slate-100 text-slate-600" : "bg-red-50 text-[var(--act)]"}`}>{ok ? "YES" : ok === null ? "?" : "NO"}</span>
            <span className="flex-1">{label}</span>{note && <span className="text-xs text-slate-600">{note}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-600">Only yes/no is shown. No keys or values.</p>
    </div>
  );
}
