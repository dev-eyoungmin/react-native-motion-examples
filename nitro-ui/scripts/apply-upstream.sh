#!/bin/sh
# nitro-ui 0.3.0 predates app bundler plugins (margelo/nitro-ui#927, merged after the release). Until a release has
# them, apply that change to the installed bundler and CLI. Safe to run again.
set -e
cd "$(dirname "$0")/.."
S="$PWD/scripts"
B=$(find node_modules/.bun -maxdepth 3 -type d -name nitro-ui-bundler -path '*nitro-ui-bundler@0.3.0*' | head -1)
C=$(find node_modules/.bun -maxdepth 3 -type d -name nitro-ui-cli -path '*nitro-ui-cli@0.3.0*' | head -1)
apply() { (cd "$1" && if git apply -R --check -p3 "$2" 2>/dev/null; then echo "already: $1"; else git apply -p3 "$2" && echo "applied: $1"; fi); }
apply "$B" "$S/upstream-927-bundler.diff"
apply "$C" "$S/upstream-927-cli.diff"
