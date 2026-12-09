/**
 * Geometría ÚNICA de la marca SIPRA (isotipo, logo horizontal, favicon e iconos de la aplicación), trazada a partir de
 * los tres logos APROBADOS (isotipo, logo horizontal e icono de app; ver DOCUMENTO-TECNICO §7.34.1).
 *
 * Una «S» geométrica de DOS TRAYECTORIAS iguales (B es A girada 180° sobre el centro (24, 24)) en una retícula de 48:
 *  - cada trayectoria nace en un NODO TERMINAL anular (arriba a la derecha / abajo a la izquierda), sube en diagonal,
 *    dobla en un vértice redondeado, cruza en la otra diagonal, dobla de nuevo y entra al centro, donde termina con un
 *    corte OBLICUO paralelo a la otra familia de diagonales (como en las referencias);
 *  - los dos tramos centrales corren en paralelo y dejan entre ellos el canal en «S» del logo.
 * Diagonales de ~37°, ancho 6,5, esquinas con radio exterior 8,45 e interior 1,95.
 *
 * Las trayectorias son CONTORNOS RELLENOS (no trazos): bordes exactos e idénticos en cualquier renderizador. Cada una
 * arranca en el borde del hueco de su nodo, así el hueco queda TRANSPARENTE (deja ver el fondo, como en las referencias)
 * sin máscaras; el anillo (exterior 3,7, hueco 1,6) cubre las esquinas del arranque.
 * `MARCA_EJE_*` es la línea media de cada trayectoria (para la señal animada).
 *
 * Todas las variantes (y los archivos de `assets/marca`) usan EXACTAMENTE estos valores; una prueba lo verifica.
 * A 24 px: ancho de 3,25 px, hueco del nodo de 1,6 px y canales de ≥ 2,3 px (legible desde 24 px).
 */
export const MARCA_VIEWBOX = '0 0 48 48';
/** Recorte horizontal del símbolo (logo horizontal: sin el aire lateral de la retícula cuadrada; el símbolo ocupa x 6,4–41,6). */
export const MARCA_VIEWBOX_AJUSTADO = '6 0 36 48';
export const MARCA_TRAZO = 6.5;
export const MARCA_TRAYECTORIA_A =
  'M34.38 14.46L26.88 8.9A1.95 1.95 0 0 0 24.5 8.94L13.66 17.6A1.95 1.95 0 0 0 13.76 20.72L27.15 30.09L21.85 34.31L10.03 26.05' +
  'A8.45 8.45 0 0 1 9.6 12.52L20.44 3.86A8.45 8.45 0 0 1 30.75 3.67L38.25 9.24Z';
export const MARCA_TRAYECTORIA_B =
  'M13.62 33.54L21.12 39.1A1.95 1.95 0 0 0 23.5 39.06L34.34 30.4A1.95 1.95 0 0 0 34.24 27.28L20.85 17.91L26.15 13.69L37.97 21.95' +
  'A8.45 8.45 0 0 1 38.4 35.48L27.56 44.14A8.45 8.45 0 0 1 17.25 44.33L9.75 38.76Z';
export const MARCA_EJE_A = 'M36.31 11.84L28.81 6.28A5.2 5.2 0 0 0 22.47 6.39L11.63 15.06A5.2 5.2 0 0 0 11.89 23.38L24.5 32.2';
export const MARCA_EJE_B = 'M11.68 36.15L19.18 41.71A5.2 5.2 0 0 0 25.52 41.6L36.36 32.93A5.2 5.2 0 0 0 36.1 24.61L23.5 15.8';
/** Nodo terminal anular: `r` es el radio medio del anillo y `grosor` su ancho (hueco de 1,6; exterior de 3,7). */
export const MARCA_NODO_A = { cx: 37.6, cy: 12.8, r: 2.65, grosor: 2.1 } as const;
export const MARCA_NODO_B = { cx: 10.4, cy: 35.2, r: 2.65, grosor: 2.1 } as const;
/** Degradado diagonal de las referencias: tono luminoso arriba a la izquierda → profundo abajo a la derecha. */
export const MARCA_DEGRADADO = { x1: 8, y1: 4, x2: 40, y2: 44 } as const;
export const MARCA_NOMBRE = 'SIPRA';
