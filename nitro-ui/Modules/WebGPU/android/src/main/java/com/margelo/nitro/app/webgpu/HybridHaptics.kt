package com.margelo.nitro.app.webgpu

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import com.margelo.nitro.renderer.AndroidHost

class HybridHaptics private constructor() : HybridHapticsSpec() {
  private val vibrator: Vibrator? by lazy {
    val context = AndroidHost.context
    if (Build.VERSION.SDK_INT >= 31) (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
    else @Suppress("DEPRECATION") (context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
  }

  private fun play(effect: Int) {
    val v = vibrator ?: return
    if (!v.hasVibrator()) return
    // a tap the user does not feel is not worth stopping the caller's frame for
    try { v.vibrate(VibrationEffect.createPredefined(effect)) } catch (_: Exception) {}
  }

  override fun impact(style: Double) = play(
    when (style.toInt()) {
      0, 4 -> VibrationEffect.EFFECT_TICK
      2 -> VibrationEffect.EFFECT_HEAVY_CLICK
      else -> VibrationEffect.EFFECT_CLICK
    }
  )

  override fun notify(kind: Double) = play(if (kind.toInt() == 0) VibrationEffect.EFFECT_DOUBLE_CLICK else VibrationEffect.EFFECT_HEAVY_CLICK)

  override fun selection() = play(VibrationEffect.EFFECT_TICK)

  companion object : HybridHapticsSpec.Companion {
    override fun constructor(): HybridHaptics = HybridHaptics()
  }
}
