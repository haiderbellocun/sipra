import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import type { AlmacenamientoPort } from '../../../../domain/ports/out/servicios-externos.port';
import { ESTADO_OPERATIVO, EstadoPractica } from '../../../../domain/entities/practica.entity';
import { EstadoDocumento, TipoDocumento } from '../../../../domain/entities/documento.entity';
import { LIMITES_LECTURA_EPS } from '../../../../domain/services/lectura-local.domain-service';
import { PdfTrabajador } from '../../../adapters/lectura-local/pdfjs.lector';
import {
  BitacoraOrm, DocumentoOrm, ObligacionOrm, PeriodoOrm, PracticaOrm, UsuarioOrm,
} from '../entities/todas.orm-entity';
import { ValidacionEpsOrm } from '../entities/validacion-eps.orm-entity';
import { ValidacionActaOrm } from '../entities/validacion-acta.orm-entity';
import {
  BitacoraMapper, DocumentoMapper, ObligacionMapper, PeriodoMapper, PracticaMapper, UsuarioMapper,
} from '../../../adapters/persistence/postgres/mappers';
import { ValidacionEpsMapper } from '../../../adapters/persistence/postgres/validacion-eps.adapter';
import { ValidacionActaMapper } from '../../../adapters/persistence/postgres/validacion-acta.adapter';
import { AlmacenamientoGcsAdapter, AlmacenamientoLocalAdapter } from '../../../adapters/storage/almacenamiento.adapter';
import { opcionesDataSource } from '../opciones-datasource';
import {
  DefinicionEscenario, EMPRESA_SINTETICA, ESCENARIOS, estudianteDeEscenario, idEscenario, PREFIJO_ESCENARIOS, PROGRAMAS_ESCENARIOS,
  TIPO_ID,
} from './escenarios-practicas.datos';
import { construirEscenario, PlanEscenario } from './escenarios-practicas.construccion';
import {
  epsDeEscenario, generarDocumentoEscenario, nombreArchivoEscenario, rutaDocumentoEscenario,
} from './escenarios-practicas.documentos';
import { EMISORES_EPS, tieneMarcaSintetica } from './documentos-sinteticos';
import {
  distribuirTutores, DocumentoRevisado, EntornoNoPermitidoError, FilaEscenario, PracticaRevisada, TutorDisponible,
  validarEntornoEscenarios, validarNombreBase, verificarDocumentos, verificarFilas, verificarPlanes,
} from './escenarios-practicas.verificacion';

/**
 * Siembra los 20 escenarios funcionales de prácticas (E01–E20) y los verifica. EXCLUSIVO DE DEV.
 *
 *   SIPRA_AMBIENTE=dev npm run seed:escenarios --workspace=@sipra/api -- crear --base sipra_dev
 *   SIPRA_AMBIENTE=dev npm run seed:escenarios --workspace=@sipra/api -- verificar --base sipra_dev
 *   SIPRA_AMBIENTE=dev npm run seed:escenarios --workspace=@sipra/api -- actualizar-documentos --base sipra_dev
 *
 * Guardas (todas antes de escribir nada):
 *  - `SIPRA_AMBIENTE` exactamente `dev` (sin valor por defecto): qa, pre y prod se rechazan;
 *  - `--base` explícito, igual a `current_database()` y sin nombre de otro ambiente;
 *  - conexión local (base local o Cloud SQL Auth Proxy en 127.0.0.1) o socket de Cloud SQL;
 *  - ningún usuario ajeno al espacio reservado con el mismo correo o documento.
 *
 * Idempotente: los IDs son fijos (`00000000-0000-4000-8e5c-…`); un escenario cuya práctica ya existe NO se toca (aunque
 * alguien lo haya modificado probando: no se revierte ni se borra nada). Cada escenario se escribe en su propia transacción.
 * No borra los tres estudiantes sintéticos base ni ningún otro dato. No escribe auditoría: es una carga de datos, no un
 * acto de una persona (igual que `ejecutar-semillas.ts`).
 *
 * Documentos: un PDF SINTÉTICO con apariencia institucional por versión (`documentos-sinteticos.ts`: emisores ficticios,
 * pie «SIMULACIÓN SIPRA · SIN VALIDEZ» y marca en metadatos), guardado con el puerto de almacenamiento configurado
 * (`STORAGE_DRIVER`: local o el bucket GCS de dev) en una ruta determinista por documento: repetir no duplica archivos.
 * `actualizar-documentos` reemplaza los PDF de escenarios sembrados con la versión anterior de la herramienta (genéricos),
 * sin tocar el resto: solo los archivos y sus columnas (nombre, ruta, tamaño, huella).
 * Salida: solo códigos de escenario, conteos e IDs; nunca correos, nombres ni documentos.
 */

const HOSTS_LOCALES = ['127.0.0.1', 'localhost', '::1', '[::1]'];
const CODIGO_GUARDA = 2;

export function abortar(mensaje: string): never {
  console.error(`✖ ${mensaje}`);
  process.exit(CODIGO_GUARDA);
}

type Comando = 'crear' | 'verificar' | 'actualizar-documentos';
const COMANDOS: readonly string[] = ['crear', 'verificar', 'actualizar-documentos'];

function argumentos(): { comando: Comando; base: string } {
  const [, , comando, ...resto] = process.argv;
  if (!COMANDOS.includes(comando)) abortar('Comando: crear | verificar | actualizar-documentos  (con --base <nombre de la base>)');
  const i = resto.indexOf('--base');
  const base = i >= 0 ? resto[i + 1] : undefined;
  if (!base) abortar('Indique la base esperada con --base <nombre> (confirmación explícita).');
  return { comando: comando as Comando, base };
}

export function validarConexion(): void {
  const url = process.env.DB_URL?.trim();
  const socket = process.env.DB_SOCKET_PATH?.trim();
  if (socket) return;
  const host = url ? new URL(url).hostname : (process.env.DB_HOST ?? 'localhost');
  if (!HOSTS_LOCALES.includes(host)) {
    abortar(`Host no local («${host}»). Para la base de dev en GCP use el Cloud SQL Auth Proxy en 127.0.0.1.`);
  }
}

export async function confirmarBase(m: EntityManager, base: string): Promise<void> {
  const [{ actual }]: { actual: string }[] = await m.query('SELECT current_database() AS actual');
  if (actual !== base) abortar(`La conexión apunta a «${actual}», no a «${base}».`);
  validarNombreBase(actual);
  const [{ n }] = await m.query(
    `SELECT count(*)::int AS n FROM information_schema.tables
     WHERE table_schema = current_schema()
       AND table_name IN ('usuarios','practicas','documentos','validaciones_eps','validaciones_acta_iniciacion','periodos_academicos')`,
  );
  if (n !== 6) abortar('La base no tiene el esquema de SIPRA migrado.');
}

export function almacenamiento(): AlmacenamientoPort {
  const config = new ConfigService();
  return config.get<string>('STORAGE_DRIVER') === 'gcs' ? new AlmacenamientoGcsAdapter(config) : new AlmacenamientoLocalAdapter(config);
}

/** pdf.js en su hilo (el mismo lector de la aplicación) para rasterizar las versiones «escaneadas». */
let trabajadorPdf: PdfTrabajador | null = null;
export function lectorPdf(): PdfTrabajador {
  trabajadorPdf ??= new PdfTrabajador();
  return trabajadorPdf;
}
export const renderizar = async (pdf: Buffer): Promise<Buffer> => (await lectorPdf().renderizar(pdf, 1, LIMITES_LECTURA_EPS)).imagen;
/** Cierra el hilo de pdf.js (si se abrió). */
export async function terminarLectorPdf(): Promise<void> {
  await trabajadorPdf?.terminar();
  trabajadorPdf = null;
}

// ── crear ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Contexto {
  tutores: TutorDisponible[];
  decisorId: string;
  empresa: { id: string | null; razonSocial: string; nit: string };
  periodos: Map<string, ReturnType<typeof PeriodoMapper.aDominio>>;
}

export async function cargarContexto(m: EntityManager): Promise<Contexto> {
  const codigos = [...new Set(ESCENARIOS.map((e) => e.periodo))];
  const periodos = new Map((await m.getRepository(PeriodoOrm).find()).filter((p) => codigos.includes(p.codigo)).map((p) => [p.codigo, PeriodoMapper.aDominio(p)]));
  const faltan = codigos.filter((c) => !periodos.has(c));
  if (faltan.length) abortar(`Faltan periodos en periodos_academicos: ${faltan.join(', ')} (no se crean periodos).`);

  const filasTutores: { id: string; escuelas: string[] | null }[] = await m.query(
    `SELECT id, escuelas FROM usuarios WHERE rol = 'tutor' AND activo ORDER BY correo`,
  );
  const tutores: TutorDisponible[] = filasTutores.map((t) => ({ id: t.id, escuelas: t.escuelas ?? [] }));
  if (tutores.length === 0) abortar('No hay docentes (rol tutor) activos: los escenarios con docente no se pueden asignar.');

  const [decisor] = await m.query(
    `SELECT id FROM usuarios WHERE activo AND rol IN ('coordinador','administrador') AND permiso = 'escritura'
     ORDER BY (rol = 'coordinador') DESC, correo LIMIT 1`,
  );
  if (!decisor) abortar('No hay coordinación ni administración activa con escritura para figurar en las decisiones sintéticas.');

  // Solo una empresa de las semillas base (espacio reservado …-8000-…, sintética): una empresa real registrada en dev
  // nunca aparece en un acta o certificación inventada. Sin ella, una organización ficticia solo de texto.
  const [empresa] = await m.query(
    `SELECT id, razon_social, nit_numero FROM empresas WHERE estado = 'habilitada' AND id::text LIKE '00000000-0000-4000-8000-%'
     ORDER BY id LIMIT 1`,
  );
  return {
    tutores, decisorId: decisor.id, periodos,
    empresa: empresa
      ? { id: empresa.id, razonSocial: empresa.razon_social, nit: empresa.nit_numero }
      : { id: null, razonSocial: EMPRESA_SINTETICA.razonSocial, nit: EMPRESA_SINTETICA.nit },
  };
}

async function exigirSinColisiones(m: EntityManager, planes: PlanEscenario[]): Promise<void> {
  const correos = planes.map((p) => p.estudiante.correo);
  const documentos = planes.map((p) => p.estudiante.documento);
  const [{ n }] = await m.query(
    `SELECT count(*)::int AS n FROM usuarios
     WHERE (lower(correo) = ANY($1::text[]) OR documento = ANY($2::text[])) AND id::text NOT LIKE $3`,
    [correos, documentos, `${PREFIJO_ESCENARIOS}%`],
  );
  if (n > 0) abortar(`${n} usuario(s) fuera del espacio reservado ya usan un correo o documento de los escenarios: no se sobrescribe nada.`);
}

async function guardarArchivos(plan: PlanEscenario, almacen: AlmacenamientoPort): Promise<void> {
  for (const d of plan.documentos) {
    const pdf = await generarDocumentoEscenario({
      definicion: plan.definicion, estudiante: estudianteDeEscenario(plan.definicion.numero), practica: plan.practica,
      documento: d, aprobado: d.estado === EstadoDocumento.APROBADO,
    }, renderizar);
    const ruta = rutaDocumentoEscenario(d);
    await almacen.guardar(ruta, pdf, 'application/pdf');
    d.rutaAlmacenamiento = ruta;
    d.tamanoBytes = pdf.length;
    d.hashSha256 = createHash('sha256').update(pdf).digest('hex');
  }
}

/** INSERT estricto (nunca un upsert): si la fila ya existiera, la transacción del escenario falla y no se escribe nada. */
export function insertar<T extends ObjectLiteral>(m: EntityManager, clase: EntityTarget<T>, filas: T | T[]): Promise<unknown> {
  return m.createQueryBuilder().insert().into(clase).values(filas).execute();
}

export async function insertarPlan(m: EntityManager, plan: PlanEscenario): Promise<void> {
  const yaEstudiante: unknown[] = await m.query('SELECT 1 FROM usuarios WHERE id = $1', [plan.estudiante.id]);
  if (yaEstudiante.length === 0) await insertar(m, UsuarioOrm, UsuarioMapper.aOrm(plan.estudiante));
  await insertar(m, PracticaOrm, PracticaMapper.aOrm(plan.practica));
  // Versión 1 antes que la 2: así quedan en el orden en que el sistema las habría recibido.
  for (const d of [...plan.documentos].sort((a, b) => a.version - b.version)) await insertar(m, DocumentoOrm, DocumentoMapper.aOrm(d));
  for (const v of plan.validacionesEps) await insertar(m, ValidacionEpsOrm, ValidacionEpsMapper.aOrm(v));
  for (const v of plan.validacionesActa) await insertar(m, ValidacionActaOrm, ValidacionActaMapper.aOrm(v));
  if (plan.obligaciones.length) await insertar(m, ObligacionOrm, plan.obligaciones.map((o) => ObligacionMapper.aOrm(o)));
  for (const b of plan.bitacora) await insertar(m, BitacoraOrm, BitacoraMapper.aOrm(b));
}

const ETIQUETA_OPERATIVA: Record<string, string> = {
  inscrito: 'Inscrito', en_practica: 'En práctica', reprobado: 'Reprobado', cerrado: 'Cerrado', anulado: 'Anulado',
};

export async function crear(m: EntityManager): Promise<number> {
  const ctx = await cargarContexto(m);
  const asignacion = distribuirTutores(ESCENARIOS, ctx.tutores);
  const ahora = new Date();
  const planes = ESCENARIOS.map((e) => construirEscenario(e, {
    ahora, periodo: ctx.periodos.get(e.periodo)!, tutorId: asignacion.get(e.codigo)?.id ?? null,
    decisorId: ctx.decisorId, empresa: ctx.empresa,
  }));
  const problemas = verificarPlanes(planes);
  if (problemas.length) abortar(`Los escenarios no superan la verificación previa:\n  - ${problemas.join('\n  - ')}`);
  await exigirSinColisiones(m, planes);

  const yaCreadas: { id: string }[] = await m.query(
    'SELECT id FROM practicas WHERE id = ANY($1::uuid[])', [planes.map((p) => p.practica.id)],
  );
  const existentes = new Set(yaCreadas.map((r) => r.id));
  const almacen = almacenamiento();
  let creados = 0;
  console.log('\nSIPRA PRÁCTICAS — escenarios funcionales sintéticos (dev)\n');
  for (const plan of planes) {
    const d = plan.definicion;
    if (existentes.has(plan.practica.id)) {
      console.log(`  · ${d.codigo}  ya existía: sin cambios`);
      continue;
    }
    await guardarArchivos(plan, almacen);
    await m.transaction((t) => insertarPlan(t, plan));
    creados += 1;
    console.log(`  ✓ ${d.codigo}  ${d.titulo.padEnd(48)} ${ETIQUETA_OPERATIVA[plan.estadoOperativo].padEnd(12)} docs ${plan.documentos.length}`);
  }
  console.log(`\n${creados} escenario(s) creado(s), ${planes.length - creados} ya existía(n).`);
  await resumen(m);
  if (planes.some((p) => p.definicion.sustitucion)) {
    console.log('\nNota E05: la matriz oficial exige documentos en todas las modalidades; «0 documentos exigidos» no es reproducible.');
  }
  return creados;
}

async function resumen(m: EntityManager): Promise<void> {
  const filas: { estado: EstadoPractica; tutor_id: string | null }[] = await m.query(
    'SELECT estado, tutor_id FROM practicas WHERE id::text LIKE $1', [`${PREFIJO_ESCENARIOS}${TIPO_ID.practica}%`],
  );
  const [{ n: estudiantes }] = await m.query(
    'SELECT count(*)::int AS n FROM usuarios WHERE id::text LIKE $1', [`${PREFIJO_ESCENARIOS}${TIPO_ID.estudiante}%`],
  );
  const porEstado = new Map<string, number>();
  const porTutor = new Map<string, number>();
  for (const f of filas) {
    const op = ETIQUETA_OPERATIVA[ESTADO_OPERATIVO[f.estado]];
    porEstado.set(op, (porEstado.get(op) ?? 0) + 1);
    const t = f.tutor_id ? `docente ${f.tutor_id}` : 'sin docente';
    porTutor.set(t, (porTutor.get(t) ?? 0) + 1);
  }
  console.log(`\nEstudiantes de escenario: ${estudiantes} · prácticas: ${filas.length}`);
  console.log(`Por estado: ${['Inscrito', 'En práctica', 'Reprobado', 'Cerrado'].map((e) => `${e} ${porEstado.get(e) ?? 0}`).join(' · ')}`);
  console.log(`Por docente: ${[...porTutor.entries()].sort().map(([t, n]) => `${t} → ${n}`).join(' · ')}`);
}

// ── actualizar-documentos ─────────────────────────────────────────────────────────────────────────────────────────

const definicionPorPractica = new Map(ESCENARIOS.map((e) => [idEscenario('practica', e.numero), e]));

/**
 * Sustituye los PDF de los escenarios ya sembrados por los documentos institucionales sintéticos. Los genera con los datos
 * QUE YA ESTÁN en la base (práctica y versión del documento), así el contenido sigue coincidiendo con las lecturas
 * guardadas. Solo cambia: el archivo (ruta determinista, sin duplicar), nombre visible, tamaño y huella del documento,
 * y la EPS leída en la validación sintética (para que la Mesa muestre la misma EPS que el PDF). No borra nada: el
 * archivo anterior queda en el almacenamiento. Un documento cuyo archivo ya es el actual no se toca (idempotente).
 */
export async function actualizarDocumentos(m: EntityManager): Promise<number> {
  const almacen = almacenamiento();
  const documentos = await m.getRepository(DocumentoOrm).createQueryBuilder('d')
    .where('d.id::text LIKE :p', { p: `${PREFIJO_ESCENARIOS}${TIPO_ID.documento}%` }).orderBy('d.id').getMany();
  const practicas = new Map((await m.getRepository(PracticaOrm).createQueryBuilder('p')
    .where('p.id::text LIKE :p', { p: `${PREFIJO_ESCENARIOS}${TIPO_ID.practica}%` }).getMany())
    .map((p) => [p.id, PracticaMapper.aDominio(p).instantanea()]));
  let actualizados = 0;
  console.log('\nSIPRA PRÁCTICAS — actualización de documentos sintéticos de escenarios (dev)\n');
  for (const orm of documentos) {
    const d = DocumentoMapper.aDominio(orm).instantanea();
    const def = definicionPorPractica.get(d.practicaId);
    const practica = practicas.get(d.practicaId);
    if (!def || !practica) continue;
    const ruta = rutaDocumentoEscenario(d);
    const nombre = nombreArchivoEscenario(def, d.tipo, d.version, d.cargadoEn);
    let actual: Buffer | null = null;
    try { actual = await almacen.leer(d.rutaAlmacenamiento); } catch { /* archivo ausente: se regenera */ }
    const vigente = actual !== null && tieneMarcaSintetica(actual) && d.rutaAlmacenamiento === ruta && d.nombreOriginal === nombre
      && createHash('sha256').update(actual).digest('hex') === d.hashSha256;
    if (vigente) continue;
    const aprobado = d.estado === EstadoDocumento.APROBADO;
    const pdf = await generarDocumentoEscenario({
      definicion: def, estudiante: estudianteDeEscenario(def.numero), practica, documento: d, aprobado,
    }, renderizar);
    await almacen.guardar(ruta, pdf, 'application/pdf');
    await m.transaction(async (t) => {
      await t.query(
        'UPDATE documentos SET nombre_original = $2, ruta_almacenamiento = $3, tamano_bytes = $4, hash_sha256 = $5 WHERE id = $1',
        [d.id, nombre, ruta, pdf.length, createHash('sha256').update(pdf).digest('hex')],
      );
      if (d.tipo === TipoDocumento.CERTIFICADO_EPS) {
        const eps = EMISORES_EPS[epsDeEscenario(def, def.eps ?? 'valido', aprobado)];
        await t.query(
          `UPDATE validaciones_eps
           SET datos_extraidos = jsonb_set(jsonb_set(datos_extraidos, '{eps}', to_jsonb($2::text)), '{epsClave}', to_jsonb($3::text))
           WHERE documento_id = $1 AND id::text LIKE $4 AND datos_extraidos ? 'eps'`,
          [d.id, eps.nombre.toUpperCase(), eps.clave, `${PREFIJO_ESCENARIOS}%`],
        );
      }
    });
    actualizados += 1;
    console.log(`  ✓ ${def.codigo}  ${d.tipo} v${d.version}`);
  }
  console.log(`\n${actualizados} documento(s) actualizado(s); ${documentos.length - actualizados} ya estaban al día.`);
  return actualizados;
}

// ── verificar ──────────────────────────────────────────────────────────────────────────────────────────────────────

export async function verificar(m: EntityManager): Promise<number> {
  let fallos = 0;
  const comprobar = (descripcion: string, ok: boolean, detalle = ''): void => {
    if (!ok) fallos += 1;
    console.log(`${ok ? 'OK   ' : 'FALLA'}  ${descripcion}${ok || !detalle ? '' : `  → ${detalle}`}`);
  };
  const advertir = (descripcion: string): void => console.log(`AVISO  ${descripcion}`);

  const usuarios = await m.getRepository(UsuarioOrm).createQueryBuilder('u')
    .where('u.id::text LIKE :p', { p: `${PREFIJO_ESCENARIOS}${TIPO_ID.estudiante}%` }).getMany();
  const practicas = await m.getRepository(PracticaOrm).createQueryBuilder('p')
    .where('p.id::text LIKE :p', { p: `${PREFIJO_ESCENARIOS}${TIPO_ID.practica}%` }).getMany();
  const usuariosD = usuarios.map((u) => UsuarioMapper.aDominio(u).instantanea());
  const practicasD = practicas.map((p) => PracticaMapper.aDominio(p).instantanea());

  comprobar(`exactamente 20 estudiantes nuevos (${usuariosD.length})`, usuariosD.length === 20);
  comprobar(`exactamente 20 prácticas nuevas (${practicasD.length})`, practicasD.length === 20);

  const filas: FilaEscenario[] = ESCENARIOS.map((e) => {
    const u = usuariosD.find((x) => x.id === idEscenario('estudiante', e.numero));
    const p = practicasD.find((x) => x.id === idEscenario('practica', e.numero)) ?? null;
    return {
      codigo: e.codigo, esperado: e,
      estudiante: u ?? { id: '', correo: '', nombre: '', documento: null, rol: null, activo: false },
      practica: p,
    };
  }).filter((f) => f.estudiante.id);
  const problemas = verificarFilas(filas);
  comprobar('rol estudiante, activos, correos y documentos únicos, sin PII real, estados, fechas, ARL y cierre coherentes', problemas.length === 0, problemas.join(' | '));

  const coincidencias = await m.query(
    `SELECT count(*)::int AS n FROM usuarios
     WHERE (lower(correo) = ANY($1::text[]) OR documento = ANY($2::text[])) AND id::text NOT LIKE $3`,
    [usuariosD.map((u) => u.correo.toLowerCase()), usuariosD.map((u) => u.documento), `${PREFIJO_ESCENARIOS}%`],
  );
  comprobar('ningún otro usuario comparte correo o documento con los escenarios', coincidencias[0].n === 0);

  const huerfanos = await m.query(
    `SELECT
       (SELECT count(*)::int FROM practicas p WHERE p.id::text LIKE $1 AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = p.estudiante_id)) AS practicas,
       (SELECT count(*)::int FROM documentos d WHERE d.id::text LIKE $1 AND NOT EXISTS (SELECT 1 FROM practicas p WHERE p.id = d.practica_id)) AS documentos,
       (SELECT count(*)::int FROM validaciones_eps v WHERE v.id::text LIKE $1 AND NOT EXISTS (SELECT 1 FROM documentos d WHERE d.id = v.documento_id)) AS eps,
       (SELECT count(*)::int FROM validaciones_acta_iniciacion v WHERE v.id::text LIKE $1 AND NOT EXISTS (SELECT 1 FROM documentos d WHERE d.id = v.documento_id)) AS actas,
       (SELECT count(*)::int FROM usuarios u WHERE u.id::text LIKE $2 AND NOT EXISTS (SELECT 1 FROM practicas p WHERE p.estudiante_id = u.id)) AS sin_practica`,
    [`${PREFIJO_ESCENARIOS}%`, `${PREFIJO_ESCENARIOS}${TIPO_ID.estudiante}%`],
  );
  const h = huerfanos[0];
  comprobar('sin huérfanos (prácticas, documentos, validaciones) y todo estudiante con su práctica',
    h.practicas + h.documentos + h.eps + h.actas + h.sin_practica === 0, JSON.stringify(h));

  const tutores: { id: string; tutor_id: string; escuela_id: string; rol: string | null; activo: boolean | null; escuelas: string[] | null }[] = await m.query(
    `SELECT p.id, p.tutor_id, p.escuela_id, u.rol, u.activo, u.escuelas FROM practicas p LEFT JOIN usuarios u ON u.id = p.tutor_id
     WHERE p.id::text LIKE $1 AND p.tutor_id IS NOT NULL`, [`${PREFIJO_ESCENARIOS}${TIPO_ID.practica}%`],
  );
  comprobar('docente válido (rol tutor y activo) donde aplica', tutores.every((t) => t.rol === 'tutor' && t.activo === true));
  const sinAlcance = tutores.filter((t) => !(t.escuelas ?? []).includes(t.escuela_id)).length;
  if (sinAlcance) advertir(`${sinAlcance} práctica(s) con un docente sin alcance sobre su escuela (no hay docente activo de esa escuela).`);

  const periodos: { id: string; dentro: boolean | null }[] = await m.query(
    `SELECT p.id, (p.fecha_inicio::date >= pa.fecha_inicio AND p.fecha_fin::date <= pa.fecha_fin) AS dentro
     FROM practicas p LEFT JOIN periodos_academicos pa ON pa.codigo = p.periodo_academico WHERE p.id::text LIKE $1`,
    [`${PREFIJO_ESCENARIOS}${TIPO_ID.practica}%`],
  );
  comprobar('periodo existente y fechas dentro del periodo', periodos.every((p) => p.dentro === true));

  const programas = new Set<string>(Object.values(PROGRAMAS_ESCENARIOS).map((p) => p.programaId));
  comprobar('programa del catálogo de matrícula disponible', practicasD.every((p) => programas.has(p.programaId)));

  const [{ n: base }] = await m.query(
    `SELECT count(*)::int AS n FROM usuarios WHERE id IN ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000013')`,
  );
  comprobar(`los tres estudiantes sintéticos base siguen presentes (${base}/3)`, base === 3);

  const documentos = await m.getRepository(DocumentoOrm).createQueryBuilder('d')
    .where('d.id::text LIKE :p', { p: `${PREFIJO_ESCENARIOS}${TIPO_ID.documento}%` }).getMany();
  const almacen = almacenamiento();
  const revisados: DocumentoRevisado[] = [];
  for (const orm of documentos) {
    const d = DocumentoMapper.aDominio(orm).instantanea();
    const def: DefinicionEscenario | undefined = definicionPorPractica.get(d.practicaId);
    let contenido: Buffer | null = null;
    let texto = '';
    try {
      contenido = await almacen.leer(d.rutaAlmacenamiento);
      texto = (await lectorPdf().extraerTexto(contenido, LIMITES_LECTURA_EPS)).porPagina.map((p) => p.texto).join(' ').trim();
    } catch { /* ausente o ilegible: lo reporta la comprobación */ }
    revisados.push({
      id: d.id, codigo: def?.codigo ?? '¿?', tipo: d.tipo, version: d.version, estado: d.estado, practicaId: d.practicaId,
      ruta: d.rutaAlmacenamiento, hash: d.hashSha256, nombreOriginal: d.nombreOriginal, contenido, texto,
    });
  }
  const legibles = revisados.filter((r) => r.contenido && createHash('sha256').update(r.contenido).digest('hex') === r.hash).length;
  comprobar(`archivo de cada documento presente en el almacenamiento con su huella (${legibles}/${documentos.length})`, legibles === documentos.length);
  const revisadas: PracticaRevisada[] = ESCENARIOS.flatMap((e) => {
    const p = practicasD.find((x) => x.id === idEscenario('practica', e.numero));
    return p ? [{
      codigo: e.codigo, documentoEstudiante: estudianteDeEscenario(e.numero).documento, modalidad: p.modalidad,
      responsableArlPractica: p.responsableArlPractica, tipoRemuneracion: p.tipoRemuneracion,
    }] : [];
  });
  const problemasDocs = verificarDocumentos(revisados, revisadas);
  comprobar('documentos: PDF no vacío, marca sintética en metadatos, ruta de la práctica, sin duplicados, nombres naturales; '
    + 'discrepancias reales (E08, E09, E13, E14), coincidencias (E07, E12), escaneos (E06, E10), E11 con dos versiones, '
    + 'E15/E16 completos', problemasDocs.length === 0, problemasDocs.join(' | '));
  if (revisados.some((r) => r.contenido && !tieneMarcaSintetica(r.contenido))) {
    advertir('Hay documentos de una versión anterior de la herramienta: ejecute `actualizar-documentos`.');
  }

  const lecturas: { documento_id: string; coincidencia: string; vigencia: string; critica: boolean }[] = await m.query(
    `SELECT documento_id, coincidencia, vigencia_certificado AS vigencia, hay_bandera_critica AS critica
     FROM validaciones_eps WHERE id::text LIKE $1`, [`${PREFIJO_ESCENARIOS}%`],
  );
  const actas: { documento_id: string; critica: boolean }[] = await m.query(
    'SELECT documento_id, hay_discrepancia_critica AS critica FROM validaciones_acta_iniciacion WHERE id::text LIKE $1', [`${PREFIJO_ESCENARIOS}%`],
  );
  const lecturaDe = (codigo: string, tipo: TipoDocumento) => {
    const d = revisados.filter((r) => r.codigo === codigo && r.tipo === tipo).sort((a, b) => b.version - a.version)[0];
    return d ? { eps: lecturas.find((l) => l.documento_id === d.id), acta: actas.find((a) => a.documento_id === d.id) } : {};
  };
  const eps = (c: string) => lecturaDe(c, TipoDocumento.CERTIFICADO_EPS).eps;
  const acta = (c: string) => lecturaDe(c, TipoDocumento.ACTA_INICIO).acta;
  comprobar('lecturas registradas coherentes: E07 coincide y vigente, E08 discrepancia crítica, E09 vencido, E12 sin '
    + 'discrepancia crítica, E13 y E14 con discrepancia crítica',
  eps('E07')?.coincidencia === 'coincide' && eps('E07')?.vigencia === 'vigente'
    && eps('E08')?.coincidencia === 'discrepancia' && eps('E08')?.critica === true
    && eps('E09')?.vigencia === 'vencido'
    && acta('E12')?.critica === false && acta('E13')?.critica === true && acta('E14')?.critica === true);

  await trabajadorPdf?.terminar();
  trabajadorPdf = null;
  console.log(fallos === 0 ? '\nVerificación superada.' : `\n${fallos} comprobación(es) fallida(s).`);
  return fallos;
}

// ── principal ──────────────────────────────────────────────────────────────────────────────────────────────────────

async function principal(): Promise<void> {
  const { comando, base } = argumentos();
  try {
    validarEntornoEscenarios(process.env);
    validarNombreBase(base);
  } catch (e) {
    if (e instanceof EntornoNoPermitidoError) abortar(e.message);
    throw e;
  }
  validarConexion();
  const ds = new DataSource(opcionesDataSource());
  await ds.initialize();
  try {
    await confirmarBase(ds.manager, base);
    if (comando === 'crear') await crear(ds.manager);
    else if (comando === 'actualizar-documentos') await actualizarDocumentos(ds.manager);
    else process.exitCode = (await verificar(ds.manager)) === 0 ? 0 : 1;
  } finally {
    await trabajadorPdf?.terminar();
    await ds.destroy();
  }
}

if (require.main === module) {
  principal().catch((e: Error) => {
    console.error(`\nError en los escenarios: ${e.message}\n`);
    process.exit(1);
  });
}
