import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role, User } from "@/domain/access";
import type { RuleSet } from "@/domain/rules";
import { COOKIE, parseState, type AppState } from "./state";
import { getModel } from "./model";
import { loadDataset } from "./dataset";
import { isAuthConfigured, userClient } from "@/lib/supabase";

const RANK: Role[] = ["viewer", "dispatcher", "safety_manager", "admin"];

export async function getState(): Promise<AppState> {
  return parseState((await cookies()).get(COOKIE)?.value);
}
export function userOf(s: AppState): User {
  return { id: "demo", name: "Demo user", memberships: s.companies.map((company) => ({ company, role: s.role })) };
}

/** Real user (Supabase Auth + memberships) when configured; demo user from cookie otherwise. */
export async function currentUser(): Promise<{ user: User; state: AppState; live: boolean }> {
  const state = await getState();
  if (!isAuthConfigured()) return { user: userOf(state), state, live: false };
  const sb = await userClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) redirect("/login");
  const { fetchAll } = await import("@/db/repo");
  const [{ data: m, error }, { data: rv }, fa, done, { data: tk }] = await Promise.all([
    sb.from("memberships").select("company_id, role"),
    sb.from("rule_versions").select("ruleset").order("version", { ascending: false }).limit(1).maybeSingle(),
    fetchAll((a, b) => sb.from("finding_actions").select("fingerprint, state, not_useful, at").order("at").range(a, b)),
    fetchAll((a, b) => sb.from("alerts").select("id").gte("done_at", "2000-01-01").order("id").range(a, b)),
    sb.from("tasks").select("created_at, kind, title, finding").eq("status", "open").order("created_at", { ascending: false }).limit(200),
  ]);
  const findings: AppState["findings"] = {};
  if (error) throw new Error(`Database read failed: ${error.message}`);
  if (!m?.length) throw new Error("No membership: this account has no company access yet.");
  for (const r of fa) findings[r.fingerprint] = { state: r.state, notUseful: r.not_useful || !!findings[r.fingerprint]?.notUseful, at: r.at };
  const memberships = (m ?? []).map((x) => ({ company: x.company_id, role: x.role as Role }));
  const user: User = { id: auth.user.id, name: auth.user.email ?? "User", memberships };
  const top = memberships.reduce<Role>((best, x) => (RANK.indexOf(x.role) > RANK.indexOf(best) ? x.role : best), "viewer");
  return { user, live: true, // Everything the team shares comes from the database; nothing from this browser.
    state: { ...parseState(), findings, done: done.map((x) => x.id), tasks: (tk ?? []).map((t) => ({ at: t.created_at, kind: t.kind, title: t.title, finding: t.finding ?? undefined })), role: top, companies: memberships.map((x) => x.company), rules: (rv?.ruleset as RuleSet | undefined) ?? undefined } };
}

let libLoadedAt = 0;
export async function refreshLibrary() {
  if (Date.now() - libLoadedAt < 5 * 60_000) return;
  libLoadedAt = Date.now();
  try {
    const { isDbConfigured, latestLibrary } = await import("@/db/repo");
    if (!isDbConfigured()) return;
    const { replaceLibrary } = await import("./library");
    const lib = await latestLibrary();
    replaceLibrary({ version: lib.version, crashTypes: lib.crash.map((c) => c.label),
      codes: lib.codes.map((c) => ({ code: c.code, description: c.description, basic: c.basic, severity: c.severity, oos: c.oos, on: c.counts_on, meaning: c.meaning ?? c.description, tips: (c.tips ?? ["", "", ""]) as [string, string, string] })) });
  } catch { /* keep the built-in library */ }
}

/** Everything a page needs: user, state and the computed fleet model. Cached per request: layout and page share one read. */
export const loadPageContext = cache(async () => {
  const { user, state, live } = await currentUser();
  if (live) await refreshLibrary();
  const ds = await loadDataset();
  return { state, user, live, model: getModel(state, user, ds) };
});

export type LayoutContext =
  | { kind: "signed_out" }
  | { kind: "setup_needed"; message: string }
  | ({ kind: "ok" } & Awaited<ReturnType<typeof loadPageContext>>);

/** Like loadPageContext, but never throws (the layout also wraps /login and /setup). */
export async function loadLayoutContext(): Promise<LayoutContext> {
  if (isAuthConfigured()) {
    const { data } = await (await userClient()).auth.getUser();
    if (!data.user) return { kind: "signed_out" };
  }
  try {
    return { kind: "ok", ...(await loadPageContext()) };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) return { kind: "signed_out" };
    return { kind: "setup_needed", message: (e as Error).message };
  }
}
