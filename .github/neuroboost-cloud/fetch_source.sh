#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
root="${BUILD_ROOT:?}"
[[ -d "$root/diagnostic" && ! -e "$root/source" ]] || exit 1
[[ -n "${SOURCE_READ_TOKEN:-}" ]] || { echo 'GATE_REFUSED token_missing'; exit 1; }
sha="$(cat "$root/diagnostic/requested-sha.txt")"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || exit 1
askpass="$root/askpass"
trap 'rm -f -- "$askpass"' EXIT
cat > "$askpass" <<'ASKPASS'
#!/bin/sh
case "$1" in
  *Username*) printf '%s\n' x-access-token ;;
  *Password*) printf '%s\n' "$SOURCE_READ_TOKEN" ;;
  *) exit 1 ;;
esac
ASKPASS
chmod 700 "$askpass"
export GIT_ASKPASS="$askpass" GIT_TERMINAL_PROMPT=0 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null LC_ALL=C
export GIT_LFS_SKIP_SMUDGE=1
# Only this step receives the read-only token. No credentials in git URL, config, CLI or build environment.
{
    git init -q "$root/source"
    git -C "$root/source" remote add origin https://github.com/riyuewuxing/neroboost.git
    git -C "$root/source" -c credential.helper= -c core.hooksPath=/dev/null \
      fetch --no-tags --depth=1 origin "$sha"
    unset SOURCE_READ_TOKEN
    rm -f -- "$askpass"
    unset GIT_ASKPASS
    git -C "$root/source" -c core.hooksPath=/dev/null checkout --detach "$sha"
    [[ "$(git -C "$root/source" rev-parse HEAD)" == "$sha" ]]
    [[ -z "$(git -C "$root/source" status --porcelain --untracked-files=all)" ]]
    if git -C "$root/source" config --local --get-regexp '^(credential\.|http\..*extraheader)' >/dev/null; then exit 1; fi
    printf '%s\n' "$sha" > "$root/diagnostic/actual-sha.txt"
} > "$root/diagnostic/checkout.log" 2>&1
echo 'GATE_SOURCE_VERIFIED'
