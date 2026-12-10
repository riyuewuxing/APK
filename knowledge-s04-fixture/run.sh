#!/usr/bin/env bash
set -euo pipefail
input="$(realpath "$1")";cd "$input"
evidence="$PWD/evidence"
trap 'adb shell wm size reset || :; adb shell wm density reset || :; adb shell settings put system font_scale 1.0 || :; adb logcat -d -s AndroidRuntime:E KnowledgeS04:I > "$evidence/fixture-logcat.txt" || :' EXIT
adb shell getprop ro.build.version.sdk | tr -d '\r' | tee "$evidence/sdk.txt" | grep -qx 36
adb shell getprop ro.product.cpu.abi | tr -d '\r' | tee "$evidence/abi.txt"
adb shell getprop ro.kernel.qemu | tr -d '\r' | tee "$evidence/emulator.txt" | grep -qx 1
old='org.example.readerfigureprobe.ReaderFigureDeviceTest#actualDecoderRejectsBadPayload,org.example.readerfigureprobe.ReaderFigureDeviceTest#actualRendererDisplaysAndSurvivesThemeAndDocumentChange,org.example.readerfigureprobe.ReaderFigureDeviceTest#sharedReferenceRejectsStaleWrongOrUnsafeTargets,org.example.readerfigureprobe.ReaderFigureDeviceTest#sharedReferencePreviewAndOpenCallback'
rc=0
set +e
gradle --no-daemon --max-workers=2 :app:connectedDebugAndroidTest "-Pandroid.testInstrumentationRunnerArguments.class=$old" 2>&1 | tee "$evidence/exact-renderer-tests.log"
p=$?
set -e
echo "$p" > "$evidence/exact-renderer-tests.exit"; if [[ "$p" != 0 ]]; then rc=1; fi
if [[ -d app/build/outputs/androidTest-results ]]; then cp -a app/build/outputs/androidTest-results "$evidence/exact-renderer-xml"; fi
adb pull /sdcard/Download/reader_figure_probe/ "$evidence/" || rc=1
for item in 'standard 720x1280 320 1.0' 'compact 600x1120 320 1.25' 'tablet 1600x1000 260 1.0'; do
  read -r profile size density font <<< "$item"
  adb shell wm size "$size";adb shell wm density "$density";adb shell settings put system font_scale "$font"
  { adb shell wm size;adb shell wm density;adb shell settings get system font_scale; } > "$evidence/$profile-device.txt"
  set +e
  gradle --no-daemon --max-workers=2 :app:connectedDebugAndroidTest \
    '-Pandroid.testInstrumentationRunnerArguments.class=org.example.readerfigureprobe.FixturePressureDeviceTest' \
    "-Pandroid.testInstrumentationRunnerArguments.profile=$profile" 2>&1 | tee "$evidence/$profile-tests.log"
  p=$?
  set -e
  echo "$p" > "$evidence/$profile-tests.exit"; if [[ "$p" != 0 ]]; then rc=1; fi
  if [[ -d app/build/outputs/androidTest-results ]]; then cp -a app/build/outputs/androidTest-results "$evidence/$profile-xml"; fi
done
adb pull /sdcard/Download/knowledge_s04_fixture/ "$evidence/" || rc=1
find "$evidence" -type f -name '*.png' -print0 | sort -z | xargs -0 -r sha256sum > "$evidence/screenshots.sha256"
if [[ "$rc" == 0 ]]; then
  for profile in standard compact tablet; do
    for photo in 18-catalog expanded-equation pinched-and-panned tall-math-scroll long-tail-note reader-dark; do
      test -s "$evidence/knowledge_s04_fixture/$profile-$photo.png" || rc=1
    done
  done
fi
exit "$rc"
