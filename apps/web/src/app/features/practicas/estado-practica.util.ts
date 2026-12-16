import { AvanceDocumental, EstadoPractica } from '@core/models/modelos';
import { TonoV3 } from '@shared/components/senal-estado.component';

/**
 * Presentación del estado de la práctica (0.69.0). El estado PRINCIPAL es el operativo institucional que proyecta
 * el servidor (`etiquetaEstadoOperativo`: Inscrito, En práctica, Anulado, Reprobado, Cerrado). El estado técnico solo
 * se muestra como dato SECUNDARIO, con otro nombre, cuando aporta información (nunca como si fuera el mismo estado).
 * Aquí no hay reglas de negocio: solo textos y tonos.
 */
export const TONO_ESTADO_OPERATIVO: Readonly<Record<string, TonoV3>> = {
  inscrito: 'info', en_practica: 'ok', cerrado: 'ok', reprobado: 'peligro', anulado: 'neutra',
};

export function tonoEstadoOperativo(estadoOperativo: string | null | undefined): TonoV3 {
  return TONO_ESTADO_OPERATIVO[estadoOperativo ?? ''] ?? 'neutra';
}

export interface DetalleEstado { etiqueta: string; valor: string }

const DETALLE: Partial<Record<EstadoPractica, DetalleEstado>> = {
  documentacion: { etiqueta: 'Proceso documental', valor: 'En documentación' },
  en_validacion: { etiqueta: 'Proceso documental', valor: 'En validación' },
  suspendida: { etiqueta: 'Situación', valor: 'Suspendida' },
  finalizada: { etiqueta: 'Situación', valor: 'Finalizada, pendiente de cierre' },
  cancelada: { etiqueta: 'Situación', valor: 'Cancelada' },
};

/** Dato secundario del estado técnico; `null` cuando el operativo ya lo dice todo (inscrita, activa, certificada…). */
export function detalleEstado(estado: EstadoPractica | string): DetalleEstado | null {
  return DETALLE[estado as EstadoPractica] ?? null;
}

/** Avance documental legible: con 0 exigidos NO es «100 %» ni riesgo, es «Sin documentos exigidos». */
export function textoAvance(avance: Pick<AvanceDocumental, 'exigidos' | 'aprobados'>): string {
  if (!avance.exigidos) return 'Sin documentos exigidos';
  return `${avance.aprobados} de ${avance.exigidos} aprobados`;
}
