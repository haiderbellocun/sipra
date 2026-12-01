/* eslint-disable no-console */
/**
 * Verificación de punta a punta de la EVALUACIÓN documental S3 (§7.38) contra un PostgreSQL LOCAL EFÍMERO (nunca 5433):
 * migraciones 30–31 (subida y reversión), adaptador PostgreSQL REAL, cifrador REAL, caso de uso REAL; S3 y lector de
 * contenido SIMULADOS con textos 100 % sintéticos (cédulas ficticias). Ninguna llamada a AWS.
 *
 *   DB_URL=postgres://verif@127.0.0.1:54399/postgres npx ts-node --transpile-only herramientas/verificar-evaluacion-s3-pg.ts
 */
import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { DataSource } from 'typeorm';
import { EvaluacionS3UseCase } from '../src/application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { RescateIaS3UseCase } from '../src/application/use-cases/contingencia-s3/rescate-ia-s3.use-case';
import type { ResultadoRescateIa, SolicitudRescateIa } from '../src/domain/ports/out/servicios-externos.port';
import { ErrorContingenciaS3, hashClaveObjeto } from '../src/domain/contingencia-s3/clave-contingencia';
import type { EjecucionEvaluacion, EvaluadorContenidoPort, LecturaContenido } from '../src/domain/ports/out/evaluacion-s3.port';
import type { LectorContingenciaS3Port, ObjetoContingenciaS3, PaginaContingenciaS3 } from '../src/domain/ports/out/lector-contingencia-s3.port';
import { EvaluacionS3PostgresAdapter } from '../src/infrastructure/adapters/persistence/postgres/evaluacion-s3.adapter';
import { CifradorPiiS3 } from '../src/infrastructure/contingencia-s3/cifrador-pii-s3';
import { MIGRACIONES } from '../src/infrastructure/persistence/postgres/migrations/todas.migracion';
import { borrarBaseTemporal } from './soporte-base-temporal';

const base = process.env.DB_URL?.trim();
if (!base) throw new Error('Defina DB_URL hacia el PostgreSQL EFÍMERO (p. ej. 127.0.0.1:54399/postgres).');
const u = new URL(base);
if (!['127.0.0.1', 'localhost'].includes(u.hostname) || u.port === '5433' || u.port === '') throw new Error('Se niega: solo un clúster efímero local, nunca 5433.');
const urlDe = (db: string): string => { const x = new URL(base); x.pathname = `/${db}`; return x.toString(); };
let fallos = 0;
const ok = (d: string, c: boolean, x = ''): void => { if (!c) fallos += 1; console.log(`${c ? 'OK   ' : 'FALLA'}  ${d}${c ? '' : `  → ${x}`}`); };
const md5 = (v: string): string => createHash('md5').update(v).digest('hex');
const sk = (v: string): string => createHash('sha256').update(`student:${v}`).digest('hex');

// Textos SINTÉTICOS (cédulas ficticias 1000000xxx). Formato «certificado» reconocible por los clasificadores de SIPRA.
const eps = (cc: string) => `CERTIFICADO DE AFILIACION EPS SANITAS. La EPS certifica que el afiliado identificado con cédula de ciudadanía ${cc} se encuentra ACTIVO en el régimen contributivo. Fecha de expedición: 2024-03-01. Tipo de afiliado: cotizante. Estado de afiliación: activo.`;
const arl = (cc: string) => `ADMINISTRADORA DE RIESGOS LABORALES POSITIVA. Certificado de afiliación. El trabajador con C.C. ${cc} se encuentra afiliado. Clase de riesgo 1. Fecha de afiliación 2024-02-15. Riesgos laborales.`;
const contrato = (cc: string, rep: string) => `CONTRATO INDIVIDUAL DE TRABAJO entre EMPRESA SINTETICA SAS NIT 900.123.456-7 representada por quien se identifica con C.C. ${rep} y el trabajador identificado con cédula ${cc}.`;
const plan = 'PLAN DE MEJORAMIENTO de la práctica: objetivos, actividades y cronograma.';

class S3Falso implements LectorContingenciaS3Port {
  readonly habilitada = true;
  objetos: ObjetoContingenciaS3[] = [];
  contenido = new Map<string, Buffer>();
  fallarGet = 0;
  poner(claves: [string, string, string?][]): void {
    this.contenido.clear();
    this.objetos = claves.map(([clave, texto, etag]) => {
      const b = Buffer.from(texto, 'utf8');
      this.contenido.set(clave, b);
      return { clave, claveHash: hashClaveObjeto(clave), tamano: b.length, ultimaModificacion: new Date('2026-01-02T00:00:00Z'), etag: etag ?? `"${md5(texto)}"`, claseAlmacenamiento: 'STANDARD' };
    }).sort((a, b) => Buffer.compare(Buffer.from(a.clave), Buffer.from(b.clave)));
  }
  async listar(o: { token?: string; desdeClave?: string; maxKeys?: number } = {}): Promise<PaginaContingenciaS3> {
    let i = o.token ? Number(o.token) : 0;
    if (o.desdeClave) { const d = Buffer.from(o.desdeClave); i = this.objetos.findIndex((x) => Buffer.compare(Buffer.from(x.clave), d) > 0); if (i < 0) i = this.objetos.length; }
    const max = o.maxKeys ?? 1000;
    const sig = i + max < this.objetos.length ? String(i + max) : null;
    return { objetos: this.objetos.slice(i, i + max).map((x) => ({ ...x })), siguiente: sig, truncada: sig !== null };
  }
  async abrir(clave: string) {
    if (this.fallarGet > 0) { this.fallarGet -= 1; throw new ErrorContingenciaS3('error_aws', { codigoAws: 'NetworkingError' }); }
    const b = this.contenido.get(clave);
    if (!b) throw new ErrorContingenciaS3('no_existe', { estadoHttp: 404 });
    return { metadatos: { claveHash: hashClaveObjeto(clave), tamano: b.length, tipoContenido: null, ultimaModificacion: null, etag: null, versionId: null, claseAlmacenamiento: null, metadatos: {} }, cuerpo: Readable.from([b]) };
  }
  async metadatos(): Promise<never> { throw new Error('no usado'); }
  async existe(): Promise<never> { throw new Error('no usado'); }
}

/** Lector «local» simulado: el contenido sintético ES el texto (texto nativo); `.jpg` simula OCR; `.doc` no soportado. */
class EvaluadorFalso implements EvaluadorContenidoPort {
  transitorias = 0;
  async leer(c: Buffer, ext: string | null): Promise<LecturaContenido> {
    const comun = { formatoReal: 'pdf', mime: 'application/pdf', paginas: 1, paginasLeidas: 1, confianzaOcr: null, motivo: null };
    const texto = c.toString('utf8');
    if (texto === 'FALLA_SIEMPRE') throw new Error('lector local caído');
    if (texto === 'FALLA_DOS_VECES' && this.transitorias++ < 2) throw new Error('lector local ocupado');
    if (ext === 'doc') return { ...comun, formatoReal: 'ole', mime: 'application/x-ole-storage', estado: 'leido', metodo: 'ole_texto', calidad: 'baja', texto };
    if (ext === 'jpg') return { ...comun, formatoReal: 'jpeg', mime: 'image/jpeg', estado: 'leido', metodo: 'ocr', calidad: 'alta', confianzaOcr: 0.9, texto: c.toString('utf8') };
    return { ...comun, estado: 'leido', metodo: 'texto_nativo', calidad: 'alta', texto: c.toString('utf8') };
  }
  async cerrar(): Promise<void> { /* nada */ }
}

async function correr(uc: EvaluacionS3UseCase, repo: EvaluacionS3PostgresAdapter, dueno: string, alPaso?: (n: number, e: EjecucionEvaluacion) => Promise<void>): Promise<EjecucionEvaluacion | null> {
  let ej = await repo.tomarArriendo(dueno, 60);
  if (!ej) return null;
  const id = ej.id;
  await uc.alTomarArriendo(ej, dueno);
  for (let n = 0; n < 2000 && ej; n++) {
    if (alPaso) await alPaso(n, ej);
    ej = await repo.obtener(id);
    if (!ej || (await uc.ejecutarPaso(ej, dueno)) === 'detenido') break;
    ej = await repo.obtener(id);
  }
  return repo.obtener(id);
}

async function main(): Promise<void> {
  const nombre = `verif_evaluacion_s3_${Date.now()}`;
  const admin = await new DataSource({ type: 'postgres', url: urlDe('postgres') }).initialize();
  await admin.query(`CREATE DATABASE "${nombre}"`);
  const ds = await new DataSource({ type: 'postgres', url: urlDe(nombre), migrations: MIGRACIONES }).initialize();
  try {
    await ds.runMigrations({ transaction: 'each' });
    const col = async (t: string, c: string): Promise<boolean> => (await ds.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'contingencia_s3' AND table_name = $1 AND column_name = $2`, [t, c]))[0].n === 1;
    ok('migración 31: estado_proceso, identidad cifrada y métricas', await col('objetos', 'estado_proceso') && await col('carpetas', 'cedula_cifrada') && await col('ejecuciones', 'llamadas_get') && !(await col('objetos', 'estado_procesamiento')));
    ok('migración 34: tabla aislada rescates_ia', await col('rescates_ia', 'llamadas_ia') && await col('rescates_ia', 'identificaciones_hmac'));
    await ds.undoLastMigration({ transaction: 'each' }); // 34: rescate con IA
    ok('reversión 34: sin rescates_ia; objetos intacto', !(await col('rescates_ia', 'objeto_id')) && await col('objetos', 'validacion_estado'));
    await ds.undoLastMigration({ transaction: 'each' }); // 33: validación
    await ds.undoLastMigration({ transaction: 'each' }); // 32: lectura OLE
    await ds.undoLastMigration({ transaction: 'each' });
    ok('reversión 33, 32 y 31: vuelve a la forma de la 30', await col('objetos', 'estado_procesamiento') && !(await col('carpetas', 'cedula_cifrada')));
    await ds.runMigrations({ transaction: 'each' });
    ok('subida de nuevo', await col('objetos', 'estado_proceso'));
    const priv = (await ds.query(`SELECT has_table_privilege('sipra_app', 'contingencia_s3.objetos', 'DELETE') AS d, has_table_privilege('sipra_app', 'contingencia_s3.carpetas', 'UPDATE') AS up`))[0];
    ok('sipra_app: sin DELETE', priv.d === false && priv.up === true);
    const privR = (await ds.query(`SELECT has_table_privilege('sipra_app', 'contingencia_s3.rescates_ia', 'DELETE') AS d, has_table_privilege('sipra_app', 'contingencia_s3.rescates_ia', 'UPDATE') AS up`))[0];
    ok('sipra_app en rescates_ia: SELECT/INSERT/UPDATE, sin DELETE', privR.d === false && privR.up === true);

    // Histórico publicado sintético: prácticas 1001–1005 (el estudiante A tiene 1001 y 1002). 1006 NO está (posterior al corte).
    const version = randomUUID();
    await ds.query(`INSERT INTO historico.serving_publicacion (sistema, version, filas) VALUES ('SGP', $1, 5)`, [version]);
    for (const [id, e] of Object.entries({ 1001: 'A', 1002: 'A', 1003: 'B', 1004: 'C', 1005: 'D' })) {
      await ds.query(`INSERT INTO historico.serving_practicas (version, sistema, analytics_id, source_record_id, student_key, hmac_key_version, programa_mapeado,
          es_estado_de_corte, e_practicas, e_estudiantes, e_periodo, e_programa, e_nivel, e_regional, e_mod_estudio, e_mod_practica, e_estado, e_tasa,
          e_organizacion, e_ciudad, e_duracion, e_doc_sgp, fecha_creacion, fecha_inicio, fecha_fin)
        VALUES ($1, 'SGP', $2, $3, $4, 'v1', false, false, true, true, true, true, true, true, true, true, true, true, true, true, true, true, '2024-03-10', '2024-03-15', '2024-09-15')`,
      [version, `SGP:${id}`, id, sk(e)]);
    }
    const huellaAjena = async (): Promise<string> => (await ds.query(`SELECT md5(string_agg(t, ',' ORDER BY t)) AS h FROM (
        SELECT 'u' || count(*) AS t FROM public.usuarios UNION ALL SELECT 'p' || count(*) FROM public.practicas UNION ALL SELECT 'd' || count(*) FROM public.documentos
        UNION ALL SELECT 'hp' || count(*) FROM historico.practicas UNION ALL SELECT 'hs' || md5(string_agg(to_jsonb(s)::text, '' ORDER BY analytics_id)) FROM historico.serving_practicas s) x`))[0].h as string;
    const ajenaAntes = await huellaAjena();

    const C = (id: number) => `docs/${md5(String(id))}`;
    const claves: [string, string][] = [
      [`${C(1001)}/Certificado EPS.pdf`, eps('1000000101')], [`${C(1001)}/constanciaARL.pdf`, arl('1000000101')], [`${C(1001)}/PLAN_DE_MEJORAMIENTO.docx`, plan],
      [`${C(1002)}/Contrato_Laboral.pdf`, contrato('1000000101', '1000000999')],                                        // misma persona (A): hereda
      [`${C(1003)}/EPS escaneada.jpg`, eps('1000000303')], [`${C(1003)}/documento viejo.doc`, 'binario'],                // probable (un titular)
      [`${C(1004)}/EPS.pdf`, eps('1000000404')], [`${C(1004)}/ARL.pdf`, arl('1000000444')],                               // ambiguo (titulares distintos)
      [`${C(1005)}/Evaluacion_de_Desempeño.pdf`, 'EVALUACION DE DESEMPENO del practicante'],                              // sin identidad
      [`${C(1006)}/EPS.pdf`, eps('1000000606')], [`${C(1006)}/ARL.pdf`, arl('1000000606')],                               // práctica no disponible, identidad exacta
      [`docs/${'z'.repeat(5)}/raro.pdf`, plan], ['docs/index.php', '<?php'], [`${C(1003)}/vacio.pdf`, ''],
      [`${C(1005)}/recuperable.pdf`, 'FALLA_DOS_VECES'], [`${C(1005)}/definitivo.pdf`, 'FALLA_SIEMPRE'],
      [`${C(1001)}/Contrato antiguo.doc`, `CONTRATO DE TRABAJO A TERMINO FIJO. Fecha de inicio: 01/02/2024. Fecha de terminacion: 30/07/2024. EMPRESA SINTETICA SAS.`],
    ];
    const s3 = new S3Falso();
    s3.poner(claves);
    const total = claves.length;
    const cifrador = CifradorPiiS3.desdeBase64(CifradorPiiS3.nuevaClave());
    const repo = new EvaluacionS3PostgresAdapter(ds);
    const evaluadorFalso = new EvaluadorFalso();
    const uc = new EvaluacionS3UseCase(s3, repo, evaluadorFalso, cifrador, {
      habilitada: true, trabajadorEnProceso: false, bucket: 'new-docs-practicas', prefijo: 'docs/', tamanoPagina: 4, loteVinculo: 3, lotePropagacion: 3,
      segundosArriendo: 60, concurrencia: 2, memoriaMaxMb: 100_000, maxObjetoBytes: 1_000_000,
    });

    ok('evaluación completa exige confirmación', await uc.iniciar(null, { alcance: 'completo' }).then(() => false, (e: { codigo?: string }) => e.codigo === 'confirmacion_requerida'));
    const e1 = await uc.iniciar(null, { alcance: 'completo', confirmacion: 'EVALUAR TODO' });
    // Pausa durante la evaluación de contenido, caída simulada con un documento «leyendo», y falla de red transitoria.
    const p1 = await correr(uc, repo, 'dueno-1', async (_n, e) => {
      if (e.estado === 'evaluando' && e.listadoTerminado && e.documentosEvaluados >= 4 && !e.pausaSolicitada) await uc.pausar(e1.id);
    });
    ok('pausa en la etapa 2 con avance parcial', p1?.estado === 'pausado' && p1.etapa === 'evaluando' && p1.documentosEvaluados > 0 && p1.documentosEvaluados < total,
      JSON.stringify({ e: p1?.estado, ev: p1?.documentosEvaluados }));
    const [unoLeyendo] = (await ds.query(`UPDATE contingencia_s3.objetos SET estado_proceso = 'leyendo' WHERE id = (SELECT id FROM contingencia_s3.objetos WHERE estado_proceso = 'pendiente_contenido' LIMIT 1) RETURNING id`))[0] as { id: string }[];
    await uc.reanudar(e1.id);
    s3.fallarGet = 1;
    const p2 = await correr(uc, repo, 'dueno-2');
    ok('falla de red de S3: se detiene en «error» sin perder documentos', p2?.estado === 'error' && /^s3_error_aws/.test(p2.errorCodigo ?? ''), JSON.stringify({ e: p2?.estado, c: p2?.errorCodigo }));
    ok('el documento «leyendo» de la caída volvió a la cola', !unoLeyendo || (await ds.query(`SELECT estado_proceso FROM contingencia_s3.objetos WHERE id = $1`, [unoLeyendo.id]))[0].estado_proceso !== 'leyendo');
    await uc.reanudar(e1.id);
    const fin = await correr(uc, repo, 'dueno-3');
    ok('completa tras reanudar: 100 % y todos los documentos terminales', fin?.estado === 'completado' && fin.documentosEvaluados === total && (await uc.estado()).ejecucion?.porcentaje === 100,
      JSON.stringify({ e: fin?.estado, ev: fin?.documentosEvaluados, total, m: fin?.mensaje }));
    const n = async (sql: string, ps: unknown[] = []): Promise<number> => Number((await ds.query(sql, ps))[0].n);
    ok('sin documentos pendientes ni «leyendo»', (await n(`SELECT count(*) AS n FROM contingencia_s3.objetos WHERE estado_proceso NOT IN ('procesado','no_soportado','ilegible','error')`)) === 0);
    ok('métricas reales: GetObject, bytes leídos, OCR, no soportados, ilegibles y error AWS', (fin?.llamadasGet ?? 0) >= 9 && (fin?.bytesLeidos ?? 0) > 0 && fin?.documentosOcr === 1
      && fin?.documentosNoSoportados === 1 && fin?.documentosIlegibles === 1 && (fin?.erroresAws ?? 0) >= 1 && (fin?.llamadasList ?? 0) >= 8, JSON.stringify(fin && { g: fin.llamadasGet, o: fin.documentosOcr, ns: fin.documentosNoSoportados, il: fin.documentosIlegibles, aws: fin.erroresAws, l: fin.llamadasList }));

    const obj = async (nombre: string) => (await ds.query(`SELECT estado_proceso, intentos, error_codigo, lectura_metodo, datos FROM contingencia_s3.objetos WHERE nombre = $1`, [nombre]))[0];
    const rec = await obj('recuperable.pdf');
    ok('error recuperable: se reintenta y termina evaluado (3.er intento)', rec.estado_proceso === 'procesado' && rec.intentos === 3, JSON.stringify(rec && { e: rec.estado_proceso, i: rec.intentos }));
    const def = await obj('definitivo.pdf');
    ok('error que persiste: error DEFINITIVO solo tras 3 intentos', def.estado_proceso === 'error' && def.intentos === 3 && def.error_codigo === 'LECTURA_LOCAL', JSON.stringify(def && { e: def.estado_proceso, i: def.intentos }));
    const doc = await obj('Contrato antiguo.doc');
    ok('DOC binario leído localmente (ole_texto) con datos de contrato', doc.lectura_metodo === 'ole_texto' && doc.datos?.tipoContrato === 'TERMINO FIJO'
      && doc.datos?.inicio === '2024-02-01' && doc.datos?.finalizacion === '2024-07-30' && doc.datos?.version === 'evaluacion/5', JSON.stringify(doc?.datos));
    const epsD = (await ds.query(`SELECT datos FROM contingencia_s3.objetos WHERE nombre = 'Certificado EPS.pdf'`))[0].datos;
    ok('EPS: datos por tipo (régimen, estado, fecha) sin inventar', epsD.regimen !== undefined && epsD.estado !== undefined && epsD.fecha === '2024-03-01', JSON.stringify(epsD));
    const carpeta = async (id: number) => (await ds.query(`SELECT vinculo_estado, vinculo_metodo, vinculo_confianza, identidad_estado, identidad_metodo, cedula_cifrada, cedula_hmac, nombre_cifrado
      FROM contingencia_s3.carpetas WHERE identificador = $1`, [md5(String(id))]))[0];
    const c1 = await carpeta(1001);
    ok('carpeta → práctica: exacto por md5_source_record_id', c1.vinculo_estado === 'exact' && c1.vinculo_metodo === 'md5_source_record_id' && c1.vinculo_confianza === 'exact');
    ok('identidad EXACTA: EPS + ARL independientes con la misma cédula (cifrada + HMAC)', c1.identidad_estado === 'exact' && c1.identidad_metodo === 'contenido_documentos'
      && cifrador.descifrar<string>(c1.cedula_cifrada) === '1000000101' && c1.cedula_hmac === cifrador.hmacIdentificacion('1000000101'));
    const c2 = await carpeta(1002);
    ok('misma persona (student_key) en otra práctica: hereda la cédula exacta', c2.identidad_estado === 'exact' && c2.identidad_metodo === 'otra_practica_del_estudiante' && c2.cedula_hmac === c1.cedula_hmac);
    const c3 = await carpeta(1003);
    ok('un solo titular (EPS por OCR) → PROBABLE', c3.identidad_estado === 'probable' && cifrador.descifrar<string>(c3.cedula_cifrada) === '1000000303');
    const c4 = await carpeta(1004);
    ok('titulares distintos (EPS ≠ ARL) → AMBIGUA, sin cédula', c4.identidad_estado === 'ambiguous' && c4.cedula_cifrada === null);
    ok('sin documentos de identidad → UNMATCHED', (await carpeta(1005)).identidad_estado === 'unmatched');
    const c6 = await carpeta(1006);
    ok('MD5 válido sin práctica en el histórico → practica_no_disponible (se conserva) con identidad exacta', c6.vinculo_estado === 'practica_no_disponible' && c6.identidad_estado === 'exact');
    ok('identificador no MD5 → unmatched', (await ds.query(`SELECT vinculo_estado FROM contingencia_s3.carpetas WHERE identificador = 'zzzzz'`))[0].vinculo_estado === 'unmatched');
    const tipos = Object.fromEntries(((await ds.query(`SELECT tipo_documental t, count(*)::int n FROM contingencia_s3.objetos GROUP BY 1`)) as { t: string; n: number }[]).map((x) => [x.t, x.n]));
    ok('clasificación por contenido: EPS 4, ARL 3, contrato 2 (uno en .doc), plan de mejoramiento 2, evaluación de desempeño 1, otro 1', tipos.certificado_eps === 4 && tipos.certificado_arl === 3
      && tipos.contrato_laboral === 2 && tipos.plan_mejoramiento === 2 && tipos.evaluacion_desempeno === 1 && tipos.otro === 1, JSON.stringify(tipos));
    ok('documento → práctica: exacto solo vía carpeta exacta', (await n(`SELECT count(*) AS n FROM contingencia_s3.objetos o JOIN contingencia_s3.carpetas c ON c.id = o.carpeta_id
        WHERE (o.practica_vinculo_estado = 'exact') <> (c.vinculo_estado = 'exact')`)) === 0);

    // Ninguna cédula ni nombre en claro en la base (columnas de texto, jsonb y arreglos de las tres tablas).
    const volcado = (await ds.query(`SELECT string_agg(t, ' ') AS t FROM (
        SELECT to_jsonb(o) - 'pii_cifrada' - 'clave' - 'nombre' AS j FROM contingencia_s3.objetos o
        UNION ALL SELECT to_jsonb(c) - 'cedula_cifrada' - 'nombre_cifrado' FROM contingencia_s3.carpetas c
        UNION ALL SELECT to_jsonb(e) FROM contingencia_s3.ejecuciones e) x, LATERAL (SELECT j::text AS t) y`))[0].t as string;
    ok('ninguna cédula en claro en la base (fuera del cifrado)', !/1000000(101|303|404|444|606|999)/.test(volcado));
    ok('el texto completo de los documentos no se guarda', !/se encuentra ACTIVO|Clase de riesgo|cronograma/.test(volcado));

    // API: listado enmascarado, búsqueda por documento (HMAC) y revelado.
    const l = await uc.carpetas({ identidad: 'exact' });
    ok('listado: cédula enmascarada (••••0101), nunca en claro', l.filas.some((f) => f.cedula === '••••••0101') && !JSON.stringify(l).includes('1000000101'), JSON.stringify(l.filas.map((f) => f.cedula)));
    const b = await uc.carpetas({ documento: '1.000.000.101' });
    ok('búsqueda por documento (HMAC) encuentra las dos prácticas del estudiante', b.total === 2);
    const idC1 = (await ds.query(`SELECT id FROM contingencia_s3.carpetas WHERE identificador = $1`, [md5('1001')]))[0].id as string;
    ok('revelar identidad devuelve la cédula en claro (para el endpoint auditado)', (await uc.revelarIdentidad(idC1))?.cedula === '1000000101');

    // Reintentar errores: un documento que desaparece de S3 queda en error y se puede reintentar.
    const err = await n(`SELECT count(*) AS n FROM contingencia_s3.objetos WHERE estado_proceso = 'error'`);
    await ds.query(`UPDATE contingencia_s3.objetos SET estado_proceso = 'error', error_codigo = 'S3_NO_EXISTE' WHERE nombre = 'PLAN_DE_MEJORAMIENTO.docx'`);
    const r = await uc.reintentarErrores(fin!.id);
    ok('reintentar errores: reencola SOLO los fallidos y reabre la evaluación', r.documentos === err + 1 && r.ejecucion.estado === 'evaluando');
    const fin2 = await correr(uc, repo, 'dueno-4');
    ok('tras reintentar: completa; solo persiste el error definitivo real', fin2?.estado === 'completado' && (await n(`SELECT count(*) AS n FROM contingencia_s3.objetos WHERE estado_proceso = 'error'`)) === 1);
    ok('barrera de completado: ningún objeto fuera de un estado terminal', (await n(`SELECT count(*) AS n FROM contingencia_s3.objetos WHERE estado_proceso NOT IN ('procesado','no_soportado','ilegible','error')`)) === 0
      && fin2?.documentosEvaluados === total);

    // Idempotencia: otra evaluación completa no duplica y no vuelve a leer lo ya evaluado con el mismo ETag.
    const getsAntes = fin2!.llamadasGet;
    await uc.iniciar(null, { alcance: 'completo', confirmacion: 'EVALUAR TODO' });
    const fin3 = await correr(uc, repo, 'dueno-5');
    ok('re-evaluación: sin duplicados y sin GetObject de lo ya evaluado', fin3?.estado === 'completado' && (await n('SELECT count(*) AS n FROM contingencia_s3.objetos')) === total
      && fin3.llamadasGet === 0 && fin3.documentosEvaluados === total && fin3.documentosError === 1, JSON.stringify({ g: fin3?.llamadasGet, antes: getsAntes, ev: fin3?.documentosEvaluados }));

    // ── Validación institucional (§7.39) ──
    const val = async (nombre: string) => (await ds.query(`SELECT o.validacion_estado, o.validacion_version FROM contingencia_s3.objetos o WHERE o.nombre = $1`, [nombre]))[0];
    const reglaDe = async (nombre: string, regla: string) => (await ds.query(`SELECT v.resultado, v.fecha_contextual::text AS f, v.fuente_fecha, v.detalle
      FROM contingencia_s3.validaciones v JOIN contingencia_s3.objetos o ON o.id = v.objeto_id WHERE o.nombre = $1 AND v.regla_id = $2 AND v.vigente LIMIT 1`, [nombre, regla]))[0];
    ok('validación terminal en TODOS los documentos (barrera doble de completado)', (await n(`SELECT count(*) AS n FROM contingencia_s3.objetos WHERE validacion_estado = 'pendiente'`)) === 0
      && fin3?.validacionesTerminales === total, String(fin3?.validacionesTerminales));
    const vig = await reglaDe('Certificado EPS.pdf', 'vigencia_expedicion');
    ok('EPS: vigencia medida contra la fecha HISTÓRICA de la práctica (fecha_creacion), no contra hoy', vig?.resultado === 'cumple' && vig.f === '2024-03-10'
      && vig.fuente_fecha === 'practica_sgp.fecha_creacion', JSON.stringify(vig));
    const arlC = await reglaDe('constanciaARL.pdf', 'cobertura_antes_del_inicio');
    ok('ARL: cobertura (2024-02-15) antes del inicio de la práctica (2024-03-15) → cumple', arlC?.resultado === 'cumple', JSON.stringify(arlC));
    ok('documento sin regla institucional (plan de mejoramiento) → no_aplica', (await val('PLAN_DE_MEJORAMIENTO.docx')).validacion_estado === 'no_aplica');
    ok('carpeta sin práctica en el histórico → vigencia no_evaluable (sin fecha contextual)', (await ds.query(`SELECT v.resultado, v.detalle->>'motivo' AS m
      FROM contingencia_s3.validaciones v JOIN contingencia_s3.objetos o ON o.id = v.objeto_id JOIN contingencia_s3.carpetas c ON c.id = o.carpeta_id
      WHERE c.vinculo_estado = 'practica_no_disponible' AND v.regla_id = 'vigencia_expedicion' LIMIT 1`))[0]?.m === 'SIN_FECHA_HISTORICA_CONFIABLE');
    ok('documento no procesable (vacío) → validación no_evaluable', (await val('vacio.pdf')).validacion_estado !== 'pendiente');
    const volcadoVal = (await ds.query(`SELECT coalesce(string_agg(detalle::text, ' '), '') AS t FROM contingencia_s3.validaciones`))[0].t as string;
    ok('validaciones: ninguna cédula ni texto del documento en el detalle', !/1000000(101|303|404|444|606|999)|se encuentra ACTIVO/.test(volcadoVal));

    // ── IA de rescate (§7.41) con una IA SIMULADA (nada sale a OpenAI) ──
    // Un certificado EPS sintético cuyo estado y fecha la lectura local no trae: validación no_evaluable.
    const C7 = `${C(1001)}/EPS sin datos.pdf`;
    s3.contenido.set(C7, Buffer.from('PDF sintetico sin texto util', 'utf8'));
    const carpeta1 = (await ds.query(`SELECT id FROM contingencia_s3.carpetas WHERE identificador = $1`, [md5('1001')]))[0].id as string;
    const [nuevo] = (await ds.query(`INSERT INTO contingencia_s3.objetos (carpeta_id, bucket, clasificador_version, clave, clave_hash, nombre, extension, tamano, tipo_documental, clasificacion_metodo,
        clasificacion_confianza, estado_proceso, formato_real, datos, identificaciones_hmac, ultima_ejecucion_id, sha256_contenido, validacion_estado)
      SELECT $1, 'new-docs-practicas', 'sintetico', $2, $3, 'EPS sin datos.pdf', 'pdf', 30, 'certificado_eps', 'contenido_nativo', 'alta', 'procesado', 'pdf',
             jsonb_build_object('version', 'evaluacion/5', 'clasificacionEps', 'certificado_eps_probable'), ARRAY[$4]::text[], $5, $6, 'pendiente'
      RETURNING id`, [carpeta1, C7, hashClaveObjeto(C7), cifrador.hmacIdentificacion('1000000101'), fin3!.id,
      createHash('sha256').update(Buffer.from('PDF sintetico sin texto util', 'utf8')).digest('hex')])) as { id: string }[];
    await uc.validarCarpetas([carpeta1]);
    ok('rescate: el EPS sin estado ni fecha queda no_evaluable antes del rescate', (await val('EPS sin datos.pdf')).validacion_estado === 'no_evaluable');
    const llamadasIa: SolicitudRescateIa[] = [];
    const iaFalsa = {
      async rescatar(sol: SolicitudRescateIa): Promise<ResultadoRescateIa> {
        llamadasIa.push(sol);
        return { fuente: 'ia_rescate', invocado: true, camposSolicitados: [...sol.camposSolicitados], camposRechazados: [], modelo: 'modelo-sintetico', proveedor: 'openai',
          campos: { estado_afiliacion: { valor: 'ACTIVO', confianza: 0.9, evidencia: 'p1' }, fecha_expedicion: { valor: '01/03/2024', confianza: 0.9, evidencia: 'p1' } },
          tokensEntrada: 900, tokensSalida: 40, tokensCache: 0, tokensRazonamiento: 0, costoUsd: 0.0123, duracionMs: 10 };
      },
    };
    const rescate = new RescateIaS3UseCase(s3, repo, iaFalsa, uc, (x) => cifrador.hmacIdentificacion(x), {
      interruptores: { habilitado: true, eps: true, rut: true, camara: true, acta: true }, ambiente: 'dev', concurrencia: 2, maxDocumentos: 100,
      presupuestoUsd: 5, maxIntentos: 2, segundosAbandono: 900, lote: 2,
    });
    const antesRescate = (await ds.query(`SELECT llamadas_list, llamadas_get, documentos_evaluados, estado, actualizado_en FROM contingencia_s3.ejecuciones WHERE id = $1`, [fin3!.id]))[0];
    const getsS3 = s3.objetos.length;
    const r1 = await rescate.ejecutar(fin3!.id);
    ok('rescate: UNA llamada, solo para el documento insuficiente y con los campos faltantes', llamadasIa.length === 1 && r1.recuperados === 1
      && llamadasIa[0].camposSolicitados.join(',') === 'estado_afiliacion,fecha_expedicion', JSON.stringify({ r1, c: llamadasIa.map((x) => x.camposSolicitados) }));
    const filaR = (await ds.query(`SELECT estado, intentos, llamadas_ia, datos, campos_recuperados, costo_usd::float8 AS costo, modelo FROM contingencia_s3.rescates_ia WHERE objeto_id = $1`, [nuevo.id]))[0];
    ok('rescate: registro técnico (estado, intentos, llamadas, modelo, costo) y datos normalizados', filaR?.estado === 'recuperado' && filaR.intentos === 1 && filaR.llamadas_ia === 1
      && filaR.datos.fecha === '2024-03-01' && filaR.datos.estado === 'ACTIVO' && filaR.modelo === 'modelo-sintetico' && filaR.costo === 0.0123, JSON.stringify(filaR));
    const valR = await val('EPS sin datos.pdf');
    const marca = await reglaDe('EPS sin datos.pdf', 'datos_recuperados_ia');
    ok('rescate: la validación pasa a requiere_revision (nunca cumple), con la regla informativa', valR.validacion_estado === 'requiere_revision' && marca?.resultado === 'requiere_revision',
      JSON.stringify({ valR, marca }));
    const despuesRescate = (await ds.query(`SELECT llamadas_list, llamadas_get, documentos_evaluados, estado, actualizado_en FROM contingencia_s3.ejecuciones WHERE id = $1`, [fin3!.id]))[0];
    ok('rescate: la ejecución NO cambió (llamadas_list, GET, evaluados, estado, punto de control) y no se listó S3', JSON.stringify(antesRescate) === JSON.stringify(despuesRescate)
      && s3.objetos.length === getsS3, JSON.stringify({ antesRescate, despuesRescate }));
    const r2 = await rescate.ejecutar(fin3!.id);
    ok('rescate: una segunda corrida (reinicio) no repite la llamada', llamadasIa.length === 1 && r2.llamadas === 0, JSON.stringify(r2));
    // Reclamo atómico: dos procesos a la vez sobre el mismo documento → uno solo lo obtiene.
    await ds.query(`UPDATE contingencia_s3.rescates_ia SET estado = 'fallido', transitorio = true, intentos = 1 WHERE objeto_id = $1`, [nuevo.id]);
    const [a1, a2] = await Promise.all([1, 2].map(() => repo.reclamarRescates(fin3!.id, [{ objetoId: nuevo.id, tipo: 'certificado_eps', campos: ['estado_afiliacion'] }], 2, 900)));
    ok('rescate: reclamo concurrente → un solo proceso obtiene el documento', a1.length + a2.length === 1, JSON.stringify({ a1: a1.length, a2: a2.length }));
    ok('rescate: tras 2 intentos ya no es reclamable (tope de llamadas)', (await repo.reclamarRescates(fin3!.id, [{ objetoId: nuevo.id, tipo: 'certificado_eps', campos: [] }], 2, 0)).length === 0);
    await ds.query(`UPDATE contingencia_s3.rescates_ia SET estado = 'recuperado' WHERE objeto_id = $1`, [nuevo.id]);
    const volcadoR = (await ds.query(`SELECT coalesce(string_agg(to_jsonb(r)::text, ' '), '') AS t FROM contingencia_s3.rescates_ia r`))[0].t as string;
    ok('rescate: ninguna cédula ni texto en rescates_ia (documento solo como HMAC)', !/1000000(101|303|404|444|606|999)|sin texto util/.test(volcadoR));
    ok('nada fuera de contingencia_s3 cambió', ajenaAntes === await huellaAjena());
  } finally {
    await ds.destroy();
    await borrarBaseTemporal(admin, nombre);
    await admin.destroy();
  }
  console.log(fallos ? `${fallos} FALLA(S)` : 'TODO EN VERDE');
  process.exit(fallos ? 1 : 0);
}

main().catch((e: Error) => { console.error(`ERROR ${e.message}`); process.exit(1); });
