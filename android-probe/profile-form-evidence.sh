#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
# Both functional cases already passed the strict XML gate in run 46853273681.
# Collect only the missing compact-form visual evidence; keep the packages installed
# until after copying the actual screenshot bytes out of the target app.
./gradlew --no-daemon --console=plain :app:assembleDebug :app:assembleDebugAndroidTest
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w -r \
  -e class 'fixture.androidprobe.ProfileFormContractTest#compactDoubleFontFormCanScrollToEveryRequiredAction' \
  fixture.androidprobe.test/androidx.test.runner.AndroidJUnitRunner | tr -d '\r' | tee /tmp/profile-form-instrument.txt
grep -Fx 'OK (1 test)' /tmp/profile-form-instrument.txt
grep -Fx 'INSTRUMENTATION_CODE: -1' /tmp/profile-form-instrument.txt
if grep -Eq 'FAILURES!!!|INSTRUMENTATION_FAILED|INSTRUMENTATION_STATUS_CODE: -[12]$' /tmp/profile-form-instrument.txt; then
  echo "Instrumentation failure detected" >&2
  exit 1
fi
adb shell pm path fixture.androidprobe
adb shell run-as fixture.androidprobe ls -l files
mkdir -p profile-form-evidence
for name in profile-compact-top.png profile-compact-bottom.png; do
  adb exec-out run-as fixture.androidprobe cat "files/$name" > "profile-form-evidence/$name"
done
python3 - <<'PY'
from pathlib import Path
import hashlib, struct
for name in ('profile-compact-top.png', 'profile-compact-bottom.png'):
    p = Path('profile-form-evidence') / name
    b = p.read_bytes()
    print(p.name, 'bytes=', len(b), 'header=', b[:8].hex(), flush=True)
    assert b[:8] == b'\x89PNG\r\n\x1a\n' and len(b) > 2000, f'invalid PNG: {p.name}'
    w,h = struct.unpack('>II', b[16:24])
    assert w > 100 and h > 100
    print(p.name, w, h, hashlib.sha256(b).hexdigest())
print('REAL_PROFILE_FORM_SCREENSHOTS_COLLECTED_NOT_FULL_APP')
PY
printf '%s\n' 'REAL_PROFILE_FORM_SCREENSHOTS_COLLECTED_NOT_FULL_APP' > profile-form-evidence/scope.txt
