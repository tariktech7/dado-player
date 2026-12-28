#!/usr/bin/env bash
# Android may destroy the activity while the process lives on. The next start has to show the app again.
# Usage: android_relaunch.sh <apk or folder with one APK> <output folder>
set -eu
package=com.tarik.dadoplayer
apk=$(find "$1" -name '*.apk' | head -1)
output=$2
mkdir -p "$output"

fail() { echo "$1"; adb logcat -d > "$output/neustart-logcat.txt"; exit 1; }
pid() { adb shell pidof $package | tr -d '\r' || true; }
start() {
  local name=$1; shift
  timeout 25 adb shell am start -W -n $package/.GameActivity "$@" | grep Status || fail "$name: no answer"
  sleep 8
  adb exec-out screencap -p > "$output/neustart-$name.png"
  adb shell dumpsys window | grep mCurrentFocus | grep -q $package || fail "$name: no window"
  # The hanging app keeps its plain start screen, the terms page has text.
  adb exec-out screencap | python3 -c '
import struct, sys
data = sys.stdin.buffer.read()
width, height = struct.unpack("<II", data[:8])
pixels = data[len(data) - width * height * 4:]
middle = pixels[height // 4 * width * 4:height * 3 // 4 * width * 4]
colours = len({middle[i:i + 3] for i in range(0, len(middle), 28)})
print(colours, "colours")
sys.exit(colours < 20)' || fail "$name: empty screen"
  echo "$name: pid $(pid)"
}

adb root; sleep 3; adb wait-for-device
adb install -r "$apk"
adb shell settings put global always_finish_activities 1
adb shell stop; sleep 3; adb shell setprop sys.boot_completed 0; adb shell start
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 2; done
sleep 15
adb shell am force-stop $package
adb logcat -c

start erster-start
first=$(pid)
adb shell input keyevent HOME; sleep 6
start nach-dem-wegraeumen
[ "$(pid)" != "$first" ] || fail "the old process is still running"
start neu-angelegt --activity-clear-task
! adb logcat -d | grep -E "Fatal signal|ANR in" | grep $package || fail "crash or hang"
