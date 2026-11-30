import type { Readable } from 'node:stream';

/**
 * Puerto de la contingencia documental del SGP en Amazon S3: SOLO LECTURA por contrato.
 *
 * No existe —ni existirá en este puerto— ninguna operación de escritura (put, delete, copy, multipart, tags, ACL,
 * políticas). Toda key debe estar bajo el prefijo configurado (`AWS_S3_NEW_PREFIX`); fuera de él la operación se
 * rechaza ANTES de llamar a AWS con `ErrorContingenciaS3('clave_fuera_de_prefijo')`.
 *
 * Las keys se pasan EXACTAMENTE como las devolvió `listar`: no se normalizan ni se reconstruyen desde texto mostrado.
 */
export const LECTOR_CONTINGENCIA_S3 = Symbol('LECTOR_CONTINGENCIA_S3');

export interface ObjetoContingenciaS3 {
  /** Key exacta de S3. DATO SENSIBLE: no registrar; para auditoría usar `claveHash`. */
  clave: string;
  claveHash: string;
  tamano: number;
  ultimaModificacion: Date | null;
  etag: string | null;
  claseAlmacenamiento: string | null;
}

export interface PaginaContingenciaS3 {
  objetos: ObjetoContingenciaS3[];
  /** Token opaco de S3 para la página siguiente; `null` si no hay más. */
  siguiente: string | null;
  truncada: boolean;
}

export interface MetadatosObjetoContingenciaS3 {
  claveHash: string;
  tamano: number;
  tipoContenido: string | null;
  ultimaModificacion: Date | null;
  etag: string | null;
  versionId: string | null;
  claseAlmacenamiento: string | null;
  /** Metadatos de usuario (`x-amz-meta-*`) tal como vienen; no se registran. */
  metadatos: Record<string, string>;
}

export type ExistenciaObjetoContingenciaS3 =
  | { estado: 'existe'; metadatos: MetadatosObjetoContingenciaS3 }
  | { estado: 'no_existe' }
  | { estado: 'acceso_denegado'; codigoAws: string | null }
  | { estado: 'error'; codigoAws: string | null; estadoHttp: number | null };

export interface LecturaObjetoContingenciaS3 {
  metadatos: MetadatosObjetoContingenciaS3;
  /**
   * Flujo del contenido. Quien lo recibe DEBE consumirlo o destruirlo (`cuerpo.destroy()`). Se corta con error
   * `objeto_demasiado_grande` si supera el límite aunque S3 haya declarado otro tamaño. Nada se escribe a disco.
   */
  cuerpo: Readable;
}

export interface LectorContingenciaS3Port {
  readonly habilitada: boolean;
  /**
   * Una página de ListObjectsV2. `token` continúa una paginación; `desdeClave` (StartAfter, debe estar bajo el prefijo)
   * es la reanudación de respaldo si el token ya no sirve: S3 devuelve las keys estrictamente posteriores.
   */
  listar(opciones?: { subprefijo?: string; token?: string; desdeClave?: string; maxKeys?: number }): Promise<PaginaContingenciaS3>;
  metadatos(clave: string): Promise<MetadatosObjetoContingenciaS3>;
  existe(clave: string): Promise<ExistenciaObjetoContingenciaS3>;
  /** Lectura bajo demanda (streaming). `rango` lee solo [desde, hasta] bytes (incluidos), p. ej. para un smoke test. */
  abrir(clave: string, opciones?: { rango?: { desde: number; hasta: number } }): Promise<LecturaObjetoContingenciaS3>;
}
