// Where each pixel of the painting goes on each landmark, worked out here once (shapes.ts: landmark, matchByPlace)
// instead of on the phone when a landmark is chosen (a second or two of a mid-range phone's JS thread).
// Out: assets/<id>.bin, per pixel x, y, z as int16 in units of 1/16384 (world units, about -1..1).
// usage, from the example folder: node --experimental-transform-types tools/bake-landmarks.mjs
import { writeFileSync } from 'node:fs';
const { LANDMARKS, landmark, matchByPlace } = await import(new URL('../shapes.ts', import.meta.url));
const COLS = 360, ROWS = 640, N = COLS * ROWS, HEIGHT = 1.42, MID_Y = 0.12, Q = 16384;   // as in gpu.ts and index.tsx
for (const { id } of LANDMARKS) {
  const goal = matchByPlace(landmark(id, N, HEIGHT, MID_Y), COLS, ROWS), out = new Int16Array(N * 3);
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) {
    const v = Math.round(goal[i * 4 + k] * Q);
    if (v < -32768 || v > 32767) throw new Error(`${id}: ${goal[i * 4 + k]} does not fit`);
    out[i * 3 + k] = v;
  }
  writeFileSync(new URL(`../assets/${id}.bin`, import.meta.url), out);
  console.log(id, out.byteLength);
}
