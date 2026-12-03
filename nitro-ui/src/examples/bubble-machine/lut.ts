// The colour a soap film reflects, by its thickness: worked out once at start-up and handed to the GPU as a table.
// Light reflects off the film's front and back faces; the two waves interfere, so each wavelength comes back with a
// strength that depends on the thickness. Summing over the spectrum (a 6504 K light, CIE 1931 matching functions in
// the analytic fit of Wyman, Sloan and Shirley 2013) gives the colour. At ~0 nm the waves cancel: black film.

/** entries in the table: one a nanometre, 0..LUT_NM */
export const LUT_NM = 4000;

const lobe = (l: number, mu: number, s1: number, s2: number) => { const t = (l - mu) / (l < mu ? s1 : s2); return Math.exp(-0.5 * t * t); };

/** RGBA (linear RGB, A unused) for every nanometre of thickness, its brightest colour at `peak` */
export function filmTable(n = 1.34, peak = 0.46, sat = 0.82): Float32Array {
  const lam: number[] = [], xb: number[] = [], yb: number[] = [], zb: number[] = [], ill: number[] = [];
  for (let l = 380; l <= 780; l += 2) {
    lam.push(l);
    xb.push(1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2));
    yb.push(0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1));
    zb.push(1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8));
    ill.push(Math.pow(l, -5) / (Math.exp(1.4388e7 / (l * 6504)) - 1));            // Planck, 6504 K
  }
  let yw = 0;
  for (let k = 0; k < lam.length; k++) yw += ill[k] * yb[k];
  const rho = (n - 1) / (n + 1), r2 = rho * rho;
  const N = LUT_NM + 1, rgb = new Float64Array(N * 3), Y = new Float64Array(N);
  for (let dnm = 0; dnm < N; dnm++) {
    let X = 0, Yy = 0, Z = 0;
    for (let k = 0; k < lam.length; k++) {
      const c = Math.cos(4 * Math.PI * n * dnm / lam[k]);
      const R = 2 * r2 * (1 - c) / (1 + r2 * r2 - 2 * r2 * c);                   // two faces, one with a phase flip
      const e = R * ill[k];
      X += e * xb[k]; Yy += e * yb[k]; Z += e * zb[k];
    }
    X /= yw; Yy /= yw; Z /= yw;
    rgb[dnm * 3] = 3.2406 * X - 1.5372 * Yy - 0.4986 * Z;
    rgb[dnm * 3 + 1] = -0.9689 * X + 1.8758 * Yy + 0.0415 * Z;
    rgb[dnm * 3 + 2] = 0.0557 * X - 0.2040 * Yy + 1.0570 * Z;
  }
  // white balance: a thick film reflects the light's own colour
  const wb = [0, 0, 0]; let cnt = 0;
  for (let dnm = 2500; dnm < N; dnm++, cnt++) for (let c = 0; c < 3; c++) wb[c] += rgb[dnm * 3 + c];
  const wm = (wb[0] + wb[1] + wb[2]) / 3 / cnt;
  let ymax = 0;
  for (let dnm = 0; dnm < N; dnm++) {
    for (let c = 0; c < 3; c++) rgb[dnm * 3 + c] *= wm / (wb[c] / cnt);
    const y = 0.2126 * rgb[dnm * 3] + 0.7152 * rgb[dnm * 3 + 1] + 0.0722 * rgb[dnm * 3 + 2];
    Y[dnm] = y; if (y > ymax) ymax = y;
  }
  const out = new Float32Array(N * 4);
  for (let dnm = 0; dnm < N; dnm++) {
    const y = Y[dnm]; const r = rgb[dnm * 3], g = rgb[dnm * 3 + 1], b = rgb[dnm * 3 + 2];
    const lo = Math.min(r, g, b);
    const k = (lo < 0 ? Math.min(1, y / Math.max(y - lo, 1e-9)) : 1) * sat;       // into the gamut, keeping hue and Y
    out[dnm * 4] = Math.max(0, (y + (r - y) * k) / ymax * peak);
    out[dnm * 4 + 1] = Math.max(0, (y + (g - y) * k) / ymax * peak);
    out[dnm * 4 + 2] = Math.max(0, (y + (b - y) * k) / ymax * peak);
    out[dnm * 4 + 3] = 1;
  }
  return out;
}
