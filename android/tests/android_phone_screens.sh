#!/usr/bin/env bash
set -euo pipefail

apk_root=$1
output=$2
abi=${3:-arm64-v8a}
app=com.tarik.dadoplayer
activity="$app/.GameActivity"

mapfile -t apks < <(find "$apk_root" -type f -name '*.apk')
test "${#apks[@]}" = 1
mkdir -p "$output"
adb shell getprop ro.product.cpu.abilist | grep -qw -- "$abi"
adb install --abi "$abi" -r "${apks[0]}"
adb shell dumpsys package "$app" | grep -F "primaryCpuAbi=$abi"
# Keep the emulator in landscape between cold starts and display overrides.
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1

screen_signature() {
  # Ignore the system bars, which can change while the app stays on the login screen.
  adb exec-out screencap | python3 -c '
import hashlib, struct, sys
raw = sys.stdin.buffer.read()
width, height = struct.unpack_from("<II", raw)
stride = width * 4
header = len(raw) - stride * height
assert header in (12, 16), (width, height, header)
if sys.argv[1] == "video":
    # Sample above the controls, where the generated AVI draws color ramps.
    samples = [raw[offset:offset + 3]
               for y in range(height // 5, height * 2 // 5, 12)
               for x in range(width // 3, width * 2 // 3, 12)
               for offset in (header + y * stride + x * 4,)]
    if sum(max(rgb) - min(rgb) > 90 for rgb in samples) < len(samples) // 8:
        sys.exit(1)
    print(hashlib.sha256(b"".join(samples)).hexdigest())
    sys.exit(0)
pixels = (raw[header + y * stride : header + y * stride + stride * 9 // 10]
          for y in range(height // 8, height * 7 // 8))
print(hashlib.sha256(b"".join(pixels)).hexdigest())' "${1:-app}"
}

wait_for_test_video() {
  local deadline=$((SECONDS + 45)) first='' next
  while (( SECONDS < deadline )); do
    if next=$(screen_signature video); then
      if [[ -n "$first" && "$next" != "$first" ]]; then
        return 0
      fi
      first=$next
    fi
    sleep 1
  done
  return 1
}

player_proof=missing
capture() {
  local name=$1
  shift
  adb shell am start -W -n "$activity" "$@" | grep -F 'Status: ok'
  adb shell pidof "$app"
  sleep 4
  if [[ "$name" == player || "$name" == player-* ]]; then
    if wait_for_test_video; then
      echo "Visible test video advanced in $name"
      if [[ "$name" == player ]]; then player_proof=verified; fi
    else
      echo "No advancing test video in $name, capturing the controls as shown" >&2
    fi
    adb shell run-as "$app" cat files/mpv.log > "$output/$name-mpv.txt" || true
  fi
  if [[ "$name" == settings-updates ]]; then
    for attempt in {1..18}; do
      if adb shell run-as "$app" cat files/release-history-qa.txt 2>/dev/null | grep -F 'QA version history:' > "$output/release-history-qa.txt"; then
        cat "$output/release-history-qa.txt"
        break
      fi
      sleep 1
    done
  fi
  adb exec-out screencap -p > "$output/$name.png"
  local signature
  signature=$(screen_signature)
  if [[ "$name" == anmeldung || "$name" == anmeldung-kompakt ]]; then
    login_signature=$signature
  elif [[ -n "${login_signature:-}" && "$signature" == "$login_signature" ]]; then
    echo "Expected $name, but the login screen is still visible" >&2
    return 1
  fi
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

capture lizenz-start
capture anmeldung --es screenshotDemo login
mapfile -t sections < <(python3 -c 'import json; print(*(item["id"] for item in json.load(open("shared/settings-sections.json"))), sep="\n")')
test "${#sections[@]}" = 13
for prefix in '' modern-; do
  for screen in home live movies movie-detail series-grid series favorites continue search settings; do
    capture "$prefix$screen" --es screenshotDemo "$prefix$screen"
  done
  for section in "${sections[@]}"; do
    capture "${prefix}settings-$section" --es screenshotDemo "${prefix}settings" --es screenshotSettings "$section"
  done
done
for screen in player player-aspect player-audio player-subtitles; do
  capture "$screen" --es screenshotDemo "$screen"
done

adb shell wm size 720x1280
adb shell wm density 280
# Allow the emulator compositor to apply both display changes before starting the app.
sleep 3
capture lizenz-start-kompakt
capture anmeldung-kompakt --es screenshotDemo login
for section in general stream audio profiles updates license; do
  capture "kompakt-$section" --es screenshotDemo settings --es screenshotSettings "$section"
done
capture modern-kompakt-updates --es screenshotDemo modern-settings --es screenshotSettings updates
capture modern-kompakt-license --es screenshotDemo modern-settings --es screenshotSettings license

capture_dropdown() {
  local prefix=$1 name=$2 section=$3 label=$4
  capture "${prefix}auswahl-$name" --es screenshotDemo "${prefix}settings" --es screenshotSettings "$section" \
    --es screenshotDropdown "'$label'"
}
for prefix in '' modern-; do
  capture_dropdown "$prefix" oberflaeche general 'Oberfläche'
  capture_dropdown "$prefix" app-sprache general 'App-Sprache'
  capture_dropdown "$prefix" farbschema general 'Farbschema'
  capture_dropdown "$prefix" audiosprache audio 'Bevorzugte Audiosprache'
  capture_dropdown "$prefix" untertitelsprache audio 'Untertitelsprache'
  capture_dropdown "$prefix" untertitelgroesse audio 'Untertitelgröße'
done
printf '%s\n' "$player_proof" > "$output/player-wiedergabe.txt"
