import type { CompanyId, FleetEvent } from "@/domain/types";
export type SourceId = "samsara" | "datatruck" | "fmcsa" | "sambasafety" | "claims_sheet" | "documents";
export interface RawRecord { source: SourceId; externalId: string; companyId: CompanyId; payload: unknown; fetchedAt: string }
export interface SyncContext { companyId: CompanyId; cursor?: string; since?: string; fetch?: typeof fetch; saveCursor?: (c: string) => Promise<void> }
export type CanonicalEvent = Omit<FleetEvent, "id" | "status"> & { status?: FleetEvent["status"] };
export interface ConnectorHealth { ok: boolean; configured: boolean; detail: string; checkedAt: string }
export interface Connector {
  source: SourceId;
  /** True when the keys this source needs are present. */
  isConfigured(): boolean;
  /** Read-only pull; resumes from `ctx.cursor` and calls `ctx.saveCursor` after every page. */
  pull(ctx: SyncContext): AsyncIterable<RawRecord>;
  /** Webhook sources only: checks the signature FIRST, then returns the records. Throws `WebhookSignatureError` on a bad signature. */
  verifyWebhook?(req: Request): Promise<RawRecord[]>;
  /** Pure. **Throws** when the payload is invalid; the caller stores the raw record as quarantined and moves on. */
  normalize(raw: RawRecord): CanonicalEvent[];
  /** Feeds the Connections page. Never throws. */
  health(): Promise<ConnectorHealth>;
}
export class WebhookSignatureError extends Error {}
export const now = () => new Date().toISOString();
