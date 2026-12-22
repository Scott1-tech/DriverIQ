import { redirect } from "next/navigation";

/** Alerts are part of Today now. Old links and bookmarks keep working. */
export default async function Alerts({ searchParams }: { searchParams: Promise<{ k?: string; g?: string; co?: string }> }) {
  const { k, g, co } = await searchParams;
  const q = new URLSearchParams(Object.entries({ t: g ? "week" : undefined, k, g, co }).filter(([, v]) => v) as [string, string][]).toString();
  redirect(q ? `/?${q}` : "/");
}
