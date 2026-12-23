import type { CompanyId, FleetEvent, IsoDateTime } from "./types";

/** What a visitor without sign-in may see of one FMCSA record. There is no field for a driver, truck or decision, so none can leak. */
export interface PublicRecord {
  companyId: CompanyId; type: "inspection" | "violation"; reportNumber: string; occurredAt: IsoDateTime;
  state?: string; code?: string; severity?: number; level?: number; oos: boolean; clean: boolean;
}
type Row = Pick<FleetEvent, "companyId" | "type" | "code" | "source" | "externalRef" | "occurredAt" | "state" | "status" | "attributes">;

/** Keeps only FMCSA inspections and violations (FMCSA publishes these itself) and copies named fields one by one: anything new stays private. */
export function publicRecords(events: Row[], active?: string[]): PublicRecord[] {
  return events.flatMap((e) => {
    if (e.source !== "fmcsa" || (e.type !== "inspection" && e.type !== "violation")) return [];
    if (e.status === "voided" || e.attributes.dispute === "won" || (active?.length && !active.includes(e.companyId))) return [];
    return [{ companyId: e.companyId, type: e.type, reportNumber: e.externalRef, occurredAt: e.occurredAt, state: e.state, code: e.code,
      severity: e.attributes.severity, level: e.attributes.level, oos: !!e.attributes.oos, clean: e.type === "inspection" && !e.attributes.violationCount }];
  });
}
