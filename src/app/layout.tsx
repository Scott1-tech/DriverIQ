import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { LiveRefresh } from "@/components/LiveRefresh";
import { load } from "@/data/session";
import { ROLE_LABEL } from "@/data/state";

export const metadata: Metadata = { title: "DriverIQ", description: "Driver safety and performance", manifest: "/manifest.webmanifest" };
export const viewport: Viewport = { themeColor: "#0f1e3d", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { model, state } = await load();
  const review = model.events.filter((e) => e.status === "needs_review" || e.status === "unmatched").length
    + model.verified.filter((e) => (e.type === "accident" && e.attributes.fault === "pending") || (e.type === "load" && e.attributes.late && !e.attributes.lateCause) || (e.type === "violation" && e.attributes.dispute === "open")).length;
  return (
    <html lang="en">
      <body className="lg:flex">
        <Nav alertCount={model.alerts.filter((a) => a.urgency === "act_now").length} reviewCount={review} roleLabel={ROLE_LABEL[state.role]} />
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
        <LiveRefresh />
      </body>
    </html>
  );
}
