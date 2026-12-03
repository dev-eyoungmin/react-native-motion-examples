// The playlists, and where everything is on the screen.
export type Track = { name: string; secs: number };
export type Playlist = {
  name: [string, string]; by: string; tracks: Track[];
  /** the sleeve and what is printed on it; the record's label and its print; the light in the band that is playing */
  bg: string; ink: string; label: string; print: string; glow: string;
};
const tracks = (s: string): Track[] => s.split(',').map((t) => { const m = /^(.*) (\d+):(\d+)$/.exec(t.trim())!; return { name: m[1], secs: +m[2] * 60 + +m[3] }; });
export const LISTS: Playlist[] = [
  { name: ['Paper', 'Moons'], by: 'Odile Park Quartet', bg: '#E9B23F', ink: '#1B130B', label: '#D8402B', print: '#FFF1D6', glow: '#D8402B', tracks: tracks('Paper Moons 3:41, Low Tide 4:08, Copper Wire 2:57, Northbound 5:22, Half Asleep 3:15, Glasshouse 4:49, Last Tram 6:02') },
  { name: ['Night', 'Ferry'], by: 'Hana Ito', bg: '#86B7C6', ink: '#0B2029', label: '#F3E7CF', print: '#0B2029', glow: '#B98A4A', tracks: tracks('Gangway 3:24, Harbour Lights 4:23, Salt on Glass 3:51, Second Deck 3:08, Engine Room 4:57, No Signal 3:36, Pier Nine 5:41') },
  { name: ['Salt and', 'Kelp'], by: 'The Sundays Off', bg: '#E58E73', ink: '#2A0F08', label: '#1E6B5A', print: '#F6EBD6', glow: '#2FA488', tracks: tracks('Low Water 3:19, Rope 4:02, Limpets 2:48, Green Hour 5:05, Barnacle Waltz 3:43, Undertow 4:38, Long Shore 5:31') },
];
export const NT = 7;
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** the record, in its own units: its bands from the edge (R0) in to the label (R1), one a track */
export const R0 = 168, R1 = 62, WD = (R0 - R1) / NT;
/** how far from the middle the needle is, f of the way through track k */
export const groove = (k: number, f: number) => R0 - (k + 0.06 + 0.88 * f) * WD;
/** how far from the middle it is when the arm is parked beside the record */
export const PARK = 236;
// the arm: where it turns (from the record's middle), how long it is to the needle, and which way the needle is when it is not turned
const PX = 157, PY = -204, ARM = Math.hypot(35.6, 264.8), TIP = Math.atan2(264.8, -35.6);
const DC = Math.hypot(PX, PY), AC = Math.atan2(-PY, -PX);
/** how far the arm is turned for its needle to be r from the middle */
export const armAngle = (r: number) => AC - Math.acos(Math.max(-1, Math.min(1, (DC * DC + ARM * ARM - r * r) / (2 * DC * ARM)))) - TIP;

/** where things are, in points. Drawn for a 390 x 844 screen; s fits its heights to others, k the record */
export function layout(W: number, H: number, top: number, bottom: number) {
  const s = Math.min(1.06, (H - top - bottom) / 751), k = Math.min(s, W / 390), y = (v: number) => top + (v - 59) * s, cx = W / 2, cy = y(322);
  return { W, H, s, k, y, cx, cy, r0: R0 * k, r1: R1 * k, wd: WD * k, listX: 22, listW: W - 44, rowY: y(318), rowP: 62 * s, rowH: 52 * s, px: cx + PX * k, py: cy + PY * k, next: y(794), barX: 30, barW: W - 60, barY: y(638), playY: y(717), step: 92 };
}
export type Layout = ReturnType<typeof layout>;
