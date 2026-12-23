import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SB_ANON, SB_URL } from "./lib/env";

/** Refreshes the Supabase session and sends signed-out users to /login. Demo mode (no Supabase) passes through. */
export async function proxy(req: NextRequest) {
  const url = SB_URL(), key = SB_ANON();
  if (!url || !key) return NextResponse.next();
  req.headers.set("x-diq-path", req.nextUrl.pathname); // lets the layout show /setup and /join to an account without access
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => { list.forEach(({ name, value }) => req.cookies.set(name, value)); res = NextResponse.next({ request: req }); list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)); },
    },
  });
  const { data } = await sb.auth.getUser();
  if (!data.user && !req.nextUrl.pathname.startsWith("/login") && !req.nextUrl.pathname.startsWith("/auth") && !req.nextUrl.pathname.startsWith("/setup") && !req.nextUrl.pathname.startsWith("/status") && !req.nextUrl.pathname.startsWith("/join") && req.nextUrl.pathname !== "/enter") {
    const to = NextResponse.redirect(new URL("/login", req.url));
    res.cookies.getAll().forEach((c) => to.cookies.set(c)); // keep cookies the session refresh just changed (e.g. cleared)
    return to;
  }
  return res;
}
export const config = { matcher: ["/((?!api/|_next/|favicon|manifest).*)"] };
