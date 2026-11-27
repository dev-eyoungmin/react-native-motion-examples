#!/bin/zsh
# A Release build for the iOS simulator (runs without Metro): ios/build/sim/Build/Products/Release-iphonesimulator/<App>.app
set -e
cd "$(dirname "$0")/.."
[ -d node_modules ] || npm install
[ -d ios ] || npx expo prebuild -p ios
cd ios
WS=$(ls -d *.xcworkspace | head -1); SCHEME=${WS%.xcworkspace}
mkdir -p build
xcodebuild -workspace "$WS" -scheme "$SCHEME" -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build/sim CODE_SIGNING_ALLOWED=NO build > build/sim-build.log 2>&1 \
  || { grep -E 'error:|\*\* BUILD' build/sim-build.log | head -40; exit 1; }
grep -E '\*\* BUILD' build/sim-build.log
ls -d build/sim/Build/Products/Release-iphonesimulator/*.app
