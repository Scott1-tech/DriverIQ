import "server-only";
import { isAuthConfigured, userClient } from "@/lib/supabase";
import { signedUrl } from "@/db/repo";

/** A driver's uploaded documents (RLS-scoped read), with 5-minute signed links. Empty in demo mode. */
export async function liveDocuments(driverId: string) {
  if (!isAuthConfigured()) return [];
  const { data } = await (await userClient()).from("documents").select("id, kind, file_name, storage_path, expires_on, report_number").eq("driver_id", driverId).order("uploaded_at", { ascending: false });
  return Promise.all((data ?? []).map(async (d) => ({ ...d, url: await signedUrl(d.storage_path) })));
}
