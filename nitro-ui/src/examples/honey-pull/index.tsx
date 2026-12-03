// Honey Pull (NitroUI): pull-to-refresh where a honey bridge stretches, snaps and drips. TypeGPU draws everything in one
// fragment shader (honey/gpu.ts, honey/sim.ts: the React Native example's, unchanged); the canvas's own touches feed the
// finger; haptics mark the threshold, the snap and the plop.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu'
import { tgpu } from 'typegpu'
import { watchActive } from '../../shared/active'
import { loadBytes } from '../../shared/assets'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import atlasBin from './assets/atlas.bin'
import { HoneySim } from './honey/sim'
import { HoneyRenderer } from './honey/gpu'
import type { ExampleProps } from '../index'

const haptics = new Haptics()

export default function HoneyPull({ width, height }: ExampleProps) {
  const insets = useSafeAreaInsets()
  const k = 1080 / width
  const dims = useMemo(() => ({ W: 1080, H: Math.round(height * k), headerB: Math.round((insets.top + 112) * k) }), [width, height, insets.top, k])
  const canvas = useRef<CanvasRef>(null)
  const sim = useRef<HoneySim | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    const app = watchActive()
    let alive = true, raf = 0, device: GPUDevice | null = null
    ;(async () => {
      try {
        const atlas = await loadBytes(atlasBin)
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
        const s = new HoneySim(dims.W, dims.H, dims.headerB)
        const r = new HoneyRenderer(root, format, atlas, [dims.W, dims.H], dims.headerB)
        sim.current = s
        const render = () => { r.draw(s.frame(), s.t, ctx.getCurrentTexture().createView()); ctx.present() }
        let last = performance.now()
        const meter = frameLog('honey-pull')
        const loop = () => {
          if (!alive) return
          const now = performance.now()
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return }
          const dt = Math.max(0, Math.min(1 / 30, (now - last) / 1000)); last = now
          s.step(dt)
          for (const e of s.events) {
            if (e === 'threshold') haptics.impact(0)
            else if (e === 'snap') haptics.impact(3)
            else haptics.impact(1)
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
    if (phase === 0) sim.current?.pointerDown(x * k, y * k)
    else if (phase === 1) sim.current?.pointerMove(x * k, y * k)
    else sim.current?.pointerUp()
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: '#FBF6EC' }}>
      <Canvas ref={canvas} layout={{ position: 'absolute', left: 0, top: 0, width, height }} onTouch={onTouch} />
      {err ? <Text fontSize={11} color="#C03030" layout={{ position: 'absolute', left: 12, right: 12, bottom: 40 }}>{err}</Text> : null}
    </View>
  )
}
