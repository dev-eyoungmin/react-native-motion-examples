// Rasterise each path of the card's sleigh silhouette (src/examples/sleigh-card/sleighSvg.ts) on its own, flipped to face right like
// the app draws it. usage: node scripts/sleigh-card/raster-sleigh.mjs <out dir> [px per svg unit]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const CanvasKitInit = require('canvaskit-wasm/bin/full/canvaskit.js');
const out = process.argv[2]; const K = Number(process.argv[3] || 8);
fs.mkdirSync(out, { recursive: true });
const src = fs.readFileSync(new URL('../../src/examples/sleigh-card/sleighSvg.ts', import.meta.url), 'utf8');
const svg = JSON.parse(src.match(/export const SLEIGH_SVG = ("(?:[^"\\]|\\.)*")/)[1]);
const SW = 469.25, SH = 128;
const CK = await CanvasKitInit({ locateFile: (f) => path.resolve('node_modules/canvaskit-wasm/bin/full', f) });
const W = Math.round(SW * K), H = Math.round(SH * K);
const paths = [...svg.matchAll(/<path id="([^"]+)" transform="matrix\(([^)]+)\)" d="([^"]+)"/g)];
const info = [];
for (const [, id, mat, d] of paths) {
  const [a, b, c, dd, e, f] = mat.trim().split(/[ ,]+/).map(Number);
  const p = CK.Path.MakeFromSVGString(d);
  const surf = CK.MakeSurface(W, H); const cv = surf.getCanvas();
  cv.clear(CK.TRANSPARENT);
  // the app: translate(w,0) scale(-w/SW, h/SH), then the path's own matrix
  cv.concat([-K, 0, W, 0, K, 0, 0, 0, 1]);
  cv.concat([a, c, e, b, dd, f, 0, 0, 1]);
  const paint = new CK.Paint(); paint.setAntiAlias(true); paint.setColor(CK.WHITE);
  cv.drawPath(p, paint);
  const img = surf.makeImageSnapshot();
  fs.writeFileSync(`${out}/${id}.png`, img.encodeToBytes());
  const px = img.readPixels(0, 0, { width: W, height: H, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB });
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  info.push({ id, bounds: [x0 / K, y0 / K, (x1 + 1) / K, (y1 + 1) / K] });
  surf.delete(); p.delete(); paint.delete();
}
fs.writeFileSync(`${out}/paths.json`, JSON.stringify({ k: K, w: W, h: H, paths: info }, null, 1));
console.log(JSON.stringify(info));
