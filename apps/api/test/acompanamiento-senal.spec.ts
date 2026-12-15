import { EstadoDocumento } from '../src/domain/entities/documento.entity';
import { ModalidadPractica } from '../src/domain/entities/modalidad.entity';
import { EstadoObligacion, Obligacion, TipoObligacion } from '../src/domain/entities/obligacion.entity';
import {
  CicloAcademico, DatosPractica, EstadoPractica, Practica, SenalAcompanamiento,
} from '../src/domain/entities/practica.entity';
import { AcompanamientoDomainService, ContextoSenal } from '../src/domain/services/acompanamiento.domain-service';

const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const HOY = dia('2026-11-20');

function practica(sobrescribir: Partial<DatosPractica> = {}): Practica {
  return Practica.desde({
    id: 'p1', numeroFur: 7, estudianteId: 'est-1', programaId: 'ADM-PRO', escuelaId: 'ESC-NEG',
    regional: 'Bogotá', asignatura: 'Práctica Profesional I', ciclo: CicloAcademico.PROFESIONAL,
    periodoAcademico: '2026C', modalidad: ModalidadPractica.PASANTIA, estado: EstadoPractica.INSCRITA,
    tutorId: 'doc-1', empresaId: 'emp-1', empresaRazonSocial: 'Andina S.A.S.', empresaNit: '901458772',
    area: null, cargo: 'Practicante', tipoRemuneracion: null, salario: null, horario: null,
    jefeInmediatoNombre: null, jefeInmediatoCargo: null, jefeInmediatoCorreo: null,
    jefeInmediatoTelefono: null, ciudad: 'Bogotá', funcionesRelevantes: null,
    fechaInicio: dia('2027-02-01'), fechaFin: dia('2027-05-30'), horasRegistradas: null,
    arlVerificada: false, responsableArlPractica: null, arlFechaAfiliacion: null, terminosAceptadosEn: HOY,
    registradaPor: 'estudiante', nota: null, cerradaEn: null,
    ultimaActividad: HOY, creadaEn: HOY, actualizadaEn: HOY, ...sobrescribir,
  });
}

const contexto = (sobrescribir: Partial<ContextoSenal> = {}): ContextoSenal => ({
  reenviosPorTipo: {}, estadosDocumentos: [], obligaciones: [], finPractica: dia('2027-05-30'), ...sobrescribir,
});

const obligacion = (estado: EstadoObligacion, fechaLimite: Date): Obligacion => Obligacion.desde({
  id: 'o1', practicaId: 'p1', tipo: TipoObligacion.AFILIACION_ARL, estado, fechaLimite, cumplidaEn: null,
  evidenciaDocumentoId: null, observacion: null, creadaEn: HOY, actualizadaEn: HOY,
});

describe('Señal de acompañamiento (M8): criterios', () => {
  const servicio = new AcompanamientoDomainService();

  it('0/0 documentos en una práctica recién inscrita, con empresa e inicio lejano: AL DÍA (ya no «empresa sin responder»)', () => {
    const r = servicio.evaluar(practica(), contexto(), HOY);
    expect(r).toEqual({ senal: SenalAcompanamiento.AL_DIA, disparadores: [] });
  });

  it('ningún disparador menciona a la empresa', () => {
    const r = servicio.evaluar(practica({ fechaInicio: dia('2026-11-25') }), contexto(), HOY);
    expect(r.disparadores.join(' ')).not.toMatch(/empresa/i);
  });

  it('0 documentos con inicio en ≤ 15 días: REQUIERE ATENCIÓN con su motivo', () => {
    const r = servicio.evaluar(practica({ fechaInicio: dia('2026-11-30') }), contexto(), HOY);
    expect(r).toEqual({ senal: SenalAcompanamiento.REQUIERE_ATENCION, disparadores: ['ningún documento cargado con inicio próximo'] });
  });

  it('0 documentos y la fecha de inicio ya pasó (sin activar): REQUIERE ATENCIÓN', () => {
    const r = servicio.evaluar(practica({ fechaInicio: dia('2026-11-01') }), contexto(), HOY);
    expect(r.senal).toBe(SenalAcompanamiento.REQUIERE_ATENCION);
    expect(r.disparadores).toEqual(['ningún documento cargado y la fecha de inicio ya pasó']);
  });

  it('práctica ACTIVA sin documentos y con su fecha de fin vencida: EN RIESGO', () => {
    const r = servicio.evaluar(
      practica({ estado: EstadoPractica.ACTIVA, fechaInicio: dia('2026-08-01'), fechaFin: dia('2026-11-15') }),
      contexto({ finPractica: dia('2026-11-15') }), HOY,
    );
    expect(r.senal).toBe(SenalAcompanamiento.EN_RIESGO);
    expect(r.disparadores).toContain('práctica activa sin ningún documento y ya pasó su fecha de fin');
  });

  it('obligación vencida o a punto de vencer: EN RIESGO', () => {
    const vencida = servicio.evaluar(practica(), contexto({ obligaciones: [obligacion(EstadoObligacion.VENCIDA, dia('2026-11-01'))] }), HOY);
    expect(vencida.disparadores).toEqual(['obligación vencida']);
    expect(vencida.senal).toBe(SenalAcompanamiento.EN_RIESGO);
    const proxima = servicio.evaluar(practica(), contexto({ obligaciones: [obligacion(EstadoObligacion.PENDIENTE, dia('2026-11-25'))] }), HOY);
    expect(proxima.senal).toBe(SenalAcompanamiento.EN_RIESGO);
    expect(proxima.disparadores[0]).toMatch(/días para un vencimiento/);
  });

  it('documentos devueltos con inicio próximo: REQUIERE ATENCIÓN (no el motivo de «ningún documento»)', () => {
    const r = servicio.evaluar(practica({ fechaInicio: dia('2026-11-30') }), contexto({ estadosDocumentos: [EstadoDocumento.DEVUELTO] }), HOY);
    expect(r.disparadores).toEqual(['documentación incompleta con inicio próximo']);
  });

  it('tercer reenvío: EN RIESGO; segundo: REQUIERE ATENCIÓN', () => {
    expect(servicio.evaluar(practica(), contexto({ reenviosPorTipo: { rut: 3 }, estadosDocumentos: [EstadoDocumento.EN_REVISION] }), HOY).senal)
      .toBe(SenalAcompanamiento.EN_RIESGO);
    expect(servicio.evaluar(practica(), contexto({ reenviosPorTipo: { rut: 2 }, estadosDocumentos: [EstadoDocumento.EN_REVISION] }), HOY).senal)
      .toBe(SenalAcompanamiento.REQUIERE_ATENCION);
  });

  it('una práctica terminada (cerrada, reprobada, anulada, cancelada) no pide acompañamiento: AL DÍA sin motivos', () => {
    for (const estado of [EstadoPractica.CERTIFICADA, EstadoPractica.REPROBADA, EstadoPractica.ANULADA, EstadoPractica.CANCELADA]) {
      const r = servicio.evaluar(
        practica({ estado, fechaFin: dia('2026-10-01') }),
        contexto({ obligaciones: [obligacion(EstadoObligacion.VENCIDA, dia('2026-09-01'))], finPractica: dia('2026-10-01') }), HOY,
      );
      expect(r).toEqual({ senal: SenalAcompanamiento.AL_DIA, disparadores: [] });
    }
  });
});
