import type { CompanyId, DIQEvent } from "@/domain/types";
export type SourceId = "samsara" | "datatruck" | "fmcsa" | "sambasafety" | "claims_sheet" | "documents";
export interface RawRecord { source: SourceId; externalId: string; companyId: CompanyId; payload: unknown; fetchedAt: string }
export interface SyncContext { companyId: CompanyId; cursor?: string; since?: string; fetch?: typeof fetch; saveCursor?: (c: string) => Promise<void> }
export type CanonicalEvent = Omit<DIQEvent, "id" | "status"> & { status?: DIQEvent["status"] };
export interface ConnectorHealth { ok: boolean; configured: boolean; detail: string; checkedAt: string }
export interface Connector {
  source: SourceId;
  configured(): boolean;
  pull(ctx: SyncContext): AsyncIterable<RawRecord>;
  normalize(raw: RawRecord): CanonicalEvent[]; // pure, tested with saved samples
  health(): Promise<ConnectorHealth>;
}
export const now = () => new Date().toISOString();
