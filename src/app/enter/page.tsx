import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isAuthConfigured, userClient } from "@/lib/supabase";
import { Enter } from "./Enter";

export const dynamic = "force-dynamic";
// No manifest here: with one, "Add to Home Screen" would save the start page instead of this link.
export const metadata: Metadata = { title: "DriverIQ", manifest: null, robots: { index: false } };

export default async function EnterPage() {
  if (!isAuthConfigured()) redirect("/");
  const signedIn = !!(await (await userClient()).auth.getUser()).data.user;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[var(--navy)] p-4">
      <div className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span></div>
        <Enter signedIn={signedIn} />
      </div>
    </div>
  );
}
