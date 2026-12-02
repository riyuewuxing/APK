#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
[[ "${RUNNER_DEBUG:-0}" != 1 ]] || { echo 'GATE_REFUSED debug_enabled'; exit 1; }
[[ "${SOURCE_SHA:-}" =~ ^[0-9a-f]{40}$ ]] || { echo 'GATE_REFUSED source_sha'; exit 1; }
[[ "${APPROVED_WORKFLOW_SHA:-}" =~ ^[0-9a-f]{40}$ && "$APPROVED_WORKFLOW_SHA" == "${GITHUB_SHA:-}" ]] || { echo 'GATE_REFUSED workflow_sha'; exit 1; }
[[ "${EVIDENCE_RECIPIENT:-}" =~ ^age1[0-9a-z]{58}$ ]] || { echo 'GATE_REFUSED recipient'; exit 1; }
age -r "$EVIDENCE_RECIPIENT" </dev/null >/dev/null 2>/dev/null || { echo 'GATE_REFUSED recipient_invalid'; exit 1; }
[[ -d "${ANDROID_HOME:?}/platforms/android-36" ]] || { echo 'GATE_REFUSED sdk36_missing'; exit 1; }
root="$(mktemp -d "$RUNNER_TEMP/neuroboost-cloud.XXXXXXXX")"
mkdir -m 700 "$root/diagnostic" "$root/stages" "$root/home" "$root/encrypted"
printf '%s\n' "$SOURCE_SHA" > "$root/diagnostic/requested-sha.txt"
printf 'run_id=%s\nrun_attempt=%s\npublic_workflow_sha=%s\n' "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$GITHUB_SHA" > "$root/diagnostic/run.txt"
printf 'root=%s\nencrypted=%s\n' "$root" "$root/encrypted/evidence.tar.gz.age" >> "$GITHUB_OUTPUT"
echo 'GATE_PREPARED'
