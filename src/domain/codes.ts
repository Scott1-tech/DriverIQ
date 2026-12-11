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
