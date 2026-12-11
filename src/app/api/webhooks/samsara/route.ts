import { samsara } from "@/connectors/samsara";
import { WebhookSignatureError } from "@/connectors/types";
import { isDbConfigured, saveRaw, upsertEvents } from "@/db/repo";
import { after } from "next/server";

/** Signature first, answer 2xx at once, process after the response. */
export async function POST(req: Request) {
  let records;
  try { records = await samsara.verifyWebhook!(req); }
  catch (e) { if (e instanceof WebhookSignatureError) return new Response("bad signature", { status: 401 }); return new Response("bad payload", { status: 400 }); }
  after(async () => {
    if (!isDbConfigured()) return;
    for (const raw of records) {
      try { await upsertEvents(raw, await saveRaw(raw), samsara.normalize(raw)); } catch (e) { await saveRaw(raw, (e as Error).message); }
    }
  });
  return new Response(null, { status: 204 });
}
