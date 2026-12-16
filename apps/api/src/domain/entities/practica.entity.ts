import { ModalidadPractica, ResponsableArl, definicionModalidad } from './modalidad.entity';

/** Modalidades sin colocación nueva: la cobertura viene del empleo vigente. */
const SIN_AFILIACION_NUEVA: readonly ModalidadPractica[] = [
  ModalidadPractica.VALIDACION_EXPERIENCIA,
  ModalidadPractica.COMBINACION_FUNCIONES,
];
import { Rol } from '../value-objects/rol.vo';

/** Estados del ciclo de vida de la práctica (M2). */
export enum EstadoPractica {
  INSCRITA = 'inscrita',
  DOCUMENTACION = 'documentacion',
  EN_VALIDACION = 'en_validacion',
  ACTIVA = 'activa',
  FINALIZADA = 'finalizada',
  CERTIFICADA = 'certificada',
  SUSPENDIDA = 'suspendida',
  CANCELADA = 'cancelada',
  /** SGP «Anulado»: el registro tenía inconsistencias; se anula para habilitar uno nuevo. */
  ANULADA = 'anulada',
  /** SGP «Reprueba»: registró pero no cumplió el proceso ni los parámetros de aprobación. */
  REPROBADA = 'reprobada',
}

/**
 * Equivalencia con los estados del Sistema de Gestión de Prácticas (SGP), la
 * plataforma que SIPRA reemplaza. Los estados intermedios de SIPRA
 * (documentacion, en_validacion) caben todos dentro del «Inscrito» del SGP.
 */
export const EQUIVALENCIA_SGP: Readonly<Record<EstadoPractica, string>> = {
  [EstadoPractica.INSCRITA]: 'Inscrito',
  [EstadoPractica.DOCUMENTACION]: 'Inscrito',
  [EstadoPractica.EN_VALIDACION]: 'Inscrito',
  [EstadoPractica.ACTIVA]: 'En práctica',
  [EstadoPractica.FINALIZADA]: 'En práctica',
  [EstadoPractica.CERTIFICADA]: 'Cerrado',
  [EstadoPractica.SUSPENDIDA]: 'En práctica',
  [EstadoPractica.CANCELADA]: 'Anulado',
  [EstadoPractica.ANULADA]: 'Anulado',
  [EstadoPractica.REPROBADA]: 'Reprueba',
};

/**
 * G5 · Estados OPERATIVOS: los cinco con los que trabaja coordinación. Proyectan los técnicos (que siguen
 * existiendo para documentos, ARL, validación y cierre) con la misma agrupación de `EQUIVALENCIA_SGP`.
 */
export type EstadoOperativo = 'inscrito' | 'en_practica' | 'anulado' | 'reprobado' | 'cerrado';
export const ESTADOS_OPERATIVOS: readonly EstadoOperativo[] = ['inscrito', 'en_practica', 'anulado', 'reprobado', 'cerrado'];
export const ESTADO_OPERATIVO: Readonly<Record<EstadoPractica, EstadoOperativo>> = {
  [EstadoPractica.INSCRITA]: 'inscrito',
  [EstadoPractica.DOCUMENTACION]: 'inscrito',
  [EstadoPractica.EN_VALIDACION]: 'inscrito',
  [EstadoPractica.ACTIVA]: 'en_practica',
  [EstadoPractica.FINALIZADA]: 'en_practica',
  [EstadoPractica.SUSPENDIDA]: 'en_practica',
  [EstadoPractica.CANCELADA]: 'anulado',
  [EstadoPractica.ANULADA]: 'anulado',
  [EstadoPractica.REPROBADA]: 'reprobado',
  [EstadoPractica.CERTIFICADA]: 'cerrado',
};
export const ETIQUETA_ESTADO_OPERATIVO: Readonly<Record<EstadoOperativo, string>> = {
  inscrito: 'Inscrito', en_practica: 'En práctica', anulado: 'Anulado', reprobado: 'Reprobado', cerrado: 'Cerrado',
};

export class CambioModalidadError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = 'CambioModalidadError';
  }
}

export const ESTADOS_TERMINALES_PRACTICA: readonly EstadoPractica[] = [
  EstadoPractica.CERTIFICADA, EstadoPractica.CANCELADA,
  EstadoPractica.ANULADA, EstadoPractica.REPROBADA,
];

/** Modalidades vigentes de práctica en la CUN. */
// Las modalidades y su matriz documental viven en `modalidad.entity.ts`: son
// un catálogo institucional con reglas propias, no una lista dentro de la
// entidad práctica. Se reexportan para no romper a quien ya las importaba.
export { ModalidadPractica };

export enum CicloAcademico {
  TECNICO = 'tecnico',
  TECNOLOGO = 'tecnologo',
  PROFESIONAL = 'profesional',
}

/** Señal de acompañamiento (M8): no es un estado, es un cálculo sobre la práctica. */
export enum SenalAcompanamiento {
  AL_DIA = 'al_dia',
  REQUIERE_ATENCION = 'requiere_atencion',
  EN_RIESGO = 'en_riesgo',
}

export type TipoRemuneracion = 'remunerada' | 'no_remunerada';

/**
 * Quién asume la afiliación a la ARL en ESTA práctica concreta, tal como se acordó al registrarla.
 *
 * No es el valor por defecto de la modalidad (`definicionModalidad(...).responsableArlPorDefecto`: una
 * sugerencia del catálogo, que puede ser «según cobertura») ni lo que diga el acta de iniciación (una fuente
 * documental independiente que lo confirma o lo contradice). `null` = no informado: prácticas anteriores a este
 * dato, que NO se rellenan derivándolo de la modalidad.
 */
export type ResponsableArlPractica = 'empresa' | 'cun';
export const RESPONSABLES_ARL_PRACTICA: readonly ResponsableArlPractica[] = ['empresa', 'cun'];

/**
 * Sugerencia de la modalidad para el formulario de registro. Solo propone: el usuario la confirma o la cambia, y
 * nunca se guarda sin que aparezca en el formulario. «Según cobertura» (convenio vigente) no se resuelve por
 * modalidad: no hay sugerencia.
 */
export function responsableArlSugerido(modalidad: ModalidadPractica): ResponsableArlPractica | null {
  const porDefecto = definicionModalidad(modalidad).responsableArlPorDefecto;
  return porDefecto === ResponsableArl.CUN ? 'cun' : porDefecto === ResponsableArl.EMPRESA ? 'empresa' : null;
}
export type OrigenRegistro = 'estudiante' | 'coordinacion';

/**
 * Datos de la vacante que el estudiante puede actualizar después del registro
 * (SGP, botón de edición). La modalidad y las fechas no están aquí a propósito:
 * el manual del estudiante las declara inmodificables una vez registradas.
 */
export interface DatosVacantePractica {
  area: string | null;
  cargo: string | null;
  tipoRemuneracion: TipoRemuneracion | null;
  salario: number | null;
  horario: string | null;
  jefeInmediatoNombre: string | null;
  jefeInmediatoCargo: string | null;
  jefeInmediatoCorreo: string | null;
  jefeInmediatoTelefono: string | null;
  ciudad: string | null;
  funcionesRelevantes: string | null;
}

/**
 * Escenario SINTÉTICO de capacitación docente (DT §12.3). `responsableId` es el docente dueño del grupo (`null` en los 20
 * escenarios base). Ausente en toda práctica real: su matriz de permisos no cambia.
 */
export interface CapacitacionDePractica {
  responsableId: string | null;
}

export interface DatosPractica extends DatosVacantePractica {
  id: string;
  /** Solo en escenarios de capacitación; lo adjunta el repositorio al leer. */
  capacitacion?: CapacitacionDePractica | null;
  /** Consecutivo del Formulario Único de Registro; lo asigna la base. */
  numeroFur: number | null;
  estudianteId: string;
  programaId: string;
  escuelaId: string;
  regional: string | null;
  asignatura: string | null;
  ciclo: CicloAcademico;
  periodoAcademico: string;
  modalidad: ModalidadPractica;
  estado: EstadoPractica;
  tutorId: string | null;
  /** Empresa habilitada en SIPRA, cuando el NIT coincide con una. */
  empresaId: string | null;
  /** Lo que el estudiante escribió en el FUR; el identificador puede ser alfanumérico. */
  empresaRazonSocial: string | null;
  empresaNit: string | null;
  fechaInicio: Date | null;
  fechaFin: Date | null;
  horasRegistradas: number | null;
  arlVerificada: boolean;
  arlFechaAfiliacion: Date | null;
  /** Quién asume la ARL en esta práctica (acuerdo al registrarla). `null` en registros históricos. */
  responsableArlPractica: ResponsableArlPractica | null;
  terminosAceptadosEn: Date | null;
  registradaPor: OrigenRegistro;
  /** Calificación docente de 0,0 a 5,0; la mínima aprobatoria es 3,0. */
  nota: number | null;
  cerradaEn: Date | null;
  ultimaActividad: Date;
  creadaEn: Date;
  actualizadaEn: Date;
}

/** Escala del SGP: de 0,0 a 5,0; aprueba desde 3,0. Regla institucional, no parámetro. */
export const NOTA_MINIMA_APROBACION = 3.0;

export class CalificacionInvalidaError extends Error {
  constructor(motivo: string) {
    super(`Calificación no válida: ${motivo}`);
    this.name = 'CalificacionInvalidaError';
  }
}

export class CierreNoPermitidoError extends Error {
  constructor(motivo: string) {
    super(`No es posible cerrar la práctica: ${motivo}`);
    this.name = 'CierreNoPermitidoError';
  }
}

export class FechasPracticaInvalidasError extends Error {
  constructor(motivo: string) {
    super(`Fechas no válidas: ${motivo}`);
    this.name = 'FechasPracticaInvalidasError';
  }
}

export class TransicionInvalidaError extends Error {
  constructor(desde: EstadoPractica, hacia: EstadoPractica, motivo?: string) {
    super(
      `Transición no permitida: ${desde} → ${hacia}${motivo ? `. ${motivo}` : ''}`,
    );
    this.name = 'TransicionInvalidaError';
  }
}

/**
 * Compuerta del responsable de la ARL: una práctica no AVANZA (inscrita → documentación → en validación → activa) mientras
 * no se haya indicado quién asume la ARL. La BD admite `null` para registros históricos o incompletos, pero la práctica no
 * avanza con ese vacío, y NUNCA se infiere de la modalidad. Vive en el dominio: ninguna pantalla ni rol la omite.
 */
export class ResponsableArlNoDefinidoError extends Error {
  constructor() {
    super('Debes indicar quién asume la ARL antes de continuar.');
    this.name = 'ResponsableArlNoDefinidoError';
  }
}

/** Avances hacia adelante que exigen el responsable de la ARL. Volver atrás o reanudar una suspendida no. */
const AVANCES_CON_RESPONSABLE_ARL: readonly (readonly [EstadoPractica, EstadoPractica])[] = [
  [EstadoPractica.INSCRITA, EstadoPractica.DOCUMENTACION],
  [EstadoPractica.DOCUMENTACION, EstadoPractica.EN_VALIDACION],
  [EstadoPractica.EN_VALIDACION, EstadoPractica.ACTIVA],
];

export class CompuertaArlError extends Error {
  constructor(motivo: string) {
    super(`Compuerta de afiliación a ARL: ${motivo}`);
    this.name = 'CompuertaArlError';
  }
}

/**
 * Grafo de transiciones permitidas. Ninguna configuración puede ampliarlo:
 * está codificado en el dominio, no parametrizado.
 */
const TRANSICIONES: Readonly<Record<EstadoPractica, readonly EstadoPractica[]>> = {
  [EstadoPractica.INSCRITA]: [
    EstadoPractica.DOCUMENTACION,
    EstadoPractica.FINALIZADA, // solo vía homologación por experiencia laboral aprobada
    EstadoPractica.CANCELADA,
    EstadoPractica.ANULADA,
    EstadoPractica.REPROBADA,
  ],
  [EstadoPractica.DOCUMENTACION]: [
    EstadoPractica.EN_VALIDACION,
    EstadoPractica.CANCELADA,
    EstadoPractica.ANULADA,
    EstadoPractica.REPROBADA,
  ],
  [EstadoPractica.EN_VALIDACION]: [
    EstadoPractica.ACTIVA, // bloqueado por la compuerta ARL
    EstadoPractica.DOCUMENTACION,
    EstadoPractica.CANCELADA,
    EstadoPractica.ANULADA,
    EstadoPractica.REPROBADA,
  ],
  [EstadoPractica.ACTIVA]: [
    EstadoPractica.FINALIZADA, EstadoPractica.SUSPENDIDA, EstadoPractica.REPROBADA,
  ],
  [EstadoPractica.FINALIZADA]: [EstadoPractica.CERTIFICADA, EstadoPractica.REPROBADA],
  [EstadoPractica.CERTIFICADA]: [],
  [EstadoPractica.SUSPENDIDA]: [
    EstadoPractica.ACTIVA, EstadoPractica.CANCELADA, EstadoPractica.REPROBADA,
  ],
  [EstadoPractica.CANCELADA]: [],
  // Anulada y reprobada son finales: el SGP habilita un registro nuevo, no
  // reabre el anterior.
  [EstadoPractica.ANULADA]: [],
  [EstadoPractica.REPROBADA]: [],
};

/** Estados desde los que la ADMINISTRACIÓN puede retroceder a «Inscrito» (En práctica, Reprobado, Cerrado). */
export const ESTADOS_RETROCEDEN_A_INSCRITA: readonly EstadoPractica[] = [
  EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA, EstadoPractica.SUSPENDIDA, EstadoPractica.REPROBADA, EstadoPractica.CERTIFICADA,
];

/** Modelo de negocio puro: sin decoradores de ORM ni dependencias de framework. */
export class Practica {
  private constructor(private datos: DatosPractica) {}

  static desde(datos: DatosPractica): Practica {
    return new Practica({ ...datos });
  }

  get id(): string { return this.datos.id; }
  get estado(): EstadoPractica { return this.datos.estado; }
  get estudianteId(): string { return this.datos.estudianteId; }
  get escuelaId(): string { return this.datos.escuelaId; }
  get tutorId(): string | null { return this.datos.tutorId; }
  get empresaId(): string | null { return this.datos.empresaId; }
  get modalidad(): ModalidadPractica { return this.datos.modalidad; }
  get fechaInicio(): Date | null { return this.datos.fechaInicio; }
  get arlVerificada(): boolean { return this.datos.arlVerificada; }
  get responsableArlPractica(): ResponsableArlPractica | null { return this.datos.responsableArlPractica; }
  get periodoAcademico(): string { return this.datos.periodoAcademico; }
  get ciclo(): CicloAcademico { return this.datos.ciclo; }
  get programaId(): string { return this.datos.programaId; }
  get numeroFur(): number | null { return this.datos.numeroFur; }
  get nota(): number | null { return this.datos.nota; }
  get esTerminal(): boolean { return ESTADOS_TERMINALES_PRACTICA.includes(this.datos.estado); }

  instantanea(): DatosPractica { return { ...this.datos }; }

  puedeTransicionarA(destino: EstadoPractica): boolean {
    return TRANSICIONES[this.datos.estado].includes(destino);
  }

  /**
   * Compuerta de la ARL (M5, Decreto 055 de 2015).
   * Ninguna práctica pasa a `activa` sin afiliación vigente con fecha ANTERIOR
   * al inicio. La verificación vive en el dominio: no hay bandera de
   * configuración ni rol que la omita.
   */
  verificarCompuertaArl(): void {
    // Donde el estudiante ya está vinculado laboralmente no hay colocación
    // nueva que afiliar: su cobertura proviene de esa relación.
    if (SIN_AFILIACION_NUEVA.includes(this.datos.modalidad)) return;
    if (!this.datos.arlVerificada) {
      throw new CompuertaArlError('no hay afiliación verificada para esta práctica');
    }
    if (!this.datos.arlFechaAfiliacion) {
      throw new CompuertaArlError('la afiliación no registra fecha');
    }
    if (!this.datos.fechaInicio) {
      throw new CompuertaArlError('la práctica no registra fecha de inicio');
    }
    const afiliacion = truncarDia(this.datos.arlFechaAfiliacion);
    const inicio = truncarDia(this.datos.fechaInicio);
    if (afiliacion >= inicio) {
      throw new CompuertaArlError(
        'la afiliación debe ser anterior a la fecha de inicio (no el mismo día)',
      );
    }
  }

  transicionarA(destino: EstadoPractica, ahora: Date = new Date()): void {
    if (!this.puedeTransicionarA(destino)) {
      throw new TransicionInvalidaError(this.datos.estado, destino);
    }
    if (
      destino === EstadoPractica.FINALIZADA &&
      this.datos.estado === EstadoPractica.INSCRITA &&
      !SIN_AFILIACION_NUEVA.includes(this.datos.modalidad)
    ) {
      throw new TransicionInvalidaError(
        this.datos.estado,
        destino,
        'solo la homologación por experiencia laboral aterriza en finalizada desde inscrita',
      );
    }
    this.exigirResponsableArlParaAvanzar(destino);
    if (destino === EstadoPractica.ACTIVA && this.datos.estado === EstadoPractica.EN_VALIDACION) {
      this.verificarCompuertaArl();
    }
    this.datos.estado = destino;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /**
   * Una práctica sin responsable de la ARL definido no avanza. Las modalidades sin colocación nueva (validación de experiencia,
   * combinación de funciones) no tienen afiliación que asignar: la cobertura viene del empleo vigente.
   */
  private exigirResponsableArlParaAvanzar(destino: EstadoPractica): void {
    const avanza = AVANCES_CON_RESPONSABLE_ARL.some(([desde, hacia]) => desde === this.datos.estado && hacia === destino);
    if (!avanza || SIN_AFILIACION_NUEVA.includes(this.datos.modalidad)) return;
    if (this.datos.responsableArlPractica === null) throw new ResponsableArlNoDefinidoError();
  }

  registrarAfiliacionArl(fechaAfiliacion: Date, ahora: Date = new Date()): void {
    this.datos.arlVerificada = true;
    this.datos.arlFechaAfiliacion = fechaAfiliacion;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /**
   * Cambia quién asume la ARL. No hay un camino desde un documento: el acta de iniciación solo confirma o contradice
   * este valor, jamás lo establece. Quién puede llamarlo lo decide el caso de uso.
   */
  definirResponsableArl(valor: ResponsableArlPractica, ahora: Date = new Date()): void {
    if (this.esTerminal) throw new Error('La práctica ya cerró: sus datos no se modifican');
    if (!RESPONSABLES_ARL_PRACTICA.includes(valor)) throw new Error('Responsable de la ARL no válido');
    this.datos.responsableArlPractica = valor;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  registrarHoras(horas: number, ahora: Date = new Date()): void {
    if (horas < 0) throw new Error('Las horas registradas no pueden ser negativas');
    this.datos.horasRegistradas = horas;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  get estadoOperativo(): EstadoOperativo { return ESTADO_OPERATIVO[this.datos.estado]; }

  /**
   * G5 · Pasos TÉCNICOS (legítimos en la máquina de estados) para llevar la práctica a un estado operativo.
   * No hay atajos: cada paso se aplica con `transicionarA`, que exige el responsable de la ARL y la compuerta ARL.
   *  · «En práctica»: desde Inscrito recorre documentación → validación → activa; desde suspendida, reanuda.
   *  · «Anulado»: anulada (o cancelada desde suspendida, el único cierre administrativo que admite ese estado).
   *  · «Reprobado»: reprobada, donde la máquina lo admite.
   *  · «Inscrito»: no hay retroceso (devolver una práctica avanzada a Inscrito destruiría proceso).
   *  · «Cerrado»: no se resuelve aquí; usa el flujo de cierre (nota y condiciones), nunca escribe certificada.
   * `null` = no hay camino.
   */
  rutaHaciaEstadoOperativo(destino: EstadoOperativo): EstadoPractica[] | null {
    const e = this.datos.estado;
    if (ESTADO_OPERATIVO[e] === destino) return null;
    switch (destino) {
      case 'en_practica':
        if (e === EstadoPractica.INSCRITA) return [EstadoPractica.DOCUMENTACION, EstadoPractica.EN_VALIDACION, EstadoPractica.ACTIVA];
        if (e === EstadoPractica.DOCUMENTACION) return [EstadoPractica.EN_VALIDACION, EstadoPractica.ACTIVA];
        if (e === EstadoPractica.EN_VALIDACION || e === EstadoPractica.SUSPENDIDA) return [EstadoPractica.ACTIVA];
        return null;
      case 'anulado':
        if (this.puedeTransicionarA(EstadoPractica.ANULADA)) return [EstadoPractica.ANULADA];
        if (this.puedeTransicionarA(EstadoPractica.CANCELADA)) return [EstadoPractica.CANCELADA];
        return null;
      case 'reprobado':
        return this.puedeTransicionarA(EstadoPractica.REPROBADA) ? [EstadoPractica.REPROBADA] : null;
      case 'inscrito':
      case 'cerrado':
        return null;
    }
  }

  /** Aplica la ruta paso a paso; si un paso falla (ARL, responsable, transición), lanza y nada queda a medias en memoria del llamador. */
  aplicarRuta(pasos: readonly EstadoPractica[], ahora: Date = new Date()): void {
    for (const paso of pasos) this.transicionarA(paso, ahora);
  }

  /**
   * G5 · Cambio de modalidad (solo coordinación y analista, con justificación; lo decide el caso de uso).
   * Solo con la práctica abierta. No toca el responsable de la ARL (no se infiere: lo revisa una persona),
   * ni documentos ni decisiones; las obligaciones las recalcula el caso de uso.
   */
  cambiarModalidad(nueva: ModalidadPractica, ahora: Date = new Date()): void {
    if (this.esTerminal) throw new CambioModalidadError('La práctica ya cerró: su modalidad no se modifica');
    definicionModalidad(nueva);
    this.datos.modalidad = nueva;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /**
   * Edición posterior al registro (SGP, botón de lápiz): solo los datos de la
   * vacante. La modalidad y las fechas no se tocan por aquí; no hay método que
   * lo permita.
   */
  actualizarVacante(cambios: Partial<DatosVacantePractica>, ahora: Date = new Date()): void {
    if (this.esTerminal) {
      throw new Error('La práctica ya cerró: sus datos no se modifican');
    }
    const claves: (keyof DatosVacantePractica)[] = [
      'area', 'cargo', 'tipoRemuneracion', 'salario', 'horario', 'jefeInmediatoNombre',
      'jefeInmediatoCargo', 'jefeInmediatoCorreo', 'jefeInmediatoTelefono', 'ciudad',
      'funcionesRelevantes',
    ];
    for (const clave of claves) {
      if (cambios[clave] !== undefined) {
        (this.datos as unknown as Record<string, unknown>)[clave] = cambios[clave];
      }
    }
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /**
   * Calificación docente del SGP: escala de 0,0 a 5,0 con un decimal. Solo
   * mientras la práctica está en curso («En práctica»); la nota puede
   * corregirse hasta el cierre y después queda fija.
   */
  calificar(nota: number, ahora: Date = new Date()): void {
    if (![EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA].includes(this.datos.estado)) {
      throw new CalificacionInvalidaError('la práctica no está en curso');
    }
    if (!Number.isFinite(nota) || nota < 0 || nota > 5) {
      throw new CalificacionInvalidaError('la nota va de 0,0 a 5,0');
    }
    if (Math.round(nota * 10) !== nota * 10) {
      throw new CalificacionInvalidaError('la nota admite un solo decimal');
    }
    this.datos.nota = nota;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  get aprobada(): boolean | null {
    return this.datos.nota === null ? null : this.datos.nota >= NOTA_MINIMA_APROBACION;
  }

  /**
   * Cierre del SGP: «En práctica» → «Cerrado» con nota aprobatoria, o
   * «Reprueba» si no la alcanza. Las condiciones documentales y el «Evalúa tu
   * proceso» las comprueba el caso de uso; aquí se exige la nota y el estado.
   */
  cerrar(ahora: Date = new Date()): EstadoPractica.CERTIFICADA | EstadoPractica.REPROBADA {
    if (this.datos.nota === null) throw new CierreNoPermitidoError('no hay calificación registrada');
    if (![EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA].includes(this.datos.estado)) {
      throw new CierreNoPermitidoError('la práctica no está en curso');
    }
    const destino = this.datos.nota >= NOTA_MINIMA_APROBACION
      ? EstadoPractica.CERTIFICADA
      : EstadoPractica.REPROBADA;
    if (destino === EstadoPractica.CERTIFICADA && this.datos.estado === EstadoPractica.ACTIVA) {
      this.transicionarA(EstadoPractica.FINALIZADA, ahora);
    }
    this.transicionarA(destino, ahora);
    this.datos.cerradaEn = ahora;
    return destino;
  }

  // ── Gobierno ampliado (validación con usuarios, dic. 2026) ─────────────────
  // Quién puede llamar cada método lo decide el caso de uso (rol.vo); aquí viven las reglas de INTEGRIDAD.

  /**
   * Retroceso administrativo a «Inscrito» desde «En práctica», «Reprobado» o «Cerrado». No borra nada: documentos,
   * obligaciones, bitácora, nota y ARL se conservan; solo se reabre el ciclo (y se limpia la fecha de cierre, porque
   * deja de estar cerrada). Desde «Anulado» no hay retroceso: el SGP habilita un registro nuevo.
   */
  retrocederAInscrita(ahora: Date = new Date()): void {
    if (!ESTADOS_RETROCEDEN_A_INSCRITA.includes(this.datos.estado)) {
      throw new TransicionInvalidaError(this.datos.estado, EstadoPractica.INSCRITA,
        'solo se retrocede a «Inscrito» desde «En práctica», «Reprobado» o «Cerrado»');
    }
    this.datos.estado = EstadoPractica.INSCRITA;
    this.datos.cerradaEn = null;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /**
   * Corrección de fechas. Reglas: ambas presentes, inicio anterior o igual al fin. Si la práctica está ACTIVA, la
   * compuerta ARL se vuelve a exigir con las fechas nuevas (afiliación ANTERIOR al inicio, como el CHECK de la base):
   * corregir fechas nunca deja una práctica activa sin cobertura válida. Si la regla falla, nada cambia.
   */
  corregirFechas(inicio: Date, fin: Date, ahora: Date = new Date()): void {
    if (!(inicio instanceof Date) || Number.isNaN(inicio.getTime()) || !(fin instanceof Date) || Number.isNaN(fin.getTime())) {
      throw new FechasPracticaInvalidasError('las fechas de inicio y de finalización son obligatorias');
    }
    if (truncarDia(fin) < truncarDia(inicio)) {
      throw new FechasPracticaInvalidasError('la fecha de finalización no puede ser anterior a la de inicio');
    }
    const previas = { inicio: this.datos.fechaInicio, fin: this.datos.fechaFin };
    this.datos.fechaInicio = inicio;
    this.datos.fechaFin = fin;
    if (this.datos.estado === EstadoPractica.ACTIVA) {
      try {
        this.verificarCompuertaArl();
      } catch (error) {
        this.datos.fechaInicio = previas.inicio;
        this.datos.fechaFin = previas.fin;
        throw error;
      }
    }
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /** Cambio de periodo académico. Que exista, que oferte la modalidad y que no duplique el registro lo valida el caso de uso. */
  cambiarPeriodo(codigo: string, ahora: Date = new Date()): void {
    const limpio = (codigo ?? '').trim();
    if (!limpio) throw new Error('El periodo académico es obligatorio');
    this.datos.periodoAcademico = limpio;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /**
   * Organización receptora del FUR: razón social e identificación (texto, como en el registro) y el vínculo con una
   * empresa HABILITADA si la identificación corresponde (lo resuelve el caso de uso, con la misma regla del registro).
   */
  cambiarEmpresa(datos: { razonSocial: string; nit: string; empresaId: string | null }, ahora: Date = new Date()): void {
    const razonSocial = (datos.razonSocial ?? '').trim();
    const nit = (datos.nit ?? '').trim();
    if (!razonSocial || !nit) throw new Error('La razón social y la identificación de la empresa son obligatorias');
    this.datos.empresaRazonSocial = razonSocial;
    this.datos.empresaNit = nit;
    this.datos.empresaId = datos.empresaId;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  /**
   * Corrección administrativa de la nota, también con la práctica ya cerrada. La nota debe ser COHERENTE con el
   * estado: «Cerrado» exige nota aprobatoria y «Reprobado» una nota que no apruebe (si no, primero se cambia el
   * estado). En curso, aplica la regla ordinaria de `calificar`. En otros estados la nota no aplica.
   */
  corregirNota(nota: number, ahora: Date = new Date()): void {
    if (!Number.isFinite(nota) || nota < 0 || nota > 5) throw new CalificacionInvalidaError('la nota va de 0,0 a 5,0');
    if (Math.round(nota * 10) !== nota * 10) throw new CalificacionInvalidaError('la nota admite un solo decimal');
    const e = this.datos.estado;
    if (e === EstadoPractica.CERTIFICADA && nota < NOTA_MINIMA_APROBACION) {
      throw new CalificacionInvalidaError('una práctica «Cerrado» exige nota aprobatoria (desde 3,0); para reprobarla cambie su estado');
    }
    if (e === EstadoPractica.REPROBADA && nota >= NOTA_MINIMA_APROBACION) {
      throw new CalificacionInvalidaError('una práctica «Reprobado» no puede tener nota aprobatoria; retrocédala y ciérrela de nuevo');
    }
    if (![EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA, EstadoPractica.CERTIFICADA, EstadoPractica.REPROBADA].includes(e)) {
      throw new CalificacionInvalidaError('la nota se registra con la práctica en curso o cerrada');
    }
    this.datos.nota = nota;
    this.datos.actualizadaEn = ahora;
    this.datos.ultimaActividad = ahora;
  }

  asignarTutor(tutorId: string, ahora: Date = new Date()): void {
    this.datos.tutorId = tutorId;
    this.datos.actualizadaEn = ahora;
  }

  tocar(ahora: Date = new Date()): void {
    this.datos.ultimaActividad = ahora;
  }

  /** ¿Este actor puede ver el expediente? Se evalúa en el servidor, siempre. */
  visiblePara(actor: { id: string; rol: Rol; escuelas: readonly string[]; empresaId: string | null }): boolean {
    switch (actor.rol) {
      case Rol.ESTUDIANTE:
        return actor.id === this.datos.estudianteId;
      case Rol.EMPRESA:
        return actor.empresaId !== null && actor.empresaId === this.datos.empresaId;
      case Rol.TUTOR:
        // Capacitación: aislada por docente aunque compartan escuela — el dueño del grupo o el tutor que asignó
        // administración (E02). Las prácticas reales conservan la regla de siempre.
        if (this.datos.capacitacion) return actor.id === this.datos.capacitacion.responsableId || actor.id === this.datos.tutorId;
        return actor.id === this.datos.tutorId || actor.escuelas.includes(this.datos.escuelaId);
      case Rol.COORDINADOR:
      case Rol.ANALISTA:
        // Sin escuelas asignadas es el Área de Prácticas: alcance institucional.
        return actor.escuelas.length === 0 || actor.escuelas.includes(this.datos.escuelaId);
      case Rol.DIRECTOR:
        // Gobierno operativo: alcance institucional, sin importar escuelas guardadas.
        return true;
      case Rol.ADMINISTRADOR:
      case Rol.EXTENSION:
      case Rol.AUXILIAR:
        return true;
    }
  }
}

export function truncarDia(fecha: Date): number {
  return Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate());
}
