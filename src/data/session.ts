import { cookies } from "next/headers";
import type { User } from "@/domain/access";
import { COOKIE, parseState, type AppState } from "./state";
import { getModel } from "./model";

export async function getState(): Promise<AppState> {
  return parseState((await cookies()).get(COOKIE)?.value);
}
export function userOf(s: AppState): User {
  return { id: "demo", name: "Demo user", memberships: s.companies.map((company) => ({ company, role: s.role })) };
}
export async function load() {
  const state = await getState();
  const user = userOf(state);
  return { state, user, model: getModel(state, user) };
}
