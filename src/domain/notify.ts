/** Pure in-app alert routing (no email/SMS by decision). Text comes from fixed templates, never AI. */
export interface Recipient { userId: string; company: string; role: "admin" | "safety_manager" | "dispatcher" | "viewer"; isManager: boolean }
export interface AlertLike { id: string; companyId: string; urgency: "act_now" | "this_week"; title: string; big: string; unit: string; action: string; href: string; createdAt: string; doneAt?: string | null }
export interface Delivery { alertId: string; channel: "in_app"; recipient: string; kind: "first" | "escalation" }

export const ESCALATE_MS = 24 * 3_600_000;

/** Every member of the alert's company sees it in the app (viewers included, read-only). */
export function route(a: AlertLike, people: Recipient[]): Delivery[] {
  return people.filter((p) => p.company === a.companyId).map((p) => ({ alertId: a.id, channel: "in_app", recipient: p.userId, kind: "first" }));
}

/** ACT NOW untouched for 24 h → flagged "Escalated" in-app to the company's manager(s). */
export function escalations(a: AlertLike, people: Recipient[], now: string): Delivery[] {
  if (!isOverdue(a, now)) return [];
  return people.filter((p) => p.company === a.companyId && p.isManager).map((p) => ({ alertId: a.id, channel: "in_app", recipient: p.userId, kind: "escalation" }));
}
export const isOverdue = (a: Pick<AlertLike, "urgency" | "doneAt" | "createdAt">, now: string) =>
  a.urgency === "act_now" && !a.doneAt && Date.parse(now) - Date.parse(a.createdAt) >= ESCALATE_MS;
