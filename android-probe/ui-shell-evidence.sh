#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
chmod +x gradlew
./gradlew --no-daemon --console=plain :app:testDebugUnitTest --tests com.neuroboost.ui.components.LevelSelectorContrastTest :app:assembleDebug :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=fixture.androidprobe.ProductUiShellTest
mkdir -p ui-shell-evidence
python3 - <<'PY'
import pathlib,xml.etree.ElementTree as ET
files=list(pathlib.Path('app/build/outputs/androidTest-results/connected').rglob('TEST-*.xml'))
cases=[t for p in files for t in ET.parse(p).getroot().iter('testcase') if t.get('classname','').endswith('ProductUiShellTest')]
expected={'realLevelSelectorChangesDisplayedValue','realTutorialCallsHostAndCloses','actualThemeAndChartComposeInBothModes'}
assert len(cases)==len(expected) and {t.get('name') for t in cases}==expected, 'Missing or duplicate test'
assert not any(t.find(k) is not None for t in cases for k in ('failure','error','skipped')), 'UI test failed or skipped'
print('PRODUCT_UI_SHELL_TESTS_PASS 3/3')
unitfiles=list(pathlib.Path('app/build/test-results/testDebugUnitTest').rglob('TEST-*.xml'))
unit=[t for p in unitfiles for t in ET.parse(p).getroot().iter('testcase') if t.get('classname')=='com.neuroboost.ui.components.LevelSelectorContrastTest']
assert len(unit)==1 and unit[0].get('name')=='opaqueAccentBadgeUsesHigherContrastText'
assert not any(unit[0].find(k) is not None for k in ('failure','error','skipped'))
print('LEVEL_BADGE_CONTRAST_PASS 1/1')
PY
apk=app/build/outputs/apk/debug/app-debug.apk
sha256sum "$apk" > ui-shell-evidence/debug-apk.sha256
adb install -r "$apk"
for mode in light dark; do
  adb shell am force-stop fixture.androidprobe
  adb shell am start -W -n fixture.androidprobe/.ProbeActivity --es visual_mode "$mode"
  ready=0
  for attempt in $(seq 1 8); do
    adb shell uiautomator dump /sdcard/ui-shell.xml >/dev/null
    if adb shell cat /sdcard/ui-shell.xml | grep -q "UI shell verification"; then ready=1; break; fi
    sleep 1
  done
  test "$ready" -eq 1
  adb exec-out screencap -p > "ui-shell-evidence/$mode.png"
done
python3 - <<'PY'
import pathlib, struct, hashlib
for p in pathlib.Path('ui-shell-evidence').glob('*.png'):
    data=p.read_bytes()
    assert data[:8]==b'\x89PNG\r\n\x1a\n'
    w,h=struct.unpack('>II',data[16:24])
    assert w>0 and h>0 and len(data)>10000
    print(p.name,w,h,hashlib.sha256(data).hexdigest())
PY
printf 'REAL_ALLOWLISTED_UI_SHELL_PASS\nNOT_FULL_APP\n' > ui-shell-evidence/result.txt
