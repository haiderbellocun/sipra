import { createHash } from 'node:crypto';
import { definicionModalidad } from '../../../../domain/entities/modalidad.entity';
import { DatosPractica } from '../../../../domain/entities/practica.entity';
import { DatosDocumento, TipoDocumento } from '../../../../domain/entities/documento.entity';
import {
  ClaveEps, CRITERIOS_SEGUIMIENTO, degradarComoEscaneo, EMISORES_EPS, generarActaInicio,
  generarCertificacionFinal, generarCertificadoArl, generarCertificadoEps, generarPlanMejoramiento, generarSeguimientoFinal,
  metadatosDe, pesos, PersonaDocumento, prng, RenderizarPagina,
} from './documentos-sinteticos';
import {
  DefinicionEscenario, FIRMANTE_TALENTO_HUMANO, FUNCIONES_POR_PROGRAMA, ORGANIZACION_ARTICULADA, PROGRAMAS_ESCENARIOS,
  RESPONSABLE_INSTITUCIONAL, SituacionActa, SituacionEps,
} from './escenarios-practicas.datos';

/**
 * Qué documento sintético lleva cada versión de cada escenario. Los datos salen de la MISMA práctica y de la MISMA lectura
 * sintética que se guarda en la base (validación EPS / acta): lo que el PDF muestra es lo que SIPRA registró como leído.
 * Las discrepancias de negocio (E08, E09, E13, E14) van en el contenido, nunca anunciadas; los nombres de archivo son
 * naturales (el código E01–E20 solo existe en los datos internos y en la salida técnica de la herramienta).
 */

// ── Lectura sintética compartida con la construcción ────────────────────────────────────────────────────────────────

/** Número de documento distinto, del MISMO rango sintético (nunca un documento posible de una persona real). */
export const DOCUMENTO_EPS_INCONSISTENTE = '1999009990';
export const FECHA_EPS_VENCIDA = '2026-03-02';
const ROTACION_EPS: ClaveEps[] = ['saludAndina', 'bienestarIntegral', 'nuevaVida'];

/** EPS sintética del certificado (la situación pendiente/válida/inconsistente/vencida usa una EPS fija; las aprobadas rotan). */
export function epsDeEscenario(def: DefinicionEscenario, situacion: SituacionEps, aprobado: boolean): ClaveEps {
  if (!aprobado) {
    if (situacion === 'inconsistente') return 'bienestarIntegral';
    if (situacion === 'vencido') return 'nuevaVida';
    return 'saludAndina';
  }
  return ROTACION_EPS[def.numero % ROTACION_EPS.length];
}

export const fechaIso = (f: Date): string => f.toISOString().slice(0, 10);

/** Fecha de expedición del certificado EPS: la de carga, salvo el vencido (anterior a la antigüedad admitida). */
export function fechaExpedicionEps(situacion: SituacionEps, aprobado: boolean, cargadoEn: Date): string {
  return !aprobado && situacion === 'vencido' ? FECHA_EPS_VENCIDA : fechaIso(cargadoEn);
}

export function numeroDocumentoEps(situacion: SituacionEps, aprobado: boolean, documentoEstudiante: string): string {
  return !aprobado && situacion === 'inconsistente' ? DOCUMENTO_EPS_INCONSISTENTE : documentoEstudiante;
}

/** Lo que dice el acta sobre remuneración y responsable de ARL (igual a SIPRA salvo la discrepancia del escenario). */
export function lecturaActa(situacion: SituacionActa, p: Pick<DatosPractica, 'tipoRemuneracion' | 'responsableArlPractica'>): {
  remuneracion: 'remunerada' | 'no_remunerada' | 'no_determinable';
  responsable: 'empresa' | 'cun' | 'no_determinable';
} {
  const remuneracion = situacion === 'remuneracion_distinta'
    ? (p.tipoRemuneracion === 'remunerada' ? 'no_remunerada' : 'remunerada')
    : (p.tipoRemuneracion ?? 'no_determinable');
  const responsable = situacion === 'arl_cun'
    ? (p.responsableArlPractica === 'cun' ? 'empresa' : 'cun')
    : (p.responsableArlPractica ?? 'no_determinable');
  return { remuneracion, responsable };
}

// ── Archivo, ruta y degradación ─────────────────────────────────────────────────────────────────────────────────────

const NOMBRES_ARCHIVO: Partial<Record<TipoDocumento, string>> = {
  [TipoDocumento.CERTIFICADO_EPS]: 'certificado-afiliacion',
  [TipoDocumento.ACTA_INICIO]: 'acta-inicio-practica',
  [TipoDocumento.CERTIFICADO_ARL]: 'certificado-afiliacion-arl',
  [TipoDocumento.PLAN_MEJORAMIENTO]: 'plan-mejoramiento',
  [TipoDocumento.FORMATO_SEGUIMIENTO_FINAL]: 'formato-seguimiento-final',
  [TipoDocumento.CARTA_FINALIZACION]: 'certificacion-finalizacion',
};

/** Nombre natural del archivo (sin el código del escenario ni pistas de su situación). */
export function nombreArchivoEscenario(def: DefinicionEscenario, tipo: TipoDocumento, version: number, cargadoEn: Date): string {
  const base = NOMBRES_ARCHIVO[tipo] ?? tipo.replace(/_/g, '-');
  if (tipo === TipoDocumento.CERTIFICADO_EPS) return `${base}-${cargadoEn.getUTCFullYear()}.pdf`;
  if (def.planReenviado && tipo === TipoDocumento.PLAN_MEJORAMIENTO) return `${base}-v${version}.pdf`;
  return `${base}.pdf`;
}

/**
 * Ruta en el almacenamiento: misma convención que la carga real (`practicas/<práctica>/<tipo>/<nombre opaco>`), con un
 * nombre DERIVADO del id del documento: repetir la siembra reescribe el mismo objeto, nunca duplica archivos.
 */
export function rutaDocumentoEscenario(d: Pick<DatosDocumento, 'id' | 'practicaId' | 'tipo'>): string {
  const opaco = createHash('sha256').update(`sipra-escenarios:${d.id}`).digest('hex').slice(0, 32);
  return `practicas/${d.practicaId}/${d.tipo}/${opaco}`;
}

/** Versiones que se entregan como escaneo degradado: la EPS con lectura insuficiente (E06) y el plan ilegible (E10). */
export function esEscaneoDegradado(def: DefinicionEscenario, tipo: TipoDocumento, aprobado: boolean): boolean {
  if (aprobado) return false;
  return (tipo === TipoDocumento.CERTIFICADO_EPS && def.eps === 'pendiente_lectura_insuficiente')
    || (tipo === TipoDocumento.PLAN_MEJORAMIENTO && def.planIlegible === true);
}

// ── Generación ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface EntradaDocumentoEscenario {
  definicion: DefinicionEscenario;
  estudiante: { nombre: string; documento: string };
  practica: DatosPractica;
  documento: Pick<DatosDocumento, 'id' | 'tipo' | 'version' | 'cargadoEn' | 'estado'>;
  aprobado: boolean;
}

const persona = (e: { nombre: string; documento: string }): PersonaDocumento => ({ nombre: e.nombre, tipoDocumento: 'CC', documento: e.documento });
const dia = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const menor = (a: string, b: string): string => (a < b ? a : b);

function organizacion(p: DatosPractica): { razonSocial: string; nit: string } {
  return p.empresaRazonSocial && p.empresaNit ? { razonSocial: p.empresaRazonSocial, nit: p.empresaNit } : ORGANIZACION_ARTICULADA;
}

function horasHabiles(inicio: string, fin: string): number {
  let horas = 0;
  for (let t = dia(inicio).getTime(); t <= dia(fin).getTime(); t += 86_400_000) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) horas += 8;
  }
  return horas;
}

function calificacionesDesde(nota: number, semilla: string): number[] {
  const r = prng(`seguimiento:${semilla}`);
  return CRITERIOS_SEGUIMIENTO.map(() => Math.min(5, Math.max(1, Math.round(nota + (r() - 0.5) * 1.1))));
}

function conceptoSeguimiento(nota: number): string {
  if (nota >= 4.3) return 'El practicante mostró un desempeño destacado: cumplió sus funciones con autonomía, entregó productos de buena calidad y propuso mejoras que fueron adoptadas por el área.';
  if (nota >= 3.5) return 'El practicante cumplió con las funciones asignadas y mostró disposición para aprender. Se recomienda fortalecer la planeación de sus entregas y la comunicación escrita.';
  if (nota >= 3) return 'El practicante cumplió parcialmente lo esperado. Requirió acompañamiento frecuente para culminar sus actividades.';
  return 'El practicante presentó dificultades recurrentes para cumplir los compromisos acordados; varias entregas se realizaron fuera de los tiempos establecidos y requirieron reprocesos.';
}

/** Genera el PDF de una versión de documento del escenario. `renderizar` solo se usa en las versiones escaneadas. */
export async function generarDocumentoEscenario(e: EntradaDocumentoEscenario, renderizar: RenderizarPagina): Promise<Buffer> {
  const pdf = await generarLimpio(e);
  if (!esEscaneoDegradado(e.definicion, e.documento.tipo, e.aprobado)) return pdf;
  const fecha = fechaIso(e.documento.cargadoEn);
  const titulo = e.documento.tipo === TipoDocumento.CERTIFICADO_EPS ? 'Certificado de afiliación' : 'Plan de mejoramiento de la práctica';
  return degradarComoEscaneo(pdf, `${e.documento.id}`, renderizar, metadatosDe(titulo, 'Documento escaneado', fecha));
}

function generarLimpio(e: EntradaDocumentoEscenario): Promise<Buffer> {
  const { definicion: def, practica: p, documento: d } = e;
  const programa = PROGRAMAS_ESCENARIOS[def.programa];
  const estudiante = persona(e.estudiante);
  const fecha = fechaIso(d.cargadoEn);
  const anio = d.cargadoEn.getUTCFullYear();
  if (!p.fechaInicio || !p.fechaFin) throw new Error(`${def.codigo}: la práctica no tiene fechas`);
  const inicio = fechaIso(p.fechaInicio);
  const fin = fechaIso(p.fechaFin);
  const org = organizacion(p);
  const conEmpresa = Boolean(p.empresaRazonSocial);
  const jefe = { nombre: p.jefeInmediatoNombre ?? 'Jefe del área', cargo: p.jefeInmediatoCargo ?? 'Jefe inmediato' };
  const funciones = FUNCIONES_POR_PROGRAMA[def.programa];
  const ciudad = p.ciudad ?? programa.regional;

  switch (d.tipo) {
    case TipoDocumento.CERTIFICADO_EPS: {
      const situacion: SituacionEps = def.eps ?? 'valido';
      return generarCertificadoEps({
        eps: epsDeEscenario(def, situacion, e.aprobado),
        afiliado: { ...estudiante, documento: numeroDocumentoEps(situacion, e.aprobado, estudiante.documento) },
        numeroCertificado: `${EMISORES_EPS[epsDeEscenario(def, situacion, e.aprobado)].sigla}-${anio}-${String(4100 + def.numero * 37 + d.version).padStart(6, '0')}`,
        fechaExpedicion: fechaExpedicionEps(situacion, e.aprobado, d.cargadoEn),
        fechaAfiliacion: `${2019 + (def.numero % 5)}-0${1 + (def.numero % 9)}-${String(1 + (def.numero % 27)).padStart(2, '0')}`,
        estado: 'ACTIVO', regimen: 'CONTRIBUTIVO', tipoAfiliado: 'COTIZANTE', municipio: ciudad,
        ipsPrimaria: `IPS ${['Centro Médico Andino', 'Unidad Integral Norte', 'Clínica del Parque'][def.numero % 3]}`,
      });
    }
    case TipoDocumento.CERTIFICADO_ARL: {
      const afiliacion = p.arlFechaAfiliacion ? fechaIso(p.arlFechaAfiliacion) : menor(fecha, inicio);
      return generarCertificadoArl({
        afiliado: estudiante, numeroCertificado: `PLA-${anio}-${String(88_000 + def.numero * 53).padStart(7, '0')}`,
        fechaExpedicion: fecha, fechaAfiliacion: afiliacion, finCobertura: fin,
        contratante: p.responsableArlPractica === 'cun'
          ? { nombre: 'Corporación Unificada Nacional de Educación Superior – CUN', nit: '' }
          : { nombre: org.razonSocial, nit: org.nit },
        claseRiesgo: 'Clase I (riesgo mínimo)', ocupacion: `${p.cargo ?? 'Practicante'} · ${p.area ?? 'Operaciones'}`,
      });
    }
    case TipoDocumento.ACTA_INICIO: {
      const { remuneracion, responsable } = lecturaActa(e.aprobado ? 'correcta' : (def.acta ?? 'correcta'), p);
      return generarActaInicio({
        consecutivo: `AIP-${anio}-${String(37 + def.numero * 7).padStart(4, '0')}`,
        fecha: menor(fecha, inicio), ciudad, estudiante, programa: programa.programaNombre, empresa: org,
        area: p.area ?? 'Operaciones', cargo: p.cargo ?? 'Practicante', modalidad: definicionModalidad(p.modalidad).etiqueta,
        fechaInicio: inicio, fechaFin: fin, horario: p.horario ?? 'Lunes a viernes, 8:00 a 17:00',
        responsableArl: responsable === 'cun' ? 'La institución de educación superior (CUN)' : responsable === 'empresa' ? 'La organización' : 'Por definir',
        remuneracion: remuneracion === 'remunerada' ? 'Remunerada (apoyo de sostenimiento)' : 'No remunerada',
        valor: remuneracion === 'remunerada' ? pesos(p.salario ?? 1_423_500) : 'No aplica',
        jefe, funciones, responsableInstitucional: RESPONSABLE_INSTITUCIONAL,
      });
    }
    case TipoDocumento.PLAN_MEJORAMIENTO: {
      const sinCronograma = def.planReenviado === true && d.version === 1;
      return generarPlanMejoramiento({
        codigo: `PM-${anio}-${String(def.numero).padStart(2, '0')}${d.version}`, fecha, estudiante, programa: programa.programaNombre,
        empresa: org.razonSocial, periodo: p.periodoAcademico, jefe: jefe.nombre,
        diagnostico: `Durante las primeras semanas de la práctica se identificó que ${conEmpresa ? `el área de ${(p.area ?? 'operaciones').toLowerCase()}` : 'el escenario de práctica'} presenta reprocesos en el seguimiento de solicitudes internas: la información se registra en hojas de cálculo independientes, sin responsables ni fechas de respuesta definidas, lo que dificulta conocer el estado de cada caso.`,
        objetivo: 'Reducir los tiempos de respuesta a las solicitudes internas del área mediante un registro único, con responsables y fechas de cierre, y un tablero de seguimiento semanal.',
        acciones: [
          ['Consolidar las solicitudes abiertas en un registro único', 'Solicitudes registradas / solicitudes abiertas', '100 %', 'Practicante'],
          ['Definir responsables y tiempos de respuesta por tipo de solicitud', 'Tipos de solicitud con responsable', '100 %', 'Jefe inmediato'],
          ['Construir un tablero semanal de seguimiento', 'Tableros publicados por semana', '1', 'Practicante'],
          ['Socializar el procedimiento con el equipo del área', 'Personas capacitadas', 'Mín. 80 %', 'Practicante'],
        ],
        cronograma: sinCronograma ? null : [
          { actividad: 'Levantamiento de solicitudes abiertas', semanas: [1, 2] },
          { actividad: 'Definición de responsables y tiempos', semanas: [2, 3] },
          { actividad: 'Construcción del tablero de seguimiento', semanas: [3, 4, 5] },
          { actividad: 'Socialización con el equipo', semanas: [6] },
          { actividad: 'Medición de resultados y ajustes', semanas: [7, 8] },
        ],
      });
    }
    case TipoDocumento.FORMATO_SEGUIMIENTO_FINAL: {
      const nota = def.nota ?? 4;
      return generarSeguimientoFinal({
        fecha, estudiante, programa: programa.programaNombre, empresa: org, jefe, fechaInicio: inicio, fechaFin: fin,
        horas: horasHabiles(inicio, fin), calificaciones: calificacionesDesde(nota, d.id), concepto: conceptoSeguimiento(nota), recomienda: nota >= 3.5,
      });
    }
    case TipoDocumento.CARTA_FINALIZACION:
      return generarCertificacionFinal({
        consecutivo: `TH-${anio}-${String(400 + def.numero * 3).padStart(4, '0')}`, fecha, ciudad, estudiante,
        programa: programa.programaNombre, empresa: org, area: p.area ?? 'Operaciones', cargo: p.cargo ?? 'Practicante',
        fechaInicio: inicio, fechaFin: fin, horasSemanales: 40, firmante: FIRMANTE_TALENTO_HUMANO,
      });
    default:
      throw new Error(`${def.codigo}: no hay plantilla sintética para ${d.tipo} `);
  }
}
