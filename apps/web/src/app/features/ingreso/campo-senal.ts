/**
 * Campo de señal del login: geometría determinista y reacción al puntero.
 * Funciones PURAS (sin DOM ni Angular) para que sean verificables en pruebas.
 *
 * Las medidas salen del frame aprobado de Figma (F5/F6 · Login, 1440 × 1024, nodo 32:978), leído con
 * el MCP: documento en (430, 330) de 250 × 330 girado 7° en sentido horario desde su esquina superior
 * izquierda; 34 curvas que nacen en el borde izquierdo (y = 60 + 29·i) y convergen en x = 560; rail de
 * señal en y = 502 de x = 560 a 930 con cinco nodos de 16 px cada 76 px (el primero en x = 620); 90
 * partículas de 3 px repartidas SOBRE las curvas. Coordenadas en unidades del `viewBox`.
 */

export const ANCHO_VB = 1440;
export const ALTO_VB = 1024;
export const SEMILLA_CAMPO = 0x51a7a;

/** Documento (hoja): esquina superior izquierda ya girada (x, y), tamaño y giro horario en grados. */
export const DOC = { x: 430, y: 330, ancho: 250, alto: 330, giro: 7 } as const;
/** Rail de salida: cinco nodos (tres aprobados, dos pendientes), de 16 px de diámetro. */
export const RAIL = {
  y: 502, x0: 560, x1: 930, radio: 8,
  nodos: [
    { x: 620, aprobado: true }, { x: 696, aprobado: true }, { x: 772, aprobado: true },
    { x: 848, aprobado: false }, { x: 924, aprobado: false },
  ],
} as const;

export const NUM_CURVAS = 34;
/** Convergencia de las curvas (Figma: x = 560, y = 500 ± 4.2·k). */
export const CONVERGENCIA = { x: 560, y: 500 } as const;

export type CapaNodo = 0 | 1 | 2; // 0 lejos · 1 medio · 2 cerca

export interface NodoCampo {
  id: number; x: number; y: number; r: number; capa: CapaNodo;
  /** Amplitud de deriva (unidades) por eje. */
  dx: number; dy: number;
  /** Duración del ciclo (s) y retraso NEGATIVO (s): desfasa cada nodo. */
  dur: number; retraso: number;
  opacidad: number;
  /** Curva sobre la que nació la partícula y su parámetro (0–1): permite sincronizarla con los pulsos de esa curva. */
  curva: number; t: number;
}
/**
 * Capas de movimiento de las líneas (todas giran levemente alrededor de la convergencia, así el punto de entrada al
 * documento nunca se mueve y las exteriores, más lejanas, se desplazan más):
 *  - `lejana`: líneas finas de fondo, muy lentas;
 *  - `superior` / `inferior`: líneas principales exteriores, desplazamiento suave y mayor;
 *  - `centro`: líneas principales interiores (cerca del documento), casi quietas.
 */
export type GrupoCurva = 'lejana' | 'superior' | 'centro' | 'inferior';
export interface CurvaCampo {
  id: number; d: string; ancho: number; dur: number; retraso: number; opacidad: number;
  /** El tramo medio del degradado es cian (i % 3 === 0) en lugar de teal. */
  cian: boolean;
  /** Curva «caliente»: más gruesa, más intensa y con halo. */
  caliente: boolean;
  grupo: GrupoCurva;
}
/** Señal que recorre una curva (capa 3): duración del ciclo y retraso negativo; viaja en la primera parte del ciclo. */
export interface PulsoCampo { curva: number; dur: number; retraso: number }
/** Partícula que se ilumina cuando el pulso de su curva pasa por ella (retraso calculado sobre el del pulso). */
export interface EcoCampo { nodo: number; dur: number; retraso: number }
/** Conexión ocasional entre dos partículas cercanas: visible solo un instante de cada ciclo. */
export interface ConexionOcasional { a: number; b: number; dur: number; retraso: number }
export interface CampoGenerado {
  nodos: NodoCampo[]; curvas: CurvaCampo[]; pulsos: PulsoCampo[]; ecos: EcoCampo[]; ocasionales: ConexionOcasional[];
}

/** Capa 3: tres pulsos sobre las curvas calientes, con ciclos distintos (nunca cruzan la pantalla a la vez). */
export const PULSOS: readonly PulsoCampo[] = [
  { curva: 6, dur: 11, retraso: 0 },
  { curva: 17, dur: 15, retraso: -5.5 },
  { curva: 26, dur: 19, retraso: -12 },
];
/** Fracción del ciclo en la que el pulso viaja (el resto del ciclo la curva queda sin señal). */
export const VIAJE_PULSO = 0.55;
/** Giro máximo (grados) de cada grupo alrededor de la convergencia y duración de su vaivén (s). */
export const MOVIMIENTO_GRUPO: Readonly<Record<GrupoCurva, { giro: number; dur: number }>> = {
  lejana: { giro: 0.5, dur: 20 },
  superior: { giro: -1.2, dur: 13 },
  centro: { giro: 0.25, dur: 9 },
  inferior: { giro: 1.1, dur: 16 },
};

/** Grupo de movimiento de la curva i: las calientes siempre son principales; de las demás, una de cada dos es lejana. */
export function grupoDeCurva(i: number): GrupoCurva {
  if (!CURVAS_CALIENTES.includes(i) && i % 2 === 1) return 'lejana';
  if (i < 12) return 'superior';
  if (i >= 22) return 'inferior';
  return 'centro';
}

/** mulberry32: PRNG determinista y barato. */
export function prng(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const redondear = (n: number): number => Math.round(n * 100) / 100;

/** Perfil por capa: cantidad, radio, rango de deriva, de duración y de opacidad (30 + 30 + 30 = 90 partículas). */
export const CAPAS = [
  { n: 30, r: 1.2, deriva: [4, 6], dur: [18, 24], op: [0.4, 0.7] },
  { n: 30, r: 1.5, deriva: [7, 11], dur: [14, 20], op: [0.4, 0.8] },
  { n: 30, r: 1.9, deriva: [12, 16], dur: [10, 15], op: [0.45, 0.8] },
] as const;

/** Índices (0-based) de las curvas calientes del frame. */
export const CURVAS_CALIENTES: readonly number[] = [6, 17, 26];

/** Punto de la curva `i` en el parámetro `t` (aproximación usada para repartir las partículas sobre ellas). */
export function puntoEnCurva(i: number, t: number): { x: number; y: number } {
  const y0 = 60 + i * 29;
  const yFin = CONVERGENCIA.y + (i - NUM_CURVAS / 2) * 4.2;
  return {
    x: -20 + t * (CONVERGENCIA.x + 20),
    y: y0 + (yFin - y0) * Math.pow(t, 1.6) + Math.sin(t * 5 + i) * 18 * (1 - t),
  };
}

export function generarCampo(semilla: number = SEMILLA_CAMPO): CampoGenerado {
  const rnd = prng(semilla);
  const entre = (a: number, b: number): number => a + rnd() * (b - a);

  const curvas: CurvaCampo[] = [];
  for (let i = 0; i < NUM_CURVAS; i += 1) {
    const y0 = 60 + i * 29;
    const ola = Math.sin(i * 0.6) * 60;
    const k = i - NUM_CURVAS / 2;
    const caliente = CURVAS_CALIENTES.includes(i);
    curvas.push({
      id: i,
      d: `M-20 ${y0}C260 ${redondear(y0 + ola)} 330 ${redondear(CONVERGENCIA.y + k * 9)} ${CONVERGENCIA.x} ${redondear(CONVERGENCIA.y + k * 4.2)}`,
      ancho: caliente ? 1.6 : 1,
      dur: redondear(entre(12, 24)),
      retraso: -redondear(entre(0, 24)),
      opacidad: 1,
      cian: i % 3 === 0,
      caliente,
      grupo: grupoDeCurva(i),
    });
  }

  const nodos: NodoCampo[] = [];
  let id = 0;
  CAPAS.forEach((capa, indiceCapa) => {
    for (let i = 0; i < capa.n; i += 1) {
      // Mismo orden de consumo del PRNG que antes (curva, luego t): las posiciones del frame no cambian.
      const curva = Math.floor(rnd() * NUM_CURVAS);
      const t = 0.04 + rnd() * 0.96;
      const p = puntoEnCurva(curva, t);
      const dur = entre(capa.dur[0], capa.dur[1]);
      nodos.push({
        id: id++, x: redondear(Math.max(1, p.x)), y: redondear(Math.min(ALTO_VB - 1, Math.max(1, p.y))), r: capa.r, capa: indiceCapa as CapaNodo,
        dx: redondear(entre(capa.deriva[0], capa.deriva[1]) * (rnd() < 0.5 ? -1 : 1)),
        dy: redondear(entre(capa.deriva[0], capa.deriva[1]) * (rnd() < 0.5 ? -1 : 1)),
        dur: redondear(dur),
        retraso: -redondear(entre(0, dur)),
        opacidad: redondear(entre(capa.op[0], capa.op[1])),
        curva, t: redondear(t),
      });
    }
  });

  // Ecos: las partículas de una curva con pulso se iluminan cuando la señal pasa (retraso = el del pulso + su avance).
  const ecos: EcoCampo[] = [];
  for (const pulso of PULSOS) {
    for (const n of nodos) {
      if (n.curva !== pulso.curva || n.t < 0.12) continue;
      ecos.push({ nodo: n.id, dur: pulso.dur, retraso: redondear(pulso.retraso + n.t * VIAJE_PULSO * pulso.dur) });
    }
  }

  // Conexiones ocasionales: hasta tres pares de partículas cercanas (capas media y cercana), cada una con su ciclo.
  const ocasionales: ConexionOcasional[] = [];
  const candidatas = nodos.filter((n) => n.capa > 0 && n.x > 80 && n.x < CONVERGENCIA.x - 60);
  for (let i = 0; i < candidatas.length && ocasionales.length < 3; i += 1) {
    const a = candidatas[i];
    const b = candidatas.find((x) => x.id !== a.id && Math.hypot(x.x - a.x, x.y - a.y) < 95 && !ocasionales.some((o) => [o.a, o.b].includes(x.id)));
    if (!b || ocasionales.some((o) => [o.a, o.b].includes(a.id))) continue;
    ocasionales.push({ a: a.id, b: b.id, dur: 14 + ocasionales.length * 3, retraso: -(ocasionales.length * 6.5) });
  }
  return { nodos, curvas, pulsos: [...PULSOS], ecos, ocasionales };
}

// ── Reacción al puntero ──────────────────────────────────────────────────────

export interface OpcionesReaccion {
  /** Radio de influencia (unidades). */
  radio: number;
  /** Desplazamiento máximo (unidades); la capa cercana lo alcanza, las demás menos. */
  maxDesplazamiento: number;
  /** Conexiones temporales máximas. */
  maxConexiones: number;
  /** El puntero está sobre el panel, un control o texto: no hay efecto alguno. */
  zonaProtegida: boolean;
}
export interface ReaccionNodo { indice: number; dx: number; dy: number; brillo: number }
export interface Reaccion { nodos: ReaccionNodo[]; conexiones: Array<[number, number]> }

export const REACCION_VACIA: Reaccion = { nodos: [], conexiones: [] };
const FACTOR_CAPA = [0.35, 0.65, 1] as const;

export function calcularReaccion(
  nodos: ReadonlyArray<Pick<NodoCampo, 'x' | 'y' | 'capa'>>,
  puntero: { x: number; y: number } | null,
  o: OpcionesReaccion,
): Reaccion {
  if (!puntero || o.zonaProtegida || o.radio <= 0) return REACCION_VACIA;
  const cercanos: Array<ReaccionNodo & { dist: number }> = [];
  nodos.forEach((n, indice) => {
    const vx = puntero.x - n.x;
    const vy = puntero.y - n.y;
    const dist = Math.hypot(vx, vy);
    if (dist >= o.radio) return;
    const f = (1 - dist / o.radio) ** 2;
    const mag = Math.min(o.maxDesplazamiento, o.maxDesplazamiento * FACTOR_CAPA[n.capa] * f);
    const ux = dist > 0 ? vx / dist : 0;
    const uy = dist > 0 ? vy / dist : 0;
    cercanos.push({ indice, dx: ux * mag, dy: uy * mag, brillo: f, dist });
  });
  cercanos.sort((a, b) => a.dist - b.dist);
  const conexiones: Array<[number, number]> = [];
  for (let i = 0; i + 1 < cercanos.length && conexiones.length < o.maxConexiones; i += 1) {
    conexiones.push([cercanos[i].indice, cercanos[i + 1].indice]);
  }
  return { nodos: cercanos.map(({ indice, dx, dy, brillo }) => ({ indice, dx, dy, brillo })), conexiones };
}
