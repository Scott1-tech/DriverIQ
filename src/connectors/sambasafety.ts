/**
 * SambaSafety connector. OAuth2 client-credentials: client id + secret → bearer token.
 * DOT/MC numbers are NOT enough; SambaSafety issues API credentials per customer account.
 *   SAMBASAFETY_CLIENT_ID / SAMBASAFETY_CLIENT_SECRET / SAMBASAFETY_API_KEY (if your account uses one)
 *   SAMBASAFETY_BASE_URL (sandbox vs production, from SambaSafety)
 */
import type { CompanyId } from "@/domain/types";
import { getJson } from "./http";
import { type CanonicalEvent, type Connector, type RawRecord, type SyncContext, now } from "./types";

let cached: { token: string; exp: number } | null = null;
export async function sambaToken(f: typeof fetch = fetch): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const res = await f(`${process.env.SAMBASAFETY_BASE_URL}/oauth2/v1/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from(`${process.env.SAMBASAFETY_CLIENT_ID}:${process.env.SAMBASAFETY_CLIENT_SECRET}`).toString("base64")}`, ...(process.env.SAMBASAFETY_API_KEY ? { "x-api-key": process.env.SAMBASAFETY_API_KEY } : {}) },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`SambaSafety token → ${res.status}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

interface MvrViolation { id: string; licenseNumber?: string; licenseState?: string; violationDate: string; description?: string; severity?: string; acdCode?: string }
const MAJOR = /DUI|DWI|reckless|leaving the scene|suspen|revok|felony|A2\d|B0\d/i;

/** Pure: MVR violation → mvr_item event. "Verified" stays false until a person confirms (rule 1 + table). */
export function normalizeMvr(company: CompanyId, v: MvrViolation): CanonicalEvent {
  const major = v.severity ? /major|serious/i.test(v.severity) : MAJOR.test(`${v.description} ${v.acdCode}`);
  return { companyId: company, type: "mvr_item", source: "sambasafety", externalRef: `MVR-${v.id}`, occurredAt: new Date(v.violationDate).toISOString(), status: "unmatched",
    attributes: { matchHints: { cdl: v.licenseNumber, cdlState: v.licenseState }, mvrSeverity: major ? "major" : "minor", mvrVerified: false, title: v.description ?? (major ? "MVR major" : "MVR minor") } };
}

export const sambasafety: Connector = {
  source: "sambasafety",
  companies: () => [(process.env.SAMBASAFETY_COMPANY ?? "PTG") as CompanyId],
  isConfigured: () => !!(process.env.SAMBASAFETY_CLIENT_ID && process.env.SAMBASAFETY_CLIENT_SECRET && process.env.SAMBASAFETY_BASE_URL),
  async *pull(ctx: SyncContext): AsyncIterable<RawRecord> {
    const f = ctx.fetch ?? fetch;
    const token = await sambaToken(f);
    const json = await getJson<{ items?: MvrViolation[] }>(`${process.env.SAMBASAFETY_BASE_URL}/monitoring/v1/activity?since=${ctx.since ?? ""}`, { headers: { authorization: `Bearer ${token}` } }, f);
    for (const v of json.items ?? []) yield { source: "sambasafety", externalId: v.id, companyId: ctx.companyId, payload: v, fetchedAt: now() };
  },
  normalize: (raw) => [normalizeMvr(raw.companyId, raw.payload as MvrViolation)],
  async health() {
    if (!this.isConfigured()) return { ok: false, configured: false, detail: "Needs SambaSafety API credentials", checkedAt: now() };
    try { await sambaToken(); return { ok: true, configured: true, detail: "Token OK", checkedAt: now() }; }
    catch (e) { return { ok: false, configured: true, detail: (e as Error).message, checkedAt: now() }; }
  },
};
