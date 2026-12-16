import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { Nit } from '../../../../domain/value-objects/nit.vo';
import { qrPng } from '../../../adapters/pdf/carta-pdf.adapter';

/**
 * Generador de documentos SINTÉTICOS con apariencia institucional, para el ambiente de capacitación (escenarios E01–E20).
 *
 * Objetivo: que el docente tenga que LEER el documento y contrastarlo con SIPRA, como en la operación real; por eso no
 * llevan rótulos de «prueba», ni marcas de agua dominantes, ni pistas sobre la decisión correcta.
 *
 * Salvaguardas (no negociables):
 *  - Emisores FICTICIOS (`EMISORES_EPS`, `ARL_SINTETICA`, `FORMATO_INSTITUCIONAL`): nombres, logos vectoriales, NIT del
 *    rango 99999xxxx (no asignado), dominios `.example` (RFC 2606, nunca resuelven) y teléfonos con prefijo 000.
 *  - Ningún logo, sello o firma copiado: todo se dibuja aquí con primitivas (formas, trazos).
 *  - QR sin URL: su contenido es un texto que se declara simulación; no apunta a ningún sistema.
 *  - Pie discreto en TODAS las páginas: `MARCA_SIMULACION`. Metadatos del PDF: `Subject` = esa marca y `Keywords` con
 *    `MARCA_METADATOS` (ASCII, verificable en los bytes por `seed:escenarios verificar`).
 *  - Determinista: mismo dato de entrada ⇒ mismos bytes (fechas de metadatos fijas, aleatoriedad con semilla).
 */

export const MARCA_SIMULACION = 'SIMULACIÓN SIPRA · DOCUMENTO SINTÉTICO · SIN VALIDEZ';
/** Marca ASCII de los metadatos (Keywords): la verificación la busca en los bytes del PDF. */
export const MARCA_METADATOS = 'SIMULACION-SIPRA';
const PALABRAS_CLAVE = `${MARCA_METADATOS}; DOCUMENTO-SINTETICO; SIN-VALIDEZ; CAPACITACION`;

// ── Emisores ficticios ──────────────────────────────────────────────────────────────────────────────────────────────

export type FormaLogo = 'montana' | 'hojas' | 'ondas' | 'escudo' | 'monograma' | 'institucional';

export interface Emisor {
  nombre: string;
  /** Clave estable (para el campo `epsClave` de la lectura sintética). */
  clave: string;
  nit: string;
  sigla: string;
  color: string;
  colorSuave: string;
  forma: FormaLogo;
  direccion: string;
  telefono: string;
  dominio: string;
}

export const EMISORES_EPS = {
  saludAndina: {
    nombre: 'Salud Andina EPS', clave: 'salud-andina-eps', nit: '999990041', sigla: 'SA', color: '#0f5c8c', colorSuave: '#e6f0f7',
    forma: 'montana', direccion: 'Calle 98 # 15-47, Bogotá D.C.', telefono: '(601) 000 4521', dominio: 'saludandina-eps.example',
  },
  bienestarIntegral: {
    nombre: 'Bienestar Integral EPS', clave: 'bienestar-integral-eps', nit: '999990058', sigla: 'BI', color: '#1d7a4f', colorSuave: '#e7f4ed',
    forma: 'hojas', direccion: 'Carrera 43A # 1 Sur-120, Medellín', telefono: '(604) 000 7310', dominio: 'bienestarintegral-eps.example',
  },
  nuevaVida: {
    nombre: 'Nueva Vida Salud', clave: 'nueva-vida-salud', nit: '999990066', sigla: 'NV', color: '#7a2e6b', colorSuave: '#f4e9f2',
    forma: 'ondas', direccion: 'Avenida 6N # 23-61, Cali', telefono: '(602) 000 2286', dominio: 'nuevavidasalud.example',
  },
} as const satisfies Record<string, Emisor>;
export type ClaveEps = keyof typeof EMISORES_EPS;

export const ARL_SINTETICA: Emisor = {
  nombre: 'Protección Laboral Andina ARL', clave: 'proteccion-laboral-andina', nit: '999990074', sigla: 'PL', color: '#b4551b',
  colorSuave: '#fbefe6', forma: 'escudo', direccion: 'Calle 72 # 10-07, Bogotá D.C.', telefono: '(601) 000 9184',
  dominio: 'proteccionlaboralandina.example',
};

/** Encabezado de los formatos del proceso de prácticas (sin logo real de ninguna institución). */
export const FORMATO_INSTITUCIONAL: Emisor = {
  nombre: 'Coordinación de Prácticas y Relacionamiento Empresarial', clave: 'coordinacion-practicas', nit: '', sigla: 'CP',
  color: '#1f3b63', colorSuave: '#eaeef5', forma: 'institucional', direccion: 'Bogotá D.C.',
  telefono: '(601) 000 1200', dominio: 'practicas-sipra.example',
};

/** Emisor ficticio para una organización (logo de monograma y contacto `.example` derivados de su nombre). */
export function emisorEmpresa(razonSocial: string, nit: string): Emisor {
  const palabras = razonSocial.replace(/S\.A\.S\.|Ltda\.?|S\.A\./gi, '').split(/\s+/).filter((p) => p.length > 2);
  const sigla = (palabras.slice(0, 2).map((p) => p[0]).join('') || 'OR').toUpperCase();
  const slug = palabras.slice(0, 2).join('').normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase() || 'organizacion';
  const r = prng(razonSocial);
  const tonos = ['#22577a', '#38598b', '#5b3e8a', '#2f6f62', '#7a4b1f'];
  return {
    nombre: razonSocial, clave: slug, nit, sigla, color: tonos[Math.floor(r() * tonos.length)], colorSuave: '#eef1f4',
    forma: 'monograma', direccion: 'Calle 26 # 69-76, Of. 804, Bogotá D.C.', telefono: `(601) 000 ${String(1000 + Math.floor(r() * 8999))}`,
    dominio: `${slug}.example`,
  };
}

// ── Utilidades ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Generador pseudoaleatorio con semilla (mulberry32): mismo texto ⇒ misma secuencia. */
export function prng(semilla: string): () => number {
  let a = createHash('sha256').update(semilla).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaIso = (f: Date | string): string => (typeof f === 'string' ? f.slice(0, 10) : f.toISOString().slice(0, 10));
/** «15 de diciembre de 2026». */
export function fechaLarga(f: Date | string): string {
  const [a, m, d] = fechaIso(f).split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}
/** «15/12/2026». */
export function fechaCorta(f: Date | string): string {
  const [a, m, d] = fechaIso(f).split('-');
  return `${d}/${m}/${a}`;
}
export function nitConDv(numero: string): string {
  if (!numero) return '';
  const dv = Nit.calcularDigitoVerificacion(numero);
  return `${numero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}
export const pesos = (valor: number): string => `$${Math.round(valor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const fechaMetadatos = (f: Date | string): Date => new Date(`${fechaIso(f)}T14:00:00.000Z`);

// ── Lienzo común (pdfkit, carta, una página) ────────────────────────────────────────────────────────────────────────

const ANCHO_PAGINA = 612;
const ALTO_PAGINA = 792;
const MARGEN = 50;
const ANCHO_UTIL = ANCHO_PAGINA - 2 * MARGEN;
const TINTA = '#1f2328';
const TINTA_SUAVE = '#555d66';
const LINEA = '#c5cbd3';

type Doc = PDFKit.PDFDocument;

interface Metadatos {
  titulo: string;
  autor: string;
  fecha: Date | string;
}

function crearPdf(meta: Metadatos, dibujar: (doc: Doc) => Promise<void> | void): Promise<Buffer> {
  return new Promise((resolver, rechazar) => {
    const doc = new PDFDocument({
      size: 'LETTER', margin: 0, autoFirstPage: true,
      info: {
        Title: meta.titulo, Author: meta.autor, Subject: MARCA_SIMULACION, Keywords: PALABRAS_CLAVE,
        Creator: 'SIPRA PRÁCTICAS · simulación de capacitación', Producer: 'SIPRA · generador de documentos sintéticos',
        CreationDate: fechaMetadatos(meta.fecha), ModDate: fechaMetadatos(meta.fecha),
      },
    });
    const partes: Buffer[] = [];
    doc.on('data', (c: Buffer) => partes.push(c));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
    Promise.resolve(dibujar(doc)).then(() => doc.end(), (e: unknown) => rechazar(e instanceof Error ? e : new Error(String(e))));
  });
}

function logo(doc: Doc, e: Emisor, x: number, y: number, t: number): void {
  const cx = x + t / 2;
  const cy = y + t / 2;
  doc.save();
  switch (e.forma) {
    case 'montana':
      doc.circle(cx, cy, t / 2).fill(e.color);
      doc.polygon([x + t * 0.14, y + t * 0.72], [x + t * 0.42, y + t * 0.3], [x + t * 0.6, y + t * 0.55], [x + t * 0.7, y + t * 0.42], [x + t * 0.88, y + t * 0.72]).fill('#ffffff');
      doc.rect(cx - t * 0.035, y + t * 0.12, t * 0.07, t * 0.2).fill('#ffffff');
      doc.rect(cx - t * 0.1, y + t * 0.185, t * 0.2, t * 0.07).fill('#ffffff');
      break;
    case 'hojas':
      doc.circle(cx, cy, t / 2).lineWidth(t * 0.05).stroke(e.color);
      doc.moveTo(cx, y + t * 0.8).bezierCurveTo(x + t * 0.1, y + t * 0.6, x + t * 0.2, y + t * 0.18, cx, y + t * 0.22).closePath().fill(e.color);
      doc.moveTo(cx, y + t * 0.8).bezierCurveTo(x + t * 0.9, y + t * 0.6, x + t * 0.8, y + t * 0.18, cx, y + t * 0.22).closePath().fillOpacity(0.55).fill(e.color);
      doc.fillOpacity(1);
      break;
    case 'ondas':
      doc.circle(cx, cy, t / 2).fill(e.color);
      for (let i = 0; i < 3; i += 1) {
        const yy = y + t * (0.36 + i * 0.15);
        doc.moveTo(x + t * 0.16, yy).bezierCurveTo(x + t * 0.36, yy - t * 0.12, x + t * 0.56, yy + t * 0.12, x + t * 0.84, yy)
          .lineWidth(t * 0.06).lineCap('round').stroke('#ffffff');
      }
      break;
    case 'escudo':
      doc.polygon([x + t * 0.1, y + t * 0.08], [x + t * 0.9, y + t * 0.08], [x + t * 0.9, y + t * 0.5], [cx, y + t * 0.96], [x + t * 0.1, y + t * 0.5]).fill(e.color);
      doc.moveTo(x + t * 0.28, y + t * 0.48).lineTo(x + t * 0.44, y + t * 0.64).lineTo(x + t * 0.74, y + t * 0.32)
        .lineWidth(t * 0.09).lineCap('round').lineJoin('round').stroke('#ffffff');
      break;
    case 'monograma':
      doc.roundedRect(x, y, t, t, t * 0.18).fill(e.color);
      doc.font('Times-Bold').fontSize(t * 0.46).fillColor('#ffffff').text(e.sigla, x, y + t * 0.25, { width: t, align: 'center', lineBreak: false });
      break;
    case 'institucional':
      doc.rect(x, y, t, t).fill(e.color);
      for (let i = 0; i < 4; i += 1) doc.rect(x + t * (0.17 + i * 0.18), y + t * 0.38, t * 0.09, t * 0.36).fill('#ffffff');
      doc.polygon([x + t * 0.1, y + t * 0.34], [cx, y + t * 0.12], [x + t * 0.9, y + t * 0.34]).fill('#ffffff');
      doc.rect(x + t * 0.1, y + t * 0.78, t * 0.8, t * 0.07).fill('#ffffff');
      break;
  }
  doc.restore();
}

/** Trazo de firma manuscrita, dibujado con curvas a partir de una semilla (nunca una firma real). */
function firma(doc: Doc, semilla: string, x: number, y: number, ancho: number, color = '#1b2f6b'): void {
  const r = prng(`firma:${semilla}`);
  doc.save().lineWidth(1.1).lineCap('round').lineJoin('round').strokeColor(color);
  let px = x;
  let py = y + 14 + r() * 6;
  doc.moveTo(px, py);
  const tramos = 5 + Math.floor(r() * 3);
  for (let i = 0; i < tramos; i += 1) {
    const nx = px + ancho / tramos;
    const ny = y + 6 + r() * 20;
    doc.bezierCurveTo(px + r() * 18, py - 16 - r() * 10, nx - r() * 18, ny + 16 + r() * 8, nx, ny);
    px = nx;
    py = ny;
  }
  doc.stroke();
  doc.moveTo(x + ancho * 0.08, y + 26).bezierCurveTo(x + ancho * 0.4, y + 30 + r() * 4, x + ancho * 0.7, y + 22, x + ancho * 0.95, y + 27).lineWidth(0.8).stroke();
  doc.restore();
}

function bloqueFirma(doc: Doc, semilla: string, x: number, y: number, ancho: number, nombre: string, cargo: string): void {
  firma(doc, semilla, x + ancho * 0.12, y, ancho * 0.7);
  doc.moveTo(x, y + 36).lineTo(x + ancho, y + 36).lineWidth(0.6).stroke(TINTA_SUAVE);
  doc.font('Helvetica-Bold').fontSize(8).fillColor(TINTA).text(nombre, x, y + 40, { width: ancho, align: 'center' });
  doc.font('Helvetica').fontSize(7.5).fillColor(TINTA_SUAVE).text(cargo, x, doc.y + 1, { width: ancho, align: 'center' });
}

/** Sello circular (tinta translúcida, ligeramente girado). */
function sello(doc: Doc, e: Emisor, cx: number, cy: number, lineas: string[], semilla: string): void {
  const r = prng(`sello:${semilla}`);
  doc.save();
  doc.rotate(-18 + r() * 14, { origin: [cx, cy] });
  doc.opacity(0.72);
  doc.circle(cx, cy, 36).lineWidth(2).stroke(e.color);
  doc.circle(cx, cy, 31).lineWidth(0.7).stroke(e.color);
  doc.font('Helvetica-Bold').fillColor(e.color);
  const alto = lineas.length * 7;
  lineas.forEach((l, i) => {
    // Cada línea se ajusta al ancho interior del sello (nunca se parte ni se superpone).
    let tamano = 5.8;
    while (tamano > 3.6 && doc.fontSize(tamano).widthOfString(l) > 52) tamano -= 0.2;
    doc.fontSize(tamano).text(l, cx - 30, cy - alto / 2 + i * 7 + (5.8 - tamano) / 2, { width: 60, align: 'center', lineBreak: false });
  });
  doc.restore();
}

/** Razón social en dos líneas para el sello (corte por palabras). */
export function lineasSello(razonSocial: string): string[] {
  const palabras = razonSocial.toUpperCase().split(/\s+/);
  if (razonSocial.length <= 20 || palabras.length < 2) return [razonSocial.toUpperCase()];
  let mejor = 1;
  for (let i = 1; i < palabras.length; i += 1) {
    const dif = (k: number) => Math.abs(palabras.slice(0, k).join(' ').length - palabras.slice(k).join(' ').length);
    if (dif(i) < dif(mejor)) mejor = i;
  }
  return [palabras.slice(0, mejor).join(' '), palabras.slice(mejor).join(' ')];
}

function pie(doc: Doc, e: Emisor, pagina = 1, total = 1): void {
  const y = ALTO_PAGINA - 46;
  doc.moveTo(MARGEN, y).lineTo(ANCHO_PAGINA - MARGEN, y).lineWidth(0.5).stroke(LINEA);
  doc.font('Helvetica').fontSize(6.6).fillColor(TINTA_SUAVE)
    .text(`${e.nombre}${e.nit ? ` · NIT ${nitConDv(e.nit)}` : ''} · ${e.direccion} · Tel. ${e.telefono} · www.${e.dominio}`, MARGEN, y + 6, { width: ANCHO_UTIL - 66, height: 9, ellipsis: true });
  doc.text(`Página ${pagina} de ${total}`, ANCHO_PAGINA - MARGEN - 60, y + 6, { width: 60, align: 'right', lineBreak: false });
  doc.font('Helvetica').fontSize(5.5).fillColor('#9aa1a9').text(MARCA_SIMULACION, MARGEN, y + 18, { width: ANCHO_UTIL, align: 'center', lineBreak: false });
}

/** Tabla de dos columnas (rótulo | valor), con bordes finos. Devuelve la y final. */
function tablaDatos(doc: Doc, filas: [string, string][], x: number, y: number, ancho: number, anchoRotulo = 150, e?: Emisor): number {
  let yy = y;
  for (const [rotulo, valor] of filas) {
    doc.font('Helvetica').fontSize(8.5);
    const alto = Math.max(18, doc.heightOfString(valor, { width: ancho - anchoRotulo - 12 }) + 8);
    doc.rect(x, yy, anchoRotulo, alto).fill(e?.colorSuave ?? '#f1f3f5');
    doc.rect(x, yy, ancho, alto).lineWidth(0.5).stroke(LINEA);
    doc.moveTo(x + anchoRotulo, yy).lineTo(x + anchoRotulo, yy + alto).stroke(LINEA);
    doc.font('Helvetica-Bold').fontSize(8).fillColor(TINTA_SUAVE).text(rotulo, x + 6, yy + 5, { width: anchoRotulo - 10 });
    doc.font('Helvetica').fontSize(8.5).fillColor(TINTA).text(valor, x + anchoRotulo + 6, yy + 5, { width: ancho - anchoRotulo - 12 });
    yy += alto;
  }
  return yy;
}

interface Columna { titulo: string; ancho: number; alinear?: 'left' | 'center' | 'right' }

/** Tabla con encabezado de color. Devuelve la y final. */
function tabla(doc: Doc, columnas: Columna[], filas: string[][], x: number, y: number, e: Emisor, tamano = 8): number {
  const anchoTotal = columnas.reduce((s, c) => s + c.ancho, 0);
  doc.rect(x, y, anchoTotal, 18).fill(e.color);
  let cx = x;
  for (const c of columnas) {
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#ffffff').text(c.titulo, cx + 4, y + 5, { width: c.ancho - 8, align: c.alinear ?? 'left', lineBreak: false });
    cx += c.ancho;
  }
  let yy = y + 18;
  filas.forEach((fila, i) => {
    doc.font('Helvetica').fontSize(tamano);
    const alto = Math.max(16, ...fila.map((v, j) => doc.heightOfString(v, { width: columnas[j].ancho - 8 }) + 7));
    if (i % 2 === 1) doc.rect(x, yy, anchoTotal, alto).fill('#f6f7f9');
    let xx = x;
    fila.forEach((v, j) => {
      doc.font('Helvetica').fontSize(tamano).fillColor(TINTA).text(v, xx + 4, yy + 4, { width: columnas[j].ancho - 8, align: columnas[j].alinear ?? 'left' });
      doc.moveTo(xx, yy).lineTo(xx, yy + alto).lineWidth(0.4).stroke(LINEA);
      xx += columnas[j].ancho;
    });
    doc.moveTo(xx, yy).lineTo(xx, yy + alto).stroke(LINEA);
    doc.moveTo(x, yy + alto).lineTo(x + anchoTotal, yy + alto).stroke(LINEA);
    yy += alto;
  });
  return yy;
}

function tituloSeccion(doc: Doc, texto: string, y: number, e: Emisor): number {
  doc.font('Helvetica-Bold').fontSize(9).fillColor(e.color).text(texto.toUpperCase(), MARGEN, y, { width: ANCHO_UTIL, characterSpacing: 0.4 });
  doc.moveTo(MARGEN, doc.y + 2).lineTo(MARGEN + ANCHO_UTIL, doc.y + 2).lineWidth(0.7).stroke(e.color);
  return doc.y + 8;
}

function parrafo(doc: Doc, texto: string, y: number, tamano = 9, opciones: PDFKit.Mixins.TextOptions = {}): number {
  doc.font('Times-Roman').fontSize(tamano + 1).fillColor(TINTA).text(texto, MARGEN, y, { width: ANCHO_UTIL, align: 'justify', lineGap: 1.5, ...opciones });
  return doc.y + 6;
}

/** Membrete: logo, nombre del emisor y NIT a la izquierda; caja de referencia a la derecha. Devuelve la y siguiente. */
function membrete(doc: Doc, e: Emisor, subtitulo: string, referencia: [string, string][]): number {
  logo(doc, e, MARGEN, 38, 44);
  doc.font('Helvetica-Bold').fontSize(e.nombre.length > 34 ? 11.5 : 14).fillColor(e.color).text(e.nombre, MARGEN + 54, 42, { width: 250 });
  doc.font('Helvetica').fontSize(7.8).fillColor(TINTA_SUAVE).text(subtitulo, MARGEN + 54, doc.y + 1, { width: 250 });
  if (e.nit) doc.text(`NIT ${nitConDv(e.nit)}`, MARGEN + 54, doc.y + 1, { width: 250 });
  const anchoCaja = 190;
  const xCaja = ANCHO_PAGINA - MARGEN - anchoCaja;
  const altoCaja = 10 + referencia.length * 13;
  doc.roundedRect(xCaja, 38, anchoCaja, altoCaja, 3).lineWidth(0.7).stroke(e.color);
  referencia.forEach(([k, v], i) => {
    doc.font('Helvetica').fontSize(7.2).fillColor(TINTA_SUAVE).text(k, xCaja + 8, 44 + i * 13, { width: 80, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(7.6).fillColor(TINTA).text(v, xCaja + 82, 44 + i * 13, { width: anchoCaja - 88, align: 'right', lineBreak: false });
  });
  const y = Math.max(92, 38 + altoCaja + 10);
  doc.rect(MARGEN, y, ANCHO_UTIL, 2.2).fill(e.color);
  return y + 12;
}

function codigoVerificacion(...partes: string[]): string {
  const h = createHash('sha256').update(partes.join('|')).digest('hex').toUpperCase();
  return `${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}`;
}

async function qr(doc: Doc, contenido: string, x: number, y: number, t: number): Promise<void> {
  doc.image(await qrPng(contenido), x, y, { width: t, height: t });
}

// ── Plantillas ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PersonaDocumento {
  nombre: string;
  /** Tipo de identificación (CC, TI, CE…). */
  tipoDocumento: string;
  documento: string;
}

const NOMBRE_TIPO_ID: Record<string, string> = { CC: 'Cédula de ciudadanía', TI: 'Tarjeta de identidad', CE: 'Cédula de extranjería' };

export interface DatosCertificadoEps {
  eps: ClaveEps;
  afiliado: PersonaDocumento;
  numeroCertificado: string;
  fechaExpedicion: string;
  fechaAfiliacion: string;
  estado: string;
  regimen: string;
  tipoAfiliado: string;
  municipio: string;
  ipsPrimaria: string;
}

export function generarCertificadoEps(d: DatosCertificadoEps): Promise<Buffer> {
  const e: Emisor = EMISORES_EPS[d.eps];
  return crearPdf({ titulo: `Certificado de afiliación ${d.numeroCertificado}`, autor: e.nombre, fecha: d.fechaExpedicion }, async (doc) => {
    let y = membrete(doc, e, 'Entidad Promotora de Salud · Régimen contributivo y subsidiado', [
      ['Certificado N.º', d.numeroCertificado],
      ['Fecha de expedición', fechaCorta(d.fechaExpedicion)],
      ['Hora', '10:42:17'],
    ]);
    doc.font('Helvetica-Bold').fontSize(15).fillColor(TINTA).text('CERTIFICADO DE AFILIACIÓN', MARGEN, y + 6, { width: ANCHO_UTIL, align: 'center' });
    doc.font('Helvetica').fontSize(8.5).fillColor(TINTA_SUAVE).text('Sistema General de Seguridad Social en Salud', MARGEN, doc.y + 2, { width: ANCHO_UTIL, align: 'center' });
    y = parrafo(doc,
      `${e.nombre}, identificada con NIT ${nitConDv(e.nit)}, CERTIFICA que la persona relacionada a continuación se encuentra registrada en su base de datos de afiliados con la siguiente información:`,
      doc.y + 16);
    y = tituloSeccion(doc, 'Datos del afiliado', y + 4, e);
    y = tablaDatos(doc, [
      ['Nombres y apellidos', d.afiliado.nombre.toUpperCase()],
      ['Tipo de identificación', `${d.afiliado.tipoDocumento} · ${NOMBRE_TIPO_ID[d.afiliado.tipoDocumento] ?? d.afiliado.tipoDocumento}`],
      ['Número de identificación', d.afiliado.documento],
      ['Municipio de afiliación', d.municipio],
    ], MARGEN, y, ANCHO_UTIL, 170, e);
    y = tituloSeccion(doc, 'Información de la afiliación', y + 14, e);
    y = tablaDatos(doc, [
      ['Estado de afiliación', d.estado],
      ['Régimen', d.regimen],
      ['Tipo de afiliado', d.tipoAfiliado],
      ['Fecha de afiliación', fechaCorta(d.fechaAfiliacion)],
      ['IPS primaria asignada', d.ipsPrimaria],
      ['Beneficiarios', 'No registra'],
    ], MARGEN, y, ANCHO_UTIL, 170, e);
    y = parrafo(doc,
      `La presente certificación se expide a solicitud del interesado en la fecha indicada y refleja el estado de afiliación registrado en ese momento. Cualquier modificación posterior en la afiliación no está contenida en este documento.`,
      y + 14, 8.5);
    const yFirma = Math.max(y + 18, 560);
    bloqueFirma(doc, `${e.clave}-aseguramiento`, MARGEN, yFirma, 190, 'Dirección Nacional de Aseguramiento', e.nombre);
    sello(doc, e, MARGEN + 250, yFirma + 22, [...lineasSello(e.nombre), 'FIRMA DIGITAL', 'ASEGURAMIENTO'], d.numeroCertificado);
    const codigo = codigoVerificacion(e.clave, d.numeroCertificado, d.afiliado.documento, d.fechaExpedicion);
    await qr(doc, `SIMULACION SIPRA | CERTIFICADO ${d.numeroCertificado} | ${codigo} | SIN VALIDEZ`, ANCHO_PAGINA - MARGEN - 78, yFirma - 8, 78);
    doc.font('Helvetica').fontSize(6.8).fillColor(TINTA_SUAVE)
      .text(`Código de verificación\n${codigo}`, ANCHO_PAGINA - MARGEN - 110, yFirma + 74, { width: 110, align: 'right' });
    pie(doc, e);
  });
}

export interface DatosCertificadoArl {
  afiliado: PersonaDocumento;
  numeroCertificado: string;
  fechaExpedicion: string;
  fechaAfiliacion: string;
  finCobertura: string;
  contratante: { nombre: string; nit: string };
  claseRiesgo: string;
  ocupacion: string;
}

export function generarCertificadoArl(d: DatosCertificadoArl): Promise<Buffer> {
  const e = ARL_SINTETICA;
  return crearPdf({ titulo: `Certificado de afiliación ARL ${d.numeroCertificado}`, autor: e.nombre, fecha: d.fechaExpedicion }, async (doc) => {
    let y = membrete(doc, e, 'Administradora de Riesgos Laborales', [
      ['Certificado N.º', d.numeroCertificado],
      ['Fecha de expedición', fechaCorta(d.fechaExpedicion)],
    ]);
    doc.font('Helvetica-Bold').fontSize(14).fillColor(TINTA).text('CERTIFICADO DE AFILIACIÓN AL SISTEMA GENERAL DE RIESGOS LABORALES', MARGEN + 30, y + 6, { width: ANCHO_UTIL - 60, align: 'center' });
    y = parrafo(doc,
      `${e.nombre} certifica que el trabajador relacionado se encuentra afiliado con cobertura vigente en las condiciones que se describen a continuación:`,
      doc.y + 14);
    y = tituloSeccion(doc, 'Datos del trabajador', y + 4, e);
    y = tablaDatos(doc, [
      ['Nombres y apellidos', d.afiliado.nombre.toUpperCase()],
      ['Identificación', `${d.afiliado.tipoDocumento} ${d.afiliado.documento}`],
      ['Tipo de cotizante', 'Estudiante en práctica laboral'],
      ['Ocupación', d.ocupacion],
    ], MARGEN, y, ANCHO_UTIL, 170, e);
    y = tituloSeccion(doc, 'Datos de la afiliación', y + 14, e);
    y = tablaDatos(doc, [
      ['Empresa o entidad contratante', d.contratante.nombre],
      ['NIT', d.contratante.nit ? nitConDv(d.contratante.nit) : 'No aplica'],
      ['Clase de riesgo', d.claseRiesgo],
      ['Fecha de inicio de cobertura', fechaCorta(d.fechaAfiliacion)],
      ['Fecha de fin de cobertura', fechaCorta(d.finCobertura)],
      ['Estado', 'ACTIVA'],
    ], MARGEN, y, ANCHO_UTIL, 170, e);
    y = parrafo(doc, 'La cobertura inicia a partir del día calendario siguiente a la afiliación. Esta certificación se expide a solicitud de la parte interesada.', y + 14, 8.5);
    const yFirma = Math.max(y + 18, 560);
    bloqueFirma(doc, `${e.clave}-afiliaciones`, MARGEN, yFirma, 190, 'Gerencia de Afiliaciones', e.nombre);
    sello(doc, e, MARGEN + 250, yFirma + 22, ['PROTECCIÓN LABORAL', 'ANDINA ARL', 'AFILIACIONES'], d.numeroCertificado);
    const codigo = codigoVerificacion(e.clave, d.numeroCertificado, d.afiliado.documento);
    await qr(doc, `SIMULACION SIPRA | ARL ${d.numeroCertificado} | ${codigo} | SIN VALIDEZ`, ANCHO_PAGINA - MARGEN - 78, yFirma - 8, 78);
    doc.font('Helvetica').fontSize(6.8).fillColor(TINTA_SUAVE).text(`Código de verificación\n${codigo}`, ANCHO_PAGINA - MARGEN - 110, yFirma + 74, { width: 110, align: 'right' });
    pie(doc, e);
  });
}

export interface DatosActaInicio {
  consecutivo: string;
  fecha: string;
  ciudad: string;
  estudiante: PersonaDocumento;
  programa: string;
  empresa: { razonSocial: string; nit: string };
  area: string;
  cargo: string;
  modalidad: string;
  fechaInicio: string;
  fechaFin: string;
  horario: string;
  /** Texto tal como aparece en el acta (puede diferir de SIPRA: eso es lo que el docente debe detectar). */
  responsableArl: string;
  remuneracion: string;
  valor: string;
  jefe: { nombre: string; cargo: string };
  funciones: string[];
  responsableInstitucional: { nombre: string; cargo: string };
}

export function generarActaInicio(d: DatosActaInicio): Promise<Buffer> {
  const e = emisorEmpresa(d.empresa.razonSocial, d.empresa.nit);
  return crearPdf({ titulo: `Acta de inicio de práctica ${d.consecutivo}`, autor: d.empresa.razonSocial, fecha: d.fecha }, (doc) => {
    let y = membrete(doc, e, 'Gestión del Talento Humano · Programa de prácticas', [
      ['Acta N.º', d.consecutivo],
      ['Fecha', fechaCorta(d.fecha)],
      ['Versión del formato', '04'],
    ]);
    doc.font('Helvetica-Bold').fontSize(13.5).fillColor(TINTA).text('ACTA DE INICIO DE PRÁCTICA', MARGEN, y + 2, { width: ANCHO_UTIL, align: 'center' });
    y = parrafo(doc,
      `En ${d.ciudad}, el ${fechaLarga(d.fecha)}, se reúnen el practicante, la organización y la institución de educación superior, con el fin de formalizar el inicio de la práctica en las condiciones que se relacionan a continuación.`,
      doc.y + 8, 8.5);
    y = tituloSeccion(doc, '1. Datos del practicante', y, e);
    y = tablaDatos(doc, [
      ['Nombre completo', d.estudiante.nombre],
      ['Documento de identidad', `${d.estudiante.tipoDocumento} ${d.estudiante.documento}`],
      ['Programa académico', d.programa],
    ], MARGEN, y, ANCHO_UTIL, 160, e);
    y = tituloSeccion(doc, '2. Datos de la organización', y + 9, e);
    y = tablaDatos(doc, [
      ['Razón social', d.empresa.razonSocial],
      ['NIT', nitConDv(d.empresa.nit)],
      ['Área / cargo', `${d.area} · ${d.cargo}`],
      ['Jefe inmediato', `${d.jefe.nombre} · ${d.jefe.cargo}`],
    ], MARGEN, y, ANCHO_UTIL, 160, e);
    y = tituloSeccion(doc, '3. Condiciones de la práctica', y + 9, e);
    const mitad = ANCHO_UTIL / 2;
    const yIzq = tablaDatos(doc, [
      ['Modalidad', d.modalidad],
      ['Fecha de inicio', fechaCorta(d.fechaInicio)],
      ['Fecha de finalización', fechaCorta(d.fechaFin)],
      ['Horario', d.horario],
    ], MARGEN, y, mitad - 4, 92, e);
    const yDer = tablaDatos(doc, [
      ['Remuneración', d.remuneracion],
      ['Valor mensual', d.valor],
      ['Afiliación a ARL a cargo de', d.responsableArl],
    ], MARGEN + mitad + 4, y, mitad - 4, 104, e);
    y = Math.max(yIzq, yDer);
    y = tituloSeccion(doc, '4. Funciones del practicante', y + 9, e);
    doc.font('Times-Roman').fontSize(9.5).fillColor(TINTA);
    d.funciones.forEach((f, i) => {
      doc.text(`${i + 1}.  ${f}`, MARGEN + 6, i === 0 ? y : doc.y + 1.5, { width: ANCHO_UTIL - 12 });
    });
    y = parrafo(doc,
      'Las partes declaran conocer el reglamento de prácticas, se comprometen a cumplir las condiciones aquí pactadas y a informar oportunamente cualquier novedad. Para constancia se firma en tres ejemplares del mismo tenor.',
      doc.y + 8, 8.5);
    const yFirma = Math.max(y + 16, 610);
    const ancho = (ANCHO_UTIL - 40) / 3;
    bloqueFirma(doc, `practicante-${d.estudiante.documento}`, MARGEN, yFirma, ancho, d.estudiante.nombre, 'Practicante');
    bloqueFirma(doc, `jefe-${d.jefe.nombre}`, MARGEN + ancho + 20, yFirma, ancho, d.jefe.nombre, `${d.jefe.cargo} · ${d.empresa.razonSocial}`);
    bloqueFirma(doc, `inst-${d.responsableInstitucional.nombre}`, MARGEN + 2 * (ancho + 20), yFirma, ancho, d.responsableInstitucional.nombre, d.responsableInstitucional.cargo);
    sello(doc, e, MARGEN + ancho + 20 + ancho * 0.9, yFirma - 2, [...lineasSello(d.empresa.razonSocial), `NIT ${nitConDv(d.empresa.nit)}`, 'TALENTO HUMANO'], d.consecutivo);
    pie(doc, e);
  });
}

export interface DatosPlanMejoramiento {
  codigo: string;
  fecha: string;
  estudiante: PersonaDocumento;
  programa: string;
  empresa: string;
  periodo: string;
  jefe: string;
  diagnostico: string;
  objetivo: string;
  acciones: [string, string, string, string][];
  /** Cronograma (actividad, semanas 1–8 marcadas). Ausente: el formato se entrega sin cronograma. */
  cronograma: { actividad: string; semanas: number[] }[] | null;
}

export function generarPlanMejoramiento(d: DatosPlanMejoramiento): Promise<Buffer> {
  const e = FORMATO_INSTITUCIONAL;
  return crearPdf({ titulo: 'Plan de mejoramiento de la práctica', autor: e.nombre, fecha: d.fecha }, (doc) => {
    let y = membrete(doc, e, 'Formato del proceso de prácticas', [
      ['Código', 'FP-PM'],
      ['Versión', '02'],
      ['Radicado', d.codigo],
      ['Fecha', fechaCorta(d.fecha)],
    ]);
    doc.font('Helvetica-Bold').fontSize(13.5).fillColor(TINTA).text('PLAN DE MEJORAMIENTO DE LA PRÁCTICA', MARGEN, y + 2, { width: ANCHO_UTIL, align: 'center' });
    y = tituloSeccion(doc, 'Datos generales', doc.y + 10, e);
    y = tablaDatos(doc, [
      ['Estudiante', `${d.estudiante.nombre} · ${d.estudiante.tipoDocumento} ${d.estudiante.documento}`],
      ['Programa', d.programa],
      ['Organización', d.empresa],
      ['Periodo académico', d.periodo],
    ], MARGEN, y, ANCHO_UTIL, 130, e);
    y = tituloSeccion(doc, '1. Diagnóstico', y + 10, e);
    y = parrafo(doc, d.diagnostico, y, 8.5);
    y = tituloSeccion(doc, '2. Objetivo', y + 2, e);
    y = parrafo(doc, d.objetivo, y, 8.5);
    y = tituloSeccion(doc, '3. Acciones de mejora', y + 2, e);
    y = tabla(doc, [
      { titulo: 'N.º', ancho: 28, alinear: 'center' }, { titulo: 'Acción', ancho: 210 }, { titulo: 'Indicador', ancho: 130 },
      { titulo: 'Meta', ancho: 70, alinear: 'center' }, { titulo: 'Responsable', ancho: 74 },
    ], d.acciones.map((a, i) => [String(i + 1), ...a]), MARGEN, y, e, 7.8);
    if (d.cronograma) {
      y = tituloSeccion(doc, '4. Cronograma de actividades', y + 12, e);
      const columnas: Columna[] = [{ titulo: 'Actividad', ancho: 232 }, ...Array.from({ length: 8 }, (_, i) => ({ titulo: `S${i + 1}`, ancho: 35, alinear: 'center' as const }))];
      y = tabla(doc, columnas, d.cronograma.map((c) => [c.actividad, ...Array.from({ length: 8 }, (_, i) => (c.semanas.includes(i + 1) ? 'X' : ''))]), MARGEN, y, e, 7.8);
    }
    const yFirma = Math.max(y + 22, 640);
    bloqueFirma(doc, `practicante-${d.estudiante.documento}`, MARGEN + 20, yFirma, 200, d.estudiante.nombre, 'Practicante');
    bloqueFirma(doc, `jefe-${d.jefe}`, MARGEN + ANCHO_UTIL - 220, yFirma, 200, d.jefe, 'Jefe inmediato');
    pie(doc, e);
  });
}

export interface DatosSeguimientoFinal {
  fecha: string;
  estudiante: PersonaDocumento;
  programa: string;
  empresa: { razonSocial: string; nit: string };
  jefe: { nombre: string; cargo: string };
  fechaInicio: string;
  fechaFin: string;
  horas: number;
  /** Calificación 1–5 por criterio. */
  calificaciones: number[];
  concepto: string;
  recomienda: boolean;
}

export const CRITERIOS_SEGUIMIENTO = [
  'Cumplimiento de las funciones asignadas',
  'Calidad del trabajo entregado',
  'Responsabilidad y puntualidad',
  'Iniciativa y proactividad',
  'Trabajo en equipo',
  'Comunicación oral y escrita',
  'Aplicación de conocimientos del programa',
  'Adaptación a la cultura organizacional',
];

export function generarSeguimientoFinal(d: DatosSeguimientoFinal): Promise<Buffer> {
  const e = FORMATO_INSTITUCIONAL;
  const organizacion = emisorEmpresa(d.empresa.razonSocial, d.empresa.nit);
  return crearPdf({ titulo: 'Formato seguimiento final de prácticas PSO-F012', autor: d.empresa.razonSocial, fecha: d.fecha }, (doc) => {
    let y = membrete(doc, e, 'Formato del proceso de prácticas', [
      ['Código', 'PSO-F012'],
      ['Versión', '03'],
      ['Fecha', fechaCorta(d.fecha)],
    ]);
    doc.font('Helvetica-Bold').fontSize(13.5).fillColor(TINTA).text('FORMATO SEGUIMIENTO FINAL DE PRÁCTICAS', MARGEN, y + 2, { width: ANCHO_UTIL, align: 'center' });
    doc.font('Helvetica').fontSize(8).fillColor(TINTA_SUAVE).text('Diligenciado por el jefe inmediato del practicante', MARGEN, doc.y + 2, { width: ANCHO_UTIL, align: 'center' });
    y = tituloSeccion(doc, 'Información general', doc.y + 10, e);
    y = tablaDatos(doc, [
      ['Practicante', `${d.estudiante.nombre} · ${d.estudiante.tipoDocumento} ${d.estudiante.documento}`],
      ['Programa', d.programa],
      ['Organización', `${d.empresa.razonSocial} · NIT ${nitConDv(d.empresa.nit)}`],
      ['Jefe inmediato', `${d.jefe.nombre} · ${d.jefe.cargo}`],
      ['Periodo de la práctica', `${fechaCorta(d.fechaInicio)} a ${fechaCorta(d.fechaFin)} · ${d.horas} horas`],
    ], MARGEN, y, ANCHO_UTIL, 130, e);
    y = tituloSeccion(doc, 'Evaluación del desempeño (1 = deficiente · 5 = excelente)', y + 10, e);
    const marca = (c: number, n: number) => (c === n ? 'X' : '');
    y = tabla(doc, [{ titulo: 'Criterio', ancho: 312 }, ...[1, 2, 3, 4, 5].map((n) => ({ titulo: String(n), ancho: 40, alinear: 'center' as const }))],
      CRITERIOS_SEGUIMIENTO.map((c, i) => [c, ...[1, 2, 3, 4, 5].map((n) => marca(d.calificaciones[i], n))]), MARGEN, y, e, 8);
    const promedio = d.calificaciones.reduce((s, c) => s + c, 0) / d.calificaciones.length;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(TINTA).text(`Promedio: ${promedio.toFixed(1).replace('.', ',')} / 5`, MARGEN, y + 6, { width: ANCHO_UTIL, align: 'right' });
    y = tituloSeccion(doc, 'Concepto del jefe inmediato', doc.y + 8, e);
    y = parrafo(doc, d.concepto, y, 8.5);
    doc.font('Helvetica').fontSize(8.5).fillColor(TINTA).text(`¿Recomendaría vincular al practicante en un proceso de selección?   ${d.recomienda ? '[X] Sí   [  ] No' : '[  ] Sí   [X] No'}`, MARGEN, y, { width: ANCHO_UTIL });
    const yFirma = Math.max(doc.y + 24, 630);
    bloqueFirma(doc, `jefe-${d.jefe.nombre}`, MARGEN + 20, yFirma, 200, d.jefe.nombre, `${d.jefe.cargo} · ${d.empresa.razonSocial}`);
    sello(doc, organizacion, MARGEN + 250, yFirma + 8, [...lineasSello(d.empresa.razonSocial), `NIT ${nitConDv(d.empresa.nit)}`, 'TALENTO HUMANO'], `seg-${d.estudiante.documento}`);
    bloqueFirma(doc, `practicante-${d.estudiante.documento}`, MARGEN + ANCHO_UTIL - 200, yFirma, 200, d.estudiante.nombre, 'Practicante');
    pie(doc, e);
  });
}

export interface DatosCertificacionFinal {
  consecutivo: string;
  fecha: string;
  ciudad: string;
  estudiante: PersonaDocumento;
  programa: string;
  empresa: { razonSocial: string; nit: string };
  area: string;
  cargo: string;
  fechaInicio: string;
  fechaFin: string;
  horasSemanales: number;
  firmante: { nombre: string; cargo: string };
}

export function generarCertificacionFinal(d: DatosCertificacionFinal): Promise<Buffer> {
  const e = emisorEmpresa(d.empresa.razonSocial, d.empresa.nit);
  return crearPdf({ titulo: `Certificación ${d.consecutivo}`, autor: d.empresa.razonSocial, fecha: d.fecha }, (doc) => {
    let y = membrete(doc, e, 'Dirección de Gestión del Talento Humano', [
      ['Referencia', d.consecutivo],
      ['Fecha', fechaCorta(d.fecha)],
    ]);
    doc.font('Times-Roman').fontSize(10.5).fillColor(TINTA).text(`${d.ciudad}, ${fechaLarga(d.fecha)}`, MARGEN, y + 14, { width: ANCHO_UTIL });
    doc.font('Times-Bold').fontSize(12).text(`LA DIRECCIÓN DE GESTIÓN DEL TALENTO HUMANO DE ${d.empresa.razonSocial.toUpperCase()}`, MARGEN + 30, doc.y + 34, { width: ANCHO_UTIL - 60, align: 'center' });
    doc.font('Times-Bold').fontSize(13).text('CERTIFICA:', MARGEN, doc.y + 18, { width: ANCHO_UTIL, align: 'center', characterSpacing: 1 });
    y = parrafo(doc,
      `Que ${d.estudiante.nombre.toUpperCase()}, identificado(a) con ${NOMBRE_TIPO_ID[d.estudiante.tipoDocumento]?.toLowerCase() ?? 'documento'} número ${d.estudiante.documento}, estudiante del programa ${d.programa}, realizó su práctica en esta organización, en el área de ${d.area}, desempeñándose como ${d.cargo}, durante el periodo comprendido entre el ${fechaLarga(d.fechaInicio)} y el ${fechaLarga(d.fechaFin)}, con una intensidad de ${d.horasSemanales} horas semanales.`,
      doc.y + 22, 10.5, { lineGap: 4 });
    y = parrafo(doc,
      'Durante su permanencia cumplió con las actividades establecidas en el plan de práctica acordado con la institución de educación superior.',
      y + 6, 10.5, { lineGap: 4 });
    y = parrafo(doc,
      `La presente certificación se expide a solicitud del interesado en ${d.ciudad}, el ${fechaLarga(d.fecha)}.`,
      y + 6, 10.5, { lineGap: 4 });
    doc.font('Times-Roman').fontSize(10.5).fillColor(TINTA).text('Atentamente,', MARGEN, y + 30);
    const yFirma = doc.y + 18;
    bloqueFirma(doc, `th-${d.firmante.nombre}`, MARGEN, yFirma, 210, d.firmante.nombre, `${d.firmante.cargo} · ${d.empresa.razonSocial}`);
    sello(doc, e, MARGEN + 270, yFirma + 18, [...lineasSello(d.empresa.razonSocial), `NIT ${nitConDv(d.empresa.nit)}`, 'TALENTO HUMANO'], d.consecutivo);
    doc.font('Helvetica').fontSize(7).fillColor(TINTA_SUAVE).text(`Verificación: talento.humano@${e.dominio} · Tel. ${e.telefono}`, MARGEN, yFirma + 90, { width: ANCHO_UTIL });
    pie(doc, e);
  });
}

// ── Escaneo degradado ───────────────────────────────────────────────────────────────────────────────────────────────

/** Rasteriza la primera página de un PDF (PNG). En la herramienta: pdf.js en su hilo (`PdfTrabajador.renderizar`). */
export type RenderizarPagina = (pdf: Buffer) => Promise<Buffer>;

type ModuloCanvas = typeof import('@napi-rs/canvas');
let moduloCanvas: ModuloCanvas | null = null;
const lienzo = (): ModuloCanvas => (moduloCanvas ??= createRequire(__filename)('@napi-rs/canvas') as ModuloCanvas);

/**
 * Versión «escaneada» de un documento: página rasterizada, leve inclinación, papel grisáceo, contraste bajo, ruido, una
 * zona más borrosa y compresión JPEG. Sigue siendo un PDF válido (una imagen por página, SIN capa de texto), apto para
 * probar el OCR y la revisión humana. Los metadatos conservan el carácter sintético.
 */
export async function degradarComoEscaneo(pdf: Buffer, semilla: string, renderizar: RenderizarPagina, meta: Metadatos): Promise<Buffer> {
  const { createCanvas, loadImage } = lienzo();
  const r = prng(`escaneo:${semilla}`);
  const imagen = await loadImage(await renderizar(pdf));
  const ancho = imagen.width;
  const alto = imagen.height;
  const c = createCanvas(ancho, alto);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e4e1d8';
  ctx.fillRect(0, 0, ancho, alto);
  ctx.save();
  ctx.translate(ancho / 2, alto / 2);
  ctx.rotate(((r() < 0.5 ? -1 : 1) * (0.9 + r() * 0.8) * Math.PI) / 180);
  ctx.filter = 'blur(1.15px) contrast(0.58) brightness(1.06) grayscale(0.7)';
  ctx.globalAlpha = 0.86;
  ctx.drawImage(imagen, -ancho / 2 + 6, -alto / 2 + 4);
  ctx.restore();
  // Zona media más borrosa (texto parcialmente ilegible).
  const yBorroso = Math.round(alto * (0.36 + r() * 0.12));
  const altoBorroso = Math.round(alto * 0.2);
  const recorte = createCanvas(ancho, altoBorroso);
  recorte.getContext('2d').drawImage(c, 0, yBorroso, ancho, altoBorroso, 0, 0, ancho, altoBorroso);
  ctx.save();
  ctx.filter = 'blur(2.4px)';
  ctx.drawImage(recorte, 0, yBorroso);
  ctx.restore();
  // Ruido y motas.
  const datos = ctx.getImageData(0, 0, ancho, alto);
  const px = datos.data;
  for (let i = 0; i < px.length; i += 4) {
    const ruido = (r() - 0.5) * 34;
    px[i] += ruido; px[i + 1] += ruido; px[i + 2] += ruido;
  }
  ctx.putImageData(datos, 0, 0);
  ctx.fillStyle = 'rgba(40,40,40,0.35)';
  for (let i = 0; i < 260; i += 1) ctx.fillRect(r() * ancho, r() * alto, 1 + r() * 2.2, 1 + r() * 2.2);
  // Sombra del borde del escáner.
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 0, Math.round(ancho * 0.012), alto);
  const jpeg = c.toBuffer('image/jpeg', 58);
  return crearPdf(meta, (doc) => {
    doc.image(jpeg, 0, 0, { width: ANCHO_PAGINA, height: ALTO_PAGINA });
  });
}

/** ¿El PDF lleva la marca sintética en sus metadatos? (se busca en los bytes: el diccionario Info no se comprime). */
export function tieneMarcaSintetica(pdf: Buffer): boolean {
  return pdf.subarray(0, 5).toString('latin1') === '%PDF-' && pdf.includes(MARCA_METADATOS, 0, 'latin1');
}

export const metadatosDe = (titulo: string, autor: string, fecha: Date | string): Metadatos => ({ titulo, autor, fecha });
