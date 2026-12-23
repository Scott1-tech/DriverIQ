"use server";
import { isAuthConfigured, userClient } from "@/lib/supabase";

/** Signs in with a private link. Returns what went wrong, or nothing. */
export async function enter(token: string): Promise<string | undefined> {
  if (!isAuthConfigured()) return;
  const bad = "This private link doesn't work any more. It was replaced or turned off.";
  if (typeof token !== "string" || token.length > 200) return bad;
  try {
    const ticket = await (await import("@/db/privateLink")).openPrivateLink(token);
    if (!ticket) return bad;
    const { error } = await (await userClient()).auth.verifyOtp({ type: "magiclink", token_hash: ticket });
    if (error) throw error;
  } catch (e) {
    console.error("private link", (e as Error).message);
    return "Sign-in didn't work just now. Wait a minute, then open your link again.";
  }
}
