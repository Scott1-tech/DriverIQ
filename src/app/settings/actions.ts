"use server";
import { currentUser } from "@/data/session";
import { siteUrl } from "@/lib/site";
import { userClient } from "@/lib/supabase";

export interface PrivateLinkResult { error?: string; link?: string; off?: boolean }
/** Make, replace or turn off the signed-in admin's own private link. Other devices are signed out, in case someone else had the old link. */
export async function privateLink(_prev: PrivateLinkResult, fd: FormData): Promise<PrivateLinkResult> {
  const { user, live } = await currentUser();
  if (!live) return { error: "This is sample data, so there is no sign-in." };
  try {
    const db = await import("@/db/privateLink"), had = await db.privateLinkMade(user.id);
    const token = fd.get("do") === "off" ? (await db.removePrivateLink(user), null) : await db.makePrivateLink(user);
    if (had) {
      const { error } = await (await userClient()).auth.signOut({ scope: "others" });
      if (error) return { error: "The old link is off, but your other devices could not be signed out. Use Sign out, then sign in again." };
    }
    return token ? { link: `${await siteUrl()}/enter#${token}` } : { off: true };
  } catch (e) { return { error: (e as Error).message }; }
}
