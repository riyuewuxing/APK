#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
root="${BUILD_ROOT:?}"
[[ "${EVIDENCE_RECIPIENT:-}" =~ ^age1[0-9a-z]{58}$ ]] || exit 1
final="$root/encrypted/evidence.tar.gz.age"
temp="$final.tmp"
[[ ! -e "$final" && ! -e "$temp" ]] || exit 1
trap 'rm -f -- "$temp"' EXIT
python3 -B "$(dirname "$0")/collect_evidence.py" "$root" |
    age -r "$EVIDENCE_RECIPIENT" -o "$temp" 2>/dev/null
[[ -s "$temp" ]] || exit 1
mv -- "$temp" "$final"
echo 'GATE_EVIDENCE_SEALED'
