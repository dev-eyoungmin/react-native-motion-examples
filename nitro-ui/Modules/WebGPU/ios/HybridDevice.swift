internal import NitroModules
internal import CoreMotion
internal import UIKit

final class HybridDevice: HybridDeviceSpec {
  private let motion = CMMotionManager()

  override init() throws { try super.init() }

  var active: Bool { UIApplication.shared.applicationState != .background }

  func startAccelerometer(everyMs: Double) throws -> Bool {
    guard motion.isAccelerometerAvailable else { return false }
    motion.accelerometerUpdateInterval = everyMs / 1000
    motion.startAccelerometerUpdates()
    return true
  }

  func stopAccelerometer() throws { motion.stopAccelerometerUpdates() }

  var ax: Double { motion.accelerometerData?.acceleration.x ?? 0 }
  var ay: Double { motion.accelerometerData?.acceleration.y ?? 0 }
  var az: Double { motion.accelerometerData?.acceleration.z ?? 0 }

  var screenWidth: Double { Double(UIScreen.main.bounds.width) }
  var screenHeight: Double { Double(UIScreen.main.bounds.height) }
  var pixelRatio: Double { Double(UIScreen.main.scale) }
}
