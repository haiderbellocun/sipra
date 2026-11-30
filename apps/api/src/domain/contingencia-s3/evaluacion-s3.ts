import { createHash } from 'node:crypto';
import { normalizarDocumento } from '../services/normalizacion-identidad';

/**
 * Evaluación documental S3 de la contingencia del SGP (`new-docs-practicas/docs/`): reglas PURAS (DOCUMENTO-TECNICO §7.38).
 *
 * Relación DEMOSTRADA: `docs/<carpeta>/<archivo>` con `<carpeta> = MD5(source_record_id)` (id de práctica del SGP, en
 * decimal). Una carpeta = una práctica. El MD5 no protege nada: es solo cómo el SGP nombraba la carpeta.
 * Flujo: S3 → carpeta/práctica → estudiante → identidad → documento → evaluación → datos estructurados.
 */

// ── Ejecución: estados y etapas ─────────────────────────────────────────────

export const ETAPAS_EVALUACION = ['descubriendo', 'evaluando', 'resolviendo', 'validando', 'consolidando'] as const;
export type EtapaEvaluacion = (typeof ETAPAS_EVALUACION)[number];
export const ESTADOS_EVALUACION = ['pendiente', ...ETAPAS_EVALUACION, 'pausado', 'completado', 'cancelado', 'error'] as const;
export type EstadoEvaluacion = (typeof ESTADOS_EVALUACION)[number];
/** Ocupan el bucket (una sola a la vez, índice único parcial). */
export const ESTADOS_ACTIVOS: readonly EstadoEvaluacion[] = ['pendiente', ...ETAPAS_EVALUACION, 'pausado', 'error'];
/** El trabajador las avanza. */
export const ESTADOS_EN_MARCHA: readonly EstadoEvaluacion[] = ['pendiente', ...ETAPAS_EVALUACION];
export const numeroEtapa = (e: EtapaEvaluacion): number => ETAPAS_EVALUACION.indexOf(e) + 1;
export const ROTULO_ETAPA: Record<EtapaEvaluacion, string> = {
  descubriendo: 'Descubriendo documentos', evaluando: 'Procesando documentos', resolviendo: 'Resolviendo estudiantes y prácticas',
  validando: 'Validando reglas institucionales', consolidando: 'Consolidando resultados',
};

export type AlcanceEvaluacion = 'prueba' | 'completo';
export const LIMITE_CARPETAS_PRUEBA_MAXIMO = 1000;

// ── Estado de proceso de cada documento (separado del tipo documental) ──────

export const ESTADOS_PROCESO = [
  'descubierto', 'metadata_ok', 'clasificado_nombre', 'pendiente_contenido', 'leyendo', 'texto_extraido', 'ocr', 'procesado',
  'no_soportado', 'ilegible', 'error',
] as const;
export type EstadoProceso = (typeof ESTADOS_PROCESO)[number];
/** Terminales: el documento ya fue evaluado (con o sin contenido legible). Cuentan para el porcentaje. */
export const ESTADOS_PROCESO_TERMINALES: readonly EstadoProceso[] = ['procesado', 'no_soportado', 'ilegible', 'error'];

// ── Carpeta → práctica SGP (MD5 del source_record_id) ──────────────────────

/** `source_record_id` → nombre de carpeta: MD5 en hexadecimal minúsculas del id en decimal, sin espacios ni ceros extra. */
export function carpetaDeSourceRecordId(sourceRecordId: string): string {
  return createHash('md5').update(sourceRecordId.trim(), 'utf8').digest('hex');
}

export const esIdentificadorMd5 = (carpeta: string): boolean => /^[0-9a-f]{32}$/.test(carpeta);

export type EstadoVinculo = 'exact' | 'probable' | 'ambiguous' | 'unmatched' | 'practica_no_disponible';
export const METODO_VINCULO = 'md5_source_record_id' as const;

export interface PracticaSgpVinculable { sourceRecordId: string; studentKey: string | null; hmacKeyVersion: string | null }

export interface VinculoCarpeta {
  estado: EstadoVinculo;
  metodo: typeof METODO_VINCULO | null;
  confianza: 'exact' | null;
  sourceRecordId: string | null;
  studentKey: string | null;
  hmacKeyVersion: string | null;
  evidencia: string[];
}

/**
 * Vínculo carpeta → práctica → estudiante por la búsqueda inversa MD5(source_record_id) de las prácticas EXISTENTES.
 *  - exact: la carpeta es el MD5 de exactamente una práctica histórica con estudiante;
 *  - ambiguous: más de una práctica con ese MD5 (no debería ocurrir);
 *  - practica_no_disponible: MD5 válido sin práctica en el histórico publicado (p. ej. posterior al corte). Se conserva;
 *  - unmatched: el nombre no es un MD5 (no puede ser una práctica).
 */
export function decidirVinculo(carpeta: string, practicas: PracticaSgpVinculable[]): VinculoCarpeta {
  const vacio = { metodo: null, confianza: null, sourceRecordId: null, studentKey: null, hmacKeyVersion: null };
  if (!esIdentificadorMd5(carpeta)) return { ...vacio, estado: 'unmatched', evidencia: ['IDENTIFICADOR_NO_MD5'] };
  if (practicas.length === 0) return { ...vacio, estado: 'practica_no_disponible', metodo: METODO_VINCULO, evidencia: ['MD5_SIN_PRACTICA_EN_HISTORICO'] };
  if (practicas.length > 1) return { ...vacio, estado: 'ambiguous', metodo: METODO_VINCULO, evidencia: ['MD5_VARIAS_PRACTICAS'] };
  const p = practicas[0];
  if (!p.studentKey) {
    return { ...vacio, estado: 'unmatched', metodo: METODO_VINCULO, sourceRecordId: p.sourceRecordId, evidencia: ['PRACTICA_SIN_ESTUDIANTE'] };
  }
  return {
    estado: 'exact', metodo: METODO_VINCULO, confianza: 'exact', sourceRecordId: p.sourceRecordId, studentKey: p.studentKey,
    hmacKeyVersion: p.hmacKeyVersion, evidencia: ['MD5_SOURCE_RECORD_ID', 'PRACTICA_EN_HISTORICO_PUBLICADO'],
  };
}

// ── Estructura de la key ─────────────────────────────────────────────────────

export const CARPETA_RAIZ = '(raiz)';
export interface PartesClave { carpeta: string; nombre: string; extension: string | null }

export function partesDeClave(clave: string, prefijo: string): PartesClave {
  const resto = clave.slice(prefijo.length);
  const barra = resto.indexOf('/');
  const carpeta = barra > 0 ? resto.slice(0, barra) : CARPETA_RAIZ;
  const nombre = barra > 0 ? resto.slice(barra + 1) : resto;
  const base = nombre.slice(nombre.lastIndexOf('/') + 1);
  const m = base.match(/\.([A-Za-z0-9]{1,10})$/);
  return { carpeta, nombre, extension: m ? m[1].toLowerCase() : null };
}

/** Nombre apto para mostrar a administración: secuencias de 6+ dígitos enmascaradas. Nunca va a logs. */
export function nombreArchivoSeguro(nombre: string): string {
  return nombre.replace(/\d{6,}/g, (d) => `••••${d.slice(-4)}`);
}

/** Documento enmascarado como en el resto de SIPRA: solo los 4 últimos dígitos. */
export function enmascararIdentificacion(numero: string | null): string | null {
  if (!numero) return null;
  return numero.length <= 4 ? '••••' : `${'•'.repeat(Math.min(6, numero.length - 4))}${numero.slice(-4)}`;
}

// ── Catálogo documental (más amplio que SIPRA) ──────────────────────────────

export interface TipoDocumentalS3 { codigo: string; nombre: string; tipoSipra: string | null }
export const CATALOGO_TIPOS_S3: readonly TipoDocumentalS3[] = [
  { codigo: 'certificado_eps', nombre: 'Certificado de afiliación a EPS', tipoSipra: 'certificado_eps' },
  { codigo: 'certificado_arl', nombre: 'Certificado o constancia de ARL', tipoSipra: 'certificado_arl' },
  { codigo: 'certificado_laboral', nombre: 'Certificado laboral', tipoSipra: 'certificacion_laboral' },
  { codigo: 'certificado_laboral_funciones', nombre: 'Certificado laboral con funciones', tipoSipra: 'certificado_laboral_funciones' },
  { codigo: 'contrato_laboral', nombre: 'Contrato laboral', tipoSipra: 'contrato_laboral' },
  { codigo: 'contrato_aprendizaje', nombre: 'Contrato de aprendizaje', tipoSipra: 'contrato_aprendizaje' },
  { codigo: 'rut_natural', nombre: 'RUT persona natural', tipoSipra: 'rut_natural' },
  { codigo: 'rut_juridico', nombre: 'RUT persona jurídica', tipoSipra: 'rut_juridico' },
  { codigo: 'rut', nombre: 'RUT (tipo de persona no determinado)', tipoSipra: null },
  { codigo: 'camara_comercio', nombre: 'Certificado de Cámara de Comercio', tipoSipra: 'camara_comercio' },
  { codigo: 'acta_inicio', nombre: 'Acta de iniciación', tipoSipra: 'acta_inicio' },
  { codigo: 'manual_funciones', nombre: 'Manual de funciones', tipoSipra: null },
  { codigo: 'evaluacion_desempeno', nombre: 'Evaluación de desempeño', tipoSipra: null },
  { codigo: 'formato_seguimiento', nombre: 'Formato de seguimiento', tipoSipra: null },
  { codigo: 'formato_seguimiento_final', nombre: 'Formato de seguimiento final', tipoSipra: 'formato_seguimiento_final' },
  { codigo: 'plan_mejoramiento', nombre: 'Plan de mejoramiento', tipoSipra: 'plan_mejoramiento' },
  { codigo: 'propuesta_plan_mejoramiento', nombre: 'Propuesta de plan de mejoramiento', tipoSipra: null },
  { codigo: 'avance_plan_mejoramiento', nombre: 'Avance del plan de mejoramiento', tipoSipra: 'avance_plan_mejoramiento' },
  { codigo: 'documento_final_plan_mejoramiento', nombre: 'Documento final del plan de mejoramiento', tipoSipra: null },
  { codigo: 'formato_finalizacion', nombre: 'Formato de finalización', tipoSipra: null },
  { codigo: 'carta_finalizacion', nombre: 'Carta de finalización', tipoSipra: 'carta_finalizacion' },
  { codigo: 'plan_practica', nombre: 'Plan de práctica', tipoSipra: null },
  { codigo: 'plantilla_profesional', nombre: 'Plantilla profesional', tipoSipra: null },
  { codigo: 'planilla_aportes', nombre: 'Planilla de aportes', tipoSipra: 'planilla_aportes' },
  { codigo: 'documento_identidad', nombre: 'Documento de identidad', tipoSipra: 'cedula' },
  { codigo: 'hoja_vida', nombre: 'Hoja de vida', tipoSipra: null },
  { codigo: 'otro', nombre: 'Otro documento (reconocido, no modelado)', tipoSipra: null },
  { codigo: 'no_determinado', nombre: 'No determinado', tipoSipra: null },
];

export type MetodoClasificacion = 'filename' | 'metadata' | 'contenido_nativo' | 'ocr_local' | 'manual';
export type Confianza = 'alta' | 'media' | 'baja';
export interface Clasificacion { tipo: string; metodo: MetodoClasificacion; confianza: Confianza; evidencia: string[] }

export const VERSION_CLASIFICADOR = 'evaluacion/2';

const REGLAS_NOMBRE: readonly [string, RegExp, Confianza, string][] = [
  ['documento_final_plan_mejoramiento', /documento final.*plan.*mejora/, 'alta', 'NOMBRE_DOC_FINAL_PLAN_MEJORA'],
  ['propuesta_plan_mejoramiento', /propuesta.*plan.*mejora/, 'alta', 'NOMBRE_PROPUESTA_PLAN_MEJORA'],
  ['avance_plan_mejoramiento', /avance.*plan.*mejora/, 'alta', 'NOMBRE_AVANCE_PLAN_MEJORA'],
  ['plan_mejoramiento', /plan.{0,8}mejora/, 'alta', 'NOMBRE_PLAN_MEJORA'],
  ['formato_seguimiento_final', /seguimiento.{0,12}final/, 'alta', 'NOMBRE_SEGUIMIENTO_FINAL'],
  ['formato_seguimiento', /seguimiento/, 'media', 'NOMBRE_SEGUIMIENTO'],
  ['evaluacion_desempeno', /evaluacion.{0,8}desempen/, 'alta', 'NOMBRE_EVALUACION_DESEMPENO'],
  ['contrato_aprendizaje', /contrato.{0,12}aprendiz/, 'alta', 'NOMBRE_CONTRATO_APRENDIZAJE'],
  ['contrato_laboral', /contrato/, 'media', 'NOMBRE_CONTRATO'],
  ['certificado_laboral_funciones', /(certific|constancia).*(laboral|trabajo).*funcion|funcion.*(certific|constancia).*(laboral|trabajo)/, 'alta', 'NOMBRE_CERT_LABORAL_FUNCIONES'],
  ['certificado_laboral', /(certific\w*|constancia) (laboral|de trabajo|trabajo)/, 'alta', 'NOMBRE_CERT_LABORAL'],
  ['manual_funciones', /manual.{0,8}funcion/, 'alta', 'NOMBRE_MANUAL_FUNCIONES'],
  ['certificado_arl', /\barl\b|riesgos? laborales|constancia ?arl/, 'alta', 'NOMBRE_ARL'],
  ['planilla_aportes', /planilla|\bpila\b|aportes/, 'media', 'NOMBRE_PLANILLA'],
  ['certificado_eps', /\beps\b|\badres\b|afiliacion.{0,12}salud|salud/, 'media', 'NOMBRE_EPS'],
  ['acta_inicio', /acta.{0,8}inici/, 'alta', 'NOMBRE_ACTA_INICIO'],
  ['carta_finalizacion', /carta.{0,12}(finaliz|terminac)/, 'alta', 'NOMBRE_CARTA_FINALIZACION'],
  ['formato_finalizacion', /finaliz|terminacion/, 'media', 'NOMBRE_FINALIZACION'],
  ['plan_practica', /plan.{0,4}(de )?practica/, 'media', 'NOMBRE_PLAN_PRACTICA'],
  ['camara_comercio', /camara.{0,8}comercio|existencia y representacion/, 'alta', 'NOMBRE_CAMARA'],
  ['rut', /\brut\b/, 'media', 'NOMBRE_RUT'],
  ['plantilla_profesional', /plantilla/, 'media', 'NOMBRE_PLANTILLA'],
  ['hoja_vida', /hoja.{0,4}vida|curriculum/, 'media', 'NOMBRE_HOJA_VIDA'],
  ['documento_identidad', /\bcedula\b|documento de identidad/, 'media', 'NOMBRE_DOC_IDENTIDAD'],
  ['manual_funciones', /\bfunciones\b/, 'baja', 'NOMBRE_FUNCIONES'],
];
const EXTENSIONES_NO_DOCUMENTALES = new Set(['php', 'html', 'htm', 'js', 'db', 'ini', 'tmp', 'ds_store', 'lnk']);

export function normalizarNombre(nombre: string): string {
  const base = nombre.slice(nombre.lastIndexOf('/') + 1).replace(/\.[A-Za-z0-9]{1,10}$/, '');
  return base.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[_\-.+]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Nivel 2: clasificación por nombre y extensión. Nunca descarta: lo desconocido queda `no_determinado`. */
export function clasificarPorNombre(nombre: string, extension: string | null): Clasificacion {
  if (extension && EXTENSIONES_NO_DOCUMENTALES.has(extension)) return { tipo: 'otro', metodo: 'filename', confianza: 'alta', evidencia: ['EXTENSION_NO_DOCUMENTAL'] };
  const n = normalizarNombre(nombre);
  for (const [tipo, re, confianza, evidencia] of REGLAS_NOMBRE) if (re.test(n)) return { tipo, metodo: 'filename', confianza, evidencia: [evidencia] };
  return { tipo: 'no_determinado', metodo: 'filename', confianza: 'baja', evidencia: [/certific|constancia/.test(n) ? 'CERTIFICADO_GENERICO' : 'SIN_PATRON'] };
}

/** Señales de CONTENIDO (texto normalizado: mayúsculas sin tildes). Más fuertes que el nombre. */
const REGLAS_CONTENIDO: readonly [string, RegExp, Confianza, string][] = [
  ['documento_final_plan_mejoramiento', /DOCUMENTO FINAL[\s\S]{0,40}PLAN DE MEJORAMIENTO/, 'alta', 'CONTENIDO_DOC_FINAL_PLAN'],
  ['propuesta_plan_mejoramiento', /PROPUESTA[\s\S]{0,30}PLAN DE MEJORAMIENTO/, 'alta', 'CONTENIDO_PROPUESTA_PLAN'],
  ['avance_plan_mejoramiento', /AVANCE[\s\S]{0,30}PLAN DE MEJORAMIENTO/, 'alta', 'CONTENIDO_AVANCE_PLAN'],
  ['plan_mejoramiento', /PLAN DE MEJORAMIENTO/, 'alta', 'CONTENIDO_PLAN_MEJORA'],
  ['formato_seguimiento_final', /SEGUIMIENTO FINAL|FORMATO DE SEGUIMIENTO[\s\S]{0,20}FINAL/, 'alta', 'CONTENIDO_SEGUIMIENTO_FINAL'],
  ['evaluacion_desempeno', /EVALUACION (?:DEL |DE )?DESEMPENO/, 'alta', 'CONTENIDO_EVALUACION_DESEMPENO'],
  ['formato_seguimiento', /FORMATO DE SEGUIMIENTO|SEGUIMIENTO (?:A LA |DE LA )?PRACTICA/, 'media', 'CONTENIDO_SEGUIMIENTO'],
  ['acta_inicio', /ACTA DE INICI(?:O|ACION)/, 'alta', 'CONTENIDO_ACTA_INICIO'],
  ['contrato_aprendizaje', /CONTRATO DE APRENDIZAJE/, 'alta', 'CONTENIDO_CONTRATO_APRENDIZAJE'],
  ['contrato_laboral', /CONTRATO (?:INDIVIDUAL )?DE TRABAJO|CONTRATO LABORAL|CONTRATO DE PRESTACION DE SERVICIOS/, 'alta', 'CONTENIDO_CONTRATO'],
  ['manual_funciones', /MANUAL DE FUNCIONES/, 'alta', 'CONTENIDO_MANUAL_FUNCIONES'],
  ['camara_comercio', /CAMARA DE COMERCIO[\s\S]{0,200}(?:CERTIFICADO DE EXISTENCIA|MATRICULA MERCANTIL)/, 'alta', 'CONTENIDO_CAMARA'],
  ['rut', /REGISTRO UNICO TRIBUTARIO|FORMULARIO DEL REGISTRO UNICO/, 'alta', 'CONTENIDO_RUT'],
  ['planilla_aportes', /PLANILLA INTEGRADA DE LIQUIDACION|PLANILLA DE APORTES|\bPILA\b/, 'media', 'CONTENIDO_PLANILLA'],
  ['carta_finalizacion', /CARTA DE (?:FINALIZACION|TERMINACION)|TERMINACION DE (?:LA )?PRACTICA/, 'media', 'CONTENIDO_FINALIZACION'],
  ['certificado_laboral_funciones', /(?:CERTIFICA|HACE CONSTAR)[\s\S]{0,400}(?:LABORA|TRABAJ|VINCULAD)[\s\S]{0,600}FUNCIONES/, 'alta', 'CONTENIDO_CERT_LABORAL_FUNCIONES'],
  ['certificado_laboral', /(?:CERTIFICA|HACE CONSTAR)[\s\S]{0,400}(?:LABORA|TRABAJ|VINCULAD)/, 'media', 'CONTENIDO_CERT_LABORAL'],
  ['hoja_vida', /HOJA DE VIDA|PERFIL PROFESIONAL[\s\S]{0,400}EXPERIENCIA/, 'media', 'CONTENIDO_HOJA_VIDA'],
];

export function normalizarContenido(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[ \t]+/g, ' ');
}

export interface SenalesExternas { eps: { tipo: string; motivos: string[] }; arl: { tipo: string; motivos: string[] } }

/**
 * Nivel 3: clasificación por contenido. Usa los clasificadores EPS/ARL de SIPRA (pasados como señales) y reglas propias.
 * Si el contenido no decide, conserva la clasificación por nombre (nunca la empeora).
 */
export function clasificarPorContenido(textoNormalizado: string, porNombre: Clasificacion, metodo: 'contenido_nativo' | 'ocr_local', senales: SenalesExternas): Clasificacion {
  if (senales.eps.tipo === 'certificado_eps_probable') return { tipo: 'certificado_eps', metodo, confianza: 'alta', evidencia: ['CONTENIDO_EPS', ...senales.eps.motivos.slice(0, 3)] };
  if (senales.arl.tipo === 'certificado_arl_probable') return { tipo: 'certificado_arl', metodo, confianza: 'alta', evidencia: ['CONTENIDO_ARL', ...senales.arl.motivos.slice(0, 3)] };
  for (const [tipo, re, confianza, evidencia] of REGLAS_CONTENIDO) {
    if (!re.test(textoNormalizado)) continue;
    if (tipo === 'rut') {
      const juridica = /PERSONA JURIDICA|RAZON SOCIAL/.test(textoNormalizado);
      const natural = /PERSONA NATURAL|PRIMER APELLIDO/.test(textoNormalizado);
      return { tipo: juridica && !natural ? 'rut_juridico' : natural && !juridica ? 'rut_natural' : 'rut', metodo, confianza, evidencia: [evidencia] };
    }
    // El nombre puede ser más específico que el contenido genérico («seguimiento» vs «seguimiento final»).
    if (confianza !== 'alta' && porNombre.confianza === 'alta' && porNombre.tipo !== 'no_determinado') return porNombre;
    return { tipo, metodo, confianza, evidencia: [evidencia] };
  }
  return porNombre;
}

/** Prioridad de lectura de contenido: primero lo que identifica al estudiante (1 = más alta). */
export function prioridadDeTipo(tipo: string): number {
  switch (tipo) {
    case 'certificado_eps': return 1;
    case 'certificado_arl': return 2;
    case 'contrato_laboral': case 'contrato_aprendizaje': return 3;
    case 'certificado_laboral': case 'certificado_laboral_funciones': return 4;
    case 'acta_inicio': return 5;
    case 'formato_seguimiento': case 'formato_seguimiento_final': case 'evaluacion_desempeno': case 'plan_practica': return 6;
    case 'no_determinado': return 6;
    default: return 7;
  }
}

// ── Formato real y soporte de lectura ───────────────────────────────────────

export type FormatoReal = 'pdf' | 'png' | 'jpeg' | 'gif' | 'tiff' | 'webp' | 'bmp' | 'zip' | 'ole' | 'texto' | 'desconocido';

/** Formato por firma de bytes (no por la extensión). `zip` incluye DOCX/XLSX/PPTX; `ole` incluye DOC/XLS/PPT antiguos. */
export function formatoPorFirma(cabecera: Buffer): FormatoReal {
  const b = cabecera;
  const es = (...bytes: number[]) => bytes.every((x, i) => b[i] === x);
  if (es(0x25, 0x50, 0x44, 0x46)) return 'pdf';
  if (es(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (es(0xff, 0xd8, 0xff)) return 'jpeg';
  if (es(0x47, 0x49, 0x46, 0x38)) return 'gif';
  if (es(0x49, 0x49, 0x2a, 0x00) || es(0x4d, 0x4d, 0x00, 0x2a)) return 'tiff';
  if (es(0x52, 0x49, 0x46, 0x46) && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (es(0x42, 0x4d)) return 'bmp';
  if (es(0x50, 0x4b, 0x03, 0x04)) return 'zip';
  if (es(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return 'ole';
  if (b.length > 0 && [...b.subarray(0, Math.min(512, b.length))].every((x) => x === 9 || x === 10 || x === 13 || (x >= 32 && x < 127) || x >= 128)) return 'texto';
  return 'desconocido';
}

export const MIME_DE_FORMATO: Record<FormatoReal, string | null> = {
  pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', tiff: 'image/tiff', webp: 'image/webp', bmp: 'image/bmp',
  zip: 'application/zip', ole: 'application/x-ole-storage', texto: 'text/plain', desconocido: null,
};

// ── Datos estructurados y candidatos de identidad ───────────────────────────

export type OrigenIdentificacion = 'eps_afiliado' | 'arl_trabajador' | 'etiqueta_cc' | 'identificado_con';

export interface CandidatoIdentificacion {
  tipo: 'CC' | 'TI' | 'CE' | 'PA' | null;
  numero: string;
  origen: OrigenIdentificacion;
  /** Documento de UNA sola persona (certificado de afiliación): su número es del titular. */
  titular: boolean;
}

export interface DatosEstructurados {
  candidatos: CandidatoIdentificacion[];
  nits: string[];
  eps: string | null;
  arl: string | null;
  fechas: string[];
  indicadores: string[];
  /** Solo para cifrar: nunca a logs ni en claro en la base. */
  nombreTitular: string | null;
}

/** Cédula colombiana razonable (lógica de SIPRA): 6 a 10 dígitos, sin ceros a la izquierda, no todos iguales. */
export function cedulaRazonable(numero: string): boolean {
  return /^[1-9]\d{5,9}$/.test(numero) && !/^(\d)\1+$/.test(numero);
}

const ARLS: readonly [string, RegExp][] = [
  ['POSITIVA', /POSITIVA/], ['SURA', /\bSURA\b|SURAMERICANA/], ['COLMENA', /COLMENA/], ['AXA COLPATRIA', /AXA|COLPATRIA/],
  ['BOLIVAR', /SEGUROS BOLIVAR|\bBOLIVAR\b/], ['LA EQUIDAD', /EQUIDAD SEGUROS|LA EQUIDAD/], ['ALFA', /SEGUROS ALFA|\bALFA\b/],
  ['LIBERTY', /LIBERTY/], ['MAPFRE', /MAPFRE/],
];
const EPSS: readonly [string, RegExp][] = [
  ['NUEVA EPS', /NUEVA EPS/], ['SANITAS', /SANITAS/], ['SURA', /EPS SURA|SURAMERICANA/], ['COMPENSAR', /COMPENSAR/],
  ['SALUD TOTAL', /SALUD TOTAL/], ['FAMISANAR', /FAMISANAR/], ['COOSALUD', /COOSALUD/], ['MUTUAL SER', /MUTUAL SER/],
  ['SAVIA SALUD', /SAVIA SALUD/], ['ALIANSALUD', /ALIANSALUD/], ['CAPRESOCA', /CAPRESOCA/], ['EMSSANAR', /EMSSANAR/],
  ['ASMET SALUD', /ASMET/], ['CAJACOPI', /CAJACOPI/], ['COMFENALCO', /COMFENALCO/], ['CAPITAL SALUD', /CAPITAL SALUD/],
  ['SERVICIO OCCIDENTAL DE SALUD', /OCCIDENTAL DE SALUD|\bSOS\b/], ['COMPARTA', /COMPARTA/], ['DUSAKAWI', /DUSAKAWI/],
];

/** Números de identificación ETIQUETADOS (nunca un número suelto): «C.C. 1.032.456.786», «identificado con cédula … 1032456786». */
function candidatosEtiquetados(t: string): { numero: string; tipo: CandidatoIdentificacion['tipo']; origen: OrigenIdentificacion }[] {
  const out: { numero: string; tipo: CandidatoIdentificacion['tipo']; origen: OrigenIdentificacion }[] = [];
  const num = '(\\d{1,3}(?:[.,\\s]\\d{3}){1,3}|\\d{6,10})(?!\\d)';
  const patrones: [RegExp, OrigenIdentificacion][] = [
    [new RegExp(`(?:C\\.\\s?C\\.?|CC|CEDULA(?: DE CIUDADANIA)?|DOCUMENTO DE IDENTIDAD|IDENTIFICACION|NO\\.? DE DOCUMENTO|NUMERO DE DOCUMENTO)[\\s:.#°ºNO]{0,8}${num}`, 'g'), 'etiqueta_cc'],
    [new RegExp(`IDENTIFICAD[OA] CON[\\s\\S]{0,40}?${num}`, 'g'), 'identificado_con'],
  ];
  for (const [re, origen] of patrones) {
    for (const m of t.matchAll(re)) {
      const previo = t.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0);
      if (/NIT\W*$/.test(previo)) continue; // un NIT no es una cédula
      const d = normalizarDocumento(m[1]);
      if (d.numero && cedulaRazonable(d.numero)) out.push({ numero: d.numero, tipo: /EXTRANJERIA|C\.?\s?E\b/.test(m[0]) ? 'CE' : 'CC', origen });
    }
  }
  return out;
}

/**
 * Datos estructurados de un documento a partir de su texto. `documentoEps` / `nombreEps`: campos ya extraídos por el
 * extractor de EPS de SIPRA (si el documento es un certificado de EPS). Devuelve SOLO lo necesario, nunca el texto.
 */
export function extraerDatosEstructurados(
  textoNormalizado: string,
  tipo: string,
  eps: { documento: string | null; nombre: string | null; entidad: string | null; fecha: string | null } | null,
  arlFecha: string | null,
): DatosEstructurados {
  const candidatos: CandidatoIdentificacion[] = [];
  const titular = tipo === 'certificado_eps' || tipo === 'certificado_arl';
  if (eps?.documento) {
    const d = normalizarDocumento(eps.documento);
    if (d.numero && cedulaRazonable(d.numero)) candidatos.push({ tipo: d.tipo === 'RC' ? null : d.tipo, numero: d.numero, origen: 'eps_afiliado', titular: true });
  }
  for (const c of candidatosEtiquetados(textoNormalizado)) {
    if (candidatos.some((x) => x.numero === c.numero)) continue;
    candidatos.push({ ...c, origen: tipo === 'certificado_arl' && c.origen === 'etiqueta_cc' ? 'arl_trabajador' : c.origen, titular });
  }
  const nits = [...new Set([...textoNormalizado.matchAll(/NIT[\s:.#NO°]{0,6}(\d{3}[.\s]?\d{3}[.\s]?\d{3})(?:\s?-\s?\d)?/g)].map((m) => m[1].replace(/\D/g, '')))].slice(0, 5);
  const fechas = [...new Set([eps?.fecha ?? null, arlFecha].filter((x): x is string => !!x))];
  const indicadores: string[] = [];
  if (candidatos.length > 1) indicadores.push('VARIAS_IDENTIFICACIONES');
  if (nits.length) indicadores.push('CONTIENE_NIT');
  return {
    candidatos: candidatos.slice(0, 6), nits, eps: eps?.entidad ?? EPSS.find(([, re]) => re.test(textoNormalizado))?.[0] ?? null,
    arl: ARLS.find(([, re]) => re.test(textoNormalizado))?.[0] ?? null, fechas, indicadores, nombreTitular: eps?.nombre ?? null,
  };
}

// ── Identidad de la carpeta (regla de confianza de la cédula) ───────────────

export type EstadoIdentidad = 'exact' | 'probable' | 'ambiguous' | 'unmatched';

export interface EvidenciaIdentidad {
  objetoId: string;
  /** SHA-256 del contenido: dos copias del mismo archivo NO son evidencia independiente. */
  sha256: string | null;
  numeroHmac: string;
  titular: boolean;
  /** El documento menciona a varias personas (p. ej. contrato con representante legal). */
  multiple: boolean;
}

export interface IdentidadCarpeta { estado: EstadoIdentidad; numeroHmac: string | null; evidencia: string[]; objetos: string[] }

/**
 * Regla de confianza (§7.38). NO adivina:
 *  - exact: el mismo número en ≥2 documentos INDEPENDIENTES (contenido distinto) y, si hay certificados de un solo titular
 *    (EPS/ARL), todos dicen ese número; ningún otro número con apoyo comparable;
 *  - probable: un solo documento confiable (titular, o documento de una sola persona), sin contradicción;
 *  - ambiguous: dos titulares distintos, o un empate entre números;
 *  - unmatched: ninguna identificación utilizable.
 * La fuente institucional (si existiera) se aplica antes, fuera de esta función.
 */
export function decidirIdentidad(evidencias: EvidenciaIdentidad[]): IdentidadCarpeta {
  const porNumero = new Map<string, { contenidos: Set<string>; titular: boolean; unicos: number; objetos: string[] }>();
  for (const e of evidencias) {
    const x = porNumero.get(e.numeroHmac) ?? { contenidos: new Set<string>(), titular: false, unicos: 0, objetos: [] };
    const clave = e.sha256 ?? e.objetoId;
    if (!x.contenidos.has(clave)) { x.contenidos.add(clave); if (!e.multiple) x.unicos += 1; }
    x.titular ||= e.titular && !e.multiple;
    x.objetos.push(e.objetoId);
    porNumero.set(e.numeroHmac, x);
  }
  if (porNumero.size === 0) return { estado: 'unmatched', numeroHmac: null, evidencia: ['SIN_IDENTIFICACION'], objetos: [] };
  const titulares = [...porNumero.entries()].filter(([, x]) => x.titular);
  if (titulares.length > 1) return { estado: 'ambiguous', numeroHmac: null, evidencia: ['TITULARES_DISTINTOS'], objetos: [] };
  const orden = [...porNumero.entries()].sort((a, b) => b[1].contenidos.size - a[1].contenidos.size || Number(b[1].titular) - Number(a[1].titular));
  const [numero, top] = titulares.length === 1 ? titulares[0] : orden[0];
  const rival = orden.find(([k]) => k !== numero);
  if (rival && rival[1].contenidos.size >= top.contenidos.size) return { estado: 'ambiguous', numeroHmac: null, evidencia: ['EMPATE_ENTRE_NUMEROS'], objetos: [] };
  if (top.contenidos.size >= 2 && (top.titular || top.unicos >= 1)) {
    return { estado: 'exact', numeroHmac: numero, evidencia: ['DOS_O_MAS_DOCUMENTOS_INDEPENDIENTES', ...(top.titular ? ['TITULAR_EPS_ARL'] : [])], objetos: top.objetos };
  }
  if (top.titular || top.unicos >= 1) return { estado: 'probable', numeroHmac: numero, evidencia: [top.titular ? 'UN_TITULAR_EPS_ARL' : 'UN_DOCUMENTO'], objetos: top.objetos };
  return { estado: 'ambiguous', numeroHmac: null, evidencia: ['SOLO_DOCUMENTOS_CON_VARIAS_PERSONAS'], objetos: [] };
}

// ── Datos estructurados por tipo de documento (nunca se inventan: si no está, null) ──────────────

export const VERSION_EVALUADOR = 'evaluacion/5';
/**
 * Tipos cuyos datos cambiaron en `evaluacion/4` (fecha de expedición del certificado laboral, estado de la matrícula de
 * Cámara, fechas del acta). Solo ESTOS documentos ya procesados con `evaluacion/3` se vuelven a leer (GetObject dirigido);
 * los demás conservan su resultado.
 */
export const TIPOS_RELECTURA_V4: readonly string[] = ['certificado_laboral', 'certificado_laboral_funciones', 'camara_comercio', 'acta_inicio', 'certificado_eps', 'certificado_arl'];
/** Versiones cuyos datos siguen siendo válidos para los tipos que NO están en `TIPOS_RELECTURA_V4`. */
export const VERSIONES_COMPATIBLES: readonly string[] = ['evaluacion/3', 'evaluacion/4'];

const MESES: Record<string, string> = {
  ENERO: '01', FEBRERO: '02', MARZO: '03', ABRIL: '04', MAYO: '05', JUNIO: '06', JULIO: '07', AGOSTO: '08', SEPTIEMBRE: '09', SETIEMBRE: '09',
  OCTUBRE: '10', NOVIEMBRE: '11', DICIEMBRE: '12',
};
const fechaValida = (a: number, m: number, d: number): boolean => a >= 2000 && a <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
const iso = (a: number, m: number, d: number): string => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Fechas reconocibles del texto (AAAA-MM-DD, DD/MM/AAAA, «15 de marzo de 2024»), en orden de aparición, sin duplicados. */
export function fechasDelTexto(t: string, max = 6): string[] {
  const out: { i: number; f: string }[] = [];
  for (const m of t.matchAll(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) if (fechaValida(+m[1], +m[2], +m[3])) out.push({ i: m.index ?? 0, f: iso(+m[1], +m[2], +m[3]) });
  for (const m of t.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/g)) if (fechaValida(+m[3], +m[2], +m[1])) out.push({ i: m.index ?? 0, f: iso(+m[3], +m[2], +m[1]) });
  for (const m of t.matchAll(/\b(\d{1,2})\s+(?:DE\s+)?(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEP?TIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE)\s+(?:DE\s+|DEL\s+)?(20\d{2})\b/g)) {
    const mes = Number(MESES[m[2]]);
    if (fechaValida(+m[3], mes, +m[1])) out.push({ i: m.index ?? 0, f: iso(+m[3], mes, +m[1]) });
  }
  return [...new Set(out.sort((a, b) => a.i - b.i).map((x) => x.f))].slice(0, max);
}

/** Fecha que sigue a una etiqueta («FECHA DE INICIO: …», «HASTA …»), dentro de una ventana corta. */
function fechaTras(t: string, etiqueta: RegExp): string | null {
  const m = etiqueta.exec(t);
  if (!m) return null;
  const desde = (m.index ?? 0) + m[0].length;
  return fechasDelTexto(t.slice(desde, desde + 60), 1)[0] ?? null;
}

const primero = (t: string, re: RegExp): string | null => re.exec(t)?.[1]?.trim() ?? null;
const MARCAS_PERSONA_JURIDICA = /\b(S\.?\s?A\.?\s?S|S\.?\s?A\b|LTDA|E\.?\s?S\.?\s?P|S\.?\s?EN\s?C|FUNDACION|CORPORACION|ASOCIACION|COOPERATIVA|UNIVERSIDAD|ALCALDIA|GOBERNACION|MINISTERIO|INSTITUTO|SECRETARIA|EMPRESA|HOSPITAL|CLINICA|COLEGIO|BANCO|E\.?\s?U\b)\b/;

/** Razón social tras una etiqueta típica; `juridica` = tiene marcas de persona jurídica (puede mostrarse en claro). */
function empresaDelTexto(t: string): { nombre: string; juridica: boolean } | null {
  const m = /(?:RAZON SOCIAL|EMPLEADOR|EMPRESA|CONTRATANTE)\s*[:-]\s*([A-Z0-9 .,&-]{3,80}?)(?=\s{2,}|\n|NIT\b|$)/.exec(t)
    // Sin etiqueta: un nombre de hasta 7 palabras (sin puntos internos) que termina en una sigla societaria.
    ?? /(?:^|[.,;:\n]\s*)([A-Z][A-Z0-9&-]*(?: [A-Z0-9&-]+){0,6}\s(?:S\.?\s?A\.?\s?S\.?|S\.?\s?A\.?|LTDA\.?|E\.?\s?S\.?\s?P\.?))(?=[\s,.]|$)/.exec(t);
  if (!m) return null;
  const nombre = m[1].replace(/\s+/g, ' ').trim();
  return nombre.length >= 3 ? { nombre, juridica: MARCAS_PERSONA_JURIDICA.test(nombre) } : null;
}

export interface DatosPorTipo {
  /** Campos NO personales, en claro. `null` si el documento no los trae. */
  publicos: Record<string, string | number | boolean | string[] | null>;
  /** Campos que pueden identificar a una persona (razón social de persona natural): van cifrados. */
  privados: Record<string, string | null>;
}

/**
 * Datos útiles según el tipo (§7.38), sobre el texto NORMALIZADO (mayúsculas sin tildes). Nunca texto libre largo:
 * valores cortos, catálogos y fechas. `eps`: campos del extractor de EPS de SIPRA para certificados de EPS.
 */
export function extraerDatosPorTipo(
  t: string, tipo: string,
  eps: { regimen?: string | null; estado?: string | null; tipoAfiliado?: string | null; fechaExpedicion?: string | null } | null,
  arlFechaAfiliacion: string | null = null,
): DatosPorTipo {
  const fechas = fechasDelTexto(t);
  const empresa = empresaDelTexto(t);
  const publicos: DatosPorTipo['publicos'] = {
    periodo: primero(t, /\b(20\d{2}[A-D]|\d{2}[VP]\d{2})\b/),
    modalidad: primero(t, /\b(PASANTIA|CONTRATO DE APRENDIZAJE|VINCULACION LABORAL|PRACTICA (?:EMPRESARIAL|PROFESIONAL|SOCIAL|LABORAL)|EMPRENDIMIENTO|MONITORIA|VOLUNTARIADO)\b/),
    empresa: empresa?.juridica ? empresa.nombre : null,
    fechas,
  };
  const privados: DatosPorTipo['privados'] = { empresa: empresa && !empresa.juridica ? empresa.nombre : null };
  switch (tipo) {
    case 'certificado_eps':
      Object.assign(publicos, {
        regimen: eps?.regimen ?? primero(t, /\bREGIMEN\s*(?:DE\s+)?[:-]?\s*(CONTRIBUTIVO|SUBSIDIADO|ESPECIAL|EXCEPCION)\b/),
        estado: eps?.estado ?? primero(t, /\b(ACTIVO|ACTIVA|RETIRADO|SUSPENDIDO|PROTECCION LABORAL)\b/),
        tipoAfiliado: eps?.tipoAfiliado ?? primero(t, /\b(COTIZANTE|BENEFICIARIO|CABEZA DE FAMILIA)\b/),
        // Expedición: la del extractor institucional de EPS (o una fecha con su etiqueta). Nunca «la primera fecha» del documento.
        fecha: eps?.fechaExpedicion ?? fechaTras(t, /FECHA DE (?:EXPEDICION|GENERACION|IMPRESION|CONSULTA)/) ?? null,
      });
      break;
    case 'certificado_arl':
      Object.assign(publicos, {
        claseRiesgo: primero(t, /\b(?:CLASE|NIVEL) DE RIESGO\s*[:-]?\s*(I{1,3}|IV|V|[1-5])\b/),
        estado: primero(t, /\b(ACTIVO|ACTIVA|INACTIVO|RETIRADO|VIGENTE)\b/),
        // Afiliación: la de `analizarCertificadoArl` (regla 1.6A) o una fecha con su etiqueta; nunca una fecha cualquiera.
        fecha: arlFechaAfiliacion ?? fechaTras(t, /FECHA DE (?:AFILIACION|INGRESO|INICIO DE COBERTURA)|COBERTURA DESDE/) ?? null,
      });
      break;
    case 'contrato_laboral': case 'contrato_aprendizaje':
      Object.assign(publicos, {
        tipoContrato: tipo === 'contrato_aprendizaje' ? 'APRENDIZAJE' : primero(t, /\b(TERMINO FIJO|TERMINO INDEFINIDO|OBRA O LABOR|PRESTACION DE SERVICIOS|APRENDIZAJE)\b/),
        inicio: fechaTras(t, /FECHA DE INICIO|INICIA(?:CION)?|A PARTIR DEL?|DESDE/),
        finalizacion: fechaTras(t, /FECHA DE (?:TERMINACION|FINALIZACION|VENCIMIENTO)|HASTA|TERMINA/),
      });
      break;
    case 'certificado_laboral': case 'certificado_laboral_funciones':
      Object.assign(publicos, {
        cargo: primero(t, /(?:EL CARGO DE|CARGO DE|EL CARGO|CARGO\s*:)\s*([A-Z ]{3,60}?)(?=[,.\n]|\s{2,}|DESDE|CON |EN |$)/),
        desde: fechaTras(t, /DESDE(?: EL)?/), hasta: fechaTras(t, /HASTA(?: EL)?/), conFunciones: /FUNCIONES/.test(t),
        // Expedición: etiqueta explícita o, en su defecto, la fecha del encabezado de la carta (primeros 250 caracteres).
        fechaExpedicion: fechaTras(t, /FECHA DE EXPEDICION|SE EXPIDE|EXPEDID[OA] (?:EN|EL|A LOS)/) ?? fechasDelTexto(t.slice(0, 250), 1)[0] ?? null,
      });
      break;
    case 'plan_mejoramiento': case 'propuesta_plan_mejoramiento': case 'avance_plan_mejoramiento': case 'documento_final_plan_mejoramiento':
      Object.assign(publicos, {
        tipoPlan: { plan_mejoramiento: 'plan', propuesta_plan_mejoramiento: 'propuesta', avance_plan_mejoramiento: 'avance', documento_final_plan_mejoramiento: 'documento_final' }[tipo],
        estado: primero(t, /\bESTADO\s*[:-]?\s*(CUMPLIDO|EN PROCESO|PENDIENTE|FINALIZADO|NO CUMPLIDO|APROBADO)\b/),
        conSeguimiento: /SEGUIMIENTO/.test(t), conDocumentoFinal: tipo === 'documento_final_plan_mejoramiento' || /DOCUMENTO FINAL/.test(t),
      });
      break;
    case 'formato_seguimiento': case 'formato_seguimiento_final':
      Object.assign(publicos, {
        etapa: tipo === 'formato_seguimiento_final' ? 'FINAL' : primero(t, /\b(PRIMER|SEGUNDO|TERCER|CUARTO|FINAL)\s+(?:SEGUIMIENTO|CORTE|INFORME)/),
        fecha: fechaTras(t, /FECHA(?: DE (?:SEGUIMIENTO|DILIGENCIAMIENTO|ENTREGA))?\s*:?/) ?? null,
        indicadores: /INDICADOR/.test(t),
      });
      break;
    case 'evaluacion_desempeno': {
      const nota = primero(t, /\b(?:CALIFICACION|PUNTAJE|NOTA|TOTAL|PROMEDIO)(?: FINAL| TOTAL)?\s*[:-]?\s*(\d{1,3}(?:[.,]\d{1,2})?)\b/);
      Object.assign(publicos, {
        etapa: primero(t, /\b(PRIMER|SEGUNDO|TERCER|FINAL|PARCIAL)\s+(?:CORTE|EVALUACION|SEGUIMIENTO)/),
        fecha: fechaTras(t, /FECHA(?: DE EVALUACION)?\s*:?/) ?? null,
        resultado: nota ? Number(nota.replace(',', '.')) : null,
      });
      break;
    }
    case 'camara_comercio':
      Object.assign(publicos, {
        estadoMatricula: primero(t, /ESTADO(?: DE LA)? MATRICULA\s*:?\s*(ACTIV[OA]|CANCELAD[OA]|EN LIQUIDACION|SUSPENDID[OA]|INACTIV[OA])\b/),
        fecha: fechaTras(t, /FECHA DE EXPEDICION|EXPEDICION/) ?? null,
      });
      break;
    case 'acta_inicio':
      Object.assign(publicos, {
        inicio: fechaTras(t, /FECHA DE INICIO|INICIO DE LA PRACTICA|FECHA INICIAL/),
        finalizacion: fechaTras(t, /FECHA DE (?:FINALIZACION|TERMINACION)|FECHA FINAL|FIN DE LA PRACTICA/),
      });
      break;
    default:
      break;
  }
  return { publicos, privados };
}
