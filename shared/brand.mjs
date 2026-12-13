import palette from './normal-palette.json' with {type:'json'};
// Same vector geometry as assets/d7.svg; generated copies stay aligned.
export const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" aria-label="Dado Player" role="img"><rect x="2" y="2" width="124" height="124" rx="62" fill="#12283f"/><circle cx="64" cy="64" r="53" fill="none" stroke="#91c9ff" stroke-width="4"/><path d="M44 39 Q44 35 48 37 L83 57 Q95 64 83 71 L48 91 Q44 93 44 88 Z" fill="none" stroke="#edf4ff" stroke-width="8" stroke-linejoin="round"/><path d="M51 55 H72 L54 78" fill="none" stroke="#91c9ff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// Gemeinsame Gestaltung für Website, DadoPay, Dado Connect und die Verwaltung.
// Farben stammen aus der App-Palette. Der weiße Fokusrahmen entspricht der Auswahl am Fernseher.
export const brandCss = `:root{
  color-scheme:dark;
  --bg:${palette.background};--panel:${palette.panel};--card:${palette.card};--input:#152e47;
  --text:${palette.text};--muted:${palette.muted};--accent:${palette.accent};--accent-fill:${palette.accentFill};
  --select:${palette.selection};--line:${palette.line};--glow:${palette.glow};
  --deep:#10243a;--ink:#0b1d30;--ok:#93e3b8;--warn:#ffd68f;--bad:#ffb4bf;
  --radius:12px;--radius-lg:20px;
  --font:"Source Sans 3","Source Sans Pro",system-ui,-apple-system,"Segoe UI",sans-serif;
}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
html{background:var(--deep);-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{display:flex;flex-direction:column;margin:0;min-height:100vh;min-height:100dvh;color:var(--text);font:400 1.0625rem/1.6 var(--font);background:radial-gradient(1100px 620px at 12% -8%,var(--accent-fill),transparent 68%) no-repeat,linear-gradient(var(--bg),var(--deep) 900px) no-repeat,var(--deep)}
h1,h2,h3{line-height:1.12;letter-spacing:-.022em;text-wrap:balance;margin:0}
h1{font-size:clamp(2.1rem,5vw,3.4rem);font-weight:700}h2{font-size:1.5rem;font-weight:700}h3{font-size:1.15rem;font-weight:600;letter-spacing:-.01em}
p{margin:0 0 1em;max-width:68ch;text-wrap:pretty}
a{color:var(--accent);text-underline-offset:.2em;text-decoration-thickness:1px}a:hover{color:var(--text)}
:focus-visible{outline:3px solid #fff;outline-offset:3px;border-radius:6px}
button,input,select,textarea{font:inherit;color:inherit}
label,.field-label{display:block;font-weight:600;font-size:.95rem;margin:0 0 6px}
input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea{display:block;width:100%;min-height:50px;padding:11px 14px;background:var(--input);border:1px solid #6f93b5;border-radius:var(--radius)}
select{appearance:none;padding-right:40px;background-image:linear-gradient(45deg,transparent 50%,var(--accent) 50%),linear-gradient(135deg,var(--accent) 50%,transparent 50%);background-size:7px 7px;background-position:right 21px center,right 14px center;background-repeat:no-repeat}
select option{background:var(--panel);color:var(--text)}
textarea{min-height:130px;resize:vertical}
input:hover,select:hover,textarea:hover{border-color:var(--accent)}
input::placeholder,textarea::placeholder{color:#9db4cb;opacity:1}
input[type=checkbox]{width:20px;height:20px;flex:none;margin:0;accent-color:var(--accent)}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:48px;padding:10px 20px;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);color:var(--text);font-weight:600;line-height:1.25;text-decoration:none;cursor:pointer;transition:background-color .15s,border-color .15s}
button:hover:not(:disabled),.btn:hover{background:var(--select);border-color:var(--accent);color:var(--text)}
button:disabled{opacity:.55;cursor:not-allowed}
button.primary,.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--ink)}
button.primary:hover:not(:disabled),.btn.primary:hover{background:#c3e2ff;border-color:#c3e2ff;color:var(--ink)}
button.danger{border-color:#b76e80;color:var(--bad);background:transparent}button.danger:hover:not(:disabled){background:#5a2f43;border-color:var(--bad);color:#fff}
button.wide,.btn.wide{width:100%}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-lg);padding:clamp(20px,3vw,32px)}
.muted,small{color:var(--muted);font-size:.94rem}
.badge{display:inline-flex;align-items:center;gap:7px;padding:3px 10px;border-radius:7px;background:var(--ink);color:var(--muted);font-size:.86rem;font-weight:600;line-height:1.5;white-space:nowrap}
.badge::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}
.badge[data-tone=ok]{color:var(--ok)}.badge[data-tone=warn]{color:var(--warn)}.badge[data-tone=bad]{color:var(--bad)}.badge[data-tone=info]{color:var(--accent)}
.notice{margin:0 0 20px;padding:13px 16px;border-radius:var(--radius);background:var(--ink);color:var(--muted);font-size:.97rem;max-width:none}.notice strong{color:var(--text)}
.status{margin:16px 0 0;padding:12px 15px;border-radius:var(--radius);background:var(--ink);color:var(--text);overflow-wrap:anywhere;white-space:pre-wrap;max-width:none}.status:empty{display:none}
.status[data-tone=ok]{color:var(--ok)}.status[data-tone=bad]{color:var(--bad)}.status[data-tone=warn]{color:var(--warn)}
.toast{position:fixed;z-index:50;left:50%;bottom:24px;transform:translateX(-50%);width:max-content;max-width:min(560px,calc(100vw - 32px));margin:0;box-shadow:0 14px 44px #04101dcc;border:1px solid var(--line)}
.brand-logo{display:inline-flex;width:40px;height:40px;flex-shrink:0}.brand-logo svg,.brand-logo img{width:100%;height:100%}
.site-bar{display:flex;align-items:center;gap:8px 22px;flex-wrap:wrap;width:min(1200px,100% - 40px);margin:auto;padding:18px 0}
.site-bar .brand{display:flex;align-items:center;gap:11px;margin-right:auto;color:var(--text);font-size:1.2rem;font-weight:700;letter-spacing:-.015em;text-decoration:none}
.site-bar nav{display:flex;align-items:center;flex-wrap:wrap;gap:2px 20px}.site-bar nav a{display:inline-flex;align-items:center;min-height:44px;color:var(--muted);font-weight:600;font-size:1rem;text-decoration:none}.site-bar nav a:hover{color:var(--text)}.site-bar nav a[aria-current]{color:var(--text);box-shadow:inset 0 -2px var(--accent)}
.page{width:min(1200px,100% - 40px);margin:auto;padding:clamp(24px,5vw,56px) 0 72px}
.site-foot{border-top:1px solid #2b4b68;background:var(--ink)}
.site-foot>div{display:flex;flex-wrap:wrap;gap:4px 24px;align-items:center;width:min(1200px,100% - 40px);margin:auto;padding:22px 0 30px;font-size:.97rem}.site-foot a{display:inline-flex;align-items:center;min-height:40px;color:var(--muted)}.site-foot a:hover{color:var(--text)}
.site-foot{margin-top:auto}.site-foot p{flex-basis:100%;max-width:none;margin:12px 0 0;color:var(--muted);font-size:.94rem}
.legal{max-width:760px}.legal h1{margin-bottom:24px}.legal h2{font-size:1.25rem;margin:32px 0 8px}.legal p,.legal address{color:#d5e2ef;font-style:normal}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
`;
