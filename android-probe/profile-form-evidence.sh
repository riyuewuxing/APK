#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
./gradlew --no-daemon --console=plain :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=fixture.androidprobe.ProfileFormContractTest
python3 - <<'PY'
from pathlib import Path
import xml.etree.ElementTree as ET
cases = [c for p in Path('app/build/outputs/androidTest-results/connected').rglob('*.xml') for c in ET.parse(p).getroot().iter('testcase')]
assert len(cases) == 2, len(cases)
assert {c.get('name') for c in cases} == {'compactDoubleFontFormCanScrollToEveryRequiredAction', 'selectedOptionSurvivesStateRestoration'}
assert all(c.get('classname') == 'fixture.androidprobe.ProfileFormContractTest' and all(c.find(k) is None for k in ('failure','error','skipped')) for c in cases)
print('PROFILE_FORM_TESTS_PASS 2/2')
PY
mkdir -p profile-form-evidence
for name in profile-compact-top.png profile-compact-bottom.png; do
  adb exec-out run-as fixture.androidprobe cat "files/$name" > "profile-form-evidence/$name"
done
python3 - <<'PY'
from pathlib import Path
import hashlib, struct
for p in sorted(Path('profile-form-evidence').glob('*.png')):
    b = p.read_bytes()
    assert b[:8] == b'\x89PNG\r\n\x1a\n' and len(b) > 2000
    w,h = struct.unpack('>II', b[16:24])
    assert w > 100 and h > 100
    print(p.name, w, h, hashlib.sha256(b).hexdigest())
print('REAL_PROFILE_FORM_PASS_NOT_FULL_APP')
PY
printf '%s\n' 'REAL_PROFILE_FORM_PASS_NOT_FULL_APP' > profile-form-evidence/scope.txt
