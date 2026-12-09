import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  MARCA_DEGRADADO, MARCA_EJE_A, MARCA_EJE_B, MARCA_NODO_A, MARCA_NODO_B, MARCA_NOMBRE, MARCA_TRAYECTORIA_A, MARCA_TRAYECTORIA_B,
  MARCA_TRAZO, MARCA_VIEWBOX, MARCA_VIEWBOX_AJUSTADO,
} from '@shared/utils/marca-geometria';

let secuencia = 0;

/**
 * Marca SIPRA en SVG vectorial (sin raster ni dependencias), fiel a los logos aprobados: `isotipo` (solo el símbolo) u
 * `horizontal` (símbolo + «SIPRA» en negrita, con las proporciones del logo horizontal de referencia: altura de
 * mayúscula ≈ 65 % del símbolo, centrada y separada ≈ 15 %). La geometría sale de `marca-geometria.ts`, igual en todas
 * las variantes.
 *
 * Color por tokens: degradado diagonal de `--marca-trazo-a` a `--marca-trazo-b` (cambian con el tema; el menú lateral
 * los fija para su fondo oscuro). `tono="mono"` pinta todo con `currentColor`.
 * `animado` hace recorrer una señal por las trayectorias; con `prefers-reduced-motion` queda quieto.
 * Por defecto es decorativa (`aria-hidden`): el nombre accesible lo da el enlace o el encabezado que la contiene; con
 * `etiqueta` se expone como imagen con ese nombre.
 */
@Component({
  selector: 'sipra-marca',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.horizontal]': "variante() === 'horizontal'",
    '[class.mono]': "tono() === 'mono'",
    '[class.animado]': 'animado()',
    '[attr.role]': "etiqueta() ? 'img' : null",
    '[attr.aria-label]': 'etiqueta()',
    '[attr.aria-hidden]': "etiqueta() ? null : 'true'",
  },
  styles: [`
    :host { display: inline-flex; align-items: center; gap: calc(var(--marca-alto) * .14); min-width: 0; line-height: 1; --marca-alto: 32px; }
    svg { height: var(--marca-alto); width: var(--marca-alto); flex: none; display: block; overflow: visible; }
    :host(.horizontal) svg { width: calc(var(--marca-alto) * .75); }
    .ini { stop-color: var(--marca-trazo-a, #16d8c5); }
    .fin { stop-color: var(--marca-trazo-b, #079f9a); }
    :host(.mono) .ini, :host(.mono) .fin { stop-color: currentColor; }
    .nodo { fill: none; }
    .pulso { fill: none; stroke: var(--marca-pulso, #ffffff); stroke-linecap: round; stroke-dasharray: .12 1; stroke-dashoffset: .12; opacity: 0; }
    @media (prefers-reduced-motion: no-preference) {
      :host(.animado) .pulso { animation: marca-pulso 2.4s var(--ease-in-out, ease-in-out) infinite; }
      :host(.animado) .pulso.b { animation-delay: 1.2s; }
    }
    @keyframes marca-pulso {
      0% { stroke-dashoffset: .12; opacity: 0; }
      15% { opacity: .9; }
      85% { opacity: .9; }
      100% { stroke-dashoffset: -1; opacity: 0; }
    }
    /* «SIPRA»: altura de mayúscula ≈ 60 % de --marca-alto (Geist: mayúscula = 0,71 em). */
    .nombre { font: 800 calc(var(--marca-alto) * .84)/1 var(--fuente); letter-spacing: .02em; color: var(--marca-tinta, var(--text-primary)); white-space: nowrap; }
  `],
  template: `
    <svg [attr.viewBox]="horizontal() ? viewBoxAjustado : viewBox" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient [attr.id]="idDegradado" gradientUnits="userSpaceOnUse"
          [attr.x1]="degradado.x1" [attr.y1]="degradado.y1" [attr.x2]="degradado.x2" [attr.y2]="degradado.y2">
          <stop class="ini" offset="0" /><stop class="fin" offset="1" />
        </linearGradient>
      </defs>
      <path [attr.fill]="pintura" [attr.d]="a" />
      <path [attr.fill]="pintura" [attr.d]="b" />
      <circle class="nodo" [attr.stroke]="pintura" [attr.cx]="nodoA.cx" [attr.cy]="nodoA.cy" [attr.r]="nodoA.r" [attr.stroke-width]="nodoA.grosor" />
      <circle class="nodo" [attr.stroke]="pintura" [attr.cx]="nodoB.cx" [attr.cy]="nodoB.cy" [attr.r]="nodoB.r" [attr.stroke-width]="nodoB.grosor" />
      @if (animado()) {
        <path class="pulso a" [attr.d]="ejeA" [attr.stroke-width]="trazo * .5" pathLength="1" />
        <path class="pulso b" [attr.d]="ejeB" [attr.stroke-width]="trazo * .5" pathLength="1" />
      }
    </svg>
    @if (horizontal()) {
      <span class="nombre">{{ nombre }}</span>
    }
  `,
})
export class MarcaComponent {
  readonly variante = input<'isotipo' | 'horizontal'>('horizontal');
  readonly tono = input<'color' | 'mono'>('color');
  readonly animado = input(false);
  readonly etiqueta = input<string | null>(null);

  protected readonly horizontal = computed(() => this.variante() === 'horizontal');
  /** Id único por instancia: el degradado vive en el SVG en línea y puede haber varias marcas en la página. */
  protected readonly idDegradado = `sipra-marca-degradado-${++secuencia}`;
  protected readonly pintura = `url(#${this.idDegradado})`;
  protected readonly viewBox = MARCA_VIEWBOX;
  protected readonly viewBoxAjustado = MARCA_VIEWBOX_AJUSTADO;
  protected readonly degradado = MARCA_DEGRADADO;
  protected readonly trazo = MARCA_TRAZO;
  protected readonly a = MARCA_TRAYECTORIA_A;
  protected readonly b = MARCA_TRAYECTORIA_B;
  protected readonly nodoA = MARCA_NODO_A;
  protected readonly nodoB = MARCA_NODO_B;
  protected readonly ejeA = MARCA_EJE_A;
  protected readonly ejeB = MARCA_EJE_B;
  protected readonly nombre = MARCA_NOMBRE;
}
