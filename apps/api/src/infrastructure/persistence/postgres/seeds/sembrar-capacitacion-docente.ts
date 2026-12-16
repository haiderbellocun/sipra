import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { EstadoDocumento, TipoDocumento } from '../../../../domain/entities/documento.entity';
import { Rol } from '../../../../domain/value-objects/rol.vo';
import { LIMITES_LECTURA_EPS } from '../../../../domain/services/lectura-local.domain-service';
import { DocumentoOrm, PracticaOrm, UsuarioOrm } from '../entities/todas.orm-entity';
import { ValidacionEpsOrm } from '../entities/validacion-eps.orm-entity';
import { ValidacionActaOrm } from '../entities/validacion-acta.orm-entity';
import { DocumentoMapper, PracticaMapper, UsuarioMapper } from '../../../adapters/persistence/postgres/mappers';
import { ValidacionEpsMapper } from '../../../adapters/persistence/postgres/validacion-eps.adapter';
import { ValidacionActaMapper } from '../../../adapters/persistence/postgres/validacion-acta.adapter';
import type { AlmacenamientoPort } from '../../../../domain/ports/out/servicios-externos.port';
import { opcionesDataSource } from '../opciones-datasource';
import { DefinicionEscenario, ESCENARIOS, PREFIJO_ESCENARIOS, PROGRAMAS_ESCENARIOS, TIPO_ID } from './escenarios-practicas.datos';
import { construirEscenario, PlanEscenario } from './escenarios-practicas.construccion';
import { generarDocumentoEscenario, rutaDocumentoEscenario } from './escenarios-practicas.documentos';
import { tieneMarcaSintetica } from './documentos-sinteticos';
import {
  DocumentoRevisado, FilaEscenario, PatronSintetico, PracticaRevisada, validarEntornoEscenarios,
  validarNombreBase, verificarDocumentos, verificarFilas, verificarPlanes,
} from './escenarios-practicas.verificacion';
import {
  abortar, almacenamiento, cargarContexto, confirmarBase, Contexto, insertarPlan, lectorPdf, renderizar, terminarLectorPdf,
  validarConexion,
} from './sembrar-escenarios-practicas';
import {
  adaptarEscenario, clasificarDocentes, codigoRestablecer, DocenteCandidato, DocenteElegible, documentoCapacitacion,
  estudianteCapacitacion, etiquetaGrupo, idCapacitacion, MAX_GENERACIONES, MAX_GRUPOS, PATRON_CORREO_CAPACITACION,
  patronGrupoLike, prefijoGrupo, RANGO_DOCUMENTOS_CAPACITACION,
} from './capacitacion-docente.datos';
import { retirarDocumento, retirarPractica, retirarValidacionActa, retirarValidacionEps } from './capacitacion-docente.retiro';
import { AccionAuditada } from '../../../../domain/entities/auditoria.entity';

/**
 * Capacitación docente: un grupo INDEPENDIENTE de 20 estudiantes sintéticos (E01–E20) por docente institucional activo.
 * EXCLUSIVO DE DEV (las mismas guardas que `seed:escenarios`).
 *
 *   npm run seed:capacitacion --workspace=@sipra/api -- planificar  --base sipra_dev --almacen local
 *   npm run seed:capacitacion --workspace=@sipra/api -- crear       --base sipra_dev --almacen local [--docente <uuid>]
 *   npm run seed:capacitacion --workspace=@sipra/api -- verificar   --base sipra_dev --almacen local [--docente <uuid>]
 *   npm run seed:capacitacion --workspace=@sipra/api -- restablecer --base sipra_dev --almacen local --docente <uuid> --confirmar RESTABLECER-G001-V01 --administrador <uuid>
 *
 * Guardas antes de escribir: `SIPRA_AMBIENTE=dev`, `--base` igual a `current_database()`, conexión local o socket de
 * Cloud SQL, `--almacen` igual al destino real (el bucket `GCS_BUCKET` existente con `STORAGE_DRIVER=gcs`, o `local`),
 * ningún usuario ajeno con los correos o documentos del grupo.
 *
 * - Docentes: rol tutor, activos, con escritura y NO sintéticos. Con escuelas, los escenarios usan sus programas; sin
 *   escuela, los del catálogo de matrícula (la cuenta no cambia: el acceso es por pertenencia al grupo). Los demás se
 *   REPORTAN (nunca se inventa una asignación ni se amplía un permiso).
 * - Idempotente: IDs fijos por grupo y generación; un escenario cuya práctica existe no se toca.
 * - Restablecer: generación NUEVA (IDs, documentos y archivos nuevos) y la anterior se RETIRA por el dominio (práctica a
 *   un estado final, pendientes devueltos, estudiante inactivo). Nada se borra. Exige el código de confirmación del grupo.
 * - Salida: solo códigos, conteos e IDs; nunca correos, nombres ni documentos.
 */

type Comando = 'planificar' | 'crear' | 'verificar' | 'restablecer';
const COMANDOS: readonly string[] = ['planificar', 'crear', 'verificar', 'restablecer'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AMBIENTE_AJENO = /(^|[-_.])(qa|pre|prod|produccion|staging)([-_.]|$)/i;

interface Argumentos { comando: Comando; base: string; almacen: string; docente?: string; confirmar?: string; administrador?: string }

export function leerArgumentos(argv: readonly string[]): Argumentos {
  const [comando, ...resto] = argv;
  const valor = (k: string): string | undefined => {
    const i = resto.indexOf(k);
    return i >= 0 ? resto[i + 1] : undefined;
  };
  if (!COMANDOS.includes(comando)) throw new Error('Comando: planificar | crear | verificar | restablecer  (con --base <base> --almacen <bucket|local>)');
  const base = valor('--base');
  const almacen = valor('--almacen');
  if (!base) throw new Error('Indique la base esperada con --base <nombre> (confirmación explícita).');
  if (!almacen) throw new Error('Indique el almacenamiento de destino con --almacen <bucket> (o «local»): confirmación explícita.');
  const docente = valor('--docente');
  if (docente !== undefined && !UUID.test(docente)) throw new Error('--docente debe ser el UUID del docente.');
  const confirmar = valor('--confirmar');
  const administrador = valor('--administrador');
  if (comando === 'restablecer' && (!docente || !confirmar)) throw new Error('restablecer exige --docente <uuid> y --confirmar <código> (lo muestra «planificar»).');
  if (comando === 'restablecer' && (!administrador || !UUID.test(administrador))) {
    throw new Error('restablecer exige --administrador <uuid>: el administrador que lo autoriza queda en la auditoría.');
  }
  return { comando: comando as Comando, base, almacen, docente, confirmar, administrador };
}

/** El almacenamiento que la herramienta usaría debe ser EXACTAMENTE el confirmado, y existir. Antes de escribir nada. */
export async function verificarAlmacen(confirmado: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  if (env.STORAGE_DRIVER === 'gcs') {
    const bucket = env.GCS_BUCKET?.trim() ?? '';
    if (!bucket) throw new Error('STORAGE_DRIVER=gcs sin GCS_BUCKET.');
    if (bucket !== confirmado) throw new Error(`El almacenamiento configurado es «${bucket}», no «${confirmado}».`);
    if (AMBIENTE_AJENO.test(bucket)) throw new Error(`El bucket «${bucket}» parece de otro ambiente: solo dev.`);
    const { Storage } = await import('@google-cloud/storage');
    const [existe] = await new Storage().bucket(bucket).exists();
    if (!existe) throw new Error(`El bucket «${bucket}» no existe o no es accesible.`);
    return;
  }
  if (confirmado !== 'local') throw new Error(`El almacenamiento configurado es local (STORAGE_DRIVER=${env.STORAGE_DRIVER ?? 'local'}): use --almacen local.`);
}

// ── Grupos ─────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Grupo { numero: number; docenteId: string; generacion: number }

async function grupos(m: EntityManager): Promise<Grupo[]> {
  const filas: { numero: number; docente_id: string; generacion: number }[] = await m.query(
    'SELECT numero, docente_id, generacion FROM capacitacion_grupos ORDER BY numero',
  );
  return filas.map((f) => ({ numero: Number(f.numero), docenteId: f.docente_id, generacion: Number(f.generacion) }));
}

async function docentes(m: EntityManager): Promise<DocenteCandidato[]> {
  const filas: { id: string; correo: string; rol: string; activo: boolean; permiso: string; escuelas: string[] | null }[] = await m.query(
    `SELECT id, correo, rol, activo, permiso, escuelas FROM usuarios WHERE rol = 'tutor' ORDER BY id`,
  );
  return filas.map((f) => ({ ...f, escuelas: f.escuelas ?? [] }));
}

/** Grupo existente del docente o uno nuevo con el siguiente número libre (bloqueo de tabla: dos ejecuciones no chocan). */
async function asegurarGrupo(m: EntityManager, docenteId: string): Promise<Grupo> {
  return m.transaction(async (t) => {
    await t.query('LOCK TABLE capacitacion_grupos IN SHARE ROW EXCLUSIVE MODE');
    const [ya] = await t.query('SELECT numero, generacion FROM capacitacion_grupos WHERE docente_id = $1', [docenteId]);
    if (ya) return { numero: Number(ya.numero), docenteId, generacion: Number(ya.generacion) };
    const [{ siguiente }] = await t.query('SELECT coalesce(max(numero), 0) + 1 AS siguiente FROM capacitacion_grupos');
    if (Number(siguiente) > MAX_GRUPOS) abortar(`No quedan números de grupo (máximo ${MAX_GRUPOS}).`);
    await t.query('INSERT INTO capacitacion_grupos (numero, docente_id) VALUES ($1, $2)', [siguiente, docenteId]);
    return { numero: Number(siguiente), docenteId, generacion: 1 };
  });
}

/** Planes de un grupo: escenario adaptado al alcance, IDs y estudiante del grupo, docente del grupo (E02 sin docente). */
export function planesDelGrupo(
  elegible: DocenteElegible, grupo: number, generacion: number, ctx: Pick<Contexto, 'decisorId' | 'empresa' | 'periodos'>, ahora: Date,
): PlanEscenario[] {
  return ESCENARIOS.map((base) => {
    const def = adaptarEscenario(base, elegible.programas);
    return construirEscenario(def, {
      ahora, periodo: ctx.periodos.get(def.periodo)!, tutorId: def.conTutor ? elegible.docente.id : null,
      decisorId: ctx.decisorId, empresa: ctx.empresa,
      espacio: {
        id: (tipo, n, detalle = 0) => idCapacitacion(grupo, generacion, tipo, n, detalle),
        estudiante: estudianteCapacitacion(grupo, generacion, base.numero),
      },
    });
  });
}

export function patronGrupo(grupo: number, generacion: number): PatronSintetico {
  return {
    prefijoId: prefijoGrupo(grupo, generacion),
    correo: (c) => PATRON_CORREO_CAPACITACION.test(c),
    nombre: (n) => n.trim().split(/\s+/).length >= 3,
    documento: RANGO_DOCUMENTOS_CAPACITACION,
  };
}

async function exigirSinColisiones(m: EntityManager, planes: PlanEscenario[], grupo: number): Promise<void> {
  const [{ n }] = await m.query(
    `SELECT count(*)::int AS n FROM usuarios
     WHERE (lower(correo) = ANY($1::text[]) OR documento = ANY($2::text[])) AND id::text NOT LIKE $3`,
    [planes.map((p) => p.estudiante.correo.toLowerCase()), planes.map((p) => p.estudiante.documento), patronGrupoLike(grupo)],
  );
  if (n > 0) abortar(`${etiquetaGrupo(grupo)}: ${n} usuario(s) ajenos ya usan un correo o documento del grupo: no se sobrescribe nada.`);
}

async function guardarArchivos(plan: PlanEscenario, almacen: AlmacenamientoPort): Promise<void> {
  for (const d of plan.documentos) {
    const pdf = await generarDocumentoEscenario({
      definicion: plan.definicion, estudiante: { nombre: plan.estudiante.nombre, documento: plan.estudiante.documento! },
      practica: plan.practica, documento: d, aprobado: d.estado === EstadoDocumento.APROBADO,
    }, renderizar);
    const ruta = rutaDocumentoEscenario(d);
    await almacen.guardar(ruta, pdf, 'application/pdf');
    d.rutaAlmacenamiento = ruta;
    d.tamanoBytes = pdf.length;
    d.hashSha256 = createHash('sha256').update(pdf).digest('hex');
  }
}

/** Registra los 20 escenarios base (si existen) como capacitación sin grupo: también llevan la etiqueta. Idempotente. */
export async function registrarEscenariosBase(m: EntityManager): Promise<number> {
  const [{ n }]: { n: number }[] = await m.query(
    `WITH i AS (INSERT INTO capacitacion_practicas (practica_id, grupo, generacion, escenario)
                SELECT p.id, NULL, 1, 'E' || substr(p.id::text, 27, 2) FROM practicas p WHERE p.id::text LIKE $1
                ON CONFLICT (practica_id) DO NOTHING RETURNING practica_id)
     SELECT count(*)::int AS n FROM i`,
    [`${PREFIJO_ESCENARIOS}${TIPO_ID.practica}%`],
  );
  return n;
}

async function crearGrupo(m: EntityManager, ctx: Contexto, elegible: DocenteElegible, almacen: AlmacenamientoPort): Promise<number> {
  const grupo = await asegurarGrupo(m, elegible.docente.id);
  const planes = planesDelGrupo(elegible, grupo.numero, grupo.generacion, ctx, new Date());
  const problemas = verificarPlanes(planes, patronGrupo(grupo.numero, grupo.generacion));
  if (problemas.length) abortar(`${etiquetaGrupo(grupo.numero)}: no supera la verificación previa:\n  - ${problemas.join('\n  - ')}`);
  await exigirSinColisiones(m, planes, grupo.numero);
  const yaCreadas: { id: string }[] = await m.query('SELECT id FROM practicas WHERE id = ANY($1::uuid[])', [planes.map((p) => p.practica.id)]);
  const existentes = new Set(yaCreadas.map((r) => r.id));
  let creados = 0;
  for (const plan of planes) {
    if (existentes.has(plan.practica.id)) continue;
    await guardarArchivos(plan, almacen);
    await m.transaction(async (t) => {
      await insertarPlan(t, plan);
      await t.query(
        'INSERT INTO capacitacion_practicas (practica_id, grupo, generacion, escenario) VALUES ($1, $2, $3, $4)',
        [plan.practica.id, grupo.numero, grupo.generacion, plan.definicion.codigo],
      );
    });
    creados += 1;
  }
  const docs = planes.reduce((s, p) => s + p.documentos.length, 0);
  console.log(`  ${creados ? '✓' : '·'} ${etiquetaGrupo(grupo.numero)} v${grupo.generacion}  docente ${elegible.docente.id}  `
    + `programas ${elegible.programas.join('/')}  escenarios ${creados} nuevos / ${planes.length - creados} ya existían  documentos ${docs}`);
  return creados;
}

function seleccionar(elegibles: DocenteElegible[], docente?: string): DocenteElegible[] {
  if (!docente) return elegibles;
  const uno = elegibles.filter((e) => e.docente.id === docente);
  if (!uno.length) abortar(`El docente ${docente} no es elegible (ejecute «planificar» para ver el motivo).`);
  return uno;
}

// ── planificar ─────────────────────────────────────────────────────────────────────────────────────────────────────

export async function planificar(m: EntityManager, docente?: string, migrada = true): Promise<void> {
  const ctx = await cargarContexto(m);
  const existentes = migrada ? await grupos(m) : [];
  const { elegibles, excluidos } = clasificarDocentes(await docentes(m));
  console.log('\nSIPRA PRÁCTICAS — capacitación docente · PLAN (no se escribe nada)\n');
  if (!migrada) console.log('Aviso: la base aún no tiene la migración 1756000035000; el plan supone que no hay grupos. Para crear, migre primero.\n');
  console.log('Grupo   Gen  Docente                               Escuelas            Programas        Estud.  Docs  Confirmación de restablecer');
  let totalEst = 0;
  let totalDocs = 0;
  for (const e of seleccionar(elegibles, docente)) {
    const g = existentes.find((x) => x.docenteId === e.docente.id);
    const numero = g?.numero ?? Math.max(0, ...existentes.map((x) => x.numero)) + 1 + elegibles.filter((x) => !existentes.some((y) => y.docenteId === x.docente.id)).indexOf(e);
    const generacion = g?.generacion ?? 1;
    const planes = planesDelGrupo(e, numero, generacion, ctx, new Date());
    const problemas = verificarPlanes(planes, patronGrupo(numero, generacion));
    const docs = planes.reduce((s, p) => s + p.documentos.length, 0);
    totalEst += planes.length;
    totalDocs += docs;
    console.log(`${(g ? etiquetaGrupo(numero) : `${etiquetaGrupo(numero)}*`).padEnd(7)} ${String(generacion).padStart(3)}  ${e.docente.id}  `
      + `${(e.docente.escuelas.length ? e.docente.escuelas.join(',') : '(sin escuela)').padEnd(18)}  ${e.programas.join('/').padEnd(15)}  ${String(planes.length).padStart(6)}  ${String(docs).padStart(4)}  `
      + `${g ? codigoRestablecer(numero, generacion) : '(se crea primero)'}${problemas.length ? `  ⚠ ${problemas.length} problema(s)` : ''}`);
    if (e.escuelasSinPrograma.length) console.log(`        aviso: ${e.escuelasSinPrograma.join(', ')} sin programa en el catálogo de matrícula; no se usa.`);
  }
  console.log(`\n* grupo nuevo (el número definitivo se asigna al crear). Total previsto: ${totalEst} estudiantes, ${totalDocs} documentos PDF.`);
  if (excluidos.length) {
    console.log('\nDocentes SIN grupo (no se crean; requieren decisión institucional, no se amplían permisos):');
    for (const x of excluidos) console.log(`  - ${x.docente.id}  ${x.motivo}: ${x.detalle}`);
  }
  const huerfanos = existentes.filter((g) => !elegibles.some((e) => e.docente.id === g.docenteId));
  for (const g of huerfanos) console.log(`  aviso: ${etiquetaGrupo(g.numero)} pertenece a un docente que hoy no es elegible (${g.docenteId}); se conserva.`);
  console.log(`\nDecisiones sintéticas a nombre de ${ctx.decisorId}; empresa ${ctx.empresa.id ?? '(organización ficticia de texto)'}.`);
}

// ── crear ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function crear(m: EntityManager, docente?: string): Promise<number> {
  const ctx = await cargarContexto(m);
  const { elegibles, excluidos } = clasificarDocentes(await docentes(m));
  const almacen = almacenamiento();
  console.log('\nSIPRA PRÁCTICAS — capacitación docente · crear (dev)\n');
  const base = await registrarEscenariosBase(m);
  if (base) console.log(`  · ${base} escenario(s) base registrados como capacitación (sin grupo).`);
  let creados = 0;
  for (const e of seleccionar(elegibles, docente)) creados += await crearGrupo(m, ctx, e, almacen);
  console.log(`\n${creados} escenario(s) creado(s).${excluidos.length ? ` ${excluidos.length} docente(s) sin grupo: ver «planificar».` : ''}`);
  return creados;
}

// ── restablecer ────────────────────────────────────────────────────────────────────────────────────────────────────

export async function restablecer(m: EntityManager, docente: string, confirmacion: string, administradorId: string): Promise<number> {
  const ctx = await cargarContexto(m);
  const [admin]: { id: string; correo: string; rol: Rol; activo: boolean }[] = await m.query(
    'SELECT id, correo, rol, activo FROM usuarios WHERE id = $1', [administradorId],
  );
  if (!admin || admin.rol !== Rol.ADMINISTRADOR || !admin.activo) abortar(`${administradorId} no es un administrador activo: el restablecimiento es administrativo.`);
  const { elegibles } = clasificarDocentes(await docentes(m));
  const [elegible] = seleccionar(elegibles, docente);
  const grupo = (await grupos(m)).find((g) => g.docenteId === docente);
  if (!grupo) abortar(`El docente ${docente} no tiene grupo de capacitación: use «crear».`);
  const esperado = codigoRestablecer(grupo.numero, grupo.generacion);
  if (confirmacion !== esperado) abortar(`Confirmación inválida: para retirar ${etiquetaGrupo(grupo.numero)} v${grupo.generacion} escriba exactamente ${esperado}.`);
  if (grupo.generacion >= MAX_GENERACIONES) abortar(`${etiquetaGrupo(grupo.numero)} alcanzó el máximo de ${MAX_GENERACIONES} generaciones.`);
  const ahora = new Date();
  const prefijo = prefijoGrupo(grupo.numero, grupo.generacion);
  const resumen = { practicas: 0, documentos: 0, eps: 0, actas: 0, estudiantes: 0 };

  await m.transaction(async (t) => {
    // Bloqueo optimista: si otra ejecución ya restableció, la generación cambió y no se hace nada.
    // (Conteo por CTE: con PostgreSQL, TypeORM devuelve `[filas, conteo]` en un UPDATE … RETURNING.)
    const [{ n: avanzado }]: { n: number }[] = await t.query(
      `WITH u AS (UPDATE capacitacion_grupos SET generacion = generacion + 1, restablecimientos = restablecimientos + 1, restablecido_en = $3
                   WHERE numero = $1 AND generacion = $2 AND docente_id = $4 RETURNING numero)
       SELECT count(*)::int AS n FROM u`,
      [grupo.numero, grupo.generacion, ahora, docente],
    );
    if (avanzado !== 1) abortar('El grupo cambió durante el restablecimiento (otra ejecución): no se hizo nada.');
    const vigentes: { practica_id: string }[] = await t.query(
      'SELECT practica_id FROM capacitacion_practicas WHERE grupo = $1 AND generacion = $2 AND vigente', [grupo.numero, grupo.generacion],
    );
    for (const { practica_id: id } of vigentes) {
      if (!id.startsWith(prefijo)) abortar(`Registro fuera del espacio del grupo: ${id}`);
      const pOrm = await t.getRepository(PracticaOrm).findOneByOrFail({ id });
      const practica = PracticaMapper.aDominio(pOrm);
      if (retirarPractica(practica, ahora)) { await t.getRepository(PracticaOrm).save(PracticaMapper.aOrm(practica.instantanea())); resumen.practicas += 1; }
      for (const dOrm of await t.getRepository(DocumentoOrm).findBy({ practica_id: id })) {
        const d = DocumentoMapper.aDominio(dOrm);
        if (retirarDocumento(d, admin.id, ahora)) { await t.getRepository(DocumentoOrm).save(DocumentoMapper.aOrm(d.instantanea())); resumen.documentos += 1; }
      }
      for (const vOrm of await t.getRepository(ValidacionEpsOrm).findBy({ practica_id: id })) {
        const v = ValidacionEpsMapper.aDominio(vOrm);
        if (retirarValidacionEps(v, admin.id, ahora)) { await t.getRepository(ValidacionEpsOrm).save(ValidacionEpsMapper.aOrm(v.instantanea())); resumen.eps += 1; }
      }
      for (const vOrm of await t.getRepository(ValidacionActaOrm).findBy({ practica_id: id })) {
        const v = ValidacionActaMapper.aDominio(vOrm);
        if (retirarValidacionActa(v, admin.id, ahora)) { await t.getRepository(ValidacionActaOrm).save(ValidacionActaMapper.aOrm(v.instantanea())); resumen.actas += 1; }
      }
      await t.query('UPDATE capacitacion_practicas SET vigente = false, retirado_en = $2 WHERE practica_id = $1', [id, ahora]);
    }
    const [{ n: inactivos }]: { n: number }[] = await t.query(
      `WITH u AS (UPDATE usuarios SET activo = false WHERE id::text LIKE $1 AND rol = $2 AND activo RETURNING id) SELECT count(*)::int AS n FROM u`,
      [`${prefijo}${TIPO_ID.estudiante}%`, Rol.ESTUDIANTE],
    );
    resumen.estudiantes = inactivos;
    // Auditoría inmutable del restablecimiento (misma transacción). Las generaciones anteriores siguen en
    // `capacitacion_practicas` (no vigentes, con su fecha de retiro): nada se borra.
    await t.query(
      `INSERT INTO auditoria (actor_id, actor_correo, actor_rol, accion, entidad, entidad_id, justificacion, metadatos, ip, agente_usuario, ocurrido_en)
       VALUES ($1, $2, $3, $4, 'capacitacion_grupo', $5, $6, $7::jsonb, NULL, 'seed:capacitacion', $8)`,
      [admin.id, admin.correo, admin.rol, AccionAuditada.CAPACITACION_GRUPO_RESTABLECIDO, docente,
        'Restablecimiento administrativo del grupo de capacitación docente',
        JSON.stringify({
          grupo: etiquetaGrupo(grupo.numero), generacionRetirada: grupo.generacion, generacionNueva: grupo.generacion + 1,
          practicasRetiradas: resumen.practicas, documentosDevueltos: resumen.documentos, epsDevueltas: resumen.eps,
          actasDevueltas: resumen.actas, estudiantesInactivos: resumen.estudiantes, registrosRetirados: vigentes.length,
        }),
        ahora],
    );
  });
  console.log(`\n${etiquetaGrupo(grupo.numero)} v${grupo.generacion} retirada: ${resumen.practicas} práctica(s) a estado final, `
    + `${resumen.documentos} documento(s), ${resumen.eps} EPS y ${resumen.actas} acta(s) pendientes devueltos, ${resumen.estudiantes} estudiante(s) inactivos.`);
  console.log(`Creando ${etiquetaGrupo(grupo.numero)} v${grupo.generacion + 1}…`);
  return crearGrupo(m, ctx, elegible, almacenamiento());
}

// ── verificar ──────────────────────────────────────────────────────────────────────────────────────────────────────

export async function verificar(m: EntityManager, docente?: string): Promise<number> {
  let fallos = 0;
  const comprobar = (descripcion: string, ok: boolean, detalle = ''): void => {
    if (!ok) fallos += 1;
    console.log(`${ok ? 'OK   ' : 'FALLA'}  ${descripcion}${ok || !detalle ? '' : `  → ${detalle}`}`);
  };
  const { elegibles } = clasificarDocentes(await docentes(m));
  const lista = (await grupos(m)).filter((g) => !docente || g.docenteId === docente);
  if (docente && !lista.length) abortar(`El docente ${docente} no tiene grupo de capacitación.`);
  const almacen = almacenamiento();
  const todasRutas = new Map<string, string>();
  console.log('\nSIPRA PRÁCTICAS — capacitación docente · verificación\n');

  for (const g of lista) {
    const et = `${etiquetaGrupo(g.numero)} v${g.generacion}`;
    const prefijo = prefijoGrupo(g.numero, g.generacion);
    const docenteDef = elegibles.find((e) => e.docente.id === g.docenteId);
    const usuarios = (await m.getRepository(UsuarioOrm).createQueryBuilder('u').where('u.id::text LIKE :p', { p: `${prefijo}${TIPO_ID.estudiante}%` }).getMany())
      .map((u) => UsuarioMapper.aDominio(u).instantanea());
    const practicas = (await m.getRepository(PracticaOrm).createQueryBuilder('p').where('p.id::text LIKE :p', { p: `${prefijo}${TIPO_ID.practica}%` }).getMany())
      .map((p) => PracticaMapper.aDominio(p).instantanea());
    comprobar(`${et}: 20 estudiantes y 20 prácticas (${usuarios.length}/${practicas.length})`, usuarios.length === 20 && practicas.length === 20);
    const [{ n: vigentes }] = await m.query(
      'SELECT count(*)::int AS n FROM capacitacion_practicas WHERE grupo = $1 AND generacion = $2 AND vigente', [g.numero, g.generacion],
    );
    comprobar(`${et}: registro de capacitación con 20 escenarios vigentes (${vigentes})`, vigentes === 20);

    const definicion = (n: number): DefinicionEscenario => (docenteDef ? adaptarEscenario(ESCENARIOS[n - 1], docenteDef.programas) : ESCENARIOS[n - 1]);
    const filas: FilaEscenario[] = ESCENARIOS.flatMap((e) => {
      const u = usuarios.find((x) => x.id === idCapacitacion(g.numero, g.generacion, 'estudiante', e.numero));
      const p = practicas.find((x) => x.id === idCapacitacion(g.numero, g.generacion, 'practica', e.numero)) ?? null;
      return u ? [{ codigo: e.codigo, esperado: definicion(e.numero), estudiante: u, practica: p }] : [];
    });
    const problemas = verificarFilas(filas, patronGrupo(g.numero, g.generacion));
    comprobar(`${et}: estudiantes sintéticos, estados, fechas, ARL y cierre coherentes`, problemas.length === 0, problemas.join(' | '));

    // Asignaciones y alcance: el docente del grupo en todo menos E02; escuelas dentro del alcance del docente.
    const sinDocente = practicas.filter((p) => p.tutorId === null).map((p) => p.id);
    const ajenas = practicas.filter((p) => p.tutorId !== null && p.tutorId !== g.docenteId).length;
    comprobar(`${et}: docente del grupo en 19 prácticas y E02 sin docente`, ajenas === 0 && sinDocente.length === 1
      && sinDocente[0] === idCapacitacion(g.numero, g.generacion, 'practica', 2));
    // Escuelas válidas para el grupo: las del docente o, si no tiene, las del catálogo de matrícula.
    const escuelasGrupo: string[] = docenteDef ? docenteDef.programas.map((k) => PROGRAMAS_ESCENARIOS[k].escuelaId) : [];
    const fuera = docenteDef ? practicas.filter((p) => !escuelasGrupo.includes(p.escuelaId)).length : -1;
    comprobar(`${et}: todas las prácticas en escuelas del alcance del grupo`, fuera === 0, fuera < 0 ? 'el docente ya no es elegible' : `${fuera} fuera`);
    const docsEsperados = new Set(practicas.map((p) => documentoCapacitacion(g.numero, g.generacion, Number(p.id.slice(-10, -8)))));
    comprobar(`${et}: documentos de identidad del rango sintético del grupo`, usuarios.every((u) => u.documento && docsEsperados.has(u.documento)));

    // Documentos y archivos.
    const docs = (await m.getRepository(DocumentoOrm).createQueryBuilder('d').where('d.id::text LIKE :p', { p: `${prefijo}${TIPO_ID.documento}%` }).getMany())
      .map((d) => DocumentoMapper.aDominio(d).instantanea());
    const revisados: DocumentoRevisado[] = [];
    for (const d of docs) {
      let contenido: Buffer | null = null;
      let texto = '';
      try {
        contenido = await almacen.leer(d.rutaAlmacenamiento);
        texto = (await lectorPdf().extraerTexto(contenido, LIMITES_LECTURA_EPS)).porPagina.map((p) => p.texto).join(' ').trim();
      } catch { /* ausente o ilegible: lo reporta la comprobación */ }
      const n = Number(d.practicaId.slice(-10, -8));
      revisados.push({
        id: d.id, codigo: `E${String(n).padStart(2, '0')}`, tipo: d.tipo, version: d.version, estado: d.estado, practicaId: d.practicaId,
        ruta: d.rutaAlmacenamiento, hash: d.hashSha256, nombreOriginal: d.nombreOriginal, contenido, texto,
      });
      const previo = todasRutas.get(d.rutaAlmacenamiento);
      if (previo && previo !== et) comprobar(`${et}: ruta compartida con ${previo}`, false, d.id);
      todasRutas.set(d.rutaAlmacenamiento, et);
    }
    const revisadas: PracticaRevisada[] = practicas.map((p) => ({
      codigo: `E${p.id.slice(-10, -8)}`, documentoEstudiante: usuarios.find((u) => u.id === p.estudianteId)?.documento ?? '',
      modalidad: p.modalidad, responsableArlPractica: p.responsableArlPractica, tipoRemuneracion: p.tipoRemuneracion,
    }));
    const sinMarca = revisados.filter((r) => r.contenido && !tieneMarcaSintetica(r.contenido)).length;
    const problemasDocs = verificarDocumentos(revisados, revisadas);
    comprobar(`${et}: ${docs.length} documentos presentes, con marca sintética, rutas propias y escenarios coherentes`,
      problemasDocs.length === 0 && sinMarca === 0 && docs.length > 0, problemasDocs.join(' | '));
    const eps07 = revisados.find((r) => r.codigo === 'E07' && r.tipo === TipoDocumento.CERTIFICADO_EPS);
    comprobar(`${et}: los PDF muestran los datos de SU estudiante (E07)`, Boolean(eps07?.texto.includes(revisadas.find((p) => p.codigo === 'E07')?.documentoEstudiante ?? '¿?')));
  }

  // Aislamiento entre grupos y con los datos reales.
  const [{ n: compartidos }] = await m.query(
    `SELECT count(*)::int AS n FROM (SELECT documento FROM usuarios WHERE id::text LIKE '00000000-0000-4___-a___-%' GROUP BY documento HAVING count(*) > 1) x`,
  );
  comprobar('ningún documento de identidad repetido entre grupos o generaciones', compartidos === 0);
  const [{ n: mixtas }] = await m.query(
    `SELECT count(*)::int AS n FROM documentos d JOIN practicas p ON p.id = d.practica_id
      WHERE (d.id::text LIKE '00000000-0000-4___-a___-%') <> (p.id::text LIKE '00000000-0000-4___-a___-%')
         OR (d.id::text LIKE '00000000-0000-4___-a___-%' AND substr(d.id::text, 1, 23) <> substr(p.id::text, 1, 23))`,
  );
  comprobar('ningún documento de capacitación cuelga de una práctica de otro grupo o real', mixtas === 0);
  const [{ n: reales }] = await m.query(
    `SELECT count(*)::int AS n FROM capacitacion_practicas c WHERE NOT (c.practica_id::text LIKE '00000000-0000-4___-a___-%' OR c.practica_id::text LIKE $1)`,
    [`${PREFIJO_ESCENARIOS}%`],
  );
  comprobar('el registro de capacitación no incluye ninguna práctica real', reales === 0);
  await terminarLectorPdf();
  console.log(fallos === 0 ? '\nVerificación superada.' : `\n${fallos} comprobación(es) fallida(s).`);
  return fallos;
}

// ── principal ──────────────────────────────────────────────────────────────────────────────────────────────────────

async function principal(): Promise<void> {
  let args: Argumentos;
  try {
    args = leerArgumentos(process.argv.slice(2));
    validarEntornoEscenarios(process.env);
    validarNombreBase(args.base);
    await verificarAlmacen(args.almacen);
  } catch (e) {
    abortar((e as Error).message);
  }
  validarConexion();
  const ds = new DataSource(opcionesDataSource());
  await ds.initialize();
  try {
    await confirmarBase(ds.manager, args.base);
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name IN ('capacitacion_grupos','capacitacion_practicas')`);
    // `planificar` solo lee: puede correr ANTES de migrar, para presentar el plan. Lo demás exige la migración.
    if (args.comando === 'planificar') await planificar(ds.manager, args.docente, n === 2);
    else if (n !== 2) abortar('Falta la migración de capacitación docente (1756000035000): ejecute las migraciones primero.');
    else if (args.comando === 'crear') await crear(ds.manager, args.docente);
    else if (args.comando === 'restablecer') await restablecer(ds.manager, args.docente!, args.confirmar!, args.administrador!);
    else process.exitCode = (await verificar(ds.manager, args.docente)) === 0 ? 0 : 1;
  } finally {
    await terminarLectorPdf();
    await ds.destroy();
  }
}

if (require.main === module) {
  principal().catch((e: Error) => {
    console.error(`\nError en la capacitación docente: ${e.message}\n`);
    process.exit(1);
  });
}

