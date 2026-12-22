/** Per-browser demo state (cookie). Replaced by Supabase tables in production. */
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { z } from "zod";
import { DEFAULT_RULESET, type RuleSet } from "@/domain/rules";
import type { Role } from "@/domain/access";
import type { CompanyId } from "@/domain/types";

export const DecisionSchema = z.object({
  fault: z.enum(["preventable", "non_preventable", "pending"]).optional(),
  lateCause: z.enum(["driver", "shipper_receiver", "breakdown", "weather", "dispatch"]).optional(),
  dispute: z.enum(["open", "won", "lost"]).optional(),
  match: z.string().optional(), // driver id confirmed by a person
  reject: z.boolean().optional(),
  confirmed: z.boolean().optional(), // MVR hit or camera event checked by a person
  reason: z.string().max(300).optional(),
  crashType: z.string().max(120).optional(),
  caseNumber: z.string().trim().max(40).optional(),
});
export type Decision = z.infer<typeof DecisionSchema>;

export const AppStateSchema = z.object({
  role: z.enum(["admin", "safety_manager", "dispatcher", "viewer"]).default("admin"),
  companies: z.array(z.enum(["PTG", "OSY", "CFT", "RMR", "G1"])).default(["PTG", "OSY", "CFT", "RMR", "G1"]),
  rules: z.any().optional(), // RuleSet override (versioned)
  done: z.array(z.string()).default([]),
  decisions: z.record(z.string(), DecisionSchema).default({}),
  tasks: z.array(z.object({ at: z.string(), kind: z.string(), title: z.string(), finding: z.string().optional() })).default([]),
  findings: z.record(z.string(), z.object({ state: z.enum(["open", "acknowledged", "snoozed", "resolved", "dismissed"]), notUseful: z.boolean().default(false), at: z.string() })).default({}),
  workOrders: z.array(z.object({ id: z.string(), unitId: z.string(), title: z.string(), openedAt: z.string(), closedAt: z.string().optional() })).default([]), // opened in the demo
  closedOrders: z.record(z.string(), z.string()).default({}), // sample work order id → closing date
  left: z.record(z.string(), z.string()).default({}), // driver id → last day
  notes: z.array(z.object({ driverId: z.string(), at: z.string(), by: z.string(), topic: z.string(), signed: z.boolean() })).default([]),
  history: z.array(z.object({ at: z.string(), by: z.string(), what: z.string(), version: z.number() })).default([]),
});
export type AppState = z.infer<typeof AppStateSchema> & { rules?: RuleSet };

export const COOKIE = "diq_state";
/** Browsers silently drop a cookie over 4 KB (one saved ruleset is 3.5 KB), so the state is compressed. Null = still too big. */
export function packState(s: object): string | null {
  const out = "z." + deflateRawSync(JSON.stringify(s)).toString("base64url");
  return out.length <= 3900 ? out : null;
}
export function parseState(raw?: string): AppState {
  try { return AppStateSchema.parse(raw ? JSON.parse(raw.startsWith("z.") ? inflateRawSync(Buffer.from(raw.slice(2), "base64url")).toString() : raw) : {}) as AppState; } catch { return AppStateSchema.parse({}) as AppState; }
}
export const rulesOf = (s: AppState): RuleSet => (s.rules as RuleSet | undefined) ?? DEFAULT_RULESET;
export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", safety_manager: "Safety manager", dispatcher: "Dispatcher", viewer: "Viewer" };
export type { CompanyId };
