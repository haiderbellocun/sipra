/**
 * Capacitación docente (DOCUMENTO-TECNICO §12.3): qué prácticas son escenarios SINTÉTICOS de capacitación, de qué grupo
 * y docente responsable, y qué escenario reproducen. Solo lectura: la escritura es de la herramienta `seed:capacitacion`.
 */
export const CAPACITACION_LECTURA = Symbol('CAPACITACION_LECTURA');

export interface MarcaCapacitacion {
  /** null = uno de los 20 escenarios base (E01–E20), sin grupo. */
  grupo: number | null;
  generacion: number;
  /** Código del escenario (E01–E20) y su título: SOLO para administración (revelan el ejercicio). */
  escenario: string;
  escenarioTitulo: string;
  docenteId: string | null;
  docenteNombre: string | null;
  vigente: boolean;
}

export interface CapacitacionLecturaPort {
  porPracticas(ids: readonly string[]): Promise<Map<string, MarcaCapacitacion>>;
}
