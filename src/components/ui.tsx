import Link from "next/link";
import type { Band } from "@/domain/types";
import type { ReactNode } from "react";
import { I, type IconName } from "./icons";

export const BAND_COLOR: Record<Band, string> = { good: "var(--good)", watch: "var(--watch)", act: "var(--act)" };
export const BAND_LABEL: Record<Band, string> = { good: "Good", watch: "Watch", act: "Act" };
export const bandFor = (score: number | null, good = 85, watch = 70): Band | null => (score == null ? null : score >= good ? "good" : score >= watch ? "watch" : "act");

export function Card({ title, right, children, className = "" }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 sm:p-5 ${className}`}>
      {(title || right) && <header className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-slate-700">{title}</h2>{right && <div className="flex min-w-0 max-w-full overflow-x-auto">{right}</div>}</header>}
      {children}
    </section>
  );
}

export function Pill({ band, children }: { band: Band | null; children?: ReactNode }) {
  if (!band) return <span className="pill bg-slate-100 text-slate-500">New</span>;
  return <span className="pill" style={{ background: `color-mix(in srgb, ${BAND_COLOR[band]} 14%, white)`, color: BAND_COLOR[band] }}>{children ?? BAND_LABEL[band]}</span>;
}

export function ScoreBadge({ score }: { score: number | null }) {
  const b = bandFor(score);
  return <span className="num inline-flex h-7 min-w-10 items-center justify-center rounded-lg px-2 text-sm font-bold text-white" style={{ background: b ? BAND_COLOR[b] : "#94a3b8" }}>{score ?? "New"}</span>;
}

export function MiniBar({ value, max = 100, color, className = "" }: { value: number; max?: number; color?: string; className?: string }) {
  const b = bandFor(value);
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-slate-100 ${className}`}>
      <div className="grow-x h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, (value / max) * 100))}%`, background: color ?? (b ? BAND_COLOR[b] : "#94a3b8") }} />
    </div>
  );
}

/** ▲/▼ shows the real direction; `upIsBad` colours increases red (e.g. risky behaviour counts). */
export function Trend({ delta, upIsBad = false }: { delta: number; upIsBad?: boolean }) {
  if (!delta) return <span className="text-xs text-slate-500">–</span>;
  const good = upIsBad ? delta < 0 : delta > 0;
  return <span className={`num text-xs font-semibold ${good ? "text-[var(--good)]" : "text-[var(--act)]"}`}>{delta > 0 ? "▲" : "▼"}{Math.abs(delta)}</span>;
}

export function Ring({ score, size = 120, label }: { score: number | null; size?: number; label?: string }) {
  const r = size / 2 - 9, c = 2 * Math.PI * r, b = bandFor(score);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Score ${score ?? "new"}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef2f7" strokeWidth="10" />
      <circle className="ring-fill" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={b ? BAND_COLOR[b] : "#94a3b8"} strokeWidth="10" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - (score ?? 0) / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ ["--c" as string]: c }} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="num" fontSize={size / 3.6} fontWeight="800" fill="#0f172a">{score ?? "New"}</text>
      {label && <text x="50%" y={size / 2 + size / 5} textAnchor="middle" fontSize="10" fill="#64748b">{label}</text>}
    </svg>
  );
}

export function Spark({ values, w = 220, h = 56 }: { values: (number | null)[]; w?: number; h?: number }) {
  const v = values.map((x) => x ?? NaN);
  const ok = v.filter((x) => !Number.isNaN(x));
  if (ok.length < 2) return null;
  const min = Math.min(...ok) - 3, max = Math.max(...ok) + 3;
  const pts = v.map((y, i) => (Number.isNaN(y) ? null : [(i / (v.length - 1)) * (w - 8) + 4, h - 4 - ((y - min) / (max - min || 1)) * (h - 8)])).filter(Boolean) as number[][];
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} className="max-w-full" role="img" aria-label="Trend">
      <path d={d} fill="none" stroke="var(--navy)" strokeWidth="2.5" pathLength={1} className="draw" strokeLinejoin="round" />
      {pts.length > 0 && <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="4" fill="var(--navy)" />}
    </svg>
  );
}

export function Squares({ n, max = 12, color = "var(--act)" }: { n: number; max?: number; color?: string }) {
  return <div className="flex flex-wrap gap-1">{Array.from({ length: Math.min(n, max) }, (_, i) => <span key={i} className="h-3 w-3 rounded-sm" style={{ background: color }} />)}{n > max && <span className="text-xs text-slate-500">+{n - max}</span>}</div>;
}

export function Avatar({ initials, size = 36 }: { initials: string; size?: number }) {
  return <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--navy)] font-semibold text-white" style={{ width: size, height: size, fontSize: size / 2.8 }}>{initials}</span>;
}

export function Chip({ href, active, children }: { href: string; active?: boolean; children: ReactNode }) {
  return <Link href={href} scroll={false} className={`chip ${active ? "chip-on" : ""}`}>{children}</Link>;
}

export function Tile({ icon, label, value, sub, href }: { icon: IconName; label: string; value: ReactNode; sub?: ReactNode; href?: string }) {
  const body = (
    <div className="flex h-full items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 transition hover:border-slate-300">
      <I name={icon} size={20} className="text-slate-500" />
      <div className="min-w-0 flex-1"><div className="num text-xl font-bold leading-tight">{value}</div><div className="truncate text-xs text-slate-500">{label}{sub && <> · {sub}</>}</div></div>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
