import { Rol } from '../../../domain/value-objects/rol.vo';

/**
 * Capacitación docente (DT §12.3): el DOCENTE solo alcanza sus propios escenarios sintéticos, aunque comparta escuela
 * con otros docentes. Devuelve el ID que las consultas usan para excluir los escenarios ajenos; `null` para los demás
 * perfiles, cuya matriz no cambia (administración conserva el acceso institucional).
 */
export function docenteCapacitacion(actor: { id: string; rol: Rol }): string | null {
  return actor.rol === Rol.TUTOR ? actor.id : null;
}
