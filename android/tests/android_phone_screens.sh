#!/usr/bin/env bash
set -euo pipefail

apk_root=$1
output=$2
app=com.tarik.dadoplayer
activity="$app/.GameActivity"

mapfile -t apks < <(find "$apk_root" -type f -name '*.apk')
test "${#apks[@]}" = 1
mkdir -p "$output"
adb shell getprop ro.product.cpu.abilist | grep -qw arm64-v8a
adb install --abi arm64-v8a -r "${apks[0]}"

capture() {
  local name=$1
  shift
  adb shell am start -W -n "$activity" "$@" | grep -F 'Status: ok'
  adb shell pidof "$app"
  sleep 4
  adb exec-out screencap -p > "$output/$name.png"
  adb shell pidof "$app"
  python3 - "$output/$name.png" <<'PY'
import struct
import sys
from pathlib import Path

header = Path(sys.argv[1]).read_bytes()[:24]
assert header.startswith(b'\x89PNG\r\n\x1a\n')
width, height = struct.unpack('>II', header[16:24])
assert width > height, (width, height)
print(f'{sys.argv[1]}: {width} x {height}')
PY
  adb shell am force-stop "$app"
}

capture anmeldung
for screen in home live movies movie-detail series-grid series favorites continue search settings; do
  capture "$screen" --es screenshotDemo "$screen"
done

mapfile -t sections < <(python3 -c 'import json; print(*(item["id"] for item in json.load(open("shared/settings-sections.json")) if item["id"] != "license"), sep="\n")')
test "${#sections[@]}" = 11
for section in "${sections[@]}"; do
  capture "settings-$section" --es screenshotDemo settings --es screenshotSettings "$section"
done
capture player --es screenshotDemo player

adb shell wm size 720x1280
adb shell wm density 280
capture anmeldung-kompakt
for section in general stream audio profiles; do
  capture "kompakt-$section" --es screenshotDemo settings --es screenshotSettings "$section"
done

capture_dropdown() {
  local name=$1 section=$2 label=$3
  capture "auswahl-$name" --es screenshotDemo settings --es screenshotSettings "$section" \
    --es screenshotDropdown "'$label'"
}
capture_dropdown oberflaeche general 'Oberfläche'
capture_dropdown app-sprache general 'App-Sprache'
capture_dropdown farbschema general 'Farbschema'
capture_dropdown audiosprache audio 'Bevorzugte Audiosprache'
capture_dropdown untertitelsprache audio 'Untertitelsprache'
capture_dropdown untertitelgroesse audio 'Untertitelgröße'
