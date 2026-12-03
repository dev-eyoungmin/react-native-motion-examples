package com.margelo.nitro.app.webgpu

import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.util.Base64
import com.margelo.nitro.renderer.AndroidHost
import java.io.File

class HybridAudioPlayer private constructor() : HybridAudioPlayerSpec() {
  private var player: MediaPlayer? = null
  private var rate = 1.0

  override fun load(base64: String, name: String): Boolean {
    release()
    val file = File(AndroidHost.context.cacheDir, "sound-$name")
    if (!file.exists()) {
      file.writeBytes(Base64.decode(base64, Base64.DEFAULT))
    }
    val p = MediaPlayer()
    p.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
    p.setDataSource(file.absolutePath)
    p.prepare()
    p.isLooping = loop
    p.setVolume(volume.toFloat(), volume.toFloat())
    player = p
    return true
  }

  // Speed and pitch together; set only while playing, as setting a speed on a paused MediaPlayer starts it.
  private fun applyRate(p: MediaPlayer) {
    p.playbackParams = PlaybackParams().setSpeed(rate.toFloat()).setPitch(rate.toFloat())
  }

  override fun play() {
    val p = player ?: return
    p.start()
    if (rate != 1.0) applyRate(p)
  }

  override fun pause() { player?.takeIf { it.isPlaying }?.pause() }

  override fun seekTo(seconds: Double) { player?.seekTo((seconds * 1000).toInt()) }

  override fun setPlaybackRate(rate: Double) {
    this.rate = rate
    player?.takeIf { it.isPlaying }?.let { applyRate(it) }
  }

  override fun release() { player?.release(); player = null }

  override var volume: Double = 1.0
    set(value) { field = value; player?.setVolume(value.toFloat(), value.toFloat()) }

  override var loop: Boolean = false
    set(value) { field = value; player?.isLooping = value }

  override val playing: Boolean get() = player?.isPlaying == true

  companion object : HybridAudioPlayerSpec.Companion {
    override fun constructor(): HybridAudioPlayer = HybridAudioPlayer()
  }
}
