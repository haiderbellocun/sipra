import { readFileSync } from 'fs';
import { join } from 'path';
import { VERSION_EVALUADOR } from '../src/domain/contingencia-s3/evaluacion-s3';
import { lineaMetricasDocumento, lineaMetricasLote, metricasVacias, percentil } from '../src/domain/contingencia-s3/metricas-lectura-s3';
import type { EvaluadorContenidoPort, LecturaContenido, MedicionLectura } from '../src/domain/ports/out/evaluacion-s3.port';
import type { LimitesLecturaLocal, LectorDocumentoLocalPort, PaginaRenderizada, ResultadoOcrPagina } from '../src/domain/ports/out/lector-documento-local.port';
import { EntradaTrabajadorInvalida, interpretarEntrada } from '../src/infrastructure/contingencia-s3/entrada-trabajador-s3';
import { EvaluadorContenidoS3 } from '../src/infrastructure/contingencia-s3/evaluador-contenido-s3';
import { DUENO, ejecucionEvaluando, montarCola, vaciarCola } from './soporte-evaluacion-s3-memoria';
import { LINEAS_EPS } from './soporte-lectura-local';

/**
 * Optimización del trabajador S3 (P1 + P2, §7.40): instrumentación segura, latido del arriendo, factor de lote y
 * reserva del hilo PDF. Todo en memoria y con datos SINTÉTICOS (cédula 1.032.456.786 y nombre inventados).
 */

const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const TEXTO_EPS = LINEAS_EPS.join('\n');
const NOMBRE_CON_PII = 'EPS LAURA SOFIA RAMIREZ ORTIZ CC 1032456786.pdf';
const PROHIBIDOS = ['1032456786', '1.032.456.786', 'LAURA', 'RAMIREZ', 'ORTIZ', 'NUEVA EPS', 'Contributivo', 'docs/', '.pdf', 'CERTIFICADO', 'afiliado'];

/** Evaluador falso: devuelve el texto EPS sintético (con PII) y llena la medición como lo haría el lector local. */
function evaluadorEps(o: { demoraMs?: number; alLeer?: (n: number) => void | Promise<void> } = {}): EvaluadorContenidoPort & { lecturas: number } {
  const ev = {
    lecturas: 0,
    async leer(_c: Buffer, _e: string | null, m?: MedicionLectura): Promise<LecturaContenido> {
      ev.lecturas += 1;
      await o.alLeer?.(ev.lecturas);
      if (o.demoraMs) await espera(o.demoraMs);
      if (m) Object.assign(m, { pdfTextoMs: 3, renderMs: 40, ocrMs: 900, paginasTexto: 2, paginasOcr: 2, ocrIntentos: 3, ocrRotaciones: 1 });
      return {
        estado: 'leido', formatoReal: 'pdf', mime: 'application/pdf', metodo: 'ocr', calidad: 'media', paginas: 2, paginasLeidas: 2, confianzaOcr: 0.81,
        texto: TEXTO_EPS, motivo: null,
      };
    },
    async cerrar() { /* sin recursos */ },
  };
  return ev;
}

function cola(n: number, ev: EvaluadorContenidoPort, c: Parameters<typeof montarCola>[1] = {}) {
  const m = montarCola(ev, c);
  for (let i = 0; i < n; i++) m.repo.agregar({ nombre: `${i} ${NOMBRE_CON_PII}`, extension: 'pdf', contenido: Buffer.from(`%PDF-sintetico-${i}`) });
  return m;
}

describe('Trabajador S3 · invariantes que la optimización no toca', () => {
  it('VERSION_EVALUADOR sigue en evaluacion/5 (cambiarla releería la ejecución histórica) y es la que se usa al reencolar', async () => {
    expect(VERSION_EVALUADOR).toBe('evaluacion/5');
    const { uc, repo } = cola(1, evaluadorEps());
    await uc.alTomarArriendo(ejecucionEvaluando(), DUENO);
    expect(repo.reencolarObsoletosVersiones).toEqual(['evaluacion/5']);
  });

  it('la cola de contenido NUNCA lista S3 ni toca llamadasList', async () => {
    const { uc, repo, s3 } = cola(7, evaluadorEps(), { concurrencia: 3, factorLote: 4 });
    await vaciarCola(uc, repo);
    expect(repo.estados()).toEqual({ procesado: 7 });
    expect(s3.listados).toBe(0);
    expect(s3.aperturas).toBe(7);
    for (const g of [...repo.registros.map((r) => r.cambios), ...repo.guardados.map((x) => x.cambios)]) expect(g).not.toHaveProperty('llamadasList');
  });

  it('factor de lote: concurrencia × 2 por defecto (histórico); configurable (× 4)', async () => {
    const a = cola(1, evaluadorEps(), { concurrencia: 6 });
    await a.uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    expect(a.repo.tomados).toEqual([12]);
    const b = cola(1, evaluadorEps(), { concurrencia: 6, factorLote: 4 });
    await b.uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    expect(b.repo.tomados).toEqual([24]);
  });
});

describe('Trabajador S3 · arriendo durante un lote largo', () => {
  it('se renueva periódicamente con el MISMO dueño y sin cambiar estado ni métricas; el latido se detiene al terminar', async () => {
    const { uc, repo } = cola(2, evaluadorEps({ demoraMs: 150 }), { concurrencia: 1, renovarArriendoMs: 25 });
    expect(await uc.ejecutarPaso(ejecucionEvaluando(), DUENO)).toBe('continuar');
    const latidos = repo.guardados.filter((g) => Object.keys(g.cambios).length === 0);
    expect(latidos.length).toBeGreaterThanOrEqual(5);
    for (const l of latidos) expect(l).toMatchObject({ dueno: DUENO, segundos: 120, cambios: {} });
    expect(repo.registros).toHaveLength(1);
    const despues = repo.guardados.length;
    await espera(120);
    expect(repo.guardados.length).toBe(despues);
  });

  it('si el arriendo se pierde, el lote se detiene sin escribir; lo tomado queda «leyendo» y se recupera', async () => {
    let repoRef: { dueno: string } | null = null;
    const ev = evaluadorEps({ demoraMs: 80, alLeer: (n) => { if (n === 1 && repoRef) repoRef.dueno = 'otro-proceso'; } });
    const { uc, repo } = cola(4, ev, { concurrencia: 1, factorLote: 4, renovarArriendoMs: 20 });
    repoRef = repo;
    expect(await uc.ejecutarPaso(ejecucionEvaluando(), DUENO)).toBe('detenido');
    expect(repo.registros).toHaveLength(0); // nada se registró con un arriendo ajeno
    expect(ev.lecturas).toBeLessThan(4); // no siguió tomando documentos del lote
    expect(repo.estados()).toEqual({ leyendo: 4 });
    // El dueño vigente los recupera al tomar el arriendo y los procesa.
    expect(await repo.recuperarLecturasInterrumpidas()).toBe(4);
    repo.dueno = DUENO;
    await vaciarCola(uc, repo);
    expect(repo.estados()).toEqual({ procesado: 4 });
  });

  it('SIGTERM a mitad de lote: nada a medias; los «leyendo» vuelven a la cola al retomar y terminan procesados', async () => {
    let soltar: () => void = () => undefined;
    const bloqueado = new Promise<void>((r) => { soltar = r; });
    const { uc, repo } = cola(3, evaluadorEps({ alLeer: () => bloqueado }), { concurrencia: 3, renovarArriendoMs: 1000 });
    void uc.ejecutarPaso(ejecucionEvaluando(), DUENO); // el proceso «muere» con el lote en curso
    await espera(30);
    expect(repo.estados()).toEqual({ leyendo: 3 });
    expect(repo.registros).toHaveLength(0);
    // Reinicio: otro proceso toma el arriendo, recupera y procesa con un evaluador sano.
    const nuevo = montarCola(evaluadorEps());
    for (const o of repo.objetos.values()) nuevo.repo.objetos.set(o.id, o);
    await nuevo.uc.alTomarArriendo(ejecucionEvaluando(), DUENO);
    expect(nuevo.repo.estados()).toEqual({ pendiente_contenido: 3 });
    await vaciarCola(nuevo.uc, nuevo.repo);
    expect(nuevo.repo.estados()).toEqual({ procesado: 3 });
    expect([...nuevo.repo.objetos.values()].map((o) => o.intentos)).toEqual([2, 2, 2]);
    // El proceso viejo ya no es dueño: si «revive», no escribe nada.
    repo.dueno = 'otro-proceso';
    soltar();
    await espera(20);
    expect(repo.registros).toHaveLength(0);
  });
});

describe('Trabajador S3 · métricas sin texto ni PII', () => {
  it('una línea por lote con fases, percentiles, OCR y RSS; nunca texto, cédula, nombre, key ni nombre de archivo', async () => {
    const lineas: string[] = [];
    const { uc, repo, cifrador } = cola(5, evaluadorEps(), { concurrencia: 2, factorLote: 4, alMedir: (l) => lineas.push(l) });
    await vaciarCola(uc, repo);
    expect(lineas).toHaveLength(1);
    const [l] = lineas;
    expect(l).toMatch(/^metricas_s3 lote=5 concurrencia=2 metodos=ocr:5 formatos=pdf:5 estados=procesado:5 total_ms\(p50\/p95\/max\/prom\)=\d+\/\d+\/\d+\/\d+ /);
    for (const f of ['s3_ms', 'hash_ms', 'lectura_ms', 'pdf_texto_ms', 'render_ms', 'ocr_ms', 'extraccion_ms']) expect(l).toMatch(new RegExp(`${f}\\(suma/p50/p95/max\\)=\\d+/\\d+/\\d+/\\d+`));
    expect(l).toContain('paginas_texto=10 paginas_ocr=10 ocr_intentos=15 ocr_rotaciones=5');
    expect(l).toMatch(/lote_ms=\d+ persistencia_ms=\d+ identidad_validacion_ms=\d+ arriendo_renovaciones=\d+ rss_mb=100$/);
    const r = [...repo.resultados.values()];
    const secretos = [...PROHIBIDOS, ...r.flatMap((x) => [x.sha256!, ...x.identificacionesHmac, x.piiCifrada!.toString('base64')]),
      cifrador.hmacIdentificacion('1032456786'), ...[...repo.objetos.values()].flatMap((o) => [o.clave, o.nombre, o.carpetaId])];
    for (const s of secretos) expect(l).not.toContain(s);
  });

  it('detalle (CONTINGENCIA_S3_METRICAS_DETALLE): una línea por documento con UUID interno, códigos y cantidades', async () => {
    const lineas: string[] = [];
    const { uc, repo } = cola(3, evaluadorEps(), { concurrencia: 3, alMedir: (l) => lineas.push(l), metricasDetalle: true });
    await vaciarCola(uc, repo);
    const docs = lineas.filter((l) => l.startsWith('metricas_s3_doc '));
    expect(docs).toHaveLength(3);
    const ids = new Set([...repo.objetos.keys()]);
    for (const d of docs) {
      expect(ids.has(d.match(/ id=([0-9a-f-]{36}) /)![1])).toBe(true);
      // Gramática cerrada: solo `clave=valor` con valores numéricos o códigos en minúscula.
      expect(d).toMatch(/^metricas_s3_doc( [a-z_0-9]+=[a-z0-9_-]+)+$/);
      for (const s of PROHIBIDOS) expect(d).not.toContain(s);
    }
  });

  it('la línea filtra lo que no sea código cerrado (formato o método inesperados salen como «otro»)', () => {
    const m = { ...metricasVacias('no es un uuid'), formatoReal: 'LAURA 1032456786', lecturaMetodo: 'docs/x.pdf', estado: 'procesado', totalMs: 12.7 };
    const lote = lineaMetricasLote([m], { concurrencia: 1, loteMs: 20, persistenciaMs: 1, posteriorMs: 1, rssMb: 99.6, renovacionesArriendo: 0 });
    const doc = lineaMetricasDocumento(m);
    for (const l of [lote, doc]) {
      expect(l).not.toMatch(/LAURA|1032456786|docs\/|\.pdf|no es un uuid/);
      expect(l).toContain('otro');
    }
    expect(doc).toContain('id=no_uuid');
    expect(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentil([], 95)).toBe(0);
  });

  it('una falla de la instrumentación no detiene la evaluación', async () => {
    const { uc, repo } = cola(2, evaluadorEps(), { alMedir: () => { throw new Error('log caído'); } });
    await vaciarCola(uc, repo);
    expect(repo.estados()).toEqual({ procesado: 2 });
  });
});

// ── Evaluador: reserva del hilo PDF y mismos resultados ────────────────────────────────────────────────────────

const PNG = (p: number): PaginaRenderizada => ({ pagina: p, ancho: 10, alto: 10, imagen: Buffer.from(`pagina-${p}`) });

function lectorFalso(o: { texto?: string; paginas?: number; falloRender?: number; falloOcr?: number; conReserva?: boolean } = {}) {
  const eventos: string[] = [];
  const base: LectorDocumentoLocalPort = {
    async extraerTextoNativo() { eventos.push('texto'); return { paginas: o.paginas ?? 2, porPagina: [{ pagina: 1, texto: o.texto ?? '' }] }; },
    async renderizarPagina(_c: Buffer, p: number) { eventos.push(`render${p}`); if (p === o.falloRender) throw new Error('render'); return PNG(p); },
    async prepararImagen() { eventos.push('preparar'); return PNG(1); },
    async detectarQr() { return []; },
    async ejecutarOcr(img: Buffer, p: number | null): Promise<ResultadoOcrPagina> {
      eventos.push(`ocr${p}`);
      if (p === o.falloOcr) throw new Error('ocr');
      return { pagina: p, texto: `Texto reconocido de la ${img.toString()} con suficientes letras`, confianza: 80, giro: 0 };
    },
  };
  if (!o.conReserva) return { lector: base, eventos };
  const conReserva = Object.assign(base, {
    async conDocumentoPdf<T>(_c: Buffer, tarea: () => Promise<T>): Promise<T> {
      eventos.push('reserva');
      try { return await tarea(); } finally { eventos.push('libera'); }
    },
    ejecutarOcrMedido(img: Buffer, p: number | null, _l: LimitesLecturaLocal, m?: { intentos: number; rotaciones: number }) {
      if (m) { m.intentos += 2; m.rotaciones += 1; }
      return base.ejecutarOcr(img, p, _l);
    },
  });
  return { lector: conReserva, eventos };
}

const PDF = Buffer.from('%PDF-1.4 sintetico');
const opciones = { maxPaginasTexto: 10, maxPaginasOcr: 2, ocrConcurrentes: 2 };
const sinTexto = (l: LecturaContenido) => ({ ...l, texto: l.texto.length });

describe('Evaluador S3 · reserva del hilo PDF (P2) con los mismos resultados', () => {
  it('texto y renders dentro de la reserva; el OCR después, fuera de ella', async () => {
    const { lector, eventos } = lectorFalso({ conReserva: true });
    const m: MedicionLectura = {
      pdfTextoMs: 0, renderMs: 0, ocrMs: 0, paginasTexto: 0, paginasOcr: 0, ocrIntentos: 0, ocrRotaciones: 0,
      ocrOrientacionReutilizada: 0, ocrPruebasOrientacionReducida: 0, ocrRotacionesEvitadas: 0,
    };
    const r = await new EvaluadorContenidoS3(lector, opciones).leer(PDF, 'pdf', m);
    expect(eventos).toEqual(['reserva', 'texto', 'render1', 'render2', 'libera', 'ocr1', 'ocr2']);
    expect(r).toMatchObject({ estado: 'leido', metodo: 'ocr', paginas: 2, paginasLeidas: 2 });
    expect(m).toMatchObject({ paginasTexto: 1, paginasOcr: 2, ocrIntentos: 4, ocrRotaciones: 2 });
  });

  it.each([
    ['escaneado de 2 páginas', {}],
    ['falla el OCR de la página 1 (corta)', { falloOcr: 1 }],
    ['falla el OCR de la página 2', { falloOcr: 2 }],
    ['falla el render de la página 2 (corta)', { falloRender: 2 }],
    ['falla el render de la página 1', { falloRender: 1 }],
    ['texto nativo suficiente', { texto: 'Certificado de afiliación vigente del régimen contributivo de salud' }],
    ['una sola página', { paginas: 1 }],
  ])('%s: idéntico con y sin pools', async (_n, o) => {
    const sin = await new EvaluadorContenidoS3(lectorFalso(o).lector, opciones).leer(PDF, 'pdf');
    const con = await new EvaluadorContenidoS3(lectorFalso({ ...o, conReserva: true }).lector, opciones).leer(PDF, 'pdf');
    expect(sinTexto(con)).toEqual(sinTexto(sin));
    expect(con.texto).toBe(sin.texto);
  });

  it('un OCR fallido no lee las páginas siguientes (igual que antes)', async () => {
    const { lector, eventos } = lectorFalso({ conReserva: true, falloOcr: 1 });
    const r = await new EvaluadorContenidoS3(lector, opciones).leer(PDF, 'pdf');
    expect(eventos.filter((e) => e.startsWith('ocr'))).toEqual(['ocr1']);
    expect(r).toMatchObject({ estado: 'ilegible', motivo: 'OCR_SIN_TEXTO', paginasLeidas: 2 });
  });
});

describe('Trabajador S3 · configuración de los pools', () => {
  const CLAVE = Buffer.alloc(32, 7).toString('base64');
  const TRABAJO = { SIPRA_AMBIENTE: 'dev', DB_HOST: 'localhost', AWS_S3_CONTINGENCIA_ENABLED: 'true', CONTINGENCIA_S3_CLAVE_PII: CLAVE };

  it('por defecto el comportamiento histórico: 1 trabajador OCR, 1 hilo PDF, lote × 2, sin detalle', () => {
    expect(interpretarEntrada(['trabajar'], TRABAJO)).toMatchObject({ ocrTrabajadores: 1, pdfTrabajadores: 1, factorLote: 2, metricasDetalle: false, ocrAdaptativo: false });
  });

  it('acepta la configuración objetivo y la acota (1–4 trabajadores, lote 1–8, detalle true/false)', () => {
    expect(interpretarEntrada(['trabajar'], {
      ...TRABAJO, CONTINGENCIA_S3_OCR_WORKERS: '2', CONTINGENCIA_S3_PDF_WORKERS: '2', CONTINGENCIA_S3_FACTOR_LOTE: '4', CONTINGENCIA_S3_METRICAS_DETALLE: 'true',
      CONTINGENCIA_S3_OCR_ADAPTATIVO: 'true',
    })).toMatchObject({ ocrTrabajadores: 2, pdfTrabajadores: 2, factorLote: 4, metricasDetalle: true, ocrAdaptativo: true });
    for (const [k, v] of [['CONTINGENCIA_S3_OCR_WORKERS', '5'], ['CONTINGENCIA_S3_OCR_WORKERS', '0'], ['CONTINGENCIA_S3_PDF_WORKERS', '9'],
      ['CONTINGENCIA_S3_FACTOR_LOTE', '9'], ['CONTINGENCIA_S3_METRICAS_DETALLE', 'si'], ['CONTINGENCIA_S3_OCR_ADAPTATIVO', '1']]) {
      expect(() => interpretarEntrada(['trabajar'], { ...TRABAJO, [k]: v })).toThrow(EntradaTrabajadorInvalida);
    }
  });

  it('el punto de entrada pasa los pools explícitos al lector y las métricas al caso de uso', () => {
    const fuente = readFileSync(join(__dirname, '../src/trabajador-evaluacion-s3.ts'), 'utf8');
    expect(fuente).toMatch(/new LectorDocumentoLocalAdapter\(undefined, \{\s+ocrTrabajadores: entrada\.ocrTrabajadores, pdfTrabajadores: entrada\.pdfTrabajadores, ocrAdaptativo: entrada\.ocrAdaptativo,\s+\}\)/);
    expect(fuente).toContain('factorLote: entrada.factorLote');
    expect(fuente).toContain('metricasDetalle: entrada.metricasDetalle');
  });
});
