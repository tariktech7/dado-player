#!/usr/bin/env bash
# Only on the disposable emulator, deliberately without Leanback.
set -euo pipefail
out=$1
app=com.tarik.dadoplayer
mkdir -p "$out"
trap 'adb shell am force-stop "$app"; adb shell wm density reset; adb shell wm size reset; adb shell settings put system user_rotation 0' EXIT

shot() {
  sleep 1
  adb shell pidof "$app" | tr -d '\r' | grep -qw "$pid"
  adb exec-out screencap -p > "$out/input-$1.png"
  test -s "$out/input-$1.png"
}

failed=0
require_changed() {
  local before="$out/input-$1.png"
  local after="$out/input-$2.png"
  local label="$3"
  if cmp -s "$before" "$after"; then
    echo "FAIL: no visible change for $label ($1 -> $2)" >&2
    failed=1
    return 0
  fi
  echo "OK: $label"
}

launch() {
  local screen="$1"
  adb shell am force-stop "$app"
  adb shell am start -W -n "$app/.GameActivity" --es screenshotDemo "$screen" | grep 'Status: ok'
  sleep 4
  pid=$(adb shell pidof "$app" | tr -d '\r')
  test -n "$pid"
}

check_dpad_steps() {
  local tag="$1"
  local screen="$2"
  local check_right="${3:-1}"
  launch "$screen"
  shot "$tag-initial"
  adb shell input dpad keyevent DPAD_DOWN
  shot "$tag-down"
  require_changed "$tag-initial" "$tag-down" "$tag DPAD_DOWN"
  if [ "$check_right" = "1" ]; then
    adb shell input dpad keyevent DPAD_RIGHT
    shot "$tag-right"
    require_changed "$tag-down" "$tag-right" "$tag DPAD_RIGHT"
  fi
  adb shell input dpad keyevent DPAD_CENTER
  shot "$tag-ok"
}

check_back_keeps_alive() {
  local tag="$1"
  adb shell input keyevent BACK
  sleep 1
  adb shell pidof "$app" | tr -d '\r' | grep -qw "$pid"
  shot "$tag-after-back"
  echo "OK: $tag BACK kept app alive"
}

# 1) 1920x1080 @ 160 dpi (1080p projector without Leanback).
adb shell wm size 1080x1920
adb shell wm density 160
adb shell settings put system user_rotation 1
sleep 3

check_dpad_steps "1080p-modern-home" "modern-home" 1
check_dpad_steps "1080p-classic-home" "home" 1
check_dpad_steps "1080p-cinema-home" "cinema-home" 1
check_dpad_steps "1080p-modern-settings" "modern-settings" 1
check_dpad_steps "1080p-modern-movies" "modern-movies" 1
check_dpad_steps "1080p-login" "login" 1

# Player menus via DPAD + BACK closes menu without killing app.
launch "player"
shot "1080p-player-initial"
adb shell input dpad keyevent DPAD_UP
shot "1080p-player-up"
require_changed "1080p-player-initial" "1080p-player-up" "1080p-player wake overlay"
adb shell input dpad keyevent DPAD_RIGHT
shot "1080p-player-right"
require_changed "1080p-player-up" "1080p-player-right" "1080p-player DPAD_RIGHT"
adb shell input dpad keyevent DPAD_CENTER
shot "1080p-player-menu"
adb shell input dpad keyevent DPAD_DOWN
shot "1080p-player-menu-down"
check_back_keeps_alive "1080p-player"

# Mouse and touch probes on Modern Home at 1080p @ 160 dpi.
launch "modern-home"
shot "1080p-pointer-before"
adb shell input mouse swipe 450 250 750 260 400
adb shell input mouse tap 500 320
shot "1080p-mouse"
adb shell input touchscreen swipe 750 800 750 240 500
adb shell input touchscreen tap 440 380
shot "1080p-touch"
check_back_keeps_alive "1080p-home"

# 2) 1280x720 @ 160 dpi (720p projector without Leanback).
adb shell wm size 720x1280
adb shell wm density 160
adb shell settings put system user_rotation 1
sleep 3

check_dpad_steps "720p-modern-home" "modern-home" 1
check_dpad_steps "720p-login" "login" 1
check_back_keeps_alive "720p-login"

adb shell logcat -d | grep -E 'dado: (display_zoom|fonts)=' > "$out/input-display-log.txt" || true
adb shell ls /system/fonts | grep -Ei 'Roboto|NotoSans' > "$out/input-fonts.txt" || true
exit "$failed"
