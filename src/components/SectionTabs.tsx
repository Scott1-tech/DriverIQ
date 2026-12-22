"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { Chip } from "./ui";

const SECTIONS: { href: string; label: string; adminOnly?: boolean }[][] = [
  [{ href: "/companies", label: "Companies" }, { href: "/patterns", label: "Patterns" }, { href: "/monthly", label: "Monthly" }, { href: "/codes", label: "Codes" }],
  [{ href: "/settings", label: "Rules" }, { href: "/team", label: "Team", adminOnly: true }, { href: "/connections", label: "Connections" }],
];
/** Tabs of the current menu section (Fleet, Settings). Keeps the chosen company between Fleet tabs. */
export function SectionTabs({ admin }: { admin: boolean }) {
  const path = usePathname(), sp = useSearchParams();
  const tabs = SECTIONS.find((s) => s.some((t) => t.href === path));
  if (!tabs) return null;
  const co = sp.get("co") ?? sp.get("c");
  const link = (href: string) => (!co || !["/companies", "/patterns", "/monthly"].includes(href) ? href : `${href}?${href === "/companies" ? "c" : "co"}=${co}`);
  return <nav aria-label="Section" className="mx-auto mb-5 flex max-w-7xl gap-2 overflow-x-auto pb-1">{tabs.filter((t) => admin || !t.adminOnly).map((t) => <Chip key={t.href} href={link(t.href)} active={t.href === path}>{t.label}</Chip>)}</nav>;
}
