import { Readable } from 'node:stream';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import { RescateIaS3UseCase, ConfiguracionRescateIaS3 } from '../src/application/use-cases/contingencia-s3/rescate-ia-s3.use-case';
import { ErrorContingenciaS3 } from '../src/domain/contingencia-s3/clave-contingencia';
import {
  DocumentoParaRescate, camposFaltantesS3, codigoError400Ia, decidirRescateS3, validarConRescate, valoresRescatadosS3,
} from '../src/domain/contingencia-s3/rescate-ia-s3';
import { ContextoValidacion } from '../src/domain/contingencia-s3/validacion-historica-s3';
import { TipoDocumento } from '../src/domain/entities/documento.entity';
import type {
  CandidatoRescate, CarpetaParaValidar, DocumentoValidable, EstadoRescateS3, RescateReclamado, ResultadoRescateParaGuardar, ResumenRescates,
} from '../src/domain/ports/out/evaluacion-s3.port';
import type { ResultadoRescateIa, SolicitudRescateIa } from '../src/domain/ports/out/servicios-externos.port';
import { INTERRUPTORES_RESCATE_POR_DEFECTO, InterruptoresRescateIa, RescateIaNoAutorizadoError } from '../src/domain/services/politica-rescate-ia';
import { interpretarEntrada, resumenRescate } from '../src/infrastructure/contingencia-s3/entrada-trabajador-s3';

/**
 * IA de rescate en la evaluación documental S3 (§7.41). Datos 100 % SINTÉTICOS: cédulas ficticias 1000000xxx, nombres
 * inventados y HMAC ficticios. Ninguna llamada real a OpenAI, S3 ni PostgreSQL (la parte SQL se verifica en
 * `test:pg:evaluacion-s3`).
 */

const TODO: InterruptoresRescateIa = { habilitado: true, eps: true, rut: true, camara: true, acta: true };
const PRACTICA = { fechaCreacion: '2022-03-10', fechaInicio: '2022-03-15', fechaFin: '2022-09-15' };
const ctx = (c: Partial<ContextoValidacion> = {}): ContextoValidacion => ({
  practica: PRACTICA, identidad: { estado: 'exact', cedulaHmac: 'H1', objetos: ['otro-doc'] }, diasVigenciaEps: 30, ...c,
});
const EPS_CLAS = { clasificacionEps: 'certificado_eps_probable' };
const doc = (tipo: string, datos: Record<string, unknown>, c: Partial<DocumentoValidable> = {}): DocumentoValidable => ({
  id: 'doc-1', tipo, estadoProceso: 'procesado', clasificacionMetodo: 'contenido_nativo', clasificacionConfianza: 'alta', datos, identificacionesHmac: ['H1'],
  formatoReal: 'pdf', validacionEstado: 'no_evaluable', rescate: null, ...c,
});
const decidir = (d: DocumentoParaRescate, i: Partial<InterruptoresRescateIa> = TODO, ambiente = 'dev', c = ctx()) => decidirRescateS3(d, c, i, ambiente);

describe('Rescate S3 · decisión (¿se llama a la IA?)', () => {
  it('lectura de texto nativo suficiente → 0 llamadas (lectura_suficiente)', () => {
    expect(decidir(doc('certificado_eps', { ...EPS_CLAS, estado: 'ACTIVO', fecha: '2022-03-02' }))).toEqual({ invocar: false, motivo: 'lectura_suficiente' });
  });

  it('OCR suficiente → 0 llamadas: un dato leído por OCR cuenta como leído', () => {
    const ocr = doc('acta_inicio', { inicio: '2022-03-15', finalizacion: null }, { clasificacionMetodo: 'ocr_local' });
    expect(decidir(ocr)).toEqual({ invocar: false, motivo: 'lectura_suficiente' });
  });

  it('fecha leída localmente en otro formato («15 de marzo de 2022») NO se envía: cuenta como leída', () => {
    expect(camposFaltantesS3(doc('certificado_eps', { ...EPS_CLAS, estado: 'ACTIVO', fecha: '15 DE MARZO DE 2022' }))).toEqual([]);
  });

  it('lectura insuficiente de un tipo autorizado → invocar SOLO los campos faltantes centrales', () => {
    const d = decidir(doc('certificado_eps', { ...EPS_CLAS, estado: null, fecha: null, regimen: null, eps: null }));
    expect(d).toEqual({ invocar: true, tipoSipra: TipoDocumento.CERTIFICADO_EPS, campos: ['estado_afiliacion', 'fecha_expedicion'], mime: 'application/pdf' });
  });

  it('documento ilegible (PDF que pdf.js no abre) de un tipo autorizado → invocar todos sus campos centrales', () => {
    const d = decidir(doc('certificado_eps', { version: 'evaluacion/5', motivo: 'PDF_NO_ABRE' }, { estadoProceso: 'ilegible', identificacionesHmac: [], clasificacionMetodo: 'filename' }));
    expect(d).toMatchObject({ invocar: true, campos: ['estado_afiliacion', 'fecha_expedicion', 'documento_afiliado'] });
  });

  it('tipo no autorizado (interruptor del tipo apagado) → 0 llamadas', () => {
    expect(decidir(doc('certificado_eps', { ...EPS_CLAS }), { ...TODO, eps: false })).toEqual({ invocar: false, motivo: 'tipo_sensible_no_autorizado' });
    expect(decidir(doc('rut', {}))).toEqual({ invocar: false, motivo: 'tipo_sin_rescate' });
    expect(decidir(doc('certificado_arl', {}))).toEqual({ invocar: false, motivo: 'tipo_sin_rescate' });
  });

  it('rescate apagado (general) → 0 llamadas; fuera de dev → 0 llamadas', () => {
    expect(decidir(doc('certificado_eps', { ...EPS_CLAS }), INTERRUPTORES_RESCATE_POR_DEFECTO)).toEqual({ invocar: false, motivo: 'rescate_deshabilitado' });
    expect(decidir(doc('certificado_eps', { ...EPS_CLAS }), TODO, 'qa')).toEqual({ invocar: false, motivo: 'ambiente_no_permitido' });
  });

  it('documento con una validación válida (cumple, no_cumple, revisión, no_aplica) → no se reprocesa', () => {
    for (const v of ['cumple', 'no_cumple', 'requiere_revision', 'no_aplica', 'pendiente']) {
      expect(decidir(doc('certificado_eps', { ...EPS_CLAS }, { validacionEstado: v }))).toEqual({ invocar: false, motivo: 'validacion_no_mejorable' });
    }
  });

  it('formato que el proveedor no admite (DOCX, TIFF) o no procesado → 0 llamadas', () => {
    expect(decidir(doc('certificado_eps', {}, { estadoProceso: 'ilegible', formatoReal: 'zip' }))).toEqual({ invocar: false, motivo: 'formato_no_admitido' });
    expect(decidir(doc('certificado_eps', {}, { estadoProceso: 'no_soportado', formatoReal: 'tiff' }))).toEqual({ invocar: false, motivo: 'procesamiento_no_rescatable' });
  });

  it('si recuperar el dato NO cambiaría la validación (identidad de la práctica no demostrada) → 0 llamadas', () => {
    const sinIdentidad = ctx({ identidad: { estado: 'unmatched', cedulaHmac: null, objetos: [] } });
    expect(decidir(doc('certificado_eps', { ...EPS_CLAS, estado: null }), TODO, 'dev', sinIdentidad)).toEqual({ invocar: false, motivo: 'sin_efecto_en_validacion' });
    expect(decidir(doc('acta_inicio', { inicio: null }), TODO, 'dev', ctx({ practica: null }))).toEqual({ invocar: false, motivo: 'sin_efecto_en_validacion' });
  });

  it('RUT y Cámara: solo NIT y estado de la matrícula, sin contexto de práctica', () => {
    expect(decidir(doc('rut_juridico', { nits: 0 }), TODO, 'dev', ctx({ practica: null }))).toMatchObject({ invocar: true, campos: ['nit'] });
    expect(decidir(doc('camara_comercio', { nits: 1, estadoMatricula: null }), TODO, 'dev', ctx({ practica: null }))).toMatchObject({ invocar: true, campos: ['estado'] });
  });
});

describe('Rescate S3 · valores recuperados (validación determinística, sin valores personales)', () => {
  const hmac = (n: string) => `hmac(${n})`;
  it('normaliza fechas, guarda el documento SOLO como HMAC y el NIT como conteo', () => {
    const v = valoresRescatadosS3(TipoDocumento.CERTIFICADO_EPS, ['fecha_expedicion', 'documento_afiliado', 'estado_afiliacion'], {
      fecha_expedicion: { valor: '02/03/2022' }, documento_afiliado: { valor: '1.000.000.101' }, estado_afiliacion: { valor: 'Activo' },
    }, hmac);
    expect(v.rescate).toEqual({ datos: { fecha: '2022-03-02', estado: 'ACTIVO' }, identificacionesHmac: ['hmac(1000000101)'], camposRecuperados: ['fecha_expedicion', 'documento_afiliado', 'estado_afiliacion'] });
    expect(JSON.stringify(v.rescate.datos)).not.toContain('1000000101');
  });

  it('descarta lo inválido, lo no reconocido y lo no pedido; un null no es un descarte', () => {
    const v = valoresRescatadosS3(TipoDocumento.CAMARA_COMERCIO, ['estado', 'nit'], {
      estado: { valor: 'En trámite' }, nit: { valor: '900123456-0' }, razon_social: { valor: 'EMPRESA SINTETICA SAS' },
    }, hmac);
    expect(v.rescate.camposRecuperados).toEqual([]);
    expect(v.descartados).toEqual([{ campo: 'estado', motivo: 'estado_no_reconocido' }, { campo: 'nit', motivo: 'nit_dv_no_coincide' }]);
    expect(valoresRescatadosS3(TipoDocumento.ACTA_INICIO, ['fecha_inicio'], { fecha_inicio: { valor: null } }, hmac).descartados).toEqual([]);
  });
});

describe('Rescate S3 · validación con datos recuperados (la IA no aprueba ni rechaza)', () => {
  const rescate = { datos: { estado: 'ACTIVO', fecha: '2022-03-02' }, identificacionesHmac: [], camposRecuperados: ['estado_afiliacion', 'fecha_expedicion'] };
  it('un «cumple» obtenido con datos de IA queda en requiere_revision, con la regla informativa', () => {
    const r = validarConRescate({ ...doc('certificado_eps', { ...EPS_CLAS }), rescate }, ctx());
    expect(r.estado).toBe('requiere_revision');
    expect(r.reglas.find((x) => x.reglaId === 'datos_recuperados_ia')).toMatchObject({ central: false, detalle: { campos: 'estado_afiliacion,fecha_expedicion' } });
  });

  it('un «no_cumple» obtenido con datos de IA también queda en requiere_revision', () => {
    const r = validarConRescate({ ...doc('certificado_eps', { ...EPS_CLAS }), rescate: { ...rescate, datos: { estado: 'RETIRADO', fecha: '2022-03-02' } } }, ctx());
    expect(r.estado).toBe('requiere_revision');
  });

  it('nunca sustituye un dato leído localmente y no altera un documento cuya validación local ya es válida', () => {
    const local = doc('certificado_eps', { ...EPS_CLAS, estado: 'RETIRADO', fecha: '2022-03-02' });
    expect(validarConRescate({ ...local, rescate }, ctx()).estado).toBe('no_cumple'); // resultado local intacto
    const conFecha = validarConRescate({ ...doc('certificado_eps', { ...EPS_CLAS, fecha: '2021-01-01' }), rescate }, ctx());
    expect(conFecha.reglas.find((x) => x.reglaId === 'vigencia_expedicion')?.detalle.fechaExpedicion).toBe('2021-01-01');
  });
});

// ── Caso de uso con dobles en memoria (mismos predicados que el SQL del adaptador) ──

interface FilaRescate { estado: EstadoRescateS3; intentos: number; llamadas: number; transitorio: boolean; tomadoEn: number; actualizadoEn: number; costo: number; r?: ResultadoRescateParaGuardar }

class RepoFalso {
  rescates = new Map<string, FilaRescate>();
  docs: (DocumentoValidable & { carpetaId: string; clave: string; validadoEn: number })[] = [];
  reloj = 1_000_000;
  obtenerLlamadas = 0;
  guardarLlamadas = 0;
  revalidadas: string[] = [];
  ejecucion = { id: 'ej-1', llamadasList: 2144, documentosEvaluados: 160_000 };

  async obtener(id: string) { this.obtenerLlamadas += 1; return id === this.ejecucion.id ? ({ ...this.ejecucion } as never) : null; }
  async guardar() { this.guardarLlamadas += 1; return true; }
  async diasVigenciaEps() { return 30; }
  async costoRescates() { return [...this.rescates.values()].reduce((a, f) => a + f.costo, 0); }
  async candidatosRescate(_e: string, despues: string | null, limite: number, tipos: readonly string[], formatos: readonly string[], max: number, abandono: number): Promise<CandidatoRescate[]> {
    return this.docs.filter((d) => (despues === null || d.id > despues) && d.validacionEstado === 'no_evaluable' && tipos.includes(d.tipo)
      && ['procesado', 'ilegible'].includes(d.estadoProceso) && formatos.includes(d.formatoReal ?? '')
      && this.reclamable(this.rescates.get(d.id), max, abandono, d.validadoEn, true))
      .sort((a, b) => a.id.localeCompare(b.id)).slice(0, limite).map((d) => ({ objetoId: d.id, carpetaId: d.carpetaId }));
  }
  private reclamable(f: FilaRescate | undefined, max: number, abandono: number, validadoEn: number, candidato: boolean): boolean {
    if (!f) return true;
    return (f.estado === 'omitido' && (!candidato || validadoEn > f.actualizadoEn)) || (f.estado === 'en_curso' && f.intentos < max && f.tomadoEn < this.reloj - abandono * 1000)
      || (f.estado === 'fallido' && f.transitorio && f.intentos < max);
  }
  async datosParaValidar(ids: string[]): Promise<CarpetaParaValidar[]> {
    return [...new Set(ids)].map((c) => ({ carpetaId: c, identidad: { estado: 'exact', cedulaHmac: 'H1', objetos: ['otro-doc'] }, practica: PRACTICA,
      documentos: this.docs.filter((d) => d.carpetaId === c).map(({ carpetaId: _c, clave: _k, validadoEn: _v, ...d }) => d) }));
  }
  async registrarOmisiones(_e: string, os: { objetoId: string; motivo: string }[]) {
    for (const o of os) { const f = this.rescates.get(o.objetoId); if (!f || f.estado === 'omitido') this.rescates.set(o.objetoId, { estado: 'omitido', intentos: 0, llamadas: 0, transitorio: false, tomadoEn: 0, actualizadoEn: this.reloj, costo: 0 }); }
  }
  async reclamarRescates(_e: string, ps: { objetoId: string }[], max: number, abandono: number): Promise<RescateReclamado[]> {
    const out: RescateReclamado[] = [];
    for (const p of ps) {
      const f = this.rescates.get(p.objetoId);
      if (f && !this.reclamable(f, max, abandono, 0, false)) continue;
      const n = { estado: 'en_curso' as const, intentos: (f?.intentos ?? 0) + 1, llamadas: f?.llamadas ?? 0, transitorio: false, tomadoEn: this.reloj, actualizadoEn: this.reloj, costo: f?.costo ?? 0 };
      this.rescates.set(p.objetoId, n);
      const d = this.docs.find((x) => x.id === p.objetoId)!;
      out.push({ objetoId: p.objetoId, clave: d.clave, sha256: null, intentos: n.intentos });
    }
    return out;
  }
  async registrarResultadoRescate(r: ResultadoRescateParaGuardar) {
    const f = this.rescates.get(r.objetoId);
    if (!f || f.estado !== 'en_curso') return;
    this.rescates.set(r.objetoId, { ...f, estado: r.estado, transitorio: r.transitorio, intentos: f.intentos - (r.devolverIntento ? 1 : 0), llamadas: f.llamadas + (r.invocado ? 1 : 0),
      costo: f.costo + r.costoUsd, actualizadoEn: this.reloj, r });
  }
  async resumenRescates(): Promise<ResumenRescates> {
    const porEstado = { omitido: 0, en_curso: 0, recuperado: 0, parcial: 0, sin_datos: 0, fallido: 0, bloqueado: 0 };
    for (const f of this.rescates.values()) porEstado[f.estado] += 1;
    return { porEstado, llamadasIa: [...this.rescates.values()].reduce((a, f) => a + f.llamadas, 0), costoUsd: 0, camposRecuperados: 0 };
  }
}

/** S3 de solo GetObject: listar está PROHIBIDO en el rescate (llamadas_list no puede cambiar). */
class S3Falso {
  listados = 0;
  gets = 0;
  fallar = false;
  readonly habilitada = true;
  async listar(): Promise<never> { this.listados += 1; throw new Error('ListObjectsV2 prohibido en el rescate'); }
  async abrir(clave: string) {
    this.gets += 1;
    if (this.fallar) throw new ErrorContingenciaS3('error_aws', { codigoAws: 'NetworkingError' });
    return { metadatos: {} as never, cuerpo: Readable.from([Buffer.from(`PDF sintético ${clave}`)]) };
  }
  async metadatos(): Promise<never> { throw new Error('no usado'); }
  async existe(): Promise<never> { throw new Error('no usado'); }
}

/** IA de rescate simulada: transcribe valores SINTÉTICOS (incluye PII ficticia para comprobar que no se filtra). */
class IaFalsa {
  llamadas: SolicitudRescateIa[] = [];
  enVuelo = 0;
  maxEnVuelo = 0;
  fallarCon: Error | null = null;
  fallarSolo: Set<string> = new Set();
  async rescatar(s: SolicitudRescateIa): Promise<ResultadoRescateIa> {
    this.llamadas.push(s);
    this.enVuelo += 1;
    this.maxEnVuelo = Math.max(this.maxEnVuelo, this.enVuelo);
    try {
      await new Promise((r) => setTimeout(r, 5));
      const texto = s.contenido.toString();
      if (this.fallarCon || [...this.fallarSolo].some((x) => texto.includes(x))) throw this.fallarCon ?? Object.assign(new Error('fallo del proveedor'), { transitorio: false, estadoHttp: 500 });
      const valores: Record<string, string> = {
        estado_afiliacion: 'ACTIVO', fecha_expedicion: '2022-03-02', documento_afiliado: '1000000101', nombre_afiliado: 'PERSONA SINTETICA DE PRUEBA',
        fecha_inicio: '2022-03-15', fecha_fin: '2022-09-15', nit: '900123456', estado: 'ACTIVA',
      };
      return {
        fuente: 'ia_rescate', invocado: true, camposSolicitados: [...s.camposSolicitados], camposRechazados: [],
        campos: Object.fromEntries(s.camposSolicitados.map((c) => [c, { valor: valores[c] ?? null, confianza: 0.9, evidencia: 'pagina 1' }])),
        modelo: 'modelo-sintetico', proveedor: 'openai', tokensEntrada: 1000, tokensSalida: 50, tokensCache: 0, tokensRazonamiento: 0, costoUsd: 0.01, duracionMs: 5,
      };
    } finally {
      this.enVuelo -= 1;
    }
  }
}

const CONFIG: ConfiguracionRescateIaS3 = { interruptores: TODO, ambiente: 'dev', concurrencia: 2, maxDocumentos: 1000, presupuestoUsd: 100, maxIntentos: 2, segundosAbandono: 900, lote: 3 };

function montar(docs: Partial<DocumentoValidable & { carpetaId: string }>[], config: Partial<ConfiguracionRescateIaS3> = {}) {
  const repo = new RepoFalso();
  repo.docs = docs.map((d, i) => ({
    ...doc('certificado_eps', { ...EPS_CLAS, estado: null, fecha: null }), id: `doc-${String(i).padStart(3, '0')}`, carpetaId: `carpeta-${i % 3}`,
    clave: `docs/carpeta-${i}/archivo-${i}.pdf`, validadoEn: 0, ...d,
  }));
  const s3 = new S3Falso();
  const ia = new IaFalsa();
  const validador = { validarCarpetas: async (ids: string[]) => { repo.revalidadas.push(...ids); return ids.length; } };
  const uc = new RescateIaS3UseCase(s3, repo as never, ia, validador, (n) => `hmac-${n.length}`, { ...CONFIG, ...config });
  return { repo, s3, ia, uc };
}

describe('Rescate S3 · etapa reanudable e idempotente', () => {
  it('lectura suficiente → 0 llamadas; insuficiente autorizada → 1 llamada por documento', async () => {
    const { ia, uc, repo } = montar([{ datos: { ...EPS_CLAS, estado: 'ACTIVO', fecha: '2022-03-02' } }, {}]);
    const r = await uc.ejecutar('ej-1');
    expect(ia.llamadas).toHaveLength(1);
    expect(ia.llamadas[0].camposSolicitados).toEqual(['estado_afiliacion', 'fecha_expedicion']);
    expect(r).toMatchObject({ examinados: 2, llamadas: 1, recuperados: 1, omitidos: { lectura_suficiente: 1 } });
    expect(repo.rescates.get('doc-000')?.estado).toBe('omitido');
    expect(repo.revalidadas).toEqual(['carpeta-1']);
  });

  it('rescate apagado o tipo no autorizado → 0 llamadas', async () => {
    const apagado = montar([{}], { interruptores: INTERRUPTORES_RESCATE_POR_DEFECTO });
    expect((await apagado.uc.ejecutar('ej-1')).omitidos).toEqual({ rescate_deshabilitado: 1 });
    const sinEps = montar([{}], { interruptores: { ...TODO, eps: false } });
    await sinEps.uc.ejecutar('ej-1');
    expect(apagado.ia.llamadas.length + sinEps.ia.llamadas.length).toBe(0);
  });

  it('documento ya validado (cumple / revisión) → no se reprocesa ni se descarga', async () => {
    const { ia, s3, uc } = montar([{ validacionEstado: 'cumple' }, { validacionEstado: 'requiere_revision' }]);
    await uc.ejecutar('ej-1');
    expect(ia.llamadas).toHaveLength(0);
    expect(s3.gets).toBe(0);
  });

  it('OpenAI falla en un documento → queda fallido y la etapa CONTINÚA con los demás', async () => {
    const { ia, uc, repo } = montar([{}, {}, {}]);
    ia.fallarSolo = new Set(['archivo-1']);
    const r = await uc.ejecutar('ej-1');
    expect(r).toMatchObject({ llamadas: 3, recuperados: 2, fallidos: 1, detenidoPor: null });
    expect(repo.rescates.get('doc-001')).toMatchObject({ estado: 'fallido', transitorio: false, llamadas: 1 });
    expect(repo.revalidadas).not.toContain('carpeta-1'); // sin datos recuperados, su validación no cambia
  });

  it('reinicio después de un rescate → no duplica la llamada', async () => {
    const { ia, uc } = montar([{}, {}]);
    await uc.ejecutar('ej-1');
    await uc.ejecutar('ej-1');
    expect(ia.llamadas).toHaveLength(2);
  });

  it('proceso caído con el reclamo «en curso»: no se repite antes del abandono; después, como máximo maxIntentos llamadas', async () => {
    const { ia, uc, repo } = montar([{}]);
    repo.rescates.set('doc-000', { estado: 'en_curso', intentos: 1, llamadas: 0, transitorio: false, tomadoEn: repo.reloj, actualizadoEn: repo.reloj, costo: 0 });
    await uc.ejecutar('ej-1');
    expect(ia.llamadas).toHaveLength(0); // otro proceso podría estar llamando
    repo.reloj += 901_000;
    ia.fallarCon = Object.assign(new Error('timeout'), { name: 'TimeoutError', transitorio: true });
    await uc.ejecutar('ej-1');
    repo.reloj += 1000;
    await uc.ejecutar('ej-1');
    expect(ia.llamadas).toHaveLength(1); // intento 2 de 2: el tope se respeta aunque el fallo sea transitorio
    expect(repo.rescates.get('doc-000')).toMatchObject({ estado: 'fallido', transitorio: true, intentos: 2 });
  });

  it('fallo transitorio con intentos disponibles → se reintenta en la siguiente corrida, y nunca más de maxIntentos', async () => {
    const { ia, uc, repo } = montar([{}]);
    ia.fallarCon = Object.assign(new Error('Tiempo agotado: timed out'), { transitorio: true });
    for (let i = 0; i < 5; i++) await uc.ejecutar('ej-1');
    expect(ia.llamadas).toHaveLength(2);
    expect(repo.rescates.get('doc-000')).toMatchObject({ estado: 'fallido', intentos: 2, llamadas: 2 });
  });

  it('la concurrencia nunca excede el límite configurado', async () => {
    const { ia, uc } = montar(Array.from({ length: 12 }, () => ({})), { concurrencia: 3, lote: 12 });
    await uc.ejecutar('ej-1');
    expect(ia.llamadas).toHaveLength(12);
    expect(ia.maxEnVuelo).toBeLessThanOrEqual(3);
    expect(ia.maxEnVuelo).toBeGreaterThan(1);
  });

  it('presupuesto en USD y tope de documentos detienen la corrida limpiamente', async () => {
    const p = montar(Array.from({ length: 10 }, () => ({})), { presupuestoUsd: 0.025, concurrencia: 1, lote: 2 });
    const r = await p.uc.ejecutar('ej-1');
    expect(r.detenidoPor).toBe('presupuesto');
    expect(p.ia.llamadas.length).toBeLessThanOrEqual(3);
    const t = montar(Array.from({ length: 10 }, () => ({})), { maxDocumentos: 4 });
    expect(await t.uc.ejecutar('ej-1')).toMatchObject({ reclamados: 4, detenidoPor: 'max_documentos' });
    expect(t.ia.llamadas).toHaveLength(4);
  });

  it('sin saldo o compuerta cerrada: se detiene sin consumir intentos; S3 caído: se detiene y no llama a la IA', async () => {
    const saldo = montar([{}, {}], { concurrencia: 1 });
    saldo.ia.fallarCon = Object.assign(new Error('You exceeded your current quota'), { estadoHttp: 429, codigo: 'insufficient_quota', transitorio: false });
    expect((await saldo.uc.ejecutar('ej-1')).detenidoPor).toBe('sin_saldo');
    expect(saldo.repo.rescates.get('doc-000')).toMatchObject({ estado: 'fallido', transitorio: true, intentos: 0 });
    const cerrada = montar([{}]);
    cerrada.ia.fallarCon = new RescateIaNoAutorizadoError('destino_no_permitido');
    expect((await cerrada.uc.ejecutar('ej-1')).detenidoPor).toBe('no_autorizado');
    const s3 = montar([{}, {}]);
    s3.s3.fallar = true;
    expect((await s3.uc.ejecutar('ej-1')).detenidoPor).toBe('s3_no_disponible');
    expect(s3.ia.llamadas).toHaveLength(0);
    expect(s3.repo.rescates.get('doc-000')).toMatchObject({ estado: 'fallido', transitorio: true, intentos: 0 });
  });

  it('llamadas_list no cambia: el rescate nunca lista S3 ni escribe en la ejecución (checkpoint intacto)', async () => {
    const { s3, uc, repo } = montar([{}, {}, {}]);
    await uc.ejecutar('ej-1');
    expect(s3.listados).toBe(0);
    expect(repo.guardarLlamadas).toBe(0);
    expect(repo.ejecucion).toEqual({ id: 'ej-1', llamadasList: 2144, documentosEvaluados: 160_000 });
  });

  it('PII: ni la cédula ni el nombre recuperados aparecen en logs ni en lo que se persiste', async () => {
    const salida: string[] = [];
    const espias = [jest.spyOn(process.stdout, 'write'), jest.spyOn(process.stderr, 'write')].map((s) => s.mockImplementation((x: unknown) => { salida.push(String(x)); return true; }));
    const consola = (['log', 'warn', 'error', 'info', 'debug'] as const).map((k) => jest.spyOn(console, k).mockImplementation((...a: unknown[]) => { salida.push(a.join(' ')); }));
    Logger.overrideLogger(['log', 'warn', 'error', 'debug', 'verbose']);
    try {
      const { uc, repo } = montar([{ estadoProceso: 'ilegible', identificacionesHmac: [], datos: { motivo: 'PDF_NO_ABRE' } }]);
      const r = await uc.ejecutar('ej-1');
      salida.push(JSON.stringify(r), JSON.stringify([...repo.rescates.values()]));
      expect(r.recuperados).toBe(1);
    } finally {
      [...espias, ...consola].forEach((s) => s.mockRestore());
    }
    const todo = salida.join('\n');
    expect(todo).not.toMatch(/1000000101|PERSONA SINTETICA|900123456/);
    expect(todo).toContain('hmac-10');
  });
});

describe('Rescate S3 · trabajador compilado (`rescatar-ia <id>`)', () => {
  const ID = '827cd973-3f71-4179-ac7d-ecf5e5e067f7';
  const BASE = { SIPRA_AMBIENTE: 'dev', AWS_S3_CONTINGENCIA_ENABLED: 'true', CONTINGENCIA_S3_CLAVE_PII: Buffer.alloc(32, 7).toString('base64') };
  const RESCATE = {
    ...BASE, CONTINGENCIA_S3_RESCATE_IA_HABILITADO: 'true', CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO: 'true', IA_RESCATE_HABILITADO: 'true',
    IA_RESCATE_EPS: 'true', OPENAI_API_KEY: 'llave-ficticia', CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD: '25',
  };
  it('apagado de fábrica: cada condición falta → rechazo, nombrando la variable y nunca su valor', () => {
    const quitar = (k: string) => { const e: Record<string, string> = { ...RESCATE }; delete e[k]; return e; };
    for (const k of ['CONTINGENCIA_S3_RESCATE_IA_HABILITADO', 'CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO', 'IA_RESCATE_HABILITADO', 'IA_RESCATE_EPS',
      'OPENAI_API_KEY', 'CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD', 'CONTINGENCIA_S3_CLAVE_PII', 'AWS_S3_CONTINGENCIA_ENABLED']) {
      expect(() => interpretarEntrada(['rescatar-ia', ID], quitar(k))).toThrow(k === 'IA_RESCATE_EPS' ? /Ningún tipo/ : new RegExp(k));
    }
    expect(() => interpretarEntrada(['rescatar-ia', ID], { ...RESCATE, CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD: '5000' })).toThrow(/hasta 1000/);
    expect(() => interpretarEntrada(['rescatar-ia', ID], { ...RESCATE, SIPRA_AMBIENTE: 'qa' })).toThrow(/SIPRA_AMBIENTE=dev/);
    expect(() => interpretarEntrada(['rescatar-ia'], RESCATE)).toThrow(/UUID/);
  });

  it('con todo autorizado: límites por defecto acotados (concurrencia 2, 500 documentos, 2 intentos)', () => {
    expect(interpretarEntrada(['rescatar-ia', ID], RESCATE)).toMatchObject({ comando: 'rescatar-ia', ejecucionId: ID, trabaja: true,
      rescate: { concurrencia: 2, maxDocumentos: 500, presupuestoUsd: 25, maxIntentos: 2 } });
    expect(() => interpretarEntrada(['rescatar-ia', ID], { ...RESCATE, CONTINGENCIA_S3_RESCATE_IA_CONCURRENCIA: '9' })).toThrow(/entre 1 y 4/);
  });

  it('`trabajar` no exige ni usa nada del rescate (la ejecución en curso no cambia de configuración)', () => {
    expect(interpretarEntrada(['trabajar'], BASE).rescate).toBeNull();
  });

  it('resumen de la etapa: solo conteos y costo', () => {
    const s = resumenRescate({ porEstado: { omitido: 3, en_curso: 0, recuperado: 2, parcial: 1, sin_datos: 0, fallido: 1, bloqueado: 0 }, llamadasIa: 4, costoUsd: 0.04, camposRecuperados: 5 });
    expect(s).toBe('rescates(recuperado/parcial/sin_datos/fallido/bloqueado/omitido/en_curso)=2/1/0/1/0/3/0 llamadas_ia=4 campos_recuperados=5 costo_usd_acumulado=0.04');
  });

  it('fuente: el rescate no lista S3, no crea ejecuciones, no toca el arriendo ni registra contenido', () => {
    const uc = readFileSync(join(__dirname, '../src/application/use-cases/contingencia-s3/rescate-ia-s3.use-case.ts'), 'utf8');
    expect(uc).not.toMatch(/\.listar\(|crearEjecucion|tomarArriendo|\.guardar\(|registrarEvaluaciones|console\.|Logger/);
    const migracion = readFileSync(join(__dirname, '../src/infrastructure/persistence/postgres/migrations/1756000034000-EvaluacionS3RescateIa.ts'), 'utf8');
    expect(migracion).not.toMatch(/ALTER TABLE|DELETE FROM|UPDATE contingencia_s3|DROP TABLE (IF EXISTS )?contingencia_s3\.(objetos|ejecuciones|carpetas|validaciones)/);
  });
});

describe('Rescate S3 · diagnóstico seguro de un HTTP 400 del proveedor', () => {
  // Mensajes con la forma de los de OpenAI; los datos son SINTÉTICOS (cédula 1000000xxx, nombre inventado).
  const casos: [string, Parameters<typeof codigoError400Ia>[0], string][] = [
    ['param detail (unknown_parameter)', { estadoHttp: 400, codigo: 'unknown_parameter', parametro: 'input[0].content[0].detail', mensaje: "Unknown parameter: 'input[0].content[0].detail'." }, 'IA_400_PARAM_DETAIL'],
    ['detail solo en el mensaje', { estadoHttp: 400, mensaje: 'Unrecognized request argument supplied: detail' }, 'IA_400_PARAM_DETAIL'],
    ['detail en el mensaje clásico (ruta con puntos), sin param', { estadoHttp: 400, codigo: 'unknown_parameter', mensaje: "Unknown parameter: 'input[0].content[0].detail'." }, 'IA_400_PARAM_DETAIL'],
    ['archivo inválido (mensaje)', { estadoHttp: 400, codigo: 'invalid_request_error', parametro: 'input[0].content[0].file_data', mensaje: 'The file could not be processed. Please make sure it is a valid PDF.' }, 'IA_400_INVALID_FILE'],
    ['archivo inválido (código, mensaje mudo)', { estadoHttp: 400, codigo: 'invalid_file', mensaje: 'Invalid value.' }, 'IA_400_INVALID_FILE'],
    ['PDF cifrado', { estadoHttp: 400, mensaje: 'The PDF is password-protected.' }, 'IA_400_INVALID_FILE'],
    ['archivo no admitido (mensaje)', { estadoHttp: 400, mensaje: 'The file type you uploaded is not supported. Please try again with a pdf' }, 'IA_400_UNSUPPORTED_FILE'],
    ['archivo no admitido (código)', { estadoHttp: 400, codigo: 'unsupported_file', mensaje: 'Invalid value.' }, 'IA_400_UNSUPPORTED_FILE'],
    ['esquema', { estadoHttp: 400, codigo: 'invalid_json_schema', parametro: 'text.format.schema', mensaje: "Invalid schema for response_format 'rescate': …" }, 'IA_400_SCHEMA'],
    ['razonamiento', { estadoHttp: 400, codigo: 'unsupported_value', parametro: 'reasoning.effort', mensaje: "Unsupported value: 'minimal' is not supported with this model." }, 'IA_400_REASONING'],
    ['parte input_file sin más detalle', { estadoHttp: 400, codigo: 'invalid_value', parametro: 'input[0].content[0].filename', mensaje: 'Invalid value.' }, 'IA_400_INPUT_FILE'],
    ['otro parámetro', { estadoHttp: 400, codigo: 'invalid_value', parametro: 'max_output_tokens', mensaje: 'Invalid value.' }, 'IA_400_PARAM_MAX_OUTPUT_TOKENS'],
    ['parámetro con caracteres raros', { estadoHttp: 400, parametro: 'campo 1000000101', mensaje: 'Invalid value.' }, 'IA_400_PARAM_OTRO'],
    ['desconocido', { estadoHttp: 400, mensaje: 'Bad Request' }, 'IA_ERROR_400'],
    ['sin nada', { estadoHttp: 400 }, 'IA_ERROR_400'],
  ];
  it.each(casos)('%s', (_n, e, esperado) => {
    const codigo = codigoError400Ia(e);
    expect(codigo).toBe(esperado);
    expect(codigo).toMatch(/^[A-Z0-9_]{1,60}$/); // cabe en varchar(60) y es de un conjunto cerrado
  });

  const MENSAJE_CON_PII = "OpenAI respondió 400: Could not parse file 'docs/0a1b2c/EPS PERSONA SINTETICA 1000000101.pdf': the PDF is corrupted";
  const persistido = (repo: { rescates: Map<string, unknown> }) => JSON.stringify([...repo.rescates.values()]);

  it('400 de archivo inválido: queda fallido con IA_400_INVALID_FILE y NINGÚN mensaje, nombre, clave ni PII persistido', async () => {
    const { ia, uc, repo } = montar([{}]);
    ia.fallarCon = Object.assign(new Error(MENSAJE_CON_PII), { estadoHttp: 400, codigo: 'invalid_request_error', parametro: 'input[0].content[0].file_data', transitorio: false });
    const r = await uc.ejecutar('ej-1');
    expect(r).toMatchObject({ llamadas: 1, fallidos: 1, detenidoPor: null });
    const fila = repo.rescates.get('doc-000') as unknown as { estado: string; r: ResultadoRescateParaGuardar };
    expect(fila.estado).toBe('fallido');
    expect(fila.r).toMatchObject({ errorCodigo: 'IA_400_INVALID_FILE', transitorio: false, tokensEntrada: 0, costoUsd: 0 });
    const volcado = persistido(repo);
    for (const prohibido of ['1000000101', 'PERSONA', 'SINTETICA', 'corrupted', 'Could not', 'docs/', '.pdf', 'archivo-0', 'OpenAI respondió']) {
      expect(volcado).not.toContain(prohibido);
    }
  });

  it('400 con param detail / esquema / razonamiento / desconocido: cada uno con su código, la etapa continúa', async () => {
    const errores = [
      { parametro: 'input[0].content[0].detail', codigo: 'unknown_parameter', msg: "Unknown parameter: 'input[0].content[0].detail'." },
      { parametro: 'text.format.schema', codigo: 'invalid_json_schema', msg: 'Invalid schema' },
      { parametro: 'reasoning.effort', codigo: 'unsupported_value', msg: 'Unsupported value' },
      { parametro: null, codigo: null, msg: 'Bad Request' },
    ];
    const { ia, uc, repo } = montar([{}, {}, {}, {}], { concurrencia: 1 });
    let i = 0;
    ia.rescatar = async () => {
      const e = errores[i++];
      throw Object.assign(new Error(`OpenAI respondió 400: ${e.msg} PERSONA SINTETICA 1000000101`), { estadoHttp: 400, codigo: e.codigo, parametro: e.parametro, transitorio: false });
    };
    const r = await uc.ejecutar('ej-1');
    expect(r).toMatchObject({ llamadas: 4, fallidos: 4, detenidoPor: null });
    const codigos = [...repo.rescates.values()].map((f) => (f as unknown as { r: ResultadoRescateParaGuardar }).r.errorCodigo).sort();
    expect(codigos).toEqual(['IA_400_PARAM_DETAIL', 'IA_400_REASONING', 'IA_400_SCHEMA', 'IA_ERROR_400']);
    expect(persistido(repo)).not.toMatch(/1000000101|PERSONA|OpenAI respondió/);
  });

  it('un error que no es 400 conserva su código de siempre (IA_ERROR_<estado>)', async () => {
    const { ia, uc, repo } = montar([{}]);
    ia.fallarCon = Object.assign(new Error('fallo del proveedor'), { estadoHttp: 500, transitorio: false });
    await uc.ejecutar('ej-1');
    expect((repo.rescates.get('doc-000') as unknown as { r: ResultadoRescateParaGuardar }).r.errorCodigo).toBe('IA_ERROR_500');
  });
});
