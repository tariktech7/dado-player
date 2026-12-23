#!/usr/bin/env bash
# Installs the release APK, starts it and fails when the process dies or logs a fatal exception.
# Google Play services may update itself on a fresh emulator and take dependent apps down with it.
# Only that case is retried.
set -eu
app=com.tarik.dadoplayer.tv
log=start-evidence/logcat.txt
mkdir -p start-evidence
adb install -r "$1"
for attempt in 1 2 3; do
  adb logcat -c
  adb shell am start -W -n $app/.GoogleTvActivity
  sleep 25
  adb exec-out screencap -p > start-evidence/start.png
  adb shell input keyevent KEYCODE_DPAD_DOWN KEYCODE_DPAD_CENTER
  sleep 8
  adb exec-out screencap -p > start-evidence/after-keys.png
  adb logcat -d > $log
  ! grep -A20 "FATAL EXCEPTION" $log
  if adb shell pidof $app; then exit 0; fi
  grep "Killing .*$app.*in dying proc com.google.android.gms" $log
done
exit 1
