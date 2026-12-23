import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SB_ANON, SB_URL } from "./lib/env";

/** Pages that open without sign-in. Everything else needs an account; add nothing here that shows a driver. */
const isOpen = (path: string) => ["/public", "/enter"].includes(path) || ["/login", "/auth", "/setup", "/status", "/join"].some((p) => path === p || path.startsWith(`${p}/`));

/** Refreshes the Supabase session and sends signed-out visitors to the view-only page. Demo mode (no Supabase) passes through. */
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
  if (!data.user && !isOpen(req.nextUrl.pathname)) {
    const to = NextResponse.redirect(new URL("/public", req.url));
    res.cookies.getAll().forEach((c) => to.cookies.set(c)); // keep cookies the session refresh just changed (e.g. cleared)
    return to;
  }
  return res;
}
export const config = { matcher: ["/((?!api/|_next/|favicon|manifest).*)"] };
