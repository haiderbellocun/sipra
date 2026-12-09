import type { RescateAplicable } from '../../contingencia-s3/rescate-ia-s3';
import type {
  AlcanceEvaluacion, Clasificacion, EstadoEvaluacion, EstadoIdentidad, EstadoProceso, EstadoVinculo, EtapaEvaluacion, EvidenciaIdentidad,
  PracticaSgpVinculable, VinculoCarpeta,
} from '../../contingencia-s3/evaluacion-s3';
import type {
  DocumentoParaValidar, EstadoValidacion, PracticaContexto, ResultadoReglaDocumento,
} from '../../contingencia-s3/validacion-historica-s3';

/**
 * Evaluación documental S3 (§7.38): persistencia en el esquema aislado `contingencia_s3`, lector de contenido local y
 * cifrado de PII. Toda escritura del trabajador exige el arriendo vigente de la ejecución.
 */
export const EVALUACION_S3_REPOSITORIO = Symbol('EVALUACION_S3_REPOSITORIO');
export const EVALUADOR_CONTENIDO_S3 = Symbol('EVALUADOR_CONTENIDO_S3');
export const CIFRADOR_PII_S3 = Symbol('CIFRADOR_PII_S3');

export interface EjecucionEvaluacion {
  id: string;
  bucket: string;
  prefijo: string;
  alcance: AlcanceEvaluacion;
  limiteCarpetas: number | null;
  estado: EstadoEvaluacion;
  etapa: EtapaEvaluacion;
  solicitadoPor: string | null;
  creadoEn: Date;
  iniciadoEn: Date | null;
  actualizadoEn: Date;
  finalizadoEn: Date | null;
  pausaSolicitada: boolean;
  cancelacionSolicitada: boolean;
  totalObjetos: number | null;
  totalBytes: number | null;
  objetosContados: number;
  bytesContados: number;
  paginasContadas: number;
  carpetasContadas: number;
  conteoToken: string | null;
  conteoUltimaClave: string | null;
  conteoUltimaCarpeta: string | null;
  carpetaLimite: string | null;
  objetosProcesados: number;
  bytesProcesados: number;
  paginasProcesadas: number;
  inventarioToken: string | null;
  inventarioUltimaClave: string | null;
  listadoTerminado: boolean;
  carpetas: number;
  vinculoCursor: string | null;
  clasificacionCursor: string | null;
  documentosClasificados: number;
  noDeterminados: number;
  vinculosExact: number;
  vinculosProbable: number;
  vinculosAmbiguous: number;
  vinculosUnmatched: number;
  practicasNoDisponibles: number;
  documentosEvaluados: number;
  documentosContenido: number;
  documentosOcr: number;
  documentosNoSoportados: number;
  documentosIlegibles: number;
  documentosError: number;
  bytesLeidos: number;
  llamadasList: number;
  llamadasHead: number;
  llamadasGet: number;
  erroresAws: number;
  duracionEvaluacionMs: number;
  carpetasEvaluadas: number;
  estudiantes: number;
  practicasRelacionadas: number;
  cedulasExact: number;
  cedulasProbable: number;
  cedulasAmbiguous: number;
  cedulasUnmatched: number;
  validacionCursor: string | null;
  validacionesTerminales: number;
  valCumple: number;
  valNoCumple: number;
  valRequiereRevision: number;
  valNoAplica: number;
  valNoEvaluable: number;
  valError: number;
  errores: number;
  segundosActivos: number;
  segundosEtapa: number;
  segundosEvaluacion: number;
  objetosPorMinuto: number | null;
  mensaje: string | null;
  errorCodigo: string | null;
}

export type CambiosEjecucion = Partial<Omit<EjecucionEvaluacion, 'id' | 'bucket' | 'prefijo' | 'alcance' | 'limiteCarpetas' | 'solicitadoPor' | 'creadoEn' | 'actualizadoEn'>>;

/** Niveles 1 y 2 de un objeto (metadata + clasificación por nombre) y su vínculo de carpeta. */
export interface ObjetoDescubierto {
  carpeta: string;
  clave: string;
  claveHash: string;
  nombre: string;
  extension: string | null;
  tamano: number;
  etag: string | null;
  ultimaModificacion: Date | null;
  claseAlmacenamiento: string | null;
  clasificacion: Clasificacion;
  prioridad: number;
  /** `no_soportado` si por extensión no hay lector local; si no, `pendiente_contenido`. */
  estadoInicial: EstadoProceso;
}

export interface ResultadoPagina { carpetasNuevasEnEjecucion: number; objetosNuevos: number; objetosCambiados: number }

/** P4: un micro-lote tocaría un documento que ya no está «leyendo» en esta ejecución; la transacción se revierte. */
export class RegistroContinuoInconsistente extends Error {
  constructor() {
    super('El micro-lote incluye documentos que ya no están «leyendo»: se revierte sin escribir');
    this.name = 'RegistroContinuoInconsistente';
  }
}

/** Micro-lote de la cola continua (P4): lo que el único escritor persiste de una vez. */
export interface MicroLoteContenido {
  resultados: ResultadoEvaluacionDocumento[];
  /** Vuelven a la cola sin contar el intento (S3 no disponible; tomados y no empezados al detenerse). */
  devolver: string[];
  /** Error recuperable con intentos disponibles: vuelven a la cola conservando la cuenta de intentos. */
  reintentar: string[];
}

export interface DocumentoEnCola {
  id: string;
  carpetaId: string;
  clave: string;
  nombre: string;
  extension: string | null;
  tamano: number;
  tipoDocumental: string;
  clasificacionMetodo: string;
  clasificacionConfianza: string;
  intentos: number;
}

/** Resultado del nivel 3 de un documento. Nunca contiene texto: solo datos estructurados, hashes y PII cifrada. */
export interface ResultadoEvaluacionDocumento {
  objetoId: string;
  carpetaId: string;
  estado: Extract<EstadoProceso, 'procesado' | 'no_soportado' | 'ilegible' | 'error'>;
  clasificacion: Clasificacion | null;
  formatoReal: string | null;
  mime: string | null;
  lecturaMetodo: MetodoLectura | null;
  lecturaCalidad: 'alta' | 'media' | 'baja' | null;
  paginas: number | null;
  paginasLeidas: number | null;
  caracteres: number | null;
  confianzaOcr: number | null;
  sha256: string | null;
  bytesLeidos: number;
  duracionMs: number;
  errorCodigo: string | null;
  datos: Record<string, unknown> | null;
  piiCifrada: Buffer | null;
  identificacionesHmac: string[];
  titular: boolean;
  multiple: boolean;
}

export interface MetricasLote {
  evaluados: number; contenido: number; ocr: number; noSoportados: number; ilegibles: number; errores: number;
  bytesLeidos: number; llamadasGet: number; erroresAws: number; duracionMs: number; clasificados: number; noDeterminados: number;
}

export interface EvidenciasCarpeta {
  carpetaId: string;
  studentKey: string | null;
  identidadMetodo: string | null;
  evidencias: (EvidenciaIdentidad & { piiCifrada: Buffer | null })[];
}

export interface IdentidadParaGuardar {
  carpetaId: string;
  estado: EstadoIdentidad;
  metodo: 'contenido_documentos' | 'otra_practica_del_estudiante' | null;
  evidencia: string[];
  objetos: string[];
  cedulaCifrada: Buffer | null;
  cedulaHmac: string | null;
  nombreCifrado: Buffer | null;
}

export interface ResumenCarpetas {
  carpetas: number; evaluadas: number; estudiantes: number; practicasRelacionadas: number; practicasNoDisponibles: number;
  vinculos: Record<'exact' | 'probable' | 'ambiguous' | 'unmatched', number>;
  cedulas: Record<EstadoIdentidad, number>;
}

export interface FiltroCarpetas { vinculo?: EstadoVinculo; identidad?: EstadoIdentidad; identificador?: string; cedulaHmac?: string; conErrores?: boolean; pagina: number; tamano: number }

export interface ResumenCarpeta {
  id: string;
  identificador: string;
  objetos: number;
  documentosEvaluados: number;
  documentosError: number;
  bytes: number;
  vinculoEstado: EstadoVinculo;
  sourceRecordId: string | null;
  studentKey: string | null;
  identidadEstado: EstadoIdentidad;
  cedulaCifrada: Buffer | null;
  tipos: { tipo: string; cantidad: number }[];
  noObservada: boolean;
}

export interface DetalleCarpeta extends ResumenCarpeta {
  vinculoMetodo: string | null;
  vinculoEvidencia: string[];
  identidadMetodo: string | null;
  identidadEvidencia: string[];
  identidadObjetos: string[];
  identidadResueltaEn: Date | null;
  nombreCifrado: Buffer | null;
  primeraVezEn: Date;
  ultimaVezEn: Date;
  practica: { periodo: string | null; programa: string | null; nivel: string | null; modalidad: string | null; estado: string | null; fechaInicio: string | null; fechaFin: string | null } | null;
  practicasDelEstudiante: number | null;
}

export interface ObjetoCarpeta {
  id: string;
  nombre: string;
  extension: string | null;
  tamano: number;
  ultimaModificacion: Date | null;
  tipoDocumental: string;
  clasificacionMetodo: string;
  clasificacionConfianza: string;
  estadoProceso: EstadoProceso;
  lecturaMetodo: string | null;
  lecturaCalidad: string | null;
  paginas: number | null;
  datos: Record<string, unknown> | null;
  identificaciones: number;
  errorCodigo: string | null;
  practicaVinculoEstado: EstadoVinculo;
  noObservado: boolean;
  validacionEstado: EstadoValidacion;
  reglasCumplidas: number;
  reglasIncumplidas: number;
  reglasRevision: number;
}

export interface CarpetaParaValidar {
  carpetaId: string;
  identidad: { estado: 'exact' | 'probable' | 'ambiguous' | 'unmatched'; cedulaHmac: string | null; objetos: string[] };
  practica: PracticaContexto | null;
  documentos: DocumentoValidable[];
}

/**
 * Documento con lo que la validación y el rescate necesitan: formato real, validación vigente y, si existe, el rescate
 * con IA APLICABLE (terminal con datos y del mismo contenido, §7.41). Sin valores personales.
 */
export interface DocumentoValidable extends DocumentoParaValidar {
  formatoReal: string | null;
  validacionEstado: string;
  rescate: RescateAplicable | null;
}

// ── IA de rescate de la evaluación S3 (§7.41) ──
export type EstadoRescateS3 = 'omitido' | 'en_curso' | 'recuperado' | 'parcial' | 'sin_datos' | 'fallido' | 'bloqueado';

export interface CandidatoRescate { objetoId: string; carpetaId: string }

export interface RescateReclamado { objetoId: string; clave: string; sha256: string | null; intentos: number }

export interface ResultadoRescateParaGuardar {
  objetoId: string;
  estado: Exclude<EstadoRescateS3, 'omitido' | 'en_curso'>;
  /** Fallo que puede reintentarse (tiempo agotado, ritmo, 5xx) mientras queden intentos. */
  transitorio: boolean;
  /** true si hubo llamada real al proveedor (cuenta para el tope de intentos y el costo). */
  invocado: boolean;
  /** El intento no llegó al proveedor (falla de S3): no consume intento. */
  devolverIntento: boolean;
  camposRecuperados: string[];
  camposDescartados: { campo: string; motivo: string }[];
  datos: Record<string, string | number>;
  identificacionesHmac: string[];
  sha256: string | null;
  proveedor: string | null;
  modelo: string | null;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: number;
  duracionMs: number;
  errorCodigo: string | null;
}

export interface ResumenRescates {
  porEstado: Record<EstadoRescateS3, number>;
  llamadasIa: number;
  costoUsd: number;
  camposRecuperados: number;
}

export interface RescateIaS3RepositorioPort {
  /**
   * Candidatos de la ejecución (filtro barato en SQL): tipo con rescate, procesado o ilegible, formato admitido, validación
   * `no_evaluable` y sin rescate terminal. Un rescate omitido vuelve a ser candidato solo si su validación cambió después.
   */
  candidatosRescate(ejecucionId: string, despuesDe: string | null, limite: number, tipos: readonly string[], formatos: readonly string[], maxIntentos: number, segundosAbandono: number): Promise<CandidatoRescate[]>;
  /** Registra la decisión de NO invocar (sin costo); nunca pisa un rescate que ya se intentó. */
  registrarOmisiones(ejecucionId: string, omisiones: { objetoId: string; tipo: string; motivo: string }[]): Promise<void>;
  /** Reclama atómicamente (un solo proceso por documento); suma un intento. Devuelve solo lo reclamado. */
  reclamarRescates(ejecucionId: string, pedidos: { objetoId: string; tipo: string; campos: string[] }[], maxIntentos: number, segundosAbandono: number): Promise<RescateReclamado[]>;
  registrarResultadoRescate(r: ResultadoRescateParaGuardar): Promise<void>;
  costoRescates(ejecucionId: string): Promise<number>;
  resumenRescates(ejecucionId: string): Promise<ResumenRescates>;
}

export interface ResultadoValidacionParaGuardar { objetoId: string; estado: Exclude<EstadoValidacion, 'pendiente'>; reglas: ResultadoReglaDocumento[] }

export interface ReglaGuardada {
  reglaId: string;
  reglaVersion: string;
  resultado: string;
  central: boolean;
  fechaContextual: string | null;
  fuenteFecha: string | null;
  detalle: Record<string, unknown>;
  evidenciaObjetos: string[];
  evaluadoEn: Date;
}

export interface Paginado<T> { filas: T[]; total: number; pagina: number; tamano: number }

export class EjecucionActivaError extends Error {
  constructor() { super('Ya hay una evaluación activa para este bucket'); this.name = 'EjecucionActivaError'; }
}

export interface EvaluacionS3RepositorioPort {
  crearEjecucion(e: { id: string; bucket: string; prefijo: string; alcance: AlcanceEvaluacion; limiteCarpetas: number | null; solicitadoPor: string | null }): Promise<EjecucionEvaluacion>;
  obtener(id: string): Promise<EjecucionEvaluacion | null>;
  ultima(bucket: string): Promise<EjecucionEvaluacion | null>;
  solicitarPausa(id: string): Promise<EjecucionEvaluacion | null>;
  reanudar(id: string): Promise<EjecucionEvaluacion | null>;
  solicitarCancelacion(id: string): Promise<EjecucionEvaluacion | null>;
  /** Vuelve a encolar SOLO los documentos con error; reabre la ejecución si estaba completada. */
  reintentarErrores(id: string): Promise<{ ejecucion: EjecucionEvaluacion | null; documentos: number }>;

  tomarArriendo(dueno: string, segundos: number): Promise<EjecucionEvaluacion | null>;
  liberarArriendo(id: string, dueno: string): Promise<void>;
  guardar(id: string, dueno: string, cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean>;
  /** Tras tomar el arriendo: los documentos que quedaron «leyendo» (proceso caído) vuelven a la cola. */
  recuperarLecturasInterrumpidas(ejecucionId: string): Promise<number>;

  /** Página del descubrimiento: carpetas (con su vínculo) + objetos (niveles 1–2) + punto de control, en una transacción. */
  registrarPagina(id: string, dueno: string, objetos: ObjetoDescubierto[], vinculos: Map<string, VinculoCarpeta>, cambios: CambiosEjecucion, segundosArriendo: number): Promise<ResultadoPagina | null>;

  /** Toma hasta `n` documentos pendientes (prioridad, carpeta) y los marca «leyendo». */
  tomarDocumentos(ejecucionId: string, n: number): Promise<DocumentoEnCola[]>;
  /** Persiste los resultados del nivel 3 y suma las métricas a la ejecución, en una transacción. */
  registrarEvaluaciones(id: string, dueno: string, resultados: ResultadoEvaluacionDocumento[], metricas: MetricasLote, cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean>;
  /**
   * P4 (cola continua): un micro-lote en UNA transacción con control de arriendo. Resultados, devoluciones a la cola
   * (S3 no disponible o documentos tomados sin empezar) y reintentos solo afectan documentos que siguen «leyendo»; si
   * alguno ya no lo está, la transacción se revierte con `RegistroContinuoInconsistente`. `false` = arriendo perdido.
   */
  registrarMicroLote(id: string, dueno: string, lote: MicroLoteContenido, metricas: MetricasLote, cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean>;
  /** Devuelve documentos a la cola (p. ej. falla global de S3) sin contarlos como evaluados. */
  devolverACola(ids: string[]): Promise<void>;
  /** Objetos de la ejecución que NO están en un estado terminal (evaluado, no_soportado, ilegible, error definitivo). */
  pendientesDeContenido(ejecucionId: string): Promise<number>;
  /** Reintento: vuelven a la cola conservando la cuenta de intentos. */
  reencolar(ids: string[]): Promise<void>;
  /**
   * Documentos evaluados con una versión anterior del evaluador (o DOC/XLS/PPT que antes no tenían lector) vuelven a la
   * cola, descontando sus métricas. Devuelve cuántos.
   */
  reencolarObsoletos(id: string, dueno: string, version: string, tiposRelectura: readonly string[], segundosArriendo: number): Promise<number>;

  // ── Validación institucional (§7.39) ──
  /** Por carpeta: identidad, fechas de la práctica (serving publicado) y sus documentos con procesamiento TERMINAL. */
  datosParaValidar(carpetaIds: string[]): Promise<CarpetaParaValidar[]>;
  guardarValidaciones(resultados: ResultadoValidacionParaGuardar[], version: string): Promise<void>;
  resumenValidacion(ejecucionId: string): Promise<Record<EstadoValidacion, number>>;
  pendientesDeValidacion(ejecucionId: string): Promise<number>;
  /** Parámetro institucional `arl.dias_vigencia_eps` vigente (sobrescritura de `parametros` o valor del catálogo). */
  diasVigenciaEps(): Promise<number>;
  reglasDeObjeto(objetoId: string): Promise<ReglaGuardada[] | null>;

  evidenciasIdentidad(carpetaIds: string[]): Promise<EvidenciasCarpeta[]>;
  guardarIdentidades(identidades: IdentidadParaGuardar[]): Promise<void>;
  carpetasDeEjecucion(ejecucionId: string, despuesDe: string | null, lote: number): Promise<{ id: string; identificador: string }[]>;
  registrarVinculos(id: string, dueno: string, vinculos: { carpetaId: string; vinculo: VinculoCarpeta }[], cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean>;
  /** Estudiantes con prácticas cuyas cédulas exactas se contradicen, y herencia de identidad entre prácticas del mismo estudiante. */
  consolidarIdentidadesPorEstudiante(ejecucionId: string): Promise<{ contradicciones: number; heredadas: number }>;
  resumenCarpetas(ejecucionId: string): Promise<ResumenCarpetas>;
  propagarPractica(ejecucionId: string, despuesDe: string | null, lote: number): Promise<string | null>;
  reconciliar(ejecucionId: string, bucket: string): Promise<{ objetosNoObservados: number; carpetasNoObservadas: number }>;

  practicasSgpPorMd5(): Promise<Map<string, PracticaSgpVinculable[]>>;

  listarCarpetas(bucket: string, filtro: FiltroCarpetas): Promise<Paginado<ResumenCarpeta>>;
  detalleCarpeta(id: string): Promise<DetalleCarpeta | null>;
  objetosDeCarpeta(id: string, pagina: number, tamano: number): Promise<Paginado<ObjetoCarpeta> | null>;
}

// ── Lectura local de contenido ──────────────────────────────────────────────

export type MetodoLectura = 'texto_nativo' | 'ocr' | 'docx' | 'xlsx' | 'pptx' | 'texto_plano' | 'ole_texto';

export interface LecturaContenido {
  estado: 'leido' | 'no_soportado' | 'ilegible';
  formatoReal: string;
  mime: string | null;
  metodo: MetodoLectura | null;
  calidad: 'alta' | 'media' | 'baja' | null;
  paginas: number | null;
  paginasLeidas: number | null;
  confianzaOcr: number | null;
  /** Texto en MEMORIA para extraer datos; nunca se persiste ni se registra. */
  texto: string;
  motivo: string | null;
}

/**
 * Costo de UNA lectura local (instrumentación de rendimiento, P1). Solo tiempos en ms y cantidades: nunca texto, nombres,
 * números ni valores del documento. Lo llena el evaluador si se le pasa; no se persiste.
 */
export interface MedicionLectura {
  pdfTextoMs: number;
  renderMs: number;
  ocrMs: number;
  paginasTexto: number;
  paginasOcr: number;
  ocrIntentos: number;
  ocrRotaciones: number;
  /** OCR adaptativo (§7.40.2): páginas resueltas con la orientación preferida del documento. */
  ocrOrientacionReutilizada: number;
  /** Sondeos de orientación sobre la imagen reducida. */
  ocrPruebasOrientacionReducida: number;
  /** Giros a resolución completa no ejecutados. */
  ocrRotacionesEvitadas: number;
}

export interface EvaluadorContenidoPort {
  leer(contenido: Buffer, extension: string | null, medicion?: MedicionLectura): Promise<LecturaContenido>;
  cerrar(): Promise<void>;
}

// ── Cifrado de PII ───────────────────────────────────────────────────────────

export interface CifradorPiiPort {
  /** Cifrado autenticado (AES-256-GCM). */
  cifrar(valor: unknown): Buffer;
  descifrar<T>(cifrado: Buffer): T;
  /** HMAC-SHA256 del número normalizado, para comparar y buscar sin descifrar. */
  hmacIdentificacion(numero: string): string;
}
