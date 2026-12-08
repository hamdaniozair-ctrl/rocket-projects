#!/bin/sh
# Build the solver and check it follows exactly the same rules as engine.js.
# Usage: janggi-5/solver/build.sh
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
cc -O3 -march=native -Wall -Wextra -o "$DIR/solver" "$DIR/solver.c"
"$JSC" "$DIR/../engine.js" "$DIR/crosscheck.js" -- 3000 7 | "$DIR/solver" check
