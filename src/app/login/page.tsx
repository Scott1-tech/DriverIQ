import { redirect } from "next/navigation";
import { isAuthConfigured, userClient } from "@/lib/supabase";
import { headers } from "next/headers";

async function signIn(fd: FormData) {
  "use server";
  const sb = await userClient();
  const email = String(fd.get("email") ?? ""), password = String(fd.get("password") ?? "");
  if (password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) redirect(`/login?e=${encodeURIComponent(error.message)}`);
    redirect("/");
  }
  const origin = (await headers()).get("origin") ?? "";
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: false } });
  redirect(error ? `/login?e=${encodeURIComponent(error.message)}` : "/login?sent=1");
}

export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string; sent?: string }> }) {
  const { e, sent } = await searchParams;
  if (!isAuthConfigured()) redirect("/");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--navy)] p-4">
      <form action={signIn} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span></div>
        {e && <div className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{e}</div>}
        {sent && <div className="rounded-lg bg-green-50 p-2 text-sm text-[var(--good)]">✓ Check your email</div>}
        <input name="email" type="email" required placeholder="Email" className="input" autoComplete="email" />
        <input name="password" type="password" placeholder="Password (or leave empty for email link)" className="input" autoComplete="current-password" />
        <button className="btn w-full">Sign in</button>
        <div className="flex justify-between text-xs text-slate-600"><a href="/setup">First time? Set up DriverIQ</a><a href="/setup?reset=1">Forgot password?</a></div>
      </form>
    </div>
  );
}
