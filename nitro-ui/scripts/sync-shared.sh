#!/bin/sh
# Copies in what this app shares with the React Native app one folder up, so it is not committed twice:
# - each example's assets/ (textures, sounds, fonts and their licences), from ../src/examples
# - react-native-webgpu's and react-native-skia's C++ cores, Dawn and the Graphite Skia binaries, from ../node_modules
#   (install the React Native app first: `npm install` in the repository root)
# - React Native's CallInvoker.h and SchedulerPriority.h, without the include that only builds inside React Native
# Everything it writes is gitignored. Run again after the React Native app's examples or packages change.
set -e
cd "$(dirname "$0")/.."
ROOT=..
NM=$ROOT/node_modules

for pkg in react-native-webgpu react-native-webgpu-dawn react-native-skia react-native-skia-graphite-android \
  react-native-skia-graphite-apple-ios react-native; do
  if [ ! -d "$NM/$pkg" ]; then
    echo "sync-shared: $NM/$pkg is missing; run npm install in the repository root first" >&2
    exit 1
  fi
done

# example assets
for dir in "$ROOT"/src/examples/*/assets; do
  id=$(basename "$(dirname "$dir")")
  [ -d "src/examples/$id" ] || continue
  rm -rf "src/examples/$id/assets"
  cp -R "$dir" "src/examples/$id/assets"
done

react_common() {
  mkdir -p "$1"
  for h in CallInvoker.h SchedulerPriority.h; do
    sed 's|^#include <react/cxxstableapi/UmbrellaGuard.h>$|// (UmbrellaGuard.h dropped: vendored outside React Native)|' \
      "$NM/react-native/ReactCommon/callinvoker/ReactCommon/$h" > "$1/$h"
  done
  cp "$NM/react-native/LICENSE" "$1/LICENSE"
}

# WebGPU module: react-native-webgpu's C++ core and Dawn
T=Modules/WebGPU/third_party
rm -rf "$T"
mkdir -p "$T/rnwgpu" "$T/dawn/android/arm64-v8a" "$T/dawn/apple"
cp -R "$NM/react-native-webgpu/cpp" "$T/rnwgpu/cpp"
cp "$NM/react-native-webgpu/LICENSE" "$T/rnwgpu/LICENSE"
cp -R "$NM/react-native-webgpu-dawn/include" "$T/dawn/include"
cp "$NM/react-native-webgpu-dawn/libs/android/arm64-v8a/libwebgpu_dawn.so" "$T/dawn/android/arm64-v8a/"
cp -R "$NM/react-native-webgpu-dawn/libs/apple/libwebgpu_dawn.xcframework" "$T/dawn/apple/"
cp "$NM/react-native-webgpu-dawn/LICENSE" "$T/dawn/LICENSE"
react_common "$T/react/ReactCommon"

# Skia module: react-native-skia's C++ core and the Graphite Skia binaries
T=Modules/Skia/third_party
rm -rf "$T"
mkdir -p "$T/rnskia" "$T/skia/android" "$T/skia/apple"
cp -R "$NM/react-native-skia/cpp" "$T/rnskia/cpp"
cp "$NM/react-native-skia/LICENSE.md" "$T/rnskia/LICENSE.md"
cp -R "$NM/react-native-skia-graphite-android/libs/arm64-v8a" "$T/skia/android/arm64-v8a"
for f in "$NM"/react-native-skia-graphite-apple-ios/libs/*.xcframework; do cp -R "$f" "$T/skia/apple/"; done
react_common "$T/react/ReactCommon"

# source folders the build expects even though the Skia module has no Swift or Kotlin of its own
mkdir -p Modules/Skia/ios Modules/Skia/android/src/main/java/com/margelo/nitro/app/skia

echo "sync-shared: done"
