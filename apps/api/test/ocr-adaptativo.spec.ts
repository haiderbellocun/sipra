import type { LecturaContenido, MedicionLectura } from '../src/domain/ports/out/evaluacion-s3.port';
import { lineaMetricasDocumento, lineaMetricasLote, metricasVacias } from '../src/domain/contingencia-s3/metricas-lectura-s3';
import { LectorDocumentoLocalAdapter } from '../src/infrastructure/adapters/lectura-local/lector-documento-local.adapter';
import {
  CARACTERES_EVIDENCIA_MINIMA, ContextoOcrDocumento, FACTOR_SONDEO_ORIENTACION, MedicionOcr, OcrTesseractMotor,
} from '../src/infrastructure/adapters/lectura-local/ocr-tesseract.motor';
import { normalizarImagen } from '../src/infrastructure/adapters/lectura-local/imagen-local';
import { EvaluadorContenidoS3 } from '../src/infrastructure/contingencia-s3/evaluador-contenido-s3';
import { LINEAS_EPS, imagenCertificado, imagenFotografia, pdfEscaneado } from './soporte-lectura-local';

/**
 * OCR ADAPTATIVO (P3, §7.40.2) con Tesseract y pdf.js REALES sobre un corpus SINTÉTICO. Cada documento se lee con el modo
 * histórico (P2) y con el adaptativo: el resultado (estado, método, páginas, confianza y TEXTO) debe ser idéntico, y el
 * adaptativo nunca debe leer más a resolución completa.
 */
jest.setTimeout(300_000);

const OPCIONES = { maxPaginasTexto: 10, maxPaginasOcr: 2, ocrConcurrentes: 1 };
const LIMITES = { maxPaginas: 10, maxPaginasDocumento: 5000, maxPixeles: 4_000_000, escalaRender: 2, timeoutMs: 60_000 };
/** Legítimo pero por debajo del umbral `util` (< 60 caracteres): obliga a la fase de giros en ambos modos. */
const CORTO = ['Estado: ACTIVO', 'Régimen: Contributivo', 'CC 1.032.456.786'];
const medicionVacia = (): MedicionLectura => ({
  pdfTextoMs: 0, renderMs: 0, ocrMs: 0, paginasTexto: 0, paginasOcr: 0, ocrIntentos: 0, ocrRotaciones: 0,
  ocrOrientacionReutilizada: 0, ocrPruebasOrientacionReducida: 0, ocrRotacionesEvitadas: 0,
});
const funcional = (l: LecturaContenido) => ({
  estado: l.estado, metodo: l.metodo, calidad: l.calidad, paginas: l.paginas, leidas: l.paginasLeidas, confianza: l.confianzaOcr, motivo: l.motivo, texto: l.texto,
});

let historico: EvaluadorContenidoS3;
let adaptativo: EvaluadorContenidoS3;
const corpus: Record<string, Buffer> = {};

beforeAll(async () => {
  const pagina = (grados: 0 | 90 | 180 | 270 = 0, lineas = LINEAS_EPS) => imagenCertificado(lineas, { grados });
  corpus.normal = await pdfEscaneado([await pagina()]);
  corpus.g90 = await pdfEscaneado([await pagina(90)]);
  corpus.g180 = await pdfEscaneado([await pagina(180)]);
  corpus.g270 = await pdfEscaneado([await pagina(270)]);
  corpus.blanco = await pdfEscaneado([await imagenCertificado([])]);
  corpus.foto = await pdfEscaneado([imagenFotografia()]);
  corpus.corto = await pdfEscaneado([await pagina(0, CORTO)]);
  corpus.dosGirados = await pdfEscaneado([await pagina(180), await pagina(180)]);
  corpus.normalYGirado = await pdfEscaneado([await pagina(), await pagina(180)]);
  corpus.ilegible = await pdfEscaneado([await imagenCertificado([]), imagenFotografia()]);
  corpus.corrupto = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >>\nbasura sin xref\n%%EOF\n');
  historico = new EvaluadorContenidoS3(new LectorDocumentoLocalAdapter(undefined, { ocrTrabajadores: 1, pdfTrabajadores: 1 }), OPCIONES);
  adaptativo = new EvaluadorContenidoS3(new LectorDocumentoLocalAdapter(undefined, { ocrTrabajadores: 1, pdfTrabajadores: 1, ocrAdaptativo: true }), OPCIONES);
});

afterAll(async () => {
  await historico.cerrar();
  await adaptativo.cerrar();
});

async function ambos(nombre: string) {
  const mh = medicionVacia();
  const ma = medicionVacia();
  const h = await historico.leer(Buffer.from(corpus[nombre]), 'pdf', mh);
  const a = await adaptativo.leer(Buffer.from(corpus[nombre]), 'pdf', ma);
  return { h, a, mh, ma };
}

describe('OCR adaptativo (P3) · mismo resultado que el histórico (P2), con menos lecturas', () => {
  it.each([
    ['1. PDF escaneado normal', 'normal', 'leido'],
    ['2. girado 90°', 'g90', 'leido'],
    ['3. girado 180°', 'g180', 'leido'],
    ['4. girado 270°', 'g270', 'leido'],
    ['5. página blanca', 'blanco', 'ilegible'],
    ['6. fotografía sin texto útil', 'foto', 'ilegible'],
    ['7. texto muy corto pero legítimo', 'corto', 'leido'],
    ['8. páginas 1 y 2 con la misma rotación (180°)', 'dosGirados', 'leido'],
    ['9. página 1 normal y página 2 girada', 'normalYGirado', 'leido'],
    ['10. documento ilegible (blanco + foto)', 'ilegible', 'ilegible'],
    ['10b. PDF corrupto', 'corrupto', 'ilegible'],
  ])('%s', async (_t, nombre, estado) => {
    const { h, a, mh, ma } = await ambos(nombre);
    expect(funcional(a)).toEqual(funcional(h));
    expect(a.estado).toBe(estado);
    expect(ma.ocrIntentos).toBeLessThanOrEqual(mh.ocrIntentos);
    expect(ma.ocrRotaciones).toBeLessThanOrEqual(mh.ocrRotaciones);
    expect(ma.paginasOcr).toBe(mh.paginasOcr);
  });

  it('los documentos girados 90°, 180° y 270° siguen extrayendo la cédula y el nombre', async () => {
    for (const nombre of ['g90', 'g180', 'g270']) {
      const r = await adaptativo.leer(Buffer.from(corpus[nombre]), 'pdf', medicionVacia());
      expect(r.estado).toBe('leido');
      expect(r.texto).toContain('1.032.456.786');
      expect(r.texto).toContain('LAURA SOFIA RAMIREZ ORTIZ');
    }
  });

  it('blanco y foto: hacen MENOS lecturas completas que el histórico y ningún giro completo', async () => {
    for (const nombre of ['blanco', 'foto']) {
      const { mh, ma } = await ambos(nombre);
      expect(mh).toMatchObject({ ocrIntentos: 5, ocrRotaciones: 3 });
      expect(ma).toMatchObject({ ocrIntentos: 2, ocrRotaciones: 0, ocrRotacionesEvitadas: 3, ocrPruebasOrientacionReducida: 3 });
    }
  });

  it('la página 2 con la misma rotación reutiliza la orientación de la página 1 (una sola lectura)', async () => {
    const { mh, ma } = await ambos('dosGirados');
    expect(ma.ocrOrientacionReutilizada).toBe(1);
    expect(ma.ocrIntentos).toBeLessThan(mh.ocrIntentos);
  });

  it('página 1 normal y página 2 girada: sin orientación que reutilizar, la 2 se resuelve por sondeo', async () => {
    const { ma } = await ambos('normalYGirado');
    expect(ma.ocrOrientacionReutilizada).toBe(0);
    expect(ma.ocrPruebasOrientacionReducida).toBeGreaterThan(0);
    expect(ma.ocrRotaciones).toBeGreaterThan(0);
  });

  it('la orientación NO contamina a otro documento: un 180° seguido de uno normal', async () => {
    await adaptativo.leer(Buffer.from(corpus.g180), 'pdf', medicionVacia());
    const m = medicionVacia();
    await adaptativo.leer(Buffer.from(corpus.normal), 'pdf', m);
    expect(m).toMatchObject({ ocrIntentos: 1, ocrRotaciones: 0, ocrOrientacionReutilizada: 0, ocrPruebasOrientacionReducida: 0 });
  });

  it('apagado (sin `ocrAdaptativo`) el lector no entrega contexto: el evaluador usa el modo histórico', () => {
    expect(new LectorDocumentoLocalAdapter(undefined, { ocrTrabajadores: 1, pdfTrabajadores: 1 }).nuevoContextoOcr()).toBeUndefined();
    expect(new LectorDocumentoLocalAdapter().nuevoContextoOcr()).toBeUndefined();
  });
});

describe('Motor OCR adaptativo · contexto por documento y constantes', () => {
  const motor = new OcrTesseractMotor(1);
  afterAll(() => motor.cerrar());
  const png = async (b: Buffer) => (await normalizarImagen(b, 'image/png', LIMITES)).png;

  it('aprende el giro solo de una lectura confiable y lo prueba primero en el MISMO contexto; otro contexto empieza vacío', async () => {
    const girada = await png(await imagenCertificado(LINEAS_EPS, { grados: 180 }));
    const doc: ContextoOcrDocumento = { giroPreferido: null };
    const m1: MedicionOcr = { intentos: 0, rotaciones: 0 };
    const r1 = await motor.reconocer(girada, 1, LIMITES, 'automatica', m1, doc);
    expect(r1.giro).not.toBe(0);
    expect(doc.giroPreferido).toBe(r1.giro);
    const m2: MedicionOcr = { intentos: 0, rotaciones: 0 };
    const r2 = await motor.reconocer(girada, 2, LIMITES, 'automatica', m2, doc);
    expect(r2).toEqual({ ...r1, pagina: 2 });
    expect(m2).toEqual({ intentos: 1, rotaciones: 1, orientacionReutilizada: 1 });
    const otro: ContextoOcrDocumento = { giroPreferido: null };
    const m3: MedicionOcr = { intentos: 0, rotaciones: 0 };
    await motor.reconocer(await png(await imagenCertificado()), 1, LIMITES, 'automatica', m3, otro);
    expect(m3).toEqual({ intentos: 1, rotaciones: 0 });
    expect(otro.giroPreferido).toBeNull();
  });

  it('si la orientación preferida falla, sigue la estrategia normal y una página derecha la borra', async () => {
    const doc: ContextoOcrDocumento = { giroPreferido: 180 };
    const m: MedicionOcr = { intentos: 0, rotaciones: 0 };
    const r = await motor.reconocer(await png(await imagenCertificado()), 1, LIMITES, 'automatica', m, doc);
    expect(r.giro).toBe(0);
    expect(m).toEqual({ intentos: 2, rotaciones: 1 }); // 180° (falla) + original (útil)
    expect(doc.giroPreferido).toBeNull();
  });

  it('una página sin texto útil no cambia la preferencia', async () => {
    const doc: ContextoOcrDocumento = { giroPreferido: 180 };
    await motor.reconocer(await png(await imagenCertificado([])), 1, LIMITES, 'automatica', { intentos: 0, rotaciones: 0 }, doc);
    expect(doc.giroPreferido).toBe(180);
  });

  it('una foto como PNG (no PDF) tampoco gasta giros completos', async () => {
    const m: MedicionOcr = { intentos: 0, rotaciones: 0 };
    const r = await motor.reconocer(await png(imagenFotografia()), null, LIMITES, 'automatica', m, { giroPreferido: null });
    expect(r.texto.trim()).toBe('');
    expect(m).toEqual({ intentos: 2, rotaciones: 0, pruebasReducidas: 3, rotacionesEvitadas: 3 });
  });

  it('constantes documentadas: sondeo a la mitad por dimensión; «sin evidencia» = ningún carácter', () => {
    expect(FACTOR_SONDEO_ORIENTACION).toBe(0.5);
    expect(CARACTERES_EVIDENCIA_MINIMA).toBe(1);
  });
});

describe('Métricas P3 · solo cantidades', () => {
  it('la línea por lote y la de detalle cuentan orientación reutilizada, sondeos y giros evitados', () => {
    const d = { ...metricasVacias('00000000-0000-4000-8000-000000000001'), ocrOrientacionReutilizada: 1, ocrPruebasOrientacionReducida: 3, ocrRotacionesEvitadas: 2 };
    const lote = lineaMetricasLote([d, d], { concurrencia: 2, loteMs: 1, persistenciaMs: 1, posteriorMs: 1, rssMb: 1, renovacionesArriendo: 0 });
    expect(lote).toContain('ocr_orientacion_reutilizada=2 ocr_pruebas_reducidas=6 ocr_rotaciones_evitadas=4');
    expect(lineaMetricasDocumento(d)).toContain('ocr_orientacion_reutilizada=1 ocr_pruebas_reducidas=3 ocr_rotaciones_evitadas=2');
    expect(lineaMetricasDocumento({ ...d, ocrRotacionesEvitadas: -3 })).toContain('ocr_rotaciones_evitadas=0');
  });
});
