/* eslint-disable no-console */
/**
 * Trabajador COMPILADO de la evaluación documental S3 (§7.40) — punto de entrada de un Cloud Run Job (dev):
 *
 *   node --max-old-space-size=3072 dist/trabajador-evaluacion-s3.js trabajar
 *   node dist/trabajador-evaluacion-s3.js reanudar <id>        (primer arranque tras migrar una ejecución pausada)
 *   node dist/trabajador-evaluacion-s3.js estado | pausar <id>
 *   node dist/trabajador-evaluacion-s3.js rescatar-ia <id>     (etapa APARTE de rescate con IA, §7.41; apagada de fábrica)
 *
 * Es el MISMO trabajo que la CLI local (`herramientas/evaluacion-s3.ts`): mismo caso de uso, mismos adaptadores y mismo
 * trabajador con arriendo en PostgreSQL. Por eso conserva su lógica de puntos de control, recuperación e idempotencia:
 * todo el estado vive en `contingencia_s3` y cualquier reinicio, timeout o reintento retoma desde la base.
 *
 * Diferencias deliberadas con la CLI local:
 *  - configuración SOLO desde el entorno (`process.env`); no exige `.env` (la imagen no lo trae);
 *  - la base sale de `opcionesDataSource()` (admite `DB_SOCKET_PATH` de Cloud SQL); si no es local exige
 *    `CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true`;
 *  - no fuerza `AWS_PROFILE`: en Cloud Run las credenciales llegan por `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`
 *    (Secret Manager) y la cadena estándar del SDK las toma del entorno;
 *  - solo `trabajar`, `estado`, `reanudar <id>`, `pausar <id>` y `rescatar-ia <id>`: nunca crea ejecuciones ni repite el
 *    descubrimiento, y no continúa una ejecución cuyo inventario no terminó (exigiría `s3:ListBucket`, que la nube no tiene);
 *  - `rescatar-ia` no avanza la ejecución ni toca su arriendo: solo GetObject de los candidatos, la IA de rescate
 *    protegida y la tabla `contingencia_s3.rescates_ia` (más la revalidación de las carpetas con datos recuperados).
 *
 * Nada de S3 toca el disco: el contenido vive en memoria mientras se lee. Imprime solo cifras y estados.
 */
import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { DataSource, DataSourceOptions } from 'typeorm';
import { interruptoresRescateIa } from './application/services/interruptores-rescate-ia';
import { RescateIaS3UseCase } from './application/use-cases/contingencia-s3/rescate-ia-s3.use-case';
import { LecturaRescateIaSeguraAdapter } from './infrastructure/adapters/ia/lectura-rescate-ia-segura.adapter';
import { ExtraccionOpenAiAdapter } from './infrastructure/adapters/ia/openai.adapter';
import { DecodificadorImagenAdapter } from './infrastructure/adapters/imagen/decodificador.adapter';
import { EvaluacionS3UseCase, SolicitudEvaluacionInvalida } from './application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { ErrorContingenciaS3 } from './domain/contingencia-s3/clave-contingencia';
import { LectorContingenciaS3Adapter } from './infrastructure/adapters/contingencia-s3/lector-contingencia-s3.adapter';
import { LectorDocumentoLocalAdapter } from './infrastructure/adapters/lectura-local/lector-documento-local.adapter';
import { EvaluacionS3PostgresAdapter } from './infrastructure/adapters/persistence/postgres/evaluacion-s3.adapter';
import { CifradorPiiS3 } from './infrastructure/contingencia-s3/cifrador-pii-s3';
import {
  BUCKET_EVALUACION_S3, EntradaTrabajadorInvalida, PREFIJO_EVALUACION_S3, exigeListado, interpretarEntrada, resumenEjecucion, resumenRescate,
} from './infrastructure/contingencia-s3/entrada-trabajador-s3';
import { EvaluadorContenidoS3 } from './infrastructure/contingencia-s3/evaluador-contenido-s3';
import { TrabajadorEvaluacionS3 } from './infrastructure/contingencia-s3/trabajador-evaluacion-s3';
import { opcionesDataSource } from './infrastructure/persistence/postgres/opciones-datasource';

const SEGUNDOS_ARRIENDO = 120;
/** Un reclamo de rescate «en curso» más viejo que esto es de un proceso caído (supera el tiempo máximo de OpenAI con su reintento). */
const SEGUNDOS_ABANDONO_RESCATE = 900;
const rss = (): number => Math.round(process.memoryUsage().rss / 1048576);
const ahora = (): string => new Date().toISOString();

async function principal(): Promise<void> {
  const entrada = interpretarEntrada(process.argv.slice(2), process.env);
  console.log(`${ahora()} trabajador evaluación S3 · comando=${entrada.comando} base=${entrada.baseRemota ? 'remota (confirmada)' : 'local'}`);

  const ds = await new DataSource({ ...opcionesDataSource(), poolSize: 6 } as DataSourceOptions).initialize();
  const repo = new EvaluacionS3PostgresAdapter(ds);
  const lectorS3 = new LectorContingenciaS3Adapter(
    { habilitada: entrada.trabaja, region: entrada.region, bucket: BUCKET_EVALUACION_S3, prefijo: PREFIJO_EVALUACION_S3, maxObjetoBytes: entrada.maxObjetoBytes, maxKeys: 1000 },
    undefined, { log: () => undefined, warn: () => undefined });
  const procesa = entrada.comando === 'trabajar' || entrada.comando === 'reanudar';
  const cifrador = entrada.clavePii ? CifradorPiiS3.desdeBase64(entrada.clavePii) : null;
  // Pools EXPLÍCITOS (P2): trabajadores Tesseract independientes e hilos pdf.js con afinidad por documento. Con 1 y 1 el
  // lector se comporta como el histórico (un motor y un hilo).
  const evaluador = procesa
    ? new EvaluadorContenidoS3(
      new LectorDocumentoLocalAdapter(undefined, {
        ocrTrabajadores: entrada.ocrTrabajadores, pdfTrabajadores: entrada.pdfTrabajadores, ocrAdaptativo: entrada.ocrAdaptativo,
      }),
      { maxPaginasTexto: 10, maxPaginasOcr: entrada.ocrMaxPaginas, ocrConcurrentes: entrada.ocrConcurrencia },
    )
    : null;
  if (procesa) {
    console.log(`${ahora()} lectura · concurrencia=${entrada.concurrencia} ocr_concurrencia=${entrada.ocrConcurrencia} ocr_workers=${entrada.ocrTrabajadores} `
      + `pdf_workers=${entrada.pdfTrabajadores} factor_lote=${entrada.factorLote} metricas_detalle=${entrada.metricasDetalle} ocr_adaptativo=${entrada.ocrAdaptativo} `
      + `cola_continua=${entrada.colaContinua} persistir_cada=${entrada.persistirCada} persistir_ms=${entrada.persistirMs} `
      + `carril_lento=${entrada.carrilLento ? `${entrada.carrilLento.ms}ms/max${entrada.carrilLento.max}` : 'false'}`);
  }
  const uc = new EvaluacionS3UseCase(lectorS3, repo, evaluador, cifrador, {
    habilitada: entrada.trabaja, trabajadorEnProceso: true, bucket: BUCKET_EVALUACION_S3, prefijo: PREFIJO_EVALUACION_S3, tamanoPagina: 1000,
    loteVinculo: 500, lotePropagacion: 500, segundosArriendo: SEGUNDOS_ARRIENDO, concurrencia: entrada.concurrencia,
    memoriaMaxMb: entrada.memoriaMaxMb, maxObjetoBytes: entrada.maxObjetoBytes, factorLote: entrada.factorLote,
    // P1: una línea `metricas_s3` por lote (sin texto ni PII); por documento solo con CONTINGENCIA_S3_METRICAS_DETALLE=true.
    alMedir: (linea) => console.log(`${ahora()} ${linea}`), metricasDetalle: entrada.metricasDetalle,
    // P4/P5 (§7.40.3): apagados de fábrica; con la cola continua apagada el paso es el de lotes con barrera.
    colaContinua: entrada.colaContinua, persistirCada: entrada.persistirCada, persistirMs: entrada.persistirMs, carrilLento: entrada.carrilLento,
  });
  const trabajador = new TrabajadorEvaluacionS3(repo, uc, { habilitado: procesa, segundosArriendo: SEGUNDOS_ARRIENDO, bucket: BUCKET_EVALUACION_S3, autoReanudar: true });

  let cerrando = false;
  const cerrar = async (codigo: number): Promise<never> => {
    if (!cerrando) {
      cerrando = true;
      console.log(`${ahora()} cierre ordenado: termina el lote en curso (cola continua: persiste lo calculado) y libera el arriendo`);
      trabajador.detener();
      await trabajador.onModuleDestroy();
      await evaluador?.cerrar().catch(() => undefined);
      await ds.destroy().catch(() => undefined);
    }
    process.exit(codigo);
  };
  process.on('SIGINT', () => void cerrar(0));
  process.on('SIGTERM', () => void cerrar(0));

  if (entrada.comando === 'estado') {
    console.log(resumenEjecucion((await uc.estado()).ejecucion, rss()));
    return cerrar(0);
  }
  if (entrada.comando === 'pausar') {
    console.log(`pausa solicitada: ${resumenEjecucion(await uc.pausar(entrada.ejecucionId!), rss())}`);
    return cerrar(0);
  }

  if (entrada.comando === 'rescatar-ia') {
    const ej = await repo.obtener(entrada.ejecucionId!);
    if (!ej) throw new EntradaTrabajadorInvalida('La ejecución indicada no existe en esta base');
    if (exigeListado(ej)) throw new EntradaTrabajadorInvalida('La ejecución no terminó su inventario: el rescate solo corre sobre documentos ya evaluados');
    // La configuración sale SOLO del entorno; la IA de rescate protegida vuelve a comprobar política y destino en cada llamada.
    const config = new ConfigService({ ...process.env });
    const ia = new LecturaRescateIaSeguraAdapter(config, new ExtraccionOpenAiAdapter(config, new DecodificadorImagenAdapter()));
    const rescate = new RescateIaS3UseCase(lectorS3, repo, ia, uc, (numero) => cifrador!.hmacIdentificacion(numero), {
      interruptores: interruptoresRescateIa(config), ambiente: process.env.SIPRA_AMBIENTE ?? '', ...entrada.rescate!,
      segundosAbandono: SEGUNDOS_ABANDONO_RESCATE, lote: 50,
    });
    console.log(`${ahora()} rescate IA · inicio list=${ej.llamadasList} ${resumenRescate(await repo.resumenRescates(ej.id))}`);
    const r = await rescate.ejecutar(ej.id, (x) => console.log(`${ahora()} rescate IA · examinados=${x.examinados} reclamados=${x.reclamados} llamadas=${x.llamadas} `
      + `recuperados=${x.recuperados} parciales=${x.parciales} sin_datos=${x.sinDatos} fallidos=${x.fallidos} costo_usd=${x.costoUsd} rss_mb=${rss()}`));
    const fin = await repo.obtener(ej.id);
    console.log(`${ahora()} rescate IA · FINAL detenido_por=${r.detenidoPor ?? 'sin_candidatos'} omitidos=${JSON.stringify(r.omitidos)} `
      + `carpetas_revalidadas=${r.carpetasRevalidadas} list=${fin?.llamadasList} ${resumenRescate(await repo.resumenRescates(ej.id))}`);
    return cerrar(r.detenidoPor === 'sin_saldo' || r.detenidoPor === 'no_autorizado' || r.detenidoPor === 's3_no_disponible' ? 1 : 0);
  }

  // Trabajar o reanudar: solo ejecuciones cuyo inventario terminó (la nube no lista S3).
  const objetivo = entrada.comando === 'reanudar' ? await repo.obtener(entrada.ejecucionId!) : await repo.ultima(BUCKET_EVALUACION_S3);
  if (entrada.comando === 'reanudar' && !objetivo) throw new EntradaTrabajadorInvalida('La ejecución indicada no existe en esta base');
  if (exigeListado(objetivo)) {
    throw new EntradaTrabajadorInvalida('La ejecución no terminó su inventario: continuarla exigiría ListObjectsV2 (s3:ListBucket). No se procesa aquí');
  }
  if (entrada.comando === 'reanudar') console.log(`reanudada: ${resumenEjecucion(await uc.reanudar(entrada.ejecucionId!), rss())}`);

  const latido = setInterval(() => void uc.estado()
    .then((e) => console.log(`${ahora()} ${resumenEjecucion(e.ejecucion, rss())}`))
    .catch((e: Error) => console.log(`${ahora()} base no disponible (${e.name}); se reintenta`)), 60_000);
  // Igual que la CLI local: vivo hasta que la evaluación termine. Pausada espera; con falla transitoria de S3, red o
  // PostgreSQL se reintenta sola. Si apareciera una ejecución que exige listar S3, se detiene (no la procesa).
  let espera = 10_000;
  let codigo = 0;
  for (;;) {
    try {
      const antes = (await uc.estado()).ejecucion;
      if (exigeListado(antes)) {
        console.log(`${ahora()} DETENIDO: la ejecución vigente exige ListObjectsV2 (inventario sin terminar); el trabajador de la nube no la procesa`);
        codigo = 1;
        break;
      }
      await trabajador.despertar();
      const e = (await uc.estado()).ejecucion;
      if (!e || e.estado === 'completado' || e.estado === 'cancelado') break;
      espera = 10_000;
    } catch (e) {
      console.log(`${ahora()} falla transitoria (${(e as Error).name}); reintento en ${espera / 1000} s`);
      espera = Math.min(300_000, espera * 2);
    }
    await new Promise((r) => setTimeout(r, espera));
  }
  clearInterval(latido);
  console.log(`${ahora()} FINAL ${resumenEjecucion((await uc.estado()).ejecucion, rss())}`);
  return cerrar(codigo);
}

principal().catch((e: unknown) => {
  // Solo los mensajes propios (que nombran variables, nunca valores) se imprimen completos; del resto, el tipo o código.
  if (e instanceof EntradaTrabajadorInvalida || e instanceof SolicitudEvaluacionInvalida) console.error(`ERROR ${e.name}: ${e.message}`);
  else if (e instanceof ErrorContingenciaS3) console.error(`ERROR s3_${e.codigo}${e.detalle.codigoAws ? `_${e.detalle.codigoAws}` : ''}`);
  else console.error(`ERROR ${(e as { code?: string }).code ?? (e as Error).name ?? 'desconocido'}`);
  process.exit(1);
});
