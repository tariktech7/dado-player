"""Spektrogramm und Pegelverlauf einer WAV-Datei: python scripts/spectro.py in.wav out.png"""
import sys, wave
import numpy as np
from PIL import Image, ImageDraw
w = wave.open(sys.argv[1]); sr = w.getframerate(); ch = w.getnchannels()
x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, ch).mean(1) / 32768
hop, nfft = 512, 2048
frames = np.lib.stride_tricks.sliding_window_view(x, nfft)[::hop] * np.hanning(nfft)
S = 20 * np.log10(np.abs(np.fft.rfft(frames, axis=1)) + 1e-9)
# log-Frequenzachse 30 Hz..16 kHz auf 300 Zeilen
freqs = np.fft.rfftfreq(nfft, 1 / sr)
rows = np.geomspace(30, 16000, 300)
idx = np.searchsorted(freqs, rows)
img = S[:, idx].T[::-1]
img = np.clip((img - img.max() + 80) / 80, 0, 1)
im = Image.fromarray((img * 255).astype(np.uint8)).resize((1400, 300))
canvas = Image.new('RGB', (1400, 420), 'black'); canvas.paste(im.convert('RGB'), (0, 0))
d = ImageDraw.Draw(canvas)
rms = np.sqrt((np.lib.stride_tricks.sliding_window_view(x, 4410)[::2205] ** 2).mean(1))
db = 20 * np.log10(rms + 1e-9)
pts = [(i * 1400 / len(db), 410 - (max(-60, v) + 60) * 100 / 60) for i, v in enumerate(db)]
d.line(pts, fill='yellow')
for s in range(0, 29):
    X = s * 1400 / (len(x) / sr); d.line([(X, 300), (X, 310)], fill='white'); d.text((X + 2, 300), str(s), fill='white')
canvas.save(sys.argv[2]); print('peak', np.abs(x).max(), 'clip%', (np.abs(x) > 0.99).mean() * 100)
