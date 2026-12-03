/// <reference path="./globals.d.ts" />
// Installs WebGPU before anything reads its globals (GPUBufferUsage, navigator.gpu...).
import { WebGPU } from './WebGPU.nitro'

export const installer = new WebGPU() as WebGPU & {
  install(): boolean
  setTouchHandler(f: (contextId: number, phase: number, x: number, y: number) => void): void
  attachLayer(contextId: number, layerHandle: number, width: number, height: number): boolean
}
installer.install()

/** Each canvas's touch listener, by context id (see Canvas). */
export const touches = new Map<number, (phase: number, x: number, y: number) => void>()
installer.setTouchHandler((id, phase, x, y) => touches.get(id)?.(phase, x, y))

const g = globalThis as { navigator?: { gpu?: GPU; userAgent?: string } }
if (!g.navigator) g.navigator = { gpu: RNWebGPU.gpu, userAgent: 'nitro-ui' }
else g.navigator.gpu = RNWebGPU.gpu
