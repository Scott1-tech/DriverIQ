/** Contract shared by connectors, storage (db) and jobs. Lives in the domain so storage never depends on connectors. */
import type { CompanyId, FleetEvent } from "./types";
export type SourceId = "samsara" | "datatruck" | "fmcsa" | "sambasafety" | "claims_sheet" | "documents";
export interface RawRecord { source: SourceId; externalId: string; companyId: CompanyId; payload: unknown; fetchedAt: string }
export interface SyncContext { companyId: CompanyId; cursor?: string; since?: string; fetch?: typeof fetch; saveCursor?: (c: string) => Promise<void> }
export type CanonicalEvent = Omit<FleetEvent, "id" | "status"> & { status?: FleetEvent["status"] };
export interface ConnectorHealth { ok: boolean; configured: boolean; detail: string; checkedAt: string }
