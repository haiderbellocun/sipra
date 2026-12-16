import { PeriodoAcademico } from '../src/domain/entities/periodo.entity';
import { EstadoPractica } from '../src/domain/entities/practica.entity';
import { EstadoDocumento, TipoDocumento } from '../src/domain/entities/documento.entity';
import { CoincidenciaEps, DecisionEps } from '../src/domain/entities/validacion-eps.entity';
import { EstadoValidacionActa } from '../src/domain/entities/validacion-acta.entity';
import { TipoEntradaBitacora } from '../src/domain/entities/bitacora.entity';
import { documentosExigidos } from '../src/domain/entities/modalidad.entity';
import { Pdf417DomainService } from '../src/domain/services/pdf417.domain-service';
import { Rol } from '../src/domain/value-objects/rol.vo';
import { SinuSimuladoAdapter } from '../src/infrastructure/adapters/externos/externos.adapter';
import {
  ESCENARIOS, estudianteDeEscenario, idEscenario, MATRICULAS_ESCENARIOS, PREFIJO_ESCENARIOS, RANGO_DOCUMENTOS_ESCENARIOS,
  TOTAL_ESCENARIOS,
} from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.datos';
import {
  construirEscenario, ContextoEscenario, PlanEscenario,
} from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.construccion';
import {
  distribuirTutores, validarEntornoEscenarios, verificarPlanes,
} from '../src/infrastructure/persistence/postgres/seeds/escenarios-practicas.verificacion';

/** Los periodos de las semillas de desarrollo (mismas fechas que `ejecutar-semillas.ts`). */
const PERIODOS: Record<string, [string, string]> = {
  '2026B': ['2026-04-20', '2026-08-28'], '2026C': ['2026-07-20', '2026-12-04'], '2026D': ['2026-10-19', '2027-02-26'],
  '26V05': ['2026-09-28', '2027-01-15'], '26V06': ['2026-11-16', '2027-03-05'],
  '26P05': ['2026-09-21', '2027-01-08'], '26P06': ['2026-11-09', '2027-02-26'],
};
const AHORA = new Date('2026-12-15T15:00:00.000Z');
const dia = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const periodo = (codigo: string): PeriodoAcademico => {
  const [inicio, fin] = PERIODOS[codigo];
  return PeriodoAcademico.desde({
    codigo, nombre: codigo, calendario: 'presencial', fechaInicio: dia(inicio), fechaFin: dia(fin), ventanas: {},
    jornadasInduccion: [], fechaCargueDocumentos: null, sincronizacionDocentes: false, modalidadesHabilitadas: [], activo: true, creadoEn: AHORA, actualizadoEn: AHORA,
  });
};
const TUTOR = '00000000-0000-4000-8000-000000000002';
const DECISOR = '00000000-0000-4000-8000-000000000001';
const contexto = (codigo: string, conTutor = true): ContextoEscenario => ({
  ahora: AHORA, periodo: periodo(codigo), tutorId: conTutor ? TUTOR : null, decisorId: DECISOR,
  empresa: { id: '00000000-0000-4000-8000-000000000031', razonSocial: 'Soluciones Logísticas Andinas S.A.S.', nit: '901458772' },
});
const planes: PlanEscenario[] = ESCENARIOS.map((e) => construirEscenario(e, contexto(e.periodo, e.conTutor)));
const plan = (codigo: string): PlanEscenario => planes.find((p) => p.definicion.codigo === codigo) as PlanEscenario;

describe('Escenarios funcionales de prácticas · datos sintéticos', () => {
  it('son exactamente 20, E01–E20, sin repetir', () => {
    expect(ESCENARIOS).toHaveLength(TOTAL_ESCENARIOS);
    expect(ESCENARIOS.map((e) => e.codigo)).toEqual(Array.from({ length: 20 }, (_, i) => `E${String(i + 1).padStart(2, '0')}`));
  });

  it('correos sintéticos únicos bajo @estudiante.cun.edu.co', () => {
    const correos = ESCENARIOS.map((e) => estudianteDeEscenario(e.numero).correo);
    expect(new Set(correos).size).toBe(20);
    expect(correos[0]).toBe('prueba.estudiante01@estudiante.cun.edu.co');
    expect(correos[19]).toBe('prueba.estudiante20@estudiante.cun.edu.co');
    for (const c of correos) expect(c).toMatch(/^prueba\.estudiante\d{2}@estudiante\.cun\.edu\.co$/);
  });

  it('documentos únicos, del rango reservado y con dígito de verificación NUIP válido (misma regla del sistema)', () => {
    const docs = ESCENARIOS.map((e) => estudianteDeEscenario(e.numero).documento);
    expect(new Set(docs).size).toBe(20);
    const validador = new Pdf417DomainService();
    for (const d of docs) {
      expect(d).toMatch(RANGO_DOCUMENTOS_ESCENARIOS);
      expect(validador.verificarNumero(d)).toBe(true);
    }
  });

  it('IDs reservados y reconocibles: no chocan con las semillas base ni entre sí', () => {
    const ids = planes.flatMap((p) => [
      p.estudiante.id, p.practica.id, ...p.documentos.map((d) => d.id), ...p.validacionesEps.map((v) => v.id),
      ...p.validacionesActa.map((v) => v.id), ...p.obligaciones.map((o) => o.id), ...p.bitacora.map((b) => b.id),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id.startsWith(PREFIJO_ESCENARIOS)).toBe(true);
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(idEscenario('estudiante', 1)).not.toBe('00000000-0000-4000-8000-000000000011');
  });

  it('matrículas sintéticas para el SINU simulado: se encuentran por documento y NO alteran el listado por periodo', async () => {
    const sinu = new SinuSimuladoAdapter();
    const e20 = estudianteDeEscenario(20);
    const m = await sinu.buscarPorDocumento(e20.documento);
    expect(m?.programaId).toBe('COM-TEC');
    expect(m?.periodoAcademico).toBe('26V06');
    expect(MATRICULAS_ESCENARIOS).toHaveLength(20);
    expect((await sinu.listarMatriculasPractica('26V06')).some((x) => x.documentoEstudiante === e20.documento)).toBe(false);
    expect(await sinu.buscarPorDocumento('1032456786')).not.toBeNull();
  });
});

describe('Escenarios funcionales de prácticas · construcción con el dominio', () => {
  it('los 20 se construyen sin violar reglas del dominio y son estudiantes activos', () => {
    expect(planes).toHaveLength(20);
    for (const p of planes) {
      expect(p.estudiante.rol).toBe(Rol.ESTUDIANTE);
      expect(p.estudiante.activo).toBe(true);
      expect(p.practica.estudianteId).toBe(p.estudiante.id);
    }
  });

  it('estados operativos: Inscrito, En práctica, Reprobado y Cerrado', () => {
    const por = (op: string) => planes.filter((p) => p.estadoOperativo === op).map((p) => p.definicion.codigo);
    expect(por('inscrito')).toEqual(['E01', 'E02', 'E06', 'E07', 'E08', 'E09', 'E12', 'E13', 'E14', 'E20']);
    expect(por('en_practica')).toEqual(['E03', 'E04', 'E05', 'E10', 'E11', 'E15', 'E16', 'E17']);
    expect(por('reprobado')).toEqual(['E18']);
    expect(por('cerrado')).toEqual(['E19']);
  });

  it('compuerta ARL: toda práctica en curso o cerrada (salvo sin colocación nueva) tiene afiliación ANTERIOR al inicio', () => {
    for (const p of planes.filter((x) => [EstadoPractica.ACTIVA, EstadoPractica.REPROBADA, EstadoPractica.CERTIFICADA].includes(x.practica.estado))) {
      if (p.definicion.codigo === 'E05') { expect(p.practica.arlVerificada).toBe(false); continue; }
      expect(p.practica.arlVerificada).toBe(true);
      expect((p.practica.arlFechaAfiliacion as Date).getTime()).toBeLessThan((p.practica.fechaInicio as Date).getTime());
    }
  });

  it('E02 sin docente; los demás con docente', () => {
    expect(plan('E02').practica.tutorId).toBeNull();
    expect(planes.filter((p) => p.definicion.codigo !== 'E02').every((p) => p.practica.tutorId === TUTOR)).toBe(true);
  });

  it('E04 y E05 sin documentos; E05 declara por qué sustituye «0 exigidos» (la matriz oficial siempre exige)', () => {
    expect(plan('E04').documentos).toHaveLength(0);
    expect(plan('E05').documentos).toHaveLength(0);
    expect(plan('E05').definicion.sustitucion).toMatch(/matriz oficial/);
    expect(documentosExigidos(plan('E05').practica.modalidad).length).toBeGreaterThan(0);
  });

  it('EPS: pendiente, válido, inconsistente y vencido quedan en revisión con su lectura', () => {
    const veps = (c: string) => plan(c).validacionesEps[0];
    expect(veps('E06').coincidencia).toBe(CoincidenciaEps.INSUFICIENTE);
    expect(veps('E07').coincidencia).toBe(CoincidenciaEps.COINCIDE);
    expect(veps('E07').vigenciaCertificado).toBe('vigente');
    expect(veps('E08').coincidencia).toBe(CoincidenciaEps.DISCREPANCIA);
    expect(veps('E08').hayBanderaCritica).toBe(true);
    expect(veps('E09').vigenciaCertificado).toBe('vencido');
    for (const c of ['E06', 'E07', 'E08', 'E09']) {
      expect(veps(c).decision).toBe(DecisionEps.PENDIENTE);
      expect(plan(c).documentos[0].estado).toBe(EstadoDocumento.EN_REVISION);
    }
  });

  it('documento ilegible (E10) y devuelto + reenviado (E11)', () => {
    const ilegible = plan('E10').documentos.find((d) => d.tipo === TipoDocumento.PLAN_MEJORAMIENTO);
    expect(ilegible?.estado).toBe(EstadoDocumento.ILEGIBLE);
    const versiones = plan('E11').documentos.filter((d) => d.tipo === TipoDocumento.PLAN_MEJORAMIENTO).sort((a, b) => a.version - b.version);
    expect(versiones.map((d) => [d.version, d.estado])).toEqual([[1, EstadoDocumento.DEVUELTO], [2, EstadoDocumento.EN_REVISION]]);
    expect(versiones[0].motivoDevolucion).toBeTruthy();
  });

  it('actas: correcta sin discrepancia crítica; ARL = CUN y remuneración distinta con discrepancia crítica', () => {
    const acta = (c: string) => plan(c).validacionesActa.find((v) => v.estado === EstadoValidacionActa.REVISION);
    expect(acta('E12')?.hayDiscrepanciaCritica).toBe(false);
    expect(acta('E13')?.responsableArlDetectado).toBe('cun');
    expect(acta('E13')?.hayDiscrepanciaCritica).toBe(true);
    expect(acta('E14')?.remuneracionDetectada).toBe('no_remunerada');
    expect(acta('E14')?.hayDiscrepanciaCritica).toBe(true);
    // Solo datos estructurados: ninguna clave de texto libre del documento.
    for (const c of ['E12', 'E13', 'E14']) expect(JSON.stringify(acta(c)?.datosExtraidos)).not.toMatch(/"(texto|texto_ocr|texto_nativo|ocr|imagen)":/);
  });

  it('cierre: E15 y E16 pueden cerrarse (Evalúa es opcional); E17 no (faltan documentos) y tiene nota aprobatoria', () => {
    expect(plan('E15').cierre.puedeCerrar).toBe(true);
    expect(plan('E15').bitacora.some((b) => b.tipo === TipoEntradaBitacora.EVALUA_TU_PROCESO)).toBe(false);
    expect(plan('E16').cierre.puedeCerrar).toBe(true);
    expect(plan('E16').bitacora.some((b) => b.tipo === TipoEntradaBitacora.EVALUA_TU_PROCESO)).toBe(true);
    expect(plan('E17').cierre.puedeCerrar).toBe(false);
    expect(plan('E17').practica.nota).toBe(3.8);
  });

  it('E18 reprueba y E19 cierra aprobado, con fecha de cierre y nota', () => {
    expect(plan('E18').practica.estado).toBe(EstadoPractica.REPROBADA);
    expect(plan('E18').practica.nota).toBe(2.4);
    expect(plan('E19').practica.estado).toBe(EstadoPractica.CERTIFICADA);
    for (const c of ['E18', 'E19']) expect(plan(c).practica.cerradaEn).not.toBeNull();
  });

  it('E20: inscrito en 26V06, con responsable de la ARL y empresa (la carta no queda bloqueada por esos datos)', () => {
    const p = plan('E20').practica;
    expect(p.periodoAcademico).toBe('26V06');
    expect(p.responsableArlPractica).toBe('empresa');
    expect(p.empresaRazonSocial).toBeTruthy();
  });

  it('una práctica fuera del periodo o con duración inválida NO se construye', () => {
    const e03 = ESCENARIOS.find((e) => e.codigo === 'E03');
    expect(() => construirEscenario({ ...e03!, fin: '2027-04-30' }, contexto('2026D'))).toThrow();
    expect(() => construirEscenario({ ...e03!, inicio: '2026-10-19', fin: '2027-02-19', arlAfiliacion: '2026-10-16' }, contexto('2026D'))).toThrow(/admite hasta/);
    expect(() => construirEscenario({ ...e03!, arlAfiliacion: '2026-11-23' }, contexto('2026D'))).toThrow(/ARL|afiliación/);
  });
});

describe('Escenarios funcionales de prácticas · guardas y verificación', () => {
  it('solo corre en dev: rechaza qa, pre, prod, valores desconocidos y la variable ausente', () => {
    expect(() => validarEntornoEscenarios({ SIPRA_AMBIENTE: 'dev' })).not.toThrow();
    for (const amb of ['qa', 'pre', 'prod', 'produccion', 'DEV ', '', undefined]) {
      expect(() => validarEntornoEscenarios({ SIPRA_AMBIENTE: amb })).toThrow(/dev/);
    }
  });

  it('reparte los docentes de forma equilibrada, prefiriendo los de la escuela', () => {
    const tutores = [
      { id: 'a', escuelas: ['ESC-NEG', 'ESC-COM'] }, { id: 'b', escuelas: ['ESC-ING'] }, { id: 'c', escuelas: ['ESC-NEG'] },
      { id: 'd', escuelas: [] },
    ];
    const asignacion = distribuirTutores(ESCENARIOS, tutores);
    expect(asignacion.get('E02')).toBeNull();
    const carga = new Map<string, number>();
    for (const [, t] of asignacion) if (t) carga.set(t.id, (carga.get(t.id) ?? 0) + 1);
    const valores = [...carga.values()];
    expect(Math.max(...valores) - Math.min(...valores)).toBeLessThanOrEqual(2);
    for (const e of ESCENARIOS.filter((x) => x.conTutor)) {
      const t = asignacion.get(e.codigo);
      expect(t).toBeTruthy();
    }
    // Con un solo docente, todos los escenarios con docente van a él.
    const uno = distribuirTutores(ESCENARIOS, [{ id: 'x', escuelas: ['ESC-NEG'] }]);
    expect([...uno.values()].filter(Boolean)).toHaveLength(19);
  });

  it('la verificación de los planes no encuentra problemas en el conjunto construido', () => {
    expect(verificarPlanes(planes)).toEqual([]);
  });

  it('la verificación detecta un correo duplicado y un documento fuera del rango', () => {
    const malos = planes.map((p, i) => (i === 1
      ? { ...p, estudiante: { ...p.estudiante, correo: planes[0].estudiante.correo, documento: '1032456786' } }
      : p));
    const problemas = verificarPlanes(malos);
    expect(problemas.join('\n')).toMatch(/correo/i);
    expect(problemas.join('\n')).toMatch(/documento/i);
  });
});
