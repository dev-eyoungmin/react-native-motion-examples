// The stream function psi from the vorticity w: -lap(psi) = w, psi = 0 on the frame (on the cell faces: a cell
// beyond the edge holds minus the one inside, which keeps every grid's boundary in the same place). A multigrid V-cycle on the GPU:
// red-black Gauss-Seidel smooths away the fine error on each grid, the rest is handed down to a grid half as fine,
// where it is fine again, down to a grid a few cells tall that is simply relaxed; the corrections come back up.
// One cycle a step, starting from the last step's psi, settles the large slow circulation (a tilt turning the
// bands round) as well as the small plumes, which plain relaxation on the fine grid cannot do in time.
import { d, std, tgpu, type TgpuRoot } from 'typegpu';

const LevP = d.struct({
  dims: d.vec4u,    // this grid's w, h; the next coarser grid's w, h
  k: d.vec4f,       // spacing^2 (in fine cells), -, -, -
});
const arr = (n: number) => d.arrayOf(d.f32, n);
const smL = tgpu.bindGroupLayout({ U: { uniform: LevP }, f: { storage: arr }, e: { storage: arr, access: 'mutable' } });
const resL = tgpu.bindGroupLayout({ U: { uniform: LevP }, e: { storage: arr }, f: { storage: arr }, r: { storage: arr, access: 'mutable' } });
const rstL = tgpu.bindGroupLayout({ U: { uniform: LevP }, r: { storage: arr }, fc: { storage: arr, access: 'mutable' }, ec: { storage: arr, access: 'mutable' } });
const proL = tgpu.bindGroupLayout({ U: { uniform: LevP }, ec: { storage: arr }, e: { storage: arr, access: 'mutable' } });

const PRE = 2, POST = 2, COARSE = 16;

type Buf = ReturnType<TgpuRoot['createBuffer']>;

export class Multigrid {
  private levels: { w: number; h: number }[] = [];
  private sm: ReturnType<Multigrid['groups']>['sm'] = [];
  private res: ReturnType<Multigrid['groups']>['res'] = [];
  private rst: ReturnType<Multigrid['groups']>['rst'] = [];
  private pro: ReturnType<Multigrid['groups']>['pro'] = [];
  private red; private black; private resid; private restrictP; private prolong;

  /** psi and w: the finest grid's solution and right-hand side (storage buffers of nx * ny f32) */
  constructor(private root: TgpuRoot, nx: number, ny: number, psi: Buf, w: Buf) {
    let lw = nx, lh = ny;
    while (true) {
      this.levels.push({ w: lw, h: lh });
      if (lh <= 8 || this.levels.length >= 7) break;
      lw = Math.ceil(lw / 2); lh = Math.ceil(lh / 2);
    }
    const smooth = (color: number) => root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const w = d.i32(smL.$.U.dims.x);
      const h = d.i32(smL.$.U.dims.y);
      const x = d.i32(xu);
      const y = d.i32(yu);
      if (x >= w || y >= h) {
        return;
      }
      if ((x + y) % 2 !== color) {
        return;
      }
      const i = y * w + x;
      let s = d.f32(0);
      let diag = d.f32(4);
      if (x > 0) {
        s = s + smL.$.e[i - 1];
      } else {
        diag = diag + 1;
      }
      if (x < w - 1) {
        s = s + smL.$.e[i + 1];
      } else {
        diag = diag + 1;
      }
      if (y > 0) {
        s = s + smL.$.e[i - w];
      } else {
        diag = diag + 1;
      }
      if (y < h - 1) {
        s = s + smL.$.e[i + w];
      } else {
        diag = diag + 1;
      }
      smL.$.e[i] = (s + smL.$.U.k.x * smL.$.f[i]) / diag;
    });
    this.red = smooth(0); this.black = smooth(1);
    this.resid = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const w = d.i32(resL.$.U.dims.x);
      const h = d.i32(resL.$.U.dims.y);
      const x = d.i32(xu);
      const y = d.i32(yu);
      if (x >= w || y >= h) {
        return;
      }
      const i = y * w + x;
      let s = d.f32(0);
      let diag = d.f32(4);
      if (x > 0) {
        s = s + resL.$.e[i - 1];
      } else {
        diag = diag + 1;
      }
      if (x < w - 1) {
        s = s + resL.$.e[i + 1];
      } else {
        diag = diag + 1;
      }
      if (y > 0) {
        s = s + resL.$.e[i - w];
      } else {
        diag = diag + 1;
      }
      if (y < h - 1) {
        s = s + resL.$.e[i + w];
      } else {
        diag = diag + 1;
      }
      resL.$.r[i] = resL.$.f[i] - (diag * resL.$.e[i] - s) / std.max(resL.$.U.k.x, 1);
    });
    this.restrictP = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const w = d.i32(rstL.$.U.dims.x);
      const h = d.i32(rstL.$.U.dims.y);
      const wc = d.i32(rstL.$.U.dims.z);
      const hc = d.i32(rstL.$.U.dims.w);
      const x = d.i32(xu);
      const y = d.i32(yu);
      if (x >= wc || y >= hc) {
        return;
      }
      let s = d.f32(0);
      let n = d.f32(0);
      for (let j = 0; j < 2; j++) {
        for (let k = 0; k < 2; k++) {
          const fx = x * 2 + k;
          const fy = y * 2 + j;
          if (fx < w && fy < h) {
            s = s + rstL.$.r[fy * w + fx];
            n = n + 1;
          }
        }
      }
      rstL.$.fc[y * wc + x] = s / n;
      rstL.$.ec[y * wc + x] = 0;
    });
    this.prolong = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const w = d.i32(proL.$.U.dims.x);
      const h = d.i32(proL.$.U.dims.y);
      const wc = d.i32(proL.$.U.dims.z);
      const hc = d.i32(proL.$.U.dims.w);
      const x = d.i32(xu);
      const y = d.i32(yu);
      if (x >= w || y >= h) {
        return;
      }
      const cx = (d.f32(x) + 0.5) * 0.5 - 0.5;
      const cy = (d.f32(y) + 0.5) * 0.5 - 0.5;
      const x0f = std.floor(cx);
      const y0f = std.floor(cy);
      const tx = cx - x0f;
      const ty = cy - y0f;
      const x0 = d.i32(x0f);
      const y0 = d.i32(y0f);
      let v = d.f32(0);
      for (let j = 0; j < 2; j++) {
        for (let k = 0; k < 2; k++) {
          const qx = x0 + k;
          const qy = y0 + j;
          let wx = 1 - tx;
          if (k === 1) {
            wx = tx;
          }
          let wy = 1 - ty;
          if (j === 1) {
            wy = ty;
          }
          // beyond the edge, the reflection (zero on the face); beyond a corner, nothing
          const outX = qx < 0 || qx >= wc;
          const outY = qy < 0 || qy >= hc;
          if (!(outX && outY)) {
            let sgn = d.f32(1);
            if (outX || outY) {
              sgn = -1;
            }
            const cx2 = std.clamp(qx, 0, wc - 1);
            const cy2 = std.clamp(qy, 0, hc - 1);
            v = v + sgn * wx * wy * proL.$.ec[cy2 * wc + cx2];
          }
        }
      }
      proL.$.e[y * w + x] = proL.$.e[y * w + x] + v;
    });
    const full = d.vec3u(nx, ny, 1);
    for (const p of [this.red, this.black, this.resid, this.restrictP, this.prolong]) p.sizeUniform.write(full);
    const g = this.groups(psi, w);
    this.sm = g.sm; this.res = g.res; this.rst = g.rst; this.pro = g.pro;
  }

  private groups(psi: Buf, w: Buf) {
    const r = this.root, L = this.levels;
    const e: Buf[] = [psi], f: Buf[] = [w], res: Buf[] = [];
    for (let l = 0; l < L.length; l++) {
      const n = L[l].w * L[l].h;
      if (l > 0) { e.push(r.createBuffer(arr(n)).$usage('storage')); f.push(r.createBuffer(arr(n)).$usage('storage')); }
      res.push(r.createBuffer(arr(n)).$usage('storage'));
    }
    const U = L.map((lv, l) => {
      const u = r.createBuffer(LevP).$usage('uniform');
      u.write({ dims: d.vec4u(lv.w, lv.h, L[l + 1]?.w ?? 1, L[l + 1]?.h ?? 1), k: d.vec4f(Math.pow(4, l), 0, 0, 0) });
      return u;
    });
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const sm = L.map((_, l) => r.createBindGroup(smL, { U: U[l], f: f[l] as any, e: e[l] as any }));
    const rs = L.map((_, l) => r.createBindGroup(resL, { U: U[l], e: e[l] as any, f: f[l] as any, r: res[l] as any }));
    const rst = L.slice(0, -1).map((_, l) => r.createBindGroup(rstL, { U: U[l], r: res[l] as any, fc: f[l + 1] as any, ec: e[l + 1] as any }));
    const pro = L.slice(0, -1).map((_, l) => r.createBindGroup(proL, { U: U[l], ec: e[l + 1] as any, e: e[l] as any }));
    return { sm, res: rs, rst, pro };
  }

  /** one V-cycle, recorded into a compute pass */
  vcycle(pass: GPUComputePassEncoder) {
    const L = this.levels, last = L.length - 1;
    const wg = (l: number): [number, number] => [Math.ceil(L[l].w / 16), Math.ceil(L[l].h / 16)];
    const sweep = (l: number, n: number) => {
      const [a, b] = wg(l);
      for (let k = 0; k < n; k++) {
        this.red.pipeline.with(this.sm[l]).with(pass).dispatchWorkgroups(a, b);
        this.black.pipeline.with(this.sm[l]).with(pass).dispatchWorkgroups(a, b);
      }
    };
    for (let l = 0; l < last; l++) {
      sweep(l, PRE);
      const [a, b] = wg(l);
      this.resid.pipeline.with(this.res[l]).with(pass).dispatchWorkgroups(a, b);
      const [c, e] = wg(l + 1);
      this.restrictP.pipeline.with(this.rst[l]).with(pass).dispatchWorkgroups(c, e);
    }
    sweep(last, COARSE);
    for (let l = last - 1; l >= 0; l--) {
      const [a, b] = wg(l);
      this.prolong.pipeline.with(this.pro[l]).with(pass).dispatchWorkgroups(a, b);
      sweep(l, POST);
    }
  }
}
