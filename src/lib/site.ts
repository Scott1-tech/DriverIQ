import "server-only";
import { headers } from "next/headers";

/** Always the main address: links to a single deployment stop working or ask for a Vercel login. */
export async function siteUrl(): Promise<string> {
  const h = await headers();
  return process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : (h.get("origin") ?? `https://${h.get("host")}`);
}
