/**
 * Samsara connector (read-only token: Safety Events & Scores, Assignments, IFTA, Camera Media).
 *   SAMSARA_API_TOKEN, SAMSARA_WEBHOOK_SECRET (base64, from Webhooks 2.0), SAMSARA_COMPANY (which DriverIQ company the org belongs to)
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CompanyId, EventAttributes } from "@/domain/types";
import { getJson } from "./http";
import { type CanonicalEvent, type Connector, type RawRecord, type SyncContext, WebhookSignatureError, now } from "./types";

const API = "https://api.samsara.com";

interface SamsaraEvent {
  id: string; time: string; driver?: { id?: string; name?: string }; vehicle?: { id?: string; name?: string };
  behaviorLabels?: { label?: string; name?: string }[]; speedingMetadata?: { postedSpeedLimitMilesPerHour?: number; maxSpeedMilesPerHour?: number; durationMs?: number; zone?: string };
  coachingState?: string; location?: { address?: { state?: string } }; downloadForwardVideoUrl?: string;
}

const LABEL: Record<string, EventAttributes["behavior"]> = {
  speeding: "speeding", severespeeding: "speeding", harshbrake: "harsh_brake", harshbraking: "harsh_brake",
  followingdistance: "following", mobileusage: "phone", phoneusage: "phone", noseatbelt: "seatbelt", seatbelt: "seatbelt",
};

/** Pure: Samsara safety event → canonical event. Phone/seatbelt start unconfirmed (a reviewer must confirm). */
export function normalizeSafetyEvent(company: CompanyId, e: SamsaraEvent): CanonicalEvent[] {
  const label = (e.behaviorLabels ?? []).map((b) => (b.label ?? b.name ?? "").toLowerCase().replace(/[^a-z]/g, "")).find((l) => LABEL[l]);
  if (!label) return [];
  const behavior = LABEL[label];
  const a: EventAttributes = { behavior, title: { speeding: "Speeding", harsh_brake: "Harsh braking", following: "Following distance", phone: "Phone use", seatbelt: "No seatbelt" }[behavior!],
    matchHints: { sourceDriverId: e.driver?.id, unitNumber: e.vehicle?.name, name: e.driver?.name } };
  if (behavior === "speeding" && e.speedingMetadata) {
    const s = e.speedingMetadata;
    a.mphOver = Math.max(0, (s.maxSpeedMilesPerHour ?? 0) - (s.postedSpeedLimitMilesPerHour ?? 0));
    a.durationSec = Math.round((s.durationMs ?? 0) / 1000);
    if (s.zone === "work" || s.zone === "school") a.zone = s.zone;
  }
  if (behavior === "phone" || behavior === "seatbelt") a.reviewerConfirmed = e.coachingState === "coached" || e.coachingState === "reviewed";
  return [{ companyId: company, type: "safety_event", source: "samsara", externalRef: `sam-${e.id}`, proofUrl: e.downloadForwardVideoUrl, occurredAt: new Date(e.time).toISOString(), state: e.location?.address?.state?.slice(0, 2), status: "unmatched", attributes: a }];
}

/** Webhooks 2.0: HMAC-SHA256 over `v1:<timestamp>:<raw body>` with the base64-decoded secret; header `v1=<hex>`. Rejects >5 min old. */
export function verifySamsaraSignature(rawBody: string, timestamp: string | null, signature: string | null, secretB64: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!timestamp || !signature || !secretB64) return false;
  if (Math.abs(nowSec - Number(timestamp)) > 300) return false;
  const expected = "v1=" + createHmac("sha256", Buffer.from(secretB64, "base64")).update(`v1:${timestamp}:${rawBody}`).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const headers = () => ({ authorization: `Bearer ${process.env.SAMSARA_API_TOKEN}` });
export const samsaraCompany = () => (process.env.SAMSARA_COMPANY ?? "PTG") as CompanyId;

export const samsara: Connector = {
  source: "samsara",
  companies: () => [samsaraCompany()],
  isConfigured: () => !!process.env.SAMSARA_API_TOKEN,
  async *pull(ctx: SyncContext): AsyncIterable<RawRecord> {
    if (ctx.companyId !== samsaraCompany()) return; // one Samsara org → one company (add more tokens per company later)
    const f = ctx.fetch ?? fetch;
    let after = ctx.cursor;
    const start = ctx.since ?? new Date(Date.now() - 36 * 30 * 86_400_000).toISOString();
    for (;;) {
      const qs = new URLSearchParams({ startTime: start, ...(after ? { after } : {}) });
      const j = await getJson<{ data?: SamsaraEvent[]; pagination?: { endCursor?: string; hasNextPage?: boolean } }>(`${API}/safety-events/stream?${qs}`, { headers: headers() }, f);
      for (const e of j.data ?? []) yield { source: "samsara", externalId: e.id, companyId: ctx.companyId, payload: e, fetchedAt: now() };
      after = j.pagination?.endCursor;
      if (after) await ctx.saveCursor?.(after);
      if (!j.pagination?.hasNextPage) return;
      await new Promise((r) => setTimeout(r, 220)); // stay under 5 req/s
    }
  },
  async verifyWebhook(req: Request): Promise<RawRecord[]> {
    const body = await req.text();
    if (!verifySamsaraSignature(body, req.headers.get("x-samsara-timestamp"), req.headers.get("x-samsara-signature"), process.env.SAMSARA_WEBHOOK_SECRET ?? ""))
      throw new WebhookSignatureError("Bad Samsara signature");
    const msg = JSON.parse(body) as { eventId?: string; data?: unknown };
    const payload = (msg.data ?? msg) as { id?: string };
    return [{ source: "samsara", externalId: payload.id ?? msg.eventId ?? crypto.randomUUID(), companyId: samsaraCompany(), payload, fetchedAt: now() }];
  },
  normalize: (raw) => normalizeSafetyEvent(raw.companyId, raw.payload as SamsaraEvent),
  async health() {
    if (!this.isConfigured()) return { ok: false, configured: false, detail: "Add SAMSARA_API_TOKEN", checkedAt: now() };
    try { await getJson(`${API}/fleet/drivers?limit=1`, { headers: headers() }); return { ok: true, configured: true, detail: "Reachable", checkedAt: now() }; }
    catch (e) { return { ok: false, configured: true, detail: (e as Error).message, checkedAt: now() }; }
  },
};
