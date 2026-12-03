// Whether the app is in front (as src/shared/active.ts in the React Native app). NitroUI has no app state events yet,
// so it is read four times a second.
import { device } from './device'

export function watchActive(onChange?: (active: boolean) => void) {
  const w = { active: device.active, stop: () => clearInterval(timer) }
  const timer = setInterval(() => {
    const a = device.active
    if (a !== w.active) { w.active = a; onChange?.(a) }
  }, 250)
  return w
}
