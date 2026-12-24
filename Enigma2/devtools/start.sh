#!/bin/bash
# Startet echtes Enigma2 (OpenATV) in WSL mit dem Plugin und führt Tasten aus.
# bash start.sh <Ausgabeordner> <fhd|hd> <Schritte...>
# Schritt: Taste (xdotool-Name), foto:<Name>, warte:<Sekunden> oder cpu:<Name> (bisher verbrauchte Rechenzeit)
# Tasten: Return=OK Escape=Zurück Menu F1-F4=rot/grün/gelb/blau F5=Info F11=EPG Prior/Next=Kanal+/-
OUT=$1; MODE=$2; shift 2; HERE=$(cd "$(dirname "$0")" && pwd)
EXT=/usr/lib/enigma2/python/Plugins/Extensions
mkdir -p /dev/input  # fehlt nach jedem WSL-Neustart
pkill -9 -x enigma2; pkill -f 'Xvfb :77'
if [ -n "$IPK" ]; then T=$(mktemp -d); cd $T; ar x "$IPK"; rm -rf $EXT/DadoPlayer; tar xzf data.tar.gz -C /
elif [ -z "$BEHALTEN" ]; then rm -rf $EXT/DadoPlayer; cp -r "$HERE/../plugin/usr/." /usr/; mkdir -p $EXT/DadoPlayer/fonts; cp "$HERE"/../../assets/fonts/*.ttf $EXT/DadoPlayer/fonts/; fi
SK=/usr/share/enigma2/MetrixHD/skinfiles/skin_base.xml
if [ "$MODE" = fhd ]; then sed -i 's/xres="1280" yres="720"/xres="1920" yres="1080"/' $SK; else sed -i 's/xres="1920" yres="1080"/xres="1280" yres="720"/' $SK; fi
[ -f /usr/share/enigma2/MetrixHD/skin.xml.orig ] && mv /usr/share/enigma2/MetrixHD/skin.xml.orig /usr/share/enigma2/MetrixHD/skin.xml
pkill -f testserver.py; python3 "$HERE/testserver.py" >/tmp/testserver.log 2>&1 &
[ -n "$ABGEMELDET" ] || { printf 'http://127.0.0.1:8098\ntest\ntest\n' > /tmp/dado.txt; rm -f /etc/enigma2/dado_player.json; }
Xvfb :77 -screen 0 1920x1080x24 >/dev/null 2>&1 & sleep 1
export DISPLAY=:77 SDL_VIDEODRIVER=x11 SDL_RENDER_DRIVER=software
enigma2 > /tmp/e2.log 2>&1 & 
for i in $(seq 60); do grep -aq "InfoBar'" /tmp/e2.log && break; sleep 0.4; done; sleep 2.5; xdotool mousemove 300 300
for s in "$@"; do case $s in foto:*) e2foto "$OUT/${s#foto:}.png";; warte:*) sleep ${s#warte:};; cpu:*) cat /proc/$(pgrep -x enigma2 | head -1)/task/*/stat | awk -v n="${s#cpu:}" '{t=($14+$15)*10; a+=t; if (t>99) l=l" "t; } END {print "CPU " n ": " a " ms, je Thread" l}';; *) xdotool key $s; sleep ${PAUSE:-0.7};; esac; done
grep -av 'FLUSH\|gSDLDC\|eSDLInput' /tmp/e2.log | grep -aE -A14 'Traceback|DadoPlayer.*(rror|issing)' | cut -c1-220 | tail -${LOG:-40}
pgrep -x enigma2 >/dev/null && echo "ENIGMA2 LAEUFT NOCH" || echo "ENIGMA2 ABGESTUERZT"
pkill -9 -x enigma2; pkill -f 'Xvfb :77'; pkill -f testserver.py
