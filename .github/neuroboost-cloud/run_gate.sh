#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
root="${BUILD_ROOT:?}"
sha="$(cat "$root/diagnostic/requested-sha.txt")"
[[ "$(cat "$root/diagnostic/actual-sha.txt")" == "$sha" ]] || exit 1
cd "$root/source"
[[ "$(git rev-parse HEAD)" == "$sha" ]] || exit 1
[[ -z "$(git status --porcelain --untracked-files=all)" ]] || exit 1
echo 'GATE_PRIVATE_EXECUTION_STARTED'
rc=0
# Do not inherit repository credentials, runner command files, or Actions artifact/cache tokens.
timeout --kill-after=30s 55m env -i \
    "PATH=$PATH" "HOME=$root/home" "JAVA_HOME=$JAVA_HOME" \
    "ANDROID_HOME=$ANDROID_HOME" "ANDROID_SDK_ROOT=${ANDROID_SDK_ROOT:-$ANDROID_HOME}" \
    LANG=C.UTF-8 GITHUB_ACTIONS=true NEUROBOOST_PRIVATE_BUILD_APPROVED=1 \
    bash ci/run_authorized_cloud_gate.sh "$sha" "$root/stages" \
    > "$root/diagnostic/gate.log" 2>&1 || rc=$?
printf '%s\n' "$rc" > "$root/diagnostic/gate.exit"
[[ "$rc" == 0 ]] || { echo 'GATE_PRIVATE_EXECUTION_FAILED'; exit 1; }
shopt -s nullglob
dirs=("$root"/stages/stage-evidence.*)
[[ "${#dirs[@]}" == 1 && -f "${dirs[0]}/result.txt" ]] || exit 1
[[ "$(cat "${dirs[0]}/result.txt")" == FULL_APP_BUILD_AND_TEST_PASS ]] || exit 1
echo 'GATE_PRIVATE_EXECUTION_SUCCEEDED'
