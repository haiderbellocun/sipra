import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CAPAS, CURVAS_CALIENTES, MOVIMIENTO_GRUPO, REACCION_VACIA, VIAJE_PULSO, calcularReaccion, generarCampo, grupoDeCurva, puntoEnCurva,
} from '../src/app/features/ingreso/campo-senal';

describe('generarCampo (determinista)', () => {
  const campo = generarCampo();

  it('misma semilla, mismo campo; otra semilla, otro campo', () => {
    assert.deepEqual(generarCampo(), campo);
    assert.notDeepEqual(generarCampo(7).nodos[0], campo.nodos[0]);
  });

  it('cantidad: 34 curvas y 90 partículas en 3 capas', () => {
    assert.equal(campo.curvas.length, 34);
    assert.equal(campo.nodos.length, 90);
    assert.ok(campo.nodos.length <= 96);
    for (const capa of [0, 1, 2]) {
      assert.equal(campo.nodos.filter((n) => n.capa === capa).length, CAPAS[capa].n);
    }
  });

  it('radios: partículas pequeñas, de 1,2 (lejos) a 1,9 (cerca) — diámetro ≈ 3 como en el frame', () => {
    assert.ok(campo.nodos.filter((n) => n.capa === 0).every((n) => n.r === 1.2));
    assert.ok(campo.nodos.filter((n) => n.capa === 2).every((n) => n.r === 1.9));
  });

  it('amplitud de deriva entre 4 y 16 px (lejos 4–6; cerca hasta 16)', () => {
    for (const n of campo.nodos) {
      for (const a of [Math.abs(n.dx), Math.abs(n.dy)]) { assert.ok(a >= 4 && a <= 16, `amplitud ${a}`); }
      if (n.capa === 0) assert.ok(Math.abs(n.dx) <= 6 && Math.abs(n.dy) <= 6);
    }
  });

  it('duraciones entre 10 y 24 s y retrasos negativos', () => {
    for (const n of campo.nodos) { assert.ok(n.dur >= 10 && n.dur <= 24, `dur ${n.dur}`); assert.ok(n.retraso <= 0 && n.retraso >= -n.dur); }
    for (const c of campo.curvas) { assert.ok(c.dur >= 10 && c.dur <= 24); assert.ok(c.retraso <= 0); }
  });

  it('las fases NO coinciden: muchas duraciones y retrasos distintos', () => {
    assert.ok(new Set(campo.nodos.map((n) => n.dur)).size > 40);
    assert.ok(new Set(campo.nodos.map((n) => n.retraso)).size > 40);
    assert.ok(new Set(campo.curvas.map((c) => c.retraso)).size > 15);
  });

  it('todos los nodos caen dentro del viewBox', () => {
    for (const n of campo.nodos) { assert.ok(n.x >= 0 && n.x <= 1440 && n.y >= 0 && n.y <= 1024); }
  });
});

describe('calcularReaccion (proximidad del puntero)', () => {
  const nodos = generarCampo().nodos;
  const o = { radio: 170, maxDesplazamiento: 4, maxConexiones: 3, zonaProtegida: false };

  it('ningún desplazamiento supera 4 px y los brillos están en (0, 1]', () => {
    for (const nodo of nodos.slice(0, 20)) {
      const r = calcularReaccion(nodos, { x: nodo.x + 1, y: nodo.y - 1 }, o);
      for (const n of r.nodos) {
        assert.ok(Math.hypot(n.dx, n.dy) <= 4 + 1e-9);
        assert.ok(n.brillo > 0 && n.brillo <= 1);
      }
    }
  });

  it('ningún nodo fuera del radio reacciona', () => {
    const p = { x: 400, y: 300 };
    const r = calcularReaccion(nodos, p, o);
    for (const n of r.nodos) assert.ok(Math.hypot(nodos[n.indice].x - p.x, nodos[n.indice].y - p.y) < o.radio);
    const dentro = nodos.filter((n) => Math.hypot(n.x - p.x, n.y - p.y) < o.radio).length;
    assert.equal(r.nodos.length, dentro);
  });

  it('hasta 3 conexiones temporales, entre nodos que reaccionan', () => {
    const r = calcularReaccion(nodos, { x: 400, y: 300 }, { ...o, radio: 600 });
    assert.ok(r.conexiones.length > 0 && r.conexiones.length <= 3);
    const idx = new Set(r.nodos.map((n) => n.indice));
    for (const [a, b] of r.conexiones) assert.ok(idx.has(a) && idx.has(b) && a !== b);
  });

  it('en zona protegida o sin puntero no hay efecto alguno', () => {
    assert.equal(calcularReaccion(nodos, { x: nodos[0].x, y: nodos[0].y }, { ...o, zonaProtegida: true }), REACCION_VACIA);
    assert.equal(calcularReaccion(nodos, null, o), REACCION_VACIA);
  });

  it('las capas lejanas se mueven menos que las cercanas a igual distancia', () => {
    const lejos = { x: 100, y: 100, capa: 0 as const };
    const cerca = { x: 100, y: 100, capa: 2 as const };
    const r = calcularReaccion([lejos, cerca], { x: 110, y: 100 }, o);
    assert.ok(Math.hypot(r.nodos[0].dx, r.nodos[0].dy) < Math.hypot(r.nodos[1].dx, r.nodos[1].dy));
  });
});

describe('Signal Field · capas de movimiento, pulsos y ecos', () => {
  const campo = generarCampo();

  it('las posiciones no cambian: cada partícula está sobre su curva en su parámetro t', () => {
    for (const n of campo.nodos) {
      const p = puntoEnCurva(n.curva, n.t);
      assert.ok(Math.abs(Math.max(1, p.x) - n.x) < 4 && Math.abs(Math.min(1023, Math.max(1, p.y)) - n.y) < 4, `nodo ${n.id}`); // t redondeado a 2 decimales
    }
  });

  it('capa 1 lejana muy lenta; capa 2 principal con más giro en las exteriores; las calientes nunca son lejanas', () => {
    assert.deepEqual(new Set(campo.curvas.map((c) => c.grupo)), new Set(['lejana', 'superior', 'centro', 'inferior']));
    for (const i of CURVAS_CALIENTES) assert.notEqual(grupoDeCurva(i), 'lejana');
    assert.equal(grupoDeCurva(0), 'superior');
    assert.equal(grupoDeCurva(33), 'lejana');
    assert.equal(grupoDeCurva(32), 'inferior');
    const m = MOVIMIENTO_GRUPO;
    assert.ok(m.lejana.dur >= Math.max(m.superior.dur, m.centro.dur, m.inferior.dur));
    assert.ok(Math.abs(m.superior.giro) > Math.abs(m.centro.giro) && Math.abs(m.inferior.giro) > Math.abs(m.centro.giro));
    for (const g of Object.values(m)) { assert.ok(g.dur >= 8 && g.dur <= 20); assert.ok(Math.abs(g.giro) <= 1.5); }
  });

  it('capa 3: tres pulsos con ciclos distintos de 8–20 s, desfasados, que viajan solo parte del ciclo', () => {
    assert.equal(campo.pulsos.length, 3);
    assert.equal(new Set(campo.pulsos.map((p) => p.dur)).size, 3);
    assert.equal(new Set(campo.pulsos.map((p) => p.retraso)).size, 3);
    for (const p of campo.pulsos) { assert.ok(p.dur >= 8 && p.dur <= 20); assert.ok(CURVAS_CALIENTES.includes(p.curva)); }
    assert.ok(VIAJE_PULSO > 0.3 && VIAJE_PULSO < 0.8);
  });

  it('ecos: solo partículas de curvas con pulso, sincronizadas con el paso de la señal; no todas a la vez', () => {
    assert.ok(campo.ecos.length > 0 && campo.ecos.length < campo.nodos.length / 3);
    for (const e of campo.ecos) {
      const n = campo.nodos[e.nodo];
      const p = campo.pulsos.find((x) => x.curva === n.curva)!;
      assert.equal(e.dur, p.dur);
      assert.ok(Math.abs(e.retraso - (p.retraso + n.t * VIAJE_PULSO * p.dur)) < 0.02);
    }
    assert.ok(new Set(campo.ecos.map((e) => e.retraso)).size > campo.ecos.length / 2);
  });

  it('conexiones ocasionales: como mucho 3, entre partículas cercanas y distintas, con ciclos propios', () => {
    assert.ok(campo.ocasionales.length >= 1 && campo.ocasionales.length <= 3);
    const usados = campo.ocasionales.flatMap((o) => [o.a, o.b]);
    assert.equal(new Set(usados).size, usados.length);
    for (const o of campo.ocasionales) {
      const a = campo.nodos[o.a]; const b = campo.nodos[o.b];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 95);
      assert.ok(o.dur >= 8 && o.dur <= 20);
    }
  });

  it('componente: movimiento con transform/opacity/dashoffset; reducido = estático; móvil sin saturar', () => {
    const fuente = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'ingreso', 'signal-field.component.ts'), 'utf8');
    assert.match(fuente, /@keyframes vaiven \{ from \{ transform: rotate\(calc\(var\(--giro\) \* -1\)\); \} to \{ transform: rotate\(var\(--giro\)\); \} \}/);
    assert.match(fuente, /@keyframes pulso \{[\s\S]*?stroke-dashoffset/);
    assert.match(fuente, /@media \(prefers-reduced-motion: reduce\) \{\s*\.curva, \.nodo circle, \.cometa, svg\.capa \{ animation: none; \}\s*\.cometa, \.pulso, \.eco, \.ocasional \{ display: none; \}/);
    assert.match(fuente, /@media \(width < 1024px\) \{\s*svg\.capa\.g-lejana, \.eco, \.ocasional, \.pulso:not\(\.p0\) \{ display: none; \}/);
    assert.match(fuente, /:host\(\.pausado\)[^{]*\.pulso[^{]*\{ animation-play-state: paused; \}/);
    assert.doesNotMatch(fuente, /requestAnimationFrame\(\(\) => \{[^}]*pulso/); // sin cálculo por fotograma para la señal
  });
});
