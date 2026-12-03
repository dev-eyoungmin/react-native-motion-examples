/// <reference path="./globals.d.ts" />
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Platform } from 'nitro-ui-core'
import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { NativeGPUCanvas } from './NativeGPUCanvas.nitro'
import { installer, touches } from './install'

interface GPUCanvasViewProps extends SharedViewProps {
  contextId: number
  backing?: number
  touchable?: boolean
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    GPUCanvasView: { view: NativeGPUCanvas; props: GPUCanvasViewProps }
  }
}

const GPUCanvasView = registerView('GPUCanvasView', () => new NativeGPUCanvas(), {
  ...viewPropsSetters,
  contextId: (view, id) => { view.contextId = id },
  backing: (view, b) => { view.backing = b ?? 1 },
  touchable: (view, t) => { view.touchable = !!t },
})

/** What a canvas ref gives, as react-native-webgpu's Canvas does. */
export interface CanvasRef {
  getContextId(): number
  /** Device pixels per point. */
  pixelRatio(): number
  /** The canvas size in points. */
  size(): { width: number; height: number }
  getContext(name: 'webgpu'): RNCanvasContext | null
}

export type CanvasProps = Omit<SharedViewProps, 'children'> & {
  ref?: Ref<CanvasRef>
  /** Raw touches, in points: phase 0 down, 1 move, 2 up, 3 cancel. */
  onTouch?: (phase: number, x: number, y: number) => void
  /**
   * Android, set at mount. 'surface' (the default): a SurfaceView under the window, opaque, reaching the screen without
   * the UI thread, where NitroUI runs JavaScript. 'overlay': a translucent SurfaceView over the window's views.
   * 'texture': a TextureView, moved and clipped by its parents like any view, but shown through the UI thread, so a
   * busy frame halves the rate.
   */
  backing?: 'surface' | 'overlay' | 'texture'
}

let nextContextId = 1

export function Canvas({ ref, onTouch, backing = 'surface', ...props }: CanvasProps) {
  const view = useRef<NativeGPUCanvas>(null)
  const [contextId] = useState(() => nextContextId++)
  useEffect(() => () => RNWebGPU.destroyContext(contextId), [contextId])
  useEffect(() => {
    if (!onTouch) return
    touches.set(contextId, onTouch)
    if (Platform.OS !== 'ios') return () => { touches.delete(contextId) }
    // iOS queues touches on the view; take them once a frame
    let raf = 0
    const poll = () => {
      const q = view.current?.drainTouches() ?? []
      for (let i = 0; i + 2 < q.length; i += 3) touches.get(contextId)?.(q[i], q[i + 1], q[i + 2])
      raf = requestAnimationFrame(poll)
    }
    raf = requestAnimationFrame(poll)
    return () => { cancelAnimationFrame(raf); touches.delete(contextId) }
  }, [contextId, onTouch])
  useImperativeHandle(ref, () => ({
    getContextId: () => contextId,
    pixelRatio: () => view.current?.pixelRatio ?? 1,
    size: () => {
      const f = view.current?.getFrame()
      return { width: f?.width ?? 0, height: f?.height ?? 0 }
    },
    getContext(name) {
      if (name !== 'webgpu') throw new Error(`[WebGPU] Unsupported context: ${name}`)
      const f = view.current?.getFrame()
      if (!f) throw new Error('[WebGPU] Cannot get a context before the canvas is mounted')
      const ctx = RNWebGPU.MakeWebGPUCanvasContext(contextId, f.width, f.height)
      if (Platform.OS === 'ios') installer.attachLayer(contextId, view.current!.layerHandle, f.width, f.height)
      return ctx
    },
  }), [contextId])
  return <GPUCanvasView ref={view} touchable={!!onTouch} backing={backing === 'texture' ? 0 : backing === 'overlay' ? 2 : 1} {...props} contextId={contextId} />
}
