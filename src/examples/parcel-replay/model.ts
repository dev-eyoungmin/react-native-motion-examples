// The parcel's trip as data, and where it was at any minute of it. Every function here is a worklet: the replay
// works out the dot, the route, the clock and the camera on the UI thread, frame by frame, from one number.
import { LEGS, PLACES } from './mapData';

// Minutes since 00:00 on Tuesday, December 8 (Pacific time).
export const M = { shipped: 965, a1: 1105, d1: 1350, a2: 1445, d2: 1535, a3: 1575, d3: 1992, now: 2105 } as const;

// [kind (0 = on the road, 1 = waiting at a hub), leg or hub index, from, to]
export const PLAN: number[][] = [
  [0, 0, M.shipped, M.a1], [1, 1, M.a1, M.d1],
  [0, 1, M.d1, M.a2], [1, 2, M.a2, M.d2],
  [0, 2, M.d2, M.a3], [1, 3, M.a3, M.d3],
  [0, 3, M.d3, M.now],
];
// When each history row happened: shipped, sort facility, regional hub, delivery station, out for delivery.
export const ROW_AT = [M.shipped, M.a1, M.a2, M.a3, M.d3];
// How long the parcel sat at hubs 1..3 (arrived, left).
export const DWELL = [[0, 0], [M.a1, M.d1], [M.a2, M.d2], [M.a3, M.d3]];

const FLAT: number[][] = LEGS.map((l) => l.flat());
const CUM: number[][] = LEGS.map((l) => {
  const c = [0];
  for (let i = 1; i < l.length; i++) c.push(c[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
  return c;
});
export const LEG_LEN = CUM.map((c) => c[c.length - 1]);
export const LEG_START = LEG_LEN.map((_, i) => LEG_LEN.slice(0, i).reduce((a, b) => a + b, 0));
export const ROUTE_LEN = LEG_LEN.reduce((a, b) => a + b, 0);
export const HUB = [LEGS[0][0], LEGS[1][0], LEGS[2][0], LEGS[3][0]] as [number, number][];   // Reno, Sacramento, Oakland, South SF
export const NOW = LEGS[3][LEGS[3].length - 1] as [number, number];
export const DEST = PLACES.dest as unknown as [number, number];

/** The whole route as one SVG path (km), for the trimmed "travelled" line and the dotted plan under it. */
export const ROUTE_SVG = 'M' + LEGS.flat().map(([x, y]) => `${x} ${y}`).join(' L');

/** x, y of the point `d` km along leg `leg` */
export function legPoint(leg: number, d: number): [number, number] {
  'worklet';
  const f = FLAT[leg], c = CUM[leg];
  const n = c.length;
  if (d <= 0) return [f[0], f[1]];
  if (d >= c[n - 1]) return [f[2 * n - 2], f[2 * n - 1]];
  let i = 1;
  while (i < n - 1 && c[i] < d) i++;
  const k = (d - c[i - 1]) / Math.max(1e-6, c[i] - c[i - 1]);
  return [f[2 * i - 2] + (f[2 * i] - f[2 * i - 2]) * k, f[2 * i - 1] + (f[2 * i + 1] - f[2 * i - 1]) * k];
}

/** Where the parcel was at minute `m`: [x, y, km along the whole route]. On the road it eases out of one hub and
 *  into the next; at a hub it stands still while the clock keeps going. */
export function where(m: number): [number, number, number] {
  'worklet';
  for (let s = 0; s < PLAN.length; s++) {
    const p = PLAN[s];
    if (m <= p[3] || s === PLAN.length - 1) {
      const k = Math.min(1, Math.max(0, (m - p[2]) / (p[3] - p[2])));
      if (p[0] === 1) {
        const h = HUB[p[1]];
        return [h[0], h[1], LEG_START[p[1]]];
      }
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const d = e * LEG_LEN[p[1]];
      const xy = legPoint(p[1], d);
      return [xy[0], xy[1], LEG_START[p[1]] + d];
    }
  }
  return [NOW[0], NOW[1], ROUTE_LEN];
}

/** "Tue 4:05 PM" */
export function clockText(m: number): string {
  'worklet';
  const t = Math.floor(m);
  const day = t >= 1440 ? 'Wed' : 'Tue';
  const mm = t % 1440;
  let h = Math.floor(mm / 60);
  const mi = mm % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return day + ' ' + h + ':' + (mi < 10 ? '0' : '') + mi + ' ' + ap;
}

/** "4 hr 5 min" */
export function durText(min: number): string {
  'worklet';
  const t = Math.max(0, Math.floor(min));
  const h = Math.floor(t / 60), m = t % 60;
  return h > 0 ? h + ' hr ' + m + ' min' : m + ' min';
}
