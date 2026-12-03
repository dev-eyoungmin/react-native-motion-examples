// The same FRAME log line the React Native app's meter writes (fps, slowest frame, late frames, JS work a frame), so
// both apps are measured the same way. A gap of more than 250 ms is a loop that rested, not a slow frame.
export function frameLog(name: string) {
  let n = 0, worst = 0, late = 0, work = 0, at = performance.now(), last = at
  return {
    frame(start: number, end: number) {
      const dt = start - last; last = start
      if (dt > 250) { at = start; n = 0; worst = 0; late = 0; work = 0; return }   // the loop rested (nothing moving): not a frame
      n++; worst = Math.max(worst, dt); if (dt > 20) late++; work += end - start
      if (start - at >= 1000) {
        console.log(`FRAME ${name} js ${(n * 1000 / (start - at)).toFixed(1)} max ${worst.toFixed(1)} late ${late} work ${(work / n).toFixed(2)}`)
        n = 0; worst = 0; late = 0; work = 0; at = start
      }
    },
  }
}
