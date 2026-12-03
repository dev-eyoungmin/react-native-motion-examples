// The pull cord, drawn with Skia over the room: the switch on the ceiling, two cotton strands twisted round each other,
// and a turned brass acorn at the end. At night it is a silhouette against the moonlit window, with a cool rim on the
// brass; once the tree is lit, the warm light comes up on it (a second set of shapes, each faded in by how lit the tree
// is: paint alpha, not a layer). The shapes are the React Native example's (Cord.tsx, Skia components animated by
// Reanimated), drawn here imperatively each frame: NitroUI has no Skia components. They go into the current texture of
// a small transparent WebGPU canvas over a strip round the cord, through Skia.Surface.MakeFromGPUTexture on Skia's own
// Dawn device (as wall-climber's wall.ts does). Without a shared device the strip is painted on a raster surface and
// uploaded with queue.writeTexture.
import { AlphaType, ColorType, PaintStyle, Skia, TileMode, vec, type SkCanvas, type SkPaint, type SkPath } from 'app-skia'

export type CordGeo = { tx: number; ty: number; rx: number; ry: number; rw: number; rh: number; body: number; brx: number; bry: number }

/** the strip's width (screen pt) and its left edge relative to the switch */
export const STRIP_W = 128, STRIP_LEFT = 64

const col = (c: string) => Skia.Color(c)

export class CordPainter {
  private paint = Skia.Paint()
  private stroke = Skia.Paint()
  private sw: number
  private L: CordGeo
  private raster: ReturnType<typeof Skia.Surface.MakeRaster> = null
  private bgra: boolean

  /**
   * ctx: the strip's WebGPU context, configured with `device`; `native`: the device is Skia's own. g: the cord in
   * screen points, x0: the strip's left edge (screen pt), h: the strip's height (pt), pr: device pixels per point.
   */
  constructor(private ctx: RNCanvasContext, private device: GPUDevice, private native: boolean, private g: CordGeo, private x0: number, private h: number, private pr: number, format: GPUTextureFormat) {
    this.L = { ...g, tx: g.tx - x0, rx: g.rx - x0 }
    this.sw = Math.max(0.6, g.brx * 0.11)
    this.paint.setAntiAlias(true)
    this.stroke.setAntiAlias(true)
    this.stroke.setStyle(PaintStyle.Stroke)
    this.stroke.setStrokeWidth(this.sw)
    this.bgra = format === 'bgra8unorm'
    const pw = ctx.canvas.width, ph = ctx.canvas.height
    if (!native) {
      this.raster = Skia.Surface.MakeRaster(pw, ph)
      if (!this.raster) throw new Error('Skia surface unavailable')
    }
  }

  private solid(c: string, a = 1): SkPaint { const p = this.paint; p.setShader(null); p.setColor(col(c)); p.setAlphaf(a); return p }
  private shaded(shader: ReturnType<typeof Skia.Shader.MakeRadialGradient>, a = 1): SkPaint { const p = this.paint; p.setColor(col('#000000')); p.setShader(shader); p.setAlphaf(a); return p }

  /**
   * The two strands of the cord at rest, built once along +y from the switch: each twists round the other. Each frame
   * turns and stretches them onto the line from the switch to the acorn, rather than rebuilding a few hundred points.
   */
  private strands: [SkPath, SkPath] | null = null
  private rest = 1
  private strandPaths(L0: number): [SkPath, SkPath] {
    if (this.strands) return this.strands
    const n = Math.max(8, Math.floor(L0 / 0.6))
    const make = (k: number) => {
      const p = Skia.PathBuilder.Make()
      for (let i = 0; i <= n; i++) {
        const s = i / n, off = 0.28 * Math.sin((2 * Math.PI * s * L0) / 2.2 + k * Math.PI)
        if (i === 0) p.moveTo(-off, 0); else p.lineTo(-off, s * L0)
      }
      return p.build()
    }
    this.rest = L0
    this.strands = [make(0), make(1)]
    return this.strands
  }

  /** draws both strands from the switch (x0, y0) to the top of the acorn (x1, y1) */
  private drawStrands(c: SkCanvas, x1: number, y1: number, colors: [string, string], alpha: number) {
    const g = this.L, x0 = g.tx, y0 = g.ty
    const dx = x1 - x0, dy = y1 - y0, len = Math.max(1, Math.hypot(dx, dy))
    const [a, b] = this.strandPaths(len)
    c.save()
    c.translate(x0, y0)
    c.rotate((Math.atan2(-dx, dy) * 180) / Math.PI, 0, 0)
    c.scale(1, len / this.rest)
    this.stroke.setColor(col(colors[0])); this.stroke.setAlphaf(alpha); c.drawPath(a, this.stroke)
    this.stroke.setColor(col(colors[1])); this.stroke.setAlphaf(alpha); c.drawPath(b, this.stroke)
    this.stroke.setAlphaf(1)
    c.restore()
  }

  /** bx, by: the acorn's centre (screen pt); lit: how lit the tree is, 0..1 */
  private drawn = { x: NaN, y: NaN, lit: NaN }

  /** draws the cord, unless it has hardly moved since the last time (it sways slowly; a held cord moves each frame) */
  draw(bx: number, by: number, lit: number) {
    const d = this.drawn
    if (Math.abs(bx - d.x) < 0.25 && Math.abs(by - d.y) < 0.25 && Math.abs(lit - d.lit) < 0.004) return
    d.x = bx; d.y = by; d.lit = lit
    const { g, L, x0 } = { g: this.g, L: this.L, x0: this.x0 }
    const tex = this.ctx.getCurrentTexture()
    const surface = this.native ? Skia.Surface.MakeFromGPUTexture(tex as unknown as { nativePointer: bigint }) : this.raster
    if (!surface) return
    const c = surface.getCanvas()
    c.clear(col('#00000000'))
    c.save()
    c.scale(this.pr, this.pr)
    const x = bx - x0, y = by
    const sx = x, sy = y - g.bry * 1.05
    const ox = x - g.brx, oy = y - g.bry, capX = x - g.brx * 1.1, capY = y - g.bry * 1.08
    const hot = vec(x - g.brx * 0.45, y - g.bry * 0.3), rimC = vec(x - g.brx * 0.25, y + g.bry * 0.1)
    const roseR = Skia.XYWHRect(L.rx - g.rw / 2, g.ry - g.rh / 2, g.rw, g.rh)
    const bodyY = Math.min(g.ry, g.ty), bodyR = Skia.RRectXY(Skia.XYWHRect(L.tx - g.body / 2, bodyY, g.body, Math.abs(g.ty - g.ry)), g.body * 0.2, g.body * 0.2)
    const acorn = Skia.XYWHRect(ox, oy, g.brx * 2, g.bry * 2), cap = Skia.XYWHRect(capX, capY, g.brx * 2.2, g.bry * 0.84)
    const shaders: { dispose(): void }[] = []
    const grad = (center: typeof hot, r: number, colors: string[], pos: number[]) => {
      const sh = Skia.Shader.MakeRadialGradient(center, r, colors.map(col), pos, TileMode.Clamp)
      shaders.push(sh); return sh
    }
    // night
    c.drawOval(roseR, this.solid('#0d0f15'))
    c.drawRRect(bodyR, this.solid('#0f1218'))
    this.drawStrands(c, sx, sy, ['#06080c', '#050609'], 1)
    c.drawOval(acorn, this.solid('#0a0b0f'))
    c.drawOval(acorn, this.shaded(grad(rimC, g.bry * 1.05, ['#00000000', '#00000000', '#3b4c6a99'], [0, 0.72, 1])))
    c.drawOval(cap, this.solid('#07080a'))
    // lit
    if (lit > 0.003) {
      c.drawOval(roseR, this.solid('#6f675c', lit))
      c.drawRRect(bodyR, this.solid('#8a8174', lit))
      this.drawStrands(c, sx, sy, ['#a08a69', '#6b5a44'], lit)
      c.drawOval(acorn, this.shaded(grad(hot, g.bry * 1.5, ['#ffe0a0', '#c8913f', '#5a3b14', '#24170a'], [0, 0.18, 0.6, 1]), lit))
      c.drawOval(cap, this.shaded(grad(hot, g.bry * 1.4, ['#a3763a', '#4a3015', '#1e1408'], [0, 0.5, 1]), lit))
    }
    c.restore()
    for (const s of shaders) s.dispose()
    surface.flush()
    if (this.native) surface.dispose()
    else {
      const pw = this.ctx.canvas.width, ph = this.ctx.canvas.height
      const img = surface.makeImageSnapshot()
      const px = img.readPixels(0, 0, { width: pw, height: ph, colorType: this.bgra ? ColorType.BGRA_8888 : ColorType.RGBA_8888, alphaType: AlphaType.Premul })
      if (px) this.device.queue.writeTexture({ texture: tex }, px as Uint8Array<ArrayBuffer>, { bytesPerRow: pw * 4 }, [pw, ph])
      img.dispose()
    }
    this.ctx.present()
  }

  dispose() {
    this.raster?.dispose(); this.raster = null
    this.paint.dispose(); this.stroke.dispose()
    this.strands?.forEach((p) => p.dispose()); this.strands = null
  }
}
