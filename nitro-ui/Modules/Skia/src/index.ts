// Skia for NitroUI: react-native-skia's JSI API (the `SkiaApi` global) with its enums and types, as the examples
// import them from 'react-native-skia'. Offscreen drawing only: there are no Skia views here.
import { Device } from 'app-webgpu'
import { Skia as SkiaInstaller } from './Skia.nitro'
import type { Skia as SkSkiaApi } from './types'

declare global {
  var SkiaApi: SkSkiaApi
}

const installer = new SkiaInstaller() as SkiaInstaller & { install(pixelDensity: number): boolean }
installer.install(new Device().pixelRatio)

export const Skia = globalThis.SkiaApi
export * from './types'
export { vec } from './Vector'
