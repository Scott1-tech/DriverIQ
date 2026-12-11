import { authorizedCron, appBase, refreshAlerts } from "@/notifications/system";
import { loadPrefs } from "@/notifications/dispatch";
import { sendEmail } from "@/notifications/send";
import { isDigestHour, templates } from "@/domain/notify";
import { dbConfigured, serviceDb } from "@/db/repo";

export const maxDuration = 300;
/** Hourly; sends THIS WEEK digest to each recipient whose local time is 07:00. */
export async function GET(req: Request) {
  if (!authorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  if (!dbConfigured()) return Response.json({ skipped: "no database" });
  const now = new Date();
  const open = (await refreshAlerts()).filter((a) => a.urgency === "this_week");
  const prefs = (await loadPrefs()).filter((p) => p.urgency === "digest" && p.email && p.emailTo && isDigestHour(now, p.tz ?? "America/Chicago"));
  const byRecipient = new Map<string, Set<string>>();
  for (const p of prefs) (byRecipient.get(p.emailTo!) ?? byRecipient.set(p.emailTo!, new Set()).get(p.emailTo!)!).add(p.company);
  const day = now.toISOString().slice(0, 10);
  let sent = 0;
  for (const [to, companies] of byRecipient) {
    const list = open.filter((a) => companies.has(a.companyId));
    if (!list.length) continue;
    const key = `digest-${day}`;
    const { data: prior } = await serviceDb().from("alert_deliveries").select("id").match({ alert_id: list[0].id, channel: "email", recipient: to, kind: key }).maybeSingle();
    if (prior) continue;
    let status = "sent", error: string | null = null, provider_id: string | null = null;
    try { provider_id = await sendEmail(to, `DriverIQ · ${list.length} this week`, templates.digestHtml(list, appBase())); sent++; } catch (e) { status = "failed"; error = (e as Error).message; }
    await serviceDb().from("alert_deliveries").insert({ alert_id: list[0].id, company_id: list[0].companyId, channel: "email", recipient: to, kind: key, status, provider_id, error });
  }
  return Response.json({ recipients: byRecipient.size, sent });
}
