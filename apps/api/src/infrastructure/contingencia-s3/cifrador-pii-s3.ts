import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import type { CifradorPiiPort } from '../../domain/ports/out/evaluacion-s3.port';

/**
 * Cifrado de PII de la evaluación documental S3 (§7.38). SIPRA no tenía un servicio institucional de cifrado de PII,
 * así que este módulo lo implementa SOLO para la contingencia, con una clave de entorno SEPARADA
 * (`CONTINGENCIA_S3_CLAVE_PII`: 32 bytes en base64; en GCP vendría de Secret Manager; en local, del `.env`).
 *
 *  - Cifrado: AES-256-GCM (autenticado), IV aleatorio de 12 bytes, AAD fija. Formato: 0x01 | IV | TAG(16) | CIFRADO.
 *  - Búsqueda: HMAC-SHA256 con una subclave distinta (HKDF), sobre `cedula:<número normalizado>`.
 * Ni la clave ni los valores en claro se registran jamás.
 */
const VERSION = 0x01;
const AAD = Buffer.from('sipra:contingencia_s3:pii:v1', 'utf8');

export class ClavePiiAusenteError extends Error {
  constructor(motivo: string) { super(`Clave de PII de la contingencia S3 no disponible: ${motivo}`); this.name = 'ClavePiiAusenteError'; }
}

export class CifradorPiiS3 implements CifradorPiiPort {
  private constructor(private readonly claveCifrado: Buffer, private readonly claveHmac: Buffer) {}

  static desdeBase64(clave: string | undefined): CifradorPiiS3 {
    const s = (clave ?? '').trim();
    if (!s) throw new ClavePiiAusenteError('CONTINGENCIA_S3_CLAVE_PII no está definida');
    const maestra = Buffer.from(s, 'base64');
    if (maestra.length !== 32) throw new ClavePiiAusenteError('CONTINGENCIA_S3_CLAVE_PII debe ser de 32 bytes en base64');
    const derivar = (info: string): Buffer => Buffer.from(hkdfSync('sha256', maestra, Buffer.from('sipra-cs3', 'utf8'), Buffer.from(info, 'utf8'), 32));
    return new CifradorPiiS3(derivar('cifrado-v1'), derivar('hmac-v1'));
  }

  /** Clave nueva aleatoria (para generarla una vez y guardarla como secreto). */
  static nuevaClave(): string {
    return randomBytes(32).toString('base64');
  }

  cifrar(valor: unknown): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.claveCifrado, iv);
    c.setAAD(AAD);
    const cuerpo = Buffer.concat([c.update(Buffer.from(JSON.stringify(valor), 'utf8')), c.final()]);
    return Buffer.concat([Buffer.from([VERSION]), iv, c.getAuthTag(), cuerpo]);
  }

  descifrar<T>(cifrado: Buffer): T {
    if (cifrado.length < 29 || cifrado[0] !== VERSION) throw new Error('PII cifrada con formato desconocido');
    const d = createDecipheriv('aes-256-gcm', this.claveCifrado, cifrado.subarray(1, 13));
    d.setAAD(AAD);
    d.setAuthTag(cifrado.subarray(13, 29));
    const claro = Buffer.concat([d.update(cifrado.subarray(29)), d.final()]);
    return JSON.parse(claro.toString('utf8')) as T;
  }

  hmacIdentificacion(numero: string): string {
    return createHmac('sha256', this.claveHmac).update(`cedula:${numero}`, 'utf8').digest('hex');
  }
}
