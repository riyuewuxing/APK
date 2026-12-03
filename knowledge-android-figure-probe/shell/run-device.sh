#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
adb shell getprop ro.build.version.sdk | tr -d '\r' | tee out/api-level.log
grep -qx 36 out/api-level.log
adb push out/dex/classes.dex /data/local/tmp/knowledge-svg-probe.dex
adb shell chmod 444 /data/local/tmp/knowledge-svg-probe.dex
adb shell 'CLASSPATH=/data/local/tmp/knowledge-svg-probe.dex app_process /system/bin com.physicsmap.app.data.content.ShellFigureProbeKt' | tr -d '\r' | tee out/android.log
grep -qx PASS_ALL_STATIC_FIGURE_PROBE out/android.log
adb shell rm /data/local/tmp/knowledge-svg-probe.dex
