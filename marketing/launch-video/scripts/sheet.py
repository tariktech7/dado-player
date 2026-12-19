"""Kontaktbogen aus Kontrollbildern: python scripts/sheet.py <ordner> <prefix> <spalten> <ausgabe>"""
import sys, glob, os
from PIL import Image, ImageDraw
d, prefix, cols, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
files = sorted(glob.glob(os.path.join(d, prefix + '-*.png')))
ims = [Image.open(f).convert('RGB') for f in files]
w, h = ims[0].size
tw = int(sys.argv[5]) if len(sys.argv) > 5 else w
th = int(h * tw / w)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (tw + 8), rows * (th + 30)), (40, 40, 40))
dr = ImageDraw.Draw(sheet)
for i, (f, im) in enumerate(zip(files, ims)):
    x, y = (i % cols) * (tw + 8), (i // cols) * (th + 30)
    sheet.paste(im.resize((tw, th)), (x, y + 26))
    dr.text((x + 4, y + 6), os.path.basename(f), fill=(255, 255, 0))
sheet.save(out, quality=85)
print(out, sheet.size)
