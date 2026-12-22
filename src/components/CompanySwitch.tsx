import { Chip } from "./ui";
import { COMPANIES } from "@/domain/types";
/** `params`: other filters to keep when the company changes. */
export function CompanySwitch({ current, base = "/", allowed, params = {} }: { current?: string; base?: string; allowed: string[]; params?: Record<string, string | undefined> }) {
  const href = (co?: string) => { const q = new URLSearchParams(Object.entries({ co, ...params }).filter(([, v]) => v) as [string, string][]).toString(); return q ? `${base}?${q}` : base; };
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      <Chip href={href()} active={!current}>All</Chip>
      {COMPANIES.filter((c) => allowed.includes(c)).map((c) => <Chip key={c} href={href(c)} active={current === c}>{c}</Chip>)}
    </div>
  );
}
