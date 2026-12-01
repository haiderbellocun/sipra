import { LimitesLecturaLocal, PaginaRenderizada, ResultadoTextoNativo } from '../../../domain/ports/out/lector-documento-local.port';
import { CajaTexto } from '../../../domain/ports/out/geometria-documento.port';
import { PdfTrabajador } from './pdfjs.lector';

/** Máximo de hilos pdf.js de un pool: cada uno tiene su tope de V8 (768 MB) además de la memoria nativa de sus lienzos. */
export const MAX_TRABAJADORES_PDF = 4;

export type TrabajadorPdf = Pick<PdfTrabajador, 'extraerTexto' | 'cajas' | 'renderizar' | 'terminar'>;

/**
 * Pool de `PdfTrabajador` (trabajador evaluación S3, §7.40). Cada entrada conserva SU hilo, su fila de 1, su tiempo
 * límite (que termina solo ese hilo) y su cierre.
 *
 * AFINIDAD con reserva exclusiva: `conDocumento(contenido, f)` reserva un trabajador libre para ese `Buffer` mientras
 * dura `f`; todas sus operaciones (texto, render de cada página, cajas) van a ESE trabajador, que conserva el PDF abierto
 * y no vuelve a recibir ni a abrir los bytes. Mientras está reservado ningún otro documento lo usa. Una operación suelta
 * (sin reserva previa) reserva solo por lo que dura. Las reservas se piden en orden de llegada.
 */
export class PoolPdf {
  private readonly hilos: TrabajadorPdf[];
  private readonly libres: number[];
  private readonly espera: Array<(indice: number) => void> = [];
  private readonly reservas = new Map<Buffer, { indice: number; usos: number }>();
  private cerrado = false;

  constructor(tamano: number, fabrica: () => TrabajadorPdf = () => new PdfTrabajador()) {
    if (!Number.isInteger(tamano) || tamano < 1 || tamano > MAX_TRABAJADORES_PDF) {
      throw new RangeError(`El pool PDF admite entre 1 y ${MAX_TRABAJADORES_PDF} trabajadores`);
    }
    this.hilos = Array.from({ length: tamano }, () => fabrica());
    this.libres = this.hilos.map((_, i) => i);
  }

  get tamano(): number {
    return this.hilos.length;
  }

  /** Índice del trabajador reservado para ese contenido (diagnóstico y pruebas), o null. */
  trabajadorDe(contenido: Buffer): number | null {
    return this.reservas.get(contenido)?.indice ?? null;
  }

  private async tomar(): Promise<number> {
    if (this.cerrado) throw new Error('pool_pdf_cerrado');
    const libre = this.libres.shift();
    const indice = libre !== undefined ? libre : await new Promise<number>((ok) => this.espera.push(ok));
    if (this.cerrado) {
      this.devolver(indice);
      throw new Error('pool_pdf_cerrado');
    }
    return indice;
  }

  private devolver(indice: number): void {
    const siguiente = this.espera.shift();
    if (siguiente) siguiente(indice);
    else this.libres.push(indice);
  }

  async conDocumento<T>(contenido: Buffer, tarea: () => Promise<T>): Promise<T> {
    let reserva = this.reservas.get(contenido);
    if (!reserva) {
      const indice = await this.tomar();
      reserva = this.reservas.get(contenido); // otra llamada del MISMO contenido pudo reservar mientras se esperaba
      if (reserva) this.devolver(indice);
      else {
        reserva = { indice, usos: 0 };
        this.reservas.set(contenido, reserva);
      }
    }
    const r = reserva;
    r.usos += 1;
    try {
      return await tarea();
    } finally {
      r.usos -= 1;
      if (r.usos === 0) {
        this.reservas.delete(contenido);
        this.devolver(r.indice);
      }
    }
  }

  private en<T>(contenido: Buffer, op: (hilo: TrabajadorPdf) => Promise<T>): Promise<T> {
    return this.conDocumento(contenido, () => op(this.hilos[this.reservas.get(contenido)!.indice]));
  }

  extraerTexto(contenido: Buffer, limites: LimitesLecturaLocal): Promise<ResultadoTextoNativo> {
    return this.en(contenido, (h) => h.extraerTexto(contenido, limites));
  }

  cajas(contenido: Buffer, pagina: number, limites: LimitesLecturaLocal): Promise<CajaTexto[]> {
    return this.en(contenido, (h) => h.cajas(contenido, pagina, limites));
  }

  renderizar(contenido: Buffer, pagina: number, limites: LimitesLecturaLocal): Promise<PaginaRenderizada> {
    return this.en(contenido, (h) => h.renderizar(contenido, pagina, limites));
  }

  /** Termina TODOS los hilos; el error de uno no impide cerrar los demás. Idempotente. */
  async terminar(): Promise<void> {
    this.cerrado = true;
    await Promise.allSettled(this.hilos.map((h) => h.terminar()));
  }
}
