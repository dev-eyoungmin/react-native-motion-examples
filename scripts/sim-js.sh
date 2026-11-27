#!/bin/zsh
# A fresh JS bundle (Release, Hermes bytecode) into the existing simulator build, without rebuilding the native app.
# Then reinstall the .app (argent reinstall-app). Needs one full scripts/build-sim.sh first.
set -e
cd "$(dirname "$0")/.."
OUT=ios/build/sim/Build/Products/Release-iphonesimulator
APP=$(ls -d $OUT/*.app | head -1)
LOG=${TMPDIR:-/tmp}/sim-js-$$.log
node node_modules/expo/node_modules/@expo/cli/build/src/index.js export:embed --entry-file index.ts --platform ios --dev false \
  --bundle-output $OUT/main.jsbundle --assets-dest "$APP" > $LOG 2>&1 || { tail -30 $LOG; exit 1; }
node_modules/hermes-compiler/hermesc/osx-bin/hermesc -emit-binary -O -out "$APP/main.jsbundle" $OUT/main.jsbundle > /dev/null 2>&1
echo "bundled: $APP"
