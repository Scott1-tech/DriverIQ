import { currentUser } from "@/data/session";
import { can } from "@/domain/access";
import { CONNECTORS } from "@/connectors";
import { isDbConfigured, serviceDb } from "@/db/repo";
import type { SourceId } from "@/connectors/types";

/** Admin only: clear the 5-failure pause for a source by recording a successful marker run. */
export async function POST(_req: Request, { params }: { params: Promise<{ source: string }> }) {
  const { user } = await currentUser();
  if (!can.editSettings(user)) return new Response("Admin only", { status: 403 });
  const { source } = await params;
  if (!CONNECTORS[source as SourceId]) return Response.json({ error: "unknown source" }, { status: 404 });
  if (!isDbConfigured()) return Response.json({ skipped: "no database" });
  const rows = user.memberships.map((m) => ({ source, company_id: m.company, raw_count: 0, event_count: 0, quarantined: 0, error: null, finished_at: new Date().toISOString() }));
  await serviceDb().from("sync_runs").insert(rows);
  return Response.json({ resumed: source, companies: rows.length });
}
