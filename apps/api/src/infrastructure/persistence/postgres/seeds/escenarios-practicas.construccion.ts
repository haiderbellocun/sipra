import { Rol } from '../../../../domain/value-objects/rol.vo';
import { DatosUsuario } from '../../../../domain/entities/usuario.entity';
import {
  DatosPractica, EstadoPractica, ESTADO_OPERATIVO, EstadoOperativo, NOTA_MINIMA_APROBACION, Practica,
} from '../../../../domain/entities/practica.entity';
import {
  definicionModalidad, documentosExigidos, ETAPAS_POR_MOMENTO, MomentoExpediente, ModalidadPractica,
} from '../../../../domain/entities/modalidad.entity';
import { PeriodoAcademico } from '../../../../domain/entities/periodo.entity';
import { DatosDocumento, Documento, EstadoDocumento, TipoDocumento } from '../../../../domain/entities/documento.entity';
import {
  CoincidenciaEps, DatosExtraidosEps, DatosValidacionEps, DecisionEps, DiscrepanciaEps, ValidacionEps, VigenciaCertificado,
} from '../../../../domain/entities/validacion-eps.entity';
import { DatosValidacionActa, ValidacionActa } from '../../../../domain/entities/validacion-acta.entity';
import { CampoActa, CampoLeidoActa, DatosSipraActa } from '../../../../domain/entities/acta-iniciacion';
import { DatosObligacion, EstadoObligacion, TipoObligacion } from '../../../../domain/entities/obligacion.entity';
import {
  DatosEntradaBitacora, EntradaBitacora, PREGUNTAS_EVALUA_TU_PROCESO, TipoEntradaBitacora,
} from '../../../../domain/entities/bitacora.entity';
import { AvanceDocumental, AvanceDocumentalDomainService } from '../../../../domain/services/avance-documental.domain-service';
import { CierreDomainService, EstadoCierre } from '../../../../domain/services/cierre.domain-service';
import { ObligacionesDomainService } from '../../../../domain/services/obligaciones.domain-service';
import { RequisitosDomainService } from '../../../../domain/services/requisitos.domain-service';
import { recalcularComparacion } from '../../../../domain/services/validacion-acta.domain-service';
import {
  DefinicionEscenario, estudianteDeEscenario, EstudianteEscenario, FUNCIONES_POR_PROGRAMA, idEscenario, jefeDeEscenario,
  PROGRAMAS_ESCENARIOS, SituacionActa, SituacionEps, TIPO_ID,
} from './escenarios-practicas.datos';
import { EMISORES_EPS } from './documentos-sinteticos';
import {
  epsDeEscenario, fechaExpedicionEps, lecturaActa, nombreArchivoEscenario, numeroDocumentoEps,
} from './escenarios-practicas.documentos';

/**
 * Construcción de cada escenario con el DOMINIO: la práctica nace inscrita y llega a su estado por las transiciones de
 * `Practica` (compuerta ARL, responsable de la ARL, calificación y cierre); los documentos siguen su ciclo de vida
 * (`Documento`: recibido → análisis → revisión → decisión); las validaciones EPS y de acta se registran con los métodos de
 * sus entidades, y la comparación del acta la calcula `recalcularComparacion`. Si una regla del dominio rechaza un
 * escenario, la construcción falla: nunca se escribe en la base un estado que el sistema no admitiría.
 *
 * Es una función pura (sin base, sin archivos): se prueba en unidad y la herramienta solo persiste lo que devuelve.
 */

export interface ContextoEscenario {
  ahora: Date;
  periodo: PeriodoAcademico;
  tutorId: string | null;
  /** Funcionario (coordinación o administración) que figura en las decisiones humanas sintéticas. */
  decisorId: string;
  empresa: { id: string | null; razonSocial: string; nit: string };
  /**
   * Espacio de IDs y estudiante del escenario. Ausente = los escenarios base (E01–E20, `…-4000-8e5c-…`); la capacitación
   * docente pasa el de su grupo y generación (`capacitacion-docente.datos.ts`).
   */
  espacio?: EspacioEscenario;
}

export interface EspacioEscenario {
  id: (tipo: keyof typeof TIPO_ID, escenario: number, detalle?: number) => string;
  estudiante: EstudianteEscenario;
}

const idDe = (ctx: ContextoEscenario): EspacioEscenario['id'] => ctx.espacio?.id ?? idEscenario;

export interface PlanEscenario {
  definicion: DefinicionEscenario;
  estudiante: DatosUsuario;
  practica: DatosPractica;
  documentos: DatosDocumento[];
  validacionesEps: DatosValidacionEps[];
  validacionesActa: DatosValidacionActa[];
  obligaciones: DatosObligacion[];
  bitacora: DatosEntradaBitacora[];
  avance: AvanceDocumental;
  cierre: EstadoCierre;
  estadoOperativo: EstadoOperativo;
}

const DIA = 86_400_000;
const dia = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const antes = (ahora: Date, dias: number): Date => new Date(ahora.getTime() - dias * DIA);
/** Huella provisional: la herramienta la reemplaza por la del PDF sintético que realmente almacena. */
export const HUELLA_PENDIENTE = '0'.repeat(64);
export const JUSTIFICACION_SINTETICA = 'Decisión sintética de prueba (escenario funcional de desarrollo).';
const MOTIVO_DEVOLUCION_PLAN = 'El plan de mejoramiento no incluye el cronograma de actividades. Ajústalo y vuelve a cargarlo.';
const MOTIVO_ILEGIBLE = 'No pudimos leer el documento. Cárgalo de nuevo en PDF, completo y legible.';

/** Tipos del primer momento (iniciales) de la modalidad, según la matriz oficial. */
export function tiposIniciales(modalidad: ModalidadPractica): TipoDocumento[] {
  const def = definicionModalidad(modalidad);
  return ETAPAS_POR_MOMENTO[MomentoExpediente.INICIALES].flatMap((etapa) => [...(def.documentos[etapa] ?? [])]);
}

/** Ruta de estados (todas transiciones del dominio) desde `inscrita` hasta el estado de trabajo del escenario. */
function rutaHasta(estado: EstadoPractica): EstadoPractica[] {
  switch (estado) {
    case EstadoPractica.INSCRITA: return [];
    case EstadoPractica.DOCUMENTACION: return [EstadoPractica.DOCUMENTACION];
    case EstadoPractica.EN_VALIDACION: return [EstadoPractica.DOCUMENTACION, EstadoPractica.EN_VALIDACION];
    // Reprobada y certificada se alcanzan desde «En práctica» con `cerrar()`.
    case EstadoPractica.ACTIVA:
    case EstadoPractica.REPROBADA:
    case EstadoPractica.CERTIFICADA:
      return [EstadoPractica.DOCUMENTACION, EstadoPractica.EN_VALIDACION, EstadoPractica.ACTIVA];
    default: throw new Error(`Estado final no contemplado por los escenarios: ${estado}`);
  }
}

export function construirEscenario(def: DefinicionEscenario, ctx: ContextoEscenario): PlanEscenario {
  const { ahora, periodo } = ctx;
  const est = ctx.espacio?.estudiante ?? estudianteDeEscenario(def.numero);
  const id = idDe(ctx);
  const programa = PROGRAMAS_ESCENARIOS[def.programa];
  const definicion = definicionModalidad(def.modalidad);
  const inicio = dia(def.inicio);
  const fin = dia(def.fin);
  if (periodo.codigo !== def.periodo) throw new Error(`${def.codigo}: el contexto trae el periodo ${periodo.codigo}, no ${def.periodo}`);
  if (def.conTutor && !ctx.tutorId) throw new Error(`${def.codigo}: el escenario exige docente y no hay ninguno disponible`);

  // Reglas del registro: modalidad ofertada en el periodo, fechas hábiles dentro del periodo y duración de la modalidad.
  periodo.exigirModalidad(def.modalidad);
  periodo.validarFechasDePractica(inicio, fin, { exigirDentroDelPeriodo: definicion.fechasDentroDelPeriodo });
  new RequisitosDomainService().verificarDuracion(def.modalidad, inicio, fin);

  const estudiante: DatosUsuario = {
    id: est.id, correo: est.correo, nombre: est.nombre, documento: est.documento, rol: Rol.ESTUDIANTE, permiso: 'escritura',
    escuelas: [programa.escuelaId], empresaId: null, programaId: programa.programaId, activo: true, creadoEn: ahora, ultimoAccesoEn: null,
  };

  const conEmpresa = !definicion.articulada;
  const practica = Practica.desde({
    id: id('practica', def.numero), numeroFur: null, estudianteId: est.id,
    programaId: programa.programaId, escuelaId: programa.escuelaId, regional: programa.regional, asignatura: programa.asignatura,
    ciclo: programa.ciclo, periodoAcademico: def.periodo, modalidad: def.modalidad, estado: EstadoPractica.INSCRITA,
    tutorId: def.conTutor ? ctx.tutorId : null,
    empresaId: conEmpresa ? ctx.empresa.id : null,
    empresaRazonSocial: conEmpresa ? ctx.empresa.razonSocial : null,
    empresaNit: conEmpresa ? ctx.empresa.nit : null,
    fechaInicio: inicio, fechaFin: fin, horasRegistradas: null,
    arlVerificada: false, arlFechaAfiliacion: null, responsableArlPractica: def.responsableArl,
    terminosAceptadosEn: null, registradaPor: 'coordinacion', nota: null, cerradaEn: null,
    area: conEmpresa ? 'Operaciones' : 'Escenario institucional', cargo: 'Practicante',
    tipoRemuneracion: def.remunerada ? 'remunerada' : 'no_remunerada', salario: def.remunerada ? 1_423_500 : null,
    horario: 'Lunes a viernes, 8:00 a 17:00', jefeInmediatoNombre: jefeDeEscenario(def.numero), jefeInmediatoCargo: 'Coordinación del área',
    jefeInmediatoCorreo: null, jefeInmediatoTelefono: null, ciudad: programa.regional,
    funcionesRelevantes: FUNCIONES_POR_PROGRAMA[def.programa].join(' '),
    ultimaActividad: ahora, creadaEn: ahora, actualizadaEn: ahora,
  });

  // Estados de trabajo por las transiciones del dominio (la compuerta ARL se evalúa al pasar a «activa»).
  for (const paso of rutaHasta(def.estadoFinal)) {
    if (paso === EstadoPractica.ACTIVA && def.arlAfiliacion) practica.registrarAfiliacionArl(dia(def.arlAfiliacion), ahora);
    practica.transicionarA(paso, ahora);
  }

  const documentos = construirDocumentos(def, ctx, practica.id);
  const validacionesEps: DatosValidacionEps[] = [];
  const validacionesActa: DatosValidacionActa[] = [];
  for (const d of documentos) {
    if (d.tipo === TipoDocumento.CERTIFICADO_EPS) {
      validacionesEps.push(validacionEps(def, d, est, def.eps ?? 'valido', d.estado === EstadoDocumento.APROBADO, ctx));
    }
    if (d.tipo === TipoDocumento.ACTA_INICIO) {
      const situacion: SituacionActa = d.estado === EstadoDocumento.APROBADO ? 'correcta' : (def.acta ?? 'correcta');
      validacionesActa.push(validacionActa(def, d, practica.instantanea(), est, programa.programaNombre, situacion, d.estado === EstadoDocumento.APROBADO, ctx));
    }
  }

  const bitacora: DatosEntradaBitacora[] = [];
  if (def.evaluaRespondido) {
    bitacora.push(EntradaBitacora.nueva({
      id: id('bitacora', def.numero, 1), practicaId: practica.id, tipo: TipoEntradaBitacora.EVALUA_TU_PROCESO,
      autor: 'estudiante', autorId: est.id, mensaje: 'Evaluación del docente y del proceso de práctica respondida.',
      detalle: { respuestas: PREGUNTAS_EVALUA_TU_PROCESO.map((pregunta) => ({ pregunta, valor: 4 })), comentario: null },
      venceEl: null, creadaEn: antes(ahora, 3),
    }).instantanea());
  }
  if (def.nota !== undefined) {
    practica.calificar(def.nota, ahora);
    const aprobada = def.nota >= NOTA_MINIMA_APROBACION;
    bitacora.push(EntradaBitacora.nueva({
      id: id('bitacora', def.numero, 2), practicaId: practica.id, tipo: TipoEntradaBitacora.CALIFICACION_DOCENTE,
      autor: 'docente', autorId: ctx.tutorId, mensaje: `Calificación final del proceso: ${def.nota.toFixed(1).replace('.', ',')}.`,
      detalle: { nota: def.nota, aprobada }, venceEl: null, creadaEn: antes(ahora, 2),
    }).instantanea());
  }

  const avance = new AvanceDocumentalDomainService().calcular(
    def.modalidad, documentos.map((d) => ({ tipo: d.tipo, version: d.version, estado: d.estado })),
  );
  const cierreServicio = new CierreDomainService();
  let cierre = cierreServicio.evaluar(practica, {
    porcentajeAprobado: avance.porcentajeAprobado, evaluaTuProcesoRespondido: def.evaluaRespondido === true, nota: practica.nota,
  });

  // Cierre ordinario: solo si el dominio lo permite (documentos al 100 % y nota), como en el flujo real.
  if (def.estadoFinal === EstadoPractica.REPROBADA || def.estadoFinal === EstadoPractica.CERTIFICADA) {
    if (!cierre.puedeCerrar) throw new Error(`${def.codigo}: el cierre no procede: ${cierre.faltantes.join('; ')}`);
    const destino = practica.cerrar(ahora);
    if (destino !== def.estadoFinal) throw new Error(`${def.codigo}: el cierre llevó a ${destino}, no a ${def.estadoFinal}`);
    const nota = (def.nota as number).toFixed(1).replace('.', ',');
    bitacora.push(EntradaBitacora.nueva({
      id: id('bitacora', def.numero, 3), practicaId: practica.id, tipo: TipoEntradaBitacora.SISTEMA, autor: 'sistema', autorId: null,
      mensaje: destino === EstadoPractica.CERTIFICADA
        ? `Proceso cerrado. Calificación final ${nota}: aprobado.`
        : `Proceso cerrado con calificación ${nota}, inferior a 3,0: reprueba.`,
      detalle: null, venceEl: null, creadaEn: antes(ahora, 1),
    }).instantanea());
    cierre = cierreServicio.evaluar(practica, {
      porcentajeAprobado: avance.porcentajeAprobado, evaluaTuProcesoRespondido: def.evaluaRespondido === true, nota: practica.nota,
    });
  }

  const datosPractica = practica.instantanea();
  if (datosPractica.estado !== def.estadoFinal) {
    throw new Error(`${def.codigo}: quedó en ${datosPractica.estado}, se esperaba ${def.estadoFinal}`);
  }

  return {
    definicion: def, estudiante, practica: datosPractica, documentos, validacionesEps, validacionesActa,
    obligaciones: construirObligaciones(def, practica, ahora, id), bitacora, avance, cierre,
    estadoOperativo: ESTADO_OPERATIVO[datosPractica.estado],
  };
}

// ── Documentos ──────────────────────────────────────────────────────────────────────────────────────────────────────

type Destino = 'aprobado' | 'en_revision' | 'ilegible' | 'devuelto';

function construirDocumentos(def: DefinicionEscenario, ctx: ContextoEscenario, practicaId: string): DatosDocumento[] {
  const exigidos = documentosExigidos(def.modalidad);
  const iniciales = tiposIniciales(def.modalidad);
  const plan: { tipo: TipoDocumento; version: number; destino: Destino; dias: number }[] = [];
  const aprobados = def.aprobados === 'todos' ? exigidos : def.aprobados === 'iniciales' ? iniciales : [];
  for (const tipo of aprobados) plan.push({ tipo, version: 1, destino: 'aprobado', dias: 20 });

  if (def.eps) plan.push({ tipo: TipoDocumento.CERTIFICADO_EPS, version: 1, destino: 'en_revision', dias: 2 });
  if (def.acta) {
    // El acta llega después de la EPS aprobada (orden del expediente).
    plan.push({ tipo: TipoDocumento.CERTIFICADO_EPS, version: 1, destino: 'aprobado', dias: 10 });
    plan.push({ tipo: TipoDocumento.ACTA_INICIO, version: 1, destino: 'en_revision', dias: 2 });
  }
  if (def.planIlegible) plan.push({ tipo: TipoDocumento.PLAN_MEJORAMIENTO, version: 1, destino: 'ilegible', dias: 1 });
  if (def.planReenviado) {
    plan.push({ tipo: TipoDocumento.PLAN_MEJORAMIENTO, version: 1, destino: 'devuelto', dias: 6 });
    plan.push({ tipo: TipoDocumento.PLAN_MEJORAMIENTO, version: 2, destino: 'en_revision', dias: 1 });
  }

  return plan.map((p) => {
    if (!exigidos.includes(p.tipo)) throw new Error(`${def.codigo}: ${p.tipo} no es exigido en ${def.modalidad}`);
    const cargado = antes(ctx.ahora, p.dias);
    const indice = exigidos.indexOf(p.tipo) + 1;
    const documento = Documento.desde({
      id: idDe(ctx)('documento', def.numero, indice * 100 + p.version), practicaId, tipo: p.tipo, version: p.version,
      estado: EstadoDocumento.RECIBIDO, nombreOriginal: nombreArchivoEscenario(def, p.tipo, p.version, cargado), mimeReal: 'application/pdf',
      tamanoBytes: 0, hashSha256: HUELLA_PENDIENTE, hashPerceptual: null, rutaAlmacenamiento: '', calidadCaptura: null,
      banderas: [], puntaje: null, banda: null, extraccion: null, decididoPor: null, justificacionDecision: null,
      motivoDevolucion: null, cargadoEn: cargado, actualizadoEn: cargado, purgarDespuesDe: null,
    });
    // Ciclo de vida real: análisis → revisión (estos tipos nunca se autoaprueban por la banda) → decisión humana.
    documento.iniciarProcesamiento(cargado);
    if (p.destino === 'ilegible') {
      documento.marcarIlegible(MOTIVO_ILEGIBLE, cargado);
    } else {
      documento.aplicarResultadoPipeline(70, [], null, cargado, undefined, { permiteAutoAprobacion: false });
      const decidido = new Date(cargado.getTime() + DIA);
      if (p.destino === 'aprobado') documento.aprobar(ctx.decisorId, JUSTIFICACION_SINTETICA, decidido);
      if (p.destino === 'devuelto') documento.devolver(MOTIVO_DEVOLUCION_PLAN, ctx.decisorId, decidido);
    }
    return documento.instantanea();
  });
}

// ── Validaciones ────────────────────────────────────────────────────────────────────────────────────────────────────

function validacionEps(
  def: DefinicionEscenario, doc: DatosDocumento, est: { id: string; nombre: string; documento: string },
  situacionEscenario: SituacionEps, aprobada: boolean, ctx: ContextoEscenario,
): DatosValidacionEps {
  const situacion: SituacionEps = aprobada ? 'valido' : situacionEscenario;
  const v = ValidacionEps.pendiente({
    id: idDe(ctx)('validacionEps', def.numero, doc.version), documentoId: doc.id, practicaId: doc.practicaId,
    estudianteId: est.id, ahora: doc.cargadoEn, recibidaEn: doc.cargadoEn,
  });
  // Lo «leído» es exactamente lo que muestra el PDF sintético de esta versión (mismas funciones de escenarios-practicas.documentos).
  const emisor = EMISORES_EPS[epsDeEscenario(def, situacionEscenario, aprobada)];
  const base: DatosExtraidosEps = {
    tipoDocumento: 'CC', numeroDocumento: numeroDocumentoEps(situacionEscenario, aprobada, est.documento), nombre: est.nombre.toUpperCase(),
    eps: emisor.nombre.toUpperCase(), epsClave: emisor.clave, regimen: 'CONTRIBUTIVO', tipoAfiliado: 'COTIZANTE',
    estadoReportadoCertificado: 'ACTIVO', fechaExpedicion: fechaExpedicionEps(situacionEscenario, aprobada, doc.cargadoEn),
    tipoDocumentoDetectado: 'certificado_eps_probable', motivosClasificacion: [],
  };
  let resultado: { datosExtraidos: DatosExtraidosEps; coincidencia: CoincidenciaEps; discrepancias: DiscrepanciaEps[]; vigencia: VigenciaCertificado; hayBanderaCritica: boolean };
  switch (situacion) {
    case 'valido':
      resultado = { datosExtraidos: base, coincidencia: CoincidenciaEps.COINCIDE, discrepancias: [], vigencia: 'vigente', hayBanderaCritica: false };
      break;
    case 'pendiente_lectura_insuficiente':
      resultado = {
        datosExtraidos: { ...base, numeroDocumento: null, nombre: null, tipoDocumentoDetectado: 'no_determinable' },
        coincidencia: CoincidenciaEps.INSUFICIENTE,
        discrepancias: [{ campo: 'numero_documento', esperado: null, observado: null, resultado: 'ausente' }],
        vigencia: 'no_determinada', hayBanderaCritica: false,
      };
      break;
    case 'inconsistente':
      // Otro número del MISMO rango sintético (nunca un documento posible de una persona real).
      resultado = {
        datosExtraidos: base,
        coincidencia: CoincidenciaEps.DISCREPANCIA,
        discrepancias: [{ campo: 'numero_documento', esperado: null, observado: null, resultado: 'diferente' }],
        vigencia: 'vigente', hayBanderaCritica: true,
      };
      break;
    case 'vencido':
      resultado = {
        datosExtraidos: base,
        coincidencia: CoincidenciaEps.COINCIDE,
        discrepancias: [{ campo: 'fecha_expedicion', esperado: null, observado: base.fechaExpedicion, resultado: 'vencido' }],
        vigencia: 'vencido', hayBanderaCritica: false,
      };
      break;
  }
  v.iniciarProcesamiento(doc.cargadoEn);
  v.registrarProcesamiento(resultado, doc.cargadoEn);
  if (aprobada) v.registrarDecisionHumana(DecisionEps.APROBADO_MANUAL, ctx.decisorId, doc.actualizadoEn);
  return v.instantanea();
}

const leido = (valor: string): CampoLeidoActa => ({ valor, confianza: 0.95, fuente: 'texto_nativo' });

function validacionActa(
  def: DefinicionEscenario, doc: DatosDocumento, p: DatosPractica, est: { id: string; nombre: string; documento: string },
  programaNombre: string, situacion: SituacionActa, aprobada: boolean, ctx: ContextoEscenario,
): DatosValidacionActa {
  const sipra: DatosSipraActa = {
    estudianteNombre: est.nombre, estudianteDocumento: est.documento, programa: programaNombre,
    empresaRazonSocial: p.empresaRazonSocial, empresaNit: p.empresaNit, modalidad: p.modalidad,
    remuneracionEsperada: p.tipoRemuneracion, responsableArlEsperado: p.responsableArlPractica,
    fechaInicio: p.fechaInicio, fechaFin: p.fechaFin, jefeInmediatoNombre: p.jefeInmediatoNombre, funciones: p.funcionesRelevantes,
  };
  // Lo que «se leyó» del acta sintética: los mismos datos de SIPRA, salvo la discrepancia que el escenario quiere mostrar.
  const { remuneracion, responsable } = lecturaActa(situacion, p);
  const campos: Partial<Record<CampoActa, CampoLeidoActa>> = {
    nombre_estudiante: leido(est.nombre),
    documento_estudiante: leido(est.documento),
    programa: leido(programaNombre),
    ...(p.empresaRazonSocial ? { empresa: leido(p.empresaRazonSocial) } : {}),
    ...(p.empresaNit ? { nit: leido(p.empresaNit) } : {}),
    ...(p.jefeInmediatoNombre ? { jefe_inmediato: leido(p.jefeInmediatoNombre) } : {}),
  };
  const datosExtraidos = { campos, lecturaDudosa: false };
  const calculo = recalcularComparacion({
    tipoActaDetectada: 'iniciacion_practicas', remuneracionDetectada: remuneracion, responsableArlDetectado: responsable,
    motivosClasificacion: [], datosExtraidos, comparacion: null,
  }, sipra, doc.cargadoEn);
  if (!calculo) throw new Error(`${def.codigo}: la comparación del acta no se pudo calcular`);

  const v = ValidacionActa.pendiente({
    id: idDe(ctx)('validacionActa', def.numero, doc.version), documentoId: doc.id, practicaId: doc.practicaId,
    estudianteId: est.id, recibidaEn: doc.cargadoEn, ahora: doc.cargadoEn,
  });
  v.iniciarProcesamiento(doc.cargadoEn);
  v.registrarResultado({
    tipoActaDetectada: 'iniciacion_practicas', remuneracionDetectada: remuneracion, responsableArlDetectado: responsable,
    firmaEmpresa: 'si', firmaPracticante: 'si', metodoLectura: 'texto', confianza: 0.92, motivosClasificacion: [],
    datosExtraidos, comparacion: calculo.comparacion, hayDiscrepanciaCritica: calculo.hayDiscrepanciaCritica,
  }, doc.cargadoEn);
  if (aprobada) v.registrarDecision('aprobar', ctx.decisorId, doc.actualizadoEn);
  return v.instantanea();
}

// ── Obligaciones ────────────────────────────────────────────────────────────────────────────────────────────────────

function construirObligaciones(def: DefinicionEscenario, practica: Practica, ahora: Date, id: EspacioEscenario['id']): DatosObligacion[] {
  const d = practica.instantanea();
  const enCursoOCerrada = [EstadoPractica.ACTIVA, EstadoPractica.FINALIZADA, EstadoPractica.CERTIFICADA, EstadoPractica.REPROBADA]
    .includes(d.estado);
  return new ObligacionesDomainService().plantillasPara(practica, d.creadaEn).map((p, i) => {
    const cumplida =
      p.tipo === TipoObligacion.AUTORIZACION_TRATAMIENTO
      || (p.tipo === TipoObligacion.AFILIACION_ARL && d.arlVerificada)
      // La plaza se reporta al iniciar; sin esto, toda práctica en curso aparecería con una obligación vencida.
      || (p.tipo === TipoObligacion.REPORTE_PLAZA_PRACTICA && enCursoOCerrada)
      || (p.tipo === TipoObligacion.CERTIFICACION_PRACTICA && d.estado === EstadoPractica.CERTIFICADA);
    return {
      id: id('obligacion', def.numero, i + 1), practicaId: d.id, tipo: p.tipo,
      estado: cumplida ? EstadoObligacion.CUMPLIDA : EstadoObligacion.PENDIENTE,
      fechaLimite: p.fechaLimite, cumplidaEn: cumplida ? ahora : null, evidenciaDocumentoId: null, observacion: null,
      creadaEn: ahora, actualizadaEn: ahora,
    };
  });
}
