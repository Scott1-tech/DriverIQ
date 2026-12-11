/** Pure parser for the monthly FMCSA Portal SMS export (CSV). Accepts common header spellings. */
export interface CsaSnapshotRow { basic: string; percentile: number | null; threshold: number | null; measure: number | null; runDate: string }
const NAMES: [RegExp, string][] = [[/unsafe/i, "Unsafe Driving"], [/hours|hos/i, "Hours of Service"], [/fitness/i, "Driver Fitness"], [/drug|alcohol|controlled/i, "Drugs/Alcohol"], [/maint/i, "Vehicle Maintenance"], [/crash/i, "Crash Indicator"], [/hazmat|hm /i, "HM Compliance"]];

function splitCsv(line: string): string[] {
  const out: string[] = []; let cur = "", q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur); return out.map((s) => s.trim());
}
const num = (s?: string) => { const n = Number(String(s ?? "").replace(/[%\s]/g, "")); return s && Number.isFinite(n) ? n : null; };

export function parseCsaCsv(text: string, fallbackDate: string): CsaSnapshotRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error("Empty file");
  const head = splitCsv(lines[0]).map((h) => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const iB = col(/basic|category/), iP = col(/percentile/), iT = col(/threshold|intervention/), iM = col(/measure/), iD = col(/date|run/);
  if (iB < 0 || iP < 0) throw new Error("Need BASIC and Percentile columns");
  return lines.slice(1).map(splitCsv).map((c) => {
    const basic = NAMES.find(([re]) => re.test(c[iB] ?? ""))?.[1];
    if (!basic) return null;
    const d = iD >= 0 && c[iD] ? new Date(c[iD]) : new Date(fallbackDate);
    return { basic, percentile: num(c[iP]), threshold: iT >= 0 ? num(c[iT]) : null, measure: iM >= 0 ? num(c[iM]) : null, runDate: (Number.isNaN(+d) ? new Date(fallbackDate) : d).toISOString().slice(0, 10) };
  }).filter((r): r is CsaSnapshotRow => !!r);
}
