/** Pure: decide what happens to an unmatched event (match → verify). */
import type { DIQEvent } from "./types";
import { matchRecord, type Assignment, type DriverRef } from "./matching";

export interface UnitRef { id: string; number: string; vin?: string; plate?: string }
export interface MatchUpdate { id: string; driverId?: string; unitId?: string; method: string; confidence: number; status: DIQEvent["status"] }

export function resolveEvent(e: DIQEvent, drivers: DriverRef[], units: UnitRef[], assignments: Assignment[], reportOwners: Record<string, string> = {}): MatchUpdate {
  const h = e.attributes.matchHints ?? {};
  const unit = e.unitId ? units.find((u) => u.id === e.unitId)
    : units.find((u) => (h.vin && u.vin === h.vin) || (h.plate && u.plate === h.plate) || (h.unitNumber && u.number === h.unitNumber));
  const m = matchRecord({ source: e.source, sourceDriverId: h.sourceDriverId, cdl: h.cdl, cdlState: h.cdlState, unitId: unit?.id, at: e.occurredAt, name: h.name, reportNumberFound: h.reportNumber }, drivers, assignments, reportOwners);
  const status: DIQEvent["status"] = m.decision === "auto" ? "verified" : m.decision === "review" ? "needs_review" : "unmatched";
  // A confident match only verifies *who*. Fault, cause codes and MVR verification are still frozen by the scoring rules until a person decides.
  return { id: e.id, driverId: m.driverId, unitId: unit?.id, method: m.method, confidence: m.confidence, status };
}
