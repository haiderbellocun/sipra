import { Logger } from '@nestjs/common';
import { Readable, Transform } from 'node:stream';
import type {
  GetObjectCommand as TGetObjectCommand, HeadObjectCommand as THeadObjectCommand, ListObjectsV2Command as TListObjectsV2Command,
} from '@aws-sdk/client-s3';
import {
  ErrorContingenciaS3, acotarMaxKeys, hashClaveObjeto, prefijoDeListado, validarClaveContingencia,
} from '../../../domain/contingencia-s3/clave-contingencia';
import type {
  ExistenciaObjetoContingenciaS3, LecturaObjetoContingenciaS3, LectorContingenciaS3Port, MetadatosObjetoContingenciaS3,
  PaginaContingenciaS3,
} from '../../../domain/ports/out/lector-contingencia-s3.port';

/**
 * Lector S3 de la contingencia documental del SGP: SOLO LECTURA (ListObjectsV2, HeadObject, GetObject).
 *
 * Barreras contra una escritura accidental:
 *  1. el puerto no declara ninguna operación de escritura;
 *  2. este adaptador solo importa los tres comandos de lectura;
 *  3. el cliente se envuelve en `ClienteS3SoloLectura`, cuyo `enviar` acepta (en tipos y en ejecución) únicamente esos
 *     tres comandos; cualquier otro lanza antes de salir a la red;
 *  4. la política IAM del perfil/rol es de solo lectura (fuera del código).
 *
 * Credenciales: cadena estándar del AWS SDK v3 (perfil `AWS_PROFILE` en local; rol IAM / identidad federada al
 * desplegar). Nada de llaves en código ni en configuración de la app.
 *
 * Privacidad: los logs llevan bucket, operación, hash de la key (16 hex), bytes, duración, resultado y código AWS. Nunca
 * la key, el contenido, el mensaje de error de AWS ni credenciales.
 */

export interface ConfiguracionContingenciaS3 {
  habilitada: boolean;
  region: string;
  bucket: string;
  prefijo: string;
  maxObjetoBytes: number;
  maxKeys: number;
}

type ComandoLectura = TListObjectsV2Command | THeadObjectCommand | TGetObjectCommand;

/** Cliente restringido: solo acepta los tres comandos de lectura. */
export interface ClienteS3SoloLectura {
  enviar(comando: ComandoLectura): Promise<unknown>;
}

export interface ComandosLecturaS3 {
  ListObjectsV2Command: new (input: { Bucket: string; Prefix: string; MaxKeys: number; ContinuationToken?: string; StartAfter?: string }) => TListObjectsV2Command;
  HeadObjectCommand: new (input: { Bucket: string; Key: string }) => THeadObjectCommand;
  GetObjectCommand: new (input: { Bucket: string; Key: string; Range?: string }) => TGetObjectCommand;
}

export interface FabricaClienteS3 {
  (region: string): Promise<{ cliente: ClienteS3SoloLectura; comandos: ComandosLecturaS3 }>;
}

export interface RegistroContingenciaS3 {
  log(mensaje: string): void;
  warn(mensaje: string): void;
}

/** Fábrica real: carga diferida del SDK (solo si la contingencia está habilitada) y cadena estándar de credenciales. */
export const fabricaClienteS3Real: FabricaClienteS3 = async (region) => {
  const sdk = await import('@aws-sdk/client-s3');
  const s3 = new sdk.S3Client({ region, maxAttempts: 3 });
  const permitidos = [sdk.ListObjectsV2Command, sdk.HeadObjectCommand, sdk.GetObjectCommand] as const;
  return {
    comandos: { ListObjectsV2Command: sdk.ListObjectsV2Command, HeadObjectCommand: sdk.HeadObjectCommand, GetObjectCommand: sdk.GetObjectCommand },
    cliente: {
      enviar: (comando) => {
        if (!permitidos.some((C) => comando instanceof C)) {
          return Promise.reject(new Error('Contingencia S3: solo se permiten ListObjectsV2, HeadObject y GetObject'));
        }
        return s3.send(comando as never);
      },
    },
  };
};

interface ErrorAws { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } }

function clasificar(error: unknown, claveHash?: string): ErrorContingenciaS3 {
  if (error instanceof ErrorContingenciaS3) return error;
  const e = (error ?? {}) as ErrorAws;
  const codigoAws = typeof e.name === 'string' ? e.name.slice(0, 60) : typeof e.Code === 'string' ? e.Code.slice(0, 60) : undefined;
  const estadoHttp = e.$metadata?.httpStatusCode;
  const detalle = { claveHash, codigoAws, estadoHttp };
  if (codigoAws === 'CredentialsProviderError' || codigoAws === 'ExpiredToken' || codigoAws === 'ExpiredTokenException'
    || codigoAws === 'TokenProviderError') {
    return new ErrorContingenciaS3('sin_credenciales', detalle);
  }
  if (estadoHttp === 404 || codigoAws === 'NoSuchKey' || codigoAws === 'NotFound') return new ErrorContingenciaS3('no_existe', detalle);
  if (estadoHttp === 403 || codigoAws === 'AccessDenied' || codigoAws === 'Forbidden') return new ErrorContingenciaS3('acceso_denegado', detalle);
  return new ErrorContingenciaS3('error_aws', detalle);
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const fecha = (v: unknown): Date | null => (v instanceof Date ? v : null);

export class LectorContingenciaS3Adapter implements LectorContingenciaS3Port {
  private clientePromesa: ReturnType<FabricaClienteS3> | null = null;

  constructor(
    private readonly config: ConfiguracionContingenciaS3,
    private readonly fabrica: FabricaClienteS3 = fabricaClienteS3Real,
    private readonly registro: RegistroContingenciaS3 = new Logger('ContingenciaS3'),
  ) {}

  get habilitada(): boolean {
    return this.config.habilitada;
  }

  async listar(opciones: { subprefijo?: string; token?: string; desdeClave?: string; maxKeys?: number } = {}): Promise<PaginaContingenciaS3> {
    const prefijo = prefijoDeListado(this.config.prefijo, opciones.subprefijo);
    const desde = opciones.desdeClave === undefined ? undefined : validarClaveContingencia(opciones.desdeClave, this.config.prefijo);
    const maxKeys = acotarMaxKeys(opciones.maxKeys, this.config.maxKeys);
    return this.operar('ListObjectsV2', undefined, async ({ cliente, comandos }) => {
      const r = (await cliente.enviar(new comandos.ListObjectsV2Command({
        Bucket: this.config.bucket, Prefix: prefijo, MaxKeys: maxKeys, ...(opciones.token ? { ContinuationToken: opciones.token } : {}), ...(desde ? { StartAfter: desde } : {}),
      }))) as { Contents?: { Key?: string; Size?: number; LastModified?: Date; ETag?: string; StorageClass?: string }[];
        IsTruncated?: boolean; NextContinuationToken?: string };
      const objetos: PaginaContingenciaS3['objetos'] = [];
      let descartados = 0;
      for (const o of r.Contents ?? []) {
        // Defensa: un objeto devuelto fuera del prefijo (no debería ocurrir) se descarta, no se expone.
        if (typeof o.Key !== 'string' || !this.dentroDelPrefijo(o.Key)) { descartados += 1; continue; }
        objetos.push({
          clave: o.Key, claveHash: hashClaveObjeto(o.Key), tamano: o.Size ?? 0, ultimaModificacion: fecha(o.LastModified),
          etag: texto(o.ETag), claseAlmacenamiento: texto(o.StorageClass),
        });
      }
      if (descartados) this.registro.warn(`op=ListObjectsV2 bucket=${this.config.bucket} descartados_fuera_de_prefijo=${descartados}`);
      const truncada = r.IsTruncated === true;
      return { resultado: { objetos, siguiente: truncada ? texto(r.NextContinuationToken) : null, truncada }, bytes: objetos.length };
    });
  }

  async metadatos(clave: string): Promise<MetadatosObjetoContingenciaS3> {
    const k = validarClaveContingencia(clave, this.config.prefijo);
    const h = hashClaveObjeto(k);
    return this.operar('HeadObject', h, async ({ cliente, comandos }) => {
      const r = await cliente.enviar(new comandos.HeadObjectCommand({ Bucket: this.config.bucket, Key: k }));
      const m = this.aMetadatos(h, r);
      return { resultado: m, bytes: m.tamano };
    });
  }

  async existe(clave: string): Promise<ExistenciaObjetoContingenciaS3> {
    try {
      return { estado: 'existe', metadatos: await this.metadatos(clave) };
    } catch (e) {
      if (!(e instanceof ErrorContingenciaS3)) throw e;
      if (e.codigo === 'no_existe') return { estado: 'no_existe' };
      if (e.codigo === 'acceso_denegado') return { estado: 'acceso_denegado', codigoAws: e.detalle.codigoAws ?? null };
      if (e.codigo === 'error_aws') return { estado: 'error', codigoAws: e.detalle.codigoAws ?? null, estadoHttp: e.detalle.estadoHttp ?? null };
      throw e; // deshabilitada, fuera de prefijo y sin credenciales no son respuestas sobre el objeto: se propagan.
    }
  }

  async abrir(clave: string, opciones: { rango?: { desde: number; hasta: number } } = {}): Promise<LecturaObjetoContingenciaS3> {
    const k = validarClaveContingencia(clave, this.config.prefijo);
    const h = hashClaveObjeto(k);
    const limite = this.config.maxObjetoBytes;
    const { rango } = opciones;
    if (rango && (!Number.isInteger(rango.desde) || !Number.isInteger(rango.hasta) || rango.desde < 0 || rango.hasta < rango.desde)) {
      throw new ErrorContingenciaS3('error_aws', { claveHash: h, codigoAws: 'RangoInvalido' });
    }
    if (rango && rango.hasta - rango.desde + 1 > limite) {
      throw new ErrorContingenciaS3('objeto_demasiado_grande', { claveHash: h, bytes: rango.hasta - rango.desde + 1, limiteBytes: limite });
    }
    return this.operar('GetObject', h, async ({ cliente, comandos }) => {
      const r = (await cliente.enviar(new comandos.GetObjectCommand({
        Bucket: this.config.bucket, Key: k, ...(rango ? { Range: `bytes=${rango.desde}-${rango.hasta}` } : {}),
      }))) as { Body?: unknown };
      const metadatos = this.aMetadatos(h, r);
      const cuerpo = r.Body;
      if (!(cuerpo instanceof Readable)) {
        throw new ErrorContingenciaS3('error_aws', { claveHash: h, codigoAws: 'CuerpoNoLegible' });
      }
      // Rechazo ANTES de procesar: el tamaño declarado supera el límite → se cierra la conexión sin leer.
      if (metadatos.tamano > limite) {
        cuerpo.destroy();
        throw new ErrorContingenciaS3('objeto_demasiado_grande', { claveHash: h, bytes: metadatos.tamano, limiteBytes: limite });
      }
      return { resultado: { metadatos, cuerpo: this.limitarFlujo(cuerpo, limite, h) }, bytes: metadatos.tamano };
    });
  }

  // ── internos ──────────────────────────────────────────────────────────

  private dentroDelPrefijo(clave: string): boolean {
    try { validarClaveContingencia(clave, this.config.prefijo); return true; } catch { return false; }
  }

  private aMetadatos(claveHash: string, bruto: unknown): MetadatosObjetoContingenciaS3 {
    const r = (bruto ?? {}) as {
      ContentLength?: number; ContentType?: string; LastModified?: Date; ETag?: string; VersionId?: string; StorageClass?: string;
      Metadata?: Record<string, string>;
    };
    return {
      claveHash, tamano: typeof r.ContentLength === 'number' ? r.ContentLength : 0, tipoContenido: texto(r.ContentType),
      ultimaModificacion: fecha(r.LastModified), etag: texto(r.ETag), versionId: texto(r.VersionId),
      claseAlmacenamiento: texto(r.StorageClass), metadatos: { ...(r.Metadata ?? {}) },
    };
  }

  /** Segunda barrera: corta el flujo si entrega más bytes que el límite (p. ej. ContentLength ausente o erróneo). */
  private limitarFlujo(origen: Readable, limite: number, claveHash: string): Readable {
    let leidos = 0;
    const guardia = new Transform({
      transform(trozo: Buffer, _codificacion, listo) {
        leidos += trozo.length;
        if (leidos > limite) {
          listo(new ErrorContingenciaS3('objeto_demasiado_grande', { claveHash, bytes: leidos, limiteBytes: limite }));
          return;
        }
        listo(null, trozo);
      },
    });
    origen.on('error', (e) => guardia.destroy(clasificar(e, claveHash)));
    guardia.on('close', () => { if (!origen.destroyed) origen.destroy(); });
    return origen.pipe(guardia);
  }

  private async operar<T>(
    operacion: 'ListObjectsV2' | 'HeadObject' | 'GetObject',
    claveHash: string | undefined,
    cuerpo: (c: Awaited<ReturnType<FabricaClienteS3>>) => Promise<{ resultado: T; bytes: number }>,
  ): Promise<T> {
    if (!this.config.habilitada) throw new ErrorContingenciaS3('deshabilitada');
    const inicio = Date.now();
    const base = `op=${operacion} bucket=${this.config.bucket}${claveHash ? ` objeto=${claveHash.slice(0, 16)}` : ''}`;
    try {
      this.clientePromesa ??= this.fabrica(this.config.region);
      const { resultado, bytes } = await cuerpo(await this.clientePromesa);
      this.registro.log(`${base} ${operacion === 'ListObjectsV2' ? 'objetos' : 'bytes'}=${bytes} ms=${Date.now() - inicio} resultado=ok`);
      return resultado;
    } catch (e) {
      const error = clasificar(e, claveHash);
      this.registro.warn(`${base} ms=${Date.now() - inicio} resultado=${error.codigo}${error.detalle.codigoAws ? ` aws=${error.detalle.codigoAws}` : ''}`
        + `${error.detalle.estadoHttp ? ` http=${error.detalle.estadoHttp}` : ''}`);
      throw error;
    }
  }
}

/** Configuración desde las variables ya validadas (`configuracion.ts`). */
export function configuracionContingenciaS3(get: (clave: string) => unknown): ConfiguracionContingenciaS3 {
  const mb = Number(get('S3_CONTINGENCIA_MAX_OBJECT_MB') ?? 50);
  const cadena = (k: string, defecto: string): string => { const v = get(k); return typeof v === 'string' ? v : defecto; };
  return {
    habilitada: get('AWS_S3_CONTINGENCIA_ENABLED') === true,
    region: cadena('AWS_S3_REGION', ''),
    bucket: cadena('AWS_S3_NEW_BUCKET', ''),
    prefijo: cadena('AWS_S3_NEW_PREFIX', 'docs/'),
    maxObjetoBytes: Math.floor(mb * 1024 * 1024),
    maxKeys: Number(get('S3_CONTINGENCIA_MAX_KEYS') ?? 1000),
  };
}
