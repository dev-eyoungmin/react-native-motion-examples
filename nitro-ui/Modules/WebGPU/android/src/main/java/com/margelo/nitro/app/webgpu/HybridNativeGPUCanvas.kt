package com.margelo.nitro.app.webgpu

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.PixelFormat
import android.graphics.SurfaceTexture
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.TextureView
import android.view.View
import android.widget.FrameLayout
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

// The canvas a WebGPU context presents to: a TextureView (composited like any view, translucent, moved and clipped by
// its parents) or a SurfaceView (its own layer, shown without the UI thread). It sits in a frame that takes the
// renderer's background and style (a TextureView refuses a background) and reports raw touches.
class HybridNativeGPUCanvas
private constructor(
  override val nativeState: ViewState,
  private val frame: CanvasFrame,
) : HybridNativeGPUCanvasSpec(), NativeView, ViewOperations by nativeState {
  private var current: Surface? = null
  private var attached = -1

  override var contextId: Double = -1.0
    set(value) {
      field = value
      attach()
    }

  override var backing: Double = 1.0
    set(value) {
      field = value
      frame.build(value.toInt())
    }

  override var touchable: Boolean = false
    set(value) { field = value; frame.touchable = value }

  override val pixelRatio: Double
    get() = density().toDouble()

  override val layerHandle: Double = 0.0

  override fun drainTouches(): DoubleArray = DoubleArray(0)

  init {
    nativeState.bind(this)
    frame.canvas = this
    frame.onTouch = { phase, x, y ->
      val id = contextId.toInt()
      if (id >= 0) GPUSurfaces.onTouch(id, phase, x / density(), y / density())
    }
  }

  private fun density() = AndroidHost.context.resources.displayMetrics.density

  private fun attach() {
    val s = current ?: return
    val id = contextId.toInt()
    if (id < 0 || id == attached) return
    attached = id
    GPUSurfaces.onSurfaceCreate(s, id, frame.width / density(), frame.height / density())
  }

  internal fun surfaceAvailable(s: Surface) {
    current = s
    attached = -1
    attach()
  }

  internal fun surfaceResized(width: Int, height: Int) {
    if (attached >= 0) GPUSurfaces.onSurfaceChanged(attached, width / density(), height / density())
  }

  internal fun surfaceGone() {
    if (attached >= 0) GPUSurfaces.onSurfaceLost(attached)
    attached = -1
    current = null
  }

  class CanvasFrame(context: Context) : FrameLayout(context), TextureView.SurfaceTextureListener, SurfaceHolder.Callback {
    lateinit var canvas: HybridNativeGPUCanvas
    var onTouch: ((Int, Float, Float) -> Unit)? = null
    var touchable = false
    private var child: View? = null
    private var textureSurface: Surface? = null

    fun build(kind: Int) {
      if (child != null) return
      val v: View = when (kind) {
        0 -> TextureView(context).also { it.isOpaque = false; it.surfaceTextureListener = this }
        else -> SurfaceView(context).also {
          if (kind == 2) { it.holder.setFormat(PixelFormat.TRANSLUCENT); it.setZOrderMediaOverlay(true) }
          it.holder.addCallback(this)
        }
      }
      child = v
      addView(v, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    override fun onAttachedToWindow() {
      build(1)
      super.onAttachedToWindow()
    }

    override fun onSurfaceTextureAvailable(st: SurfaceTexture, width: Int, height: Int) {
      val s = Surface(st); textureSurface = s
      canvas.surfaceAvailable(s)
    }
    override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, width: Int, height: Int) = canvas.surfaceResized(width, height)
    override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
      canvas.surfaceGone(); textureSurface?.release(); textureSurface = null
      return true
    }
    override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}

    override fun surfaceCreated(holder: SurfaceHolder) = canvas.surfaceAvailable(holder.surface)
    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = canvas.surfaceResized(width, height)
    override fun surfaceDestroyed(holder: SurfaceHolder) = canvas.surfaceGone()

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
      if (!touchable) return false
      val phase = when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> 0
        MotionEvent.ACTION_MOVE -> 1
        MotionEvent.ACTION_UP -> 2
        MotionEvent.ACTION_CANCEL -> 3
        else -> return true
      }
      if (phase == 0) parent?.requestDisallowInterceptTouchEvent(true)
      onTouch?.invoke(phase, event.x, event.y)
      return true
    }
  }

  companion object : HybridNativeGPUCanvasSpec.Companion {
    override fun constructor(): HybridNativeGPUCanvas {
      val frame = CanvasFrame(AndroidHost.context)
      return HybridNativeGPUCanvas(ViewState(frame), frame)
    }
  }
}
