import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  random,
  staticFile,
  useCurrentFrame,
} from 'remotion';

export const FPS = 30;
export const TOTAL = 840;

// ---------- Marke ----------
const C = {
  ink: '#07111d',
  navy: '#12283f',
  accent: '#91c9ff',
  text: '#edf4ff',
  sub: '#c4d4e4',
  muted: '#8fa7bf',
};
const FONT = "'Source Sans 3', 'Segoe UI', sans-serif";

// Schriften laden, bevor ein Frame gerendert wird.
const fontHandle = delayRender('fonts');
Promise.all(
  [
    ['SourceSans3-Regular.ttf', '400'],
    ['SourceSans3-Semibold.ttf', '600'],
    ['SourceSans3-Bold.ttf', '700'],
  ].map(([file, weight]) =>
    new FontFace('Source Sans 3', `url(${staticFile(`fonts/${file}`)})`, { weight })
      .load()
      .then((f) => (document.fonts as unknown as { add: (x: FontFace) => void }).add(f)),
  ),
).then(() => continueRender(fontHandle));

// ---------- Bewegung ----------
const EXPO = Easing.bezier(0.16, 1, 0.3, 1);
const INOUT = Easing.bezier(0.65, 0, 0.35, 1);
const SOFT = Easing.bezier(0.33, 0, 0.2, 1);
const ACCEL = Easing.bezier(0.55, 0, 0.9, 0.4);

const ease = (f: number, a: number, b: number, from = 0, to = 1, e = EXPO) =>
  interpolate(f, [a, b], [from, to], { easing: e, extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

type P = { portrait: boolean };

// ---------- Schnittplan ----------
// Schnittmitten bei 81, 201, 321, 441, 591, 711 (Takt 120 BPM, ein Schlag = 15 Frames).
// Jede Szene beginnt 6 Frames vor ihrem Schnitt und endet 6 Frames nach dem nächsten.
export const CUTS = [81, 201, 321, 441, 591, 711];
const S = {
  intro: [0, 87],
  home: [75, 132],
  live: [195, 132],
  multi: [315, 132],
  speed: [435, 162],
  devices: [585, 132],
  end: [705, 135],
} as const;

// Sichere Zone im Hochformat (Reels, TikTok, Shorts): Kernaussagen nur in y 300–1220.
const SAFE = { top: 300, bottom: 1220 };

// Spiegelung auf dem Bühnenboden (nur Hochformat, füllt die Fläche unter der sicheren Zone).
const reflect = (portrait: boolean, gap = 26): React.CSSProperties =>
  portrait
    ? ({ WebkitBoxReflect: `below ${gap}px linear-gradient(transparent 58%, rgba(255,255,255,0.16))` } as React.CSSProperties)
    : {};

// ---------- Bausteine ----------
const Backdrop: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const g1x = 30 + Math.sin(t * 0.35) * 12;
  const g1y = (portrait ? 30 : 35) + Math.cos(t * 0.28) * 10;
  const g2x = 72 + Math.cos(t * 0.31) * 10;
  const g2y = (portrait ? 62 : 70) + Math.sin(t * 0.25) * 12;
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: 'hidden' }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(${portrait ? '95% 45%' : '60% 80%'} at ${g1x}% ${g1y}%, rgba(40,96,150,0.55), transparent 70%),
            radial-gradient(${portrait ? '85% 40%' : '50% 70%'} at ${g2x}% ${g2y}%, rgba(145,201,255,0.16), transparent 70%),
            linear-gradient(180deg, #0b1a2b 0%, #07111d 100%)`,
        }}
      />
      <AbsoluteFill style={{ background: 'radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0,0,0,0.55) 100%)' }} />
    </AbsoluteFill>
  );
};

// Szene mit Überblendung: beide Bilder bleiben am Schnitt erkennbar, kein dunkles Loch.
const Scene: React.FC<{ from: number; dur: number; children: React.ReactNode; hold?: boolean; fadeIn?: boolean }> = ({
  from,
  dur,
  children,
  hold = false,
  fadeIn = true,
}) => (
  <Sequence from={from} durationInFrames={dur}>
    <SceneFx dur={dur} hold={hold} fadeIn={fadeIn}>
      {children}
    </SceneFx>
  </Sequence>
);

const SceneFx: React.FC<{ dur: number; hold: boolean; fadeIn: boolean; children: React.ReactNode }> = ({
  dur,
  hold,
  fadeIn,
  children,
}) => {
  const f = useCurrentFrame();
  // Ausblendung endet kurz nach der Schnittmitte, Einblendung beginnt kurz davor: nur 4 Frames Doppelbild.
  const inn = fadeIn ? ease(f, 4, 12, 0, 1, SOFT) : 1;
  const out = hold ? 0 : ease(f, dur - 12, dur - 4, 0, 1, SOFT);
  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(inn, 1 - out),
        transform: out > 0 ? `scale(${1 + out * 0.025})` : undefined,
        filter: out > 0.02 ? `blur(${out * 5}px)` : undefined,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

// Text, der hinter einer Zeilenmaske hochfährt.
const Reveal: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties; dur?: number }> = ({
  at,
  children,
  style,
  dur = 16,
}) => {
  const f = useCurrentFrame();
  const p = ease(f, at, at + dur);
  return (
    <span style={{ display: 'inline-block', overflow: 'hidden', verticalAlign: 'bottom', paddingBottom: '0.1em', marginBottom: '-0.1em', ...style }}>
      <span style={{ display: 'inline-block', transform: `translateY(${(1 - p) * 110}%)`, opacity: interpolate(p, [0, 0.35, 1], [0, 1, 1]) }}>
        {children}
      </span>
    </span>
  );
};

// Untertitel. 16:9: eine Zeile unten. 9:16: Claim oben und Erklärung unter dem Bild, beides in der sicheren Zone.
const Caption: React.FC<P & { word: string; text: string; at?: number; textY?: number; size?: number }> = ({
  portrait,
  word,
  text,
  at = 10,
  textY = 1110,
  size = 52,
}) => {
  if (portrait) {
    return (
      <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center' }}>
        <div style={{ position: 'absolute', top: SAFE.top, left: 60, right: 60, fontSize: 112, fontWeight: 700, letterSpacing: '-0.035em', lineHeight: 1.05 }}>
          <Reveal at={at}>{word}</Reveal>
        </div>
        <div style={{ position: 'absolute', top: textY, left: 110, right: 110, fontSize: 48, lineHeight: 1.12, color: C.sub }}>
          <Reveal at={at + 2}>{text}</Reveal>
        </div>
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center' }}>
      <div style={{ position: 'absolute', bottom: 72, width: '100%', fontSize: size, letterSpacing: '-0.01em' }}>
        <Reveal at={at} style={{ fontWeight: 700, marginRight: 16 }}>
          {word}
        </Reveal>
        <Reveal at={at + 2} style={{ color: C.sub }}>
          {text}
        </Reveal>
      </div>
    </AbsoluteFill>
  );
};

// Ein Bildschirm, der einen Ausschnitt eines 1920×1080-Screenshots zeigt.
const Screen: React.FC<{
  src: string;
  w: number;
  h: number;
  imgW: number;
  focus: [number, number];
  radius?: number;
  glare?: number;
  children?: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ src, w, h, imgW, focus, radius = 26, glare, children, style }) => {
  const s = imgW / 1920;
  const iw = 1920 * s;
  const ih = 1080 * s;
  const x = Math.min(0, Math.max(w - iw, w / 2 - focus[0] * iw));
  const y = Math.min(0, Math.max(h - ih, h / 2 - focus[1] * ih));
  return (
    <div
      style={{
        position: 'relative',
        width: w,
        height: h,
        borderRadius: radius,
        overflow: 'hidden',
        background: C.navy,
        boxShadow: '0 70px 140px rgba(0,0,0,0.6), 0 0 0 1.5px rgba(145,201,255,0.28), 0 0 120px rgba(80,150,220,0.18)',
        ...style,
      }}
    >
      <div style={{ position: 'absolute', left: x, top: y, width: 1920, height: 1080, transform: `scale(${s})`, transformOrigin: '0 0' }}>
        <Img src={staticFile(src)} style={{ width: 1920, height: 1080, display: 'block' }} />
        {children}
      </div>
      {glare !== undefined && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: `linear-gradient(115deg, transparent ${glare * 160 - 40}%, rgba(255,255,255,0.07) ${glare * 160 - 22}%, transparent ${glare * 160 - 4}%)`,
          }}
        />
      )}
      <div style={{ position: 'absolute', inset: 0, borderRadius: radius, boxShadow: 'inset 0 1.5px 0 rgba(255,255,255,0.18)' }} />
    </div>
  );
};

// Fokusrahmen wie bei der Fernbedienung (in Screenshot-Koordinaten).
const FocusRing: React.FC<{ x: number; y: number; w: number; h: number; r?: number; opacity?: number; pulse?: number }> = ({
  x,
  y,
  w,
  h,
  r = 18,
  opacity = 1,
  pulse = 0,
}) => (
  <div
    style={{
      position: 'absolute',
      left: x - 8,
      top: y - 8,
      width: w + 16,
      height: h + 16,
      borderRadius: r + 6,
      border: '6px solid #ffffff',
      boxShadow: `0 0 ${40 + pulse * 40}px rgba(145,201,255,${0.7 + pulse * 0.3}), inset 0 0 0 999px rgba(255,255,255,${0.05 + pulse * 0.12})`,
      opacity,
    }}
  />
);

const Logo: React.FC<{ size: number; draw: number; mark: number }> = ({ size, draw, mark }) => (
  <svg width={size} height={size} viewBox="0 0 128 128">
    <defs>
      <radialGradient id="lg" cx="50%" cy="40%" r="60%">
        <stop offset="0%" stopColor="#1d3d5e" />
        <stop offset="100%" stopColor="#0f2236" />
      </radialGradient>
    </defs>
    <circle cx="64" cy="64" r="62" fill="url(#lg)" />
    <circle
      cx="64"
      cy="64"
      r="53"
      fill="none"
      stroke={C.accent}
      strokeWidth="4"
      pathLength={1}
      strokeDasharray="1"
      strokeDashoffset={1 - draw}
      transform="rotate(-90 64 64)"
      strokeLinecap="round"
    />
    <path
      d="M44 39 Q44 35 48 37 L83 57 Q95 64 83 71 L48 91 Q44 93 44 88 Z"
      fill="none"
      stroke={C.text}
      strokeWidth="8"
      strokeLinejoin="round"
      pathLength={1}
      strokeDasharray="1"
      strokeDashoffset={1 - mark}
    />
    <path
      d="M51 55 H72 L54 78"
      fill="none"
      stroke={C.accent}
      strokeWidth="7"
      strokeLinecap="round"
      strokeLinejoin="round"
      pathLength={1}
      strokeDasharray="1"
      strokeDashoffset={1 - ease(mark, 0.4, 1, 0, 1, SOFT)}
    />
  </svg>
);

// ---------- 1 · Intro ----------
const Intro: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const draw = ease(f, 0, 16, 0, 1, INOUT);
  const mark = ease(f, 3, 18, 0, 1, INOUT);
  const pop = ease(f, 0, 14);
  const glow = ease(f, 6, 40);
  const drift = ease(f, 0, 87, 0, 1, SOFT);
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', fontFamily: FONT }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          marginTop: portrait ? -180 : -20,
          transform: `scale(${0.97 + drift * 0.03})`,
        }}
      >
        <div style={{ transform: `scale(${0.8 + pop * 0.2})`, opacity: pop, filter: `drop-shadow(0 0 ${44 * glow}px rgba(145,201,255,${0.5 * glow}))` }}>
          <Logo size={portrait ? 210 : 180} draw={draw} mark={mark} />
        </div>
        <div style={{ marginTop: portrait ? 50 : 40, fontSize: portrait ? 124 : 132, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1, color: C.text }}>
          <Reveal at={4}>Dado Player</Reveal>
        </div>
        <div style={{ marginTop: portrait ? 26 : 22, fontSize: portrait ? 56 : 54, color: C.sub, textAlign: 'center', lineHeight: 1.15 }}>
          <Reveal at={12}>
            Für deine eigene <span style={{ color: C.accent, fontWeight: 600 }}>TV-Playlist</span>.
          </Reveal>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------- 2 · Startseite: Fokus wandert, Auswahl, Push in Live-TV ----------
const TILES = [
  [88, 240, 602, 530],
  [727, 240, 533, 530],
  [1297, 240, 533, 530],
];
const HOME_STEPS = [44, 60, 76]; // Fokus: Live-TV → Filme → Serien → zurück zu Live-TV
export const HOME_SELECT = 92; // lokaler Frame der Auswahl

const Home: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const enter = ease(f, 0, 24, 0, 1, SOFT);
  const w = portrait ? 900 : 1400;
  const imgW = w;
  const h = Math.round((imgW * 1080) / 1920);
  const s = imgW / 1920;
  // Fokusposition entlang der Kacheln 0 → 1 → 2 → 0
  const path = [0, 1, 2, 0];
  let seg = 0;
  HOME_STEPS.forEach((st) => (seg += ease(f, st, st + 7)));
  const i0 = path[Math.min(3, Math.floor(seg))];
  const i1 = path[Math.min(3, Math.floor(seg) + 1)];
  const fr = seg - Math.floor(seg);
  const lerp = (k: number) => TILES[i0][k] + (TILES[i1][k] - TILES[i0][k]) * fr;
  const ringOn = ease(f, 22, 30);
  const pulse = ease(f, HOME_SELECT, HOME_SELECT + 4) * (1 - ease(f, HOME_SELECT + 4, HOME_SELECT + 14));
  // Push in die Live-TV-Kachel
  const push = ease(f, HOME_SELECT + 4, 132, 0, 1, ACCEL);
  const tile = TILES[0];
  const ox = (tile[0] + tile[2] / 2) * s;
  const oy = (tile[1] + tile[3] / 2) * s;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ perspective: 2200, alignItems: 'center', justifyContent: portrait ? 'flex-start' : 'center' }}>
        <div
          style={{
            marginTop: portrait ? 520 : -60,
            transform: `translateY(${(1 - enter) * 96}px) rotateX(${(1 - enter) * 12}deg)`,
            opacity: ease(f, 0, 10),
          }}
        >
          <div style={{ transform: `scale(${1 + push * 2.2})`, transformOrigin: `${ox}px ${oy}px`, ...reflect(portrait) }}>
            <Screen src="shots/05-classic-1920-home.png" w={w} h={h} imgW={imgW} focus={[0.5, 0.5]} glare={ease(f, 6, 60, 0, 1, INOUT)}>
              <FocusRing x={lerp(0)} y={lerp(1)} w={lerp(2)} h={lerp(3)} r={18} opacity={ringOn} pulse={pulse} />
            </Screen>
          </div>
        </div>
      </AbsoluteFill>
      <div style={{ opacity: 1 - ease(f, HOME_SELECT, HOME_SELECT + 16, 0, 1, SOFT) }}>
        <Caption portrait={portrait} word="Einfach." text="Live-TV, Filme und Serien an einem Ort." at={8} textY={1080} />
      </div>
    </AbsoluteFill>
  );
};

// ---------- 3 · Live-TV: Umschalten wie per Tastendruck ----------
const ROW_Y = [182, 260, 338, 416];
const PREVIEW = ['shots/mv2.png', 'shots/mv3.png', 'shots/mv1.png', 'shots/mv4.png'];
const CHANNELS = ['Dado News 24', 'Stadt Nachrichten', 'Sport Eins', 'Arena Sport HD'];
export const LIVE_STEPS = [36, 58, 80];

const Live: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const arrive = ease(f, 0, 22, 0, 1, EXPO);
  let move = 0;
  LIVE_STEPS.forEach((st) => (move += ease(f, st, st + 8)));
  const idx = LIVE_STEPS.filter((st) => f >= st).length;
  const sinceSwitch = idx === 0 ? 99 : f - LIVE_STEPS[idx - 1];
  const rowY = interpolate(move, [0, 1, 2, 3], ROW_Y);
  const w = portrait ? 900 : 1400;
  const h = portrait ? 580 : 788;
  const imgW = portrait ? 1500 + arrive * 0 + ease(f, 0, 132, 0, 40, SOFT) : 2000 + ease(f, 0, 132, 0, 60, SOFT);
  const focus: [number, number] = portrait ? [0.684, 0.4] : [0.655, 0.42];
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: portrait ? 'flex-start' : 'center' }}>
        <div style={{ marginTop: portrait ? 480 : -60, transform: `scale(${1.1 - arrive * 0.1})`, ...reflect(portrait) }}>
          <Screen src="shots/02-modern-1920-live.png" w={w} h={h} imgW={imgW} focus={focus}>
            <div
              style={{
                position: 'absolute',
                left: 736,
                top: rowY - 2,
                width: 410,
                height: 72,
                borderRadius: 12,
                border: '4px solid #ffffff',
                boxShadow: '0 0 30px rgba(145,201,255,0.75), inset 0 0 0 999px rgba(145,201,255,0.12)',
              }}
            />
            <div style={{ position: 'absolute', left: 1176, top: 180, width: 712, height: 400, borderRadius: 10, overflow: 'hidden', background: '#000' }}>
              {PREVIEW.map((src, i) => {
                const on = i === idx ? (i === 0 ? 1 : ease(sinceSwitch, 0, 3, 0, 1, SOFT)) : i === idx - 1 ? 1 : 0;
                return (
                  <Img
                    key={src}
                    src={staticFile(src)}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      opacity: on,
                      zIndex: i === idx ? 2 : 1,
                      transform: `scale(${1.04 + f * 0.0004})`,
                    }}
                  />
                );
              })}
              <div
                style={{
                  position: 'absolute',
                  zIndex: 3,
                  left: 18,
                  top: 16,
                  padding: '4px 12px',
                  borderRadius: 8,
                  background: 'rgba(220,40,60,0.92)',
                  color: '#fff',
                  fontFamily: FONT,
                  fontWeight: 700,
                  fontSize: 20,
                  letterSpacing: '0.06em',
                }}
              >
                LIVE
              </div>
            </div>
            <div style={{ position: 'absolute', left: 1166, top: 596, width: 740, height: 110, background: 'linear-gradient(90deg, #1f3854, #203853)', fontFamily: FONT, color: C.text, paddingLeft: 10 }}>
              <div style={{ fontSize: 34, fontWeight: 700, marginTop: 14 }}>{CHANNELS[idx]}</div>
              <div style={{ fontSize: 22, color: C.sub, marginTop: 6 }}>
                <span style={{ color: C.accent, fontWeight: 600 }}>Jetzt</span> Demo-Sendung · <span style={{ color: C.muted }}>Danach</span> Demo-Magazin
              </div>
            </div>
          </Screen>
        </div>
      </AbsoluteFill>
      <Caption portrait={portrait} word="Schneller." text="Vom Sofa direkt zum richtigen Sender." at={8} textY={1100} />
    </AbsoluteFill>
  );
};

// ---------- 4 · Multiview ----------
const TILE_NAMES = ['Kanal Nord', 'Kanal Aktuell', 'Kanal Sport', 'Kanal Natur'];
const MV_ORDER = [0, 1, 3, 2];
export const MV_STEPS = [58, 80, 102];

const Multi: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const tw = portrait ? 440 : 660;
  const th = Math.round(tw * 0.554);
  const gap = portrait ? 20 : 26;
  const gw = tw * 2 + gap;
  const gh = th * 2 + gap;
  const W = portrait ? 1080 : 1920;
  const ox = (W - gw) / 2;
  const oy = portrait ? 540 : (1080 - gh) / 2 - 56;
  const cell = (i: number) => [ox + (i % 2) * (tw + gap), oy + Math.floor(i / 2) * (th + gap)];
  const from = [
    [-700, -420, -10],
    [720, -380, 9],
    [-640, 460, 8],
    [700, 440, -9],
  ];
  const step = MV_STEPS.filter((st) => f >= st).length;
  const focused = MV_ORDER[step];
  const since = step === 0 ? f - 44 : f - MV_STEPS[step - 1];
  const prev = step === 0 ? -1 : MV_ORDER[step - 1];
  const showRing = ease(f, 44, 50);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ perspective: 2000 }}>
        <div style={{ position: 'absolute', left: ox, top: oy, width: gw, height: gh, ...reflect(portrait, 30) }}>
        {[0, 1, 2, 3].map((i) => {
          const p = ease(f, 2 + i * 3, 26 + i * 3);
          const [x, y] = cell(i);
          const [dx, dy, rot] = from[i];
          const k = portrait ? 0.55 : 1;
          const isOn = i === focused ? ease(since, 0, 4) : i === prev ? 1 - ease(since, 0, 4) : 0;
          const lit = f < 44 ? 1 : 0.68 + isOn * 0.32;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: x - ox,
                top: y - oy,
                width: tw,
                height: th,
                transform: `translate(${(1 - p) * dx * k}px, ${(1 - p) * dy * k}px) translateZ(${(1 - p) * -900}px) rotateZ(${(1 - p) * rot}deg)`,
                opacity: ease(f, 2 + i * 3, 14 + i * 3),
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: 18,
                  overflow: 'hidden',
                  filter: `brightness(${lit})`,
                  boxShadow: '0 40px 90px rgba(0,0,0,0.55), 0 0 0 1px rgba(145,201,255,0.2)',
                }}
              >
                <Img src={staticFile(`shots/mv${i + 1}.png`)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.04 + f * 0.0003})` }} />
                <div
                  style={{
                    position: 'absolute',
                    left: 16,
                    bottom: 12,
                    fontFamily: FONT,
                    fontSize: portrait ? 26 : 28,
                    fontWeight: 600,
                    color: '#fff',
                    textShadow: '0 2px 10px rgba(0,0,0,0.7)',
                    opacity: ease(f, 30, 44),
                  }}
                >
                  {TILE_NAMES[i]}
                </div>
              </div>
              <div
                style={{
                  position: 'absolute',
                  inset: -7,
                  borderRadius: 24,
                  border: '5px solid #ffffff',
                  boxShadow: '0 0 40px rgba(145,201,255,0.85)',
                  opacity: isOn * showRing,
                }}
              />
              {i === focused && f >= 44 ? (
                <div
                  style={{
                    position: 'absolute',
                    right: 14,
                    top: 12,
                    width: 52,
                    height: 52,
                    borderRadius: 26,
                    background: 'rgba(7,17,29,0.78)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: showRing,
                    transform: `scale(${0.7 + ease(since, 0, 6) * 0.3})`,
                  }}
                >
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 5 6 9H2v6h4l5 4V5z" fill="#fff" />
                    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                    <path d="M18.5 5.5a9 9 0 0 1 0 13" />
                  </svg>
                </div>
              ) : null}
            </div>
          );
        })}
        </div>
      </AbsoluteFill>
      <Caption
        portrait={portrait}
        word="Mehr im Blick."
        text={portrait ? 'Bis zu vier Sender, je nach Gerät.' : 'Bis zu vier Sender gleichzeitig, je nach Gerät.'}
        at={10}
        textY={1100}
      />
    </AbsoluteFill>
  );
};

// ---------- 5 · Tempo ----------
const Streaks: React.FC<{ W: number; H: number }> = ({ W, H }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      {new Array(18).fill(0).map((_, i) => {
        const y = random(`y${i}`) * H;
        const len = 220 + random(`l${i}`) * 520;
        const v = 18 + random(`v${i}`) * 22;
        const x = ((random(`x${i}`) * (W + len) + f * v) % (W + len)) - len;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              width: len,
              height: 1.5,
              background: `linear-gradient(90deg, transparent, rgba(145,201,255,${0.18 + random(`o${i}`) * 0.3}), transparent)`,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};

const WORDS = ['Schneller.', 'Effizienter.', 'Leichter.'];
export const SPEED_WORDS = [6, 36, 66]; // lokal, jeweils auf dem Schlag

const Speed: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const W = portrait ? 1080 : 1920;
  const H = portrait ? 1920 : 1080;
  // Die App springt auf, sobald „Schneller.“ steht.
  const open = ease(f, SPEED_WORDS[0], SPEED_WORDS[0] + 10, 0, 1, EXPO);
  const drift = ease(f, 0, 162, 0, 1, SOFT);
  const size = portrait ? 112 : 140;
  const words = (
    <div style={{ fontFamily: FONT, textAlign: portrait ? 'center' : 'left' }}>
      {WORDS.map((w, i) => (
        <div key={w} style={{ fontSize: size, fontWeight: 700, letterSpacing: '-0.045em', lineHeight: 1.02 }}>
          <Reveal at={SPEED_WORDS[i]} dur={12}>
            <span
              style={{
                background: 'linear-gradient(180deg, #ffffff 30%, #9fd0ff 120%)',
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
              }}
            >
              {w}
            </span>
          </Reveal>
        </div>
      ))}
    </div>
  );
  const sw = portrait ? 800 : 900;
  const app = (
    <div style={{ transform: `scale(${(0.6 + open * 0.4) * (1 + drift * 0.025)})`, opacity: ease(f, SPEED_WORDS[0], SPEED_WORDS[0] + 4), ...reflect(portrait, 70) }}>
      <Screen src="shots/01-modern-1920-home.png" w={sw} h={Math.round((sw * 1080) / 1920)} imgW={sw} focus={[0.5, 0.5]} radius={22} />
    </div>
  );
  const rust = portrait ? (
    <>
      <Reveal at={96} style={{ fontWeight: 700, color: C.text }}>
        Nativ gebaut mit <span style={{ color: C.accent }}>Rust</span>.
      </Reveal>
      <br />
      <Reveal at={100}>Für Windows, Android und iOS.</Reveal>
    </>
  ) : (
    <>
      <Reveal at={96} style={{ fontWeight: 700, color: C.text, marginRight: 14 }}>
        Nativ gebaut.
      </Reveal>
      <Reveal at={100}>
        Mit einem <span style={{ color: C.accent, fontWeight: 600 }}>Rust</span>-Kern für Windows, Android und iOS.
      </Reveal>
    </>
  );
  return (
    <AbsoluteFill>
      <Streaks W={W} H={H} />
      {portrait ? (
        <AbsoluteFill style={{ alignItems: 'center' }}>
          <div style={{ position: 'absolute', top: SAFE.top - 10 }}>{words}</div>
          <div style={{ position: 'absolute', top: 670 }}>{app}</div>
          <div style={{ position: 'absolute', top: 1122, left: 90, right: 90, textAlign: 'center', fontFamily: FONT, fontSize: 44, lineHeight: 1.15, color: C.sub }}>
            {rust}
          </div>
        </AbsoluteFill>
      ) : (
        <AbsoluteFill>
          <div style={{ position: 'absolute', left: 150, top: 300 }}>{words}</div>
          <div style={{ position: 'absolute', left: 870, top: 262 }}>{app}</div>
          <div style={{ position: 'absolute', bottom: 72, width: '100%', textAlign: 'center', fontFamily: FONT, fontSize: 48, color: C.sub }}>{rust}</div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

// ---------- 6 · Geräte ----------
const Bezel: React.FC<{ w: number; h: number; r: number; pad: number; children: React.ReactNode }> = ({ w, h, r, pad, children }) => (
  <div
    style={{
      width: w,
      height: h,
      borderRadius: r,
      padding: pad,
      background: 'linear-gradient(160deg, #2a3646, #0b1118 60%)',
      boxShadow: '0 50px 110px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.2), 0 0 0 1px rgba(255,255,255,0.06)',
      boxSizing: 'border-box',
    }}
  >
    <div style={{ width: '100%', height: '100%', borderRadius: Math.max(4, r - pad), overflow: 'hidden', position: 'relative' }}>{children}</div>
  </div>
);

const Fill: React.FC<{ src: string; pos?: string }> = ({ src, pos = 'center' }) => (
  <Img src={staticFile(src)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: pos, display: 'block' }} />
);

const TV: React.FC<{ w: number }> = ({ w }) => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
    <Bezel w={w} h={w * 0.5625 + 16} r={14} pad={8}>
      <Fill src="shots/05-classic-1920-home.png" />
    </Bezel>
    <div style={{ width: w * 0.06, height: w * 0.035, background: 'linear-gradient(#1a222d,#0c1117)' }} />
    <div style={{ width: w * 0.34, height: 10, borderRadius: 6, background: 'linear-gradient(#2b3644,#0c1117)', boxShadow: '0 20px 40px rgba(0,0,0,0.6)' }} />
  </div>
);

const Laptop: React.FC<{ w: number }> = ({ w }) => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
    <Bezel w={w} h={w * 0.64} r={18} pad={Math.max(9, w * 0.02)}>
      <Fill src="shots/01-modern-1920-home.png" />
    </Bezel>
    <div
      style={{
        width: w * 1.16,
        height: w * 0.035,
        borderRadius: `4px 4px ${w * 0.03}px ${w * 0.03}px`,
        background: 'linear-gradient(180deg, #8d99a8 0%, #4a5563 40%, #1b222c 100%)',
        boxShadow: '0 30px 60px rgba(0,0,0,0.6)',
      }}
    />
  </div>
);

const Phone: React.FC<{ w: number }> = ({ w }) => (
  <Bezel w={w} h={w * 0.48} r={w * 0.09} pad={w * 0.025}>
    <Fill src="shots/03-modern-1920-movies.png" pos="80% 40%" />
  </Bezel>
);

const PLATFORMS = ['Windows', 'Android', 'iPhone & iPad', 'Google TV', 'Fire TV', 'Samsung', 'LG'];

const Devices: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const tv = ease(f, 0, 24);
  const lap = ease(f, 8, 32);
  const ph = ease(f, 16, 40);
  const L = portrait
    ? { tv: [135, 470, 810], lap: [80, 790, 500], ph: [560, 900, 420] }
    : { tv: [470, 110, 980], lap: [150, 450, 660], ph: [1250, 560, 520] };
  const plat = ease(f, 30, 42);
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: L.tv[0], top: L.tv[1], opacity: tv, transform: `translateY(${(1 - tv) * 70}px) scale(${0.94 + tv * 0.06})` }}>
        <TV w={L.tv[2]} />
      </div>
      <div style={{ position: 'absolute', left: L.lap[0], top: L.lap[1], opacity: lap, transform: `translateX(${(1 - lap) * -220}px)` }}>
        <Laptop w={L.lap[2]} />
      </div>
      <div style={{ position: 'absolute', left: L.ph[0], top: L.ph[1], opacity: ph, transform: `translateX(${(1 - ph) * 220}px) rotate(${(1 - ph) * 5 - 2}deg)` }}>
        <Phone w={L.ph[2]} />
      </div>
      {portrait ? (
        <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center' }}>
          <div style={{ position: 'absolute', top: SAFE.top, width: '100%', fontSize: 112, fontWeight: 700, letterSpacing: '-0.035em' }}>
            <Reveal at={8}>Überall.</Reveal>
          </div>
          <div
            style={{
              position: 'absolute',
              top: 1120,
              left: 100,
              right: 100,
              fontSize: 40,
              fontWeight: 600,
              lineHeight: 1.25,
              color: C.sub,
              opacity: plat,
              transform: `translateY(${(1 - plat) * 16}px)`,
            }}
          >
            {PLATFORMS.slice(0, 4).join('  ·  ')}
            <br />
            {PLATFORMS.slice(4).join('  ·  ')}
          </div>
        </AbsoluteFill>
      ) : (
        <AbsoluteFill style={{ fontFamily: FONT, textAlign: 'center' }}>
          <div style={{ position: 'absolute', bottom: 72, width: '100%', fontSize: 46, color: C.sub, whiteSpace: 'pre' }}>
            <Reveal at={8} style={{ fontWeight: 700, color: C.text, marginRight: 22 }}>
              Überall.
            </Reveal>
            <span style={{ opacity: plat, display: 'inline-block', transform: `translateY(${(1 - plat) * 12}px)` }}>
              {PLATFORMS.join('  ·  ')}
            </span>
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

// ---------- 7 · Endkarte ----------
const End: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const pop = ease(f, 0, 16);
  const glow = ease(f, 6, 50);
  const fadeUp = (a: number) => ({ opacity: ease(f, a, a + 12), transform: `translateY(${(1 - ease(f, a, a + 16)) * 18}px)` });
  return (
    <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center', alignItems: 'center' }}>
      <div
        style={{
          position: 'absolute',
          top: portrait ? 330 : 205,
          left: 0,
          right: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <div style={{ transform: `scale(${0.85 + pop * 0.15})`, opacity: pop, filter: `drop-shadow(0 0 ${50 * glow}px rgba(145,201,255,${0.5 * glow}))` }}>
          <Logo size={portrait ? 170 : 150} draw={1} mark={1} />
        </div>
        <div style={{ marginTop: portrait ? 34 : 30, fontSize: portrait ? 120 : 118, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1 }}>
          <Reveal at={2}>Dado Player</Reveal>
        </div>
        <div style={{ marginTop: 18, fontSize: portrait ? 46 : 48, color: C.sub, lineHeight: 1.15 }}>
          <Reveal at={6}>Live-TV, Filme und Serien.</Reveal>
          {portrait ? <br /> : ' '}
          <Reveal at={8}>Einfach abspielen.</Reveal>
        </div>
        <div style={{ marginTop: portrait ? 34 : 30, fontSize: portrait ? 58 : 56, fontWeight: 700, color: C.accent, letterSpacing: '0.005em', ...fadeUp(10) }}>
          dadoplayer.netlify.app
        </div>
        <div
          style={{
            marginTop: portrait ? 30 : 28,
            padding: portrait ? '14px 30px' : '12px 30px',
            borderRadius: portrait ? 28 : 999,
            background: 'rgba(145,201,255,0.12)',
            border: '1px solid rgba(145,201,255,0.35)',
            fontSize: portrait ? 36 : 32,
            fontWeight: 600,
            lineHeight: 1.25,
            ...fadeUp(14),
          }}
        >
          Windows kostenlos
          {portrait ? <br /> : <span style={{ color: '#4f6b86' }}>{'  ·  '}</span>}
          Android und TV 7 Tage gratis testen
        </div>
        <div style={{ marginTop: portrait ? 30 : 30, fontSize: portrait ? 32 : 30, color: C.muted, lineHeight: 1.25, ...fadeUp(18) }}>
          Keine Sender enthalten.{portrait ? <br /> : ' '}Eigene M3U- oder Xtream-Quelle erforderlich.
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------- Film ----------
export const DadoFilm: React.FC<P> = ({ portrait }) => (
  <AbsoluteFill style={{ background: C.ink }}>
    <Backdrop portrait={portrait} />
    <Scene from={S.intro[0]} dur={S.intro[1]} fadeIn={false}>
      <Intro portrait={portrait} />
    </Scene>
    <Scene from={S.home[0]} dur={S.home[1]}>
      <Home portrait={portrait} />
    </Scene>
    <Scene from={S.live[0]} dur={S.live[1]}>
      <Live portrait={portrait} />
    </Scene>
    <Scene from={S.multi[0]} dur={S.multi[1]}>
      <Multi portrait={portrait} />
    </Scene>
    <Scene from={S.speed[0]} dur={S.speed[1]}>
      <Speed portrait={portrait} />
    </Scene>
    <Scene from={S.devices[0]} dur={S.devices[1]}>
      <Devices portrait={portrait} />
    </Scene>
    <Scene from={S.end[0]} dur={S.end[1]} hold>
      <End portrait={portrait} />
    </Scene>
    <Audio src={staticFile('audio/score.wav')} />
  </AbsoluteFill>
);
