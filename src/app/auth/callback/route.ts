import { NextResponse } from "next/server";
import { userClient } from "@/lib/supabase";
export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code");
  if (code) await (await userClient()).auth.exchangeCodeForSession(code);
  return NextResponse.redirect(new URL("/", req.url));
}
