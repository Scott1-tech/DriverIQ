"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { I, type IconName } from "./icons";

/** `owns`: other pages that belong to this item, so it stays highlighted there. */
const ITEMS: { href: string; label: string; icon: IconName; owns: string[] }[] = [
  { href: "/", label: "Today", icon: "alerts", owns: ["/findings", "/proof"] },
  { href: "/drivers", label: "Drivers", icon: "drivers", owns: ["/add-driver", "/trucks"] },
  { href: "/companies", label: "Fleet", icon: "companies", owns: ["/patterns", "/monthly", "/codes", "/inspections"] },
  { href: "/review", label: "Review", icon: "review", owns: ["/accidents"] },
  { href: "/settings", label: "Settings", icon: "settings", owns: ["/team", "/connections"] },
];
const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function Nav({ alertCount, reviewCount, roleLabel }: { alertCount: number; reviewCount: number; roleLabel: string }) {
  const path = usePathname();
  const items = ITEMS.map((i) => ({ ...i, on: i.href === "/" ? path === "/" || i.owns.some((o) => under(path, o)) : [i.href, ...i.owns].some((o) => under(path, o)), urgent: i.href === "/", count: i.href === "/" ? alertCount : i.href === "/review" ? reviewCount : 0 }));
  const hint = (i: (typeof items)[number]) => `${i.count} ${i.urgent ? "to act on now" : "waiting"}`;
  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between bg-[var(--navy)] px-4 py-3 text-white lg:hidden">
        <Link href="/" className="text-lg font-extrabold">Driver<span className="text-sky-300">IQ</span></Link>
        <Link href="/settings#access" className="text-xs text-slate-300">Signed in · <b className="text-white">{roleLabel}</b></Link>
      </header>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 bg-[var(--navy)] px-1 pb-[env(safe-area-inset-bottom)] lg:hidden">
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={i.on ? "page" : undefined} className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${i.on ? "text-white" : "text-slate-300"}`}>
            {i.on && <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-sky-300" />}
            <I name={i.icon} size={20} />{i.label}
            {i.count > 0 && <span title={hint(i)} className={`num absolute left-1/2 top-1 ml-1.5 rounded-full px-1.5 text-xs font-bold leading-4 text-white ${i.urgent ? "bg-[var(--act)]" : "bg-slate-600"}`}>{i.count > 99 ? "99+" : i.count}</span>}
          </Link>
        ))}
      </nav>
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col bg-[var(--navy)] p-4 lg:flex">
        <Link href="/" className="mb-6 px-2 text-2xl font-extrabold text-white">Driver<span className="text-sky-300">IQ</span></Link>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {items.map((i) => (
            <Link key={i.href} href={i.href} aria-current={i.on ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium ${i.on ? "bg-white/12 text-white" : "text-slate-300 hover:bg-white/6 hover:text-white"}`}>
              <I name={i.icon} />{i.label}
              {i.count > 0 && <span title={hint(i)} className={`num ml-auto rounded-full px-2 py-0.5 text-xs font-bold text-white ${i.urgent ? "bg-[var(--act)]" : "bg-white/20"}`}>{i.count}</span>}
            </Link>
          ))}
        </nav>
        <Link href="/settings#access" className="mt-auto rounded-xl bg-white/6 px-3 py-2 text-xs text-slate-300">Signed in · <b className="text-white">{roleLabel}</b></Link>
      </aside>
    </>
  );
}
