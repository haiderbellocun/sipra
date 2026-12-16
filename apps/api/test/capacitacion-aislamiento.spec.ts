import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GestionarDocumentoUseCase } from '../src/application/use-cases/documentos/gestionar-documento.use-case';
import { BitacoraUseCase } from '../src/application/use-cases/practicas/bitacora.use-case';
import { docenteCapacitacion } from '../src/application/use-cases/practicas/capacitacion-alcance';
import { GestionarPracticaUseCase } from '../src/application/use-cases/practicas/gestionar-practica.use-case';
import { AccionAuditada } from '../src/domain/entities/auditoria.entity';
import { Documento, EstadoDocumento, TipoDocumento } from '../src/domain/entities/documento.entity';
import { DatosPractica, EstadoPractica, Practica } from '../src/domain/entities/practica.entity';
import { TipoEntradaBitacora } from '../src/domain/entities/bitacora.entity';
import { Rol } from '../src/domain/value-objects/rol.vo';
import { sqlIdsCapacitacionAjena, sqlSinCapacitacionAjena } from '../src/infrastructure/adapters/persistence/postgres/capacitacion-sql';
import { ESC_A, ESC_B, actorDe, documentoDe, practicaDe, usuarioDe } from './soporte-autorizacion';

/**
 * Capacitación docente (DT §12.3): dos docentes de la MISMA escuela no se ven ni se tocan los escenarios sintéticos.
 * Las prácticas reales conservan la matriz de siempre y administración el acceso institucional.
 */

const DOCENTE_A = 'docente-a';
const DOCENTE_B = 'docente-b';
const docenteA = actorDe(Rol.TUTOR, { id: DOCENTE_A, escuelas: [ESC_A] });
const docenteB = actorDe(Rol.TUTOR, { id: DOCENTE_B, escuelas: [ESC_A] });
const admin = actorDe(Rol.ADMINISTRADOR);
const coordinacionEscuela = actorDe(Rol.COORDINADOR, { escuelas: [ESC_A] });
const visible = (p: Practica, a: ReturnType<typeof actorDe>) => p.visiblePara({ id: a.id, rol: a.rol, escuelas: a.escuelas, empresaId: a.empresaId });

/** Escenario del grupo de A (E07: con A como tutor) y su E02 (sin docente). Misma escuela que B. */
const deA = (extra: Partial<DatosPractica> = {}) => practicaDe({ id: 'cap-a-e07', tutorId: DOCENTE_A, capacitacion: { responsableId: DOCENTE_A }, ...extra });
const e02DeA = () => deA({ id: 'cap-a-e02', tutorId: null, estado: EstadoPractica.INSCRITA });
const deB = () => practicaDe({ id: 'cap-b-e07', tutorId: DOCENTE_B, capacitacion: { responsableId: DOCENTE_B } });
const real = () => practicaDe({ id: 'real-1', tutorId: 'otro-docente' });

describe('Capacitación · regla de visibilidad (dominio)', () => {
  it('cada docente ve SOLO sus escenarios, aunque compartan escuela', () => {
    expect(visible(deA(), docenteA)).toBe(true);
    expect(visible(deA(), docenteB)).toBe(false);
    expect(visible(deB(), docenteB)).toBe(true);
    expect(visible(deB(), docenteA)).toBe(false);
  });

  it('E02 sin docente: lo ve el dueño del grupo (ejercicio de asignación), no otro docente', () => {
    expect(visible(e02DeA(), docenteA)).toBe(true);
    expect(visible(e02DeA(), docenteB)).toBe(false);
  });

  it('si administración asigna como tutor a otro docente, ese docente lo alcanza (decisión administrativa)', () => {
    const e02 = e02DeA();
    e02.asignarTutor(DOCENTE_B);
    expect(visible(e02, docenteB)).toBe(true);
  });

  it('escenarios base (sin grupo): solo su tutor asignado', () => {
    const base = practicaDe({ id: 'base-e03', tutorId: 'tutor-sintetico', capacitacion: { responsableId: null } });
    expect(visible(base, docenteA)).toBe(false);
    expect(visible(base, actorDe(Rol.TUTOR, { id: 'tutor-sintetico', escuelas: [] }))).toBe(true);
  });

  it('las prácticas reales conservan la matriz: el docente de la escuela las sigue viendo', () => {
    expect(visible(real(), docenteA)).toBe(true);
    expect(visible(real(), docenteB)).toBe(true);
    expect(visible(real(), actorDe(Rol.TUTOR, { id: 'x', escuelas: [ESC_B] }))).toBe(false);
  });

  it('administración y coordinación conservan su alcance sobre todos los grupos', () => {
    for (const p of [deA(), deB(), e02DeA()]) {
      expect(visible(p, admin)).toBe(true);
      expect(visible(p, coordinacionEscuela)).toBe(true);
    }
  });

  it('solo el docente restringe las consultas SQL; los demás perfiles no', () => {
    expect(docenteCapacitacion(docenteA)).toBe(DOCENTE_A);
    for (const rol of [Rol.ADMINISTRADOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.DIRECTOR, Rol.AUXILIAR]) {
      expect(docenteCapacitacion(actorDe(rol))).toBeNull();
    }
    expect(sqlSinCapacitacionAjena('p', '$4')).toContain('$4::uuid IS NULL OR NOT EXISTS');
    expect(sqlIdsCapacitacionAjena(':d')).toContain('cap_g.docente_id IS DISTINCT FROM :d::uuid');
  });
});

// ── Expediente, historial y gobierno (GestionarPracticaUseCase) ──────────────────────────────────────────────────

function montarPractica(practica: Practica) {
  let actual = practica.instantanea();
  const auditorias: { accion: AccionAuditada; entidadId: string | null; actorId: string | null }[] = [];
  const guardar = jest.fn((d: DatosPractica) => { actual = { ...d }; return Promise.resolve(Practica.desde(d)); });
  const caso = new GestionarPracticaUseCase(
    { buscarPorId: () => Promise.resolve(Practica.desde(actual)), guardar, listar: () => Promise.resolve([Practica.desde(actual)]) } as never,
    { listarPorPractica: () => Promise.resolve([]), guardar: jest.fn(), guardarLote: jest.fn().mockResolvedValue([]) } as never,
    { listarPorPractica: () => Promise.resolve([]) } as never,
    { buscarPorId: () => Promise.resolve(null), buscarPorNit: () => Promise.resolve(null) } as never,
    { buscarPorId: () => Promise.resolve(null) } as never,
    {
      registrar: (r: { accion: AccionAuditada; entidadId: string | null; actorId: string | null }) => { auditorias.push(r); return Promise.resolve(); },
      listar: () => Promise.resolve([]),
    } as never,
    { numero: () => Promise.resolve(15), booleano: () => Promise.resolve(false) } as never,
    undefined, undefined,
    { buscarPorCodigo: () => Promise.resolve(null) } as never,
    { estadoCierre: jest.fn().mockResolvedValue({ puedeCerrar: false, faltantes: [], aprobada: false, documentosAprobados: false, calificacion: false }), cerrar: jest.fn(), cerrarExcepcional: jest.fn(), anotarCambioDeGobierno: jest.fn() } as never,
  );
  return { caso, auditorias, guardar };
}

describe('Capacitación · expediente y gobierno con dos docentes de la misma escuela', () => {
  it('el docente B no consulta el expediente ni el historial de A: 404 genérico y acceso auditado', async () => {
    const { caso, auditorias } = montarPractica(deA());
    await expect(caso.obtener('cap-a-e07', docenteB)).rejects.toThrow(NotFoundException);
    await expect(caso.historial('cap-a-e07', docenteB)).rejects.toThrow(NotFoundException);
    expect(auditorias.filter((a) => a.accion === AccionAuditada.ACCESO_FUERA_DE_ALCANCE && a.actorId === DOCENTE_B)).toHaveLength(2);
  });

  it('el docente A sí consulta su expediente', async () => {
    const { caso } = montarPractica(deA());
    await expect(caso.obtener('cap-a-e07', docenteA)).resolves.toMatchObject({ id: 'cap-a-e07' });
  });

  it('el docente B no modifica fechas ni estado de A, y nada se guarda', async () => {
    const { caso, guardar } = montarPractica(deA());
    await expect(caso.modificarPractica('cap-a-e07', { fechaInicio: '2026-08-25', justificacion: 'Ensayo sintético de aislamiento.' }, docenteB))
      .rejects.toThrow(NotFoundException);
    await expect(caso.cambiarEstadoOperativo('cap-a-e07', { destino: 'reprobado', justificacion: 'Ensayo sintético de aislamiento.' } as never, docenteB))
      .rejects.toThrow(NotFoundException);
    expect(guardar).not.toHaveBeenCalled();
  });

  it('el listado del docente: el caso de uso fija el alcance de capacitación y vuelve a filtrar con la regla del expediente', async () => {
    const listar = jest.fn().mockResolvedValue([deA(), deB(), real()]);
    const { caso } = montarPractica(deA());
    (caso as unknown as { practicas: { listar: jest.Mock } }).practicas.listar = listar;
    const respuesta = await caso.listar({}, docenteB);
    expect(listar.mock.calls[0][0]).toMatchObject({ capacitacionPropiaDe: DOCENTE_B, alcanceDocente: { id: DOCENTE_B, escuelas: [ESC_A] } });
    expect(listar.mock.calls[0][0].escuelaIds).toBeUndefined();
    expect(respuesta.map((p) => p.id).sort()).toEqual(['cap-b-e07', 'real-1']);
  });

  it('administración no recibe restricción de capacitación en el listado', async () => {
    const listar = jest.fn().mockResolvedValue([deA(), deB()]);
    const { caso } = montarPractica(deA());
    (caso as unknown as { practicas: { listar: jest.Mock } }).practicas.listar = listar;
    const respuesta = await caso.listar({}, admin);
    expect(listar.mock.calls[0][0].capacitacionPropiaDe).toBeUndefined();
    expect(listar.mock.calls[0][0].alcanceDocente).toBeUndefined();
    expect(respuesta).toHaveLength(2);
  });
});

// ── Documentos (GestionarDocumentoUseCase) ──────────────────────────────────────────────────────────────────────

function montarDocumentos(practica: Practica) {
  const eps = documentoDe(TipoDocumento.CERTIFICADO_EPS, { id: 'doc-eps', practicaId: practica.id, estado: EstadoDocumento.EN_REVISION });
  const documentos = {
    buscarPorId: jest.fn((id: string) => Promise.resolve(id === 'doc-eps' ? Documento.desde(eps.instantanea()) : null)),
    listarPorPractica: jest.fn().mockResolvedValue([eps]),
    guardar: jest.fn(),
  };
  const almacen = { leer: jest.fn().mockResolvedValue(Buffer.from('x')), enlaceFirmado: jest.fn().mockResolvedValue('/x'), guardar: jest.fn() };
  const caso = new GestionarDocumentoUseCase(
    documentos as never, { buscarPorId: jest.fn().mockResolvedValue(practica) } as never, { buscarPorId: jest.fn().mockResolvedValue(null) } as never,
    { registrar: jest.fn().mockResolvedValue(undefined) } as never, almacen as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    {} as never, {} as never, { exigirParaCargar: jest.fn() } as never,
    { exigirSinReservaAjena: jest.fn().mockResolvedValue(undefined), registrarDecisionHumana: jest.fn().mockResolvedValue(undefined) } as never,
  );
  return { caso, documentos, almacen };
}

describe('Capacitación · documentos con dos docentes de la misma escuela', () => {
  it('B no lista, no abre ni descarga los documentos de A', async () => {
    const { caso, almacen } = montarDocumentos(deA());
    await expect(caso.listarPorPractica('cap-a-e07', docenteB)).rejects.toThrow(NotFoundException);
    await expect(caso.enlace('doc-eps', 10, docenteB)).rejects.toThrow(NotFoundException);
    expect(almacen.enlaceFirmado).not.toHaveBeenCalled();
  });

  it('B no decide (aprobar) un documento de A y nada se guarda', async () => {
    const { caso, documentos } = montarDocumentos(deA());
    await expect(caso.decidir('doc-eps', { decision: 'aprobar', comentario: 'Ensayo sintético' } as never, docenteB))
      .rejects.toThrow(NotFoundException);
    expect(documentos.guardar).not.toHaveBeenCalled();
  });

  it('A sí lista y abre sus documentos', async () => {
    const { caso } = montarDocumentos(deA());
    await expect(caso.listarPorPractica('cap-a-e07', docenteA)).resolves.toHaveLength(1);
    await expect(caso.enlace('doc-eps', 10, docenteA)).resolves.toHaveProperty('url');
  });
});

// ── Bitácora y calificación (BitacoraUseCase) ──────────────────────────────────────────────────────────────────

describe('Capacitación · bitácora y calificación con dos docentes de la misma escuela', () => {
  const montar = () => {
    const bitacora = { listarPorPractica: jest.fn().mockResolvedValue([]), guardar: jest.fn(), ultimaPorTipo: jest.fn() };
    const practicas = { buscarPorId: jest.fn().mockResolvedValue(deA({ estado: EstadoPractica.ACTIVA })), guardar: jest.fn() };
    const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
    const caso = new BitacoraUseCase(bitacora as never, practicas as never, { listarPorPractica: jest.fn().mockResolvedValue([]) } as never,
      { buscarPorId: jest.fn().mockResolvedValue(null) } as never, auditoria as never, {} as never, {} as never);
    return { caso, bitacora, practicas };
  };

  it('B no lee la bitácora de A', async () => {
    await expect(montar().caso.listar('cap-a-e07', docenteB)).rejects.toThrow(NotFoundException);
  });

  it('B no califica a un estudiante de A: nada se guarda', async () => {
    const { caso, bitacora, practicas } = montar();
    await expect(caso.escribir('cap-a-e07', {
      tipo: TipoEntradaBitacora.CALIFICACION_DOCENTE, mensaje: 'Ensayo', calificacion: { nota: 4.5 },
    }, docenteB)).rejects.toThrow(NotFoundException);
    expect(bitacora.guardar).not.toHaveBeenCalled();
    expect(practicas.guardar).not.toHaveBeenCalled();
  });

  it('A sí lee su bitácora', async () => {
    await expect(montar().caso.listar('cap-a-e07', docenteA)).resolves.toEqual([]);
  });
});

// ── Docentes SIN escuela asignada (caso de los docentes institucionales en dev) ───────────────────────────────────

describe('Capacitación · docentes sin escuela: gestionan su grupo por pertenencia, nunca el de otro', () => {
  const sinEscuelaA = actorDe(Rol.TUTOR, { id: DOCENTE_A, escuelas: [] });
  const sinEscuelaB = actorDe(Rol.TUTOR, { id: DOCENTE_B, escuelas: [] });

  it('ve sus escenarios (E07 asignado y E02 sin docente) y no los del otro', () => {
    expect(visible(deA(), sinEscuelaA)).toBe(true);
    expect(visible(e02DeA(), sinEscuelaA)).toBe(true);
    expect(visible(deA(), sinEscuelaB)).toBe(false);
    expect(visible(e02DeA(), sinEscuelaB)).toBe(false);
  });

  it('no gana acceso a prácticas reales: solo las que ya tenga asignadas como tutor', () => {
    expect(visible(real(), sinEscuelaA)).toBe(false);
    expect(visible(practicaDe({ id: 'real-2', tutorId: DOCENTE_A }), sinEscuelaA)).toBe(true);
  });

  it('consulta y gestiona su expediente (cambio de fechas auditado); el otro docente recibe 404', async () => {
    const { caso, guardar } = montarPractica(deA({ estado: EstadoPractica.INSCRITA }));
    await expect(caso.obtener('cap-a-e07', sinEscuelaA)).resolves.toMatchObject({ id: 'cap-a-e07' });
    await expect(caso.obtener('cap-a-e07', sinEscuelaB)).rejects.toThrow(NotFoundException);
    await expect(caso.modificarPractica('cap-a-e07', { fechaInicio: '2026-08-25', justificacion: 'Ensayo sintético de aislamiento.' }, sinEscuelaB))
      .rejects.toThrow(NotFoundException);
    expect(guardar).not.toHaveBeenCalled();
  });

  it('el listado lleva el alcance por pertenencia (sin escuelas) y no el universo institucional', async () => {
    const listar = jest.fn().mockResolvedValue([deA(), e02DeA(), deB(), real()]);
    const { caso } = montarPractica(deA());
    (caso as unknown as { practicas: { listar: jest.Mock } }).practicas.listar = listar;
    const respuesta = await caso.listar({}, sinEscuelaA);
    expect(listar.mock.calls[0][0]).toMatchObject({ capacitacionPropiaDe: DOCENTE_A, alcanceDocente: { id: DOCENTE_A, escuelas: [] } });
    expect(respuesta.map((p) => p.id).sort()).toEqual(['cap-a-e02', 'cap-a-e07']);
  });

  it('documentos: los suyos sí; los del otro, 404', async () => {
    const { caso } = montarDocumentos(deA());
    await expect(caso.listarPorPractica('cap-a-e07', sinEscuelaA)).resolves.toHaveLength(1);
    await expect(caso.listarPorPractica('cap-a-e07', sinEscuelaB)).rejects.toThrow(NotFoundException);
  });

  it('E02: coordinación asigna como tutor al dueño del grupo sin escuela; a otro docente sin escuela, no', async () => {
    const { caso, guardar } = montarPractica(e02DeA());
    const usuarios: Record<string, ReturnType<typeof usuarioDe>> = {
      [DOCENTE_A]: usuarioDe(Rol.TUTOR, { id: DOCENTE_A, escuelas: [] }),
      [DOCENTE_B]: usuarioDe(Rol.TUTOR, { id: DOCENTE_B, escuelas: [] }),
    };
    (caso as unknown as { usuarios: { buscarPorId: (id: string) => Promise<unknown> } }).usuarios.buscarPorId = (id: string) => Promise.resolve(usuarios[id] ?? null);
    const coordinacion = actorDe(Rol.COORDINADOR);
    await expect(caso.asignarTutor('cap-a-e02', DOCENTE_B, coordinacion)).rejects.toThrow(/alcance de ese docente/);
    expect(guardar).not.toHaveBeenCalled();
    await caso.asignarTutor('cap-a-e02', DOCENTE_A, coordinacion);
    expect(guardar).toHaveBeenCalledTimes(1);
    expect(guardar.mock.calls[0][0]).toMatchObject({ tutorId: DOCENTE_A });
  });

  it('bitácora: el dueño sin escuela escribe en su E02 (sin tutor); el otro docente, 404', async () => {
    const bitacora = { listarPorPractica: jest.fn().mockResolvedValue([]), guardar: jest.fn((e: unknown) => Promise.resolve(e)), agregar: jest.fn((e: unknown) => Promise.resolve(e)), ultimaPorTipo: jest.fn() };
    const practicas = { buscarPorId: jest.fn().mockResolvedValue(deA({ id: 'cap-a-e02', tutorId: null, estado: EstadoPractica.ACTIVA })), guardar: jest.fn() };
    const caso = new BitacoraUseCase(bitacora as never, practicas as never, { listarPorPractica: jest.fn().mockResolvedValue([]) } as never,
      { buscarPorId: jest.fn().mockResolvedValue(null) } as never, { registrar: jest.fn().mockResolvedValue(undefined) } as never, {} as never, {} as never);
    const entrada = { tipo: TipoEntradaBitacora.MENSAJE_LIBRE, mensaje: 'Mensaje sintético de capacitación.' };
    await expect(caso.escribir('cap-a-e02', entrada, sinEscuelaB)).rejects.toThrow(NotFoundException);
    expect(bitacora.agregar).not.toHaveBeenCalled();
    // El permiso del dueño se comprueba antes de guardar; la respuesta (mapeo de la entrada) no es objeto de esta prueba.
    const error: unknown = await caso.escribir('cap-a-e02', entrada, sinEscuelaA).then(() => null, (e: unknown) => e);
    expect(error).not.toBeInstanceOf(NotFoundException);
    expect(error).not.toBeInstanceOf(ForbiddenException);
    expect(bitacora.agregar).toHaveBeenCalledTimes(1);
  });
});
