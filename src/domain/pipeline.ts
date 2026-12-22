/** Pure: decide what happens to an unmatched event (match → verify). */
import type { FleetEvent } from "./types";
import { matchRecord, type Assignment, type DriverRef } from "./matching";

const same = (a?: string, b?: string) => !!a && !!b && a.replace(/[\s-]/g, "").toUpperCase() === b.replace(/[\s-]/g, "").toUpperCase();
export interface UnitRef { id: string; number: string; vin?: string; plate?: string }
export interface MatchUpdate { id: string; driverId?: string; unitId?: string; method: string; confidence: number; status: FleetEvent["status"] }

export function resolveEvent(e: FleetEvent, drivers: DriverRef[], units: UnitRef[], assignments: Assignment[], { reportOwners = {}, truckFault = false }: { reportOwners?: Record<string, string>; truckFault?: boolean } = {}): MatchUpdate {
  const h = e.attributes.matchHints ?? {};
  const unit = e.unitId ? units.find((u) => u.id === e.unitId)
    : units.find((u) => (same(h.vin, u.vin)) || (same(h.plate, u.plate)) || (same(h.unitNumber, u.number)));
  const m = matchRecord({ source: e.source, sourceDriverId: h.sourceDriverId, cdl: h.cdl, cdlState: h.cdlState, unitId: unit?.id, at: e.occurredAt, name: h.name, reportNumberFound: h.reportNumber }, { drivers, assignments, reportOwners });
  const status: FleetEvent["status"] = m.decision === "auto" ? "verified" : m.decision === "review" ? "needs_review" : "unmatched";
  // A truck fault goes on the truck, so knowing the truck is enough; the driver stays empty and unaffected.
  if (truckFault && unit && status !== "verified") return { id: e.id, unitId: unit.id, method: "truck", confidence: 1, status: "verified" };
  // A confident match only verifies *who*. Fault, cause codes and MVR verification are still frozen by the scoring rules until a person decides.
  return { id: e.id, driverId: m.driverId, unitId: unit?.id, method: m.method, confidence: m.confidence, status };
}
