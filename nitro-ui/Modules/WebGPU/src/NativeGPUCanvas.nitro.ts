import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/NativeGPUCanvas'

/** The native surface a WebGPU canvas context presents to: a TextureView on Android, a CAMetalLayer on iOS. */
@iOS({ language: 'swift', implementation: { className: 'HybridNativeGPUCanvas' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridNativeGPUCanvas' } })
export declare class NativeGPUCanvas extends View {
  public constructor()
  contextId: number
  /**
   * Android only, set once at mount: 0 a TextureView (moved and clipped by its parents, but shown through the UI
   * thread, which NitroUI's JavaScript runs on: a frame that waits for it halves the rate), 1 a SurfaceView under the
   * window (opaque, shown without the UI thread), 2 a translucent SurfaceView over the window's views.
   */
  backing: number
  /** whether the canvas takes touches (it has an onTouch); otherwise they go to what is under it */
  touchable: boolean
  /** Device pixels per point. */
  readonly pixelRatio: number
  /** iOS: the address of the view's CAMetalLayer, for the WebGPU core to present to (see install.ts). 0 on Android. */
  readonly layerHandle: number
  /**
   * iOS: the touches since the last call, flattened as phase, x, y (points; phase 0 down, 1 move, 2 up, 3 cancel).
   * Android pushes them instead (GPUSurfaces.onTouch), and returns none here.
   */
  drainTouches(): number[]
}
