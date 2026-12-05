#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p knowledge-math-glyph-probe/evidence
cd knowledge-reader-figure-probe
status=0
gradle --no-daemon :app:connectedDebugAndroidTest '-Pandroid.testInstrumentationRunnerArguments.class=org.example.readerfigureprobe.NeutralMathGlyphProbeTest#capturePairedGlyphs' || status=$?
adb pull /sdcard/Download/knowledge_math_glyph_probe/neutral-math-glyphs.zip ../knowledge-math-glyph-probe/evidence/neutral-math-glyphs.zip || status=1
adb logcat -d -s AndroidRuntime:E NeutralMathGlyphProbe:I > ../knowledge-math-glyph-probe/evidence/device.log || true
exit "$status"
