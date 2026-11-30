/* eslint-disable no-console */
/**
 * DEMO LOCAL DE REPORTES sobre `sipra_dev` (y SOLO sobre `sipra_dev`).
 *
 * Distribuye las prácticas del conjunto sintético «QA G6» (documentado en DOCUMENTO-TECNICO, bitácora de G6) entre
 * organizaciones SINTÉTICAS para que Reportes → Organizaciones muestre una distribución creíble en la demostración.
 *
 *   npx ts-node --transpile-only herramientas/demo-reportes-dev.ts <estado|aplicar|verificar|revertir> --base sipra_dev
 *
 * A diferencia de `seed-reportes-1000.ts` (que sigue prohibiendo `sipra_dev`), esta herramienta existe para escribir en
 * `sipra_dev`, pero ABORTA salvo que se cumpla TODO:
 *   1. host local (localhost / 127.0.0.1 / ::1);  2. base EXACTA `sipra_dev`, confirmada por el servidor;
 *   3. puerto = el de la configuración local y el que reporta el servidor;  4. SIPRA_AMBIENTE=dev;
 *   5. el conjunto objetivo está DEMOSTRADO como QA G6 (cuatro criterios a la vez, ver `esPracticaQaG6`);
 *   6. se pasa `--base sipra_dev`.
 *
 * Qué toca: crea ~12 empresas SINTÉTICAS (IDs `00000000-0000-4000-8d00-…`, NIT en el rango 999…, nunca real) y cambia
 * únicamente `practicas.empresa_id` de las prácticas QA G6. Nada más: ni estudiante, programa, escuela, periodo, modalidad,
 * estado, documentos, decisiones, ARL, notas ni fechas. Interna o externa sale de `definicionModalidad()` (la misma regla
 * de Reportes). CIIU y DIVIPOLA se toman de los catálogos YA cargados (nunca se inventan códigos).
 *
 * Reversible: guarda el estado previo en `demo_reportes_dev_backup` (tabla auxiliar de desarrollo, NO una migración) y
 * `revertir` lo restaura exactamente y borra solo lo creado por el demo. La salida no contiene datos personales.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ModalidadPractica, definicionModalidad } from '../src/domain/entities/modalidad.entity';
import { Nit } from '../src/domain/value-objects/nit.vo';

export const VERSION_DEMO = 'demo-reportes-dev/v1';
export const BASE_PERMITIDA = 'sipra_dev';
const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
export const PREFIJO_QA = '00000000-0000-4000-8602-';
export const PERIODOS_QA = ['26G06', '26G07', '26G08'] as const;
const CORREO_QA = /^qa\.g6\.[0-9]+@estudiante\.cun\.edu\.co$/;
const NOMBRE_QA = /^Estudiante QA G6 [0-9]+$/;
export const TABLA_BACKUP = 'demo_reportes_dev_backup';

// ── Organizaciones sintéticas ──────────────────────────────────────────────

export interface DefinicionEmpresaDemo {
  n: number;
  razonSocial: string;
  /** Sección CIIU deseada: el código concreto se toma del catálogo cargado. */
  seccion: string;
  /** Municipio deseado (se busca por nombre en `cat_divipola`; nunca se escribe un código a mano). */
  ciudad: 'bogota' | 'medellin' | 'cali' | 'barranquilla' | 'bucaramanga' | 'cartagena';
  /** Peso en la distribución de prácticas externas. */
  peso: number;
  interna?: true;
}

export const EMPRESAS_DEMO: readonly DefinicionEmpresaDemo[] = [
  { n: 1, razonSocial: 'Empresa Sintética Andina S.A.S.', seccion: 'J', ciudad: 'bogota', peso: 8 },
  { n: 2, razonSocial: 'Empresa Sintética Horizonte S.A.S.', seccion: 'M', ciudad: 'medellin', peso: 7 },
  { n: 3, razonSocial: 'Empresa Sintética Nova S.A.S.', seccion: 'C', ciudad: 'cali', peso: 6 },
  { n: 4, razonSocial: 'Empresa Sintética Cumbre S.A.S.', seccion: 'G', ciudad: 'barranquilla', peso: 5 },
  { n: 5, razonSocial: 'Empresa Sintética Faro S.A.S.', seccion: 'H', ciudad: 'bucaramanga', peso: 4 },
  { n: 6, razonSocial: 'Empresa Sintética Ceiba S.A.S.', seccion: 'P', ciudad: 'cartagena', peso: 4 },
  { n: 7, razonSocial: 'Empresa Sintética Delta S.A.S.', seccion: 'I', ciudad: 'bogota', peso: 3 },
  { n: 8, razonSocial: 'Empresa Sintética Prisma S.A.S.', seccion: 'N', ciudad: 'medellin', peso: 2 },
  { n: 9, razonSocial: 'Empresa Sintética Sierra S.A.S.', seccion: 'K', ciudad: 'cali', peso: 2 },
  { n: 10, razonSocial: 'Empresa Sintética Vértice S.A.S.', seccion: 'Q', ciudad: 'bogota', peso: 1 },
  { n: 11, razonSocial: 'Empresa Sintética Aurora S.A.S.', seccion: 'J', ciudad: 'medellin', peso: 1 },
  { n: 12, razonSocial: 'CUN · Práctica interna (registro sintético de prueba)', seccion: 'P', ciudad: 'bogota', peso: 0, interna: true },
];

export const idEmpresaDemo = (n: number): string => `00000000-0000-4000-8d00-${String(n).padStart(12, '0')}`;
/** NIT sintético en el rango 999… (las personas jurídicas reales usan 800/830/860/890/900/901/902): nunca uno real. */
export const nitEmpresaDemo = (n: number): string => `9991000${String(n).padStart(2, '0')}`;
export const IDS_EMPRESAS_DEMO: readonly string[] = EMPRESAS_DEMO.map((e) => idEmpresaDemo(e.n));
export const NOMBRES_EMPRESAS_DEMO: readonly string[] = EMPRESAS_DEMO.map((e) => e.razonSocial);

const PATRON_CIUDAD: Readonly<Record<DefinicionEmpresaDemo['ciudad'], RegExp>> = {
  bogota: /^bogot/i, medellin: /^medell/i, cali: /^cali$/i, barranquilla: /^barranquilla$/i, bucaramanga: /^bucaramanga$/i,
  cartagena: /^cartagena/i,
};

// ── Guardas (puras) ────────────────────────────────────────────────────────

export interface Destino {
  host: string;
  puerto: number;
  base: string;
  ambiente: string | undefined;
  baseArgumento: string | undefined;
  /** Lo que reporta el SERVIDOR al conectarse (null antes de conectar). */
  servidor: { base: string; puerto: number } | null;
  /** DB_URL en el entorno: ambigua (la app la prefiere); esta herramienta solo acepta DB_*. */
  hayDbUrl: boolean;
}

export function validarDestino(d: Destino): string[] {
  const errores: string[] = [];
  if (d.hayDbUrl) errores.push('DB_URL está definida: esta herramienta solo acepta la conexión por DB_* de sipra_dev');
  if (!HOSTS_LOCALES.has(d.host)) errores.push('el host no es local');
  if (d.base !== BASE_PERMITIDA) errores.push(`la base configurada no es ${BASE_PERMITIDA}`);
  if (d.baseArgumento !== BASE_PERMITIDA) errores.push(`falta --base ${BASE_PERMITIDA} (confirmación explícita)`);
  if (d.ambiente !== 'dev') errores.push('SIPRA_AMBIENTE no es dev');
  if (!Number.isInteger(d.puerto) || d.puerto <= 0) errores.push('puerto inválido');
  if (d.servidor) {
    if (d.servidor.base !== BASE_PERMITIDA) errores.push(`el servidor no está en ${BASE_PERMITIDA}`);
    if (d.servidor.puerto !== d.puerto) errores.push('el puerto del servidor no coincide con el configurado');
  }
  return errores;
}

export interface FilaPractica {
  id: string;
  periodo: string;
  correo: string;
  nombre: string;
  modalidad: string;
  empresaId: string | null;
}

/** Una práctica es del conjunto QA G6 SOLO si cumple los cuatro criterios a la vez (no un LIKE suelto). */
export function esPracticaQaG6(p: Pick<FilaPractica, 'id' | 'periodo' | 'correo' | 'nombre'>): boolean {
  return p.id.startsWith(PREFIJO_QA) && (PERIODOS_QA as readonly string[]).includes(p.periodo) && CORREO_QA.test(p.correo) && NOMBRE_QA.test(p.nombre);
}

/**
 * El conjunto objetivo (todas las prácticas con el prefijo QA) debe estar DEMOSTRADO como sintético: si alguna con ese
 * prefijo no cumple los cuatro criterios, o ya apunta a una empresa que no es del demo, se aborta sin tocar nada.
 */
export function validarConjunto(conPrefijo: readonly FilaPractica[]): string[] {
  const errores: string[] = [];
  if (conPrefijo.length === 0) errores.push('no hay prácticas del conjunto QA G6');
  const noQa = conPrefijo.filter((p) => !esPracticaQaG6(p)).length;
  if (noQa > 0) errores.push(`${noQa} práctica(s) con el prefijo QA no cumplen los cuatro criterios: no se puede demostrar que son sintéticas`);
  const ajenas = conPrefijo.filter((p) => p.empresaId !== null && !IDS_EMPRESAS_DEMO.includes(p.empresaId)).length;
  if (ajenas > 0) errores.push(`${ajenas} práctica(s) QA ya tienen una empresa que no es del demo: no se sobrescribe`);
  return errores;
}

// ── Plan (puro y determinístico) ───────────────────────────────────────────

export interface CatalogosDemo {
  /** Sección CIIU → primer código (orden ascendente) de esa sección en `cat_ciiu`. */
  ciiuPorSeccion: ReadonlyMap<string, string>;
  /** Clave de ciudad → código DIVIPOLA encontrado por nombre en `cat_divipola`. */
  divipolaPorCiudad: ReadonlyMap<string, string>;
}

export interface EmpresaPlan { id: string; n: number; razonSocial: string; nitNumero: string; nitDv: number; ciiu: string; divipola: string; interna: boolean }
export interface PlanDemo { empresas: EmpresaPlan[]; asignaciones: { practicaId: string; empresaId: string }[]; errores: string[] }

export const esInterna = (modalidad: string): boolean => {
  try { return definicionModalidad(modalidad as ModalidadPractica).articulada; } catch { return false; }
};

/**
 * Reparto determinístico «round-robin ponderado suave»: siempre el mismo orden, ninguna empresa concentra las prácticas y
 * las de más peso no quedan todas juntas. Las prácticas se ordenan por id.
 */
export function ordenPonderado(pesos: readonly number[], total: number): number[] {
  const actual = pesos.map(() => 0);
  const suma = pesos.reduce((a, b) => a + b, 0);
  const salida: number[] = [];
  if (suma <= 0) return salida;
  for (let k = 0; k < total; k += 1) {
    for (let i = 0; i < pesos.length; i += 1) actual[i] += pesos[i];
    let mejor = 0;
    for (let i = 1; i < pesos.length; i += 1) if (actual[i] > actual[mejor]) mejor = i;
    actual[mejor] -= suma;
    salida.push(mejor);
  }
  return salida;
}

export function planDemo(practicasQa: readonly Pick<FilaPractica, 'id' | 'modalidad'>[], cat: CatalogosDemo): PlanDemo {
  const errores: string[] = [];
  const empresas: EmpresaPlan[] = EMPRESAS_DEMO.map((e) => {
    const ciiu = cat.ciiuPorSeccion.get(e.seccion);
    const divipola = cat.divipolaPorCiudad.get(e.ciudad);
    if (!ciiu) errores.push(`la sección CIIU ${e.seccion} no tiene códigos en cat_ciiu`);
    if (!divipola) errores.push(`la ciudad ${e.ciudad} no está en cat_divipola`);
    const nit = nitEmpresaDemo(e.n);
    return {
      id: idEmpresaDemo(e.n), n: e.n, razonSocial: e.razonSocial, nitNumero: nit, nitDv: Nit.calcularDigitoVerificacion(nit),
      ciiu: ciiu ?? '', divipola: divipola ?? '', interna: e.interna === true,
    };
  });
  const ordenadas = [...practicasQa].sort((a, b) => a.id.localeCompare(b.id));
  const internas = ordenadas.filter((p) => esInterna(p.modalidad));
  const externas = ordenadas.filter((p) => !esInterna(p.modalidad));
  const cun = empresas.find((e) => e.interna)!;
  const candidatas = EMPRESAS_DEMO.filter((e) => !e.interna);
  const orden = ordenPonderado(candidatas.map((e) => e.peso), externas.length);
  const asignaciones = [
    ...internas.map((p) => ({ practicaId: p.id, empresaId: cun.id })),
    ...externas.map((p, i) => ({ practicaId: p.id, empresaId: idEmpresaDemo(candidatas[orden[i]].n) })),
  ];
  return { empresas, asignaciones, errores };
}

// ── Base de datos ──────────────────────────────────────────────────────────

/** Una sola conexión (QueryRunner de TypeORM): BEGIN/COMMIT ocurren en la misma sesión. */
export interface Consulta { query: (sql: string, params?: unknown[]) => Promise<unknown> }

/** Filas de una consulta: el controlador de pg devuelve [filas, cantidad] para UPDATE/DELETE … RETURNING. */
async function filas(db: Consulta, sql: string, params?: unknown[]): Promise<Record<string, unknown>[]> {
  const r = (await db.query(sql, params)) as unknown[];
  return (Array.isArray(r) && Array.isArray(r[0]) ? r[0] : r) as Record<string, unknown>[];
}

export async function leerConjunto(db: Consulta): Promise<FilaPractica[]> {
  const rows = await filas(db,
    `SELECT p.id::text AS id, p.periodo_academico AS periodo, u.correo, u.nombre, p.modalidad, p.empresa_id::text AS empresa_id
       FROM practicas p JOIN usuarios u ON u.id = p.estudiante_id WHERE p.id::text LIKE $1 ORDER BY p.id`, [`${PREFIJO_QA}%`]);
  return rows.map((r) => ({
    id: r.id as string, periodo: r.periodo as string, correo: r.correo as string, nombre: r.nombre as string,
    modalidad: r.modalidad as string, empresaId: (r.empresa_id as string | null) ?? null,
  }));
}

export async function leerCatalogos(db: Consulta): Promise<CatalogosDemo> {
  const ciiu = await filas(db, `SELECT seccion, min(codigo) AS codigo FROM cat_ciiu WHERE seccion IS NOT NULL AND codigo <> seccion GROUP BY seccion`);
  const ciudades = await filas(db, `SELECT codigo, municipio FROM cat_divipola ORDER BY codigo`);
  const divipolaPorCiudad = new Map<string, string>();
  for (const [clave, patron] of Object.entries(PATRON_CIUDAD)) {
    const f = ciudades.find((c) => patron.test(String(c.municipio)));
    if (f) divipolaPorCiudad.set(clave, String(f.codigo));
  }
  return { ciiuPorSeccion: new Map(ciiu.map((r) => [String(r.seccion), String(r.codigo)])), divipolaPorCiudad };
}

async function existeBackup(db: Consulta): Promise<boolean> {
  return (await filas(db, `SELECT to_regclass('public.${TABLA_BACKUP}') IS NOT NULL AS hay`))[0].hay === true;
}

/** Empresas con los IDs o NIT del demo que NO son del demo (colisión): se aborta. */
async function colisiones(db: Consulta, plan: PlanDemo): Promise<number> {
  const rows = await filas(db,
    `SELECT count(*)::int AS n FROM empresas WHERE (id::text = ANY($1) OR nit_numero = ANY($2)) AND NOT (id::text = ANY($1) AND razon_social = ANY($3))`,
    [plan.empresas.map((e) => e.id), plan.empresas.map((e) => e.nitNumero), [...NOMBRES_EMPRESAS_DEMO]]);
  return rows[0].n as number;
}

export interface Resumen { [k: string]: unknown }

export async function estado(db: Consulta): Promise<Resumen> {
  const conjunto = await leerConjunto(db);
  const cat = await leerCatalogos(db);
  const plan = planDemo(conjunto.filter(esPracticaQaG6), cat);
  const aplicado = await existeBackup(db);
  const rows = await filas(db, `SELECT count(*) FILTER (WHERE empresa_id IS NULL)::int AS sin_empresa, count(*)::int AS total FROM practicas`);
  const porEmpresa = new Map<string, number>();
  for (const a of plan.asignaciones) porEmpresa.set(a.empresaId, (porEmpresa.get(a.empresaId) ?? 0) + 1);
  return {
    conjuntoQa: { conPrefijo: conjunto.length, cumplenCuatroCriterios: conjunto.filter(esPracticaQaG6).length, erroresConjunto: validarConjunto(conjunto) },
    practicas: rows[0], demoAplicado: aplicado,
    backup: aplicado ? (await filas(db, `SELECT count(*)::int AS n, min(version) AS version FROM ${TABLA_BACKUP}`))[0] : null,
    plan: {
      errores: plan.errores, colisiones: await colisiones(db, plan),
      internas: plan.asignaciones.filter((a) => a.empresaId === idEmpresaDemo(12)).length,
      externas: plan.asignaciones.filter((a) => a.empresaId !== idEmpresaDemo(12)).length,
      porEmpresa: plan.empresas.map((e) => ({ empresa: e.razonSocial, ciiu: e.ciiu, divipola: e.divipola, practicas: porEmpresa.get(e.id) ?? 0 })),
    },
  };
}

export async function aplicar(db: Consulta): Promise<Resumen> {
  const conjunto = await leerConjunto(db);
  const errores = validarConjunto(conjunto);
  const plan = planDemo(conjunto, await leerCatalogos(db));
  errores.push(...plan.errores);
  if ((await colisiones(db, plan)) > 0) errores.push('hay empresas con el id o el NIT del demo que no son del demo');
  if (errores.length) throw new Error(`ABORTADO sin cambios: ${errores.join('; ')}`);

  await db.query('BEGIN');
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS ${TABLA_BACKUP} (
      practica_id uuid PRIMARY KEY, empresa_id_anterior uuid, empresa_razon_social_anterior text,
      empresa_id_demo uuid NOT NULL, version text NOT NULL, guardado_en timestamptz NOT NULL DEFAULT now())`);
    for (const e of plan.empresas) {
      await db.query(
        `INSERT INTO empresas (id, razon_social, nit_numero, nit_dv, ciiu, divipola_municipio, solicitante_nombre, solicitante_correo, estado, senales)
         VALUES ($1, $2, $3, $4, $5, $6, 'Contacto sintético de demostración', $7, 'habilitada', '[]')
         ON CONFLICT (id) DO UPDATE SET razon_social = EXCLUDED.razon_social, ciiu = EXCLUDED.ciiu, divipola_municipio = EXCLUDED.divipola_municipio`,
        [e.id, e.razonSocial, e.nitNumero, e.nitDv, e.ciiu, e.divipola, `demo.reportes.${String(e.n).padStart(2, '0')}@ejemplo.invalid`]);
    }
    let asociadas = 0;
    for (const a of plan.asignaciones) {
      // El estado PREVIO se guarda una sola vez (un aplicar repetido no lo pisa).
      await db.query(
        `INSERT INTO ${TABLA_BACKUP} (practica_id, empresa_id_anterior, empresa_razon_social_anterior, empresa_id_demo, version)
         SELECT id, empresa_id, empresa_razon_social, $2, $3 FROM practicas WHERE id = $1 ON CONFLICT (practica_id) DO NOTHING`,
        [a.practicaId, a.empresaId, VERSION_DEMO]);
      const r = await filas(db,
        `UPDATE practicas SET empresa_id = $2 WHERE id = $1 AND (empresa_id IS NULL OR empresa_id::text = ANY($3)) AND empresa_id IS DISTINCT FROM $2::uuid RETURNING id`,
        [a.practicaId, a.empresaId, [...IDS_EMPRESAS_DEMO]]);
      asociadas += r.length;
    }
    await db.query('COMMIT');
    return { empresasDemo: plan.empresas.length, practicasQa: plan.asignaciones.length, asociacionesCambiadasEnEstaEjecucion: asociadas };
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

export async function verificar(db: Consulta): Promise<{ ok: boolean; comprobaciones: [string, boolean][] }> {
  const conjunto = await leerConjunto(db);
  const plan = planDemo(conjunto, await leerCatalogos(db));
  const c: [string, boolean][] = [];
  const esperado = new Map(plan.asignaciones.map((a) => [a.practicaId, a.empresaId]));
  c.push(['el conjunto QA G6 está demostrado (4 criterios)', validarConjunto(conjunto).length === 0]);
  c.push(['cada práctica QA apunta a su empresa del plan', conjunto.every((p) => p.empresaId === esperado.get(p.id))]);
  c.push(['internas (modalidad articulada) → CUN; externas → empresas sintéticas',
    conjunto.every((p) => (esInterna(p.modalidad) ? p.empresaId === idEmpresaDemo(12) : p.empresaId !== idEmpresaDemo(12)))]);
  const backup = (await existeBackup(db)) ? (await filas(db, `SELECT count(*)::int AS n FROM ${TABLA_BACKUP}`))[0].n : 0;
  c.push(['hay respaldo de cada práctica QA', backup === conjunto.length]);
  const emp = (await filas(db,
    `SELECT count(*)::int AS n, count(cc.codigo)::int AS con_ciiu, count(dv.codigo)::int AS con_divipola FROM empresas e
       LEFT JOIN cat_ciiu cc ON cc.codigo = e.ciiu LEFT JOIN cat_divipola dv ON dv.codigo = e.divipola_municipio WHERE e.id::text = ANY($1)`,
    [[...IDS_EMPRESAS_DEMO]]))[0];
  c.push(['existen todas las empresas del demo', emp.n === EMPRESAS_DEMO.length]);
  c.push(['todo CIIU y DIVIPOLA del demo existe en los catálogos', emp.con_ciiu === EMPRESAS_DEMO.length && emp.con_divipola === EMPRESAS_DEMO.length]);
  const ajenas = (await filas(db, `SELECT count(*)::int AS n FROM practicas WHERE empresa_id::text = ANY($1) AND id::text NOT LIKE $2`,
    [[...IDS_EMPRESAS_DEMO], `${PREFIJO_QA}%`]))[0].n;
  c.push(['ninguna práctica NO QA apunta a una empresa del demo', ajenas === 0]);
  const porEmpresa = new Map<string, number>();
  for (const p of conjunto) if (p.empresaId) porEmpresa.set(p.empresaId, (porEmpresa.get(p.empresaId) ?? 0) + 1);
  const max = Math.max(0, ...porEmpresa.values());
  c.push(['ninguna empresa concentra más del 25 % de las prácticas QA', conjunto.length === 0 || max / conjunto.length <= 0.25]);
  return { ok: c.every(([, v]) => v), comprobaciones: c };
}

export async function revertir(db: Consulta): Promise<Resumen> {
  if (!(await existeBackup(db))) throw new Error('ABORTADO: no hay respaldo del demo (no está aplicado)');
  const cambiadas = (await filas(db,
    `SELECT count(*)::int AS n FROM ${TABLA_BACKUP} b JOIN practicas p ON p.id = b.practica_id WHERE p.empresa_id IS DISTINCT FROM b.empresa_id_demo`))[0].n as number;
  if (cambiadas > 0) throw new Error(`ABORTADO sin cambios: ${cambiadas} práctica(s) cambiaron de empresa después del demo; revíselas antes de revertir`);
  await db.query('BEGIN');
  try {
    const restauradas = (await filas(db,
      `UPDATE practicas p SET empresa_id = b.empresa_id_anterior, empresa_razon_social = b.empresa_razon_social_anterior
         FROM ${TABLA_BACKUP} b WHERE p.id = b.practica_id RETURNING p.id`)).length;
    const borradas = (await filas(db,
      `DELETE FROM empresas e WHERE e.id::text = ANY($1) AND e.razon_social = ANY($2)
         AND NOT EXISTS (SELECT 1 FROM practicas p WHERE p.empresa_id = e.id) RETURNING e.id`,
      [[...IDS_EMPRESAS_DEMO], [...NOMBRES_EMPRESAS_DEMO]])).length;
    await db.query(`DROP TABLE ${TABLA_BACKUP}`);
    await db.query('COMMIT');
    return { practicasRestauradas: restauradas, empresasDemoBorradas: borradas };
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// ── CLI ────────────────────────────────────────────────────────────────────

/** DB_* y SIPRA_AMBIENTE: del entorno, o del `.env` local de la raíz del repositorio si no están definidos. */
export function configuracionLocal(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  try {
    for (const l of readFileSync(join(__dirname, '..', '..', '..', '.env'), 'utf8').split(/\r?\n/)) {
      const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2].trim();
    }
  } catch { /* sin .env: solo el entorno */ }
  for (const k of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'SIPRA_AMBIENTE', 'DB_URL']) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  return env;
}

async function main(): Promise<void> {
  const [comando] = process.argv.slice(2);
  const i = process.argv.indexOf('--base');
  const baseArgumento = i >= 0 ? process.argv[i + 1] : undefined;
  if (!['estado', 'aplicar', 'verificar', 'revertir'].includes(comando ?? '')) {
    throw new Error('Uso: demo-reportes-dev.ts <estado|aplicar|verificar|revertir> --base sipra_dev');
  }
  const env = configuracionLocal();
  const destino: Destino = {
    host: (env.DB_HOST ?? '').trim(), puerto: Number(env.DB_PORT), base: (env.DB_NAME ?? '').trim(), ambiente: env.SIPRA_AMBIENTE,
    baseArgumento, servidor: null, hayDbUrl: Boolean(env.DB_URL?.trim()),
  };
  let errores = validarDestino(destino);
  if (errores.length) throw new Error(`ABORTADO (antes de conectar): ${errores.join('; ')}`);
  const ds = await new DataSource({
    type: 'postgres', host: destino.host, port: destino.puerto, username: env.DB_USER, password: env.DB_PASSWORD, database: destino.base, ssl: false,
  }).initialize();
  const db = ds.createQueryRunner();
  await db.connect();
  try {
    const s = (await filas(db, `SELECT current_database() AS base, inet_server_port() AS puerto`))[0];
    errores = validarDestino({ ...destino, servidor: { base: String(s.base), puerto: Number(s.puerto) } });
    if (errores.length) throw new Error(`ABORTADO (servidor): ${errores.join('; ')}`);
    console.log(`Destino verificado: ${String(s.base)} en ${destino.host}:${String(s.puerto)} (SIPRA_AMBIENTE=dev).`);
    if (comando === 'estado' || comando === 'verificar') await db.query('BEGIN READ ONLY');
    if (comando === 'estado') console.log(JSON.stringify(await estado(db), null, 1));
    if (comando === 'aplicar') console.log(JSON.stringify(await aplicar(db), null, 1));
    if (comando === 'verificar') {
      const v = await verificar(db);
      for (const [d, ok] of v.comprobaciones) console.log(`${ok ? 'OK   ' : 'FALLA'}  ${d}`);
      if (!v.ok) process.exitCode = 1;
    }
    if (comando === 'revertir') console.log(JSON.stringify(await revertir(db), null, 1));
    if (comando === 'estado' || comando === 'verificar') await db.query('ROLLBACK');
  } finally {
    await db.release();
    await ds.destroy();
  }
}

if (require.main === module) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
