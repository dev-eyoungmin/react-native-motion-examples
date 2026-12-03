internal import NitroModules
internal import UIKit

final class HybridHaptics: HybridHapticsSpec {
  override init() throws { try super.init() }

  func impact(style: Double) throws {
    let s: UIImpactFeedbackGenerator.FeedbackStyle =
      switch Int(style) {
      case 0: .light
      case 2: .heavy
      case 3: .rigid
      case 4: .soft
      default: .medium
      }
    UIImpactFeedbackGenerator(style: s).impactOccurred()
  }

  func notify(kind: Double) throws {
    let k: UINotificationFeedbackGenerator.FeedbackType =
      switch Int(kind) {
      case 1: .warning
      case 2: .error
      default: .success
      }
    UINotificationFeedbackGenerator().notificationOccurred(k)
  }

  func selection() throws {
    UISelectionFeedbackGenerator().selectionChanged()
  }
}
