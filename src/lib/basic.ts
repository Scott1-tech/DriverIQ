import { libEntry } from "@/data/stats";
export const BASICS = ["Unsafe Driving", "Hours of Service", "Vehicle Maintenance", "Driver Fitness", "Drugs/Alcohol"] as const;
export const BASIC_COLOR: Record<string, string> = { "Unsafe Driving": "#dc2626", "Hours of Service": "#f59e0b", "Vehicle Maintenance": "#2563eb", "Driver Fitness": "#7c3aed", "Drugs/Alcohol": "#111827" };
/** BASIC for a code: library first, else by CFR part. */
export function basicOf(code = ""): string {
  const lib = libEntry(code)?.basic;
  if (lib) return lib;
  if (/^(382|392\.4|392\.5)/.test(code)) return "Drugs/Alcohol";
  if (/^395/.test(code)) return "Hours of Service";
  if (/^391/.test(code)) return "Driver Fitness";
  if (/^(393|396)/.test(code)) return "Vehicle Maintenance";
  return "Unsafe Driving";
}
