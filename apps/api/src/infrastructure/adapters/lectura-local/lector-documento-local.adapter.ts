import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HallazgoQrCrudo, LectorDocumentoLocalPort, LimitesLecturaLocal, PaginaRenderizada,
  ResultadoOcrPagina, ResultadoTextoNativo, VarianteOcr,
} from '../../../domain/ports/out/lector-documento-local.port';
import { CajaTexto, GeometriaDocumentoPort, MedicionZona, RectRelativo } from '../../../domain/ports/out/geometria-documento.port';
import { dimensionesDeEncabezado, normalizarImagen } from './imagen-local';
import { medirZonaFirmaEnPng } from './medicion-firma';
import { ContextoOcrDocumento, MedicionOcr, OcrTesseractMotor } from './ocr-tesseract.motor';
import { PdfTrabajador } from './pdfjs.lector';
import { PoolOcrTesseract } from './pool-ocr-tesseract';
import { PoolPdf } from './pool-pdf';
import { Semaforo } from './semaforo';
import { cargarZxing } from './zxing.cargador';
import { INTERRUPTORES_EPS, interruptorActivo } from '../../../domain/services/interruptores-eps';

/** Token opcional (nadie lo provee en la API): solo el trabajador de la evaluación S3 construye el lector con pools. */
export const OPCIONES_LECTOR_LOCAL = 'OPCIONES_LECTOR_LOCAL';

/** Pools EXPLÍCITOS del trabajador de la evaluación S3 (§7.40): trabajadores Tesseract e hilos pdf.js independientes. */
export interface OpcionesLectorLocal {
  ocrTrabajadores: number;
  pdfTrabajadores: number;
  /** OCR adaptativo (P3, §7.40.2): orientación por documento, sondeo reducido y sin giros en blancos. Por defecto, no. */
  ocrAdaptativo?: boolean;
}

type MotorOcr = Pick<OcrTesseractMotor, 'reconocer' | 'reconocerCajas' | 'cerrar'>;
type LectorPdf = Pick<PdfTrabajador, 'extraerTexto' | 'cajas' | 'renderizar' | 'terminar'> & Partial<Pick<PoolPdf, 'conDocumento'>>;

/**
 * Lector documental local: pdf.js (texto y rasterización), ZXing-WASM (QR) y
 * Tesseract (OCR). Todo en el proceso, en memoria y sin red.
 *
 * Sin `opciones` (la API) se comporta como siempre: UN motor Tesseract y UN hilo pdf.js. Con `opciones` (trabajador S3)
 * usa un pool de motores Tesseract independientes y un pool de hilos pdf.js con afinidad por documento.
 */
@Injectable()
export class LectorDocumentoLocalAdapter implements LectorDocumentoLocalPort, GeometriaDocumentoPort, OnModuleDestroy {
  private readonly log = new Logger(LectorDocumentoLocalAdapter.name);
  private readonly ocr: MotorOcr;
  private readonly render: Semaforo;
  private readonly pdf: LectorPdf;
  private readonly ocrAdaptativo: boolean;

  constructor(
    @Optional() private readonly config?: ConfigService,
    @Optional() @Inject(OPCIONES_LECTOR_LOCAL) opciones?: OpcionesLectorLocal,
  ) {
    this.ocr = opciones ? new PoolOcrTesseract(opciones.ocrTrabajadores) : new OcrTesseractMotor(Number(config?.get('LECTURA_LOCAL_OCR_CONCURRENTES') ?? 1));
    this.render = new Semaforo(Number(config?.get('LECTURA_LOCAL_RENDER_CONCURRENTES') ?? 2));
    this.pdf = opciones ? new PoolPdf(opciones.pdfTrabajadores) : new PdfTrabajador();
    this.ocrAdaptativo = opciones?.ocrAdaptativo === true;
  }

  /**
   * Contexto de orientación NUEVO para UN documento (OCR adaptativo, §7.40.2), o `undefined` si el modo está apagado
   * (la API y el trabajador por defecto). Quien lee crea uno por documento: nunca se comparte entre documentos.
   */
  nuevoContextoOcr(): ContextoOcrDocumento | undefined {
    return this.ocrAdaptativo ? { giroPreferido: null } : undefined;
  }

  /**
   * Ejecuta `tarea` con un hilo pdf.js RESERVADO para ese documento (texto y renders van al mismo hilo, que lo conserva
   * abierto). Sin pool (API) solo ejecuta la tarea.
   */
  conDocumentoPdf<T>(contenido: Buffer, tarea: () => Promise<T>): Promise<T> {
    return this.pdf.conDocumento ? this.pdf.conDocumento(contenido, tarea) : tarea();
  }

  async onModuleDestroy(): Promise<void> {
    await this.ocr.cerrar();
    await this.pdf.terminar();
  }

  extraerTextoNativo(contenido: Buffer, limites: LimitesLecturaLocal): Promise<ResultadoTextoNativo> {
    return this.pdf.extraerTexto(contenido, limites);
  }

  renderizarPagina(contenido: Buffer, pagina: number, limites: LimitesLecturaLocal): Promise<PaginaRenderizada> {
    return this.pdf.renderizar(contenido, pagina, limites);
  }

  async prepararImagen(contenido: Buffer, mime: string, limites: LimitesLecturaLocal): Promise<PaginaRenderizada> {
    const { ancho, alto, png } = await this.render.ejecutar(() => normalizarImagen(contenido, mime, limites));
    return { pagina: 1, ancho, alto, imagen: png };
  }

  async detectarQr(imagen: Buffer, pagina: number | null): Promise<HallazgoQrCrudo[]> {
    try {
      const { readBarcodes } = await cargarZxing();
      const leidos = await readBarcodes(new Blob([new Uint8Array(imagen)], { type: 'image/png' }), {
        formats: ['QRCode'],
        tryHarder: true,
        tryRotate: true,
        tryInvert: true,
        maxNumberOfSymbols: 8,
      });
      return leidos
        .filter((r) => r.isValid)
        .map((r) => {
          const p = r.position;
          const xs = p ? [p.topLeft.x, p.topRight.x, p.bottomRight.x, p.bottomLeft.x] : [];
          const ys = p ? [p.topLeft.y, p.topRight.y, p.bottomRight.y, p.bottomLeft.y] : [];
          return {
            formato: r.format,
            contenido: r.text,
            pagina,
            posicion: p
              ? { x: Math.min(...xs), y: Math.min(...ys), ancho: Math.max(...xs) - Math.min(...xs), alto: Math.max(...ys) - Math.min(...ys) }
              : null,
          };
        });
    } catch (error) {
      // Un QR ilegible no es un error del sistema: simplemente no hay hallazgo.
      this.log.debug(`No se pudo leer ningún QR (${(error as Error).name})`);
      return [];
    }
  }

  ejecutarOcr(imagen: Buffer, pagina: number | null, limites: LimitesLecturaLocal, variante: VarianteOcr = 'automatica'): Promise<ResultadoOcrPagina> {
    return this.ejecutarOcrMedido(imagen, pagina, limites, undefined, variante);
  }

  /** Igual que `ejecutarOcr`, contando intentos y giros en `medicion` (instrumentación: solo cantidades). */
  ejecutarOcrMedido(
    imagen: Buffer, pagina: number | null, limites: LimitesLecturaLocal, medicion?: MedicionOcr, variante: VarianteOcr = 'automatica',
    contexto?: ContextoOcrDocumento,
  ): Promise<ResultadoOcrPagina> {
    // Interruptor de incidente: sin OCR la lectura sigue con texto nativo y QR; lo ilegible pasa a revisión humana.
    if (!interruptorActivo(this.config?.get(INTERRUPTORES_EPS.ocr), INTERRUPTORES_EPS.ocr)) return Promise.resolve({ pagina, texto: '', confianza: 0, giro: 0 });
    return this.ocr.reconocer(imagen, pagina, limites, variante, medicion, this.ocrAdaptativo ? contexto : undefined);
  }

  // ── Geometría (acta de iniciación): ubicar texto y medir zonas. EPS no la usa. ──────────────────────────────

  cajasTextoNativo(contenido: Buffer, pagina: number, limites: LimitesLecturaLocal): Promise<CajaTexto[]> {
    return this.pdf.cajas(contenido, pagina, limites);
  }

  async cajasOcr(imagen: Buffer, limites: LimitesLecturaLocal): Promise<CajaTexto[]> {
    // Mismo interruptor de incidente que el OCR: apagado, no hay cajas y las firmas quedan sin determinar.
    if (!interruptorActivo(this.config?.get(INTERRUPTORES_EPS.ocr), INTERRUPTORES_EPS.ocr)) return [];
    const dims = dimensionesDeEncabezado(imagen, 'image/png');
    if (!dims) return [];
    return this.ocr.reconocerCajas(imagen, dims.ancho, dims.alto, limites);
  }

  medirZonaFirma(
    imagen: Buffer, zona: RectRelativo, exclusiones: readonly RectRelativo[], limites: LimitesLecturaLocal,
  ): Promise<MedicionZona> {
    return this.render.ejecutar(() => medirZonaFirmaEnPng(imagen, zona, exclusiones, limites));
  }
}
