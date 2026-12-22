/** Violation code library (versioned). Search ignores dashes, dots, brackets and case. */
export interface CodeEntry { code: string; description: string; basic: "Unsafe Driving" | "Hours of Service" | "Driver Fitness" | "Drugs/Alcohol" | "Vehicle Maintenance" | "Hazmat" | "Crash"; severity: number; oos: boolean; on: "driver" | "truck"; meaning: string; tips: [string, string, string] }
export const normalizeCode = (s: string) => s.toLowerCase().replace(/[\s.\-()[\]]/g, "");
export function searchCodes(lib: CodeEntry[], q: string): CodeEntry[] {
  const n = normalizeCode(q);
  if (!n) return lib;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return lib.filter((c) => normalizeCode(c.code).includes(n) || words.every((w) => `${c.description} ${c.meaning}`.toLowerCase().includes(w)));
}

/** Starter library v1 (our most common codes). Admin loads the full FMCSA SMS Appendix A as a new version. */
export const CODE_LIBRARY_V1: CodeEntry[] = [
  { code: "392.2-SLLS3", description: "State/local laws – speeding 11–14 mph over", basic: "Unsafe Driving", severity: 7, oos: false, on: "driver", meaning: "Driving 11 to 14 mph over the posted limit.", tips: ["Set cruise 2–3 mph under the limit", "Watch for speed-zone drops near towns", "Plan the trip so you are not rushing"] },
  { code: "392.2-SLLS4", description: "State/local laws – speeding 15+ mph over", basic: "Unsafe Driving", severity: 10, oos: false, on: "driver", meaning: "Driving 15 mph or more over the limit.", tips: ["Never pass 15 over, even to merge", "Slow down in work and school zones", "Call dispatch if the schedule is too tight"] },
  { code: "392.16", description: "Failing to use seat belt", basic: "Unsafe Driving", severity: 7, oos: false, on: "driver", meaning: "Driver was not wearing a seat belt while driving.", tips: ["Buckle before shifting into gear", "Check the belt at every stop", "Report a broken belt before driving"] },
  { code: "392.80", description: "Driving while texting", basic: "Unsafe Driving", severity: 10, oos: false, on: "driver", meaning: "Typing or reading a text while the truck is moving.", tips: ["Put the phone out of reach", "Use voice or one-touch only", "Pull over to read messages"] },
  { code: "395.8E", description: "False report of driver's record of duty status", basic: "Hours of Service", severity: 7, oos: false, on: "driver", meaning: "The log does not match what really happened.", tips: ["Log every status change as it happens", "Annotate edits with a reason", "Ask safety before changing past days"] },
  { code: "395.3A2", description: "Driving beyond 14-hour duty period", basic: "Hours of Service", severity: 7, oos: true, on: "driver", meaning: "Drove after the 14-hour window ended.", tips: ["Check the 14-hour clock before each leg", "Tell dispatch early if you will run out", "Find parking before the clock ends"] },
  { code: "395.8A", description: "No record of duty status (ELD)", basic: "Hours of Service", severity: 5, oos: true, on: "driver", meaning: "No log was available when the officer asked.", tips: ["Stay logged in to the ELD", "Carry paper logs if the ELD fails", "Know how to show the log on the tablet"] },
  { code: "391.41A", description: "No medical certificate in possession", basic: "Driver Fitness", severity: 1, oos: false, on: "driver", meaning: "Driver did not have a valid medical card.", tips: ["Keep a copy in the cab", "Renew 30 days before it expires", "Send the new card to safety right away"] },
  { code: "391.11B2", description: "Non-English speaking driver", basic: "Driver Fitness", severity: 4, oos: true, on: "driver", meaning: "Could not talk with the officer in English well enough.", tips: ["Practise common inspection questions", "Keep key documents ready", "Ask safety for English training"] },
  { code: "393.9", description: "Inoperative required lamp", basic: "Vehicle Maintenance", severity: 2, oos: false, on: "truck", meaning: "A required light did not work.", tips: ["Walk around with lights on at pre-trip", "Carry spare bulbs", "Write it up on the DVIR"] },
  { code: "393.47", description: "Inadequate brake lining", basic: "Vehicle Maintenance", severity: 4, oos: false, on: "truck", meaning: "Brake lining too thin or damaged.", tips: ["Check linings at every PM", "Listen for grinding", "Report on the DVIR at once"] },
  { code: "393.75", description: "Tire tread depth / flat / leaking", basic: "Vehicle Maintenance", severity: 8, oos: true, on: "truck", meaning: "A tire was worn, flat or leaking.", tips: ["Gauge tread at pre-trip", "Check pressure every morning", "Replace before 4/32 on steer tires"] },
  { code: "393.48", description: "Inoperative or defective brakes", basic: "Vehicle Maintenance", severity: 4, oos: true, on: "truck", meaning: "A brake did not work properly.", tips: ["Do the air brake test daily", "Check slack adjusters", "Never drive with a brake write-up"] },
  { code: "396.3A1", description: "Inspection, repair and maintenance", basic: "Vehicle Maintenance", severity: 4, oos: false, on: "truck", meaning: "General parts and maintenance problem.", tips: ["Follow the PM schedule", "Fix DVIR items before dispatch", "Keep repair records in the truck"] },
];

/** FMCSA Crash Preventability Determination Program crash types (v1; admin loads the official list as a new version). */
export const CRASH_TYPES_V1 = [
  "Struck in the rear", "Struck while legally stopped or parked", "Struck by a driver under the influence", "Struck by a driver going the wrong direction",
  "Struck by a driver who failed to stop or yield", "Struck by a driver with a medical issue", "Struck by a driver who fell asleep or was distracted",
  "Struck by cargo, equipment or debris", "Infrastructure failure", "Struck an animal", "Struck a person committing or trying suicide",
  "Struck a person under the influence", "Struck by a vehicle making an illegal U-turn", "Struck by a vehicle that failed to stop in traffic",
  "Rear-ended by a vehicle while stopped in traffic", "Struck by a vehicle backing", "Struck by a vehicle passing or changing lanes illegally",
  "Struck by a vehicle running a red light or stop sign", "Struck by an unattended rolling vehicle", "Struck by a vehicle fleeing police", "Other: struck by another motorist",
] as const;

/** A versioned code library + crash-type list. Pure data: callers pass it in (no module state). */
export interface CodeLibrary { version: number; codes: CodeEntry[]; crashTypes: string[] }
export const BUILT_IN_LIBRARY: CodeLibrary = { version: 1, codes: CODE_LIBRARY_V1, crashTypes: [...CRASH_TYPES_V1] };
/** The exact code, else the closest rule it belongs to: FMCSA cites 393.75A3-TAOL where the library has 393.75A3 or 393.75. 393.95 is not 393.9. */
export function findCode(library: CodeLibrary, code?: string): CodeEntry | undefined {
  if (!code) return undefined;
  const exact = library.codes.find((c) => c.code === code);
  if (exact) return exact;
  const full = normalizeCode(code);
  let best: CodeEntry | undefined, length = 0;
  for (const c of library.codes) {
    const n = normalizeCode(c.code);
    if (n.length > length && full.startsWith(n) && (/[a-z]$/.test(n) || !/^\d/.test(full.slice(n.length)))) { best = c; length = n.length; }
  }
  return best;
}

export const BASICS = ["Unsafe Driving", "Hours of Service", "Vehicle Maintenance", "Driver Fitness", "Drugs/Alcohol"] as const;
/** CSA category of a code: library first, else by CFR part. */
export function basicOf(code: string | undefined, library: CodeLibrary): string {
  const known = findCode(library, code)?.basic;
  if (known) return known;
  const c = code ?? "";
  if (/^(382|392\.4|392\.5)/.test(c)) return "Drugs/Alcohol";
  if (/^395/.test(c)) return "Hours of Service";
  if (/^391/.test(c)) return "Driver Fitness";
  if (/^(393|396)/.test(c)) return "Vehicle Maintenance";
  return "Unsafe Driving";
}

const BASIC_NAMES: [RegExp, CodeEntry["basic"]][] = [[/unsafe/i, "Unsafe Driving"], [/hours|hos/i, "Hours of Service"], [/fitness/i, "Driver Fitness"], [/drug|alcohol|controlled/i, "Drugs/Alcohol"], [/maint/i, "Vehicle Maintenance"], [/haz|hm/i, "Hazmat"], [/crash/i, "Crash"]];
function cells(line: string) { const out: string[] = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((c) => c.trim()); }

/** Pure: FMCSA SMS Appendix A CSV → code entries. Keeps our plain-English meaning/tips where we have them. */
export function parseAppendixA(text: string, truckCodes: string[]): CodeEntry[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const head = cells(lines[0] ?? "").map((h) => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const iC = col(/code|section/), iD = col(/desc/), iB = col(/basic/), iS = col(/severity|weight/), iO = col(/oos|out.of.service/);
  if (iC < 0 || iD < 0 || iS < 0) throw new Error("Need code, description and severity columns");
  const known = new Map(CODE_LIBRARY_V1.map((c) => [c.code, c]));
  return lines.slice(1).map(cells).filter((c) => c[iC]).map((c) => {
    const code = c[iC].replace(/\s+/g, ""), k = known.get(code);
    const basic = BASIC_NAMES.find(([re]) => re.test(c[iB] ?? ""))?.[1] ?? k?.basic ?? "Unsafe Driving";
    return { code, description: c[iD], basic, severity: Number(c[iS]) || 1, oos: iO >= 0 ? /^(y|yes|true|1)$/i.test(c[iO]) : !!k?.oos,
      on: truckCodes.includes(code) || basic === "Vehicle Maintenance" ? "truck" : "driver", meaning: k?.meaning ?? c[iD], tips: k?.tips ?? ["Review this rule with the driver", "Check it at every pre-trip", "Ask safety if unsure"] } as CodeEntry;
  });
}
