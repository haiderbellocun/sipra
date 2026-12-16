import { ModalidadPractica } from '../../../../domain/entities/modalidad.entity';
import { CicloAcademico, EstadoPractica, ResponsableArlPractica } from '../../../../domain/entities/practica.entity';
import type { MatriculaSinu } from '../../../../domain/ports/out/servicios-externos.port';
import { Pdf417DomainService } from '../../../../domain/services/pdf417.domain-service';

/**
 * Escenarios funcionales de prácticas — 20 estudiantes SINTÉTICOS (E01–E20), uno por situación del proceso.
 *
 * Solo datos: quién es cada estudiante sintético, en qué programa, periodo y modalidad, y qué situación debe reproducir.
 * La construcción (con las entidades y servicios del dominio) vive en `escenarios-practicas.construccion.ts`; la escritura
 * en la base, en `sembrar-escenarios-practicas.ts`. Ningún dato aquí corresponde a una persona real:
 *  - correos `prueba.estudianteNN@estudiante.cun.edu.co`;
 *  - nombres «Estudiante Sintético Escenario ENN»;
 *  - documentos de 10 dígitos del rango reservado `199900NN7D`, con dígito de verificación NUIP CORRECTO (el mismo cálculo
 *    que aplica la lectura de la cédula, `Pdf417DomainService.verificarNumero`): un dato sintético que no supera las
 *    propias validaciones del sistema genera falsas alarmas.
 *
 * IDs reservados y reconocibles: `00000000-0000-4000-8e5c-<tipo 2><escenario 2><detalle 8>`. No chocan con las semillas
 * base (`00000000-0000-4000-8000-…`) ni con las de carga (`…-4000-9xxx-…`) ni con reportes (`5eed1000-…`).
 */

export const PREFIJO_ESCENARIOS = '00000000-0000-4000-8e5c-';
export const TOTAL_ESCENARIOS = 20;
export const DOMINIO_CORREO_ESCENARIOS = '@estudiante.cun.edu.co';
export const NOMBRE_ESCENARIOS = 'Estudiante Sintético Escenario';
/** Rango reservado de documentos: `199900` + escenario (2) + `7` + dígito de verificación. */
export const RANGO_DOCUMENTOS_ESCENARIOS = /^199900\d{4}$/;

/** Tipo de registro dentro del espacio reservado (los dos primeros dígitos del último bloque). */
export const TIPO_ID = {
  estudiante: '01',
  practica: '02',
  documento: '03',
  validacionEps: '04',
  validacionActa: '05',
  obligacion: '07',
  bitacora: '08',
} as const;

const dos = (n: number): string => String(n).padStart(2, '0');

/** `00000000-0000-4000-8e5c-TTNNDDDDDDDD` (TT tipo, NN escenario, D detalle). Todo en dígitos: UUID válido. */
export function idEscenario(tipo: keyof typeof TIPO_ID, escenario: number, detalle = 0): string {
  if (!Number.isInteger(escenario) || escenario < 1 || escenario > 99) throw new Error(`Escenario fuera de rango: ${escenario}`);
  if (!Number.isInteger(detalle) || detalle < 0 || detalle > 99_999_999) throw new Error(`Detalle fuera de rango: ${detalle}`);
  return `${PREFIJO_ESCENARIOS}${TIPO_ID[tipo]}${dos(escenario)}${String(detalle).padStart(8, '0')}`;
}

/** Dígito de verificación NUIP: se busca el que el validador del dominio acepta (una sola regla en todo el sistema). */
export function documentoSintetico(escenario: number): string {
  const base = `199900${dos(escenario)}7`;
  const validador = new Pdf417DomainService();
  for (let dv = 0; dv <= 9; dv += 1) {
    if (validador.verificarNumero(`${base}${dv}`)) return `${base}${dv}`;
  }
  // La regla siempre produce un dígito (residuo 0 o 1 se conserva; 2..10 da 11 − residuo): nunca se llega aquí.
  throw new Error(`Sin dígito de verificación para ${base}`);
}

export interface EstudianteEscenario {
  id: string;
  codigo: string;
  correo: string;
  nombre: string;
  documento: string;
}

export function estudianteDeEscenario(escenario: number): EstudianteEscenario {
  return {
    id: idEscenario('estudiante', escenario),
    codigo: `E${dos(escenario)}`,
    correo: `prueba.estudiante${dos(escenario)}${DOMINIO_CORREO_ESCENARIOS}`,
    nombre: `${NOMBRE_ESCENARIOS} E${dos(escenario)}`,
    documento: documentoSintetico(escenario),
  };
}

/**
 * Programas: los ÚNICOS del catálogo de matrícula disponible en `dev` (SINU simulado). Cubren tres escuelas y los tres
 * ciclos. ESC-SOC existe como escuela pero no tiene programa en ese catálogo: no se inventa uno.
 */
export const PROGRAMAS_ESCENARIOS = {
  ADM: { programaId: 'ADM-PRO', programaNombre: 'Administración de Empresas', escuelaId: 'ESC-NEG', ciclo: CicloAcademico.PROFESIONAL, asignatura: 'Práctica Profesional I', codigoAsignatura: 'ADM-PP1', regional: 'Bogotá', semestre: 8, pensum: 'ADM-2019' },
  SIS: { programaId: 'SIS-TGO', programaNombre: 'Tecnología en Desarrollo de Software', escuelaId: 'ESC-ING', ciclo: CicloAcademico.TECNOLOGO, asignatura: 'Práctica Tecnológica', codigoAsignatura: 'SIS-PT', regional: 'Medellín', semestre: 5, pensum: 'SIS-2021' },
  COM: { programaId: 'COM-TEC', programaNombre: 'Técnico Profesional en Procesos Comerciales', escuelaId: 'ESC-COM', ciclo: CicloAcademico.TECNICO, asignatura: 'Práctica Técnica', codigoAsignatura: 'COM-PTC', regional: 'Cali', semestre: 3, pensum: 'COM-2022' },
} as const;
export type ClavePrograma = keyof typeof PROGRAMAS_ESCENARIOS;

/**
 * Personas y organizaciones FICTICIAS que aparecen en los documentos sintéticos (jefes, firmantes, organización de las
 * modalidades articuladas). Nombres inventados para la capacitación; NIT del rango 99999xxxx, no asignado.
 */
const JEFES_INMEDIATOS = [
  'Laura Méndez Ocampo', 'Andrés Felipe Rojas Duarte', 'Carolina Vélez Arango', 'Julián Esteban Castaño Ruiz',
  'Diana Marcela Pardo Sierra', 'Sergio Iván Molina Patiño', 'Paola Andrea Quintero Lozano', 'Camilo Ernesto Bernal Ríos',
  'Natalia Gómez Restrepo', 'Felipe Andrés Cárdenas Vega',
];
export const jefeDeEscenario = (escenario: number): string => JEFES_INMEDIATOS[(escenario - 1) % JEFES_INMEDIATOS.length];
export const RESPONSABLE_INSTITUCIONAL = { nombre: 'María Fernanda Ortiz Salcedo', cargo: 'Coordinación de Prácticas' } as const;
export const FIRMANTE_TALENTO_HUMANO = { nombre: 'Natalia Herrera Quintero', cargo: 'Directora de Talento Humano' } as const;
/** Organización de las modalidades articuladas (sin empresa en SIPRA) en las actas y certificaciones. */
export const ORGANIZACION_ARTICULADA = { razonSocial: 'Fundación Tejido Comunitario Andino', nit: '999990082' } as const;
/** Organización ficticia cuando la base no tiene una empresa habilitada de las semillas base. */
export const EMPRESA_SINTETICA = { razonSocial: 'Servicios Empresariales Andinos S.A.S.', nit: '999990090' } as const;

export const FUNCIONES_POR_PROGRAMA: Record<ClavePrograma, string[]> = {
  ADM: [
    'Apoyar la consolidación y el seguimiento de los indicadores de gestión del área.',
    'Participar en la actualización de procedimientos y formatos internos.',
    'Elaborar informes periódicos para la toma de decisiones de la coordinación.',
    'Acompañar la organización de reuniones y el seguimiento de compromisos.',
  ],
  SIS: [
    'Apoyar el desarrollo y las pruebas de funcionalidades de los aplicativos internos.',
    'Documentar requerimientos, casos de prueba y manuales de usuario.',
    'Atender solicitudes de soporte de primer nivel y registrar su solución.',
    'Participar en las reuniones de seguimiento del equipo de desarrollo.',
  ],
  COM: [
    'Apoyar la gestión de la base de clientes y el registro de oportunidades comerciales.',
    'Elaborar cotizaciones y hacer seguimiento a las propuestas enviadas.',
    'Participar en actividades de servicio al cliente y posventa.',
    'Consolidar el informe semanal de ventas del punto asignado.',
  ],
};

/** Resultado de la lectura local que el escenario EPS debe dejar listo para la Mesa. */
export type SituacionEps = 'pendiente_lectura_insuficiente' | 'valido' | 'inconsistente' | 'vencido';
/** Lectura del acta frente a SIPRA. */
export type SituacionActa = 'correcta' | 'arl_cun' | 'remuneracion_distinta';

export interface DefinicionEscenario {
  numero: number;
  codigo: string;
  titulo: string;
  /** Qué debe poder probar una persona con este estudiante. */
  proposito: string;
  programa: ClavePrograma;
  periodo: string;
  modalidad: ModalidadPractica;
  /** Estado técnico final (el operativo se deriva con el dominio). */
  estadoFinal: EstadoPractica;
  inicio: string;
  fin: string;
  /** Afiliación ARL anterior al inicio; solo para las que llegan a «En práctica». */
  arlAfiliacion: string | null;
  responsableArl: ResponsableArlPractica | null;
  conTutor: boolean;
  remunerada: boolean;
  /** Documentos exigidos que quedan APROBADOS (los demás, según el escenario). `todos` = 100 % de la matriz. */
  aprobados: 'ninguno' | 'iniciales' | 'todos';
  eps?: SituacionEps;
  acta?: SituacionActa;
  /** Documento del segundo momento con lectura ilegible. */
  planIlegible?: boolean;
  /** Plan devuelto en la versión 1 y reenviado (versión 2 en revisión). */
  planReenviado?: boolean;
  nota?: number;
  evaluaRespondido?: boolean;
  /** Solo E05: lo que el escenario pidió no es reproducible con la matriz oficial. */
  sustitucion?: string;
}

const PASANTIA = ModalidadPractica.PASANTIA;

/**
 * Los 20 escenarios. Fechas FIJAS (días hábiles, dentro del periodo y con la duración de la modalidad): el conjunto es
 * reproducible. Las marcas de tiempo de creación y actividad sí son las de la ejecución, para que las señales de
 * acompañamiento no se disparen solo por la antigüedad de la semilla.
 */
export const ESCENARIOS: readonly DefinicionEscenario[] = [
  {
    numero: 1, codigo: 'E01', titulo: 'Recién inscrito', proposito: 'Práctica recién registrada, con docente, sin documentos.',
    programa: 'ADM', periodo: '26V06', modalidad: PASANTIA, estadoFinal: EstadoPractica.INSCRITA,
    inicio: '2027-01-12', fin: '2027-03-01', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno',
  },
  {
    numero: 2, codigo: 'E02', titulo: 'Inscrito sin docente', proposito: 'Asignar docente facilitador desde coordinación.',
    programa: 'COM', periodo: '26P06', modalidad: ModalidadPractica.SOCIAL, estadoFinal: EstadoPractica.INSCRITA,
    inicio: '2027-01-18', fin: '2027-02-26', arlAfiliacion: null, responsableArl: 'cun', conTutor: false, remunerada: false, aprobados: 'ninguno',
  },
  {
    numero: 3, codigo: 'E03', titulo: 'En práctica normal', proposito: 'Práctica en curso con los documentos iniciales aprobados.',
    programa: 'SIS', periodo: '2026D', modalidad: PASANTIA, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-11-23', fin: '2027-02-19', arlAfiliacion: '2026-11-20', responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'iniciales',
  },
  {
    numero: 4, codigo: 'E04', titulo: 'En práctica sin documentos', proposito: 'En práctica, inicio ya pasado y ningún documento cargado.',
    programa: 'ADM', periodo: '26P05', modalidad: ModalidadPractica.ESTADO_JOVEN, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-10-05', fin: '2027-01-08', arlAfiliacion: '2026-10-01', responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno',
  },
  {
    numero: 5, codigo: 'E05', titulo: 'Sin colocación nueva (sustituye «0 documentos exigidos»)',
    proposito: 'Combinación de funciones: sin compuerta ARL ni afiliación nueva; ningún documento cargado.',
    programa: 'COM', periodo: '2026D', modalidad: ModalidadPractica.COMBINACION_FUNCIONES, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-11-09', fin: '2027-02-12', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno',
    sustitucion: 'La matriz oficial exige documentos en TODAS las modalidades: «0 documentos exigidos» no se puede producir sin inventar una modalidad. Se usa la modalidad con el expediente más corto y sin compuerta ARL.',
  },
  {
    numero: 6, codigo: 'E06', titulo: 'EPS pendiente', proposito: 'Certificado de EPS cargado, lectura insuficiente: espera revisión en la Mesa.',
    programa: 'SIS', periodo: '26V06', modalidad: PASANTIA, estadoFinal: EstadoPractica.DOCUMENTACION,
    inicio: '2027-01-12', fin: '2027-03-01', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno', eps: 'pendiente_lectura_insuficiente',
  },
  {
    numero: 7, codigo: 'E07', titulo: 'EPS válido', proposito: 'EPS leída, coincide y vigente: lista para que una persona la apruebe.',
    programa: 'ADM', periodo: '26P06', modalidad: ModalidadPractica.INVESTIGACION, estadoFinal: EstadoPractica.DOCUMENTACION,
    inicio: '2027-01-18', fin: '2027-02-26', arlAfiliacion: null, responsableArl: 'cun', conTutor: true, remunerada: false, aprobados: 'ninguno', eps: 'valido',
  },
  {
    numero: 8, codigo: 'E08', titulo: 'EPS inconsistente', proposito: 'El número de documento del certificado no coincide con SIPRA (bandera crítica).',
    programa: 'COM', periodo: '2026D', modalidad: ModalidadPractica.MONITORIA, estadoFinal: EstadoPractica.DOCUMENTACION,
    inicio: '2027-01-12', fin: '2027-02-26', arlAfiliacion: null, responsableArl: 'cun', conTutor: true, remunerada: false, aprobados: 'ninguno', eps: 'inconsistente',
  },
  {
    numero: 9, codigo: 'E09', titulo: 'EPS vencido', proposito: 'Certificado de EPS con fecha de expedición fuera de vigencia.',
    programa: 'ADM', periodo: '26V06', modalidad: PASANTIA, estadoFinal: EstadoPractica.DOCUMENTACION,
    inicio: '2027-01-12', fin: '2027-03-01', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno', eps: 'vencido',
  },
  {
    numero: 10, codigo: 'E10', titulo: 'Documento ilegible', proposito: 'Plan de mejoramiento marcado ilegible: el estudiante debe recargarlo.',
    programa: 'SIS', periodo: '2026D', modalidad: PASANTIA, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-11-23', fin: '2027-02-19', arlAfiliacion: '2026-11-20', responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'iniciales', planIlegible: true,
  },
  {
    numero: 11, codigo: 'E11', titulo: 'Documento devuelto y reenviado', proposito: 'Plan devuelto (v1) y reenviado (v2 en revisión).',
    programa: 'COM', periodo: '26P05', modalidad: ModalidadPractica.SOCIAL, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-10-05', fin: '2027-01-08', arlAfiliacion: '2026-10-01', responsableArl: 'cun', conTutor: true, remunerada: false, aprobados: 'iniciales', planReenviado: true,
  },
  {
    numero: 12, codigo: 'E12', titulo: 'Acta correcta', proposito: 'Acta de iniciación leída y consistente con SIPRA: lista para aprobar.',
    programa: 'ADM', periodo: '2026D', modalidad: PASANTIA, estadoFinal: EstadoPractica.EN_VALIDACION,
    inicio: '2027-01-12', fin: '2027-02-26', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno', acta: 'correcta',
  },
  {
    numero: 13, codigo: 'E13', titulo: 'Acta inconsistente (ARL = CUN)', proposito: 'El acta dice que la CUN asume la ARL; SIPRA dice la empresa.',
    programa: 'SIS', periodo: '26P06', modalidad: PASANTIA, estadoFinal: EstadoPractica.EN_VALIDACION,
    inicio: '2027-01-18', fin: '2027-02-26', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno', acta: 'arl_cun',
  },
  {
    numero: 14, codigo: 'E14', titulo: 'Acta cargada + corrección administrativa',
    proposito: 'El acta dice «no remunerada» y SIPRA «remunerada»: probar la corrección controlada (se recalcula la comparación).',
    programa: 'COM', periodo: '26V06', modalidad: PASANTIA, estadoFinal: EstadoPractica.EN_VALIDACION,
    inicio: '2027-01-12', fin: '2027-03-01', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno', acta: 'remuneracion_distinta',
  },
  {
    numero: 15, codigo: 'E15', titulo: 'Listo para cierre normal', proposito: '100 % aprobado y nota 4,2; «Evalúa tu proceso» sin responder (es opcional).',
    programa: 'ADM', periodo: '26V05', modalidad: PASANTIA, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-10-13', fin: '2027-01-08', arlAfiliacion: '2026-10-09', responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'todos', nota: 4.2, evaluaRespondido: false,
  },
  {
    numero: 16, codigo: 'E16', titulo: 'Listo para cierre con «Evalúa tu proceso»', proposito: 'Como E15, con «Evalúa tu proceso» respondido; nota 3,9.',
    programa: 'SIS', periodo: '26P05', modalidad: PASANTIA, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-10-13', fin: '2027-01-08', arlAfiliacion: '2026-10-09', responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'todos', nota: 3.9, evaluaRespondido: true,
  },
  {
    numero: 17, codigo: 'E17', titulo: 'Cierre excepcional', proposito: 'Nota aprobatoria (3,8) pero faltan documentos: solo administración la cierra, con motivo.',
    programa: 'COM', periodo: '2026C', modalidad: ModalidadPractica.SOCIAL, estadoFinal: EstadoPractica.ACTIVA,
    inicio: '2026-08-03', fin: '2026-11-27', arlAfiliacion: '2026-07-30', responsableArl: 'cun', conTutor: true, remunerada: false, aprobados: 'iniciales', nota: 3.8, evaluaRespondido: false,
  },
  {
    numero: 18, codigo: 'E18', titulo: 'Reprobado', proposito: 'Cerrada con nota 2,4: «Reprueba».',
    programa: 'ADM', periodo: '2026C', modalidad: PASANTIA, estadoFinal: EstadoPractica.REPROBADA,
    inicio: '2026-09-01', fin: '2026-11-27', arlAfiliacion: '2026-08-28', responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'todos', nota: 2.4, evaluaRespondido: true,
  },
  {
    numero: 19, codigo: 'E19', titulo: 'Cerrado aprobado', proposito: 'Cerrada con nota 4,6 en un periodo anterior.',
    programa: 'SIS', periodo: '2026B', modalidad: PASANTIA, estadoFinal: EstadoPractica.CERTIFICADA,
    inicio: '2026-05-19', fin: '2026-08-14', arlAfiliacion: '2026-05-15', responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'todos', nota: 4.6, evaluaRespondido: true,
  },
  {
    numero: 20, codigo: 'E20', titulo: 'Carta de presentación', proposito: 'Inscrito en un periodo con límite de registro conocido (26V06): emitir la carta; luego probar «No vigente».',
    programa: 'COM', periodo: '26V06', modalidad: PASANTIA, estadoFinal: EstadoPractica.INSCRITA,
    inicio: '2027-01-12', fin: '2027-03-01', arlAfiliacion: null, responsableArl: 'empresa', conTutor: true, remunerada: true, aprobados: 'ninguno',
  },
];

/**
 * Matrículas SINTÉTICAS para el SINU simulado: la carta de presentación exige la matrícula (programa y nivel). Solo se
 * consultan por documento; no entran en el listado por periodo que usa la sincronización del SGP.
 */
export const MATRICULAS_ESCENARIOS: readonly MatriculaSinu[] = ESCENARIOS.map((e) => {
  const est = estudianteDeEscenario(e.numero);
  const p = PROGRAMAS_ESCENARIOS[e.programa];
  return {
    documentoEstudiante: est.documento,
    tipoDocumento: 'CC',
    nombreEstudiante: est.nombre,
    correoInstitucional: est.correo,
    programaId: p.programaId,
    programaNombre: p.programaNombre,
    escuelaId: p.escuelaId,
    ciclo: p.ciclo,
    periodoAcademico: e.periodo,
    asignaturaPractica: p.asignatura,
    codigoAsignatura: p.codigoAsignatura,
    regional: p.regional,
    telefono: null,
    semestre: p.semestre,
    pensum: p.pensum,
  };
});
