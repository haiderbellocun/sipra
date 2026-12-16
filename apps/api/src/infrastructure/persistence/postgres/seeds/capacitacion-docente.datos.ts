import { createHash } from 'node:crypto';
import { Pdf417DomainService } from '../../../../domain/services/pdf417.domain-service';
import {
  ClavePrograma, DefinicionEscenario, DOMINIO_CORREO_ESCENARIOS, ESCENARIOS, EstudianteEscenario, PROGRAMAS_ESCENARIOS, TIPO_ID,
} from './escenarios-practicas.datos';

/**
 * Capacitación docente — un grupo INDEPENDIENTE de 20 estudiantes SINTÉTICOS (E01–E20) por docente institucional.
 *
 * Solo datos y reglas puras (sin base ni archivos): el espacio de IDs de cada grupo, los estudiantes ficticios, el rango
 * sintético de documentos, la adaptación de programas al alcance del docente y la selección de docentes elegibles.
 *
 * Espacio de IDs: `00000000-0000-4GGG-aVVV-TTNNDDDDDDDD` (GGG grupo 001–899, VVV generación 001–099, TT tipo, NN escenario,
 * D detalle). No choca con las semillas base (`…-4000-8000-…`), los escenarios base (`…-4000-8e5c-…`), las cargas
 * (`…-4000-9xxx-…`) ni reportes (`5eed1000-…`). Cada restablecimiento usa una generación nueva: IDs, archivos y
 * documentos nuevos, sin borrar nada de la anterior.
 *
 * Documentos de identidad: `19` + GGG + VV + NN + dígito de verificación NUIP (10 dígitos, muy por encima de los números
 * expedidos). El grupo 999 no existe, así que nunca coincide con el rango base `199900…`.
 */

export const MAX_GRUPOS = 899;
export const MAX_GENERACIONES = 99;
export const PATRON_ID_CAPACITACION = /^00000000-0000-4(\d{3})-a(\d{3})-(\d{2})(\d{2})(\d{8})$/;
export const RANGO_DOCUMENTOS_CAPACITACION = /^19(\d{3})(\d{2})(\d{2})\d$/;
/** Sufijo del correo: identifica grupo, generación y escenario sin revelar el escenario a quien no lo conoce. */
export const PATRON_CORREO_CAPACITACION = /^[a-z]+\.[a-z]+\.c\d{7}@estudiante\.cun\.edu\.co$/;

const tres = (n: number): string => String(n).padStart(3, '0');
const dos = (n: number): string => String(n).padStart(2, '0');

function exigirGrupo(grupo: number, generacion: number): void {
  if (!Number.isInteger(grupo) || grupo < 1 || grupo > MAX_GRUPOS) throw new Error(`Grupo fuera de rango: ${grupo}`);
  if (!Number.isInteger(generacion) || generacion < 1 || generacion > MAX_GENERACIONES) throw new Error(`Generación fuera de rango: ${generacion}`);
}

/** Prefijo de TODO lo de una generación de un grupo (para consultas `LIKE`). */
export function prefijoGrupo(grupo: number, generacion: number): string {
  exigirGrupo(grupo, generacion);
  return `00000000-0000-4${tres(grupo)}-a${tres(generacion)}-`;
}

/** Prefijo de todas las generaciones de un grupo (`LIKE` con comodín en la generación). */
export function patronGrupoLike(grupo: number): string {
  exigirGrupo(grupo, 1);
  return `00000000-0000-4${tres(grupo)}-a___-%`;
}

export function idCapacitacion(grupo: number, generacion: number, tipo: keyof typeof TIPO_ID, escenario: number, detalle = 0): string {
  if (!Number.isInteger(escenario) || escenario < 1 || escenario > 99) throw new Error(`Escenario fuera de rango: ${escenario}`);
  if (!Number.isInteger(detalle) || detalle < 0 || detalle > 99_999_999) throw new Error(`Detalle fuera de rango: ${detalle}`);
  return `${prefijoGrupo(grupo, generacion)}${TIPO_ID[tipo]}${dos(escenario)}${String(detalle).padStart(8, '0')}`;
}

/** Grupo, generación, tipo y escenario de un ID de capacitación; `null` si no pertenece al espacio. */
export function leerIdCapacitacion(id: string): { grupo: number; generacion: number; tipo: string; escenario: number } | null {
  const m = PATRON_ID_CAPACITACION.exec(id);
  return m ? { grupo: Number(m[1]), generacion: Number(m[2]), tipo: m[3], escenario: Number(m[4]) } : null;
}

export function documentoCapacitacion(grupo: number, generacion: number, escenario: number): string {
  exigirGrupo(grupo, generacion);
  const base = `19${tres(grupo)}${dos(generacion)}${dos(escenario)}`;
  const validador = new Pdf417DomainService();
  for (let dv = 0; dv <= 9; dv += 1) if (validador.verificarNumero(`${base}${dv}`)) return `${base}${dv}`;
  throw new Error(`Sin dígito de verificación para ${base}`);
}

// ── Nombres ficticios ──────────────────────────────────────────────────────────────────────────────────────────────
// Combinaciones de nombres y apellidos comunes, elegidas por una huella del grupo: no corresponden a ninguna persona
// y ningún otro dato (documento, correo, programa) las une a alguien real.

const NOMBRES = [
  'Valeria', 'Santiago', 'Mariana', 'Sebastián', 'Daniela', 'Mateo', 'Gabriela', 'Nicolás', 'Isabella', 'Samuel',
  'Juliana', 'Alejandro', 'Sara', 'Tomás', 'Manuela', 'David', 'Luciana', 'Emmanuel', 'Antonella', 'Juan Pablo',
  'María José', 'Miguel Ángel', 'Laura Valentina', 'Juan Esteban', 'Paula Andrea', 'Kevin', 'Yuliana', 'Brayan',
  'Karen Sofía', 'Óscar Iván', 'Lina Marcela', 'Cristian Camilo', 'Angie Lorena', 'Jhon Fredy', 'Tatiana', 'Esteban',
];
const APELLIDOS = [
  'Martínez', 'Rodríguez', 'Gómez', 'López', 'Hernández', 'Díaz', 'Moreno', 'Jiménez', 'Rojas', 'Vargas', 'Castro',
  'Ramírez', 'Torres', 'Suárez', 'Pineda', 'Cárdenas', 'Ospina', 'Arango', 'Salazar', 'Mejía', 'Quintero', 'Zapata',
  'Cifuentes', 'Velandia', 'Benavides', 'Bohórquez', 'Galindo', 'Montoya', 'Patiño', 'Acosta', 'Barrera', 'Escobar',
  'Londoño', 'Parra', 'Rincón', 'Sandoval', 'Tovar', 'Urrego', 'Villamil', 'Ávila',
];

const sinTildes = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
const slug = (t: string): string => sinTildes(t.split(' ')[0]).toLowerCase().replace(/[^a-z]/g, '');

function huella(...partes: (string | number)[]): number {
  return createHash('sha256').update(partes.join('|')).digest().readUInt32BE(0);
}

/**
 * Los 20 nombres de un grupo y generación: nombre y dos apellidos, SIN repetir combinación dentro del grupo. El orden
 * de los nombres se desplaza por grupo para que dos docentes no vean la misma lista.
 */
export function nombresDelGrupo(grupo: number, generacion: number): string[] {
  const salto = huella('nombres', grupo, generacion);
  const usados = new Set<string>();
  return Array.from({ length: ESCENARIOS.length }, (_, i) => {
    let k = 0;
    for (;;) {
      const nombre = NOMBRES[(salto + i * 7 + k) % NOMBRES.length];
      const ap1 = APELLIDOS[(huella('ap1', grupo, generacion, i, k)) % APELLIDOS.length];
      const ap2 = APELLIDOS[(huella('ap2', grupo, generacion, i, k)) % APELLIDOS.length];
      const completo = `${nombre} ${ap1} ${ap2}`;
      if (ap1 !== ap2 && !usados.has(completo)) { usados.add(completo); return completo; }
      k += 1;
    }
  });
}

export function estudianteCapacitacion(grupo: number, generacion: number, escenario: number): EstudianteEscenario {
  const nombre = nombresDelGrupo(grupo, generacion)[escenario - 1];
  const partes = nombre.split(' ');
  // Primer nombre y primer apellido (el que va antes de los dos últimos tokens si el nombre es compuesto).
  const apellido = partes[partes.length - 2];
  return {
    id: idCapacitacion(grupo, generacion, 'estudiante', escenario),
    codigo: `E${dos(escenario)}`,
    correo: `${slug(partes[0])}.${slug(apellido)}.c${tres(grupo)}${dos(generacion)}${dos(escenario)}${DOMINIO_CORREO_ESCENARIOS}`,
    nombre,
    documento: documentoCapacitacion(grupo, generacion, escenario),
  };
}

// ── Alcance del docente ────────────────────────────────────────────────────────────────────────────────────────────

/** Todos los programas del catálogo de matrícula disponible (SINU simulado), en orden fijo. */
export function programasDelCatalogo(): ClavePrograma[] {
  return Object.keys(PROGRAMAS_ESCENARIOS) as ClavePrograma[];
}

/** Programas del catálogo de matrícula disponible (SINU simulado) que caen en las escuelas del docente, en orden fijo. */
export function programasDelAlcance(escuelas: readonly string[]): ClavePrograma[] {
  return (Object.keys(PROGRAMAS_ESCENARIOS) as ClavePrograma[]).filter((k) => escuelas.includes(PROGRAMAS_ESCENARIOS[k].escuelaId));
}

/**
 * El escenario con el programa adaptado al alcance: conserva el suyo si el docente lo tiene; si no, el programa del
 * alcance que le toca por turno. Lo demás (periodo, modalidad, fechas, situación) no cambia.
 */
export function adaptarEscenario(def: DefinicionEscenario, programas: readonly ClavePrograma[]): DefinicionEscenario {
  if (programas.length === 0) throw new Error(`${def.codigo}: el docente no tiene programas en su alcance`);
  const programa = programas.includes(def.programa) ? def.programa : programas[(def.numero - 1) % programas.length];
  return programa === def.programa ? def : { ...def, programa };
}

export interface DocenteCandidato {
  id: string;
  correo: string;
  rol: string;
  activo: boolean;
  permiso: string;
  escuelas: readonly string[];
}

export type MotivoExclusion = 'cuenta_sintetica' | 'inactivo' | 'no_es_docente' | 'solo_consulta' | 'sin_programa';

export interface DocenteElegible { docente: DocenteCandidato; programas: ClavePrograma[]; escuelasSinPrograma: string[] }
export interface DocenteExcluido { docente: DocenteCandidato; motivo: MotivoExclusion; detalle: string }

/**
 * Cuentas sintéticas: las de los espacios reservados de las semillas (`00000000-0000-…`) y las de correo de prueba.
 * Un docente real nunca tiene un ID con ceros: los crea la aplicación con UUID aleatorio.
 */
export function esCuentaSintetica(d: Pick<DocenteCandidato, 'id' | 'correo'>): boolean {
  const local = d.correo.toLowerCase().split('@')[0] ?? '';
  return d.id.startsWith('00000000-0000-') || /^(prueba|demo|test|qa|sintetic)/.test(local) || /sintetic|\.prueba$/.test(local);
}

/** Clasifica a los docentes: quién recibe un grupo y, si no, por qué (para reportarlo ANTES de crear). */
export function clasificarDocentes(candidatos: readonly DocenteCandidato[]): { elegibles: DocenteElegible[]; excluidos: DocenteExcluido[] } {
  const elegibles: DocenteElegible[] = [];
  const excluidos: DocenteExcluido[] = [];
  for (const d of candidatos) {
    const excluir = (motivo: MotivoExclusion, detalle: string) => excluidos.push({ docente: d, motivo, detalle });
    if (d.rol !== 'tutor') { excluir('no_es_docente', `rol ${d.rol}`); continue; }
    if (esCuentaSintetica(d)) { excluir('cuenta_sintetica', 'cuenta de semillas o de prueba'); continue; }
    if (!d.activo) { excluir('inactivo', 'cuenta inactiva'); continue; }
    if (d.permiso !== 'escritura') { excluir('solo_consulta', 'perfil de solo consulta: no puede ejecutar los ejercicios'); continue; }
    // Sin escuela asignada (caso de los docentes institucionales en dev): los escenarios usan los programas válidos del
    // catálogo de matrícula. La cuenta del docente NO cambia: su acceso a los escenarios es por pertenencia al grupo.
    if (d.escuelas.length === 0) { elegibles.push({ docente: d, programas: programasDelCatalogo(), escuelasSinPrograma: [] }); continue; }
    const programas = programasDelAlcance(d.escuelas);
    const escuelasSinPrograma = d.escuelas.filter((e) => !programas.some((p) => PROGRAMAS_ESCENARIOS[p].escuelaId === e));
    if (programas.length === 0) { excluir('sin_programa', `sus escuelas (${d.escuelas.join(', ')}) no tienen programa en el catálogo de matrícula`); continue; }
    elegibles.push({ docente: d, programas, escuelasSinPrograma });
  }
  return { elegibles, excluidos };
}

/** Código de confirmación del restablecimiento: obliga a nombrar el grupo y la generación que se retira. */
export function codigoRestablecer(grupo: number, generacion: number): string {
  exigirGrupo(grupo, generacion);
  return `RESTABLECER-G${tres(grupo)}-V${dos(generacion)}`;
}

export const etiquetaGrupo = (grupo: number): string => `G${tres(grupo)}`;
