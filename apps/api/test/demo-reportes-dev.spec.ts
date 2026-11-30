import {
  BASE_PERMITIDA, CatalogosDemo, Destino, EMPRESAS_DEMO, FilaPractica, IDS_EMPRESAS_DEMO, PREFIJO_QA, esInterna, esPracticaQaG6,
  idEmpresaDemo, nitEmpresaDemo, ordenPonderado, planDemo, validarConjunto, validarDestino,
} from '../herramientas/demo-reportes-dev';
import { Nit } from '../src/domain/value-objects/nit.vo';

/** Herramienta de demo local de Reportes sobre sipra_dev: guardas y plan (puros). Datos sintéticos. */

const DESTINO: Destino = {
  host: 'localhost', puerto: 5433, base: 'sipra_dev', ambiente: 'dev', baseArgumento: 'sipra_dev', servidor: { base: 'sipra_dev', puerto: 5433 }, hayDbUrl: false,
};

const qa = (i: number, cambios: Partial<FilaPractica> = {}): FilaPractica => ({
  id: `${PREFIJO_QA}${String(i).padStart(12, '0')}`, periodo: '26G06', correo: `qa.g6.${String(i).padStart(2, '0')}@estudiante.cun.edu.co`,
  nombre: `Estudiante QA G6 ${String(i).padStart(2, '0')}`, modalidad: 'pasantia', empresaId: null, ...cambios,
});

const CATALOGOS: CatalogosDemo = {
  ciiuPorSeccion: new Map(['J', 'M', 'C', 'G', 'H', 'P', 'I', 'N', 'K', 'Q'].map((s, i) => [s, `${1000 + i}`])),
  divipolaPorCiudad: new Map([['bogota', '11001'], ['medellin', '05001'], ['cali', '76001'], ['barranquilla', '08001'], ['bucaramanga', '68001'], ['cartagena', '13001']]),
};

describe('Demo de Reportes · guardas del destino', () => {
  it('el destino local sipra_dev en dev con --base sipra_dev es válido', () => {
    expect(validarDestino(DESTINO)).toEqual([]);
  });

  it('10. host remoto → aborta', () => {
    for (const host of ['10.0.0.5', 'sipra-db.example.com', 'postgres']) expect(validarDestino({ ...DESTINO, host }).join()).toMatch(/no es local/);
  });

  it('11. base distinta de sipra_dev (configurada, en el argumento o en el servidor) → aborta', () => {
    for (const base of ['sipra_performance', 'sipra_reportes_1000', 'sipra_dev_copia', 'SIPRA_DEV']) {
      expect(validarDestino({ ...DESTINO, base }).length).toBeGreaterThan(0);
    }
    expect(validarDestino({ ...DESTINO, baseArgumento: undefined }).join()).toMatch(/--base sipra_dev/);
    expect(validarDestino({ ...DESTINO, servidor: { base: 'otra', puerto: 5433 } }).join()).toMatch(/servidor no está/);
    expect(validarDestino({ ...DESTINO, servidor: { base: BASE_PERMITIDA, puerto: 5432 } }).join()).toMatch(/puerto del servidor/);
  });

  it('12. ambiente distinto de dev → aborta', () => {
    for (const ambiente of ['qa', 'pre', 'prod', undefined, 'DEV']) expect(validarDestino({ ...DESTINO, ambiente }).join()).toMatch(/SIPRA_AMBIENTE/);
  });

  it('DB_URL definida → aborta (la app la prefiere; la herramienta solo acepta DB_* de sipra_dev)', () => {
    expect(validarDestino({ ...DESTINO, hayDbUrl: true }).join()).toMatch(/DB_URL/);
  });
});

describe('Demo de Reportes · conjunto QA G6', () => {
  it('una práctica es QA G6 solo con los cuatro criterios a la vez', () => {
    expect(esPracticaQaG6(qa(1))).toBe(true);
    expect(esPracticaQaG6(qa(1, { id: '11111111-0000-4000-8602-000000000001' }))).toBe(false);
    expect(esPracticaQaG6(qa(1, { periodo: '2026D' }))).toBe(false);
    expect(esPracticaQaG6(qa(1, { correo: 'laura.ramirez@estudiante.cun.edu.co' }))).toBe(false);
    expect(esPracticaQaG6(qa(1, { nombre: 'Laura Ramírez' }))).toBe(false);
  });

  it('13. conjunto objetivo no demostrado como QA (una con el prefijo no cumple) → aborta', () => {
    expect(validarConjunto([qa(1), qa(2, { correo: 'persona.real@estudiante.cun.edu.co' })]).join()).toMatch(/no cumplen los cuatro criterios/);
    expect(validarConjunto([]).join()).toMatch(/no hay prácticas/);
  });

  it('una práctica QA que ya tiene una empresa que no es del demo → aborta (no se sobrescribe); una del demo sí se acepta', () => {
    expect(validarConjunto([qa(1, { empresaId: '00000000-0000-4000-8000-000000000031' })]).join()).toMatch(/no es del demo/);
    expect(validarConjunto([qa(1, { empresaId: idEmpresaDemo(3) })])).toEqual([]);
  });
});

describe('Demo de Reportes · plan determinístico', () => {
  const practicas = Array.from({ length: 43 }, (_, i) => qa(i + 1));

  it('crea solo las 12 organizaciones sintéticas, con IDs y NIT del rango de demo (DV correcto)', () => {
    const plan = planDemo(practicas, CATALOGOS);
    expect(plan.errores).toEqual([]);
    expect(plan.empresas.map((e) => e.id)).toEqual([...IDS_EMPRESAS_DEMO]);
    for (const e of plan.empresas) {
      expect(e.id).toMatch(/^00000000-0000-4000-8d00-/);
      expect(e.nitNumero).toMatch(/^999/);
      expect(e.nitDv).toBe(Nit.calcularDigitoVerificacion(e.nitNumero));
      expect(e.razonSocial).toMatch(/Sintética|registro sintético de prueba/);
    }
    expect(nitEmpresaDemo(1)).toBe('999100001');
  });

  it('16/17. internas (modalidad articulada, definicionModalidad) → CUN; externas → empresas sintéticas', () => {
    const mezcla = [qa(1, { modalidad: 'monitoria' }), qa(2, { modalidad: 'social' }), qa(3), qa(4, { modalidad: 'contrato_aprendizaje' })];
    const plan = planDemo(mezcla, CATALOGOS);
    const cun = idEmpresaDemo(12);
    expect(esInterna('monitoria')).toBe(true);
    expect(esInterna('pasantia')).toBe(false);
    expect(plan.asignaciones.filter((a) => a.empresaId === cun).map((a) => a.practicaId)).toEqual([mezcla[0].id, mezcla[1].id]);
    expect(plan.asignaciones.filter((a) => a.empresaId !== cun)).toHaveLength(2);
  });

  it('distribución creíble y repetible para 43 externas: nadie concentra, varias con 6–8, otras con 1–2', () => {
    const a = planDemo(practicas, CATALOGOS);
    const b = planDemo([...practicas].reverse(), CATALOGOS);
    expect(a.asignaciones).toEqual(b.asignaciones);
    const conteo = new Map<string, number>();
    for (const x of a.asignaciones) conteo.set(x.empresaId, (conteo.get(x.empresaId) ?? 0) + 1);
    const valores = EMPRESAS_DEMO.filter((e) => !e.interna).map((e) => conteo.get(idEmpresaDemo(e.n)) ?? 0);
    expect(valores).toEqual(EMPRESAS_DEMO.filter((e) => !e.interna).map((e) => e.peso));
    expect(Math.max(...valores)).toBeLessThanOrEqual(8);
    expect(ordenPonderado([2, 1], 6).filter((i) => i === 0)).toHaveLength(4);
  });

  it('18/19. CIIU y DIVIPOLA salen de los catálogos; si falta una sección o ciudad, el plan no es aplicable', () => {
    const plan = planDemo(practicas, CATALOGOS);
    expect(new Set(plan.empresas.map((e) => e.ciiu)).size).toBeGreaterThanOrEqual(9);
    expect(new Set(plan.empresas.map((e) => e.divipola)).size).toBe(6);
    const incompleto = planDemo(practicas, { ...CATALOGOS, divipolaPorCiudad: new Map() });
    expect(incompleto.errores.join()).toMatch(/cat_divipola/);
  });
});
