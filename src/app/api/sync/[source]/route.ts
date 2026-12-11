import { CONNECTORS } from "@/connectors";
import { COMPANIES } from "@/domain/types";
import type { SourceId } from "@/connectors/types";

export const maxDuration = 300;

/** Scheduled pull. Protected by CRON_SECRET (Vercel sends it as a Bearer token). */
export async function GET(req: Request, { params }: { params: Promise<{ source: string }> }) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return new Response("Unauthorized", { status: 401 });
  const { source } = await params;
  const c = CONNECTORS[source as SourceId];
  if (!c) return Response.json({ error: "unknown source" }, { status: 404 });
  if (!c.configured()) return Response.json({ source, skipped: "not configured" });
  const result: Record<string, { raw: number; events: number; quarantined: number; error?: string }> = {};
  for (const companyId of COMPANIES) {
    const r = (result[companyId] = { raw: 0, events: 0, quarantined: 0 } as (typeof result)[string]);
    try {
      for await (const raw of c.pull({ companyId })) {
        r.raw++;
        try { r.events += c.normalize(raw).length; } catch { r.quarantined++; }
        // TODO(phase 5 DB): upsert raw_records (source+externalId+hash) and events, then match → verify → score.
      }
    } catch (e) { r.error = (e as Error).message; }
  }
  return Response.json({ source, dryRun: true, result });
}
