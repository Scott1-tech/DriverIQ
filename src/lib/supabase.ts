import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { SB_ANON, SB_URL } from "./env";

export const isAuthConfigured = () => !!(SB_URL() && SB_ANON());

/** Per-request client acting as the signed-in user (RLS applies). */
export async function userClient() {
  const jar = await cookies();
  return createServerClient(SB_URL()!, SB_ANON()!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => { try { list.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch { /* called from a Server Component */ } },
    },
  });
}
