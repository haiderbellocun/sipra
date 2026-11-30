import { CRITERIOS_DOCUMENTALES } from '../entities/criterios-documentales';
import { EstadoRegistral } from '../entities/documento-empresarial';
import type { TipoDocumento } from '../entities/documento.entity';
import { evaluarVigenciaCertificado } from '../services/comparacion-eps.domain-service';
import { normalizarEstadoReportado } from '../services/normalizacion-identidad';
import { estadoRegistralDesdeEtiqueta, vigenciaRut } from '../services/vigencia-documento-empresarial.domain-service';
import { CATALOGO_TIPOS_S3 } from './evaluacion-s3';

/**
 * VALIDACIÓN institucional de los documentos HISTÓRICOS de la contingencia S3 (§7.39). Distinta del procesamiento: un
 * documento leído NO es un documento válido. Reutiliza las reglas REALES de SIPRA, sin inventar criterios:
 *  - `evaluarVigenciaCertificado` (comparacion-eps) con `arl.dias_vigencia_eps` (30) y la vigencia del catálogo
 *    `CRITERIOS_DOCUMENTALES` (EPS y certificado laboral con funciones: 30 días);
 *  - la regla de ARL de la 1.6A (`decidirArl`: clasificación, identidad, ARL reconocida, afiliación no posterior al inicio
 *    de la práctica; sin NIT de empresa conocido la coherencia de empresa no aplica);
 *  - RUT: vigencia INDEFINIDA (`vigenciaRut`); Cámara: estado registral solo con etiqueta explícita
 *    (`estadoRegistralDesdeEtiqueta`) y antigüedad sin política CUN (no aplica);
 *  - criterios verificables del catálogo: contrato laboral «la vigencia cubre el periodo de práctica»; contrato de
 *    aprendizaje «fechas coherentes»; acta «fechas dentro del periodo»; certificado laboral «cargo y funciones».
 *
 * HISTÓRICO: la vigencia NUNCA se mide contra la fecha actual. La fecha contextual es la de la práctica SGP (fecha de
 * creación del registro y, en su defecto, la de inicio). El `LastModified` de S3 no se usa (los objetos se migraron).
 * Sin fecha contextual confiable, la regla es `no_evaluable`, nunca `no_cumple`. Ninguna decisión sobre el expediente
 * oficial: es un diagnóstico.
 */

export const VERSION_VALIDACION = 'validacion/1';
export type ResultadoRegla = 'cumple' | 'no_cumple' | 'no_aplica' | 'no_evaluable' | 'requiere_revision';
export type EstadoValidacion = 'pendiente' | ResultadoRegla | 'error';
export const ESTADOS_VALIDACION_TERMINALES: readonly EstadoValidacion[] = ['cumple', 'no_cumple', 'requiere_revision', 'no_aplica', 'no_evaluable', 'error'];

export interface ResultadoReglaDocumento {
  reglaId: string;
  resultado: ResultadoRegla;
  /** Regla central: si no se cumple o no se puede evaluar, el documento no queda «cumple». */
  central: boolean;
  fechaContextual: string | null;
  fuenteFecha: string | null;
  /** Solo códigos y valores no personales (nunca cédulas, nombres ni texto del documento). */
  detalle: Record<string, string | number | boolean | null>;
  evidenciaObjetos: string[];
}

export interface PracticaContexto { fechaCreacion: string | null; fechaInicio: string | null; fechaFin: string | null }

export interface ContextoValidacion {
  practica: PracticaContexto | null;
  /** Identidad de la carpeta (práctica). La cédula se compara por HMAC; nunca en claro. */
  identidad: { estado: 'exact' | 'probable' | 'ambiguous' | 'unmatched'; cedulaHmac: string | null; objetos: string[] };
  /** Parámetro institucional `arl.dias_vigencia_eps`. */
  diasVigenciaEps: number;
}

export interface DocumentoParaValidar {
  id: string;
  tipo: string;
  estadoProceso: string;
  clasificacionMetodo: string;
  clasificacionConfianza: string;
  datos: Record<string, unknown> | null;
  identificacionesHmac: string[];
}

export interface ResultadoValidacionDocumento { estado: Exclude<EstadoValidacion, 'pendiente' | 'error'>; reglas: ResultadoReglaDocumento[] }

/** Tipos del inventario con reglas institucionales; el resto: `no_aplica` (sin criterios inventados). */
export const TIPOS_CON_REGLAS = new Set([
  'certificado_eps', 'certificado_arl', 'rut', 'rut_natural', 'rut_juridico', 'camara_comercio', 'contrato_laboral', 'contrato_aprendizaje',
  'certificado_laboral', 'certificado_laboral_funciones', 'acta_inicio', 'documento_identidad',
]);

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const fechaIso = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Fecha contextual histórica: fecha de creación de la práctica en el SGP y, en su defecto, la de inicio. */
export function fechaContextual(p: PracticaContexto | null): { fecha: string | null; fuente: string | null } {
  if (p?.fechaCreacion) return { fecha: p.fechaCreacion, fuente: 'practica_sgp.fecha_creacion' };
  if (p?.fechaInicio) return { fecha: p.fechaInicio, fuente: 'practica_sgp.fecha_inicio' };
  return { fecha: null, fuente: null };
}

function regla(reglaId: string, resultado: ResultadoRegla, central: boolean, detalle: ResultadoReglaDocumento['detalle'] = {}, extra: Partial<ResultadoReglaDocumento> = {}): ResultadoReglaDocumento {
  return { reglaId, resultado, central, fechaContextual: null, fuenteFecha: null, detalle, evidenciaObjetos: [], ...extra };
}

/** Identidad del documento frente a la identidad (demostrada) de la práctica, por HMAC. */
function reglaIdentidad(doc: DocumentoParaValidar, ctx: ContextoValidacion): ResultadoReglaDocumento {
  const id = ctx.identidad;
  const beneficiario = doc.tipo === 'certificado_eps' && /^BENEFICIARI/i.test(texto(doc.datos?.['tipoAfiliado']) ?? '');
  if (!id.cedulaHmac || (id.estado !== 'exact' && id.estado !== 'probable')) {
    return regla('identidad', 'no_evaluable', true, { motivo: 'IDENTIDAD_DE_LA_PRACTICA_NO_DEMOSTRADA', identidadPractica: id.estado });
  }
  if (id.estado === 'probable' && id.objetos.length === 1 && id.objetos[0] === doc.id) {
    return regla('identidad', 'no_evaluable', true, { motivo: 'IDENTIDAD_DERIVADA_DE_ESTE_MISMO_DOCUMENTO' });
  }
  if (doc.identificacionesHmac.length === 0) return regla('identidad', 'no_evaluable', true, { motivo: 'SIN_IDENTIFICACION_EN_EL_DOCUMENTO' });
  if (doc.identificacionesHmac.includes(id.cedulaHmac)) {
    return regla('identidad', 'cumple', true, { comparacion: 'coincide', identidadPractica: id.estado, beneficiario }, { evidenciaObjetos: id.objetos.filter((o) => o !== doc.id).slice(0, 5) });
  }
  // Conflicto: nunca se rechaza por esto (puede ser el cotizante de la EPS o el representante del contrato): revisión.
  return regla('identidad', 'requiere_revision', true, { comparacion: 'conflicto', identidadPractica: id.estado, beneficiario });
}

/** Vigencia institucional por expedición, medida contra la fecha contextual HISTÓRICA (nunca contra hoy). */
function reglaVigencia(reglaId: string, fechaExpedicion: string | null, dias: number, ctx: ContextoValidacion, fuenteDias: string): ResultadoReglaDocumento {
  const { fecha, fuente } = fechaContextual(ctx.practica);
  const base = { fechaContextual: fecha, fuenteFecha: fuente };
  if (!fecha) return regla(reglaId, 'no_evaluable', true, { motivo: 'SIN_FECHA_HISTORICA_CONFIABLE', diasMaximos: dias, fuenteDias }, base);
  if (!fechaExpedicion) return regla(reglaId, 'no_evaluable', true, { motivo: 'SIN_FECHA_DE_EXPEDICION', diasMaximos: dias, fuenteDias }, base);
  if (fechaExpedicion > fecha) {
    return regla(reglaId, 'no_evaluable', true, { motivo: 'EXPEDICION_POSTERIOR_A_LA_FECHA_DE_LA_PRACTICA', fechaExpedicion, diasMaximos: dias, fuenteDias }, base);
  }
  // Regla de SIPRA reutilizada: `ahora` = fecha contextual histórica.
  const v = evaluarVigenciaCertificado(fechaExpedicion, new Date(`${fecha}T17:00:00Z`), dias);
  const resultado: ResultadoRegla = v === 'vigente' ? 'cumple' : v === 'vencido' ? 'no_cumple' : 'no_evaluable';
  return regla(reglaId, resultado, true, { vigencia: v, fechaExpedicion, diasMaximos: dias, fuenteDias }, base);
}

function reglaClasificacion(reglaId: string, clas: string | null, esperado: string, doc: DocumentoParaValidar): ResultadoReglaDocumento {
  if (clas === esperado) return regla(reglaId, 'cumple', true, { clasificacion: clas });
  if (clas === 'documento_incorrecto') return regla(reglaId, 'no_cumple', true, { clasificacion: clas });
  return regla(reglaId, 'requiere_revision', true, { clasificacion: clas ?? 'sin_clasificacion_de_contenido', metodo: doc.clasificacionMetodo });
}

const vigenciaCatalogo = (tipoS3: string): number | null => {
  const tipoSipra = CATALOGO_TIPOS_S3.find((t) => t.codigo === tipoS3)?.tipoSipra as TipoDocumento | null | undefined;
  return tipoSipra ? (CRITERIOS_DOCUMENTALES[tipoSipra]?.vigenciaDias ?? null) : null;
};

/** Reglas por tipo. Devuelve [] si el tipo no tiene reglas institucionales. */
export function reglasDeDocumento(doc: DocumentoParaValidar, ctx: ContextoValidacion): ResultadoReglaDocumento[] {
  const d = doc.datos ?? {};
  const p = ctx.practica;
  switch (doc.tipo) {
    case 'certificado_eps': {
      // Estado REPORTADO por el certificado, con la normalización de SIPRA (`normalizarEstadoReportado`).
      const leido = texto(d['estado']);
      const estado = normalizarEstadoReportado(leido);
      return [
        reglaClasificacion('tipo_documental', texto(d['clasificacionEps']), 'certificado_eps_probable', doc),
        reglaIdentidad(doc, ctx),
        leido === null ? regla('estado_afiliacion', 'no_evaluable', true, { motivo: 'ESTADO_NO_LEIDO' })
          : estado === null ? regla('estado_afiliacion', 'no_evaluable', true, { motivo: 'ESTADO_NO_RECONOCIDO' })
            : estado === 'ACTIVO' ? regla('estado_afiliacion', 'cumple', true, { estado })
              : regla('estado_afiliacion', 'no_cumple', true, { estado }),
        texto(d['eps']) ? regla('entidad_eps', 'cumple', false, { eps: texto(d['eps']) }) : regla('entidad_eps', 'no_evaluable', false, { motivo: 'EPS_NO_LEIDA' }),
        reglaVigencia('vigencia_expedicion', fechaIso(d['fecha']), ctx.diasVigenciaEps, ctx, 'parametro:arl.dias_vigencia_eps'),
        texto(d['regimen']) ? regla('regimen', 'cumple', false, { regimen: texto(d['regimen']) }) : regla('regimen', 'no_evaluable', false, { motivo: 'REGIMEN_NO_LEIDO' }),
        // 1.6A: la afiliación solo se CONFIRMA con verificador oficial (QR) o ADRES; en el histórico no existe esa evidencia.
        regla('afiliacion_verificada_oficialmente', 'no_evaluable', false, { motivo: 'SIN_VERIFICACION_OFICIAL_HISTORICA' }),
      ];
    }
    case 'certificado_arl': {
      const afiliacion = fechaIso(d['fecha']);
      const inicio = p?.fechaInicio ?? null;
      return [
        reglaClasificacion('tipo_documental', texto(d['clasificacionArl']), 'certificado_arl_probable', doc),
        reglaIdentidad(doc, ctx),
        texto(d['arl']) ? regla('arl_reconocida', 'cumple', true, { arl: texto(d['arl']) }) : regla('arl_reconocida', 'requiere_revision', true, { motivo: 'ARL_NO_RECONOCIDA' }),
        !afiliacion || !inicio
          ? regla('cobertura_antes_del_inicio', 'no_evaluable', true, { motivo: !afiliacion ? 'SIN_FECHA_DE_AFILIACION' : 'SIN_FECHA_DE_INICIO_DE_LA_PRACTICA' },
            { fechaContextual: inicio, fuenteFecha: inicio ? 'practica_sgp.fecha_inicio' : null })
          : regla('cobertura_antes_del_inicio', afiliacion <= inicio ? 'cumple' : 'requiere_revision', true, { fechaAfiliacion: afiliacion },
            { fechaContextual: inicio, fuenteFecha: 'practica_sgp.fecha_inicio' }),
        regla('empresa_coherente', 'no_aplica', false, { motivo: 'SIN_NIT_DE_EMPRESA_CONOCIDO_EN_EL_HISTORICO' }),
      ];
    }
    case 'rut': case 'rut_natural': case 'rut_juridico': {
      const v = vigenciaRut({ fechaGeneracion: null });
      return [
        doc.tipo === 'rut' ? regla('tipo_persona', 'requiere_revision', true, { motivo: 'TIPO_DE_PERSONA_NO_DETERMINADO' })
          : regla('tipo_persona', 'cumple', true, { tipoPersona: doc.tipo === 'rut_natural' ? 'natural' : 'juridica' }),
        Number(d['nits'] ?? 0) > 0 ? regla('nit_presente', 'cumple', true) : regla('nit_presente', 'requiere_revision', true, { motivo: 'NIT_NO_LEIDO' }),
        regla('vigencia', 'no_aplica', false, { motivo: v.vigenciaIndefinida ? 'VIGENCIA_INDEFINIDA_DEL_RUT' : 'SIN_REGLA' }),
        regla('empresa_coherente', 'no_evaluable', false, { motivo: 'SIN_NIT_DE_EMPRESA_DE_LA_PRACTICA_EN_EL_HISTORICO' }),
      ];
    }
    case 'camara_comercio': {
      const estado = estadoRegistralDesdeEtiqueta(texto(d['estadoMatricula']));
      return [
        doc.clasificacionMetodo !== 'filename' ? regla('tipo_documental', 'cumple', true, { metodo: doc.clasificacionMetodo })
          : regla('tipo_documental', 'requiere_revision', true, { motivo: 'SOLO_CLASIFICADO_POR_NOMBRE' }),
        estado === EstadoRegistral.ACTIVO ? regla('estado_registral', 'cumple', true, { estado })
          : estado === EstadoRegistral.CANCELADO ? regla('estado_registral', 'no_cumple', true, { estado })
            : estado === EstadoRegistral.OTRO ? regla('estado_registral', 'requiere_revision', true, { estado })
              : regla('estado_registral', 'no_evaluable', true, { motivo: 'SIN_ETIQUETA_EXPLICITA_DE_ESTADO' }),
        Number(d['nits'] ?? 0) > 0 ? regla('nit_presente', 'cumple', true) : regla('nit_presente', 'requiere_revision', true, { motivo: 'NIT_NO_LEIDO' }),
        regla('antiguedad_certificado', 'no_aplica', false, { motivo: 'SIN_POLITICA_CUN_DE_ANTIGUEDAD' }),
      ];
    }
    case 'contrato_laboral': {
      const ini = fechaIso(d['inicio']);
      const fin = fechaIso(d['finalizacion']);
      const indefinido = texto(d['tipoContrato']) === 'TERMINO INDEFINIDO';
      let cubre: ResultadoReglaDocumento;
      if (!p?.fechaInicio || !p.fechaFin) cubre = regla('cubre_periodo_practica', 'no_evaluable', true, { motivo: 'SIN_FECHAS_DE_LA_PRACTICA' });
      else if (!ini || (!fin && !indefinido)) cubre = regla('cubre_periodo_practica', 'no_evaluable', true, { motivo: 'FECHAS_DEL_CONTRATO_NO_LEIDAS' });
      else {
        const ok = ini <= p.fechaInicio && (indefinido || (fin !== null && fin >= p.fechaFin));
        cubre = regla('cubre_periodo_practica', ok ? 'cumple' : 'no_cumple', true, { inicioContrato: ini, finContrato: fin, indefinido });
      }
      cubre.fechaContextual = p?.fechaInicio ?? null;
      cubre.fuenteFecha = p?.fechaInicio ? 'practica_sgp.fecha_inicio/fecha_fin' : null;
      return [reglaIdentidad(doc, ctx), cubre, regla('firmas_y_membrete', 'no_evaluable', false, { motivo: 'CRITERIO_VISUAL_SIN_VERIFICACION_LOCAL' })];
    }
    case 'contrato_aprendizaje': {
      const ini = fechaIso(d['inicio']);
      const fin = fechaIso(d['finalizacion']);
      let fechas: ResultadoReglaDocumento;
      if (!p?.fechaInicio || !p.fechaFin) fechas = regla('fechas_coherentes', 'no_evaluable', true, { motivo: 'SIN_FECHAS_DE_LA_PRACTICA' });
      else if (!ini || !fin) fechas = regla('fechas_coherentes', 'no_evaluable', true, { motivo: 'FECHAS_DEL_CONTRATO_NO_LEIDAS' });
      else fechas = regla('fechas_coherentes', ini <= p.fechaFin && fin >= p.fechaInicio ? 'cumple' : 'no_cumple', true, { inicioContrato: ini, finContrato: fin });
      fechas.fechaContextual = p?.fechaInicio ?? null;
      fechas.fuenteFecha = p?.fechaInicio ? 'practica_sgp.fecha_inicio/fecha_fin' : null;
      return [reglaIdentidad(doc, ctx), fechas, regla('firmas', 'no_evaluable', false, { motivo: 'CRITERIO_VISUAL_SIN_VERIFICACION_LOCAL' })];
    }
    case 'certificado_laboral': case 'certificado_laboral_funciones': {
      const dias = vigenciaCatalogo(doc.tipo);
      const reglas = [
        reglaIdentidad(doc, ctx),
        texto(d['cargo']) ? regla('cargo', 'cumple', true, { cargo: texto(d['cargo']) }) : regla('cargo', 'requiere_revision', true, { motivo: 'CARGO_NO_LEIDO' }),
      ];
      if (doc.tipo === 'certificado_laboral_funciones') {
        reglas.push(d['conFunciones'] === true ? regla('funciones', 'cumple', true) : regla('funciones', 'no_cumple', true, { motivo: 'SIN_FUNCIONES' }));
      }
      reglas.push(dias === null ? regla('vigencia_expedicion', 'no_aplica', false, { motivo: 'SIN_VIGENCIA_EN_EL_CATALOGO' })
        : reglaVigencia('vigencia_expedicion', fechaIso(d['fechaExpedicion']), dias, ctx, 'catalogo:CRITERIOS_DOCUMENTALES'));
      return reglas;
    }
    case 'acta_inicio': {
      const ini = fechaIso(d['inicio']);
      const fin = fechaIso(d['finalizacion']);
      let periodo: ResultadoReglaDocumento;
      if (!p?.fechaInicio || !p.fechaFin) periodo = regla('fechas_en_periodo', 'no_evaluable', true, { motivo: 'SIN_FECHAS_DE_LA_PRACTICA' });
      else if (!ini) periodo = regla('fechas_en_periodo', 'no_evaluable', true, { motivo: 'FECHAS_DEL_ACTA_NO_LEIDAS' });
      else {
        const ok = ini >= p.fechaInicio && ini <= p.fechaFin && (fin === null || (fin >= p.fechaInicio && fin <= p.fechaFin));
        periodo = regla('fechas_en_periodo', ok ? 'cumple' : 'no_cumple', true, { inicioActa: ini, finActa: fin });
      }
      periodo.fechaContextual = p?.fechaInicio ?? null;
      periodo.fuenteFecha = p?.fechaInicio ? 'practica_sgp.fecha_inicio/fecha_fin' : null;
      return [reglaIdentidad(doc, ctx), periodo, regla('firmas', 'no_evaluable', false, { motivo: 'CRITERIO_VISUAL_SIN_VERIFICACION_LOCAL' })];
    }
    case 'documento_identidad':
      return [reglaIdentidad(doc, ctx)];
    default:
      return [];
  }
}

/**
 * Resultado del documento:
 *  - no_aplica: el tipo no tiene reglas institucionales (se conserva todo lo demás);
 *  - no_evaluable: el documento no se pudo procesar (ilegible, no soportado, error), o ninguna regla central fue evaluable;
 *  - no_cumple: alguna regla central no se cumple;
 *  - requiere_revision: alguna regla central pide revisión;
 *  - cumple: TODAS las reglas centrales se cumplen;
 *  - no_evaluable: en otro caso (alguna central no se pudo evaluar y ninguna falló).
 */
export function validarDocumento(doc: DocumentoParaValidar, ctx: ContextoValidacion): ResultadoValidacionDocumento {
  if (!TIPOS_CON_REGLAS.has(doc.tipo)) return { estado: 'no_aplica', reglas: [] };
  if (doc.estadoProceso !== 'procesado') {
    return { estado: 'no_evaluable', reglas: [regla('procesamiento', 'no_evaluable', true, { motivo: `PROCESAMIENTO_${doc.estadoProceso.toUpperCase()}` })] };
  }
  const reglas = reglasDeDocumento(doc, ctx);
  const centrales = reglas.filter((r) => r.central);
  let estado: ResultadoValidacionDocumento['estado'];
  if (centrales.some((r) => r.resultado === 'no_cumple')) estado = 'no_cumple';
  else if (centrales.some((r) => r.resultado === 'requiere_revision')) estado = 'requiere_revision';
  else if (centrales.length > 0 && centrales.every((r) => r.resultado === 'cumple' || r.resultado === 'no_aplica')) estado = 'cumple';
  else estado = 'no_evaluable';
  return { estado, reglas };
}
