/** Plain-language explanations of points, events and findings. Fixed templates only, never AI. Pure. */
import type { Finding } from "./patterns";
import type { RuleSet } from "./rules";
import { evaluateEvent, isTruckFault, type DriverScore } from "./scoring";
import { CATEGORIES, type Category, type FleetEvent, type IsoDateTime, type LateCause, type LedgerLine } from "./types";

const DAY = 86_400_000, MONTH = 30.4375 * DAY;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export interface Fact { label: string; text: string }

/** "Aug 28", or "Aug 28, 2027" when the year is not this year. */
export function shortDate(iso: IsoDateTime, asOf: IsoDateTime): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}${y === Number(asOf.slice(0, 4)) ? "" : `, ${y}`}`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const CAUSE: Record<LateCause, string> = { driver: "the driver", shipper_receiver: "the shipper or receiver", breakdown: "a breakdown", weather: "weather", dispatch: "dispatch" };

// ── one ledger line ──────────────────────────────────────────────────────────
/** Why this line counts, or why it does not. */
export function explainLine(l: LedgerLine, e: FleetEvent | undefined, rules: RuleSet, asOf: IsoDateTime): string {
  if (!e) return "Harsh braking and following too close, per 1,000 miles, are above the company average.";
  const a = e.attributes;
  if (l.counted) switch (l.ruleId) {
    case "csa_violation": {
      const sev = a.severity ?? 1, per = Math.abs(rules.rules.csa_violation.points), weight = Math.round(Math.abs(l.points) / (sev * per || 1));
      const age = weight === 3 ? "under 6 months old" : weight === 2 ? "6 to 12 months old" : "over 12 months old";
      return `${l.target === "unit" ? "Truck fault: the points go to the truck, not the driver. " : ""}Severity ${sev} × ${weight} because it is ${age}${per === 1 ? "" : `, × ${per}`}.`;
    }
    case "oos_violation": return "The driver was put out of service, which costs extra.";
    case "clean_inspection": return "No violations found, which earns points back.";
    case "preventable_accident": return "A person decided this accident was preventable.";
    case "accident_injury_towaway": return "Extra because someone was hurt or a vehicle was towed.";
    case "late_delivery": return "The cause was set to the driver.";
    case "refused_load": return a.noShow ? "The driver did not show up." : "Refused without an approved reason.";
    case "severe_speeding": return a.zone ? `Speeding in a ${a.zone} zone.` : "15 mph or more over the limit for at least a minute.";
    case "phone_seatbelt": return "A reviewer confirmed this event.";
    case "mvr_major": case "mvr_minor": return "On the driver's license record, and checked by a person.";
    default: return l.reason;
  }
  if (e.status === "voided") return "Removed: a person decided it does not belong here.";
  if (e.status !== "verified") return "We are not sure who the driver was. It counts only after a person confirms.";
  const reasons: Record<string, string> = {
    "No proof": "There is no record number, and no proof means no points.",
    "Dispute won": "The dispute was won, so it was removed.",
    Disputed: "It is being disputed. Points are frozen until there is an answer.",
    Expired: "Too old to count.",
    "Not clean": "Violations were found, so there are no bonus points. Each violation is listed on its own.",
    "Fault pending": "Nobody has decided yet whether it was preventable.",
    "Non-preventable": "A person decided the driver could not have prevented it.",
    "Counted via accident": "Counted once, on the accident itself.",
    "No cause code": "Nobody has set the cause yet. Without a cause it never counts.",
    "Approved reason": "The reason for refusing was approved.",
    "<10 mph over": "Less than 10 mph over the limit.",
    "Not severe": "Below the severe line: 15 mph over for a minute, or any speeding in a work or school zone.",
    "Not confirmed": "Nobody has checked this event yet. It costs nothing until someone does.",
    "Not verified": "Nobody has checked this license record yet. It costs nothing until someone does.",
    "Rate-based": "One event alone costs nothing. Only a rate above the company average does.",
  };
  if (l.reason.startsWith("Cause: ")) return `Caused by ${CAUSE[a.lateCause ?? "driver"]}, not the driver.`;
  if (l.reason === "Not clean" && !a.violationCount) return "Only Level 1, 2 or 3 inspections earn points.";
  return reasons[l.reason] ?? (l.ruleId === "csa_violation" ? "More than 24 months old, so it no longer counts." : l.reason);
}

const total = (e: FleetEvent, rules: RuleSet, asOf: IsoDateTime, target?: "driver" | "unit") =>
  evaluateEvent(e, rules, { asOf }).filter((l) => l.counted && (!target || l.target === target)).reduce((s, l) => s + l.points, 0);

/** The next date this event's points change by themselves, and what they become. */
export function nextChange(e: FleetEvent, rules: RuleSet, asOf: IsoDateTime): { at: IsoDateTime; points: number } | null {
  const now = total(e, rules, asOf);
  if (!now) return null;
  const from = Date.parse(e.occurredAt);
  for (const m of [...new Set([6, 12, 24, ...Object.values(rules.rules).map((r) => r.expiresMonths)])].sort((a, b) => a - b)) {
    const at = new Date(from + m * MONTH + 1000).toISOString();
    if (at <= asOf) continue;
    const points = total(e, rules, at);
    if (points !== now) return { at, points };
  }
  return null;
}
export function explainNextChange(e: FleetEvent, rules: RuleSet, asOf: IsoDateTime): string | null {
  const n = nextChange(e, rules, asOf);
  return n && (n.points ? `Becomes ${signed(n.points)} on ${shortDate(n.at, asOf)}.` : `Stops counting on ${shortDate(n.at, asOf)}.`);
}

/** The decision a person still has to make about this event, if any. */
export function openDecision(e: FleetEvent): { tab: "match" | "fault" | "late" | "confirm" | "dispute"; label: string } | null {
  const a = e.attributes;
  if (e.status === "needs_review" || e.status === "unmatched") return { tab: "match", label: "Pick the driver" };
  if (e.status !== "verified") return null;
  if (e.type === "accident" && (!a.fault || a.fault === "pending")) return { tab: "fault", label: "Decide fault" };
  if (e.type === "load" && a.late && !a.lateCause) return { tab: "late", label: "Pick a cause" };
  if (e.type === "mvr_item" && !a.mvrVerified) return { tab: "confirm", label: "Check record" };
  if (e.type === "safety_event" && (a.behavior === "phone" || a.behavior === "seatbelt") && !a.reviewerConfirmed) return { tab: "confirm", label: "Check event" };
  if (e.type === "violation" && a.dispute === "open") return { tab: "dispute", label: "Record the answer" };
  return null;
}

// ── one event ────────────────────────────────────────────────────────────────
export interface EventNames { title: string; driver?: string; truck?: string }
export function explainEvent(e: FleetEvent, rules: RuleSet, asOf: IsoDateTime, names: EventNames): Fact[] {
  const a = e.attributes, on = shortDate(e.occurredAt, asOf), where = e.state ? ` in ${e.state}` : "", who = names.driver ?? "The driver";
  const lines = evaluateEvent(e, rules, { asOf });
  const truckFault = isTruckFault(e, rules);
  const happened = {
    violation: `An inspector${where} wrote up ${names.title}${e.code && e.code !== names.title ? ` (${e.code})` : ""} on ${on}.`,
    inspection: `${a.level ? `Level ${a.level} inspection` : "Inspection"}${where} on ${on}. ${a.violationCount ? `${plural(a.violationCount, "violation")} found.` : "No violations found."}`,
    accident: `${names.title} on ${on}${a.place ? ` at ${a.place}` : where}.${a.injury ? " Someone was hurt." : ""}${a.towaway ? " A vehicle was towed." : ""}`,
    claim: `Insurance claim on ${on}.`,
    load: `Load ${e.externalRef} was late at ${a.stop === "pickup" ? "pickup" : "delivery"} on ${on}${a.minutesLate ? `, by ${a.minutesLate} minutes` : ""}.`,
    refusal: `${a.noShow ? "No-show for" : "Refused"} load ${e.externalRef} on ${on}.`,
    mvr_item: `${names.title} on the license record, dated ${on}.`,
    safety_event: `${names.title} on ${on}${a.mphOver ? `, ${a.mphOver} mph over` : ""}${a.durationSec ? ` for ${a.durationSec} seconds` : ""}.`,
  }[e.type];
  const fault = e.status !== "verified" ? null
    : e.type === "violation" ? (truckFault ? `The ${e.attributes.trailer ? `trailer (${e.attributes.trailer})` : `truck${names.truck ? ` (${names.truck})` : ""}`}. ${who} loses no points.` : `${who}. This kind of violation is in the driver's control.`)
    : e.type === "accident" ? (a.fault === "preventable" ? `${who}: ruled preventable.` : a.fault === "non_preventable" ? "Not the driver: ruled not preventable." : "Not decided yet.")
    : e.type === "load" ? (a.lateCause ? `Caused by ${CAUSE[a.lateCause]}.` : "Not decided yet.") : null;
  const driver = total(e, rules, asOf, "driver"), unit = total(e, rules, asOf, "unit");
  const counted = lines.some((l) => l.counted);
  return [
    { label: "What happened", text: happened },
    ...(lines.length ? [{ label: counted ? "Why it counts" : "Why it doesn't count", text: lines.filter((l) => l.counted === counted).map((l) => explainLine(l, e, rules, asOf)).join(" ") }] : []),
    ...(fault ? [{ label: "Whose fault", text: fault }] : []),
    { label: driver > 0 ? "What it earns" : "What it costs", text: driver ? `${signed(driver)} for ${who === "The driver" ? "the driver" : who}.` : unit ? `${signed(unit)} on the ${e.attributes.trailer ? "trailer" : "truck"}. Nothing for the driver.` : "Nothing." },
    ...(counted ? [{ label: "When it changes", text: explainNextChange(e, rules, asOf) ?? "No change expected." }] : []),
  ];
}

// ── one finding (pattern) ────────────────────────────────────────────────────
export interface FindingNames {
  asOf: IsoDateTime;
  driver: (id: string) => string;
  truck: (id: string) => string;
  code: (code: string) => string;
  /** CSA alert line for a company and category. */
  csaLine: (company: string, basic: string) => number;
  /** Driver score 30 days ago and now. */
  score: (driverId: string) => { before: number | null; now: number | null };
}
const BEHAVIOR: Record<string, string> = { speeding: "speeding", harsh_brake: "harsh braking", following: "following too close", phone: "phone use", seatbelt: "no seatbelt" };

/** Headline, one-line reason and the full answer sheet for a pattern. `events` = the finding's evidence. */
export function explainFinding(f: Finding, events: FleetEvent[], rules: RuleSet, n: FindingNames): { headline: string; why: string; facts: Fact[] } {
  const p = rules.patterns, k = f.keys, asOf = n.asOf;
  const evs = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const days = evs.length ? Math.max(1, Math.round((Date.parse(evs[evs.length - 1].occurredAt.slice(0, 10)) - Date.parse(evs[0].occurredAt.slice(0, 10))) / DAY)) : 0;
  const dates = [...new Set(evs.map((e) => shortDate(e.occurredAt, asOf)))], on = dates.length > 6 ? `${dates.length} days, the last on ${dates[dates.length - 1]}` : list(dates);
  const drivers = [...new Set(evs.map((e) => e.driverId).filter((x): x is string => !!x))];
  const sum = (t: "driver" | "unit") => evs.reduce((s, e) => s + total(e, rules, asOf, t), 0);
  /** When too few events are left inside the window, if nothing new happens. */
  const leaves = (min: number, window: number) => { const e = evs[evs.length - min]; return e ? shortDate(new Date(Date.parse(e.occurredAt) + window * DAY).toISOString(), asOf) : null; };
  const make = (headline: string, why: string, happened: string, rule: string, fault: string | null, cost: string, clears: string) => ({
    headline, why, facts: [{ label: "What happened", text: happened }, { label: "Why it was flagged", text: rule }, ...(fault ? [{ label: "Whose fault", text: fault }] : []), { label: "What it costs", text: cost }, { label: "When it clears", text: clears }],
  });
  switch (f.kind) {
    case "truck_repeat": {
      const r = p.truckRepeat, what = n.code(k.code), names = list(drivers.map(n.driver));
      return make(`Truck ${n.truck(k.unit)}: ${what}, ${f.count} times`, `${plural(drivers.length, "driver")} in ${plural(days, "day")}, so it is the truck.`,
        `Inspectors wrote up ${what} (${k.code}) on ${on}.`,
        `Your rule is ${r.minEvents} of the same truck fault in ${r.windowDays} days with at least ${plural(r.minDrivers, "driver")}. This is ${f.count} in ${plural(days, "day")} with ${plural(drivers.length, "driver")}.`,
        `The truck. ${names} ${drivers.length === 1 ? "loses" : "lose"} no points.`, `${signed(sum("unit"))} on the truck. Nothing for the drivers.`,
        `When a work order for this truck is closed after the last violation${leaves(r.minEvents, r.windowDays) ? `, or on ${leaves(r.minEvents, r.windowDays)} if nothing new happens` : ""}. It comes back if the fault does.`);
    }
    case "driver_repeat": {
      const r = p.driverRepeat, codes = [...new Set(evs.map((e) => e.code ?? k.group))], what = codes.length === 1 ? n.code(codes[0]) : list(codes.map(n.code)), stops = new Set(evs.map((e) => e.externalRef)).size;
      return make(`${n.driver(k.driver)}: ${codes.length === 1 ? what : `rule ${k.group}`}, ${f.count} times`, `${plural(f.count, "violation")} in ${plural(stops, "inspection")}${stops === 1 ? ". Check it isn't a duplicate." : ". Same habit, so coach it."}`,
        `Inspectors wrote up ${what} on ${on}, in ${plural(stops, "inspection")}.`,
        `Your rule is ${r.minEvents} violations of the same rule (${k.group}) in ${r.windowDays} days. This driver has ${f.count}.${stops === 1 ? " All are on one inspection, so check that it isn't listed twice by mistake." : ""}`,
        "The driver. Truck faults are never included here.", `${signed(sum("driver"))} for the driver.`,
        `${leaves(r.minEvents, r.windowDays) ? `On ${leaves(r.minEvents, r.windowDays)}, if nothing new happens.` : "When fewer are left inside the window."}`);
    }
    case "state_hot_spot": {
      const r = p.stateHotSpot, what = n.code(k.code);
      return make(`${k.state}: ${what} keeps coming up`, `${plural(f.count, "violation")}, ${plural(drivers.length, "driver")}, last ${r.windowDays} days.`,
        `${plural(drivers.length, "driver")} were written up for ${what} (${k.code}) in ${k.state}: ${plural(f.count, "violation")} in ${r.windowDays} days.`,
        `Your rule is ${r.minEvents} in ${r.windowDays} days with at least ${plural(r.minDrivers, "driver")}, at ${r.rateMultiple} times your normal rate or more.`,
        null, `${signed(sum("driver"))} for drivers and ${signed(sum("unit"))} on trucks, already counted on each one.`, `When fewer than ${r.minEvents} are left in the last ${r.windowDays} days${leaves(r.minEvents, r.windowDays) ? `: ${leaves(r.minEvents, r.windowDays)}, if nothing new happens` : ""}.`);
    }
    case "fleet_trend": {
      const r = p.fleetTrend, what = n.code(k.code);
      return make(`${k.company}: ${what} is rising`, `${f.count} in the last ${r.recentDays} days, up ${r.minIncreasePct}% or more.`,
        `${k.company} had ${plural(f.count, "violation")} for ${what} (${k.code}) in the last ${r.recentDays} days, from ${plural(drivers.length, "driver")}.`,
        `Your rule is ${r.minEvents} or more in ${r.recentDays} days, and at least ${r.minIncreasePct}% above the ${r.baselineDays} days before.`,
        null, `${signed(sum("driver"))} for drivers and ${signed(sum("unit"))} on trucks, already counted on each one.`, "When it slows down to its normal rate.");
    }
    case "behavior_spike": {
      const r = p.behaviorSpike, what = BEHAVIOR[k.behavior] ?? k.behavior, c = sum("driver");
      return make(`${n.driver(k.driver)}: ${what} far above average`, `${plural(f.count, "event")} in ${r.windowDays} days, for the second period running.`,
        `Samsara recorded ${plural(f.count, "event")} of ${what} in the last ${r.windowDays} days.`,
        `Your rule is ${r.multiple} times the fleet average per 1,000 miles, two ${r.windowDays}-day periods in a row.`,
        "The driver.", c ? `${signed(c)} for the driver.` : "No points from these events alone.", `When the rate drops below ${r.multiple} times the average.`);
    }
    case "score_drop": {
      const r = p.scoreDrop, s = n.score(k.driver);
      return make(`${n.driver(k.driver)}: score down ${plural(f.count, "point")}`, `From ${s.before ?? "–"} to ${s.now ?? "–"} in ${r.windowDays} days.`,
        `The score went from ${s.before ?? "–"} to ${s.now ?? "–"} in ${r.windowDays} days.`,
        `Your rule is a drop of ${r.minDrop} or more in ${r.windowDays} days, or falling below ${rules.bands.good} or ${rules.bands.watch}.`,
        null, "Nothing extra. The points were already taken by the events behind it.", `When the score recovers, or the drop is more than ${r.windowDays} days old.`);
    }
    case "csa_line": {
      const line = n.csaLine(k.company, k.basic), over = f.count >= line;
      return make(`${k.company}: ${k.basic} at ${f.count}%`, over ? `At or over the FMCSA alert line of ${line}%.` : `${line - f.count} below the FMCSA alert line of ${line}%.`,
        `FMCSA puts ${k.company} at ${f.count}% for ${k.basic}. Higher is worse.`,
        `The FMCSA alert line is ${line}%. The app warns you from ${line - p.csaLine.margin}%.`,
        null, "No driver points. Over the line, FMCSA can send warning letters and inspect you more often.", `When it falls below ${line - p.csaLine.margin}%. FMCSA updates this monthly.`);
    }
  }
}

/** Open decisions as questions: all waiting lines of one inspection are one "who was the driver?". */
export function questions(waiting: FleetEvent[]): FleetEvent[][] {
  const by = new Map<string, FleetEvent[]>();
  for (const e of waiting) {
    const key = openDecision(e)?.tab === "match" ? `${e.companyId}|${e.source}|${e.externalRef}` : e.id;
    (by.get(key) ?? by.set(key, []).get(key)!).push(e);
  }
  return [...by.values()];
}

/**
 * What counts for a company: every verified record, plus FMCSA inspections still waiting for a driver.
 * FMCSA files those under the company's own USDOT number, so they are the company's whoever drove.
 * A guessed driver is removed: driver scores and driver alerts use verified records only.
 */
export function companyRecords(events: FleetEvent[]): FleetEvent[] {
  return events.flatMap((e) => {
    if (e.status === "verified") return [e];
    const waits = (e.status === "unmatched" || e.status === "needs_review") && e.source === "fmcsa" && (e.type === "inspection" || e.type === "violation");
    return waits ? [{ ...e, driverId: undefined, matchConfidence: undefined }] : [];
  });
}

// ── decisions and scores ─────────────────────────────────────────────────────
/** What each answer to an open decision would change, e.g. "Driver: −3. Any other cause: nothing." */
export function decisionImpact(e: FleetEvent, rules: RuleSet, asOf: IsoDateTime): string {
  const d = openDecision(e);
  const pts = (attributes: FleetEvent["attributes"]) => { const x = { ...e, status: "verified" as const, attributes: { ...e.attributes, ...attributes } }; const drv = total(x, rules, asOf, "driver"), unit = total(x, rules, asOf, "unit"); return drv ? signed(drv) : unit ? `${signed(unit)} on the truck, nothing for the driver` : "nothing"; };
  switch (d?.tab) {
    case "match": return `If you confirm a driver: ${pts({})}. "Not ours": nothing.`;
    case "fault": return `Preventable: ${pts({ fault: "preventable" })}. Not preventable: nothing.`;
    case "late": return `Driver: ${pts({ lateCause: "driver" })}. Any other cause: nothing.`;
    case "confirm": return `Correct: ${pts({ mvrVerified: true, reviewerConfirmed: true })}. Not correct: nothing.`;
    case "dispute": return `Upheld: ${pts({ dispute: "lost" })}. Driver won: nothing.`;
    default: return "";
  }
}

export interface MainReason { category: Category; /** Points this area takes off the total score. */ costs: number; /** Points lost inside the area (may pass 100). */ lost: number; top: string[] }
/** The area that pulls the score down most, and the events behind it. Null when nothing does. */
export function mainReason(score: DriverScore, rules: RuleSet, title: (eventId: string) => string): MainReason | null {
  const costs = (c: Category) => ((100 - score.categories[c]) * rules.weights[c]) / 100;
  const category = [...CATEGORIES].sort((a, b) => costs(b) - costs(a))[0];
  if (costs(category) < 0.5) return null;
  const by = new Map<string, number>();
  let sum = 0;
  for (const l of score.ledger) if (l.counted && l.target === "driver" && l.category === category) { sum += l.points; if (l.points < 0) by.set(title(l.eventId), (by.get(title(l.eventId)) ?? 0) + l.points); }
  return { category, costs: Math.round(costs(category)), lost: -sum, top: [...by].sort((a, b) => a[1] - b[1]).slice(0, 2).map(([t]) => t) };
}
