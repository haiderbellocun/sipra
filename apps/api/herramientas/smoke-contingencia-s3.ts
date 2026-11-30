/* eslint-disable no-console */
/**
 * Smoke test REAL y de SOLO LECTURA de la contingencia documental S3 (bucket `new-docs-practicas`, prefijo `docs/`).
 *
 *   AWS_S3_CONTINGENCIA_LIVE_TEST=true AWS_PROFILE=sipra-historico-read npm run s3:contingencia:smoke --workspace=@sipra/api
 *
 * Hace exactamente: resolver credenciales (cadena estándar del SDK; nunca se imprimen) → ListObjectsV2 de máximo 3
 * objetos → HeadObject de uno → GetObject de un rango pequeño (≤ 1 KiB) que se descarta en memoria y se cierra →
 * HeadObject de nuevo para comprobar que ETag, tamaño y fecha no cambiaron. No escribe en S3 ni en disco, no imprime
 * keys (solo su hash), contenido ni credenciales. Sin la variable explícita no hace nada.
 */
import { S3Client } from '@aws-sdk/client-s3';
import { hashClaveObjeto, prefijoContingenciaValido } from '../src/domain/contingencia-s3/clave-contingencia';
import { LectorContingenciaS3Adapter } from '../src/infrastructure/adapters/contingencia-s3/lector-contingencia-s3.adapter';
import { BUCKETS_CONTINGENCIA_S3 } from '../src/infrastructure/config/configuracion';

const BYTES_MUESTRA = 1024;

async function main(): Promise<void> {
  if (process.env.AWS_S3_CONTINGENCIA_LIVE_TEST !== 'true') {
    console.log('Smoke S3 omitido: defina AWS_S3_CONTINGENCIA_LIVE_TEST=true para ejecutarlo (sale a AWS, solo lectura).');
    process.exit(2);
  }
  process.env.AWS_PROFILE ??= 'sipra-historico-read';
  const region = process.env.AWS_S3_REGION ?? 'us-east-1';
  const bucket = process.env.AWS_S3_NEW_BUCKET ?? 'new-docs-practicas';
  const prefijo = process.env.AWS_S3_NEW_PREFIX ?? 'docs/';
  if (!(BUCKETS_CONTINGENCIA_S3 as readonly string[]).includes(bucket)) throw new Error('ABORTADO: bucket no admitido en esta fase');
  if (!prefijoContingenciaValido(prefijo)) throw new Error('ABORTADO: prefijo inválido');

  // 1. Identidad: las credenciales se resuelven por la cadena estándar (perfil local). Solo se comprueba que existan.
  const credenciales = await new S3Client({ region }).config.credentials();
  if (!credenciales.accessKeyId || !credenciales.secretAccessKey) throw new Error('sin credenciales');
  console.log(`AWS identity: OK (perfil ${process.env.AWS_PROFILE}, credenciales ${credenciales.sessionToken ? 'temporales' : 'de larga duración'}; no se imprimen)`);

  const auditoria: string[] = [];
  const lector = new LectorContingenciaS3Adapter(
    { habilitada: true, region, bucket, prefijo, maxObjetoBytes: 50 * 1024 * 1024, maxKeys: 3 },
    undefined,
    { log: (m) => auditoria.push(m), warn: (m) => auditoria.push(m) },
  );

  // 2–3. Acceso al bucket y listado acotado.
  const pagina = await lector.listar({ maxKeys: 3 });
  console.log('Bucket access: OK');
  console.log('ListObjectsV2: OK');
  console.log(`Objects returned: ${pagina.objetos.length}${pagina.truncada ? ' (hay más páginas; no se recorren)' : ''}`);
  const elegido = pagina.objetos.find((o) => o.tamano > 0);
  if (!elegido) throw new Error('ningún objeto con contenido en la primera página');
  console.log(`Objeto de prueba: ${elegido.claveHash.slice(0, 16)} (hash SHA-256 de la key), ${elegido.tamano} bytes`);

  // 4. HeadObject.
  const antes = await lector.metadatos(elegido.clave);
  console.log(`HeadObject: OK (${antes.tipoContenido ?? 'sin tipo'}, ${antes.tamano} bytes)`);

  // 5–6. GetObject de un rango pequeño, consumido en memoria y cerrado.
  const hasta = Math.min(BYTES_MUESTRA, antes.tamano) - 1;
  const lectura = await lector.abrir(elegido.clave, { rango: { desde: 0, hasta } });
  let leidos = 0;
  for await (const trozo of lectura.cuerpo) leidos += (trozo as Buffer).length;
  lectura.cuerpo.destroy();
  console.log(`GetObject: OK (${leidos} bytes leídos en memoria y descartados; stream cerrado)`);

  // 10. Solo lectura: el objeto sigue idéntico.
  const despues = await lector.metadatos(elegido.clave);
  const intacto = despues.etag === antes.etag && despues.tamano === antes.tamano
    && despues.ultimaModificacion?.getTime() === antes.ultimaModificacion?.getTime();
  if (!intacto || leidos !== hasta + 1) throw new Error('verificación de solo lectura fallida');
  const fuga = auditoria.some((l) => pagina.objetos.some((o) => l.includes(o.clave)));
  if (fuga) throw new Error('un log de auditoría contiene una key');
  console.log(`Read-only verification: OK (ETag, tamaño y fecha sin cambios; ${auditoria.length} registros de auditoría sin keys; hash ${hashClaveObjeto(elegido.clave).slice(0, 16)})`);
}

main().catch((e: Error & { codigo?: string }) => {
  console.error(`Smoke S3: FALLA (${e.codigo ?? e.name}${e.codigo ? '' : `: ${e.message.slice(0, 120)}`})`);
  process.exit(1);
});
