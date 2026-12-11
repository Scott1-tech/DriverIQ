/** Pure alert routing + fixed templates (never AI). */
export type Channel = "in_app" | "push" | "email" | "sms";
export interface Pref { userId: string; company: string; urgency: "act_now" | "this_week" | "digest"; inApp: boolean; email: boolean; sms: boolean; push: boolean; emailTo?: string; phoneTo?: string; isManager: boolean; tz?: string }
export interface AlertLike { id: string; companyId: string; urgency: "act_now" | "this_week"; title: string; big: string; unit: string; action: string; href: string; createdAt: string; doneAt?: string | null }
export interface Delivery { alertId: string; channel: Channel; recipient: string; kind: "first" | "escalation" }

const ESCALATE_MS = 24 * 3_600_000;

/** ACT NOW: in-app + push + SMS immediately (quiet hours ignored). THIS WEEK: in-app + push now; email goes in the 07:00 digest. */
export function route(a: AlertLike, prefs: Pref[]): Delivery[] {
  const out: Delivery[] = [];
  for (const p of prefs.filter((p) => p.company === a.companyId && p.urgency === a.urgency)) {
    if (p.inApp) out.push({ alertId: a.id, channel: "in_app", recipient: p.userId, kind: "first" });
    if (p.push) out.push({ alertId: a.id, channel: "push", recipient: p.userId, kind: "first" });
    if (a.urgency === "act_now") {
      if (p.sms && p.phoneTo) out.push({ alertId: a.id, channel: "sms", recipient: p.phoneTo, kind: "first" });
      if (p.email && p.emailTo) out.push({ alertId: a.id, channel: "email", recipient: p.emailTo, kind: "first" });
    }
  }
  return out;
}

/** ACT NOW not done within 24 h → manager by SMS + email. */
export function escalations(a: AlertLike, prefs: Pref[], now: string): Delivery[] {
  if (a.urgency !== "act_now" || a.doneAt || Date.parse(now) - Date.parse(a.createdAt) < ESCALATE_MS) return [];
  return prefs.filter((p) => p.company === a.companyId && p.isManager && p.urgency === "act_now").flatMap((p) => [
    ...(p.phoneTo ? [{ alertId: a.id, channel: "sms" as const, recipient: p.phoneTo, kind: "escalation" as const }] : []),
    ...(p.emailTo ? [{ alertId: a.id, channel: "email" as const, recipient: p.emailTo, kind: "escalation" as const }] : []),
  ]);
}

/** Is it 07:00 (hour) in the recipient's timezone? */
export const isDigestHour = (now: Date, tz: string, hour = 7) => Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(now)) === hour;

export const templates = {
  sms: (a: AlertLike, base: string, esc = false) => `${esc ? "ESCALATED · " : ""}DriverIQ ${a.urgency === "act_now" ? "ACT NOW" : "THIS WEEK"}: ${a.title} – ${a.big} ${a.unit}. ${base}${a.href}`.slice(0, 300),
  emailSubject: (a: AlertLike, esc = false) => `${esc ? "[Escalated] " : ""}${a.urgency === "act_now" ? "ACT NOW" : "This week"} · ${a.title}`,
  emailHtml: (a: AlertLike, base: string) => `<div style="font-family:Inter,Arial,sans-serif"><h2 style="margin:0 0 8px">${esc(a.title)}</h2><div style="font-size:32px;font-weight:800">${esc(a.big)}</div><div style="color:#64748b">${esc(a.unit)}</div><p><a href="${base}${a.href}" style="background:#0f1e3d;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${esc(a.action)}</a></p></div>`,
  digestHtml: (alerts: AlertLike[], base: string) => `<div style="font-family:Inter,Arial,sans-serif"><h2>DriverIQ · this week (${alerts.length})</h2><table cellpadding="6">${alerts.map((a) => `<tr><td><b>${esc(a.title)}</b></td><td>${esc(a.big)} ${esc(a.unit)}</td><td><a href="${base}${a.href}">${esc(a.action)}</a></td></tr>`).join("")}</table></div>`,
};
function esc(s: string) { return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!); }
