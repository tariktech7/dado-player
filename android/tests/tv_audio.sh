#!/usr/bin/env bash
# Plays the sound formats of TV channels with the debug APK and fails when one stays silent.
set -eu
mkdir -p audio-evidence
serve=$(mktemp -d)
make() { ffmpeg -v error -y -f lavfi -i testsrc=s=320x180:r=25 -f lavfi -i "sine=440:r=48000,volume=4" -t 3 -c:v libx264 -pix_fmt yuv420p -c:a "${@:2}" "$serve/$1"; }
make ac3-stereo.ts ac3 -ac 2
make ac3-surround.ts ac3 -ac 6
make eac3-surround.ts eac3 -ac 6
make mp2.ts mp2 -ac 2
make aac.ts aac -ac 2
make dts-surround.mkv dca -strict -2 -ac 6
python3 -m http.server 8099 -d "$serve" > /dev/null 2>&1 &
trap "kill $!" EXIT
adb install -r "$1"
adb logcat -c
play() { adb shell am start -W -n com.tarik.dadoplayer.tv/.AudioProbeActivity --es url "http://10.0.2.2:8099/$1" ${2:-} > /dev/null; sleep 9; }
for file in ac3-stereo.ts ac3-surround.ts eac3-surround.ts mp2.ts aac.ts dts-surround.mkv; do play $file; done
adb logcat -d -s DadoAudioProbe:I | grep DadoAudioProbe: | tee audio-evidence/result.txt
adb logcat -c
for file in ac3-stereo.ts eac3-surround.ts mp2.ts dts-surround.mkv; do play $file "--ez platformOnly true"; done
echo "Without the bundled decoder:"
adb logcat -d -s DadoAudioProbe:I | grep DadoAudioProbe: | tee audio-evidence/platform-only.txt || true
for file in ac3-stereo.ts ac3-surround.ts eac3-surround.ts mp2.ts aac.ts dts-surround.mkv; do
  grep -E "$file ended decoder=[^ ]+ peak=[0-9]{4,}" audio-evidence/result.txt > /dev/null || { echo "No sound: $file"; exit 1; }
done
