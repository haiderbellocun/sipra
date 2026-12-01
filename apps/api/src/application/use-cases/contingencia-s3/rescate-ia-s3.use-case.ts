import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { ErrorContingenciaS3 } from '../../../domain/contingencia-s3/clave-contingencia';
import {
  FORMATOS_RESCATE_S3, TIPOS_RESCATE_S3, codigoError400Ia, decidirRescateS3, valoresRescatadosS3,
} from '../../../domain/contingencia-s3/rescate-ia-s3';
import type { TipoDocumento } from '../../../domain/entities/documento.entity';
import type {
  EvaluacionS3RepositorioPort, RescateIaS3RepositorioPort, RescateReclamado, ResultadoRescateParaGuardar,
} from '../../../domain/ports/out/evaluacion-s3.port';
import type { LectorContingenciaS3Port } from '../../../domain/ports/out/lector-contingencia-s3.port';
import type { LecturaRescateIaPort } from '../../../domain/ports/out/servicios-externos.port';
import { InterruptoresRescateIa, RescateIaNoAutorizadoError } from '../../../domain/services/politica-rescate-ia';
import { enParalelo } from './evaluacion-s3.use-case';

/**
 * Etapa de RESCATE con IA de la evaluación documental S3 (§7.41) — opción B: una etapa APARTE que recorre los documentos
 * ya evaluados cuya validación quedó `no_evaluable` por falta de un dato, y solo para ellos pide a la IA de rescate
 * existente (`LecturaRescateIaPort`, segunda compuerta incluida) los campos que faltan.
 *
 * No toca el pipeline principal ni la ejecución: no crea ejecuciones, no lista S3 (`llamadas_list` no cambia), no
 * escribe en `ejecuciones` ni en `objetos`; solo lee el objeto con GetObject y escribe en `contingencia_s3.rescates_ia`
 * y en la validación de las carpetas tocadas. Reanudable e idempotente: todo su estado está en PostgreSQL; un documento
 * se reclama de forma atómica y un rescate terminal no se repite; un reinicio retoma desde la base.
 *
 * Costo y ritmo: concurrencia acotada, tope de documentos por corrida y presupuesto acumulado en USD por ejecución.
 * Un fallo del proveedor nunca tumba la etapa: el documento queda `fallido` (reintentable si es transitorio, hasta
 * `maxIntentos` llamadas) y la validación del documento no cambia (sigue en revisión o no evaluable). Sin saldo, ritmo
 * agotado, S3 caído o compuerta cerrada, la corrida se detiene limpia y la siguiente continúa.
 */

export interface ConfiguracionRescateIaS3 {
  interruptores: InterruptoresRescateIa;
  ambiente: string;
  /** Llamadas simultáneas al proveedor (1–4). */
  concurrencia: number;
  /** Tope de documentos reclamados por corrida. */
  maxDocumentos: number;
  /** Presupuesto ACUMULADO de la ejecución en USD: al alcanzarlo no se reclama nada más. */
  presupuestoUsd: number;
  /** Llamadas máximas al proveedor por documento (contando reintentos y reclamos de un proceso caído). */
  maxIntentos: number;
  /** Un reclamo «en curso» más viejo que esto se considera abandonado (proceso caído). */
  segundosAbandono: number;
  /** Candidatos examinados por lote. */
  lote: number;
}

export type MotivoDetencionRescate = 'presupuesto' | 'max_documentos' | 'sin_saldo' | 'ritmo' | 's3_no_disponible' | 'no_autorizado' | null;

export interface ResumenCorridaRescate {
  examinados: number;
  omitidos: Record<string, number>;
  reclamados: number;
  llamadas: number;
  recuperados: number;
  parciales: number;
  sinDatos: number;
  fallidos: number;
  bloqueados: number;
  costoUsd: number;
  carpetasRevalidadas: number;
  detenidoPor: MotivoDetencionRescate;
}

/** Quien revalida carpetas (la validación institucional de la evaluación S3, con la superposición del rescate). */
export interface ValidadorCarpetasS3 { validarCarpetas(carpetaIds: string[]): Promise<number> }

const SIN_SALDO = /insufficient_quota|credit_balance|spend_limit|usage_limit|billing_hard_limit/i;
const redondear = (v: number): number => Math.round(v * 1e6) / 1e6;

async function leerTodo(r: Readable): Promise<Buffer> {
  const t: Buffer[] = [];
  for await (const x of r) t.push(x as Buffer);
  return Buffer.concat(t);
}

export class RescateIaS3UseCase {
  constructor(
    private readonly lector: LectorContingenciaS3Port,
    private readonly repo: EvaluacionS3RepositorioPort & RescateIaS3RepositorioPort,
    private readonly rescate: LecturaRescateIaPort,
    private readonly validador: ValidadorCarpetasS3,
    private readonly hmac: (numero: string) => string,
    private readonly config: ConfiguracionRescateIaS3,
  ) {}

  /** Una corrida: recorre los candidatos de la ejecución hasta agotarlos o hasta un tope. Nunca crea ejecuciones. */
  async ejecutar(ejecucionId: string, alAvanzar?: (r: ResumenCorridaRescate) => void): Promise<ResumenCorridaRescate> {
    const r: ResumenCorridaRescate = {
      examinados: 0, omitidos: {}, reclamados: 0, llamadas: 0, recuperados: 0, parciales: 0, sinDatos: 0, fallidos: 0, bloqueados: 0, costoUsd: 0,
      carpetasRevalidadas: 0, detenidoPor: null,
    };
    if (!(await this.repo.obtener(ejecucionId))) throw new Error('EjecucionNoEncontrada');
    const costoPrevio = await this.repo.costoRescates(ejecucionId);
    const diasVigenciaEps = await this.repo.diasVigenciaEps();
    let cursor: string | null = null;
    for (;;) {
      if (r.reclamados >= this.config.maxDocumentos) { r.detenidoPor = 'max_documentos'; break; }
      if (costoPrevio + r.costoUsd >= this.config.presupuestoUsd) { r.detenidoPor = 'presupuesto'; break; }
      const candidatos = await this.repo.candidatosRescate(ejecucionId, cursor, this.config.lote, TIPOS_RESCATE_S3, FORMATOS_RESCATE_S3,
        this.config.maxIntentos, this.config.segundosAbandono);
      if (!candidatos.length) break;
      cursor = candidatos[candidatos.length - 1].objetoId;
      r.examinados += candidatos.length;

      // Decisión de dominio con la MISMA evidencia que usa la validación (identidad, fechas de la práctica, datos leídos).
      const carpetas = await this.repo.datosParaValidar([...new Set(candidatos.map((c) => c.carpetaId))]);
      const contexto = new Map(carpetas.flatMap((c) => c.documentos.map((d) => [d.id, { c, d }] as const)));
      const omisiones: { objetoId: string; tipo: string; motivo: string }[] = [];
      const pedidos = new Map<string, { tipo: TipoDocumento; campos: string[]; mime: string; carpetaId: string; tipoS3: string }>();
      for (const cand of candidatos) {
        const x = contexto.get(cand.objetoId);
        if (!x) continue; // dejó de ser terminal u observado entre la consulta y ahora
        const d = decidirRescateS3(x.d, { practica: x.c.practica, identidad: x.c.identidad, diasVigenciaEps }, this.config.interruptores, this.config.ambiente);
        if (d.invocar) pedidos.set(cand.objetoId, { tipo: d.tipoSipra, campos: d.campos, mime: d.mime, carpetaId: x.c.carpetaId, tipoS3: x.d.tipo });
        else if ('motivo' in d) { omisiones.push({ objetoId: cand.objetoId, tipo: x.d.tipo, motivo: d.motivo }); r.omitidos[d.motivo] = (r.omitidos[d.motivo] ?? 0) + 1; }
      }
      await this.repo.registrarOmisiones(ejecucionId, omisiones);

      const cupo = this.config.maxDocumentos - r.reclamados;
      const reclamados = await this.repo.reclamarRescates(ejecucionId,
        [...pedidos].slice(0, cupo).map(([objetoId, p]) => ({ objetoId, tipo: p.tipoS3, campos: p.campos })), this.config.maxIntentos, this.config.segundosAbandono);
      r.reclamados += reclamados.length;

      const tocadas = new Set<string>();
      await enParalelo(reclamados, this.config.concurrencia, async (rec) => {
        const p = pedidos.get(rec.objetoId)!;
        const res = r.detenidoPor || costoPrevio + r.costoUsd >= this.config.presupuestoUsd
          ? this.liberado(rec, 'RESCATE_DETENIDO')
          : await this.rescatarUno(rec, p, r);
        await this.repo.registrarResultadoRescate(res);
        r.costoUsd = redondear(r.costoUsd + res.costoUsd);
        if (res.invocado) r.llamadas += 1;
        if (res.estado === 'recuperado') r.recuperados += 1;
        else if (res.estado === 'parcial') r.parciales += 1;
        else if (res.estado === 'sin_datos') r.sinDatos += 1;
        else if (res.estado === 'bloqueado') r.bloqueados += 1;
        else if (res.errorCodigo !== 'RESCATE_DETENIDO') r.fallidos += 1;
        if (res.estado === 'recuperado' || res.estado === 'parcial') tocadas.add(p.carpetaId);
      });
      // Solo las carpetas con datos recuperados cambian su validación (máximo «requiere_revision»).
      if (tocadas.size) {
        await this.validador.validarCarpetas([...tocadas]);
        r.carpetasRevalidadas += tocadas.size;
      }
      alAvanzar?.(r);
      if (r.detenidoPor) break;
    }
    return r;
  }

  /** Devuelve el reclamo sin consumir intento (la llamada no ocurrió). */
  private liberado(rec: RescateReclamado, codigo: string, terminal = false): ResultadoRescateParaGuardar {
    return {
      objetoId: rec.objetoId, estado: 'fallido', transitorio: !terminal, invocado: false, devolverIntento: true, camposRecuperados: [], camposDescartados: [],
      datos: {}, identificacionesHmac: [], sha256: null, proveedor: null, modelo: null, tokensEntrada: 0, tokensSalida: 0, costoUsd: 0, duracionMs: 0, errorCodigo: codigo,
    };
  }

  private async rescatarUno(rec: RescateReclamado, p: { tipo: TipoDocumento; campos: string[]; mime: string }, r: ResumenCorridaRescate): Promise<ResultadoRescateParaGuardar> {
    let contenido: Buffer;
    try {
      contenido = await leerTodo((await this.lector.abrir(rec.clave)).cuerpo);
    } catch (e) {
      if (e instanceof ErrorContingenciaS3 && e.codigo === 'no_existe') return this.liberado(rec, 'S3_NO_EXISTE', true);
      r.detenidoPor ??= 's3_no_disponible';
      return this.liberado(rec, e instanceof ErrorContingenciaS3 ? `S3_${e.codigo}`.toUpperCase().slice(0, 60) : 'LECTURA_S3');
    }
    const sha256 = createHash('sha256').update(contenido).digest('hex');
    // El rescate se ata al contenido evaluado: si el objeto cambió, no se envía (lo relee primero el pipeline principal).
    if (rec.sha256 && rec.sha256 !== sha256) return this.liberado(rec, 'CONTENIDO_CAMBIO', true);

    const t0 = Date.now();
    try {
      const resp = await this.rescate.rescatar({ contenido, mime: p.mime, tipo: p.tipo, camposSolicitados: p.campos });
      const comun = { objetoId: rec.objetoId, transitorio: false, devolverIntento: !resp.invocado, invocado: resp.invocado, sha256,
        proveedor: resp.proveedor ?? null, modelo: resp.modelo ?? null, tokensEntrada: resp.tokensEntrada ?? 0, tokensSalida: resp.tokensSalida ?? 0,
        costoUsd: resp.costoUsd ?? 0, duracionMs: resp.duracionMs ?? Date.now() - t0 };
      if (!resp.invocado) {
        return { ...comun, estado: 'bloqueado', camposRecuperados: [], camposDescartados: [], datos: {}, identificacionesHmac: [], errorCodigo: 'SIN_CAMPOS' };
      }
      const v = valoresRescatadosS3(p.tipo, resp.camposSolicitados, resp.campos, this.hmac);
      const n = v.rescate.camposRecuperados.length;
      return {
        ...comun, estado: n === 0 ? 'sin_datos' : n === resp.camposSolicitados.length ? 'recuperado' : 'parcial', camposRecuperados: v.rescate.camposRecuperados,
        camposDescartados: v.descartados, datos: v.rescate.datos, identificacionesHmac: v.rescate.identificacionesHmac, errorCodigo: null,
      };
    } catch (e) {
      const base = { objetoId: rec.objetoId, camposRecuperados: [], camposDescartados: [], datos: {}, identificacionesHmac: [], sha256 };
      if (e instanceof RescateIaNoAutorizadoError) {
        // La segunda compuerta rechazó: no hubo llamada. Con la configuración cerrada, todo lo demás también se rechazaría.
        r.detenidoPor ??= 'no_autorizado';
        return { ...base, estado: 'bloqueado', transitorio: false, invocado: false, devolverIntento: true, proveedor: null, modelo: null, tokensEntrada: 0,
          tokensSalida: 0, costoUsd: 0, duracionMs: 0, errorCodigo: `NO_AUTORIZADO_${e.motivo}`.toUpperCase().slice(0, 60) };
      }
      const f = e as Error & { transitorio?: boolean; estadoHttp?: number | null; codigo?: string | null; parametro?: string | null;
        uso?: { modelo?: string; tokensEntrada?: number; tokensSalida?: number; costoUsd?: number } | null };
      const sinSaldo = SIN_SALDO.test(`${f.codigo ?? ''} ${f.message ?? ''}`);
      const ritmo = !sinSaldo && f.estadoHttp === 429;
      const timeout = /timeout|timed out|abort/i.test(`${f.name} ${f.message}`);
      if (sinSaldo) r.detenidoPor ??= 'sin_saldo';
      else if (ritmo) r.detenidoPor ??= 'ritmo';
      // Un 400 se etiqueta con un código cerrado (parámetro, archivo, esquema, razonamiento): el mensaje del proveedor
      // solo se examina aquí, en memoria, y nunca se guarda ni se registra.
      const codigo = sinSaldo ? 'IA_SIN_SALDO' : ritmo ? 'IA_RITMO' : timeout ? 'IA_TIEMPO_AGOTADO'
        : f.estadoHttp === 400 ? codigoError400Ia({ estadoHttp: 400, codigo: f.codigo, parametro: f.parametro, mensaje: f.message })
        : `IA_ERROR${f.estadoHttp ? `_${f.estadoHttp}` : ''}`;
      return {
        ...base, estado: 'fallido', transitorio: sinSaldo || ritmo || timeout || f.transitorio === true,
        // Sin saldo la llamada se rechazó antes de leer: no consume intento (se reintenta al recargar).
        invocado: !sinSaldo, devolverIntento: sinSaldo, proveedor: 'openai', modelo: f.uso?.modelo ?? null, tokensEntrada: f.uso?.tokensEntrada ?? 0,
        tokensSalida: f.uso?.tokensSalida ?? 0, costoUsd: f.uso?.costoUsd ?? 0, duracionMs: Date.now() - t0, errorCodigo: codigo,
      };
    }
  }
}
