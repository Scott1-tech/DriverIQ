/** Approximate state centres (lat, lng) for pin fallback. */
export const STATE_CENTER: Record<string, [number, number]> = {
  AL:[32.8,-86.8],AK:[64.7,-152.4],AZ:[34.3,-111.7],AR:[34.9,-92.4],CA:[37.2,-119.5],CO:[39.0,-105.5],CT:[41.6,-72.7],DE:[39.0,-75.5],DC:[38.9,-77.0],FL:[28.6,-82.4],
  GA:[32.7,-83.4],HI:[20.8,-156.3],ID:[44.4,-114.6],IL:[40.0,-89.2],IN:[39.9,-86.3],IA:[42.1,-93.5],KS:[38.5,-98.4],KY:[37.5,-85.3],LA:[31.1,-92.0],ME:[45.4,-69.2],
  MD:[39.0,-76.8],MA:[42.3,-71.8],MI:[44.3,-85.4],MN:[46.3,-94.3],MS:[32.7,-89.7],MO:[38.4,-92.5],MT:[47.0,-109.6],NE:[41.5,-99.8],NV:[39.3,-116.6],NH:[43.7,-71.6],
  NJ:[40.2,-74.7],NM:[34.4,-106.1],NY:[42.9,-75.5],NC:[35.6,-79.4],ND:[47.5,-100.5],OH:[40.3,-82.8],OK:[35.6,-97.5],OR:[43.9,-120.6],PA:[40.9,-77.8],RI:[41.7,-71.5],
  SC:[33.9,-80.9],SD:[44.4,-100.2],TN:[35.9,-86.4],TX:[31.5,-99.3],UT:[39.3,-111.7],VT:[44.1,-72.7],VA:[37.5,-78.9],WA:[47.4,-120.5],WV:[38.6,-80.6],WI:[44.6,-89.9],WY:[43.0,-107.6],
};
/** County centres are loaded from the Census gazetteer later; empty map → falls back to state centre. */
export const COUNTY_CENTER: Record<string, [number, number]> = {};

export type Placement = "Samsara GPS" | "County centre" | "State centre";
export interface Pin { id: string; lat: number; lng: number; color: string; size: number; label: string; href: string; placement: Placement }

const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
/** Best first: GPS → county centre (spread) → state centre (spread). */
export function placePin(id: string, state?: string, county?: string, gps?: { lat: number; lng: number }): { lat: number; lng: number; placement: Placement } | null {
  if (gps) return { ...gps, placement: "Samsara GPS" };
  const h = hash(id), dx = ((h & 0xff) / 255 - 0.5), dy = (((h >> 8) & 0xff) / 255 - 0.5);
  const c = county && state ? COUNTY_CENTER[`${state}|${county}`] : undefined;
  if (c) return { lat: c[0] + dy * 0.15, lng: c[1] + dx * 0.15, placement: "County centre" };
  const s = state ? STATE_CENTER[state] : undefined;
  return s ? { lat: s[0] + dy * 1.6, lng: s[1] + dx * 2.2, placement: "State centre" } : null;
}
