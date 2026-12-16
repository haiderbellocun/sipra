import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ErrorContingenciaS3, hashClaveObjeto } from '../../../domain/contingencia-s3/clave-contingencia';
import {
  AlcanceEvaluacion, CandidatoIdentificacion, Clasificacion, ESTADOS_EN_MARCHA, EstadoIdentidad, EstadoVinculo, LIMITE_CARPETAS_PRUEBA_MAXIMO,
  PracticaSgpVinculable, ROTULO_ETAPA, VinculoCarpeta, clasificarPorContenido, clasificarPorNombre, decidirIdentidad, decidirVinculo,
  TIPOS_RELECTURA_V4, VERSION_EVALUADOR, enmascararIdentificacion, extraerDatosEstructurados, extraerDatosPorTipo, nombreArchivoSeguro, normalizarContenido, numeroEtapa, partesDeClave, prioridadDeTipo,
} from '../../../domain/contingencia-s3/evaluacion-s3';
import type {
  CambiosEjecucion, CifradorPiiPort, DocumentoEnCola, EjecucionEvaluacion, EvaluacionS3RepositorioPort, EvaluadorContenidoPort, IdentidadParaGuardar,
  MetricasLote, ObjetoDescubierto, ResultadoEvaluacionDocumento,
} from '../../../domain/ports/out/evaluacion-s3.port';
import type { LectorContingenciaS3Port, PaginaContingenciaS3 } from '../../../domain/ports/out/lector-contingencia-s3.port';
import { VERSION_VALIDACION } from '../../../domain/contingencia-s3/validacion-historica-s3';
import { validarConRescate } from '../../../domain/contingencia-s3/rescate-ia-s3';
import type { MedicionLectura, ResultadoValidacionParaGuardar } from '../../../domain/ports/out/evaluacion-s3.port';
import { ContextoColaS3, MetricasDocumentoS3, lineaMetricasCola, lineaMetricasDocumento, lineaMetricasLote, metricasVacias } from '../../../domain/contingencia-s3/metricas-lectura-s3';
import { clasificarDocumentoArl, analizarCertificadoArl } from '../../../domain/services/clasificacion-documental-arl.domain-service';
import { clasificarDocumentoEps } from '../../../domain/services/clasificacion-documental-eps.domain-service';
import { CONFIANZA_MAXIMA_OCR, CONFIANZA_TEXTO_NATIVO, extraerCamposEps } from '../../../domain/services/extraccion-eps-local.domain-service';

/**
 * Evaluación documental S3 de la contingencia del SGP (§7.38). Pipeline ÚNICO por pasos cortos, reanudable:
 *   1 Descubriendo documentos   — ListObjectsV2 completo: total real, bytes y carpetas (sin descargar).
 *   2 Evaluando documentos      — por página: metadata + nombre + vínculo carpeta→práctica (MD5 del source_record_id);
 *                                 luego la cola de contenido: GetObject bajo demanda → lectura local (texto/OCR) →
 *                                 clasificación por contenido → datos estructurados → identidad (cifrada).
 *   3 Resolviendo estudiantes y prácticas — revalida vínculos e identidades; contradicciones y herencia por estudiante.
 *   4 Consolidando resultados   — documento→práctica, conteos y reconciliación (nunca borra).
 * Cada paso confirma su avance y su punto de control en una transacción corta. Ningún texto se persiste ni se registra.
 */

export interface ConfiguracionEvaluacionS3 {
  habilitada: boolean;
  trabajadorEnProceso: boolean;
  bucket: string;
  prefijo: string;
  tamanoPagina: number;
  loteVinculo: number;
  lotePropagacion: number;
  segundosArriendo: number;
  concurrencia: number;
  memoriaMaxMb: number;
  maxObjetoBytes: number;
  /** Documentos que se toman por lote = concurrencia × factor (2 por defecto, el comportamiento histórico). */
  factorLote?: number;
  /** Cada cuánto se renueva el arriendo mientras un lote de contenido está en curso (30 s por defecto). */
  renovarArriendoMs?: number;
  /** Destino de las métricas de rendimiento (P1): una línea por lote, sin texto ni PII. Sin él no se registra nada. */
  alMedir?: (linea: string) => void;
  /**
   * Destino de los avisos operativos de la consulta (API). SOLO códigos y conteos: nunca cédulas, nombres, claves ni
   * contenido cifrado. Hoy: `pii_descifrado_fallido` (la clave configurada no descifra la identidad guardada).
   */
  alAvisar?: (linea: string) => void;
  /** Además, una línea por documento (UUID interno, códigos, tiempos y cantidades). */
  metricasDetalle?: boolean;
  /**
   * P4 (§7.40.3): cola continua. Hasta `concurrencia` documentos en proceso; al terminar uno entra otro, sin barrera de
   * lote. Tomados («leyendo») ≤ concurrencia × factorLote, como hoy. Un ÚNICO escritor persiste micro-lotes. Por defecto, no.
   */
  colaContinua?: boolean;
  /** P4: el micro-lote se vacía al juntar K resultados (por defecto, la concurrencia)… */
  persistirCada?: number;
  /** …o cuando el resultado más viejo sin persistir cumple T ms (10 s por defecto). */
  persistirMs?: number;
  /** P4: cada cuánto se consulta si se pidió pausa o cancelación (5 s por defecto). */
  controlMs?: number;
  /**
   * P5 (exige P4): un documento con más de `ms` en proceso pasa al carril lento (máximo `max` a la vez) y libera su
   * espacio para otro. No se cancela ni cambia su resultado; solo deja de frenar la cola.
   */
  carrilLento?: { ms: number; max: number } | null;
}

export const CONFIRMACION_EVALUACION_COMPLETA = 'EVALUAR TODO';
export const ETAPAS_VISIBLES = 5;

export class SolicitudEvaluacionInvalida extends Error {
  constructor(readonly codigo: 'deshabilitada' | 'alcance_invalido' | 'confirmacion_requerida' | 'ya_en_curso' | 'no_encontrada' | 'transicion_invalida' | 'sin_clave_pii' | 'pii_no_descifrable', mensaje: string) {
    super(mensaje);
    this.name = 'SolicitudEvaluacionInvalida';
  }
}

export type VistaEjecucion = Omit<EjecucionEvaluacion, 'conteoToken' | 'conteoUltimaClave' | 'inventarioToken' | 'inventarioUltimaClave' | 'conteoUltimaCarpeta' | 'carpetaLimite' | 'vinculoCursor' | 'clasificacionCursor' | 'validacionCursor'> & {
  etapaNumero: number;
  etapasTotal: number;
  etapaRotulo: string;
  porcentaje: number | null;
  porcentajeValidacion: number | null;
  documentosPendientes: number | null;
  carpetasPorMinuto: number | null;
  duracionMediaMs: number | null;
};

export type ResultadoPaso = 'continuar' | 'detenido';

/** Extensiones con lector local (el formato real se confirma por firma de bytes al leer). */
const NO_DOCUMENTALES = new Set(['php', 'html', 'htm', 'js', 'db', 'ini', 'tmp', 'ds_store', 'lnk']);
const RESUMEN_CADA_MS = 20_000;
const RENOVAR_ARRIENDO_MS = 30_000;
const reloj = (): number => performance.now();
/** Reintentos de errores RECUPERABLES antes de declarar un error definitivo. */
export const MAX_INTENTOS_DOCUMENTO = 3;
const ERRORES_RECUPERABLES = new Set(['LECTURA_LOCAL', 'LECTURA_S3']);
/** P4: valores por defecto del micro-lote (T) y del control de pausa o cancelación. */
const PERSISTIR_MS = 10_000;
const CONTROL_MS = 5000;
/** P4: el planificador revisa plazos (T, carril lento, control) al menos con esta frecuencia, además de cada evento. */
const TICK_MS = 1000;

/** Lo que produce un documento en la cola continua, a la espera del único escritor. */
interface SalidaCola {
  doc: DocumentoEnCola;
  md: MetricasDocumentoS3;
  r: ResultadoEvaluacionDocumento | ErrorContingenciaS3;
}

export class EvaluacionS3UseCase {
  private mapaPracticas: Map<string, PracticaSgpVinculable[]> | null = null;
  private ultimoResumen = 0;
  private diasEps: number | null = null;
  private detencionSolicitada = false;

  constructor(
    private readonly lector: LectorContingenciaS3Port,
    private readonly repo: EvaluacionS3RepositorioPort,
    private readonly evaluador: EvaluadorContenidoPort | null,
    private readonly cifrador: CifradorPiiPort | null,
    private readonly config: ConfiguracionEvaluacionS3,
    private readonly ahora: () => number = Date.now,
    private readonly memoriaMb: () => number = () => process.memoryUsage().rss / 1048576,
  ) {}

  // ── Operación (API) ──────────────────────────────────────────────────

  async estado() {
    const e = await this.repo.ultima(this.config.bucket);
    return {
      configuracion: {
        habilitada: this.config.habilitada, trabajadorEnProceso: this.config.trabajadorEnProceso, bucket: this.config.bucket, prefijo: this.config.prefijo,
        cedulasDisponibles: this.cifrador !== null,
      },
      ejecucion: e ? vista(e) : null,
    };
  }

  async iniciar(solicitante: string | null, pedido: { alcance: AlcanceEvaluacion; limiteCarpetas?: number; confirmacion?: string }): Promise<VistaEjecucion> {
    if (!this.config.habilitada) throw new SolicitudEvaluacionInvalida('deshabilitada', 'La contingencia S3 está deshabilitada (AWS_S3_CONTINGENCIA_ENABLED)');
    let limite: number | null = null;
    if (pedido.alcance === 'prueba') {
      limite = pedido.limiteCarpetas ?? NaN;
      if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_CARPETAS_PRUEBA_MAXIMO) {
        throw new SolicitudEvaluacionInvalida('alcance_invalido', `Una prueba exige entre 1 y ${LIMITE_CARPETAS_PRUEBA_MAXIMO} carpetas`);
      }
    } else if (pedido.alcance === 'completo') {
      if (pedido.confirmacion !== CONFIRMACION_EVALUACION_COMPLETA) {
        throw new SolicitudEvaluacionInvalida('confirmacion_requerida', `Confirme la evaluación completa («${CONFIRMACION_EVALUACION_COMPLETA}»)`);
      }
    } else {
      throw new SolicitudEvaluacionInvalida('alcance_invalido', 'Alcance desconocido');
    }
    try {
      return vista(await this.repo.crearEjecucion({ id: randomUUID(), bucket: this.config.bucket, prefijo: this.config.prefijo, alcance: pedido.alcance, limiteCarpetas: limite, solicitadoPor: solicitante }));
    } catch (e) {
      if ((e as Error).name === 'EjecucionActivaError') throw new SolicitudEvaluacionInvalida('ya_en_curso', 'Ya hay una evaluación activa para este bucket');
      throw e;
    }
  }

  pausar(id: string) { return this.transicion(id, () => this.repo.solicitarPausa(id), 'Solo se puede pausar una evaluación en marcha'); }
  reanudar(id: string) { return this.transicion(id, () => this.repo.reanudar(id), 'Solo se puede reanudar una evaluación pausada o detenida por error'); }
  cancelar(id: string) { return this.transicion(id, () => this.repo.solicitarCancelacion(id), 'La evaluación ya terminó'); }

  async reintentarErrores(id: string): Promise<{ ejecucion: VistaEjecucion; documentos: number }> {
    try {
      const r = await this.repo.reintentarErrores(id);
      if (!r.ejecucion) throw new SolicitudEvaluacionInvalida('no_encontrada', 'Evaluación no encontrada');
      return { ejecucion: vista(r.ejecucion), documentos: r.documentos };
    } catch (e) {
      if ((e as Error).name === 'EjecucionActivaError') throw new SolicitudEvaluacionInvalida('ya_en_curso', 'Hay otra evaluación activa: reintente cuando termine');
      throw e;
    }
  }

  private async transicion(id: string, f: () => Promise<EjecucionEvaluacion | null>, mensaje: string): Promise<VistaEjecucion> {
    const r = await f();
    if (r) return vista(r);
    if (!(await this.repo.obtener(id))) throw new SolicitudEvaluacionInvalida('no_encontrada', 'Evaluación no encontrada');
    throw new SolicitudEvaluacionInvalida('transicion_invalida', mensaje);
  }

  /** Listado paginado. La cédula se muestra ENMASCARADA (regla de SIPRA); `documento` busca por HMAC, nunca en claro. */
  async carpetas(filtro: { vinculo?: EstadoVinculo; identidad?: EstadoIdentidad; identificador?: string; documento?: string; conErrores?: boolean; pagina?: number; tamano?: number }) {
    const pagina = Math.max(1, Math.floor(filtro.pagina ?? 1));
    const tamano = Math.min(100, Math.max(1, Math.floor(filtro.tamano ?? 25)));
    const doc = filtro.documento?.replace(/\D/g, '');
    if (doc && !this.cifrador) throw new SolicitudEvaluacionInvalida('sin_clave_pii', 'La búsqueda por documento requiere CONTINGENCIA_S3_CLAVE_PII');
    const r = await this.repo.listarCarpetas(this.config.bucket, {
      vinculo: filtro.vinculo, identidad: filtro.identidad, identificador: filtro.identificador?.toLowerCase(), cedulaHmac: doc ? this.cifrador!.hmacIdentificacion(doc) : undefined,
      conErrores: filtro.conErrores, pagina, tamano,
    });
    const fallos = { n: 0 };
    const filas = r.filas.map(({ cedulaCifrada, studentKey, ...f }) => ({ ...f, estudiante: seudonimo(studentKey), cedula: this.cedulaEnmascarada(cedulaCifrada, fallos) }));
    this.avisarDescifrado('listado', fallos.n, filas.length);
    return { ...r, filas };
  }

  async carpeta(id: string) {
    const c = await this.repo.detalleCarpeta(id);
    if (!c) return null;
    const { cedulaCifrada, nombreCifrado, studentKey, ...resto } = c;
    const fallos = { n: 0 };
    const cedula = this.cedulaEnmascarada(cedulaCifrada, fallos);
    this.avisarDescifrado('detalle', fallos.n, 1);
    return { ...resto, estudiante: seudonimo(studentKey), cedula, tieneNombre: nombreCifrado !== null };
  }

  /** Cédula y nombre EN CLARO para administración (la llamada se audita en el controlador). Nunca a logs. */
  async revelarIdentidad(id: string): Promise<{ cedula: string | null; nombre: string | null; estado: EstadoIdentidad } | null> {
    const c = await this.repo.detalleCarpeta(id);
    if (!c) return null;
    const cifrador = this.cifrador;
    if (!cifrador) throw new SolicitudEvaluacionInvalida('sin_clave_pii', 'Sin CONTINGENCIA_S3_CLAVE_PII no se puede descifrar');
    try {
      return {
        estado: c.identidadEstado,
        cedula: c.cedulaCifrada ? cifrador.descifrar<string>(c.cedulaCifrada) : null,
        nombre: c.nombreCifrado ? cifrador.descifrar<string>(c.nombreCifrado) : null,
      };
    } catch {
      // Clave distinta de la que cifró (o dato alterado). Aviso con código; jamás el error crudo, que no debe llegar a logs.
      this.avisarDescifrado('consulta_individual', 1, 1);
      throw new SolicitudEvaluacionInvalida('pii_no_descifrable', 'La identidad guardada no se puede descifrar con la clave configurada en este servicio');
    }
  }

  async objetos(id: string, pagina = 1, tamano = 50) {
    const r = await this.repo.objetosDeCarpeta(id, Math.max(1, Math.floor(pagina)), Math.min(100, Math.max(1, Math.floor(tamano))));
    if (!r) return null;
    return { ...r, filas: r.filas.map((o) => ({ ...o, nombre: nombreArchivoSeguro(o.nombre) })) };
  }

  /** Reglas aplicadas a un documento (solo códigos y valores no personales). */
  reglasDeDocumento(objetoId: string) {
    return this.repo.reglasDeObjeto(objetoId);
  }

  /** Cédula enmascarada; `null` sin dato o sin clave. Un fallo de descifrado se CUENTA (no se traga en silencio). */
  private cedulaEnmascarada(cifrada: Buffer | null, fallos: { n: number }): string | null {
    if (!cifrada || !this.cifrador) return null;
    try {
      return enmascararIdentificacion(this.cifrador.descifrar<string>(cifrada));
    } catch {
      fallos.n += 1;
      return null;
    }
  }

  /** Un aviso por consulta con fallos: solo contexto y conteos (nunca valores, claves ni bytes cifrados). */
  private avisarDescifrado(contexto: 'listado' | 'detalle' | 'consulta_individual', fallidos: number, total: number): void {
    if (fallidos > 0) this.config.alAvisar?.(`pii_descifrado_fallido contexto=${contexto} fallidos=${fallidos} total=${total}`);
  }

  // ── Trabajo (trabajador) ─────────────────────────────────────────────

  /**
   * Cierre ordenado (SIGTERM) con la cola continua: no se toman más documentos, se persiste lo ya calculado y lo que
   * está en proceso queda «leyendo» (se recupera al retomar el arriendo). Sin efecto sobre los lotes con barrera.
   */
  solicitarDetencion(): void {
    this.detencionSolicitada = true;
  }

  async alTomarArriendo(ej: EjecucionEvaluacion, dueno: string): Promise<void> {
    await this.repo.recuperarLecturasInterrumpidas(ej.id);
    // Relectura DIRIGIDA de inmediato (no al final de la cola) de lo procesado con un evaluador anterior cuyos datos cambiaron.
    if (ej.listadoTerminado) await this.repo.reencolarObsoletos(ej.id, dueno, VERSION_EVALUADOR, TIPOS_RELECTURA_V4, this.config.segundosArriendo);
  }

  async ejecutarPaso(ej: EjecucionEvaluacion, dueno: string): Promise<ResultadoPaso> {
    const t0 = this.ahora();
    if (!ESTADOS_EN_MARCHA.includes(ej.estado)) return 'detenido';
    if (ej.cancelacionSolicitada) {
      await this.repo.guardar(ej.id, dueno, { estado: 'cancelado', cancelacionSolicitada: false, pausaSolicitada: false, finalizadoEn: new Date(this.ahora()),
        mensaje: 'Cancelada: los resultados obtenidos hasta aquí se conservan' }, this.config.segundosArriendo);
      await this.repo.liberarArriendo(ej.id, dueno);
      return 'detenido';
    }
    if (ej.pausaSolicitada) {
      await this.repo.guardar(ej.id, dueno, { estado: 'pausado', pausaSolicitada: false,
        mensaje: `Pausada en la etapa ${numeroEtapa(ej.etapa)} de ${ETAPAS_VISIBLES}: reanude para continuar desde el último punto de control` }, this.config.segundosArriendo);
      await this.repo.liberarArriendo(ej.id, dueno);
      return 'detenido';
    }
    try {
      switch (ej.estado) {
        case 'pendiente': return this.cerrar(ej, dueno, t0, { estado: 'descubriendo', etapa: 'descubriendo', segundosEtapa: 0, mensaje: 'Descubriendo documentos (sin descargar)' });
        case 'descubriendo': return await this.pasoDescubrir(ej, dueno, t0);
        case 'evaluando': return ej.listadoTerminado ? await this.pasoContenido(ej, dueno, t0) : await this.pasoListado(ej, dueno, t0);
        case 'resolviendo': return await this.pasoResolver(ej, dueno, t0);
        case 'validando': return await this.pasoValidar(ej, dueno, t0);
        case 'consolidando': return await this.pasoConsolidar(ej, dueno, t0);
        default: return 'detenido';
      }
    } catch (e) {
      const codigo = e instanceof ErrorContingenciaS3 ? `s3_${e.codigo}${e.detalle.codigoAws ? `_${e.detalle.codigoAws}` : ''}` : (e as Error).name || 'error';
      await this.repo.guardar(ej.id, dueno, {
        estado: 'error', errores: ej.errores + 1, errorCodigo: codigo.slice(0, 60),
        mensaje: `Detenida por un error en la etapa ${numeroEtapa(ej.etapa)} (${codigo.slice(0, 60)}). Se reanuda desde el último punto de control.`,
      }, this.config.segundosArriendo);
      await this.repo.liberarArriendo(ej.id, dueno);
      return 'detenido';
    }
  }

  private tiempos(ej: EjecucionEvaluacion, t0: number): Pick<CambiosEjecucion, 'segundosActivos' | 'segundosEtapa'> {
    const dt = Math.max(0, (this.ahora() - t0) / 1000);
    return { segundosActivos: Math.round((ej.segundosActivos + dt) * 10) / 10, segundosEtapa: Math.round((ej.segundosEtapa + dt) * 10) / 10 };
  }

  private async cerrar(ej: EjecucionEvaluacion, dueno: string, t0: number, cambios: CambiosEjecucion): Promise<ResultadoPaso> {
    return (await this.repo.guardar(ej.id, dueno, { ...this.tiempos(ej, t0), ...cambios }, this.config.segundosArriendo)) ? 'continuar' : 'detenido';
  }

  /** ListObjectsV2 con respaldo: si el token ya no sirve, StartAfter = última key confirmada. Devuelve también las llamadas hechas. */
  private async pagina(token: string | null, ultimaClave: string | null, maxKeys: number): Promise<{ p: PaginaContingenciaS3; llamadas: number }> {
    if (token) {
      try {
        return { p: await this.lector.listar({ token, maxKeys }), llamadas: 1 };
      } catch (e) {
        if (!(e instanceof ErrorContingenciaS3) || e.codigo !== 'error_aws' || !ultimaClave) throw e;
        return { p: await this.lector.listar({ desdeClave: ultimaClave, maxKeys }), llamadas: 2 };
      }
    }
    return { p: await this.lector.listar(ultimaClave ? { desdeClave: ultimaClave, maxKeys } : { maxKeys }), llamadas: 1 };
  }

  // Etapa 1 · Descubriendo documentos
  private async pasoDescubrir(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    const { p, llamadas } = await this.pagina(ej.conteoToken, ej.conteoUltimaClave, this.config.tamanoPagina);
    let { objetosContados: objetos, bytesContados: bytes, carpetasContadas: carpetas, conteoUltimaCarpeta: ultimaCarpeta, conteoUltimaClave: ultimaClave } = ej;
    let limiteAlcanzado = false;
    for (const o of p.objetos) {
      const { carpeta } = partesDeClave(o.clave, this.config.prefijo);
      if (carpeta !== ultimaCarpeta) {
        if (ej.limiteCarpetas !== null && carpetas >= ej.limiteCarpetas) { limiteAlcanzado = true; break; }
        carpetas += 1;
        ultimaCarpeta = carpeta;
      }
      objetos += 1;
      bytes += o.tamano;
      ultimaClave = o.clave;
    }
    const terminado = limiteAlcanzado || !p.siguiente;
    const t = this.tiempos(ej, t0);
    const cambios: CambiosEjecucion = {
      ...t, objetosContados: objetos, bytesContados: bytes, paginasContadas: ej.paginasContadas + 1, carpetasContadas: carpetas, llamadasList: ej.llamadasList + llamadas,
      conteoToken: terminado ? null : p.siguiente, conteoUltimaClave: ultimaClave, conteoUltimaCarpeta: ultimaCarpeta,
      objetosPorMinuto: t.segundosEtapa! > 0 ? Math.round((objetos / t.segundosEtapa!) * 600) / 10 : null,
      mensaje: `Descubriendo: ${objetos} documentos en ${carpetas} carpetas`,
    };
    if (terminado) {
      Object.assign(cambios, {
        totalObjetos: objetos, totalBytes: bytes, carpetaLimite: ej.limiteCarpetas !== null ? ultimaCarpeta : null, estado: 'evaluando', etapa: 'evaluando',
        segundosEtapa: 0, objetosPorMinuto: null, listadoTerminado: false, mensaje: `Descubiertos ${objetos} documentos. Evaluando…`,
      } satisfies CambiosEjecucion);
    }
    return (await this.repo.guardar(ej.id, dueno, cambios, this.config.segundosArriendo)) ? 'continuar' : 'detenido';
  }

  private async practicas(): Promise<Map<string, PracticaSgpVinculable[]>> {
    this.mapaPracticas ??= await this.repo.practicasSgpPorMd5();
    return this.mapaPracticas;
  }

  // Etapa 2a · registrar documentos (niveles 1–2) y vínculo de su carpeta
  private async pasoListado(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    const total = ej.totalObjetos ?? 0;
    const restantes = ej.alcance === 'prueba' ? total - ej.objetosProcesados : this.config.tamanoPagina;
    let p: PaginaContingenciaS3 = { objetos: [], siguiente: null, truncada: false };
    let llamadas = 0;
    if (restantes > 0) ({ p, llamadas } = await this.pagina(ej.inventarioToken, ej.inventarioUltimaClave, Math.min(this.config.tamanoPagina, restantes)));
    const objetos: ObjetoDescubierto[] = p.objetos.map((o) => {
      const partes = partesDeClave(o.clave, this.config.prefijo);
      const clasificacion = clasificarPorNombre(partes.nombre, partes.extension);
      const noDocumental = partes.extension !== null && NO_DOCUMENTALES.has(partes.extension);
      return {
        carpeta: partes.carpeta, clave: o.clave, claveHash: o.claveHash || hashClaveObjeto(o.clave), nombre: partes.nombre, extension: partes.extension, tamano: o.tamano,
        etag: o.etag, ultimaModificacion: o.ultimaModificacion, claseAlmacenamiento: o.claseAlmacenamiento, clasificacion, prioridad: prioridadDeTipo(clasificacion.tipo),
        estadoInicial: o.tamano === 0 ? 'ilegible' : noDocumental || o.tamano > this.config.maxObjetoBytes ? 'no_soportado' : 'pendiente_contenido',
      };
    });
    const mapa = await this.practicas();
    const vinculos = new Map<string, VinculoCarpeta>();
    for (const c of new Set(objetos.map((o) => o.carpeta))) vinculos.set(c, decidirVinculo(c, mapa.get(c) ?? []));
    const procesados = ej.objetosProcesados + objetos.length;
    const terminado = (ej.alcance === 'prueba' && procesados >= total) || !p.siguiente;
    const cambios: CambiosEjecucion = {
      ...this.tiempos(ej, t0), objetosProcesados: procesados, bytesProcesados: ej.bytesProcesados + objetos.reduce((a, o) => a + o.tamano, 0),
      paginasProcesadas: ej.paginasProcesadas + 1, llamadasList: ej.llamadasList + llamadas, inventarioToken: terminado ? null : p.siguiente,
      inventarioUltimaClave: objetos.length ? objetos[objetos.length - 1].clave : ej.inventarioUltimaClave,
      mensaje: `Registrando documentos: ${procesados} de ${total}; la lectura de contenido empieza al terminar el registro`,
    };
    if (terminado) {
      Object.assign(cambios, {
        ...(ej.alcance === 'completo' ? { totalObjetos: procesados } : {}), listadoTerminado: true, objetosPorMinuto: null,
        mensaje: `${procesados} documentos registrados. Leyendo contenido (identidad primero)…`,
      } satisfies CambiosEjecucion);
    }
    const r = await this.repo.registrarPagina(ej.id, dueno, objetos, vinculos, cambios, this.config.segundosArriendo);
    return r ? 'continuar' : 'detenido';
  }

  // Etapa 2b · cola de contenido (nivel 3)
  private async pasoContenido(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    if (!this.evaluador) throw new Error('EvaluadorNoConfigurado');
    const memoria = this.memoriaMb();
    const concurrencia = memoria > this.config.memoriaMaxMb ? 1 : this.config.concurrencia;
    if (this.config.colaContinua) return this.pasoContenidoContinuo(ej, dueno, t0);
    const docs = await this.repo.tomarDocumentos(ej.id, concurrencia * Math.max(1, this.config.factorLote ?? 2));
    if (docs.length === 0) return this.cerrarCola(ej, dueno, t0);
    const resultados: ResultadoEvaluacionDocumento[] = [];
    const devolver: string[] = [];
    const fallas: ErrorContingenciaS3[] = [];
    let erroresAws = 0;
    const reintentar: string[] = [];
    const metricas: MetricasDocumentoS3[] = [];
    const tLote = reloj();
    // Latido del arriendo mientras dura el lote (un lote pesado de OCR puede superar los segundos del arriendo). Es el MISMO
    // mecanismo de siempre: `guardar` sin cambios solo extiende `lease_hasta` si el dueño sigue siendo este proceso.
    let arriendoPerdido = false;
    let renovaciones = 0;
    const latido = setInterval(() => {
      void this.repo.guardar(ej.id, dueno, {}, this.config.segundosArriendo)
        .then((ok) => { if (ok) renovaciones += 1; else arriendoPerdido = true; })
        .catch(() => undefined); // base no disponible: lo intenta el próximo latido, y el registro del lote lo vuelve a exigir
    }, this.config.renovarArriendoMs ?? RENOVAR_ARRIENDO_MS);
    latido.unref?.();
    try {
      await enParalelo(docs, concurrencia, async (doc) => {
        const md = metricasVacias(doc.id);
        const t = reloj();
        const r = await this.evaluarDocumento(doc, md);
        md.totalMs = reloj() - t;
        if (r instanceof ErrorContingenciaS3) md.estado = 's3_no_disponible';
        else Object.assign(md, { estado: r.estado, formatoReal: r.formatoReal, lecturaMetodo: r.lecturaMetodo });
        metricas.push(md);
        if (r instanceof ErrorContingenciaS3) { devolver.push(doc.id); fallas.push(r); erroresAws += 1; return; }
        if (r.errorCodigo?.startsWith('S3_')) erroresAws += 1;
        // Error recuperable con intentos disponibles: vuelve a la cola; solo al agotarlos es un error DEFINITIVO.
        if (r.estado === 'error' && ERRORES_RECUPERABLES.has(r.errorCodigo ?? '') && doc.intentos < MAX_INTENTOS_DOCUMENTO) { reintentar.push(doc.id); return; }
        resultados.push(r);
      }, () => !arriendoPerdido);
    } finally {
      clearInterval(latido);
    }
    // Arriendo perdido: otro proceso es el dueño. No se escribe NADA; lo tomado sigue «leyendo» y lo recupera el dueño
    // vigente (`recuperarLecturasInterrumpidas` al tomar el arriendo o al vaciarse la cola).
    if (arriendoPerdido) return 'detenido';
    if (devolver.length) await this.repo.devolverACola(devolver);
    if (reintentar.length) await this.repo.reencolar(reintentar);
    const m = metricasDeLote(resultados, devolver.length, erroresAws);
    // Los totales de clasificación se recalculan al consolidar; aquí solo cuentan los que cambian de tipo por contenido.
    const dt = Math.max(0.001, (this.ahora() - t0) / 1000);
    const tasa = (resultados.length / dt) * 60;
    const cambios: CambiosEjecucion = {
      ...this.tiempos(ej, t0), segundosEvaluacion: Math.round((ej.segundosEvaluacion + dt) * 10) / 10,
      objetosPorMinuto: Math.round(((ej.objetosPorMinuto ?? tasa) * 0.8 + tasa * 0.2) * 10) / 10,
      mensaje: `Evaluando contenido · concurrencia ${concurrencia}${concurrencia < this.config.concurrencia ? ' (reducida por memoria)' : ''}`,
    };
    if (this.ahora() - this.ultimoResumen > RESUMEN_CADA_MS) {
      Object.assign(cambios, this.camposResumen(await this.repo.resumenCarpetas(ej.id)), await this.camposValidacion(ej.id));
      this.ultimoResumen = this.ahora();
    }
    const tRegistro = reloj();
    if (!(await this.repo.registrarEvaluaciones(ej.id, dueno, resultados, m, cambios, this.config.segundosArriendo))) return 'detenido';
    const persistenciaMs = reloj() - tRegistro;
    const tPosterior = reloj();
    await this.actualizarIdentidades([...new Set(resultados.filter((r) => r.identificacionesHmac.length).map((r) => r.carpetaId))]);
    // Validación institucional incremental de las carpetas tocadas (se repite completa en la etapa «validando»).
    await this.validarCarpetas([...new Set(resultados.map((r) => r.carpetaId))]);
    this.registrarMetricas(metricas, {
      concurrencia, loteMs: reloj() - tLote, persistenciaMs, posteriorMs: reloj() - tPosterior, rssMb: this.memoriaMb(), renovacionesArriendo: renovaciones,
    });
    if (fallas.length) throw fallas[0]; // S3 no disponible (red, credenciales, permisos): se detiene y se reanuda desde la cola
    return 'continuar';
  }

  /**
   * Cola vacía (sin nada en proceso en este proceso): lo evaluado con un evaluador anterior vuelve a la cola, nada puede
   * quedar sin estado terminal, y solo entonces se cierra la etapa. Es la MISMA lógica con lotes y con cola continua.
   */
  private async cerrarCola(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    if ((await this.repo.reencolarObsoletos(ej.id, dueno, VERSION_EVALUADOR, TIPOS_RELECTURA_V4, this.config.segundosArriendo)) > 0) return 'continuar';
    if ((await this.repo.pendientesDeContenido(ej.id)) > 0) {
      await this.repo.recuperarLecturasInterrumpidas(ej.id);
      return this.cerrar(ej, dueno, t0, {});
    }
    const r = await this.repo.resumenCarpetas(ej.id);
    return this.cerrar(ej, dueno, t0, {
      ...this.camposResumen(r), estado: 'resolviendo', etapa: 'resolviendo', segundosEtapa: 0, vinculoCursor: null, objetosPorMinuto: null,
      mensaje: 'Contenido evaluado. Resolviendo estudiantes, prácticas e identidades…',
    });
  }

  // Etapa 2b con P4 (+ P5) · cola continua
  /**
   * Hasta `concurrencia` documentos en proceso; cuando uno termina entra el siguiente (sin barrera de lote). Invariantes:
   *  - «leyendo» de este proceso (en proceso + tomados sin empezar + calculados sin persistir) ≤ concurrencia × factorLote,
   *    más los del carril lento (máximo `carrilLento.max`): la misma cota que un lote;
   *  - un ÚNICO escritor: nunca hay dos micro-lotes persistiéndose a la vez;
   *  - `recuperarLecturasInterrumpidas` NUNCA corre con documentos en proceso: el cierre de la cola (`cerrarCola`) solo
   *    llega en un paso cuya primera toma no trae nada, es decir, sin nada en vuelo;
   *  - cada documento tomado termina en UNO de: resultado persistido, devuelto, reintento o «leyendo» al detenerse;
   *  - arriendo perdido: no se escribe NADA (igual que con lotes).
   * `evaluarDocumento`, las métricas por documento, los reintentos y la validación son los mismos: cambia el orden en que
   * terminan y se persisten los documentos, no su resultado.
   */
  private async pasoContenidoContinuo(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    const C = Math.max(1, this.config.concurrencia);
    const tope = C * Math.max(1, this.config.factorLote ?? 2);
    const K = Math.max(1, this.config.persistirCada ?? C);
    const T = Math.max(1, this.config.persistirMs ?? PERSISTIR_MS);
    const controlMs = Math.max(1, this.config.controlMs ?? CONTROL_MS);
    const lento = this.config.carrilLento ?? null;
    const tick = Math.max(5, Math.min(TICK_MS, T, controlMs, lento?.ms ?? TICK_MS));
    const reducida = (): boolean => this.memoriaMb() > this.config.memoriaMaxMb;

    if (this.detencionSolicitada) return 'detenido';
    const primeros = await this.repo.tomarDocumentos(ej.id, tope);
    if (!primeros.length) return this.cerrarCola(ej, dueno, t0);

    const espera: DocumentoEnCola[] = [...primeros];
    const activos = new Map<string, { inicio: number; lento: boolean }>();
    let buffer: SalidaCola[] = [];
    let masViejo = 0;
    let escritor: Promise<void> | null = null;
    let enEscritura = 0;
    let errorFatal: { e: unknown } | null = null;
    let arriendoPerdido = false;
    let agotada = false;
    let parada: 'control' | 's3' | null = null;
    let cerrado = false;
    let primeraFalla: ErrorContingenciaS3 | null = null;
    let ultimoControl = this.ahora();
    const contexto = { ociosoMs: 0, promovidos: 0, vaciados: 0, renovaciones: 0, ultimoVaciado: reloj(), opm: ej.objetosPorMinuto };
    let marca = reloj();
    let aviso = false;
    let despertar: () => void = () => undefined;
    const avisar = (): void => { aviso = true; despertar(); };
    const esperar = (ms: number): Promise<void> => {
      if (aviso) { aviso = false; return Promise.resolve(); }
      return new Promise<void>((ok) => {
        const t = setTimeout(ok, ms);
        despertar = () => { clearTimeout(t); ok(); };
      }).then(() => { aviso = false; despertar = () => undefined; });
    };
    const normales = (): number => [...activos.values()].filter((a) => !a.lento).length;
    const lentos = (): number => activos.size - normales();

    const iniciar = (doc: DocumentoEnCola): void => {
      activos.set(doc.id, { inicio: reloj(), lento: false });
      const md = metricasVacias(doc.id);
      const t = reloj();
      this.evaluarDocumento(doc, md).then((r) => {
        md.totalMs = reloj() - t;
        if (r instanceof ErrorContingenciaS3) md.estado = 's3_no_disponible';
        else Object.assign(md, { estado: r.estado, formatoReal: r.formatoReal, lecturaMetodo: r.lecturaMetodo });
        activos.delete(doc.id);
        if (!cerrado) {
          if (!buffer.length) masViejo = reloj();
          buffer.push({ doc, md, r });
          // S3 no disponible (red, credenciales, permisos): no se toman más; lo en proceso termina y se persiste; luego se detiene.
          if (r instanceof ErrorContingenciaS3) { primeraFalla ??= r; parada ??= 's3'; }
        }
        avisar();
      }, (e: unknown) => {
        activos.delete(doc.id);
        errorFatal ??= { e };
        avisar();
      });
    };

    const vaciar = (devolverExtra: string[] = []): void => {
      const lote = buffer;
      buffer = [];
      enEscritura = lote.length + devolverExtra.length;
      const cola: ContextoColaS3 = { enProceso: normales(), enCarrilLento: lentos(), enEspera: espera.length, ociosoMs: contexto.ociosoMs,
        promovidosLentos: contexto.promovidos, vaciados: contexto.vaciados + 1 };
      contexto.ociosoMs = 0;
      contexto.promovidos = 0;
      escritor = this.escribirMicroLote(ej, dueno, t0, lote, devolverExtra, C, contexto, cola)
        .then((r) => {
          contexto.vaciados += 1;
          if (!r.ok) arriendoPerdido = true;
          if (r.reencolados > 0) agotada = false; // los reintentos vuelven a estar disponibles
        }, (e: unknown) => { errorFatal ??= { e }; })
        .finally(() => { escritor = null; enEscritura = 0; avisar(); });
    };

    // Latido del arriendo: el MISMO de los lotes, durante todo el paso.
    const latido = setInterval(() => {
      void this.repo.guardar(ej.id, dueno, {}, this.config.segundosArriendo)
        .then((ok) => { if (ok) contexto.renovaciones += 1; else { arriendoPerdido = true; avisar(); } })
        .catch(() => undefined); // base no disponible: lo intenta el próximo latido, y el micro-lote lo vuelve a exigir
    }, this.config.renovarArriendoMs ?? RENOVAR_ARRIENDO_MS);
    latido.unref?.();

    try {
      for (;;) {
        const ahora = reloj();
        contexto.ociosoMs += Math.max(0, C - normales()) * (ahora - marca);
        marca = ahora;
        if (errorFatal) throw (errorFatal as { e: unknown }).e;
        if (arriendoPerdido || this.detencionSolicitada) break;
        if (parada === null && this.ahora() - ultimoControl >= controlMs) {
          ultimoControl = this.ahora();
          const actual = await this.repo.obtener(ej.id);
          if (!actual || actual.pausaSolicitada || actual.cancelacionSolicitada || !ESTADOS_EN_MARCHA.includes(actual.estado)) parada = 'control';
          continue;
        }
        // P5: el documento lento sigue en proceso (no se cancela), pero deja de ocupar un espacio normal.
        if (lento && !reducida()) {
          for (const a of activos.values()) {
            if (!a.lento && ahora - a.inicio >= lento.ms && lentos() < lento.max) { a.lento = true; contexto.promovidos += 1; }
          }
        }
        if (parada === null) {
          const objetivo = reducida() ? 1 : C;
          while (normales() < objetivo && espera.length) iniciar(espera.shift()!);
          // Lo calculado y aún no persistido sigue «leyendo» en la base: también cuenta para la cota.
          const ocupados = espera.length + normales() + buffer.length + enEscritura;
          if (!agotada && ocupados < tope && espera.length < Math.ceil(C / 2)) {
            const nuevos = await this.repo.tomarDocumentos(ej.id, tope - ocupados);
            if (nuevos.length) espera.push(...nuevos); else agotada = true;
            continue;
          }
        }
        if (!escritor) {
          // Parada (pausa, cancelación o S3): lo tomado y no empezado vuelve a la cola en el siguiente micro-lote.
          if (parada !== null && espera.length) { vaciar(espera.splice(0).map((d) => d.id)); continue; }
          const quieto = activos.size === 0 && (agotada || parada !== null);
          // También se vacía si un espacio quedó libre porque lo pendiente de persistir ocupa la cota de «leyendo».
          const bloqueada = parada === null && !espera.length && normales() < (reducida() ? 1 : C);
          if (buffer.length && (buffer.length >= K || reloj() - masViejo >= T || quieto || bloqueada)) { vaciar(); continue; }
          if (quieto && !buffer.length && !espera.length) break;
        }
        await esperar(tick);
      }
    } catch (e) {
      cerrado = true;
      await (escritor as Promise<void> | null);
      throw e;
    } finally {
      clearInterval(latido);
    }

    if (arriendoPerdido) {
      // Otro proceso es el dueño: no se escribe NADA. Lo tomado sigue «leyendo» y lo recupera el dueño vigente. Se espera
      // a lo que está en proceso (como con los lotes) para no competir con él si este mismo proceso retoma el arriendo.
      cerrado = true;
      while (escritor || activos.size) await esperar(tick);
      return 'detenido';
    }
    if (this.detencionSolicitada) {
      // SIGTERM: vaciado inmediato de lo ya calculado y de lo tomado sin empezar; lo en proceso queda «leyendo».
      while (escritor) await esperar(tick);
      cerrado = true;
      if (!arriendoPerdido && (buffer.length || espera.length)) {
        vaciar(espera.splice(0).map((d) => d.id));
        while (escritor) await esperar(tick);
        if (errorFatal) throw (errorFatal as { e: unknown }).e;
      }
      return 'detenido';
    }
    // (El valor lo asignan los documentos al terminar: TypeScript no sigue asignaciones dentro de callbacks.)
    const falla = primeraFalla as ErrorContingenciaS3 | null;
    if (falla) throw falla; // igual que con lotes: se detiene y se reanuda desde la cola
    return 'continuar';
  }

  /** El ÚNICO escritor de la cola continua: un micro-lote, con las mismas reglas de resultado, reintento y métricas que un lote. */
  private async escribirMicroLote(
    ej: EjecucionEvaluacion, dueno: string, t0: number, salidas: SalidaCola[], devolverExtra: string[], concurrencia: number,
    ctx: { ultimoVaciado: number; opm: number | null; renovaciones: number }, cola: ContextoColaS3,
  ): Promise<{ ok: boolean; reencolados: number }> {
    const tVaciado = reloj();
    const resultados: ResultadoEvaluacionDocumento[] = [];
    const devolver = [...devolverExtra];
    const reintentar: string[] = [];
    let erroresAws = 0;
    let fallasS3 = 0;
    for (const { doc, r } of salidas) {
      if (r instanceof ErrorContingenciaS3) { devolver.push(doc.id); fallasS3 += 1; erroresAws += 1; continue; }
      if (r.errorCodigo?.startsWith('S3_')) erroresAws += 1;
      // Error recuperable con intentos disponibles: vuelve a la cola; solo al agotarlos es un error DEFINITIVO.
      if (r.estado === 'error' && ERRORES_RECUPERABLES.has(r.errorCodigo ?? '') && doc.intentos < MAX_INTENTOS_DOCUMENTO) { reintentar.push(doc.id); continue; }
      resultados.push(r);
    }
    const m = metricasDeLote(resultados, fallasS3, erroresAws);
    const dt = Math.max(0.001, (this.ahora() - t0) / 1000);
    const desde = Math.max(0.001, (tVaciado - ctx.ultimoVaciado) / 1000);
    const tasa = (resultados.length / desde) * 60;
    ctx.opm = Math.round(((ctx.opm ?? tasa) * 0.8 + tasa * 0.2) * 10) / 10;
    const cambios: CambiosEjecucion = {
      ...this.tiempos(ej, t0), segundosEvaluacion: Math.round((ej.segundosEvaluacion + dt) * 10) / 10, objetosPorMinuto: ctx.opm,
      mensaje: `Evaluando contenido · cola continua · concurrencia ${concurrencia}${cola.enCarrilLento ? ` · ${cola.enCarrilLento} en carril lento` : ''}`,
    };
    if (this.ahora() - this.ultimoResumen > RESUMEN_CADA_MS) {
      Object.assign(cambios, this.camposResumen(await this.repo.resumenCarpetas(ej.id)), await this.camposValidacion(ej.id));
      this.ultimoResumen = this.ahora();
    }
    const tRegistro = reloj();
    if (!(await this.repo.registrarMicroLote(ej.id, dueno, { resultados, devolver, reintentar }, m, cambios, this.config.segundosArriendo))) {
      return { ok: false, reencolados: 0 };
    }
    const persistenciaMs = reloj() - tRegistro;
    const tPosterior = reloj();
    await this.actualizarIdentidades([...new Set(resultados.filter((r) => r.identificacionesHmac.length).map((r) => r.carpetaId))]);
    // Validación institucional incremental de las carpetas tocadas (se repite completa en la etapa «validando»).
    await this.validarCarpetas([...new Set(resultados.map((r) => r.carpetaId))]);
    this.registrarMetricas(salidas.map((x) => x.md), {
      concurrencia, loteMs: reloj() - ctx.ultimoVaciado, persistenciaMs, posteriorMs: reloj() - tPosterior, rssMb: this.memoriaMb(),
      renovacionesArriendo: ctx.renovaciones,
    });
    if (salidas.length) {
      try { this.config.alMedir?.(lineaMetricasCola(cola)); } catch { /* la instrumentación nunca detiene la evaluación */ }
    }
    ctx.ultimoVaciado = reloj();
    return { ok: true, reencolados: reintentar.length + devolver.length };
  }

  /** P1: una línea por lote (y por documento si se pidió el detalle). Solo números y códigos cerrados; nunca texto ni PII. */
  private registrarMetricas(docs: MetricasDocumentoS3[], contexto: Parameters<typeof lineaMetricasLote>[1]): void {
    const salida = this.config.alMedir;
    if (!salida || !docs.length) return;
    try {
      salida(lineaMetricasLote(docs, contexto));
      if (this.config.metricasDetalle) for (const d of docs) salida(lineaMetricasDocumento(d));
    } catch {
      // La instrumentación nunca detiene la evaluación.
    }
  }

  private camposResumen(r: Awaited<ReturnType<EvaluacionS3RepositorioPort['resumenCarpetas']>>): CambiosEjecucion {
    return {
      carpetasEvaluadas: r.evaluadas, estudiantes: r.estudiantes, practicasRelacionadas: r.practicasRelacionadas,
      practicasNoDisponibles: r.practicasNoDisponibles, vinculosExact: r.vinculos.exact, vinculosProbable: r.vinculos.probable,
      vinculosAmbiguous: r.vinculos.ambiguous, vinculosUnmatched: r.vinculos.unmatched, cedulasExact: r.cedulas.exact, cedulasProbable: r.cedulas.probable,
      cedulasAmbiguous: r.cedulas.ambiguous, cedulasUnmatched: r.cedulas.unmatched,
    };
  }

  /** Nivel 3 de UN documento. Devuelve el resultado, o el error de S3 si la falla es de acceso (se devuelve a la cola). */
  private async evaluarDocumento(doc: DocumentoEnCola, md: MetricasDocumentoS3 = metricasVacias(doc.id)): Promise<ResultadoEvaluacionDocumento | ErrorContingenciaS3> {
    const t0 = this.ahora();
    const base: ResultadoEvaluacionDocumento = {
      objetoId: doc.id, carpetaId: doc.carpetaId, estado: 'error', clasificacion: null, formatoReal: null, mime: null, lecturaMetodo: null, lecturaCalidad: null,
      paginas: null, paginasLeidas: null, caracteres: null, confianzaOcr: null, sha256: null, bytesLeidos: 0, duracionMs: 0, errorCodigo: null, datos: null,
      piiCifrada: null, identificacionesHmac: [], titular: false, multiple: false,
    };
    let contenido: Buffer;
    const tS3 = reloj();
    try {
      const l = await this.lector.abrir(doc.clave);
      contenido = await leerTodo(l.cuerpo);
      md.s3Ms = reloj() - tS3;
    } catch (e) {
      md.s3Ms = reloj() - tS3;
      if (e instanceof ErrorContingenciaS3) {
        if (e.codigo === 'no_existe') return { ...base, estado: 'error', errorCodigo: 'S3_NO_EXISTE', duracionMs: this.ahora() - t0 };
        if (e.codigo === 'objeto_demasiado_grande') return { ...base, estado: 'no_soportado', errorCodigo: 'DEMASIADO_GRANDE', duracionMs: this.ahora() - t0 };
        if (e.codigo === 'clave_fuera_de_prefijo') return { ...base, estado: 'error', errorCodigo: 'CLAVE_FUERA_DE_PREFIJO', duracionMs: this.ahora() - t0 };
        return e;
      }
      return { ...base, estado: 'error', errorCodigo: 'LECTURA_S3', duracionMs: this.ahora() - t0 };
    }
    const tHash = reloj();
    const sha256 = createHash('sha256').update(contenido).digest('hex');
    md.hashMs = reloj() - tHash;
    const comun = { ...base, sha256, bytesLeidos: contenido.length };
    try {
      const medicion: MedicionLectura = {
        pdfTextoMs: 0, renderMs: 0, ocrMs: 0, paginasTexto: 0, paginasOcr: 0, ocrIntentos: 0, ocrRotaciones: 0,
        ocrOrientacionReutilizada: 0, ocrPruebasOrientacionReducida: 0, ocrRotacionesEvitadas: 0,
      };
      const tLectura = reloj();
      let lectura: Awaited<ReturnType<EvaluadorContenidoPort['leer']>>;
      try {
        lectura = await this.evaluador!.leer(contenido, doc.extension, medicion);
      } finally {
        md.lecturaLocalMs = reloj() - tLectura;
        Object.assign(md, medicion);
      }
      const tExtraccion = reloj();
      const r = { ...comun, formatoReal: lectura.formatoReal, mime: lectura.mime, lecturaMetodo: lectura.metodo, lecturaCalidad: lectura.calidad, paginas: lectura.paginas,
        paginasLeidas: lectura.paginasLeidas, confianzaOcr: lectura.confianzaOcr };
      if (lectura.estado !== 'leido') {
        return { ...r, estado: lectura.estado, errorCodigo: lectura.motivo, datos: { version: VERSION_EVALUADOR, motivo: lectura.motivo }, duracionMs: this.ahora() - t0 };
      }
      const texto = lectura.texto;
      const norm = normalizarContenido(texto);
      const porNombre: Clasificacion = { tipo: doc.tipoDocumental, metodo: doc.clasificacionMetodo as Clasificacion['metodo'], confianza: doc.clasificacionConfianza as Clasificacion['confianza'], evidencia: [] };
      const eps = clasificarDocumentoEps(texto);
      const arl = clasificarDocumentoArl(texto);
      const metodo = lectura.metodo === 'ocr' ? 'ocr_local' : 'contenido_nativo';
      const clasificacion = porNombre.metodo === 'manual' ? null : clasificarPorContenido(norm, porNombre, metodo, { eps: { tipo: eps.tipo, motivos: eps.motivos }, arl: { tipo: arl.tipo, motivos: arl.motivos } });
      const tipo = clasificacion?.tipo ?? porNombre.tipo;
      let epsDatos: Parameters<typeof extraerDatosEstructurados>[2] = null;
      let epsExtra: Parameters<typeof extraerDatosPorTipo>[2] = null;
      if (tipo === 'certificado_eps') {
        const c = extraerCamposEps(texto, lectura.metodo === 'ocr' ? 'ocr' : 'texto_nativo', lectura.metodo === 'ocr' ? Math.min(CONFIANZA_MAXIMA_OCR, lectura.confianzaOcr ?? 0.5) : CONFIANZA_TEXTO_NATIVO);
        epsDatos = { documento: c.documento_afiliado?.valor ?? null, nombre: c.nombre_afiliado?.valor ?? null, entidad: c.entidad_emisora?.valor ?? null, fecha: c.fecha_expedicion?.valor ?? null };
        epsExtra = { regimen: c.regimen?.valor ?? null, estado: c.estado_afiliacion?.valor ?? null, tipoAfiliado: c.tipo_afiliado?.valor ?? null,
          fechaExpedicion: c.fecha_expedicion?.valor ?? null };
      }
      const arlFecha = tipo === 'certificado_arl' ? analizarCertificadoArl(texto, { documentoEstudiante: null, nitEmpresa: null }).fechaAfiliacion : null;
      const porTipo = extraerDatosPorTipo(norm, tipo, epsExtra, arlFecha);
      const datos = extraerDatosEstructurados(norm, tipo, epsDatos, arlFecha);
      const candidatos: CandidatoIdentificacion[] = this.cifrador ? datos.candidatos : [];
      const pii = this.cifrador && (candidatos.length || datos.nombreTitular || datos.nits.length || porTipo.privados.empresa)
        ? this.cifrador.cifrar({ candidatos: candidatos.map((c) => ({ numero: c.numero, tipo: c.tipo, origen: c.origen })), nombre: datos.nombreTitular, nits: datos.nits,
          empresa: porTipo.privados.empresa })
        : null;
      const procesado: ResultadoEvaluacionDocumento = {
        ...r, estado: 'procesado', clasificacion, caracteres: texto.length, duracionMs: this.ahora() - t0, piiCifrada: pii,
        identificacionesHmac: candidatos.map((c) => this.cifrador!.hmacIdentificacion(c.numero)),
        // Un afiliado BENEFICIARIO no es titular: el número puede ser el del cotizante (nunca identidad principal automática).
        titular: candidatos.some((c) => c.titular) && !(tipo === 'certificado_eps' && /^BENEFICIARI/i.test(String(porTipo.publicos['tipoAfiliado'] ?? ''))),
        multiple: candidatos.length > 1,
        // Datos estructurados NO personales: nunca texto, números de identificación ni nombres.
        datos: { version: VERSION_EVALUADOR, ...porTipo.publicos, eps: datos.eps, arl: datos.arl,
          fechas: [...new Set([...datos.fechas, ...((porTipo.publicos.fechas as string[] | null) ?? [])])].slice(0, 6), indicadores: datos.indicadores,
          identificaciones: candidatos.length, nits: datos.nits.length, clasificacionEps: eps.tipo, clasificacionArl: arl.tipo },
      };
      md.extraccionMs = reloj() - tExtraccion;
      return procesado;
    } catch {
      return { ...comun, estado: 'error', errorCodigo: 'LECTURA_LOCAL', duracionMs: this.ahora() - t0 };
    }
  }

  /** Recalcula la identidad de las carpetas indicadas a partir de la evidencia de sus documentos (regla de confianza). */
  private async actualizarIdentidades(carpetaIds: string[]): Promise<void> {
    if (!carpetaIds.length || !this.cifrador) return;
    const evidencias = await this.repo.evidenciasIdentidad(carpetaIds);
    const guardar: IdentidadParaGuardar[] = [];
    for (const c of evidencias) {
      if (c.identidadMetodo === 'manual' || c.identidadMetodo === 'fuente_institucional') continue;
      const decision = decidirIdentidad(c.evidencias);
      let cedulaCifrada: Buffer | null = null;
      let nombreCifrado: Buffer | null = null;
      if (decision.numeroHmac && (decision.estado === 'exact' || decision.estado === 'probable')) {
        for (const e of c.evidencias.filter((x) => x.numeroHmac === decision.numeroHmac && x.piiCifrada)) {
          const pii = this.cifrador.descifrar<{ candidatos: { numero: string }[]; nombre: string | null }>(e.piiCifrada!);
          const numero = pii.candidatos.find((x) => this.cifrador!.hmacIdentificacion(x.numero) === decision.numeroHmac)?.numero;
          if (numero && !cedulaCifrada) cedulaCifrada = this.cifrador.cifrar(numero);
          if (pii.nombre && e.titular && !nombreCifrado) nombreCifrado = this.cifrador.cifrar(pii.nombre);
        }
      }
      const valida = cedulaCifrada !== null;
      guardar.push({
        carpetaId: c.carpetaId, estado: valida || decision.estado === 'ambiguous' || decision.estado === 'unmatched' ? decision.estado : 'unmatched',
        metodo: decision.estado === 'unmatched' ? null : 'contenido_documentos', evidencia: decision.evidencia, objetos: valida ? decision.objetos : [],
        cedulaCifrada: valida ? cedulaCifrada : null, cedulaHmac: valida ? decision.numeroHmac : null, nombreCifrado: valida ? nombreCifrado : null,
      });
    }
    await this.repo.guardarIdentidades(guardar);
  }

  // Etapa 3 · Resolviendo estudiantes y prácticas
  private async pasoResolver(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    const lote = await this.repo.carpetasDeEjecucion(ej.id, ej.vinculoCursor, this.config.loteVinculo);
    if (lote.length === 0) {
      const x = await this.repo.consolidarIdentidadesPorEstudiante(ej.id);
      const r = await this.repo.resumenCarpetas(ej.id);
      return this.cerrar(ej, dueno, t0, {
        ...this.camposResumen(r), estado: 'validando', etapa: 'validando', segundosEtapa: 0, validacionCursor: null,
        mensaje: `Identidades: ${r.cedulas.exact} exactas, ${r.cedulas.probable} probables (${x.heredadas} heredadas de otra práctica del estudiante; ${x.contradicciones} en contradicción). Validando reglas institucionales…`,
      });
    }
    this.mapaPracticas = null; // el histórico pudo publicarse de nuevo: se relee una vez por resolución
    const mapa = await this.practicas();
    const vinculos = lote.map((c) => ({ carpetaId: c.id, vinculo: decidirVinculo(c.identificador, mapa.get(c.identificador) ?? []) }));
    if (!(await this.repo.registrarVinculos(ej.id, dueno, vinculos, { ...this.tiempos(ej, t0), vinculoCursor: lote[lote.length - 1].identificador,
      mensaje: 'Resolviendo estudiantes, prácticas e identidades…' }, this.config.segundosArriendo))) return 'detenido';
    await this.actualizarIdentidades(lote.map((c) => c.id));
    this.mapaPracticas = mapa;
    return 'continuar';
  }

  /** Métricas de validación (conteos por estado en la ejecución). */
  private async camposValidacion(ejecucionId: string): Promise<CambiosEjecucion> {
    const v = await this.repo.resumenValidacion(ejecucionId);
    return {
      validacionesTerminales: v.cumple + v.no_cumple + v.requiere_revision + v.no_aplica + v.no_evaluable + v.error, valCumple: v.cumple,
      valNoCumple: v.no_cumple, valRequiereRevision: v.requiere_revision, valNoAplica: v.no_aplica, valNoEvaluable: v.no_evaluable, valError: v.error,
    };
  }

  /**
   * Valida (reglas institucionales, §7.39) los documentos con procesamiento TERMINAL de las carpetas indicadas, con sus
   * datos ya persistidos: no descarga nada. Un error de una carpeta no detiene las demás (queda `error` de validación).
   */
  async validarCarpetas(carpetaIds: string[]): Promise<number> {
    if (!carpetaIds.length) return 0;
    this.diasEps ??= await this.repo.diasVigenciaEps();
    const resultados: ResultadoValidacionParaGuardar[] = [];
    for (const c of await this.repo.datosParaValidar(carpetaIds)) {
      for (const doc of c.documentos) {
        try {
          // Con datos recuperados por IA (§7.41) solo si el documento era no_evaluable; nunca queda «cumple» ni «no_cumple».
          const r = validarConRescate(doc, { practica: c.practica, identidad: c.identidad, diasVigenciaEps: this.diasEps });
          resultados.push({ objetoId: doc.id, estado: r.estado, reglas: r.reglas });
        } catch {
          resultados.push({ objetoId: doc.id, estado: 'error', reglas: [] });
        }
      }
    }
    await this.repo.guardarValidaciones(resultados, VERSION_VALIDACION);
    return resultados.length;
  }

  /** Validación puntual de lo ya procesado de una ejecución (p. ej. mientras está pausada). Solo escribe validación. */
  async validarProcesados(ejecucionId: string, alAvanzar?: (carpetas: number, documentos: number) => void): Promise<number> {
    let cursor: string | null = null;
    let carpetas = 0;
    let documentos = 0;
    for (;;) {
      const lote = await this.repo.carpetasDeEjecucion(ejecucionId, cursor, 1000);
      if (!lote.length) break;
      documentos += await this.validarCarpetas(lote.map((c) => c.id));
      carpetas += lote.length;
      cursor = lote[lote.length - 1].identificador;
      alAvanzar?.(carpetas, documentos);
    }
    return documentos;
  }

  // Etapa 4 · Validando reglas institucionales (pasada completa con la identidad ya consolidada)
  private async pasoValidar(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    const lote = await this.repo.carpetasDeEjecucion(ej.id, ej.validacionCursor, 300);
    if (lote.length === 0) {
      return this.cerrar(ej, dueno, t0, { ...(await this.camposValidacion(ej.id)), estado: 'consolidando', etapa: 'consolidando', segundosEtapa: 0,
        clasificacionCursor: null, mensaje: 'Validación completa. Consolidando resultados…' });
    }
    await this.validarCarpetas(lote.map((c) => c.id));
    const cambios: CambiosEjecucion = { validacionCursor: lote[lote.length - 1].identificador, mensaje: 'Validando reglas institucionales…' };
    if (this.ahora() - this.ultimoResumen > RESUMEN_CADA_MS) {
      Object.assign(cambios, await this.camposValidacion(ej.id));
      this.ultimoResumen = this.ahora();
    }
    return this.cerrar(ej, dueno, t0, cambios);
  }

  // Etapa 5 · Consolidando resultados
  private async pasoConsolidar(ej: EjecucionEvaluacion, dueno: string, t0: number): Promise<ResultadoPaso> {
    const ultimo = await this.repo.propagarPractica(ej.id, ej.clasificacionCursor, this.config.lotePropagacion);
    if (ultimo) return this.cerrar(ej, dueno, t0, { clasificacionCursor: ultimo, mensaje: 'Consolidando documento → práctica por carpeta…' });
    // Barrera de completado: ningún objeto puede quedar fuera de un estado terminal (p. ej. reintentos encolados entre tanto).
    const noTerminales = await this.repo.pendientesDeContenido(ej.id);
    if (noTerminales > 0) {
      return this.cerrar(ej, dueno, t0, { estado: 'evaluando', etapa: 'evaluando', clasificacionCursor: null,
        mensaje: `Quedan ${noTerminales} documento(s) sin procesamiento terminal: vuelven a procesarse antes de completar` });
    }
    const sinValidar = await this.repo.pendientesDeValidacion(ej.id);
    if (sinValidar > 0) {
      return this.cerrar(ej, dueno, t0, { estado: 'validando', etapa: 'validando', validacionCursor: null, clasificacionCursor: null,
        mensaje: `Quedan ${sinValidar} documento(s) sin validación terminal: se validan antes de completar` });
    }
    let nota = '';
    if (ej.alcance === 'completo') {
      const r = await this.repo.reconciliar(ej.id, ej.bucket);
      nota = ` Reconciliación: ${r.objetosNoObservados} documentos y ${r.carpetasNoObservadas} carpetas ya no observados (marcados, no borrados).`;
    }
    const r = await this.repo.resumenCarpetas(ej.id);
    const ok = await this.repo.guardar(ej.id, dueno, {
      ...this.tiempos(ej, t0), ...this.camposResumen(r), ...(await this.camposValidacion(ej.id)), estado: 'completado', finalizadoEn: new Date(this.ahora()),
      mensaje: `Completada: ${ej.documentosEvaluados} documentos evaluados en ${r.carpetas} carpetas; ${r.cedulas.exact} cédulas exactas.${nota}`,
    }, this.config.segundosArriendo);
    if (ok) await this.repo.liberarArriendo(ej.id, dueno);
    return 'detenido';
  }
}

/** Métricas de un lote o micro-lote de contenido. `fallasS3`: documentos devueltos a la cola por S3 no disponible (GET intentado). */
function metricasDeLote(resultados: ResultadoEvaluacionDocumento[], fallasS3: number, erroresAws: number): MetricasLote {
  return {
    evaluados: resultados.length, contenido: resultados.filter((r) => r.lecturaMetodo !== null && r.estado === 'procesado').length,
    ocr: resultados.filter((r) => r.lecturaMetodo === 'ocr').length, noSoportados: resultados.filter((r) => r.estado === 'no_soportado').length,
    ilegibles: resultados.filter((r) => r.estado === 'ilegible').length, errores: resultados.filter((r) => r.estado === 'error').length,
    bytesLeidos: resultados.reduce((a, r) => a + r.bytesLeidos, 0), llamadasGet: resultados.filter((r) => r.bytesLeidos > 0 || r.errorCodigo?.startsWith('S3_')).length + fallasS3,
    erroresAws, duracionMs: resultados.reduce((a, r) => a + r.duracionMs, 0), clasificados: 0, noDeterminados: 0,
  };
}

/** Procesa `items` con hasta `limite` tareas a la vez. `seguir` (opcional) se consulta antes de tomar cada elemento. */
export async function enParalelo<T>(items: T[], limite: number, f: (x: T) => Promise<void>, seguir: () => boolean = () => true): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limite, items.length) }, async () => {
    while (i < items.length && seguir()) { const x = items[i++]; await f(x); }
  }));
}

async function leerTodo(r: Readable): Promise<Buffer> {
  const t: Buffer[] = [];
  for await (const x of r) t.push(x as Buffer);
  return Buffer.concat(t);
}

function seudonimo(studentKey: string | null): string | null {
  return studentKey ? `est-${studentKey.slice(0, 12)}` : null;
}

export function vista(e: EjecucionEvaluacion): VistaEjecucion {
  const resto: Partial<EjecucionEvaluacion> = { ...e };
  for (const k of ['conteoToken', 'conteoUltimaClave', 'inventarioToken', 'inventarioUltimaClave', 'conteoUltimaCarpeta', 'carpetaLimite', 'vinculoCursor', 'clasificacionCursor', 'validacionCursor'] as const) {
    delete resto[k];
  }
  // Porcentaje real = documentos evaluados / total descubierto. Indeterminado mientras se descubre.
  const total = e.totalObjetos;
  const porcentaje = total === null ? null : total === 0 ? (e.etapa === 'descubriendo' ? null : 100) : Math.min(100, Math.round((e.documentosEvaluados / total) * 1000) / 10);
  const minutos = e.segundosEvaluacion / 60;
  const conContenido = e.documentosEvaluados - e.documentosNoSoportados;
  return {
    ...(resto as VistaEjecucion), etapaNumero: numeroEtapa(e.etapa), etapasTotal: ETAPAS_VISIBLES, etapaRotulo: ROTULO_ETAPA[e.etapa], porcentaje,
    porcentajeValidacion: total === null ? null : total === 0 ? 100 : Math.min(100, Math.round((e.validacionesTerminales / total) * 1000) / 10),
    documentosPendientes: total === null ? null : Math.max(0, total - e.documentosEvaluados),
    carpetasPorMinuto: minutos > 0.1 ? Math.round((e.carpetasEvaluadas / minutos) * 10) / 10 : null,
    duracionMediaMs: conContenido > 0 && e.duracionEvaluacionMs > 0 ? Math.round(e.duracionEvaluacionMs / Math.max(1, e.documentosContenido + e.documentosIlegibles + e.documentosError)) : null,
  };
}
