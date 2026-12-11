const TILES: Record<string, [number, number]> = {
  AK:[0,0],ME:[11,0],VT:[10,1],NH:[11,1],WA:[1,2],ID:[2,2],MT:[3,2],ND:[4,2],MN:[5,2],IL:[6,2],WI:[7,2],MI:[8,2],NY:[9,2],RI:[10,2],MA:[11,2],
  OR:[1,3],NV:[2,3],WY:[3,3],SD:[4,3],IA:[5,3],IN:[6,3],OH:[7,3],PA:[8,3],NJ:[9,3],CT:[10,3],CA:[1,4],UT:[2,4],CO:[3,4],NE:[4,4],MO:[5,4],KY:[6,4],WV:[7,4],VA:[8,4],MD:[9,4],DE:[10,4],
  AZ:[2,5],NM:[3,5],KS:[4,5],AR:[5,5],TN:[6,5],NC:[7,5],SC:[8,5],DC:[9,5],OK:[4,6],LA:[5,6],MS:[6,6],AL:[7,6],GA:[8,6],HI:[0,7],TX:[4,7],FL:[9,7],
};
const color = (n: number) => (n === 0 ? "#eef2f7" : n <= 2 ? "#fde68a" : n <= 4 ? "#fb923c" : "#dc2626");
export function StateMap({ counts, hrefFor, selected }: { counts: Record<string, number>; hrefFor?: (st: string) => string; selected?: string }) {
  const s = 30, g = 3;
  return (
    <div>
      <svg viewBox={`0 0 ${12 * (s + g)} ${8 * (s + g)}`} className="w-full" role="img" aria-label="Violations by state">
        {Object.entries(TILES).map(([st, [x, y]]) => {
          const n = counts[st] ?? 0;
          return (
            <a key={st} href={hrefFor?.(st)}>
              <rect x={x * (s + g)} y={y * (s + g)} width={s} height={s} rx="5" fill={color(n)} stroke={selected === st ? "#0f1e3d" : "none"} strokeWidth="2.5"><title>{`${st}: ${n}`}</title></rect>
              <text x={x * (s + g) + s / 2} y={y * (s + g) + s / 2 + 4} textAnchor="middle" fontSize="10" fontWeight="600" fill={n >= 3 ? "white" : "#475569"}>{st}</text>
            </a>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
        {[["0", 0], ["1–2", 1], ["3–4", 3], ["5+", 5]].map(([l, n]) => <span key={l} className="flex items-center gap-1"><i className="h-3 w-3 rounded-sm" style={{ background: color(n as number) }} />{l}</span>)}
      </div>
    </div>
  );
}
