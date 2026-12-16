import { EstadoPractica, Practica } from '../../../../domain/entities/practica.entity';
import { Documento, EstadoDocumento } from '../../../../domain/entities/documento.entity';
import { DecisionEps, ValidacionEps } from '../../../../domain/entities/validacion-eps.entity';
import { ESTADOS_DECIDIDOS_ACTA, ValidacionActa } from '../../../../domain/entities/validacion-acta.entity';

/**
 * Retiro de una generación de capacitación al RESTABLECER (sin borrar nada: auditoría, evidencias y cartas son
 * inmutables). Todo por las reglas del dominio, como lo haría una persona:
 *  - la práctica llega a un estado final con transiciones permitidas (anulada; en práctica → suspendida → cancelada);
 *  - lo que espera revisión se DEVUELVE con un motivo explícito, para que salga de las mesas;
 *  - el estudiante sintético queda inactivo (lo hace la herramienta) y el registro, no vigente.
 * Funciones puras sobre entidades: la herramienta carga, aplica y guarda.
 */

export const MOTIVO_RETIRO = 'Escenario de capacitación restablecido: esta versión se retiró y se reemplazó por una nueva.';
/** El acta guarda un CÓDIGO de motivo del catálogo de la Mesa de Actas (`ck_vacta_motivo`), no un texto libre. */
export const MOTIVO_RETIRO_ACTA = 'otro';
const POR_REVISAR: readonly EstadoDocumento[] = [EstadoDocumento.RECIBIDO, EstadoDocumento.ANALIZANDO, EstadoDocumento.EN_REVISION];

/** Transiciones del dominio que llevan la práctica a un estado final; vacío si ya es final. */
export function rutaRetiro(estado: EstadoPractica): EstadoPractica[] {
  switch (estado) {
    case EstadoPractica.INSCRITA:
    case EstadoPractica.DOCUMENTACION:
    case EstadoPractica.EN_VALIDACION:
      return [EstadoPractica.ANULADA];
    case EstadoPractica.ACTIVA:
      return [EstadoPractica.SUSPENDIDA, EstadoPractica.CANCELADA];
    case EstadoPractica.SUSPENDIDA:
      return [EstadoPractica.CANCELADA];
    default:
      return [];
  }
}

export function retirarPractica(p: Practica, ahora: Date): boolean {
  const ruta = rutaRetiro(p.instantanea().estado);
  for (const paso of ruta) p.transicionarA(paso, ahora);
  return ruta.length > 0;
}

/** Devuelve un documento que espera revisión. `false` si no aplica o el dominio no lo admite en su estado. */
export function retirarDocumento(d: Documento, decisorId: string, ahora: Date): boolean {
  if (!POR_REVISAR.includes(d.instantanea().estado)) return false;
  try {
    d.devolver(MOTIVO_RETIRO, decisorId, ahora);
    return true;
  } catch {
    return false;
  }
}

export function retirarValidacionEps(v: ValidacionEps, decisorId: string, ahora: Date): boolean {
  const decision = v.instantanea().decision;
  if (decision !== DecisionEps.PENDIENTE && decision !== DecisionEps.CANDIDATO_AUTOAPROBACION) return false;
  try {
    v.registrarDecisionHumana(DecisionEps.DEVUELTO, decisorId, ahora);
    return true;
  } catch {
    return false;
  }
}

export function retirarValidacionActa(v: ValidacionActa, decisorId: string, ahora: Date): boolean {
  if (ESTADOS_DECIDIDOS_ACTA.includes(v.instantanea().estado)) return false;
  v.registrarDecision('devolver', decisorId, ahora, MOTIVO_RETIRO_ACTA);
  return true;
}
