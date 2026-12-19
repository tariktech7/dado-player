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

// Fassung v6 nach dem gemeinsamen Plan in notes/storyboard-v6.md.
// 29,5 s, 120 BPM (ein Schlag = 15 Frames), alle Schnitte hart und auf dem Schlag.
export const FPS = 30;
export const TOTAL = 885;
export const CUTS = [60, 165, 270, 375, 510, 630, 765];
const S = {
  intro: [0, 60],
  library: [60, 105],
  live: [165, 105],
  multi: [270, 105],
  style: [375, 135],
  speed: [510, 120],
  tv: [630, 135],
  end: [765, 120],
} as const;

// ---------- Marke ----------
const C = {
  ink: '#07111d',
  navy: '#12283f',
  accent: '#91c9ff',
  text: '#edf4ff',
  sub: '#c4d4e4',
  muted: '#8fa7bf',
  live: 'rgba(220,40,60,0.95)',
};
const FONT = "'Source Sans 3', 'Segoe UI', sans-serif";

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
const ease = (f: number, a: number, b: number, from = 0, to = 1, e = EXPO) =>
  interpolate(f, [a, b], [from, to], { easing: e, extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixBox = (a: number[], b: number[], t: number) => a.map((v, i) => mix(v, b[i], t));

type P = { portrait: boolean };

// ---------- Raster ----------
// 16:9: Screen 1248 breit, mittig. 9:16: Headline ab y 300, Screen 904 breit ab y 480, Text ab y 1030.
const HEAD_Y = 300;
const shotBox = (portrait: boolean) => (portrait ? [88, 480, 904] : [336, 110, 1248]);
const TEXT_Y = 1030;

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

// Text, der hinter einer Zeilenmaske hochfährt.
const Reveal: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties; dur?: number }> = ({
  at,
  children,
  style,
  dur = 8,
}) => {
  const f = useCurrentFrame();
  const p = ease(f, at, at + Math.min(dur, 8));
  return (
    <span style={{ display: 'inline-block', verticalAlign: 'bottom', ...style }}>
      <span style={{ display: 'inline-block', transform: `translateY(${(1 - p) * 14}px)`, opacity: p }}>
        {children}
      </span>
    </span>
  );
};

// Ein ganzer Screenshot im 16:9-Fenster. Kinder liegen in nativen 1920×1080-Koordinaten.
const Shot: React.FC<{
  src: string;
  x: number;
  y: number;
  w: number;
  children?: React.ReactNode;
  style?: React.CSSProperties;
  radius?: number;
}> = ({ src, x, y, w, children, style, radius = 22 }) => {
  const s = w / 1920;
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: w,
        height: w * 0.5625,
        borderRadius: radius,
        overflow: 'hidden',
        background: C.navy,
        boxShadow: '0 60px 130px rgba(0,0,0,0.6), 0 0 0 1.5px rgba(145,201,255,0.28), 0 0 110px rgba(80,150,220,0.16)',
        ...style,
      }}
    >
      <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, transform: `scale(${s})`, transformOrigin: '0 0' }}>
        <Img src={staticFile(src)} style={{ width: 1920, height: 1080, display: 'block' }} />
        {children}
      </div>
    </div>
  );
};

const FocusRing: React.FC<{ box: number[]; r?: number; opacity?: number; pulse?: number; width?: number }> = ({
  box,
  r = 18,
  opacity = 1,
  pulse = 0,
  width = 6,
}) => (
  <div
    style={{
      position: 'absolute',
      left: box[0] - 8,
      top: box[1] - 8,
      width: box[2] + 16,
      height: box[3] + 16,
      borderRadius: r + 6,
      border: `${width}px solid #ffffff`,
      boxShadow: `0 0 ${40 + pulse * 50}px rgba(145,201,255,${0.7 + pulse * 0.3}), inset 0 0 0 999px rgba(255,255,255,${0.04 + pulse * 0.14})`,
      opacity,
    }}
  />
);

// Untertitel. 16:9: eine Zeile unten, optional Hinweis darunter. 9:16: Headline oben, Erklärung unter dem Bild.
const Caption: React.FC<
  P & {
    word: React.ReactNode;
    text?: React.ReactNode;
    note?: React.ReactNode;
    at?: number;
    textAt?: number;
    textY?: number;
    badge?: React.ReactNode;
  }
> = ({ portrait, word, text, note, at = 2, textAt, textY = TEXT_Y, badge }) => {
  const ta = textAt ?? at + 2;
  if (portrait) {
    return (
      <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center' }}>
        <div style={{ position: 'absolute', top: HEAD_Y, left: 80, right: 100, fontSize: 112, fontWeight: 700, letterSpacing: '-0.035em', lineHeight: 1.05 }}>
          <Reveal at={at}>{word}</Reveal>
        </div>
        {text ? (
          <div style={{ position: 'absolute', top: textY, left: 80, right: 100, fontSize: 50, lineHeight: 1.14, color: C.sub }}>
            {badge ? <div style={{ marginBottom: 14 }}>{badge}</div> : null}
            <Reveal at={ta}>{text}</Reveal>
          </div>
        ) : null}
        {note ? (
          <div style={{ position: 'absolute', top: textY + 132, left: 80, right: 100, fontSize: 42, lineHeight: 1.15, color: C.sub }}>
            <Reveal at={ta}>{note}</Reveal>
          </div>
        ) : null}
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center' }}>
      <div style={{ position: 'absolute', bottom: note ? 118 : 84, width: '100%', fontSize: 52, letterSpacing: '-0.01em', whiteSpace: 'pre' }}>
        <Reveal at={at} style={{ fontWeight: 700, marginRight: 18 }}>
          {word}
        </Reveal>
        {badge ? <span style={{ marginRight: 18, display: 'inline-block', verticalAlign: 'middle', position: 'relative', top: -6 }}>{badge}</span> : null}
        {text ? (
          <Reveal at={ta} style={{ color: C.sub }}>
            {text}
          </Reveal>
        ) : null}
      </div>
      {note ? (
        <div style={{ position: 'absolute', bottom: 50, width: '100%', fontSize: 40, color: C.sub }}>
          <Reveal at={ta}>{note}</Reveal>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const LiveBadge: React.FC<{ size: number }> = ({ size }) => (
  <span
    style={{
      display: 'inline-block',
      padding: `${size * 0.18}px ${size * 0.5}px`,
      borderRadius: size * 0.35,
      background: C.live,
      color: '#fff',
      fontFamily: FONT,
      fontWeight: 700,
      fontSize: size,
      letterSpacing: '0.08em',
      lineHeight: 1.1,
    }}
  >
    LIVE · DEMO
  </span>
);

const Logo: React.FC<{ size: number; draw: number }> = ({ size, draw }) => (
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
    <path d="M44 39 Q44 35 48 37 L83 57 Q95 64 83 71 L48 91 Q44 93 44 88 Z" fill="none" stroke={C.text} strokeWidth="8" strokeLinejoin="round" />
    <path d="M51 55 H72 L54 78" fill="none" stroke={C.accent} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Speaker: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 5 6 9H2v6h4l5 4V5z" fill="#fff" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    <path d="M18.5 5.5a9 9 0 0 1 0 13" />
  </svg>
);

// ---------- Geräte ----------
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

const Fill: React.FC<{ src: string }> = ({ src }) => (
  <Img src={staticFile(src)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
);

// Fernseher: Displayfläche genau 16:9, Kinder in nativen Koordinaten.
const TV: React.FC<{ w: number; src: string; children?: React.ReactNode }> = ({ w, src, children }) => {
  const inner = w - 16;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Bezel w={w} h={inner * 0.5625 + 16} r={14} pad={8}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, transform: `scale(${inner / 1920})`, transformOrigin: '0 0' }}>
          <Img src={staticFile(src)} style={{ width: 1920, height: 1080, display: 'block' }} />
          {children}
        </div>
      </Bezel>
      <div style={{ width: w * 0.06, height: w * 0.035, background: 'linear-gradient(#1a222d,#0c1117)' }} />
      <div style={{ width: w * 0.34, height: 10, borderRadius: 6, background: 'linear-gradient(#2b3644,#0c1117)', boxShadow: '0 20px 40px rgba(0,0,0,0.6)' }} />
    </div>
  );
};

const Laptop: React.FC<{ w: number }> = ({ w }) => {
  const pad = Math.max(9, w * 0.02);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Bezel w={w} h={(w - 2 * pad) * 0.5625 + 2 * pad} r={18} pad={pad}>
        <Fill src="shots/classic-home.png" />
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
};

// Android-Handy quer, Display im nativen 2:1-Format.
const Phone: React.FC<{ w: number }> = ({ w }) => {
  const pad = w * 0.025;
  return (
    <Bezel w={w} h={(w - 2 * pad) / 2 + 2 * pad} r={w * 0.08} pad={pad}>
      <Fill src="shots/phone-home.png" />
    </Bezel>
  );
};

// Auftritt eines Screens auf dem Schnitt: steht sofort, setzt sich in 16 Frames.
const settle = (f: number): React.CSSProperties => ({ transform: `translateY(${(1 - ease(f, 0, 16)) * 26}px)` });

// ---------- 1 · Marke ----------
const Intro: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const draw = ease(f, 0, 12, 0, 1, INOUT);
  const glow = ease(f, 6, 40);
  return (
    <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center' }}>
      <div
        style={{
          position: 'absolute',
          top: portrait ? 560 : 300,
          left: 60,
          right: 60,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          transform: `scale(${0.985 + ease(f, 0, 60, 0, 0.015, SOFT)})`,
        }}
      >
        <div style={{ filter: `drop-shadow(0 0 ${46 * glow}px rgba(145,201,255,${0.45 * glow}))` }}>
          <Logo size={portrait ? 168 : 150} draw={draw} />
        </div>
        <div style={{ marginTop: 28, fontSize: portrait ? 120 : 118, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1 }}>
          Dado Player
        </div>
        <div style={{ marginTop: 22, fontSize: portrait ? 52 : 50, color: C.sub }}>
          <Reveal at={15}>
            Für deine eigene <span style={{ color: C.accent, fontWeight: 600 }}>TV-Playlist</span>.
          </Reveal>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------- 2 · Bibliothek ----------
// Klassische Windows-Startseite (Badge und Versionszeile retuschiert).
const HOME_TILES = [
  [88, 240, 602, 530],
  [727, 240, 533, 530],
  [1297, 240, 533, 530],
];
export const LIB_MOVE = 30;
export const LIB_SELECT = 90;
const Library: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const [x, y, w] = shotBox(portrait);
  const go = ease(f, LIB_MOVE, LIB_MOVE + 12, 0, 1, INOUT);
  const box = mixBox(HOME_TILES[1], HOME_TILES[0], go);
  const pulse = ease(f, LIB_SELECT, LIB_SELECT + 4) * (1 - ease(f, LIB_SELECT + 4, LIB_SELECT + 14));
  return (
    <AbsoluteFill>
      <div style={settle(f)}>
        <Shot src="shots/classic-home.png" x={x} y={y} w={w}>
          <FocusRing box={box} r={20} opacity={ease(f, 2, 8)} pulse={pulse} />
        </Shot>
      </div>
      <Caption
        portrait={portrait}
        word="Einfach."
        text={
          portrait ? (
            <>
              Live-TV, Filme und Serien
              <br />
              aus deiner Playlist.
            </>
          ) : (
            'Live-TV, Filme und Serien aus deiner Playlist.'
          )
        }
        note="Keine Sender enthalten."
        at={0}
        textAt={2}
      />
    </AbsoluteFill>
  );
};

// ---------- 3 · Live-TV ----------
// classic-live-clean.png: Senderliste ohne eingebrannten Fokus. Zeilen in nativen Koordinaten.
const ROW = (k: number) => [465, 202 + k * 78, 684, 68];
const PREVIEW = [1184, 188, 700, 394];
export const LIVE_SWITCH = 45;
type Channel = { name: string; now: string; art: string; epg: string[][] };
const CHANNELS: Channel[] = [
  {
    name: 'Dado News 24',
    now: 'Abendjournal',
    art: 'shots/mv2.png',
    epg: [
      ['17:49 – 18:29', 'Abendjournal', 'Aktuelle Themen des Tages, kompakt erklärt.'],
      ['18:29 – 19:09', 'Wetter & Verkehr', 'Die Aussichten für morgen.'],
      ['19:09 – 19:49', 'Spätausgabe', 'Der Tag im Überblick.'],
    ],
  },
  {
    name: 'Arena Sport HD',
    now: 'Fußball live',
    art: 'shots/mv4.png',
    epg: [
      ['17:45 – 19:45', 'Fußball live', 'Das Spitzenspiel des Abends.'],
      ['19:45 – 20:30', 'Sportschau kompakt', 'Alle Tore, alle Höhepunkte.'],
      ['20:30 – 21:15', 'Sport am Abend', 'Stimmen und Analysen.'],
    ],
  },
];

// Programmfeld des gewählten Senders, im Stil der App nachgesetzt.
const Epg: React.FC<{ ch: Channel }> = ({ ch }) => (
  <div style={{ position: 'absolute', left: 1176, top: 646, width: 712, height: 404, background: '#1f3551', overflow: 'hidden', fontFamily: FONT }}>
    <div style={{ position: 'absolute', left: 9, top: 12, fontSize: 31, fontWeight: 700, color: '#f4f8ff' }}>{ch.name}</div>
    {ch.epg.map(([time, title, desc], i) => (
      <div
        key={title}
        style={{
          position: 'absolute',
          left: 8,
          top: 64 + i * 112,
          width: 690,
          height: 104,
          borderRadius: 8,
          background: '#224462',
          boxShadow: 'inset 0 -1px 0 rgba(145,201,255,0.25)',
          paddingLeft: 12,
          boxSizing: 'border-box',
        }}
      >
        <div style={{ marginTop: 6, fontSize: 20, color: '#8fc3f5' }}>{time}</div>
        <div style={{ marginTop: 2, fontSize: 27, fontWeight: 700, color: '#f4f8ff' }}>{title}</div>
        <div style={{ marginTop: 2, fontSize: 22, color: '#c9d6e3' }}>{desc}</div>
      </div>
    ))}
  </div>
);

const Live: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const [x, y, w] = shotBox(portrait);
  const ch = CHANNELS[f >= LIVE_SWITCH ? 1 : 0];
  const land = f >= LIVE_SWITCH ? 1 : 0;
  return (
    <AbsoluteFill>
      <div style={settle(f)}>
        <Shot src="shots/classic-live-clean.png" x={x} y={y} w={w}>
          <div style={{ position: 'absolute', left: PREVIEW[0], top: PREVIEW[1], width: PREVIEW[2], height: PREVIEW[3], overflow: 'hidden', background: '#000' }}>
            <Img src={staticFile(ch.art)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.03)' }} />
          </div>
          <Epg ch={ch} />
          <FocusRing box={mixBox(ROW(0), ROW(1), land)} r={14} opacity={ease(f, 2, 8)} />
        </Shot>
      </div>
      <Caption
        portrait={portrait}
        word="Live-TV."
        badge={portrait ? <LiveBadge size={34} /> : <LiveBadge size={28} />}
        text={
          portrait ? (
            <>
              <span style={{ color: C.text, fontWeight: 700 }}>{ch.name}</span>
              <br />
              Jetzt: {ch.now}
            </>
          ) : (
            <>
              <span style={{ color: C.text, fontWeight: 600 }}>{ch.name}</span> · Jetzt: {ch.now}
            </>
          )
        }
        at={0}
        textAt={0}
      />
    </AbsoluteFill>
  );
};

// ---------- 4 · Zwei Sender ----------
// Die Vorschau aus Live-TV (Arena Sport HD) wird Fenster 1, Dado News 24 kommt als Fenster 2 dazu.
export const MV_SECOND = 15;
export const MV_SWITCH = 60;
const Multi: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const [sx, sy, sw] = shotBox(portrait);
  const s = sw / 1920;
  const from = [sx + PREVIEW[0] * s, sy + PREVIEW[1] * s, PREVIEW[2] * s, PREVIEW[3] * s];
  const W = portrait ? 580 : 840;
  const H = W * 0.5625;
  const cells = portrait
    ? [
        [(1080 - W) / 2 - 10, 562],
        [(1080 - W) / 2 - 10, 562 + H + 22],
      ]
    : [
        [(1920 - 2 * W - 40) / 2, 200],
        [(1920 - 2 * W - 40) / 2 + W + 40, 200],
      ];
  const fly = ease(f, 0, 15, 0, 1, INOUT);
  const second = ease(f, MV_SECOND, MV_SECOND + 12, 0, 1, EXPO);
  const sw2 = f >= MV_SWITCH ? 1 : 0;
  const active = f >= MV_SWITCH ? 1 : 0;
  const ringOn = ease(f, 18, 24);
  const tiles = [
    { art: 'shots/mv4.png', name: 'Arena Sport HD' },
    { art: 'shots/mv2.png', name: 'Dado News 24' },
  ];
  return (
    <AbsoluteFill>
      {tiles.map((t, i) => {
        const box = i === 0 ? mixBox(from, [cells[0][0], cells[0][1], W, H], fly) : [cells[1][0], cells[1][1], W, H];
        const on = i === 0 ? 1 - sw2 : sw2;
        const lit = 1 - 0.3 * ringOn * (1 - on);
        const nameIn = i === 0 ? ease(f, 6, 14) : second;
        return (
          <div
            key={t.name}
            style={{
              position: 'absolute',
              left: box[0],
              top: box[1],
              width: box[2],
              height: box[3],
              opacity: i === 1 ? second : 1,
              transform: i === 1 ? `scale(${0.96 + 0.04 * second})` : undefined,
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: i === 0 ? 18 * fly : 18,
                overflow: 'hidden',
                filter: `brightness(${lit})`,
                boxShadow: '0 40px 90px rgba(0,0,0,0.55), 0 0 0 1px rgba(145,201,255,0.2)',
              }}
            >
              <Img src={staticFile(t.art)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.03)' }} />
              {portrait ? (
                <div
                  style={{
                    position: 'absolute',
                    left: 20,
                    bottom: 14,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    fontFamily: FONT,
                    fontSize: 38,
                    fontWeight: 700,
                    color: '#fff',
                    textShadow: '0 2px 12px rgba(0,0,0,0.8)',
                    opacity: nameIn,
                  }}
                >
                  {active === i && f >= 18 ? <Speaker size={36} /> : null}
                  {t.name}
                </div>
              ) : null}
              {portrait && i === 0 ? (
                <div style={{ position: 'absolute', right: 16, top: 16 }}>
                  <LiveBadge size={26} />
                </div>
              ) : null}
            </div>
            <div
              style={{
                position: 'absolute',
                inset: -8,
                borderRadius: 25,
                border: '6px solid #ffffff',
                boxShadow: '0 0 40px rgba(145,201,255,0.85)',
                opacity: on * ringOn,
              }}
            />
            {!portrait ? (
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: H + 26,
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: 14,
                  fontFamily: FONT,
                  fontSize: 38,
                  fontWeight: 600,
                  color: active === i ? C.text : C.muted,
                  opacity: nameIn,
                }}
              >
                {active === i && f >= 18 ? <Speaker size={34} /> : null}
                {t.name}
              </div>
            ) : null}
          </div>
        );
      })}
      <Caption
        portrait={portrait}
        word="Mehr im Blick."
        text={
          <>
            Bis zu zwei Sender gleichzeitig.{portrait ? <br /> : ' '}
            <span style={{ color: C.muted }}>Je nach Gerät.</span>
          </>
        }
        at={0}
        textAt={0}
        textY={426}
        badge={portrait ? undefined : <LiveBadge size={28} />}
      />
    </AbsoluteFill>
  );
};

// ---------- 5 · Dein Stil ----------
// Klassisch steht allein, fährt dann als Ganzes zur Seite, Modern kommt als ganzer Screen dazu.
export const STYLE_MOVE = 30;
const Style: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const solo = shotBox(portrait);
  const W = portrait ? 640 : 860;
  const H = W * 0.5625;
  const pair = portrait
    ? [
        [(1080 - W) / 2 - 10, 486],
        [(1080 - W) / 2 - 10, 486 + H + 64],
      ]
    : [
        [(1920 - 2 * W - 44) / 2, 230],
        [(1920 - 2 * W - 44) / 2 + W + 44, 230],
      ];
  // Klassisch fährt zuerst auf seinen Platz, Modern kommt erst danach: keine Überdeckung.
  const move = ease(f, STYLE_MOVE, STYLE_MOVE + 12, 0, 1, INOUT);
  const inn = ease(f, STYLE_MOVE + 10, STYLE_MOVE + 22, 0, 1, EXPO);
  const cl = mixBox(solo, [pair[0][0], pair[0][1], W], move);
  const labelStyle = (o: number): React.CSSProperties => ({
    position: 'absolute',
    fontFamily: FONT,
    fontSize: portrait ? 50 : 42,
    fontWeight: 700,
    color: C.text,
    opacity: o,
    letterSpacing: '-0.01em',
  });
  const label = (text: string, i: number, o: number) =>
    portrait ? (
      <div
        style={{
          ...labelStyle(o),
          fontSize: 34,
          left: pair[i][0] + 4,
          top: pair[i][1] - 52,
        }}
      >
        {text}
      </div>
    ) : (
      <div style={{ ...labelStyle(o), left: pair[i][0], width: W, top: pair[i][1] + H + 30, textAlign: 'center' }}>{text}</div>
    );
  return (
    <AbsoluteFill>
      <div style={settle(f)}>
        <Shot src="shots/classic-home.png" x={cl[0]} y={cl[1]} w={cl[2]} />
        <Shot
          src="shots/01-modern-1920-home.png"
          x={pair[1][0] + (portrait ? 0 : (1 - inn) * 60)}
          y={pair[1][1] + (portrait ? (1 - inn) * 50 : 0)}
          w={W}
          style={{ opacity: inn }}
        />
      </div>
      {label('Klassisch', 0, ease(f, STYLE_MOVE + 10, STYLE_MOVE + 18))}
      {label('Modern', 1, ease(f, STYLE_MOVE + 14, STYLE_MOVE + 22))}
      <Caption
        portrait={portrait}
        word="Dein Stil."
        text={portrait ? undefined : 'Wie es dir gefällt.'}
        at={0}
        textAt={2}
        textY={426}
      />
    </AbsoluteFill>
  );
};

// ---------- 6 · Schneller. Effizienter. ----------
export const SPEED_OPEN = 45;
const FIRST_POSTER = [518, 195, 180, 326];
const Speed: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const open = f >= SPEED_OPEN;
  const pulse = ease(f, SPEED_OPEN - 8, SPEED_OPEN - 4) * (1 - ease(f, SPEED_OPEN - 4, SPEED_OPEN));
  const sw = portrait ? 904 : 1040;
  const sx = portrait ? 88 : 800;
  const sy = portrait ? 570 : 230;
  return (
    <AbsoluteFill style={{ color: C.text }}>
      <div style={settle(f)}>
        <Shot src={open ? 'shots/classic-movies-clean.png' : 'shots/classic-home.png'} x={sx} y={sy} w={sw}>
          {!open ? <FocusRing box={HOME_TILES[1]} r={20} opacity={ease(f, 2, 8)} pulse={pulse} /> : <FocusRing box={FIRST_POSTER} r={14} />}
        </Shot>
      </div>
      <div
        style={{
          position: 'absolute',
          left: portrait ? 0 : 110,
          right: portrait ? 0 : undefined,
          top: portrait ? HEAD_Y - 10 : 382,
          fontFamily: FONT,
          fontSize: portrait ? 124 : 132,
          fontWeight: 700,
          letterSpacing: '-0.045em',
          lineHeight: 1.04,
          textAlign: portrait ? 'center' : 'left',
        }}
      >
        {['Schneller.', 'Effizienter.'].map((w, i) => (
          <div key={w}>
            <Reveal at={i === 0 ? 0 : SPEED_OPEN} dur={12}>
              <span style={{ background: 'linear-gradient(180deg, #ffffff 30%, #9fd0ff 120%)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
                {w}
              </span>
            </Reveal>
          </div>
        ))}
      </div>
      {portrait ? (
        <div style={{ position: 'absolute', top: 1105, left: 80, right: 100, textAlign: 'center', fontFamily: FONT, fontSize: 46, lineHeight: 1.15, color: C.sub }}>
          <Reveal at={SPEED_OPEN + 4} style={{ fontWeight: 700, color: C.text }}>
            Nativ gebaut mit <span style={{ color: C.accent }}>Rust</span>.
          </Reveal>
          <br />
          <Reveal at={SPEED_OPEN + 6}>Für Windows, Android und iOS.</Reveal>
        </div>
      ) : (
        <div style={{ position: 'absolute', bottom: 84, width: '100%', textAlign: 'center', fontFamily: FONT, fontSize: 46, color: C.sub, whiteSpace: 'pre' }}>
          <Reveal at={SPEED_OPEN + 4} style={{ fontWeight: 700, color: C.text, marginRight: 16 }}>
            Nativ gebaut.
          </Reveal>
          <Reveal at={SPEED_OPEN + 6}>
            Mit einem <span style={{ color: C.accent, fontWeight: 600 }}>Rust</span>-Kern für Windows, Android und iOS.
          </Reveal>
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------- 7 · Fernseher, dann alle Geräte ----------
const TV_TILES = [
  [100, 236, 592, 530],
  [728, 236, 530, 530],
  [1292, 236, 529, 530],
];
export const TV_CLICK = 30;
export const TV_PULL = 60;
export const TV_ALL = 75;
const TV_PLATFORMS = 'Samsung · LG · Google TV · Fire TV';
const ALL_PLATFORMS = ['Windows', 'Android', 'iPhone & iPad', 'Google TV', 'Fire TV', 'Samsung', 'LG'];

const TvScene: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const pull = ease(f, TV_PULL, TV_PULL + 20, 0, 1, INOUT);
  const lap = ease(f, TV_ALL, TV_ALL + 12, 0, 1, EXPO);
  const ph = lap;
  // x, y, Breite: TV allein → TV in der Gruppe
  const solo = portrait ? [88, 480, 904] : [360, 70, 1200];
  const group = portrait ? [220, 560, 640] : [610, 110, 700];
  const tv = mixBox(solo, group, pull);
  const lapPos = portrait ? [80, 1000, 400] : [120, 560, 540];
  const phPos = portrait ? [585, 1045, 340] : [1350, 560, 400];
  const opened = f >= TV_CLICK;
  const pulse = ease(f, TV_CLICK - 8, TV_CLICK - 4) * (1 - ease(f, TV_CLICK - 4, TV_CLICK));
  const first = f < TV_ALL ? 1 : 0;
  return (
    <AbsoluteFill style={{ fontFamily: FONT, color: C.text }}>
      <div style={{ position: 'absolute', left: lapPos[0], top: lapPos[1], opacity: lap, transform: `translateY(${(1 - lap) * 40}px)` }}>
        <Laptop w={lapPos[2]} />
      </div>
      <div style={{ position: 'absolute', left: phPos[0], top: phPos[1], opacity: ph, transform: `translateY(${(1 - ph) * 40}px)` }}>
        <Phone w={phPos[2]} />
      </div>
      <div style={{ position: 'absolute', left: tv[0], top: tv[1], ...(f < 16 ? settle(f) : {}) }}>
        <TV w={tv[2]} src={opened ? 'shots/classic-series-detail.png' : 'shots/classic-home-tv.png'}>
          {!opened ? <FocusRing box={TV_TILES[2]} r={22} opacity={ease(f, 2, 8)} pulse={pulse} /> : null}
        </TV>
      </div>
      <AbsoluteFill style={{ opacity: first }}>
        <Caption portrait={portrait} word="Am Fernseher." text={TV_PLATFORMS} at={0} textAt={2} textY={1080} />
      </AbsoluteFill>
      {f >= TV_ALL ? (
        portrait ? (
          <AbsoluteFill style={{ textAlign: 'center' }}>
            <div style={{ position: 'absolute', top: HEAD_Y, width: '100%', fontSize: 112, fontWeight: 700, letterSpacing: '-0.035em' }}>
              Überall.
            </div>
            <div style={{ position: 'absolute', top: 426, left: 70, right: 90, fontSize: 40, fontWeight: 600, lineHeight: 1.2, color: C.sub }}>
              {ALL_PLATFORMS.slice(0, 4).join('  ·  ')}
              <br />
              {ALL_PLATFORMS.slice(4).join('  ·  ')}
            </div>
          </AbsoluteFill>
        ) : (
          <AbsoluteFill style={{ textAlign: 'center' }}>
            <div style={{ position: 'absolute', bottom: 84, width: '100%', fontSize: 46, color: C.sub, whiteSpace: 'pre' }}>
              <span style={{ fontWeight: 700, color: C.text, marginRight: 22, fontSize: 52 }}>Überall.</span>
              {ALL_PLATFORMS.join('  ·  ')}
            </div>
          </AbsoluteFill>
        )
      ) : null}
    </AbsoluteFill>
  );
};

// ---------- 8 · Endkarte ----------
const End: React.FC<P> = ({ portrait }) => {
  const f = useCurrentFrame();
  const glow = ease(f, 0, 36);
  const set = (1 - ease(f, 0, 12, 0, 1, SOFT)) * 8;
  return (
    <AbsoluteFill style={{ fontFamily: FONT, color: C.text, textAlign: 'center' }}>
      <div
        style={{
          position: 'absolute',
          top: portrait ? 540 : 270,
          left: 60,
          right: 60,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          transform: `translateY(${set}px)`,
        }}
      >
        <div style={{ filter: `drop-shadow(0 0 ${54 * glow}px rgba(145,201,255,${0.5 * glow}))` }}>
          <Logo size={portrait ? 160 : 140} draw={1} />
        </div>
        <div style={{ marginTop: 24, fontSize: 116, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1 }}>Dado Player</div>
        <div
          style={{
            marginTop: portrait ? 44 : 38,
            padding: portrait ? '18px 44px' : '16px 46px',
            borderRadius: 999,
            background: 'linear-gradient(180deg, rgba(145,201,255,0.24), rgba(145,201,255,0.12))',
            border: '1.5px solid rgba(145,201,255,0.55)',
            boxShadow: `0 0 ${40 * glow}px rgba(145,201,255,${0.25 * glow})`,
            fontSize: portrait ? 60 : 56,
            fontWeight: 700,
            lineHeight: 1.1,
          }}
        >
          7 Tage kostenlos testen
        </div>
        <div style={{ marginTop: portrait ? 40 : 34, fontSize: portrait ? 50 : 46, fontWeight: 600, color: C.accent }}>dadoplayer.netlify.app</div>
      </div>
    </AbsoluteFill>
  );
};

const Scene: React.FC<{ at: readonly [number, number]; children: React.ReactNode }> = ({ at, children }) => (
  <Sequence from={at[0]} durationInFrames={at[1]}>
    {children}
  </Sequence>
);

export const DadoFilm: React.FC<P> = ({ portrait }) => (
  <AbsoluteFill style={{ background: C.ink }}>
    <Backdrop portrait={portrait} />
    <Scene at={S.intro}>
      <Intro portrait={portrait} />
    </Scene>
    <Scene at={S.library}>
      <Library portrait={portrait} />
    </Scene>
    <Scene at={S.live}>
      <Live portrait={portrait} />
    </Scene>
    <Scene at={S.multi}>
      <Multi portrait={portrait} />
    </Scene>
    <Scene at={S.style}>
      <Style portrait={portrait} />
    </Scene>
    <Scene at={S.speed}>
      <Speed portrait={portrait} />
    </Scene>
    <Scene at={S.tv}>
      <TvScene portrait={portrait} />
    </Scene>
    <Scene at={S.end}>
      <End portrait={portrait} />
    </Scene>
    <Audio src={staticFile('audio/score.wav')} />
  </AbsoluteFill>
);
