/**
 * M11 — Registro inmutable. La tabla no otorga UPDATE ni DELETE a los roles de
 * aplicación (ver migración). Ninguna función puede modificar el histórico.
 */
export enum AccionAuditada {
  EVALUACION_S3_INICIADA = 'evaluacion_s3_iniciada',
  EVALUACION_S3_PAUSADA = 'evaluacion_s3_pausada',
  EVALUACION_S3_REANUDADA = 'evaluacion_s3_reanudada',
  EVALUACION_S3_CANCELADA = 'evaluacion_s3_cancelada',
  EVALUACION_S3_ERRORES_REINTENTADOS = 'evaluacion_s3_errores_reintentados',
  /** Cédula/nombre en claro de una carpeta de la contingencia S3 (solo el hecho; nunca el valor). */
  CEDULA_CONTINGENCIA_CONSULTADA = 'cedula_contingencia_consultada',
  SESION_INICIADA = 'sesion_iniciada',
  EXPEDIENTE_CONSULTADO = 'expediente_consultado',
  DOCUMENTO_VISUALIZADO = 'documento_visualizado',
  DOCUMENTO_DESCARGADO = 'documento_descargado',
  DOCUMENTO_CARGADO = 'documento_cargado',
  DECISION_DOCUMENTO = 'decision_documento',
  DECISION_EMPRESA = 'decision_empresa',
  TRANSICION_PRACTICA = 'transicion_practica',
  OBLIGACION_CUMPLIDA = 'obligacion_cumplida',
  VACANTE_PUBLICADA = 'vacante_publicada',
  VACANTE_BLOQUEADA_ANTIDISCRIMINACION = 'vacante_bloqueada_antidiscriminacion',
  REPORTE_GENERADO = 'reporte_generado',
  CERTIFICADO_EMITIDO = 'certificado_emitido',
  AUTORIZACION_TRATAMIENTO = 'autorizacion_tratamiento',
  ACCESO_FUERA_DE_ALCANCE = 'acceso_fuera_de_alcance',
  NOTIFICACION_ENVIADA = 'notificacion_enviada',
  PARAMETRO_CAMBIADO = 'parametro_cambiado',
  REGISTRO_FUR = 'registro_fur',
  VACANTE_PRACTICA_ACTUALIZADA = 'vacante_practica_actualizada',
  /** G5 · modificación controlada (coordinación/analista): un solo evento con `cambios: { campo: { de, a } }`. */
  PRACTICA_MODIFICADA = 'practica_modificada',
  /** G5 · cambio manual de estado operativo (Inscrito, En práctica, Anulado, Reprobado, Cerrado). */
  ESTADO_OPERATIVO_CAMBIADO = 'estado_operativo_cambiado',
  // G6 · distribución de docentes facilitadores
  DISTRIBUCION_DOCENTES_APLICADA = 'distribucion_docentes_aplicada',
  TUTOR_ASIGNADO = 'tutor_asignado',
  CARTA_PRESENTACION_GENERADA = 'carta_presentacion_generada',
  CARTA_DESCARGADA = 'carta_descargada',
  CARTA_ANULADA = 'carta_anulada',
  CARTA_CONSULTADA_PUBLICAMENTE = 'carta_consultada_publicamente',
  CARTA_DESCARGADA_PUBLICAMENTE = 'carta_descargada_publicamente',
  BITACORA_REGISTRADA = 'bitacora_registrada',
  CALIFICACION_REGISTRADA = 'calificacion_registrada',
  PRACTICA_CERRADA = 'practica_cerrada',
  SOLICITUD_ARL_RADICADA = 'solicitud_arl_radicada',
  DECISION_SOLICITUD_ARL = 'decision_solicitud_arl',
  CERTIFICADO_ARL_ENVIADO = 'certificado_arl_enviado',
  USUARIO_CREADO = 'usuario_creado',
  USUARIO_ACTUALIZADO = 'usuario_actualizado',
  SINCRONIZACION_DOCENTES = 'sincronizacion_docentes',
  PERIODO_ACTUALIZADO = 'periodo_actualizado',
  PQRS_RADICADA = 'pqrs_radicada',
  PQRS_RESPONDIDA = 'pqrs_respondida',
  CONSENTIMIENTO_ACEPTADO = 'consentimiento_aceptado',
  CONSENTIMIENTO_REVOCADO = 'consentimiento_revocado',
  POLITICA_CONSENTIMIENTO_PUBLICADA = 'politica_consentimiento_publicada',
  /** IA de rescate documental (§7.35): una vez por invocación real. Sin valores ni datos personales. */
  LECTURA_RESCATE_IA = 'lectura_rescate_ia',
  /** Motor de decisión documental automática (§7.36): auto_aprobado | auto_devuelto | revision. Solo códigos, sin datos personales. */
  DECISION_AUTOMATICA_DOCUMENTO = 'decision_automatica_documento',
  VALIDACION_EPS_INICIADA = 'validacion_eps_iniciada',
  VALIDACION_EPS_PROCESADA = 'validacion_eps_procesada',
  EVIDENCIA_EPS_REGISTRADA = 'evidencia_eps_registrada',
  VALIDACION_EPS_ASIGNADA = 'validacion_eps_asignada',
  VALIDACION_EPS_LIBERADA = 'validacion_eps_liberada',
  DECISION_EPS = 'decision_eps',
  VERIFICACION_EPS_INICIADA = 'verificacion_eps_iniciada',
  VERIFICACION_EPS_COMPLETADA = 'verificacion_eps_completada',
  VERIFICACION_EPS_FALLIDA = 'verificacion_eps_fallida',
  CONSULTA_ADRES_PREPARADA = 'consulta_adres_preparada',
  EVIDENCIA_ADRES_CARGADA = 'evidencia_adres_cargada',
  EVIDENCIA_ADRES_PROCESADA = 'evidencia_adres_procesada',
  COMPARACION_ADRES_REALIZADA = 'comparacion_adres_realizada',
  DECISION_EPS_CONTEXTO = 'decision_eps_contexto',
  // ── Acta de iniciación ──
  /** Quién asume la ARL en la práctica cambió (registro posterior; solo coordinación y administración). */
  RESPONSABLE_ARL_PRACTICA_ACTUALIZADO = 'responsable_arl_practica_actualizado',
  /** Se procesó un acta de iniciación (resultado persistido). No se audita cada paso interno de la lectura. */
  ACTA_PROCESADA = 'acta_procesada',
  /** Mesa de Actas: una persona tomó un caso (reserva). */
  ACTA_ASIGNADA = 'acta_asignada',
  ACTA_LIBERADA = 'acta_liberada',
  /** Contexto de la decisión de la Mesa de Actas (la decisión del documento se audita aparte). */
  DECISION_ACTA = 'decision_acta',
  /** Coordinación/administración corrigieron remuneración o responsable de la ARL con un acta ya cargada (con justificación). */
  DATOS_PRACTICA_CORREGIDOS_ACTA = 'datos_practica_corregidos_acta',
  /** La comparación de un acta aún sin decidir se recalculó por un cambio canónico de la práctica. */
  ACTA_RECALCULADA = 'acta_recalculada',
  /** Los datos de la práctica cambiaron DESPUÉS de una decisión sobre el acta; la decisión no se tocó. */
  ACTA_DATOS_CAMBIARON_TRAS_DECISION = 'acta_datos_cambiaron_tras_decision',
  /** Mesa de RUT: una persona tomó un caso (reserva) o lo liberó. */
  RUT_ASIGNADO = 'rut_asignado',
  RUT_LIBERADO = 'rut_liberado',
  /** Contexto de la decisión de la Mesa de RUT (la decisión del documento se audita aparte). */
  DECISION_RUT = 'decision_rut',
  /** La comparación de un RUT aún sin decidir se recalculó porque cambiaron los datos de SIPRA. */
  RUT_RECALCULADO = 'rut_recalculado',
  /** Los datos de SIPRA cambiaron DESPUÉS de una decisión sobre el RUT; la decisión no se tocó. */
  RUT_DATOS_CAMBIARON_TRAS_DECISION = 'rut_datos_cambiaron_tras_decision',
  /** Mesa de Cámara de Comercio: reserva, liberación, recálculo, contexto de la decisión y cambio de datos posterior. */
  CAMARA_ASIGNADA = 'camara_asignada',
  CAMARA_LIBERADA = 'camara_liberada',
  DECISION_CAMARA = 'decision_camara',
  CAMARA_RECALCULADA = 'camara_recalculada',
  CAMARA_DATOS_CAMBIARON_TRAS_DECISION = 'camara_datos_cambiaron_tras_decision',
  /**
   * Capacitación docente (DT §12.3): administración restableció el grupo sintético de un docente. Metadatos: grupo,
   * generación retirada y nueva, y conteos; nunca nombres, correos ni documentos.
   */
  CAPACITACION_GRUPO_RESTABLECIDO = 'capacitacion_grupo_restablecido',
}

export interface RegistroAuditoria {
  id?: string;
  actorId: string | null;
  actorCorreo: string | null;
  actorRol: string | null;
  accion: AccionAuditada;
  entidad: string;
  entidadId: string | null;
  justificacion: string | null;
  metadatos: Record<string, unknown> | null;
  ip: string | null;
  agenteUsuario: string | null;
  ocurridoEn: Date;
}

/** Umbral de detección de uso anómalo: no bloquea, notifica. */
export const UMBRAL_CONSULTAS_POR_HORA = 40;
