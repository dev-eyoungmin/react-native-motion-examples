package com.margelo.nitro.app.webgpu

import android.view.Surface

/** Hands a canvas view's surface to the WebGPU core (HybridWebGPU.cpp). Sizes are in dp. */
internal object GPUSurfaces {
  @JvmStatic external fun onSurfaceCreate(surface: Surface, contextId: Int, width: Float, height: Float)
  @JvmStatic external fun onSurfaceChanged(contextId: Int, width: Float, height: Float)
  @JvmStatic external fun onSurfaceLost(contextId: Int)
  /** A raw touch on a canvas, in points: phase 0 down, 1 move, 2 up, 3 cancel. */
  @JvmStatic external fun onTouch(contextId: Int, phase: Int, x: Float, y: Float)
}
