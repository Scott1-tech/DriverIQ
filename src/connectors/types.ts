import type { CompanyId } from "@/domain/types";
import type { CanonicalEvent, ConnectorHealth, RawRecord, SourceId, SyncContext } from "@/domain/pipeline-types";
export type { CanonicalEvent, ConnectorHealth, RawRecord, SourceId, SyncContext };
export const now = () => new Date().toISOString();
export interface Connector {
  source: SourceId;
  /** True when the keys this source needs are present. */
  isConfigured(): boolean;
  /** Companies this source has access for. One token = one company; never copy one company's records to all five. Omit = all. */
  companies?(): CompanyId[];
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
