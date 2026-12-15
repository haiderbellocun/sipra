// Genera la composición Hyperframes del video del ROL ADMINISTRADOR a partir de capturas REALES de SIPRA.
// Paleta y fuente: apps/web/src/estilos/tokens.css (--p-marca-*, --p-neutral-*, --fuente: Geist Variable).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const C = process.argv[2]; // carpeta composition
const W = process.argv[3]; // carpeta work
const cajas = JSON.parse(readFileSync(join(W, 'cajas.json'), 'utf8'));
const duraciones = JSON.parse(readFileSync(join(W, 'duraciones.json'), 'utf8')); // { "01": 6.455, ... }

const PAL = {
  luz: '#16D8C5', media: '#079F9A', mediaOsc: '#067F7B', petroleo: '#043C43',
  n900: '#071923', n200: '#D3E4EE', blanco: '#FFFFFF', ambar: '#F2A93B',
};
const LEAD = 0.35, COLA = 0.55;

const C_ = (n, k) => cajas[n][k];
const B = (x, y, w, h) => ({ x, y, w, h });

// Escenas: cada fotograma clave = { t, shot, cam (caja o null = completo), foco (caja o null) }.
// Los tiempos t son locales a la escena y siguen la locución (voz inicia en LEAD).
const ESCENAS = [
  { id: 's1', voz: '01', etiqueta: 'Ingreso · Administrador institucional', kf: [
    { t: 0, shot: 's1a-ingreso', cam: null, foco: null },
    { t: 0.7, shot: 's1a-ingreso', cam: C_('s1a-ingreso', 'panel'), foco: C_('s1a-ingreso', 'panel') },
    { t: 3.5, shot: 's1b-perfiles', cam: B(1380, 560, 500, 470), foco: C_('s1b-perfiles', 'admin') },
  ] },
  { id: 's2', voz: '02', etiqueta: 'Inicio', kf: [
    { t: 0, shot: 's2-inicio', cam: null, foco: null },
    { t: 0.9, shot: 's2-inicio', cam: B(280, 110, 1220, 250), foco: C_('s2-inicio', 'kpis') },
    { t: 4.3, shot: 's2-inicio', cam: B(290, 360, 720, 450), foco: B(296, 370, 705, 440) },
  ] },
  { id: 's3', voz: '03', etiqueta: 'Gestión de usuarios', kf: [
    { t: 0, shot: 's3a-usuarios', cam: null, foco: null },
    { t: 0.6, shot: 's3a-usuarios', cam: B(310, 380, 1160, 460), foco: B(321, 396, 1134, 430) },
    { t: 3.75, shot: 's3b-nuevo', cam: null, foco: C_('s3b-nuevo', 'dialogo') },
    { t: 4.75, shot: 's3c-menu', cam: B(310, 640, 1160, 330), foco: B(321, 745, 1134, 150) },
    { t: 6.3, shot: 's3d-reactivar', cam: B(310, 560, 1160, 330), foco: B(321, 667, 1134, 150) },
  ] },
  { id: 's4', voz: '04', etiqueta: 'Gestión de periodos', kf: [
    { t: 0, shot: 's4a-periodos', cam: null, foco: null },
    { t: 0.5, shot: 's4a-periodos', cam: B(280, 230, 900, 760), foco: B(296, 260, 260, 714) },
    { t: 2.85, shot: 's4b-cronograma', cam: B(580, 230, 900, 560), foco: B(593, 566, 862, 190) },
    { t: 4.4, shot: 's4a-periodos', cam: B(580, 230, 900, 340), foco: B(585, 366, 880, 190) },
    { t: 7.55, shot: 's4a-periodos', cam: B(580, 230, 900, 340), foco: B(585, 398, 330, 42) },
  ] },
  { id: 's5', voz: '05', etiqueta: 'Empresas', kf: [
    { t: 0, shot: 's5a-decision', cam: B(310, 540, 1160, 340), foco: C_('s5a-decision', 'tarjeta') },
    { t: 3.95, shot: 's5a-decision', cam: B(310, 540, 1160, 340), foco: B(315, 813, 450, 52) },
    { t: 6.05, shot: 's5b-suspender', cam: B(310, 540, 1160, 340), foco: B(315, 682, 136, 52) },
    { t: 7.2, shot: 's5b-suspender', cam: B(310, 540, 1160, 340), foco: B(315, 632, 1146, 52) },
  ] },
  { id: 's6', voz: '06', etiqueta: 'Validación documental', kf: [
    { t: 0, shot: 's6a-cola', cam: null, foco: null },
    { t: 2.7, shot: 's6a-cola', cam: B(270, 100, 900, 700), foco: B(276, 244, 340, 520) },
    { t: 4.35, shot: 's6b-decision', cam: B(1440, 680, 470, 400), foco: C_('s6b-decision', 'botones') },
  ] },
  { id: 's7', voz: '07', etiqueta: 'Reportes · Costos de IA', kf: [
    { t: 0, shot: 's7a-reportes', cam: null, foco: null },
    { t: 0.6, shot: 's7a-reportes', cam: B(270, 160, 1630, 340), foco: C_('s7a-reportes', 'indicadores') },
    { t: 4.65, shot: 's7b-costos', cam: B(290, 190, 800, 360), foco: C_('s7b-costos', 'simulado') },
    { t: 8.55, shot: 's7b-costos', cam: B(290, 190, 800, 360), foco: B(690, 474, 400, 46) },
  ] },
  { id: 's8', voz: '08', etiqueta: 'Auditoría · solo administrador', kf: [
    { t: 0, shot: 's8-auditoria', cam: null, foco: null },
    { t: 2.95, shot: 's8-auditoria', cam: B(290, 300, 1200, 440), foco: B(297, 360, 1182, 340) },
    { t: 5.15, shot: 's8-auditoria', cam: B(290, 110, 820, 160), foco: C_('s8-auditoria', 'inmutable') },
    { t: 8.15, shot: 's8-auditoria', cam: null, foco: null },
  ] },
  { id: 's9', voz: '09', etiqueta: 'Ayuda', fin: 3.05, extra: 1.5, kf: [
    { t: 0, shot: 's9-ayuda', cam: null, foco: null },
    { t: 0.5, shot: 's9-ayuda', cam: B(290, 100, 1260, 300), foco: B(296, 120, 1190, 120) },
  ] },
];

const PAD = 36;
function camara(b) {
  if (!b) return { s: 1, x: 0, y: 0 };
  const w = b.w + PAD * 2, h = b.h + PAD * 2;
  let s = Math.min(1920 / w, 1080 / h, 2.0);
  s = Math.max(s, 1);
  let x = 960 - s * (b.x + b.w / 2), y = 540 - s * (b.y + b.h / 2);
  x = Math.min(0, Math.max(1920 - 1920 * s, x));
  y = Math.min(0, Math.max(1080 - 1080 * s, y));
  return { s: +s.toFixed(4), x: Math.round(x), y: Math.round(y) };
}
const r = (n) => +n.toFixed(3);

let inicio = 0;
const raiz = [];
const voces = [];
const musica = [];
for (const e of ESCENAS) {
  const dv = duraciones[e.voz];
  const dur = r(LEAD + dv + COLA + (e.extra || 0));
  const shots = [...new Set(e.kf.map((k) => k.shot))];
  const imgs = shots.map((s) => `<img class="shot" id="${e.id}-${s}" src="assets/capturas/${s}.png" alt="" style="opacity: ${s === e.kf[0].shot ? 1 : 0}" />`).join('\n      ');
  const js = [];
  const k0 = e.kf[0], c0 = camara(k0.cam);
  js.push(`tl.set("#${e.id}-cam", { x: ${c0.x}, y: ${c0.y}, scale: ${c0.s} }, 0);`);
  const focos = e.kf.map((k, i) => k.foco ? `<div class="foco" id="${e.id}-f${i}" style="opacity: 0; left: ${k.foco.x - 8}px; top: ${k.foco.y - 8}px; width: ${k.foco.w + 16}px; height: ${k.foco.h + 16}px"></div>` : '').filter(Boolean).join('\n      ');
  let focoActual = null;
  if (k0.foco) { js.push(`tl.fromTo("#${e.id}-f0", { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power2.out" }, 0.25);`); focoActual = `${e.id}-f0`; }
  let shotActual = k0.shot;
  e.kf.forEach((k, i) => {
    if (i === 0) return;
    const sig = e.kf[i + 1] ? e.kf[i + 1].t : dur;
    const dc = r(Math.min(1.1, sig - k.t - 0.05));
    const c = camara(k.cam);
    if (k.shot !== shotActual) {
      js.push(`tl.to("#${e.id}-${k.shot}", { opacity: 1, duration: 0.45, ease: "power1.inOut" }, ${k.t});`,
        `tl.to("#${e.id}-${shotActual}", { opacity: 0, duration: 0.45, ease: "power1.inOut" }, ${r(k.t + 0.05)});`);
      shotActual = k.shot;
    }
    js.push(`tl.to("#${e.id}-cam", { x: ${c.x}, y: ${c.y}, scale: ${c.s}, duration: ${dc}, ease: "power3.inOut" }, ${k.t});`);
    if (focoActual) js.push(`tl.to("#${focoActual}", { opacity: 0, duration: 0.3, ease: "power1.out" }, ${k.t});`);
    focoActual = null;
    if (k.foco) {
      focoActual = `${e.id}-f${i}`;
      js.push(`tl.to("#${focoActual}", { opacity: 1, duration: 0.45, ease: "power2.out" }, ${r(k.t + Math.min(0.55, dc * 0.5))});`);
    }
  });
  js.push(`tl.fromTo("#${e.id}-deriva", { scale: 1 }, { scale: 1.025, duration: ${dur}, ease: "none" }, 0);`);
  js.push(`tl.fromTo("#${e.id}-chip", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.55, ease: "back.out(1.6)" }, 0.3);`);
  let finHtml = '';
  if (e.fin) {
    finHtml = `
    <div class="fin" id="${e.id}-fin">
      <img class="fin-logo" id="${e.id}-logo" src="assets/marca/logo-horizontal-fondo-oscuro.svg" alt="SIPRA" />
      <div class="fin-frase" id="${e.id}-frase">Ya tienes las llaves… <span>y el timón.</span></div>
    </div>`;
    js.push(`tl.fromTo("#${e.id}-fin", { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power2.out" }, ${e.fin});`,
      `tl.to("#${e.id}-chip", { opacity: 0, duration: 0.3 }, ${e.fin});`,
      `tl.fromTo("#${e.id}-logo", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.7, ease: "back.out(1.5)" }, ${r(e.fin + 0.3)});`,
      `tl.fromTo("#${e.id}-frase", { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.7, ease: "back.out(1.5)" }, ${r(e.fin + 0.75)});`);
  }
  const html = `<template>
  <style>
    @font-face { font-family: "Geist"; src: url("assets/fuentes/geist.woff2") format("woff2"); font-weight: 100 900; unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
    @font-face { font-family: "Geist"; src: url("assets/fuentes/geist-ext.woff2") format("woff2"); font-weight: 100 900; unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
    #root { position: absolute; inset: 0; overflow: hidden; background: ${PAL.n200}; font-family: "Geist", system-ui, sans-serif; }
    .deriva { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform-origin: 50% 50%; }
    .cam { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform-origin: 0 0; }
    .shot { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; }
    .foco { position: absolute; left: 0; top: 0; width: 10px; height: 10px; border-radius: 14px; border: 4px solid ${PAL.media};
      box-shadow: 0 0 0 2px rgba(255,255,255,.9), 0 0 28px rgba(22,216,197,.55), 0 0 0 4000px rgba(4,60,67,.30); pointer-events: none; }
    .chip { position: absolute; left: 64px; bottom: 56px; display: flex; align-items: center; gap: 18px; padding: 18px 30px 18px 24px; border-radius: 999px;
      background: ${PAL.petroleo}; color: ${PAL.blanco}; font: 600 34px/1 "Geist"; letter-spacing: -0.01em; box-shadow: 0 18px 40px -16px rgba(7,25,35,.55); }
    .chip i { width: 16px; height: 16px; border-radius: 50%; background: ${PAL.luz}; display: block; box-shadow: 0 0 14px ${PAL.luz}; }
    .fin { position: absolute; inset: 0; background: radial-gradient(120% 100% at 50% 40%, #0a4d55 0%, ${PAL.petroleo} 55%, ${PAL.n900} 100%);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 56px; opacity: 0; }
    .fin-logo { height: 120px; width: auto; }
    .fin-frase { font: 700 76px/1.1 "Geist"; letter-spacing: -0.02em; color: ${PAL.blanco}; text-align: center; }
    .fin-frase span { color: ${PAL.luz}; }
  </style>
  <div id="root" data-composition-id="${e.id}" data-width="1920" data-height="1080">
    <div class="deriva" id="${e.id}-deriva" data-layout-allow-overflow>
    <div class="cam" id="${e.id}-cam" data-layout-allow-overflow>
      ${imgs}
      ${focos}
    </div>
    </div>
    <div class="chip" id="${e.id}-chip"><i></i>${e.etiqueta}</div>${finHtml}
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true });
      ${js.join('\n      ')}
      window.__timelines["${e.id}"] = tl;
    })();
  </script>
</template>
`;
  writeFileSync(join(C, 'compositions', `${e.id}.html`), html);
  raiz.push(`<div id="${e.id}" data-composition-id="${e.id}" data-composition-src="compositions/${e.id}.html" data-start="${r(inicio)}" data-duration="${dur}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>`);
  const vi = r(inicio + LEAD);
  voces.push(`<audio id="vo${e.voz}" class="clip" data-start="${vi}" data-duration="${r(dv)}" data-track-index="3" data-volume="1" src="assets/voz/escena-${e.voz}.mp3"></audio>`);
  musica.push([vi, r(vi + dv)]);
  inicio += dur;
}
const TOTAL = r(inicio);

// Música suave: 0.20 entre frases, 0.07 bajo la voz; entrada y salida suaves.
const BAJO = 0.07, ALTO = 0.2;
const pts = [{ t: 0, v: 0 }, { t: 0.3, v: ALTO }];
for (const [a, b] of musica) {
  pts.push({ t: r(Math.max(a - 0.25, 0.31)), v: ALTO }, { t: r(a), v: BAJO }, { t: r(b), v: BAJO }, { t: r(b + 0.3), v: ALTO });
}
pts.push({ t: r(TOTAL - 1.6), v: ALTO }, { t: TOTAL, v: 0 });
const auto = JSON.stringify({ version: 1, lanes: [{ target: 'volume', points: pts }] });

// Clics suaves en las dos interacciones visibles (entrar y abrir «Nuevo usuario»).
const s1 = 0, s3 = r(ESCENAS.slice(0, 2).reduce((a, e) => a + LEAD + duraciones[e.voz] + COLA, 0));
const clics = [r(s1 + 3.5), r(s3 + 3.75)].map((t, i) =>
  `<audio id="fx${i + 1}" class="clip" data-start="${t}" data-duration="0.059" data-track-index="20" data-volume="0.45" src="assets/sfx/mouseclick1.ogg"></audio>`);

const index = `<!doctype html>
<html lang="es-CO">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: ${PAL.n200}; }
      #root { position: relative; width: 1920px; height: 1080px; overflow: hidden; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="1920" data-height="1080">
      ${raiz.join('\n      ')}
      <audio id="musica" class="clip" data-start="0" data-duration="${TOTAL}" data-track-index="10" data-volume="1" data-automation='${auto}' src="assets/musica/happy-beats-business-moves-vol-12-by-ende-dot-app.mp3"></audio>
      ${voces.join('\n      ')}
      ${clics.join('\n      ')}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
writeFileSync(join(C, 'index.html'), index);
console.log(JSON.stringify({ TOTAL, escenas: raiz.length }));
