#!/bin/sh
# Run the Flags 15 generator tests with the JavaScript engine built into macOS.
# Usage: flags-15/tests/run.sh   (from anywhere)
DIR="$(cd "$(dirname "$0")" && pwd)"
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
"$JSC" -e "var window = this;" "$DIR/../data/flags-data.js" "$DIR/../generator.js" "$DIR/generator.test.js"
