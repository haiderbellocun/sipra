import type { VistaEjecucion } from '../../application/use-cases/contingencia-s3/evaluacion-s3.use-case';

/**
 * Reglas de ENTRADA del trabajador compilado de la evaluación documental S3 (`dist/trabajador-evaluacion-s3.js`, §7.40),
 * pensado para un Cloud Run Job. Funciones puras: se prueban sin red, sin base y sin AWS.
 *
 * Qué garantiza antes de abrir una sola conexión:
 *  - solo `SIPRA_AMBIENTE=dev`;
 *  - solo los comandos `trabajar`, `estado`, `reanudar <id>` y `pausar <id>`: nada que cree una ejecución
 *    (`completo`, `prueba`) ni que repita el descubrimiento;
 *  - una base que no sea local exige `CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true`;
 *  - para trabajar: `AWS_S3_CONTINGENCIA_ENABLED=true`, clave PII de 32 bytes y credenciales AWS NO ambiguas
 *    (con `AWS_PROFILE` declarado, el SDK v3 omite `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` del entorno).
 *
 * Los mensajes nombran variables, nunca valores (ni llaves, ni contraseñas, ni la clave PII).
 */

export const BUCKET_EVALUACION_S3 = 'new-docs-practicas';
export const PREFIJO_EVALUACION_S3 = 'docs/';

export type ComandoTrabajadorS3 = 'trabajar' | 'estado' | 'reanudar' | 'pausar';
const COMANDOS: readonly ComandoTrabajadorS3[] = ['trabajar', 'estado', 'reanudar', 'pausar'];
/** Crean una ejecución nueva o un descubrimiento (ListObjectsV2): jamás desde el trabajador compilado. */
const COMANDOS_PROHIBIDOS = ['completo', 'prueba'];
/** Existen en la CLI local, no aquí. */
const COMANDOS_SOLO_CLI_LOCAL = ['cancelar', 'reintentar', 'validar'];

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class EntradaTrabajadorInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'EntradaTrabajadorInvalida';
  }
}

export interface EntradaTrabajadorS3 {
  comando: ComandoTrabajadorS3;
  ejecucionId: string | null;
  /** `trabajar` y `reanudar` procesan documentos (S3 + lectura local); `estado` y `pausar` solo tocan la base. */
  trabaja: boolean;
  baseRemota: boolean;
  region: string;
  clavePii: string | null;
  concurrencia: number;
  ocrConcurrencia: number;
  ocrMaxPaginas: number;
  memoriaMaxMb: number;
  maxObjetoBytes: number;
}

type Entorno = Record<string, string | undefined>;

const valor = (env: Entorno, k: string): string => (env[k] ?? '').trim();

function entero(env: Entorno, k: string, defecto: number, min: number, max: number): number {
  const v = valor(env, k);
  if (v === '') return defecto;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new EntradaTrabajadorInvalida(`${k} debe ser un entero entre ${min} y ${max}`);
  return n;
}

/** ¿La conexión que armará `opcionesDataSource()` apunta a esta misma máquina? (socket de Cloud SQL = remota) */
export function baseEsLocal(env: Entorno): boolean {
  if (valor(env, 'DB_SOCKET_PATH')) return false;
  const url = valor(env, 'DB_URL');
  if (url) {
    try {
      return HOSTS_LOCALES.has(new URL(url).hostname);
    } catch {
      return false;
    }
  }
  return HOSTS_LOCALES.has(valor(env, 'DB_HOST') || 'localhost');
}

export function interpretarEntrada(argv: readonly string[], env: Entorno): EntradaTrabajadorS3 {
  if (valor(env, 'SIPRA_AMBIENTE') !== 'dev') {
    throw new EntradaTrabajadorInvalida('El trabajador de la evaluación S3 solo corre con SIPRA_AMBIENTE=dev');
  }

  const [crudo = '', arg, ...sobrantes] = argv;
  if (COMANDOS_PROHIBIDOS.includes(crudo)) {
    throw new EntradaTrabajadorInvalida(`«${crudo}» crearía una ejecución nueva o repetiría el descubrimiento: prohibido en el trabajador compilado`);
  }
  if (COMANDOS_SOLO_CLI_LOCAL.includes(crudo)) {
    throw new EntradaTrabajadorInvalida(`«${crudo}» no está disponible en el trabajador compilado (solo en la CLI local)`);
  }
  if (!COMANDOS.includes(crudo as ComandoTrabajadorS3)) {
    throw new EntradaTrabajadorInvalida(`Comando no admitido. Use: ${COMANDOS.join(', ')}`);
  }
  const comando = crudo as ComandoTrabajadorS3;
  const conId = comando === 'reanudar' || comando === 'pausar';
  if (conId && !UUID.test(arg ?? '')) throw new EntradaTrabajadorInvalida(`«${comando}» exige el id (UUID) de la ejecución`);
  if ((!conId && arg !== undefined) || sobrantes.length) throw new EntradaTrabajadorInvalida(`«${comando}» no admite argumentos adicionales`);

  const baseRemota = !baseEsLocal(env);
  if (baseRemota && valor(env, 'CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA') !== 'true') {
    throw new EntradaTrabajadorInvalida('La base no es local: confirme con CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true');
  }

  const bucket = valor(env, 'AWS_S3_NEW_BUCKET');
  if (bucket && bucket !== BUCKET_EVALUACION_S3) throw new EntradaTrabajadorInvalida(`AWS_S3_NEW_BUCKET solo admite ${BUCKET_EVALUACION_S3}`);
  const prefijo = valor(env, 'AWS_S3_NEW_PREFIX');
  if (prefijo && prefijo !== PREFIJO_EVALUACION_S3) throw new EntradaTrabajadorInvalida(`AWS_S3_NEW_PREFIX solo admite ${PREFIJO_EVALUACION_S3}`);
  const region = valor(env, 'AWS_S3_REGION') || 'us-east-1';
  if (!/^[a-z]{2}(-gov)?-[a-z]+-\d$/.test(region)) throw new EntradaTrabajadorInvalida('AWS_S3_REGION no es una región válida (p. ej. us-east-1)');

  const trabaja = comando === 'trabajar' || comando === 'reanudar';
  let clavePii: string | null = valor(env, 'CONTINGENCIA_S3_CLAVE_PII') || null;
  if (trabaja) {
    if (valor(env, 'AWS_S3_CONTINGENCIA_ENABLED') !== 'true') {
      throw new EntradaTrabajadorInvalida('Para procesar documentos declare AWS_S3_CONTINGENCIA_ENABLED=true (solo dev)');
    }
    if (!clavePii) throw new EntradaTrabajadorInvalida('Falta CONTINGENCIA_S3_CLAVE_PII: la identidad se guarda cifrada');
    if (valor(env, 'AWS_PROFILE') && (valor(env, 'AWS_ACCESS_KEY_ID') || valor(env, 'AWS_SECRET_ACCESS_KEY'))) {
      throw new EntradaTrabajadorInvalida(
        'AWS_PROFILE y AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY a la vez: con un perfil declarado el SDK ignora las llaves del entorno. Declare solo una fuente',
      );
    }
  }
  if (clavePii && Buffer.from(clavePii, 'base64').length !== 32) {
    throw new EntradaTrabajadorInvalida('CONTINGENCIA_S3_CLAVE_PII debe ser una clave de 32 bytes en base64');
  }
  if (!trabaja) clavePii = null; // estado y pausar no descifran nada

  return {
    comando, ejecucionId: conId ? arg : null, trabaja, baseRemota, region, clavePii,
    concurrencia: entero(env, 'CONTINGENCIA_S3_CONCURRENCIA', 4, 1, 8),
    ocrConcurrencia: entero(env, 'CONTINGENCIA_S3_OCR_CONCURRENCIA', 2, 1, 4),
    ocrMaxPaginas: entero(env, 'CONTINGENCIA_S3_OCR_MAX_PAGINAS', 2, 1, 10),
    memoriaMaxMb: entero(env, 'CONTINGENCIA_S3_MEMORIA_MAX_MB', 1536, 256, 16_384),
    maxObjetoBytes: entero(env, 'S3_CONTINGENCIA_MAX_OBJECT_MB', 50, 1, 500) * 1048576,
  };
}

/**
 * ¿Continuar esta ejecución exigiría listar S3 (ListObjectsV2 → `s3:ListBucket`)? El trabajador de la nube solo tiene
 * `s3:GetObject`: únicamente sigue ejecuciones cuyo inventario ya terminó (cola de contenido, resolución, validación).
 */
export function exigeListado(e: { estado: string; listadoTerminado: boolean } | null): boolean {
  return e !== null && !['completado', 'cancelado'].includes(e.estado) && !e.listadoTerminado;
}

/** Una línea de cifras y estados: nunca keys, nombres de archivo, cédulas, texto ni credenciales. */
export function resumenEjecucion(v: VistaEjecucion | null, rssMb: number): string {
  if (v === null) return 'sin ejecuciones';
  return [
    `id=${v.id}`, `estado=${v.estado}`, `etapa=${v.etapaNumero}/${v.etapasTotal}`, `descubiertos=${v.totalObjetos ?? v.objetosContados}`,
    `evaluados=${v.documentosEvaluados}`, `porcentaje=${v.porcentaje ?? '—'}`, `contenido=${v.documentosContenido}`, `ocr=${v.documentosOcr}`,
    `no_soportados=${v.documentosNoSoportados}`, `ilegibles=${v.documentosIlegibles}`, `errores_doc=${v.documentosError}`,
    `cedulas(exact/prob/amb)=${v.cedulasExact}/${v.cedulasProbable}/${v.cedulasAmbiguous}`, `list=${v.llamadasList}`, `get=${v.llamadasGet}`,
    `gb_leidos=${(v.bytesLeidos / 1073741824).toFixed(2)}`, `err_aws=${v.erroresAws}`, `doc/min=${v.objetosPorMinuto ?? '—'}`,
    `validados=${v.validacionesTerminales}`, `val_pct=${v.porcentajeValidacion ?? '—'}`,
    `val(cumple/no/rev/na/ne)=${v.valCumple}/${v.valNoCumple}/${v.valRequiereRevision}/${v.valNoAplica}/${v.valNoEvaluable}`,
    `seg=${v.segundosActivos}`, `rss_mb=${rssMb}`,
  ].join(' ');
}
