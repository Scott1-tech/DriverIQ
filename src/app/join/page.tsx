import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isAuthConfigured, userClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";
const Password = z.string().min(10, "Password: at least 10 characters").max(72, "Password: at most 72 characters");

async function join(token: string, fd: FormData) {
  "use server";
  const fail = (m: string): never => redirect(`/join?t=${encodeURIComponent(token)}&e=${encodeURIComponent(m)}`);
  const password = Password.safeParse(fd.get("password"));
  if (!password.success) return fail(password.error.issues[0].message);
  let email = "", problem: string | undefined;
  try { email = await (await import("@/db/team")).acceptToken(token, password.data); } catch (e) { problem = (e as Error).message; }
  if (problem) fail(problem);
  const { error } = await (await userClient()).auth.signInWithPassword({ email, password: password.data });
  if (error) redirect(`/login?e=${encodeURIComponent("Password saved. Sign in with it now.")}`);
  revalidatePath("/", "layout");
  redirect("/");
}

/** Opening the link changes nothing (chat apps open links to preview them). Only the button uses it up. */
export default async function Join({ searchParams }: { searchParams: Promise<{ t?: string; e?: string }> }) {
  const { t = "", e } = await searchParams;
  if (!isAuthConfigured()) redirect("/");
  const who = await (await import("@/db/team")).readToken(t);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[var(--navy)] p-4">
      {who ? (
        <form action={join.bind(null, t)} className="card w-full max-w-sm space-y-4 p-6">
          <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span> · welcome</div>
          <p className="text-sm text-slate-600">Choose a password. You will sign in with it from now on.</p>
          {e && <div role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-[var(--act)]">{e}</div>}
          <label className="block text-sm font-medium">Your email<input name="email" type="email" value={who.email} readOnly className="input mt-1 bg-slate-50" autoComplete="username" /></label>
          <label className="block text-sm font-medium">New password<input name="password" type="password" required minLength={10} maxLength={72} placeholder="10 characters or more" className="input mt-1" autoComplete="new-password" /></label>
          <button className="btn w-full">Save and sign in</button>
        </form>
      ) : (
        <div className="card w-full max-w-sm space-y-4 p-6">
          <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span></div>
          <p className="text-sm">This link was already used or has expired. Ask your admin for a new one.</p>
          <a href="/login" className="btn w-full text-center">Sign in</a>
        </div>
      )}
    </div>
  );
}
