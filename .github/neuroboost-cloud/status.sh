#!/usr/bin/env bash
set +x
set -euo pipefail
root="${BUILD_ROOT:?}"
[[ "${EXECUTION_OUTCOME:-}" == success && "${SEAL_OUTCOME:-}" == success && "${UPLOAD_OUTCOME:-}" == success ]] || {
    echo 'NEUROBOOST_GATE_NOT_PASS'
    exit 1
}
shopt -s nullglob
dirs=("$root"/stages/stage-evidence.*)
[[ "${#dirs[@]}" == 1 && -s "$root/encrypted/evidence.tar.gz.age" ]] || exit 1
[[ "$(cat "${dirs[0]}/result.txt")" == FULL_APP_BUILD_AND_TEST_PASS ]] || exit 1
[[ "$(cat "$root/diagnostic/gate.exit")" == 0 ]] || exit 1
unit="$(cat "${dirs[0]}/unit_reports.log")"
android="$(cat "${dirs[0]}/instrumentation_reports.log")"
[[ "$unit" =~ ^JUNIT_EVIDENCE_PASS\ cases=[1-9][0-9]*$ && "$android" =~ ^JUNIT_EVIDENCE_PASS\ cases=[1-9][0-9]*$ ]] || exit 1
printf 'JVM %s\nANDROID %s\n' "$unit" "$android"
echo 'NEUROBOOST_FULL_APP_GATE_PASS'
