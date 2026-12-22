/** Deterministic, realistic sample data for all 5 companies (~150 drivers, 12 months). */
import type { CompanyId, FleetEvent, EventAttributes, Source } from "@/domain/types";
import { COMPANIES } from "@/domain/types";

export const AS_OF = "2026-12-11T12:00:00.000Z";
const DAY = 86_400_000;

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const r = rng(20261211);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const chance = (p: number) => r() < p;
const daysAgo = (d: number) => new Date(Date.parse(AS_OF) - d * DAY - int(0, 20) * 3_600_000).toISOString();

const FIRST = ["James","Robert","Michael","David","Carlos","Jose","Luis","Anthony","Kevin","Brian","Jamal","Marcus","Terrell","Andre","Sergei","Dmitri","Aziz","Bekzod","Farrukh","Rustam","Daniel","Eric","Steven","Paul","Mark","Juan","Miguel","Victor","Ivan","Oleg","Tyrone","Derrick","Gary","Larry","Frank","Rafael","Omar","Hassan","Timur","Sardor","Maria","Linda","Angela","Tasha","Keisha"];
const LAST = ["Johnson","Williams","Brown","Jones","Garcia","Martinez","Davis","Rodriguez","Wilson","Anderson","Thomas","Moore","Jackson","Lee","Harris","Clark","Lewis","Walker","Young","Allen","King","Wright","Lopez","Hill","Scott","Green","Adams","Baker","Nelson","Carter","Petrov","Ivanov","Karimov","Yusupov","Rahimov","Tashkentov","Morales","Reyes","Cruz","Ortiz"];
const RECEIVERS = ["Walmart DC Bentonville", "Kroger Memphis", "Target Joliet", "Home Depot Dallas", "Costco Tracy", "Amazon IND9", "Sysco Houston", "Lowe's Rome GA"];
const STATES = ["TX","OK","AR","TN","GA","FL","AL","MS","LA","MO","IL","IN","OH","KY","PA","NJ","NY","VA","NC","SC","AZ","NM","CA","NV","CO","KS","NE","IA","WI","MI"];

export interface ViolCode { code: string; label: string; severity: number; equipment: boolean; group: "Unsafe" | "HOS" | "Fitness" | "Maint" | "Drugs" }
export const CODES: ViolCode[] = [
  { code: "392.2-SLLS3", label: "Speeding 11-14", severity: 7, equipment: false, group: "Unsafe" },
  { code: "392.2-SLLS4", label: "Speeding 15+", severity: 10, equipment: false, group: "Unsafe" },
  { code: "392.16", label: "No seatbelt", severity: 7, equipment: false, group: "Unsafe" },
  { code: "392.80", label: "Texting", severity: 10, equipment: false, group: "Unsafe" },
  { code: "395.8E", label: "False log", severity: 7, equipment: false, group: "HOS" },
  { code: "395.3A2", label: "14-hour rule", severity: 7, equipment: false, group: "HOS" },
  { code: "395.8A", label: "No ELD log", severity: 5, equipment: false, group: "HOS" },
  { code: "391.41A", label: "No medical card", severity: 1, equipment: false, group: "Fitness" },
  { code: "391.11B2", label: "English prof.", severity: 4, equipment: false, group: "Fitness" },
  { code: "393.9", label: "Lamp inoperative", severity: 2, equipment: true, group: "Maint" },
  { code: "393.47", label: "Brake lining", severity: 4, equipment: true, group: "Maint" },
  { code: "393.75", label: "Tire tread", severity: 8, equipment: true, group: "Maint" },
  { code: "393.48", label: "Brakes inop.", severity: 4, equipment: true, group: "Maint" },
  { code: "396.3A1", label: "Repair/maint.", severity: 4, equipment: true, group: "Maint" },
];
export const codeInfo = (c?: string) => CODES.find((x) => x.code === c);

export interface Driver {
  id: string; companyId: CompanyId; name: string; initials: string; unitId: string; cdl: string; cdlState: string;
  hireDate: string; nextReview: string; loads: number; miles: number; homeDays: number; cdlExpires: string; medExpires: string;
  phone: string; sourceIds: Record<string, string>;
  /** Last day at the company; empty while they work here. */ leftOn?: string;
}
export interface Unit { id: string; companyId: CompanyId; number: string; vin: string; plate: string; year: number }
export interface WorkOrder { id: string; unitId: string; title: string; openedAt: string; closedAt?: string }
export interface HomeTrip { driverId: string; left: string; back: string | null; request: "on_time" | "moved_later" | "open" }
export interface Note { id: string; driverId: string; at: string; by: string; topic: string; signed: boolean }

const DIST: Record<CompanyId, number> = { PTG: 42, OSY: 30, CFT: 28, RMR: 26, G1: 24 };

function build() {
  const units: Unit[] = [], drivers: Driver[] = [], events: FleetEvent[] = [], workOrders: WorkOrder[] = [], notes: Note[] = [], homeTrips: HomeTrip[] = [];
  let unitNo = 1000, ev = 0;
  for (const c of COMPANIES) {
    for (let i = 0; i < DIST[c]; i++) {
      const uid = `T${++unitNo}`;
      units.push({ id: uid, companyId: c, number: `${unitNo}`, vin: `1XKYD49X${int(10, 99)}J${int(100000, 999999)}`, plate: `${pick(["TX", "IL", "OK"])}-${int(1000, 9999)}`, year: int(2018, 2025) });
      const fn = pick(FIRST), ln = pick(LAST);
      const id = `D${String(drivers.length + 1).padStart(3, "0")}`;
      const newbie = chance(0.05);
      const hireDays = newbie ? int(5, 25) : int(120, 2400);
      drivers.push({
        id, companyId: c, name: `${fn} ${ln}`, initials: fn[0] + ln[0], unitId: uid, cdl: `${int(10000000, 99999999)}`, cdlState: pick(["TX", "IL", "OK", "GA"]),
        hireDate: daysAgo(hireDays).slice(0, 10), nextReview: new Date(Date.parse(AS_OF) + int(3, 90) * DAY).toISOString().slice(0, 10),
        loads: newbie ? int(1, 8) : int(90, 160), miles: newbie ? int(1500, 6000) : int(70_000, 125_000), homeDays: int(30, 70),
        cdlExpires: new Date(Date.parse(AS_OF) + (chance(0.06) ? int(5, 29) : int(60, 1200)) * DAY).toISOString().slice(0, 10),
        medExpires: new Date(Date.parse(AS_OF) + (chance(0.06) ? int(3, 29) : int(60, 700)) * DAY).toISOString().slice(0, 10),
        phone: `(555) ${int(200, 999)}-${int(1000, 9999)}`, sourceIds: { samsara: `sam-${id}`, datatruck: `dt-${id}` },
      });
    }
  }

  const push = (p: Omit<FleetEvent, "id" | "status"> & { status?: FleetEvent["status"] }) => {
    const id = `E${++ev}`;
    events.push({ status: "verified", matchConfidence: 1, proofUrl: `/proof/${id}`, ...p, id });
  };
  const src = (s: Source) => s;

  for (const d of drivers) {
    const span = Math.min(365, Math.floor((Date.parse(AS_OF) - Date.parse(d.hireDate)) / DAY));
    const risk = chance(0.12) ? 2.6 : chance(0.3) ? 1.4 : 0.55 + r() * 0.5;
    const when = () => daysAgo(int(0, Math.max(1, span)));
    const home = pick(STATES);
    // inspections
    const nInsp = Math.round((span / 365) * int(3, 8));
    for (let k = 0; k < nInsp; k++) {
      const at = when(), state = chance(0.5) ? home : pick(STATES);
      const insp = `TX${int(1000000, 9999999)}`;
      const nViol = chance(Math.min(0.9, 0.3 * risk)) ? int(1, Math.ceil(2 * risk)) : 0;
      push({ companyId: d.companyId, type: "inspection", source: src("fmcsa"), externalRef: insp, occurredAt: at, state, driverId: d.id, unitId: d.unitId, attributes: { level: int(1, 3), violationCount: nViol, title: "Inspection", county: pick(["Harris", "Dallas", "Shelby", "Davidson", "Cook", "Fulton", "Maricopa", "Pulaski"]) } });
      for (let j = 0; j < nViol; j++) {
        const code = pick(CODES);
        const a: EventAttributes = { severity: code.severity, oos: !code.equipment && chance(0.07), title: code.label };
        if (chance(0.06)) a.dispute = pick(["open", "open", "won", "lost"] as const);
        push({ companyId: d.companyId, type: "violation", code: code.code, source: "fmcsa", externalRef: insp, occurredAt: at, state, driverId: d.id, unitId: d.unitId, attributes: a });
      }
    }
    // accidents
    if (chance(0.09 * risk)) {
      const at = when();
      const fault = pick(["preventable", "non_preventable", "pending"] as const);
      const inj = chance(0.3), tow = chance(0.4);
      push({ companyId: d.companyId, type: "accident", source: "datatruck", externalRef: `CLM-${int(20000, 99999)}`, occurredAt: at, state: pick(STATES), driverId: d.id, unitId: d.unitId, attributes: { fault, injury: inj, towaway: tow, title: tow ? "Accident · towaway" : "Accident", cost: int(2, 90) * 1000, place: `${pick(["I-40", "I-35", "I-80", "I-10", "US-65", "Yard"])} · ${pick(STATES)}`, what: fault === "non_preventable" ? pick(["other_hit_us", "parked", "road_weather"] as const) : undefined, hoursIntoShift: int(0, 13) } });
    }
    // late loads
    const nLate = Math.round(int(0, 4) * risk * (span / 365));
    for (let k = 0; k < nLate; k++) {
      const cause = chance(0.12) ? undefined : pick(["driver", "driver", "shipper_receiver", "breakdown", "weather", "dispatch"] as const);
      push({ companyId: d.companyId, type: "load", source: "datatruck", externalRef: `LD-${int(100000, 999999)}`, occurredAt: when(), driverId: d.id, unitId: d.unitId, attributes: { late: true, lateCause: cause, title: "Late load", stop: chance(0.3) ? "pickup" : "delivery", receiver: pick(RECEIVERS), minutesLate: int(20, 400) } });
    }
    if (chance(0.12 * risk)) push({ companyId: d.companyId, type: "refusal", source: "datatruck", externalRef: `LD-${int(100000, 999999)}`, occurredAt: when(), driverId: d.id, attributes: { approvedReason: chance(0.3), noShow: chance(0.35), title: "Refused load" } });
    if (chance(0.08 * risk)) {
      const major = chance(0.3);
      push({ companyId: d.companyId, type: "mvr_item", source: "sambasafety", externalRef: `MVR-${int(10000, 99999)}`, occurredAt: when(), driverId: d.id, attributes: { mvrSeverity: major ? "major" : "minor", mvrVerified: chance(0.85), title: major ? "MVR major" : "MVR minor" } });
    }
    // samsara
    const nSe = Math.round(int(4, 14) * risk * (span / 365));
    for (let k = 0; k < nSe; k++) {
      const beh = pick(["speeding", "speeding", "harsh_brake", "harsh_brake", "following", "phone", "seatbelt"] as const);
      const a: EventAttributes = { behavior: beh, title: { speeding: "Speeding", harsh_brake: "Harsh braking", following: "Following distance", phone: "Phone use", seatbelt: "No seatbelt" }[beh] };
      if (beh === "speeding") { a.mphOver = int(5, 22); a.durationSec = int(10, 240); if (chance(0.05)) a.zone = "work"; }
      if (beh === "phone" || beh === "seatbelt") a.reviewerConfirmed = chance(0.7);
      push({ companyId: d.companyId, type: "safety_event", source: "samsara", externalRef: `sam-evt-${int(1e6, 9e6)}`, occurredAt: when(), driverId: d.id, unitId: d.unitId, attributes: a });
    }
    // Home trips over the last 90+ days: out 10–35 days, home 2–5 days
    { let t = int(0, 6); let first = true;
      while (t < 120) {
        const home = int(2, 5), out = chance(0.1) ? int(30, 65) : int(10, 26);
        homeTrips.push({ driverId: d.id, left: daysAgo(t + home + out).slice(0, 10), back: first && chance(0.8) ? null : daysAgo(t + home).slice(0, 10), request: pick(["on_time", "on_time", "on_time", "moved_later", "open"] as const) });
        t += home + out; first = false;
      } }
    if (chance(0.25)) notes.push({ id: `N${notes.length + 1}`, driverId: d.id, at: daysAgo(int(5, 200)).slice(0, 10), by: "Safety team", topic: pick(["HOS refresher", "Following distance", "Pre-trip inspection", "Speed management"]), signed: chance(0.8) });
  }

  // Planted patterns: state hot spot (393.9 lamps in TN), truck repeat (T1003 brakes)
  const ptg = drivers.filter((d) => d.companyId === "PTG");
  for (let k = 0; k < 7; k++) {
    const d = ptg[k * 3];
    const insp = `TN${int(1000000, 9999999)}`;
    push({ companyId: "PTG", type: "violation", code: "395.8E", source: "fmcsa", externalRef: insp, occurredAt: daysAgo(int(2, 80)), state: "TN", driverId: d.id, unitId: d.unitId, attributes: { severity: 7, title: "False log" } });
  }
  const t = units[2];
  for (const [k, d] of [ptg[1], ptg[2], ptg[4]].entries())
    push({ companyId: "PTG", type: "violation", code: "393.47", source: "fmcsa", externalRef: `TX${int(1e6, 9e6)}`, occurredAt: daysAgo(10 + k * 20), state: "TX", driverId: d.id, unitId: t.id, attributes: { severity: 4, title: "Brake lining" } });
  workOrders.push({ id: "WO-5512", unitId: t.id, title: "Brake inspection", openedAt: daysAgo(5).slice(0, 10) });
  workOrders.push({ id: "WO-5398", unitId: units[7].id, title: "Lamp replacement", openedAt: daysAgo(60).slice(0, 10), closedAt: daysAgo(55).slice(0, 10) });

  // Records awaiting a person (review queue / unmatched)
  for (let k = 0; k < 9; k++) {
    const d = pick(drivers);
    push({ companyId: d.companyId, type: "violation", code: pick(CODES).code, source: "fmcsa", externalRef: `OK${int(1e6, 9e6)}`, occurredAt: daysAgo(int(1, 40)), state: pick(STATES), driverId: k < 5 ? d.id : undefined, unitId: d.unitId,
      matchConfidence: k < 5 ? +(0.7 + r() * 0.24).toFixed(2) : +(0.4 + r() * 0.25).toFixed(2), status: k < 5 ? "needs_review" : "unmatched", attributes: { severity: 5, title: "Inspection violation" } });
  }
  return { units, drivers, events, workOrders, notes, homeTrips };
}

export const SEED = build();

export const CSA_THRESHOLDS: Record<string, number> = { "Unsafe Driving": 65, "Hours of Service": 65, "Driver Fitness": 80, "Drugs/Alcohol": 80, "Vehicle Maintenance": 80, "Crash Indicator": 65 };
export const CSA: { company: CompanyId; basic: string; percentile: number | null }[] = COMPANIES.flatMap((c, ci) =>
  Object.keys(CSA_THRESHOLDS).map((b, bi) => ({ company: c, basic: b, percentile: b === "Drugs/Alcohol" ? null : b === "Crash Indicator" && ci % 2 ? null : (37 * (ci + 2) + 23 * (bi + 1)) % 92 })),
);
