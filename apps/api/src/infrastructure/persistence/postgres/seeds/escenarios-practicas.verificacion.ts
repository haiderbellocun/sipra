import { createHash } from 'node:crypto';
import { EstadoPractica } from '../../../../domain/entities/practica.entity';
import { documentosExigidos, ModalidadPractica } from '../../../../domain/entities/modalidad.entity';
import { EstadoDocumento, TipoDocumento } from '../../../../domain/entities/documento.entity';
import { Pdf417DomainService } from '../../../../domain/services/pdf417.domain-service';
import { Rol } from '../../../../domain/value-objects/rol.vo';
import {
  DefinicionEscenario, DOMINIO_CORREO_ESCENARIOS, NOMBRE_ESCENARIOS, PREFIJO_ESCENARIOS, PROGRAMAS_ESCENARIOS,
  RANGO_DOCUMENTOS_ESCENARIOS, TOTAL_ESCENARIOS,
} from './escenarios-practicas.datos';
import type { PlanEscenario } from './escenarios-practicas.construccion';
import { fechaCorta, tieneMarcaSintetica } from './documentos-sinteticos';
import { DOCUMENTO_EPS_INCONSISTENTE, FECHA_EPS_VENCIDA, rutaDocumentoEscenario } from './escenarios-practicas.documentos';

/**
 * Guardas y comprobaciones de los escenarios funcionales. Puras: las usa la herramienta (antes de escribir y en
 * `verificar`) y las prueban las pruebas de unidad.
 */

export class EntornoNoPermitidoError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = 'EntornoNoPermitidoError';
  }
}

/**
 * Exclusivo de `dev`. Sin valor por defecto: la variable ausente, vacía o con otro valor (qa, pre, prod…) detiene la
 * herramienta. Es la misma decisión que la configuración aplica a `AUTH_MODO=abierto`.
 */
export function validarEntornoEscenarios(env: Record<string, string | undefined>): void {
  const ambiente = env.SIPRA_AMBIENTE;
  if (ambiente !== 'dev') {
    throw new EntornoNoPermitidoError(
      `Los escenarios sintéticos solo se siembran en dev (SIPRA_AMBIENTE=${ambiente === undefined ? '«sin definir»' : `«${ambiente}»`}). ` +
        'Se niega a correr en qa, pre y prod.',
    );
  }
}

/** Una base cuyo nombre sugiere otro ambiente no se toca aunque la variable diga dev (doble llave). */
export function validarNombreBase(nombre: string): void {
  if (/(^|[_-])(qa|pre|preprod|prod|produccion|production)($|[_-])/i.test(nombre)) {
    throw new EntornoNoPermitidoError(`La base «${nombre}» parece de otro ambiente: los escenarios solo van a dev.`);
  }
}

export interface TutorDisponible { id: string; escuelas: readonly string[] }

/**
 * Reparto equilibrado: para cada escenario con docente, entre los docentes ACTIVOS con alcance sobre la escuela del
 * programa, el de menor carga (empate: el orden recibido, que es determinista). Si ninguno cubre la escuela, el de menor
 * carga en general (el docente asignado ve la práctica aunque no tenga la escuela; la verificación lo advierte).
 */
export function distribuirTutores(
  escenarios: readonly DefinicionEscenario[], tutores: readonly TutorDisponible[],
): Map<string, TutorDisponible | null> {
  const carga = new Map<string, number>(tutores.map((t) => [t.id, 0]));
  const asignacion = new Map<string, TutorDisponible | null>();
  for (const e of escenarios) {
    if (!e.conTutor || tutores.length === 0) { asignacion.set(e.codigo, null); continue; }
    const escuela = PROGRAMAS_ESCENARIOS[e.programa].escuelaId;
    const conAlcance = tutores.filter((t) => t.escuelas.includes(escuela));
    const candidatos = conAlcance.length > 0 ? conAlcance : tutores;
    const elegido = candidatos.reduce((mejor, t) => ((carga.get(t.id) ?? 0) < (carga.get(mejor.id) ?? 0) ? t : mejor));
    carga.set(elegido.id, (carga.get(elegido.id) ?? 0) + 1);
    asignacion.set(e.codigo, elegido);
  }
  return asignacion;
}

const MODALIDADES = new Set<string>(Object.values(ModalidadPractica));
const CERRADAS: readonly EstadoPractica[] = [EstadoPractica.REPROBADA, EstadoPractica.CERTIFICADA];
const CON_ARL: readonly EstadoPractica[] = [EstadoPractica.ACTIVA, EstadoPractica.REPROBADA, EstadoPractica.CERTIFICADA];
const SIN_AFILIACION: readonly string[] = [ModalidadPractica.VALIDACION_EXPERIENCIA, ModalidadPractica.COMBINACION_FUNCIONES];

/** Lo que deben cumplir un estudiante y su práctica de escenario (en memoria o leídos de la base). */
export interface FilaEscenario {
  codigo: string;
  estudiante: { id: string; correo: string; nombre: string; documento: string | null; rol: Rol | null; activo: boolean };
  practica: {
    id: string; estudianteId: string; estado: EstadoPractica; modalidad: string; periodoAcademico: string; tutorId: string | null;
    fechaInicio: Date | null; fechaFin: Date | null; arlVerificada: boolean; arlFechaAfiliacion: Date | null;
    nota: number | null; cerradaEn: Date | null;
  } | null;
  esperado: DefinicionEscenario;
}

/** Patrón sintético que deben cumplir los estudiantes (base por defecto; la capacitación docente pasa el suyo). */
export interface PatronSintetico {
  prefijoId: string;
  correo: (correo: string) => boolean;
  nombre: (nombre: string) => boolean;
  documento: RegExp;
}

export const PATRON_BASE: PatronSintetico = {
  prefijoId: PREFIJO_ESCENARIOS,
  correo: (c) => /^prueba\.estudiante\d{2}@/.test(c) && c.endsWith(DOMINIO_CORREO_ESCENARIOS),
  nombre: (n) => n.startsWith(NOMBRE_ESCENARIOS),
  documento: RANGO_DOCUMENTOS_ESCENARIOS,
};

/** Comprobaciones comunes (sin base). Devuelve la lista de problemas; vacía = todo en orden. */
export function verificarFilas(filas: readonly FilaEscenario[], patron: PatronSintetico = PATRON_BASE): string[] {
  const problemas: string[] = [];
  const validador = new Pdf417DomainService();
  if (filas.length !== TOTAL_ESCENARIOS) problemas.push(`Se esperaban ${TOTAL_ESCENARIOS} escenarios y hay ${filas.length}`);
  const repetidos = (valores: (string | null)[]) => valores.filter((v, i) => v !== null && valores.indexOf(v) !== i);
  const correosRep = repetidos(filas.map((f) => f.estudiante.correo));
  if (correosRep.length) problemas.push(`Correo repetido entre escenarios (${correosRep.length})`);
  const docsRep = repetidos(filas.map((f) => f.estudiante.documento));
  if (docsRep.length) problemas.push(`Documento repetido entre escenarios (${docsRep.length})`);

  for (const f of filas) {
    const e = f.estudiante;
    const c = f.codigo;
    if (!e.id.startsWith(patron.prefijoId)) problemas.push(`${c}: el estudiante no usa el espacio de IDs reservado`);
    if (e.rol !== Rol.ESTUDIANTE) problemas.push(`${c}: el usuario no tiene rol estudiante`);
    if (!e.activo) problemas.push(`${c}: el estudiante no está activo`);
    // Sin PII real: correo, nombre y documento del patrón sintético reservado.
    if (!patron.correo(e.correo)) problemas.push(`${c}: correo fuera del patrón sintético`);
    if (!patron.nombre(e.nombre)) problemas.push(`${c}: nombre fuera del patrón sintético`);
    if (!e.documento || !patron.documento.test(e.documento) || validador.verificarNumero(e.documento) !== true) {
      problemas.push(`${c}: documento fuera del rango sintético o con dígito de verificación inválido`);
    }

    const p = f.practica;
    if (!p) { problemas.push(`${c}: sin práctica`); continue; }
    if (p.estudianteId !== e.id) problemas.push(`${c}: la práctica no pertenece a su estudiante`);
    if (!MODALIDADES.has(p.modalidad)) problemas.push(`${c}: modalidad desconocida`);
    if (p.periodoAcademico !== f.esperado.periodo) problemas.push(`${c}: periodo distinto del escenario`);
    if (f.esperado.conTutor && !p.tutorId) problemas.push(`${c}: debería tener docente`);
    if (!f.esperado.conTutor && p.tutorId) problemas.push(`${c}: no debería tener docente`);
    if (!p.fechaInicio || !p.fechaFin || p.fechaInicio.getTime() >= p.fechaFin.getTime()) problemas.push(`${c}: fechas incoherentes`);
    if (CON_ARL.includes(p.estado) && !SIN_AFILIACION.includes(p.modalidad)) {
      const ok = p.arlVerificada && p.arlFechaAfiliacion && p.fechaInicio
        && p.arlFechaAfiliacion.toISOString().slice(0, 10) < p.fechaInicio.toISOString().slice(0, 10);
      if (!ok) problemas.push(`${c}: compuerta ARL incumplida`);
    }
    if (CERRADAS.includes(p.estado)) {
      if (p.nota === null || p.cerradaEn === null) problemas.push(`${c}: cerrada sin nota o sin fecha de cierre`);
      if (p.estado === EstadoPractica.REPROBADA && (p.nota ?? 0) >= 3) problemas.push(`${c}: reprobada con nota aprobatoria`);
      if (p.estado === EstadoPractica.CERTIFICADA && (p.nota ?? 0) < 3) problemas.push(`${c}: cerrada sin nota aprobatoria`);
    } else if (p.cerradaEn !== null) {
      problemas.push(`${c}: fecha de cierre en una práctica abierta`);
    }
    if (p.nota !== null && (p.nota < 0 || p.nota > 5)) problemas.push(`${c}: nota fuera de 0–5`);
  }
  return problemas;
}

/** Atajo para los planes en memoria (antes de escribir). */
export function verificarPlanes(planes: readonly PlanEscenario[], patron: PatronSintetico = PATRON_BASE): string[] {
  return verificarFilas(planes.map((pl) => ({
    codigo: pl.definicion.codigo, estudiante: pl.estudiante, esperado: pl.definicion,
    practica: {
      id: pl.practica.id, estudianteId: pl.practica.estudianteId, estado: pl.practica.estado, modalidad: pl.practica.modalidad,
      periodoAcademico: pl.practica.periodoAcademico, tutorId: pl.practica.tutorId, fechaInicio: pl.practica.fechaInicio,
      fechaFin: pl.practica.fechaFin, arlVerificada: pl.practica.arlVerificada, arlFechaAfiliacion: pl.practica.arlFechaAfiliacion,
      nota: pl.practica.nota, cerradaEn: pl.practica.cerradaEn,
    },
  })), patron);
}

// ── Documentos sintéticos ───────────────────────────────────────────────────────────────────────────────────────────

/** Una versión de documento de escenario, con su archivo leído del almacenamiento y su texto digital (si lo tiene). */
export interface DocumentoRevisado {
  id: string;
  codigo: string;
  tipo: TipoDocumento;
  version: number;
  estado: EstadoDocumento;
  practicaId: string;
  ruta: string;
  hash: string;
  nombreOriginal: string;
  /** null: no se pudo leer del almacenamiento. */
  contenido: Buffer | null;
  /** Texto digital de la primera página (pdf.js); '' en un escaneo sin capa de texto. */
  texto: string;
}

export interface PracticaRevisada {
  codigo: string;
  documentoEstudiante: string;
  modalidad: ModalidadPractica;
  responsableArlPractica: string | null;
  tipoRemuneracion: string | null;
}

/** Palabras que delatarían el escenario en un nombre de archivo visible. */
const NOMBRE_REVELADOR = /\bE\d{2}\b|E\d{2}[-_]|prueba|error|inconsist|vencid|ilegib|fallid|sintetic/i;
const normalizar = (t: string): string => t.replace(/\s+/g, ' ');

/**
 * Comprobaciones de los documentos precargados: archivo presente, no vacío, PDF, huella, marca sintética en metadatos,
 * ruta del almacenamiento de la práctica (determinista), sin duplicados, nombre natural; y que el CONTENIDO cumpla el
 * propósito: discrepancias reales donde el escenario las pide, coincidencia donde no, escaneo sin capa de texto, dos
 * versiones en E11 y expediente completo en E15/E16.
 */
export function verificarDocumentos(docs: readonly DocumentoRevisado[], practicas: readonly PracticaRevisada[]): string[] {
  const problemas: string[] = [];
  const porCodigo = new Map(practicas.map((p) => [p.codigo, p]));
  const repetidos = (valores: string[]) => valores.filter((v, i) => valores.indexOf(v) !== i);

  for (const d of docs) {
    const id = `${d.codigo} ${d.tipo} v${d.version}`;
    if (!d.contenido) { problemas.push(`${id}: archivo ausente en el almacenamiento`); continue; }
    if (d.contenido.length === 0) problemas.push(`${id}: archivo vacío`);
    if (createHash('sha256').update(d.contenido).digest('hex') !== d.hash) problemas.push(`${id}: la huella no coincide`);
    if (!tieneMarcaSintetica(d.contenido)) problemas.push(`${id}: el PDF no declara su carácter sintético en los metadatos`);
    if (d.ruta !== rutaDocumentoEscenario(d)) problemas.push(`${id}: ruta fuera de la convención del almacenamiento de la práctica`);
    if (NOMBRE_REVELADOR.test(d.nombreOriginal)) problemas.push(`${id}: el nombre de archivo delata el escenario`);
  }
  for (const r of repetidos(docs.map((d) => d.ruta))) problemas.push(`ruta duplicada: ${r}`);
  for (const h of repetidos(docs.map((d) => d.hash))) problemas.push(`archivo duplicado (huella ${h.slice(0, 12)}…)`);
  for (const k of repetidos(docs.map((d) => `${d.practicaId}/${d.tipo}/${d.version}`))) problemas.push(`versión duplicada: ${k}`);

  const de = (codigo: string, tipo: TipoDocumento) => docs.filter((d) => d.codigo === codigo && d.tipo === tipo);
  const vigente = (codigo: string, tipo: TipoDocumento) => de(codigo, tipo).sort((a, b) => b.version - a.version)[0];
  const texto = (codigo: string, tipo: TipoDocumento) => normalizar(vigente(codigo, tipo)?.texto ?? '');
  const exigir = (ok: boolean, mensaje: string) => { if (!ok) problemas.push(mensaje); };
  const doc = (codigo: string) => porCodigo.get(codigo)?.documentoEstudiante ?? '¿?';

  // EPS: correcto, inconsistente, vencido y escaneo con lectura insuficiente.
  exigir(texto('E07', TipoDocumento.CERTIFICADO_EPS).includes(doc('E07')), 'E07: el certificado EPS no muestra el documento del estudiante');
  const e08 = texto('E08', TipoDocumento.CERTIFICADO_EPS);
  exigir(e08.includes(DOCUMENTO_EPS_INCONSISTENTE) && !e08.includes(doc('E08')), 'E08: el certificado EPS no difiere de la práctica');
  exigir(texto('E09', TipoDocumento.CERTIFICADO_EPS).includes(fechaCorta(FECHA_EPS_VENCIDA)), 'E09: el certificado EPS no lleva la expedición vencida');
  exigir(Boolean(vigente('E06', TipoDocumento.CERTIFICADO_EPS)) && texto('E06', TipoDocumento.CERTIFICADO_EPS) === '', 'E06: el certificado EPS no es un escaneo sin capa de texto');
  exigir(Boolean(vigente('E10', TipoDocumento.PLAN_MEJORAMIENTO)) && texto('E10', TipoDocumento.PLAN_MEJORAMIENTO) === '', 'E10: el plan ilegible no es un escaneo sin capa de texto');

  // Actas: E12 coincide; E13 difiere en el responsable de la ARL; E14, en la remuneración.
  const acta = (codigo: string) => {
    const t = texto(codigo, TipoDocumento.ACTA_INICIO);
    const p = porCodigo.get(codigo);
    return {
      existe: t.length > 0,
      arlIgual: t.includes('(CUN)') === (p?.responsableArlPractica === 'cun'),
      remuneracionIgual: t.includes('No remunerada') === (p?.tipoRemuneracion !== 'remunerada'),
    };
  };
  const [e12, e13, e14] = ['E12', 'E13', 'E14'].map(acta);
  exigir(e12.existe && e12.arlIgual && e12.remuneracionIgual, 'E12: el acta no coincide con la práctica');
  exigir(e13.existe && !e13.arlIgual, 'E13: el acta no difiere de la práctica en el responsable de la ARL');
  exigir(e14.existe && !e14.remuneracionIgual, 'E14: el acta no difiere de la práctica en la remuneración');

  // Versiones y expedientes completos.
  exigir(de('E11', TipoDocumento.PLAN_MEJORAMIENTO).length >= 2, 'E11: el plan de mejoramiento no tiene dos versiones');
  for (const codigo of ['E15', 'E16']) {
    const p = porCodigo.get(codigo);
    const faltan = p ? documentosExigidos(p.modalidad).filter((t) => !de(codigo, t).some((d) => d.estado === EstadoDocumento.APROBADO)) : ['práctica'];
    exigir(faltan.length === 0, `${codigo}: faltan documentos aprobados para el cierre (${faltan.join(', ')})`);
  }
  return problemas;
}
