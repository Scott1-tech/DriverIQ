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

/** Override with DATATRUCK_PATH_<NAME> env vars once DataTruck support confirms the real paths. */
export const DATATRUCK_PATHS = {
  drivers: process.env.DATATRUCK_PATH_DRIVERS ?? "/drivers",
  trucks: process.env.DATATRUCK_PATH_TRUCKS ?? "/trucks",
  loads: process.env.DATATRUCK_PATH_LOADS ?? "/loads",
  claims: process.env.DATATRUCK_PATH_CLAIMS ?? "/claims",
};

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

interface DtClaim { id: string | number; claim_number?: string; driver_id?: string | number; truck_id?: string | number; date?: string; incident_date?: string;
  type?: string; injury?: boolean; towaway?: boolean; preventable?: boolean | string | null; fault?: string; state?: string; amount?: number; status?: string }

/** Pure: a DataTruck claim → accident event. Fault stays "pending" unless DataTruck already records a decision; the safety manager decides in the Review queue. */
export function normalizeClaim(company: CompanyId, c: DtClaim): CanonicalEvent[] {
  const when = c.incident_date ?? c.date;
  if (!when) return [];
  const raw = String(c.fault ?? c.preventable ?? "").toLowerCase();
  const fault = raw === "true" || raw === "preventable" ? "preventable" : raw === "false" || raw.startsWith("non") ? "non_preventable" : "pending";
  return [{
    companyId: company, type: "accident", source: "datatruck", externalRef: `CLM-${c.claim_number ?? c.id}`, occurredAt: new Date(when).toISOString(),
    state: c.state?.slice(0, 2), status: "unmatched",
    attributes: { fault, injury: !!c.injury, towaway: !!c.towaway, title: c.towaway ? "Accident · towaway" : c.type ? `Claim · ${c.type}` : "Accident",
      matchHints: { sourceDriverId: c.driver_id == null ? undefined : String(c.driver_id), unitNumber: c.truck_id == null ? undefined : String(c.truck_id) } },
  }];
}

export const datatruck: Connector = {
  source: "datatruck",
  isConfigured: () => !!(process.env.DATATRUCK_API_TOKEN && process.env.DATATRUCK_BASE_URL),
  async *pull(ctx: SyncContext): AsyncIterable<RawRecord> {
    const f = ctx.fetch ?? fetch;
    const h = authHeaders(process.env.DATATRUCK_API_TOKEN!, process.env.DATATRUCK_AUTH_SCHEME);
    // Cursor format: "<resource>:<page>" so a resumed run continues where it stopped.
    const [startRes, startPage] = (ctx.cursor ?? "loads:1").split(":");
    const resources = ["loads", "claims"] as const;
    for (const res of resources.slice(Math.max(0, resources.indexOf(startRes as never)))) {
      let page = res === startRes ? Number(startPage) || 1 : 1;
      for (;;) {
        const qs = new URLSearchParams({ page: String(page), ...(ctx.since ? { updated_since: ctx.since } : {}) });
        const json = await getJson<{ data?: { id: string | number }[]; results?: { id: string | number }[] } | { id: string | number }[]>(`${process.env.DATATRUCK_BASE_URL}${DATATRUCK_PATHS[res]}?${qs}`, { headers: h }, f);
        const rows = Array.isArray(json) ? json : json.data ?? json.results ?? [];
        for (const r of rows) yield { source: "datatruck", externalId: `${res}:${r.id}`, companyId: ctx.companyId, payload: { kind: res, ...r }, fetchedAt: now() };
        await ctx.saveCursor?.(`${res}:${++page}`);
        if (!rows.length) break;
      }
    }
  },
  normalize: (raw) => {
    const p = raw.payload as { kind?: string };
    return p.kind === "claims" ? normalizeClaim(raw.companyId, p as DtClaim) : normalizeLoad(raw.companyId, p as DtLoad);
  },
  async health() {
    if (!this.isConfigured()) return { ok: false, configured: false, detail: "Add DATATRUCK_API_TOKEN + DATATRUCK_BASE_URL", checkedAt: now() };
    try {
      await getJson(`${process.env.DATATRUCK_BASE_URL}${DATATRUCK_PATHS.drivers}?page=1`, { headers: authHeaders(process.env.DATATRUCK_API_TOKEN!, process.env.DATATRUCK_AUTH_SCHEME) });
      return { ok: true, configured: true, detail: "Reachable", checkedAt: now() };
    } catch (e) { return { ok: false, configured: true, detail: (e as Error).message, checkedAt: now() }; }
  },
};
