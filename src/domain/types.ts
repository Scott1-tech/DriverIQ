/** Pure domain types. No framework or IO imports allowed in src/domain. */
/** ISO-8601 date-time string, e.g. "2026-12-11T12:00:00.000Z". Every date in the domain uses this; the reference date is always called `asOf`. */
export type IsoDateTime = string;

/** Result of a validation: never a bare string where null means "ok". */
export type Validation = { ok: true } | { ok: false; reason: string };

export const COMPANIES = ["PTG", "OSY", "CFT", "RMR", "G1"] as const;
export type CompanyId = (typeof COMPANIES)[number];

export const COMPANY_NAMES: Record<CompanyId, string> = {
  PTG: "Premier Trucking Group",
  OSY: "OSY Group",
  CFT: "Cargo Freight Trucking",
  RMR: "RMR Transportation",
  G1: "Grand One LLC",
};

export type Category = "compliance" | "accidents" | "ontime" | "reliability" | "behaviour";
export const CATEGORIES: Category[] = ["compliance", "accidents", "ontime", "reliability", "behaviour"];
export const CATEGORY_LABEL: Record<Category, string> = {
  compliance: "Compliance",
  accidents: "Accidents",
  ontime: "On-time",
  reliability: "Reliability",
  behaviour: "Behaviour",
};

export type EventType =
  | "inspection"
  | "violation"
  | "accident"
  | "claim"
  | "safety_event"
  | "load"
  | "refusal"
  | "mvr_item";

export type EventStatus = "unmatched" | "needs_review" | "verified" | "voided";
export type Source = "samsara" | "datatruck" | "fmcsa" | "sambasafety" | "claims_sheet" | "documents";

export type Fault = "preventable" | "non_preventable" | "pending";
export type LateCause = "driver" | "shipper_receiver" | "breakdown" | "weather" | "dispatch";
export type DisputeStatus = "open" | "won" | "lost";

export interface EventAttributes {
  severity?: number; // CSA severity 1-10
  oos?: boolean; // out-of-service
  /** Plate (or VIN) of the trailer, when the violation was on the trailer and not on the truck. */
  trailer?: string;
  level?: number; // inspection level
  violationCount?: number; // for inspections
  fault?: Fault;
  injury?: boolean;
  towaway?: boolean;
  late?: boolean;
  lateCause?: LateCause;
  dispute?: DisputeStatus;
  behavior?: "speeding" | "phone" | "seatbelt" | "harsh_brake" | "following";
  mphOver?: number;
  durationSec?: number;
  zone?: "work" | "school";
  reviewerConfirmed?: boolean;
  mvrSeverity?: "major" | "minor";
  mvrVerified?: boolean;
  approvedReason?: boolean;
  title?: string;
  cost?: number;
  place?: string;
  what?: "other_hit_us" | "parked" | "road_weather";
  hoursIntoShift?: number;
  county?: string;
  crashType?: string;
  stop?: "pickup" | "delivery";
  receiver?: string;
  minutesLate?: number;
  noShow?: boolean;
  /** Raw identifiers from the source, used only by the matcher. */
  matchHints?: { sourceDriverId?: string; cdl?: string; cdlState?: string; vin?: string; plate?: string; unitNumber?: string; name?: string; reportNumber?: string };
}

export interface FleetEvent {
  id: string;
  companyId: CompanyId;
  type: EventType;
  code?: string;
  source: Source;
  externalRef: string; // proof id: inspection #, claim #, load id, Samsara id, MVR report
  proofUrl?: string;
  occurredAt: string; // ISO
  state?: string;
  driverId?: string;
  unitId?: string;
  matchConfidence?: number;
  status: EventStatus;
  attributes: EventAttributes;
}

export interface LedgerLine {
  eventId: string;
  ruleId: string;
  ruleVersion: number;
  category: Category;
  points: number;
  counted: boolean;
  reason: string; // short reason when not counted / rule label when counted
  date: string;
  proof: string;
  target: "driver" | "unit" | "none";
}

export type Tier = "low" | "medium" | "high";
export type Band = "good" | "watch" | "act";
