/** Recognising our trucks in other people's records. Pure. */
import type { FleetEvent } from "./types";

const NOISE = /^(UNIT|UNT|TRK|TRUCK|TRACTOR|NO|WHITE|WHT|WHI|WH|BLACK|BLK|BLUE|BLU|RED|GREEN|GRN|GRAY|GREY|GRY|SILVER|SIL|SLV|YELLOW|YEL|ORANGE|ORG|MAROON|MAR|BROWN|BRO|PURPLE|PUR)(?=$|[^A-Z])/;
/** Officers write "UNIT 1260", "WHT/218" or "300 - WHI" (white). Keeps the truck number; undefined when there is none. */
export function cleanTruckNumber(text?: string): string | undefined {
  const parts = (text ?? "").toUpperCase().replace(/([A-Z]{2,})(\d)/g, "$1 $2").replace(/(\d)([A-Z]{2,})/g, "$1 $2").split(/[\s/#.,-]+/).filter((p) => p && !NOISE.test(p));
  const number = parts.join("-");
  return /\d/.test(number) ? number : undefined;
}
export const sameId = (a?: string, b?: string) => !!a && !!b && a.replace(/[\s-]/g, "").toUpperCase() === b.replace(/[\s-]/g, "").toUpperCase();

/** Learns which VIN belongs to which truck from records that carry both. A VIN seen with two of our trucks equally often is left out. */
export function learnVins(events: Pick<FleetEvent, "externalRef" | "attributes">[], units: { id: string; number: string; vin?: string }[]): Map<string, string> {
  const seen = new Map<string, Map<string, Set<string>>>(); // vin → truck → inspections
  for (const e of events) {
    const h = e.attributes.matchHints, unit = h?.vin && units.find((u) => sameId(u.number, h.unitNumber));
    if (!unit) continue;
    const byUnit = seen.get(h!.vin!) ?? seen.set(h!.vin!, new Map()).get(h!.vin!)!;
    (byUnit.get(unit.id) ?? byUnit.set(unit.id, new Set()).get(unit.id)!).add(e.externalRef);
  }
  const out = new Map<string, string>();
  for (const [vin, byUnit] of seen) {
    const [first, second] = [...byUnit].sort((a, b) => b[1].size - a[1].size);
    if (!second || first[1].size > second[1].size) out.set(vin, first[0]);
  }
  return out;
}
