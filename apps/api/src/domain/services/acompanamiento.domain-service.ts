import { EstadoDocumento } from '../entities/documento.entity';
import { EstadoPractica, Practica, SenalAcompanamiento } from '../entities/practica.entity';
import { EstadoObligacion, Obligacion } from '../entities/obligacion.entity';

export interface ContextoSenal {
  /** Reenvíos por tipo de documento: `{ certificado_arl: 3 }`. */
  reenviosPorTipo: Record<string, number>;
  estadosDocumentos: EstadoDocumento[];
  obligaciones: Obligacion[];
  /** Fecha de finalización de la práctica (no la del periodo académico). */
  finPractica: Date | null;
}

export interface EvaluacionSenal {
  senal: SenalAcompanamiento;
  disparadores: string[];
}

/** Valores de fábrica. La Dirección los mueve desde M12 y quien llama los pasa. */
export const DIAS_SIN_ACTIVIDAD_ATENCION = 15;
export const DIAS_VENCIMIENTO_RIESGO = 10;

export interface UmbralesAcompanamiento {
  diasSinActividad: number;
  diasVencimientoRiesgo: number;
}

/**
 * M8 — Responde a la pregunta operativa del tutor, que no es *qué documento
 * falta* sino *a quién debo llamar hoy*.
 *
 * Criterios (cada disparador viaja como motivo legible a la UI):
 *
 * | Señal             | Disparador                                                                 |
 * |-------------------|----------------------------------------------------------------------------|
 * | En riesgo         | tercer reenvío del mismo documento                                          |
 * | En riesgo         | obligación pendiente con menos de N días para vencer (parámetro de M12)     |
 * | En riesgo         | obligación vencida                                                          |
 * | En riesgo         | práctica activa sin ningún documento cargado y ya pasó su fecha de fin      |
 * | Requiere atención | X días sin actividad (parámetro de M12)                                     |
 * | Requiere atención | segundo reenvío del mismo documento                                         |
 * | Requiere atención | documentos devueltos/ilegibles/en revisión con inicio en ≤ 15 días          |
 * | Requiere atención | ningún documento cargado con inicio en ≤ 15 días (o ya pasado), sin activar |
 * | Al día            | ningún disparador; también toda práctica terminada (cerrada, reprobada,     |
 * |                   | anulada o cancelada), que ya no requiere acompañamiento                     |
 *
 * «0/0 documentos» por sí solo NO es riesgo: una práctica recién inscrita aún no carga nada. Sí lo es si la
 * práctica ya está activa y terminó sin soportes, y pide atención si el inicio está próximo.
 * Se retiró «empresa sin responder»: SIPRA no registra respuestas de la empresa (se calculaba con el conteo de
 * documentos del estudiante, lo que marcaba en riesgo toda práctica nueva con empresa).
 */
export class AcompanamientoDomainService {
  evaluar(
    practica: Practica,
    contexto: ContextoSenal,
    ahora: Date = new Date(),
    umbrales: UmbralesAcompanamiento = {
      diasSinActividad: DIAS_SIN_ACTIVIDAD_ATENCION,
      diasVencimientoRiesgo: DIAS_VENCIMIENTO_RIESGO,
    },
  ): EvaluacionSenal {
    if (practica.esTerminal) {
      return { senal: SenalAcompanamiento.AL_DIA, disparadores: [] };
    }
    const riesgo: string[] = [];
    const atencion: string[] = [];

    const datos = practica.instantanea();
    const diasSinActividad = Math.floor(
      (ahora.getTime() - datos.ultimaActividad.getTime()) / 86_400_000,
    );

    if (diasSinActividad >= umbrales.diasSinActividad) {
      atencion.push(`${diasSinActividad} días sin actividad`);
    }

    const maxReenvios = Math.max(0, ...Object.values(contexto.reenviosPorTipo));
    if (maxReenvios >= 3) {
      riesgo.push('tercer reenvío del mismo documento');
    } else if (maxReenvios === 2) {
      atencion.push('segundo reenvío del mismo documento');
    }

    const documentacionIncompleta = contexto.estadosDocumentos.some((e) =>
      [EstadoDocumento.DEVUELTO, EstadoDocumento.AUTO_DEVUELTO, EstadoDocumento.ILEGIBLE, EstadoDocumento.EN_REVISION].includes(e),
    );
    if (
      documentacionIncompleta &&
      datos.fechaInicio &&
      diasHasta(datos.fechaInicio, ahora) <= 15
    ) {
      atencion.push('documentación incompleta con inicio próximo');
    }

    const sinDocumentos = contexto.estadosDocumentos.length === 0;
    if (
      sinDocumentos &&
      practica.estado !== EstadoPractica.ACTIVA &&
      datos.fechaInicio &&
      diasHasta(datos.fechaInicio, ahora) <= 15
    ) {
      atencion.push(
        diasHasta(datos.fechaInicio, ahora) < 0
          ? 'ningún documento cargado y la fecha de inicio ya pasó'
          : 'ningún documento cargado con inicio próximo',
      );
    }

    const vencimientoProximo = contexto.obligaciones.some(
      (o) =>
        o.estado === EstadoObligacion.PENDIENTE &&
        o.diasRestantes(ahora) >= 0 &&
        o.diasRestantes(ahora) < umbrales.diasVencimientoRiesgo,
    );
    if (vencimientoProximo) {
      riesgo.push(`menos de ${umbrales.diasVencimientoRiesgo} días para un vencimiento`);
    }

    const obligacionVencida = contexto.obligaciones.some(
      (o) => o.estado === EstadoObligacion.VENCIDA,
    );
    if (obligacionVencida) riesgo.push('obligación vencida');

    if (
      practica.estado === EstadoPractica.ACTIVA &&
      sinDocumentos &&
      contexto.finPractica &&
      ahora.getTime() >= contexto.finPractica.getTime()
    ) {
      riesgo.push('práctica activa sin ningún documento y ya pasó su fecha de fin');
    }

    if (riesgo.length > 0) {
      return { senal: SenalAcompanamiento.EN_RIESGO, disparadores: [...riesgo, ...atencion] };
    }
    if (atencion.length > 0) {
      return { senal: SenalAcompanamiento.REQUIERE_ATENCION, disparadores: atencion };
    }
    return { senal: SenalAcompanamiento.AL_DIA, disparadores: [] };
  }
}

function diasHasta(fecha: Date, ahora: Date): number {
  return Math.floor((fecha.getTime() - ahora.getTime()) / 86_400_000);
}
