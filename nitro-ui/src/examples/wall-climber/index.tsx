// Wall Climber (NitroUI): throw a sticky jelly man at the wall: it splats flat, then peels and tumbles head over heels
// down the wall. Grab any part to peel it off like a sticker; let go and it slaps back.
// Skia draws the wall and the sticky prints the jelly leaves on it (climber/wall.ts); TypeGPU renders the jelly,
// refracting that wall (climber/gpu.ts). Both run on Skia's Dawn device (importDevice(Skia.getNativeDevice())), so the
// wall texture never leaves the GPU; if Skia has no device to share, the wall is painted on the CPU and uploaded.
// The canvas's touches throw and grab, Haptics slaps. The simulation and drawing are the React Native example's.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Canvas, Haptics, importDevice, type CanvasRef } from 'app-webgpu'
import { Skia } from 'app-skia'
import { tgpu } from 'typegpu'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import { watchActive } from '../../shared/active'
import { ClimberSim } from './climber/sim'
import { ClimberRenderer } from './climber/gpu'
import { Wall } from './climber/wall'
import { Prints } from './climber/prints'
import type { ExampleProps } from '../index'

const haptics = new Haptics()

/** Skia's own GPU device, when it has one to share */
function skiaDevice(): GPUDevice | null {
  try { return importDevice(Skia.getNativeDevice()) } catch { return null }
}

export default function WallClimber({ width, height }: ExampleProps) {
  const insets = useSafeAreaInsets()
  const k = 1080 / width
  const dims = useMemo(() => ({ W: 1080, H: Math.round(height * k) }), [width, height, k])
  const canvas = useRef<CanvasRef>(null)
  const sim = useRef<ClimberSim | null>(null)
  const start = useRef({ x: 0, y: 0 })
  const [err, setErr] = useState('')

  useEffect(() => {
    const app = watchActive()
    let alive = true, raf = 0
    let off = () => {}
    const cleanup = () => { const f = off; off = () => {}; f() }   // runs once, whoever calls it first
    ;(async () => {
      try {
        // one GPU device for Skia and WebGPU when Skia shares its own; else a device of our own
        let device = skiaDevice()
        const shared = !!device
        if (!device) {
          const adapter = await navigator.gpu.requestAdapter()
          if (!adapter) throw new Error('no WebGPU adapter')
          device = await adapter.requestDevice()
        }
        const dev = device
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || m) })
        const root = tgpu.initFromDevice({ device })
        off = () => { root.destroy(); if (!shared) dev.destroy() }
        const ctx = canvas.current?.getContext('webgpu')
        if (!ctx || !alive) { cleanup(); return }
        const pr = pixelScale(canvas.current!.pixelRatio(), width, height)
        const c = ctx.canvas
        c.width = Math.round(width * pr); c.height = Math.round(height * pr)
        const format = navigator.gpu.getPreferredCanvasFormat()
        ctx.configure({ device, format, alphaMode: 'opaque' })
        const s = new ClimberSim(dims.W, dims.H)
        const wall = new Wall(device, dims.W, dims.H, c.width, c.height, shared)
        const prints = new Prints(root, dims.W, dims.H)
        const r = new ClimberRenderer(root, format, [dims.W, dims.H], wall.texture, prints)
        off = () => { wall.texture.destroy(); prints.destroy(); root.destroy(); if (!shared) dev.destroy() }
        sim.current = s
        const render = () => {
          prints.add(s.prints, s.t); s.prints.length = 0   // each print is drawn once, when it is made
          r.draw(s, s.t, ctx.getCurrentTexture().createView())
          ctx.present()
        }
        let last = performance.now(), lastPop = 0
        const meter = frameLog('wall-climber')
        const loop = () => {
          if (!alive) return
          const now = performance.now()
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return }
          const dt = Math.max(0, Math.min(1 / 30, (now - last) / 1000)); last = now
          s.step(dt)
          for (const e of s.events) {
            if (e.kind === 'splat') haptics.impact(2)
            else if (e.kind === 'slap') haptics.impact(e.s > 0.5 ? 1 : 0)
            else if (e.kind === 'grab') haptics.impact(3)
            else if (e.kind === 'peel') haptics.impact(4)
            else if (e.s > 0.55 && s.t - lastPop > 0.07) { lastPop = s.t; haptics.selection() }   // strands of the big pads snapping
          }
          s.events.length = 0
          render()
          raf = requestAnimationFrame(loop)
          meter.frame(now, performance.now())
        }
        raf = requestAnimationFrame(loop)
      } catch (e) { setErr(String((e as Error)?.message ?? e)) }
    })()
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); sim.current = null; cleanup() }
  }, [dims, width, height])

  // Gesture Handler's begin / update / finalize, from the canvas's raw touches
  const grabbing = useRef(false)
  const onTouch = (phase: number, x: number, y: number) => {
    if (phase === 0) { start.current = { x: x * k, y: y * k }; grabbing.current = !!sim.current?.grab(x * k, y * k) }
    else if (phase === 1) { if (grabbing.current) sim.current?.drag(x * k, y * k) }
    else {
      const s = sim.current; if (!s) return
      if (grabbing.current) { grabbing.current = false; s.release(); return }
      const ex = x * k, ey = y * k, st = start.current, dx = ex - st.x, dy = ey - st.y
      const tx = Math.hypot(dx, dy) < 30 ? ex : ex + dx * 0.6, ty = Math.hypot(dx, dy) < 30 ? ey : ey + dy * 0.6
      s.throwAt(Math.hypot(dx, dy) < 30 ? ex : st.x, dims.H + 200, Math.min(dims.W - 170, Math.max(170, tx)), Math.min(dims.H - 640, Math.max(300, ty)))
    }
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: '#EEECE6' }}>
      <Canvas ref={canvas} layout={{ position: 'absolute', left: 0, top: 0, width, height }} onTouch={onTouch} />
      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 14, alignItems: 'center' }}>
        <Text fontSize={13} fontWeight="semibold" color="rgba(70,60,45,0.55)">Tap to throw · grab to peel</Text>
      </View>
      {err ? <Text fontSize={11} color="#C03030" layout={{ position: 'absolute', left: 12, right: 12, bottom: 40 }}>{err}</Text> : null}
    </View>
  )
}
