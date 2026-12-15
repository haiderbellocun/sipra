import { AccionAuditada, RegistroAuditoria } from '../../../domain/entities/auditoria.entity';

/**
 * Historial de la práctica: proyección de SOLO LECTURA de la auditoría inmutable (validación con usuarios, dic. 2026).
 * Muestra quién (usuario y rol), cuándo, qué campo, valor anterior, valor nuevo y motivo de cada cambio relevante.
 * No existe ninguna operación para editar o borrar entradas: la fuente es `auditoria` (sin UPDATE ni DELETE).
 *
 * Datos personales: se muestran como «dato personal modificado», SIN valor, aunque un registro antiguo (anterior al
 * enmascaramiento) los hubiera guardado en claro. Las consultas (EXPEDIENTE_CONSULTADO) y los accesos denegados no
 * son cambios y no aparecen.
 */

export interface CambioHistorial {
  campo: string;
  etiqueta: string;
  anterior: string | null;
  nuevo: string | null;
  /** `true`: dato personal; nunca se muestra su valor. */
  datoPersonal: boolean;
}

export interface EntradaHistorial {
  ocurridoEn: string;
  accion: string;
  etiquetaAccion: string;
  actorId: string | null;
  /** Nombre del usuario (resuelto al consultar); `null` si ya no existe. */
  actorNombre: string | null;
  actorCorreo: string | null;
  actorRol: string | null;
  actorRolEtiqueta: string | null;
  motivo: string | null;
  cambios: CambioHistorial[];
  /** Marcas relevantes: cierre excepcional, retroceso, práctica ya terminada, documentos omitidos. */
  detalles: string[];
}

/** Acciones que constituyen un cambio de la práctica (lo demás no entra al historial). */
export const ACCIONES_HISTORIAL: Readonly<Partial<Record<AccionAuditada, string>>> = {
  [AccionAuditada.REGISTRO_FUR]: 'Registro de la práctica (FUR)',
  [AccionAuditada.TRANSICION_PRACTICA]: 'Transición de estado',
  [AccionAuditada.PRACTICA_MODIFICADA]: 'Datos de la práctica modificados',
  [AccionAuditada.ESTADO_OPERATIVO_CAMBIADO]: 'Cambio de estado',
  [AccionAuditada.VACANTE_PRACTICA_ACTUALIZADA]: 'Vacante actualizada',
  [AccionAuditada.RESPONSABLE_ARL_PRACTICA_ACTUALIZADO]: 'Responsable de la ARL actualizado',
  [AccionAuditada.DATOS_PRACTICA_CORREGIDOS_ACTA]: 'Datos corregidos desde el acta de iniciación',
  [AccionAuditada.TUTOR_ASIGNADO]: 'Docente facilitador asignado',
  [AccionAuditada.PRACTICA_CERRADA]: 'Práctica cerrada',
  [AccionAuditada.OBLIGACION_CUMPLIDA]: 'Obligación cumplida',
};

/** Campos personales: nunca con valor en el historial (ni en la auditoría desde dic. 2026). */
export const CAMPOS_PERSONALES_HISTORIAL: ReadonlySet<string> = new Set([
  'jefeInmediatoNombre', 'jefeInmediatoCorreo', 'jefeInmediatoTelefono', 'salario',
]);

export const ETIQUETA_CAMPO_HISTORIAL: Readonly<Record<string, string>> = {
  area: 'Área', cargo: 'Cargo', tipoRemuneracion: 'Remuneración', remuneracion: 'Remuneración', salario: 'Salario', horario: 'Horario',
  jefeInmediatoNombre: 'Jefe inmediato', jefeInmediatoCargo: 'Cargo del jefe', jefeInmediatoCorreo: 'Correo del jefe',
  jefeInmediatoTelefono: 'Teléfono del jefe', ciudad: 'Ciudad', funcionesRelevantes: 'Funciones', responsableArl: 'Responsable de la ARL',
  modalidad: 'Modalidad', fechaInicio: 'Fecha de inicio', fechaFin: 'Fecha de finalización', periodoAcademico: 'Periodo',
  empresaRazonSocial: 'Empresa', empresaNit: 'NIT de la empresa', tutorId: 'Docente facilitador', horasRegistradas: 'Horas', nota: 'Nota',
  estado: 'Estado', estadoTecnico: 'Estado técnico', obligacion: 'Obligación',
};

const ETIQUETA_ESTADO: Readonly<Record<string, string>> = {
  inscrito: 'Inscrito', en_practica: 'En práctica', anulado: 'Anulado', reprobado: 'Reprobado', cerrado: 'Cerrado',
  inscrita: 'Inscrita', activa: 'Activa', finalizada: 'Finalizada', suspendida: 'Suspendida', certificada: 'Certificada',
  reprobada: 'Reprobada', anulada: 'Anulada', cancelada: 'Cancelada', en_validacion: 'En validación',
};

/** Traductores de valores (nombres de docentes, modalidades); los aporta quien llama. */
export interface Legibles {
  /** Nombre de un usuario (docente o actor) por id. */
  usuario(id: string): string | null;
  modalidad(m: string): string;
  rol(r: string): string;
}

const ETIQUETA_OBLIGACION: Readonly<Record<string, string>> = {
  afiliacion_arl: 'Afiliación ARL', reporte_plaza_practica: 'Reporte de plaza', certificacion_practica: 'Certificación de la práctica',
};

type Metadatos = Record<string, unknown>;

function texto(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}

function valor(campo: string, v: unknown, l: Legibles): string | null {
  const t = texto(v);
  if (t === null) return null;
  if (campo === 'tutorId') return l.usuario(t) ?? 'Docente (sin nombre registrado)';
  if (campo === 'obligacion') return ETIQUETA_OBLIGACION[t] ?? t;
  if (campo === 'modalidad') return l.modalidad(t);
  if (campo === 'estado' || campo === 'estadoTecnico') return ETIQUETA_ESTADO[t] ?? t;
  if (campo === 'responsableArl') return t === 'cun' ? 'CUN' : t === 'empresa' ? 'Empresa' : t;
  if (campo === 'tipoRemuneracion' || campo === 'remuneracion') return t === 'remunerada' ? 'Remunerada' : t === 'no_remunerada' ? 'No remunerada' : t;
  return t;
}

function cambio(campo: string, de: unknown, a: unknown, l: Legibles, forzarPersonal = false): CambioHistorial {
  const etiqueta = ETIQUETA_CAMPO_HISTORIAL[campo] ?? campo;
  if (forzarPersonal || CAMPOS_PERSONALES_HISTORIAL.has(campo)) {
    return { campo, etiqueta, anterior: null, nuevo: null, datoPersonal: true };
  }
  return { campo, etiqueta, anterior: valor(campo, de, l), nuevo: valor(campo, a, l), datoPersonal: false };
}

/** `{ campo: { de, a } | { datoPersonal: true } }` → filas de cambio. */
function desdeMapa(mapa: unknown, l: Legibles): CambioHistorial[] {
  if (!mapa || typeof mapa !== 'object') return [];
  return Object.entries(mapa as Metadatos).map(([campo, v]) => {
    const par = (v ?? {}) as Metadatos;
    return cambio(campo, par['de'], par['a'], l, par['datoPersonal'] === true);
  });
}

function detallesDe(m: Metadatos): string[] {
  const d: string[] = [];
  if (m['cierreExcepcional'] === true) {
    const omitidos = Array.isArray(m['faltantesOmitidos']) ? (m['faltantesOmitidos'] as unknown[]).map(String) : [];
    d.push(`Cierre excepcional por administración${omitidos.length ? ` (requisitos omitidos: ${omitidos.join('; ')})` : ''}`);
  }
  if (m['retroceso'] === true) d.push('Retroceso a «Inscrito» por administración');
  if (m['practicaTerminada'] === true) d.push('Corrección sobre una práctica ya terminada');
  const ob = m['obligaciones'] as Metadatos | undefined;
  if (ob && Array.isArray(ob['reprogramadas']) && (ob['reprogramadas'] as unknown[]).length > 0) {
    d.push(`Obligaciones reprogramadas: ${(ob['reprogramadas'] as unknown[]).length}`);
  }
  if (m['metodo'] === 'automatico') d.push('Asignación automática (distribución de docentes)');
  return d;
}

function cambiosDe(r: RegistroAuditoria, l: Legibles): CambioHistorial[] {
  const m = (r.metadatos ?? {}) as Metadatos;
  switch (r.accion) {
    case AccionAuditada.PRACTICA_MODIFICADA:
      return desdeMapa(m['cambios'], l);
    case AccionAuditada.DATOS_PRACTICA_CORREGIDOS_ACTA:
      return desdeMapa(m, l);
    case AccionAuditada.RESPONSABLE_ARL_PRACTICA_ACTUALIZADO:
      return [cambio('responsableArl', m['de'], m['a'], l)];
    case AccionAuditada.ESTADO_OPERATIVO_CAMBIADO: {
      const filas = [cambio('estado', m['de'], m['a'], l)];
      const t = m['tecnico'] as Metadatos | undefined;
      if (t) filas.push(cambio('estadoTecnico', t['de'], t['a'], l));
      return filas;
    }
    case AccionAuditada.TRANSICION_PRACTICA:
      return [cambio('estadoTecnico', null, m['destino'], l)];
    case AccionAuditada.TUTOR_ASIGNADO:
      return [cambio('tutorId', m['anteriorTutorId'], m['tutorId'], l)];
    case AccionAuditada.PRACTICA_CERRADA:
      return [cambio('estadoTecnico', null, m['destino'], l), cambio('nota', null, m['nota'], l)];
    case AccionAuditada.REGISTRO_FUR:
      return [cambio('periodoAcademico', null, m['periodo'], l), cambio('modalidad', null, m['modalidad'], l), cambio('responsableArl', null, m['responsableArl'], l)]
        .filter((c) => c.nuevo !== null);
    case AccionAuditada.VACANTE_PRACTICA_ACTUALIZADA:
      // Ruta anterior a G5: registró solo QUÉ campos cambiaron, sin valores.
      return (Array.isArray(m['campos']) ? (m['campos'] as unknown[]).map(String) : [])
        .map((c) => ({ campo: c, etiqueta: ETIQUETA_CAMPO_HISTORIAL[c] ?? c, anterior: null, nuevo: null, datoPersonal: CAMPOS_PERSONALES_HISTORIAL.has(c) }));
    case AccionAuditada.OBLIGACION_CUMPLIDA:
      return m['tipo'] ? [cambio('obligacion', null, m['tipo'], l)] : [];
    default:
      return [];
  }
}

/** Ids de usuarios citados (actores y docentes), para resolver nombres antes de proyectar. */
export function usuariosCitados(registros: readonly RegistroAuditoria[]): string[] {
  const ids = new Set<string>();
  for (const r of registros) {
    if (ACCIONES_HISTORIAL[r.accion] === undefined) continue;
    if (r.actorId) ids.add(r.actorId);
    const m = (r.metadatos ?? {}) as Metadatos;
    for (const v of [m['tutorId'], m['anteriorTutorId']]) if (typeof v === 'string' && v) ids.add(v);
    const c = (m['cambios'] ?? {}) as Metadatos;
    const t = c['tutorId'] as Metadatos | undefined;
    if (t) for (const v of [t['de'], t['a']]) if (typeof v === 'string' && v) ids.add(v);
  }
  return [...ids];
}

/** Proyección: solo acciones de cambio, de la más reciente a la más antigua. */
export function proyectarHistorial(registros: readonly RegistroAuditoria[], l: Legibles): EntradaHistorial[] {
  return registros
    .filter((r) => ACCIONES_HISTORIAL[r.accion] !== undefined)
    .sort((a, b) => b.ocurridoEn.getTime() - a.ocurridoEn.getTime())
    .map((r) => {
      const m = (r.metadatos ?? {}) as Metadatos;
      let etiquetaAccion = ACCIONES_HISTORIAL[r.accion] as string;
      if (r.accion === AccionAuditada.ESTADO_OPERATIVO_CAMBIADO && m['cierreExcepcional'] === true) etiquetaAccion = 'Cierre excepcional';
      else if (r.accion === AccionAuditada.ESTADO_OPERATIVO_CAMBIADO && m['retroceso'] === true) etiquetaAccion = 'Retroceso a «Inscrito»';
      return {
        ocurridoEn: r.ocurridoEn.toISOString(), accion: r.accion, etiquetaAccion,
        actorId: r.actorId, actorNombre: r.actorId ? l.usuario(r.actorId) : null, actorCorreo: r.actorCorreo,
        actorRol: r.actorRol, actorRolEtiqueta: r.actorRol ? l.rol(r.actorRol) : null,
        motivo: r.justificacion, cambios: cambiosDe(r, l), detalles: detallesDe(m),
      };
    });
}
