import { redirect } from "next/navigation";
import { z } from "zod";
import { isAuthConfigured, userClient } from "@/lib/supabase";
import { isDbConfigured } from "@/db/repo";

export const dynamic = "force-dynamic";

async function runSetup(fd: FormData) {
  "use server";
  const { bootstrap } = await import("@/db/bootstrap");
  const { safeEqual } = await import("@/lib/secrets");
  const code = String(fd.get("code") ?? "");
  // Anyone can reach /setup until the first admin exists, so it needs a secret only the Vercel owner knows.
  if (!process.env.CRON_SECRET || !safeEqual(code, process.env.CRON_SECRET)) redirect(`/setup?e=${encodeURIComponent("Wrong setup code. Use the CRON_SECRET value from Vercel → Settings → Environment Variables.")}`);
  const email = z.string().email().parse(String(fd.get("email") ?? "").trim());
  const password = z.string().min(10, "Password: at least 10 characters").parse(fd.get("password"));
  try { await bootstrap(email, password); } catch (e) { redirect(`/setup?e=${encodeURIComponent("Setup failed: " + (e as Error).message)}`); }
  const sb = await userClient();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) redirect(`/login?e=${encodeURIComponent("Account created, but sign-in failed: " + error.message)}`);
  redirect("/");
}

async function resetPassword(fd: FormData) {
  "use server";
  const { resetAdminPassword } = await import("@/db/bootstrap");
  const { safeEqual } = await import("@/lib/secrets");
  const code = String(fd.get("code") ?? "");
  if (!process.env.CRON_SECRET || !safeEqual(code, process.env.CRON_SECRET)) redirect(`/setup?reset=1&e=${encodeURIComponent("Wrong setup code.")}`);
  const email = z.string().email().parse(String(fd.get("email") ?? "").trim());
  const password = z.string().min(10, "Password: at least 10 characters").parse(fd.get("password"));
  try { await resetAdminPassword(email, password); } catch (e) { redirect(`/setup?reset=1&e=${encodeURIComponent("Reset failed: " + (e as Error).message)}`); }
  const sb = await userClient();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) redirect(`/login?e=${encodeURIComponent("Password WAS changed, but sign-in failed: " + error.message)}`);
  redirect("/");
}

export default async function Setup({ searchParams }: { searchParams: Promise<{ e?: string; reset?: string }> }) {
  const { e, reset } = await searchParams;
  const { isBootstrapConfigured, setupState } = await import("@/db/bootstrap");
  const missing = [!isAuthConfigured() && "Supabase URL / publishable key", !isDbConfigured() && "Supabase secret (service role) key", !isBootstrapConfigured() && "POSTGRES_URL", !process.env.CRON_SECRET && "CRON_SECRET (used as the setup code)"].filter(Boolean);
  let done = false, err = e;
  if (!missing.length) { try { done = (await setupState()).hasAdmin; } catch (x) { err = (x as Error).message; } }
  if (done || reset) return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--navy)] p-4">
      <form action={resetPassword} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span> · reset password</div>
        <p className="text-sm text-slate-600">Setup is already done. Set a new password for the admin account.</p>
        {err && <div className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{err}</div>}
        <input name="code" type="password" required placeholder="Setup code (your CRON_SECRET)" className="input" autoComplete="off" />
        <input name="email" type="email" required placeholder="Admin email" className="input" autoComplete="email" />
        <input name="password" type="password" required minLength={10} placeholder="New password (10+ characters)" className="input" autoComplete="new-password" />
        <button className="btn w-full">Set new password</button>
        <a href="/login" className="block text-center text-xs text-slate-600">Back to sign in</a>
      </form>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--navy)] p-4">
      <form action={runSetup} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span> · first setup</div>
        <p className="text-sm text-slate-600">Creates the database and your admin account for all 5 companies. Works once.</p>
        {missing.length > 0 && <div className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Missing in Vercel: {missing.join(", ")}</div>}
        {err && <div className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{err}</div>}
        <input name="code" type="password" required placeholder="Setup code (your CRON_SECRET)" className="input" autoComplete="off" />
        <input name="email" type="email" required placeholder="Your email" className="input" autoComplete="email" />
        <input name="password" type="password" required minLength={10} placeholder="New password (10+ characters)" className="input" autoComplete="new-password" />
        <button className="btn w-full" disabled={missing.length > 0}>Set up DriverIQ</button>
      </form>
    </div>
  );
}
