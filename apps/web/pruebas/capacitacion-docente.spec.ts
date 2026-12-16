import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  detalleCapacitacion, docentesResponsables, ESCENARIOS_CAPACITACION,
} from '../src/app/features/practicas/capacitacion.util';

/** Capacitación docente (§12.3): etiqueta discreta en el listado y filtros de administración. */

const fuente = (r: string): string => readFileSync(join(process.cwd(), 'src', 'app', r), 'utf8');

describe('Capacitación docente · utilidades', () => {
  it('los 20 escenarios, en orden y sin repetir', () => {
    assert.deepEqual(ESCENARIOS_CAPACITACION.map((e) => e.codigo), Array.from({ length: 20 }, (_, i) => `E${String(i + 1).padStart(2, '0')}`));
  });

  it('administración ve grupo, escenario y docente responsable; sin escenario (otros perfiles) no hay detalle', () => {
    assert.equal(
      detalleCapacitacion({ etiqueta: 'Capacitación', grupo: 'G003', escenario: 'E08', escenarioTitulo: 'EPS inconsistente', docenteNombre: 'Docente Uno', vigente: true }),
      'G003 · E08 EPS inconsistente · Docente responsable: Docente Uno',
    );
    assert.equal(detalleCapacitacion({ etiqueta: 'Capacitación', grupo: null, escenario: 'E02', escenarioTitulo: 'Inscrito sin docente' }), 'Base · E02 Inscrito sin docente');
    assert.match(detalleCapacitacion({ etiqueta: 'Capacitación', grupo: 'G001', escenario: 'E01', escenarioTitulo: 'x', vigente: false }), /retirada$/);
    assert.equal(detalleCapacitacion({ etiqueta: 'Capacitación' }), '');
    assert.equal(detalleCapacitacion(null), '');
  });

  it('docentes responsables sin repetir, ordenados, sin los escenarios base', () => {
    const r = docentesResponsables([
      { etiqueta: 'Capacitación', docenteId: 'b', docenteNombre: 'Zuleta' },
      { etiqueta: 'Capacitación', docenteId: 'a', docenteNombre: 'Ávila' },
      { etiqueta: 'Capacitación', docenteId: 'b', docenteNombre: 'Zuleta' },
      { etiqueta: 'Capacitación', grupo: null },
      null,
    ]);
    assert.deepEqual(r, [{ id: 'a', nombre: 'Ávila' }, { id: 'b', nombre: 'Zuleta' }]);
  });
});

describe('Capacitación docente · listado de prácticas', () => {
  const vista = fuente('features/practicas/practicas.component.ts');

  it('etiqueta discreta en la fila; el detalle (que revela el ejercicio) solo llega con datos de administración', () => {
    assert.match(vista, /@if \(p\.capacitacion\) \{ <span class="cap"/);
    assert.match(vista, /detalleCapacitacion\(p\.capacitacion\)/);
    // La vista nunca muestra el escenario por su cuenta: depende de lo que mande la API (que lo omite al docente).
    assert.doesNotMatch(vista, /p\.capacitacion\.escenario/);
  });

  it('filtro de capacitación para perfiles internos; docente responsable, escenario y retiradas solo administración', () => {
    assert.match(vista, /@if \(interno\) \{\s*<label for="f-capacitacion">/);
    assert.match(vista, /@if \(esAdmin\(\)\) \{ <option value="retiradas">/);
    assert.match(vista, /@if \(esAdmin\(\)\) \{\s*<label for="f-cap-docente">/);
    assert.match(vista, /'capacitacion', 'capacitacionDocente', 'capacitacionEscenario'\] as const/);
  });

  it('el modelo y los filtros declaran los campos de capacitación', () => {
    const modelos = fuente('core/models/modelos.ts');
    assert.match(modelos, /capacitacion\?: CapacitacionPractica \| null/);
    assert.match(modelos, /capacitacion\?: '' \| 'solo' \| 'excluir' \| 'retiradas'; capacitacionDocente\?: string; capacitacionEscenario\?: string/);
  });
});
