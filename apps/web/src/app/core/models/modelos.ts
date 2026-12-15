/** Contratos compartidos con la API. Reflejan los DTO del backend. */

export type Rol = 'estudiante' | 'tutor' | 'coordinador' | 'analista' | 'director' | 'administrador' | 'empresa' | 'extension' | 'auxiliar';

export type Permiso = 'consulta' | 'escritura';

export type EstadoPractica =
  | 'inscrita' | 'documentacion' | 'en_validacion' | 'activa'
  | 'finalizada' | 'certificada' | 'suspendida' | 'cancelada' | 'anulada' | 'reprobada';

export type SenalAcompanamiento = 'al_dia' | 'requiere_atencion' | 'en_riesgo';

export type EstadoDocumento =
  | 'recibido' | 'analizando' | 'auto_aprobado' | 'en_revision'
  | 'ilegible' | 'devuelto' | 'auto_devuelto' | 'aprobado' | 'rechazado';

export type EstadoEmpresa =
  | 'solicitud_recibida' | 'en_verificacion' | 'requiere_info'
  | 'habilitada' | 'rechazada' | 'suspendida';

export type EstadoVacante =
  | 'borrador' | 'en_validacion' | 'publicada' | 'reportada_spe' | 'cerrada' | 'vencida';

export interface Sesion {
  accessToken: string;
  expiraEn: string;
  id: string;
  nombre: string;
  correo: string;
  rol: Rol;
  permiso?: Permiso;
  escuelas: string[];
  empresaId: string | null;
  modo: 'abierto' | 'oidc';
}

export interface UsuarioDePerfil { id: string; nombre: string; correo: string; detalle: string }

export interface PerfilDisponible {
  rol: Rol;
  id: string;
  nombre: string;
  correo: string;
  descripcion: string;
  /** Todos los usuarios activos del perfil, el predeterminado primero. */
  usuarios: UsuarioDePerfil[];
}

export interface ModoAutenticacion {
  modo: 'abierto' | 'oidc';
  ambiente: string;
  permiteSelectorDePerfil: boolean;
}

export interface DocumentoDelMomento {
  tipo: string;
  estado: EstadoDocumento | null;
  version: number | null;
  aprobado: boolean;
}

export interface AvanceMomento {
  momento: 1 | 2 | 3;
  etiqueta: string;
  documentos: DocumentoDelMomento[];
  exigidos: number;
  cargados: number;
  aprobados: number;
  completo: boolean;
}

export interface AvanceDocumental {
  exigidos: number;
  cargados: number;
  aprobados: number;
  porcentajeCargado: number;
  porcentajeAprobado: number;
  momentos: AvanceMomento[];
  pendientes: string[];
  momentoActual: 1 | 2 | 3 | null;
}

export interface Practica {
  id: string;
  estudianteId: string;
  estudianteNombre: string;
  programaId: string;
  escuelaId: string;
  ciclo: string;
  periodoAcademico: string;
  modalidad: string;
  estado: EstadoPractica;
  estadoSgp: string;
  tutorId: string | null;
  tutorNombre: string | null;
  empresaId: string | null;
  empresaRazonSocial: string | null;
  empresaNit: string | null;
  numeroFur: number | null;
  regional: string | null;
  asignatura: string | null;
  area: string | null;
  cargo: string | null;
  tipoRemuneracion: 'remunerada' | 'no_remunerada' | null;
  /** Quién asume la ARL en esta práctica; `null` en registros anteriores a este dato. */
  responsableArl: 'empresa' | 'cun' | null;
  salario: number | null;
  horario: string | null;
  jefeInmediatoNombre: string | null;
  jefeInmediatoCargo: string | null;
  jefeInmediatoCorreo: string | null;
  jefeInmediatoTelefono: string | null;
  ciudad: string | null;
  funcionesRelevantes: string | null;
  nota: number | null;
  registradaPor: 'estudiante' | 'coordinacion';
  avance: AvanceDocumental;
  /** G2 · solo en el detalle: estado del cargue del estudiante calculado por el servidor. */
  cargueEstudiante?: CargueEstudiante;
  /** G5 · solo en el detalle: estado operativo y, para coordinación/analista, destinos posibles. */
  gobierno?: GobiernoPractica;
  fechaInicio: string | null;
  fechaFin: string | null;
  horasRegistradas: number | null;
  arlVerificada: boolean;
  senal: SenalAcompanamiento;
  disparadoresSenal: string[];
  transicionesPosibles: EstadoPractica[];
  ultimaActividad: string;
}

export interface FiltroPracticas {
  estado?: string; periodo?: string; programa?: string; regional?: string; modalidad?: string;
  nivel?: string; asignacion?: 'asignado' | 'sin_asignacion' | ''; busqueda?: string;
  movimientoDesde?: string; movimientoHasta?: string; cargadoMinimo?: number | null;
  aprobadoMinimo?: number | null; cantidad?: number;
}

export interface RegistroFur {
  periodoAcademico: string; modalidad: string; empresaRazonSocial: string; empresaNit: string;
  area: string; cargo: string; tipoRemuneracion: 'remunerada' | 'no_remunerada'; responsableArl: 'empresa' | 'cun'; salario?: number;
  horario: string; jefeInmediatoNombre: string; jefeInmediatoCargo: string; jefeInmediatoCorreo: string;
  jefeInmediatoTelefono: string; ciudad: string; funcionesRelevantes: string; fechaInicio: string;
  fechaFin: string; aceptaTerminos: boolean; estudianteDocumento?: string;
}

export type VacanteEditable = Partial<Pick<RegistroFur,
  'area' | 'cargo' | 'tipoRemuneracion' | 'salario' | 'horario' | 'jefeInmediatoNombre' | 'jefeInmediatoCargo'
  | 'jefeInmediatoCorreo' | 'jefeInmediatoTelefono' | 'ciudad' | 'funcionesRelevantes'>>;

// ── Periodos y catálogo ──────────────────────────────────────────────────
export type TipoVentana = 'registro_fur' | 'solicitud_arl' | 'cargue_estudiante' | 'cargue_docente' | 'carta_presentacion';

/** G2 · estado efectivo del cargue del estudiante (lo calcula el backend; la interfaz no lo recalcula). */
export type EstadoCargueEstudiante =
  'abierto' | 'aun_no_abre' | 'cerrado_por_fecha' | 'inhabilitado' | 'periodo_inactivo' | 'sin_ventana' | 'sin_periodo';

export interface SubsanacionCargue { tipo: string; vence: string; origen: 'devolucion' | 'bitacora' }

export interface CargueEstudiante {
  permitido: boolean;
  estado: EstadoCargueEstudiante;
  desde: string | null;
  hasta: string | null;
  mensaje: string;
  subsanaciones: SubsanacionCargue[];
}

/** G5 · estados operativos (los técnicos siguen existiendo en `estado`). */
export type EstadoOperativo = 'inscrito' | 'en_practica' | 'anulado' | 'reprobado' | 'cerrado';
export interface DestinoOperativo {
  estado: EstadoOperativo; etiqueta: string; disponible: boolean; motivo: string | null;
  /** Solo administración: «Cerrado» bloqueado por el requisito documental, posible como cierre excepcional. */
  cierreExcepcionalDisponible?: boolean;
}
/** Qué puede editar quien consulta (lo decide el servidor). */
export interface PermisosGobierno { estado: boolean; fechas: boolean; datos: boolean; amplia: boolean }
export interface GobiernoPractica {
  estadoOperativo: EstadoOperativo;
  etiquetaEstadoOperativo: string;
  actualizadaEn: string;
  puedeModificar: boolean;
  permisos?: PermisosGobierno;
  destinos: DestinoOperativo[];
  pendientes: string[];
}

/** Historial de la práctica (solo lectura; proyección de la auditoría). */
export interface CambioHistorial { campo: string; etiqueta: string; anterior: string | null; nuevo: string | null; datoPersonal: boolean }
export interface EntradaHistorial {
  ocurridoEn: string; accion: string; etiquetaAccion: string;
  actorId: string | null; actorNombre: string | null; actorCorreo: string | null; actorRol: string | null; actorRolEtiqueta: string | null;
  motivo: string | null; cambios: CambioHistorial[]; detalles: string[];
}

export interface CargueEstudiantePeriodo {
  habilitado: boolean;
  estado: EstadoCargueEstudiante;
  desde: string | null;
  hasta: string | null;
}
export type CalendarioPeriodo = 'presencial' | 'virtual' | '335';

/** Fechas clave del proceso en el periodo (documento «Periodos académicos y cronograma»). */
export interface CronogramaPeriodo {
  inicio: string;
  limiteRegistro: string | null;
  limiteSolicitudArl: string | null;
  jornadasInduccion: string[];
  fechaCargueDocumentos: string | null;
  cierre: string;
}

export interface Periodo {
  codigo: string; nombre: string; calendario: CalendarioPeriodo;
  fechaInicio: string; fechaFin: string;
  ventanas: Partial<Record<TipoVentana, { desde: string; hasta: string }>>;
  cronograma: CronogramaPeriodo;
  abiertas: Record<TipoVentana, boolean>;
  sincronizacionDocentes: boolean;
  modalidadesHabilitadas: string[];
  modalidadesOfertadas: string[];
  activo: boolean; vigente: boolean; actualizadoEn: string;
  cargueEstudiante: CargueEstudiantePeriodo;
}

/** G6 · distribución de estudiantes por docente facilitador. */
export interface FilaDocenteDistribucion { id: string; nombre: string; escuelas: string[]; actual: number; nuevos: number; final: number }
export interface VistaPreviaDistribucion {
  periodoAcademico: string; periodoActivo: boolean; escuelas: string[] | null;
  pendientes: number; asignables: number; sinDocenteCompatible: number;
  docentes: FilaDocenteDistribucion[];
  noAsignables: { escuelaId: string; cantidad: number; motivo: string }[];
  docentesExcluidos: { id: string; nombre: string; motivo: string }[];
  huella: string; puedeAplicar: boolean; motivoNoAplicable: string | null;
}
export interface ResultadoDistribucion { periodoAcademico: string; asignados: number; docentes: number; sinDocenteCompatible: number }

export interface ModalidadCatalogo {
  modalidad: string; etiqueta: string; etiquetaSgp: string; descripcion: string; articulada: boolean;
  responsableArl: string; solicitudArl: 'si' | 'no' | 'segun_cobertura';
  documentosPorMomento: { momento: 1 | 2 | 3; etiqueta: string; documentos: string[] }[];
  documentosArl: string[]; duracionMesesMinima: number | null; duracionMesesMaxima: number | null;
  fechasDentroDelPeriodo: boolean; condicionesAdicionales: string[];
}

export interface CatalogoProceso {
  estadosSgp: Record<string, string>;
  motivosRechazoArl: { codigo: string; etiqueta: string }[];
  preguntasEvaluaTuProceso: string[];
}

// ── Carta de presentación ────────────────────────────────────────────────
export type EstadoCarta = 'vigente' | 'reemplazada' | 'anulada';
export interface Carta {
  id: string; numeroFur: number | null; practicaId: string | null; estudianteId: string; estudianteNombre: string;
  estudianteDocumento: string | null; periodoAcademico: string; modalidadCarta: 'abierta' | 'con_empresa';
  empresaRazonSocial: string | null; generadaEn: string; generadaPor: string;
  /** Carta digital (con referencia verificable); las históricas tienen referencia nula. */
  referencia: string | null; estado: EstadoCarta; modalidad: string | null; modalidadEtiqueta: string | null;
  destinatario: string; urlVerificacion: string | null; digital: boolean;
  /** Vigencia por fecha (límite de registro del periodo), independiente del estado administrativo. */
  vigencia?: VigenciaCarta; validaHasta?: string | null;
}
/** Vigencia por fecha: pasada la fecha límite de registro del periodo, la carta queda «no vigente». */
export type VigenciaCarta = 'vigente' | 'no_vigente';

export type ResponsableArlCarta = 'empresa' | 'cun' | null;
export interface SolicitudCarta {
  periodoAcademico: string; practicaId?: string; destinatario?: 'generica' | 'empresa'; modalidad?: string; estudianteDocumento?: string;
}
export interface DocumentoCarta {
  encabezado: string[]; fechaLugar: string; destinatario: string[]; saludo: string; parrafos: string[];
  notaVerificacion: string; despedida: string; firmante: string[]; referencia: string;
}
export interface VistaPreviaCarta {
  periodoAcademico: string; ventanaAbierta: boolean; validaHasta?: string | null;
  estudiante: { nombre: string; tipoDocumento: string | null; documento: string; programa: string; nivel: string } | null;
  practicas: { id: string; modalidad: string; modalidadEtiqueta: string; empresa: string | null; responsableArl: ResponsableArlCarta }[];
  modalidadesOfertadas: { modalidad: string; etiqueta: string }[];
  datos: { destinatario: string; tipoDestinatario: 'generica' | 'empresa'; modalidadEtiqueta: string; responsableArl: ResponsableArlCarta; practicaId: string | null } | null;
  documento: DocumentoCarta | null; bloqueos: string[]; advertencias: string[]; puedeGenerar: boolean;
}
/** Carta (no reemplazada ni anulada) en la consulta pública por identificación: lo mínimo, su vigencia y un token de descarga. */
export interface CartaPublica {
  referencia: string; estado: VigenciaCarta; estudiante: string; programa: string; nivel: string; modalidad: string;
  fechaExpedicion: string; destinatario: string; tokenDescarga: string; validaHasta: string | null;
}
export type VerificacionCarta =
  | { encontrada: false }
  | {
    encontrada: true; referencia: string; estado: EstadoCarta | 'no_vigente'; estudiante: string; documento: string; programa: string;
    nivel: string; modalidad: string; fechaExpedicion: string; validaHasta?: string | null;
  };

// ── Bitácora y cierre ────────────────────────────────────────────────────
export type TipoEntradaBitacora =
  | 'mensaje_libre' | 'seguimiento' | 'evaluacion_final' | 'evalua_tu_proceso'
  | 'calificacion_docente' | 'plazo_subsanacion' | 'sistema';

export interface EntradaBitacora {
  id: string; practicaId: string; tipo: TipoEntradaBitacora; etiqueta: string;
  autor: 'estudiante' | 'docente' | 'coordinacion' | 'sistema'; autorId: string | null; autorNombre: string;
  mensaje: string; detalle: Record<string, unknown> | null; venceEl: string | null; creadaEn: string; propia: boolean;
}

export interface EscribirBitacora {
  tipo: TipoEntradaBitacora; mensaje?: string;
  seguimiento?: { fechaVisita: string; modalidadVisita: 'presencial' | 'virtual' | 'telefonica'; contactoNombre: string;
    contactoCargo?: string; contactoArea?: string; sugerenciasPlanMejoramiento?: string; evaluacionJefeInmediato?: string };
  evaluacionFinal?: { desempeno: string; satisfaccionEmpresa: string; retroalimentacionPlanMejoramiento?: string };
  evaluaTuProceso?: { respuestas: { pregunta: number; valor: number }[]; comentario?: string };
  calificacion?: { nota: number };
  subsanacion?: { documentos: string[] };
}

export interface EstadoCierre {
  estado: EstadoPractica; estadoSgp: string; porcentajeAprobado: number; documentosAprobados: boolean;
  evaluaTuProceso: boolean; calificacion: boolean; nota: number | null; aprobada: boolean | null;
  puedeCerrar: boolean; faltantes: string[]; cerradaEn: string | null; preguntasEvaluaTuProceso: string[];
}

// ── Solicitud de ARL ─────────────────────────────────────────────────────
export type EstadoSolicitudArl = 'radicada' | 'aprobada' | 'rechazada' | 'certificado_enviado' | 'anulada';

export interface CriterioArl {
  criterio: string; resultado: 'cumple' | 'no_cumple' | 'revision_manual'; detalle: string; motivo: string | null;
}

export interface SolicitudArl {
  id: string; consecutivo: number | null; practicaId: string; estudianteId: string; estudianteNombre: string;
  estudianteCorreo: string; programaId: string | null; periodoAcademico: string; modalidad: string;
  modalidadEtiqueta: string; tipoIdentificacion: string; numeroIdentificacion: string; fechaInicio: string;
  fechaFin: string; epsNombre: string; epsRegimen: string; fechaExpedicionEps: string | null;
  fechaExpedicionRut: string | null; fechaExpedicionCamara: string | null; documentosExigidos: string[];
  documentos: { tipo: string; documentoId: string; estado: string }[];
  recomendacion: 'aprobar' | 'rechazar' | 'revision_manual' | null; criterios: CriterioArl[];
  estado: EstadoSolicitudArl; motivosRechazo: string[]; motivosRechazoEtiquetas: string[];
  observacion: string | null; decididaPor: string | null; decididaEn: string | null;
  certificadoDocumentoId: string | null; certificadoEnviadoEn: string | null; radicadaEn: string;
}

export interface RadicarArl {
  practicaId?: string; tipoIdentificacion: 'CC' | 'TI' | 'CE' | 'PA'; numeroIdentificacion: string;
  epsNombre: string; epsRegimen: 'convencional' | 'regimen_especial' | 'fomag' | 'epsi';
  fechaExpedicionEps?: string; fechaExpedicionRut?: string; fechaExpedicionCamara?: string;
}

export interface FilaConsolidadoArl {
  consecutivo: number | null; estado: EstadoSolicitudArl; estudianteNombre: string; numeroIdentificacion: string;
  estudianteCorreo: string; programaId: string | null; periodoAcademico: string; modalidad: string;
  fechaInicio: string; fechaFin: string; epsNombre: string; motivos: string[]; decididaEn: string | null;
}

export interface ConsolidadoArl {
  fecha: string; aprobadas: FilaConsolidadoArl[]; rechazadas: FilaConsolidadoArl[]; certificadosEnviados: FilaConsolidadoArl[];
}

// ── Usuarios administrativos, vistas SINU ────────────────────────────────
export interface UsuarioAdministrativo {
  id: string; correo: string; nombre: string; documento: string | null; rol: Rol; rolEtiqueta: string;
  permiso: Permiso; escuelas: string[]; activo: boolean; creadoEn: string; ultimoAccesoEn: string | null;
}

export interface MatriculaSinu {
  documentoEstudiante: string; nombreEstudiante: string; correoInstitucional: string; programaId: string;
  programaNombre: string; escuelaId: string; ciclo: string; periodoAcademico: string; asignaturaPractica: string;
  codigoAsignatura?: string | null; regional?: string | null; telefono?: string | null; semestre?: number | null;
  pensum?: string | null;
}

export interface VistaEstudianteSinu {
  documento: string; matricula: MatriculaSinu | null;
  usuarioSgp: { id: string; nombre: string; correo: string; programaId: string | null; activo: boolean } | null;
  practica: { id: string; numeroFur: number | null; periodoAcademico: string; modalidad: string; estado: EstadoPractica;
    estadoSgp: string; tutorId: string | null; tutorNombre: string | null } | null;
  correspondencia: { campo: string; sinu: string | null; sgp: string | null; coincide: boolean }[];
}

export interface FilaMatriculaSinu {
  matricula: MatriculaSinu; registradaEnSgp: boolean; practicaId: string | null; estadoSgp: string | null; tutorNombre: string | null;
}

export interface ResumenSincronizacion {
  periodoAcademico: string; practicasRevisadas: number; asignadas: number; sinCambios: number; docentesCreados: number;
  sinDocenteEnSinu: { practicaId: string; estudianteDocumento: string | null }[];
}

export interface ReporteTabla {
  columnas: { clave: string; encabezado: string; ancho?: number }[];
  filas: Record<string, string | number | boolean | null>[];
  total: number;
}

export interface Bandera {
  codigo: string;
  capa: number;
  severidad: 'informativa' | 'media' | 'alta' | 'critica';
  mensaje: string;
  mensajeUsuario?: string;
}

export interface Documento {
  id: string;
  practicaId: string;
  tipo: string;
  version: number;
  estado: EstadoDocumento;
  nombreOriginal: string;
  tamanoBytes: number;
  puntaje: number | null;
  banda: 'verde' | 'amarillo' | 'rojo' | null;
  motivoDevolucion: string | null;
  cargadoEn: string;
  banderas?: Bandera[];
  /** Solo roles internos; el estudiante nunca lo recibe. */
  lectura?: LecturaAsistida | null;
}

export interface SenalPreverificacion {
  codigo: string;
  resultado: 'ok' | 'advertencia' | 'critico';
  detalle: string;
}

export interface Empresa {
  id: string;
  razonSocial: string;
  nit: string;
  estado: EstadoEmpresa;
  semaforo: 'verde' | 'amarillo' | 'rojo';
  solicitanteNombre: string;
  solicitanteCorreo: string;
  solicitadaEn: string;
  senales?: SenalPreverificacion[];
}

/** Cumplimiento V3 · categoría operativa de una obligación aplicable (la calcula el servidor desde el semáforo). */
export type CategoriaCumplimiento = 'cumplida' | 'vencida' | 'proxima' | 'en_plazo';
export type SemaforoObligacion = 'cumplida' | 'vencida' | 'critica' | 'alerta' | 'vigente';

export interface FilaCumplimiento {
  obligacionId: string;
  tipo: string;
  norma: string;
  responsable: string;
  efecto: string;
  estado: string;
  categoria: CategoriaCumplimiento;
  semaforo: SemaforoObligacion;
  fechaLimite: string;
  /** Calculado en el servidor (negativo = días de vencida). */
  diasRestantes: number;
  practicaId: string;
  practicaEstado: string;
  periodo: string;
  estudianteNombre: string;
  programaId: string;
  escuelaId: string;
  escuelaNombre: string | null;
}

export interface ConteoCumplimiento { aplicables: number; cumplidas: number; enPlazo: number; proximas: number; vencidas: number }

export interface FiltrosCumplimiento {
  periodo: string; escuela: string; programa: string; tipo: string; estado: '' | CategoriaCumplimiento; busqueda: string; pagina: number;
}

/** GET /cumplimiento/tablero. Inicio usa solo `practicasBloqueadas`; `resumen` se conserva por compatibilidad. */
export interface TableroCumplimiento {
  generadoEn: string;
  alcance: { tipo: 'institucional' | 'escuelas' | 'asignados'; escuelas: string[] };
  filtros: { periodo: string | null; escuela: string | null; programa: string | null; tipo: string | null; estado: CategoriaCumplimiento | null; busqueda: string | null };
  opciones: { periodos: string[]; escuelas: { codigo: string; nombre: string }[]; programas: string[]; tipos: { tipo: string; norma: string; descripcion: string }[] };
  indicadores: ConteoCumplimiento & { noAplica: number };
  porTipo: (ConteoCumplimiento & { tipo: string; norma: string })[];
  atencion: { total: number; filas: FilaCumplimiento[] };
  listado: { total: number; pagina: number; tamano: number; paginas: number; filas: FilaCumplimiento[] };
  resumen: Record<SemaforoObligacion, number>;
  practicasBloqueadas: number;
}

export interface Vacante {
  id: string;
  empresaId: string;
  empresaRazonSocial: string | null;
  marco: 'practica' | 'laboral';
  titulo: string;
  descripcion: string;
  funciones: string;
  requisitos: string;
  codigoCno: string;
  codigoCiiu: string;
  divipolaMunicipio: string;
  nivelEducativo: string;
  vacantesDisponibles: number;
  estado: EstadoVacante;
  publicadaEn: string | null;
  vigenteHasta: string | null;
}

export interface Hallazgo {
  categoria: string;
  fragmento: string;
  norma: string;
}

export interface ResultadoAntidiscriminacion {
  publicable: boolean;
  hallazgos: Hallazgo[];
}

export interface MetricasCaptura {
  varianzaLaplaciano: number;
  luminanciaMedia: number;
  porcentajeSaturados: number;
  anchoPx: number;
  altoPx: number;
}

export interface EstadoCatalogo {
  nombre: string;
  estado: 'completo' | 'parcial' | 'ausente';
  filasCargadas: number;
  filasEsperadas: number | null;
  fuente: string | null;
  urlOficial: string | null;
  justificacion: string | null;
}

// ── Centro de ayuda y PQRS ──────────────────────────────────────────────
export type CategoriaPqrs =
  | 'inicio_y_requisitos_de_practicas' | 'modalidades_y_duracion_de_practicas' | 'carta_de_presentacion'
  | 'registro_y_documentos_en_sgp' | 'afiliacion_y_cobertura_de_arl_y_eps' | 'acta_de_inicio_y_fechas'
  | 'acompanamiento_y_seguimiento_de_practicas' | 'plan_de_mejoramiento' | 'notas_y_situacion_academica'
  | 'contrato_de_aprendizaje_y_cadena_de_formacion' | 'certificados_y_experiencia_profesional'
  | 'soporte_tecnico_del_sgp' | 'fechas_y_cronograma' | 'tickets_y_seguimiento_de_solicitudes'
  | 'apoyo_laboral' | 'convenios';

export interface CategoriaAyuda { clave: CategoriaPqrs; etiqueta: string; pantallas: string[] }

export interface PreguntaFrecuente { numero: number; categoria: CategoriaPqrs; pregunta: string; respuesta: string }

export type TipoPqrs = 'peticion' | 'queja' | 'reclamo' | 'sugerencia';
export type EstadoPqrs = 'radicada' | 'en_tramite' | 'respondida' | 'cerrada' | 'unificada';

export interface RadicarPqrs { tipo: TipoPqrs; categoria: CategoriaPqrs | ''; asunto: string; descripcion: string; practicaId?: string | null }

export interface Pqrs {
  id: string; radicado: number | null; estudianteId: string;
  estudiante: { nombre: string; correo: string } | null;
  practicaId: string | null; tipo: TipoPqrs; categoria: CategoriaPqrs; categoriaEtiqueta: string;
  asunto: string; descripcion: string; estado: EstadoPqrs;
  respuesta: string | null; respondidaPor: string | null; respondidaEn: string | null;
  unificadaConId: string | null; unificadaConRadicado: number | null;
  radicadaEn: string; actualizadaEn: string;
  sugerencias?: PreguntaFrecuente[];
}

// ── Costos de IA y lectura asistida ─────────────────────────────────────
export type RecomendacionModeloIa = 'principal' | 'alternativa' | 'escalamiento' | 'no_recomendado';

/** Cómo cobra el modelo las imágenes (y las páginas de un PDF, que viajan como imagen). */
export type ReglaImagenIa =
  | { tipo: 'parches'; multiplicador: number; topeParches: number; publicada: boolean }
  | { tipo: 'mosaicos'; base: number; porMosaico: number };

export interface ConfiguracionIa {
  driver: string; modelo: string; esfuerzo: string; topeDiarioUsd: number;
  tarifasVigentesDesde: string; fuenteTarifas: string;
}

export interface TarifaIa {
  id: string; proveedor: 'openai' | 'anthropic'; familia: string;
  entradaUsdPorMillon: number; entradaCacheUsdPorMillon: number; factorEscrituraCache: number;
  salidaUsdPorMillon: number; descuentoLotePorcentaje: number; razonador: boolean; imagen: ReglaImagenIa;
  retiro: string | null; recomendacion: RecomendacionModeloIa; nota: string;
}

export interface SupuestosEstimacionIa {
  anchoPaginaPx: number; altoPaginaPx: number; tokensTextoPorPagina: number;
  tokensRespuesta: number; tokensRazonamiento: number; factorReenvios: number;
}

export interface EstimacionDocumentoIa {
  tipo: string; nombre: string; paginas: number; tokensEntrada: number; tokensSalida: number; costoUsd: number;
}

export interface EstimacionModalidadIa {
  modalidad: string; etiqueta: string; articulada: boolean; documentos: EstimacionDocumentoIa[];
  totalDocumentos: number; totalPaginas: number; tokensEntrada: number; tokensSalida: number;
  /** Una sola lectura por documento. */
  costoUsd: number;
  /** Con el factor de reenvíos: la cifra que conviene presupuestar. */
  costoConReenviosUsd: number;
}

export interface EstimacionIa {
  modelo: string; tarifa: TarifaIa; tarifaExacta: boolean; supuestos: SupuestosEstimacionIa;
  tokensImagenPorPagina: number; modalidades: EstimacionModalidadIa[];
  promedioEstudianteUsd: number; minimoEstudianteUsd: number; maximoEstudianteUsd: number; porMilEstudiantesUsd: number;
}

export interface ComparativaModeloIa {
  modelo: string; familia: string; recomendacion: RecomendacionModeloIa; retiro: string | null;
  entradaUsdPorMillon: number; salidaUsdPorMillon: number; costoPorPaginaUsd: number;
  promedioEstudianteUsd: number; minimoEstudianteUsd: number; maximoEstudianteUsd: number; porMilEstudiantesUsd: number;
}

export interface GastoPorClave {
  clave: string; etiqueta: string; documentos: number; tokensEntrada: number; tokensSalida: number; costoUsd: number;
}

export interface GastoPorEstudiante {
  estudianteId: string; nombre: string; periodoAcademico: string;
  modalidad: string; modalidadEtiqueta: string; documentos: number; tokensEntrada: number; tokensSalida: number;
  costoUsd: number; ultimaLectura: string;
}

export interface ResumenGastoIa {
  filtro: { periodoAcademico: string | null; desde: string | null; hasta: string | null };
  periodosDisponibles: string[];
  totales: {
    costoUsd: number; documentos: number; estudiantes: number; tokensEntrada: number; tokensSalida: number;
    costoPromedioDocumentoUsd: number; costoPromedioEstudianteUsd: number;
    /** Documentos leídos sin costo (simulado, PDF417): el pipeline corrió sin IA. */
    documentosSinCosto: number;
  };
  gastoHoyUsd: number; topeDiarioUsd: number;
  porModelo: GastoPorClave[]; porTipo: GastoPorClave[]; porModalidad: GastoPorClave[]; porPeriodo: GastoPorClave[];
  porEstudiante: GastoPorEstudiante[];
}

export interface HallazgoLectura {
  codigo: string; enunciado: string; cumple: 'si' | 'no' | 'no_determinable'; detalle: string | null; causalDevolucion: boolean;
}

export interface CampoLectura { valor: string | null; confianza: number; evidencia: string | null }

/** Resumen de la lectura asistida de un documento. Solo llega a roles internos. */
export interface LecturaAsistida {
  proveedor: string; modelo: string; tipoDetectado: string | null; ilegible: boolean; motivoIlegible: string | null;
  resumen: string | null; hallazgos: HallazgoLectura[]; tokensEntrada: number; tokensSalida: number; costoUsd: number;
  leidoEn: string | null; campos: Record<string, CampoLectura>;
}

// ── Validación de EPS · consulta ADRES asistida ─────────────────────────────

export type EstadoAdres =
  | 'no_requerido' | 'pendiente' | 'en_consulta' | 'evidencia_recibida' | 'procesado' | 'error' | 'no_determinable';

export interface ComparacionTriple {
  campo: string; sipra: string | null; certificado: string | null; adres: string | null;
  resultado: 'coincide' | 'diferente' | 'no_disponible'; conflictos: string[]; critico: boolean;
  /** Certificado frente a SIPRA en campos de identidad; un dato ausente es «insuficiente», nunca «coincide». */
  certificadoVsSipra?: 'coincide' | 'diferente' | 'insuficiente';
}

export interface FilaBandejaAdres {
  validacionId: string; documentoId: string;
  estudiante: { nombre: string; documentoEnmascarado: string };
  metodoValidacion: 'qr_oficial' | 'sin_verificar'; afiliacion: string; estadoAdres: EstadoAdres;
  recomendacion: string | null; responsable: string | null; reservaHasta: string | null; actualizadaEn: string;
}

export interface ConsultaAdresPreparada {
  estado: 'preparada' | 'requiere_tipo_documento';
  consultaId?: string; tipoDocumento?: string; numeroDocumento?: string; portalUrl?: string; venceEn?: string;
  instrucciones?: string[]; opciones?: string[]; sugerencia?: string | null;
}

export interface ResultadoAdres {
  validacionId: string; estadoAdres: EstadoAdres; afiliacion: string; recomendacion: string | null; error: string | null;
  duplicada: boolean; comparacion: ComparacionTriple[];
}

// ── Mesa operativa de EPS ───────────────────────────────────────────────────

export type EstadoReservaMesa = 'libre' | 'mia' | 'ajena' | 'vencida';

export interface ReservaMesa { estado: EstadoReservaMesa; responsable: string | null; hasta: string | null }

export interface PrioridadMesa { puntaje: number; razones: string[] }

export interface FilaMesa {
  validacionId: string; documentoId: string;
  estudiante: { nombre: string; documentoEnmascarado: string };
  programa: string; modalidad: string; periodo: string; fechaInicioPractica: string | null;
  versionDocumento: number; totalVersiones: number; recibidaEn: string; procesamiento: string;
  autenticidad: string; afiliacion: string; estadoAdres: EstadoAdres; recomendacion: string;
  discrepancias: { criticas: number; informativas: number }; decision: string;
  prioridad: PrioridadMesa; reserva: ReservaMesa;
}

export interface KpisMesa {
  abiertas: number; pendientes: number; enRevision: number; pendientesAdres: number; conDiscrepancias: number;
  candidatos: number; asignadosAMi: number; misPorVencer: number;
}

export interface ListadoMesa {
  kpis: KpisMesa; total: number; pagina: number; limite: number; truncado: boolean; mostrando: number; filas: FilaMesa[];
  filtrosDisponibles: { periodos: string[]; programas: string[]; modalidades: string[] }; generadoEn: string;
}

export interface FiltrosMesa {
  estadoAdres?: string; autenticidad?: string; afiliacion?: string; recomendacion?: string; responsable?: string;
  periodo?: string; programa?: string; modalidad?: string; desde?: string; hasta?: string;
  conDiscrepancias?: string; soloMios?: string; reserva?: string; buscar?: string; orden?: string; pagina?: number;
}

export interface DiscrepanciaLegible {
  severidad: 'critica' | 'informativa' | 'insuficiente'; campo: string; titulo: string; explicacion: string;
  /** Causa lógica y fuentes enfrentadas (ver `claveDiscrepancia` en el API). */
  codigo?: string; fuentes?: string[];
}

export interface EventoHistorial { fecha: string; tipo: string; titulo: string; actor: string | null; detalle: string | null }

export interface DetalleMesa {
  caso: {
    validacionId: string; documentoId: string; practicaId: string;
    estudiante: { nombre: string; documento: string | null; documentoEnmascarado: string };
    programa: string; modalidad: string; periodo: string; fechaInicioPractica: string | null;
    esVersionVigente: boolean; version: number; totalVersiones: number; decision: string; decididoEn: string | null;
  };
  acceso: {
    puedeVerValores: boolean; esMia: boolean; reserva: ReservaMesa; puedeDecidir: boolean; puedeConsultarAdres: boolean;
    motivoSinAcceso: string | null;
  };
  certificado: {
    nombreOriginal: string; mime: string; tamanoBytes: number; version: number; cargadoEn: string; estadoDocumento: string;
    metodoExtraccion: 'texto_nativo' | 'ocr' | 'mixto' | 'desconocido'; vigencia: string;
    /** Si el certificado llegó a leerse: una ausencia de lectura no es un resultado con campos vacíos. */
    lectura: { estado: 'leida' | 'sin_lectura' | 'pendiente' | 'fallida'; motivo: string | null };
    /** Tipo documental por contenido (`null` = anterior a la clasificación). `no_determinable` no es «incorrecto». */
    clasificacion: { tipo: 'certificado_eps_probable' | 'documento_incorrecto' | 'no_determinable' | null; motivos: string[] };
    vigenciaDetalle: { fechaExpedicion: string | null; diasTranscurridos: number | null; diasVigencia: number | null };
    campos: Array<{ campo: string; etiqueta: string; valor: string | null; fuente: 'texto_nativo' | 'ocr' | 'qr' | null }>;
  };
  autenticidad: {
    estado: string; metodo: 'verificador_oficial' | 'ninguno'; verificador: string | null; verificadoEn: string | null;
    qrHallados: number; explicacion: string;
  };
  afiliacion: {
    estado: string; fuente: 'adres_bdua' | 'verificador_oficial' | 'ninguna'; consultadoEn: string | null;
    fuenteActualizadaEn: string | null; estadoAdres: EstadoAdres;
    frescura: { politicaDefinida: boolean; dias: number | null; vencida: boolean | null; diasDesdeConsulta: number | null };
  };
  comparacion: ComparacionTriple[];
  discrepancias: DiscrepanciaLegible[];
  recomendacion: {
    codigo: string; titulo: string; explicacion: string; esDecision: false;
    /** Las demás condiciones que también aplican, en orden de importancia. */
    tambien: Array<{ codigo: string; titulo: string }>;
  };
  adres: {
    estado: EstadoAdres; tipoDocumento: string | null; error: string | null; cargadaEn: string | null;
    /** Lo leído del resultado de ADRES; `null` mientras no haya resultado leído. */
    resultado: {
      tipoDocumento: string | null; numeroDocumento: string | null; nombre: string | null; entidad: string | null; regimen: string | null;
      estado: string | null; tipoAfiliado: string | null; fechaAfiliacion: string | null; fechaFinalizacion: string | null;
      afiliacionContinua: boolean; fechaConsulta: string | null;
    } | null;
  };
  evidencias: Array<{ id: string; tipo: string; fuente: string; metodo: string; resultado: string; fecha: string; error: string | null }>;
  historial: EventoHistorial[];
  versiones: Array<{ documentoId: string; version: number; cargadoEn: string; estado: string; esVigente: boolean; esEsta: boolean }>;
  metricas: { recibidaEn: string | null; primeraRevisionEn: string | null; decididoEn: string | null; horasHastaDecision: number | null; reenvios: number };
  prioridad: PrioridadMesa;
  retencion: string;
}

export interface SupervisionMesa {
  abiertas: number; sinAsignar: number; horasMediasHastaPrimeraRevision: number | null;
  funcionarios: Array<{
    funcionarioId: string; nombre: string; rol: string; reservasVigentes: number; reservasPorVencer: number;
    decididas7Dias: number; horasMediasHastaDecision: number | null;
  }>;
}

export interface ResultadoTomarSiguiente { estado: 'tomado' | 'sin_casos'; validacionId?: string; mensaje?: string }

export type MotivoDevolucionEps =
  | 'documento_ilegible' | 'certificado_vencido' | 'datos_no_coinciden' | 'certificado_incorrecto' | 'falta_informacion' | 'otro';

export interface DecisionMesa { decision: 'aprobar' | 'devolver' | 'rechazar'; motivo?: MotivoDevolucionEps; justificacion?: string }
// ── Mesa de Actas de Iniciación ────────────────────────────────────────────

export interface ReservaActa { estado: 'libre' | 'mia' | 'otro' | 'vencida'; por: string | null; hasta: string | null; minutosRestantes: number | null }
export interface PrioridadActa { puntaje: number; razones: string[] }

export interface ItemBandejaActa {
  validacionId: string; practicaId: string; estudiante: { nombre: string }; empresa: string | null; modalidad: string;
  fechaInicio: string | null; version: number; esReenvio: boolean; estado: string; tipoActa: string | null;
  remuneracionActa: string | null; responsableArlActa: string | null; firmaEmpresa: string | null; firmaPracticante: string | null;
  hayDiscrepanciaCritica: boolean; recomendacion: string; prioridad: PrioridadActa; reserva: ReservaActa;
  recibidaEn: string | null; diasEnBandeja: number | null; datosPracticaCambiaronDespuesDeDecision: boolean; inconsistenciaOperativa: boolean;
}

export interface ListadoBandejaActa {
  kpis: {
    abiertas: number; libres: number; mias: number; conDiscrepanciaCritica: number; documentoIncorrecto: number;
    tomadas: number; porVencer: number; firmasPendientes: number;
  };
  total: number;
  items: ItemBandejaActa[];
}

export interface FiltrosActas {
  estado?: string; remuneracion?: string; responsableArl?: string; conDiscrepancias?: string; documentoIncorrecto?: string;
  firmas?: string; reenvio?: string; reserva?: string; antiguedadMinDias?: string; prioridadMinima?: string; buscar?: string;
}

export interface CampoComparadoActa {
  campo: string; etiqueta: string; sipra: string | null; acta: string | null; resultado: string; criticidad: string; nota: string | null;
}

export interface DetalleActa {
  validacionId: string; practicaId: string; documentoId: string; version: number; vigente: boolean; estado: string; recomendacion: string;
  prioridad: PrioridadActa; reserva: ReservaActa; puedeDecidir: boolean;
  inconsistenciaOperativa: { estadoDocumento: string; mensaje: string } | null;
  /** Cómo se leyó el documento: con OCR lo leído se revisa contra el documento; no es una certeza. */
  lectura: { metodo: 'texto' | 'ocr' | null; dudosa: boolean };
  estudiante: { nombre: string; documento: string | null; documentoEnmascarado: string; programa: string | null };
  practica: { empresa: string | null; nit: string | null; modalidad: string; fechaInicio: string | null; fechaFin: string | null };
  responsableArlSugeridoPorModalidad: string | null;
  resumen: {
    clasificacion: string | null; remuneracionSipra: string | null; remuneracionActa: string | null; responsableArlSipra: string | null;
    responsableArlActa: string | null; firmaEmpresa: string | null; firmaPracticante: string | null;
  };
  comparacion: {
    veredicto: string | null; comparadaEn: string | null; vigente: boolean; campos: CampoComparadoActa[];
    discrepancias: Array<{ campo: string; codigo: string; severidad: string; mensaje: string }>;
  } | null;
  datosPracticaCambiaronDespuesDeDecision: string | null;
  decision: { estado: string; por: string | null; en: string | null; motivo: string | null } | null;
  versiones: Array<{
    validacionId: string; documentoId: string; version: number; vigente: boolean; estado: string; tipoActa: string | null;
    cargadaEn: string | null; decididaEn: string | null;
  }>;
  historial: Array<{ fecha: string; tipo: string; etiqueta: string; resultado: string; ronda: number; actor: string | null }>;
}

/** Un motivo de devolución, tal como lo entrega la API (fuente única del catálogo). */
export interface MotivoDevolucionActa {
  codigo: string; titulo: string; mensajeEstudiante: { que: string; hacer: string }; requiereDetalle: boolean;
}

export interface DecisionActa { decision: 'aprobar' | 'devolver' | 'rechazar'; motivo?: string; justificacion?: string }

export interface SupervisionActa {
  abiertas: number; libres: number; tomadas: number; porVencer: number; vencidas: number; porEstado: Record<string, number>;
  inconsistentes: number; inconsistencias: Array<{ validacionId: string; documentoId: string; estadoDocumento: string; version: number }>;
  conDiscrepanciaCritica: number; documentoIncorrecto: number;
  funcionarios: Array<{ funcionarioId: string; nombre: string; rol: string; reservasVigentes: number; reservasPorVencer: number; decididas7Dias: number }>;
}

export interface EstadoActaEstudiante {
  practicaId: string; estado: string; etiqueta: string; que: string; hacer: string; puedeReenviar: boolean; versionActual: number | null;
  versiones: Array<{ version: number; etiqueta: string; cargadaEn: string }>;
}

export interface CorreccionDatosPractica {
  practicaId: string; tipoRemuneracion: string | null; responsableArl: string | null;
  actaIniciacion: 'sin_acta' | 'sin_calculo' | 'recalculada' | 'marcada_posterior_a_decision' | 'sin_cambios';
}

// ── Mesa de RUT ────────────────────────────────────────────────────────────

export interface ReservaRut { estado: 'libre' | 'mia' | 'otro' | 'vencida'; por: string | null; hasta: string | null; minutosRestantes: number | null }
export interface PrioridadRut { puntaje: number; razones: string[] }

export interface ItemBandejaRut {
  validacionId: string; practicaId: string; estudiante: { nombre: string }; empresa: string | null;
  tipoRut: 'persona_natural' | 'persona_juridica' | null; tipoEsperado: string; tipoDetectado: string | null; personaDistinta: boolean;
  version: number; esReenvio: boolean; estado: string; hayDiscrepancia: boolean; lecturaDudosa: boolean; recomendacion: string;
  prioridad: PrioridadRut; reserva: ReservaRut; recibidaEn: string; diasEnBandeja: number;
  datosSipraCambiaronDespuesDeDecision: boolean; inconsistenciaOperativa: boolean;
}

export interface ListadoBandejaRut {
  kpis: {
    abiertas: number; libres: number; mias: number; tomadas: number; porVencer: number; conDiscrepancia: number;
    documentoIncorrecto: number; lecturaDudosa: number; personaDistinta: number;
  };
  total: number;
  items: ItemBandejaRut[];
}

export interface FiltrosRut {
  estado?: string; tipoPersona?: string; conDiscrepancias?: string; documentoIncorrecto?: string; lecturaDudosa?: string;
  personaDistinta?: string; reenvio?: string; reserva?: string; antiguedadMinDias?: string; prioridadMinima?: string; buscar?: string;
}

export interface CampoComparadoRut {
  campo: string; etiqueta: string; sipra: string | null; rut: string | null;
  resultado: 'coincide' | 'diferente' | 'informacion_insuficiente' | 'no_aplica' | 'informativo';
  resultadoTexto: string; criticidad: 'critico' | 'informativo'; advertencia: string | null;
}

export interface DetalleRut {
  validacionId: string; practicaId: string; documentoId: string; version: number; vigente: boolean; estado: string; recomendacion: string;
  prioridad: PrioridadRut; reserva: ReservaRut; puedeDecidir: boolean;
  tipoEsperado: string | null; tipoDetectado: string | null; tipoPersona: string | null;
  lectura: { metodo: 'texto' | 'ocr' | null; dudosa: boolean; aviso: string | null };
  autenticidad: { estado: string; qr: 'detectado' | 'no_determinado'; destinoOficialDian: boolean; aviso: string };
  estudiante: { nombre: string; documento: string | null; documentoEnmascarado: string };
  practica: { empresa: string | null; nit: string | null };
  comparacion: { veredicto: string | null; calculadaEn: string | null; campos: CampoComparadoRut[] } | null;
  avisoDatosSipra: string | null; datosSipraCambiaronEn: string | null;
  decision: { estado: string; por: string | null; en: string; motivo: string | null } | null;
  versiones: Array<{ validacionId: string; documentoId: string; version: number; vigente: boolean; estado: string; motivo: string | null; cargadaEn: string; decididaEn: string | null }>;
  historial: Array<{ fecha: string; tipo: string; etiqueta: string; resultado: string; ronda: number; actor: string | null }>;
  inconsistenciaOperativa: { estadoDocumento: string; mensaje: string } | null;
}

/** Un motivo de devolución del RUT, tal como lo entrega la API (fuente única del catálogo). */
export interface MotivoDevolucionRut {
  codigo: string; titulo: string; mensajeEstudiante: { que: string; hacer: string }; requiereDetalle: boolean; aplicaA: string[];
}

export interface DecisionRut { decision: 'aprobar' | 'devolver' | 'rechazar'; motivo?: string; justificacion?: string }

export interface SupervisionRut {
  abiertas: number; libres: number; tomadas: number; porVencer: number; vencidas: number; conDiscrepancia: number;
  documentoIncorrecto: number; lecturaDudosa: number; personaDistinta: number; porEstado: Record<string, number>;
  funcionarios: Array<{ funcionarioId: string; nombre: string; rol: string; reservasVigentes: number; reservasPorVencer: number; decididas7Dias: number }>;
}

export interface EstadoRutEstudiante {
  estado: 'pendiente' | 'en_procesamiento' | 'en_revision' | 'necesita_correccion' | 'aprobado' | 'rechazado';
  etiqueta: string; que: string; hacer: string; puedeReenviar: boolean;
}

// ── Mesa de Cámara de Comercio ─────────────────────────────────────────────

export type ReservaCamara = ReservaRut;
export type PrioridadCamara = PrioridadRut;

export interface ItemBandejaCamara {
  validacionId: string; practicaId: string; estudianteId: string; documentoId: string; tipo: 'camara_comercio'; estado: string;
  estadoHumano: { etiqueta: string; nivel: 'ok' | 'atencion' | 'alerta' }; reserva: ReservaCamara; problemaPrincipal: string | null; fechaCarga: string;
  estudiante: { nombre: string }; modalidad: string | null; empresa: string | null; tipoEsperado: string; tipoDetectado: string | null;
  tipoCertificado: 'persona_natural' | 'persona_juridica' | null; personaDistinta: boolean; version: number; esReenvio: boolean;
  hayDiscrepancia: boolean; representanteDiferente: boolean; matriculaCancelada: boolean; lecturaDudosa: boolean; lecturaOcr: boolean;
  recomendacion: string; prioridad: PrioridadCamara; diasEnBandeja: number; datosSipraCambiaronDespuesDeDecision: boolean; inconsistenciaOperativa: boolean;
}

export interface ListadoBandejaCamara {
  kpis: {
    abiertas: number; libres: number; mias: number; tomadas: number; porVencer: number; conDiscrepancia: number;
    documentoIncorrecto: number; lecturaDudosa: number; personaDistinta: number;
  };
  total: number;
  items: ItemBandejaCamara[];
}

export type FiltrosCamara = FiltrosRut;

export interface CampoComparadoCamara {
  campo: string; etiqueta: string; sipra: string | null; camara: string | null;
  resultado: 'coincide' | 'diferente' | 'informacion_insuficiente' | 'no_aplica' | 'informativo';
  resultadoTexto: string; criticidad: 'critico' | 'importante' | 'informativo'; causa: string | null; advertencia: string | null;
}

export interface DetalleCamara {
  validacionId: string; practicaId: string; estudianteId: string; documentoId: string; tipo: 'camara_comercio'; estado: string;
  estadoHumano: { etiqueta: string; nivel: 'ok' | 'atencion' | 'alerta' }; reserva: ReservaCamara; problemaPrincipal: string | null; fechaCarga: string;
  version: number; vigente: boolean; recomendacion: string;
  resumen: { etiqueta: string; nivel: 'ok' | 'atencion' | 'alerta'; problemaPrincipal: string | null };
  prioridad: PrioridadCamara; puedeDecidir: boolean;
  aprobarExigeJustificacion: boolean; minimoJustificacionAprobar: number; minimoJustificacionRechazar: number;
  tipoEsperado: string | null; tipoDetectado: string | null; tipoCertificado: 'persona_natural' | 'persona_juridica' | null; certificado: string | null;
  lectura: { metodo: 'texto' | 'ocr' | null; dudosa: boolean; aviso: string | null };
  estudiante: { nombre: string }; practica: { empresa: string | null; nit: string | null; modalidad: string | null };
  criticos: CampoComparadoCamara[];
  representante: (CampoComparadoCamara & { aviso: string | null }) | null;
  informativos: Array<{ campo: string; etiqueta: string; valor: string | null }>;
  estadoRegistral: { estado: 'activo' | 'cancelado' | 'otro' | 'no_determinable'; etiqueta: string; alerta: string | null };
  renovacion: { ultimoAnioRenovado: number | null; fechaRenovacion: string | null };
  expedicion: { fecha: string | null; diasDesdeExpedicion: number | null; politicaDias: number | null; cumplePolitica: boolean | null };
  verificacion: {
    codigoDetectado: boolean; urlDetectada: boolean; firmaPdfPresente: boolean | null; disponibleHasta: string | null;
    autenticidad: { estado: string; etiqueta: string; aviso: string };
  };
  comparacion: { veredicto: string | null; calculadaEn: string | null } | null;
  avisoDatosSipra: string | null; datosSipraCambiaronEn: string | null;
  decision: { estado: string; por: string | null; en: string; motivo: string | null } | null;
  versiones: Array<{ validacionId: string; documentoId: string; version: number; vigente: boolean; estado: string; motivo: string | null; cargadaEn: string; decididaEn: string | null }>;
  historial: Array<{ fecha: string; tipo: string; etiqueta: string; resultado: string; ronda: number; actor: string | null }>;
  inconsistenciaOperativa: { estadoDocumento: string; mensaje: string } | null;
}

/** Un motivo de devolución de la Cámara, tal como lo entrega la API (fuente única del catálogo). */
export type MotivoDevolucionCamara = MotivoDevolucionRut;

export interface DecisionCamara { decision: 'aprobar' | 'devolver' | 'rechazar'; motivo?: string; justificacion?: string; confirmar?: boolean }

export type SupervisionCamara = SupervisionRut;
export type EstadoCamaraEstudiante = EstadoRutEstudiante;
