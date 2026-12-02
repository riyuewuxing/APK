#!/usr/bin/env bash
# Run only inside an explicitly authorized, disposable private-source cloud checkout.
set +x
set -euo pipefail
umask 077

fail() { printf 'CLOUD_STAGE_GATE_FAIL %s\n' "$1" >&2; exit 1; }

# This is an operator acknowledgement, not a security control or a credential.
[[ "${NEUROBOOST_PRIVATE_BUILD_APPROVED:-}" == "1" ]] || fail authorization_missing
[[ "${GITHUB_ACTIONS:-}" == "true" ]] || fail not_github_cloud
[[ $# == 2 ]] || fail usage_expected_sha_private_evidence_parent
expected="$1"
[[ "$expected" =~ ^[0-9a-f]{40}$ ]] || fail full_sha_required
[[ -d "$2" ]] || fail evidence_parent_missing
parent="$(realpath "$2")"
repo="$(git rev-parse --show-toplevel 2>/dev/null)" || fail checkout_missing
cd "$repo"
[[ "$parent/" != "$repo/"* ]] || fail evidence_must_be_outside_checkout
[[ "$(git rev-parse HEAD)" == "$expected" ]] || fail wrong_checkout
[[ -z "$(git status --porcelain --untracked-files=all)" ]] || fail dirty_checkout
[[ ! -e app/build && ! -e .gradle && ! -e local.properties ]] || fail stale_build_output
[[ -n "$(git ls-files -- app/schemas | grep '\.json$' || true)" ]] || fail committed_schema_missing
[[ -f gradlew && -f gradle/wrapper/gradle-wrapper.jar ]] || fail wrapper_missing
grep -Eq '^distributionSha256Sum=[0-9a-f]{64}$' gradle/wrapper/gradle-wrapper.properties || fail wrapper_checksum_missing
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
[[ -n "$sdk" && -d "$sdk/platforms/android-36" ]] || fail sdk_36_missing
command -v timeout >/dev/null && command -v python3 >/dev/null && command -v adb >/dev/null || fail tool_missing
evidence="$(mktemp -d "$parent/stage-evidence.XXXXXXXX")"
# Never emit or upload private logs, source, APKs or dependency cache here.
export GRADLE_USER_HOME="$evidence/gradle-home"
mkdir -p "$GRADLE_USER_HOME"
printf '%s\n' "$expected" > "$evidence/commit.txt"
java -XshowSettings:properties -version > "$evidence/java.txt" 2>&1 || fail java_unavailable
grep -Eq 'java\.specification\.version = 17[[:space:]]*$' "$evidence/java.txt" || fail jdk_17_required

run_phase() {
    local label="$1" limit="$2"
    shift 2
    printf 'CLOUD_STAGE_GATE_START %s\n' "$label"
    local result=0
    timeout --kill-after=30s "$limit" "$@" > "$evidence/$label.log" 2>&1 || result=$?
    printf '%s\n' "$result" > "$evidence/$label.exit"
    [[ "$result" == 0 ]] || fail "$label"
    printf 'CLOUD_STAGE_GATE_OK %s\n' "$label"
}

# This gate never starts, resets, or modifies a real user's device.
# The runner must supply one disposable, fully booted Android emulator.
adb devices > "$evidence/devices.txt" 2>&1 || fail adb_unavailable
mapfile -t devices < <(awk 'NR>1 && NF>=2 {print $1 " " $2}' "$evidence/devices.txt")
[[ "${#devices[@]}" == 1 && "${devices[0]}" =~ ^emulator-[0-9]+\ device$ ]] || fail exactly_one_disposable_emulator_required
serial="${devices[0]%% *}"
export ANDROID_SERIAL="$serial"
[[ "$(adb -s "$serial" shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] || fail emulator_not_booted
adb -s "$serial" shell getprop ro.build.version.sdk > "$evidence/emulator-api.txt"
[[ "$(tr -d '\r\n' < "$evidence/emulator-api.txt")" == 35 ]] || fail emulator_api_35_required

# Validate current source/test exclusion agreement; no silent extra exclusions.
run_phase evidence_selftest 60s python3 -B -m unittest discover -s ci -p test_verify_junit_evidence.py
python3 - "$repo" > "$evidence/exclusions.log" 2>&1 <<'PY' || fail exclusion_mismatch
import pathlib, re, sys
root = pathlib.Path(sys.argv[1])
gradle = (root / "app/build.gradle.kts").read_text()
# Exactly the existing method exclusions. No broad filters.
declared = re.findall(r'excludeTestsMatching\("([^"]+)"\)', gradle)
assert gradle.count("excludeTestsMatching(") == len(declared)
listed = [x.strip().replace("#", ".") for x in
          (root / "ci/unit_test_exclusions.txt").read_text().splitlines()
          if x.strip() and not x.lstrip().startswith("#")]
assert len(declared) == len(set(declared)) == len(listed)
assert set(declared) == set(listed)
PY

# One build invocation compiles product and both test APKs and executes JVM tests.
# Only the existing Android project wrapper is used; no public artifact publication.
run_phase unit_and_build 20m bash ./gradlew --no-daemon --no-build-cache --console=plain \
    :app:assembleDebug :app:testDebugUnitTest :app:assembleDebugAndroidTest

run_phase unit_reports 60s python3 ci/verify_junit_evidence.py \
    --source-root app/src/test/java --report-root app/build/test-results/testDebugUnitTest \
    --exclude-file ci/unit_test_exclusions.txt

[[ -z "$(git status --porcelain --untracked-files=all -- app/schemas)" ]] || fail room_schema_diff
[[ "$(git rev-parse HEAD)" == "$expected" ]] || fail checkout_changed
mapfile -t apks < <(find app/build/outputs/apk/debug -maxdepth 1 -type f -name '*.apk')
[[ "${#apks[@]}" == 1 && -s "${apks[0]}" ]] || fail debug_apk_missing_or_ambiguous
sha256sum "${apks[0]}" > "$evidence/debug-apk.sha256"
mapfile -t test_apks < <(find app/build/outputs/apk/androidTest/debug -maxdepth 1 -type f -name '*.apk')
[[ "${#test_apks[@]}" == 1 && -s "${test_apks[0]}" ]] || fail test_apk_missing_or_ambiguous
sha256sum "${test_apks[0]}" > "$evidence/test-apk.sha256"


run_phase instrumentation 25m bash ./gradlew --no-daemon --no-build-cache --console=plain :app:connectedDebugAndroidTest
run_phase instrumentation_reports 60s python3 ci/verify_junit_evidence.py \
    --source-root app/src/androidTest/java --report-root app/build/outputs/androidTest-results/connected

[[ -z "$(git status --porcelain --untracked-files=all -- app/schemas)" ]] || fail room_schema_diff
[[ "$(git rev-parse HEAD)" == "$expected" ]] || fail checkout_changed
sha256sum -c "$evidence/debug-apk.sha256" > "$evidence/debug-apk-recheck.log" 2>&1 || fail apk_changed
sha256sum -c "$evidence/test-apk.sha256" > "$evidence/test-apk-recheck.log" 2>&1 || fail test_apk_changed
printf 'FULL_APP_BUILD_AND_TEST_PASS\n' > "$evidence/result.txt"
# Only these already-sanitized, aggregate counts may enter an approved public status.
grep -Ex 'JUNIT_EVIDENCE_PASS cases=[1-9][0-9]*' "$evidence/unit_reports.log" "$evidence/instrumentation_reports.log" | sed 's/^[^:]*://'
printf 'FULL_APP_BUILD_AND_TEST_PASS\n'
