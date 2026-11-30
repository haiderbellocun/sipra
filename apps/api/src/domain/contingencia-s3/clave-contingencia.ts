import { createHash } from 'node:crypto';

/**
 * Contingencia documental del SGP en Amazon S3 (SOLO LECTURA): reglas puras de acceso.
 *
 * La key de un objeto es un DATO PERSONAL potencial (los nombres de archivo del SGP llevan nombres y cédulas). Por eso:
 *  - nunca se normaliza, recorta ni recompone: se usa tal cual la devolvió S3 (tildes, ñ, espacios y NFC/NFD incluidos);
 *  - nunca se registra en logs ni en mensajes de error: en su lugar va `hashClaveObjeto` (SHA-256).
 *
 * Defensa en profundidad: además de la política IAM, la aplicación rechaza toda key fuera del prefijo permitido.
 */

export type CodigoErrorContingenciaS3 =
  | 'deshabilitada'
  | 'clave_fuera_de_prefijo'
  | 'no_existe'
  | 'acceso_denegado'
  | 'sin_credenciales'
  | 'objeto_demasiado_grande'
  | 'error_aws';

/** Error de la contingencia S3. Su mensaje NUNCA contiene la key, el contenido ni credenciales: solo códigos. */
export class ErrorContingenciaS3 extends Error {
  constructor(
    readonly codigo: CodigoErrorContingenciaS3,
    readonly detalle: { claveHash?: string; codigoAws?: string; estadoHttp?: number; bytes?: number; limiteBytes?: number } = {},
  ) {
    const partes = [
      detalle.claveHash ? `objeto ${detalle.claveHash.slice(0, 16)}` : null,
      detalle.codigoAws ? `aws ${detalle.codigoAws}` : null,
      detalle.estadoHttp ? `http ${detalle.estadoHttp}` : null,
      detalle.bytes !== undefined && detalle.limiteBytes !== undefined ? `${detalle.bytes} > ${detalle.limiteBytes} bytes` : null,
    ].filter(Boolean);
    super(`Contingencia S3: ${codigo}${partes.length ? ` (${partes.join(', ')})` : ''}`);
    this.name = 'ErrorContingenciaS3';
  }
}

/** SHA-256 (hex) de la key EXACTA (bytes UTF-8 sin normalizar): identificador seguro para auditoría y logs. */
export function hashClaveObjeto(clave: string): string {
  return createHash('sha256').update(clave, 'utf8').digest('hex');
}

/** Forma válida de un prefijo de contingencia: segmentos simples terminados en `/` (p. ej. `docs/`). */
const PREFIJO_VALIDO = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/$/;

export function prefijoContingenciaValido(prefijo: string): boolean {
  return PREFIJO_VALIDO.test(prefijo);
}

// Caracteres de control C0 (incluido el byte nulo) y DEL: nunca forman parte de una key legítima del SGP.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function segmentosSeguros(resto: string): boolean {
  if (CONTROL.test(resto) || resto.startsWith('/')) return false;
  return !resto.split('/').some((s) => s === '..' || s === '.');
}

/**
 * Valida (sin modificarla) una key exacta: debe empezar EXACTAMENTE por el prefijo, tener algo después y no contener
 * segmentos `.`/`..`, barras dobles iniciales tras el prefijo ni caracteres de control. Devuelve la misma referencia.
 */
export function validarClaveContingencia(clave: unknown, prefijo: string): string {
  if (typeof clave !== 'string' || !prefijoContingenciaValido(prefijo)) {
    throw new ErrorContingenciaS3('clave_fuera_de_prefijo');
  }
  if (!clave.startsWith(prefijo) || clave.length === prefijo.length || !segmentosSeguros(clave.slice(prefijo.length))) {
    throw new ErrorContingenciaS3('clave_fuera_de_prefijo', { claveHash: hashClaveObjeto(clave) });
  }
  return clave;
}

/** Prefijo de listado = prefijo permitido + subprefijo opcional (validado igual que una key, pero puede quedar vacío). */
export function prefijoDeListado(prefijo: string, subprefijo?: string): string {
  if (!prefijoContingenciaValido(prefijo)) throw new ErrorContingenciaS3('clave_fuera_de_prefijo');
  if (subprefijo === undefined || subprefijo === '') return prefijo;
  if (typeof subprefijo !== 'string' || !segmentosSeguros(subprefijo)) {
    throw new ErrorContingenciaS3('clave_fuera_de_prefijo', { claveHash: hashClaveObjeto(String(subprefijo)) });
  }
  return prefijo + subprefijo;
}

/** Acota `maxKeys` a [1, tope]; S3 nunca devuelve más de 1000 por página. */
export function acotarMaxKeys(pedido: number | undefined, tope: number): number {
  const techo = Math.max(1, Math.min(1000, Math.floor(tope)));
  if (pedido === undefined || !Number.isFinite(pedido)) return techo;
  return Math.max(1, Math.min(techo, Math.floor(pedido)));
}
