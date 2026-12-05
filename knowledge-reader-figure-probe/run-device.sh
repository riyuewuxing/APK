#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p evidence
status=0
gradle --no-daemon :app:connectedDebugAndroidTest '-Pandroid.testInstrumentationRunnerArguments.class=org.example.readerfigureprobe.ReaderFigureDeviceTest#actualDecoderRejectsBadPayload,org.example.readerfigureprobe.ReaderFigureDeviceTest#actualRendererDisplaysAndSurvivesThemeAndDocumentChange,org.example.readerfigureprobe.ReaderFigureDeviceTest#sharedReferenceRejectsStaleWrongOrUnsafeTargets,org.example.readerfigureprobe.ReaderFigureDeviceTest#sharedReferencePreviewAndOpenCallback,org.example.readerfigureprobe.StrokeWidthProbeTest#pairedStrokeWidthNeutralShapes' || status=$?
adb pull /sdcard/Download/reader_figure_probe/ evidence/ || true
adb pull /sdcard/Android/data/org.example.readerfigureprobe/files/ evidence/ || true
adb logcat -d -s AndroidRuntime:E > evidence/android-errors.log || true
find evidence -name '*.png' -type f -exec sha256sum {} +
exit "$status"
