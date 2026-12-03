// Jelly Press (NitroUI): the Send button is a slab of jelly that minds how fast it is pressed. Tap it quickly and it
// gives a little and springs back, ringing (nothing is sent); press and hold and the jelly slowly flows away from under
// the finger, which sinks to the bottom: that sends. The GPU half (jelly.ts) is the React Native example's, unchanged.
import { useEffect, useRef, useState } from 'react'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu'
import { tgpu } from 'typegpu'
import { bytesOf } from '../../shared/base64'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import labelSend from './assets/label-send.bin'
import labelSent from './assets/label-sent.bin'
import { JellyGPU } from './jelly'
import type { ExampleProps } from '../index'

const STEP_RATE = 120
const BH = 96, BR = 26, MX = 16, MY = 16, MB = 24
const CREEP = 10, DEEP = 12, RELAX = 1.0
const haptics = new Haptics()

export default function JellyPress({ width: W, height: H }: ExampleProps) {
  const ins = useSafeAreaInsets()
  const canvas = useRef<CanvasRef>(null)
  const [err, setErr] = useState('')
  const BW = W - 40, CW = BW + 2 * MX, CH = BH + MY + MB
  const s = useRef({ pressed: false, fx: 0, fy: 0, since: 0, depth: 0, sent: false, sentAt: 0, shown: 0, pending: false, mix: 0 }).current

  useEffect(() => {
    let alive = true, raf = 0, device: GPUDevice | null = null
    ;(async () => {
      try {
        const ctx = canvas.current?.getContext('webgpu')
        if (!ctx || !alive) return
        const pr = pixelScale(canvas.current!.pixelRatio(), W, H)
        ctx.canvas.width = Math.round(CW * pr); ctx.canvas.height = Math.round(CH * pr)
        const labels: [Uint8Array, Uint8Array] = [bytesOf(labelSend), bytesOf(labelSent)]
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw new Error('no WebGPU adapter')
        device = await adapter.requestDevice()
        if (!alive) { device.destroy(); return }
        const format = navigator.gpu.getPreferredCanvasFormat()
        ctx.configure({ device, format, alphaMode: 'premultiplied' })
        const jelly = new JellyGPU(tgpu.initFromDevice({ device }), format, CW, CH, labels)
        const pu = jelly.pu, ru = jelly.ru
        pu.set([jelly.nx, jelly.ny, 0, 0, MX, MY, BW, BH, BR, 15, 0, 0, 0, 0, 0, CREEP, 0.34, 0.05, 0.2, 3.5, 1 / STEP_RATE, RELAX, DEEP, 0])
        ru.set([0, 0, 0, 0, MX, MY, BW, BH, BR, 15, 0, 0, 0, 0, 0, 0, jelly.nx, jelly.ny, 0, 0])
        const t0 = performance.now(), meter = frameLog('jelly-press')
        let last = t0, due = 0
        const loop = () => {
          if (!alive) return
          const now = performance.now()
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now
          raf = requestAnimationFrame(loop)
          const down = s.pressed || s.pending
          if (down && !s.sent) {
            s.depth = Math.min(DEEP, s.depth + CREEP * dt)
            if (s.depth > DEEP - 1) { s.sent = true; s.sentAt = now; haptics.notify(0) }
          } else s.depth *= Math.exp(-dt / RELAX)
          if (s.sent && !down && now - s.sentAt > 3200) s.sent = false
          due += dt * STEP_RATE
          const n = Math.min(8, Math.floor(due)); due -= n
          const pressing = down && !(s.sent && now - s.sentAt > 50)
          s.mix = Math.max(0, Math.min(1, s.mix + (s.sent ? dt : -dt) / 0.15))
          try {
            pu[12] = s.fx; pu[13] = s.fy; pu[14] = pressing ? 1 : 0
            jelly.step(n)
            if (n > 0) s.pending = false
            ru[0] = CW; ru[1] = CH; ru[2] = pr; ru[3] = (now - t0) / 1000; ru[10] = s.mix
            ru[12] = s.fx; ru[13] = s.fy; ru[14] = s.shown
            jelly.render(ctx.getCurrentTexture().createView())
            ctx.present()
          } catch (e) { setErr(String((e as Error)?.message ?? e).slice(0, 400)); alive = false }
          meter.frame(now, performance.now())
        }
        raf = requestAnimationFrame(loop)
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)) }
    })()
    return () => { alive = false; cancelAnimationFrame(raf); device?.destroy() }
  }, [CW, CH, BW, W, H, s])

  const onTouch = (phase: number, x: number, y: number) => {
    if (phase === 0) { s.pressed = true; s.pending = true; s.fx = x; s.fy = y; s.since = performance.now() }
    else if (phase === 1) { s.fx = x; s.fy = y }
    else {
      const held = (performance.now() - s.since) / 1000
      s.pressed = false
      if (held < 0.3 && !s.sent) haptics.impact(3)
    }
  }

  const row = (k: string, v: string, sep: boolean) => (
    <View key={k} layout={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 15 }}
      style={sep ? { borderColor: '#D8D8DC' } : undefined}>
      <Text fontSize={16} color="#8A8A8E">{k}</Text>
      <Text fontSize={16} color="#000000">{v}</Text>
    </View>
  )

  return (
    <View layout={{ flex: 1, alignItems: 'center', paddingTop: ins.top }} style={{ background: '#F2F2F7' }}>
      <View layout={{ height: 44, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
        <Text fontSize={17} fontWeight="semibold">Send</Text>
      </View>
      <View layout={{ marginTop: 22, width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }} style={{ background: '#C9B8A6', cornerRadius: 36 }}>
        <Text fontSize={26} fontWeight="semibold" color="#FFFFFF">MP</Text>
      </View>
      <Text fontSize={20} fontWeight="semibold" layout={{ marginTop: 12 }}>Mina Park</Text>
      <Text fontSize={15} color="#8A8A8E" layout={{ marginTop: 4 }}>Hana Bank  ··· 4821</Text>
      <Text fontSize={54} fontWeight="semibold" layout={{ marginTop: 40 }}>$1,280.00</Text>
      <Text fontSize={16} color="#8A8A8E" layout={{ marginTop: 2 }}>Rent for December</Text>
      <View layout={{ marginTop: 34, alignSelf: 'stretch', marginHorizontal: 16, paddingHorizontal: 18 }} style={{ background: '#FFFFFF', cornerRadius: 14 }}>
        {row('From', 'Everyday  ··· 2210', true)}
        {row('Arrives', 'Today, in about a minute', true)}
        {row('Fee', 'None', false)}
      </View>
      <View layout={{ position: 'absolute', bottom: ins.bottom + 14, alignItems: 'center' }}>
        <Canvas ref={canvas} backing="overlay" layout={{ width: CW, height: CH }} onTouch={onTouch} />
        <Text fontSize={13} color="#8A8A8E" layout={{ marginTop: 2 }}>Press slowly to send.  Quick taps bounce off.</Text>
        {err ? <Text fontSize={10} color="#CC0000" layout={{ position: 'absolute', left: 6, right: 6, top: 2 }}>{err}</Text> : null}
      </View>
    </View>
  )
}
