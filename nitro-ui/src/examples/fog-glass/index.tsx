// Fog Glass (NitroUI): a fogged-up bus window on a rainy night. Drag to squeegee it: the blade clears a band, the water
// it gathers builds up in a bead along its edge and spills or runs down in drops when it is full; shake it off (or
// shake the phone). The fog slowly breathes back; Fog up mists the whole window again.
// TypeGPU: the fog field runs in compute shaders (engine/shaders.ts), drops and the squeegee on the JS thread
// (engine/engine.ts): the React Native example's, unchanged but for how the photo is loaded (engine/assets.ts).
// The photo is Steven Pisano's, CC BY 2.0 (assets/photo/SOURCES.md).
import { useEffect, useMemo, useRef, useState } from 'react'
import { TapGestureRecognizer, Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu'
import { watchActive } from '../../shared/active'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import { onTilt } from '../../shared/tilt'
import { Engine, makeLayout } from './engine/engine'
import { loadPhoto } from './engine/assets'
import type { ExampleProps } from '../index'

const haptics = new Haptics()

export default function FogGlass({ width, height }: ExampleProps) {
  const insets = useSafeAreaInsets()
  const L = useMemo(() => makeLayout(width, height, insets.top, insets.bottom), [width, height, insets.top, insets.bottom])
  const k = L.W / width                       // design units per point
  const canvas = useRef<CanvasRef>(null)
  const engine = useRef<Engine | null>(null)
  const [fill, setFill] = useState(0)
  const [err, setErr] = useState('')

  useEffect(() => {
    const app = watchActive()
    let alive = true, raf = 0, device: GPUDevice | null = null
    ;(async () => {
      try {
        const photo = await loadPhoto()
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw new Error('no WebGPU adapter')
        device = await adapter.requestDevice()
        if (!alive) { device.destroy(); return }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const msg = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || msg) })
        const ctx = canvas.current?.getContext('webgpu')
        if (!ctx || !alive) return
        const pr = pixelScale(canvas.current!.pixelRatio(), width, height)
        ctx.canvas.width = Math.round(width * pr); ctx.canvas.height = Math.round(height * pr)
        const e = new Engine(device, ctx as unknown as GPUCanvasContext, navigator.gpu.getPreferredCanvasFormat(), L, photo, [ctx.canvas.width, ctx.canvas.height], 0.8)
        engine.current = e
        let last = performance.now(), lastUi = 0, tick = 0, scrapeT = 0
        const meter = frameLog('fog-glass')
        const loop = () => {
          if (!alive) return
          const now = performance.now()
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return }
          const dt = Math.max(0, now - last) / 1000; last = now
          e.frame(dt)
          // haptics: a soft grain while scraping fog, quick ticks (the squeak) on clean glass
          if (e.squeak > 0.15 && now - tick > 45 - 20 * e.squeak) { tick = now; haptics.selection() }
          else if (e.scrape > 25 && now - scrapeT > 90) { scrapeT = now; haptics.impact(4) }
          if (now - lastUi > 100) { lastUi = now; setFill(Math.min(1, e.fill)) }
          raf = requestAnimationFrame(loop)
          meter.frame(now, performance.now())
        }
        raf = requestAnimationFrame(loop)
      } catch (er) { setErr(String((er as Error)?.message ?? er)) }
    })()
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); engine.current = null; device?.destroy() }
  }, [L, width, height])

  const shake = () => {
    engine.current?.shake()
    haptics.impact(1)
    setTimeout(() => haptics.impact(0), 140)
  }

  // shake the phone = shake the blade dry
  useEffect(() => {
    let lastShake = 0
    const sub = onTilt(50, (x, y, z) => {
      const g = Math.hypot(x, y, z), now = Date.now()
      if (g > 2.4 && now - lastShake > 900) { lastShake = now; shake() }
    })
    return () => sub.remove()
  }, [])

  const onTouch = (phase: number, x: number, y: number) => {
    if (phase === 0) engine.current?.pointerDown(x * k, y * k)
    else if (phase === 1) engine.current?.pointerMove(x * k, y * k)
    else engine.current?.pointerUp()
  }

  const taps = useMemo(() => {
    const reset = new TapGestureRecognizer(), shk = new TapGestureRecognizer()
    reset.onTap = () => engine.current?.reset()
    shk.onTap = shake
    return [reset, shk]
  }, [])

  const pt = (v: number) => v / k             // design units -> points
  return (
    <View layout={{ flex: 1 }} style={{ background: '#050506' }}>
      <Canvas ref={canvas} layout={{ position: 'absolute', left: 0, top: 0, width, height }} onTouch={onTouch} />
      <View layout={{ position: 'absolute', left: 24, right: 24, top: pt(L.GY1) + 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View layout={{ width: 120 }}>
          <View layout={{ height: 6 }} style={{ background: 'rgba(255,255,255,0.1)', cornerRadius: 3 }}>
            <View layout={{ height: 6, width: `${Math.max(6, fill * 100)}%` }} style={{ background: fill > 0.8 ? 'rgba(255,140,130,0.85)' : 'rgba(150,200,255,0.8)', cornerRadius: 3 }} />
          </View>
          <Text fontSize={12} color="rgba(200,206,222,0.6)" layout={{ marginTop: 5 }}>Water on the blade</Text>
        </View>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View layout={{ padding: 8 }} gestureRecognizers={[taps[0]]}>
            <Text fontSize={16} fontWeight="medium" color="rgba(200,206,222,0.6)">Fog up</Text>
          </View>
          <View layout={{ padding: 8 }} gestureRecognizers={[taps[1]]}>
            <Text fontSize={16} fontWeight="semibold" color="rgba(240,244,255,0.9)">Shake off</Text>
          </View>
        </View>
      </View>
      <Text fontSize={9} fontWeight="medium" color="rgba(200,206,222,0.45)" layout={{ position: 'absolute', right: 14, bottom: Math.max(6, insets.bottom - 14) }}>Photo: Steven Pisano · CC BY 2.0</Text>
      {err ? <Text fontSize={11} color="#FF8080" layout={{ position: 'absolute', left: 12, right: 12, bottom: 60 }}>{err}</Text> : null}
    </View>
  )
}
