/**
 * Métricas de rendimiento de la evaluación S3 (P1, §7.40). Viven en memoria y en logs: nada se persiste.
 *
 * PRIVACIDAD POR CONSTRUCCIÓN: una métrica solo tiene números, el UUID interno del objeto y códigos cerrados (formato,
 * método, estado) que se filtran con una lista blanca antes de imprimirse. Nunca la key S3, el nombre de archivo, el
 * texto, cédulas, nombres, NIT, valores extraídos ni la PII cifrada.
 */

export interface MetricasDocumentoS3 {
  /** UUID interno de `contingencia_s3.objetos` (no es la key ni el nombre). */
  objetoId: string;
  estado: string;
  formatoReal: string | null;
  lecturaMetodo: string | null;
  s3Ms: number;
  hashMs: number;
  lecturaLocalMs: number;
  pdfTextoMs: number;
  renderMs: number;
  ocrMs: number;
  extraccionMs: number;
  totalMs: number;
  paginasTexto: number;
  paginasOcr: number;
  ocrIntentos: number;
  ocrRotaciones: number;
  ocrOrientacionReutilizada: number;
  ocrPruebasOrientacionReducida: number;
  ocrRotacionesEvitadas: number;
}

export interface ContextoLoteS3 {
  concurrencia: number;
  /** Reloj del lote completo (toma → registro → identidad y validación). */
  loteMs: number;
  /** Transacción de registro de las evaluaciones. */
  persistenciaMs: number;
  /** Identidades y validación incremental de las carpetas tocadas. */
  posteriorMs: number;
  rssMb: number;
  renovacionesArriendo: number;
}

export function metricasVacias(objetoId: string): MetricasDocumentoS3 {
  return {
    objetoId, estado: 'error', formatoReal: null, lecturaMetodo: null, s3Ms: 0, hashMs: 0, lecturaLocalMs: 0, pdfTextoMs: 0, renderMs: 0, ocrMs: 0,
    extraccionMs: 0, totalMs: 0, paginasTexto: 0, paginasOcr: 0, ocrIntentos: 0, ocrRotaciones: 0,
    ocrOrientacionReutilizada: 0, ocrPruebasOrientacionReducida: 0, ocrRotacionesEvitadas: 0,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Códigos cerrados: minúsculas, dígitos y guion bajo, cortos. Cualquier otra cosa se imprime como «otro». */
const codigo = (v: string | null): string => (v === null ? 'ninguno' : /^[a-z0-9_]{1,24}$/.test(v) ? v : 'otro');
const ms = (v: number): number => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const cantidad = (v: number): number => (Number.isInteger(v) && v > 0 ? v : 0);

/** Percentil por rango más cercano (p entre 0 y 100) de valores ya ordenados. */
export function percentil(ordenados: readonly number[], p: number): number {
  if (!ordenados.length) return 0;
  const i = Math.min(ordenados.length - 1, Math.max(0, Math.ceil((p / 100) * ordenados.length) - 1));
  return ordenados[i];
}

function distribucion(valores: number[]): { suma: number; p50: number; p95: number; max: number; prom: number } {
  const v = valores.map(ms).sort((a, b) => a - b);
  const suma = v.reduce((a, b) => a + b, 0);
  return { suma, p50: percentil(v, 50), p95: percentil(v, 95), max: v.length ? v[v.length - 1] : 0, prom: v.length ? Math.round(suma / v.length) : 0 };
}

function conteo(valores: string[]): string {
  const m = new Map<string, number>();
  for (const v of valores) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k}:${n}`).join(',') || 'ninguno';
}

/**
 * Una línea por lote: `metricas_s3 lote=12 … total_ms(p50/p95/max/prom)=… s3_ms(suma/p50/p95/max)=… … rss_mb=…`.
 */
export function lineaMetricasLote(docs: readonly MetricasDocumentoS3[], c: ContextoLoteS3): string {
  const total = distribucion(docs.map((d) => d.totalMs));
  const fase = (nombre: string, f: (d: MetricasDocumentoS3) => number): string => {
    const x = distribucion(docs.map(f));
    return `${nombre}(suma/p50/p95/max)=${x.suma}/${x.p50}/${x.p95}/${x.max}`;
  };
  const suma = (f: (d: MetricasDocumentoS3) => number): number => docs.reduce((a, d) => a + cantidad(f(d)), 0);
  return [
    `metricas_s3 lote=${docs.length} concurrencia=${cantidad(c.concurrencia)}`,
    `metodos=${conteo(docs.map((d) => codigo(d.lecturaMetodo)))}`,
    `formatos=${conteo(docs.map((d) => codigo(d.formatoReal)))}`,
    `estados=${conteo(docs.map((d) => codigo(d.estado)))}`,
    `total_ms(p50/p95/max/prom)=${total.p50}/${total.p95}/${total.max}/${total.prom}`,
    fase('s3_ms', (d) => d.s3Ms),
    fase('hash_ms', (d) => d.hashMs),
    fase('lectura_ms', (d) => d.lecturaLocalMs),
    fase('pdf_texto_ms', (d) => d.pdfTextoMs),
    fase('render_ms', (d) => d.renderMs),
    fase('ocr_ms', (d) => d.ocrMs),
    fase('extraccion_ms', (d) => d.extraccionMs),
    `paginas_texto=${suma((d) => d.paginasTexto)} paginas_ocr=${suma((d) => d.paginasOcr)}`,
    `ocr_intentos=${suma((d) => d.ocrIntentos)} ocr_rotaciones=${suma((d) => d.ocrRotaciones)}`,
    `ocr_orientacion_reutilizada=${suma((d) => d.ocrOrientacionReutilizada)} ocr_pruebas_reducidas=${suma((d) => d.ocrPruebasOrientacionReducida)}`
      + ` ocr_rotaciones_evitadas=${suma((d) => d.ocrRotacionesEvitadas)}`,
    `lote_ms=${ms(c.loteMs)} persistencia_ms=${ms(c.persistenciaMs)} identidad_validacion_ms=${ms(c.posteriorMs)}`,
    `arriendo_renovaciones=${cantidad(c.renovacionesArriendo)} rss_mb=${ms(c.rssMb)}`,
  ].join(' ');
}

/** Detalle de UN documento (solo con `CONTINGENCIA_S3_METRICAS_DETALLE=true`): UUID interno, códigos, tiempos y cantidades. */
export function lineaMetricasDocumento(d: MetricasDocumentoS3): string {
  return [
    `metricas_s3_doc id=${UUID.test(d.objetoId) ? d.objetoId.toLowerCase() : 'no_uuid'}`,
    `estado=${codigo(d.estado)} formato=${codigo(d.formatoReal)} metodo=${codigo(d.lecturaMetodo)}`,
    `total_ms=${ms(d.totalMs)} s3_ms=${ms(d.s3Ms)} hash_ms=${ms(d.hashMs)} lectura_ms=${ms(d.lecturaLocalMs)}`,
    `pdf_texto_ms=${ms(d.pdfTextoMs)} render_ms=${ms(d.renderMs)} ocr_ms=${ms(d.ocrMs)} extraccion_ms=${ms(d.extraccionMs)}`,
    `paginas_texto=${cantidad(d.paginasTexto)} paginas_ocr=${cantidad(d.paginasOcr)} ocr_intentos=${cantidad(d.ocrIntentos)} ocr_rotaciones=${cantidad(d.ocrRotaciones)}`,
    `ocr_orientacion_reutilizada=${cantidad(d.ocrOrientacionReutilizada)} ocr_pruebas_reducidas=${cantidad(d.ocrPruebasOrientacionReducida)}`
      + ` ocr_rotaciones_evitadas=${cantidad(d.ocrRotacionesEvitadas)}`,
  ].join(' ');
}

/** P4/P5: estado de la cola continua en un vaciado del micro-lote. Solo cantidades y milisegundos. */
export interface ContextoColaS3 {
  /** Documentos en proceso en los espacios normales y en el carril lento al vaciar. */
  enProceso: number;
  enCarrilLento: number;
  /** Documentos tomados («leyendo») que aún no empiezan. */
  enEspera: number;
  /** Espacio×ms sin documento desde el vaciado anterior (cola vacía, memoria o tomando). */
  ociosoMs: number;
  /** Documentos que pasaron al carril lento desde el vaciado anterior. */
  promovidosLentos: number;
  vaciados: number;
}

export function lineaMetricasCola(c: ContextoColaS3): string {
  return `metricas_s3_cola en_proceso=${cantidad(c.enProceso)} carril_lento=${cantidad(c.enCarrilLento)} en_espera=${cantidad(c.enEspera)} `
    + `ocioso_ms=${ms(c.ociosoMs)} promovidos_lentos=${cantidad(c.promovidosLentos)} vaciados=${cantidad(c.vaciados)}`;
}
