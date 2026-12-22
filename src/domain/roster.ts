/** Driver list upload. Pure: spreadsheet cells → checked rows → what would change. Nothing here touches the database. */
import { CARRIERS } from "./companies";
import { COMPANIES, COMPANY_NAMES, type CompanyId } from "./types";

export const ROSTER_COLUMNS = [
  { key: "name", label: "Name", required: true, match: /^(full |driver |driver full )?name$|^driver$/ },
  { key: "first", label: "First name", match: /^first( name)?$/ },
  { key: "last", label: "Last name", match: /^(last|sur)( ?name)?$/ },
  { key: "company", label: "Company", match: /^company( code| name)?$|^carrier$|^(us)?dot( number| #)?$/ },
  { key: "cdlState", label: "CDL state", match: /^(cdl|license|dl|licence)( issuing)? state$|^state of issue$/ },
  { key: "cdlExpires", label: "CDL expires", match: /^(cdl|license|dl|licence) exp/ },
  { key: "cdl", label: "CDL number", match: /^(cdl|license|dl|licence|drivers? license)( number| no| #)?$/ },
  { key: "hireDate", label: "Hire date", required: true, match: /^(hire|hired|start)( date| on)?$|^date (of hire|hired)$/ },
  { key: "medExpires", label: "Medical card expires", match: /^(med|medical|dot medical|physical)( card| cert| certificate)? exp/ },
  { key: "truckSince", label: "Truck since", match: /^(in )?(this )?(truck|unit) (since|from|start)/ },
  { key: "truck", label: "Truck", match: /^(truck|unit|tractor)( number| no| #)?$/ },
  { key: "phone", label: "Phone", match: /^(phone|mobile|cell)( number| phone)?$/ },
  { key: "loads", label: "Loads 12 months", match: /^loads/ },
  { key: "miles", label: "Miles 12 months", match: /^(miles|mileage)/ },
] as const satisfies readonly { key: string; label: string; match: RegExp; required?: boolean }[];
type Key = (typeof ROSTER_COLUMNS)[number]["key"];

export interface RosterRow {
  line: number; companyId: CompanyId; name: string; hireDate: string; cdl?: string; cdlState?: string; cdlExpires?: string; medExpires?: string;
  truck?: string; truckSince?: string; phone?: string; loads?: number; miles?: number;
}
export interface RosterProblem { line: number; name: string; message: string }
export const MAX_ROWS = 2000;

const tidy = (h: unknown) => String(h ?? "").toLowerCase().replace(/[_*:.()'’]/g, " ").replace(/\s+/g, " ").trim();
const text = (v: unknown) => (v == null ? "" : v instanceof Date ? "" : String(v)).replace(/\s+/g, " ").trim();

/** 2026-12-01, 12/1/2026 (month first), 12/1/26 or an Excel date. "" → undefined; anything else → null. */
export function parseDay(v: unknown): string | null | undefined {
  if (v == null || v === "") return undefined;
  if (v instanceof Date) return Number.isNaN(+v) ? null : v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (!s) return undefined;
  let y: number, m: number, d: number;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/), us = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/);
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  else if (us) [y, m, d] = [us[3].length === 2 ? 2000 + +us[3] : +us[3], +us[1], +us[2]];
  else return null;
  const out = new Date(Date.UTC(y, m - 1, d));
  return y >= 1950 && y < 2100 && out.getUTCMonth() === m - 1 && out.getUTCDate() === d ? out.toISOString().slice(0, 10) : null;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function findCompany(s: string): CompanyId | undefined {
  const p = plain(s);
  return p ? COMPANIES.find((c) => [c, CARRIERS[c].legalName, CARRIERS[c].dot, COMPANY_NAMES[c]].some((x) => plain(x) === p)) : undefined;
}

export function parseRoster(table: unknown[][], opts: { defaultCompany?: CompanyId; allowed: CompanyId[]; today: string }) {
  // Lists often start with a title line, so take the first line that has a name column.
  const isHead = (r: unknown[]) => r.some((h) => ROSTER_COLUMNS[0].match.test(tidy(h))) || (r.some((h) => ROSTER_COLUMNS[1].match.test(tidy(h))) && r.some((h) => ROSTER_COLUMNS[2].match.test(tidy(h))));
  const headAt = table.slice(0, 10).findIndex(isHead);
  if (headAt < 0) throw new Error("No “Name” column found. The first line must hold the column names.");
  const at = new Map<Key, number>(), ignored: string[] = [];
  table[headAt].forEach((h, i) => {
    const t = tidy(h), col = ROSTER_COLUMNS.find((c) => c.match.test(t) && !at.has(c.key));
    if (col) at.set(col.key, i); else if (t) ignored.push(String(h).trim());
  });
  if (!at.has("hireDate")) throw new Error("No “Hire date” column found. Scores need it.");
  if (!at.has("company") && !opts.defaultCompany) throw new Error("No “Company” column found. Choose the company for this list above.");
  const body = table.slice(headAt + 1);
  if (body.length > MAX_ROWS) throw new Error(`Up to ${MAX_ROWS} drivers per file`);

  const rows: RosterRow[] = [], problems: RosterProblem[] = [], seen = new Map<string, number>();
  body.forEach((r, i) => {
    if (r.every((c) => c == null || String(c).trim() === "")) return;
    const line = headAt + i + 2, cell = (k: Key) => (at.has(k) ? r[at.get(k)!] : undefined);
    let name = text(cell("name")) || [text(cell("first")), text(cell("last"))].filter(Boolean).join(" ");
    const flipped = name.match(/^([^,]+),(?!\s*(?:jr|sr|i{2,3}|iv)\b)\s*([^,]+)$/i); // "Roe, Jane" → "Jane Roe"
    if (flipped) name = `${flipped[2]} ${flipped[1]}`;
    const bad: string[] = [];
    if (name.length < 3) bad.push("name is missing");
    const co = text(cell("company")), companyId = co ? findCompany(co) : opts.defaultCompany;
    if (!companyId) bad.push(co ? `unknown company “${co}”` : "company is missing");
    else if (!opts.allowed.includes(companyId)) bad.push(`you can't add drivers to ${companyId}`);
    const day = (k: Key, label: string) => { const d = parseDay(cell(k)); if (d === null) bad.push(`${label} “${text(cell(k))}” is not a date`); return d ?? undefined; };
    const hireDate = day("hireDate", "hire date"), cdlExpires = day("cdlExpires", "CDL expiry"), medExpires = day("medExpires", "medical card expiry"), truckSince = day("truckSince", "truck since");
    if (!hireDate && !bad.some((b) => b.startsWith("hire date"))) bad.push("hire date is missing");
    if (hireDate && hireDate > opts.today) bad.push("hire date is in the future");
    const cdl = text(cell("cdl")).replace(/[ -]/g, "").toUpperCase(), cdlState = text(cell("cdlState")).toUpperCase();
    if (cdl && !/^[A-Z0-9]{5,20}$/.test(cdl)) bad.push(`CDL number “${text(cell("cdl"))}” doesn't look right`);
    if (cdl && !/^[A-Z]{2}$/.test(cdlState)) bad.push(cdlState ? `CDL state “${cdlState}”: use two letters` : "CDL state is missing");
    const truck = text(cell("truck")).replace(/^#\s*/, "");
    if (truck.length > 12) bad.push("truck number is too long");
    const count = (k: Key, label: string) => { const s = text(cell(k)).replace(/,/g, ""); if (!s) return undefined; const n = Math.round(Number(s)); if (!Number.isFinite(n) || n < 0 || n > 1_000_000) { bad.push(`${label} “${s}” is not a number`); return undefined; } return n; };
    const loads = count("loads", "loads"), miles = count("miles", "miles");
    const id = cdl ? `${cdl}|${cdlState}` : `${companyId}|${name.toLowerCase()}`;
    if (!bad.length && seen.has(id)) bad.push(`same driver as line ${seen.get(id)}`);
    if (bad.length) { problems.push({ line, name: name || "–", message: bad.join("; ") }); return; }
    seen.set(id, line);
    rows.push({ line, companyId: companyId!, name, hireDate: hireDate!, cdl: cdl || undefined, cdlState: cdl ? cdlState : undefined, cdlExpires, medExpires, truck: truck || undefined, truckSince: truck ? truckSince : undefined, phone: text(cell("phone")) || undefined, loads, miles });
  });
  if (!rows.length && !problems.length) throw new Error("The file has column names but no drivers");
  return { rows, problems, used: ROSTER_COLUMNS.filter((c) => at.has(c.key)).map((c) => c.label), ignored };
}

/** Database columns this upload may write. */
export interface DriverRecord {
  id: string; company_id: string; full_name: string; cdl_hash: string | null; cdl_last4: string | null; cdl_state: string | null; hire_date: string | null;
  cdl_expires: string | null; med_expires: string | null; phone: string | null; current_unit_id: string | null; loads_12m: number; miles_12m: number;
}
export type PlannedDriver = { row: RosterRow; status: "new" | "update" | "same"; record: DriverRecord; note?: string };

/**
 * Same person = same CDL, else same name in the same company. A blank cell never erases what is already stored.
 * `unitId` turns a truck number into its id (undefined while only checking, when the truck may not exist yet).
 */
export function planRoster(rows: RosterRow[], existing: DriverRecord[], deps: { hash: (cdl: string, state: string) => string; newId: () => string; unitId: (company: string, truck: string) => string | undefined; /** Last day of a driver who left. */ leftOn?: (driverId: string) => string | undefined }) {
  const byCdl = new Map(existing.filter((d) => d.cdl_hash).map((d) => [d.cdl_hash!, d]));
  const byName = new Map<string, DriverRecord[]>();
  const nameKey = (c: string, n: string) => `${c}|${n.toLowerCase().replace(/\s+/g, " ").trim()}`;
  for (const d of existing) { const k = nameKey(d.company_id, d.full_name); byName.set(k, [...(byName.get(k) ?? []), d]); }
  const planned: PlannedDriver[] = [], problems: RosterProblem[] = [], taken = new Map<string, number>();
  for (const row of rows) {
    const no = (message: string) => problems.push({ line: row.line, name: row.name, message });
    const hash = row.cdl ? deps.hash(row.cdl, row.cdlState!) : null;
    let prev = hash ? byCdl.get(hash) : undefined, note: string | undefined;
    if (prev && prev.company_id !== row.companyId) { no("this CDL already belongs to a driver in another company"); continue; }
    if (!prev) {
      const named = byName.get(nameKey(row.companyId, row.name)) ?? [];
      const fits = named.filter((d) => !hash || !d.cdl_hash);
      if (fits.length > 1) { no("two drivers already have this name: add the CDL number"); continue; }
      prev = fits[0];
      if (!prev && named.length) note = "Same name as another driver, different CDL: added separately";
    }
    if (prev && taken.has(prev.id)) { no(`same driver as line ${taken.get(prev.id)}`); continue; }
    const left = prev && deps.leftOn?.(prev.id);
    if (left) { no(`marked as left on ${left}. If they are back, press "Bring back" on their page first`); continue; }
    if (prev) taken.set(prev.id, row.line);
    const unit = row.truck ? deps.unitId(row.companyId, row.truck) : undefined;
    const record: DriverRecord = {
      id: prev?.id ?? deps.newId(), company_id: row.companyId, full_name: row.name,
      cdl_hash: hash ?? prev?.cdl_hash ?? null, cdl_last4: row.cdl?.slice(-4) ?? prev?.cdl_last4 ?? null, cdl_state: row.cdlState ?? prev?.cdl_state ?? null,
      hire_date: row.hireDate, cdl_expires: row.cdlExpires ?? prev?.cdl_expires ?? null, med_expires: row.medExpires ?? prev?.med_expires ?? null,
      phone: row.phone ?? prev?.phone ?? null, current_unit_id: unit ?? prev?.current_unit_id ?? null,
      loads_12m: row.loads ?? prev?.loads_12m ?? 0, miles_12m: row.miles ?? prev?.miles_12m ?? 0,
    };
    const newTruck = !!row.truck && !unit; // truck not in the system yet
    const changed = !prev || newTruck || (Object.keys(record) as (keyof DriverRecord)[]).some((k) => (record[k] ?? null) !== (prev![k] ?? null));
    planned.push({ row, record, note, status: !prev ? "new" : changed ? "update" : "same" });
  }
  return { planned, problems };
}

export interface OpenAssignment { id: string; driver_id: string; unit_id: string; starts_at: string }
/** "Drives this truck since": one new row per driver, and their previous truck ends that day. Uploading twice changes nothing. */
export function planAssignments(planned: PlannedDriver[], open: OpenAssignment[]) {
  const add: { company_id: string; driver_id: string; unit_id: string; starts_at: string }[] = [], end: { id: string; ends_at: string }[] = [];
  const mine = new Map<string, OpenAssignment[]>();
  for (const a of open) mine.set(a.driver_id, [...(mine.get(a.driver_id) ?? []), a]);
  for (const { row, record } of planned) {
    if (!row.truckSince || !record.current_unit_id) continue;
    const have = mine.get(record.id) ?? [];
    if (have.some((a) => a.unit_id === record.current_unit_id)) continue;
    const since = `${row.truckSince}T00:00:00.000Z`;
    add.push({ company_id: record.company_id, driver_id: record.id, unit_id: record.current_unit_id, starts_at: since });
    for (const a of have) end.push({ id: a.id, ends_at: Date.parse(a.starts_at) > Date.parse(since) ? a.starts_at : since });
  }
  return { add, end };
}
