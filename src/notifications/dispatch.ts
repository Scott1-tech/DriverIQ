import "server-only";
import { escalations, route, type AlertLike, type Recipient } from "@/domain/notify";
import { serviceDb } from "@/db/repo";

export async function loadRecipients(): Promise<Recipient[]> {
  const db = serviceDb();
  const [{ data: m }, { data: prefs }] = await Promise.all([db.from("memberships").select("user_id, company_id, role"), db.from("notification_prefs").select("user_id, company_id, is_manager")]);
  const mgr = new Set((prefs ?? []).filter((x) => x.is_manager).map((x) => `${x.user_id}|${x.company_id}`));
  return (m ?? []).map((r) => ({ userId: r.user_id, company: r.company_id, role: r.role, isManager: mgr.has(`${r.user_id}|${r.company_id}`) || r.role === "admin" }));
}

/** Records each in-app delivery once and flags escalated alerts. Returns counts. */
export async function dispatchAll(alerts: AlertLike[], now: string) {
  const db = serviceDb();
  const people = await loadRecipients();
  let delivered = 0, escalated = 0;
  for (const a of alerts) {
    const ds = [...route(a, people), ...escalations(a, people, now)];
    if (!ds.length) continue;
    const { data } = await db.from("alert_deliveries").upsert(
      ds.map((d) => ({ alert_id: a.id, company_id: a.companyId, channel: d.channel, recipient: d.recipient, kind: d.kind, status: "delivered" })),
      { onConflict: "alert_id,channel,recipient,kind", ignoreDuplicates: true },
    ).select("kind");
    delivered += data?.length ?? 0;
    if (ds.some((d) => d.kind === "escalation")) { await db.from("alerts").update({ escalated_at: now }).eq("id", a.id).is("escalated_at", null); escalated++; }
  }
  return { delivered, escalated };
}
