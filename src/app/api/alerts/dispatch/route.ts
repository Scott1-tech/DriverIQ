import { authorizedCron, appBase, refreshAlerts } from "@/notifications/system";
import { dispatchAll } from "@/notifications/dispatch";
import { dbConfigured } from "@/db/repo";

export const maxDuration = 300;
/** Every 15 min: refresh alerts, send ACT NOW at once, escalate after 24 h. */
export async function GET(req: Request) {
  if (!authorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  if (!dbConfigured()) return Response.json({ skipped: "no database" });
  const open = await refreshAlerts();
  const sent = await dispatchAll(open, new Date().toISOString(), appBase());
  return Response.json({ open: open.length, sent });
}
