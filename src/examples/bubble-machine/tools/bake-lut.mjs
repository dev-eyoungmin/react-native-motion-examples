// A bubble's colour by thickness (lut.ts: filmTable), worked out here once instead of on the phone each time the
// screen opens (some 800,000 cosines: a good part of a second of a mid-range phone's JS thread).
// Out: assets/film.bin, RGBA float32 for every nanometre 0..LUT_NM.
// usage, from the example folder: node --experimental-transform-types tools/bake-lut.mjs
import { writeFileSync } from 'node:fs';
const { filmTable } = await import(new URL('../lut.ts', import.meta.url));
const t = filmTable(1.333, 0.6, 1);
writeFileSync(new URL('../assets/film.bin', import.meta.url), t);
console.log('film.bin', t.byteLength);
