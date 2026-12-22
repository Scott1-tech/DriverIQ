/** Driver matching chain (section 9). Pure. */
export interface DriverRef { id: string; name: string; cdl?: string; cdlState?: string; sourceIds: Record<string, string>; /** Last day, for a driver who left. */ leftOn?: string }
export interface IncomingRecord {
  source: string; sourceDriverId?: string; cdl?: string; cdlState?: string;
  unitId?: string; at?: string; name?: string; reportNumberFound?: string;
}
export interface Assignment { driverId: string; unitId: string; from: string; to: string; hosLoggedIn: boolean }
export type MatchOutcome = { driverId?: string; method: string; confidence: number; decision: "auto" | "review" | "unmatched" };

export function trigrams(s: string): Set<string> {
  const t = `  ${s.toLowerCase().replace(/[^a-z0-9 ]/g, "")} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}
export function similarity(a: string, b: string): number {
  const A = trigrams(a), B = trigrams(b);
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter || 1);
}

const decide = (c: number): MatchOutcome["decision"] => (c >= 0.95 ? "auto" : c >= 0.7 ? "review" : "unmatched");

/** `assignments` is required on purpose: without it truck + time matching is silently skipped. Pass [] only when no Samsara data exists. */
export function matchRecord(r: IncomingRecord, { drivers, assignments, reportOwners = {} }: { drivers: DriverRef[]; assignments: Assignment[]; reportOwners?: Record<string, string> }): MatchOutcome {
  if (r.sourceDriverId) {
    const d = drivers.find((d) => d.sourceIds[r.source] === r.sourceDriverId);
    if (d) return { driverId: d.id, method: "source_id", confidence: 1, decision: "auto" };
  }
  if (r.cdl && r.cdlState) {
    const d = drivers.find((d) => d.cdl === r.cdl && d.cdlState === r.cdlState);
    if (d) return { driverId: d.id, method: "cdl_state", confidence: 1, decision: "auto" };
  }
  if (r.unitId && r.at) {
    const t = Date.parse(r.at);
    const hits = assignments.filter((a) => a.unitId === r.unitId && Date.parse(a.from) <= t && t <= Date.parse(a.to));
    const logged = hits.filter((h) => h.hosLoggedIn);
    const pool = logged.length ? logged : hits;
    const ids = [...new Set(pool.map((h) => h.driverId))];
    if (ids.length === 1) return { driverId: ids[0], method: "truck_time", confidence: logged.length ? 0.95 : 0.9, decision: decide(logged.length ? 0.95 : 0.9) };
    if (ids.length > 1) return { method: "truck_time_team", confidence: 0.9, decision: "review" }; // team truck unclear → person
  }
  if (r.reportNumberFound && reportOwners[r.reportNumberFound]) {
    return { driverId: reportOwners[r.reportNumberFound], method: "report_number", confidence: 0.95, decision: "auto" };
  }
  if (r.name) {
    // A name alone never points at someone who had already left. An id or CDL still does: that is exact.
    const scored = drivers.filter((d) => !d.leftOn || !r.at || r.at.slice(0, 10) <= d.leftOn).map((d) => ({ d, s: similarity(r.name!, d.name) })).sort((a, b) => b.s - a.s);
    if (!scored.length) return { method: "none", confidence: 0, decision: "unmatched" };
    const conf = Math.round((0.6 + 0.3 * scored[0].s) * 100) / 100; // 0.60–0.90
    if (scored[0].s < 0.3) return { method: "fuzzy", confidence: 0, decision: "unmatched" };
    const close = scored[1] && 0.6 + 0.3 * scored[1].s >= conf - 0.05;
    return { driverId: scored[0].d.id, method: "fuzzy", confidence: conf, decision: close ? "review" : decide(conf) };
  }
  return { method: "none", confidence: 0, decision: "unmatched" };
}
