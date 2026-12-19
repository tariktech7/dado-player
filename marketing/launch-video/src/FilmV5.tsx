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
  staticFile,
  useCurrentFrame,
} from 'remotion';

export const FPS = 30;
export const TOTAL = 885; // 29,5 s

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
// Schnittmitten bei 75, 195, 315, 435, 555, 675, 765 (Takt 120 BPM, ein Schlag = 15 Frames, Produktszene = 8 Schläge).
// Fokuswechsel meist alle zwei Schläge, damit jede Station lesbar steht.
// Jede Szene beginnt 6 Frames vor ihrem Schnitt und endet 6 Frames nach dem nächsten.
// Harte Schnitte auf dem Schlag, Überblendung nur aus dem Intro.
export const CUTS = [75, 195, 315, 435, 555, 675, 765];
const S = {
  intro: [0, 81],
  home: [69, 132],
  live: [189, 132],
  multi: [309, 132],
  speed: [429, 132],
  tv: [549, 132],
  devices: [669, 102],
  end: [759, 126],
} as const;

// Sichere Zone im Hochformat (Reels, TikTok, Shorts): Kernaussagen nur in y 300–1220.
const SAFE = { top: 300, bottom: 1220 };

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
type Cut = 'fade' | 'cut' | 'none';
const Scene: React.FC<{ from: number; dur: number; children: React.ReactNode; enter: Cut; exit: Cut }> = ({
  from,
  dur,
  children,
  enter,
  exit,
}) => (
  <Sequence from={from} durationInFrames={dur}>
    <SceneFx dur={dur} enter={enter} exit={exit}>
      {children}
    </SceneFx>
  </Sequence>
);

const SceneFx: React.FC<{ dur: number; enter: Cut; exit: Cut; children: React.ReactNode }> = ({ dur, enter, exit, children }) => {
  const f = useCurrentFrame();
  // Schnittmitte liegt bei lokal 6 bzw. dur - 6. Überblendung: nur 4 Frames Doppelbild.
  const inn = enter === 'none' ? 1 : enter === 'cut' ? (f >= 6 ? 1 : 0) : ease(f, 4, 12, 0, 1, SOFT);
  const out = exit === 'none' ? 0 : exit === 'cut' ? (f >= dur - 6 ? 1 : 0) : ease(f, dur - 12, dur - 4, 0, 1, SOFT);
  return (
    <AbsoluteFill style={{ opacity: Math.min(inn, 1 - out) }}>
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
const Caption: React.FC<P & { word: string; text: React.ReactNode; at?: number; textY?: number; size?: number }> = ({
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
        <div style={{ position: 'absolute', top: SAFE.top, left: 90, right: 110, fontSize: 112, fontWeight: 700, letterSpacing: '-0.035em', lineHeight: 1.05 }}>
          <Reveal at={at}>{word}</Reveal>
        </div>
        <div style={{ position: 'absolute', top: textY, left: 90, right: 110, fontSize: 50, lineHeight: 1.12, color: C.sub }}>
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
  const draw = ease(f, 0, 12, 0, 1, INOUT);
  const mark = 1;
  const pop = 1;
  const glow = ease(f, 0, 24);
  const drift = ease(f, 0, 81, 0, 1, SOFT);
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
        <div style={{ transform: `scale(${0.94 + ease(f, 0, 12) * 0.06})`, opacity: pop, filter: `drop-shadow(0 0 ${44 * glow}px rgba(145,201,255,${0.5 * glow}))` }}>
          <Logo size={portrait ? 210 : 180} draw={draw} mark={mark} />
        </div>
        <div style={{ marginTop: portrait ? 50 : 40, fontSize: portrait ? 124 : 132, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1, color: C.text }}>
          <Reveal at={2} dur={10}>Dado Player</Reveal>
        </div>
        <div style={{ marginTop: portrait ? 26 : 22, fontSize: portrait ? 56 : 54, color: C.sub, textAlign: 'center', lineHeight: 1.15 }}>
          <Reveal at={6} dur={12}>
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
const HOME_STEPS = [36, 51, 66]; // Fokus: Live-TV → Filme → Serien → zurück zu Live-TV
export const HOME_SELECT = 81; // lokaler Frame der Auswahl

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
  const ringOn = ease(f, 14, 22);
  const pulse = ease(f, HOME_SELECT, HOME_SELECT + 4) * (1 - ease(f, HOME_SELECT + 4, HOME_SELECT + 14));
  // Push in die Live-TV-Kachel
  const push = ease(f, HOME_SELECT + 4, 126, 0, 1, ACCEL);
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
          <div style={{ transform: `scale(${1 + push * (portrait ? 0.08 : 0.23)})`, transformOrigin: `${ox}px ${oy}px` }}>
            <Screen src="shots/05-classic-1920-home.png" w={w} h={h} imgW={imgW} focus={[0.5, 0.5]} glare={ease(f, 6, 60, 0, 1, INOUT)}>
              <FocusRing x={lerp(0)} y={lerp(1)} w={lerp(2)} h={lerp(3)} r={18} opacity={ringOn} pulse={pulse} />
            </Screen>
          </div>
        </div>
      </AbsoluteFill>
      <div style={{ opacity: 1 - ease(f, HOME_SELECT, HOME_SELECT + 16, 0, 1, SOFT) }}>
        <Caption portrait={portrait} word="Einfach." text={portrait ? <>Live-TV, Filme und Serien<br />aus deiner Playlist.</> : 'Live-TV, Filme und Serien aus deiner Playlist.'} at={8} textY={1055} />
      </div>
    </AbsoluteFill>
  );
};

// ---------- 3 · Live-TV: Umschalten wie per Tastendruck ----------
const ROW_Y = [182, 260, 338, 416];
const PREVIEW = ['shots/mv2.png', 'shots/mv3.png', 'shots/mv1.png', 'shots/mv4.png'];
const CHANNELS = ['Dado News 24', 'Stadt Nachrichten', 'Sport Eins', 'Arena Sport HD'];
export const LIVE_STEPS = [36, 66, 96];

const Live: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  // Ein Tastendruck: Rahmen, Vorschau und Titel wechseln auf demselben Frame.
  const idx = LIVE_STEPS.filter((st) => f >= st).length;
  const rowY = ROW_Y[idx];
  // Ganzer Screenshot, kein Ausschnitt
  const w = portrait ? 900 : 1400;
  const h = Math.round((w * 1080) / 1920);
  const imgW = w;
  const focus: [number, number] = [0.5, 0.5];
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: portrait ? 'flex-start' : 'center' }}>
        <div style={{ marginTop: portrait ? 500 : -60 }}>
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
                const on = i === idx ? 1 : 0;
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
                  fontSize: 28,
                  letterSpacing: '0.06em',
                }}
              >
                LIVE · DEMO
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

// ---------- 4 · Multiview: zwei Sender gleichzeitig ----------
// Fenster 0 ist die orange Vorschau aus der Live-Szene, Fenster 1 kommt dazu.
const MV_IMG = ['shots/mv4.png', 'shots/mv1.png'];
const MV_NAMES = ['Kanal Natur', 'Kanal Nord'];
export const MV_STEPS = [66, 96]; // Ton wechselt im Takt zwischen den Fenstern
const MV_FOCUS = 36; // Fokusrahmen erscheint
// Rechteck der Live-Vorschau am Ende der Live-Szene (x, y, Breite, Höhe)
const MV_FROM_L = [885, 225, 742, 417];
const MV_FROM_P = [446, 603, 519, 292];

const Multi: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const tw = portrait ? 640 : 840;
  const th = Math.round(tw * 0.5625);
  // 16:9 nebeneinander, 9:16 versetzt übereinander
  const cells = portrait
    ? [
        [90, 430],
        [1080 - 110 - tw, 430 + th + 24],
      ]
    : [
        [(1920 - tw * 2 - 40) / 2, 250],
        [(1920 - tw * 2 - 40) / 2 + tw + 40, 250],
      ];
  const step = MV_STEPS.filter((st) => f >= st).length;
  const focused = step % 2;
  const since = step === 0 ? f - MV_FOCUS : f - MV_STEPS[step - 1];
  const prev = step === 0 ? -1 : (step - 1) % 2;
  const showRing = ease(f, MV_FOCUS, MV_FOCUS + 6);
  const src = portrait ? MV_FROM_P : MV_FROM_L;
  return (
    <AbsoluteFill>
      {[0, 1].map((i) => {
        const [cx, cy] = cells[i];
        const fly = i === 0 ? ease(f, 6, 20, 0, 1, INOUT) : 1;
        const p = i === 1 ? ease(f, 12, 30, 0, 1, SOFT) : 1;
        const x = i === 0 ? src[0] + (cx - src[0]) * fly : cx + (1 - p) * (portrait ? 260 : 520);
        const y = i === 0 ? src[1] + (cy - src[1]) * fly : cy;
        const bw = i === 0 ? src[2] + (tw - src[2]) * fly : tw;
        const bh = i === 0 ? src[3] + (th - src[3]) * fly : th;
        const isOn = i === focused ? ease(since, 0, 4, 0, 1, INOUT) : i === prev ? 1 - ease(since, 0, 4, 0, 1, INOUT) : 0;
        const lit = 1 - ease(f, MV_FOCUS, MV_FOCUS + 4) * 0.32 * (1 - isOn);
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              width: bw,
              height: bh,
              opacity: i === 1 ? ease(f, 12, 18) : 1,
              transform: i === 1 ? `scale(${0.92 + p * 0.08})` : undefined,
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
              <Img src={staticFile(MV_IMG[i])} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.04 + f * 0.0003})` }} />
              <div
                style={{
                  position: 'absolute',
                  left: 18,
                  bottom: 14,
                  fontFamily: FONT,
                  fontSize: portrait ? 30 : 32,
                  fontWeight: 600,
                  color: '#fff',
                  textShadow: '0 2px 10px rgba(0,0,0,0.7)',
                  opacity: ease(f, 22, 34),
                }}
              >
                {MV_NAMES[i]}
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
            {(since >= 2 ? i === focused : i === prev) && f >= MV_FOCUS ? (
              <div
                style={{
                  position: 'absolute',
                  right: 16,
                  top: 14,
                  width: 58,
                  height: 58,
                  borderRadius: 29,
                  background: 'rgba(7,17,29,0.78)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: showRing,
                }}
              >
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 5 6 9H2v6h4l5 4V5z" fill="#fff" />
                  <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                  <path d="M18.5 5.5a9 9 0 0 1 0 13" />
                </svg>
              </div>
            ) : null}
          </div>
        );
      })}
      <Caption
        portrait={portrait}
        word="Mehr im Blick."
        text={
          portrait ? (
            <>
              Zwei Sender gleichzeitig.
              <br />
              <span style={{ color: C.muted }}>Ton per Fokus. Je nach Gerät.</span>
            </>
          ) : (
            <>
              Zwei Sender gleichzeitig. <span style={{ color: C.muted }}>Ton per Fokus. Je nach Gerät.</span>
            </>
          )
        }
        at={18}
        textY={1150}
      />
    </AbsoluteFill>
  );
};

// ---------- 5 · Tempo: zwei Wörter, eine Bedienhandlung ----------
const WORDS = ['Schneller.', 'Effizienter.'];
export const SPEED_WORDS = [6, 36]; // lokal, jeweils auf dem Schlag (absolut 435 und 465)
const FILME_ITEM = [44, 262, 312, 68]; // Seitenleiste „Filme“ in 01-modern-1920-home.png
export const POSTER_STEPS = [66, 96]; // Fokus springt im Takt durch die erste Posterreihe
const POSTER = (k: number) => [738 + k * 194, 168, 183, 294];

const Speed: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const switched = f >= SPEED_WORDS[1];
  const ring = ease(f, 18, 24);
  const size = portrait ? 120 : 150;
  const words = (
    <div style={{ fontFamily: FONT, textAlign: portrait ? 'center' : 'left' }}>
      {WORDS.map((w, i) => (
        <div key={w} style={{ fontSize: size, fontWeight: 700, letterSpacing: '-0.045em', lineHeight: 1.02 }}>
          <Reveal at={SPEED_WORDS[i]} dur={12}>
            <span style={{ background: 'linear-gradient(180deg, #ffffff 30%, #9fd0ff 120%)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              {w}
            </span>
          </Reveal>
        </div>
      ))}
    </div>
  );
  const sw = portrait ? 880 : 960;
  const app = (
    <div style={{ transform: `scale(${1 + ease(f, 40, 132, 0, 0.025, SOFT)})` }}>
      <Screen
        src={switched ? 'shots/03-modern-1920-movies.png' : 'shots/01-modern-1920-home.png'}
        w={sw}
        h={Math.round((sw * 1080) / 1920)}
        imgW={sw}
        focus={[0.5, 0.5]}
        radius={22}
      >
        {!switched ? <FocusRing x={FILME_ITEM[0]} y={FILME_ITEM[1]} w={FILME_ITEM[2]} h={FILME_ITEM[3]} r={12} opacity={ring} /> : null}
        {f >= POSTER_STEPS[0] ? (
          (() => {
            const k = POSTER_STEPS.filter((st) => f >= st).length - 1;
            const [x, y, w, h] = POSTER(k);
            return <FocusRing x={x} y={y} w={w} h={h} r={12} />;
          })()
        ) : null}
      </Screen>
    </div>
  );
  const rust = portrait ? (
    <>
      <Reveal at={56} style={{ fontWeight: 700, color: C.text }}>
        Nativ gebaut mit <span style={{ color: C.accent }}>Rust</span>.
      </Reveal>
      <br />
      <Reveal at={60}>Für Windows, Android und iOS.</Reveal>
    </>
  ) : (
    <>
      <Reveal at={56} style={{ fontWeight: 700, color: C.text, marginRight: 14 }}>
        Nativ gebaut.
      </Reveal>
      <Reveal at={60}>
        Mit einem <span style={{ color: C.accent, fontWeight: 600 }}>Rust</span>-Kern für Windows, Android und iOS.
      </Reveal>
    </>
  );
  return portrait ? (
    <AbsoluteFill style={{ alignItems: 'center' }}>
      <div style={{ position: 'absolute', top: SAFE.top }}>{words}</div>
      <div style={{ position: 'absolute', top: 590 }}>{app}</div>
      <div style={{ position: 'absolute', top: 1100, left: 90, right: 110, textAlign: 'center', fontFamily: FONT, fontSize: 46, lineHeight: 1.15, color: C.sub }}>
        {rust}
      </div>
    </AbsoluteFill>
  ) : (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: 140, top: 330 }}>{words}</div>
      <div style={{ position: 'absolute', left: 820, top: 250 }}>{app}</div>
      <div style={{ position: 'absolute', bottom: 72, width: '100%', textAlign: 'center', fontFamily: FONT, fontSize: 52, color: C.sub }}>{rust}</div>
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

const TV: React.FC<{ w: number; src?: string }> = ({ w, src = 'shots/tv-home.png' }) => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
    <Bezel w={w} h={(w - 16) * 0.5625 + 16} r={14} pad={8}>
      <Fill src={src} />
    </Bezel>
    <div style={{ width: w * 0.06, height: w * 0.035, background: 'linear-gradient(#1a222d,#0c1117)' }} />
    <div style={{ width: w * 0.34, height: 10, borderRadius: 6, background: 'linear-gradient(#2b3644,#0c1117)', boxShadow: '0 20px 40px rgba(0,0,0,0.6)' }} />
  </div>
);

const Laptop: React.FC<{ w: number }> = ({ w }) => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
    <Bezel w={w} h={(w - 2 * Math.max(9, w * 0.02)) * 0.5625 + 2 * Math.max(9, w * 0.02)} r={18} pad={Math.max(9, w * 0.02)}>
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
  <Bezel w={w} h={w * 0.525} r={w * 0.09} pad={w * 0.025}>
    <Fill src="shots/phone-home.png" />
  </Bezel>
);

const PLATFORMS = ['Windows', 'Android', 'iPhone & iPad', 'Google TV', 'Fire TV', 'Samsung', 'LG'];

const Devices: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const tv = ease(f, 6, 22, 0, 1, SOFT);
  const lap = ease(f, 12, 30);
  const ph = ease(f, 16, 34);
  const L = portrait
    ? { tv: [135, 470, 810], lap: [126, 777, 460], ph: [575, 880, 360] }
    : { tv: [470, 110, 980], lap: [150, 450, 660], ph: [1250, 560, 520] };
  const plat = ease(f, 28, 40);
  const t0 = TV_SOLO(!!portrait);
  const tvAt = (i: number) => t0[i] + (L.tv[i] - t0[i]) * tv;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: tvAt(0), top: tvAt(1) }}>
        <TV w={tvAt(2)} src={TV_SCREENS[2]} />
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
              top: 1100,
              left: 90,
              right: 110,
              fontSize: 42,
              fontWeight: 600,
              lineHeight: 1.15,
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

// ---------- 6b · Smart-TV ----------
export const TV_STEPS = [51, 96]; // lokal: Startseite → Filme → Serie, jeweils auf dem Schlag
const TV_SCREENS = ['shots/tv-home.png', 'shots/tv-movies.png', 'shots/tv-series.png'];
// Fernseher allein (x, y, Breite); die Geräteszene übernimmt ihn von hier
const TV_SOLO = (portrait: boolean) => (portrait ? [90, 520, 900] : [340, 96, 1240]);
const TV_BRANDS = 'Samsung, LG, Google TV und Fire TV.';

const SmartTV: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const k = TV_STEPS.filter((st) => f >= st).length;
  const t = TV_SOLO(portrait);
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: t[0], top: t[1] }}>
        <TV w={t[2]} src={TV_SCREENS[k]} />
      </div>
      <Caption portrait={portrait} word="Am Fernseher." text={TV_BRANDS} at={8} textY={1110} />
    </AbsoluteFill>
  );
};

// ---------- 7 · Endkarte ----------
const End: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const pop = ease(f, 6, 12);
  const on = f >= 6 ? 1 : 0;
  const glow = ease(f, 6, 32);
  const fadeUp = (_a: number) => ({ opacity: on, transform: `translateY(${(1 - ease(f, 6, 12, 0, 1, SOFT)) * 8}px)` });
  return (
    <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center', alignItems: 'center' }}>
      <div style={{ position: 'absolute', top: portrait ? 320 : 180, left: portrait ? 90 : 0, right: portrait ? 110 : 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ transform: `scale(${0.96 + pop * 0.04})`, opacity: on, filter: `drop-shadow(0 0 ${50 * glow}px rgba(145,201,255,${0.5 * glow}))` }}>
          <Logo size={portrait ? 160 : 140} draw={1} mark={1} />
        </div>
        <div style={{ marginTop: 26, fontSize: portrait ? 116 : 116, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1 }}>
          Dado Player
        </div>
        <div style={{ marginTop: 16, fontSize: portrait ? 46 : 48, color: C.sub, lineHeight: 1.15, ...fadeUp(6) }}>
          Live-TV, Filme und Serien.{portrait ? <br /> : ' '}Einfach abspielen.
        </div>
        <div style={{ marginTop: portrait ? 30 : 26, fontSize: portrait ? 60 : 56, fontWeight: 700, color: C.accent, ...fadeUp(8) }}>dadoplayer.netlify.app</div>
        <div
          style={{
            marginTop: portrait ? 28 : 26,
            padding: portrait ? '14px 30px' : '12px 32px',
            borderRadius: portrait ? 28 : 999,
            background: 'rgba(145,201,255,0.12)',
            border: '1px solid rgba(145,201,255,0.35)',
            fontSize: portrait ? 44 : 40,
            fontWeight: 600,
            lineHeight: 1.25,
            ...fadeUp(8),
          }}
        >
          7 Tage kostenlos testen
        </div>
        <div style={{ marginTop: portrait ? 28 : 24, fontSize: portrait ? 40 : 36, color: C.sub, lineHeight: 1.2, ...fadeUp(8) }}>
          Keine Sender enthalten.{portrait ? <br /> : ' '}Eigene Playlist erforderlich.
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------- Film ----------
export const DadoFilmV5: React.FC<P> = ({ portrait }) => (
  <AbsoluteFill style={{ background: C.ink }}>
    <Backdrop portrait={portrait} />
    <Scene from={S.intro[0]} dur={S.intro[1]} enter="none" exit="fade">
      <Intro portrait={portrait} />
    </Scene>
    <Scene from={S.home[0]} dur={S.home[1]} enter="fade" exit="cut">
      <Home portrait={portrait} />
    </Scene>
    <Scene from={S.live[0]} dur={S.live[1]} enter="cut" exit="cut">
      <Live portrait={portrait} />
    </Scene>
    <Scene from={S.multi[0]} dur={S.multi[1]} enter="cut" exit="cut">
      <Multi portrait={portrait} />
    </Scene>
    <Scene from={S.speed[0]} dur={S.speed[1]} enter="cut" exit="cut">
      <Speed portrait={portrait} />
    </Scene>
    <Scene from={S.tv[0]} dur={S.tv[1]} enter="cut" exit="cut">
      <SmartTV portrait={portrait} />
    </Scene>
    <Scene from={S.devices[0]} dur={S.devices[1]} enter="cut" exit="cut">
      <Devices portrait={portrait} />
    </Scene>
    <Scene from={S.end[0]} dur={S.end[1]} enter="cut" exit="none">
      <End portrait={portrait} />
    </Scene>
    <Audio src={staticFile('audio/score.wav')} />
  </AbsoluteFill>
);
