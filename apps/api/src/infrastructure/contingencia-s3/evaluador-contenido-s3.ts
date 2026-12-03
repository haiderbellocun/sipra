import JSZip from 'jszip';
import { MIME_DE_FORMATO, formatoPorFirma } from '../../domain/contingencia-s3/evaluacion-s3';
import type { EvaluadorContenidoPort, LecturaContenido, MedicionLectura } from '../../domain/ports/out/evaluacion-s3.port';
import type { LimitesLecturaLocal, LectorDocumentoLocalPort, PaginaRenderizada, ResultadoOcrPagina } from '../../domain/ports/out/lector-documento-local.port';
import type { ContextoOcrDocumento, MedicionOcr } from '../adapters/lectura-local/ocr-tesseract.motor';
import { Semaforo } from '../adapters/lectura-local/semaforo';

/**
 * Lectura LOCAL del contenido de un documento de la contingencia S3 (§7.38). Nada sale del proceso: pdf.js para el texto
 * nativo, Tesseract (empaquetado) para OCR, ZIP/XML para DOCX/XLSX/PPTX. El formato se decide por FIRMA de bytes, no por
 * la extensión. El texto vive solo en memoria y se devuelve al llamador, que extrae datos estructurados y lo descarta.
 *
 *  - PDF: texto nativo (hasta `maxPaginasTexto`); si no hay texto útil → OCR de las primeras `maxPaginasOcr` páginas.
 *  - PNG/JPEG: OCR. GIF/TIFF/WEBP/BMP: no soportados por el lector local de SIPRA.
 *  - DOCX/XLSX/PPTX: XML del paquete. DOC/XLS/PPT (OLE binario): no hay parser local seguro → no_soportado.
 *  - OCR limitado por un semáforo propio (`ocrConcurrentes`).
 *  - Con un lector con pools (trabajador S3, §7.40): el texto y los renders de un PDF corren en UN hilo pdf.js reservado
 *    para ese documento (`conDocumentoPdf`); el OCR va después, fuera de esa reserva, en el pool de Tesseract. El
 *    resultado es el mismo que leyendo página a página (mismas páginas, mismo corte ante un fallo).
 *  - OCR adaptativo (§7.40.2, si el lector lo tiene encendido): un contexto de orientación NUEVO por documento, compartido
 *    solo entre SUS páginas (que se leen en orden).
 *  - `medicion` (opcional): tiempos y cantidades, nunca texto.
 */
export interface OpcionesEvaluador {
  maxPaginasTexto: number;
  maxPaginasOcr: number;
  ocrConcurrentes: number;
}

type FasePdf =
  | { tipo: 'no_abre' }
  | { tipo: 'texto'; paginas: number; texto: string }
  | { tipo: 'ocr'; paginas: number; n: number; imagenes: PaginaRenderizada[] };

const LETRAS_MINIMAS_TEXTO = 40;
const LETRAS_MINIMAS_OCR = 20;
const letras = (t: string): number => (t.match(/\p{L}/gu) ?? []).length;
const xmlATexto = (xml: string): string => xml
  .replace(/<\/(w:p|a:p|row|si)>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/[ \t]+/g, ' ');

/**
 * Texto de un archivo Office binario (OLE/CFB): secuencias legibles en UTF-16LE (Word/Excel/PowerPoint 97+) y en 8 bits
 * (cp1252). Solo lee bytes: no interpreta estructuras, no ejecuta nada. Calidad baja (puede traer restos de formato).
 */
export function textoDeOle(b: Buffer, maxCaracteres = 400_000): string {
  const partes: string[] = [];
  let total = 0;
  const legible = (c: number): boolean => c === 9 || c === 10 || c === 13 || (c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c <= 0x17f);
  for (const desfase of [0, 1]) {
    let run = '';
    for (let i = desfase; i + 1 < b.length && total < maxCaracteres; i += 2) {
      const c = b[i] | (b[i + 1] << 8);
      if (legible(c)) { run += String.fromCharCode(c); continue; }
      if (run.trim().length >= 8) { partes.push(run); total += run.length; }
      run = '';
    }
    if (run.trim().length >= 8) partes.push(run);
  }
  let run = '';
  for (let i = 0; i < b.length && total < maxCaracteres; i++) {
    const c = b[i];
    if (c === 9 || c === 10 || c === 13 || (c >= 0x20 && c < 0x7f) || (c >= 0xc0 && c <= 0xff)) { run += String.fromCharCode(c); continue; }
    if (run.trim().length >= 8 && /[A-Za-z]{3}/.test(run)) { partes.push(run); total += run.length; }
    run = '';
  }
  if (run.trim().length >= 8 && /[A-Za-z]{3}/.test(run)) partes.push(run);
  return partes.join(String.fromCharCode(10));
}

/** Capacidades OPCIONALES del lector local con pools (`LectorDocumentoLocalAdapter`); un lector sin ellas funciona igual. */
type LectorEvaluador = LectorDocumentoLocalPort & {
  onModuleDestroy?: () => unknown;
  conDocumentoPdf?: <T>(contenido: Buffer, tarea: () => Promise<T>) => Promise<T>;
  ejecutarOcrMedido?: (
    imagen: Buffer, pagina: number | null, limites: LimitesLecturaLocal, medicion?: MedicionOcr, variante?: 'automatica', contexto?: ContextoOcrDocumento,
  ) => Promise<ResultadoOcrPagina>;
  nuevoContextoOcr?: () => ContextoOcrDocumento | undefined;
};

const ahora = (): number => performance.now();

export class EvaluadorContenidoS3 implements EvaluadorContenidoPort {
  private readonly ocr: Semaforo;
  private readonly limites: LimitesLecturaLocal;

  constructor(private readonly lector: LectorEvaluador, private readonly opciones: OpcionesEvaluador) {
    this.ocr = new Semaforo(Math.max(1, opciones.ocrConcurrentes));
    this.limites = { maxPaginas: opciones.maxPaginasTexto, maxPaginasDocumento: 5000, maxPixeles: 4_000_000, escalaRender: 2, timeoutMs: 60_000 };
  }

  async cerrar(): Promise<void> {
    await this.lector.onModuleDestroy?.();
  }

  /** OCR de una imagen ya preparada, midiendo tiempo, intentos y giros si hay `medicion`. */
  private async ocrMedido(
    imagen: Buffer, pagina: number | null, medicion: MedicionLectura | undefined, contexto?: ContextoOcrDocumento,
  ): Promise<ResultadoOcrPagina> {
    const t0 = ahora();
    const cuenta: MedicionOcr = { intentos: 0, rotaciones: 0 };
    try {
      return this.lector.ejecutarOcrMedido
        ? await this.lector.ejecutarOcrMedido(imagen, pagina, this.limites, cuenta, 'automatica', contexto)
        : await this.lector.ejecutarOcr(imagen, pagina, this.limites);
    } finally {
      if (medicion) {
        medicion.ocrMs += ahora() - t0;
        medicion.paginasOcr += 1;
        medicion.ocrIntentos += cuenta.intentos;
        medicion.ocrRotaciones += cuenta.rotaciones;
        medicion.ocrOrientacionReutilizada += cuenta.orientacionReutilizada ?? 0;
        medicion.ocrPruebasOrientacionReducida += cuenta.pruebasReducidas ?? 0;
        medicion.ocrRotacionesEvitadas += cuenta.rotacionesEvitadas ?? 0;
      }
    }
  }

  async leer(contenido: Buffer, extension: string | null, medicion?: MedicionLectura): Promise<LecturaContenido> {
    const formato = formatoPorFirma(contenido.subarray(0, 512));
    const base = { formatoReal: formato as string, mime: MIME_DE_FORMATO[formato], paginas: null, paginasLeidas: null, confianzaOcr: null, texto: '', motivo: null };
    const noSoportado = (motivo: string): LecturaContenido => ({ ...base, estado: 'no_soportado', metodo: null, calidad: null, motivo });
    if (contenido.length === 0) return { ...base, estado: 'ilegible', metodo: null, calidad: null, motivo: 'VACIO' };
    switch (formato) {
      case 'pdf': return this.pdf(contenido, base, medicion);
      case 'png': case 'jpeg': return this.imagen(contenido, formato === 'png' ? 'image/png' : 'image/jpeg', base, medicion);
      case 'zip': return this.office(contenido, extension, base);
      case 'texto': {
        if (extension && !['txt', 'csv'].includes(extension)) return noSoportado(`TEXTO_EXTENSION_${extension.toUpperCase()}`.slice(0, 60));
        const texto = contenido.toString('utf8');
        return letras(texto) >= LETRAS_MINIMAS_OCR
          ? { ...base, estado: 'leido', metodo: 'texto_plano', calidad: 'alta', texto }
          : { ...base, estado: 'ilegible', metodo: 'texto_plano', calidad: null, motivo: 'SIN_TEXTO' };
      }
      case 'ole': {
        // DOC/XLS/PPT binarios: extracción SEGURA por bytes (sin interpretar el formato ni macros).
        const texto = textoDeOle(contenido);
        return letras(texto) >= LETRAS_MINIMAS_TEXTO
          ? { ...base, mime: 'application/x-ole-storage', estado: 'leido', metodo: 'ole_texto', calidad: 'baja', texto }
          : { ...base, estado: 'ilegible', metodo: 'ole_texto', calidad: null, motivo: 'OLE_SIN_TEXTO' };
      }
      case 'gif': case 'tiff': case 'webp': case 'bmp': return noSoportado(`IMAGEN_${formato.toUpperCase()}`);
      default: return noSoportado('FORMATO_DESCONOCIDO');
    }
  }

  private async pdf(contenido: Buffer, base: Omit<LecturaContenido, 'estado' | 'metodo' | 'calidad'>, medicion?: MedicionLectura): Promise<LecturaContenido> {
    const enPdf = <T>(tarea: () => Promise<T>): Promise<T> => (this.lector.conDocumentoPdf ? this.lector.conDocumentoPdf(contenido, tarea) : tarea());
    // Todo lo de pdf.js (texto y renders de las páginas a leer por OCR) en UN hilo reservado para este documento.
    const fase = await enPdf(async (): Promise<FasePdf> => {
      let paginas = 0;
      let texto = '';
      const t0 = ahora();
      try {
        const r = await this.lector.extraerTextoNativo(contenido, this.limites);
        paginas = r.paginas;
        texto = r.porPagina.map((p) => p.texto).join('\n');
        if (medicion) medicion.paginasTexto += r.porPagina.length;
      } catch {
        return { tipo: 'no_abre' };
      } finally {
        if (medicion) medicion.pdfTextoMs += ahora() - t0;
      }
      if (letras(texto) >= LETRAS_MINIMAS_TEXTO) return { tipo: 'texto', paginas, texto };
      // Escaneado: se rasterizan las primeras páginas; un render fallido corta ahí (igual que antes: no se leen las siguientes).
      const n = Math.min(Math.max(paginas, 1), this.opciones.maxPaginasOcr);
      const imagenes: PaginaRenderizada[] = [];
      for (let p = 1; p <= n; p++) {
        const t1 = ahora();
        try {
          imagenes.push(await this.lector.renderizarPagina(contenido, p, this.limites));
        } catch {
          break;
        } finally {
          if (medicion) medicion.renderMs += ahora() - t1;
        }
      }
      return { tipo: 'ocr', paginas, n, imagenes };
    });
    if (fase.tipo === 'no_abre') return { ...base, estado: 'ilegible', metodo: null, calidad: null, motivo: 'PDF_NO_ABRE' };
    if (fase.tipo === 'texto') {
      return {
        ...base, estado: 'leido', metodo: 'texto_nativo', calidad: 'alta', paginas: fase.paginas,
        paginasLeidas: Math.min(fase.paginas, this.opciones.maxPaginasTexto), texto: fase.texto,
      };
    }
    // OCR de las páginas rasterizadas, en orden; el primer fallo corta (no se leen las siguientes).
    const partes: string[] = [];
    const confianzas: number[] = [];
    const contexto = this.lector.nuevoContextoOcr?.(); // de ESTE documento; nunca se reutiliza en otro
    for (let i = 0; i < fase.imagenes.length; i++) {
      const img = fase.imagenes[i];
      try {
        const r = await this.ocr.ejecutar(() => this.ocrMedido(img.imagen, i + 1, medicion, contexto));
        partes.push(r.texto);
        confianzas.push(r.confianza);
      } catch {
        break;
      }
    }
    return this.resultadoOcr(base, partes, confianzas, fase.paginas, fase.n);
  }

  private async imagen(
    contenido: Buffer, mime: string, base: Omit<LecturaContenido, 'estado' | 'metodo' | 'calidad'>, medicion?: MedicionLectura,
  ): Promise<LecturaContenido> {
    try {
      const r = await this.ocr.ejecutar(async () => {
        const img = await this.lector.prepararImagen(contenido, mime, this.limites);
        return this.ocrMedido(img.imagen, null, medicion, this.lector.nuevoContextoOcr?.());
      });
      return this.resultadoOcr(base, [r.texto], [r.confianza], 1, 1);
    } catch {
      return { ...base, estado: 'ilegible', metodo: 'ocr', calidad: null, motivo: 'IMAGEN_NO_PROCESABLE' };
    }
  }

  private resultadoOcr(base: Omit<LecturaContenido, 'estado' | 'metodo' | 'calidad'>, partes: string[], confianzas: number[], paginas: number, leidas: number): LecturaContenido {
    const texto = partes.join('\n');
    const confianza = confianzas.length ? confianzas.reduce((a, b) => a + b, 0) / confianzas.length : 0;
    const c = confianza > 1 ? confianza / 100 : confianza; // Tesseract informa 0–100
    if (letras(texto) < LETRAS_MINIMAS_OCR) {
      return { ...base, estado: 'ilegible', metodo: 'ocr', calidad: null, paginas, paginasLeidas: leidas, confianzaOcr: Math.round(c * 1000) / 1000, motivo: 'OCR_SIN_TEXTO' };
    }
    return {
      ...base, estado: 'leido', metodo: 'ocr', calidad: c >= 0.75 ? 'alta' : c >= 0.5 ? 'media' : 'baja', paginas, paginasLeidas: leidas,
      confianzaOcr: Math.round(c * 1000) / 1000, texto,
    };
  }

  private async office(contenido: Buffer, extension: string | null, base: Omit<LecturaContenido, 'estado' | 'metodo' | 'calidad'>): Promise<LecturaContenido> {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(contenido);
    } catch {
      return { ...base, estado: 'ilegible', metodo: null, calidad: null, motivo: 'ZIP_NO_ABRE' };
    }
    const leer = async (patron: RegExp, max: number): Promise<string[]> => {
      const nombres = Object.keys(zip.files).filter((n) => patron.test(n)).sort().slice(0, max);
      const out: string[] = [];
      for (const n of nombres) out.push(xmlATexto(await zip.files[n].async('string')));
      return out;
    };
    let metodo: LecturaContenido['metodo'];
    let partes: string[];
    if (zip.files['word/document.xml']) { metodo = 'docx'; partes = await leer(/^word\/(document|header\d*|footer\d*)\.xml$/, 10); }
    else if (zip.files['xl/workbook.xml']) { metodo = 'xlsx'; partes = await leer(/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/, 6); }
    else if (zip.files['ppt/presentation.xml']) { metodo = 'pptx'; partes = await leer(/^ppt\/slides\/slide\d+\.xml$/, 30); }
    else return { ...base, estado: 'no_soportado', metodo: null, calidad: null, motivo: `ZIP_NO_OFFICE${extension ? `_${extension.toUpperCase()}` : ''}`.slice(0, 60) };
    const mime = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }[metodo];
    const texto = partes.join('\n');
    return letras(texto) >= LETRAS_MINIMAS_OCR
      ? { ...base, mime, estado: 'leido', metodo, calidad: 'alta', texto }
      : { ...base, mime, estado: 'ilegible', metodo, calidad: null, motivo: 'OFFICE_SIN_TEXTO' };
  }
}
