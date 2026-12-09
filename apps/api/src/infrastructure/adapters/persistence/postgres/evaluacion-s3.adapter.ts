import { createHash } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { VERSION_CLASIFICADOR, carpetaDeSourceRecordId } from '../../../../domain/contingencia-s3/evaluacion-s3';
import type { EstadoIdentidad, EstadoVinculo, PracticaSgpVinculable, VinculoCarpeta } from '../../../../domain/contingencia-s3/evaluacion-s3';
import type { EstadoValidacion } from '../../../../domain/contingencia-s3/validacion-historica-s3';
import { definicionDe } from '../../../../domain/entities/parametro.entity';
import {
  CambiosEjecucion, CarpetaParaValidar, DetalleCarpeta, ReglaGuardada, ResultadoValidacionParaGuardar, DocumentoEnCola, EjecucionActivaError, EjecucionEvaluacion, EvaluacionS3RepositorioPort, EvidenciasCarpeta,
  FiltroCarpetas, IdentidadParaGuardar, MetricasLote, MicroLoteContenido, RegistroContinuoInconsistente, ObjetoCarpeta, ObjetoDescubierto, Paginado, ResultadoEvaluacionDocumento, ResultadoPagina,
  ResumenCarpeta, ResumenCarpetas, CandidatoRescate, EstadoRescateS3, RescateIaS3RepositorioPort, RescateReclamado, ResultadoRescateParaGuardar, ResumenRescates,
} from '../../../../domain/ports/out/evaluacion-s3.port';
import { VERSION_RESCATE_S3 } from '../../../../domain/contingencia-s3/rescate-ia-s3';

/**
 * Persistencia de la evaluación documental S3 en el esquema aislado `contingencia_s3` (migraciones 30 y 31).
 * Del histórico lee SOLO el serving publicado (ya concedido a `sipra_app`). Nunca escribe fuera de `contingencia_s3`.
 */

type Fila = Record<string, unknown>;
const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown): string | null => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'bigint' ? v.toString() : v instanceof Date ? v.toISOString() : null);
const d = (v: unknown): Date | null => (v instanceof Date ? v : typeof v === 'string' || typeof v === 'number' ? new Date(v) : null);
const b = (v: unknown): Buffer | null => (Buffer.isBuffer(v) ? v : null);

const COLUMNAS: Record<keyof CambiosEjecucion, string> = {
  estado: 'estado', etapa: 'etapa', iniciadoEn: 'iniciado_en', finalizadoEn: 'finalizado_en', pausaSolicitada: 'pausa_solicitada',
  cancelacionSolicitada: 'cancelacion_solicitada', totalObjetos: 'total_objetos', totalBytes: 'total_bytes', objetosContados: 'objetos_contados',
  bytesContados: 'bytes_contados', paginasContadas: 'paginas_contadas', carpetasContadas: 'carpetas_contadas', conteoToken: 'conteo_token',
  conteoUltimaClave: 'conteo_ultima_clave', conteoUltimaCarpeta: 'conteo_ultima_carpeta', carpetaLimite: 'carpeta_limite',
  objetosProcesados: 'objetos_procesados', bytesProcesados: 'bytes_procesados', paginasProcesadas: 'paginas_procesadas',
  inventarioToken: 'inventario_token', inventarioUltimaClave: 'inventario_ultima_clave', listadoTerminado: 'listado_terminado', carpetas: 'carpetas',
  vinculoCursor: 'vinculo_cursor', clasificacionCursor: 'clasificacion_cursor', documentosClasificados: 'documentos_clasificados',
  noDeterminados: 'no_determinados', vinculosExact: 'vinculos_exact', vinculosProbable: 'vinculos_probable', vinculosAmbiguous: 'vinculos_ambiguous',
  vinculosUnmatched: 'vinculos_unmatched', practicasNoDisponibles: 'practicas_no_disponibles', documentosEvaluados: 'documentos_evaluados',
  documentosContenido: 'documentos_contenido', documentosOcr: 'documentos_ocr', documentosNoSoportados: 'documentos_no_soportados',
  documentosIlegibles: 'documentos_ilegibles', documentosError: 'documentos_error', bytesLeidos: 'bytes_leidos', llamadasList: 'llamadas_list',
  llamadasHead: 'llamadas_head', llamadasGet: 'llamadas_get', erroresAws: 'errores_aws', duracionEvaluacionMs: 'duracion_evaluacion_ms',
  carpetasEvaluadas: 'carpetas_evaluadas', estudiantes: 'estudiantes', practicasRelacionadas: 'practicas_relacionadas', cedulasExact: 'cedulas_exact',
  cedulasProbable: 'cedulas_probable', cedulasAmbiguous: 'cedulas_ambiguous', cedulasUnmatched: 'cedulas_unmatched', errores: 'errores',
  segundosActivos: 'segundos_activos', segundosEtapa: 'segundos_etapa', segundosEvaluacion: 'segundos_evaluacion', objetosPorMinuto: 'objetos_por_minuto',
  mensaje: 'mensaje', errorCodigo: 'error_codigo', validacionCursor: 'validacion_cursor', validacionesTerminales: 'validaciones_terminales',
  valCumple: 'val_cumple', valNoCumple: 'val_no_cumple', valRequiereRevision: 'val_requiere_revision', valNoAplica: 'val_no_aplica',
  valNoEvaluable: 'val_no_evaluable', valError: 'val_error',
};

function aEjecucion(r: Fila): EjecucionEvaluacion {
  return {
    id: String(r.id), bucket: String(r.bucket), prefijo: String(r.prefijo), alcance: r.alcance as EjecucionEvaluacion['alcance'], limiteCarpetas: nn(r.limite_carpetas),
    estado: r.estado as EjecucionEvaluacion['estado'], etapa: r.etapa as EjecucionEvaluacion['etapa'], solicitadoPor: s(r.solicitado_por), creadoEn: d(r.creado_en)!,
    iniciadoEn: d(r.iniciado_en), actualizadoEn: d(r.actualizado_en)!, finalizadoEn: d(r.finalizado_en), pausaSolicitada: r.pausa_solicitada === true,
    cancelacionSolicitada: r.cancelacion_solicitada === true, totalObjetos: nn(r.total_objetos), totalBytes: nn(r.total_bytes), objetosContados: n(r.objetos_contados),
    bytesContados: n(r.bytes_contados), paginasContadas: n(r.paginas_contadas), carpetasContadas: n(r.carpetas_contadas), conteoToken: s(r.conteo_token),
    conteoUltimaClave: s(r.conteo_ultima_clave), conteoUltimaCarpeta: s(r.conteo_ultima_carpeta), carpetaLimite: s(r.carpeta_limite),
    objetosProcesados: n(r.objetos_procesados), bytesProcesados: n(r.bytes_procesados), paginasProcesadas: n(r.paginas_procesadas),
    inventarioToken: s(r.inventario_token), inventarioUltimaClave: s(r.inventario_ultima_clave), listadoTerminado: r.listado_terminado === true,
    carpetas: n(r.carpetas), vinculoCursor: s(r.vinculo_cursor), clasificacionCursor: s(r.clasificacion_cursor), documentosClasificados: n(r.documentos_clasificados),
    noDeterminados: n(r.no_determinados), vinculosExact: n(r.vinculos_exact), vinculosProbable: n(r.vinculos_probable), vinculosAmbiguous: n(r.vinculos_ambiguous),
    vinculosUnmatched: n(r.vinculos_unmatched), practicasNoDisponibles: n(r.practicas_no_disponibles), documentosEvaluados: n(r.documentos_evaluados),
    documentosContenido: n(r.documentos_contenido), documentosOcr: n(r.documentos_ocr), documentosNoSoportados: n(r.documentos_no_soportados),
    documentosIlegibles: n(r.documentos_ilegibles), documentosError: n(r.documentos_error), bytesLeidos: n(r.bytes_leidos), llamadasList: n(r.llamadas_list),
    llamadasHead: n(r.llamadas_head), llamadasGet: n(r.llamadas_get), erroresAws: n(r.errores_aws), duracionEvaluacionMs: n(r.duracion_evaluacion_ms),
    carpetasEvaluadas: n(r.carpetas_evaluadas), estudiantes: n(r.estudiantes), practicasRelacionadas: n(r.practicas_relacionadas), cedulasExact: n(r.cedulas_exact),
    cedulasProbable: n(r.cedulas_probable), cedulasAmbiguous: n(r.cedulas_ambiguous), cedulasUnmatched: n(r.cedulas_unmatched), errores: n(r.errores),
    segundosActivos: n(r.segundos_activos), segundosEtapa: n(r.segundos_etapa), segundosEvaluacion: n(r.segundos_evaluacion), objetosPorMinuto: nn(r.objetos_por_minuto),
    mensaje: s(r.mensaje), errorCodigo: s(r.error_codigo), validacionCursor: s(r.validacion_cursor), validacionesTerminales: n(r.validaciones_terminales),
    valCumple: n(r.val_cumple), valNoCumple: n(r.val_no_cumple), valRequiereRevision: n(r.val_requiere_revision), valNoAplica: n(r.val_no_aplica),
    valNoEvaluable: n(r.val_no_evaluable), valError: n(r.val_error),
  };
}

function setDe(cambios: CambiosEjecucion, desde: number): { sql: string; valores: unknown[] } {
  const partes: string[] = [];
  const valores: unknown[] = [];
  for (const [k, v] of Object.entries(cambios)) {
    const col = COLUMNAS[k as keyof CambiosEjecucion];
    if (!col || v === undefined) continue;
    valores.push(v);
    partes.push(`${col} = $${desde + valores.length - 1}`);
  }
  return { sql: partes.join(', '), valores };
}

const ACTIVOS_SQL = `('pendiente','descubriendo','evaluando','resolviendo','validando','consolidando','pausado','error')`;
const EN_MARCHA_SQL = `('pendiente','descubriendo','evaluando','resolviendo','validando','consolidando')`;
const TERMINALES_SQL = `('procesado','no_soportado','ilegible','error')`;

function filas(r: unknown): Fila[] {
  if (Array.isArray(r) && r.length === 2 && Array.isArray(r[0]) && typeof r[1] === 'number') return r[0] as Fila[];
  return Array.isArray(r) ? (r as Fila[]) : [];
}

export class EvaluacionS3PostgresAdapter implements EvaluacionS3RepositorioPort, RescateIaS3RepositorioPort {
  /** La migración 34 (rescate con IA) aún no corrió en esta base: se valida sin rescate. */
  private sinTablaRescate = false;

  constructor(private readonly ds: DataSource) {}

  // ── Ejecuciones ────────────────────────────────────────────────────────

  async crearEjecucion(e: { id: string; bucket: string; prefijo: string; alcance: 'prueba' | 'completo'; limiteCarpetas: number | null; solicitadoPor: string | null }): Promise<EjecucionEvaluacion> {
    try {
      const [r] = filas(await this.ds.query(
        `INSERT INTO contingencia_s3.ejecuciones (id, bucket, prefijo, alcance, limite_carpetas, estado, etapa, solicitado_por, mensaje)
         VALUES ($1, $2, $3, $4, $5, 'pendiente', 'descubriendo', $6, 'En cola: el trabajador la tomará en segundos') RETURNING *`,
        [e.id, e.bucket, e.prefijo, e.alcance, e.limiteCarpetas, e.solicitadoPor]));
      return aEjecucion(r);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new EjecucionActivaError();
      throw error;
    }
  }

  async obtener(id: string): Promise<EjecucionEvaluacion | null> {
    const [r] = filas(await this.ds.query('SELECT * FROM contingencia_s3.ejecuciones WHERE id = $1', [id]));
    return r ? aEjecucion(r) : null;
  }

  async ultima(bucket: string): Promise<EjecucionEvaluacion | null> {
    const [r] = filas(await this.ds.query('SELECT * FROM contingencia_s3.ejecuciones WHERE bucket = $1 ORDER BY creado_en DESC LIMIT 1', [bucket]));
    return r ? aEjecucion(r) : null;
  }

  async solicitarPausa(id: string): Promise<EjecucionEvaluacion | null> {
    const [r] = filas(await this.ds.query(
      `UPDATE contingencia_s3.ejecuciones SET pausa_solicitada = true, actualizado_en = now(),
         mensaje = 'Pausa solicitada: se aplicará al terminar el lote en curso' WHERE id = $1 AND estado IN ${EN_MARCHA_SQL} RETURNING *`, [id]));
    return r ? aEjecucion(r) : null;
  }

  async reanudar(id: string): Promise<EjecucionEvaluacion | null> {
    const [r] = filas(await this.ds.query(
      `UPDATE contingencia_s3.ejecuciones SET estado = etapa, pausa_solicitada = false, error_codigo = NULL, actualizado_en = now(),
         mensaje = 'Reanudación: continúa desde el último punto de control', lease_dueno = NULL, lease_hasta = NULL
       WHERE id = $1 AND estado IN ('pausado', 'error') RETURNING *`, [id]));
    return r ? aEjecucion(r) : null;
  }

  async solicitarCancelacion(id: string): Promise<EjecucionEvaluacion | null> {
    const [r] = filas(await this.ds.query(
      `UPDATE contingencia_s3.ejecuciones SET actualizado_en = now(),
         estado = CASE WHEN estado IN ('pendiente', 'pausado', 'error') THEN 'cancelado' ELSE estado END,
         finalizado_en = CASE WHEN estado IN ('pendiente', 'pausado', 'error') THEN now() ELSE finalizado_en END,
         cancelacion_solicitada = estado NOT IN ('pendiente', 'pausado', 'error'),
         mensaje = CASE WHEN estado IN ('pendiente', 'pausado', 'error') THEN 'Cancelada: los resultados obtenidos se conservan'
                        ELSE 'Cancelación solicitada: se aplicará al terminar el lote en curso' END,
         lease_dueno = CASE WHEN estado IN ('pendiente', 'pausado', 'error') THEN NULL ELSE lease_dueno END
       WHERE id = $1 AND estado IN ${ACTIVOS_SQL} RETURNING *`, [id]));
    return r ? aEjecucion(r) : null;
  }

  async reintentarErrores(id: string): Promise<{ ejecucion: EjecucionEvaluacion | null; documentos: number }> {
    return this.ds.transaction(async (m) => {
      const [ej] = filas(await m.query('SELECT * FROM contingencia_s3.ejecuciones WHERE id = $1 FOR UPDATE', [id]));
      if (!ej) return { ejecucion: null, documentos: 0 };
      const reencolados = filas(await m.query(
        `UPDATE contingencia_s3.objetos SET estado_proceso = 'pendiente_contenido', intentos = 0, error_codigo = NULL
          WHERE ultima_ejecucion_id = $1 AND estado_proceso = 'error' RETURNING carpeta_id`, [id]));
      if (reencolados.length) {
        await m.query(
          `UPDATE contingencia_s3.carpetas c SET documentos_error = greatest(0, c.documentos_error - x.n), documentos_evaluados = greatest(0, c.documentos_evaluados - x.n)
             FROM (SELECT carpeta_id, count(*)::int AS n FROM unnest($1::uuid[]) AS carpeta_id GROUP BY 1) x WHERE c.id = x.carpeta_id`,
          [reencolados.map((r) => String(r.carpeta_id))]);
      }
      // Reabre una ejecución terminada (si no hay otra activa: el índice único lo impide) para que el trabajador los tome.
      const reabrir = reencolados.length > 0 && ['completado', 'cancelado'].includes(String(ej.estado));
      const [r] = filas(await m.query(
        `UPDATE contingencia_s3.ejecuciones SET documentos_error = greatest(0, documentos_error - $2), documentos_evaluados = greatest(0, documentos_evaluados - $2),
           estado = CASE WHEN $3 THEN 'evaluando' ELSE estado END, etapa = CASE WHEN $3 THEN 'evaluando' ELSE etapa END,
           finalizado_en = CASE WHEN $3 THEN NULL ELSE finalizado_en END, cancelacion_solicitada = false, actualizado_en = now(),
           mensaje = $4 WHERE id = $1 RETURNING *`,
        [id, reencolados.length, reabrir, `Reintento: ${reencolados.length} documento(s) con error vuelven a la cola`]));
      return { ejecucion: aEjecucion(r), documentos: reencolados.length };
    }).catch((e: { code?: string }) => {
      if (e.code === '23505') throw new EjecucionActivaError();
      throw e;
    });
  }

  async tomarArriendo(dueno: string, segundos: number): Promise<EjecucionEvaluacion | null> {
    const [r] = filas(await this.ds.query(
      `UPDATE contingencia_s3.ejecuciones SET lease_dueno = $1, lease_hasta = now() + make_interval(secs => $2),
         iniciado_en = coalesce(iniciado_en, now()), actualizado_en = now()
       WHERE id = (SELECT id FROM contingencia_s3.ejecuciones WHERE estado IN ${EN_MARCHA_SQL}
                    AND (lease_hasta IS NULL OR lease_hasta < now() OR lease_dueno = $1)
                   ORDER BY creado_en LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING *`, [dueno, segundos]));
    return r ? aEjecucion(r) : null;
  }

  async liberarArriendo(id: string, dueno: string): Promise<void> {
    await this.ds.query('UPDATE contingencia_s3.ejecuciones SET lease_dueno = NULL, lease_hasta = NULL WHERE id = $1 AND lease_dueno = $2', [id, dueno]);
  }

  async guardar(id: string, dueno: string, cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean> {
    return this.guardarCon(this.ds.manager, id, dueno, cambios, segundosArriendo);
  }

  private async guardarCon(m: EntityManager, id: string, dueno: string, cambios: CambiosEjecucion, segundosArriendo: number, sumaCarpetas = 0, metricas?: MetricasLote): Promise<boolean> {
    const set = setDe(cambios, 5 + (metricas ? 12 : 0));
    const suma = metricas ? `, documentos_evaluados = documentos_evaluados + $5, documentos_contenido = documentos_contenido + $6,
        documentos_ocr = documentos_ocr + $7, documentos_no_soportados = documentos_no_soportados + $8, documentos_ilegibles = documentos_ilegibles + $9,
        documentos_error = documentos_error + $10, bytes_leidos = bytes_leidos + $11, llamadas_get = llamadas_get + $12, errores_aws = errores_aws + $13,
        duracion_evaluacion_ms = duracion_evaluacion_ms + $14, documentos_clasificados = documentos_clasificados + $15, no_determinados = no_determinados + $16` : '';
    const valoresMetricas = metricas ? [metricas.evaluados, metricas.contenido, metricas.ocr, metricas.noSoportados, metricas.ilegibles, metricas.errores,
      metricas.bytesLeidos, metricas.llamadasGet, metricas.erroresAws, metricas.duracionMs, metricas.clasificados, metricas.noDeterminados] : [];
    const r: unknown = await m.query(
      `UPDATE contingencia_s3.ejecuciones SET actualizado_en = now(), lease_hasta = now() + make_interval(secs => $3),
         carpetas = carpetas + $4${suma}${set.sql ? `, ${set.sql}` : ''}
       WHERE id = $1 AND lease_dueno = $2 RETURNING id`, [id, dueno, segundosArriendo, sumaCarpetas, ...valoresMetricas, ...set.valores]);
    return filas(r).length === 1;
  }

  async recuperarLecturasInterrumpidas(ejecucionId: string): Promise<number> {
    return filas(await this.ds.query(
      `UPDATE contingencia_s3.objetos SET estado_proceso = 'pendiente_contenido' WHERE ultima_ejecucion_id = $1 AND estado_proceso = 'leyendo' RETURNING 1`,
      [ejecucionId])).length;
  }

  // ── Descubrimiento (niveles 1–2) ───────────────────────────────────────

  async registrarPagina(id: string, dueno: string, objetos: ObjetoDescubierto[], vinculos: Map<string, VinculoCarpeta>, cambios: CambiosEjecucion, segundosArriendo: number): Promise<ResultadoPagina | null> {
    return this.ds.transaction(async (m) => {
      const [ej] = filas(await m.query('SELECT bucket, prefijo FROM contingencia_s3.ejecuciones WHERE id = $1 AND lease_dueno = $2 FOR UPDATE', [id, dueno]));
      if (!ej) return null;
      const bucket = String(ej.bucket);
      const prefijo = String(ej.prefijo);
      if (objetos.length === 0) {
        return (await this.guardarCon(m, id, dueno, cambios, segundosArriendo)) ? { carpetasNuevasEnEjecucion: 0, objetosNuevos: 0, objetosCambiados: 0 } : null;
      }
      const carpetas = [...new Set(objetos.map((o) => o.carpeta))];
      const [ya] = filas(await m.query(
        `SELECT count(*)::int AS n FROM contingencia_s3.carpetas WHERE bucket = $1 AND identificador = ANY($2::text[]) AND ultima_ejecucion_id = $3`, [bucket, carpetas, id]));
      const prefijos = carpetas.map((c) => `${prefijo}${c}/`);
      const hashes = prefijos.map((p) => createHash('sha256').update(p, 'utf8').digest('hex'));
      const v = carpetas.map((c) => vinculos.get(c));
      // El vínculo se fija al descubrir la carpeta (y se revalida en «resolviendo»); un vínculo manual nunca se pisa.
      const insertadas = filas(await m.query(
        `INSERT INTO contingencia_s3.carpetas AS c (bucket, identificador, prefijo, prefijo_hash, ultima_ejecucion_id, vinculo_estado, vinculo_metodo,
            vinculo_confianza, source_system, source_record_id, student_key, hmac_key_version, vinculo_evidencia, vinculo_resuelto_en)
         SELECT $1, t.identificador, t.prefijo, t.hash, $5, coalesce(t.estado, 'unmatched'), t.metodo, t.confianza,
                CASE WHEN t.srid IS NULL THEN NULL ELSE 'SGP' END, t.srid, t.sk, t.hkv, string_to_array(coalesce(t.evidencia, ''), ',')::text[], now()
           FROM unnest($2::text[], $3::text[], $4::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[])
                AS t(identificador, prefijo, hash, estado, metodo, confianza, srid, sk, hkv, evidencia)
         ON CONFLICT (bucket, identificador) DO UPDATE SET ultima_ejecucion_id = EXCLUDED.ultima_ejecucion_id, ultima_vez_en = now(), no_observada = false,
           vinculo_estado = CASE WHEN c.vinculo_metodo = 'manual' THEN c.vinculo_estado ELSE EXCLUDED.vinculo_estado END,
           vinculo_metodo = CASE WHEN c.vinculo_metodo = 'manual' THEN c.vinculo_metodo ELSE EXCLUDED.vinculo_metodo END,
           vinculo_confianza = CASE WHEN c.vinculo_metodo = 'manual' THEN c.vinculo_confianza ELSE EXCLUDED.vinculo_confianza END,
           source_system = CASE WHEN c.vinculo_metodo = 'manual' THEN c.source_system ELSE EXCLUDED.source_system END,
           source_record_id = CASE WHEN c.vinculo_metodo = 'manual' THEN c.source_record_id ELSE EXCLUDED.source_record_id END,
           student_key = CASE WHEN c.vinculo_metodo = 'manual' THEN c.student_key ELSE EXCLUDED.student_key END,
           hmac_key_version = CASE WHEN c.vinculo_metodo = 'manual' THEN c.hmac_key_version ELSE EXCLUDED.hmac_key_version END,
           vinculo_evidencia = CASE WHEN c.vinculo_metodo = 'manual' THEN c.vinculo_evidencia ELSE EXCLUDED.vinculo_evidencia END
         RETURNING id`,
        [bucket, carpetas, prefijos, hashes, id, v.map((x) => x?.estado ?? null), v.map((x) => x?.metodo ?? null), v.map((x) => x?.confianza ?? null),
          v.map((x) => x?.sourceRecordId ?? null), v.map((x) => x?.studentKey ?? null), v.map((x) => x?.hmacKeyVersion ?? null), v.map((x) => x?.evidencia.join(',') ?? null)]));
      const ids = insertadas.map((r) => String(r.id));

      const col = <K extends keyof ObjetoDescubierto>(k: K) => objetos.map((o) => o[k]);
      const distinto = `(o.etag, o.tamano, o.ultima_modificacion) IS DISTINCT FROM (EXCLUDED.etag, EXCLUDED.tamano, EXCLUDED.ultima_modificacion)`;
      const porNombre = (c: string) => `${c} = CASE WHEN o.clasificacion_metodo = 'filename' THEN EXCLUDED.${c} ELSE o.${c} END`;
      const res = filas(await m.query(
        `INSERT INTO contingencia_s3.objetos AS o (carpeta_id, bucket, clave, clave_hash, nombre, extension, tamano, etag, ultima_modificacion,
            clase_almacenamiento, tipo_documental, clasificacion_metodo, clasificacion_confianza, clasificacion_evidencia, clasificador_version,
            ultima_ejecucion_id, estado_proceso, prioridad)
         SELECT c.id, $1, t.clave, t.clave_hash, t.nombre, t.extension, t.tamano, t.etag, t.lm, t.sc, t.tipo, t.metodo, t.confianza,
                string_to_array(t.evidencia, ','), $14, $15, t.estado, t.prioridad
           FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::bigint[], $8::text[], $9::timestamptz[], $10::text[],
                       $11::text[], $12::text[], $13::text[], $16::text[], $17::text[], $18::smallint[])
                AS t(carpeta, clave, clave_hash, nombre, extension, tamano, etag, lm, sc, tipo, metodo, confianza, evidencia, estado, prioridad)
           JOIN contingencia_s3.carpetas c ON c.bucket = $1 AND c.identificador = t.carpeta
         ON CONFLICT (bucket, clave_hash) DO UPDATE SET
           ultima_vez_en = now(), ultima_ejecucion_id = EXCLUDED.ultima_ejecucion_id, no_observado = false,
           estado_proceso = CASE WHEN ${distinto} OR o.estado_proceso IN ('descubierto', 'metadata_ok', 'clasificado_nombre', 'leyendo')
                                 THEN EXCLUDED.estado_proceso ELSE o.estado_proceso END,
           metadata_cambiada_en = CASE WHEN ${distinto} THEN now() ELSE o.metadata_cambiada_en END,
           sha256_contenido = CASE WHEN ${distinto} THEN NULL ELSE o.sha256_contenido END,
           tamano = EXCLUDED.tamano, etag = EXCLUDED.etag, ultima_modificacion = EXCLUDED.ultima_modificacion, clase_almacenamiento = EXCLUDED.clase_almacenamiento,
           prioridad = CASE WHEN o.clasificacion_metodo = 'filename' THEN EXCLUDED.prioridad ELSE o.prioridad END,
           ${porNombre('tipo_documental')}, ${porNombre('clasificacion_confianza')}, ${porNombre('clasificacion_evidencia')}, ${porNombre('clasificador_version')}
         RETURNING (xmax = 0) AS nuevo, (metadata_cambiada_en IS NOT NULL AND metadata_cambiada_en = now()) AS cambiado, o.estado_proceso AS estado`,
        [bucket, col('carpeta'), col('clave'), col('claveHash'), col('nombre'), col('extension'), col('tamano'), col('etag'), col('ultimaModificacion'),
          col('claseAlmacenamiento'), objetos.map((o) => o.clasificacion.tipo), objetos.map((o) => o.clasificacion.metodo),
          objetos.map((o) => o.clasificacion.confianza), VERSION_CLASIFICADOR, id, objetos.map((o) => o.clasificacion.evidencia.join(',')),
          col('estadoInicial'), col('prioridad')]));
      // Agregados de las carpetas tocadas (incluye cuántos documentos ya están evaluados: reanudar no los repite).
      await m.query(
        `UPDATE contingencia_s3.carpetas c SET objetos = a.n, bytes = a.b, fecha_min = a.mn, fecha_max = a.mx, documentos_evaluados = a.ev, documentos_error = a.er
           FROM (SELECT carpeta_id, count(*)::int AS n, coalesce(sum(tamano), 0) AS b, min(ultima_modificacion) AS mn, max(ultima_modificacion) AS mx,
                        count(*) FILTER (WHERE estado_proceso IN ${TERMINALES_SQL})::int AS ev, count(*) FILTER (WHERE estado_proceso = 'error')::int AS er
                   FROM contingencia_s3.objetos WHERE carpeta_id = ANY($1::uuid[]) AND NOT no_observado GROUP BY carpeta_id) a
          WHERE c.id = a.carpeta_id`, [ids]);
      const nuevas = carpetas.length - n(ya.n);
      // Documentos que YA son terminales al registrarse (vacíos, no documentales, o evaluados en una corrida anterior con el
      // mismo ETag): cuentan como evaluados de esta ejecución (el porcentaje es evaluados / total).
      const cuenta = (e: string) => res.filter((r) => r.estado === e).length;
      const terminales: MetricasLote = {
        evaluados: cuenta('procesado') + cuenta('no_soportado') + cuenta('ilegible') + cuenta('error'), contenido: cuenta('procesado'), ocr: 0,
        noSoportados: cuenta('no_soportado'), ilegibles: cuenta('ilegible'), errores: cuenta('error'), bytesLeidos: 0, llamadasGet: 0, erroresAws: 0,
        duracionMs: 0, clasificados: 0, noDeterminados: 0,
      };
      if (!(await this.guardarCon(m, id, dueno, cambios, segundosArriendo, nuevas, terminales))) throw new Error('arriendo perdido');
      return { carpetasNuevasEnEjecucion: nuevas, objetosNuevos: res.filter((r) => r.nuevo === true).length, objetosCambiados: res.filter((r) => r.cambiado === true).length };
    });
  }

  // ── Evaluación de contenido (nivel 3) ──────────────────────────────────

  async tomarDocumentos(ejecucionId: string, cantidad: number): Promise<DocumentoEnCola[]> {
    return filas(await this.ds.query(
      `UPDATE contingencia_s3.objetos o SET estado_proceso = 'leyendo', intentos = o.intentos + 1
        WHERE o.id IN (SELECT id FROM contingencia_s3.objetos WHERE ultima_ejecucion_id = $1 AND estado_proceso = 'pendiente_contenido'
                        ORDER BY prioridad, carpeta_id, id LIMIT $2 FOR UPDATE SKIP LOCKED)
        RETURNING o.id, o.carpeta_id, o.clave, o.nombre, o.extension, o.tamano, o.tipo_documental, o.clasificacion_metodo, o.clasificacion_confianza, o.intentos`,
      [ejecucionId, cantidad])).map((r) => ({
      id: String(r.id), carpetaId: String(r.carpeta_id), clave: String(r.clave), nombre: String(r.nombre), extension: s(r.extension), tamano: n(r.tamano),
      tipoDocumental: String(r.tipo_documental), clasificacionMetodo: String(r.clasificacion_metodo), clasificacionConfianza: String(r.clasificacion_confianza),
      intentos: n(r.intentos),
    }));
  }

  async registrarEvaluaciones(id: string, dueno: string, rs: ResultadoEvaluacionDocumento[], metricas: MetricasLote, cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean> {
    return this.ds.transaction(async (m) => {
      const [ej] = filas(await m.query('SELECT 1 FROM contingencia_s3.ejecuciones WHERE id = $1 AND lease_dueno = $2 FOR UPDATE', [id, dueno]));
      if (!ej) return false;
      if (rs.length) {
        await this.actualizarObjetosEvaluados(m, rs, false, id);
        await this.sumarEvaluadosPorCarpeta(m, rs);
      }
      return this.guardarCon(m, id, dueno, cambios, segundosArriendo, 0, metricas);
    });
  }

  async registrarMicroLote(id: string, dueno: string, lote: MicroLoteContenido, metricas: MetricasLote, cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean> {
    return this.ds.transaction(async (m) => {
      const [ej] = filas(await m.query('SELECT 1 FROM contingencia_s3.ejecuciones WHERE id = $1 AND lease_dueno = $2 FOR UPDATE', [id, dueno]));
      if (!ej) return false;
      const rs = lote.resultados;
      if (rs.length) {
        const hechas = await this.actualizarObjetosEvaluados(m, rs, true, id);
        // Un resultado de un documento que ya no está «leyendo» (otro proceso lo recuperó) no se cuenta dos veces: se revierte todo.
        if (hechas.length !== rs.length) throw new RegistroContinuoInconsistente();
        await this.sumarEvaluadosPorCarpeta(m, rs);
      }
      for (const [ids, sql] of [
        [lote.devolver, `UPDATE contingencia_s3.objetos SET estado_proceso = 'pendiente_contenido', intentos = greatest(0, intentos - 1)
                          WHERE id = ANY($1::uuid[]) AND ultima_ejecucion_id = $2 AND estado_proceso = 'leyendo' RETURNING 1`],
        [lote.reintentar, `UPDATE contingencia_s3.objetos SET estado_proceso = 'pendiente_contenido'
                             WHERE id = ANY($1::uuid[]) AND ultima_ejecucion_id = $2 AND estado_proceso = 'leyendo' RETURNING 1`],
      ] as const) {
        if (ids.length && filas(await m.query(sql, [ids, id])).length !== ids.length) throw new RegistroContinuoInconsistente();
      }
      return this.guardarCon(m, id, dueno, cambios, segundosArriendo, 0, metricas);
    });
  }

  /** UPDATE de los objetos evaluados. `soloLeyendo` (P4): solo filas de la ejecución que siguen «leyendo». */
  private async actualizarObjetosEvaluados(m: EntityManager, rs: ResultadoEvaluacionDocumento[], soloLeyendo: boolean, ejecucionId: string): Promise<Record<string, unknown>[]> {
    return filas(await m.query(
        `UPDATE contingencia_s3.objetos o SET estado_proceso = t.estado, evaluado_en = now(), formato_real = t.formato, mime = coalesce(t.mime, o.mime),
           lectura_metodo = t.lectura, lectura_calidad = t.calidad, paginas = t.paginas, paginas_leidas = t.leidas, caracteres = t.caracteres,
           confianza_ocr = t.conf, sha256_contenido = t.sha, duracion_ms = t.dur, error_codigo = t.err, datos = t.datos::jsonb, pii_cifrada = t.pii,
           identificaciones_hmac = string_to_array(coalesce(t.hmacs, ''), ',')::text[], identificacion_titular = t.titular, identificacion_multiple = t.multiple,
           tipo_documental = coalesce(t.tipo, o.tipo_documental), clasificacion_metodo = coalesce(t.cmetodo, o.clasificacion_metodo),
           clasificacion_confianza = coalesce(t.cconf, o.clasificacion_confianza),
           clasificacion_evidencia = CASE WHEN t.tipo IS NULL THEN o.clasificacion_evidencia ELSE string_to_array(t.cevid, ',')::text[] END,
           clasificador_version = CASE WHEN t.tipo IS NULL THEN o.clasificador_version ELSE $2 END,
           validacion_estado = 'pendiente'
          FROM unnest($1::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::int[], $9::int[], $10::int[], $11::numeric[], $12::text[],
                      $13::int[], $14::text[], $15::text[], $16::bytea[], $17::text[], $18::bool[], $19::bool[], $20::text[], $21::text[], $22::text[], $23::text[])
               AS t(id, estado, formato, mime, lectura, calidad, paginas, leidas, caracteres, conf, sha, dur, err, datos, pii, hmacs, titular, multiple,
                    tipo, cmetodo, cconf, cevid)
         WHERE o.id = t.id${soloLeyendo ? ` AND o.estado_proceso = 'leyendo' AND o.ultima_ejecucion_id = $24` : ''}
         RETURNING o.id, o.carpeta_id`,
        [rs.map((r) => r.objetoId), VERSION_CLASIFICADOR, rs.map((r) => r.estado), rs.map((r) => r.formatoReal), rs.map((r) => r.mime), rs.map((r) => r.lecturaMetodo),
          rs.map((r) => r.lecturaCalidad), rs.map((r) => r.paginas), rs.map((r) => r.paginasLeidas), rs.map((r) => r.caracteres), rs.map((r) => r.confianzaOcr),
          rs.map((r) => r.sha256), rs.map((r) => r.duracionMs), rs.map((r) => r.errorCodigo), rs.map((r) => (r.datos ? JSON.stringify(r.datos) : null)),
          rs.map((r) => r.piiCifrada), rs.map((r) => r.identificacionesHmac.join(',') || null), rs.map((r) => r.titular), rs.map((r) => r.multiple),
          rs.map((r) => r.clasificacion?.tipo ?? null), rs.map((r) => r.clasificacion?.metodo ?? null), rs.map((r) => r.clasificacion?.confianza ?? null),
          rs.map((r) => r.clasificacion?.evidencia.join(',') ?? null), ...(soloLeyendo ? [ejecucionId] : [])]));
  }

  private async sumarEvaluadosPorCarpeta(m: EntityManager, rs: ResultadoEvaluacionDocumento[]): Promise<void> {
    const porCarpeta = new Map<string, { ev: number; er: number }>();
    for (const r of rs) {
      const x = porCarpeta.get(r.carpetaId) ?? { ev: 0, er: 0 };
      x.ev += 1; if (r.estado === 'error') x.er += 1;
      porCarpeta.set(r.carpetaId, x);
    }
    await m.query(
      `UPDATE contingencia_s3.carpetas c SET documentos_evaluados = c.documentos_evaluados + t.ev, documentos_error = c.documentos_error + t.er
         FROM unnest($1::uuid[], $2::int[], $3::int[]) AS t(id, ev, er) WHERE c.id = t.id`,
      [[...porCarpeta.keys()], [...porCarpeta.values()].map((x) => x.ev), [...porCarpeta.values()].map((x) => x.er)]);
  }

  async devolverACola(ids: string[]): Promise<void> {
    if (ids.length) await this.ds.query(`UPDATE contingencia_s3.objetos SET estado_proceso = 'pendiente_contenido', intentos = greatest(0, intentos - 1) WHERE id = ANY($1::uuid[])`, [ids]);
  }

  async pendientesDeContenido(ejecucionId: string): Promise<number> {
    const [r] = filas(await this.ds.query(
      `SELECT count(*)::int AS n FROM contingencia_s3.objetos WHERE ultima_ejecucion_id = $1 AND estado_proceso NOT IN ${TERMINALES_SQL}`, [ejecucionId]));
    return n(r.n);
  }

  async reencolar(ids: string[]): Promise<void> {
    if (ids.length) await this.ds.query(`UPDATE contingencia_s3.objetos SET estado_proceso = 'pendiente_contenido' WHERE id = ANY($1::uuid[])`, [ids]);
  }

  async reencolarObsoletos(id: string, dueno: string, version: string, tiposRelectura: readonly string[], segundosArriendo: number): Promise<number> {
    return this.ds.transaction(async (m) => {
      const [ej] = filas(await m.query('SELECT 1 FROM contingencia_s3.ejecuciones WHERE id = $1 AND lease_dueno = $2 FOR UPDATE', [id, dueno]));
      if (!ej) return 0;
      const r = filas(await m.query(
        `UPDATE contingencia_s3.objetos o SET estado_proceso = 'pendiente_contenido', intentos = 0, validacion_estado = 'pendiente'
          WHERE o.ultima_ejecucion_id = $1
            AND ((o.estado_proceso = 'procesado' AND (o.datos->>'version' IS NULL OR o.datos->>'version' NOT IN ('evaluacion/3', 'evaluacion/4', $2)))
              OR (o.estado_proceso = 'procesado' AND o.datos->>'version' <> $2 AND o.tipo_documental = ANY($3::text[]))
              OR (o.estado_proceso = 'no_soportado' AND o.datos->>'motivo' = 'FORMATO_OFFICE_BINARIO'))
          RETURNING o.carpeta_id, (CASE WHEN o.lectura_metodo IS NULL THEN 'ns' ELSE 'ev' END) AS tipo, o.lectura_metodo`, [id, version, tiposRelectura]));
      if (!r.length) return 0;
      await m.query(
        `UPDATE contingencia_s3.carpetas c SET documentos_evaluados = greatest(0, c.documentos_evaluados - x.n)
           FROM (SELECT carpeta_id, count(*)::int AS n FROM unnest($1::uuid[]) AS carpeta_id GROUP BY 1) x WHERE c.id = x.carpeta_id`,
        [r.map((f) => s(f.carpeta_id))]);
      const ev = r.filter((f) => f.tipo === 'ev').length;
      const ocr = r.filter((f) => f.lectura_metodo === 'ocr').length;
      const menos: MetricasLote = { evaluados: -r.length, contenido: -ev, ocr: -ocr, noSoportados: -(r.length - ev), ilegibles: 0, errores: 0, bytesLeidos: 0,
        llamadasGet: 0, erroresAws: 0, duracionMs: 0, clasificados: 0, noDeterminados: 0 };
      await this.guardarCon(m, id, dueno, { mensaje: `${r.length} documento(s) vuelven a evaluarse con el evaluador vigente` }, segundosArriendo, 0, menos);
      return r.length;
    });
  }

  // ── Identidad ──────────────────────────────────────────────────────────

  async evidenciasIdentidad(carpetaIds: string[]): Promise<EvidenciasCarpeta[]> {
    if (!carpetaIds.length) return [];
    const r = filas(await this.ds.query(
      `SELECT c.id AS carpeta_id, c.student_key, c.identidad_metodo, o.id AS objeto_id, o.sha256_contenido, o.identificaciones_hmac, o.identificacion_titular,
              o.identificacion_multiple, o.pii_cifrada
         FROM contingencia_s3.carpetas c
         LEFT JOIN contingencia_s3.objetos o ON o.carpeta_id = c.id AND cardinality(o.identificaciones_hmac) > 0 AND NOT o.no_observado
        WHERE c.id = ANY($1::uuid[])`, [carpetaIds]));
    const mapa = new Map<string, EvidenciasCarpeta>();
    for (const f of r) {
      const id = String(f.carpeta_id);
      const e = mapa.get(id) ?? { carpetaId: id, studentKey: s(f.student_key), identidadMetodo: s(f.identidad_metodo), evidencias: [] };
      if (f.objeto_id) {
        for (const h of (f.identificaciones_hmac as string[] | null) ?? []) {
          e.evidencias.push({ objetoId: s(f.objeto_id) ?? '', sha256: s(f.sha256_contenido), numeroHmac: h, titular: f.identificacion_titular === true,
            multiple: f.identificacion_multiple === true, piiCifrada: b(f.pii_cifrada) });
        }
      }
      mapa.set(id, e);
    }
    return [...mapa.values()];
  }

  async guardarIdentidades(ids: IdentidadParaGuardar[]): Promise<void> {
    if (!ids.length) return;
    await this.ds.query(
      `UPDATE contingencia_s3.carpetas c SET identidad_estado = t.estado, identidad_metodo = t.metodo, identidad_evidencia = string_to_array(t.evidencia, ',')::text[],
         identidad_objetos = coalesce(string_to_array(t.objetos, ',')::uuid[], '{}'), identidad_resuelta_en = now(),
         cedula_cifrada = t.ced, cedula_hmac = t.hmac, nombre_cifrado = t.nombre
         FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::text[], $6::bytea[], $7::text[], $8::bytea[])
              AS t(id, estado, metodo, evidencia, objetos, ced, hmac, nombre)
        WHERE c.id = t.id AND c.identidad_metodo IS DISTINCT FROM 'manual' AND c.identidad_metodo IS DISTINCT FROM 'fuente_institucional'`,
      [ids.map((x) => x.carpetaId), ids.map((x) => x.estado), ids.map((x) => x.metodo), ids.map((x) => x.evidencia.join(',')),
        ids.map((x) => (x.objetos.length ? x.objetos.join(',') : null)), ids.map((x) => x.cedulaCifrada), ids.map((x) => x.cedulaHmac), ids.map((x) => x.nombreCifrado)]);
  }

  async carpetasDeEjecucion(ejecucionId: string, despuesDe: string | null, lote: number): Promise<{ id: string; identificador: string }[]> {
    return filas(await this.ds.query(
      `SELECT id, identificador FROM contingencia_s3.carpetas WHERE ultima_ejecucion_id = $1 AND ($2::text IS NULL OR identificador > $2)
        ORDER BY identificador LIMIT $3`, [ejecucionId, despuesDe, lote])).map((r) => ({ id: String(r.id), identificador: String(r.identificador) }));
  }

  async registrarVinculos(id: string, dueno: string, vinculos: { carpetaId: string; vinculo: VinculoCarpeta }[], cambios: CambiosEjecucion, segundosArriendo: number): Promise<boolean> {
    return this.ds.transaction(async (m) => {
      const [ej] = filas(await m.query('SELECT 1 FROM contingencia_s3.ejecuciones WHERE id = $1 AND lease_dueno = $2 FOR UPDATE', [id, dueno]));
      if (!ej) return false;
      if (vinculos.length) {
        const v = vinculos.map((x) => x.vinculo);
        await m.query(
          `UPDATE contingencia_s3.carpetas c SET vinculo_estado = t.estado, vinculo_metodo = t.metodo, vinculo_confianza = t.confianza,
             source_record_id = t.srid, source_system = CASE WHEN t.srid IS NULL THEN NULL ELSE 'SGP' END, student_key = t.sk, hmac_key_version = t.hkv,
             vinculo_evidencia = string_to_array(t.evidencia, ',')::text[], vinculo_resuelto_en = now()
             FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
                  AS t(id, estado, metodo, confianza, srid, sk, hkv, evidencia)
            WHERE c.id = t.id AND c.vinculo_metodo IS DISTINCT FROM 'manual'`,
          [vinculos.map((x) => x.carpetaId), v.map((x) => x.estado), v.map((x) => x.metodo), v.map((x) => x.confianza), v.map((x) => x.sourceRecordId),
            v.map((x) => x.studentKey), v.map((x) => x.hmacKeyVersion), v.map((x) => x.evidencia.join(','))]);
      }
      return this.guardarCon(m, id, dueno, cambios, segundosArriendo);
    });
  }

  async consolidarIdentidadesPorEstudiante(ejecucionId: string): Promise<{ contradicciones: number; heredadas: number }> {
    // 1) Mismo estudiante (student_key, vínculo exacto) con cédulas EXACTAS distintas → todas ambiguas (nunca se elige una).
    const contra = filas(await this.ds.query(
      `WITH conflicto AS (SELECT student_key FROM contingencia_s3.carpetas WHERE vinculo_estado = 'exact' AND identidad_estado = 'exact'
                           GROUP BY student_key HAVING count(DISTINCT cedula_hmac) > 1)
       UPDATE contingencia_s3.carpetas c SET identidad_estado = 'ambiguous', identidad_evidencia = ARRAY['CONTRADICCION_ENTRE_PRACTICAS_DEL_ESTUDIANTE'],
              cedula_cifrada = NULL, cedula_hmac = NULL, nombre_cifrado = NULL, identidad_resuelta_en = now()
         FROM conflicto x WHERE c.student_key = x.student_key AND c.identidad_estado = 'exact' AND c.identidad_metodo IS DISTINCT FROM 'manual'
       RETURNING 1`));
    // 2) Herencia: la misma persona (student_key exacto) ya tiene cédula EXACTA en otra práctica → esta carpeta la hereda.
    const her = filas(await this.ds.query(
      `WITH fuente AS (SELECT DISTINCT ON (student_key) student_key, cedula_cifrada, cedula_hmac, nombre_cifrado, id
                         FROM contingencia_s3.carpetas WHERE vinculo_estado = 'exact' AND identidad_estado = 'exact' AND identidad_metodo = 'contenido_documentos'
                        ORDER BY student_key, id)
       UPDATE contingencia_s3.carpetas c SET identidad_estado = 'exact', identidad_metodo = 'otra_practica_del_estudiante',
              identidad_evidencia = ARRAY['MISMA_CLAVE_DE_ESTUDIANTE', 'CEDULA_EXACTA_EN_OTRA_PRACTICA'], identidad_objetos = '{}',
              cedula_cifrada = f.cedula_cifrada, cedula_hmac = f.cedula_hmac, nombre_cifrado = f.nombre_cifrado, identidad_resuelta_en = now()
         FROM fuente f
        WHERE c.student_key = f.student_key AND c.id <> f.id AND c.vinculo_estado = 'exact' AND c.ultima_ejecucion_id = $1
          AND c.identidad_metodo IS DISTINCT FROM 'manual'
          AND (
            -- sin identidad propia o probable compatible: hereda
            (c.identidad_estado IN ('unmatched', 'probable') AND (c.cedula_hmac IS NULL OR c.cedula_hmac = f.cedula_hmac))
            -- ambigua por documentos con varias personas (no por titulares distintos): hereda SOLO si esa cédula aparece en sus documentos
            OR (c.identidad_estado = 'ambiguous' AND NOT ('TITULARES_DISTINTOS' = ANY(c.identidad_evidencia))
                AND NOT ('CONTRADICCION_ENTRE_PRACTICAS_DEL_ESTUDIANTE' = ANY(c.identidad_evidencia))
                AND EXISTS (SELECT 1 FROM contingencia_s3.objetos o WHERE o.carpeta_id = c.id AND f.cedula_hmac = ANY(o.identificaciones_hmac)))
          )
       RETURNING 1`, [ejecucionId]));
    return { contradicciones: contra.length, heredadas: her.length };
  }

  async resumenCarpetas(ejecucionId: string): Promise<ResumenCarpetas> {
    const [r] = filas(await this.ds.query(
      `SELECT count(*)::int AS carpetas, count(*) FILTER (WHERE documentos_evaluados >= objetos AND objetos > 0)::int AS evaluadas,
              count(DISTINCT student_key) FILTER (WHERE vinculo_estado = 'exact')::int AS estudiantes,
              count(*) FILTER (WHERE source_record_id IS NOT NULL)::int AS practicas,
              count(*) FILTER (WHERE vinculo_estado = 'practica_no_disponible')::int AS no_disp,
              count(*) FILTER (WHERE vinculo_estado = 'exact')::int AS v_exact, count(*) FILTER (WHERE vinculo_estado = 'probable')::int AS v_prob,
              count(*) FILTER (WHERE vinculo_estado = 'ambiguous')::int AS v_amb, count(*) FILTER (WHERE vinculo_estado = 'unmatched')::int AS v_sin,
              count(*) FILTER (WHERE identidad_estado = 'exact')::int AS c_exact, count(*) FILTER (WHERE identidad_estado = 'probable')::int AS c_prob,
              count(*) FILTER (WHERE identidad_estado = 'ambiguous')::int AS c_amb, count(*) FILTER (WHERE identidad_estado = 'unmatched')::int AS c_sin
         FROM contingencia_s3.carpetas WHERE ultima_ejecucion_id = $1`, [ejecucionId]));
    return {
      carpetas: n(r.carpetas), evaluadas: n(r.evaluadas), estudiantes: n(r.estudiantes), practicasRelacionadas: n(r.practicas), practicasNoDisponibles: n(r.no_disp),
      vinculos: { exact: n(r.v_exact), probable: n(r.v_prob), ambiguous: n(r.v_amb), unmatched: n(r.v_sin) },
      cedulas: { exact: n(r.c_exact), probable: n(r.c_prob), ambiguous: n(r.c_amb), unmatched: n(r.c_sin) },
    };
  }

  async propagarPractica(ejecucionId: string, despuesDe: string | null, lote: number): Promise<string | null> {
    const [r] = filas(await this.ds.query(
      `WITH lote AS (SELECT id, vinculo_estado, source_record_id FROM contingencia_s3.carpetas
                      WHERE ultima_ejecucion_id = $1 AND ($2::uuid IS NULL OR id > $2) ORDER BY id LIMIT $3),
            act AS (UPDATE contingencia_s3.objetos o SET practica_vinculo_estado = l.vinculo_estado,
                           practica_source_record_id = CASE WHEN l.vinculo_estado = 'exact' THEN l.source_record_id END
                      FROM lote l WHERE o.carpeta_id = l.id AND o.ultima_ejecucion_id = $1 RETURNING 1)
       SELECT (SELECT id FROM lote ORDER BY id DESC LIMIT 1) AS ultimo, (SELECT count(*) FROM act) AS objetos`, [ejecucionId, despuesDe, lote]));
    return r ? s(r.ultimo) : null;
  }

  async reconciliar(ejecucionId: string, bucket: string): Promise<{ objetosNoObservados: number; carpetasNoObservadas: number }> {
    const o = filas(await this.ds.query(`UPDATE contingencia_s3.objetos SET no_observado = true WHERE bucket = $2 AND NOT no_observado AND ultima_ejecucion_id IS DISTINCT FROM $1 RETURNING 1`, [ejecucionId, bucket]));
    const c = filas(await this.ds.query(`UPDATE contingencia_s3.carpetas SET no_observada = true WHERE bucket = $2 AND NOT no_observada AND ultima_ejecucion_id IS DISTINCT FROM $1 RETURNING 1`, [ejecucionId, bucket]));
    return { objetosNoObservados: o.length, carpetasNoObservadas: c.length };
  }

  async practicasSgpPorMd5(): Promise<Map<string, PracticaSgpVinculable[]>> {
    const mapa = new Map<string, PracticaSgpVinculable[]>();
    let r: Fila[];
    try {
      r = filas(await this.ds.query(
        `SELECT s.source_record_id, s.student_key, s.hmac_key_version FROM historico.serving_practicas s
           JOIN historico.serving_publicacion p ON p.sistema = s.sistema AND p.version = s.version WHERE s.sistema = 'SGP'`));
    } catch (e) {
      if ((e as { code?: string }).code === '42P01') return mapa; // sin histórico: todo queda «práctica no disponible», nunca se adivina
      throw e;
    }
    for (const f of r) {
      const srid = String(f.source_record_id);
      const k = carpetaDeSourceRecordId(srid);
      mapa.set(k, [...(mapa.get(k) ?? []), { sourceRecordId: srid, studentKey: s(f.student_key), hmacKeyVersion: s(f.hmac_key_version) }]);
    }
    return mapa;
  }

  // ── Validación institucional (§7.39) ───────────────────────────────────

  async datosParaValidar(carpetaIds: string[]): Promise<CarpetaParaValidar[]> {
    if (!carpetaIds.length) return [];
    const carpetas = filas(await this.ds.query(
      `SELECT c.id, c.identidad_estado, c.cedula_hmac, c.identidad_objetos, c.source_record_id, c.vinculo_estado FROM contingencia_s3.carpetas c
        WHERE c.id = ANY($1::uuid[])`, [carpetaIds]));
    const srids = carpetas.filter((c) => c.vinculo_estado === 'exact' && c.source_record_id).map((c) => String(c.source_record_id));
    const practicas = new Map<string, { fechaCreacion: string | null; fechaInicio: string | null; fechaFin: string | null }>();
    if (srids.length) {
      try {
        for (const p of filas(await this.ds.query(
          `SELECT s.source_record_id, s.fecha_creacion::text AS fc, s.fecha_inicio::text AS fi, s.fecha_fin::text AS ff
             FROM historico.serving_practicas s JOIN historico.serving_publicacion pub ON pub.sistema = s.sistema AND pub.version = s.version
            WHERE s.sistema = 'SGP' AND s.source_record_id = ANY($1::text[])`, [srids]))) {
          practicas.set(String(p.source_record_id), { fechaCreacion: s(p.fc), fechaInicio: s(p.fi), fechaFin: s(p.ff) });
        }
      } catch (e) {
        if ((e as { code?: string }).code !== '42P01') throw e;
      }
    }
    const docs = await this.documentosParaValidar(carpetaIds);
    return carpetas.map((c) => ({
      carpetaId: String(c.id),
      identidad: { estado: c.identidad_estado as CarpetaParaValidar['identidad']['estado'], cedulaHmac: s(c.cedula_hmac), objetos: (c.identidad_objetos as string[] | null) ?? [] },
      practica: c.vinculo_estado === 'exact' && c.source_record_id ? practicas.get(s(c.source_record_id) ?? "") ?? null : null,
      documentos: docs.filter((d) => String(d.carpeta_id) === String(c.id)).map((d) => ({
        id: String(d.id), tipo: String(d.tipo_documental), estadoProceso: String(d.estado_proceso), clasificacionMetodo: String(d.clasificacion_metodo),
        clasificacionConfianza: String(d.clasificacion_confianza), datos: (d.datos as Record<string, unknown> | null) ?? null,
        identificacionesHmac: (d.identificaciones_hmac as string[] | null) ?? [], formatoReal: s(d.formato_real), validacionEstado: String(d.validacion_estado),
        rescate: Array.isArray(d.r_campos) && d.r_campos.length
          ? { datos: (d.r_datos as Record<string, string | number> | null) ?? {}, identificacionesHmac: (d.r_hmacs as string[] | null) ?? [], camposRecuperados: d.r_campos as string[] }
          : null,
      })),
    }));
  }

  /**
   * Documentos terminales de las carpetas, con el rescate con IA aplicable (§7.41): terminal con datos y del MISMO
   * contenido (sha256). Si la migración 34 aún no corrió (tabla ausente), se valida como antes, sin rescate.
   */
  private async documentosParaValidar(carpetaIds: string[]): Promise<Fila[]> {
    const columnas = `o.id, o.carpeta_id, o.tipo_documental, o.estado_proceso, o.clasificacion_metodo, o.clasificacion_confianza, o.datos, o.identificaciones_hmac,
      o.formato_real, o.validacion_estado`;
    const filtro = `o.carpeta_id = ANY($1::uuid[]) AND NOT o.no_observado AND o.estado_proceso IN ${TERMINALES_SQL}`;
    if (!this.sinTablaRescate) {
      try {
        return filas(await this.ds.query(
          `SELECT ${columnas}, r.datos AS r_datos, r.identificaciones_hmac AS r_hmacs, r.campos_recuperados AS r_campos
             FROM contingencia_s3.objetos o
             LEFT JOIN contingencia_s3.rescates_ia r ON r.objeto_id = o.id AND r.estado IN ('recuperado', 'parcial')
                  AND r.sha256_contenido IS NOT DISTINCT FROM o.sha256_contenido
            WHERE ${filtro}`, [carpetaIds]));
      } catch (e) {
        if ((e as { code?: string }).code !== '42P01') throw e;
        this.sinTablaRescate = true;
      }
    }
    return filas(await this.ds.query(`SELECT ${columnas} FROM contingencia_s3.objetos o WHERE ${filtro}`, [carpetaIds]));
  }

  // ── IA de rescate (§7.41) ──────────────────────────────────────────────

  async candidatosRescate(ejecucionId: string, despuesDe: string | null, limite: number, tipos: readonly string[], formatos: readonly string[], maxIntentos: number,
    segundosAbandono: number): Promise<CandidatoRescate[]> {
    return filas(await this.ds.query(
      `SELECT o.id, o.carpeta_id FROM contingencia_s3.objetos o
         LEFT JOIN contingencia_s3.rescates_ia r ON r.objeto_id = o.id
        WHERE o.ultima_ejecucion_id = $1 AND o.validacion_estado = 'no_evaluable' AND ($2::uuid IS NULL OR o.id > $2::uuid) AND NOT o.no_observado
          AND o.tipo_documental = ANY($3::text[]) AND o.estado_proceso IN ('procesado', 'ilegible') AND o.formato_real = ANY($4::text[])
          AND (r.objeto_id IS NULL
               OR (r.estado = 'omitido' AND o.validado_en > r.actualizado_en)
               OR (r.estado = 'en_curso' AND r.intentos < $5 AND r.tomado_en < now() - make_interval(secs => $6))
               OR (r.estado = 'fallido' AND r.transitorio AND r.intentos < $5))
        ORDER BY o.id LIMIT $7`,
      [ejecucionId, despuesDe, [...tipos], [...formatos], maxIntentos, segundosAbandono, limite])).map((r) => ({ objetoId: String(r.id), carpetaId: String(r.carpeta_id) }));
  }

  async registrarOmisiones(ejecucionId: string, os: { objetoId: string; tipo: string; motivo: string }[]): Promise<void> {
    if (!os.length) return;
    await this.ds.query(
      `INSERT INTO contingencia_s3.rescates_ia AS r (objeto_id, ejecucion_id, tipo, estado, motivo, intentos, actualizado_en)
       SELECT t.id, $1, t.tipo, 'omitido', t.motivo, 0, now() FROM unnest($2::uuid[], $3::text[], $4::text[]) AS t(id, tipo, motivo)
       ON CONFLICT (objeto_id) DO UPDATE SET motivo = EXCLUDED.motivo, tipo = EXCLUDED.tipo, actualizado_en = now() WHERE r.estado = 'omitido'`,
      [ejecucionId, os.map((o) => o.objetoId), os.map((o) => o.tipo), os.map((o) => o.motivo)]);
  }

  async reclamarRescates(ejecucionId: string, ps: { objetoId: string; tipo: string; campos: string[] }[], maxIntentos: number, segundosAbandono: number): Promise<RescateReclamado[]> {
    if (!ps.length) return [];
    // Atómico por documento: INSERT nuevo o reclamo de uno reintentable; un rescate terminal o en curso vigente NO se toca.
    const ids = filas(await this.ds.query(
      `INSERT INTO contingencia_s3.rescates_ia AS r (objeto_id, ejecucion_id, tipo, estado, intentos, campos_solicitados, tomado_en, actualizado_en)
       SELECT t.id, $1, t.tipo, 'en_curso', 1, string_to_array(t.campos, ','), now(), now()
         FROM unnest($2::uuid[], $3::text[], $4::text[]) AS t(id, tipo, campos)
       ON CONFLICT (objeto_id) DO UPDATE SET estado = 'en_curso', intentos = r.intentos + 1, campos_solicitados = EXCLUDED.campos_solicitados, motivo = NULL,
           transitorio = false, error_codigo = NULL, tomado_en = now(), actualizado_en = now()
         WHERE r.estado = 'omitido'
            OR (r.estado = 'en_curso' AND r.intentos < $5 AND r.tomado_en < now() - make_interval(secs => $6))
            OR (r.estado = 'fallido' AND r.transitorio AND r.intentos < $5)
       RETURNING r.objeto_id, r.intentos`,
      [ejecucionId, ps.map((p) => p.objetoId), ps.map((p) => p.tipo), ps.map((p) => p.campos.join(',')), maxIntentos, segundosAbandono]));
    if (!ids.length) return [];
    const intentos = new Map(ids.map((r) => [String(r.objeto_id), n(r.intentos)]));
    return filas(await this.ds.query(`SELECT id, clave, sha256_contenido FROM contingencia_s3.objetos WHERE id = ANY($1::uuid[])`, [[...intentos.keys()]]))
      .map((r) => ({ objetoId: String(r.id), clave: String(r.clave), sha256: s(r.sha256_contenido), intentos: intentos.get(String(r.id)) ?? 1 }));
  }

  async registrarResultadoRescate(r: ResultadoRescateParaGuardar): Promise<void> {
    await this.ds.query(
      `UPDATE contingencia_s3.rescates_ia SET estado = $2, transitorio = $3, intentos = intentos - CASE WHEN $4 THEN 1 ELSE 0 END,
          llamadas_ia = llamadas_ia + CASE WHEN $5 THEN 1 ELSE 0 END, campos_recuperados = $6::text[], campos_descartados = $7::jsonb, datos = $8::jsonb,
          identificaciones_hmac = $9::text[], sha256_contenido = coalesce($10, sha256_contenido), proveedor = coalesce($11, proveedor), modelo = coalesce($12, modelo),
          tokens_entrada = tokens_entrada + $13, tokens_salida = tokens_salida + $14, costo_usd = costo_usd + $15, duracion_ms = $16, error_codigo = $17,
          version = $18, actualizado_en = now()
        WHERE objeto_id = $1 AND estado = 'en_curso'`,
      [r.objetoId, r.estado, r.transitorio, r.devolverIntento, r.invocado, r.camposRecuperados, JSON.stringify(r.camposDescartados), JSON.stringify(r.datos),
        r.identificacionesHmac, r.sha256, r.proveedor?.slice(0, 16) ?? null, r.modelo?.slice(0, 64) ?? null, Math.round(r.tokensEntrada), Math.round(r.tokensSalida),
        Math.max(0, r.costoUsd), Math.round(r.duracionMs), r.errorCodigo?.slice(0, 60) ?? null, VERSION_RESCATE_S3]);
  }

  async costoRescates(ejecucionId: string): Promise<number> {
    const [r] = filas(await this.ds.query(`SELECT coalesce(sum(costo_usd), 0)::float8 AS c FROM contingencia_s3.rescates_ia WHERE ejecucion_id = $1`, [ejecucionId]));
    return Number(r.c);
  }

  async resumenRescates(ejecucionId: string): Promise<ResumenRescates> {
    const porEstado: Record<EstadoRescateS3, number> = { omitido: 0, en_curso: 0, recuperado: 0, parcial: 0, sin_datos: 0, fallido: 0, bloqueado: 0 };
    let llamadasIa = 0;
    let costoUsd = 0;
    let camposRecuperados = 0;
    for (const f of filas(await this.ds.query(
      `SELECT estado, count(*)::int AS n, coalesce(sum(llamadas_ia), 0)::int AS l, coalesce(sum(costo_usd), 0)::float8 AS c,
              coalesce(sum(cardinality(campos_recuperados)), 0)::int AS cr
         FROM contingencia_s3.rescates_ia WHERE ejecucion_id = $1 GROUP BY estado`, [ejecucionId]))) {
      porEstado[f.estado as EstadoRescateS3] = n(f.n);
      llamadasIa += n(f.l);
      costoUsd += Number(f.c);
      camposRecuperados += n(f.cr);
    }
    return { porEstado, llamadasIa, costoUsd: Math.round(costoUsd * 1e6) / 1e6, camposRecuperados };
  }

  async guardarValidaciones(rs: ResultadoValidacionParaGuardar[], version: string): Promise<void> {
    if (!rs.length) return;
    await this.ds.transaction(async (m) => {
      const cuenta = (r: ResultadoValidacionParaGuardar, x: string) => r.reglas.filter((g) => g.resultado === x).length;
      await m.query(
        `UPDATE contingencia_s3.objetos o SET validacion_estado = t.estado, validacion_version = $2, validado_en = now(),
           reglas_cumplidas = t.c, reglas_incumplidas = t.nc, reglas_revision = t.rr
           FROM unnest($1::uuid[], $3::text[], $4::int[], $5::int[], $6::int[]) AS t(id, estado, c, nc, rr) WHERE o.id = t.id`,
        [rs.map((r) => r.objetoId), version, rs.map((r) => r.estado), rs.map((r) => cuenta(r, 'cumple')), rs.map((r) => cuenta(r, 'no_cumple')),
          rs.map((r) => cuenta(r, 'requiere_revision'))]);
      // Las reglas que ya no aplican al documento (p. ej. cambió su tipo) quedan no vigentes; nunca se borran.
      await m.query(`UPDATE contingencia_s3.validaciones SET vigente = false WHERE objeto_id = ANY($1::uuid[]) AND vigente`, [rs.map((r) => r.objetoId)]);
      const reglas = rs.flatMap((r) => r.reglas.map((g) => ({ ...g, objetoId: r.objetoId })));
      if (reglas.length) {
        await m.query(
          `INSERT INTO contingencia_s3.validaciones AS v (objeto_id, regla_id, regla_version, resultado, central, fecha_contextual, fuente_fecha, detalle,
              evidencia_objetos, evaluado_en, vigente)
           SELECT t.id, t.regla, $2, t.resultado, t.central, t.fecha::date, t.fuente, t.detalle::jsonb, coalesce(string_to_array(t.evidencia, ',')::uuid[], '{}'), now(), true
             FROM unnest($1::uuid[], $3::text[], $4::text[], $5::bool[], $6::text[], $7::text[], $8::text[], $9::text[])
                  AS t(id, regla, resultado, central, fecha, fuente, detalle, evidencia)
           ON CONFLICT (objeto_id, regla_id) DO UPDATE SET regla_version = EXCLUDED.regla_version, resultado = EXCLUDED.resultado, central = EXCLUDED.central,
             fecha_contextual = EXCLUDED.fecha_contextual, fuente_fecha = EXCLUDED.fuente_fecha, detalle = EXCLUDED.detalle,
             evidencia_objetos = EXCLUDED.evidencia_objetos, evaluado_en = now(), vigente = true`,
          [reglas.map((g) => g.objetoId), version, reglas.map((g) => g.reglaId), reglas.map((g) => g.resultado), reglas.map((g) => g.central),
            reglas.map((g) => g.fechaContextual), reglas.map((g) => g.fuenteFecha), reglas.map((g) => JSON.stringify(g.detalle)),
            reglas.map((g) => (g.evidenciaObjetos.length ? g.evidenciaObjetos.join(',') : null))]);
      }
    });
  }

  async resumenValidacion(ejecucionId: string): Promise<Record<EstadoValidacion, number>> {
    const out: Record<EstadoValidacion, number> = { pendiente: 0, cumple: 0, no_cumple: 0, requiere_revision: 0, no_aplica: 0, no_evaluable: 0, error: 0 };
    for (const f of filas(await this.ds.query(
      `SELECT validacion_estado AS e, count(*)::int AS n FROM contingencia_s3.objetos WHERE ultima_ejecucion_id = $1 GROUP BY 1`, [ejecucionId]))) {
      out[f.e as EstadoValidacion] = n(f.n);
    }
    return out;
  }

  async pendientesDeValidacion(ejecucionId: string): Promise<number> {
    const [r] = filas(await this.ds.query(
      `SELECT count(*)::int AS n FROM contingencia_s3.objetos WHERE ultima_ejecucion_id = $1 AND validacion_estado = 'pendiente'`, [ejecucionId]));
    return n(r.n);
  }

  async diasVigenciaEps(): Promise<number> {
    const def = Number(definicionDe('arl.dias_vigencia_eps').valorPorDefecto);
    try {
      const [r] = filas(await this.ds.query(`SELECT valor FROM parametros WHERE clave = 'arl.dias_vigencia_eps'`));
      const v = r ? Number(r.valor) : NaN;
      return Number.isInteger(v) && v > 0 ? v : def;
    } catch {
      return def;
    }
  }

  async reglasDeObjeto(objetoId: string): Promise<ReglaGuardada[] | null> {
    const [existe] = filas(await this.ds.query('SELECT 1 FROM contingencia_s3.objetos WHERE id = $1', [objetoId]));
    if (!existe) return null;
    return filas(await this.ds.query(
      `SELECT regla_id, regla_version, resultado, central, fecha_contextual::text AS fecha, fuente_fecha, detalle, evidencia_objetos, evaluado_en
         FROM contingencia_s3.validaciones WHERE objeto_id = $1 AND vigente ORDER BY central DESC, regla_id`, [objetoId])).map((g) => ({
      reglaId: String(g.regla_id), reglaVersion: String(g.regla_version), resultado: String(g.resultado), central: g.central === true,
      fechaContextual: s(g.fecha), fuenteFecha: s(g.fuente_fecha), detalle: (g.detalle as Record<string, unknown>) ?? {},
      evidenciaObjetos: (g.evidencia_objetos as string[] | null) ?? [], evaluadoEn: d(g.evaluado_en)!,
    }));
  }

  // ── Consulta (API) ─────────────────────────────────────────────────────

  async listarCarpetas(bucket: string, f: FiltroCarpetas): Promise<Paginado<ResumenCarpeta>> {
    const r = filas(await this.ds.query(
      `SELECT c.*, count(*) OVER () AS total,
              (SELECT coalesce(json_agg(json_build_object('tipo', x.tipo_documental, 'cantidad', x.n) ORDER BY x.n DESC, x.tipo_documental), '[]')
                 FROM (SELECT tipo_documental, count(*)::int AS n FROM contingencia_s3.objetos WHERE carpeta_id = c.id GROUP BY 1) x) AS tipos
         FROM contingencia_s3.carpetas c
        WHERE c.bucket = $1 AND ($2::text IS NULL OR c.vinculo_estado = $2) AND ($3::text IS NULL OR c.identidad_estado = $3)
          AND ($4::text IS NULL OR c.identificador LIKE $4 || '%') AND ($5::text IS NULL OR c.cedula_hmac = $5) AND (NOT $6 OR c.documentos_error > 0)
        ORDER BY c.identificador LIMIT $7 OFFSET $8`,
      [bucket, f.vinculo ?? null, f.identidad ?? null, f.identificador ?? null, f.cedulaHmac ?? null, f.conErrores === true, f.tamano, (f.pagina - 1) * f.tamano]));
    return { filas: r.map(aResumen), total: r.length ? n(r[0].total) : 0, pagina: f.pagina, tamano: f.tamano };
  }

  async detalleCarpeta(id: string): Promise<DetalleCarpeta | null> {
    const [c] = filas(await this.ds.query(
      `SELECT c.*, (SELECT coalesce(json_agg(json_build_object('tipo', x.tipo_documental, 'cantidad', x.n) ORDER BY x.n DESC, x.tipo_documental), '[]')
                 FROM (SELECT tipo_documental, count(*)::int AS n FROM contingencia_s3.objetos WHERE carpeta_id = c.id GROUP BY 1) x) AS tipos
         FROM contingencia_s3.carpetas c WHERE c.id = $1`, [id]));
    if (!c) return null;
    let practica: DetalleCarpeta['practica'] = null;
    let practicasDelEstudiante: number | null = null;
    if (c.source_record_id && c.vinculo_estado === 'exact') {
      try {
        const [p] = filas(await this.ds.query(
          `SELECT s.periodo_etiqueta, s.programa_etiqueta, s.nivel, s.modalidad_practica_etiqueta, s.estado, s.fecha_inicio::text AS fi, s.fecha_fin::text AS ff,
                  (SELECT count(*) FROM historico.serving_practicas s2 WHERE s2.version = s.version AND s2.sistema = s.sistema AND s2.student_key = s.student_key) AS del_estudiante
             FROM historico.serving_practicas s JOIN historico.serving_publicacion pub ON pub.sistema = s.sistema AND pub.version = s.version
            WHERE s.sistema = 'SGP' AND s.source_record_id = $1 LIMIT 1`, [c.source_record_id]));
        if (p) {
          practica = { periodo: s(p.periodo_etiqueta), programa: s(p.programa_etiqueta), nivel: s(p.nivel), modalidad: s(p.modalidad_practica_etiqueta), estado: s(p.estado),
            fechaInicio: s(p.fi), fechaFin: s(p.ff) };
          practicasDelEstudiante = n(p.del_estudiante);
        }
      } catch (e) {
        if ((e as { code?: string }).code !== '42P01') throw e;
      }
    }
    return {
      ...aResumen(c), vinculoMetodo: s(c.vinculo_metodo), vinculoEvidencia: (c.vinculo_evidencia as string[] | null) ?? [], identidadMetodo: s(c.identidad_metodo),
      identidadEvidencia: (c.identidad_evidencia as string[] | null) ?? [], identidadObjetos: (c.identidad_objetos as string[] | null) ?? [],
      identidadResueltaEn: d(c.identidad_resuelta_en), nombreCifrado: b(c.nombre_cifrado), primeraVezEn: d(c.primera_vez_en)!, ultimaVezEn: d(c.ultima_vez_en)!,
      practica, practicasDelEstudiante,
    };
  }

  async objetosDeCarpeta(id: string, pagina: number, tamano: number): Promise<Paginado<ObjetoCarpeta> | null> {
    const [existe] = filas(await this.ds.query('SELECT 1 FROM contingencia_s3.carpetas WHERE id = $1', [id]));
    if (!existe) return null;
    const r = filas(await this.ds.query(
      `SELECT id, nombre, extension, tamano, ultima_modificacion, tipo_documental, clasificacion_metodo, clasificacion_confianza, estado_proceso, lectura_metodo,
              lectura_calidad, paginas, datos, cardinality(identificaciones_hmac) AS identificaciones, error_codigo, practica_vinculo_estado, no_observado,
              validacion_estado, reglas_cumplidas, reglas_incumplidas, reglas_revision,
              count(*) OVER () AS total
         FROM contingencia_s3.objetos WHERE carpeta_id = $1 ORDER BY prioridad, nombre, id LIMIT $2 OFFSET $3`, [id, tamano, (pagina - 1) * tamano]));
    return {
      filas: r.map((o) => ({
        id: String(o.id), nombre: String(o.nombre), extension: s(o.extension), tamano: n(o.tamano), ultimaModificacion: d(o.ultima_modificacion),
        tipoDocumental: String(o.tipo_documental), clasificacionMetodo: String(o.clasificacion_metodo), clasificacionConfianza: String(o.clasificacion_confianza),
        estadoProceso: o.estado_proceso as ObjetoCarpeta['estadoProceso'], lecturaMetodo: s(o.lectura_metodo), lecturaCalidad: s(o.lectura_calidad),
        paginas: nn(o.paginas), datos: (o.datos as Record<string, unknown> | null) ?? null, identificaciones: n(o.identificaciones), errorCodigo: s(o.error_codigo),
        practicaVinculoEstado: o.practica_vinculo_estado as EstadoVinculo, noObservado: o.no_observado === true,
        validacionEstado: o.validacion_estado as EstadoValidacion, reglasCumplidas: n(o.reglas_cumplidas), reglasIncumplidas: n(o.reglas_incumplidas),
        reglasRevision: n(o.reglas_revision),
      })),
      total: r.length ? n(r[0].total) : 0, pagina, tamano,
    };
  }
}

function aResumen(c: Fila): ResumenCarpeta {
  return {
    id: String(c.id), identificador: String(c.identificador), objetos: n(c.objetos), documentosEvaluados: n(c.documentos_evaluados), documentosError: n(c.documentos_error),
    bytes: n(c.bytes), vinculoEstado: c.vinculo_estado as EstadoVinculo, sourceRecordId: s(c.source_record_id), studentKey: s(c.student_key),
    identidadEstado: c.identidad_estado as EstadoIdentidad, cedulaCifrada: b(c.cedula_cifrada), tipos: (c.tipos as { tipo: string; cantidad: number }[] | null) ?? [],
    noObservada: c.no_observada === true,
  };
}
