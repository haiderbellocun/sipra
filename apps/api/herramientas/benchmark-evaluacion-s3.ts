/* eslint-disable no-console */
/**
 * Benchmark de la COLA DE CONTENIDO de la evaluación S3 (P1 + P2, §7.40), 100 % LOCAL: el caso de uso real (lotes,
 * arriendo, métricas, extracción, clasificación, cifrado) con un repositorio y un «S3» EN MEMORIA y el lector local real
 * (pdf.js + Tesseract). Sin AWS, sin GCP, sin base de datos. Corpus SINTÉTICO (cédula y nombre inventados).
 *
 * Compara configuraciones del lector (un motor/hilo como el Job actual vs. pools) y exige que los resultados
 * FUNCIONALES (estado, formato, método, tipo, datos, identificación) sean idénticos a los del baseline.
 *
 * Uso: npm run benchmark:evaluacion-s3 --workspace=@sipra/api
 *   (opcional) COPIAS=3 (copias de cada tipo de documento), CONCURRENCIA=6, OCR_CONCURRENCIA=4, CONFIGS=actual,1x1,2x2,3x2,2x2l4,p3
 *   RONDAS=1 (repite la lista de configuraciones; las diferencias se comparan siempre contra la PRIMERA corrida)
 *   P3 (§7.40.2): CONFIGS=2x2,p3 RONDAS=3 compara P2 contra P2 + OCR adaptativo.
 *   P4/P5 (§7.40.3): CONFIGS=p3,p4,p4p5 RONDAS=3 compara lotes con barrera, cola continua y carril lento.
 * La máquina de desarrollo NO es Cloud Run (4 vCPU): las cifras sirven para comparar configuraciones entre sí.
 */
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { VERSION_EVALUADOR } from '../src/domain/contingencia-s3/evaluacion-s3';
import { LectorDocumentoLocalAdapter } from '../src/infrastructure/adapters/lectura-local/lector-documento-local.adapter';
import { EvaluadorContenidoS3 } from '../src/infrastructure/contingencia-s3/evaluador-contenido-s3';
import { DUENO, montarCola, vaciarCola } from '../test/soporte-evaluacion-s3-memoria';
import { LINEAS_EPS, imagenCertificado, pdfDigital, pdfEscaneado } from '../test/soporte-lectura-local';

const COPIAS = Number(process.env.COPIAS ?? 3);
const CONCURRENCIA = Number(process.env.CONCURRENCIA ?? 6);
const OCR_CONCURRENCIA = Number(process.env.OCR_CONCURRENCIA ?? 4);
const MAX_PAGINAS_OCR = 2;

interface Config {
  nombre: string; descripcion: string; ocr: number | null; pdf: number | null; factorLote: number; adaptativo?: boolean;
  colaContinua?: boolean; carrilLento?: { ms: number; max: number };
}
const TODAS: Config[] = [
  { nombre: 'actual', descripcion: 'lector sin pools (como el Job hoy: 1 motor Tesseract, 1 hilo pdf.js)', ocr: null, pdf: null, factorLote: 2 },
  { nombre: '1x1', descripcion: 'baseline A: pools OCR 1 / PDF 1', ocr: 1, pdf: 1, factorLote: 2 },
  { nombre: '2x2', descripcion: 'P2 B: pools OCR 2 / PDF 2', ocr: 2, pdf: 2, factorLote: 2 },
  { nombre: '3x2', descripcion: 'P2 C: pools OCR 3 / PDF 2', ocr: 3, pdf: 2, factorLote: 2 },
  { nombre: '2x2l4', descripcion: 'P2 B + lote = concurrencia × 4', ocr: 2, pdf: 2, factorLote: 4 },
  { nombre: 'p3', descripcion: 'P3: pools OCR 2 / PDF 2 + OCR adaptativo', ocr: 2, pdf: 2, factorLote: 2, adaptativo: true },
  { nombre: 'p4', descripcion: 'P4: P3 + cola continua (sin barrera de lote)', ocr: 2, pdf: 2, factorLote: 2, adaptativo: true, colaContinua: true },
  { nombre: 'p4p5', descripcion: 'P4 + P5: carril lento (CARRIL_LENTO_MS, máx. 2)', ocr: 2, pdf: 2, factorLote: 2, adaptativo: true, colaContinua: true,
    carrilLento: { ms: Number(process.env.CARRIL_LENTO_MS ?? 20_000), max: 2 } },
];
const RONDAS = Math.max(1, Number(process.env.RONDAS ?? 1));
const CONFIGS = (process.env.CONFIGS ?? TODAS.map((c) => c.nombre).join(',')).split(',').map((n) => TODAS.find((c) => c.nombre === n.trim())!).filter(Boolean);

const LINEAS_PAGINA_2 = ['Página 2 de 2', 'Observaciones: sin novedades', 'Documento generado electrónicamente', 'Fecha de expedición: 20/10/2026'];

async function corpus(): Promise<Array<{ tipo: string; nombre: string; extension: string; contenido: Buffer }>> {
  const pagina1 = await imagenCertificado();
  const pagina2 = await imagenCertificado(LINEAS_PAGINA_2);
  const base = [
    { tipo: 'pdf_digital', extension: 'pdf', contenido: await pdfDigital() },
    { tipo: 'pdf_escaneado_2p', extension: 'pdf', contenido: await pdfEscaneado([pagina1, pagina2]) },
    { tipo: 'pdf_escaneado_90', extension: 'pdf', contenido: await pdfEscaneado([await imagenCertificado(LINEAS_EPS, { grados: 90 })]) },
    { tipo: 'pdf_escaneado_180', extension: 'pdf', contenido: await pdfEscaneado([await imagenCertificado(LINEAS_EPS, { grados: 180 })]) },
    { tipo: 'pdf_escaneado_270', extension: 'pdf', contenido: await pdfEscaneado([await imagenCertificado(LINEAS_EPS, { grados: 270 })]) },
    { tipo: 'pdf_blanco', extension: 'pdf', contenido: await pdfEscaneado([await imagenCertificado([])]) },
    { tipo: 'jpeg', extension: 'jpg', contenido: await imagenCertificado(LINEAS_EPS, { jpeg: true }) },
    { tipo: 'png', extension: 'png', contenido: pagina1 },
    { tipo: 'corrupto', extension: 'pdf', contenido: Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >>\nbasura sin tabla xref\n%%EOF\n') },
  ];
  const docs: Array<{ tipo: string; nombre: string; extension: string; contenido: Buffer }> = [];
  for (let c = 0; c < COPIAS; c++) {
    for (const b of base) docs.push({ ...b, nombre: `${String(docs.length).padStart(3, '0')} certificado eps afiliacion ${b.tipo}.${b.extension}`, contenido: Buffer.from(b.contenido) });
  }
  return docs;
}

/**
 * CPU de TODO el proceso (hilo principal + hilos de pdf.js y Tesseract), en µs. En Windows `process.cpuUsage()` solo ve el
 * hilo principal (un hilo de trabajo ocupado 2 s marca ~0 s), así que se pide al sistema operativo; en Linux getrusage ya
 * incluye todos los hilos.
 */
function cpuProceso(): { user: number; system: number } {
  if (process.platform !== 'win32') return process.cpuUsage();
  const salida = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    `$p = Get-Process -Id ${process.pid}; "$($p.UserProcessorTime.TotalMilliseconds) $($p.PrivilegedProcessorTime.TotalMilliseconds)"`], { encoding: 'utf8' });
  const [u, s] = salida.trim().replace(/,/g, '.').split(/\s+/).map(Number);
  return { user: u * 1000, system: s * 1000 };
}

const pct = (v: number[], p: number): number => {
  const o = [...v].sort((a, b) => a - b);
  return o.length ? o[Math.min(o.length - 1, Math.max(0, Math.ceil((p / 100) * o.length) - 1))] : 0;
};

async function correr(cfg: Config, docs: Awaited<ReturnType<typeof corpus>>) {
  const lector = cfg.ocr === null ? new LectorDocumentoLocalAdapter()
    : new LectorDocumentoLocalAdapter(undefined, { ocrTrabajadores: cfg.ocr, pdfTrabajadores: cfg.pdf!, ocrAdaptativo: cfg.adaptativo === true });
  const evaluador = new EvaluadorContenidoS3(lector, { maxPaginasTexto: 10, maxPaginasOcr: MAX_PAGINAS_OCR, ocrConcurrentes: OCR_CONCURRENCIA });
  const lineas: string[] = [];
  const { uc, repo, cifrador, s3 } = montarCola(evaluador, {
    concurrencia: CONCURRENCIA, factorLote: cfg.factorLote, alMedir: (l) => lineas.push(l), metricasDetalle: true,
    colaContinua: cfg.colaContinua === true, carrilLento: cfg.carrilLento ?? null,
  });
  for (const d of docs) repo.agregar({ nombre: d.nombre, extension: d.extension, contenido: d.contenido });

  let rssMax = process.memoryUsage().rss;
  const muestreo = setInterval(() => { rssMax = Math.max(rssMax, process.memoryUsage().rss); }, 50);
  const cpu0 = cpuProceso();
  const t0 = performance.now();
  await vaciarCola(uc, repo);
  const ms = performance.now() - t0;
  const cpu1 = cpuProceso();
  const cpu = { user: cpu1.user - cpu0.user, system: cpu1.system - cpu0.system };
  clearInterval(muestreo);
  rssMax = Math.max(rssMax, process.memoryUsage().rss);
  await evaluador.cerrar();

  const porDoc = lineas.filter((l) => l.startsWith('metricas_s3_doc ')).map((l) => Object.fromEntries(l.split(' ').slice(1).map((kv) => kv.split('='))));
  const total = porDoc.map((d) => Number(d.total_ms));
  // Firma FUNCIONAL por documento (sin tiempos, sha ni cifrado aleatorio): lo que no puede cambiar.
  const firmas = new Map<string, string>();
  for (const o of repo.objetos.values()) {
    const r = repo.resultados.get(o.id);
    const pii = r?.piiCifrada ? JSON.stringify(cifrador.descifrar(r.piiCifrada)) : null;
    firmas.set(o.nombre, JSON.stringify(r ? {
      estado: r.estado, formato: r.formatoReal, mime: r.mime, metodo: r.lecturaMetodo, calidad: r.lecturaCalidad, paginas: r.paginas, leidas: r.paginasLeidas,
      caracteres: r.caracteres, confianza: r.confianzaOcr, error: r.errorCodigo, clasificacion: r.clasificacion, datos: r.datos, hmacs: r.identificacionesHmac,
      titular: r.titular, multiple: r.multiple, pii: pii ? createHash('sha256').update(pii).digest('hex') : null,
    } : { estado: o.estado }));
  }
  return {
    cfg, n: docs.length, ms, docsMin: (docs.length / ms) * 60_000, p50: pct(total, 50), p95: pct(total, 95), max: Math.max(...total),
    cpuUserS: cpu.user / 1e6, cpuSysS: cpu.system / 1e6, cpuNucleos: (cpu.user + cpu.system) / 1000 / ms, rssMaxMb: Math.round(rssMax / 1048576),
    ocrIntentos: porDoc.reduce((a, d) => a + Number(d.ocr_intentos), 0), paginasOcr: porDoc.reduce((a, d) => a + Number(d.paginas_ocr), 0),
    ocrRotaciones: porDoc.reduce((a, d) => a + Number(d.ocr_rotaciones), 0), ocrEvitadas: porDoc.reduce((a, d) => a + Number(d.ocr_rotaciones_evitadas), 0),
    ocrSondeos: porDoc.reduce((a, d) => a + Number(d.ocr_pruebas_reducidas), 0), ocrReutilizada: porDoc.reduce((a, d) => a + Number(d.ocr_orientacion_reutilizada), 0),
    ocrMs: porDoc.reduce((a, d) => a + Number(d.ocr_ms), 0),
    estados: repo.estados(), listados: s3.listados, firmas, lotes: lineas.filter((l) => l.startsWith('metricas_s3 ')),
  };
}

async function main(): Promise<void> {
  console.log(`benchmark evaluación S3 · ${cpus().length} CPU lógicas · node ${process.version} · VERSION_EVALUADOR=${VERSION_EVALUADOR}`);
  console.log(`corpus: 9 tipos × ${COPIAS} copias · concurrencia=${CONCURRENCIA} ocr_concurrencia=${OCR_CONCURRENCIA} ocr_max_paginas=${MAX_PAGINAS_OCR} · dueño=${DUENO}`);
  const docs = await corpus();
  // Calentamiento (carga de pdf.js, WASM de Tesseract, modelo de idioma): no se mide.
  await correr({ nombre: 'calentamiento', descripcion: '', ocr: 1, pdf: 1, factorLote: 2 }, docs.slice(0, 9));

  const resultados = [];
  for (let ronda = 1; ronda <= RONDAS; ronda++) {
    for (const cfg of CONFIGS) {
      const r = { ...(await correr(cfg, docs)), ronda };
      resultados.push(r);
      console.log(`  r${ronda} ${cfg.nombre.padEnd(6)} ${r.docsMin.toFixed(1).padStart(6)} docs/min · ${(r.ms / 1000).toFixed(1)} s · p50 ${r.p50} ms · p95 ${r.p95} ms · max ${r.max} ms`
        + ` · CPU user ${r.cpuUserS.toFixed(1)} s sys ${r.cpuSysS.toFixed(1)} s (${r.cpuNucleos.toFixed(2)} núcleos) · RSS máx ${r.rssMaxMb} MB`
        + ` · OCR ${r.ocrIntentos} intentos / ${r.paginasOcr} páginas, ${r.ocrRotaciones} giros, ${r.ocrEvitadas} evitados, ${r.ocrSondeos} sondeos,`
        + ` ${r.ocrReutilizada} reutilizada, ocr_ms ${r.ocrMs} · ${JSON.stringify(r.estados)} · list=${r.listados}`);
    }
  }
  const base = resultados[0];
  console.log('\nronda config  descripción                                                     docs/min  factor  p50_ms  p95_ms  max_ms  cpu_user_s  cpu_sys_s  núcleos  rss_max_mb  ocr/doc  pág_ocr  difs');
  for (const r of resultados) {
    const difs = [...base.firmas.keys()].filter((k) => base.firmas.get(k) !== r.firmas.get(k));
    console.log([
      `r${r.ronda}`.padEnd(5), r.cfg.nombre.padEnd(7), r.cfg.descripcion.padEnd(63), r.docsMin.toFixed(1).padStart(8), (r.docsMin / base.docsMin).toFixed(2).padStart(7),
      String(r.p50).padStart(7), String(r.p95).padStart(7), String(r.max).padStart(7), r.cpuUserS.toFixed(1).padStart(11), r.cpuSysS.toFixed(1).padStart(10),
      r.cpuNucleos.toFixed(2).padStart(8), String(r.rssMaxMb).padStart(11), (r.ocrIntentos / r.n).toFixed(2).padStart(8), String(r.paginasOcr).padStart(8),
      String(difs.length).padStart(5),
    ].join(' '));
    for (const k of difs) console.log(`    DIFERENCIA ${k.slice(0, 3)} (${k.split(' ').pop()}): base=${base.firmas.get(k)} · ${r.cfg.nombre}=${r.firmas.get(k)}`);
  }
  const tipos = [...base.firmas.entries()].slice(0, 9).map(([k, v]) => `${k.split(' ').pop()} → ${JSON.parse(v).estado}/${JSON.parse(v).metodo ?? '-'}/${JSON.parse(v).clasificacion?.tipo ?? '-'}/ids=${(JSON.parse(v).hmacs ?? []).length}`);
  console.log(`\nresultado funcional del baseline por tipo: ${tipos.join(' · ')}`);
  console.log(`\nlínea por lote de ejemplo (${base.cfg.nombre}): ${base.lotes[0]}`);
  console.log('\npromedio por configuración: docs/min · p50 · p95 · max · RSS máx · intentos (por doc) · giros · evitados · sondeos · reutilizada · ocr_ms');
  for (const cfg of CONFIGS) {
    const rs = resultados.filter((r) => r.cfg === cfg);
    const prom = (f: (r: (typeof rs)[number]) => number): number => rs.reduce((a, r) => a + f(r), 0) / rs.length;
    console.log(`  ${cfg.nombre.padEnd(6)} ${prom((r) => r.docsMin).toFixed(1)} · ${Math.round(prom((r) => r.p50))} · ${Math.round(prom((r) => r.p95))} · ${Math.round(prom((r) => r.max))}`
      + ` · ${Math.max(...rs.map((r) => r.rssMaxMb))} MB · ${prom((r) => r.ocrIntentos).toFixed(1)} (${(prom((r) => r.ocrIntentos) / docs.length).toFixed(2)})`
      + ` · ${prom((r) => r.ocrRotaciones).toFixed(1)} · ${prom((r) => r.ocrEvitadas).toFixed(1)} · ${prom((r) => r.ocrSondeos).toFixed(1)} · ${prom((r) => r.ocrReutilizada).toFixed(1)}`
      + ` · ${Math.round(prom((r) => r.ocrMs))}`);
  }
  const total = resultados.reduce((a, r) => a + [...base.firmas.keys()].filter((k) => base.firmas.get(k) !== r.firmas.get(k)).length, 0);
  console.log(total === 0 ? '\nEQUIVALENCIA FUNCIONAL: 100 % idéntica al baseline en todas las configuraciones' : `\nEQUIVALENCIA FUNCIONAL: ${total} diferencia(s)`);
  process.exitCode = total === 0 ? 0 : 1;
}

main().catch((e: Error) => {
  console.error(`ERROR ${e.name}: ${e.message}`);
  process.exit(1);
});
