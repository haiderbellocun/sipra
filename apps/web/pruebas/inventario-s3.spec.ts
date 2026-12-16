import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { EjecucionEvaluacionS3 } from '../src/app/core/models/inventario-s3.model';
import {
  barraIndeterminada, bytesTexto, motivoRegla, textoValidacion, duracionTexto, enMarcha, pendientesContenido, porSegundo, textoDatos, porcentajeTexto, puedeCancelar, puedeIniciar, puedePausar, puedeReanudar,
  puedeReintentar, rotuloTipo, textoEtapa, textoProgreso, tonoEstado, textoCedula, CEDULA_SIN_CLAVE,
} from '../src/app/features/gestion/inventario-s3.util';

/** Pantalla «Evaluación documental S3» (contingencia SGP, §7.38): utilidades puras y reglas de la vista. */

const base = (c: Partial<EjecucionEvaluacionS3> = {}): EjecucionEvaluacionS3 => ({
  id: 'e1', bucket: 'new-docs-practicas', prefijo: 'docs/', alcance: 'completo', limiteCarpetas: null, estado: 'evaluando', etapa: 'evaluando',
  creadoEn: '2026-11-29T00:00:00Z', iniciadoEn: null, actualizadoEn: '2026-11-29T00:00:00Z', finalizadoEn: null, pausaSolicitada: false, cancelacionSolicitada: false,
  totalObjetos: 1071615, totalBytes: null, objetosContados: 1071615, bytesContados: 0, paginasContadas: 1072, carpetasContadas: 0, objetosProcesados: 1071615,
  bytesProcesados: 0, listadoTerminado: true, carpetas: 0, documentosEvaluados: 348241, documentosContenido: 0, documentosOcr: 0, documentosNoSoportados: 0,
  documentosIlegibles: 0, documentosError: 0, documentosClasificados: 0, noDeterminados: 0, bytesLeidos: 0, llamadasList: 0, llamadasHead: 0, llamadasGet: 0,
  erroresAws: 0, carpetasEvaluadas: 0, estudiantes: 0, practicasRelacionadas: 0, practicasNoDisponibles: 0, cedulasExact: 0, cedulasProbable: 0,
  cedulasAmbiguous: 0, cedulasUnmatched: 0, validacionesTerminales: 39810, valCumple: 0, valNoCumple: 0, valRequiereRevision: 0, valNoAplica: 0,
  valNoEvaluable: 0, valError: 0, errores: 0, segundosActivos: 0, segundosEtapa: 0, objetosPorMinuto: null, mensaje: null, errorCodigo: null,
  etapaNumero: 2, etapasTotal: 5, etapaRotulo: 'Procesando documentos', porcentaje: 32.5, porcentajeValidacion: 3.7, documentosPendientes: 723374, carpetasPorMinuto: null, duracionMediaMs: null, ...c,
});
const fuente = (r: string): string => readFileSync(join(process.cwd(), 'src', 'app', r), 'utf8');

describe('Evaluación S3 · progreso', () => {
  it('«348.241 / 1.071.615 procesados», «32,5 %» y «Etapa 2 de 5 · Procesando documentos»', () => {
    assert.equal(textoProgreso(base()), '348.241 / 1.071.615 procesados');
    assert.equal(porcentajeTexto(32.5), '32,5 %');
    assert.equal(textoEtapa(base()), 'Etapa 2 de 5 · Procesando documentos');
  });

  it('descubriendo: barra indeterminada con contador real y objetos/segundo', () => {
    const e = base({ estado: 'descubriendo', etapa: 'descubriendo', totalObjetos: null, porcentaje: null, objetosContados: 93000, paginasContadas: 93, etapaNumero: 1 });
    assert.equal(barraIndeterminada(e), true);
    assert.equal(textoProgreso(e), '93.000 documentos encontrados · 93 páginas S3');
    assert.equal(porSegundo(6000), '100,0');
    assert.equal(barraIndeterminada(base()), false);
  });

  it('pendientes de contenido = clasificados por nombre − terminales; datos estructurados sin nulos', () => {
    assert.equal(pendientesContenido(base({ objetosProcesados: 400000, documentosEvaluados: 1386 })), 398614);
    assert.equal(textoDatos({ eps: 'EPS SANITAS', regimen: 'CONTRIBUTIVO', cargo: null, fechas: ['2024-03-01'] }, 1), 'EPS: EPS SANITAS · régimen: CONTRIBUTIVO · 1 identificación(es)');
    assert.equal(textoDatos(null, 0), '—');
  });

  it('validación separada del procesamiento: «39.810 / 1.071.615 validados»; motivos legibles sin datos personales', () => {
    assert.equal(textoValidacion(base()), '39.810 / 1.071.615 validados');
    assert.equal(motivoRegla({ detalle: { motivo: 'SIN_FECHA_HISTORICA_CONFIABLE' } }), 'No existe fecha histórica confiable de presentación');
    assert.equal(motivoRegla({ detalle: { comparacion: 'conflicto' } }), 'La identificación no coincide con la de la práctica');
  });

  it('formatos es-CO: bytes y duración (incluye días)', () => {
    assert.equal(bytesTexto(1610612736), '1,5 GB');
    assert.equal(duracionTexto(3725), '1 h 2 min');
    assert.equal(duracionTexto(93600), '1 d 2 h');
    assert.equal(rotuloTipo('plan_mejoramiento'), 'Plan de mejoramiento');
  });
});

describe('Evaluación S3 · controles según estado', () => {
  it('en marcha: pausar y cancelar; no iniciar ni reanudar', () => {
    const e = base();
    assert.deepEqual([enMarcha(e), puedePausar(e), puedeCancelar(e), puedeIniciar(e), puedeReanudar(e)], [true, true, true, false, false]);
  });
  it('pausada o con error: reanudar y cancelar', () => {
    for (const estado of ['pausado', 'error'] as const) {
      const e = base({ estado });
      assert.deepEqual([enMarcha(e), puedePausar(e), puedeReanudar(e), puedeCancelar(e), puedeIniciar(e)], [false, false, true, true, false]);
    }
  });
  it('terminada o sin ejecuciones: iniciar', () => {
    for (const e of [base({ estado: 'completado' }), base({ estado: 'cancelado' }), null]) assert.deepEqual([puedeIniciar(e), puedePausar(e), puedeReanudar(e)], [true, false, false]);
  });
  it('reintentar errores solo si hay documentos con error', () => {
    assert.equal(puedeReintentar(base()), false);
    assert.equal(puedeReintentar(base({ documentosError: 3 })), true);
  });
  it('tonos: completada ok, error peligro, pausada aviso', () => {
    assert.deepEqual([tonoEstado('completado'), tonoEstado('error'), tonoEstado('pausado'), tonoEstado('evaluando')], ['ok', 'peligro', 'aviso', 'info']);
  });
});

describe('Evaluación S3 · reglas de la vista', () => {
  const comp = fuente('features/gestion/inventario-s3.component.ts');
  it('OnPush, standalone y polling ligero (2–3 s) solo en marcha y con la pestaña visible', () => {
    assert.match(comp, /ChangeDetectionStrategy\.OnPush/);
    assert.match(comp, /standalone: true/);
    const ms = Number(/INTERVALO_SONDEO_MS = (\d+)/.exec(comp)![1]);
    assert.ok(ms >= 2000 && ms <= 3000);
    assert.match(comp, /visibilityState === 'hidden'/);
    assert.match(comp, /clearInterval\(reloj\)/);
  });
  it('sin «Inventario» visible; la pantalla habla de evaluación', () => {
    const plantilla = comp.slice(comp.indexOf('template: `'), comp.indexOf('export class'));
    assert.doesNotMatch(plantilla, /Inventari/);
    assert.match(comp, /Evaluación documental S3/);
  });
  it('el frontend nunca consulta S3; la cédula se busca por POST y se revela con consulta auditada', () => {
    const api = fuente('core/services/api.service.ts');
    assert.doesNotMatch(comp + api, /amazonaws|@aws-sdk/);
    assert.match(api, /buscar-por-documento`, \{ documento, pagina \}/);
    assert.match(api, /\/identidad`, \{\}\)/);
    assert.match(comp, /Ver cédula/);
  });
  it('barra accesible y sin animación con movimiento reducido', () => {
    assert.match(comp, /role="progressbar"[\s\S]*aria-valuenow[\s\S]*aria-valuetext/);
    assert.match(comp, /prefers-reduced-motion: reduce/);
  });
  it('menú y guard: MISMA regla (rol administrador = «Administrador institucional»); ruta existente, carga perezosa', () => {
    const rutas = fuente('app.routes.ts');
    assert.match(rutas, /path: 'gestion\/inventario-s3',[\s\S]{0,300}rolGuard\('administrador'\)\],[\s\S]{0,80}loadComponent/);
    assert.match(fuente('layout/navegacion.ts'), /ruta: '\/gestion\/inventario-s3', etiqueta: 'Evaluación documental S3'.*roles: ROLES_EVALUACION_S3/);
    assert.match(fuente('core/auth/roles.ts'), /ROLES_EVALUACION_S3: readonly Rol\[\] = \['administrador'\]/);
  });
});

describe('Evaluación S3 · cédulas según la clave del servicio', () => {
  it('muestra la cédula enmascarada tal como la entrega la API', () => {
    assert.equal(textoCedula('••••••0101', true), '••••••0101');
    assert.equal(textoCedula('••••••0101', false), '••••••0101');
  });
  it('sin clave en la API: «sin clave», no el guion que parecía «no hay cédula»', () => {
    assert.equal(textoCedula(null, false), CEDULA_SIN_CLAVE);
    assert.equal(textoCedula(null, true), '—');
    assert.equal(textoCedula(undefined, true), '—');
  });
  it('la vista avisa cuando cedulasDisponibles es falso y usa textoCedula en tabla y detalle', () => {
    const vista = fuente('features/gestion/inventario-s3.component.ts');
    assert.match(vista, /!config\(\)!\.cedulasDisponibles/);
    assert.match(vista, /data-cedulas-no-disponibles/);
    assert.match(vista, /cedula\(f\.cedula\)/);
    assert.match(vista, /cedula\(d\.cedula\)/);
    assert.doesNotMatch(vista, /f\.cedula \?\? '—'/);
  });
});
