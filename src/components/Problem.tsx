import Link from "next/link";
import type { ReactNode } from "react";
import type { Fact } from "@/domain/explain";

/** One problem in a list: what is wrong, why, and the `next` step (under the text on phones). The whole row opens it; `extra` holds buttons beside it. */
export function ProblemRow({ href, title, why, next, right, extra }: { href?: string; title: ReactNode; why?: ReactNode; next?: string; right?: ReactNode; extra?: ReactNode }) {
  const body = <><span className="min-w-0 flex-1"><span className="block font-medium leading-snug">{title}</span>{why && <span className="mt-0.5 block text-sm leading-snug text-slate-600">{why}</span>}{next && <span className="mt-1 block text-sm font-semibold text-sky-700 sm:hidden">{next}</span>}</span>{next && <span className="hidden shrink-0 text-sm font-semibold text-sky-700 sm:block">{next}</span>}{right && <span className="shrink-0 text-right">{right}</span>}</>;
  return (
    <li className="flex items-center gap-3 border-b border-slate-100 pr-4 last:border-0 sm:pr-5">
      {href ? <Link href={href} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-3 pl-4 hover:bg-slate-50 sm:pl-5">{body}</Link> : <div className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-3 pl-4 sm:pl-5">{body}</div>}
      {extra}
    </li>
  );
}
export const ProblemList = ({ children, label }: { children: ReactNode; label?: string }) => <ul aria-label={label} className="card overflow-hidden">{children}</ul>;
/** `good`: green for points earned. Zero is grey. */
export const Points = ({ n, text }: { n: number; text?: string }) => <b className={`num text-base ${n < 0 ? "text-[var(--act)]" : n > 0 ? "text-[var(--good)]" : "text-slate-500"}`}>{text ?? (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0")}</b>;

/** The answer sheet every problem page shows. */
export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="card overflow-hidden">
      {facts.map((f) => (
        <div key={f.label} className="grid gap-x-4 gap-y-1 border-b border-slate-100 px-4 py-3.5 last:border-0 sm:grid-cols-[150px_minmax(0,1fr)] sm:px-5">
          <dt className="text-sm text-slate-600">{f.label}</dt><dd className="break-words">{f.text}</dd>
        </div>
      ))}
    </dl>
  );
}
