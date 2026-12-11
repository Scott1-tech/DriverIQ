import { verifySamsaraSignature, samsara, samsaraCompany } from "@/connectors/samsara";
import { dbConfigured, saveRaw, upsertEvents } from "@/db/repo";
import { after } from "next/server";

/** Signature first, answer 2xx at once, process after the response. */
export async function POST(req: Request) {
  const body = await req.text();
  if (!verifySamsaraSignature(body, req.headers.get("x-samsara-timestamp"), req.headers.get("x-samsara-signature"), process.env.SAMSARA_WEBHOOK_SECRET ?? ""))
    return new Response("bad signature", { status: 401 });
  after(async () => {
    if (!dbConfigured()) return;
    const msg = JSON.parse(body) as { eventId?: string; data?: unknown };
    const payload = (msg.data ?? msg) as { id?: string };
    const raw = { source: "samsara" as const, externalId: payload.id ?? msg.eventId ?? crypto.randomUUID(), companyId: samsaraCompany(), payload, fetchedAt: new Date().toISOString() };
    try { await upsertEvents(raw, await saveRaw(raw), samsara.normalize(raw)); } catch (e) { await saveRaw(raw, (e as Error).message); }
  });
  return new Response(null, { status: 204 });
}
