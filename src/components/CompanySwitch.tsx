import { Chip } from "./ui";
import { COMPANIES } from "@/domain/types";
export function CompanySwitch({ current, base = "/", allowed }: { current?: string; base?: string; allowed: string[] }) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      <Chip href={base} active={!current}>All</Chip>
      {COMPANIES.filter((c) => allowed.includes(c)).map((c) => <Chip key={c} href={`${base}?co=${c}`} active={current === c}>{c}</Chip>)}
    </div>
  );
}
