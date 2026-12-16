import { EjecucionEvaluacionS3, EstadoEvaluacionS3, IdentidadS3, ReglaS3, ValidacionS3, VinculoS3 } from '@core/models/inventario-s3.model';

/** Utilidades puras de la pantalla «Evaluación documental S3» (probadas en `pruebas/inventario-s3.spec.ts`). */

export const ROTULO_ESTADO: Record<EstadoEvaluacionS3, string> = {
  pendiente: 'En cola', descubriendo: 'Descubriendo documentos', evaluando: 'Procesando documentos', resolviendo: 'Resolviendo estudiantes',
  validando: 'Validando reglas', consolidando: 'Consolidando resultados', pausado: 'Pausada', completado: 'Completada', cancelado: 'Cancelada', error: 'Detenida por error',
};

export type Tono = 'ok' | 'aviso' | 'peligro' | 'info' | 'neutra';
export function tonoEstado(e: EstadoEvaluacionS3): Tono {
  if (e === 'completado') return 'ok';
  if (e === 'error') return 'peligro';
  if (e === 'pausado' || e === 'cancelado') return 'aviso';
  if (e === 'pendiente') return 'neutra';
  return 'info';
}

export const ROTULO_VINCULO: Record<VinculoS3, string> = {
  exact: 'Exacto', probable: 'Probable', ambiguous: 'Ambiguo', unmatched: 'Sin vínculo', practica_no_disponible: 'Práctica no disponible',
};
export const tonoVinculo = (v: VinculoS3): Tono => (v === 'exact' ? 'ok' : v === 'unmatched' ? 'neutra' : v === 'practica_no_disponible' ? 'info' : 'aviso');
export const ROTULO_IDENTIDAD: Record<IdentidadS3, string> = { exact: 'Exacta', probable: 'Probable', ambiguous: 'Ambigua', unmatched: 'Sin identificar' };
export const tonoIdentidad = (v: IdentidadS3): Tono => (v === 'exact' ? 'ok' : v === 'probable' ? 'info' : v === 'ambiguous' ? 'aviso' : 'neutra');

export const ROTULO_PROCESO: Record<string, string> = {
  descubierto: 'Descubierto', metadata_ok: 'Metadata', clasificado_nombre: 'Clasificado por nombre', pendiente_contenido: 'Pendiente de lectura',
  leyendo: 'Leyendo', texto_extraido: 'Texto extraído', ocr: 'OCR', procesado: 'Procesado', no_soportado: 'No soportado', ilegible: 'Ilegible', error: 'Error definitivo',
};

/** «Etapa 2 de 4 · Evaluando documentos». */
export function textoEtapa(e: Pick<EjecucionEvaluacionS3, 'etapaNumero' | 'etapasTotal' | 'etapaRotulo'>): string {
  return `Etapa ${e.etapaNumero} de ${e.etapasTotal} · ${e.etapaRotulo}`;
}

export const ESTADOS_EN_MARCHA: readonly EstadoEvaluacionS3[] = ['pendiente', 'descubriendo', 'evaluando', 'resolviendo', 'validando', 'consolidando'];
export const enMarcha = (e: EjecucionEvaluacionS3 | null): boolean => !!e && ESTADOS_EN_MARCHA.includes(e.estado);
export const puedePausar = (e: EjecucionEvaluacionS3 | null): boolean => enMarcha(e) && !e!.pausaSolicitada && !e!.cancelacionSolicitada;
export const puedeReanudar = (e: EjecucionEvaluacionS3 | null): boolean => !!e && (e.estado === 'pausado' || e.estado === 'error');
export const puedeCancelar = (e: EjecucionEvaluacionS3 | null): boolean => !!e && !['completado', 'cancelado'].includes(e.estado) && !e.cancelacionSolicitada;
export const puedeIniciar = (e: EjecucionEvaluacionS3 | null): boolean => !e || ['completado', 'cancelado'].includes(e.estado);
export const puedeReintentar = (e: EjecucionEvaluacionS3 | null): boolean => !!e && e.documentosError > 0;

/** Barra determinada solo cuando hay denominador real (terminado el descubrimiento). */
export const barraIndeterminada = (e: EjecucionEvaluacionS3): boolean => e.porcentaje === null;

const ENTERO = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const entero = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : ENTERO.format(n));
export const porcentajeTexto = (p: number | null): string => (p === null ? '—' : `${DECIMAL.format(p)} %`);

export function bytesTexto(b: number | null | undefined): string {
  if (b === null || b === undefined) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = b;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? ENTERO.format(v) : DECIMAL.format(v)} ${u[i]}`;
}

export function duracionTexto(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : m ? `${m} min ${r} s` : `${r} s`;
}

/** Descubriendo: «93.000 documentos encontrados · 93 páginas S3». Después: «358.921 / 1.071.615 evaluados». */
export function textoProgreso(e: EjecucionEvaluacionS3): string {
  if (e.totalObjetos === null) return `${entero(e.objetosContados)} documentos encontrados · ${entero(e.paginasContadas)} páginas S3`;
  return `${entero(e.documentosEvaluados)} / ${entero(e.totalObjetos)} procesados`;
}

/** Objetos por segundo durante el descubrimiento (la velocidad se guarda por minuto). */
/** Pendientes de leer contenido = registrados (clasificados por nombre) que aún no están en un estado terminal. */
export const pendientesContenido = (e: EjecucionEvaluacionS3): number => Math.max(0, e.objetosProcesados - e.documentosEvaluados);

/** Datos estructurados visibles de un documento (solo campos no personales; los null no se muestran). */
export function textoDatos(d: Record<string, unknown> | null, identificaciones: number): string {
  if (!d) return '—';
  const etiquetas: [string, string][] = [['eps', 'EPS'], ['arl', 'ARL'], ['regimen', 'régimen'], ['estado', 'estado'], ['tipoAfiliado', 'afiliado'],
    ['claseRiesgo', 'riesgo'], ['empresa', 'empresa'], ['tipoContrato', 'contrato'], ['inicio', 'inicio'], ['finalizacion', 'fin'], ['cargo', 'cargo'],
    ['desde', 'desde'], ['hasta', 'hasta'], ['tipoPlan', 'plan'], ['etapa', 'etapa'], ['fecha', 'fecha'], ['resultado', 'resultado'], ['periodo', 'periodo'],
    ['modalidad', 'modalidad'], ['motivo', 'motivo']];
  const partes = etiquetas.filter(([k]) => d[k] !== null && d[k] !== undefined && d[k] !== '').map(([k, r]) => `${r}: ${String(d[k] as string | number)}`);
  if (d['conSeguimiento'] === true) partes.push('con seguimiento');
  if (d['conFunciones'] === true) partes.push('con funciones');
  if (identificaciones) partes.push(`${identificaciones} identificación(es)`);
  const nits = d['nits']; if (typeof nits === 'number' && nits > 0) partes.push(`${nits} NIT`);
  return partes.join(' · ') || '—';
}

/** «39.810 / 1.071.614 validados». Indeterminado mientras no se conoce el total. */
export const textoValidacion = (e: EjecucionEvaluacionS3): string =>
  (e.totalObjetos === null ? 'Esperando el total de documentos' : `${entero(e.validacionesTerminales)} / ${entero(e.totalObjetos)} validados`);

export const ROTULO_VALIDACION: Record<ValidacionS3, string> = {
  pendiente: 'Pendiente', cumple: 'Cumple', no_cumple: 'No cumple', requiere_revision: 'Requiere revisión', no_aplica: 'No aplica',
  no_evaluable: 'No evaluable', error: 'Error de validación',
};
export const tonoValidacion = (v: ValidacionS3 | ReglaS3['resultado']): Tono =>
  (v === 'cumple' ? 'ok' : v === 'no_cumple' || v === 'error' ? 'peligro' : v === 'requiere_revision' ? 'aviso' : 'neutra');

export const ROTULO_REGLA: Record<string, string> = {
  tipo_documental: 'Tipo de documento', identidad: 'Identidad', estado_afiliacion: 'Estado de afiliación', entidad_eps: 'EPS',
  vigencia_expedicion: 'Vigencia', regimen: 'Régimen', afiliacion_verificada_oficialmente: 'Afiliación verificada oficialmente', arl_reconocida: 'ARL',
  cobertura_antes_del_inicio: 'Cobertura antes del inicio', empresa_coherente: 'Empresa', tipo_persona: 'Tipo de persona', nit_presente: 'NIT',
  vigencia: 'Vigencia', estado_registral: 'Estado registral', antiguedad_certificado: 'Antigüedad del certificado',
  cubre_periodo_practica: 'Cubre el periodo de práctica', fechas_coherentes: 'Fechas coherentes', fechas_en_periodo: 'Fechas dentro del periodo',
  cargo: 'Cargo', funciones: 'Funciones', firmas: 'Firmas', firmas_y_membrete: 'Firmas y membrete', procesamiento: 'Procesamiento',
};
export const rotuloRegla = (r: string): string => ROTULO_REGLA[r] ?? r;

const MOTIVOS: Record<string, string> = {
  SIN_FECHA_HISTORICA_CONFIABLE: 'No existe fecha histórica confiable de presentación',
  EXPEDICION_POSTERIOR_A_LA_FECHA_DE_LA_PRACTICA: 'Expedido después de la fecha de la práctica: se desconoce la fecha real de presentación',
  SIN_FECHA_DE_EXPEDICION: 'No se leyó la fecha de expedición',
  IDENTIDAD_DE_LA_PRACTICA_NO_DEMOSTRADA: 'La identidad de la práctica no está demostrada',
  IDENTIDAD_DERIVADA_DE_ESTE_MISMO_DOCUMENTO: 'La identidad de la práctica sale de este mismo documento',
  SIN_IDENTIFICACION_EN_EL_DOCUMENTO: 'El documento no trae una identificación legible',
  SIN_VERIFICACION_OFICIAL_HISTORICA: 'Sin verificación oficial (QR o ADRES) en el histórico',
  VIGENCIA_INDEFINIDA_DEL_RUT: 'La vigencia del RUT es indefinida',
  SIN_POLITICA_CUN_DE_ANTIGUEDAD: 'La CUN no ha definido una antigüedad máxima',
  SIN_ETIQUETA_EXPLICITA_DE_ESTADO: 'El certificado no muestra el estado de la matrícula',
  CRITERIO_VISUAL_SIN_VERIFICACION_LOCAL: 'Criterio visual: no se verifica automáticamente',
  SIN_NIT_DE_EMPRESA_CONOCIDO_EN_EL_HISTORICO: 'El histórico no conserva el NIT de la empresa',
  SIN_NIT_DE_EMPRESA_DE_LA_PRACTICA_EN_EL_HISTORICO: 'El histórico no conserva el NIT de la empresa',
};
/** Motivo legible de una regla (código conocido → frase; resto: el código). Nunca datos personales. */
export function motivoRegla(r: Pick<ReglaS3, 'detalle'>): string | null {
  const m = r.detalle['motivo'];
  if (typeof m !== 'string') return r.detalle['comparacion'] === 'conflicto' ? 'La identificación no coincide con la de la práctica' : null;
  if (MOTIVOS[m]) return MOTIVOS[m];
  if (m.startsWith('PROCESAMIENTO_')) return `El documento no se pudo procesar (${m.slice(14).toLowerCase().replace(/_/g, ' ')})`;
  return m.toLowerCase().replace(/_/g, ' ');
}

export const porSegundo = (porMinuto: number | null): string => (porMinuto === null ? '—' : DECIMAL.format(porMinuto / 60));

export const ROTULO_TIPO: Record<string, string> = {
  certificado_eps: 'Certificado EPS', certificado_arl: 'Certificado ARL', certificado_laboral: 'Certificado laboral',
  certificado_laboral_funciones: 'Cert. laboral con funciones', contrato_laboral: 'Contrato laboral', contrato_aprendizaje: 'Contrato de aprendizaje',
  rut_natural: 'RUT natural', rut_juridico: 'RUT jurídico', rut: 'RUT', camara_comercio: 'Cámara de Comercio', acta_inicio: 'Acta de inicio',
  manual_funciones: 'Manual de funciones', evaluacion_desempeno: 'Evaluación de desempeño', formato_seguimiento: 'Formato de seguimiento',
  formato_seguimiento_final: 'Seguimiento final', plan_mejoramiento: 'Plan de mejoramiento', propuesta_plan_mejoramiento: 'Propuesta plan de mejora',
  avance_plan_mejoramiento: 'Avance plan de mejora', documento_final_plan_mejoramiento: 'Doc. final plan de mejora', formato_finalizacion: 'Formato de finalización',
  carta_finalizacion: 'Carta de finalización', plan_practica: 'Plan de práctica', plantilla_profesional: 'Plantilla profesional',
  planilla_aportes: 'Planilla de aportes', documento_identidad: 'Documento de identidad', hoja_vida: 'Hoja de vida', otro: 'Otro', no_determinado: 'No determinado',
};
export const rotuloTipo = (t: string): string => ROTULO_TIPO[t] ?? t;

/** Texto de la cédula cuando el servicio NO tiene la clave para descifrarla (la cédula existe, pero no se puede mostrar). */
export const CEDULA_SIN_CLAVE = 'sin clave';

/**
 * Cédula para la tabla y el detalle: la enmascarada que entrega la API; «sin clave» si la API no tiene
 * `CONTINGENCIA_S3_CLAVE_PII` (antes se veía «—» y parecía que no había cédula); «—» si no hay cédula.
 */
export function textoCedula(enmascarada: string | null | undefined, cedulasDisponibles: boolean): string {
  if (enmascarada) return enmascarada;
  return cedulasDisponibles ? '—' : CEDULA_SIN_CLAVE;
}
