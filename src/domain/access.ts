import type { CompanyId } from "./types";
export type Role = "admin" | "safety_manager" | "dispatcher" | "viewer";
export interface Membership { company: CompanyId; role: Role }
export interface User { id: string; name: string; memberships: Membership[] }

export const companiesFor = (u: User): CompanyId[] => [...new Set(u.memberships.map((m) => m.company))];
export const canSee = (u: User, c: CompanyId) => companiesFor(u).includes(c);
export function scopeRows<T extends { companyId: CompanyId }>(u: User, rows: T[]): T[] {
  const set = new Set(companiesFor(u));
  return rows.filter((r) => set.has(r.companyId));
}
export const hasRole = (u: User, c: CompanyId, roles: Role[]) => u.memberships.some((m) => m.company === c && roles.includes(m.role));
export const isAdmin = (u: User) => u.memberships.some((m) => m.role === "admin");
export const can = {
  editSettings: (u: User) => isAdmin(u),
  decideFault: (u: User, c: CompanyId) => hasRole(u, c, ["admin", "safety_manager"]),
  logCoaching: (u: User, c: CompanyId) => hasRole(u, c, ["admin", "safety_manager"]),
  assignCause: (u: User, c: CompanyId) => hasRole(u, c, ["admin", "safety_manager", "dispatcher"]),
};
