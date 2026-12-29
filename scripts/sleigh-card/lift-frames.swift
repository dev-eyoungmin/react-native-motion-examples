// Cut the animal out of each cell of a Muybridge plate with Apple Vision's subject lifting.
// usage: swift scripts/sleigh-card/lift-frames.swift <plate.jpg> <out dir> <rows> <cols> [extend px]
// extend: grow each cell downward by that much (the dark ground strip reads as a bar; hooves stand in it).
// writes <out>/cell-<n>.png (the photo crop) and <out>/mask-<n>.png (8-bit subject mask, same size),
// n counts left→right, top→bottom from 1. Cells are found from the dark bars between them.
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import Vision

let args = CommandLine.arguments
guard args.count >= 5, let rows = Int(args[3]), let cols = Int(args[4]) else {
  print("usage: lift-frames <plate.jpg> <out dir> <rows> <cols>"); exit(2)
}
let inURL = URL(fileURLWithPath: args[1]), outDir = URL(fileURLWithPath: args[2])
let extend = args.count >= 6 ? (Int(args[5]) ?? 0) : 0
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

guard let src = CGImageSourceCreateWithURL(inURL as CFURL, nil),
      let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("cannot read"); exit(1) }
let W = img.width, H = img.height

// grey copy for the separator search
var grey = [UInt8](repeating: 0, count: W * H)
let gctx = CGContext(data: &grey, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W,
                     space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
gctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))

// Bars are the darkest full-length bands: mean brightness of a column (row) over the whole plate.
func bands(_ means: [Double], count: Int) -> [(Int, Int)] {
  // threshold halfway between the darkest band and the median
  let sorted = means.sorted(); let med = sorted[sorted.count / 2], lo = sorted[0]
  let th = lo + (med - lo) * 0.45
  var runs: [(Int, Int)] = []; var s = -1
  for (i, m) in means.enumerated() {
    if m < th { if s < 0 { s = i } } else if s >= 0 { runs.append((s, i - 1)); s = -1 }
  }
  if s >= 0 { runs.append((s, means.count - 1)) }
  // cells are the gaps between bars (plus the edges)
  var edges: [(Int, Int)] = []; var prev = 0
  for r in runs { if r.0 - prev > means.count / (count * 3) { edges.append((prev, r.0 - 1)) }; prev = r.1 + 1 }
  if means.count - prev > means.count / (count * 3) { edges.append((prev, means.count - 1)) }
  return edges
}
var colMeans = [Double](repeating: 0, count: W), rowMeans = [Double](repeating: 0, count: H)
for y in 0..<H { for x in 0..<W { let v = Double(grey[y * W + x]); colMeans[x] += v; rowMeans[y] += v } }
colMeans = colMeans.map { $0 / Double(H) }; rowMeans = rowMeans.map { $0 / Double(W) }
let cx = bands(colMeans, count: cols), cy = bands(rowMeans, count: rows)
print("columns:", cx, "rows:", cy)
guard cx.count == cols, cy.count == rows else { print("grid not found"); exit(1) }

func writePNG(_ cg: CGImage, _ url: URL) {
  let d = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(d, cg, nil); CGImageDestinationFinalize(d)
}

var n = 0
for r in 0..<rows { for c in 0..<cols {
  n += 1
  let inset = 6
  let bottom = min(cy[r].1 + extend, (r + 1 < rows ? cy[r + 1].0 : H) - 40)
  let rect = CGRect(x: cx[c].0 + inset, y: cy[r].0 + inset,
                    width: cx[c].1 - cx[c].0 - 2 * inset, height: bottom - cy[r].0 - 2 * inset)
  guard let cell = img.cropping(to: rect) else { continue }
  writePNG(cell, outDir.appendingPathComponent("cell-\(n).png"))
  let handler = VNImageRequestHandler(cgImage: cell, options: [:])
  let req = VNGenerateForegroundInstanceMaskRequest()
  do { try handler.perform([req]) } catch { print("cell \(n): vision failed \(error)"); continue }
  guard let obs = req.results?.first else { print("cell \(n): no subject"); continue }
  // pick the instance with the largest area in the low-res label map
  let lab = obs.instanceMask
  CVPixelBufferLockBaseAddress(lab, .readOnly)
  let lw = CVPixelBufferGetWidth(lab), lh = CVPixelBufferGetHeight(lab), lbpr = CVPixelBufferGetBytesPerRow(lab)
  let lp = CVPixelBufferGetBaseAddress(lab)!.assumingMemoryBound(to: UInt8.self)
  var area = [Int: Int]()
  for y in 0..<lh { for x in 0..<lw { let v = Int(lp[y * lbpr + x]); if v > 0 { area[v, default: 0] += 1 } } }
  CVPixelBufferUnlockBaseAddress(lab, .readOnly)
  let ids = area.sorted { $0.value > $1.value }
  print("cell \(n): instances", ids.map { "\($0.key):\($0.value)" }.joined(separator: " "))
  guard let best = ids.first?.key else { continue }
  let m = try obs.generateScaledMaskForImage(forInstances: IndexSet([best]), from: handler)
  CVPixelBufferLockBaseAddress(m, .readOnly)
  let mw = CVPixelBufferGetWidth(m), mh = CVPixelBufferGetHeight(m), mbpr = CVPixelBufferGetBytesPerRow(m)
  let mp = CVPixelBufferGetBaseAddress(m)!
  var out = [UInt8](repeating: 0, count: mw * mh)
  for y in 0..<mh {
    let row = (mp + y * mbpr).assumingMemoryBound(to: Float32.self)
    for x in 0..<mw { out[y * mw + x] = UInt8(max(0, min(255, row[x] * 255 + 0.5))) }
  }
  CVPixelBufferUnlockBaseAddress(m, .readOnly)
  let octx = CGContext(data: &out, width: mw, height: mh, bitsPerComponent: 8, bytesPerRow: mw,
                       space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
  writePNG(octx.makeImage()!, outDir.appendingPathComponent("mask-\(n).png"))
} }
print("done", n)
