import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isAuthConfigured, userClient } from "@/lib/supabase";
import { isDbConfigured } from "@/db/repo";

export const dynamic = "force-dynamic";

const Form = z.object({
  email: z.string().trim().toLowerCase().email("That email doesn't look right"),
  password: z.string().min(10, "Password: at least 10 characters").max(72, "Password: at most 72 characters"),
});

/**
 * One form for both cases: no admin yet → creates the database and the admin account; admin exists → sets a new password.
 * Anyone can open this page, so it needs a secret only the Vercel owner knows.
 */
async function submit(fd: FormData) {
  "use server";
  const { bootstrap, resetAdminPassword, setupState } = await import("@/db/bootstrap");
  const { safeEqual } = await import("@/lib/secrets");
  const fail = (m: string): never => redirect(`/setup?reset=1&e=${encodeURIComponent(m)}`);
  const code = String(fd.get("code") ?? "").trim();
  if (!process.env.CRON_SECRET || !safeEqual(code, process.env.CRON_SECRET.trim())) fail("Wrong setup code. Use the CRON_SECRET value from Vercel → Settings → Environment Variables.");
  const parsed = Form.safeParse({ email: fd.get("email"), password: fd.get("password") });
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const { email, password } = parsed.data;
  let problem: string | undefined;
  try {
    if ((await setupState()).hasAdmin) await resetAdminPassword(email, password);
    else await bootstrap(email, password);
  } catch (e) { problem = (e as Error).message; }
  if (problem) fail(problem);
  const { error } = await (await userClient()).auth.signInWithPassword({ email, password });
  if (error) redirect(`/login?e=${encodeURIComponent("Password saved, but sign-in failed: " + error.message)}`);
  revalidatePath("/", "layout");
  redirect("/settings#private-link"); // so the next visit needs no password
}

export default async function Setup({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  const { isBootstrapConfigured, setupState } = await import("@/db/bootstrap");
  const missing = [!isAuthConfigured() && "Supabase URL / publishable key", !isDbConfigured() && "Supabase secret (service role) key", !isBootstrapConfigured() && "POSTGRES_URL", !process.env.CRON_SECRET && "CRON_SECRET (used as the setup code)"].filter(Boolean);
  let hasAdmin = false, err = e;
  if (!missing.length) { try { hasAdmin = (await setupState()).hasAdmin; } catch (x) { console.error("setup", x); err ??= "The database can't be reached. Check POSTGRES_URL in Vercel, then reload."; } }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[var(--navy)] p-4">
      <form action={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span> · {hasAdmin ? "new password" : "first setup"}</div>
        <p className="text-sm text-slate-600">{hasAdmin ? "Sets a new password for the admin account and signs you in." : "Creates the database and your admin account for all 5 companies, then signs you in."}</p>
        {missing.length > 0 && <div className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Missing in Vercel: {missing.join(", ")}</div>}
        {err && <div role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{err}</div>}
        <label className="block text-sm font-medium">Setup code<input name="code" type="password" required placeholder="Your CRON_SECRET" className="input mt-1" autoComplete="off" /></label>
        <label className="block text-sm font-medium">{hasAdmin ? "Admin email" : "Your email"}<input name="email" type="email" required className="input mt-1" autoComplete="email" /></label>
        <label className="block text-sm font-medium">New password<input name="password" type="password" required minLength={10} maxLength={72} placeholder="10 characters or more" className="input mt-1" autoComplete="new-password" /></label>
        <button className="btn w-full" disabled={missing.length > 0}>{hasAdmin ? "Set password and sign in" : "Set up DriverIQ"}</button>
        <a href="/login" className="block text-center text-xs text-slate-600">Back to sign in</a>
      </form>
    </div>
  );
}
