/* eslint-disable no-console */
/**
 * CLI y TRABAJADOR estable de la evaluación documental S3 (§7.38). Usa el mismo caso de uso, adaptadores y trabajador que
 * la API; no depende del navegador ni de la API. Solo base LOCAL en dev; S3 solo lectura; lectura de contenido 100 % local.
 *
 *   npm run s3:evaluacion --workspace=@sipra/api -- estado
 *   npm run s3:evaluacion --workspace=@sipra/api -- completo            (crea la evaluación completa y queda trabajando)
 *   npm run s3:evaluacion --workspace=@sipra/api -- prueba 20           (prueba acotada)
 *   npm run s3:evaluacion --workspace=@sipra/api -- trabajar            (retoma lo pendiente; tras reiniciar el PC, esto)
 *   npm run s3:evaluacion --workspace=@sipra/api -- pausar|reanudar|cancelar|reintentar <id>
 *
 * Como trabajador queda vivo mientras la evaluación no termine: si se pausa desde la UI espera; si S3 o la red fallan,
 * se reanuda solo. Imprime solo cifras y estados (nunca keys, nombres de archivo, cédulas ni texto).
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { EvaluacionS3UseCase, VistaEjecucion } from '../src/application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { EvaluacionS3PostgresAdapter } from '../src/infrastructure/adapters/persistence/postgres/evaluacion-s3.adapter';
import { LectorContingenciaS3Adapter } from '../src/infrastructure/adapters/contingencia-s3/lector-contingencia-s3.adapter';
import { LectorDocumentoLocalAdapter } from '../src/infrastructure/adapters/lectura-local/lector-documento-local.adapter';
import { CifradorPiiS3 } from '../src/infrastructure/contingencia-s3/cifrador-pii-s3';
import { EvaluadorContenidoS3 } from '../src/infrastructure/contingencia-s3/evaluador-contenido-s3';
import { TrabajadorEvaluacionS3 } from '../src/infrastructure/contingencia-s3/trabajador-evaluacion-s3';

function entorno(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const l of readFileSync(join(__dirname, '../../../.env'), 'utf8').split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim(); }
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(DB_|AWS_|CONTINGENCIA_S3_|S3_CONTINGENCIA_|SIPRA_AMBIENTE)/.test(k))) as Record<string, string> };
}
const num = (v: string | undefined, d: number): number => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const mb = (): number => Math.round(process.memoryUsage().rss / 1048576);

const resumen = (v: VistaEjecucion | null): string => (v === null ? 'sin ejecuciones' : [
  `id=${v.id}`, `estado=${v.estado}`, `etapa=${v.etapaNumero}/${v.etapasTotal}`, `descubiertos=${v.totalObjetos ?? v.objetosContados}`,
  `registrados=${v.objetosProcesados}`, `evaluados=${v.documentosEvaluados}`, `porcentaje=${v.porcentaje ?? '—'}`, `carpetas=${v.carpetas || v.carpetasContadas}`,
  `contenido=${v.documentosContenido}`, `ocr=${v.documentosOcr}`, `no_soportados=${v.documentosNoSoportados}`, `ilegibles=${v.documentosIlegibles}`,
  `errores_doc=${v.documentosError}`, `estudiantes=${v.estudiantes}`, `cedulas(exact/prob/amb)=${v.cedulasExact}/${v.cedulasProbable}/${v.cedulasAmbiguous}`,
  `practicas_no_disp=${v.practicasNoDisponibles}`, `list=${v.llamadasList}`, `get=${v.llamadasGet}`, `gb_leidos=${(v.bytesLeidos / 1073741824).toFixed(2)}`,
  `err_aws=${v.erroresAws}`, `doc/min=${v.objetosPorMinuto ?? '—'}`, `validados=${v.validacionesTerminales}`, `val_pct=${v.porcentajeValidacion ?? '—'}`,
  `val(cumple/no/rev/na/ne)=${v.valCumple}/${v.valNoCumple}/${v.valRequiereRevision}/${v.valNoAplica}/${v.valNoEvaluable}`, `seg=${v.segundosActivos}`, `rss_mb=${mb()}`,
].join(' '));

async function main(): Promise<void> {
  const [comando = 'estado', arg] = process.argv.slice(2);
  const env = entorno();
  if (env.SIPRA_AMBIENTE !== 'dev') throw new Error('ABORTADO: solo SIPRA_AMBIENTE=dev');
  if (!['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST)) throw new Error('ABORTADO: solo una base local');
  if (env.DB_URL) throw new Error('ABORTADO: DB_URL definida; use DB_* de la base de desarrollo');
  process.env.AWS_PROFILE ??= env.AWS_PROFILE || 'sipra-historico-read';
  const clave = env.CONTINGENCIA_S3_CLAVE_PII;
  const trabaja = ['completo', 'prueba', 'trabajar', 'reanudar', 'reintentar'].includes(comando);
  if (trabaja && !clave) throw new Error('ABORTADO: falta CONTINGENCIA_S3_CLAVE_PII (la identidad se guarda cifrada)');

  const ds = await new DataSource({ type: 'postgres', host: env.DB_HOST, port: Number(env.DB_PORT), username: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, poolSize: 6 }).initialize();
  const repo = new EvaluacionS3PostgresAdapter(ds);
  const lectorS3 = new LectorContingenciaS3Adapter(
    { habilitada: true, region: env.AWS_S3_REGION || 'us-east-1', bucket: 'new-docs-practicas', prefijo: 'docs/', maxObjetoBytes: num(env.S3_CONTINGENCIA_MAX_OBJECT_MB, 50) * 1048576, maxKeys: 1000 },
    undefined, { log: () => undefined, warn: () => undefined });
  const lectorLocal = new LectorDocumentoLocalAdapter();
  const evaluador = new EvaluadorContenidoS3(lectorLocal, {
    maxPaginasTexto: 10, maxPaginasOcr: num(env.CONTINGENCIA_S3_OCR_MAX_PAGINAS, 2), ocrConcurrentes: num(env.CONTINGENCIA_S3_OCR_CONCURRENCIA, 2),
  });
  const uc = new EvaluacionS3UseCase(lectorS3, repo, evaluador, clave ? CifradorPiiS3.desdeBase64(clave) : null, {
    habilitada: true, trabajadorEnProceso: true, bucket: 'new-docs-practicas', prefijo: 'docs/', tamanoPagina: 1000, loteVinculo: 500, lotePropagacion: 500,
    segundosArriendo: 120, concurrencia: num(env.CONTINGENCIA_S3_CONCURRENCIA, 4), memoriaMaxMb: num(env.CONTINGENCIA_S3_MEMORIA_MAX_MB, 1536),
    maxObjetoBytes: num(env.S3_CONTINGENCIA_MAX_OBJECT_MB, 50) * 1048576,
  });
  const trabajador = new TrabajadorEvaluacionS3(repo, uc, { habilitado: true, segundosArriendo: 120, bucket: 'new-docs-practicas', autoReanudar: true });

  let cerrando = false;
  const cerrar = async (codigo: number): Promise<never> => {
    if (!cerrando) {
      cerrando = true;
      console.log(`cierre ordenado: termina el lote en curso y libera el arriendo (${new Date().toISOString()})`);
      trabajador.detener();
      await trabajador.onModuleDestroy();
      await evaluador.cerrar().catch(() => undefined);
      await ds.destroy().catch(() => undefined);
    }
    process.exit(codigo);
  };
  process.on('SIGINT', () => void cerrar(0));
  process.on('SIGTERM', () => void cerrar(0));

  if (comando === 'estado') console.log(resumen((await uc.estado()).ejecucion));
  else if (comando === 'completo') console.log(`creada: ${resumen(await uc.iniciar(null, { alcance: 'completo', confirmacion: 'EVALUAR TODO' }))}`);
  else if (comando === 'prueba') console.log(`creada: ${resumen(await uc.iniciar(null, { alcance: 'prueba', limiteCarpetas: Number(arg) }))}`);
  else if (comando === 'pausar') console.log(resumen(await uc.pausar(arg)));
  else if (comando === 'cancelar') console.log(resumen(await uc.cancelar(arg)));
  else if (comando === 'reanudar') console.log(`reanudada: ${resumen(await uc.reanudar(arg))}`);
  else if (comando === 'reintentar') { const r = await uc.reintentarErrores(arg); console.log(`reencolados=${r.documentos} ${resumen(r.ejecucion)}`); }
  else if (comando === 'validar') {
    // Validación institucional de lo ya PROCESADO (sin descargar nada). Pensado para una ejecución pausada.
    const total = await uc.validarProcesados(arg, (c, d) => { if (c % 20_000 === 0) console.log(`validando: ${c} carpetas, ${d} documentos`); });
    console.log(`validados=${total} resumen=${JSON.stringify(await repo.resumenValidacion(arg))}`);
  }

  if (trabaja) {
    const latido = setInterval(() => void uc.estado()
      .then((e) => console.log(`${new Date().toISOString()} ${resumen(e.ejecucion)}`))
      .catch((e: Error) => console.log(`${new Date().toISOString()} base no disponible (${e.name}); se reintenta`)), 60_000);
    // Vivo hasta que la evaluación termine: pausada espera (se reanuda desde la UI); con falla transitoria de S3, red o
    // PostgreSQL se reintenta sola. Nunca termina por un error: solo cuando la evaluación queda completada o cancelada.
    let espera = 10_000;
    for (;;) {
      try {
        await trabajador.despertar();
        const e = (await uc.estado()).ejecucion;
        if (!e || e.estado === 'completado' || e.estado === 'cancelado') break;
        espera = 10_000;
      } catch (e) {
        console.log(`${new Date().toISOString()} falla transitoria (${(e as Error).name}); reintento en ${espera / 1000} s`);
        espera = Math.min(300_000, espera * 2);
      }
      await new Promise((r) => setTimeout(r, espera));
    }
    clearInterval(latido);
    console.log(`FINAL ${resumen((await uc.estado()).ejecucion)}`);
  }
  await cerrar(0);
}

main().catch((e: Error & { codigo?: string }) => { console.error(`ERROR ${e.codigo ?? e.name}: ${e.message.slice(0, 160)}`); process.exit(1); });
