import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import {
  LimiteLecturaLocalError, LimitesLecturaLocal, ResultadoOcrPagina, VarianteOcr,
} from '../../../domain/ports/out/lector-documento-local.port';
import { CajaTexto } from '../../../domain/ports/out/geometria-documento.port';
import { ampliarImagen, girarImagen, mejorarParaOcr, reducirImagen } from './imagen-local';
import { Semaforo, conTiempoLimite } from './semaforo';

export interface TrabajadorOcr {
  setParameters(parametros: Record<string, string>): Promise<unknown>;
  recognize(
    imagen: Buffer, opciones?: Record<string, unknown>, salida?: Record<string, unknown>,
  ): Promise<{ data: { text: string; confidence: number; blocks?: BloqueOcr[] | null } }>;
  terminate(): Promise<unknown>;
}
/** Estructura mínima de la salida `blocks` de Tesseract: bloque → párrafo → línea → palabra con su caja en píxeles. */
interface BloqueOcr {
  paragraphs: { lines: { words: { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[] }[] }[];
}
interface ModuloTesseract {
  createWorker(idioma: string, oem: number, opciones: Record<string, unknown>): Promise<TrabajadorOcr>;
}

/** Confianza y volumen de texto mínimos para dar por buena una lectura sin probar otras orientaciones. */
const CONFIANZA_SUFICIENTE = 70;
const CARACTERES_SUFICIENTES = 60;
const INACTIVIDAD_MS = 60_000;

/**
 * OCR ADAPTATIVO (P3, §7.40.2; solo el trabajador S3 con `CONTINGENCIA_S3_OCR_ADAPTATIVO=true`).
 *
 * Sondeo de orientación: los giros se prueban primero sobre la imagen mejorada reducida a este factor por dimensión
 * (~25 % de los píxeles). La lectura completa se hace solo sobre el giro elegido, con los mismos parámetros de siempre.
 */
export const FACTOR_SONDEO_ORIENTACION = 0.5;
/**
 * «Sin evidencia de texto»: menos de este número de caracteres (sin espacios). Es decir, NINGÚN carácter.
 * Medido sobre el corpus sintético (§7.40.2): una página blanca o una fotografía dan 0 caracteres en todas las lecturas,
 * mientras que un texto girado 90°, 180° o 270° —aun de dos líneas cortas— da ≥ 24 caracteres (basura) en la orientación
 * incorrecta. Solo una página sin evidencia en la original, la mejorada Y los tres sondeos se salta los giros completos.
 */
export const CARACTERES_EVIDENCIA_MINIMA = 1;

type Giro = 90 | 180 | 270;
const GIROS: readonly Giro[] = [90, 180, 270];

/**
 * Orientación aprendida de UN documento: se crea por documento y nunca se comparte entre documentos. Si una página se
 * resolvió de forma confiable (umbral `util`) con un giro distinto de 0°, la siguiente página lo prueba primero.
 */
export interface ContextoOcrDocumento {
  giroPreferido: Giro | null;
}

/** Conteo opcional del costo de UNA lectura (instrumentación de rendimiento): solo cantidades, nunca texto. */
export interface MedicionOcr {
  /** Lecturas a resolución completa. */
  intentos: number;
  /** De ellas, con giro. */
  rotaciones: number;
  /** Páginas resueltas con la orientación preferida del documento. */
  orientacionReutilizada?: number;
  /** Lecturas de sondeo sobre la imagen reducida. */
  pruebasReducidas?: number;
  /** Giros a resolución completa que la fase de giros NO ejecutó (de los pendientes tras fallar 0° y mejorada). */
  rotacionesEvitadas?: number;
}

/**
 * Directorio con el modelo de idioma EMPAQUETADO (`@tesseract.js-data/spa`).
 * No hay descarga en ejecución ni CDN: si falta, el OCR falla cerrado.
 * `OCR_DATOS_IDIOMA_DIR` permite apuntar a otra copia local (p. ej. en la imagen Docker).
 */
export function directorioDatosIdioma(): string {
  const explicito = process.env.OCR_DATOS_IDIOMA_DIR?.trim();
  if (explicito) return explicito;
  const raiz = dirname(createRequire(__filename).resolve('@tesseract.js-data/spa'));
  return join(raiz, '4.0.0_best_int');
}

/**
 * OCR local con Tesseract (WASM) sobre UN trabajador reutilizado: arrancarlo
 * cuesta ~0,3 s y ~50 MB, así que se conserva entre páginas y se cierra tras un
 * minuto sin uso. Las lecturas se serializan (`maxConcurrentes`, 1 por defecto)
 * para que varios documentos grandes no agoten la memoria de la instancia.
 */
export class OcrTesseractMotor {
  private trabajador: TrabajadorOcr | null = null;
  private inactividad: NodeJS.Timeout | null = null;
  private readonly semaforo: Semaforo;

  /** `crear` solo existe para las pruebas (trabajador falso); en ejecución se arranca tesseract.js con el modelo empaquetado. */
  constructor(maxConcurrentes = 1, private readonly crear?: () => Promise<TrabajadorOcr>) {
    this.semaforo = new Semaforo(maxConcurrentes);
  }

  private async obtener(): Promise<TrabajadorOcr> {
    if (this.trabajador) return this.trabajador;
    if (this.crear) {
      this.trabajador = await this.crear();
      return this.trabajador;
    }
    const langPath = directorioDatosIdioma();
    if (!existsSync(join(langPath, 'spa.traineddata.gz'))) {
      throw new Error('No está el modelo de idioma local del OCR; no se descarga en ejecución');
    }
    const tesseract = createRequire(__filename)('tesseract.js') as ModuloTesseract;
    this.trabajador = await tesseract.createWorker('spa', 1, {
      langPath,
      gzip: true,
      // Sin caché en disco ni descargas: el modelo se lee del paquete.
      cacheMethod: 'none',
      workerBlobURL: false,
    });
    return this.trabajador;
  }

  private programarCierre(): void {
    if (this.inactividad) clearTimeout(this.inactividad);
    this.inactividad = setTimeout(() => { void this.cerrar(); }, INACTIVIDAD_MS);
    this.inactividad.unref();
  }

  async cerrar(): Promise<void> {
    if (this.inactividad) clearTimeout(this.inactividad);
    this.inactividad = null;
    const t = this.trabajador;
    this.trabajador = null;
    if (t) await t.terminate().catch(() => undefined);
  }

  /** `psm`: segmentación de página de Tesseract (3 automática, 4 columnas, 6 bloque uniforme). Se fija en CADA lectura: el trabajador es compartido. */
  private async leer(png: Buffer, limites: LimitesLecturaLocal, psm = '3'): Promise<{ texto: string; confianza: number }> {
    const trabajador = await this.obtener();
    try {
      await trabajador.setParameters({ tessedit_pageseg_mode: psm });
      const r = await conTiempoLimite(trabajador.recognize(png), limites.timeoutMs, () =>
        new LimiteLecturaLocalError('tiempo', 'Se agotó el tiempo del OCR'));
      return { texto: r.data.text, confianza: r.data.confidence };
    } catch (error) {
      // Tras un tiempo agotado el trabajador queda en estado incierto: se descarta.
      if (error instanceof LimiteLecturaLocalError) await this.cerrar();
      throw error;
    }
  }

  /**
   * Palabras que reconoce el OCR con su caja, normalizadas a la imagen (0–1). Una pasada aparte y en la orientación recibida:
   * solo se pide para ubicar los rótulos de firma de UNA página, no para la lectura de los certificados.
   */
  async reconocerCajas(png: Buffer, ancho: number, alto: number, limites: LimitesLecturaLocal): Promise<CajaTexto[]> {
    if (!(ancho > 0) || !(alto > 0)) return [];
    return this.semaforo.ejecutar(async () => {
      try {
        const trabajador = await this.obtener();
        await trabajador.setParameters({ tessedit_pageseg_mode: '3' });
        const r = await conTiempoLimite(trabajador.recognize(png, {}, { blocks: true }), limites.timeoutMs, () =>
          new LimiteLecturaLocalError('tiempo', 'Se agotó el tiempo del OCR'));
        const cajas: CajaTexto[] = [];
        for (const b of r.data.blocks ?? []) {
          for (const p of b.paragraphs) {
            for (const l of p.lines) {
              for (const w of l.words) {
                if (!w.text.trim()) continue;
                cajas.push({
                  texto: w.text, confianza: w.confidence,
                  x: w.bbox.x0 / ancho, y: w.bbox.y0 / alto,
                  ancho: (w.bbox.x1 - w.bbox.x0) / ancho, alto: (w.bbox.y1 - w.bbox.y0) / alto,
                });
              }
            }
          }
        }
        return cajas;
      } catch (error) {
        if (error instanceof LimiteLecturaLocalError) await this.cerrar();
        throw error;
      } finally {
        this.programarCierre();
      }
    });
  }

  /**
   * Lee la imagen; si el resultado es pobre prueba, en orden, la versión con
   * contraste mejorado y los giros de 90°, 180° y 270°, y se queda con la mejor.
   * Con `contexto` (solo el trabajador S3 con OCR adaptativo) usa `automaticaAdaptativa`.
   */
  async reconocer(
    png: Buffer, pagina: number | null, limites: LimitesLecturaLocal, variante: VarianteOcr = 'automatica', medicion?: MedicionOcr,
    contexto?: ContextoOcrDocumento,
  ): Promise<ResultadoOcrPagina> {
    const contar = (giro: number): void => {
      if (!medicion) return;
      medicion.intentos += 1;
      if (giro) medicion.rotaciones += 1;
    };
    return this.semaforo.ejecutar(async () => {
      try {
        // Variantes de UNA sola pasada: las pide quien ya vio que la automática no alcanzó (ver LecturaLocalEpsService).
        if (variante === 'bloque') { contar(0); return { pagina, ...(await this.leer(png, limites, '6')), giro: 0 }; }
        if (variante === 'reforzada') {
          const grande = await ampliarImagen(await mejorarParaOcr(png), 1.5, limites.maxPixeles * 2);
          contar(0);
          return { pagina, ...(await this.leer(grande, limites, '4')), giro: 0 };
        }
        if (contexto) return await this.automaticaAdaptativa(png, pagina, limites, contexto, contar, medicion);
        const intentos: Array<{ texto: string; confianza: number; giro: number }> = [];

        contar(0);
        const primero = await this.leer(png, limites);
        intentos.push({ ...primero, giro: 0 });
        if (!util(primero)) {
          const mejorada = await mejorarParaOcr(png);
          contar(0);
          intentos.push({ ...(await this.leer(mejorada, limites)), giro: 0 });
          for (const giro of [90, 180, 270] as const) {
            if (intentos.some((i) => util(i))) break;
            contar(giro);
            intentos.push({ ...(await this.leer(await girarImagen(mejorada, giro), limites)), giro });
          }
        }
        const mejor = intentos.reduce((a, b) => (puntaje(b) > puntaje(a) ? b : a));
        return { pagina, texto: mejor.texto, confianza: mejor.confianza, giro: mejor.giro };
      } finally {
        this.programarCierre();
      }
    });
  }

  /**
   * Modo `automatica` ADAPTATIVO (P3, §7.40.2). Mismos umbrales (`util`), misma imagen por giro (la mejorada girada),
   * mismos parámetros de lectura y misma elección final (`puntaje`) que el modo histórico; solo evita lecturas inútiles:
   *
   *  1. Orientación preferida del documento (si una página anterior se resolvió girada): se lee primero; si es útil, fin.
   *  2. Original y mejorada, como siempre; la primera útil termina.
   *  3. Sondeo: los giros pendientes, en el orden histórico (90°, 180°, 270°), sobre la mejorada REDUCIDA; el primer
   *     sondeo útil es el ganador y corta el sondeo.
   *  4. Sin evidencia (0 caracteres en TODAS las lecturas y sondeos: blanco o foto) → no se leen giros completos.
   *  5. Giros completos: primero el ganador; si no lo hay o no resulta útil, los demás por evidencia del sondeo
   *     (respaldo: ningún giro legible se pierde). El primero útil termina.
   */
  private async automaticaAdaptativa(
    png: Buffer, pagina: number | null, limites: LimitesLecturaLocal, contexto: ContextoOcrDocumento,
    contar: (giro: number) => void, medicion?: MedicionOcr,
  ): Promise<ResultadoOcrPagina> {
    const sumar = (campo: 'orientacionReutilizada' | 'pruebasReducidas' | 'rotacionesEvitadas', n = 1): void => {
      if (medicion && n > 0) medicion[campo] = (medicion[campo] ?? 0) + n;
    };
    const intentos: Lectura[] = [];
    let mejoradaPendiente: Promise<Buffer> | null = null;
    const mejorada = (): Promise<Buffer> => (mejoradaPendiente ??= mejorarParaOcr(png));
    const leerGiro = async (giro: Giro): Promise<Lectura> => {
      contar(giro);
      const r: Lectura = { ...(await this.leer(await girarImagen(await mejorada(), giro), limites)), giro };
      intentos.push(r);
      return r;
    };
    const terminar = (): ResultadoOcrPagina => {
      const mejor = intentos.reduce((a, b) => (puntaje(b) > puntaje(a) ? b : a));
      // Solo una lectura CONFIABLE enseña la orientación; una página sin nada útil no cambia la preferencia.
      if (util(mejor)) contexto.giroPreferido = mejor.giro === 0 ? null : (mejor.giro as Giro);
      return { pagina, texto: mejor.texto, confianza: mejor.confianza, giro: mejor.giro };
    };
    const pendientes: Giro[] = [...GIROS];

    // 1. Orientación preferida del documento.
    const preferido = contexto.giroPreferido;
    if (preferido) {
      pendientes.splice(pendientes.indexOf(preferido), 1);
      if (util(await leerGiro(preferido))) {
        sumar('orientacionReutilizada');
        return terminar();
      }
    }

    // 2. Original y mejorada.
    contar(0);
    const original: Lectura = { ...(await this.leer(png, limites)), giro: 0 };
    intentos.push(original);
    if (util(original)) return terminar();
    contar(0);
    const mej: Lectura = { ...(await this.leer(await mejorada(), limites)), giro: 0 };
    intentos.push(mej);
    if (util(mej) || !pendientes.length) return terminar();

    // 3. Sondeo de orientación sobre la imagen reducida.
    const reducida = await reducirImagen(await mejorada(), FACTOR_SONDEO_ORIENTACION);
    const sondeos: Lectura[] = [];
    let ganador: Giro | null = null;
    for (const giro of pendientes) {
      sumar('pruebasReducidas');
      const s: Lectura = { ...(await this.leer(await girarImagen(reducida, giro), limites)), giro };
      sondeos.push(s);
      if (util(s)) { ganador = giro; break; }
    }

    // 4. Blanco o fotografía: ninguna lectura ni ningún sondeo tiene un solo carácter.
    if (!ganador && [...intentos, ...sondeos].every((r) => caracteres(r.texto) < CARACTERES_EVIDENCIA_MINIMA)) {
      sumar('rotacionesEvitadas', pendientes.length);
      return terminar();
    }

    // 5. Giros completos: ganador primero; respaldo por evidencia del sondeo (orden estable = histórico en empate).
    const evidencia = (g: Giro): number => puntaje(sondeos.find((s) => s.giro === g) ?? { texto: '', confianza: 0 });
    const orden = [...pendientes].sort((a, b) => (a === ganador ? -1 : b === ganador ? 1 : evidencia(b) - evidencia(a)));
    let leidos = 0;
    for (const giro of orden) {
      leidos += 1;
      if (util(await leerGiro(giro))) break;
    }
    sumar('rotacionesEvitadas', pendientes.length - leidos);
    return terminar();
  }
}

interface Lectura { texto: string; confianza: number; giro: number }
const caracteres = (texto: string): number => texto.replace(/\s+/g, '').length;
/** Lectura suficiente para no probar más (umbrales históricos del motor). */
const util = (r: { texto: string; confianza: number }): boolean =>
  r.confianza >= CONFIANZA_SUFICIENTE && caracteres(r.texto) >= CARACTERES_SUFICIENTES;
/** Criterio histórico para elegir la mejor lectura: confianza ponderada por volumen de texto. */
const puntaje = (i: { texto: string; confianza: number }): number => i.confianza * Math.min(1, caracteres(i.texto) / 200);
