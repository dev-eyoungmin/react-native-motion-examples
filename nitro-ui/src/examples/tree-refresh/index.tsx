// Tree Refresh (NitroUI): pull the inbox down and a fir comes out of the dark above it, unlit at first. Once most of it
// shows, its lights come on from the bottom up, deep amber when dim and warm white when full; when the whole tree is lit
// the star on top lights (a light tap). Let go and the tree turns slowly while the mail is fetched; then the list rises
// over it and the new mail comes in. The tree is drawn live with TypeGPU (about thirty thousand needles, 250 bulbs).
// gpu.ts and tree.ts are the React Native example's, unchanged.
//
// NitroUI 0.3.0's ScrollView has no scroll offset, scroll events, scrollTo or content inset (and List only has a native
// spinner), so the pull cannot be read from a ScrollView. The inbox here scrolls itself: one pan recognizer on the
// viewport moves the content with a view setter, rubber-banding past the top (the pull) and flinging with inertia.
import { useEffect, useMemo, useRef, useState } from 'react'
import { GestureRecognizerState, PanGestureRecognizer, Text, View, useSafeAreaInsets, type ViewRef } from 'nitro-ui-renderer'
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu'
import { d, tgpu } from 'typegpu'
import { watchActive } from '../../shared/active'
import { frameLog } from '../../shared/frames'
import { pixelScale } from '../../shared/screen'
import { buildTree, N_BULBS, STAR_Y } from './tree'
import { AMBER, EL, TreeGPU, WHITE, WIDE } from './gpu'
import type { ExampleProps } from '../index'

const THRESH = 142             // pull (pt) at which the tree is fully out and the star can light
const FOOT = 10                // the tree stands this far above the list
const ABOVE = THRESH + 14      // the canvas reaches this far above the list's top
const BELOW = 140              // and this far down over the rows, for the light that falls on them
const FETCH_MS = 2300          // a pretend fetch
const ROW = 99
const haptics = new Haptics()

const C = { bg: '#061009', ink: '#F3EBDC', ink2: '#E2D8C6', sub: '#8DA393', gold: '#D1B06C', time: '#BEA169', dot: '#C4423A',
  sep: '#18291F', field: '#0F2018', fieldTxt: '#7D9487', bar: '#08140D' }

type Mail = { id: string; who: string; when: string; subj: string; prev: string; unread?: boolean }
const MAIL: Mail[] = [
  { id: 'm1', who: 'Mum', when: '9:12', subj: 'Dinner on the 24th', prev: "We'll eat at six. Can you bring the crackers and pick up Gran on the way?", unread: true },
  { id: 'm2', who: 'Lena', when: '8:47', subj: 'Secret Santa', prev: "You've got Theo. Budget is twenty, and please, no more socks this year.", unread: true },
  { id: 'm3', who: 'City Post', when: 'Yesterday', subj: 'Your parcel is on its way', prev: 'Expected Thursday between nine and twelve. Track it with the code below.' },
  { id: 'm4', who: 'Bakery Ruth', when: 'Yesterday', subj: 'Your stollen is ready', prev: 'Pick it up any time before Saturday. We close at four on the 24th.' },
  { id: 'm5', who: 'Choir', when: 'Monday', subj: 'Carols at seven', prev: 'Warm-up in the hall at half six. Bring your folder and a thermos.' },
  { id: 'm6', who: 'Theo', when: 'Monday', subj: 'Lights on the square', prev: 'They switch on Friday at five. Meet by the fountain?' },
  { id: 'm7', who: 'Gran', when: 'Sunday', subj: 'The recipe', prev: "Here it is, the one with the orange peel. Don't tell your uncle." },
]
const INCOMING: Mail[] = [
  { id: 'n1', who: 'City Post', when: '9:41', subj: 'Delivered: your parcel', prev: 'Left with your neighbour at number 14. A photo is attached.', unread: true },
  { id: 'n2', who: 'Lena', when: '9:44', subj: 'Re: Secret Santa', prev: 'Fine, no socks. But a scarf is not socks, so that is still allowed.', unread: true },
]

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function dateLine(now = new Date()) {
  const day = `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let xmas = new Date(now.getFullYear(), 11, 25)
  if (today > xmas) xmas = new Date(now.getFullYear() + 1, 11, 25)
  const n = Math.round((xmas.getTime() - today.getTime()) / 86400000)
  return n === 0 ? `${day}  ·  Christmas Day` : `${day}  ·  ${n} ${n === 1 ? 'day' : 'days'} to Christmas`
}

const sm = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x) }
const CH = ABOVE + BELOW
const settle = (value: number, goal: number, dt: number, rise: number, fall: number) => {
  if (Math.abs(goal - value) < 0.0001) return goal
  return value + (goal - value) * (1 - Math.exp(-dt / (goal > value ? rise : fall)))
}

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

/** the pull a finger's travel `raw` makes past the top: UIScrollView's rubber band, over a viewport `size` tall */
const rubber = (raw: number, size: number) => (1 - 1 / ((raw * 0.55) / size + 1)) * size

function MailRow({ m, fresh }: { m: Mail; fresh: boolean }) {
  const wrap = useRef<ViewRef>(null)
  const first = useRef(fresh).current                // a new mail opens and fades in, pushing the rows down; the rest are just there
  const [h, setH] = useState(first ? 0 : ROW)
  useEffect(() => {
    if (!first) return
    const a = tween(380, 0, ROW, setH), b = tween(360, 0, 1, (v) => { if (wrap.current) wrap.current.opacity = v })
    return () => { a(); b() }
  }, [first])
  return (
    <View ref={wrap} layout={{ height: h, overflow: 'hidden' }} style={first ? { opacity: 0 } : undefined}>
      <View layout={{ height: ROW, paddingLeft: 32, paddingRight: 16, paddingTop: 10 }}>
        {m.unread ? <View layout={{ position: 'absolute', left: 13, top: 15, width: 10, height: 10 }} style={{ background: C.dot, cornerRadius: 5 }} /> : null}
        <View layout={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Text fontSize={17} fontWeight="semibold" color={C.ink} numberOfLines={1} layout={{ flexShrink: 1 }}>{m.who}</Text>
          <Text fontSize={15} color={C.time} layout={{ marginLeft: 8 }}>{m.when}  ›</Text>
        </View>
        <Text fontSize={15} color={C.ink2} numberOfLines={1} layout={{ marginTop: 1 }}>{m.subj}</Text>
        <Text fontSize={15} lineHeight={19} color={C.sub} numberOfLines={2}>{m.prev}</Text>
        <View layout={{ position: 'absolute', left: 32, right: 0, bottom: 0, height: 0.5 }} style={{ background: C.sep }} />
      </View>
    </View>
  )
}

export default function TreeRefresh({ width: W, height: H }: ExampleProps) {
  const ins = useSafeAreaInsets()
  const canvas = useRef<CanvasRef>(null)
  const slide = useRef<ViewRef>(null)              // the content: rows and tree, moved by `S.y`
  const [mails, setMails] = useState<Mail[]>(MAIL)
  const [fresh, setFresh] = useState('')
  const [label, setLabel] = useState('Updated 2 Minutes Ago')
  const [err, setErr] = useState('')
  // y: where the content is (pt): below 0 scrolled up, above 0 pulled down. size/content: viewport and content heights.
  const S = useRef({ y: 0, y0: 0, vy: 0, size: 0, content: 0, pull: 0, refreshing: false, closing: false, at: 0, L: 0, SL: 0, phi: 0, buzzed: false, next: 0,
    stop: () => {}, fetch: undefined as ReturnType<typeof setTimeout> | undefined, close: undefined as ReturnType<typeof setTimeout> | undefined }).current
  const wake = useRef<() => void>(null)
  S.content = mails.length * ROW + 96 + ins.bottom

  useEffect(() => {
    let alive = true, raf = 0
    let device: GPUDevice | undefined, context: RNCanvasContext | undefined, gpu: TreeGPU | undefined
    const app = watchActive((active) => {
      if (active) wake.current?.()
      else { cancelAnimationFrame(raf); raf = 0 }
    })
    ;(async () => {
      try {
        const ctx = canvas.current?.getContext('webgpu')
        if (!ctx || !alive) return
        const pr = pixelScale(canvas.current!.pixelRatio(), W, H)
        ctx.canvas.width = Math.round(W * pr)
        ctx.canvas.height = Math.round(CH * pr)
        const adapter = await navigator.gpu.requestAdapter()
        if (!alive) return
        if (!adapter) throw new Error('no WebGPU adapter')
        device = await adapter.requestDevice()
        if (!alive) { device.destroy(); return }
        device.addEventListener?.('uncapturederror', (ev: Event) => {
          if (alive) setErr((previous) => previous || String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 300))
        })
        const format = navigator.gpu.getPreferredCanvasFormat()
        ctx.configure({ device, format, alphaMode: 'premultiplied' })
        context = ctx
        const tree = buildTree()
        const renderer = gpu = new TreeGPU(tgpu.initFromDevice({ device }), format, tree)
        const glow = new Float32Array(N_BULBS * 4), quads = new Float32Array(4 * 12)
        const fx = W / 2, fy = ABOVE - FOOT, sy = fy - STAR_Y * Math.cos(EL) - 1
        quads.set([fx, fy - 48, 120, 120, 0, 0, 0, 0, 1], 0)
        quads.set([fx, sy, 20, 20, 0, 0, 0, 0, 1], 12)
        quads.set([fx, sy, 7, 7, 0, 0, 0, 0, 1], 24)
        quads.set([fx, ABOVE + 4, 175, 62, 0, 0, 0, 0, 2], 36)
        let count = 0, last = performance.now()
        let lastL = -1, lastSL = -1, lastPhi = -1
        const meter = frameLog('tree-refresh')
        const view = d.vec4f(W, CH, pr, ABOVE)
        const setRGB = (offset: number, r: number, g: number, b: number, weight: number) => {
          quads[offset] = r * weight
          quads[offset + 1] = g * weight
          quads[offset + 2] = b * weight
        }
        const draw = () => {
          const { L, SL, phi } = S
          if (L === lastL && SL === lastSL && phi === lastPhi) return
          if (L !== lastL) {
            const dim = 0.3 + 0.7 * L ** 1.6
            glow.fill(0)
            count = 0
            for (let b = 0; b < N_BULBS; b++) {
              const o = b * 4
              const a = Math.min(1, (L - 0.5 * tree.bulbs[o + 3]) / 0.5)
              if (a <= 0) break
              const lev = a * a * (3 - 2 * a) * dim * tree.bulbW[o]
              const tint = lev ** 0.75, power = lev ** 1.3
              glow[o] = (AMBER[0] * (1 - tint) + WHITE[0] * tint) * power
              glow[o + 1] = (AMBER[1] * (1 - tint) + WHITE[1] * tint) * power
              glow[o + 2] = (AMBER[2] * (1 - tint) + WHITE[2] * tint) * power
              glow[o + 3] = lev
              if (glow[o + 3] > 0.0005) count = b + 1
            }
          }
          const k = SL ** 0.75
          const r = (AMBER[0] * (1 - k) + WHITE[0] * k) * SL
          const g = (AMBER[1] * (1 - k) + WHITE[1] * k) * SL
          const b = (AMBER[2] * (1 - k) + WHITE[2] * k) * SL
          setRGB(4, WIDE[0], WIDE[1], WIDE[2], 0.07 * L + 0.03 * SL)
          setRGB(16, r, g, b, 0.36)
          setRGB(28, r, g, b, 0.4)
          setRGB(40, WIDE[0], WIDE[1], WIDE[2], 0.2 * L)
          renderer.draw(ctx.getCurrentTexture(), {
            view, tree: d.vec4f(fx, fy, phi, 0),
            light: d.vec4f(L, SL, 1, count), star: d.vec4f(r, g, b, 0),
          }, glow, quads, 4)
          ctx.present()
          lastL = L; lastSL = SL; lastPhi = phi
        }
        const loop = () => {
          raf = 0
          if (!alive || !app.active) return
          try {
            const now = performance.now(), dt = Math.min(1 / 20, (now - last) / 1000)
            last = now
            const p = S.pull / THRESH
            const target = S.closing ? 0 : S.refreshing ? 1 : sm((p - 0.62) / 0.38)
            S.L = settle(S.L, target, dt, 0.3, 0.18)
            const star = !S.closing && S.L >= 0.85 && (S.refreshing || p >= 0.98) ? 1 : 0
            S.SL = settle(S.SL, star, dt, 0.32, 0.18)
            if (S.SL > 0.5 && !S.buzzed) { S.buzzed = true; haptics.impact(0) }
            if (S.refreshing || S.closing) {
              const tau = (now - S.at) / 1000
              S.phi = 0.6 * (tau - 0.5 * (1 - Math.exp(-tau / 0.5)))
            } else if (S.pull < 1) {
              S.buzzed = false
              S.phi = 0
            }
            draw()
            if (S.refreshing || S.closing || S.L !== target || S.SL !== star) raf = requestAnimationFrame(loop)
            meter.frame(now, performance.now())
          } catch (e) {
            wake.current = null
            setErr(String((e as Error)?.message ?? e).slice(0, 400))
          }
        }
        wake.current = () => {
          if (!raf && app.active) {
            last = performance.now()
            raf = requestAnimationFrame(loop)
          }
        }
        wake.current()
      } catch (e) { if (alive) setErr(String((e as Error)?.stack ?? e).slice(0, 400)) }
    })()
    return () => {
      alive = false
      wake.current = null
      app.stop()
      cancelAnimationFrame(raf)
      S.stop(); clearTimeout(S.fetch); clearTimeout(S.close)
      context?.unconfigure()
      gpu?.destroy()
      device?.destroy()
    }
  }, [W, H, S])

  // the content moves here (what a ScrollView's contentOffset was); the tree follows the pull
  const moveTo = (y: number) => {
    S.y = y; S.pull = Math.max(0, y)
    slide.current?.setTranslation(0, y, 0)
    wake.current?.()
  }
  const glide = (to: number, ms: number, done?: () => void) => { S.stop(); S.stop = tween(ms, S.y, to, moveTo, done) }

  // let go while scrolling: it coasts on, as a scroll view's own fling does, and stops at the top
  const fling = (v: number) => {
    S.stop()
    const min = -Math.max(0, S.content - S.size)
    let raf = 0, last = performance.now()
    const step = () => {
      const now = performance.now(), dt = Math.min(1 / 20, (now - last) / 1000); last = now
      v *= 0.998 ** (dt * 1000)
      const y = Math.min(0, Math.max(min, S.y + v * dt))
      moveTo(y)
      if (Math.abs(v) > 10 && y > min && y < 0) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    S.stop = () => cancelAnimationFrame(raf)
  }

  const finish = () => {
    S.closing = true; S.refreshing = false
    glide(0, 420)                                      // the list rises over the tree, its lights going out
    S.close = setTimeout(() => {
      const m = INCOMING[S.next % INCOMING.length]; S.next++
      const id = `${m.id}-${S.next}`
      setFresh(id)
      setMails((ms) => [{ ...m, id }, ...ms])
      S.closing = false; setLabel('Updated Just Now')
      wake.current?.()
    }, 420)
  }

  const refresh = () => {
    S.refreshing = true; S.at = performance.now()
    setLabel('Checking for Mail…')
    glide(THRESH, 300)                                 // hold the tree open
    S.fetch = setTimeout(finish, FETCH_MS)
    wake.current?.()
  }

  const pan = useMemo(() => {
    const p = new PanGestureRecognizer()
    p.onPan = (r, v) => {
      if (S.refreshing || S.closing) return
      const st = r.state
      if (st === GestureRecognizerState.Began) {
        S.stop(); S.y0 = S.y; S.size = v.getFrame().height
      } else if (st === GestureRecognizerState.Changed) {
        const raw = S.y0 + r.translation(v).y, min = -Math.max(0, S.content - S.size)
        moveTo(raw > 0 ? rubber(raw, S.size) : Math.max(min, raw))
      } else if (st === GestureRecognizerState.Ended || st === GestureRecognizerState.Cancelled) {
        if (S.y >= THRESH - 1) refresh()
        else if (S.y > 0) glide(0, 350)
        else fling(r.velocity(v).y)
      }
    }
    return p
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const date = useMemo(() => dateLine(), [])
  return (
    <View layout={{ flex: 1 }} style={{ background: C.bg }}>
      <View layout={{ paddingTop: ins.top, paddingBottom: 8 }} style={{ background: C.bg }}>
        <View layout={{ height: 44, paddingHorizontal: 14, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' }}>
          <Text fontSize={17} color={C.gold}>Edit</Text>
        </View>
        <Text fontSize={36} fontWeight="semibold" color={C.ink} layout={{ marginLeft: 16, marginTop: 2 }}>Inbox</Text>
        <Text fontSize={13} color={C.sub} layout={{ marginLeft: 17, marginTop: 2 }}>{date}</Text>
        <View layout={{ height: 36, marginHorizontal: 16, marginTop: 10, flexDirection: 'row', alignItems: 'center' }} style={{ background: C.field, cornerRadius: 10 }}>
          <View layout={{ width: 28, height: 20, marginLeft: 8 }}>
            <View layout={{ position: 'absolute', left: 2, top: 3, width: 11, height: 11, borderWidth: 1.8 }} style={{ borderColor: C.fieldTxt, cornerRadius: 6 }} />
            <View layout={{ position: 'absolute', left: 11.5, top: 13, width: 6, height: 1.8 }} style={{ background: C.fieldTxt, cornerRadius: 1, rotate: 45 }} />
          </View>
          <Text fontSize={17} color={C.fieldTxt}>Search</Text>
        </View>
      </View>
      <View layout={{ flex: 1, overflow: 'hidden' }} gestureRecognizers={[pan]}>
        <View ref={slide} layout={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
          <View>
            {mails.map((m) => <MailRow key={m.id} m={m} fresh={m.id === fresh} />)}
          </View>
          <Canvas ref={canvas} backing="texture" isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, top: -ABOVE, width: W, height: CH }} />
        </View>
      </View>
      <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: ins.bottom, alignItems: 'center' }} style={{ background: C.bar }}>
        <View layout={{ position: 'absolute', left: 0, right: 0, top: 0, height: 0.5 }} style={{ background: C.sep }} />
        <Text fontSize={12} color={C.sub} textAlign="center" layout={{ marginTop: 24, marginBottom: 28 }}>{label}</Text>
        <View layout={{ position: 'absolute', right: 22, top: 15, width: 22, height: 22 }}>
          <View layout={{ position: 'absolute', left: 0, top: 3, width: 19, height: 19, borderWidth: 1.8 }} style={{ borderColor: C.gold, cornerRadius: 4 }} />
          <View layout={{ position: 'absolute', left: 7, top: 8, width: 16, height: 1.8 }} style={{ background: C.gold, rotate: -45 }} />
        </View>
      </View>
      {err ? <Text fontSize={11} color="#FF8080" layout={{ position: 'absolute', left: 12, right: 12, top: 120 }}>{err}</Text> : null}
    </View>
  )
}
