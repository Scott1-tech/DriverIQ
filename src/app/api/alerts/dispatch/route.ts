import { authorizedCron, refreshAlerts } from "@/notifications/system";
import { dispatchAll } from "@/notifications/dispatch";
import { isDbConfigured } from "@/db/repo";

export const maxDuration = 300;
/** Every 15 min: refresh alerts, log in-app delivery, flag ACT NOW items untouched for 24 h as escalated. */
export async function GET(req: Request) {
  if (!authorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  if (!isDbConfigured()) return Response.json({ skipped: "no database" });
  const open = await refreshAlerts();
  return Response.json({ open: open.length, ...(await dispatchAll(open, new Date().toISOString())) });
}
