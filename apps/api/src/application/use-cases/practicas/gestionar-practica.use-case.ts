import {
  BadRequestException, ForbiddenException, HttpException, Inject, Injectable, NotFoundException, Optional,
} from '@nestjs/common';
import { ParametrosUseCase } from '../administracion/parametros.use-case';
import { randomUUID } from 'node:crypto';
import {
  CompuertaArlError, DatosPractica, ESTADOS_OPERATIVOS, ESTADOS_RETROCEDEN_A_INSCRITA, ETIQUETA_ESTADO_OPERATIVO, EstadoOperativo,
  EstadoPractica, FechasPracticaInvalidasError, ModalidadPractica, Practica, ResponsableArlNoDefinidoError, SenalAcompanamiento,
  TransicionInvalidaError, responsableArlSugerido,
} from '../../../domain/entities/practica.entity';
import { definicionModalidad } from '../../../domain/entities/modalidad.entity';
import { ModalidadNoOfertadaError } from '../../../domain/entities/periodo.entity';
import { AccionAuditada } from '../../../domain/entities/auditoria.entity';
import { ETIQUETA_ROL } from '../../dtos/usuario.dto';
import { EntradaHistorial, proyectarHistorial, usuariosCitados } from './historial-practica';
import { EstadoObligacion, TipoObligacion } from '../../../domain/entities/obligacion.entity';
import {
  AUDITORIA_REPOSITORY, AuditoriaRepositoryPort, DOCUMENTO_REPOSITORY, DocumentoRepositoryPort,
  EMPRESA_REPOSITORY, EmpresaRepositoryPort, FiltroPracticas, OBLIGACION_REPOSITORY,
  ObligacionRepositoryPort, PERIODO_REPOSITORY, PRACTICA_REPOSITORY, PeriodoRepositoryPort, PracticaRepositoryPort, USUARIO_REPOSITORY,
  UsuarioRepositoryPort,
} from '../../../domain/ports/out/repositorios.port';
import {
  AcompanamientoDomainService,
} from '../../../domain/services/acompanamiento.domain-service';
import {
  ObligacionesDomainService,
} from '../../../domain/services/obligaciones.domain-service';
import {
  ROLES_EMITEN_CARTA, ROLES_VEN_HISTORIAL_PRACTICA, Rol, esCoordinacionOperativa, escuelasDeCoordinacion, Permiso, puedeCambiarEstadoPractica, puedeCorregirFechasPractica, puedeGobernarPracticaAmpliamente,
  puedeModificarPractica,
} from '../../../domain/value-objects/rol.vo';
import { Nit } from '../../../domain/value-objects/nit.vo';
import {
  ActualizarVacanteDto, CambiarEstadoOperativoDto, CrearPracticaDto, DestinoOperativoDto, GobiernoPracticaDto, ModificarPracticaDto,
  CapacitacionPracticaDto, PracticaRespuestaDto,
} from '../../dtos/practica.dto';
import { CAPACITACION_LECTURA, CapacitacionLecturaPort, MarcaCapacitacion } from '../../../domain/ports/out/capacitacion.port';
import { ConflictException } from '@nestjs/common';
import { BitacoraUseCase } from './bitacora.use-case';
import { CorregirDatosPracticaDto, CorreccionDatosPracticaRespuestaDto } from '../../dtos/acta-iniciacion.dto';
import { TipoDocumento } from '../../../domain/entities/documento.entity';
import { JUSTIFICACION_MINIMA } from '../../../domain/services/justificacion-decision';
import { ValidacionActaUseCase } from '../documentos/validacion-acta.use-case';
import { proyectarPracticaPara } from './proyeccion-practica';
import { AvanceDocumentalDomainService } from '../../../domain/services/avance-documental.domain-service';
import { EQUIVALENCIA_SGP } from '../../../domain/entities/practica.entity';
import { CargueEstudianteService } from '../documentos/cargue-estudiante.service';

export interface Actor {
  id: string;
  correo: string;
  rol: Rol;
  /** consulta | escritura. Lo decide el token; la guardia global cierra las escrituras. */
  permiso: Permiso;
  escuelas: readonly string[];
  empresaId: string | null;
  ip?: string | null;
  agenteUsuario?: string | null;
}

const ETIQUETA_CAMPO: Readonly<Record<string, string>> = {
  area: 'área', cargo: 'cargo', tipoRemuneracion: 'remuneración', salario: 'salario', horario: 'horario',
  jefeInmediatoNombre: 'jefe inmediato', jefeInmediatoCargo: 'cargo del jefe', jefeInmediatoCorreo: 'correo del jefe',
  jefeInmediatoTelefono: 'teléfono del jefe', ciudad: 'ciudad', funcionesRelevantes: 'funciones', responsableArl: 'responsable de la ARL',
  modalidad: 'modalidad', fechaInicio: 'fecha de inicio', fechaFin: 'fecha de finalización', periodoAcademico: 'periodo',
  empresaRazonSocial: 'empresa', empresaNit: 'identificación de la empresa', tutorId: 'docente facilitador',
  horasRegistradas: 'horas', nota: 'nota',
};

// ── Gobierno de la práctica: registro de campos editables (permiso por campo; matriz en rol.vo.ts) ──
type GrupoCampo = 'fechas' | 'datos' | 'amplia';
const CAMPOS_VACANTE = [
  'area', 'cargo', 'tipoRemuneracion', 'salario', 'horario', 'jefeInmediatoNombre', 'jefeInmediatoCargo',
  'jefeInmediatoCorreo', 'jefeInmediatoTelefono', 'ciudad', 'funcionesRelevantes',
] as const;
const GRUPO_CAMPO: Readonly<Record<string, GrupoCampo>> = {
  ...Object.fromEntries(CAMPOS_VACANTE.map((c) => [c, 'datos' as const])),
  responsableArl: 'datos', modalidad: 'datos',
  fechaInicio: 'fechas', fechaFin: 'fechas',
  periodoAcademico: 'amplia', empresaRazonSocial: 'amplia', empresaNit: 'amplia', tutorId: 'amplia', horasRegistradas: 'amplia', nota: 'amplia',
};
/** Con la práctica terminada no se tocan: exigen retrocederla antes (reconcilian obligaciones y el acta). */
const SOLO_CON_PRACTICA_ABIERTA: ReadonlySet<string> = new Set<string>([...CAMPOS_VACANTE, 'responsableArl', 'modalidad']);
/** Datos personales: la auditoría registra QUE cambiaron, nunca el valor (CLAUDE.md: ningún dato personal en auditoría). */
export const CAMPOS_PERSONALES_PRACTICA: ReadonlySet<string> = new Set(['jefeInmediatoNombre', 'jefeInmediatoCorreo', 'jefeInmediatoTelefono', 'salario']);

/** Permisos de gobierno sobre UNA práctica (matriz en `rol.vo.ts`; el docente, solo si es el asignado). */
export function permisosGobiernoDe(practica: Practica, actor: Actor): { estado: boolean; fechas: boolean; datos: boolean; amplia: boolean } {
  const asignado = actor.rol !== Rol.TUTOR || practica.tutorId === actor.id;
  return {
    estado: puedeCambiarEstadoPractica(actor) && asignado,
    fechas: puedeCorregirFechasPractica(actor) && asignado,
    datos: puedeModificarPractica(actor),
    amplia: puedeGobernarPracticaAmpliamente(actor),
  };
}

/**
 * Atajos de la interfaz (listado y encabezado del expediente). Derivan de la MISMA matriz que autoriza cada ruta;
 * la API vuelve a exigir todo. «Editar»: algún grupo editable (con la práctica terminada, solo administración).
 */
export function accionesPracticaPara(practica: Practica, actor: Actor): { cambiarEstado: boolean; editar: boolean; carta: boolean; historial: boolean } {
  const p = permisosGobiernoDe(practica, actor);
  return {
    cambiarEstado: p.estado,
    editar: practica.esTerminal ? p.amplia : p.fechas || p.datos || p.amplia,
    carta: ROLES_EMITEN_CARTA.includes(actor.rol),
    historial: ROLES_VEN_HISTORIAL_PRACTICA.includes(actor.rol) && (actor.rol !== Rol.TUTOR || practica.tutorId === actor.id),
  };
}

function campoPermitido(grupo: GrupoCampo, actor: Actor): boolean {
  if (grupo === 'fechas') return puedeCorregirFechasPractica(actor);
  if (grupo === 'datos') return puedeModificarPractica(actor);
  return puedeGobernarPracticaAmpliamente(actor);
}

/** Destinos que el PERFIL no puede pedir (independiente del estado de la práctica). `null` = el perfil puede. */
export function destinoVetadoPorRol(actor: { rol: Rol }, destino: EstadoOperativo): string | null {
  if (destino === 'inscrito' && !puedeGobernarPracticaAmpliamente(actor)) return 'Solo administración retrocede una práctica a «Inscrito».';
  if (destino === 'anulado' && !puedeModificarPractica(actor)) return 'El docente facilitador no anula prácticas: lo hacen coordinación, analista o administración.';
  return null;
}

/** Cambios para la auditoría: valor anterior y nuevo, salvo datos personales (solo el hecho). */
export function cambiosParaAuditoria(cambios: Record<string, { de: unknown; a: unknown }>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(cambios).map(([campo, c]) => [campo, CAMPOS_PERSONALES_PRACTICA.has(campo) ? { datoPersonal: true } : c]));
}

function diaDesdeTexto(texto: string): Date {
  const fecha = new Date(`${String(texto).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(fecha.getTime())) throw new BadRequestException('Fecha no válida (formato AAAA-MM-DD)');
  return fecha;
}
const diaIso = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const mismoDia = (a: Date | null, b: Date | null): boolean => diaIso(a) === diaIso(b);

/**
 * Capacitación docente (§12.3): filtros del listado. El docente responsable, el escenario y las generaciones retiradas
 * revelan el ejercicio o pertenecen a la operación de la capacitación: solo administración. Los demás perfiles pueden
 * pedir «solo capacitación» o «sin capacitación»; el alcance (`aplicarAlcance`) se aplica igual después.
 */
export function filtroCapacitacionPara(filtro: FiltroPracticas, actor: Pick<Actor, 'rol'>): FiltroPracticas {
  if (actor.rol === Rol.ADMINISTRADOR) return filtro;
  return {
    ...filtro, capacitacionDocenteId: undefined, capacitacionEscenario: undefined,
    capacitacion: filtro.capacitacion === 'retiradas' ? undefined : filtro.capacitacion,
  };
}

const ROLES_VEN_ETIQUETA_CAPACITACION: readonly Rol[] = [
  Rol.TUTOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.DIRECTOR, Rol.ADMINISTRADOR, Rol.EXTENSION, Rol.AUXILIAR,
];

/** Etiqueta discreta para los perfiles internos; grupo, docente y escenario solo para administración. */
export function capacitacionPara(marca: MarcaCapacitacion | null, rol: Rol): CapacitacionPracticaDto | null {
  if (!marca || !ROLES_VEN_ETIQUETA_CAPACITACION.includes(rol)) return null;
  if (rol !== Rol.ADMINISTRADOR) return { etiqueta: 'Capacitación' };
  return {
    etiqueta: 'Capacitación', grupo: marca.grupo === null ? null : `G${String(marca.grupo).padStart(3, '0')}`,
    docenteId: marca.docenteId, docenteNombre: marca.docenteNombre, escenario: marca.escenario,
    escenarioTitulo: marca.escenarioTitulo, vigente: marca.vigente,
  };
}

@Injectable()
export class GestionarPracticaUseCase {
  private readonly acompanamiento = new AcompanamientoDomainService();
  private readonly obligacionesDominio = new ObligacionesDomainService();
  private readonly avance = new AvanceDocumentalDomainService();

  constructor(
    @Inject(PRACTICA_REPOSITORY) private readonly practicas: PracticaRepositoryPort,
    @Inject(OBLIGACION_REPOSITORY) private readonly obligaciones: ObligacionRepositoryPort,
    @Inject(DOCUMENTO_REPOSITORY) private readonly documentos: DocumentoRepositoryPort,
    @Inject(EMPRESA_REPOSITORY) private readonly empresas: EmpresaRepositoryPort,
    @Inject(USUARIO_REPOSITORY) private readonly usuarios: UsuarioRepositoryPort,
    @Inject(AUDITORIA_REPOSITORY) private readonly auditoria: AuditoriaRepositoryPort,
    private readonly parametros: ParametrosUseCase,
    @Optional() private readonly validacionesActa?: ValidacionActaUseCase,
    @Optional() private readonly cargueEstudiante?: CargueEstudianteService,
    @Optional() @Inject(PERIODO_REPOSITORY) private readonly periodos?: PeriodoRepositoryPort,
    @Optional() private readonly bitacoraUc?: BitacoraUseCase,
    @Optional() @Inject(CAPACITACION_LECTURA) private readonly capacitacion?: CapacitacionLecturaPort,
  ) {}

  /** Crea la práctica y, con ella, sus obligaciones normativas (M5). */
  async crear(dto: CrearPracticaDto, actor: Actor): Promise<PracticaRespuestaDto> {
    const ahora = new Date();
    const datos: DatosPractica = {
      id: randomUUID(),
      numeroFur: null,
      estudianteId: dto.estudianteId,
      programaId: dto.programaId,
      escuelaId: dto.escuelaId,
      regional: null,
      asignatura: null,
      ciclo: dto.ciclo,
      periodoAcademico: dto.periodoAcademico,
      modalidad: dto.modalidad,
      estado: EstadoPractica.INSCRITA,
      tutorId: null,
      empresaId: dto.empresaId ?? null,
      empresaRazonSocial: null,
      empresaNit: null,
      area: null,
      cargo: dto.cargo ?? null,
      tipoRemuneracion: null,
      salario: null,
      horario: null,
      jefeInmediatoNombre: dto.jefeInmediatoNombre ?? null,
      jefeInmediatoCargo: null,
      jefeInmediatoCorreo: dto.jefeInmediatoCorreo ?? null,
      jefeInmediatoTelefono: null,
      ciudad: null,
      funcionesRelevantes: null,
      fechaInicio: dto.fechaInicio ? new Date(dto.fechaInicio) : null,
      fechaFin: dto.fechaFin ? new Date(dto.fechaFin) : null,
      horasRegistradas: null,
      arlVerificada: false,
      arlFechaAfiliacion: null,
      responsableArlPractica: null,
      terminosAceptadosEn: null,
      registradaPor: 'coordinacion',
      nota: null,
      cerradaEn: null,
      ultimaActividad: ahora,
      creadaEn: ahora,
      actualizadaEn: ahora,
    };

    if (dto.empresaId) {
      const empresa = await this.empresas.buscarPorId(dto.empresaId);
      if (!empresa?.habilitada) {
        throw new BadRequestException(
          'La empresa no está habilitada. Una práctica solo puede registrarse con empresa verificada.',
        );
      }
    }

    const practica = await this.practicas.guardar(datos);

    const plantillas = this.obligacionesDominio.plantillasPara(practica, ahora);
    await this.obligaciones.guardarLote(
      plantillas.map((p) =>
        ObligacionesDomainService.nuevaObligacion(randomUUID(), practica.id, p, ahora),
      ),
    );

    await this.registrarAuditoria(actor, AccionAuditada.TRANSICION_PRACTICA, practica.id, {
      destino: EstadoPractica.INSCRITA,
      obligacionesCreadas: plantillas.map((p) => p.tipo),
    });

    return this.presentar(practica, actor);
  }

  async listar(
    filtro: FiltroPracticas & {
      busqueda?: string;
      porcentajeCargadoMinimo?: number;
      porcentajeAprobadoMinimo?: number;
    },
    actor: Actor,
  ): Promise<PracticaRespuestaDto[]> {
    const { busqueda, porcentajeCargadoMinimo, porcentajeAprobadoMinimo, ...resto } = filtro;
    let filtroSeguro = this.aplicarAlcance(filtroCapacitacionPara(resto, actor), actor);

    // Búsqueda del SGP: documento, correo o nombre. Se resuelve a identidades
    // antes de consultar, así el alcance sigue aplicándose en la consulta.
    if (busqueda?.trim()) {
      const coincidencias = await this.usuarios.buscarTexto(busqueda.trim(), 50);
      const ids = coincidencias.filter((u) => u.rol === Rol.ESTUDIANTE).map((u) => u.id);
      if (ids.length === 0) return [];
      filtroSeguro = { ...filtroSeguro, estudianteIds: ids };
    }

    // Segunda barrera: la misma regla del expediente (`visiblePara`) sobre lo que devolvió la consulta.
    const practicas = (await this.practicas.listar(filtroSeguro)).filter((p) => p.visiblePara(actor));
    const marcas = await this.capacitacion?.porPracticas(practicas.map((p) => p.id)) ?? new Map<string, MarcaCapacitacion>();
    const respuestas = await Promise.all(practicas.map((p) => this.presentar(p, actor, marcas.get(p.id) ?? null)));
    return respuestas.filter((r) =>
      (porcentajeCargadoMinimo === undefined || r.avance.porcentajeCargado >= porcentajeCargadoMinimo) &&
      (porcentajeAprobadoMinimo === undefined || r.avance.porcentajeAprobado >= porcentajeAprobadoMinimo),
    );
  }

  /**
   * Edición posterior al registro (SGP, botón de lápiz): solo los datos de la
   * vacante. La modalidad y las fechas quedaron fijas al registrar.
   */
  /**
   * Motor interno de la edición de la vacante (ya sin ruta propia: la modificación posterior va por
   * `modificarPractica`, con justificación). Coordinación, analista y administración (0.68.0).
   */
  async actualizarVacante(id: string, dto: ActualizarVacanteDto, actor: Actor): Promise<PracticaRespuestaDto> {
    if (!puedeModificarPractica(actor)) {
      throw new ForbiddenException('Solo coordinación, analista o administración modifican la práctica registrada');
    }
    // Quién asume la ARL es un acuerdo que el acta de iniciación luego confirma o contradice: tras el registro solo
    // coordinación y administración lo cambian (el estudiante lo fija al registrar; cambiarlo después silenciaría una
    // discrepancia). Se comprueba antes de aplicar nada para no dejar una edición a medias.
    if (dto.responsableArl !== undefined && ![Rol.COORDINADOR, Rol.ANALISTA, Rol.ADMINISTRADOR].includes(actor.rol)) {
      throw new ForbiddenException('Solo coordinación o administración cambian quién asume la ARL de la práctica');
    }
    const practica = await this.exigirVisible(id, actor);
    // Con un acta de iniciación cargada, remuneración y responsable de la ARL gobiernan la comparación documental: ya no se
    // editan por aquí (ni siquiera coordinación). Se corrigen con la corrección controlada, con justificación y auditoría.
    if ((dto.tipoRemuneracion !== undefined || dto.responsableArl !== undefined) && await this.tieneActaCargada(id)) {
      if (![Rol.COORDINADOR, Rol.ANALISTA, Rol.ADMINISTRADOR].includes(actor.rol)) {
        throw new ForbiddenException('Con el acta de iniciación cargada, la remuneración y quién asume la ARL solo las corrige coordinación o administración, con justificación.');
      }
      throw new BadRequestException('Con el acta de iniciación cargada, la remuneración y quién asume la ARL se corrigen con la corrección controlada, que exige justificación.');
    }
    const arlAnterior = practica.responsableArlPractica;
    try {
      practica.actualizarVacante(dto);
      if (dto.responsableArl !== undefined && dto.responsableArl !== arlAnterior) practica.definirResponsableArl(dto.responsableArl);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
    const guardada = await this.practicas.guardar(practica.instantanea());
    await this.registrarAuditoria(actor, AccionAuditada.VACANTE_PRACTICA_ACTUALIZADA, id, {
      campos: Object.keys(dto).filter((k) => (dto as Record<string, unknown>)[k] !== undefined),
    });
    if (dto.responsableArl !== undefined && dto.responsableArl !== arlAnterior) {
      await this.registrarAuditoria(actor, AccionAuditada.RESPONSABLE_ARL_PRACTICA_ACTUALIZADO, id, {
        de: arlAnterior, a: dto.responsableArl,
      });
    }
    return this.presentar(guardada, actor);
  }

  private async tieneActaCargada(practicaId: string): Promise<boolean> {
    return (await this.documentos.listarPorPractica(practicaId)).some((d) => d.tipo === TipoDocumento.ACTA_INICIO);
  }

  /**
   * Corrección CONTROLADA de la remuneración y de quién asume la ARL: son los datos con los que se compara el acta de
   * iniciación. Solo coordinación y administración, con justificación y auditoría (valor anterior, nuevo, actor, motivo). No
   * modifica el acta ni una decisión ya tomada; si hay una validación sin decidir, su comparación se recalcula en una ronda
   * nueva; si ya estaba decidida, solo queda constancia de que los datos cambiaron después.
   */
  async corregirDatosGobernantes(id: string, dto: CorregirDatosPracticaDto, actor: Actor): Promise<CorreccionDatosPracticaRespuestaDto> {
    if (!puedeModificarPractica(actor)) {
      throw new ForbiddenException('Solo coordinación, analista o administración corrigen estos datos de la práctica');
    }
    const justificacion = (dto.justificacion ?? '').trim();
    if (justificacion.length < JUSTIFICACION_MINIMA) {
      throw new BadRequestException(`La corrección exige una justificación (al menos ${JUSTIFICACION_MINIMA} caracteres)`);
    }
    const practica = await this.exigirVisible(id, actor);
    const antes = practica.instantanea();
    const cambios: { remuneracion?: { de: string | null; a: string }; responsableArl?: { de: string | null; a: string } } = {};
    try {
      if (dto.tipoRemuneracion !== undefined && dto.tipoRemuneracion !== antes.tipoRemuneracion) {
        practica.actualizarVacante({
          tipoRemuneracion: dto.tipoRemuneracion, ...(dto.tipoRemuneracion === 'no_remunerada' ? { salario: null } : {}),
        });
        cambios.remuneracion = { de: antes.tipoRemuneracion, a: dto.tipoRemuneracion };
      }
      if (dto.responsableArl !== undefined && dto.responsableArl !== antes.responsableArlPractica) {
        practica.definirResponsableArl(dto.responsableArl);
        cambios.responsableArl = { de: antes.responsableArlPractica, a: dto.responsableArl };
      }
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
    if (!cambios.remuneracion && !cambios.responsableArl) {
      const actual = practica.instantanea();
      return { practicaId: id, tipoRemuneracion: actual.tipoRemuneracion, responsableArl: actual.responsableArlPractica, actaIniciacion: 'sin_cambios' };
    }
    const guardada = await this.practicas.guardar(practica.instantanea());
    await this.registrarAuditoria(actor, AccionAuditada.DATOS_PRACTICA_CORREGIDOS_ACTA, id, { ...cambios }, justificacion);
    const acta = this.validacionesActa
      ? await this.validacionesActa.alCambiarDatosDeLaPractica(id, cambios, actor, justificacion)
      : 'sin_acta' as const;
    const d = guardada.instantanea();
    return { practicaId: id, tipoRemuneracion: d.tipoRemuneracion, responsableArl: d.responsableArlPractica, actaIniciacion: acta };
  }

  // ── G5 · Gobierno de la práctica ────────────────────────────────────────

  /**
   * Modificación controlada de una práctica registrada, con permiso POR CAMPO (matriz en `rol.vo.ts`):
   *  · docente facilitador (solo sus prácticas asignadas): fechas de inicio y fin;
   *  · coordinación y analista: vacante/FUR, remuneración, responsable de la ARL, modalidad y fechas;
   *  · administración: además periodo, empresa, docente asignado, horas y nota (edición amplia).
   * Un campo enviado que el perfil no puede tocar se RECHAZA (403), nunca se ignora en silencio. Justificación
   * obligatoria, control optimista y UN evento de auditoría con `cambios: { campo: { de, a } }`; los datos personales
   * (jefe inmediato y salario) se registran como `{ datoPersonal: true }`, sin el valor. Sin cambios reales no guarda ni
   * audita. Integridad (para TODOS, también administración):
   *  · Periodo: debe existir, ofertar la modalidad y no duplicar el registro del estudiante (uno por periodo).
   *  · Modalidad: ofertada en el periodo; las obligaciones se reconcilian (nada se borra); la ARL no se infiere.
   *  · Fechas: inicio ≤ fin; dentro del periodo si la modalidad lo exige; con la práctica activa, la compuerta ARL se
   *    vuelve a exigir. Las obligaciones abiertas que dependen de las fechas se reprograman.
   *  · Empresa: razón social e identificación; se vincula a la empresa habilitada con ese NIT (regla del registro).
   *  · Docente: existe, es docente facilitador activo, con escritura y la escuela de la práctica en su alcance.
   *  · Nota: 0,0 a 5,0 con un decimal y coherente con el estado (Cerrado ⇒ aprobatoria; Reprobado ⇒ no aprobatoria).
   * Con la práctica terminada solo administración edita, y no la modalidad ni la vacante (primero se retrocede).
   */
  async modificarPractica(id: string, dto: ModificarPracticaDto, actor: Actor, ahora: Date = new Date()): Promise<PracticaRespuestaDto> {
    if (!puedeCambiarEstadoPractica(actor)) {
      throw new ForbiddenException('Su perfil no modifica prácticas');
    }
    const justificacion = (dto.justificacion ?? '').trim();
    if (justificacion.length < JUSTIFICACION_MINIMA) {
      throw new BadRequestException(`La modificación exige una justificación (al menos ${JUSTIFICACION_MINIMA} caracteres)`);
    }
    // 1) Permiso por campo, antes de consultar nada.
    const pedido = dto as unknown as Record<string, unknown>;
    const negados = Object.keys(GRUPO_CAMPO).filter((c) => pedido[c] !== undefined && !campoPermitido(GRUPO_CAMPO[c], actor));
    if (negados.length > 0) {
      throw new ForbiddenException(`Su perfil no modifica: ${negados.map((c) => ETIQUETA_CAMPO[c] ?? c).join(', ')}`);
    }
    const practica = await this.exigirVisible(id, actor);
    this.exigirDocenteAsignado(practica, actor);
    this.exigirVersion(practica, dto.actualizadaEn);
    const antes = practica.instantanea();
    const previo = antes as unknown as Record<string, unknown>;

    // 2) Cambios reales.
    const cambios: Record<string, { de: unknown; a: unknown }> = {};
    const vacante: Record<string, unknown> = {};
    for (const campo of CAMPOS_VACANTE) {
      const nuevo = pedido[campo];
      if (nuevo === undefined) continue;
      const valor = typeof nuevo === 'string' ? nuevo.trim() : nuevo;
      if (valor !== previo[campo]) { vacante[campo] = valor; cambios[campo] = { de: previo[campo], a: valor }; }
    }
    if (vacante.tipoRemuneracion === 'no_remunerada' && antes.salario !== null) { vacante.salario = null; cambios.salario = { de: antes.salario, a: null }; }
    if (dto.responsableArl !== undefined && dto.responsableArl !== antes.responsableArlPractica) cambios.responsableArl = { de: antes.responsableArlPractica, a: dto.responsableArl };
    const cambiaModalidad = dto.modalidad !== undefined && dto.modalidad !== antes.modalidad;
    if (cambiaModalidad) cambios.modalidad = { de: antes.modalidad, a: dto.modalidad };

    const nuevoInicio = dto.fechaInicio !== undefined ? diaDesdeTexto(dto.fechaInicio) : antes.fechaInicio;
    const nuevoFin = dto.fechaFin !== undefined ? diaDesdeTexto(dto.fechaFin) : antes.fechaFin;
    if (dto.fechaInicio !== undefined && !mismoDia(nuevoInicio, antes.fechaInicio)) cambios.fechaInicio = { de: diaIso(antes.fechaInicio), a: diaIso(nuevoInicio) };
    if (dto.fechaFin !== undefined && !mismoDia(nuevoFin, antes.fechaFin)) cambios.fechaFin = { de: diaIso(antes.fechaFin), a: diaIso(nuevoFin) };
    const cambiaFechas = Boolean(cambios.fechaInicio || cambios.fechaFin);

    const nuevoPeriodo = dto.periodoAcademico?.trim();
    if (nuevoPeriodo !== undefined && nuevoPeriodo !== antes.periodoAcademico) cambios.periodoAcademico = { de: antes.periodoAcademico, a: nuevoPeriodo };
    const razonSocial = dto.empresaRazonSocial !== undefined ? dto.empresaRazonSocial.trim() : antes.empresaRazonSocial;
    const nit = dto.empresaNit !== undefined ? dto.empresaNit.trim() : antes.empresaNit;
    if (razonSocial !== antes.empresaRazonSocial) cambios.empresaRazonSocial = { de: antes.empresaRazonSocial, a: razonSocial };
    if (nit !== antes.empresaNit) cambios.empresaNit = { de: antes.empresaNit, a: nit };
    const cambiaEmpresa = Boolean(cambios.empresaRazonSocial || cambios.empresaNit);
    if (dto.tutorId !== undefined && dto.tutorId !== antes.tutorId) cambios.tutorId = { de: antes.tutorId, a: dto.tutorId };
    if (dto.horasRegistradas !== undefined && dto.horasRegistradas !== antes.horasRegistradas) cambios.horasRegistradas = { de: antes.horasRegistradas, a: dto.horasRegistradas };
    if (dto.nota !== undefined && dto.nota !== antes.nota) cambios.nota = { de: antes.nota, a: dto.nota };
    if (Object.keys(cambios).length === 0) return this.presentarDetalle(practica, actor);

    // 3) Práctica terminada: solo administración, y nunca la modalidad ni la vacante (primero se retrocede).
    if (practica.esTerminal) {
      if (!puedeGobernarPracticaAmpliamente(actor)) throw new BadRequestException('La práctica ya terminó: sus datos no se modifican');
      const abiertos = Object.keys(cambios).filter((c) => SOLO_CON_PRACTICA_ABIERTA.has(c));
      if (abiertos.length > 0) {
        throw new BadRequestException(
          `Con la práctica terminada no se modifican ${abiertos.map((c) => ETIQUETA_CAMPO[c] ?? c).join(', ')}: retrocédala antes a «Inscrito».`,
        );
      }
    }

    // 4) Aplicar con las reglas de dominio (cualquier regla rota ⇒ 400 y nada se guarda).
    try {
      if (cambios.periodoAcademico) {
        await this.exigirPeriodoDisponible(practica, nuevoPeriodo as string);
        practica.cambiarPeriodo(nuevoPeriodo as string, ahora);
      }
      if (cambiaModalidad) practica.cambiarModalidad(dto.modalidad as ModalidadPractica, ahora);
      if (cambiaFechas) {
        if (!nuevoInicio || !nuevoFin) throw new FechasPracticaInvalidasError('las fechas de inicio y de finalización son obligatorias');
        practica.corregirFechas(nuevoInicio, nuevoFin, ahora);
      }
      if (cambios.periodoAcademico || cambiaModalidad || cambiaFechas) await this.exigirModalidadValida(practica, practica.modalidad);
      if (Object.keys(vacante).length > 0) practica.actualizarVacante(vacante, ahora);
      if (cambios.responsableArl) practica.definirResponsableArl(dto.responsableArl as NonNullable<typeof dto.responsableArl>, ahora);
      if (cambiaEmpresa) {
        practica.cambiarEmpresa({ razonSocial: razonSocial ?? '', nit: nit ?? '', empresaId: await this.empresaHabilitadaPorNit(nit) }, ahora);
      }
      if (cambios.tutorId) {
        await this.exigirDocenteValido(practica, dto.tutorId as string);
        practica.asignarTutor(dto.tutorId as string, ahora);
      }
      if (cambios.horasRegistradas) practica.registrarHoras(dto.horasRegistradas as number, ahora);
      if (cambios.nota) practica.corregirNota(dto.nota as number, ahora);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof CompuertaArlError) throw new BadRequestException(`No se pueden aplicar esas fechas: ${error.message}`);
      if (error instanceof Error) throw new BadRequestException(error.message);
      throw error;
    }
    const guardada = await this.practicas.guardar(practica.instantanea());

    let obligaciones: { noAplica: string[]; creadas: string[]; reprogramadas?: string[] } | undefined;
    if (cambiaModalidad || cambiaFechas) obligaciones = await this.reconciliarObligaciones(guardada, ahora);
    if (cambiaFechas && obligaciones) obligaciones.reprogramadas = await this.reprogramarObligaciones(guardada, ahora);
    const pendientes = this.pendientesDe(guardada);

    let actaIniciacion: string | undefined;
    if (this.validacionesActa && (cambios.tipoRemuneracion || cambios.responsableArl || cambios.modalidad)) {
      actaIniciacion = await this.validacionesActa.alCambiarDatosDeLaPractica(id, {
        ...(cambios.tipoRemuneracion ? { remuneracion: { de: antes.tipoRemuneracion, a: String(cambios.tipoRemuneracion.a) } } : {}),
        ...(cambios.responsableArl ? { responsableArl: { de: antes.responsableArlPractica, a: String(cambios.responsableArl.a) } } : {}),
        ...(cambios.modalidad ? { modalidad: { de: antes.modalidad, a: String(cambios.modalidad.a) } } : {}),
      }, actor, justificacion);
    }

    await this.registrarAuditoria(actor, AccionAuditada.PRACTICA_MODIFICADA, id, {
      cambios: cambiosParaAuditoria(cambios), ...(obligaciones ? { obligaciones } : {}), ...(pendientes.length ? { pendientes } : {}),
      ...(actaIniciacion ? { actaIniciacion } : {}), ...(practica.esTerminal ? { practicaTerminada: true } : {}),
    }, justificacion);
    await this.anotar(guardada.id, actor, cambiaModalidad
      ? `${await this.nombreDe(actor)} cambió Modalidad: ${this.etiquetaModalidad(antes.modalidad)} → ${this.etiquetaModalidad(dto.modalidad as ModalidadPractica)}${Object.keys(cambios).length > 1 ? ` y ${Object.keys(cambios).length - 1} dato(s) más` : ''}. Motivo: ${justificacion}`
      : `${await this.nombreDe(actor)} modificó datos de la práctica (${Object.keys(cambios).map((c) => ETIQUETA_CAMPO[c] ?? c).join(', ')}). Motivo: ${justificacion}`, ahora);
    return this.presentarDetalle(guardada, actor);
  }

  /**
   * Cambio manual de estado OPERATIVO, con motivo. Quién (matriz en `rol.vo.ts`):
   *  · docente facilitador (sus prácticas): En práctica, Reprobado, Cerrado;
   *  · coordinación y analista: además Anulado;
   *  · administración: además el retroceso a «Inscrito» (desde En práctica, Reprobado o Cerrado) y el cierre
   *    EXCEPCIONAL (sin el 100 % documental; exige práctica en curso y nota aprobatoria).
   * Nunca fuerza la máquina de estados: compuerta ARL, responsable de la ARL y obligaciones aplican a todos.
   */
  async cambiarEstadoOperativo(id: string, dto: CambiarEstadoOperativoDto, actor: Actor, ahora: Date = new Date()): Promise<PracticaRespuestaDto> {
    if (!puedeCambiarEstadoPractica(actor)) {
      throw new ForbiddenException('Su perfil no cambia el estado de una práctica');
    }
    const justificacion = (dto.justificacion ?? '').trim();
    if (justificacion.length < JUSTIFICACION_MINIMA) {
      throw new BadRequestException(`El cambio de estado exige una justificación (al menos ${JUSTIFICACION_MINIMA} caracteres)`);
    }
    if (!ESTADOS_OPERATIVOS.includes(dto.destino)) throw new BadRequestException('Estado operativo desconocido');
    const vetoRol = destinoVetadoPorRol(actor, dto.destino);
    if (vetoRol) throw new ForbiddenException(vetoRol);
    if (dto.cierreExcepcional && dto.destino !== 'cerrado') throw new BadRequestException('El cierre excepcional solo aplica al destino «Cerrado»');
    if (dto.cierreExcepcional && !puedeGobernarPracticaAmpliamente(actor)) throw new ForbiddenException('El cierre excepcional es exclusivo de administración');
    const practica = await this.exigirVisible(id, actor);
    this.exigirDocenteAsignado(practica, actor);
    this.exigirVersion(practica, dto.actualizadaEn);
    const deOperativo = practica.estadoOperativo;
    const deTecnico = practica.estado;
    if (deOperativo === dto.destino) throw new BadRequestException(`La práctica ya está en «${ETIQUETA_ESTADO_OPERATIVO[dto.destino]}»`);

    let faltantesOmitidos: string[] | null = null;
    if (dto.destino === 'cerrado') {
      if (!this.bitacoraUc) throw new BadRequestException('El cierre no está disponible en este momento');
      if (dto.cierreExcepcional) {
        if (practica.nota !== null && practica.aprobada === false) {
          throw new BadRequestException('La calificación no es aprobatoria: el cierre la dejaría en «Reprobado».');
        }
        faltantesOmitidos = (await this.bitacoraUc.cerrarExcepcional(id, actor, justificacion, ahora)).faltantesOmitidos;
      } else {
        const motivo = await this.motivoNoCierre(practica, actor);
        if (motivo) throw new BadRequestException(motivo);
        await this.bitacoraUc.cerrar(id, actor, ahora);
      }
    } else {
      const motivo = await this.motivoBloqueo(practica, dto.destino, actor);
      if (motivo) throw new BadRequestException(motivo);
      try {
        if (dto.destino === 'inscrito') practica.retrocederAInscrita(ahora);
        else practica.aplicarRuta(practica.rutaHaciaEstadoOperativo(dto.destino) as EstadoPractica[], ahora);
      } catch (error) {
        throw new BadRequestException(this.mensajeDominio(error, dto.destino));
      }
      await this.practicas.guardar(practica.instantanea());
    }
    const actual = (await this.practicas.buscarPorId(id)) as Practica;
    await this.registrarAuditoria(actor, AccionAuditada.ESTADO_OPERATIVO_CAMBIADO, id, {
      de: deOperativo, a: actual.estadoOperativo, tecnico: { de: deTecnico, a: actual.estado },
      ...(dto.destino === 'inscrito' ? { retroceso: true } : {}),
      ...(faltantesOmitidos ? { cierreExcepcional: true, faltantesOmitidos } : {}),
    }, justificacion);
    const etiqueta = faltantesOmitidos ? ' (cierre EXCEPCIONAL por administración)' : dto.destino === 'inscrito' ? ' (retroceso por administración)' : '';
    await this.anotar(id, actor, `${await this.nombreDe(actor)} cambió el estado operativo: ${ETIQUETA_ESTADO_OPERATIVO[deOperativo]} → ${ETIQUETA_ESTADO_OPERATIVO[actual.estadoOperativo]}${etiqueta}. Motivo: ${justificacion}`, ahora);
    return this.presentarDetalle(actual, actor);
  }

  async obtener(id: string, actor: Actor): Promise<PracticaRespuestaDto> {
    const practica = await this.exigirVisible(id, actor);
    await this.registrarAuditoria(actor, AccionAuditada.EXPEDIENTE_CONSULTADO, id, null);
    const respuesta = await this.presentar(practica, actor);
    // G2: estado del cargue del estudiante calculado en el servidor (solo en el detalle, no en el listado).
    if (this.cargueEstudiante) {
      respuesta.cargueEstudiante = this.cargueEstudiante.proyectar(await this.cargueEstudiante.contexto(practica));
    }
    respuesta.gobierno = await this.gobiernoDe(practica, actor);
    return respuesta;
  }

  /**
   * Historial de la práctica: proyección de SOLO LECTURA de la auditoría inmutable (quién, rol, cuándo, campo,
   * anterior, nuevo y motivo). Internos con alcance sobre la práctica; el docente, solo si es el asignado.
   * Los datos personales aparecen como «modificado», sin valor. No hay operación de edición ni de borrado.
   */
  async historial(id: string, actor: Actor): Promise<EntradaHistorial[]> {
    if (!ROLES_VEN_HISTORIAL_PRACTICA.includes(actor.rol)) {
      throw new ForbiddenException('El historial de cambios es de uso interno');
    }
    const practica = await this.exigirVisible(id, actor);
    if (actor.rol === Rol.TUTOR && practica.tutorId !== actor.id) {
      throw new ForbiddenException('Solo el docente asignado consulta el historial de esta práctica');
    }
    const registros = await this.auditoria.listar({ entidad: 'practica', entidadId: id, limite: 1000 });
    const nombres = new Map<string, string>();
    for (const uid of usuariosCitados(registros)) {
      const u = await this.usuarios.buscarPorId(uid).catch(() => null);
      if (u) nombres.set(uid, u.nombre);
    }
    return proyectarHistorial(registros, {
      usuario: (uid) => nombres.get(uid) ?? null,
      modalidad: (m) => this.etiquetaModalidad(m as ModalidadPractica),
      rol: (r) => ETIQUETA_ROL[r as Rol] ?? r,
    });
  }

  /**
   * Transición de estado. `en_validacion → activa` pasa obligatoriamente por
   * la compuerta de ARL, que vive en el dominio.
   */
  async transicionar(
    id: string,
    destino: EstadoPractica,
    justificacion: string,
    actor: Actor,
  ): Promise<PracticaRespuestaDto> {
    if (!puedeModificarPractica(actor)) {
      throw new ForbiddenException('Solo coordinación o analista de prácticas cambian el estado de una práctica');
    }
    const practica = await this.exigirVisible(id, actor);

    if (destino === EstadoPractica.ACTIVA) {
      const obligaciones = await this.obligaciones.listarPorPractica(id);
      const bloqueos = this.obligacionesDominio.bloqueosParaActivar(obligaciones);
      if (bloqueos.length > 0) {
        throw new BadRequestException(
          'No se puede activar: la obligación de afiliación a ARL (Decreto 055 de 2015) no está cumplida.',
        );
      }
    }

    try {
      practica.transicionarA(destino);
    } catch (error) {
      if (error instanceof CompuertaArlError || error instanceof TransicionInvalidaError || error instanceof ResponsableArlNoDefinidoError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }

    const guardada = await this.practicas.guardar(practica.instantanea());
    await this.registrarAuditoria(actor, AccionAuditada.TRANSICION_PRACTICA, id, { destino }, justificacion);
    return this.presentar(guardada, actor);
  }

  // ── G5 · internos ──────────────────────────────────────────────────────

  /** Detalle con el mismo armado de `obtener` (cargue del estudiante y gobierno), sin volver a auditar la consulta. */
  private async presentarDetalle(practica: Practica, actor: Actor): Promise<PracticaRespuestaDto> {
    const respuesta = await this.presentar(practica, actor);
    if (this.cargueEstudiante) respuesta.cargueEstudiante = this.cargueEstudiante.proyectar(await this.cargueEstudiante.contexto(practica));
    respuesta.gobierno = await this.gobiernoDe(practica, actor);
    return respuesta;
  }

  /** Estado operativo para todos; permisos, destinos y pendientes según el perfil (matriz en `rol.vo.ts`). */
  private async gobiernoDe(practica: Practica, actor: Actor): Promise<GobiernoPracticaDto> {
    const permisos = permisosGobiernoDe(practica, actor);
    const destinos: DestinoOperativoDto[] = [];
    if (permisos.estado) {
      for (const estado of ESTADOS_OPERATIVOS) {
        if (estado === practica.estadoOperativo || destinoVetadoPorRol(actor, estado)) continue;
        const motivo = estado === 'cerrado' ? await this.motivoNoCierre(practica, actor) : await this.motivoBloqueo(practica, estado, actor);
        const destino: DestinoOperativoDto = { estado, etiqueta: ETIQUETA_ESTADO_OPERATIVO[estado], disponible: motivo === null, motivo };
        if (estado === 'cerrado' && motivo !== null && permisos.amplia) destino.cierreExcepcionalDisponible = await this.admiteCierreExcepcional(practica, actor);
        destinos.push(destino);
      }
    }
    const puede = permisos.estado || permisos.fechas || permisos.datos;
    return {
      estadoOperativo: practica.estadoOperativo, etiquetaEstadoOperativo: ETIQUETA_ESTADO_OPERATIVO[practica.estadoOperativo],
      actualizadaEn: practica.instantanea().actualizadaEn.toISOString(), puedeModificar: puede, permisos, destinos,
      pendientes: permisos.datos ? this.pendientesDe(practica) : [],
    };
  }

  /** ¿Por qué no se puede pasar a ese estado operativo? `null` = se puede. Ensaya la ruta sobre una copia. */
  private async motivoBloqueo(practica: Practica, destino: EstadoOperativo, actor: Actor): Promise<string | null> {
    const veto = destinoVetadoPorRol(actor, destino);
    if (veto) return veto;
    if (destino === 'inscrito') {
      return ESTADOS_RETROCEDEN_A_INSCRITA.includes(practica.estado)
        ? null
        : 'Solo se retrocede a «Inscrito» desde «En práctica», «Reprobado» o «Cerrado».';
    }
    if (practica.esTerminal) {
      return puedeGobernarPracticaAmpliamente(actor)
        ? 'La práctica ya terminó: para corregir su estado, retrocédala primero a «Inscrito».'
        : 'La práctica ya terminó: su estado no cambia.';
    }
    const ruta = practica.rutaHaciaEstadoOperativo(destino);
    if (!ruta) return `No hay un paso permitido de «${ETIQUETA_ESTADO_OPERATIVO[practica.estadoOperativo]}» a «${ETIQUETA_ESTADO_OPERATIVO[destino]}».`;
    if (ruta.includes(EstadoPractica.ACTIVA)) {
      const bloqueos = this.obligacionesDominio.bloqueosParaActivar(await this.obligaciones.listarPorPractica(practica.id));
      if (bloqueos.length > 0) return 'No se puede pasar a «En práctica»: la obligación de afiliación a ARL (Decreto 055 de 2015) no está cumplida.';
    }
    try {
      Practica.desde(practica.instantanea()).aplicarRuta(ruta);
      return null;
    } catch (error) {
      return this.mensajeDominio(error, destino);
    }
  }

  /** «Cerrado» usa el flujo de cierre: documentos al 100 % y nota aprobatoria («Evalúa tu proceso» es opcional). */
  private async motivoNoCierre(practica: Practica, actor: Actor): Promise<string | null> {
    if (practica.esTerminal) return 'La práctica ya terminó: su estado no cambia.';
    if (![EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA].includes(practica.estado)) return 'Solo una práctica «En práctica» se cierra.';
    if (!this.bitacoraUc) return 'El cierre no está disponible en este momento.';
    const estado = await this.bitacoraUc.estadoCierre(practica.id, actor);
    if (!estado.puedeCerrar) return `No se puede cerrar todavía: ${estado.faltantes.join('; ')}.`;
    if (estado.aprobada !== true) return 'La calificación no es aprobatoria: el cierre la dejaría en «Reprobado».';
    return null;
  }

  /** Cierre excepcional posible: en curso, con nota aprobatoria y bloqueado SOLO por el requisito documental. */
  private async admiteCierreExcepcional(practica: Practica, actor: Actor): Promise<boolean> {
    if (!this.bitacoraUc || practica.esTerminal) return false;
    if (![EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA].includes(practica.estado)) return false;
    const estado = await this.bitacoraUc.estadoCierre(practica.id, actor);
    return !estado.documentosAprobados && estado.calificacion && estado.aprobada === true;
  }

  /** El docente facilitador solo gobierna las prácticas que tiene asignadas (verlas por escuela no basta). */
  private exigirDocenteAsignado(practica: Practica, actor: Actor): void {
    if (actor.rol === Rol.TUTOR && practica.tutorId !== actor.id) {
      throw new ForbiddenException('El docente facilitador solo modifica las prácticas que tiene asignadas');
    }
  }

  /** Cambio de periodo: que exista y que el estudiante no tenga otro registro (no anulado) en él. */
  private async exigirPeriodoDisponible(practica: Practica, codigo: string): Promise<void> {
    const periodo = this.periodos ? await this.periodos.buscarPorCodigo(codigo) : null;
    if (!periodo) throw new BadRequestException(`El periodo ${codigo} no existe`);
    const otras = (await this.practicas.listar({ estudianteId: practica.estudianteId, periodoAcademico: codigo }))
      .filter((p) => p.id !== practica.id && p.estado !== EstadoPractica.ANULADA);
    if (otras.length > 0) throw new ConflictException(`El estudiante ya tiene un registro de práctica en el periodo ${codigo}`);
  }

  /** Misma regla del registro FUR: se vincula solo una empresa HABILITADA con ese NIT; si no, queda como texto. */
  private async empresaHabilitadaPorNit(nit: string | null): Promise<string | null> {
    if (!nit) return null;
    try {
      const empresa = await this.empresas.buscarPorNit(Nit.crear(nit).numero);
      return empresa?.habilitada ? empresa.id : null;
    } catch {
      return null; // identificación alfanumérica (empresa extranjera): se conserva como texto
    }
  }

  /** Reglas de la asignación de docente (G6), compartidas por la asignación manual y la edición amplia. */
  private async exigirDocenteValido(practica: Practica, tutorId: string): Promise<{ nombre: string }> {
    const docente = await this.usuarios.buscarPorId(tutorId);
    const d = docente?.instantanea();
    if (!d || d.rol !== Rol.TUTOR) throw new BadRequestException('El usuario indicado no es un docente facilitador.');
    if (!d.activo) throw new BadRequestException('El docente facilitador está inhabilitado: no recibe asignaciones.');
    if (d.permiso !== 'escritura') throw new BadRequestException('El docente facilitador tiene permiso de solo consulta.');
    // Capacitación (DT §12.3): el dueño del grupo recibe su E02 aunque no tenga escuela asignada.
    const duenoDelGrupo = practica.instantanea().capacitacion?.responsableId === tutorId;
    if (!duenoDelGrupo && !d.escuelas.includes(practica.escuelaId)) {
      throw new BadRequestException('La escuela de la práctica no está en el alcance de ese docente facilitador.');
    }
    return { nombre: d.nombre };
  }

  /** Tras corregir fechas: reprograma las obligaciones abiertas que dependen de ellas (nada se borra). */
  private async reprogramarObligaciones(practica: Practica, ahora: Date): Promise<string[]> {
    const existentes = await this.obligaciones.listarPorPractica(practica.id);
    const reprogramadas: string[] = [];
    for (const { obligacion, fechaLimite } of this.obligacionesDominio.porReprogramar(practica, existentes, ahora)) {
      if (obligacion.reprogramar(fechaLimite, 'Reprogramada tras corregir las fechas de la práctica', ahora)) {
        await this.obligaciones.guardar(obligacion.instantanea());
        reprogramadas.push(obligacion.tipo);
      }
    }
    return reprogramadas;
  }

  private mensajeDominio(error: unknown, destino: EstadoOperativo): string {
    if (error instanceof CompuertaArlError) return `No se puede pasar a «${ETIQUETA_ESTADO_OPERATIVO[destino]}»: ${error.message.replace(/^[^:]*:\s*/, '')}.`;
    if (error instanceof ResponsableArlNoDefinidoError) return `No se puede pasar a «${ETIQUETA_ESTADO_OPERATIVO[destino]}»: falta definir quién asume la ARL.`;
    if (error instanceof TransicionInvalidaError) return `No hay un paso permitido hacia «${ETIQUETA_ESTADO_OPERATIVO[destino]}» desde el estado actual.`;
    return (error as Error).message;
  }

  /** Control optimista: si la práctica cambió después de abrir el editor, no se sobrescribe en silencio. */
  private exigirVersion(practica: Practica, version: string | undefined): void {
    if (version && version !== practica.instantanea().actualizadaEn.toISOString()) {
      throw new ConflictException('La práctica cambió mientras la editabas. Recarga el expediente y vuelve a intentarlo.');
    }
  }

  private async exigirModalidadValida(practica: Practica, nueva: ModalidadPractica): Promise<void> {
    const definicion = definicionModalidad(nueva);
    const periodo = this.periodos ? await this.periodos.buscarPorCodigo(practica.periodoAcademico) : null;
    if (!periodo) return; // sin periodo legible no se puede comprobar la oferta: el cambio no se bloquea por eso
    try {
      periodo.exigirModalidad(nueva);
    } catch (error) {
      if (error instanceof ModalidadNoOfertadaError) throw new BadRequestException(`La modalidad «${definicion.etiqueta}» no está ofertada en el periodo ${periodo.codigo}`);
      throw error;
    }
    const d = practica.instantanea();
    if (definicion.fechasDentroDelPeriodo && d.fechaInicio && d.fechaFin && !periodo.contieneFechas(d.fechaInicio, d.fechaFin)) {
      throw new BadRequestException(`Con la modalidad «${definicion.etiqueta}» las fechas de la práctica deben estar dentro del periodo ${periodo.codigo}`);
    }
  }

  /** Reconciliación de obligaciones tras un cambio de modalidad (nada se borra). */
  private async reconciliarObligaciones(practica: Practica, ahora: Date): Promise<{ noAplica: string[]; creadas: string[] }> {
    const existentes = await this.obligaciones.listarPorPractica(practica.id);
    const { dejanDeAplicar, nuevas } = this.obligacionesDominio.reconciliar(practica, existentes, ahora);
    for (const o of dejanDeAplicar) {
      o.marcarNoAplica(`No aplica tras el cambio de modalidad a ${this.etiquetaModalidad(practica.modalidad)}`, ahora);
      await this.obligaciones.guardar(o.instantanea());
    }
    if (nuevas.length > 0) {
      await this.obligaciones.guardarLote(nuevas.map((p) => ObligacionesDomainService.nuevaObligacion(randomUUID(), practica.id, p, ahora)));
    }
    return { noAplica: dejanDeAplicar.map((o) => o.tipo), creadas: nuevas.map((p) => p.tipo) };
  }

  /** Asuntos para revisar a mano (nunca se corrigen solos). */
  private pendientesDe(practica: Practica): string[] {
    const sugerido = responsableArlSugerido(practica.modalidad);
    const actual = practica.responsableArlPractica;
    if (sugerido !== null && actual !== null && actual !== sugerido) {
      return [`Revisar quién asume la ARL: la modalidad sugiere ${sugerido === 'cun' ? 'CUN' : 'Empresa'} y la práctica dice ${actual === 'cun' ? 'CUN' : 'Empresa'}.`];
    }
    if (actual === null) return ['Definir quién asume la ARL de esta práctica.'];
    return [];
  }

  private etiquetaModalidad(m: ModalidadPractica): string {
    try { return definicionModalidad(m).etiqueta; } catch { return m; }
  }

  private async nombreDe(actor: Actor): Promise<string> {
    return (await this.usuarios.buscarPorId(actor.id))?.nombre ?? actor.correo.split('@')[0];
  }

  private async anotar(practicaId: string, actor: Actor, mensaje: string, ahora: Date): Promise<void> {
    if (!this.bitacoraUc) return;
    try { await this.bitacoraUc.anotarCambioDeGobierno(practicaId, mensaje, ahora); } catch { /* la auditoría ya quedó; la nota es de lectura */ }
  }

  /** La CUN afilia y paga: el riesgo aquí es la omisión, no el fraude. */
  async registrarArl(
    id: string,
    fechaAfiliacion: Date,
    documentoId: string | null,
    actor: Actor,
  ): Promise<PracticaRespuestaDto> {
    if (![Rol.ADMINISTRADOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.AUXILIAR].includes(actor.rol)) {
      throw new ForbiddenException('Solo administración o el auxiliar de prácticas registran la afiliación a ARL');
    }
    const practica = await this.exigirVisible(id, actor);
    practica.registrarAfiliacionArl(fechaAfiliacion);

    // Se valida ya, para no dejar una afiliación inservible registrada en silencio.
    try {
      practica.verificarCompuertaArl();
    } catch (error) {
      if (error instanceof CompuertaArlError) throw new BadRequestException(error.message);
      throw error;
    }

    const guardada = await this.practicas.guardar(practica.instantanea());

    const obligaciones = await this.obligaciones.listarPorPractica(id);
    const arl = obligaciones.find((o) => o.tipo === TipoObligacion.AFILIACION_ARL);
    if (arl && arl.estado !== EstadoObligacion.CUMPLIDA) {
      arl.cumplir(documentoId);
      await this.obligaciones.guardar(arl.instantanea());
    }

    await this.registrarAuditoria(actor, AccionAuditada.OBLIGACION_CUMPLIDA, id, {
      tipo: TipoObligacion.AFILIACION_ARL,
      fechaAfiliacion: fechaAfiliacion.toISOString(),
    });
    return this.presentar(guardada, actor);
  }

  async registrarHoras(id: string, horas: number, actor: Actor): Promise<PracticaRespuestaDto> {
    const practica = await this.exigirVisible(id, actor);
    practica.registrarHoras(horas);
    const guardada = await this.practicas.guardar(practica.instantanea());
    return this.presentar(guardada, actor);
  }

  /**
   * G6 · Asignación MANUAL de docente facilitador. Solo coordinación y analista. El docente debe existir, ser
   * docente facilitador, estar activo, tener permiso de escritura y la escuela de la práctica en su alcance (alcance
   * vacío NO es institucional para el docente). Reemplazar un docente ya asignado exige justificación. Auditado.
   */
  async asignarTutor(id: string, tutorId: string, actor: Actor, justificacion?: string, ahora: Date = new Date()): Promise<PracticaRespuestaDto> {
    // Herramienta operativa de G6: coordinación y analista. Administración cambia el docente con la edición amplia.
    if (!esCoordinacionOperativa(actor)) {
      throw new ForbiddenException('La asignación de docente facilitador la hacen coordinación y analista.');
    }
    const practica = await this.exigirVisible(id, actor);
    if (practica.esTerminal) throw new BadRequestException('La práctica está en un estado final: no se le asigna docente.');
    const d = await this.exigirDocenteValido(practica, tutorId);
    const anterior = practica.tutorId;
    if (anterior === tutorId) return this.obtener(id, actor);
    const motivo = (justificacion ?? '').trim();
    if (anterior && motivo.length < JUSTIFICACION_MINIMA) {
      throw new BadRequestException(`Reemplazar el docente asignado exige justificación (mínimo ${JUSTIFICACION_MINIMA} caracteres).`);
    }
    practica.asignarTutor(tutorId, ahora);
    const guardada = await this.practicas.guardar(practica.instantanea());
    const anteriorNombre = anterior ? (await this.usuarios.buscarPorId(anterior))?.nombre ?? null : null;
    await this.auditoria.registrar({
      actorId: actor.id, actorCorreo: actor.correo, actorRol: actor.rol, accion: AccionAuditada.TUTOR_ASIGNADO,
      entidad: 'practica', entidadId: id, justificacion: motivo || null,
      metadatos: { tutorId, tutorNombre: d.nombre, anteriorTutorId: anterior, metodo: 'manual', periodoAcademico: practica.periodoAcademico },
      ip: actor.ip ?? null, agenteUsuario: actor.agenteUsuario ?? null, ocurridoEn: ahora,
    });
    const quien = await this.nombreDe(actor);
    await this.anotar(id, actor, anterior
      ? `Docente facilitador cambiado: ${anteriorNombre ?? 'anterior'} → ${d.nombre}, por ${quien}. Motivo: ${motivo}`
      : `Docente facilitador asignado: ${d.nombre}. Asignación manual, por ${quien}.`, ahora);
    return this.presentar(guardada, actor);
  }

  // ── internos ─────────────────────────────────────────────────────────────

  /**
   * Restringe el filtro al alcance del actor ANTES de consultar. El alcance no
   * se aplica filtrando resultados: se aplica acotando la consulta.
   */
  private aplicarAlcance(filtro: FiltroPracticas, actor: Actor): FiltroPracticas {
    switch (actor.rol) {
      case Rol.ESTUDIANTE:
        return { ...filtro, estudianteId: actor.id, tutorId: undefined, empresaId: undefined };
      case Rol.EMPRESA:
        return { ...filtro, empresaId: actor.empresaId ?? '__sin_empresa__', estudianteId: undefined };
      case Rol.TUTOR:
        // Capacitación aislada por docente (DT §12.3): nunca los escenarios de otro docente de su escuela.
        // Mismo alcance que `visiblePara`: escuelas, asignadas y su grupo de capacitación (sin depender de una escuela).
        return {
          ...filtro, escuelaIds: undefined, estudianteId: undefined, capacitacionPropiaDe: actor.id,
          alcanceDocente: { id: actor.id, escuelas: actor.escuelas },
        };
      case Rol.COORDINADOR:
      case Rol.ANALISTA:
      case Rol.DIRECTOR: {
        // Coordinador y analista sin escuelas (Área de Prácticas) y director: institucional.
        const escuelas = escuelasDeCoordinacion(actor);
        return escuelas === null ? filtro : { ...filtro, escuelaIds: escuelas };
      }
      case Rol.ADMINISTRADOR:
      case Rol.EXTENSION:
      case Rol.AUXILIAR:
        return filtro;
    }
  }

  private async exigirVisible(id: string, actor: Actor): Promise<Practica> {
    const practica = await this.practicas.buscarPorId(id);
    // Error genérico: no confirma la existencia del registro.
    if (!practica) throw new NotFoundException('Expediente no encontrado');

    const visible = practica.visiblePara({
      id: actor.id,
      rol: actor.rol,
      escuelas: actor.escuelas,
      empresaId: actor.empresaId,
    });
    if (!visible) {
      await this.registrarAuditoria(actor, AccionAuditada.ACCESO_FUERA_DE_ALCANCE, id, null);
      throw new NotFoundException('Expediente no encontrado');
    }
    return practica;
  }

  /** Proyección del expediente para el actor: columnas filtradas en el servidor. */
  async presentar(practica: Practica, actor: Actor, marca?: MarcaCapacitacion | null): Promise<PracticaRespuestaDto> {
    const datos = practica.instantanea();
    const marcaCapacitacion = marca !== undefined ? marca : (await this.capacitacion?.porPracticas([practica.id]))?.get(practica.id) ?? null;
    const [documentos, obligaciones, estudiante, empresa, tutor] = await Promise.all([
      this.documentos.listarPorPractica(practica.id),
      this.obligaciones.listarPorPractica(practica.id),
      this.usuarios.buscarPorId(datos.estudianteId),
      datos.empresaId ? this.empresas.buscarPorId(datos.empresaId) : Promise.resolve(null),
      datos.tutorId ? this.usuarios.buscarPorId(datos.tutorId) : Promise.resolve(null),
    ]);
    const avance = this.avance.calcular(
      datos.modalidad,
      documentos.map((d) => {
        const i = d.instantanea();
        return { tipo: i.tipo, version: i.version, estado: i.estado };
      }),
    );

    const reenviosPorTipo: Record<string, number> = {};
    for (const doc of documentos) {
      const version = doc.instantanea().version;
      reenviosPorTipo[doc.tipo] = Math.max(reenviosPorTipo[doc.tipo] ?? 0, version);
    }

    // La ventana de silencio y la anticipación ante un vencimiento las decide
    // la Dirección desde administración, no un despliegue.
    const evaluacion = this.acompanamiento.evaluar(
      practica,
      {
        reenviosPorTipo,
        estadosDocumentos: documentos.map((d) => d.estado),
        obligaciones,
        finPractica: datos.fechaFin,
      },
      new Date(),
      {
        diasSinActividad: await this.parametros.numero('acompanamiento.dias_sin_actividad'),
        diasVencimientoRiesgo: await this.parametros.numero(
          'acompanamiento.dias_vencimiento_riesgo',
        ),
      },
    );

    // Filtrado de columnas EN EL SERVIDOR: el estudiante no recibe la señal
    // interna de riesgo ni las observaciones de acompañamiento.
    const esInterno = [Rol.TUTOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.DIRECTOR, Rol.ADMINISTRADOR, Rol.EXTENSION].includes(actor.rol);

    const completa: PracticaRespuestaDto = {
      id: datos.id,
      estudianteId: datos.estudianteId,
      estudianteNombre: estudiante?.nombre ?? '—',
      programaId: datos.programaId,
      escuelaId: datos.escuelaId,
      ciclo: datos.ciclo,
      periodoAcademico: datos.periodoAcademico,
      modalidad: datos.modalidad,
      estado: datos.estado,
      tutorId: datos.tutorId,
      tutorNombre: tutor?.nombre ?? null,
      empresaId: datos.empresaId,
      empresaRazonSocial: empresa?.razonSocial ?? datos.empresaRazonSocial,
      empresaNit: datos.empresaNit ?? (empresa ? empresa.nit.formateado : null),
      numeroFur: datos.numeroFur,
      regional: datos.regional,
      asignatura: datos.asignatura,
      area: datos.area,
      cargo: datos.cargo,
      tipoRemuneracion: datos.tipoRemuneracion,
      responsableArl: datos.responsableArlPractica,
      salario: datos.salario,
      horario: datos.horario,
      jefeInmediatoNombre: datos.jefeInmediatoNombre,
      jefeInmediatoCargo: datos.jefeInmediatoCargo,
      jefeInmediatoCorreo: datos.jefeInmediatoCorreo,
      jefeInmediatoTelefono: datos.jefeInmediatoTelefono,
      ciudad: datos.ciudad,
      funcionesRelevantes: datos.funcionesRelevantes,
      nota: datos.nota,
      registradaPor: datos.registradaPor,
      estadoSgp: EQUIVALENCIA_SGP[datos.estado],
      estadoOperativo: practica.estadoOperativo,
      etiquetaEstadoOperativo: ETIQUETA_ESTADO_OPERATIVO[practica.estadoOperativo],
      acciones: accionesPracticaPara(practica, actor),
      avance,
      fechaInicio: datos.fechaInicio?.toISOString() ?? null,
      fechaFin: datos.fechaFin?.toISOString() ?? null,
      horasRegistradas: datos.horasRegistradas,
      arlVerificada: datos.arlVerificada,
      senal: esInterno ? evaluacion.senal : SenalAcompanamiento.AL_DIA,
      disparadoresSenal: esInterno ? evaluacion.disparadores : [],
      transicionesPosibles: Object.values(EstadoPractica).filter((e) =>
        practica.puedeTransicionarA(e),
      ),
      ultimaActividad: datos.ultimaActividad.toISOString(),
      capacitacion: capacitacionPara(marcaCapacitacion, actor.rol),
    };
    // Minimización por rol: cada perfil recibe solo lo que su función requiere.
    return proyectarPracticaPara(actor.rol, completa);
  }

  private async registrarAuditoria(
    actor: Actor,
    accion: AccionAuditada,
    entidadId: string,
    metadatos: Record<string, unknown> | null,
    justificacion: string | null = null,
  ): Promise<void> {
    await this.auditoria.registrar({
      actorId: actor.id,
      actorCorreo: actor.correo,
      actorRol: actor.rol,
      accion,
      entidad: 'practica',
      entidadId,
      justificacion,
      metadatos,
      ip: actor.ip ?? null,
      agenteUsuario: actor.agenteUsuario ?? null,
      ocurridoEn: new Date(),
    });
  }
}

export { ModalidadPractica };
