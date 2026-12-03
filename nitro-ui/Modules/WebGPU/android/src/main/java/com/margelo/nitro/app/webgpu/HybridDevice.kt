package com.margelo.nitro.app.webgpu

import android.app.Activity
import android.app.Application
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Bundle
import com.margelo.nitro.renderer.AndroidHost

class HybridDevice private constructor() : HybridDeviceSpec(), SensorEventListener {
  private val context get() = AndroidHost.context
  private val sensors by lazy { context.getSystemService(Context.SENSOR_SERVICE) as SensorManager }

  override val active: Boolean get() = Lifecycle.started > 0

  // Android reports what holds the phone up, in m/s²; iOS (and the examples) which way gravity pulls, in g.
  override var ax = 0.0; private set
  override var ay = 0.0; private set
  override var az = 0.0; private set

  override fun startAccelerometer(everyMs: Double): Boolean {
    val sensor = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return false
    sensors.unregisterListener(this)
    return sensors.registerListener(this, sensor, (everyMs * 1000).toInt())
  }

  override fun stopAccelerometer() = sensors.unregisterListener(this)

  override fun onSensorChanged(event: SensorEvent) {
    ax = -event.values[0].toDouble() / SensorManager.GRAVITY_EARTH
    ay = -event.values[1].toDouble() / SensorManager.GRAVITY_EARTH
    az = -event.values[2].toDouble() / SensorManager.GRAVITY_EARTH
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

  override val screenWidth: Double
    get() = context.resources.displayMetrics.let { it.widthPixels / it.density }.toDouble()
  override val screenHeight: Double
    get() = context.resources.displayMetrics.let { it.heightPixels / it.density }.toDouble()

  override val pixelRatio: Double
    get() = context.resources.displayMetrics.density.toDouble()

  /** Counts started activities, from when the first Device is made. */
  private object Lifecycle : Application.ActivityLifecycleCallbacks {
    var started = 1
    fun install(context: Context) {
      (context.applicationContext as Application).registerActivityLifecycleCallbacks(this)
    }
    override fun onActivityStarted(a: Activity) { started++ }
    override fun onActivityStopped(a: Activity) { started-- }
    override fun onActivityCreated(a: Activity, b: Bundle?) {}
    override fun onActivityResumed(a: Activity) {}
    override fun onActivityPaused(a: Activity) {}
    override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
    override fun onActivityDestroyed(a: Activity) {}
  }

  companion object : HybridDeviceSpec.Companion {
    private var installed = false
    override fun constructor(): HybridDevice {
      if (!installed) { installed = true; Lifecycle.install(AndroidHost.context) }
      return HybridDevice()
    }
  }
}
