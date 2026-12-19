"""Erzeugt den Soundtrack (120 BPM) synchron zum Schnittplan.

python scripts/score.py public/audio/score.wav

Alles wird hier synthetisiert, es gibt keine fremden Samples und damit keine Lizenzfragen.
"""
import sys
import wave
import numpy as np

SR = 44100
FPS = 30
DUR = 885 / 30  # 29,5 s (Fassung v6)
N = int(SR * DUR)
BEAT = 0.5  # 120 BPM

# Schnittpunkte (Mitte der Überblendungen) in Frames, müssen zu Film.tsx passen.
CUTS = [60, 165, 270, 375, 510, 630, 765]
T = [c / FPS for c in CUTS]
GRID0 = T[0]
# Fokuswechsel (Klicks): Live-TV und Multiview, in Frames absolut.
CLICKS = [60 + 30, 165 + 45, 270 + 60]  # Bibliothek Fokusweg, Senderwechsel, Tonwechsel
SELECT = 60 + 90  # Auswahl der Live-TV-Kachel
WORDS = [510, 555]  # „Schneller.“ und „Effizienter.“ (Klick in den Filmkatalog)

rng = np.random.default_rng(7)
t = np.arange(N) / SR


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def env_adsr(length, a, r, sustain=1.0):
    n = int(length * SR)
    e = np.ones(n) * sustain
    na, nr = int(a * SR), int(r * SR)
    e[:na] = np.linspace(0, sustain, na) if na else e[:na]
    if nr:
        e[-nr:] *= np.linspace(1, 0, nr) ** 2
    return e


def lowpass(x, cutoff):
    # einpoliger Tiefpass, zweimal angewendet
    a = np.exp(-2 * np.pi * cutoff / SR)
    for _ in range(2):
        y = np.empty_like(x)
        acc = 0.0
        b = 1 - a
        # vektorisiert über lfilter-Ersatz: kumulative Rekursion in Blöcken
        y = _onepole(x, a, b)
        x = y
    return x


def _onepole(x, a, b):
    # y[n] = b*x[n] + a*y[n-1], exakt über Blöcke mit Potenzen von a
    out = np.empty_like(x)
    block = 4096
    state = 0.0
    k = np.arange(1, block + 1)
    pw = a ** k
    for s in range(0, len(x), block):
        xb = x[s : s + block] * b
        m = len(xb)
        # Faltung mit a^n innerhalb des Blocks
        conv = np.convolve(xb, a ** np.arange(m))[:m]
        yb = conv + state * pw[:m]
        out[s : s + m] = yb
        state = yb[-1]
    return out


def place(buf, sig, at, gain=1.0, pan=0.0):
    i = int(at * SR)
    if i >= N:
        return
    sig = sig[: N - i]
    l = np.cos((pan + 1) * np.pi / 4)
    r = np.sin((pan + 1) * np.pi / 4)
    buf[0, i : i + len(sig)] += sig * gain * l * 1.414
    buf[1, i : i + len(sig)] += sig * gain * r * 1.414


def reverb_ir(seconds=2.8, seed=1):
    n = int(seconds * SR)
    r = np.random.default_rng(seed)
    decay = np.exp(-np.arange(n) / SR * 6.9 / seconds)
    ir = r.standard_normal((2, n)) * decay
    ir[:, : int(0.012 * SR)] = 0
    ir = np.stack([lowpass(ir[0], 6000), lowpass(ir[1], 5200)])
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True))


def fft_conv(x, h):
    n = len(x) + len(h) - 1
    m = 1 << (n - 1).bit_length()
    y = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(h, m), m)[:n]
    return y[: len(x)]


# ---------- Instrumente ----------
def pad_note(f, length):
    n = int(length * SR)
    tt = np.arange(n) / SR
    s = np.zeros(n)
    for det in (-0.12, 0.0, 0.11):
        ff = f * 2 ** (det / 12)
        ph = rng.random() * 2 * np.pi
        # weicher Sägezahn aus wenigen Obertönen
        for h, amp in ((1, 1.0), (2, 0.35), (3, 0.16), (4, 0.08), (5, 0.04)):
            s += amp * np.sin(2 * np.pi * ff * h * tt + ph * h)
    s *= env_adsr(length, 1.2, 1.6, 1.0)
    s *= 1 + 0.08 * np.sin(2 * np.pi * 0.25 * tt)
    return lowpass(s, 1400) / 6


def pluck(f, length=0.6):
    n = int(length * SR)
    tt = np.arange(n) / SR
    e = np.exp(-tt * 7) * np.minimum(1, tt / 0.004)
    s = np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * 2 * f * tt) * np.exp(-tt * 14) + 0.15 * np.sin(2 * np.pi * 3 * f * tt) * np.exp(-tt * 20)
    return s * e


def kick(length=0.5, punch=1.0):
    n = int(length * SR)
    tt = np.arange(n) / SR
    f = 42 + 90 * np.exp(-tt * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-tt * 7.5)
    click = rng.standard_normal(n) * np.exp(-tt * 400) * 0.25
    return np.tanh((s + click) * 1.6 * punch) * 0.9


def boom(length=2.6):
    n = int(length * SR)
    tt = np.arange(n) / SR
    f = 32 + 60 * np.exp(-tt * 9)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 2.2)
    noise = lowpass(rng.standard_normal(n), 900) * np.exp(-tt * 5) * 0.6
    return np.tanh((s + noise) * 1.3)


def hat(length=0.08, open_=False):
    n = int(length * SR)
    tt = np.arange(n) / SR
    x = rng.standard_normal(n)
    x = x - lowpass(x, 7000)
    return x * np.exp(-tt * (25 if open_ else 70)) * 0.5


def riser(length=0.9):
    n = int(length * SR)
    tt = np.arange(n) / SR
    x = rng.standard_normal(n)
    # Filter öffnet sich: zwei Bänder überblenden
    lo = lowpass(x, 600)
    hi = x - lowpass(x, 2500)
    p = (tt / length) ** 2
    s = lo * (1 - p) * 0.8 + hi * p
    e = (tt / length) ** 2.2 * np.minimum(1, (length - tt) / 0.03)
    return s * e * 0.55


def whoosh(length=0.7):
    n = int(length * SR)
    tt = np.arange(n) / SR
    x = rng.standard_normal(n)
    bp = lowpass(x, 2200) - lowpass(x, 300)
    e = np.sin(np.pi * np.clip(tt / length, 0, 1)) ** 2
    return bp * e * 0.9


def tick():
    n = int(0.06 * SR)
    tt = np.arange(n) / SR
    s = np.sin(2 * np.pi * 2400 * tt) * np.exp(-tt * 140) + 0.5 * np.sin(2 * np.pi * 1200 * tt) * np.exp(-tt * 90)
    return s * 0.35


def bell(f, length=3.5):
    n = int(length * SR)
    tt = np.arange(n) / SR
    s = (
        np.sin(2 * np.pi * f * tt) * np.exp(-tt * 1.6)
        + 0.5 * np.sin(2 * np.pi * f * 2.01 * tt) * np.exp(-tt * 2.5)
        + 0.25 * np.sin(2 * np.pi * f * 3.98 * tt) * np.exp(-tt * 4)
    )
    return s * np.minimum(1, tt / 0.003) * 0.4


# ---------- Arrangement ----------
dry = np.zeros((2, N))
wet_send = np.zeros((2, N))

# Akkorde: D-Dur, warm und optimistisch. Jeder Abschnitt wechselt am Schnitt.
CH = {
    'Dmaj9': [50, 57, 61, 64, 66],
    'Bm9': [47, 54, 57, 61, 62],
    'Gmaj9': [43, 50, 54, 57, 62],
    'Asus': [45, 52, 57, 59, 64],
    'Dadd9': [50, 57, 62, 64, 66],
}
sections = [
    (0.0, T[0], 'Dmaj9'),
    (T[0], T[1], 'Bm9'),
    (T[1], T[2], 'Gmaj9'),
    (T[2], T[3], 'Asus'),
    (T[3], T[4], 'Bm9'),
    (T[4], T[5], 'Gmaj9'),
    (T[5], T[6], 'Asus'),
    (T[6], DUR, 'Dadd9'),
]
for a, b, name in sections:
    length = (b - a) + 1.6
    for k, note in enumerate(CH[name]):
        sig = pad_note(midi(note), length)
        place(dry, sig, max(0, a - 0.25), 0.11, pan=(k - 2) * 0.25)
        place(wet_send, sig, max(0, a - 0.25), 0.16, pan=(k - 2) * 0.25)
    # Bass
    root = CH[name][0] - 12
    bl = pad_note(midi(root), length) * 1.2
    place(dry, bl, max(0, a - 0.05), 0.22 if a > 0 else 0.1)

# Arpeggio ab dem zweiten Abschnitt, Achtel
for a, b, name in sections[1:7]:
    notes = [n + 12 for n in CH[name][1:]]
    pattern = [0, 2, 1, 3, 2, 1, 3, 0]
    k = 0
    tt = a
    while tt < b - 0.05:
        n = notes[pattern[k % 8] % len(notes)]
        g = 0.05 if T[3] <= tt < T[4] else 0.09
        sig = pluck(midi(n))
        pan = 0.35 if k % 2 else -0.35
        place(dry, sig, tt, g, pan)
        place(wet_send, sig, tt, g * 1.3, pan)
        k += 1
        tt += BEAT / 2

# Kick auf dem Raster ab dem ersten Schnitt; dichter im Tempo-Abschnitt
beat = GRID0
i = 0
while beat < T[6] - 0.01:
    in_speed = T[4] <= beat < T[5]
    in_style = T[3] <= beat < T[4]  # Stilvergleich: ruhiger, nur jeder zweite Schlag
    if (beat >= T[1] and not in_style) or i % 2 == 0:
        place(dry, kick(punch=1.0 if in_speed else 0.85), beat, 0.34 if in_speed else (0.24 if in_style else 0.32))
    if beat >= T[1] and not in_style:
        place(dry, hat(), beat + BEAT / 2, 0.12 if not in_speed else 0.18, 0.3)
    beat += BEAT
    i += 1

# Schnitt-Akzente
RISER = [0.25, 0.45, 0.15, 0.0, 0.2, 0.0, 0.30]
BOOM = [0.38, 0.32, 0.20, 0.24, 0.22, 0.15, 0.33]
for k, c in enumerate(T):
    if RISER[k] > 0:
        place(dry, riser(RISER[k]), c - RISER[k], 0.3)
    place(dry, boom(), c, BOOM[k])
    place(wet_send, whoosh(0.5), c - 0.15, 0.18)

# Logo-Auftakt: Schimmer
place(wet_send, bell(midi(74), 3.0), 0.15, 0.35, -0.2)
place(dry, bell(midi(81), 2.5), 1.0, 0.12, 0.2)
place(wet_send, whoosh(1.2), 0.0, 0.2)

# Wörter im Tempo-Abschnitt: kleiner Schlag je Wort (Film.tsx: SPEED_WORDS ab 384)
for w in WORDS:
    tw = w / FPS
    # nur Glocke: Schnitt-Schlag und Klick tragen die Wörter schon
    place(wet_send, bell(midi(86), 1.4), tw, 0.12)

# Fokus-Klicks
for c in CLICKS:
    place(dry, tick(), c / FPS, 0.5, 0.15)
    place(wet_send, tick(), c / FPS, 0.25)
# Tempo-Block: Klick auf „Filme“ öffnet den Katalog
place(dry, tick() * 1.3, 555 / FPS, 0.5)
# Fernseher: Klick auf „Serien“ öffnet die Serie, dann Sog in die Gerätegruppe
place(dry, tick() * 1.2, (630 + 30) / FPS, 0.5)
place(wet_send, whoosh(0.6), (630 + 62) / FPS, 0.3)
place(dry, bell(midi(81), 1.6), (630 + 75) / FPS, 0.12, 0.2)  # Laptop und Handy
# Multiview: Vorschau fliegt, zweites Fenster kommt
place(wet_send, whoosh(0.6), 270 / FPS, 0.22)
place(dry, bell(midi(86), 1.2), (270 + 15) / FPS, 0.1, 0.25)
# Stilvergleich: Klassisch fährt zur Seite, Modern kommt dazu
place(wet_send, whoosh(0.8), (375 + 28) / FPS, 0.3)
place(dry, bell(midi(78), 1.8), (375 + 30) / FPS, 0.12, -0.2)
# Auswahl: deutlicherer Klick, der nächste Schnitt antwortet
place(dry, tick() * 1.4, SELECT / FPS, 0.6)
place(dry, kick(punch=0.7), SELECT / FPS, 0.2)

# Schluss: heller Zweiklang
place(dry, bell(midi(78), 4.0), T[6] + 0.5, 0.32, -0.15)
place(dry, bell(midi(85), 4.0), T[6] + 1.0, 0.28, 0.15)
place(wet_send, bell(midi(78), 4.0), T[6] + 0.5, 0.4)
place(wet_send, bell(midi(85), 4.0), T[6] + 1.0, 0.35)

# Hall
ir = reverb_ir()
wet = np.stack([fft_conv(wet_send[0], ir[0]), fft_conv(wet_send[1], ir[1])])
mix = dry + wet * 0.35

# Master: sanfter Ein- und Ausklang, weiche Begrenzung, Normalisierung
fade_in = np.minimum(1, t / 0.05)
fade_out = np.clip((DUR - t) / 1.4, 0, 1) ** 1.5
mix *= fade_in * fade_out
mix = np.tanh(mix * 1.1)
peak = np.abs(mix).max()
mix = mix / peak * 0.89  # etwa -1 dBFS

out = sys.argv[1] if len(sys.argv) > 1 else 'public/audio/score.wav'
pcm = (mix.T * 32767).astype('<i2')
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
rms = np.sqrt((mix ** 2).mean())
print(out, f'{DUR}s', f'rms {20*np.log10(rms):.1f} dBFS')
