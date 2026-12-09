import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { EvaluacionS3UseCase, type ConfiguracionEvaluacionS3 } from '../src/application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { clasificarPorNombre } from '../src/domain/contingencia-s3/evaluacion-s3';
import type {
  CambiosEjecucion, DocumentoEnCola, EjecucionEvaluacion, EvaluacionS3RepositorioPort, EvaluadorContenidoPort, MetricasLote, MicroLoteContenido,
  ResultadoEvaluacionDocumento,
} from '../src/domain/ports/out/evaluacion-s3.port';
import { RegistroContinuoInconsistente } from '../src/domain/ports/out/evaluacion-s3.port';
import { CifradorPiiS3 } from '../src/infrastructure/contingencia-s3/cifrador-pii-s3';

/**
 * Soporte EN MEMORIA de la cola de contenido de la evaluación S3 (pruebas y benchmark): repositorio con arriendo,
 * S3 falso de solo lectura (cuenta cualquier intento de listar) y cifrador con clave SINTÉTICA. Sin red, sin base, sin AWS.
 */

export const CLAVE_PII_SINTETICA = Buffer.alloc(32, 7).toString('base64');
export const DUENO = 'trabajador-prueba';
export const ID_EJECUCION = '00000000-0000-4000-8000-000000000001';

export interface ObjetoMemoria {
  id: string;
  carpetaId: string;
  clave: string;
  nombre: string;
  extension: string | null;
  contenido: Buffer;
  estado: string;
  intentos: number;
  tipoDocumental: string;
  clasificacionMetodo: string;
  clasificacionConfianza: string;
}

const TERMINALES = new Set(['procesado', 'no_soportado', 'ilegible', 'error']);

export class RepoEvaluacionMemoria {
  readonly objetos = new Map<string, ObjetoMemoria>();
  readonly resultados = new Map<string, ResultadoEvaluacionDocumento>();
  readonly guardados: Array<{ dueno: string; cambios: CambiosEjecucion; segundos: number; en: number }> = [];
  readonly registros: Array<{ resultados: number; metricas: MetricasLote; cambios: CambiosEjecucion }> = [];
  readonly reencolarObsoletosVersiones: string[] = [];
  tomados: number[] = [];
  readonly microLotes: Array<{ resultados: number; devolver: number; reintentar: number }> = [];
  /** Cuántas veces se contó cada documento como evaluado: debe ser 1 (detecta conteos dobles). */
  readonly vecesContado = new Map<string, number>();
  /** Lo que devuelve `obtener` (pausa o cancelación solicitadas durante la cola continua). */
  control: Partial<EjecucionEvaluacion> = {};
  /** Recuperaciones de «leyendo» (la cola continua no debe recuperar con documentos en proceso). */
  recuperaciones = 0;
  dueno = DUENO;

  agregar(o: { nombre: string; extension: string | null; contenido: Buffer; carpeta?: string }): ObjetoMemoria {
    const carpeta = o.carpeta ?? createHash('md5').update(o.nombre).digest('hex');
    const c = clasificarPorNombre(o.nombre, o.extension);
    const obj: ObjetoMemoria = {
      id: randomUUID(), carpetaId: randomUUID(), clave: `docs/${carpeta}/${o.nombre}`, nombre: o.nombre, extension: o.extension, contenido: o.contenido,
      estado: 'pendiente_contenido', intentos: 0, tipoDocumental: c.tipo, clasificacionMetodo: c.metodo, clasificacionConfianza: c.confianza,
    };
    this.objetos.set(obj.id, obj);
    return obj;
  }

  estados(): Record<string, number> {
    const r: Record<string, number> = {};
    for (const o of this.objetos.values()) r[o.estado] = (r[o.estado] ?? 0) + 1;
    return r;
  }

  // ── Puerto (solo lo que usa la cola de contenido) ─────────────────────
  async tomarDocumentos(_e: string, n: number): Promise<DocumentoEnCola[]> {
    this.tomados.push(n);
    const libres = [...this.objetos.values()].filter((o) => o.estado === 'pendiente_contenido').slice(0, n);
    return libres.map((o) => {
      o.estado = 'leyendo';
      o.intentos += 1;
      return {
        id: o.id, carpetaId: o.carpetaId, clave: o.clave, nombre: o.nombre, extension: o.extension, tamano: o.contenido.length, tipoDocumental: o.tipoDocumental,
        clasificacionMetodo: o.clasificacionMetodo, clasificacionConfianza: o.clasificacionConfianza, intentos: o.intentos,
      };
    });
  }

  async registrarEvaluaciones(_id: string, dueno: string, rs: ResultadoEvaluacionDocumento[], metricas: MetricasLote, cambios: CambiosEjecucion): Promise<boolean> {
    if (dueno !== this.dueno) return false;
    for (const r of rs) {
      this.objetos.get(r.objetoId)!.estado = r.estado;
      this.resultados.set(r.objetoId, r);
      this.vecesContado.set(r.objetoId, (this.vecesContado.get(r.objetoId) ?? 0) + 1);
    }
    this.registros.push({ resultados: rs.length, metricas, cambios });
    return true;
  }

  /** P4: micro-lote con las mismas garantías del adaptador (solo documentos «leyendo»; si no, se revierte). */
  async registrarMicroLote(_id: string, dueno: string, lote: MicroLoteContenido, metricas: MetricasLote, cambios: CambiosEjecucion): Promise<boolean> {
    if (dueno !== this.dueno) return false;
    this.microLotes.push({ resultados: lote.resultados.length, devolver: lote.devolver.length, reintentar: lote.reintentar.length });
    const todos = [...lote.resultados.map((r) => r.objetoId), ...lote.devolver, ...lote.reintentar];
    if (todos.some((id) => this.objetos.get(id)?.estado !== 'leyendo')) throw new RegistroContinuoInconsistente();
    for (const r of lote.resultados) {
      this.objetos.get(r.objetoId)!.estado = r.estado;
      this.resultados.set(r.objetoId, r);
      this.vecesContado.set(r.objetoId, (this.vecesContado.get(r.objetoId) ?? 0) + 1);
    }
    for (const id of lote.devolver) { const o = this.objetos.get(id)!; o.estado = 'pendiente_contenido'; o.intentos = Math.max(0, o.intentos - 1); }
    for (const id of lote.reintentar) this.objetos.get(id)!.estado = 'pendiente_contenido';
    this.registros.push({ resultados: lote.resultados.length, metricas, cambios });
    return true;
  }

  async obtener(): Promise<EjecucionEvaluacion | null> {
    return ejecucionEvaluando(this.control);
  }

  async guardar(_id: string, dueno: string, cambios: CambiosEjecucion, segundos: number): Promise<boolean> {
    this.guardados.push({ dueno, cambios, segundos, en: Date.now() });
    return dueno === this.dueno;
  }

  async recuperarLecturasInterrumpidas(): Promise<number> {
    this.recuperaciones += 1;
    let n = 0;
    for (const o of this.objetos.values()) if (o.estado === 'leyendo') { o.estado = 'pendiente_contenido'; n += 1; }
    return n;
  }

  async devolverACola(ids: string[]): Promise<void> { for (const id of ids) this.objetos.get(id)!.estado = 'pendiente_contenido'; }
  async reencolar(ids: string[]): Promise<void> { for (const id of ids) this.objetos.get(id)!.estado = 'pendiente_contenido'; }
  async reencolarObsoletos(_id: string, _d: string, version: string): Promise<number> { this.reencolarObsoletosVersiones.push(version); return 0; }
  async pendientesDeContenido(): Promise<number> { return [...this.objetos.values()].filter((o) => !TERMINALES.has(o.estado)).length; }
  async liberarArriendo(): Promise<void> { /* sin efecto en memoria */ }
  async resumenCarpetas() {
    const cero = { exact: 0, probable: 0, ambiguous: 0, unmatched: 0 };
    return { carpetas: 0, evaluadas: 0, estudiantes: 0, practicasRelacionadas: 0, practicasNoDisponibles: 0, vinculos: { ...cero }, cedulas: { ...cero } };
  }
  async resumenValidacion() { return { cumple: 0, no_cumple: 0, requiere_revision: 0, no_aplica: 0, no_evaluable: 0, error: 0, pendiente: 0 }; }
  async evidenciasIdentidad() { return []; }
  async guardarIdentidades() { /* sin efecto */ }
  async datosParaValidar() { return []; }
  async guardarValidaciones() { /* sin efecto */ }
  async diasVigenciaEps() { return 30; }

  comoPuerto(): EvaluacionS3RepositorioPort {
    return this as unknown as EvaluacionS3RepositorioPort;
  }
}

/** S3 falso de solo lectura: GetObject desde memoria; listar está PROHIBIDO en la cola de contenido y se cuenta. */
export class S3Memoria {
  listados = 0;
  aperturas = 0;
  constructor(private readonly repo: RepoEvaluacionMemoria, private readonly demoraMs = 0) {}
  async listar(): Promise<never> {
    this.listados += 1;
    throw new Error('ListObjectsV2 no permitido en la cola de contenido');
  }
  async abrir(clave: string) {
    this.aperturas += 1;
    const o = [...this.repo.objetos.values()].find((x) => x.clave === clave);
    if (!o) throw new Error('no_existe');
    if (this.demoraMs) await new Promise((r) => setTimeout(r, this.demoraMs));
    return { metadatos: { tamano: o.contenido.length }, cuerpo: Readable.from([o.contenido]) };
  }
}

export function ejecucionEvaluando(cambios: Partial<EjecucionEvaluacion> = {}): EjecucionEvaluacion {
  return {
    id: ID_EJECUCION, bucket: 'new-docs-practicas', prefijo: 'docs/', alcance: 'completo', estado: 'evaluando', etapa: 'evaluando', listadoTerminado: true,
    pausaSolicitada: false, cancelacionSolicitada: false, llamadasList: 2144, errores: 0, segundosActivos: 0, segundosEtapa: 0, segundosEvaluacion: 0,
    objetosPorMinuto: null, ...cambios,
  } as EjecucionEvaluacion;
}

export function configuracionContenido(c: Partial<ConfiguracionEvaluacionS3> = {}): ConfiguracionEvaluacionS3 {
  return {
    habilitada: true, trabajadorEnProceso: true, bucket: 'new-docs-practicas', prefijo: 'docs/', tamanoPagina: 1000, loteVinculo: 500, lotePropagacion: 500,
    segundosArriendo: 120, concurrencia: 2, memoriaMaxMb: 1_000_000, maxObjetoBytes: 50 * 1048576, ...c,
  };
}

export function montarCola(evaluador: EvaluadorContenidoPort, c: Partial<ConfiguracionEvaluacionS3> = {}, demoraS3Ms = 0) {
  const repo = new RepoEvaluacionMemoria();
  const s3 = new S3Memoria(repo, demoraS3Ms);
  const cifrador = CifradorPiiS3.desdeBase64(CLAVE_PII_SINTETICA);
  const uc = new EvaluacionS3UseCase(s3 as never, repo.comoPuerto(), evaluador, cifrador, configuracionContenido(c), Date.now, () => 100);
  return { repo, s3, cifrador, uc };
}

/** Procesa toda la cola de contenido con el caso de uso real (lotes, arriendo, métricas) hasta vaciarla. */
export async function vaciarCola(uc: EvaluacionS3UseCase, repo: RepoEvaluacionMemoria, maxPasos = 10_000): Promise<number> {
  let pasos = 0;
  while ((await repo.pendientesDeContenido()) > 0 && pasos < maxPasos) {
    const r = await uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    pasos += 1;
    if (r === 'detenido') break;
  }
  return pasos;
}
