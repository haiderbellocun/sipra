import type { CapacitacionPractica } from '@core/models/modelos';

/**
 * Capacitación docente (DOCUMENTO-TECNICO §12.3). El docente ve solo la etiqueta «Capacitación»: el escenario revelaría
 * la inconsistencia que debe encontrar. Grupo, docente responsable y escenario: solo administración (la API ya los
 * omite para los demás perfiles; aquí no se recalcula nada).
 */
export const ESCENARIOS_CAPACITACION: readonly { codigo: string; titulo: string }[] = [
  { codigo: 'E01', titulo: 'Recién inscrito' }, { codigo: 'E02', titulo: 'Inscrito sin docente' },
  { codigo: 'E03', titulo: 'En práctica normal' }, { codigo: 'E04', titulo: 'En práctica sin documentos' },
  { codigo: 'E05', titulo: 'Sin colocación nueva' }, { codigo: 'E06', titulo: 'EPS pendiente' },
  { codigo: 'E07', titulo: 'EPS válida' }, { codigo: 'E08', titulo: 'EPS inconsistente' },
  { codigo: 'E09', titulo: 'EPS vencida' }, { codigo: 'E10', titulo: 'Documento ilegible' },
  { codigo: 'E11', titulo: 'Documento devuelto y reenviado' }, { codigo: 'E12', titulo: 'Acta correcta' },
  { codigo: 'E13', titulo: 'Acta con inconsistencia de ARL' }, { codigo: 'E14', titulo: 'Acta con corrección administrativa' },
  { codigo: 'E15', titulo: 'Listo para cierre normal' }, { codigo: 'E16', titulo: 'Cierre con evaluación del proceso' },
  { codigo: 'E17', titulo: 'Cierre excepcional' }, { codigo: 'E18', titulo: 'Práctica reprobada' },
  { codigo: 'E19', titulo: 'Práctica cerrada y aprobada' }, { codigo: 'E20', titulo: 'Carta de presentación' },
];

/** Línea de detalle para administración: «G001 · E08 EPS inconsistente · Docente: …». Vacía si no hay detalle. */
export function detalleCapacitacion(c: CapacitacionPractica | null | undefined): string {
  if (!c?.escenario) return '';
  const partes = [c.grupo ?? 'Base', `${c.escenario} ${c.escenarioTitulo ?? ''}`.trim()];
  if (c.docenteNombre) partes.push(`Docente responsable: ${c.docenteNombre}`);
  if (c.vigente === false) partes.push('retirada');
  return partes.join(' · ');
}

/** Docentes responsables vistos en el listado (para el filtro de administración), sin repetir y ordenados. */
export function docentesResponsables(capacitaciones: readonly (CapacitacionPractica | null | undefined)[]): { id: string; nombre: string }[] {
  const mapa = new Map<string, string>();
  for (const c of capacitaciones) if (c?.docenteId) mapa.set(c.docenteId, c.docenteNombre ?? c.docenteId);
  return [...mapa].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
