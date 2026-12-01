import { TipoDocumento } from '../entities/documento.entity';
import { normalizarEstadoReportado } from '../services/normalizacion-identidad';
import { InterruptoresRescateIa, MotivoAutorizacionRescate, MotivoPoliticaRescate, autorizarRescateIa, decidirRescateIa } from '../services/politica-rescate-ia';
import { validarValorRescatado } from '../services/validacion-valores-rescatados';
import { EstadoRegistral } from '../entities/documento-empresarial';
import { estadoRegistralDesdeEtiqueta } from '../services/vigencia-documento-empresarial.domain-service';
import {
  ContextoValidacion, DocumentoParaValidar, ResultadoReglaDocumento, ResultadoValidacionDocumento, fechaContextual, validarDocumento,
} from './validacion-historica-s3';

/**
 * IA de RESCATE para la evaluación documental S3 (§7.41, dominio puro). Reutiliza la política existente (§7.35):
 * `autorizarRescateIa` (general + interruptor por tipo + `dev` exacto para los sensibles) y `decidirRescateIa`
 * (solo campos faltantes), y la validación determinística de valores (`validarValorRescatado`).
 *
 * Qué se rescata: SOLO los campos que hoy dejan un documento `no_evaluable` por falta de dato leído localmente, y SOLO
 * si recuperarlos cambiaría ese resultado (se simula con las MISMAS reglas institucionales). Un dato que la lectura local
 * sí leyó —aunque en otro formato— cuenta como leído: no se envía a la IA.
 *
 * Qué NO hace: no decide autenticidad, no aprueba ni rechaza. Un documento validado con datos recuperados por IA queda,
 * como máximo, en `requiere_revision` (nunca `cumple` ni `no_cumple`), igual que el pipeline normal
 * (`requiereRevisionHumana` cuando hay campos rescatados). No guarda valores personales: el número de documento solo
 * como HMAC y los demás campos como códigos o fechas.
 */

/** Tipo S3 → tipo SIPRA con esquema de rescate. `rut` (persona no determinada) no tiene esquema: no se adivina. */
export const TIPO_SIPRA_RESCATE_S3: Readonly<Record<string, TipoDocumento>> = {
  certificado_eps: TipoDocumento.CERTIFICADO_EPS,
  rut_natural: TipoDocumento.RUT_NATURAL,
  rut_juridico: TipoDocumento.RUT_JURIDICO,
  camara_comercio: TipoDocumento.CAMARA_COMERCIO,
  acta_inicio: TipoDocumento.ACTA_INICIO,
};
export const TIPOS_RESCATE_S3: readonly string[] = Object.keys(TIPO_SIPRA_RESCATE_S3);

/** Formatos que el proveedor admite tal cual (el adaptador de OpenAI solo envía PDF, PNG y JPEG). */
export const MIME_RESCATE_S3: Readonly<Record<string, string>> = { pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg' };
export const FORMATOS_RESCATE_S3: readonly string[] = Object.keys(MIME_RESCATE_S3);

export const VERSION_RESCATE_S3 = 'rescate-s3/1';

export type MotivoNoRescate =
  | 'tipo_sin_rescate'
  | MotivoAutorizacionRescate
  | Exclude<MotivoPoliticaRescate, 'permitido'>
  | 'validacion_no_mejorable'
  | 'procesamiento_no_rescatable'
  | 'formato_no_admitido'
  | 'sin_efecto_en_validacion';

export interface DocumentoParaRescate extends DocumentoParaValidar {
  formatoReal: string | null;
  validacionEstado: string;
}

export type DecisionRescateS3 =
  | { invocar: true; tipoSipra: TipoDocumento; campos: string[]; mime: string }
  | { invocar: false; motivo: MotivoNoRescate };

/** Datos recuperados (ya validados) de un documento, tal como se persisten: sin valores personales. */
export interface RescateAplicable {
  /** Claves de `datos` del inventario S3 (`fecha`, `estado`, `inicio`, `finalizacion`, `estadoMatricula`, `nits`). */
  datos: Record<string, string | number>;
  identificacionesHmac: string[];
  camposRecuperados: string[];
}

interface CampoS3 {
  /** Campo del esquema SIPRA (`camposDe(tipo)`). */
  campo: string;
  /** ¿La lectura LOCAL ya lo trae? (cualquier valor leído cuenta, aunque su formato no sea el canónico). */
  leido: (doc: DocumentoParaValidar) => boolean;
}

const tieneTexto = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';
const dato = (doc: DocumentoParaValidar, k: string): unknown => (doc.estadoProceso === 'procesado' ? doc.datos?.[k] : undefined);
const conNit = (doc: DocumentoParaValidar): boolean => Number(dato(doc, 'nits') ?? 0) > 0;

/**
 * Campos rescatables por tipo: los que alimentan una regla CENTRAL de la validación histórica (§7.39). Los no centrales
 * (EPS: entidad y régimen) no cambian el resultado y no justifican una llamada.
 */
const CAMPOS_POR_TIPO: Readonly<Record<string, readonly CampoS3[]>> = {
  certificado_eps: [
    { campo: 'estado_afiliacion', leido: (d) => tieneTexto(dato(d, 'estado')) },
    { campo: 'fecha_expedicion', leido: (d) => tieneTexto(dato(d, 'fecha')) },
    { campo: 'documento_afiliado', leido: (d) => d.estadoProceso === 'procesado' && d.identificacionesHmac.length > 0 },
  ],
  acta_inicio: [
    { campo: 'fecha_inicio', leido: (d) => tieneTexto(dato(d, 'inicio')) },
    // La fecha final es opcional en la regla: solo se pide junto con la de inicio.
    { campo: 'fecha_fin', leido: (d) => tieneTexto(dato(d, 'inicio')) || tieneTexto(dato(d, 'finalizacion')) },
  ],
  camara_comercio: [
    { campo: 'estado', leido: (d) => tieneTexto(dato(d, 'estadoMatricula')) },
    { campo: 'nit', leido: conNit },
  ],
  rut_natural: [{ campo: 'nit', leido: conNit }],
  rut_juridico: [{ campo: 'nit', leido: conNit }],
};

/** Campos del esquema que la lectura local NO trajo (en el orden del tipo). */
export function camposFaltantesS3(doc: DocumentoParaValidar): string[] {
  return (CAMPOS_POR_TIPO[doc.tipo] ?? []).filter((c) => !c.leido(doc)).map((c) => c.campo);
}

/**
 * Valor que haría evaluable cada campo, SOLO para simular si un rescate cambiaría el resultado. Nunca se persiste ni se
 * muestra: si la simulación sigue en `no_evaluable` (identidad de la práctica no demostrada, práctica sin fechas…),
 * recuperar el dato no serviría y no se llama a la IA.
 */
function rescateSimulado(doc: DocumentoParaValidar, campos: readonly string[], ctx: ContextoValidacion): RescateAplicable {
  const datos: Record<string, string | number> = {};
  const identificacionesHmac: string[] = [];
  const fechaPractica = fechaContextual(ctx.practica).fecha ?? '2000-01-01';
  for (const campo of campos) {
    if (campo === 'estado_afiliacion') datos.estado = 'ACTIVO';
    else if (campo === 'fecha_expedicion') datos.fecha = fechaPractica;
    else if (campo === 'documento_afiliado' && ctx.identidad.cedulaHmac) identificacionesHmac.push(ctx.identidad.cedulaHmac);
    else if (campo === 'fecha_inicio') datos.inicio = ctx.practica?.fechaInicio ?? '2000-01-01';
    else if (campo === 'estado' && doc.tipo === 'camara_comercio') datos.estadoMatricula = 'ACTIVA';
    else if (campo === 'nit') datos.nits = 1;
  }
  return { datos, identificacionesHmac, camposRecuperados: [...campos] };
}

/**
 * ¿Se invoca la IA para este documento? Fallo cerrado, en este orden:
 *  1. el tipo tiene esquema de rescate; 2. la política existente lo autoriza (interruptores y ambiente);
 *  3. su validación es `no_evaluable` (un resultado válido o ya en revisión no se reprocesa);
 *  4. se procesó o quedó ilegible, en un formato que el proveedor admite;
 *  5. faltan campos (`decidirRescateIa` con la suficiencia de la lectura local);
 *  6. recuperarlos cambiaría el resultado de la validación.
 */
export function decidirRescateS3(
  doc: DocumentoParaRescate,
  ctx: ContextoValidacion,
  interruptores: Readonly<Partial<InterruptoresRescateIa>>,
  ambiente: string | null | undefined,
): DecisionRescateS3 {
  const tipoSipra = TIPO_SIPRA_RESCATE_S3[doc.tipo];
  if (!tipoSipra) return { invocar: false, motivo: 'tipo_sin_rescate' };
  const autorizacion = autorizarRescateIa(tipoSipra, interruptores, ambiente);
  if (!autorizacion.autorizado) return { invocar: false, motivo: autorizacion.motivo ?? 'rescate_deshabilitado' };
  if (doc.validacionEstado !== 'no_evaluable') return { invocar: false, motivo: 'validacion_no_mejorable' };
  if (doc.estadoProceso !== 'procesado' && doc.estadoProceso !== 'ilegible') return { invocar: false, motivo: 'procesamiento_no_rescatable' };
  const mime = doc.formatoReal ? MIME_RESCATE_S3[doc.formatoReal] : undefined;
  if (!mime) return { invocar: false, motivo: 'formato_no_admitido' };

  const faltantes = camposFaltantesS3(doc);
  const decision = decidirRescateIa(tipoSipra, interruptores, faltantes.length
    ? { estado: 'insuficiente', suficiente: false, faltantes: faltantes.map((campo) => ({ campo, motivo: 'nulo' as const })) }
    : { estado: 'suficiente', suficiente: true, faltantes: [] });
  if (!decision.permitido) return { invocar: false, motivo: decision.motivo as Exclude<MotivoPoliticaRescate, 'permitido'> };

  const simulado = validarConRescate({ ...doc, rescate: rescateSimulado(doc, decision.camposSolicitados, ctx) }, ctx);
  if (simulado.estado === 'no_evaluable') return { invocar: false, motivo: 'sin_efecto_en_validacion' };
  return { invocar: true, tipoSipra, campos: decision.camposSolicitados, mime };
}

export interface DescarteRescateS3 { campo: string; motivo: string }

export interface ValoresRescatadosS3 {
  rescate: RescateAplicable;
  descartados: DescarteRescateS3[];
}

/**
 * Convierte lo que transcribió la IA en datos del inventario S3, con la validación determinística de SIPRA. Solo se
 * conserva lo pedido y válido; el número de documento sale como HMAC (`hmac`), nunca en claro; el NIT solo cuenta; los
 * estados solo con su forma canónica (lo que no se reconoce se descarta).
 */
export function valoresRescatadosS3(
  tipo: TipoDocumento, solicitados: readonly string[], campos: Readonly<Record<string, { valor: string | null } | undefined>>,
  hmac: (numero: string) => string,
): ValoresRescatadosS3 {
  const datos: Record<string, string | number> = {};
  const identificacionesHmac: string[] = [];
  const recuperados: string[] = [];
  const descartados: DescarteRescateS3[] = [];
  for (const campo of new Set(solicitados)) {
    const valor = campos[campo]?.valor ?? null;
    if (valor === null) continue;
    const v = validarValorRescatado(tipo, campo, valor);
    if (!v.valido || v.valorNormalizado === null) { descartados.push({ campo, motivo: v.motivo ?? 'valor_ausente' }); continue; }
    switch (campo) {
      case 'fecha_expedicion': datos.fecha = v.valorNormalizado; break;
      case 'fecha_inicio': datos.inicio = v.valorNormalizado; break;
      case 'fecha_fin': datos.finalizacion = v.valorNormalizado; break;
      case 'nit': datos.nits = 1; break;
      case 'documento_afiliado': identificacionesHmac.push(hmac(v.valorNormalizado)); break;
      case 'estado_afiliacion': {
        const e = normalizarEstadoReportado(v.valorNormalizado);
        if (!e) { descartados.push({ campo, motivo: 'estado_no_reconocido' }); continue; }
        datos.estado = e;
        break;
      }
      case 'estado': {
        const e = estadoRegistralDesdeEtiqueta(v.valorNormalizado);
        if (e !== EstadoRegistral.ACTIVO && e !== EstadoRegistral.CANCELADO) { descartados.push({ campo, motivo: 'estado_no_reconocido' }); continue; }
        datos.estadoMatricula = e === EstadoRegistral.ACTIVO ? 'ACTIVA' : 'CANCELADA';
        break;
      }
      default: descartados.push({ campo, motivo: 'campo_no_rescatable' }); continue;
    }
    recuperados.push(campo);
  }
  return { rescate: { datos, identificacionesHmac, camposRecuperados: recuperados }, descartados };
}

/**
 * Validación con los datos recuperados por IA, si los hay:
 *  - un documento cuya validación local NO es `no_evaluable` conserva su resultado (no se alteran resultados válidos);
 *  - los datos recuperados solo LLENAN lo que la lectura local no trajo (nunca sustituyen un valor leído);
 *  - `cumple` y `no_cumple` obtenidos así quedan en `requiere_revision`: la IA no aprueba ni rechaza;
 *  - se agrega la regla informativa `datos_recuperados_ia` (solo nombres de campo).
 */
export function validarConRescate(doc: DocumentoParaValidar & { rescate?: RescateAplicable | null }, ctx: ContextoValidacion): ResultadoValidacionDocumento {
  const base = validarDocumento(doc, ctx);
  const r = doc.rescate;
  if (!r || r.camposRecuperados.length === 0 || base.estado !== 'no_evaluable') return base;
  const local = doc.estadoProceso === 'procesado' ? doc.datos ?? {} : {};
  const datos: Record<string, unknown> = { ...local };
  for (const [k, v] of Object.entries(r.datos)) if (!tieneTexto(local[k]) && !(k === 'nits' && Number(local[k] ?? 0) > 0)) datos[k] = v;
  const conRescate = validarDocumento({
    ...doc, estadoProceso: 'procesado', datos,
    identificacionesHmac: doc.estadoProceso === 'procesado' && doc.identificacionesHmac.length ? doc.identificacionesHmac : r.identificacionesHmac,
  }, ctx);
  const marca: ResultadoReglaDocumento = {
    reglaId: 'datos_recuperados_ia', resultado: 'requiere_revision', central: false, fechaContextual: null, fuenteFecha: null,
    detalle: { motivo: 'LECTURA_ASISTIDA_POR_IA_SIN_VERIFICACION', campos: r.camposRecuperados.join(','), version: VERSION_RESCATE_S3 }, evidenciaObjetos: [],
  };
  const estado = conRescate.estado === 'cumple' || conRescate.estado === 'no_cumple' ? 'requiere_revision' : conRescate.estado;
  return { estado, reglas: [...conRescate.reglas, marca] };
}
