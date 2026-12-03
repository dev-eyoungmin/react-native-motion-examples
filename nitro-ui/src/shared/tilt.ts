// Gravity across the phone, in g: x to its right, y up it, z out of its screen, iOS's way round (upright: y = -1), as
// src/shared/tilt.ts in the React Native app. Read every `everyMs`.
import { device } from './device'

export function onTilt(everyMs: number, f: (x: number, y: number, z: number) => void) {
  device.startAccelerometer(everyMs)
  const timer = setInterval(() => f(device.ax, device.ay, device.az), everyMs)
  return { remove: () => { clearInterval(timer); device.stopAccelerometer() } }
}

export function accelerometerAvailable() {
  const ok = device.startAccelerometer(100)
  device.stopAccelerometer()
  return ok
}
