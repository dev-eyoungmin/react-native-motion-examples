// Jelly Pad (NitroUI): the amount screen of a send-money flow. Each key of the in-app number pad flings its digit as jelly;
// the digits stick together into one amount, commas are droplets, a heavier amount wobbles slower, Send sets it into
// ink. TypeGPU draws everything in one fragment shader (pad/gpu.ts, pad/sim.ts: the React Native example's, unchanged);
// the canvas's own touches read the keys; haptics tick on every key and thud when a digit lands.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu'
import { tgpu } from 'typegpu'
import { watchActive } from '../../shared/active'
import { loadBytes } from '../../shared/assets'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import glyphsBin from './assets/glyphs.bin'
import bgBin from './assets/bg.bin'
import { PadSim, MIN_H } from './pad/sim'
import { JellyRenderer } from './pad/gpu'
import type { ExampleProps } from '../index'

const haptics = new Haptics()

export default function JellyPad({ width, height }: ExampleProps) {
  const k = Math.max(1080 / width, MIN_H / height)   // short screens get extra width: the 1080 design is centred in it
  const dims = useMemo(() => ({ W: Math.round(width * k), H: Math.round(height * k) }), [width, height, k])
  const canvas = useRef<CanvasRef>(null)
  const sim = useRef<PadSim | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    const app = watchActive()
    let alive = true, raf = 0, device: GPUDevice | null = null
    ;(async () => {
      try {
        const [glyphs, bg] = await Promise.all([loadBytes(glyphsBin), loadBytes(bgBin)])
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw new Error('no WebGPU adapter')
        device = await adapter.requestDevice()
        if (!alive) { device.destroy(); return }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || m) })
        const root = tgpu.initFromDevice({ device })
        const ctx = canvas.current?.getContext('webgpu')
        if (!ctx || !alive) return
        const pr = pixelScale(canvas.current!.pixelRatio(), width, height)
        ctx.canvas.width = Math.round(width * pr); ctx.canvas.height = Math.round(height * pr)
        const format = navigator.gpu.getPreferredCanvasFormat()
        ctx.configure({ device, format, alphaMode: 'opaque' })
        const s = new PadSim(dims.W, dims.H)
        const r = new JellyRenderer(root, format, glyphs, bg, [dims.W, dims.H])
        sim.current = s
        const render = () => { r.draw(s.frame(), s.t, ctx.getCurrentTexture().createView()); ctx.present() }
        let last = performance.now()
        const meter = frameLog('jelly-pad')
        const loop = () => {
          if (!alive) return
          const now = performance.now()
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return }
          const dt = Math.max(0, Math.min(1 / 30, (now - last) / 1000)); last = now
          s.step(dt)
          for (const e of s.events) {
            if (e === 'key') haptics.selection()
            else if (e === 'land') haptics.impact(4)
            else if (e === 'pop') haptics.impact(0)
            else if (e === 'send') haptics.notify(0)
            else haptics.notify(1)
          }
          s.events.length = 0
          try { render() } catch (e) { setErr(String((e as Error)?.message ?? e)); alive = false; return }
          raf = requestAnimationFrame(loop)
          meter.frame(now, performance.now())
        }
        raf = requestAnimationFrame(loop)
      } catch (e) { setErr(String((e as Error)?.message ?? e)) }
    })()
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); sim.current = null; device?.destroy() }
  }, [dims, width, height])

  const onTouch = (phase: number, x: number, y: number) => {
    if (phase !== 0) return
    const s = sim.current; if (!s) return
    const key = s.keyAt(x * k, y * k); if (key) s.press(key)
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: '#FAFAF8' }}>
      <Canvas ref={canvas} layout={{ position: 'absolute', left: 0, top: 0, width, height }} onTouch={onTouch} />
      {err ? <Text fontSize={11} color="#C03030" layout={{ position: 'absolute', left: 12, right: 12, bottom: 40 }}>{err}</Text> : null}
    </View>
  )
}
