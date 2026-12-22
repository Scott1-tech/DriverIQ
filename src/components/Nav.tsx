"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { I, type IconName } from "./icons";

const ITEMS: { href: string; label: string; icon: IconName; badge?: boolean; adminOnly?: boolean }[] = [
  { href: "/", label: "Overview", icon: "overview" },
  { href: "/alerts", label: "Alerts", icon: "alerts", badge: true },
  { href: "/patterns", label: "Patterns", icon: "patterns" },
  { href: "/drivers", label: "Drivers", icon: "drivers" },
  { href: "/monthly", label: "Monthly", icon: "monthly" },
  { href: "/companies", label: "Companies", icon: "companies" },
  { href: "/codes", label: "Codes", icon: "codes" },
  { href: "/review", label: "Review queue", icon: "review" },
  { href: "/add-driver", label: "Add driver", icon: "add" },
  { href: "/connections", label: "Connections", icon: "connections" },
  { href: "/team", label: "Team", icon: "team", adminOnly: true },
  { href: "/settings", label: "Settings", icon: "settings" },
];

export function Nav({ alertCount, reviewCount, roleLabel, admin }: { alertCount: number; reviewCount: number; roleLabel: string; admin: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links = (
    <nav className="flex flex-col gap-1">
      {ITEMS.filter((i) => admin || !i.adminOnly).map((i) => {
        const on = i.href === "/" ? path === "/" : path.startsWith(i.href);
        const count = i.badge ? alertCount : i.href === "/review" ? reviewCount : 0;
        return (
          <Link key={i.href} href={i.href} onClick={() => setOpen(false)} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${on ? "bg-white/12 text-white" : "text-slate-300 hover:bg-white/6 hover:text-white"}`}>
            <I name={i.icon} />{i.label}
            {count > 0 && <span title={i.badge ? `${count} act now` : `${count} waiting`} className={`num ml-auto rounded-full px-2 py-0.5 text-xs font-bold text-white ${i.badge ? "bg-[var(--act)]" : "bg-white/20"}`}>{count}{i.badge && <span className="font-medium"> now</span>}</span>}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between bg-[var(--navy)] px-4 py-3 text-white lg:hidden">
        <Link href="/" className="text-lg font-extrabold">Driver<span className="text-sky-300">IQ</span></Link>
        <button className="rounded-lg border border-white/20 px-3 py-1 text-sm" onClick={() => setOpen(!open)} aria-expanded={open}>Menu{alertCount > 0 && <span className="ml-2 rounded-full bg-[var(--act)] px-1.5 text-xs">{alertCount} now</span>}</button>
      </header>
      {open && <div className="fixed inset-x-0 top-[52px] z-30 bg-[var(--navy)] p-3 lg:hidden">{links}</div>}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-[var(--navy)] p-4 lg:flex">
        <Link href="/" className="mb-6 px-2 text-2xl font-extrabold text-white">Driver<span className="text-sky-300">IQ</span></Link>
        {links}
        <Link href="/settings#access" className="mt-auto rounded-xl bg-white/6 px-3 py-2 text-xs text-slate-300">Signed in · <b className="text-white">{roleLabel}</b></Link>
      </aside>
    </>
  );
}
