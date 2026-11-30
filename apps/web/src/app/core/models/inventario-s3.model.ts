/** Evaluación documental S3 (contingencia SGP, §7.38). Sin keys de S3; cédula enmascarada salvo consulta auditada. */

export type EstadoEvaluacionS3 = 'pendiente' | 'descubriendo' | 'evaluando' | 'resolviendo' | 'validando' | 'consolidando' | 'pausado' | 'completado' | 'cancelado' | 'error';
export type EtapaEvaluacionS3 = 'descubriendo' | 'evaluando' | 'resolviendo' | 'validando' | 'consolidando';
export type ValidacionS3 = 'pendiente' | 'cumple' | 'no_cumple' | 'requiere_revision' | 'no_aplica' | 'no_evaluable' | 'error';
export type VinculoS3 = 'exact' | 'probable' | 'ambiguous' | 'unmatched' | 'practica_no_disponible';
export type IdentidadS3 = 'exact' | 'probable' | 'ambiguous' | 'unmatched';

export interface EjecucionEvaluacionS3 {
  id: string;
  bucket: string;
  prefijo: string;
  alcance: 'prueba' | 'completo';
  limiteCarpetas: number | null;
  estado: EstadoEvaluacionS3;
  etapa: EtapaEvaluacionS3;
  creadoEn: string;
  iniciadoEn: string | null;
  actualizadoEn: string;
  finalizadoEn: string | null;
  pausaSolicitada: boolean;
  cancelacionSolicitada: boolean;
  totalObjetos: number | null;
  totalBytes: number | null;
  objetosContados: number;
  bytesContados: number;
  paginasContadas: number;
  carpetasContadas: number;
  objetosProcesados: number;
  bytesProcesados: number;
  listadoTerminado: boolean;
  carpetas: number;
  documentosEvaluados: number;
  documentosContenido: number;
  documentosOcr: number;
  documentosNoSoportados: number;
  documentosIlegibles: number;
  documentosError: number;
  documentosClasificados: number;
  noDeterminados: number;
  bytesLeidos: number;
  llamadasList: number;
  llamadasHead: number;
  llamadasGet: number;
  erroresAws: number;
  carpetasEvaluadas: number;
  estudiantes: number;
  practicasRelacionadas: number;
  practicasNoDisponibles: number;
  cedulasExact: number;
  cedulasProbable: number;
  cedulasAmbiguous: number;
  cedulasUnmatched: number;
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
  objetosPorMinuto: number | null;
  mensaje: string | null;
  errorCodigo: string | null;
  etapaNumero: number;
  etapasTotal: number;
  etapaRotulo: string;
  porcentaje: number | null;
  porcentajeValidacion: number | null;
  documentosPendientes: number | null;
  carpetasPorMinuto: number | null;
  duracionMediaMs: number | null;
}

export interface EstadoEvaluacionS3Respuesta {
  configuracion: { habilitada: boolean; trabajadorEnProceso: boolean; bucket: string; prefijo: string; cedulasDisponibles: boolean };
  ejecucion: EjecucionEvaluacionS3 | null;
}

export interface CarpetaS3 {
  id: string;
  identificador: string;
  objetos: number;
  documentosEvaluados: number;
  documentosError: number;
  bytes: number;
  vinculoEstado: VinculoS3;
  sourceRecordId: string | null;
  identidadEstado: IdentidadS3;
  /** Seudónimo del estudiante (clave del histórico). */
  estudiante: string | null;
  /** Cédula ENMASCARADA (••••1234); en claro solo con la consulta auditada. */
  cedula: string | null;
  tipos: { tipo: string; cantidad: number }[];
  noObservada: boolean;
}

export interface DetalleCarpetaS3 extends CarpetaS3 {
  vinculoMetodo: string | null;
  vinculoEvidencia: string[];
  identidadMetodo: string | null;
  identidadEvidencia: string[];
  identidadObjetos: string[];
  identidadResueltaEn: string | null;
  tieneNombre: boolean;
  primeraVezEn: string;
  ultimaVezEn: string;
  practica: { periodo: string | null; programa: string | null; nivel: string | null; modalidad: string | null; estado: string | null; fechaInicio: string | null; fechaFin: string | null } | null;
  practicasDelEstudiante: number | null;
}

export interface IdentidadReveladaS3 { cedula: string | null; nombre: string | null; estado: IdentidadS3 }

export interface ObjetoS3 {
  id: string;
  /** Nombre con secuencias de 6+ dígitos enmascaradas. */
  nombre: string;
  extension: string | null;
  tamano: number;
  ultimaModificacion: string | null;
  tipoDocumental: string;
  clasificacionMetodo: string;
  clasificacionConfianza: string;
  estadoProceso: string;
  lecturaMetodo: string | null;
  lecturaCalidad: string | null;
  paginas: number | null;
  datos: { eps?: string | null; arl?: string | null; fechas?: string[]; indicadores?: string[]; identificaciones?: number; nits?: number; motivo?: string | null } | null;
  identificaciones: number;
  errorCodigo: string | null;
  practicaVinculoEstado: VinculoS3;
  noObservado: boolean;
  validacionEstado: ValidacionS3;
  reglasCumplidas: number;
  reglasIncumplidas: number;
  reglasRevision: number;
}

/** Resultado de una regla institucional sobre un documento (solo códigos y valores no personales). */
export interface ReglaS3 {
  reglaId: string;
  reglaVersion: string;
  resultado: 'cumple' | 'no_cumple' | 'no_aplica' | 'no_evaluable' | 'requiere_revision';
  central: boolean;
  fechaContextual: string | null;
  fuenteFecha: string | null;
  detalle: Record<string, string | number | boolean | null>;
  evidenciaObjetos: string[];
  evaluadoEn: string;
}

export interface PaginadoS3<T> { filas: T[]; total: number; pagina: number; tamano: number }
