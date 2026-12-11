/**
 * DataTruck connector (read-only). DataTruck has no public API docs; the exact paths
 * come from DataTruck support. Base URL and paths are env-driven so nothing is hard-coded.
 *   DATATRUCK_API_TOKEN  – secret (Vercel env only)
 *   DATATRUCK_BASE_URL   – e.g. https://<tenant>.datatruck.io/api  (tenant "premier")
 *   DATATRUCK_AUTH_SCHEME – "Bearer" (default) | "Token" | "header:<Header-Name>"
 */
import type { CompanyId } from "@/domain/types";
import { getJson } from "./http";
import { type CanonicalEvent, type Connector, type RawRecord, type SyncContext, now } from "./types";

export const DATATRUCK_PATHS = { drivers: "/drivers", trucks: "/trucks", loads: "/loads" } as const;

export function authHeaders(token: string, scheme = "Bearer"): Record<string, string> {
  if (scheme.startsWith("header:")) return { [scheme.slice(7)]: token };
  return { Authorization: `${scheme} ${token}` };
}

interface DtLoad { id: string | number; driver_id?: string | number; truck_id?: string | number; status?: string;
  delivery_appointment?: string; delivery_actual?: string; refused?: boolean; refusal_reason_approved?: boolean; late_cause?: string }

/** Pure: a DataTruck load → late-load / refusal events. Late = actual after appointment (+15 min grace). */
export function normalizeLoad(company: CompanyId, l: DtLoad): CanonicalEvent[] {
  const base = { companyId: company, source: "datatruck" as const, externalRef: `LD-${l.id}`, status: "unmatched" as const };
  const matchHints = { sourceDriverId: l.driver_id == null ? undefined : String(l.driver_id), unitNumber: l.truck_id == null ? undefined : String(l.truck_id) };
  const out: CanonicalEvent[] = [];
  if (l.refused) out.push({ ...base, type: "refusal", occurredAt: new Date(l.delivery_appointment ?? Date.now()).toISOString(), attributes: { matchHints, approvedReason: !!l.refusal_reason_approved, title: "Refused load" } });
  if (l.delivery_appointment && l.delivery_actual && Date.parse(l.delivery_actual) - Date.parse(l.delivery_appointment) > 15 * 60_000) {
    const cause = ["driver", "shipper_receiver", "breakdown", "weather", "dispatch"].includes(l.late_cause ?? "") ? (l.late_cause as never) : undefined;
    out.push({ ...base, type: "load", occurredAt: new Date(l.delivery_actual).toISOString(), attributes: { matchHints, late: true, lateCause: cause, title: "Late load" } }); // no cause → review queue
  }
  return out;
}

export const datatruck: Connector = {
  source: "datatruck",
  configured: () => !!(process.env.DATATRUCK_API_TOKEN && process.env.DATATRUCK_BASE_URL),
  async *pull(ctx: SyncContext): AsyncIterable<RawRecord> {
    const f = ctx.fetch ?? fetch;
    const h = authHeaders(process.env.DATATRUCK_API_TOKEN!, process.env.DATATRUCK_AUTH_SCHEME);
    let page = Number(ctx.cursor ?? 1);
    for (;;) {
      const qs = new URLSearchParams({ page: String(page), ...(ctx.since ? { updated_since: ctx.since } : {}) });
      const json = await getJson<{ data?: DtLoad[]; results?: DtLoad[] } | DtLoad[]>(`${process.env.DATATRUCK_BASE_URL}${DATATRUCK_PATHS.loads}?${qs}`, { headers: h }, f);
      const rows = Array.isArray(json) ? json : json.data ?? json.results ?? [];
      for (const r of rows) yield { source: "datatruck", externalId: String(r.id), companyId: ctx.companyId, payload: r, fetchedAt: now() };
      await ctx.saveCursor?.(String(++page));
      if (!rows.length) return;
    }
  },
  normalize: (raw) => normalizeLoad(raw.companyId, raw.payload as DtLoad),
  async health() {
    if (!this.configured()) return { ok: false, configured: false, detail: "Add DATATRUCK_API_TOKEN + DATATRUCK_BASE_URL", checkedAt: now() };
    try {
      await getJson(`${process.env.DATATRUCK_BASE_URL}${DATATRUCK_PATHS.drivers}?page=1`, { headers: authHeaders(process.env.DATATRUCK_API_TOKEN!, process.env.DATATRUCK_AUTH_SCHEME) });
      return { ok: true, configured: true, detail: "Reachable", checkedAt: now() };
    } catch (e) { return { ok: false, configured: true, detail: (e as Error).message, checkedAt: now() }; }
  },
};
