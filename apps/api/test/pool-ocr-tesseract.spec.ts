import { LimiteLecturaLocalError, LimitesLecturaLocal } from '../src/domain/ports/out/lector-documento-local.port';
import { MedicionOcr, OcrTesseractMotor, TrabajadorOcr } from '../src/infrastructure/adapters/lectura-local/ocr-tesseract.motor';
import { PoolOcrTesseract } from '../src/infrastructure/adapters/lectura-local/pool-ocr-tesseract';

/**
 * Pool OCR del trabajador S3 (P2, §7.40): motores Tesseract INDEPENDIENTES. Trabajadores FALSOS (sin WASM): cada uno
 * guarda su `psm` vigente, cuenta las lecturas simultáneas y responde con el `psm` que vio al empezar a leer.
 */

const LIMITES: LimitesLecturaLocal = { maxPaginas: 10, maxPaginasDocumento: 5000, maxPixeles: 4_000_000, escalaRender: 2, timeoutMs: 2_000 };
const TEXTO_UTIL = 'CERTIFICADO DE AFILIACION ENTIDAD PROMOTORA DE SALUD REGIMEN CONTRIBUTIVO ESTADO ACTIVO';
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

class FabricaFalsa {
  creados: TrabajadorFalso[] = [];
  activosGlobal = 0;
  maxGlobal = 0;
  crear = async (): Promise<TrabajadorOcr> => {
    const t = new TrabajadorFalso(this.creados.length + 1, this);
    this.creados.push(t);
    return t;
  };
}

class TrabajadorFalso implements TrabajadorOcr {
  psm = '3';
  activos = 0;
  maxActivos = 0;
  lecturas = 0;
  terminado = false;
  constructor(readonly id: number, private readonly f: FabricaFalsa, public demoraMs = 30) {}
  async setParameters(p: Record<string, string>): Promise<unknown> {
    await Promise.resolve();
    this.psm = p.tessedit_pageseg_mode;
    return undefined;
  }
  async recognize(imagen: Buffer): Promise<{ data: { text: string; confidence: number } }> {
    const psmAlEmpezar = this.psm;
    this.activos += 1;
    this.f.activosGlobal += 1;
    this.maxActivos = Math.max(this.maxActivos, this.activos);
    this.f.maxGlobal = Math.max(this.f.maxGlobal, this.f.activosGlobal);
    try {
      if (imagen.toString() === 'colgar') await new Promise(() => undefined); // nunca responde
      await espera(this.demoraMs);
      // Lo que ve el motor al terminar debe ser el psm con el que empezó: nadie lo cambió entre medio.
      const pisado = this.psm !== psmAlEmpezar;
      this.lecturas += 1;
      return { data: { text: `${TEXTO_UTIL} psm=${psmAlEmpezar}${pisado ? ' PISADO' : ''} trabajador=${this.id}`, confidence: 90 } };
    } finally {
      this.activos -= 1;
      this.f.activosGlobal -= 1;
    }
  }
  async terminate(): Promise<unknown> {
    this.terminado = true;
    return undefined;
  }
}

const poolFalso = (n: number, f = new FabricaFalsa()) => ({ f, pool: new PoolOcrTesseract(n, () => new OcrTesseractMotor(1, f.crear)) });

describe('Pool OCR (motores Tesseract independientes)', () => {
  it('dos tareas corren en paralelo en motores DIFERENTES', async () => {
    const { f, pool } = poolFalso(2);
    const [a, b] = await Promise.all([pool.reconocer(Buffer.from('a'), 1, LIMITES), pool.reconocer(Buffer.from('b'), 1, LIMITES)]);
    expect(f.maxGlobal).toBe(2);
    expect(f.creados).toHaveLength(2);
    expect(new Set([a.texto.match(/trabajador=(\d)/)![1], b.texto.match(/trabajador=(\d)/)![1]]).size).toBe(2);
    await pool.cerrar();
  });

  it('nunca hay dos tareas simultáneas en el MISMO motor (ni con más tareas que motores)', async () => {
    const { f, pool } = poolFalso(3);
    await Promise.all(Array.from({ length: 12 }, (_, i) => pool.reconocer(Buffer.from(`d${i}`), 1, LIMITES)));
    expect(f.creados).toHaveLength(3);
    for (const t of f.creados) expect(t.maxActivos).toBe(1);
    expect(f.maxGlobal).toBe(3);
    expect(f.creados.reduce((a, t) => a + t.lecturas, 0)).toBe(12);
    await pool.cerrar();
  });

  it('el setParameters (psm) de una tarea no afecta a otra', async () => {
    const { pool } = poolFalso(2);
    const [bloque, auto] = await Promise.all([
      pool.reconocer(Buffer.from('x'), 1, LIMITES, 'bloque'),
      pool.reconocer(Buffer.from('y'), 1, LIMITES, 'automatica'),
    ]);
    expect(bloque.texto).toContain('psm=6');
    expect(auto.texto).toContain('psm=3');
    expect(`${bloque.texto} ${auto.texto}`).not.toContain('PISADO');
    await pool.cerrar();
  });

  it('control: UN motor compartido con concurrencia 2 SÍ deja que una tarea pise el psm de otra (por eso existe el pool)', async () => {
    const f = new FabricaFalsa();
    const compartido = new OcrTesseractMotor(2, f.crear);
    await compartido.reconocer(Buffer.from('calentar'), 1, LIMITES); // un solo trabajador ya creado y compartido
    const [bloque, auto] = await Promise.all([
      compartido.reconocer(Buffer.from('x'), 1, LIMITES, 'bloque'),
      compartido.reconocer(Buffer.from('y'), 1, LIMITES, 'automatica'),
    ]);
    expect(`${bloque.texto} ${auto.texto}`).toMatch(/PISADO|psm=3[^]*psm=3|psm=6[^]*psm=6/);
    await compartido.cerrar();
  });

  it('un tiempo agotado destruye SOLO el trabajador afectado; el pool sigue y lo recrea', async () => {
    const { f, pool } = poolFalso(2);
    const limites = { ...LIMITES, timeoutMs: 80 };
    const [colgado, sano] = await Promise.allSettled([
      pool.reconocer(Buffer.from('colgar'), 1, limites),
      pool.reconocer(Buffer.from('ok'), 1, limites),
    ]);
    expect(colgado.status).toBe('rejected');
    expect((colgado as PromiseRejectedResult).reason).toBeInstanceOf(LimiteLecturaLocalError);
    expect(sano.status).toBe('fulfilled');
    const [primero, segundo] = f.creados;
    const afectado = primero.lecturas === 0 ? primero : segundo;
    const otro = afectado === primero ? segundo : primero;
    expect(afectado.terminado).toBe(true);
    expect(otro.terminado).toBe(false);
    // Siguen respondiendo dos lecturas a la vez: el motor afectado arranca un trabajador NUEVO.
    await Promise.all([pool.reconocer(Buffer.from('p'), 1, limites), pool.reconocer(Buffer.from('q'), 1, limites)]);
    expect(f.creados).toHaveLength(3);
    expect(f.creados[2].terminado).toBe(false);
    await pool.cerrar();
  });

  it('cuenta intentos y giros sin texto: una lectura útil es 1 intento y 0 giros', async () => {
    const { pool } = poolFalso(1);
    const m: MedicionOcr = { intentos: 0, rotaciones: 0 };
    await pool.reconocer(Buffer.from('a'), 1, LIMITES, 'automatica', m);
    expect(m).toEqual({ intentos: 1, rotaciones: 0 });
    await pool.cerrar();
  });

  it('cerrar termina TODOS los trabajadores, tolera el error de uno, es idempotente y luego rechaza tareas', async () => {
    const { f, pool } = poolFalso(3);
    await Promise.all([0, 1, 2].map((i) => pool.reconocer(Buffer.from(`c${i}`), 1, LIMITES)));
    f.creados[1].terminate = async () => { throw new Error('fallo al cerrar'); };
    await expect(pool.cerrar()).resolves.toBeUndefined();
    expect(f.creados[0].terminado).toBe(true);
    expect(f.creados[2].terminado).toBe(true);
    await expect(pool.cerrar()).resolves.toBeUndefined();
    await expect(pool.reconocer(Buffer.from('tarde'), 1, LIMITES)).rejects.toThrow('pool_ocr_cerrado');
  });

  it('tamaño acotado: entre 1 y 4 trabajadores', () => {
    expect(() => new PoolOcrTesseract(0)).toThrow(RangeError);
    expect(() => new PoolOcrTesseract(5)).toThrow(RangeError);
    expect(new PoolOcrTesseract(4, () => new OcrTesseractMotor(1, new FabricaFalsa().crear)).tamano).toBe(4);
  });
});
