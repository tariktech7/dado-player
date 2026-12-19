#!/usr/bin/env bash
# Zieht Prüfbilder aus einem gerenderten Video und legt Kontaktbögen an.
# review_frames.sh <video.mp4> <ausgabeordner> <L|P>
set -euo pipefail
video="$1"; out="$2"; kind="$3"
here="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$out"; mkdir -p "$out/raw" "$out/cuts"
cd "$here"
# alle 0,5 s ein Bild
"$here/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe" -loglevel error -i "$video" -r 2 "$out/raw/$kind-%03d.png"
# Bildfolgen um die Schnitte (je 8 Frames, jeder 2. Frame) für Bewegung und Übergänge
for c in 75 195 315 435 555 675 765; do
  s=$(python -c "print(($c-8)/30)")
  "$here/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe" -loglevel error -ss "$s" -i "$video" -r 15 -frames:v 8 "$out/cuts/$kind-c$c-%02d.png"
done
if [ "$kind" = L ]; then cols=4; w=480; else cols=7; w=270; fi
python - "$out" "$kind" "$cols" "$w" <<'EOF'
import sys, glob, os
from PIL import Image, ImageDraw
out, kind, cols, w = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
def sheet(files, path, cols, w, label):
    ims = [Image.open(f).convert('RGB') for f in files]
    h = int(ims[0].size[1] * w / ims[0].size[0])
    rows = (len(ims) + cols - 1) // cols
    s = Image.new('RGB', (cols * (w + 6), rows * (h + 24)), (45, 45, 45))
    d = ImageDraw.Draw(s)
    for i, (f, im) in enumerate(zip(files, ims)):
        x, y = (i % cols) * (w + 6), (i // cols) * (h + 24)
        s.paste(im.resize((w, h)), (x, y + 22)); d.text((x + 4, y + 5), label(f), fill=(255, 230, 0))
    s.save(path, quality=88)
raw = sorted(glob.glob(f'{out}/raw/{kind}-*.png'))
per = cols * (4 if kind == 'L' else 2)
for k in range(0, len(raw), per):
    sheet(raw[k:k+per], f'{out}/{kind}-timeline-{k//per+1}.jpg', cols, w,
          lambda f: f"t={(int(os.path.basename(f)[2:5])-1)/2:.1f}s")
cuts = sorted(glob.glob(f'{out}/cuts/{kind}-c*.png'))
sheet(cuts, f'{out}/{kind}-cuts.jpg', 8, 300 if kind == 'L' else 170,
      lambda f: os.path.basename(f)[2:-4])
print('\n'.join(sorted(glob.glob(f'{out}/*.jpg'))))
EOF
