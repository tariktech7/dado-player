#!/usr/bin/env bash
# Installs the release APK, starts it and fails when the process dies or logs a fatal exception.
set -eu
app=com.tarik.dadoplayer.tv
mkdir -p start-evidence
adb install -r "$1"
adb logcat -c
adb shell am start -W -n $app/.GoogleTvActivity
sleep 25
adb exec-out screencap -p > start-evidence/start.png
adb shell input keyevent KEYCODE_DPAD_DOWN KEYCODE_DPAD_CENTER
sleep 8
adb exec-out screencap -p > start-evidence/after-keys.png
adb logcat -d > start-evidence/logcat.txt
! grep -A20 "FATAL EXCEPTION" start-evidence/logcat.txt
adb shell pidof $app
