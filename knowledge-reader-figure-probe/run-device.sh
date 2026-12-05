#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p evidence
status=0
gradle --no-daemon :app:connectedDebugAndroidTest '-Pandroid.testInstrumentationRunnerArguments.class=org.example.readerfigureprobe.ReaderFigureDeviceTest#actualDecoderRejectsBadPayload,org.example.readerfigureprobe.ReaderFigureDeviceTest#actualRendererDisplaysAndSurvivesThemeAndDocumentChange,org.example.readerfigureprobe.ReaderFigureDeviceTest#sharedReferenceRejectsStaleWrongOrUnsafeTargets,org.example.readerfigureprobe.ReaderFigureDeviceTest#sharedReferencePreviewAndOpenCallback,org.example.readerfigureprobe.StrokeWidthProbeTest#pairedStrokeWidthNeutralShapes' || status=$?
# Always retain the Gradle XML and existing Reader evidence; require the new
# Downloads archive rather than relying on app-specific storage after uninstall.
adb pull /sdcard/Download/reader_figure_probe/ evidence/ || status=1
if [[ "$status" == 0 ]]; then
  python3 - <<'PY'
from pathlib import Path
import hashlib, zipfile
root = Path("evidence")
archives = list(root.rglob("neutral-stroke-evidence.zip"))
assert len(archives) == 1, archives
archive = archives[0]
stems = {f"{s}_{w}_{t}_{v}" for s in ("box","thin","curve","hole")
         for w in (216,360) for t in ("light","dark")
         for v in ("zero","none","fill","positive")}
expected = {stem+"."+ext for stem in stems for ext in ("svg","png")}
with zipfile.ZipFile(archive) as z:
    names=z.namelist()
    assert len(names)==128 and set(names)==expected, names
    assert z.testzip() is None
    output=root/"stroke_probe"
    output.mkdir(exist_ok=False)
    for name in sorted(expected):
        (output/name).write_bytes(z.read(name))
print("neutral ZIP", hashlib.sha256(archive.read_bytes()).hexdigest(), "128 CRC-verified entries")
PY
fi
adb logcat -d -s AndroidRuntime:E > evidence/android-errors.log || true
find evidence -name '*.png' -type f -exec sha256sum {} +
exit "$status"
