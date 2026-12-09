import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  MARCA_EJE_A, MARCA_EJE_B, MARCA_NODO_A, MARCA_NODO_B, MARCA_NOMBRE, MARCA_TRAYECTORIA_A, MARCA_TRAYECTORIA_B, MARCA_TRAZO,
  MARCA_VIEWBOX, MARCA_VIEWBOX_AJUSTADO,
} from '../src/app/shared/utils/marca-geometria';

/**
 * Identidad SIPRA: una sola geometría (S de dos trayectorias con dos nodos terminales, trazada desde los logos aprobados)
 * en el isotipo, el logo horizontal, el favicon y los iconos de la aplicación; colores por tokens; botón de Google con su
 * logo oficial local.
 */
const leer = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8');
const componente = leer('src', 'app', 'shared', 'components', 'marca.component.ts');
const ingreso = leer('src', 'app', 'features', 'ingreso', 'ingreso.component.ts');
const tokens = leer('src', 'estilos', 'tokens.css').replace(/\/\*[\s\S]*?\*\//g, '');
const ACTIVOS = ['favicon.svg', 'marca/favicon.svg', 'marca/icono-app.svg', 'marca/isotipo-fondo-oscuro.svg', 'marca/isotipo-fondo-claro.svg',
  'marca/isotipo-monocromo-oscuro.svg', 'marca/isotipo-monocromo-claro.svg', 'marca/logo-horizontal-fondo-oscuro.svg',
  'marca/logo-horizontal-fondo-claro.svg', 'marca/logo-horizontal-monocromo-oscuro.svg', 'marca/logo-horizontal-monocromo-claro.svg'];

/** Puntos (x, y) de un trazado SVG, saltando radios y banderas de los arcos. */
function puntos(d: string): [number, number][] {
  const salida: [number, number][] = [];
  for (const [, cmd, args] of d.matchAll(/([MLAZ])([^MLAZ]*)/g)) {
    const n = args.trim() ? args.trim().split(/[\s,]+/).map(Number) : [];
    if (cmd === 'A') salida.push([n[5], n[6]]);
    else for (let i = 0; i < n.length; i += 2) salida.push([n[i], n[i + 1]]);
  }
  return salida;
}
const cerca = (a: number, b: number) => Math.abs(a - b) < 0.011;
const arcos = (d: string) => [...d.matchAll(/A([\d.]+ [\d.]+ 0 0 [01])/g)].map((m) => m[1]);

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contraste = (a: string, b: string): number => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const primitivo = (k: string): string => new RegExp(`${k}:\\s*(#[0-9a-f]{6})`, 'i').exec(tokens)![1].toLowerCase();

describe('Marca SIPRA · geometría única', () => {
  it('S de dos trayectorias IGUALES: B es A girada 180° sobre (24, 24), y lo mismo sus nodos y ejes', () => {
    assert.equal(MARCA_VIEWBOX, '0 0 48 48');
    assert.equal(MARCA_VIEWBOX_AJUSTADO, '6 0 36 48');
    assert.equal(MARCA_NOMBRE, 'SIPRA');
    for (const [a, b] of [[MARCA_TRAYECTORIA_A, MARCA_TRAYECTORIA_B], [MARCA_EJE_A, MARCA_EJE_B]]) {
      const pa = puntos(a), pb = puntos(b);
      assert.equal(pa.length, pb.length);
      pa.forEach(([x, y], i) => assert.ok(cerca(x + pb[i][0], 48) && cerca(y + pb[i][1], 48), `punto ${i}: (${x}, ${y}) ↔ (${pb[i].join(', ')})`));
      assert.deepEqual(arcos(a), arcos(b), 'mismos radios y banderas: la forma es idéntica, solo girada');
    }
    assert.equal(MARCA_NODO_A.cx + MARCA_NODO_B.cx, 48);
    assert.equal(MARCA_NODO_A.cy + MARCA_NODO_B.cy, 48);
    assert.deepEqual([MARCA_NODO_A.r, MARCA_NODO_A.grosor], [MARCA_NODO_B.r, MARCA_NODO_B.grosor], 'los dos nodos terminales, con la misma proporción');
  });

  it('cada trayectoria nace en el borde del hueco de su nodo y el anillo cubre las esquinas del arranque', () => {
    const hueco = MARCA_NODO_A.r - MARCA_NODO_A.grosor / 2, exterior = MARCA_NODO_A.r + MARCA_NODO_A.grosor / 2;
    for (const [d, n] of [[MARCA_TRAYECTORIA_A, MARCA_NODO_A], [MARCA_TRAYECTORIA_B, MARCA_NODO_B]] as const) {
      const p = puntos(d);
      const [ini, fin] = [p[0], p[p.length - 1]]; // esquinas del extremo recto del arranque
      for (const [x, y] of [ini, fin]) {
        const dist = Math.hypot(x - n.cx, y - n.cy);
        assert.ok(dist > hueco && dist <= exterior + 0.01, `esquina a ${dist.toFixed(2)} del nodo (hueco ${hueco}, exterior ${exterior})`);
      }
      assert.ok(Math.abs(Math.hypot(ini[0] - fin[0], ini[1] - fin[1]) - MARCA_TRAZO) < 0.03, 'el arranque tiene el ancho de la trayectoria');
    }
  });

  it('legible desde 24 px: ancho ≥ 3 px y hueco del nodo ≥ 1,5 px de diámetro', () => {
    const escala = 24 / 48;
    assert.ok(MARCA_TRAZO * escala >= 3);
    assert.ok((MARCA_NODO_A.r - MARCA_NODO_A.grosor / 2) * 2 * escala >= 1.5);
  });

  it('isotipo, logo horizontal, favicon e icono de app usan EXACTAMENTE la misma geometría (vectorial, sin raster ni dependencias)', () => {
    for (const a of ACTIVOS) {
      const svg = leer('src', 'assets', a);
      assert.ok(svg.includes(`d="${MARCA_TRAYECTORIA_A}"`), a);
      assert.ok(svg.includes(`d="${MARCA_TRAYECTORIA_B}"`), a);
      assert.ok(svg.includes(`cx="${MARCA_NODO_A.cx}" cy="${MARCA_NODO_A.cy}" r="${MARCA_NODO_A.r}"`), a);
      assert.ok(svg.includes(`cx="${MARCA_NODO_B.cx}" cy="${MARCA_NODO_B.cy}" r="${MARCA_NODO_B.r}"`), a);
      assert.ok(svg.includes(`stroke-width="${MARCA_NODO_A.grosor}"`), a);
      assert.doesNotMatch(svg, /scale\(-|matrix\(|skew/, `${a}: sin deformaciones (solo escala uniforme y traslación)`);
      assert.doesNotMatch(svg, /<image|href=|https?:\/\/(?!www\.w3\.org\/2000\/svg)/, a);
    }
    assert.match(componente, /from '@shared\/utils\/marca-geometria'/);
    assert.doesNotMatch(componente, /https?:\/\/|<img|\.png/);
  });

  it('favicon: símbolo blanco sobre fondo teal → petróleo', () => {
    const f = leer('src', 'assets', 'favicon.svg');
    assert.match(f, /stop-color="#079F9A"[\s\S]*stop-color="#043C43"/);
    assert.equal((f.match(/fill="#FFFFFF"/g) ?? []).length, 2, 'las dos trayectorias');
    assert.equal((f.match(/stroke="#FFFFFF"/g) ?? []).length, 1, 'los dos nodos');
  });

  it('logo horizontal como el aprobado: símbolo + «SIPRA» en negrita, sin descriptor', () => {
    for (const t of ['fondo-oscuro', 'fondo-claro', 'monocromo-oscuro', 'monocromo-claro']) {
      const h = leer('src', 'assets', 'marca', `logo-horizontal-${t}.svg`);
      assert.match(h, /font-weight="800"[^>]*>SIPRA<\/text>/, t);
      assert.doesNotMatch(h, /Prácticas/, t);
    }
    assert.match(componente, /@if \(horizontal\(\)\) \{\s*<span class="nombre">\{\{ nombre \}\}<\/span>\s*\}/);
    assert.match(componente, /\.nombre \{ font: 800 /);
  });

  it('manifest e index enlazan los iconos nuevos (SVG y PNG generados desde el SVG)', () => {
    const m = JSON.parse(leer('src', 'manifest.webmanifest')) as { icons: { src: string; purpose: string }[]; theme_color: string };
    const fuentes = m.icons.map((i) => i.src);
    for (const f of ['assets/marca/favicon.svg', 'assets/marca/icono-app-192.png', 'assets/marca/icono-app-512.png', 'assets/marca/icono-app.svg']) assert.ok(fuentes.includes(f), f);
    assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
    assert.equal(m.theme_color, '#043C43');
    const index = leer('src', 'index.html');
    assert.match(index, /<link rel="icon" type="image\/svg\+xml" href="assets\/favicon\.svg" \/>/);
    assert.match(index, /sizes="16x16" href="assets\/marca\/favicon-16\.png"/);
  });
});

describe('Marca SIPRA · color por tokens y contraste (objeto gráfico ≥ 3:1)', () => {
  const luz = primitivo('--p-marca-luz');
  const media = primitivo('--p-marca-media');
  const mediaOsc = primitivo('--p-marca-media-osc');
  const petroleo = primitivo('--p-marca-petroleo');

  it('paleta aprobada: teal luminoso, teal medio y petróleo (sin morado ni azul eléctrico)', () => {
    assert.equal(luz, '#16d8c5');
    assert.equal(media, '#079f9a');
    assert.equal(petroleo, '#043c43');
    assert.match(tokens, /:root,\s*:root\[data-theme="dark"\] \{[\s\S]*--marca-trazo-a: var\(--p-marca-luz\);\s*--marca-trazo-b: var\(--p-marca-media\);/);
    assert.match(tokens, /:root\[data-theme="light"\] \{[\s\S]*--marca-trazo-a: var\(--p-marca-media-osc\);\s*--marca-trazo-b: var\(--p-marca-petroleo\);/);
  });

  it('oscuro: ambas trayectorias ≥ 3:1 sobre el lienzo del login y el menú', () => {
    for (const fondo of ['#071418', '#030708', '#0a1c20', '#071923']) {
      for (const c of [luz, media]) assert.ok(contraste(c, fondo) >= 3, `${c} sobre ${fondo}: ${contraste(c, fondo).toFixed(2)}`);
    }
  });

  it('claro: ambas trayectorias ≥ 3:1 sobre el lienzo claro del login', () => {
    for (const fondo of ['#e6f0f6', '#cfe2ed', '#ffffff']) {
      for (const c of [mediaOsc, petroleo]) assert.ok(contraste(c, fondo) >= 3, `${c} sobre ${fondo}: ${contraste(c, fondo).toFixed(2)}`);
    }
  });

  it('degradado diagonal de los logos aprobados, con id único por instancia (varias marcas en la misma página)', () => {
    assert.match(componente, /protected readonly idDegradado = `sipra-marca-degradado-\$\{\+\+secuencia\}`;/);
    assert.match(componente, /\.ini \{ stop-color: var\(--marca-trazo-a/);
    assert.match(componente, /\.fin \{ stop-color: var\(--marca-trazo-b/);
    assert.match(componente, /:host\(\.mono\) \.ini, :host\(\.mono\) \.fin \{ stop-color: currentColor; \}/);
  });

  it('decorativa por defecto; con etiqueta se expone como imagen con nombre', () => {
    assert.match(componente, /'\[attr\.aria-hidden\]': "etiqueta\(\) \? null : 'true'"/);
    assert.match(componente, /'\[attr\.role\]': "etiqueta\(\) \? 'img' : null"/);
    assert.match(componente, /@media \(prefers-reduced-motion: no-preference\) \{\s*:host\(\.animado\) \.pulso/);
  });
});

describe('Login · marca y botón de Google Workspace', () => {
  it('arriba a la izquierda, el logo SIPRA horizontal aprobado (ya no la «S» dentro de un cuadrado)', () => {
    assert.match(ingreso, /<header class="marca">\s*<sipra-marca variante="horizontal" etiqueta="SIPRA · Prácticas · CUN" \/>/);
    assert.doesNotMatch(ingreso, /marca-simbolo|>S<\/span>/);
  });

  it('G multicolor oficial, local, sin recolorear y oculta a lectores; se conserva la flecha y el chaflán', () => {
    const boton = /<button type="button" class="cta" \(click\)="entrarConWorkspace\(\)">([\s\S]*?)<\/button>/.exec(ingreso)?.[1] ?? '';
    assert.match(boton, /<span class="google" aria-hidden="true">/);
    for (const color of ['#EA4335', '#4285F4', '#FBBC05', '#34A853']) assert.ok(boton.includes(`fill="${color}"`), color);
    assert.doesNotMatch(boton, /currentColor[^"]*"[^>]*fill|https?:\/\/|<img/);
    assert.match(boton, /<span class="texto-cta">Continuar con Google Workspace<\/span>/);
    assert.match(boton, /<svg class="flecha-cta" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"\/><\/svg>/);
    assert.match(ingreso, /\.cta \.google svg \{ width: 18px; height: 18px;/);
    assert.match(ingreso, /\.cta \{[^}]*clip-path: polygon\(0 10px, 10px 0, 100% 0, 100% calc\(100% - 10px\), calc\(100% - 10px\) 100%, 0 100%\)/);
  });

  it('móvil: el panel de acceso va primero (después de la marca) y el campo queda en una franja compacta al final', () => {
    const movil = /@media \(width < 1024px\) \{([\s\S]*?)\n {4}\}/.exec(ingreso)?.[1] ?? '';
    assert.match(movil, /\.panel \{[^}]*grid-row: 2;/);
    assert.match(movil, /\.titular \{[^}]*grid-row: 3;/);
    assert.match(movil, /\.visual-slot \{[^}]*grid-row: 4; height: clamp\(130px, 34vw, 220px\)/);
  });
});
