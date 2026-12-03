// Brass Player (NitroUI): a music player whose parts are a mechanism. Play is a push button that latches; the timeline is
// a pinned cylinder that turns; the visualiser is a steel comb the pins pluck; the paint wears where it is pressed.
// TypeGPU draws every moving part in one fragment shader; the canvas's touches press the buttons and turn the cylinder
// by hand; the accelerometer turns the room the metal reflects; AudioPlayer plays the keys and Haptics ticks with them.
// Skia paints the album cover of the toy look (a star for every note). Three looks (toy, brass, night): tap the cover.
// The mechanism (player/) is the React Native example's; only its sound (audio.ts, sfx.gen.ts) and this screen changed.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu'
import { tgpu } from 'typegpu'
import { bytesOf } from '../../shared/base64'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import { onTilt } from '../../shared/tilt'
import { watchActive } from '../../shared/active'
import { PlayerSim, type Ev } from './player/sim'
import { BrassRenderer } from './player/gpu'
import { Cover } from './player/cover'
import { Box } from './player/audio'
import { ORDER, THEMES, type ThemeKey } from './player/themes'
import { LAYOUT } from './player/layout.gen'
import bgToy from './assets/bg-toy.bin'
import bgBrass from './assets/bg-brass.bin'
import bgNight from './assets/bg-night.bin'
import matBin from './assets/mat.bin'
import type { ExampleProps } from '../index'

const BG: Record<ThemeKey, string> = { toy: bgToy, brass: bgBrass, night: bgNight }
const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v))
const haptics = new Haptics()

export default function BrassPlayer({ width, height }: ExampleProps) {
  // the design is 1080 x 2338 frame units (390 x 844 pt); it is scaled to fit and centred on any other screen
  const fit = useMemo(() => {
    const k = Math.max(LAYOUT.W / width, LAYOUT.H / height)
    const res: [number, number] = [width * k, height * k]
    return { k, res, org: [(res[0] - LAYOUT.W) / 2, (res[1] - LAYOUT.H) / 2] as [number, number] }
  }, [width, height])
  const [look, setLook] = useState<ThemeKey>('toy')
  const theme = THEMES[look]
  const onCover = useRef<[number, number] | null>(null)
  const canvas = useRef<CanvasRef>(null)
  const sim = useRef<PlayerSim | null>(null)
  const box = useRef(new Box())
  const lastPt = useRef<[number, number]>([0, 0])
  const [err, setErr] = useState('')

  useEffect(() => () => box.current.release(), [])

  useEffect(() => {
    const app = watchActive()
    let alive = true, raf = 0, device: GPUDevice | null = null, cover: Cover | null = null
    // the phone's own tilt (a hand holds it about 35 degrees back)
    const accel = onTilt(33, (x, y) => { const s = sim.current; if (s) s.tiltTo = [clamp(x * 0.45, 0.22), clamp((-y - 0.6) * 0.45, 0.22)] })
    ;(async () => {
      try {
        const ctx = canvas.current?.getContext('webgpu')
        if (!ctx || !alive) return
        const bg = bytesOf(BG[look]), mat = bytesOf(matBin)
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw new Error('no WebGPU adapter')
        device = await adapter.requestDevice()
        if (!alive) { device.destroy(); return }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || m) })
        const root = tgpu.initFromDevice({ device })
        const pr = pixelScale(canvas.current!.pixelRatio(), width, height)
        ctx.canvas.width = Math.round(width * pr); ctx.canvas.height = Math.round(height * pr)
        const format = navigator.gpu.getPreferredCanvasFormat()
        ctx.configure({ device, format, alphaMode: 'opaque' })
        const s = new PlayerSim(theme)
        const r = new BrassRenderer(root, format, theme, bg, mat, fit.res, fit.org)
        box.current.use(theme.voice, theme.tune.freq, theme.wav)
        // Skia paints the toy's album cover; if it cannot, the cover baked into the background stays
        if (theme.toy) { try { cover = new Cover() } catch { cover = null } }
        const paint = (evs: Ev[]) => {
          if (!cover) return
          try {
            for (const e of evs) if (e.k === 'pluck') cover.star(e.t, theme.keys[e.i % theme.keys.length])
            const px = cover.update(s.t); if (px) r.setCover(px)
          } catch { cover?.dispose(); cover = null }
        }
        sim.current = s
        const render = () => { r.draw(s.frame(), s.t, ctx.getCurrentTexture().createView()); ctx.present() }
        paint([])
        render()
        box.current.load()
        let last = performance.now(), lastTick = 0
        const meter = frameLog('brass-player')
        const loop = () => {
          if (!alive) return
          const now = performance.now()
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return }
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now
          s.step(dt)
          for (const e of s.events) {
            if (e.k === 'pluck') {
              box.current.pluck(e.i, e.v)
              if (now - lastTick > 55) { lastTick = now; haptics.impact(0) }   // a pin letting go
            } else {
              box.current.click(e.k !== 'press')
              if (e.k === 'press') haptics.selection(); else haptics.impact(1)
            }
          }
          paint(s.events)
          s.events.length = 0
          render()
          raf = requestAnimationFrame(loop)
          meter.frame(now, performance.now())
        }
        raf = requestAnimationFrame(loop)
      } catch (e) { setErr(String((e as Error)?.message ?? e)) }
    })()
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); sim.current = null; accel.remove(); cover?.dispose(); cover = null; device?.destroy() }
  }, [fit, look, width, height])

  // Gesture Handler's begin / update / finalize, from the canvas's raw touches
  const onTouch = (phase: number, px: number, py: number) => {
    const q: [number, number] = [px * fit.k - fit.org[0], py * fit.k - fit.org[1]]
    if (phase === 0) { lastPt.current = q; onCover.current = sim.current?.onPlaque(...q) ? q : null; sim.current?.down(...q) }
    else if (phase === 1) { lastPt.current = q; sim.current?.move(...q) }
    else {
      sim.current?.up()
      const c = onCover.current; onCover.current = null
      if (phase === 2 && c && Math.hypot(q[0] - c[0], q[1] - c[1]) < 40) {      // a tap on the album cover: the next look
        haptics.selection()
        setLook(ORDER[(ORDER.indexOf(look) + 1) % ORDER.length])
      }
    }
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.bg }}>
      <Canvas ref={canvas} layout={{ position: 'absolute', left: 0, top: 0, width, height }} onTouch={onTouch} />
      {err ? <Text fontSize={11} color="#C03030" layout={{ position: 'absolute', left: 12, right: 12, bottom: 40 }}>{err}</Text> : null}
    </View>
  )
}
