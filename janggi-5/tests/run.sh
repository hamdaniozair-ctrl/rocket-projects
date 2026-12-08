#!/bin/sh
# Run the Janggi 5 rule tests with the JavaScript engine built into macOS.
# Usage: janggi-5/tests/run.sh   (from anywhere)
DIR="$(cd "$(dirname "$0")" && pwd)"
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
"$JSC" "$DIR/../engine.js" "$DIR/engine.test.js" || exit 1
"$JSC" "$DIR/../engine.js" "$DIR/../ai.js" "$DIR/ai.test.js" || exit 1
