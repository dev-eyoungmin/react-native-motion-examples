internal import NitroModules
internal import NitroUIRenderer
internal import QuartzCore
internal import UIKit

/// The surface a WebGPU canvas context presents to on iOS: a view backed by a CAMetalLayer, as react-native-webgpu's
/// MetalView. The WebGPU core attaches to the layer through `layerHandle` (see install.ts). Touches are queued for
/// JavaScript to take each frame (`drainTouches`).
final class MetalCanvasView: UIView, UIGestureRecognizerDelegate {
  override class var layerClass: AnyClass { CAMetalLayer.self }
  var queued: [Double] = []
  /// Holds off gestures of the views around the canvas (iOS 26's swipe back from anywhere on a stack screen) while a
  /// finger is on it: the canvas reads raw touches, and a drag across it is the example's, not the navigator's.
  private lazy var hold: UIPanGestureRecognizer = {
    let g = UIPanGestureRecognizer(target: nil, action: nil)
    g.cancelsTouchesInView = false
    g.delaysTouchesBegan = false
    g.delaysTouchesEnded = false
    g.delegate = self
    return g
  }()

  var holdsGestures = false {
    didSet {
      if holdsGestures { addGestureRecognizer(hold) } else { removeGestureRecognizer(hold) }
    }
  }

  func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    guard let v = other.view else { return false }
    return v !== self && isDescendant(of: v)
  }

  func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    false
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isMultipleTouchEnabled = false
    layer.isOpaque = false
    contentScaleFactor = UIScreen.main.scale
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  private func queue(_ phase: Double, _ touches: Set<UITouch>) {
    guard let t = touches.first else { return }
    let p = t.location(in: self)
    queued.append(contentsOf: [phase, Double(p.x), Double(p.y)])
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { queue(0, touches) }
  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { queue(1, touches) }
  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { queue(2, touches) }
  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { queue(3, touches) }
}

final class HybridNativeGPUCanvas: HybridNativeGPUCanvasSpec {
  typealias AllowedChildrenType = any View

  let canvas = MetalCanvasView(frame: .zero)
  var view: UIView { canvas }
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    try super.init()
  }

  var contextId: Double = -1
  var backing: Double = 1
  var touchable: Bool = false { didSet { canvas.isUserInteractionEnabled = touchable; canvas.holdsGestures = touchable } }
  var pixelRatio: Double { Double(UIScreen.main.scale) }
  var layerHandle: Double { Double(UInt(bitPattern: Unmanaged.passUnretained(canvas.layer).toOpaque())) }

  func drainTouches() throws -> [Double] {
    let out = canvas.queued
    canvas.queued.removeAll(keepingCapacity: true)
    return out
  }
}
