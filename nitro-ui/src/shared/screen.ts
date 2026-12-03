// Device pixels a canvas is drawn at: the screen's own, but on Android no more than a 1080 x 2400 screen's worth
// (as in the React Native app's src/shared/screen.ts).
import { Platform } from 'nitro-ui-core'

const MOST = 2.7e6

export function pixelScale(pr: number, width: number, height: number): number {
  if (Platform.OS !== 'android') return pr
  return Math.min(pr, Math.sqrt(MOST / (width * height)))
}
