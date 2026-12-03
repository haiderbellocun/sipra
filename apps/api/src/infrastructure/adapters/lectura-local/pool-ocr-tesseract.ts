import { LimitesLecturaLocal, ResultadoOcrPagina, VarianteOcr } from '../../../domain/ports/out/lector-documento-local.port';
import { CajaTexto } from '../../../domain/ports/out/geometria-documento.port';
import { ContextoOcrDocumento, MedicionOcr, OcrTesseractMotor } from './ocr-tesseract.motor';

/** Máximo de trabajadores Tesseract de un pool: cada uno ocupa ~1 núcleo y ~100–200 MB con páginas de 2–4 Mpx. */
export const MAX_TRABAJADORES_OCR = 4;

/**
 * Pool de motores Tesseract INDEPENDIENTES (trabajador evaluación S3, §7.40). Cada entrada es un `OcrTesseractMotor`
 * propio, con SU trabajador de tesseract.js, su modelo cargado, concurrencia interna 1, su tiempo límite y su
 * recuperación: un tiempo agotado descarta (y luego recrea) solo ese trabajador.
 *
 * Una lectura toma un motor LIBRE, corre completa en él (todas sus variantes y giros, con su `psm`) y lo devuelve.
 * Nunca hay dos lecturas a la vez sobre el mismo motor, así que el `setParameters` de una tarea no puede pisar a otra
 * (lo que sí pasaría subiendo el semáforo de UN motor compartido). Espera en orden de llegada.
 */
export class PoolOcrTesseract {
  private readonly motores: OcrTesseractMotor[];
  private readonly libres: number[];
  private readonly espera: Array<(indice: number) => void> = [];
  private cerrado = false;

  constructor(tamano: number, fabrica: () => OcrTesseractMotor = () => new OcrTesseractMotor(1)) {
    if (!Number.isInteger(tamano) || tamano < 1 || tamano > MAX_TRABAJADORES_OCR) {
      throw new RangeError(`El pool OCR admite entre 1 y ${MAX_TRABAJADORES_OCR} trabajadores`);
    }
    this.motores = Array.from({ length: tamano }, () => fabrica());
    this.libres = this.motores.map((_, i) => i);
  }

  get tamano(): number {
    return this.motores.length;
  }

  private async tomar(): Promise<number> {
    if (this.cerrado) throw new Error('pool_ocr_cerrado');
    const libre = this.libres.shift();
    const indice = libre !== undefined ? libre : await new Promise<number>((ok) => this.espera.push(ok));
    if (this.cerrado) {
      this.devolver(indice);
      throw new Error('pool_ocr_cerrado');
    }
    return indice;
  }

  private devolver(indice: number): void {
    const siguiente = this.espera.shift();
    if (siguiente) siguiente(indice);
    else this.libres.push(indice);
  }

  private async con<T>(tarea: (motor: OcrTesseractMotor) => Promise<T>): Promise<T> {
    const indice = await this.tomar();
    try {
      return await tarea(this.motores[indice]);
    } finally {
      this.devolver(indice);
    }
  }

  reconocer(
    png: Buffer, pagina: number | null, limites: LimitesLecturaLocal, variante: VarianteOcr = 'automatica', medicion?: MedicionOcr,
    contexto?: ContextoOcrDocumento,
  ): Promise<ResultadoOcrPagina> {
    return this.con((m) => m.reconocer(png, pagina, limites, variante, medicion, contexto));
  }

  reconocerCajas(png: Buffer, ancho: number, alto: number, limites: LimitesLecturaLocal): Promise<CajaTexto[]> {
    return this.con((m) => m.reconocerCajas(png, ancho, alto, limites));
  }

  /** Termina TODOS los trabajadores; el error de uno no impide cerrar los demás. Idempotente. */
  async cerrar(): Promise<void> {
    this.cerrado = true;
    await Promise.allSettled(this.motores.map((m) => m.cerrar()));
  }
}
