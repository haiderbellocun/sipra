import { PermisosGobierno, Practica } from '@core/models/modelos';

/**
 * G5 · Editor de la práctica (presentación). El servidor autoriza POR CAMPO, valida la integridad y audita; aquí se
 * arma el formulario, se calcula el resumen «antes → después» y se envían SOLO los campos que cambiaron.
 * Grupos (los proyecta el servidor en `gobierno.permisos`):
 *  · `fechas`: docente asignado, coordinación, analista y administración;
 *  · `datos`: vacante/FUR, remuneración, responsable de la ARL y modalidad (coordinación, analista, administración);
 *  · `amplia`: periodo, empresa, docente, horas y nota (solo administración).
 * El estado técnico y la ARL verificada no se editan aquí.
 */
export interface FormularioPractica {
  modalidad: string;
  area: string;
  cargo: string;
  tipoRemuneracion: '' | 'remunerada' | 'no_remunerada';
  salario: string;
  responsableArl: '' | 'empresa' | 'cun';
  horario: string;
  ciudad: string;
  jefeInmediatoNombre: string;
  jefeInmediatoCargo: string;
  jefeInmediatoCorreo: string;
  jefeInmediatoTelefono: string;
  funcionesRelevantes: string;
  fechaInicio: string;
  fechaFin: string;
  periodoAcademico: string;
  empresaRazonSocial: string;
  empresaNit: string;
  tutorId: string;
  horasRegistradas: string;
  nota: string;
}

export type GrupoCampo = 'datos' | 'fechas' | 'amplia';

export const CAMPOS_PRACTICA: readonly { clave: keyof FormularioPractica; etiqueta: string; grupo: GrupoCampo }[] = [
  { clave: 'modalidad', etiqueta: 'Modalidad', grupo: 'datos' },
  { clave: 'fechaInicio', etiqueta: 'Fecha de inicio', grupo: 'fechas' },
  { clave: 'fechaFin', etiqueta: 'Fecha de finalización', grupo: 'fechas' },
  { clave: 'periodoAcademico', etiqueta: 'Periodo', grupo: 'amplia' },
  { clave: 'empresaRazonSocial', etiqueta: 'Empresa', grupo: 'amplia' },
  { clave: 'empresaNit', etiqueta: 'NIT de la empresa', grupo: 'amplia' },
  { clave: 'tutorId', etiqueta: 'Docente facilitador', grupo: 'amplia' },
  { clave: 'horasRegistradas', etiqueta: 'Horas', grupo: 'amplia' },
  { clave: 'nota', etiqueta: 'Nota', grupo: 'amplia' },
  { clave: 'area', etiqueta: 'Área', grupo: 'datos' },
  { clave: 'cargo', etiqueta: 'Cargo', grupo: 'datos' },
  { clave: 'tipoRemuneracion', etiqueta: 'Remuneración', grupo: 'datos' },
  { clave: 'salario', etiqueta: 'Salario', grupo: 'datos' },
  { clave: 'responsableArl', etiqueta: 'Responsable ARL', grupo: 'datos' },
  { clave: 'horario', etiqueta: 'Horario', grupo: 'datos' },
  { clave: 'ciudad', etiqueta: 'Ciudad', grupo: 'datos' },
  { clave: 'jefeInmediatoNombre', etiqueta: 'Jefe inmediato', grupo: 'datos' },
  { clave: 'jefeInmediatoCargo', etiqueta: 'Cargo del jefe', grupo: 'datos' },
  { clave: 'jefeInmediatoCorreo', etiqueta: 'Correo del jefe', grupo: 'datos' },
  { clave: 'jefeInmediatoTelefono', etiqueta: 'Teléfono del jefe', grupo: 'datos' },
  { clave: 'funcionesRelevantes', etiqueta: 'Funciones', grupo: 'datos' },
];

/** Campos que nunca se «borran» desde el formulario (vacío = sin cambio). */
const NO_SE_BORRAN: ReadonlySet<keyof FormularioPractica> = new Set<keyof FormularioPractica>([
  'tipoRemuneracion', 'responsableArl', 'modalidad', 'fechaInicio', 'fechaFin', 'periodoAcademico', 'empresaRazonSocial', 'empresaNit',
  'tutorId', 'horasRegistradas', 'nota',
]);
const NUMERICOS: ReadonlySet<keyof FormularioPractica> = new Set<keyof FormularioPractica>(['salario', 'horasRegistradas', 'nota']);

export function grupoEditable(grupo: GrupoCampo, permisos: PermisosGobierno | undefined, terminal: boolean): boolean {
  if (!permisos) return false;
  // Con la práctica terminada solo administración corrige, y no la vacante ni la modalidad (primero se retrocede).
  if (terminal) return permisos.amplia && grupo !== 'datos';
  return permisos[grupo];
}

const dia = (iso: string | null): string => (iso ? iso.slice(0, 10) : '');

export function formularioDesdePractica(p: Practica): FormularioPractica {
  return {
    modalidad: p.modalidad, area: p.area ?? '', cargo: p.cargo ?? '', tipoRemuneracion: p.tipoRemuneracion ?? '',
    salario: p.salario === null ? '' : String(p.salario), responsableArl: p.responsableArl ?? '', horario: p.horario ?? '',
    ciudad: p.ciudad ?? '', jefeInmediatoNombre: p.jefeInmediatoNombre ?? '', jefeInmediatoCargo: p.jefeInmediatoCargo ?? '',
    jefeInmediatoCorreo: p.jefeInmediatoCorreo ?? '', jefeInmediatoTelefono: p.jefeInmediatoTelefono ?? '',
    funcionesRelevantes: p.funcionesRelevantes ?? '',
    fechaInicio: dia(p.fechaInicio), fechaFin: dia(p.fechaFin), periodoAcademico: p.periodoAcademico ?? '',
    empresaRazonSocial: p.empresaRazonSocial ?? '', empresaNit: p.empresaNit ?? '', tutorId: p.tutorId ?? '',
    horasRegistradas: p.horasRegistradas === null || p.horasRegistradas === undefined ? '' : String(p.horasRegistradas),
    nota: p.nota === null || p.nota === undefined ? '' : String(p.nota),
  };
}

export interface CambioCampo { clave: keyof FormularioPractica; etiqueta: string; de: string; a: string }

/** Resumen «antes → después» con valores legibles (la etiqueta de cada valor la da quien llama). */
export function cambiosFormulario(
  original: FormularioPractica, actual: FormularioPractica, legible: (clave: keyof FormularioPractica, valor: string) => string,
): CambioCampo[] {
  const salida: CambioCampo[] = [];
  for (const { clave, etiqueta } of CAMPOS_PRACTICA) {
    const de = String(original[clave] ?? '').trim();
    const a = String(actual[clave] ?? '').trim();
    if (clave === 'salario' && actual.tipoRemuneracion === 'no_remunerada') continue; // lo limpia el servidor
    if (a === '' && NO_SE_BORRAN.has(clave)) continue;
    if (de !== a) salida.push({ clave, etiqueta, de: legible(clave, de) || '—', a: legible(clave, a) || '—' });
  }
  return salida;
}

/** Cuerpo de la petición: solo lo que cambió, más justificación y versión (control optimista). */
export function cuerpoModificacion(original: FormularioPractica, actual: FormularioPractica, justificacion: string, version: string): Record<string, unknown> {
  const cuerpo: Record<string, unknown> = { justificacion: justificacion.trim(), actualizadaEn: version };
  for (const { clave } of CAMPOS_PRACTICA) {
    const a = String(actual[clave] ?? '').trim();
    if (a === String(original[clave] ?? '').trim()) continue;
    if (clave === 'salario') { if (actual.tipoRemuneracion !== 'no_remunerada' && a !== '') cuerpo['salario'] = Number(a); continue; }
    if (a === '' && NO_SE_BORRAN.has(clave)) continue; // no se «borran»
    cuerpo[clave] = NUMERICOS.has(clave) ? Number(a) : a;
  }
  return cuerpo;
}

export const JUSTIFICACION_MINIMA = 10;

export type ProblemaCampo = 'justificacion' | 'jefeInmediatoCorreo' | 'salario' | 'fechaFin' | 'horasRegistradas' | 'nota';

export function problemasEdicion(actual: FormularioPractica, justificacion: string): Partial<Record<ProblemaCampo, string>> {
  const p: Partial<Record<ProblemaCampo, string>> = {};
  if (justificacion.trim().length < JUSTIFICACION_MINIMA) p.justificacion = `Escribe el motivo del cambio (mínimo ${JUSTIFICACION_MINIMA} caracteres).`;
  if (actual.jefeInmediatoCorreo.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(actual.jefeInmediatoCorreo.trim())) p.jefeInmediatoCorreo = 'Escribe un correo válido.';
  if (actual.salario.trim() && !(Number(actual.salario) >= 0)) p.salario = 'El salario es un número positivo.';
  if (actual.fechaInicio && actual.fechaFin && actual.fechaFin < actual.fechaInicio) p.fechaFin = 'La finalización no puede ser anterior al inicio.';
  const horas = actual.horasRegistradas.trim();
  if (horas && !(Number.isInteger(Number(horas)) && Number(horas) >= 0)) p.horasRegistradas = 'Las horas son un número entero positivo.';
  const nota = actual.nota.trim();
  if (nota && !(Number(nota) >= 0 && Number(nota) <= 5 && Math.round(Number(nota) * 10) === Number(nota) * 10)) p.nota = 'La nota va de 0,0 a 5,0 con un decimal.';
  return p;
}
