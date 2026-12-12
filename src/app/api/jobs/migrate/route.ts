import { authorizedCron } from "@/notifications/system";
import { isBootstrapConfigured, migrateDatabase } from "@/db/bootstrap";

export const maxDuration = 300;
/** Daily: apply any new migration files so the database never falls behind the code. */
export async function GET(req: Request) {
  if (!authorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  if (!isBootstrapConfigured()) return Response.json({ skipped: "no POSTGRES_URL" });
  try { return Response.json(await migrateDatabase()); }
  catch (e) { return Response.json({ error: (e as Error).message }, { status: 500 }); }
}
