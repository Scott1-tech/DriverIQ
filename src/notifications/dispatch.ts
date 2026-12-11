import "server-only";
import { escalations, route, templates, type AlertLike, type Delivery, type Pref } from "@/domain/notify";
import { serviceDb } from "@/db/repo";
import { sendEmail, sendSms } from "./send";

export async function loadPrefs(): Promise<Pref[]> {
  const { data } = await serviceDb().from("notification_prefs").select("*");
  return (data ?? []).map((r) => ({ userId: r.user_id, company: r.company_id, urgency: r.urgency, inApp: r.in_app, email: r.email, sms: r.sms, push: r.push, emailTo: r.email_to ?? undefined, phoneTo: r.phone_to ?? undefined, isManager: r.is_manager, tz: r.timezone }));
}

/** Sends each delivery once (unique alert+channel+recipient+kind) and logs the result. */
export async function deliver(a: AlertLike, ds: Delivery[], base: string) {
  const db = serviceDb();
  let sent = 0;
  for (const d of ds) {
    const { data: prior } = await db.from("alert_deliveries").select("id").match({ alert_id: a.id, channel: d.channel, recipient: d.recipient, kind: d.kind }).maybeSingle();
    if (prior) continue;
    let status = "sent", provider_id: string | null = null, error: string | null = null;
    try {
      if (d.channel === "sms") provider_id = await sendSms(d.recipient, templates.sms(a, base, d.kind === "escalation"));
      else if (d.channel === "email") provider_id = await sendEmail(d.recipient, templates.emailSubject(a, d.kind === "escalation"), templates.emailHtml(a, base));
      else status = "queued"; // in-app via Realtime on the alerts table; push via Web Push (needs VAPID keys)
    } catch (e) { status = "failed"; error = (e as Error).message; }
    await db.from("alert_deliveries").insert({ alert_id: a.id, company_id: a.companyId, channel: d.channel, recipient: d.recipient, kind: d.kind, status, provider_id, error });
    if (status === "sent") sent++;
  }
  return sent;
}

export async function dispatchAll(alerts: AlertLike[], now: string, base: string) {
  const prefs = await loadPrefs();
  let sent = 0;
  for (const a of alerts) sent += await deliver(a, [...route(a, prefs), ...escalations(a, prefs, now)], base);
  return sent;
}
