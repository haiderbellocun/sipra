import { LimiteLecturaLocalError, LimitesLecturaLocal } from '../src/domain/ports/out/lector-documento-local.port';
import { PdfTrabajador } from '../src/infrastructure/adapters/lectura-local/pdfjs.lector';
import { PoolPdf, TrabajadorPdf } from '../src/infrastructure/adapters/lectura-local/pool-pdf';
import { imagenCertificado, pdfDigital, pdfEscaneado } from './soporte-lectura-local';

/**
 * Pool PDF del trabajador S3 (P2, §7.40): hilos pdf.js independientes con afinidad EXCLUSIVA por documento.
 * Falsos para el orden y la exclusividad; hilos REALES (worker_threads + pdf.js) para caída, tiempo agotado y reuso.
 */

const LIMITES: LimitesLecturaLocal = { maxPaginas: 10, maxPaginasDocumento: 5000, maxPixeles: 4_000_000, escalaRender: 2, timeoutMs: 30_000 };
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

class PdfFalso implements TrabajadorPdf {
  activos = 0;
  maxActivos = 0;
  documentos = new Set<Buffer>();
  operaciones: string[] = [];
  terminado = 0;
  constructor(readonly id: number) {}
  private async op<T>(nombre: string, c: Buffer, r: T): Promise<T> {
    this.activos += 1;
    this.maxActivos = Math.max(this.maxActivos, this.activos);
    this.documentos.add(c);
    this.operaciones.push(`${nombre}:${c.toString()}`);
    try { await espera(20); return r; } finally { this.activos -= 1; }
  }
  extraerTexto(c: Buffer) { return this.op('texto', c, { paginas: 2, porPagina: [] }); }
  cajas(c: Buffer) { return this.op('cajas', c, []); }
  renderizar(c: Buffer, p: number) { return this.op(`render${p}`, c, { pagina: p, ancho: 1, alto: 1, imagen: Buffer.alloc(1) }); }
  async terminar() { this.terminado += 1; }
}

const poolFalso = (n: number) => {
  const hilos: PdfFalso[] = [];
  const pool = new PoolPdf(n, () => { const h = new PdfFalso(hilos.length); hilos.push(h); return h; });
  return { pool, hilos };
};

/** Un documento completo como lo pide el evaluador: texto y dos renders con el hilo reservado. */
const procesar = (pool: PoolPdf, c: Buffer) => pool.conDocumento(c, async () => {
  const i = pool.trabajadorDe(c);
  await pool.extraerTexto(c, LIMITES);
  await pool.renderizar(c, 1, LIMITES);
  await pool.renderizar(c, 2, LIMITES);
  return i;
});

describe('Pool PDF (afinidad exclusiva por documento) · orden y exclusividad', () => {
  it('dos documentos distintos se procesan EN PARALELO en hilos distintos', async () => {
    const { pool, hilos } = poolFalso(2);
    const a = Buffer.from('A');
    const b = Buffer.from('B');
    const [ia, ib] = await Promise.all([procesar(pool, a), procesar(pool, b)]);
    expect(ia).not.toBe(ib);
    expect(hilos.every((h) => h.operaciones.length === 3)).toBe(true);
  });

  it('el mismo documento conserva su hilo: texto y render de las páginas 1 y 2 en el MISMO trabajador', async () => {
    const { pool, hilos } = poolFalso(3);
    const docs = ['A', 'B', 'C', 'D', 'E', 'F'].map((x) => Buffer.from(x));
    await Promise.all(docs.map((d) => procesar(pool, d)));
    for (const d of docs) {
      const donde = hilos.filter((h) => h.documentos.has(d));
      expect(donde).toHaveLength(1);
      const x = d.toString();
      expect(donde[0].operaciones.filter((o) => o.endsWith(`:${x}`))).toEqual([`texto:${x}`, `render1:${x}`, `render2:${x}`]);
    }
    expect(pool.trabajadorDe(docs[0])).toBeNull(); // terminado el documento, la reserva se libera
  });

  it('nunca dos documentos a la vez en el mismo trabajador: con 1 hilo, el segundo espera a que el primero termine', async () => {
    const { pool, hilos } = poolFalso(1);
    await Promise.all([procesar(pool, Buffer.from('A')), procesar(pool, Buffer.from('B'))]);
    expect(hilos[0].maxActivos).toBe(1);
    expect(hilos[0].operaciones).toEqual(['texto:A', 'render1:A', 'render2:A', 'texto:B', 'render1:B', 'render2:B']);
  });

  it('una operación suelta (sin reserva) reserva solo mientras dura', async () => {
    const { pool } = poolFalso(1);
    const c = Buffer.from('suelto');
    await pool.extraerTexto(c, LIMITES);
    expect(pool.trabajadorDe(c)).toBeNull();
    await expect(pool.renderizar(Buffer.from('otro'), 1, LIMITES)).resolves.toMatchObject({ pagina: 1 });
  });

  it('cerrar termina todos los trabajadores, es idempotente y luego rechaza documentos', async () => {
    const { pool, hilos } = poolFalso(3);
    hilos[1].terminar = async () => { throw new Error('fallo al cerrar'); };
    await expect(pool.terminar()).resolves.toBeUndefined();
    await expect(pool.terminar()).resolves.toBeUndefined();
    expect(hilos[0].terminado).toBe(2);
    expect(hilos[2].terminado).toBe(2);
    await expect(procesar(pool, Buffer.from('tarde'))).rejects.toThrow('pool_pdf_cerrado');
  });

  it('tamaño acotado: entre 1 y 4 trabajadores', () => {
    expect(() => new PoolPdf(0)).toThrow(RangeError);
    expect(() => new PoolPdf(5)).toThrow(RangeError);
  });
});

describe('Pool PDF · hilos pdf.js REALES', () => {
  jest.setTimeout(60_000);
  let escaneado: Buffer;
  let digital: Buffer;
  beforeAll(async () => {
    const pagina = await imagenCertificado();
    escaneado = await pdfEscaneado([pagina, pagina]);
    digital = await pdfDigital();
  });

  const reales = (n: number) => {
    const hilos: PdfTrabajador[] = [];
    const pool = new PoolPdf(n, () => { const h = new PdfTrabajador(); hilos.push(h); return h; });
    return { pool, hilos };
  };
  const enviados = (h: PdfTrabajador): number => (h as unknown as { documentos: number }).documentos;
  const hiloDe = (h: PdfTrabajador) => (h as unknown as { hilo: { terminate(): Promise<number> } | null }).hilo;

  it('texto + render de las dos páginas reutilizan el hilo: cada PDF se envía y se abre UNA vez aunque se intercalen', async () => {
    const { pool, hilos } = reales(2);
    const a = Buffer.from(escaneado);
    const b = Buffer.from(escaneado);
    const [ia, ib] = await Promise.all([procesar(pool, a), procesar(pool, b)]);
    expect(ia).not.toBe(ib);
    expect(hilos.map(enviados)).toEqual([1, 1]);
    await pool.terminar();
  });

  it('la caída de un hilo no afecta al otro; el caído se recupera con un hilo nuevo', async () => {
    const { pool, hilos } = reales(2);
    const a = Buffer.from(escaneado);
    const b = Buffer.from(digital);
    await Promise.all([pool.extraerTexto(a, LIMITES), pool.extraerTexto(b, LIMITES)]);
    await pool.conDocumento(a, async () => {
      const i = pool.trabajadorDe(a)!;
      await pool.extraerTexto(a, LIMITES);
      await hiloDe(hilos[i])!.terminate(); // el hilo de A muere
      await expect(pool.extraerTexto(b, LIMITES)).resolves.toMatchObject({ paginas: 1 }); // B, en el otro hilo, sigue
      await expect(pool.renderizar(a, 1, LIMITES)).resolves.toMatchObject({ pagina: 1 }); // A arranca un hilo limpio
    });
    await pool.terminar();
  });

  it('un tiempo agotado termina solo ese hilo y la siguiente operación funciona', async () => {
    const { pool, hilos } = reales(2);
    const a = Buffer.from(escaneado);
    await pool.conDocumento(a, async () => {
      await expect(pool.renderizar(a, 1, { ...LIMITES, timeoutMs: 1 })).rejects.toBeInstanceOf(LimiteLecturaLocalError);
      await expect(pool.renderizar(a, 2, LIMITES)).resolves.toMatchObject({ pagina: 2 });
    });
    expect(hilos).toHaveLength(2);
    await pool.terminar();
  });

  it('cerrar termina todos los hilos reales', async () => {
    const { pool, hilos } = reales(2);
    await Promise.all([pool.extraerTexto(Buffer.from(digital), LIMITES), pool.extraerTexto(Buffer.from(escaneado), LIMITES)]);
    expect(hilos.every((h) => hiloDe(h) !== null)).toBe(true);
    await pool.terminar();
    expect(hilos.every((h) => hiloDe(h) === null)).toBe(true);
  });
});
