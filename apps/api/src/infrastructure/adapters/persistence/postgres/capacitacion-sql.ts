/**
 * Aislamiento de la capacitación docente en SQL (DT §12.3). Un escenario sintético solo lo alcanza el docente dueño del
 * grupo o el tutor asignado; los de otro docente quedan fuera aunque compartan escuela. Las prácticas reales no se tocan
 * (el predicado solo mira filas de `capacitacion_practicas`). Misma regla que `Practica.visiblePara`.
 *
 * `practica`: alias SQL de la tabla `practicas`; `docente`: referencia al parámetro con el ID del docente, o NULL cuando
 * el actor no es docente (entonces no restringe nada).
 */
export function sqlSinCapacitacionAjena(practica: string, docente: string): string {
  return `(${docente}::uuid IS NULL OR NOT EXISTS (
            SELECT 1 FROM capacitacion_practicas cap_c
              LEFT JOIN capacitacion_grupos cap_g ON cap_g.numero = cap_c.grupo
             WHERE cap_c.practica_id = ${practica}.id
               AND cap_g.docente_id IS DISTINCT FROM ${docente}::uuid
               AND ${practica}.tutor_id IS DISTINCT FROM ${docente}::uuid))`;
}

/**
 * La práctica `p` es un escenario VIGENTE del grupo del docente: el acceso por pertenencia al grupo, que no depende de
 * una escuela asignada. Con `docente` NULL es falso (solo amplía el alcance del docente sobre SU grupo).
 */
export function sqlCapacitacionPropia(practica: string, docente: string): string {
  return `EXISTS (SELECT 1 FROM capacitacion_practicas cap_c
            JOIN capacitacion_grupos cap_g ON cap_g.numero = cap_c.grupo
           WHERE cap_c.practica_id = ${practica}.id AND cap_c.vigente AND cap_g.docente_id = ${docente}::uuid)`;
}

/** Lo mismo como lista de IDs excluidos (para condiciones sobre la columna `id`). */
export function sqlIdsCapacitacionAjena(docente: string): string {
  return `SELECT cap_c.practica_id FROM capacitacion_practicas cap_c
            JOIN practicas cap_p ON cap_p.id = cap_c.practica_id
            LEFT JOIN capacitacion_grupos cap_g ON cap_g.numero = cap_c.grupo
           WHERE cap_g.docente_id IS DISTINCT FROM ${docente}::uuid
             AND cap_p.tutor_id IS DISTINCT FROM ${docente}::uuid`;
}

/** Responsable de cada escenario de capacitación entre `ids` (consulta del repositorio al leer prácticas). */
export const SQL_RESPONSABLES_CAPACITACION = `SELECT c.practica_id, g.docente_id
   FROM capacitacion_practicas c LEFT JOIN capacitacion_grupos g ON g.numero = c.grupo
  WHERE c.practica_id = ANY($1::uuid[])`;
