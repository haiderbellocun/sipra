import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { EntradaHistorial } from '@core/models/modelos';
import { ApiService } from '@core/services/api.service';
import { leerError } from '@shared/utils/errores';

/**
 * Historial de cambios de la práctica: proyección de SOLO LECTURA de la auditoría inmutable.
 * Usuario, rol, fecha y hora, campo, valor anterior, valor nuevo y motivo. Sin edición ni borrado.
 * Los datos personales aparecen como «dato personal modificado», sin valor (así lo entrega el servidor).
 */
@Component({
  selector: 'sipra-practica-historial',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  styles: [`
    :host { display:block; }
    .lista { list-style:none; margin:0; padding:0; display:grid; gap:var(--sp-3); }
    .evento { border:1px solid var(--borde); border-radius:var(--r-sm); padding:var(--sp-3) var(--sp-4); background:var(--superficie); }
    .cab { display:flex; flex-wrap:wrap; gap:4px var(--sp-3); align-items:baseline; }
    .cab strong { font-size:var(--fs-md); }
    .meta { color:var(--texto-tenue); font-size:var(--fs-sm); }
    .marca { display:inline-block; font-size:var(--fs-xs); font-weight:600; padding:2px 8px; border-radius:999px; border:1px solid var(--borde); }
    .marca.excepcional { border-color:var(--peligro); color:var(--peligro); }
    table { width:100%; border-collapse:collapse; margin-top:var(--sp-2); font-size:var(--fs-sm); }
    th, td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--borde); vertical-align:top; }
    th { font-weight:600; color:var(--texto-tenue); font-size:var(--fs-xs); text-transform:uppercase; letter-spacing:.04em; }
    .anterior { color:var(--texto-tenue); }
    .personal { font-style:italic; color:var(--texto-tenue); }
    .motivo { margin:var(--sp-2) 0 0; font-size:var(--fs-sm); }
    .detalles { margin:var(--sp-2) 0 0; padding-left:1.1rem; font-size:var(--fs-sm); }
    @media (max-width: 560px) { th:nth-child(2), td:nth-child(2) { display:none; } }
  `],
  template: `
    <p class="pista" style="margin-top:0">Registro automático e inalterable de los cambios de esta práctica. No se puede editar ni borrar.</p>
    @if (cargando()) {
      <p class="pista" role="status">Cargando historial…</p>
    } @else if (error()) {
      <div class="aviso aviso--error" role="alert">{{ error() }}</div>
    } @else if (entradas().length === 0) {
      <div class="vacio">Aún no hay cambios registrados para esta práctica.</div>
    } @else {
      <ol class="lista" aria-label="Historial de cambios, del más reciente al más antiguo">
        @for (e of entradas(); track $index) {
          <li class="evento">
            <div class="cab">
              <strong>{{ e.etiquetaAccion }}</strong>
              @if (e.accion === 'estado_operativo_cambiado' && e.etiquetaAccion === 'Cierre excepcional') { <span class="marca excepcional">Excepcional</span> }
              <span class="meta"><time [attr.datetime]="e.ocurridoEn">{{ e.ocurridoEn | date: 'd MMM y, h:mm a' }}</time></span>
              <span class="meta">· {{ e.actorNombre ?? e.actorCorreo ?? 'Sistema' }}{{ e.actorRolEtiqueta ? ' (' + e.actorRolEtiqueta + ')' : '' }}</span>
            </div>
            @if (e.cambios.length > 0) {
              <table>
                <thead><tr><th scope="col">Campo</th><th scope="col">Anterior</th><th scope="col">Nuevo</th></tr></thead>
                <tbody>
                  @for (c of e.cambios; track c.campo) {
                    <tr>
                      <th scope="row" style="text-transform:none;letter-spacing:0;font-size:var(--fs-sm);color:var(--texto)">{{ c.etiqueta }}</th>
                      @if (c.datoPersonal) {
                        <td colspan="2" class="personal">Dato personal modificado (el valor no se registra)</td>
                      } @else {
                        <td class="anterior">{{ c.anterior ?? '—' }}</td>
                        <td>{{ c.nuevo ?? '—' }}</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            }
            @if (e.detalles.length > 0) {
              <ul class="detalles">@for (d of e.detalles; track d) { <li>{{ d }}</li> }</ul>
            }
            @if (e.motivo) { <p class="motivo"><strong>Motivo:</strong> {{ e.motivo }}</p> }
          </li>
        }
      </ol>
    }
  `,
})
export class PracticaHistorialComponent {
  readonly practicaId = input.required<string>();
  /** Cambia cuando la práctica se recarga (p. ej., tras un cambio de gobierno): el historial se vuelve a pedir. */
  readonly version = input<string | undefined>(undefined);

  private readonly api = inject(ApiService);
  readonly entradas = signal<EntradaHistorial[]>([]);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.practicaId();
      this.version();
      void this.cargar(id);
    });
  }

  private async cargar(id: string): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try { this.entradas.set(await firstValueFrom(this.api.historialPractica(id))); }
    catch (e) { this.error.set(leerError(e)); }
    finally { this.cargando.set(false); }
  }
}
