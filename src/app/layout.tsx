import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { LiveRefresh } from "@/components/LiveRefresh";
import { loadLayoutContext } from "@/data/session";
import { ROLE_LABEL } from "@/data/state";
import { canManageTeam } from "@/domain/team";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "DriverIQ", description: "Driver safety and performance", manifest: "/manifest.webmanifest" };
export const viewport: Viewport = { themeColor: "#0f1e3d", width: "device-width", initialScale: 1 };

function SetupNeeded({ message }: { message: string }) {
  const missingTables = /relation|does not exist|schema cache|Could not find the table/i.test(message);
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="card max-w-lg space-y-3 p-6">
        <div className="text-2xl font-extrabold">Driver<span className="text-sky-600">IQ</span> · setup</div>
        {missingTables ? (
          <p className="text-sm">Database is empty. <a href="/setup" className="font-semibold text-sky-700">Run first setup →</a></p>
        ) : /membership/i.test(message) ? (
          <p className="text-sm">You are signed in, but this account has no company access. Ask your admin to add you. Are you the owner? <a href="/setup?reset=1" className="font-semibold text-sky-700">Fix it with your setup code →</a></p>
        ) : (
          <p className="text-sm">Could not load data.</p>
        )}
        <pre className="overflow-x-auto rounded-lg bg-slate-50 p-2 text-xs text-slate-500">{message}</pre>
        <div className="flex gap-2"><a href="/" className="btn">Reload</a><form action={signOut}><button className="btn btn-ghost">Sign out</button></form></div>
      </div>
    </div>
  );
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const ctx = await loadLayoutContext();
  if (ctx.kind !== "ok") {
    const own = ["/setup", "/join", "/login", "/status"].includes((await headers()).get("x-diq-path") ?? "");
    return (
      <html lang="en">
        <body>{ctx.kind === "signed_out" || own ? children : <SetupNeeded message={ctx.message} />}</body>
      </html>
    );
  }
  const { model, state, user } = ctx;
  const review = model.events.filter((e) => e.status === "needs_review" || e.status === "unmatched").length
    + model.verified.filter((e) => (e.type === "accident" && e.attributes.fault === "pending") || (e.type === "load" && e.attributes.late && !e.attributes.lateCause) || (e.type === "violation" && e.attributes.dispute === "open")).length;
  return (
    <html lang="en">
      <body className="lg:flex">
        <Nav alertCount={model.alerts.filter((a) => a.urgency === "act_now").length} reviewCount={review} roleLabel={ROLE_LABEL[state.role]} admin={canManageTeam(user)} />
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
        <LiveRefresh />
      </body>
    </html>
  );
}
