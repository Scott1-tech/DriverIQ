import { CONNECTORS } from "@/connectors";
import { COMPANIES } from "@/domain/types";
import type { SourceId } from "@/connectors/types";
import { dbConfigured, getCursor, logRun, recordError, saveCursor, saveRaw, upsertEvents } from "@/db/repo";

export const maxDuration = 300;

/** Scheduled pull: fetch → store raw → normalize (failures quarantined) → store events (unmatched until matched). */
export async function GET(req: Request, { params }: { params: Promise<{ source: string }> }) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return new Response("Unauthorized", { status: 401 });
  const { source } = await params;
  const c = CONNECTORS[source as SourceId];
  if (!c) return Response.json({ error: "unknown source" }, { status: 404 });
  if (!c.configured()) return Response.json({ source, skipped: "not configured" });
  const persist = dbConfigured();
  const result: Record<string, { raw: number; events: number; quarantined: number; error?: string }> = {};
  for (const companyId of COMPANIES) {
    const r: (typeof result)[string] = (result[companyId] = { raw: 0, events: 0, quarantined: 0 });
    try {
      const cursor = persist ? await getCursor(source, companyId) : undefined;
      for await (const raw of c.pull({ companyId, cursor, saveCursor: persist ? (cur) => saveCursor(source, companyId, cur) : undefined })) {
        r.raw++;
        let events;
        try { events = c.normalize(raw); } catch (e) {
          r.quarantined++;
          if (persist) await saveRaw(raw, (e as Error).message);
          continue;
        }
        if (persist) r.events += await upsertEvents(raw, await saveRaw(raw), events);
        else r.events += events.length;
      }
    } catch (e) {
      r.error = (e as Error).message;
      if (persist) await recordError(source, companyId, r.error);
    }
    if (persist) await logRun({ source, company_id: companyId, raw_count: r.raw, event_count: r.events, quarantined: r.quarantined, error: r.error });
  }
  return Response.json({ source, persisted: persist, result });
}
