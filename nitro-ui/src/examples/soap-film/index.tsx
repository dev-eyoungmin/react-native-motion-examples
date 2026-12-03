// Soap Film (NitroUI): an undo toast that is a soap film. It drains while you watch (colour bands run down, the top turns to
// black film) and bursts when it is too thin: the time left to undo is the film left. Tilt the phone and the film
// runs to the low side; stir it with a finger and thicker film is mixed up from below, so it lasts a little longer.
// Swipe a mail to the left to delete it; tap Undo on the toast to bring it back.
// The film (film.ts, lut.ts, poisson.ts) is the React Native example's, unchanged. NitroUI runs JS on the UI thread, so
// what Reanimated did there (fades, the swipe, the row closing) is a small per-frame tween that sets the views directly.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GestureRecognizerState, PanGestureRecognizer, ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View, useSafeAreaInsets, type ViewRef } from 'nitro-ui-renderer'
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu'
import { d, tgpu } from 'typegpu'
import { watchActive } from '../../shared/active'
import { accelerometerAvailable, onTilt } from '../../shared/tilt'
import { loadBytes } from '../../shared/assets'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import filmBin from './assets/film.bin'
import { FilmGPU } from './film'
import type { ExampleProps } from '../index'

const STEP_RATE = 144            // film steps a second
const LIFE = 4.7                 // seconds a film lasts untouched
const TH = 100, TR = 50          // the toast (pt): a pill, round at both ends like a stretched bubble
const ROW = 99
const haptics = new Haptics()

/** eases f from `from` to `to` over `ms` (out cubic), a step a frame; returns its cancel */
function tween(ms: number, from: number, to: number, f: (v: number) => void, done?: () => void) {
  const t0 = performance.now()
  let raf = 0
  const step = () => {
    const u = Math.min(1, (performance.now() - t0) / ms)
    f(from + (to - from) * (1 - (1 - u) ** 3))
    if (u < 1) raf = requestAnimationFrame(step)
    else done?.()
  }
  raf = requestAnimationFrame(step)
  return () => cancelAnimationFrame(raf)
}

type Mail = { id: number; who: string; when: string; subj: string; prev: string; unread?: boolean }
const MAILS: Mail[] = [
  { id: 1, who: 'Dana Kim', when: '9:38 AM', subj: 'Re: Friday plan', prev: "Sounds good, I'll book the table for seven and send the address after lunch.", unread: true },
  { id: 2, who: 'Studio Booking', when: '9:12 AM', subj: 'Your session is confirmed', prev: 'Room B, Saturday 10:00 to 12:00. Bring your own headphones if you can.', unread: true },
  { id: 3, who: 'Leo Martin', when: '8:47 AM', subj: 'Photos from the trip', prev: 'Here are the ones from the ferry. The light was unreal on the way back.' },
  { id: 4, who: 'Bank Notice', when: 'Yesterday', subj: 'Your statement is ready', prev: 'Your November statement is now available to view in the app.' },
  { id: 5, who: 'Ana Ruiz', when: 'Yesterday', subj: 'Draft for review', prev: 'Attached is the second pass. I trimmed the intro and moved the charts.' },
  { id: 6, who: 'Running Club', when: 'Tuesday', subj: 'Sunday route', prev: 'We start at the bridge at eight. Easy pace, coffee after.' },
  { id: 7, who: 'Noah Park', when: 'Tuesday', subj: 'Keys', prev: 'Left them with the neighbour on the second floor, she is in all day.' },
  { id: 8, who: 'Mia Chen', when: 'Monday', subj: 'Lunch?', prev: 'There is a new noodle place by the station. Thursday works for me.' },
]

// ---------------------------------------------------------------------------------------------------- the toast's film
type Phase = 'off' | 'on' | 'burst'
/** everything the film needs each frame, kept outside React */
class Toast {
  phase: Phase = 'off'
  life = 0;                 // seconds of draining so far
  dueSteps = 0
  burstR = -1; burstAt = { x: 0, y: 0 }; seed = 1
  appear = 0;               // 0..1, fades in
  slow = 1;                 // drain rate, eased between 0.3 (stirred) and 1
  next: number | null = null;   // seed of a film to start once the burst in progress is over
  grav = { x: 0, y: 1 };    // in the toast's plane, x right, y down
  tiltTo = { x: 0, y: 1 }
  stir = { on: false, x: 0, y: 0, dx: 0, dy: 0, speed: 0, t: 0 }
  onGone: () => void = () => {}
  onBurst: () => void = () => {}
  constructor(public w: number) {}
  start(seed: number) { this.phase = 'on'; this.life = 0; this.dueSteps = 0; this.burstR = -1; this.seed = seed; this.appear = 0; }
  /** pop now, from the thinnest place: the top, as gravity has it */
  burst() {
    if (this.phase !== 'on') return
    this.phase = 'burst'; this.burstR = 0
    const g = this.grav, gl = Math.hypot(g.x, g.y) || 1
    this.burstAt = { x: this.w / 2 - (g.x / gl) * TH * 0.5 + (this.seed % 7 - 3) * 14, y: TH / 2 - (g.y / gl) * TH * 0.36 }
    this.onBurst()
  }
}

function FilmToast({ toast, width, bottom, screen, onUndo }: { toast: Toast; width: number; bottom: number; screen: ExampleProps; onUndo: () => void }) {
  const canvas = useRef<CanvasRef>(null)
  const box = useRef<ViewRef>(null), label = useRef<ViewRef>(null)
  const [err, setErr] = useState('')
  // how visible the toast and its words are (what Reanimated's shared values held), and the tweens moving them
  const fade = useRef({ shown: 0, text: 0, cancelShown: () => {}, cancelText: () => {} }).current
  const setShown = (v: number) => { fade.shown = v; if (box.current) box.current.opacity = v; box.current?.setTranslation(0, (1 - v) * 10, 0) }
  const setText = (v: number) => { fade.text = v; if (label.current) label.current.opacity = v }
  const fadeShown = (to: number, ms: number) => { fade.cancelShown(); fade.cancelShown = tween(ms, fade.shown, to, setShown) }
  const fadeText = (to: number, ms: number) => { fade.cancelText(); fade.cancelText = tween(ms, fade.text, to, setText) }

  useEffect(() => {
    toast.onBurst = () => { fadeText(0, 70); haptics.impact(4) }
    toast.onGone = () => { fade.cancelShown(); setShown(0) }
    return () => { fade.cancelShown(); fade.cancelText() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast])

  useEffect(() => {
    const app = watchActive()
    let alive = true, raf = 0, device: GPUDevice | null = null
    let accel: { remove: () => void } | null = null
    ;(async () => {
      try {
        const ctx = canvas.current?.getContext('webgpu')
        if (!ctx || !alive) return
        const pr = pixelScale(canvas.current!.pixelRatio(), screen.width, screen.height)
        ctx.canvas.width = Math.round(width * pr); ctx.canvas.height = Math.round(TH * pr)
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw new Error('no WebGPU adapter')
        device = await adapter.requestDevice()
        if (!alive) { device.destroy(); return }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 300); setErr((p) => p || m) })
        const format = navigator.gpu.getPreferredCanvasFormat()
        ctx.configure({ device, format, alphaMode: 'premultiplied' })
        const film = new FilmGPU(tgpu.initFromDevice({ device }), format, width, TH, await loadBytes(filmBin))
        if (!alive) return
        if (accelerometerAvailable()) {
          // gravity across the screen (device x right, y up); a phone lying flat still drains downwards a little
          accel = onTilt(33, (x, y) => { toast.tiltTo = { x: x, y: -y + 0.35 } })
        }
        // warm up: TypeGPU builds its shaders and pipelines on first use, which takes a second; do it now, unseen
        film.reset(1)
        const still = { n: d.vec4u(film.nx, film.ny, 0, 0), g: d.vec4f(0, 1, 0, 0), stir: d.vec4f(0, 0, 1, 0), stir2: d.vec4f(16, 0, 0, 1), k: d.vec4f(0.0008, 0.0042, 1, 0.07), k2: d.vec4f(0.03, 0.2, 85, 0) }
        film.step(1, still)
        film.draw(ctx.getCurrentTexture().createView(), { size: d.vec4f(width, TH, pr, TR), grid: d.vec4f(film.nx, film.ny, 1, 0), pop: d.vec4f(0, 0, -1, 0), look: d.vec4f(0, 0, 0, 0) })
        ctx.present()
        let was: Phase = 'off', last = performance.now()
        const meter = frameLog('soap-film')
        const loop = () => {
          if (!alive) return
          const now = performance.now()
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now
          raf = requestAnimationFrame(loop)
          if (!app.active) return
          if (toast.phase !== was) {
            if (toast.phase === 'on') { film.reset(toast.seed); fadeShown(1, 220); fadeText(1, 220) }
            was = toast.phase
          }
          if (toast.phase === 'off') return
          // gravity follows the tilt, a little smoothed
          const k = 1 - Math.exp(-dt / 0.12)
          toast.grav.x += (toast.tiltTo.x - toast.grav.x) * k; toast.grav.y += (toast.tiltTo.y - toast.grav.y) * k
          const gl = Math.hypot(toast.grav.x, toast.grav.y) || 1
          const st = toast.stir
          const stirring = st.on && now - st.t < 120 && st.speed > 40
          toast.slow += ((stirring ? 0.3 : 1) - toast.slow) * (1 - Math.exp(-dt / 0.15))   // stirred film drains slower: thick film mixed up
          const slow = toast.slow
          if (toast.phase === 'on') {
            toast.life += dt * slow
            toast.appear = Math.min(1, toast.appear + dt / 0.22)
            if (toast.life > LIFE) toast.burst()
          }
          try {
            if (toast.phase === 'on' || toast.phase === 'burst') {
              toast.dueSteps += dt * STEP_RATE
              const n = Math.min(6, Math.floor(toast.dueSteps)); toast.dueSteps -= n
              film.step(n, {
                n: d.vec4u(film.nx, film.ny, 0, 0),
                g: d.vec4f(toast.grav.x / gl, toast.grav.y / gl, 0, toast.seed * 1.7),
                stir: d.vec4f(st.x * film.nx / width, st.y * film.ny / TH, st.dx, st.dy),
                stir2: d.vec4f(16, 1.6 * Math.min(1.5, st.speed / 300), stirring ? 1 : 0, slow),
                k: d.vec4f(0.0008, 0.0042, 1.0, 0.07),
                k2: d.vec4f(0.03, 0.2, 85, stirring ? Math.min(6, (st.speed * film.nx / width) / STEP_RATE) : 0),
              })
            }
            if (toast.phase === 'burst') {
              toast.burstR += dt * 900                                            // the rim runs at a few metres a second
              if (toast.burstR > width * 1.2) { toast.phase = 'off'; toast.burstR = -1; toast.onGone(); if (toast.next !== null) { toast.start(toast.next); toast.next = null } }
            }
            film.draw(ctx.getCurrentTexture().createView(), {
              size: d.vec4f(width, TH, pr, TR),
              grid: d.vec4f(film.nx, film.ny, 1, 0),
              pop: d.vec4f(toast.burstAt.x, toast.burstAt.y, toast.phase === 'burst' ? toast.burstR : -1, toast.seed),
              look: d.vec4f(1, 0, 0, 0),
            })
            ctx.present()
          } catch (e) { setErr(String((e as Error)?.message ?? e).slice(0, 400)); alive = false }
          meter.frame(now, performance.now())
        }
        raf = requestAnimationFrame(loop)
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)) }
    })()
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); accel?.remove(); device?.destroy() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast, width])

  // one canvas: a drag stirs the film; a short tap on the right is Undo
  const t0 = useRef({ x: 0, y: 0, t: 0, moved: 0 })
  const onTouch = (phase: number, x: number, y: number) => {
    if (phase === 0) {
      t0.current = { x, y, t: performance.now(), moved: 0 }
      toast.stir = { ...toast.stir, on: true, x, y, speed: 0, t: performance.now() }
    } else if (phase === 1) {
      const st = toast.stir, now = performance.now()
      const dx = x - st.x, dy = y - st.y, dl = Math.hypot(dx, dy), dtm = Math.max(1, now - st.t)
      if (dl > 0.5) toast.stir = { on: true, x, y, dx: dx / dl, dy: dy / dl, speed: st.speed * 0.6 + (dl / dtm) * 1000 * 0.4, t: now }
      t0.current.moved = Math.max(t0.current.moved, Math.hypot(x - t0.current.x, y - t0.current.y))
    } else {
      toast.stir = { ...toast.stir, on: false, speed: 0 }
      const tap = t0.current.moved < 8 && performance.now() - t0.current.t < 350
      if (tap && x > width - 96 && toast.phase === 'on') onUndo()
    }
  }

  return (
    <View ref={box} layout={{ position: 'absolute', left: 14, bottom, width, height: TH }} style={{ opacity: 0, translateY: 10 }}>
      <Canvas ref={canvas} backing="overlay" layout={{ width, height: TH }} onTouch={onTouch} />
      <View ref={label} isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, top: 0, width, height: TH }} style={{ opacity: 0 }}>
        <Text fontSize={17} fontWeight="semibold" color="#FFFFFF" layout={{ position: 'absolute', left: 32, top: 26 }}>Moved to Trash</Text>
        <Text fontSize={14.5} color="#E6E6EA" layout={{ position: 'absolute', left: 32, top: 52 }}>1 conversation, tap to undo</Text>
        <Text fontSize={17} fontWeight="semibold" color="#FFFFFF" layout={{ position: 'absolute', right: 32, top: 38 }}>Undo</Text>
      </View>
      {err ? <Text fontSize={10} color="#FF6B6B" layout={{ position: 'absolute', left: 6, right: 6, top: 4 }}>{err}</Text> : null}
    </View>
  )
}

// ---------------------------------------------------------------------------------------------------- the inbox
function Row({ m, width, onDelete, entering }: { m: Mail; width: number; onDelete: (m: Mail) => void; entering: boolean }) {
  const first = useRef(entering).current           // a row brought back slides and opens in; the others are just there
  const inner = useRef<ViewRef>(null)
  const [h, setH] = useState(first ? 0 : ROW)
  const s = useRef({ tx: first ? -width : 0, h: first ? 0 : ROW, vx: 0, cancel: [] as (() => void)[] }).current
  const setTx = (x: number) => { s.tx = x; inner.current?.setTranslation(x, 0, 0) }
  const setHeight = (v: number) => { s.h = v; setH(v) }

  useEffect(() => {
    if (first) s.cancel.push(tween(240, 0, ROW, setHeight), tween(300, -width, 0, setTx))
    return () => s.cancel.forEach((c) => c())
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // a horizontal drag (a vertical one scrolls the list) slides the row; far or fast enough to the left and it goes.
  // The recognizer is on the row's fixed frame: its translation would be skewed in the view it moves.
  const pan = useMemo(() => {
    const p = new PanGestureRecognizer()
    p.gestureRecognizerShouldBegin = (r, v) => { const t = r.translation(v); return Math.abs(t.x) > Math.abs(t.y) }
    p.onPan = (r, v) => {
      if (r.state === GestureRecognizerState.Began || r.state === GestureRecognizerState.Changed) {
        setTx(Math.min(0, r.translation(v).x)); s.vx = r.velocity(v).x
      } else if (r.state === GestureRecognizerState.Ended || r.state === GestureRecognizerState.Cancelled) {
        s.cancel.forEach((c) => c())
        if (s.tx < -90 || s.vx < -800) {
          s.cancel = [tween(200, s.tx, -width, setTx), tween(220, s.h, 0, setHeight, () => onDelete(m))]
        } else s.cancel = [tween(180, s.tx, 0, setTx)]
      }
    }
    return p
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <View layout={{ height: h, overflow: 'hidden' }} style={{ background: '#E5484D' }} gestureRecognizers={[pan]}>
      <View layout={{ position: 'absolute', right: 24, top: 0, bottom: 0, justifyContent: 'center' }}>
        <Text fontSize={15} fontWeight="semibold" color="#FFFFFF">Trash</Text>
      </View>
      <View ref={inner} layout={{ height: ROW, paddingLeft: 32, paddingRight: 16, paddingTop: 10 }} style={{ background: '#000000', translateX: first ? -width : 0 }}>
        {m.unread ? <View layout={{ position: 'absolute', left: 13, top: 17, width: 10, height: 10 }} style={{ background: '#0A84FF', cornerRadius: 5 }} /> : null}
        <View layout={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Text fontSize={17} fontWeight="semibold" color="#FFFFFF" numberOfLines={1} layout={{ flex: 1, marginRight: 8 }}>{m.who}</Text>
          <Text fontSize={15} color="#8D8D93">{m.when}  ›</Text>
        </View>
        <Text fontSize={15} color="#FFFFFF" numberOfLines={1} layout={{ marginTop: 1 }}>{m.subj}</Text>
        <Text fontSize={15} lineHeight={19} color="#8D8D93" numberOfLines={2} layout={{ marginTop: 1 }}>{m.prev}</Text>
        <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 0.5 }} style={{ background: '#38383A' }} />
      </View>
    </View>
  )
}

export default function SoapFilm({ width, height }: ExampleProps) {
  const ins = useSafeAreaInsets()
  const [mails, setMails] = useState(MAILS)
  const [entering, setEntering] = useState(-1)
  const toast = useRef(new Toast(width - 28)).current
  const lastDel = useRef<{ m: Mail; at: number } | null>(null)
  const seed = useRef(1)

  const onDelete = useCallback((m: Mail) => {
    setMails((list) => {
      const at = list.findIndex((x) => x.id === m.id)
      if (at < 0) return list
      lastDel.current = { m, at }
      return list.filter((x) => x.id !== m.id)
    })
    setEntering(-1)
    seed.current += 1
    toast.burst()                                  // no-op unless a film is on
    if (toast.phase === 'burst') {                  // the new film waits for the ring to finish opening
      const sd = seed.current; toast.next = sd
      setTimeout(() => { if (toast.next === sd) { toast.next = null; toast.start(sd) } }, 1500)   // fallback if the loop is not running
    } else toast.start(seed.current)
    haptics.selection()
  }, [toast])
  const onUndo = useCallback(() => {
    const del = lastDel.current; if (!del) return
    lastDel.current = null
    toast.burst()
    setMails((list) => { const l = [...list]; l.splice(Math.min(del.at, l.length), 0, del.m); return l })
    setEntering(del.m.id)
    haptics.impact(0)
  }, [toast])

  return (
    <View layout={{ flex: 1 }} style={{ background: '#000000' }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: ins.top + 4, paddingBottom: 200 }}>
          <View layout={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, height: 44, alignItems: 'center' }}>
            <View />
            <Text fontSize={17} color="#0A84FF">Edit</Text>
          </View>
          <Text fontSize={34} fontWeight="bold" color="#FFFFFF" layout={{ paddingHorizontal: 16, marginTop: 2 }}>Inbox</Text>
          <View layout={{ marginHorizontal: 16, marginTop: 10, marginBottom: 8, height: 36, justifyContent: 'center', paddingHorizontal: 10 }} style={{ background: '#1C1C1E', cornerRadius: 10 }}>
            <Text fontSize={17} color="#8D8D93">⌕  Search</Text>
          </View>
          {mails.map((m) => <Row key={m.id} m={m} width={width} onDelete={onDelete} entering={m.id === entering} />)}
        </ScrollViewContent>
      </ScrollView>
      <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 50 + ins.bottom, alignItems: 'center', paddingTop: 16 }} style={{ background: '#121214' }}>
        <View layout={{ position: 'absolute', left: 0, right: 0, top: 0, height: 0.5 }} style={{ background: '#38383A' }} />
        <Text fontSize={12} color="#8D8D93">Updated Just Now</Text>
      </View>
      <FilmToast toast={toast} width={width - 28} bottom={50 + ins.bottom + 10} screen={{ width, height }} onUndo={onUndo} />
    </View>
  )
}
