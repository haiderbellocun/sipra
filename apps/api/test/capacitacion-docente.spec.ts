import { PeriodoAcademico } from '../src/domain/entities/periodo.entity';
import { EstadoPractica, Practica } from '../src/domain/entities/practica.entity';
import { Documento, EstadoDocumento } from '../src/domain/entities/documento.entity';
import { DecisionEps, ValidacionEps } from '../src/domain/entities/validacion-eps.entity';
import { EstadoValidacionActa, ValidacionActa } from '../src/domain/entities/validacion-acta.entity';
import { Pdf417DomainService } from '../src/domain/services/pdf417.domain-service';
import { Rol } from '../src/domain/value-objects/rol.vo';
import type { MarcaCapacitacion } from '../src/domain/ports/out/capacitacion.port';
import { capacitacionPara, filtroCapacitacionPara } from '../src/application/use-cases/practicas/gestionar-practica.use-case';
import { condicionCapacitacion } from '../src/infrastructure/adapters/persistence/postgres/repositorios.adapter';
import { SinuSimuladoAdapter } from '../src/infrastructure/adapters/externos/externos.adapter';
import { ESCENARIOS, PROGRAMAS_ESCENARIOS, RANGO_DOCUMENTOS_ESCENARIOS } from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.datos';
import { verificarPlanes } from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.verificacion';
import {
  adaptarEscenario, clasificarDocentes, codigoRestablecer, DocenteCandidato, documentoCapacitacion, esCuentaSintetica,
  estudianteCapacitacion, idCapacitacion, leerIdCapacitacion, nombresDelGrupo, PATRON_CORREO_CAPACITACION,
  PATRON_ID_CAPACITACION, patronGrupoLike, prefijoGrupo, programasDelAlcance, RANGO_DOCUMENTOS_CAPACITACION,
} from '../src/infrastructure/persistence/postgres/seeds/capacitacion-docente.datos';
import {
  MOTIVO_RETIRO_ACTA, retirarDocumento, retirarPractica, retirarValidacionActa, retirarValidacionEps, rutaRetiro,
} from '../src/infrastructure/persistence/postgres/seeds/capacitacion-docente.retiro';
import {
  leerArgumentos, patronGrupo, planesDelGrupo, verificarAlmacen,
} from '../src/infrastructure/persistence/postgres/seeds/sembrar-capacitacion-docente';

/** Capacitación docente (DOCUMENTO-TECNICO §12.3): grupos independientes de los 20 escenarios por docente. */

const AHORA = new Date('2026-12-15T15:00:00.000Z');
const dia = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const PERIODOS: Record<string, [string, string]> = {
  '2026B': ['2026-04-20', '2026-08-28'], '2026C': ['2026-07-20', '2026-12-04'], '2026D': ['2026-10-19', '2027-02-26'],
  '26V05': ['2026-09-28', '2027-01-15'], '26V06': ['2026-11-16', '2027-03-05'],
  '26P05': ['2026-09-21', '2027-01-08'], '26P06': ['2026-11-09', '2027-02-26'],
};
const periodos = new Map(Object.entries(PERIODOS).map(([codigo, [i, f]]) => [codigo, PeriodoAcademico.desde({
  codigo, nombre: codigo, calendario: 'presencial', fechaInicio: dia(i), fechaFin: dia(f), ventanas: {},
  jornadasInduccion: [], fechaCargueDocumentos: null, sincronizacionDocentes: false, modalidadesHabilitadas: [], activo: true, creadoEn: AHORA, actualizadoEn: AHORA,
})]));
const CTX = {
  decisorId: '00000000-0000-4000-8000-000000000001', periodos,
  empresa: { id: '00000000-0000-4000-8000-000000000031', razonSocial: 'Soluciones Logísticas Andinas S.A.S.', nit: '901458772' },
};
const docente = (escuelas: string[], extra: Partial<DocenteCandidato> = {}): DocenteCandidato => ({
  id: '7d0c2a51-93f4-4b8e-a1c2-5e6f7a8b9c0d', correo: 'docente.real@cun.edu.co', rol: 'tutor', activo: true, permiso: 'escritura', escuelas, ...extra,
});
const elegible = (escuelas: string[]) => {
  const { elegibles } = clasificarDocentes([docente(escuelas)]);
  expect(elegibles).toHaveLength(1);
  return elegibles[0];
};

describe('Capacitación docente · espacio de identificadores', () => {
  it('IDs por grupo y generación, que se leen de vuelta y nunca chocan con los escenarios base', () => {
    const id = idCapacitacion(7, 2, 'practica', 13, 4);
    expect(id).toBe('00000000-0000-4007-a002-021300000004');
    expect(id).toMatch(PATRON_ID_CAPACITACION);
    expect(leerIdCapacitacion(id)).toEqual({ grupo: 7, generacion: 2, tipo: '02', escenario: 13 });
    expect(leerIdCapacitacion('00000000-0000-4000-8e5c-021300000000')).toBeNull();
    expect(prefijoGrupo(7, 2)).toBe('00000000-0000-4007-a002-');
    expect(patronGrupoLike(7)).toBe('00000000-0000-4007-a___-%');
    expect(() => idCapacitacion(0, 1, 'practica', 1)).toThrow();
    expect(() => idCapacitacion(900, 1, 'practica', 1)).toThrow();
    expect(() => idCapacitacion(1, 100, 'practica', 1)).toThrow();
  });

  it('documentos únicos entre grupos y generaciones, fuera del rango base y con DV NUIP válido', () => {
    const validador = new Pdf417DomainService();
    const docs = [1, 2, 899].flatMap((g) => [1, 2, 99].flatMap((v) => ESCENARIOS.map((e) => documentoCapacitacion(g, v, e.numero))));
    expect(new Set(docs).size).toBe(docs.length);
    for (const d of docs) {
      expect(d).toMatch(RANGO_DOCUMENTOS_CAPACITACION);
      expect(d).not.toMatch(RANGO_DOCUMENTOS_ESCENARIOS);
      expect(validador.verificarNumero(d)).toBe(true);
    }
  });

  it('nombres realistas y distintos dentro del grupo; correos de prueba únicos', () => {
    const nombres = nombresDelGrupo(3, 1);
    expect(nombres).toHaveLength(20);
    expect(new Set(nombres).size).toBe(20);
    for (const n of nombres) expect(n.split(' ').length).toBeGreaterThanOrEqual(3);
    expect(nombresDelGrupo(3, 1)).toEqual(nombres); // determinista: re-sembrar no cambia a nadie
    const correos = [1, 2].flatMap((g) => ESCENARIOS.map((e) => estudianteCapacitacion(g, 1, e.numero).correo));
    expect(new Set(correos).size).toBe(40);
    for (const c of correos) expect(c).toMatch(PATRON_CORREO_CAPACITACION);
  });
});

describe('Capacitación docente · alcance del docente', () => {
  it('excluye y explica: cuentas sintéticas, inactivos, solo consulta y escuelas sin programa; sin escuela SÍ recibe grupo', () => {
    const { elegibles, excluidos } = clasificarDocentes([
      docente(['ESC-NEG']),
      docente(['ESC-NEG'], { id: '00000000-0000-4000-8000-000000000002' }),
      docente(['ESC-NEG'], { correo: 'prueba.docente@cun.edu.co' }),
      docente(['ESC-NEG'], { activo: false }),
      docente(['ESC-NEG'], { permiso: 'consulta' }),
      docente([]),
      docente(['ESC-SOC']),
      docente(['ESC-NEG'], { rol: 'coordinador' }),
    ]);
    expect(elegibles).toHaveLength(2);
    expect(excluidos.map((e) => e.motivo)).toEqual(['cuenta_sintetica', 'cuenta_sintetica', 'inactivo', 'solo_consulta', 'sin_programa', 'no_es_docente']);
    // Sin escuela: los programas válidos del catálogo, sin tocar la cuenta (sus escuelas siguen vacías).
    const sinEscuela = elegibles.find((e) => e.docente.escuelas.length === 0)!;
    expect(sinEscuela.programas).toEqual(['ADM', 'SIS', 'COM']);
    expect(sinEscuela.docente.escuelas).toEqual([]);
    expect(esCuentaSintetica({ id: '7d0c2a51-0000-4b8e-a1c2-5e6f7a8b9c0d', correo: 'ana.perez@cun.edu.co' })).toBe(false);
  });

  it('reporta la escuela sin programa sin descartar al docente que sí tiene otra', () => {
    const e = elegible(['ESC-NEG', 'ESC-SOC']);
    expect(e.programas).toEqual(['ADM']);
    expect(e.escuelasSinPrograma).toEqual(['ESC-SOC']);
  });

  it('programas solo del alcance: conserva el del escenario si cabe y si no rota entre los propios', () => {
    expect(programasDelAlcance(['ESC-ING', 'ESC-COM'])).toEqual(['SIS', 'COM']);
    for (const def of ESCENARIOS) {
      const a = adaptarEscenario(def, ['SIS', 'COM']);
      expect(['SIS', 'COM']).toContain(a.programa);
      if (def.programa === 'SIS' || def.programa === 'COM') expect(a).toBe(def);
      expect({ ...a, programa: def.programa }).toEqual(def); // solo cambia el programa
    }
    expect(() => adaptarEscenario(ESCENARIOS[0], [])).toThrow();
  });

  it.each([[['ESC-NEG']], [['ESC-ING']], [['ESC-COM']], [['ESC-NEG', 'ESC-ING', 'ESC-COM']], [[]]])(
    'los 20 escenarios se construyen coherentes para el alcance %j, con docente en 19 y E02 sin docente',
    (escuelas) => {
      const e = elegible(escuelas);
      const planes = planesDelGrupo(e, 5, 1, CTX, AHORA);
      expect(planes).toHaveLength(20);
      expect(verificarPlanes(planes, patronGrupo(5, 1))).toEqual([]);
      for (const p of planes) {
        expect(escuelas.length ? escuelas : ['ESC-NEG', 'ESC-ING', 'ESC-COM']).toContain(p.practica.escuelaId);
        expect(p.practica.id.startsWith(prefijoGrupo(5, 1))).toBe(true);
        expect(p.practica.tutorId).toBe(p.definicion.codigo === 'E02' ? null : e.docente.id);
        expect(p.estudiante.documento).toMatch(RANGO_DOCUMENTOS_CAPACITACION);
        expect(PROGRAMAS_ESCENARIOS[p.definicion.programa].escuelaId).toBe(p.practica.escuelaId);
      }
    },
  );

  it('dos grupos del mismo escenario no comparten ningún identificador', () => {
    const ids = (g: number) => planesDelGrupo(elegible(['ESC-NEG']), g, 1, CTX, AHORA).flatMap((p) => [
      p.estudiante.id, p.practica.id, ...p.documentos.map((d) => d.id), ...p.validacionesEps.map((v) => v.id),
      ...p.validacionesActa.map((v) => v.id), ...p.obligaciones.map((o) => o.id), ...p.bitacora.map((b) => b.id),
    ]);
    const a = ids(1);
    const b = new Set(ids(2));
    expect(a.some((id) => b.has(id))).toBe(false);
    expect(new Set(a).size).toBe(a.length);
  });

  it('código de confirmación del restablecimiento con grupo y generación', () => {
    expect(codigoRestablecer(1, 1)).toBe('RESTABLECER-G001-V01');
    expect(codigoRestablecer(42, 7)).toBe('RESTABLECER-G042-V07');
  });
});

describe('Capacitación docente · retiro de una generación (sin borrar nada)', () => {
  const planes = planesDelGrupo(elegible(['ESC-NEG', 'ESC-ING', 'ESC-COM']), 9, 1, CTX, AHORA);
  const FINALES = [EstadoPractica.ANULADA, EstadoPractica.CANCELADA, EstadoPractica.CERTIFICADA, EstadoPractica.REPROBADA];

  it('cada práctica llega a un estado final por transiciones del dominio', () => {
    for (const p of planes) {
      const practica = Practica.desde(structuredClone(p.practica));
      retirarPractica(practica, AHORA);
      expect(FINALES).toContain(practica.instantanea().estado);
    }
    expect(rutaRetiro(EstadoPractica.ACTIVA)).toEqual([EstadoPractica.SUSPENDIDA, EstadoPractica.CANCELADA]);
    expect(rutaRetiro(EstadoPractica.CERTIFICADA)).toEqual([]);
  });

  it('lo que espera revisión se devuelve; lo decidido no se toca', () => {
    let devueltos = 0;
    for (const p of planes) {
      for (const d of p.documentos) {
        const doc = Documento.desde(structuredClone(d));
        const antes = doc.instantanea().estado;
        const cambio = retirarDocumento(doc, CTX.decisorId, AHORA);
        if (cambio) devueltos += 1;
        const porRevisar = [EstadoDocumento.RECIBIDO, EstadoDocumento.ANALIZANDO, EstadoDocumento.EN_REVISION].includes(antes);
        expect(cambio).toBe(porRevisar);
        expect(doc.instantanea().estado).toBe(porRevisar ? EstadoDocumento.DEVUELTO : antes);
      }
      for (const v of p.validacionesEps) {
        const val = ValidacionEps.desde(structuredClone(v));
        retirarValidacionEps(val, CTX.decisorId, AHORA);
        expect([DecisionEps.PENDIENTE, DecisionEps.CANDIDATO_AUTOAPROBACION]).not.toContain(val.instantanea().decision);
      }
      for (const v of p.validacionesActa) {
        const val = ValidacionActa.desde(structuredClone(v));
        const antes = val.instantanea().estado;
        if (retirarValidacionActa(val, CTX.decisorId, AHORA)) {
          expect(val.instantanea().estado).toBe(EstadoValidacionActa.DEVUELTO);
          expect(val.instantanea().motivoDecision).toBe(MOTIVO_RETIRO_ACTA);
        } else {
          expect(val.instantanea().estado).toBe(antes);
        }
      }
    }
    expect(devueltos).toBeGreaterThan(0);
  });
});

describe('Capacitación docente · exposición por rol y listado', () => {
  const DOCENTE_ID = '7d0c2a51-93f4-4b8e-a1c2-5e6f7a8b9c0d';
  const marca: MarcaCapacitacion = {
    grupo: 3, generacion: 1, escenario: 'E08', escenarioTitulo: 'EPS inconsistente',
    docenteId: DOCENTE_ID, docenteNombre: 'Docente', vigente: true,
  };

  it('administración ve grupo, docente y escenario; los demás internos solo la etiqueta; estudiante y empresa nada', () => {
    expect(capacitacionPara(marca, Rol.ADMINISTRADOR)).toMatchObject({ etiqueta: 'Capacitación', grupo: 'G003', escenario: 'E08', docenteId: marca.docenteId });
    for (const rol of [Rol.TUTOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.DIRECTOR]) expect(capacitacionPara(marca, rol)).toEqual({ etiqueta: 'Capacitación' });
    expect(capacitacionPara(marca, Rol.ESTUDIANTE)).toBeNull();
    expect(capacitacionPara(marca, Rol.EMPRESA)).toBeNull();
    expect(capacitacionPara(null, Rol.ADMINISTRADOR)).toBeNull();
  });

  it('solo administración filtra por docente responsable, escenario o retiradas', () => {
    const filtro = { capacitacion: 'retiradas' as const, capacitacionDocenteId: DOCENTE_ID, capacitacionEscenario: 'E08' };
    expect(filtroCapacitacionPara(filtro, { rol: Rol.ADMINISTRADOR })).toEqual(filtro);
    const tutor = filtroCapacitacionPara(filtro, { rol: Rol.TUTOR });
    expect(tutor.capacitacionDocenteId).toBeUndefined();
    expect(tutor.capacitacionEscenario).toBeUndefined();
    expect(tutor.capacitacion).toBeUndefined();
    expect(filtroCapacitacionPara({ capacitacion: 'solo' }, { rol: Rol.TUTOR }).capacitacion).toBe('solo');
  });

  it('el listado oculta siempre lo retirado salvo que se pida, y parametriza los filtros', () => {
    const sql = (f: Parameters<typeof condicionCapacitacion>[0]) => {
      const op = condicionCapacitacion(f) as unknown as { getSql: (a: string) => string; objectLiteralParameters: Record<string, unknown> };
      return { texto: op.getSql('p.id'), params: op.objectLiteralParameters };
    };
    expect(sql({}).texto).toBe('p.id NOT IN (SELECT practica_id FROM capacitacion_practicas WHERE NOT vigente)');
    expect(sql({ capacitacion: 'retiradas' }).texto).toContain('p.id IN (SELECT practica_id FROM capacitacion_practicas WHERE NOT vigente)');
    expect(sql({ capacitacion: 'excluir' }).texto).toContain('NOT IN (SELECT practica_id FROM capacitacion_practicas)');
    const d = sql({ capacitacion: 'solo', capacitacionDocenteId: DOCENTE_ID, capacitacionEscenario: 'E08' });
    expect(d.texto).toContain(':capDocente');
    expect(d.texto).toContain(':capEscenario');
    expect(d.params).toEqual({ capDocente: DOCENTE_ID, capEscenario: 'E08' });
  });
});

describe('Capacitación docente · SINU simulado (cartas)', () => {
  it('matrícula para un documento del rango de capacitación con escenario vigente; nada fuera del rango', async () => {
    const documento = documentoCapacitacion(2, 1, 20);
    const consultas: unknown[][] = [];
    const ds = {
      query: jest.fn(async (_sql: string, p: unknown[]) => {
        consultas.push(p);
        return [{ nombre: 'Estudiante Sintético', correo: 'x.y.c0020120@estudiante.cun.edu.co', programa_id: PROGRAMAS_ESCENARIOS.SIS.programaId, escuela_id: 'ESC-ING', ciclo: 'profesional', periodo_academico: '2026D' }];
      }),
    };
    const sinu = new SinuSimuladoAdapter(ds as never);
    const m = await sinu.buscarPorDocumento(documento);
    expect(m).toMatchObject({ programaId: PROGRAMAS_ESCENARIOS.SIS.programaId, periodoAcademico: '2026D' });
    expect(consultas[0]).toContain(documento);
    ds.query.mockClear();
    expect(await sinu.buscarPorDocumento('1032456799')).toBeNull();
    expect(ds.query).not.toHaveBeenCalled();
  });

  it('sin fila vigente no hay matrícula (generación retirada)', async () => {
    const sinu = new SinuSimuladoAdapter({ query: async () => [] } as never);
    expect(await sinu.buscarPorDocumento(documentoCapacitacion(2, 1, 20))).toBeNull();
  });
});

describe('Capacitación docente · guardas de la herramienta', () => {
  it('exige base y almacenamiento explícitos; restablecer exige docente y código', () => {
    expect(() => leerArgumentos(['crear', '--almacen', 'local'])).toThrow(/--base/);
    expect(() => leerArgumentos(['crear', '--base', 'sipra_dev'])).toThrow(/--almacen/);
    expect(() => leerArgumentos(['borrar', '--base', 'x', '--almacen', 'local'])).toThrow(/Comando/);
    expect(() => leerArgumentos(['crear', '--base', 'x', '--almacen', 'local', '--docente', 'no-uuid'])).toThrow(/UUID/);
    expect(() => leerArgumentos(['restablecer', '--base', 'x', '--almacen', 'local', '--docente', docente([]).id])).toThrow(/--confirmar/);
    const restablecer = ['restablecer', '--base', 'x', '--almacen', 'local', '--docente', docente([]).id, '--confirmar', 'RESTABLECER-G001-V01'];
    expect(() => leerArgumentos(restablecer)).toThrow(/--administrador/);
    expect(() => leerArgumentos([...restablecer, '--administrador', 'no-uuid'])).toThrow(/--administrador/);
    expect(leerArgumentos([...restablecer, '--administrador', '00000000-0000-4000-8000-000000000001']))
      .toMatchObject({ comando: 'restablecer', confirmar: 'RESTABLECER-G001-V01', administrador: '00000000-0000-4000-8000-000000000001' });
  });

  it('el almacenamiento debe ser exactamente el confirmado y nunca de otro ambiente', async () => {
    await expect(verificarAlmacen('local', { STORAGE_DRIVER: 'local' })).resolves.toBeUndefined();
    await expect(verificarAlmacen('sipra-docs-dev', { STORAGE_DRIVER: 'local' })).rejects.toThrow(/local/);
    await expect(verificarAlmacen('local', { STORAGE_DRIVER: 'gcs' })).rejects.toThrow(/GCS_BUCKET/);
    await expect(verificarAlmacen('otro', { STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'sipra-docs-dev' })).rejects.toThrow(/no «otro»/);
    await expect(verificarAlmacen('sipra-docs-prod', { STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'sipra-docs-prod' })).rejects.toThrow(/otro ambiente/);
  });
});
