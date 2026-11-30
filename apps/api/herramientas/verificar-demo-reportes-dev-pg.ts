/* eslint-disable no-console */
/**
 * Verificación de punta a punta de `demo-reportes-dev.ts` contra un PostgreSQL LOCAL EFÍMERO (nunca el servidor de 5433):
 * crea allí una base llamada `sipra_dev`, la migra y siembra, agrega un conjunto «QA G6» sintético y ejecuta la CLI REAL.
 *
 *   DB_URL=postgres://verif@127.0.0.1:54399/postgres npx ts-node --transpile-only herramientas/verificar-demo-reportes-dev-pg.ts
 *
 * Comprueba: `estado` es de solo lectura; abortos (host remoto, otra base, otro ambiente, sin --base, conjunto no QA);
 * `aplicar` crea solo empresas del demo y cambia solo `empresa_id` de las prácticas QA; internas → CUN; CIIU/DIVIPOLA
 * existentes; aplicar repetido es idempotente; `verificar` pasa; `revertir` restaura EXACTAMENTE (huella de cada fila).
 */
import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { cargarCatalogos } from '../src/infrastructure/persistence/postgres/catalogos/cargar-catalogos';
import { MIGRACIONES } from '../src/infrastructure/persistence/postgres/migrations/todas.migracion';
import { sembrar } from '../src/infrastructure/persistence/postgres/seeds/ejecutar-semillas';
import { IDS_EMPRESAS_DEMO, PREFIJO_QA, idEmpresaDemo } from './demo-reportes-dev';

const base = process.env.DB_URL?.trim();
if (!base) throw new Error('Defina DB_URL hacia el PostgreSQL EFÍMERO (p. ej. 127.0.0.1:54399/postgres).');
const u = new URL(base);
if (!['127.0.0.1', 'localhost'].includes(u.hostname) || u.port === '5433' || u.port === '') {
  throw new Error('Se niega: solo contra un clúster efímero local en un puerto distinto de 5433 (nunca el sipra_dev real).');
}
const urlDe = (db: string): string => { const x = new URL(base); x.pathname = `/${db}`; return x.toString(); };
let fallos = 0;
const ok = (d: string, c: boolean, x = ''): void => { if (!c) fallos += 1; console.log(`${c ? 'OK   ' : 'FALLA'}  ${d}${c ? '' : `  → ${x}`}`); };

function cli(comando: string, extra: Record<string, string | undefined> = {}, conBase = true): { codigo: number; salida: string } {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.DB_URL; // el del verificador apunta a /postgres; la CLI usa DB_*. Un caso puede volver a definirlo en `extra`.
  Object.assign(env, {
    DB_HOST: u.hostname, DB_PORT: u.port, DB_USER: decodeURIComponent(u.username), DB_PASSWORD: decodeURIComponent(u.password) || 'x',
    DB_NAME: 'sipra_dev', SIPRA_AMBIENTE: 'dev', ...extra,
  });
  const args = ['ts-node', '--transpile-only', 'herramientas/demo-reportes-dev.ts', comando, ...(conBase ? ['--base', 'sipra_dev'] : [])];
  const r = spawnSync('npx', args, { env: env as NodeJS.ProcessEnv, shell: true, encoding: 'utf8' });
  return { codigo: r.status ?? 1, salida: `${r.stdout}${r.stderr}` };
}

async function main(): Promise<void> {
  const admin = await new DataSource({ type: 'postgres', url: urlDe('postgres') }).initialize();
  await admin.query('DROP DATABASE IF EXISTS sipra_dev WITH (FORCE)');
  await admin.query('CREATE DATABASE sipra_dev');
  const ds = await new DataSource({ type: 'postgres', url: urlDe('sipra_dev'), migrations: MIGRACIONES }).initialize();
  try {
    await ds.runMigrations({ transaction: 'each' });
    await cargarCatalogos(ds);
    await sembrar(ds);
    // Conjunto QA G6 sintético: 8 pasantías (externas) + 2 monitorías (internas, modalidad articulada).
    for (let i = 1; i <= 10; i += 1) {
      const n = String(i).padStart(2, '0');
      const est = randomUUID();
      await ds.query(`INSERT INTO usuarios (id, correo, nombre, rol) VALUES ($1, $2, $3, 'estudiante')`, [est, `qa.g6.${n}@estudiante.cun.edu.co`, `Estudiante QA G6 ${n}`]);
      await ds.query(
        `INSERT INTO practicas (id, estudiante_id, programa_id, escuela_id, ciclo, periodo_academico, modalidad, estado)
         VALUES ($1, $2, 'SIS-TGO', 'ESC-ING', 'profesional', '26G06', $3, 'documentacion')`,
        [`${PREFIJO_QA}${String(i).padStart(12, '0')}`, est, i <= 2 ? 'monitoria' : 'pasantia']);
    }
    const huellas = async (): Promise<Map<string, string>> => new Map((await ds.query(`SELECT id::text AS id, md5(to_jsonb(p)::text) AS h FROM practicas p`) as { id: string; h: string }[]).map((r) => [r.id, r.h]));
    const sinEmpresa = async (): Promise<Map<string, string>> => new Map((await ds.query(`SELECT id::text AS id, md5((to_jsonb(p) - 'empresa_id')::text) AS h FROM practicas p`) as { id: string; h: string }[]).map((r) => [r.id, r.h]));
    const empresas = async (): Promise<string> => (await ds.query(`SELECT string_agg(id::text || md5(to_jsonb(e)::text), ',' ORDER BY id) AS t FROM empresas e`))[0].t as string;
    const iguales = (a: Map<string, string>, b: Map<string, string>): boolean => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
    const inicial = await huellas();
    const inicialSin = await sinEmpresa();
    const empresasIniciales = await empresas();
    const idsEmpresasIniciales = (await ds.query(`SELECT id::text AS id FROM empresas`) as { id: string }[]).map((r) => r.id);

    // 9. estado = solo lectura
    const e = cli('estado');
    ok('9. estado termina bien y no escribe nada', e.codigo === 0 && iguales(inicial, await huellas()) && empresasIniciales === await empresas(), e.salida.slice(-300));
    ok('estado no imprime datos personales', !/qa\.g6\.|Estudiante QA G6/.test(e.salida));

    // 10–13. abortos sin cambios
    const casos: [string, ReturnType<typeof cli>][] = [
      ['10. host remoto', cli('aplicar', { DB_HOST: '10.255.255.1' })],
      ['11. base distinta de sipra_dev', cli('aplicar', { DB_NAME: 'postgres' })],
      ['12. ambiente distinto de dev', cli('aplicar', { SIPRA_AMBIENTE: 'qa' })],
      ['sin --base sipra_dev', cli('aplicar', {}, false)],
      ['DB_URL definida', cli('aplicar', { DB_URL: base })],
    ];
    for (const [d, r] of casos) ok(`${d} → aborta`, r.codigo !== 0 && /ABORTADO/.test(r.salida), r.salida.slice(-200));
    const intruso = randomUUID();
    await ds.query(`INSERT INTO usuarios (id, correo, nombre, rol) VALUES ($1, 'persona.no.qa@estudiante.cun.edu.co', 'Persona No QA', 'estudiante')`, [intruso]);
    await ds.query(`INSERT INTO practicas (id, estudiante_id, programa_id, escuela_id, ciclo, periodo_academico, modalidad, estado)
      VALUES ($1, $2, 'SIS-TGO', 'ESC-ING', 'profesional', '26G06', 'pasantia', 'documentacion')`, [`${PREFIJO_QA}000000000099`, intruso]);
    const r13 = cli('aplicar');
    ok('13. conjunto objetivo no demostrado como QA → aborta sin cambios', r13.codigo !== 0 && /cuatro criterios/.test(r13.salida) && empresasIniciales === await empresas(), r13.salida.slice(-200));
    await ds.query(`DELETE FROM practicas WHERE id = $1`, [`${PREFIJO_QA}000000000099`]);
    await ds.query(`DELETE FROM usuarios WHERE id = $1`, [intruso]);
    ok('tras los abortos, ninguna fila cambió', iguales(inicial, await huellas()) && empresasIniciales === await empresas());

    // 14–19. aplicar
    const a = cli('aplicar');
    ok('aplicar termina bien', a.codigo === 0, a.salida.slice(-300));
    const nuevas = (await ds.query(`SELECT id::text AS id FROM empresas WHERE NOT (id::text = ANY($1))`, [idsEmpresasIniciales]) as { id: string }[]).map((r) => r.id).sort();
    ok('14. aplicar crea únicamente las empresas sintéticas del demo', JSON.stringify(nuevas) === JSON.stringify([...IDS_EMPRESAS_DEMO].sort()), nuevas.join(','));
    const tras = await huellas();
    const trasSin = await sinEmpresa();
    const cambiadas = [...tras].filter(([k, v]) => inicial.get(k) !== v).map(([k]) => k);
    ok('15. solo cambian prácticas QA', cambiadas.length === 10 && cambiadas.every((id) => id.startsWith(PREFIJO_QA)), cambiadas.join(','));
    ok('15. y en ellas solo cambia empresa_id', iguales(inicialSin, trasSin));
    const asign = await ds.query(`SELECT id::text AS id, modalidad, empresa_id::text AS empresa FROM practicas WHERE id::text LIKE $1`, [`${PREFIJO_QA}%`]) as { id: string; modalidad: string; empresa: string }[];
    ok('16. internas (monitoría) → CUN', asign.filter((x) => x.modalidad === 'monitoria').every((x) => x.empresa === idEmpresaDemo(12)));
    ok('17. externas (pasantía) → empresas sintéticas (no CUN)', asign.filter((x) => x.modalidad === 'pasantia').every((x) => IDS_EMPRESAS_DEMO.includes(x.empresa) && x.empresa !== idEmpresaDemo(12)));
    const cat = (await ds.query(`SELECT count(*) FILTER (WHERE cc.codigo IS NULL)::int AS sin_ciiu, count(*) FILTER (WHERE dv.codigo IS NULL)::int AS sin_divipola
      FROM empresas e LEFT JOIN cat_ciiu cc ON cc.codigo = e.ciiu LEFT JOIN cat_divipola dv ON dv.codigo = e.divipola_municipio WHERE e.id::text = ANY($1)`, [[...IDS_EMPRESAS_DEMO]]))[0];
    ok('18/19. todos los CIIU y DIVIPOLA del demo existen en los catálogos', cat.sin_ciiu === 0 && cat.sin_divipola === 0, JSON.stringify(cat));

    // 20. idempotencia
    const a2 = cli('aplicar');
    ok('20. aplicar repetido es idempotente (mismas filas, mismo respaldo)', a2.codigo === 0 && iguales(tras, await huellas())
      && (await ds.query(`SELECT count(*)::int AS n FROM demo_reportes_dev_backup`))[0].n === 10, a2.salida.slice(-200));

    // 21. verificar
    const v = cli('verificar');
    ok('21. verificar demuestra la consistencia', v.codigo === 0 && !/FALLA/.test(v.salida), v.salida.slice(-400));

    // 22. revertir
    const rv = cli('revertir');
    ok('22. revertir termina bien', rv.codigo === 0, rv.salida.slice(-300));
    ok('22. revertir restaura EXACTAMENTE cada práctica (huella de la fila completa)', iguales(inicial, await huellas()));
    ok('22. y deja las empresas exactamente como estaban (borra solo las del demo)', empresasIniciales === await empresas());
    ok('22. y elimina el respaldo del demo', (await ds.query(`SELECT to_regclass('public.demo_reportes_dev_backup') IS NULL AS ok`))[0].ok === true);
  } finally {
    await ds.destroy();
    await admin.query('DROP DATABASE IF EXISTS sipra_dev WITH (FORCE)');
    await admin.destroy();
  }
  console.log(fallos ? `${fallos} FALLA(S)` : 'TODO EN VERDE');
  process.exit(fallos ? 1 : 0);
}

main().catch((e: Error) => { console.error(`ERROR ${e.message}`); process.exit(1); });
