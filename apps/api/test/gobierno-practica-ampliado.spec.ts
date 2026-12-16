import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { GestionarPracticaUseCase } from '../src/application/use-cases/practicas/gestionar-practica.use-case';
import { DatosObligacion, EstadoObligacion, Obligacion, TipoObligacion } from '../src/domain/entities/obligacion.entity';
import { DatosPractica, EstadoPractica, ModalidadPractica, Practica } from '../src/domain/entities/practica.entity';
import { ModalidadNoOfertadaError } from '../src/domain/entities/periodo.entity';
import { Rol } from '../src/domain/value-objects/rol.vo';
import { ESC_A, actorDe, empresaDe, practicaDe, usuarioDe } from './soporte-autorizacion';
import { AccionAuditada, RegistroAuditoria } from '../src/domain/entities/auditoria.entity';
import { proyectarHistorial } from '../src/application/use-cases/practicas/historial-practica';

// Gobierno ampliado de la práctica (validación con usuarios, dic. 2026). Datos SINTÉTICOS.
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const JUST = 'Ajuste acordado en el comité de prácticas (sintético).';
const admin = actorDe(Rol.ADMINISTRADOR);
const coord = actorDe(Rol.COORDINADOR);
const docenteAsignado = actorDe(Rol.TUTOR, { id: 'tutor-asignado', escuelas: [ESC_A] });
const otroDocente = actorDe(Rol.TUTOR, { id: 'tutor-otro', escuelas: [ESC_A] });

type Auditoria = {
  accion: string; metadatos: Record<string, unknown> | null; justificacion: string | null; actorRol: string; actorId: string;
  actorCorreo: string; entidad: string; entidadId: string; ocurridoEn: Date;
};

function montar(
  inicial: Partial<DatosPractica> = {},
  o: {
    obligaciones?: DatosObligacion[]; periodos?: string[]; otrasDelEstudiante?: Partial<DatosPractica>[]; ofertadas?: ModalidadPractica[];
    fueraDelPeriodo?: boolean; cierre?: Record<string, unknown>;
  } = {},
) {
  let actual: DatosPractica = practicaDe({
    estado: EstadoPractica.INSCRITA, responsableArlPractica: 'empresa', arlVerificada: false, tutorId: 'tutor-asignado',
    fechaInicio: dia('2026-08-18'), fechaFin: dia('2026-11-27'), actualizadaEn: dia('2026-08-01'), ...inicial,
  }).instantanea();
  const obligaciones = new Map<string, DatosObligacion>((o.obligaciones ?? []).map((x) => [x.id, x]));
  const auditorias: Auditoria[] = [];
  const notas: string[] = [];
  let guardados = 0;
  const excepcionales: { motivo: string }[] = [];
  const usuarios: Record<string, ReturnType<typeof usuarioDe>> = {
    'tutor-nuevo': usuarioDe(Rol.TUTOR, { id: 'tutor-nuevo', nombre: 'Docente Sintético', escuelas: [ESC_A] }),
    'tutor-otra-escuela': usuarioDe(Rol.TUTOR, { id: 'tutor-otra-escuela', escuelas: ['ESC-OTRA'] }),
    'coordinador-x': usuarioDe(Rol.COORDINADOR, { id: 'coordinador-x' }),
  };
  const caso = new GestionarPracticaUseCase(
    {
      buscarPorId: () => Promise.resolve(Practica.desde(actual)),
      guardar: (d: DatosPractica) => { actual = { ...d }; guardados += 1; return Promise.resolve(Practica.desde(d)); },
      listar: (f: { periodoAcademico?: string }) => Promise.resolve((o.otrasDelEstudiante ?? [])
        .filter((p) => p.periodoAcademico === f.periodoAcademico).map((p) => practicaDe({ estudianteId: actual.estudianteId, ...p }))),
    } as never,
    {
      listarPorPractica: () => Promise.resolve([...obligaciones.values()].map((x) => Obligacion.desde(x))),
      guardar: (x: DatosObligacion) => { obligaciones.set(x.id, x); return Promise.resolve(Obligacion.desde(x)); },
      guardarLote: (l: DatosObligacion[]) => { l.forEach((x) => obligaciones.set(x.id, x)); return Promise.resolve(l.map((x) => Obligacion.desde(x))); },
    } as never,
    { listarPorPractica: () => Promise.resolve([]) } as never,
    {
      buscarPorId: () => Promise.resolve(empresaDe('empresa-a')),
      buscarPorNit: (n: string) => Promise.resolve(n === '901458772' ? empresaDe('empresa-habilitada', { nitNumero: '901458772' }) : null),
    } as never,
    { buscarPorId: (id: string) => Promise.resolve(usuarios[id] ?? usuarioDe(Rol.COORDINADOR, { id, nombre: 'Persona Sintética' })) } as never,
    {
      registrar: (r: Auditoria) => { auditorias.push(r); return Promise.resolve(); },
      listar: (f: { entidad?: string; entidadId?: string }) => Promise.resolve(auditorias.filter((a) => a.entidad === f.entidad && a.entidadId === f.entidadId)),
    } as never,
    { numero: () => Promise.resolve(15), booleano: () => Promise.resolve(false) } as never,
    undefined,
    undefined,
    {
      buscarPorCodigo: (c: string) => Promise.resolve((o.periodos ?? ['2026-2', '2027-1']).includes(c) ? {
        codigo: c,
        exigirModalidad: (m: ModalidadPractica) => { if (o.ofertadas && !o.ofertadas.includes(m)) throw new ModalidadNoOfertadaError(m, c); },
        contieneFechas: () => !o.fueraDelPeriodo,
      } : null),
    } as never,
    {
      estadoCierre: () => Promise.resolve({
        puedeCerrar: false, faltantes: ['Documentos aprobados: 60 % de 100 %'], aprobada: true, documentosAprobados: false, calificacion: true, ...o.cierre,
      }),
      cerrar: () => Promise.resolve({ cerrada: true }),
      cerrarExcepcional: (_id: string, _a: unknown, motivo: string) => {
        excepcionales.push({ motivo });
        actual = { ...actual, estado: EstadoPractica.CERTIFICADA, cerradaEn: new Date() };
        return Promise.resolve({ cerrada: true, faltantesOmitidos: ['Documentos aprobados: 60 % de 100 %'] });
      },
      anotarCambioDeGobierno: (_p: string, m: string) => { notas.push(m); return Promise.resolve(); },
    } as never,
  );
  return { caso, estado: () => actual, auditorias, notas, obligaciones, guardados: () => guardados, excepcionales };
}

const obligacion = (tipo: TipoObligacion, estado: EstadoObligacion, fechaLimite: Date): DatosObligacion => ({
  id: `o-${tipo}`, practicaId: 'practica-1', tipo, estado, fechaLimite, cumplidaEn: null,
  evidenciaDocumentoId: null, observacion: null, creadaEn: dia('2026-08-01'), actualizadaEn: dia('2026-08-01'),
});
const modificada = (a: Auditoria[]) => a.filter((x) => x.accion === 'practica_modificada');

describe('Docente facilitador: fechas y estados solo en sus prácticas asignadas', () => {
  it('corrige fechas de una práctica asignada: auditado con valor anterior y nuevo', async () => {
    const { caso, estado, auditorias } = montar();
    await caso.modificarPractica('practica-1', { fechaInicio: '2026-08-25', fechaFin: '2026-12-04', justificacion: JUST }, docenteAsignado);
    expect(estado()).toMatchObject({ fechaInicio: dia('2026-08-25'), fechaFin: dia('2026-12-04') });
    const e = modificada(auditorias)[0];
    expect(e.actorRol).toBe(Rol.TUTOR);
    expect(e.justificacion).toBe(JUST);
    expect(e.metadatos?.cambios).toEqual({ fechaInicio: { de: '2026-08-18', a: '2026-08-25' }, fechaFin: { de: '2026-11-27', a: '2026-12-04' } });
  });

  it('práctica NO asignada (aunque la vea por escuela) → 403 sin guardar', async () => {
    const { caso, guardados } = montar();
    await expect(caso.modificarPractica('practica-1', { fechaFin: '2026-12-04', justificacion: JUST }, otroDocente)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(caso.cambiarEstadoOperativo('practica-1', { destino: 'reprobado', justificacion: JUST }, otroDocente)).rejects.toBeInstanceOf(ForbiddenException);
    expect(guardados()).toBe(0);
  });

  it('no toca datos de la vacante, modalidad ni edición amplia (403, nunca se ignora en silencio)', async () => {
    const { caso, guardados } = montar();
    for (const dto of [{ cargo: 'Otro cargo' }, { modalidad: ModalidadPractica.MONITORIA }, { nota: 4 }, { periodoAcademico: '2027-1' }]) {
      await expect(caso.modificarPractica('practica-1', { ...dto, justificacion: JUST }, docenteAsignado)).rejects.toThrow(/Su perfil no modifica/);
    }
    expect(guardados()).toBe(0);
  });

  it('estados: En práctica, Reprobado y Cerrado sí; Anulado e Inscrito no; nunca desde un estado final', async () => {
    const a = montar({ estado: EstadoPractica.ACTIVA });
    await a.caso.cambiarEstadoOperativo('practica-1', { destino: 'reprobado', justificacion: JUST }, docenteAsignado);
    expect(a.estado().estado).toBe(EstadoPractica.REPROBADA);
    const b = montar({ estado: EstadoPractica.ACTIVA });
    await expect(b.caso.cambiarEstadoOperativo('practica-1', { destino: 'anulado', justificacion: JUST }, docenteAsignado)).rejects.toThrow(/no anula/);
    await expect(b.caso.cambiarEstadoOperativo('practica-1', { destino: 'inscrito', justificacion: JUST }, docenteAsignado)).rejects.toThrow(/Solo administración/);
    const c = montar({ estado: EstadoPractica.REPROBADA, nota: 2, cerradaEn: dia('2026-11-30') });
    await expect(c.caso.cambiarEstadoOperativo('practica-1', { destino: 'en_practica', justificacion: JUST }, docenteAsignado)).rejects.toThrow(/ya terminó/);
    await expect(c.caso.modificarPractica('practica-1', { fechaFin: '2026-12-04', justificacion: JUST }, docenteAsignado)).rejects.toThrow(/ya terminó/);
  });

  it('su vista de gobierno: sin Anulado ni Inscrito entre los destinos y sin edición amplia', async () => {
    const { caso } = montar({ estado: EstadoPractica.ACTIVA });
    const g = (await caso.obtener('practica-1', docenteAsignado)).gobierno!;
    expect(g.permisos).toEqual({ estado: true, fechas: true, datos: false, amplia: false });
    expect(g.destinos.map((d) => d.estado).sort()).toEqual(['cerrado', 'reprobado']);
    const ajeno = (await caso.obtener('practica-1', otroDocente)).gobierno!;
    expect(ajeno).toMatchObject({ puedeModificar: false, destinos: [] });
  });
});

describe('Fechas: reglas de integridad para todos los perfiles', () => {
  it('fin anterior al inicio → 400 sin guardar', async () => {
    const { caso, guardados } = montar();
    await expect(caso.modificarPractica('practica-1', { fechaInicio: '2026-12-01', fechaFin: '2026-11-01', justificacion: JUST }, admin))
      .rejects.toThrow(/finalización no puede ser anterior/);
    expect(guardados()).toBe(0);
  });

  it('práctica ACTIVA: no se puede mover el inicio a antes de la afiliación ARL (compuerta, como el CHECK de la base)', async () => {
    const { caso, estado } = montar({ estado: EstadoPractica.ACTIVA, arlVerificada: true, arlFechaAfiliacion: dia('2026-08-10') });
    await expect(caso.modificarPractica('practica-1', { fechaInicio: '2026-08-05', justificacion: JUST }, admin)).rejects.toThrow(/afiliación debe ser anterior/);
    expect(estado().fechaInicio).toEqual(dia('2026-08-18'));
    await caso.modificarPractica('practica-1', { fechaInicio: '2026-08-12', justificacion: JUST }, admin);
    expect(estado().fechaInicio).toEqual(dia('2026-08-12'));
  });

  it('modalidad con fechas dentro del periodo: fuera de él → 400', async () => {
    const { caso } = montar({ modalidad: ModalidadPractica.MONITORIA }, { fueraDelPeriodo: true });
    await expect(caso.modificarPractica('practica-1', { fechaFin: '2027-03-01', justificacion: JUST }, coord)).rejects.toThrow(/dentro del periodo/);
  });

  it('las obligaciones abiertas que dependen de las fechas se reprograman; las cumplidas no', async () => {
    const { caso, obligaciones, auditorias } = montar({}, {
      obligaciones: [
        obligacion(TipoObligacion.AFILIACION_ARL, EstadoObligacion.PENDIENTE, dia('2026-08-17')),
        obligacion(TipoObligacion.REPORTE_PLAZA_PRACTICA, EstadoObligacion.CUMPLIDA, dia('2026-08-18')),
        obligacion(TipoObligacion.CERTIFICACION_PRACTICA, EstadoObligacion.PENDIENTE, dia('2026-12-27')),
      ],
    });
    await caso.modificarPractica('practica-1', { fechaInicio: '2027-02-01', fechaFin: '2027-05-30', justificacion: JUST }, coord);
    expect(obligaciones.get('o-afiliacion_arl')).toMatchObject({ fechaLimite: dia('2027-01-31'), estado: EstadoObligacion.PENDIENTE });
    expect(obligaciones.get('o-reporte_plaza_practica')).toMatchObject({ fechaLimite: dia('2026-08-18'), estado: EstadoObligacion.CUMPLIDA });
    expect(obligaciones.get('o-certificacion_practica')!.fechaLimite).toEqual(dia('2027-06-29'));
    expect((modificada(auditorias)[0].metadatos?.obligaciones as { reprogramadas: string[] }).reprogramadas.sort())
      .toEqual([TipoObligacion.AFILIACION_ARL, TipoObligacion.CERTIFICACION_PRACTICA].sort());
  });
});

describe('Administración: edición amplia con integridad', () => {
  it('coordinación no usa la edición amplia (403)', async () => {
    const { caso } = montar();
    for (const dto of [{ periodoAcademico: '2027-1' }, { nota: 4 }, { horasRegistradas: 10 }, { tutorId: '11111111-1111-4111-8111-111111111111' }, { empresaNit: '901458772' }]) {
      await expect(caso.modificarPractica('practica-1', { ...dto, justificacion: JUST }, coord)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('periodo: debe existir y no duplicar el registro del estudiante (uno por periodo; el anulado no cuenta)', async () => {
    await expect(montar().caso.modificarPractica('practica-1', { periodoAcademico: '2030-9', justificacion: JUST }, admin)).rejects.toThrow(/no existe/);
    const dup = montar({}, { otrasDelEstudiante: [{ id: 'otra', periodoAcademico: '2027-1', estado: EstadoPractica.INSCRITA }] });
    await expect(dup.caso.modificarPractica('practica-1', { periodoAcademico: '2027-1', justificacion: JUST }, admin)).rejects.toBeInstanceOf(ConflictException);
    const anulada = montar({}, { otrasDelEstudiante: [{ id: 'otra', periodoAcademico: '2027-1', estado: EstadoPractica.ANULADA }] });
    await anulada.caso.modificarPractica('practica-1', { periodoAcademico: '2027-1', justificacion: JUST }, admin);
    expect(anulada.estado().periodoAcademico).toBe('2027-1');
  });

  it('periodo que no oferta la modalidad → 400', async () => {
    const { caso } = montar({}, { ofertadas: [ModalidadPractica.MONITORIA] });
    await expect(caso.modificarPractica('practica-1', { periodoAcademico: '2027-1', justificacion: JUST }, admin)).rejects.toThrow(/no está ofertada/);
  });

  it('empresa: se vincula a la habilitada con ese NIT; un NIT desconocido queda como texto sin vínculo', async () => {
    const a = montar();
    await a.caso.modificarPractica('practica-1', { empresaRazonSocial: 'Organización Sintética S.A.S.', empresaNit: '901458772', justificacion: JUST }, admin);
    expect(a.estado()).toMatchObject({ empresaRazonSocial: 'Organización Sintética S.A.S.', empresaNit: '901458772', empresaId: 'empresa-habilitada' });
    const b = montar();
    await b.caso.modificarPractica('practica-1', { empresaRazonSocial: 'Extranjera Sintética Ltd.', empresaNit: 'EXT-77AB', justificacion: JUST }, admin);
    expect(b.estado()).toMatchObject({ empresaNit: 'EXT-77AB', empresaId: null });
  });

  it('docente: debe ser docente facilitador con la escuela en su alcance', async () => {
    const a = montar();
    await a.caso.modificarPractica('practica-1', { tutorId: 'tutor-nuevo', justificacion: JUST }, admin);
    expect(a.estado().tutorId).toBe('tutor-nuevo');
    await expect(montar().caso.modificarPractica('practica-1', { tutorId: 'tutor-otra-escuela', justificacion: JUST }, admin)).rejects.toThrow(/alcance/);
    await expect(montar().caso.modificarPractica('practica-1', { tutorId: 'coordinador-x', justificacion: JUST }, admin)).rejects.toThrow(/no es un docente facilitador/);
  });

  it('horas y nota; la nota debe ser coherente con el estado', async () => {
    const a = montar({ estado: EstadoPractica.ACTIVA });
    await a.caso.modificarPractica('practica-1', { horasRegistradas: 320, nota: 4.5, justificacion: JUST }, admin);
    expect(a.estado()).toMatchObject({ horasRegistradas: 320, nota: 4.5 });
    const cerrada = montar({ estado: EstadoPractica.CERTIFICADA, nota: 4, cerradaEn: dia('2026-11-30') });
    await cerrada.caso.modificarPractica('practica-1', { nota: 3.6, justificacion: JUST }, admin);
    expect(cerrada.estado().nota).toBe(3.6);
    await expect(cerrada.caso.modificarPractica('practica-1', { nota: 2.0, justificacion: JUST }, admin)).rejects.toThrow(/exige nota aprobatoria/);
    const reprobada = montar({ estado: EstadoPractica.REPROBADA, nota: 2, cerradaEn: dia('2026-11-30') });
    await expect(reprobada.caso.modificarPractica('practica-1', { nota: 4, justificacion: JUST }, admin)).rejects.toThrow(/no puede tener nota aprobatoria/);
    await expect(montar().caso.modificarPractica('practica-1', { nota: 4, justificacion: JUST }, admin)).rejects.toThrow(/en curso o cerrada/);
  });

  it('práctica terminada: administración corrige fechas y nota, pero la vacante y la modalidad exigen retrocederla', async () => {
    const { caso, estado } = montar({ estado: EstadoPractica.CERTIFICADA, nota: 4, cerradaEn: dia('2026-11-30') });
    await caso.modificarPractica('practica-1', { fechaFin: '2026-11-20', justificacion: JUST }, admin);
    expect(estado().fechaFin).toEqual(dia('2026-11-20'));
    await expect(caso.modificarPractica('practica-1', { cargo: 'Otro cargo', justificacion: JUST }, admin)).rejects.toThrow(/retrocédala antes a «Inscrito»/);
    await expect(caso.modificarPractica('practica-1', { fechaFin: '2026-11-21', justificacion: JUST }, coord)).rejects.toThrow(/ya terminó/);
  });

  it('auditoría: un evento con todos los cambios; los datos personales solo como «modificado», sin valor', async () => {
    const { caso, auditorias, notas } = montar({ jefeInmediatoNombre: 'Jefe Anterior', jefeInmediatoCorreo: 'anterior@empresa.example', salario: 1_500_000, tipoRemuneracion: 'remunerada' });
    await caso.modificarPractica('practica-1', {
      jefeInmediatoNombre: 'Jefe Nuevo', jefeInmediatoCorreo: 'nuevo@empresa.example', jefeInmediatoTelefono: '3000000000', salario: 1_600_000,
      cargo: 'Analista', justificacion: JUST,
    }, admin);
    const e = modificada(auditorias);
    expect(e).toHaveLength(1);
    expect(e[0].metadatos?.cambios).toEqual({
      jefeInmediatoNombre: { datoPersonal: true }, jefeInmediatoCorreo: { datoPersonal: true }, jefeInmediatoTelefono: { datoPersonal: true },
      salario: { datoPersonal: true }, cargo: { de: 'Practicante', a: 'Analista' },
    });
    const texto = JSON.stringify(e[0]) + notas.join(' ');
    for (const valor of ['Jefe Anterior', 'Jefe Nuevo', 'anterior@empresa.example', 'nuevo@empresa.example', '3000000000', '1500000', '1600000']) {
      expect(texto).not.toContain(valor);
    }
    expect(e[0]).toMatchObject({ actorRol: Rol.ADMINISTRADOR, justificacion: JUST });
  });
});

describe('Administración: retroceso a «Inscrito» y cierre excepcional', () => {
  it.each([
    [EstadoPractica.ACTIVA, {}],
    [EstadoPractica.REPROBADA, { nota: 2, cerradaEn: dia('2026-11-30') }],
    [EstadoPractica.CERTIFICADA, { nota: 4, cerradaEn: dia('2026-11-30') }],
  ])('desde %s: vuelve a «Inscrito», conserva la nota y queda auditado como retroceso con su motivo', async (desde, extra) => {
    const { caso, estado, auditorias, notas } = montar({ estado: desde, arlVerificada: true, arlFechaAfiliacion: dia('2026-08-10'), ...extra });
    await caso.cambiarEstadoOperativo('practica-1', { destino: 'inscrito', justificacion: JUST }, admin);
    expect(estado()).toMatchObject({ estado: EstadoPractica.INSCRITA, cerradaEn: null });
    expect(auditorias.find((a) => a.accion === 'estado_operativo_cambiado')).toMatchObject({
      actorRol: Rol.ADMINISTRADOR, justificacion: JUST, metadatos: { a: 'inscrito', retroceso: true, tecnico: { de: desde, a: EstadoPractica.INSCRITA } },
    });
    expect(notas.at(-1)).toMatch(/retroceso por administración/);
  });

  it('desde «Anulado» no hay retroceso (el SGP habilita un registro nuevo)', async () => {
    const { caso } = montar({ estado: EstadoPractica.ANULADA });
    await expect(caso.cambiarEstadoOperativo('practica-1', { destino: 'inscrito', justificacion: JUST }, admin)).rejects.toThrow(/Solo se retrocede/);
  });

  it('el retroceso exige motivo', async () => {
    const { caso } = montar({ estado: EstadoPractica.ACTIVA, arlVerificada: true, arlFechaAfiliacion: dia('2026-08-10') });
    await expect(caso.cambiarEstadoOperativo('practica-1', { destino: 'inscrito', justificacion: 'corto' }, admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cierre excepcional: solo administración, sin el 100 % documental, marcado en la auditoría con lo omitido', async () => {
    const { caso, estado, auditorias, excepcionales } = montar({ estado: EstadoPractica.ACTIVA, nota: 4.1, arlVerificada: true, arlFechaAfiliacion: dia('2026-08-10') });
    const g = (await caso.obtener('practica-1', admin)).gobierno!;
    expect(g.destinos.find((d) => d.estado === 'cerrado')).toMatchObject({ disponible: false, cierreExcepcionalDisponible: true });
    await expect(caso.cambiarEstadoOperativo('practica-1', { destino: 'cerrado', justificacion: JUST }, admin)).rejects.toThrow(/No se puede cerrar todavía/);
    await caso.cambiarEstadoOperativo('practica-1', { destino: 'cerrado', justificacion: JUST, cierreExcepcional: true }, admin);
    expect(excepcionales).toEqual([{ motivo: JUST }]);
    expect(estado().estado).toBe(EstadoPractica.CERTIFICADA);
    expect(auditorias.find((a) => a.accion === 'estado_operativo_cambiado')).toMatchObject({
      metadatos: { a: 'cerrado', cierreExcepcional: true, faltantesOmitidos: ['Documentos aprobados: 60 % de 100 %'] }, justificacion: JUST,
    });
  });

  it('coordinación y docente no pueden pedir cierre excepcional; tampoco con nota no aprobatoria', async () => {
    for (const actor of [coord, docenteAsignado]) {
      const { caso, excepcionales } = montar({ estado: EstadoPractica.ACTIVA, nota: 4.1 });
      await expect(caso.cambiarEstadoOperativo('practica-1', { destino: 'cerrado', justificacion: JUST, cierreExcepcional: true }, actor))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(excepcionales).toHaveLength(0);
    }
    const { caso } = montar({ estado: EstadoPractica.ACTIVA, nota: 2.5 });
    await expect(caso.cambiarEstadoOperativo('practica-1', { destino: 'cerrado', justificacion: JUST, cierreExcepcional: true }, admin))
      .rejects.toThrow(/no es aprobatoria/);
  });

  it('administración tampoco salta la compuerta ARL al pasar a «En práctica»', async () => {
    const { caso, estado } = montar({ arlVerificada: false });
    await expect(caso.cambiarEstadoOperativo('practica-1', { destino: 'en_practica', justificacion: JUST }, admin)).rejects.toThrow(/afiliación/);
    expect(estado().estado).toBe(EstadoPractica.INSCRITA);
  });
});

describe('Historial de la práctica: proyección de solo lectura de la auditoría', () => {
  it('cada cambio muestra usuario, rol, fecha, campo, anterior, nuevo y motivo', async () => {
    const { caso } = montar({ estado: EstadoPractica.ACTIVA, arlVerificada: true, arlFechaAfiliacion: dia('2026-08-10') });
    await caso.modificarPractica('practica-1', { fechaFin: '2026-12-04', justificacion: JUST }, docenteAsignado);
    await caso.modificarPractica('practica-1', { tutorId: 'tutor-nuevo', nota: 4.5, salario: 1_700_000, justificacion: JUST }, admin);
    await caso.obtener('practica-1', admin); // una consulta NO es un cambio: no aparece
    const h = await caso.historial('practica-1', admin);
    expect(h.map((e) => e.accion)).toEqual(['practica_modificada', 'practica_modificada']);
    const primero = h.find((e) => e.actorRol === Rol.TUTOR)!;
    const ultimo = h.find((e) => e.actorRol === Rol.ADMINISTRADOR)!;
    expect(primero).toMatchObject({ actorRol: Rol.TUTOR, actorRolEtiqueta: expect.any(String), motivo: JUST, etiquetaAccion: 'Datos de la práctica modificados' });
    expect(primero.cambios).toEqual([{ campo: 'fechaFin', etiqueta: 'Fecha de finalización', anterior: '2026-11-27', nuevo: '2026-12-04', datoPersonal: false }]);
    expect(ultimo.cambios).toEqual(expect.arrayContaining([
      { campo: 'tutorId', etiqueta: 'Docente facilitador', anterior: expect.any(String), nuevo: 'Docente Sintético', datoPersonal: false },
      { campo: 'nota', etiqueta: 'Nota', anterior: null, nuevo: '4,5', datoPersonal: false },
      { campo: 'salario', etiqueta: 'Salario', anterior: null, nuevo: null, datoPersonal: true },
    ]));
    expect(JSON.stringify(h)).not.toContain('1700000');
  });

  it('retroceso y cierre excepcional quedan rotulados', async () => {
    const { caso } = montar({ estado: EstadoPractica.ACTIVA, nota: 4.1, arlVerificada: true, arlFechaAfiliacion: dia('2026-08-10') });
    await caso.cambiarEstadoOperativo('practica-1', { destino: 'cerrado', justificacion: JUST, cierreExcepcional: true }, admin);
    await caso.cambiarEstadoOperativo('practica-1', { destino: 'inscrito', justificacion: JUST }, admin);
    const h = await caso.historial('practica-1', admin);
    expect(h.map((e) => e.etiquetaAccion).sort()).toEqual(['Cierre excepcional', 'Retroceso a «Inscrito»']);
    const cierre = h.find((e) => e.etiquetaAccion === 'Cierre excepcional')!;
    expect(cierre.detalles[0]).toMatch(/Cierre excepcional por administración \(requisitos omitidos: Documentos aprobados/);
    expect(cierre.cambios[0]).toMatchObject({ campo: 'estado', anterior: 'En práctica', nuevo: 'Cerrado' });
  });

  it('un registro ANTIGUO con datos personales en claro se muestra enmascarado', () => {
    const viejo: RegistroAuditoria = {
      actorId: 'a', actorCorreo: 'coordinador@cun.edu.co', actorRol: Rol.COORDINADOR, accion: AccionAuditada.PRACTICA_MODIFICADA,
      entidad: 'practica', entidadId: 'practica-1', justificacion: JUST, ip: null, agenteUsuario: null, ocurridoEn: dia('2026-10-01'),
      metadatos: { cambios: { salario: { de: 1_300_000, a: null }, jefeInmediatoCorreo: { de: 'viejo@empresa.example', a: 'nuevo@empresa.example' }, cargo: { de: 'A', a: 'B' } } },
    };
    const [e] = proyectarHistorial([viejo], { usuario: () => null, modalidad: (m) => m, rol: (r) => r });
    expect(e.cambios).toEqual([
      { campo: 'salario', etiqueta: 'Salario', anterior: null, nuevo: null, datoPersonal: true },
      { campo: 'jefeInmediatoCorreo', etiqueta: 'Correo del jefe', anterior: null, nuevo: null, datoPersonal: true },
      { campo: 'cargo', etiqueta: 'Cargo', anterior: 'A', nuevo: 'B', datoPersonal: false },
    ]);
    expect(JSON.stringify(e)).not.toMatch(/1300000|empresa\.example/);
  });

  it('autorización: internos con alcance; el docente solo el asignado; estudiante y empresa no', async () => {
    const { caso } = montar();
    await expect(caso.historial('practica-1', docenteAsignado)).resolves.toEqual([]);
    await expect(caso.historial('practica-1', otroDocente)).rejects.toBeInstanceOf(ForbiddenException);
    for (const rol of [Rol.ESTUDIANTE, Rol.EMPRESA, Rol.AUXILIAR, Rol.EXTENSION]) {
      await expect(caso.historial('practica-1', actorDe(rol))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('lo más reciente primero', () => {
    const r = (accion: AccionAuditada, iso: string): RegistroAuditoria => ({
      actorId: 'a', actorCorreo: null, actorRol: Rol.ADMINISTRADOR, accion, entidad: 'practica', entidadId: 'practica-1',
      justificacion: null, ip: null, agenteUsuario: null, ocurridoEn: dia(iso), metadatos: null,
    });
    const h = proyectarHistorial([r(AccionAuditada.REGISTRO_FUR, '2026-08-01'), r(AccionAuditada.EXPEDIENTE_CONSULTADO, '2026-08-03'), r(AccionAuditada.PRACTICA_CERRADA, '2026-11-30')],
      { usuario: () => null, modalidad: (m) => m, rol: (x) => x });
    expect(h.map((e) => e.accion)).toEqual([AccionAuditada.PRACTICA_CERRADA, AccionAuditada.REGISTRO_FUR]);
  });

  it('el caso de uso no ofrece ninguna operación para editar o borrar el historial', () => {
    const metodos = Object.getOwnPropertyNames(GestionarPracticaUseCase.prototype).filter((m) => /historial/i.test(m));
    expect(metodos).toEqual(['historial']);
  });
});

describe('Acciones de la interfaz (0.69.0): las proyecta el servidor con la misma matriz', () => {
  it('administración: cambiar estado, editar, carta e historial; con la práctica terminada sigue editando (edición amplia)', async () => {
    const { caso } = montar({ estado: EstadoPractica.CERTIFICADA, nota: 4, cerradaEn: dia('2026-11-30') });
    const p = await caso.obtener('practica-1', admin);
    expect(p.acciones).toEqual({ cambiarEstado: true, editar: true, carta: true, historial: true });
    expect(p).toMatchObject({ estadoOperativo: 'cerrado', etiquetaEstadoOperativo: 'Cerrado' });
  });
  it('docente asignado: estado, fechas, carta e historial; en una práctica terminada ya no edita; el no asignado no tiene acciones de gobierno', async () => {
    const activa = montar({ estado: EstadoPractica.ACTIVA });
    expect((await activa.caso.obtener('practica-1', docenteAsignado)).acciones).toEqual({ cambiarEstado: true, editar: true, carta: true, historial: true });
    expect((await activa.caso.obtener('practica-1', otroDocente)).acciones).toEqual({ cambiarEstado: false, editar: false, carta: true, historial: false });
    const cerrada = montar({ estado: EstadoPractica.REPROBADA, nota: 2, cerradaEn: dia('2026-11-30') });
    expect((await cerrada.caso.obtener('practica-1', docenteAsignado)).acciones.editar).toBe(false);
  });
  it('dirección: solo historial (sin gobierno ni cartas); estudiante: solo su carta', async () => {
    const { caso } = montar();
    expect((await caso.obtener('practica-1', actorDe(Rol.DIRECTOR))).acciones).toEqual({ cambiarEstado: false, editar: false, carta: false, historial: true });
    const est = actorDe(Rol.ESTUDIANTE, { id: 'estudiante-1' });
    expect((await caso.obtener('practica-1', est)).acciones).toEqual({ cambiarEstado: false, editar: false, carta: true, historial: false });
  });
  it('el estado operativo diferencia la etapa documental: «En validación» se presenta como «Inscrito»', async () => {
    const { caso } = montar({ estado: EstadoPractica.EN_VALIDACION });
    expect(await caso.obtener('practica-1', admin)).toMatchObject({ estado: EstadoPractica.EN_VALIDACION, estadoOperativo: 'inscrito', etiquetaEstadoOperativo: 'Inscrito' });
  });
});
