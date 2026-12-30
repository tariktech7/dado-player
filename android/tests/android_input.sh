#!/usr/bin/env bash
# Only on the disposable phone emulator, deliberately without Leanback.
set -euo pipefail
out=$1
app=com.tarik.dadoplayer
trap 'adb shell am force-stop "$app"; adb shell wm density reset; adb shell wm size reset' EXIT
adb shell wm size 1080x1920
adb shell wm density 160
adb shell settings put system user_rotation 1
sleep 3
shot() {
  sleep 1
  adb shell pidof "$app" | grep -qw "$pid"
  adb exec-out screencap -p > "$out/input-$1.png"
  test -s "$out/input-$1.png"
}
for screen in modern-home home modern-settings modern-movies login; do
  adb shell am force-stop "$app"
  adb shell am start -W -n "$app/.GameActivity" --es screenshotDemo "$screen" | grep 'Status: ok'
  sleep 4
  pid=$(adb shell pidof "$app" | tr -d '\r')
  shot "$screen-initial"
  adb shell input dpad keyevent DPAD_DOWN
  shot "$screen-down"
  adb shell input dpad keyevent DPAD_RIGHT
  shot "$screen-right"
  if cmp -s "$out/input-$screen-initial.png" "$out/input-$screen-down.png" &&
     cmp -s "$out/input-$screen-down.png" "$out/input-$screen-right.png"; then
    echo "No visible response to DPAD on $screen"; exit 1
  fi
  adb shell input dpad keyevent DPAD_CENTER
  shot "$screen-ok"
done
adb shell input keyevent BACK
adb shell input mouse swipe 450 250 750 260 400
adb shell input mouse tap 500 320
shot mouse
adb shell input touchscreen swipe 750 800 750 240 500
adb shell input touchscreen tap 440 380
shot touch
adb shell ls /system/fonts | grep -Ei 'Roboto|NotoSans' > "$out/input-fonts.txt" || true
