import { readFileSync } from 'fs';
import { join } from 'path';
import { ErrorContingenciaS3 } from '../src/domain/contingencia-s3/clave-contingencia';
import { lineaMetricasCola } from '../src/domain/contingencia-s3/metricas-lectura-s3';
import type { EvaluadorContenidoPort, LecturaContenido, MedicionLectura } from '../src/domain/ports/out/evaluacion-s3.port';
import { EntradaTrabajadorInvalida, interpretarEntrada } from '../src/infrastructure/contingencia-s3/entrada-trabajador-s3';
import { TrabajadorEvaluacionS3 } from '../src/infrastructure/contingencia-s3/trabajador-evaluacion-s3';
import { DUENO, ejecucionEvaluando, montarCola, vaciarCola } from './soporte-evaluacion-s3-memoria';
import { LINEAS_EPS } from './soporte-lectura-local';

/**
 * P4 (cola continua) y P5 (carril lento), §7.40.3. Todo en memoria, con datos SINTÉTICOS: sin base, sin AWS, sin red.
 * Cada documento se identifica por su contenido («%PDF-sintetico-<n>») y su comportamiento lo fija la prueba.
 */

const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const TEXTO_EPS = LINEAS_EPS.join('\n');

interface Control {
  /** ms de lectura por documento (por número); por defecto `demoraMs`. */
  demora?: (n: number) => number;
  /** Promesa que retiene la lectura del documento n (documento «lento» controlado por la prueba). */
  retener?: (n: number) => Promise<void> | null;
  /** La lectura del documento n lanza (error recuperable LECTURA_LOCAL) en su intento k. */
  falla?: (n: number, intento: number) => boolean;
}

/** Evaluador falso con cuenta de documentos en proceso, para medir concurrencia real. */
function evaluador(c: Control = {}) {
  const intentos = new Map<number, number>();
  const ev = {
    enCurso: 0,
    maxEnCurso: 0,
    lecturas: 0,
    async leer(contenido: Buffer, _e: string | null, m?: MedicionLectura): Promise<LecturaContenido> {
      const n = Number(/sintetico-(\d+)/.exec(contenido.toString())![1]);
      const k = (intentos.get(n) ?? 0) + 1;
      intentos.set(n, k);
      ev.lecturas += 1;
      ev.enCurso += 1;
      ev.maxEnCurso = Math.max(ev.maxEnCurso, ev.enCurso);
      try {
        const retenida = c.retener?.(n);
        if (retenida) await retenida;
        await espera(c.demora?.(n) ?? 5);
        if (c.falla?.(n, k)) throw new Error('falla sintética');
        if (m) Object.assign(m, { ocrMs: 10, paginasOcr: 1, ocrIntentos: 1 });
        return {
          estado: 'leido', formatoReal: 'pdf', mime: 'application/pdf', metodo: 'ocr', calidad: 'media', paginas: 1, paginasLeidas: 1, confianzaOcr: 0.8,
          texto: `${TEXTO_EPS}\nREF ${n}`, motivo: null,
        };
      } finally {
        ev.enCurso -= 1;
      }
    },
    async cerrar() { /* sin recursos */ },
  };
  return ev;
}

function cola(n: number, ev: EvaluadorContenidoPort, c: Parameters<typeof montarCola>[1] = {}) {
  const m = montarCola(ev, { colaContinua: true, renovarArriendoMs: 1000, controlMs: 1000, ...c });
  for (let i = 0; i < n; i++) m.repo.agregar({ nombre: `doc-${i}.pdf`, extension: 'pdf', contenido: Buffer.from(`%PDF-sintetico-${i}`) });
  return m;
}

/** Firma funcional por nombre (sin tiempos, sha ni cifrado aleatorio). */
function firmas(repo: ReturnType<typeof montarCola>['repo']): Record<string, string> {
  const r: Record<string, string> = {};
  for (const o of repo.objetos.values()) {
    const x = repo.resultados.get(o.id);
    r[o.nombre] = JSON.stringify(x ? { estado: x.estado, metodo: x.lecturaMetodo, clasificacion: x.clasificacion, datos: x.datos, hmacs: x.identificacionesHmac,
      titular: x.titular, multiple: x.multiple, error: x.errorCodigo } : { estado: o.estado });
  }
  return r;
}

const unaVez = (repo: ReturnType<typeof montarCola>['repo']): boolean => [...repo.vecesContado.values()].every((v) => v === 1);

describe('P4 · cola continua: equivalencia funcional', () => {
  it('mismo corpus por lotes (P3) y por cola continua (P4): resultados idénticos, cada documento contado una vez y sin listar S3', async () => {
    const p3 = montarCola(evaluador({ demora: (n) => (n % 5) * 3 }), { concurrencia: 3 });
    const p4 = cola(0, evaluador({ demora: (n) => (n % 5) * 3 }), { concurrencia: 3, persistirCada: 2 });
    for (let i = 0; i < 23; i++) {
      p3.repo.agregar({ nombre: `doc-${i}.pdf`, extension: 'pdf', contenido: Buffer.from(`%PDF-sintetico-${i}`) });
      p4.repo.agregar({ nombre: `doc-${i}.pdf`, extension: 'pdf', contenido: Buffer.from(`%PDF-sintetico-${i}`) });
    }
    await vaciarCola(p3.uc, p3.repo);
    await vaciarCola(p4.uc, p4.repo);
    expect(p4.repo.estados()).toEqual({ procesado: 23 });
    expect(firmas(p4.repo)).toEqual(firmas(p3.repo));
    expect(unaVez(p4.repo)).toBe(true);
    expect(p4.repo.vecesContado.size).toBe(23);
    expect(p4.s3.listados).toBe(0);
    expect(p4.s3.aperturas).toBe(23);
    const evaluados = p4.repo.registros.reduce((a, r) => a + r.metricas.evaluados, 0);
    expect(evaluados).toBe(23);
  });

  it('apagada (por defecto) el paso es el de lotes con barrera: toma concurrencia × factor y registra con registrarEvaluaciones', async () => {
    const m = montarCola(evaluador(), { concurrencia: 2 });
    for (let i = 0; i < 3; i++) m.repo.agregar({ nombre: `doc-${i}.pdf`, extension: 'pdf', contenido: Buffer.from(`%PDF-sintetico-${i}`) });
    await m.uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    expect(m.repo.tomados).toEqual([4]);
    expect(m.repo.microLotes).toHaveLength(0);
    expect(m.repo.registros).toHaveLength(1);
  });
});

describe('P4 · sin barrera', () => {
  it('un documento lento NO frena a los demás: mientras sigue en proceso, los otros espacios procesan toda la cola', async () => {
    let soltar: () => void = () => undefined;
    const lento = new Promise<void>((r) => { soltar = r; });
    const ev = evaluador({ retener: (n) => (n === 0 ? lento : null) });
    const { uc, repo } = cola(30, ev, { concurrencia: 3, factorLote: 2, persistirCada: 3, persistirMs: 20 });
    const paso = uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    for (let i = 0; i < 200 && (repo.estados().procesado ?? 0) < 29; i++) await espera(10);
    // Con lotes de 6 solo habrían terminado 5 mientras el documento 0 sigue retenido.
    expect(repo.estados()).toEqual({ procesado: 29, leyendo: 1 });
    soltar();
    expect(await paso).toBe('continuar');
    expect(repo.estados()).toEqual({ procesado: 30 });
    expect(unaVez(repo)).toBe(true);
  });

  it('nunca más de C documentos en proceso ni más de C × factor «leyendo» (en proceso + en espera + sin persistir); un único escritor', async () => {
    const ev = evaluador({ demora: (n) => 2 + (n % 4) * 4 });
    const { uc, repo } = cola(40, ev, { concurrencia: 4, factorLote: 2, persistirCada: 3, persistirMs: 15 });
    let leyendoMax = 0;
    const tomar = repo.tomarDocumentos.bind(repo);
    repo.tomarDocumentos = async (e, n) => {
      const r = await tomar(e, n);
      leyendoMax = Math.max(leyendoMax, repo.estados().leyendo ?? 0);
      return r;
    };
    let escribiendo = 0;
    let escritoresMax = 0;
    const registrar = repo.registrarMicroLote.bind(repo);
    repo.registrarMicroLote = async (...a: Parameters<typeof registrar>) => {
      escribiendo += 1;
      escritoresMax = Math.max(escritoresMax, escribiendo);
      await espera(8);
      try { return await registrar(...a); } finally { escribiendo -= 1; }
    };
    await vaciarCola(uc, repo);
    expect(repo.estados()).toEqual({ procesado: 40 });
    expect(ev.maxEnCurso).toBeLessThanOrEqual(4);
    expect(ev.maxEnCurso).toBe(4);
    expect(leyendoMax).toBeLessThanOrEqual(8);
    expect(escritoresMax).toBe(1);
    expect(unaVez(repo)).toBe(true);
  });

  it('NUNCA recupera «leyendo» con documentos en proceso: el cierre de la cola llega en un paso sin nada en vuelo', async () => {
    const ev = evaluador({ demora: (n) => (n === 2 ? 60 : 3) });
    const { uc, repo } = cola(9, ev, { concurrencia: 3, persistirCada: 2, persistirMs: 10 });
    const enCursoAlRecuperar: number[] = [];
    const recuperar = repo.recuperarLecturasInterrumpidas.bind(repo);
    repo.recuperarLecturasInterrumpidas = async () => { enCursoAlRecuperar.push(ev.enCurso + (repo.estados().leyendo ?? 0)); return recuperar(); };
    // Fuerza el camino «quedan pendientes» de cerrarCola: un documento que otro proceso dejó «leyendo».
    const huerfano = repo.agregar({ nombre: 'huerfano.pdf', extension: 'pdf', contenido: Buffer.from('%PDF-sintetico-99') });
    huerfano.estado = 'leyendo';
    await vaciarCola(uc, repo);
    expect(enCursoAlRecuperar.length).toBeGreaterThan(0);
    // La única «leyendo» al recuperar es la huérfana; nunca uno de los documentos en proceso de este proceso.
    expect(enCursoAlRecuperar.every((x) => x <= 1)).toBe(true);
    expect(ev.enCurso).toBe(0);
    expect(repo.estados()).toEqual({ procesado: 10 });
    expect(unaVez(repo)).toBe(true);
  });
});

describe('P4 · micro-lotes', () => {
  it('se vacía al juntar K resultados', async () => {
    const { uc, repo } = cola(12, evaluador({ demora: () => 15 }), { concurrencia: 1, factorLote: 4, persistirCada: 3, persistirMs: 60_000 });
    await vaciarCola(uc, repo);
    expect(repo.microLotes.map((m) => m.resultados)).toEqual([3, 3, 3, 3]);
  });

  it('o cuando el resultado más viejo cumple T, aunque no se junten K', async () => {
    const { uc, repo } = cola(4, evaluador({ demora: () => 40 }), { concurrencia: 1, persistirCada: 48, persistirMs: 10 });
    await vaciarCola(uc, repo);
    expect(repo.microLotes.length).toBeGreaterThanOrEqual(3);
    expect(repo.estados()).toEqual({ procesado: 4 });
  });

  it('el adaptador PostgreSQL solo toca documentos «leyendo» de la ejecución, en UNA transacción con control de arriendo', () => {
    const fuente = readFileSync(join(__dirname, '../src/infrastructure/adapters/persistence/postgres/evaluacion-s3.adapter.ts'), 'utf8');
    const micro = fuente.slice(fuente.indexOf('async registrarMicroLote('), fuente.indexOf('private async actualizarObjetosEvaluados('));
    expect(micro).toContain('this.ds.transaction(');
    expect(micro).toContain('lease_dueno = $2 FOR UPDATE');
    expect(micro).toContain('this.actualizarObjetosEvaluados(m, rs, true, id)');
    expect(micro.match(/estado_proceso = 'leyendo'/g)).toHaveLength(2);
    expect(micro.match(/throw new RegistroContinuoInconsistente\(\)/g)).toHaveLength(2);
    expect(fuente).toContain("AND o.estado_proceso = 'leyendo' AND o.ultima_ejecucion_id = $24");
  });

  it('un micro-lote con un documento que ya no está «leyendo» se revierte entero (no se cuenta dos veces)', async () => {
    const { repo } = cola(2, evaluador());
    const [a, b] = await repo.tomarDocumentos('x', 2);
    repo.objetos.get(b.id)!.estado = 'pendiente_contenido'; // otro proceso lo recuperó
    const r = { objetoId: a.id, carpetaId: a.carpetaId, estado: 'procesado', identificacionesHmac: [] } as never;
    const r2 = { objetoId: b.id, carpetaId: b.carpetaId, estado: 'procesado', identificacionesHmac: [] } as never;
    await expect(repo.registrarMicroLote('x', DUENO, { resultados: [r, r2], devolver: [], reintentar: [] }, {} as never, {})).rejects.toThrow('ya no están «leyendo»');
    expect(repo.vecesContado.size).toBe(0);
  });
});

describe('P4 · arriendo, cierre y errores', () => {
  it('arriendo perdido: no toma más, no escribe NADA y lo tomado queda «leyendo»', async () => {
    const ev = evaluador({ demora: () => 30 });
    const { uc, repo } = cola(10, ev, { concurrencia: 2, renovarArriendoMs: 10, persistirCada: 48, persistirMs: 60_000 });
    setTimeout(() => { repo.dueno = 'otro-proceso'; }, 15);
    expect(await uc.ejecutarPaso(ejecucionEvaluando(), DUENO)).toBe('detenido');
    expect(repo.registros).toHaveLength(0);
    expect(repo.microLotes).toHaveLength(0);
    expect(repo.estados().procesado ?? 0).toBe(0);
    expect(ev.lecturas).toBeLessThan(10);
  });

  it('SIGTERM: deja de tomar, persiste YA lo calculado y lo tomado sin empezar; lo en proceso queda «leyendo»', async () => {
    let soltar: () => void = () => undefined;
    const lento = new Promise<void>((r) => { soltar = r; });
    const ev = evaluador({ retener: (n) => (n === 0 ? lento : null) });
    const { uc, repo } = cola(20, ev, { concurrencia: 2, factorLote: 4, persistirCada: 48, persistirMs: 60_000 });
    const paso = uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    for (let i = 0; i < 100 && (repo.estados().leyendo ?? 0) > 0 && ev.lecturas < 5; i++) await espera(5);
    uc.solicitarDetencion();
    const t = Date.now();
    expect(await paso).toBe('detenido');
    expect(Date.now() - t).toBeLessThan(500); // no espera al documento retenido
    const e = repo.estados();
    expect(e.leyendo).toBe(1); // solo el que sigue en proceso
    expect(e.procesado).toBeGreaterThanOrEqual(4);
    expect(e.procesado + e.leyendo + (e.pendiente_contenido ?? 0)).toBe(20);
    // Los devueltos sin empezar conservan su cuenta de intentos (no se cuenta un intento que no ocurrió).
    for (const o of repo.objetos.values()) if (o.estado === 'pendiente_contenido') expect(o.intentos).toBe(0);
    expect(unaVez(repo)).toBe(true);
    // Si el documento retenido termina después del cierre, no se escribe.
    const registros = repo.registros.length;
    soltar();
    await espera(30);
    expect(repo.registros).toHaveLength(registros);
  });

  it('pausa o cancelación solicitadas: no toma más, termina lo en proceso, devuelve lo tomado sin empezar y sigue el flujo normal', async () => {
    const ev = evaluador({ demora: () => 10 });
    const { uc, repo } = cola(30, ev, { concurrencia: 2, factorLote: 4, controlMs: 25 });
    setTimeout(() => { repo.control = { pausaSolicitada: true }; }, 30);
    expect(await uc.ejecutarPaso(ejecucionEvaluando(), DUENO)).toBe('continuar');
    const e = repo.estados();
    expect(e.leyendo).toBeUndefined();
    expect(e.procesado).toBeGreaterThan(0);
    expect(e.procesado + (e.pendiente_contenido ?? 0)).toBe(30);
    expect(unaVez(repo)).toBe(true);
  });

  it('S3 no disponible: no toma más, devuelve el documento sin contar el intento, persiste el resto y deja la ejecución en error', async () => {
    const ev = evaluador({ demora: () => 5 });
    const { uc, repo, s3 } = cola(12, ev, { concurrencia: 2 });
    const abrir = s3.abrir.bind(s3);
    s3.abrir = async (clave: string) => {
      if (clave.endsWith('doc-3.pdf')) throw new ErrorContingenciaS3('error_aws', { codigoAws: 'SlowDown' });
      return abrir(clave);
    };
    expect(await uc.ejecutarPaso(ejecucionEvaluando(), DUENO)).toBe('detenido');
    expect(repo.guardados.some((g) => g.cambios.estado === 'error' && g.cambios.errorCodigo === 's3_error_aws_SlowDown')).toBe(true);
    const e = repo.estados();
    expect(e.leyendo).toBeUndefined();
    const d3 = [...repo.objetos.values()].find((o) => o.nombre === 'doc-3.pdf')!;
    expect(d3).toMatchObject({ estado: 'pendiente_contenido', intentos: 0 });
    expect(unaVez(repo)).toBe(true);
  });

  it('error recuperable: vuelve a la cola conservando sus intentos y termina procesado una sola vez', async () => {
    const ev = evaluador({ falla: (n, k) => n === 1 && k === 1 });
    const { uc, repo } = cola(4, ev, { concurrencia: 2, persistirCada: 1 });
    await vaciarCola(uc, repo);
    expect(repo.estados()).toEqual({ procesado: 4 });
    expect([...repo.objetos.values()].find((o) => o.nombre === 'doc-1.pdf')!.intentos).toBe(2);
    expect(repo.microLotes.some((m) => m.reintentar === 1)).toBe(true);
    expect(unaVez(repo)).toBe(true);
  });

  it('memoria sobre el máximo: un solo documento en proceso (la misma regla de los lotes)', async () => {
    const ev = evaluador({ demora: () => 5 });
    const { uc, repo } = cola(8, ev, { concurrencia: 4, memoriaMaxMb: 50 });
    await vaciarCola(uc, repo);
    expect(ev.maxEnCurso).toBe(1);
    expect(repo.estados()).toEqual({ procesado: 8 });
  });

  it('el trabajador propaga el cierre ordenado al caso de uso', () => {
    const uc = { solicitarDetencion: jest.fn() };
    const t = new TrabajadorEvaluacionS3({} as never, uc as never, { habilitado: false, segundosArriendo: 120, bucket: 'b' });
    t.detener();
    expect(uc.solicitarDetencion).toHaveBeenCalledTimes(1);
  });
});

describe('P5 · carril lento', () => {
  const retenidos = (ns: number[]) => {
    const sueltos: Array<() => void> = [];
    const p = new Map(ns.map((n) => [n, new Promise<void>((r) => sueltos.push(r))]));
    return { retener: (n: number) => p.get(n) ?? null, soltar: () => sueltos.forEach((s) => s()) };
  };

  it('el documento lento no se cancela: pasa al carril lento, libera su espacio y su resultado es el mismo', async () => {
    const r = retenidos([0]);
    const ev = evaluador({ retener: r.retener, demora: () => 15 });
    const { uc, repo } = cola(12, ev, { concurrencia: 2, carrilLento: { ms: 30, max: 1 }, persistirMs: 20 });
    const paso = uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    for (let i = 0; i < 200 && (repo.estados().procesado ?? 0) < 11; i++) await espera(10);
    expect(ev.maxEnCurso).toBe(3); // 2 espacios normales + 1 en el carril lento
    r.soltar();
    expect(await paso).toBe('continuar');
    expect(repo.estados()).toEqual({ procesado: 12 });
    const sinP5 = cola(12, evaluador({ demora: () => 15 }), { concurrencia: 2 });
    await vaciarCola(sinP5.uc, sinP5.repo);
    expect(firmas(repo)).toEqual(firmas(sinP5.repo));
    expect(unaVez(repo)).toBe(true);
  });

  it('respeta el máximo de lentos: con 3 retenidos y máximo 1, nunca más de C + 1 en proceso', async () => {
    const r = retenidos([0, 1, 2]);
    const ev = evaluador({ retener: r.retener, demora: () => 5 });
    const { uc, repo } = cola(10, ev, { concurrencia: 2, carrilLento: { ms: 20, max: 1 } });
    const paso = uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    await espera(150);
    expect(ev.maxEnCurso).toBe(3);
    r.soltar();
    await paso;
    await vaciarCola(uc, repo);
    expect(repo.estados()).toEqual({ procesado: 10 });
    expect(ev.maxEnCurso).toBeLessThanOrEqual(3);
  });

  it('sin P5 el mismo escenario se queda en C documentos en proceso', async () => {
    const r = retenidos([0]);
    const ev = evaluador({ retener: r.retener, demora: () => 5 });
    const { uc, repo } = cola(6, ev, { concurrencia: 2 });
    const paso = uc.ejecutarPaso(ejecucionEvaluando(), DUENO);
    await espera(100);
    expect(ev.maxEnCurso).toBe(2);
    r.soltar();
    await paso;
    await vaciarCola(uc, repo);
    expect(repo.estados()).toEqual({ procesado: 6 });
  });

  it('métrica de la cola: solo cantidades y milisegundos', () => {
    expect(lineaMetricasCola({ enProceso: 2, enCarrilLento: 1, enEspera: 3, ociosoMs: 12.6, promovidosLentos: 1, vaciados: 4 }))
      .toBe('metricas_s3_cola en_proceso=2 carril_lento=1 en_espera=3 ocioso_ms=13 promovidos_lentos=1 vaciados=4');
  });
});

describe('P4/P5 · configuración del trabajador', () => {
  const base = { SIPRA_AMBIENTE: 'dev', DB_HOST: 'localhost' };
  it('apagados de fábrica, con K = 6 y T = 10 s', () => {
    expect(interpretarEntrada(['estado'], base)).toMatchObject({ colaContinua: false, persistirCada: 6, persistirMs: 10_000, carrilLento: null });
  });
  it('se encienden solo con «true» exacto; el carril lento exige la cola continua', () => {
    expect(interpretarEntrada(['estado'], { ...base, CONTINGENCIA_S3_COLA_CONTINUA: 'true', CONTINGENCIA_S3_CARRIL_LENTO: 'true',
      CONTINGENCIA_S3_CARRIL_LENTO_MS: '45000', CONTINGENCIA_S3_CARRIL_LENTO_MAX: '3', CONTINGENCIA_S3_PERSISTIR_CADA: '4' }))
      .toMatchObject({ colaContinua: true, persistirCada: 4, carrilLento: { ms: 45_000, max: 3 } });
    expect(() => interpretarEntrada(['estado'], { ...base, CONTINGENCIA_S3_CARRIL_LENTO: 'true' })).toThrow(EntradaTrabajadorInvalida);
    expect(() => interpretarEntrada(['estado'], { ...base, CONTINGENCIA_S3_COLA_CONTINUA: 'si' })).toThrow(EntradaTrabajadorInvalida);
    expect(() => interpretarEntrada(['estado'], { ...base, CONTINGENCIA_S3_COLA_CONTINUA: 'true', CONTINGENCIA_S3_CARRIL_LENTO: 'true',
      CONTINGENCIA_S3_CARRIL_LENTO_MAX: '9' })).toThrow(EntradaTrabajadorInvalida);
    expect(() => interpretarEntrada(['estado'], { ...base, CONTINGENCIA_S3_PERSISTIR_MS: '10' })).toThrow(EntradaTrabajadorInvalida);
  });
});
