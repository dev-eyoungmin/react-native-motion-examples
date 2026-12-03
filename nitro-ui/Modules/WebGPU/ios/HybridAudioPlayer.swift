internal import AVFoundation
internal import NitroModules

// AVAudioEngine with a varispeed unit: the rate changes speed and pitch together, like a record.
final class HybridAudioPlayer: HybridAudioPlayerSpec {
  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private let speed = AVAudioUnitVarispeed()
  private var file: AVAudioFile?
  private var startFrame: AVAudioFramePosition = 0
  private var isPlaying = false

  override init() throws {
    try super.init()
    try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
    engine.attach(node)
    engine.attach(speed)
  }

  func load(base64: String, name: String) throws -> Bool {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("sound-\(name)")
    if !FileManager.default.fileExists(atPath: url.path) {
      guard let data = Data(base64Encoded: base64) else { return false }
      try data.write(to: url)
    }
    let f = try AVAudioFile(forReading: url)
    file = f
    engine.connect(node, to: speed, format: f.processingFormat)
    engine.connect(speed, to: engine.mainMixerNode, format: f.processingFormat)
    try engine.start()
    return true
  }

  private func schedule() {
    guard let f = file else { return }
    node.stop()
    let frames = AVAudioFrameCount(max(0, f.length - startFrame))
    guard frames > 0 else { return }
    node.scheduleSegment(f, startingFrame: startFrame, frameCount: frames, at: nil) { [weak self] in
      DispatchQueue.main.async {
        guard let self, self.isPlaying else { return }
        if self.loop { self.startFrame = 0; self.schedule(); self.node.play() } else { self.isPlaying = false }
      }
    }
  }

  func play() throws {
    if isPlaying { return }
    if !engine.isRunning { try engine.start() }
    isPlaying = true
    schedule()
    node.play()
  }

  func pause() throws {
    guard isPlaying, let f = file else { return }
    if let t = node.lastRenderTime, let p = node.playerTime(forNodeTime: t) {
      startFrame = min(f.length, startFrame + p.sampleTime)
    }
    isPlaying = false
    node.stop()
  }

  func seekTo(seconds: Double) throws {
    guard let f = file else { return }
    startFrame = AVAudioFramePosition(seconds * f.processingFormat.sampleRate)
    if isPlaying { schedule(); node.play() }
  }

  func setPlaybackRate(rate: Double) throws { speed.rate = Float(rate) }

  func release() throws {
    isPlaying = false
    node.stop()
    engine.stop()
  }

  var volume: Double {
    get { Double(node.volume) }
    set { node.volume = Float(newValue) }
  }

  var loop = false

  var playing: Bool { isPlaying }
}
