// swift-tools-version: 6.4

import Foundation
import PackageDescription

let name = "Skia"
let generated = "nitrogen/generated"
let nitroDependencies: [Target.Dependency] = [
  .product(name: "NitroModules", package: "nitro-core")
]
let cxxSettings: [CXXSetting] = [
  .define("DEBUG", .when(configuration: .debug)),
  .define("NDEBUG", .when(configuration: .release)),
  .disableWarning("nullability-extension"),
]
let swiftSources = ["ios", "\(generated)/apple/swift"]
let bridgeSources = ["c++", "Skia-Swift-Cxx-Bridge.cpp", "SkiaAutolinking.cpp"]
// Handwritten C++ in cpp/ is shared with Android and compiles with the generated shared C++.
let userCxxSources = ["cpp"].filter(exists)
// react-native-skia's C++ core (MIT), compiled with this module's C++; Skia is prebuilt frameworks (Graphite on Dawn,
// whose framework the WebGPU module brings).
let skiaCxxSources = [
  "third_party/rnskia/cpp/jsi", "third_party/rnskia/cpp/rnskia", "third_party/rnskia/cpp/api/third_party",
  "third_party/rnskia/cpp/skia/modules/jsonreader/SkJSONReader.cpp",
]
let skiaHeaderSearchPaths: [CXXSetting] = [
  "third_party/rnskia/cpp", "third_party/rnskia/cpp/skia", "third_party/rnskia/cpp/dawn/include", "third_party/rnskia/cpp/api",
  "third_party/rnskia/cpp/jsi", "third_party/rnskia/cpp/rnskia", "third_party/rnskia/cpp/rnskia/values",
  "third_party/rnskia/cpp/utils", "third_party/react",
].map { .headerSearchPath($0) }
let skiaFrameworks = ["libskia", "libsvg", "libskshaper", "libskparagraph", "libskunicode_core", "libskunicode_libgrapheme", "libskottie", "libsksg"]
let cxxSources = ["\(generated)/shared/c++"] + userCxxSources + skiaCxxSources
func userHeaderSearchPaths(relativeTo targetPath: String) -> [CXXSetting] {
  let packageDirectory = URL(fileURLWithPath: Context.packageDirectory)
  let targetComponents = packageDirectory.appendingPathComponent(targetPath).standardizedFileURL.pathComponents
  return userCxxSources.map { source in
    let sourceURL = packageDirectory.appendingPathComponent(source)
    var isDirectory: ObjCBool = false
    FileManager.default.fileExists(atPath: sourceURL.path, isDirectory: &isDirectory)
    let directory = isDirectory.boolValue ? sourceURL : sourceURL.deletingLastPathComponent()
    let headerComponents = directory.standardizedFileURL.pathComponents
    let commonCount = zip(targetComponents, headerComponents).prefix { $0.0 == $0.1 }.count
    let relativeComponents =
      Array(repeating: "..", count: targetComponents.count - commonCount)
      + headerComponents.dropFirst(commonCount)
    return .headerSearchPath(relativeComponents.isEmpty ? "." : relativeComponents.joined(separator: "/"))
  }
}

// Bare-host integration. Nitrogen generates the bindings; this manifest owns the targets.
let package = Package(
  name: name,
  platforms: [.iOS(.v16), .macOS(.v13)],
  products: [
    .library(name: name, targets: ["\(name)Cxx", name, "\(name)SwiftBridge"])
  ],
  dependencies: [
    .package(path: "../nitro-core")
  ],
  targets: [
    .target(
      name: "\(name)Cxx",
      dependencies: nitroDependencies + skiaFrameworks.map { .target(name: $0) },
      path: ".",
      exclude: excludes(in: ".", keeping: cxxSources),
      sources: cxxSources,
      publicHeadersPath: "\(generated)/shared/c++/include",
      cxxSettings: cxxSettings + userHeaderSearchPaths(relativeTo: ".") + skiaHeaderSearchPaths
        + ["SK_GRAPHITE", "SK_RELEASE", "SK_IMAGE_READ_PIXELS_DISABLE_LEGACY_API", "SK_DISABLE_LEGACY_SHAPER_FACTORY"].map { .define($0) },
      linkerSettings: ["Metal", "MetalKit", "QuartzCore", "CoreText", "CoreGraphics", "AVFoundation", "CoreMedia"].map { .linkedFramework($0) }
    ),
    .target(
      name: "\(name)AppleCxx",
      dependencies: [.target(name: "\(name)Cxx")] + nitroDependencies,
      path: "\(generated)/apple/\(name)AppleCxx",
      cxxSettings: cxxSettings
    ),
    .target(
      name: name,
      dependencies: [.target(name: "\(name)AppleCxx")] + nitroDependencies,
      path: ".",
      exclude: excludes(in: ".", keeping: swiftSources),
      sources: swiftSources,
      cxxSettings: cxxSettings,
      swiftSettings: [
        // UIKit implementations run synchronously on the host's main thread.
        .swiftLanguageMode(.v5),
        .unsafeFlags(["-strict-concurrency=minimal"]),
        .enableUpcomingFeature("InternalImportsByDefault"),
        .enableUpcomingFeature("MemberImportVisibility"),
        .interoperabilityMode(.Cxx),
        .unsafeFlags(["-Xfrontend", "-clang-header-expose-decls=has-expose-attr-or-stdlib"]),
        .unsafeFlags([
          "-Xfrontend", "-clang-header-expose-module",
          "-Xfrontend", "NitroModules=NitroModules-Swift.h",
        ]),
      ]
    ),
    .target(
      name: "\(name)SwiftBridge",
      dependencies: [.target(name: name), .target(name: "\(name)AppleCxx")] + nitroDependencies,
      path: "\(generated)/apple",
      exclude: excludes(in: "\(generated)/apple", keeping: bridgeSources) + ["c++/include"],
      sources: bridgeSources,
      publicHeadersPath: "c++/include",
      cxxSettings: cxxSettings + userHeaderSearchPaths(relativeTo: "\(generated)/apple") + [
        .unsafeFlags(["-I${GENERATED_MODULEMAP_DIR}", "-fno-modules"])
      ]
    ),
  ] + skiaFrameworks.map { .binaryTarget(name: $0, path: "third_party/skia/apple/\($0).xcframework") },
  cxxLanguageStandard: .cxx20
)

func exists(_ path: String) -> Bool {
  FileManager.default.fileExists(
    atPath: URL(fileURLWithPath: Context.packageDirectory).appendingPathComponent(path).path
  )
}

func excludes(in path: String, keeping sources: [String]) -> [String] {
  var parents: Set<String> = [""]
  for source in sources {
    var components = source.split(separator: "/").dropLast()
    while !components.isEmpty {
      parents.insert(components.joined(separator: "/"))
      components = components.dropLast()
    }
  }
  let root = URL(fileURLWithPath: Context.packageDirectory).appendingPathComponent(path)
  return parents.sorted().flatMap { parent in
    let entries =
      (try? FileManager.default.contentsOfDirectory(
        atPath: root.appendingPathComponent(parent).path)) ?? []
    return entries.sorted().compactMap { entry in
      let entryPath = parent.isEmpty ? entry : "\(parent)/\(entry)"
      return entry.hasPrefix(".") || sources.contains(entryPath) || parents.contains(entryPath)
        ? nil : entryPath
    }
  }
}

