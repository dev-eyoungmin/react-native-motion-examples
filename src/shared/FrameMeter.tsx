// What the frames are doing, on the screen and in the log: how many a second the JS thread and the UI thread make, the
// slowest of the last second, how long the JS thread works on one (a canvas that waits for the GPU waits there too), and
// how long the GPU takes from a submit until its work is done. That last only for devices an example asks WebGPU for: a
// device shared with Skia (Wall Climber) hears of finished work late, and its times would mislead; it shows as idle. Off unless switched on
// from the list (App.tsx); while it is off nothing is measured.
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const BARS = 60, EVERY = 500;                          // frames in the graph; ms between readings
type Reading = { js: number; work: number; workMax: number; ui: number; p95: number; max: number; late: number; gpu: number; bars: number[] };

// ------------------------------------------------------------------------------------------------- the GPU
/** ms from submit to done, since the last reading; only while `on` */
const gpu = { on: false, hooked: false, ms: [] as number[] };
type Queue = GPUQueue & { __metered?: boolean };
function hook(device: GPUDevice) {
  const proto = Object.getPrototypeOf(device.queue) as Queue | null;
  if (!proto || proto.__metered || typeof proto.submit !== 'function') return;
  const submit = proto.submit;
  proto.submit = function (this: GPUQueue, buffers: Iterable<GPUCommandBuffer>) {
    const out = submit.call(this, buffers);
    if (gpu.on) { const t = performance.now(); this.onSubmittedWorkDone().then(() => { gpu.ms.push(performance.now() - t); }, () => {}); }
    return out;
  };
  proto.__metered = true;
}
/** ms the frame callbacks of one frame took together */
const work = { now: 0 };
/** the frame callbacks are timed; and every device the examples ask for passes through here, so that its queue can be timed */
export function installMeter() {
  const g = (navigator as Navigator & { gpu?: GPU & { __metered?: boolean } }).gpu;
  if (!g || gpu.hooked) return;
  gpu.hooked = true;
  const frame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => frame((t) => { if (!gpu.on) { cb(t); return; } const a = performance.now(); cb(t); work.now += performance.now() - a; });
  const ask = g.requestAdapter.bind(g);
  try {
    g.requestAdapter = async (o?: GPURequestAdapterOptions) => {
      const adapter = await ask(o);
      if (!adapter) return adapter;
      const get = adapter.requestDevice.bind(adapter);
      try { adapter.requestDevice = async (dsc?: GPUDeviceDescriptor) => { const device = await get(dsc); try { hook(device); } catch { /* not timed, then */ } return device; }; } catch { /* as above */ }
      return adapter;
    };
  } catch { /* as above */ }
}

// ------------------------------------------------------------------------------------------------- the meter
export function FrameMeter({ name }: { name: string }) {
  const [r, setR] = useState<Reading | null>(null);
  const ui = useRef(0);
  const tell = useCallback((v: number) => { ui.current = v; }, []);
  const n = useSharedValue(0), since = useSharedValue(0);
  useFrameCallback((f) => {
    'worklet';
    if (since.value === 0) since.value = f.timestamp;
    n.value += 1;
    const dt = f.timestamp - since.value;
    if (dt >= 500) { scheduleOnRN(tell, (n.value * 1000) / dt); n.value = 0; since.value = f.timestamp; }
  });
  useEffect(() => {
    gpu.on = true; gpu.ms = [];
    let raf = 0, last = performance.now(), read = last, frames: number[] = [], works: number[] = [], recent: number[] = [], second: number[] = [];
    const loop = () => {
      const now = performance.now(), dt = now - last; last = now;
      works.push(work.now); work.now = 0;
      frames.push(dt); second.push(dt); recent.push(dt); if (recent.length > BARS) recent.shift();
      if (now - read >= EVERY) {
        while (second.length > 1 && second.reduce((a, b) => a + b, 0) > 1000) second.shift();
        const s = [...second].sort((a, b) => a - b), w = [...works].sort((a, b) => a - b), ms = gpu.ms; gpu.ms = [];
        const v: Reading = {
          work: w[w.length >> 1], workMax: w[w.length - 1],
          js: (frames.length * 1000) / (now - read), ui: ui.current, p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))], max: s[s.length - 1],
          late: second.filter((d) => d > 25).length, gpu: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : -1, bars: [...recent],
        };
        console.log(`FRAME ${name} js ${v.js.toFixed(1)} ui ${v.ui.toFixed(1)} p95 ${v.p95.toFixed(1)} max ${v.max.toFixed(1)} late ${v.late} gpu ${v.gpu.toFixed(1)} work ${v.work.toFixed(2)} ${v.workMax.toFixed(1)}`);
        setR(v); frames = []; works = []; read = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); gpu.on = false; };
  }, [name]);
  if (!r) return null;
  const tone = r.js > 55 ? '#4ADE80' : r.js > 40 ? '#FACC15' : '#F87171';
  return (
    <View pointerEvents="none" style={styles.box}>
      <Text style={[styles.fps, { color: tone }]}>{Math.round(r.js)}<Text style={styles.unit}> fps</Text></Text>
      <Text style={styles.line}>{`UI ${Math.round(r.ui)}   late ${r.late}`}</Text>
      <Text style={styles.line}>{`p95 ${r.p95.toFixed(0)}   max ${r.max.toFixed(0)} ms`}</Text>
      <Text style={styles.line}>{`JS ${r.work.toFixed(1)}   max ${r.workMax.toFixed(0)} ms`}</Text>
      <Text style={styles.line}>{r.gpu < 0 ? 'GPU idle' : `GPU ${r.gpu.toFixed(1)} ms`}</Text>
      <View style={styles.graph}>{r.bars.map((d, i) => <View key={i} style={{ width: 1.6, height: Math.min(26, d * 0.78), backgroundColor: d < 20 ? '#4ADE80' : d < 34 ? '#FACC15' : '#F87171' }} />)}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', right: 10, top: 52, width: 132, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 10, backgroundColor: 'rgba(10,12,16,0.78)' },
  fps: { fontSize: 22, lineHeight: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 12, fontWeight: '500', color: '#C9CED6' },
  line: { fontSize: 11, lineHeight: 15, color: '#E5E8EC', fontVariant: ['tabular-nums'] },
  graph: { marginTop: 5, height: 26, flexDirection: 'row', alignItems: 'flex-end' },
});
