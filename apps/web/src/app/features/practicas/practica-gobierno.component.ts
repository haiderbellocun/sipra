import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DestinoOperativo, EstadoOperativo, ModalidadCatalogo, Periodo, Practica, UsuarioAdministrativo } from '@core/models/modelos';
import { ApiService } from '@core/services/api.service';
import { AvisosService } from '@core/ui/avisos.service';
import { leerError } from '@shared/utils/errores';
import {
  FormularioPractica, GrupoCampo, JUSTIFICACION_MINIMA, cambiosFormulario, cuerpoModificacion, formularioDesdePractica, grupoEditable,
  problemasEdicion,
} from './gobierno-practica';

/**
 * G5 · Gobierno de la práctica: «Cambiar estado» (diálogo) y «Editar práctica» (panel lateral), en la barra de acciones
 * del ENCABEZADO del expediente (0.69.0). Es la ÚNICA instancia: el bloque de cierre, la pestaña «Datos» y los atajos
 * del listado (`?accion=`) abren estos mismos diálogos con `abrirEstado` / `abrirEditor`.
 * Se muestra según `gobierno.permisos`, que proyecta el servidor: el docente asignado corrige fechas y estado;
 * coordinación y analista, además, los datos de la vacante; administración, además, la edición amplia (periodo,
 * empresa, docente, horas, nota), el retroceso a «Inscrito» y el cierre excepcional.
 * El servidor vuelve a autorizar por campo, valida, audita y aplica las invariantes (ARL, cierre); aquí no hay atajos.
 */
@Component({
  selector: 'sipra-practica-gobierno',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  styles: [`
    :host { display:block; }
    .acciones-g { display:flex; gap:var(--sp-2); flex-wrap:wrap; align-items:center; }
    .acciones-g:empty { display:none; }
    @media (max-width: 560px) {
      .acciones-g { display:grid; grid-template-columns:1fr 1fr; }
      .acciones-g > :first-child { grid-column:1 / -1; }
      .acciones-g .boton { width:100%; justify-content:center; }
    }

    dialog.cajon { margin:0 0 0 auto; height:100dvh; max-height:100dvh; width:min(520px, 100vw); max-width:100vw; box-sizing:border-box; padding:0;
      border:0; border-left:1px solid var(--borde); background:var(--superficie); color:var(--texto); }
    dialog.cajon::backdrop, dialog.confirmar::backdrop { background:rgb(0 0 0 / .45); }
    .caj { display:flex; flex-direction:column; height:100%; }
    .caj header { display:flex; align-items:center; gap:var(--sp-2); padding:var(--sp-4) var(--sp-4) var(--sp-3); border-bottom:1px solid var(--borde); }
    .caj header h2 { margin:0; font-size:var(--fs-lg); flex:1; }
    .x { display:grid; place-items:center; width:40px; height:40px; border:1px solid transparent; border-radius:var(--r-sm); background:none; color:var(--texto-tenue); cursor:pointer; }
    .x:hover { border-color:var(--borde); color:var(--texto); } .x svg { width:18px; height:18px; }
    .x:focus-visible { outline:2px solid var(--marca); outline-offset:2px; }
    .caj .cuerpo { flex:1; overflow:auto; padding:var(--sp-4); display:grid; gap:var(--sp-4); align-content:start; }
    .caj fieldset { border:0; margin:0; padding:0; display:grid; gap:var(--sp-3); min-width:0; }
    .caj legend { font-weight:600; font-size:var(--fs-sm); padding:0; margin-bottom:var(--sp-1); color:var(--texto-tenue); text-transform:uppercase; letter-spacing:.04em; }
    .rej2 { display:grid; grid-template-columns:1fr 1fr; gap:var(--sp-3); }
    .campo { margin:0; min-width:0; }
    .campo input, .campo select, .campo textarea { width:100%; box-sizing:border-box; }
    .error { color:var(--peligro); font-size:var(--fs-xs); }
    .resumen { border:1px solid var(--borde); border-radius:var(--r-sm); padding:var(--sp-3); font-size:var(--fs-sm); }
    .resumen h3 { margin:0 0 var(--sp-2); font-size:var(--fs-sm); }
    .resumen ul { margin:0; padding-left:1.1rem; display:grid; gap:4px; }
    .resumen .de { color:var(--texto-tenue); text-decoration:line-through; }
    .caj footer { display:flex; gap:var(--sp-2); justify-content:flex-end; padding:var(--sp-3) var(--sp-4); border-top:1px solid var(--borde); }
    .fijos { font-size:var(--fs-xs); color:var(--texto-tenue); margin:0; }

    dialog.confirmar { width:min(520px, calc(100vw - 32px)); box-sizing:border-box; border:1px solid var(--borde); border-radius:var(--r-md); padding:var(--sp-5); background:var(--superficie); color:var(--texto); }
    .confirmar h2 { margin:0 0 var(--sp-2); font-size:var(--fs-lg); }
    .confirmar form { display:grid; gap:var(--sp-3); }
    .destinos { border:0; margin:0; padding:0; display:grid; gap:6px; }
    .destinos legend { font-weight:600; font-size:var(--fs-sm); padding:0; margin-bottom:4px; }
    .opcion { display:grid; grid-template-columns:auto 1fr; gap:2px 8px; align-items:start; font-size:var(--fs-sm); cursor:pointer; }
    .opcion input { margin-top:3px; } .opcion small { grid-column:2; color:var(--texto-tenue); font-size:var(--fs-xs); }
    .opcion.no { cursor:not-allowed; } .opcion.no span { color:var(--texto-tenue); }
    .botones { display:flex; gap:var(--sp-2); justify-content:flex-end; }
    .excepcional { display:grid; gap:var(--sp-2); border:1px solid var(--advertencia, var(--borde)); border-radius:var(--r-sm); padding:var(--sp-3); font-size:var(--fs-sm); }
    .excepcional label { display:flex; gap:var(--sp-2); align-items:flex-start; cursor:pointer; }
    .excepcional input { margin-top:3px; }
    @media (max-width: 560px) { .rej2 { grid-template-columns:1fr; } }
  `],
  template: `
    <!-- Barra de acciones del encabezado del expediente: «Cambiar estado» es la principal. Las acciones que no son de
         gobierno (carta, historial) las proyecta el expediente aquí mismo (<ng-content>). Solo se muestra lo que el
         servidor autoriza (gobierno.permisos); la API vuelve a exigirlo todo. -->
    <div class="acciones-g" role="group" aria-label="Acciones de la práctica">
      @if (practica().gobierno?.permisos?.estado) {
        <button #botonEstado type="button" class="boton boton--primario" [disabled]="destinosDisponibles() === 0"
                [attr.title]="destinosDisponibles() === 0 ? 'No hay cambios de estado disponibles ahora' : null" (click)="abrirEstado(botonEstado)">Cambiar estado</button>
      }
      @if (puedeEditar()) {
        <button #botonEditar type="button" class="boton" (click)="abrirEditor(botonEditar)">Editar práctica</button>
      }
      <ng-content />
    </div>
    @if (practica().gobierno; as g) {
      @if (g.puedeModificar) {
      <!-- ── Editor: panel lateral ───────────────────────────────────────── -->
      <dialog #editor class="cajon" aria-labelledby="ed-titulo" (close)="alCerrar()">
        <form class="caj" (ngSubmit)="guardar()" novalidate>
          <header>
            <h2 id="ed-titulo">Editar práctica</h2>
            <button type="button" class="x" aria-label="Cerrar" (click)="cerrarEditor()"><svg aria-hidden="true"><use href="#sipra-cerrar" /></svg></button>
          </header>
          <div class="cuerpo">
            @if (editable('fechas')) {
            <fieldset>
              <legend>Fechas</legend>
              <div class="rej2">
                <div class="campo"><label for="g-fi">Inicio</label>
                  <input #primerFecha id="g-fi" name="fechaInicio" type="date" [ngModel]="f().fechaInicio" (ngModelChange)="poner('fechaInicio', $event ?? '')" /></div>
                <div class="campo"><label for="g-ff">Finalización</label>
                  <input id="g-ff" name="fechaFin" type="date" [ngModel]="f().fechaFin" (ngModelChange)="poner('fechaFin', $event ?? '')"
                         [attr.aria-invalid]="problemas().fechaFin ? 'true' : null" [attr.aria-describedby]="problemas().fechaFin ? 'g-ff-e' : 'g-f-a'" />
                  @if (problemas().fechaFin) { <span class="error" id="g-ff-e">{{ problemas().fechaFin }}</span> }</div>
              </div>
              <span class="pista" id="g-f-a">Las obligaciones abiertas que dependen de las fechas (ARL, reporte de plaza, certificación) se reprograman solas.
                Si la práctica está en curso, el inicio debe seguir siendo posterior a la afiliación ARL.</span>
            </fieldset>
            }

            @if (editable('amplia')) {
            <fieldset>
              <legend>Administración</legend>
              <div class="rej2">
                <div class="campo"><label for="g-per">Periodo</label>
                  <select id="g-per" name="periodoAcademico" [ngModel]="f().periodoAcademico" (ngModelChange)="poner('periodoAcademico', $event)">
                    @for (c of periodosOpciones(); track c) { <option [value]="c">{{ c }}</option> }
                  </select></div>
                <div class="campo"><label for="g-doc">Docente facilitador</label>
                  <select id="g-doc" name="tutorId" [ngModel]="f().tutorId" (ngModelChange)="poner('tutorId', $event)">
                    @if (!f().tutorId) { <option value="">Sin asignar</option> }
                    @for (d of docentesOpciones(); track d.id) { <option [value]="d.id">{{ d.nombre }}</option> }
                  </select></div>
                <div class="campo"><label for="g-emp">Empresa (razón social)</label><input id="g-emp" name="empresaRazonSocial" [ngModel]="f().empresaRazonSocial" (ngModelChange)="poner('empresaRazonSocial', $event)" /></div>
                <div class="campo"><label for="g-nit">NIT de la empresa</label><input id="g-nit" name="empresaNit" [ngModel]="f().empresaNit" (ngModelChange)="poner('empresaNit', $event)" aria-describedby="g-nit-a" />
                  <span class="pista" id="g-nit-a">Si coincide con una empresa habilitada, queda vinculada a ella.</span></div>
                <div class="campo"><label for="g-horas">Horas</label>
                  <input id="g-horas" name="horasRegistradas" type="number" min="0" step="1" inputmode="numeric" [ngModel]="f().horasRegistradas" (ngModelChange)="ponerNumero('horasRegistradas', $event)"
                         [attr.aria-invalid]="problemas().horasRegistradas ? 'true' : null" [attr.aria-describedby]="problemas().horasRegistradas ? 'g-horas-e' : null" />
                  @if (problemas().horasRegistradas) { <span class="error" id="g-horas-e">{{ problemas().horasRegistradas }}</span> }</div>
                <div class="campo"><label for="g-nota">Nota</label>
                  <input id="g-nota" name="nota" type="number" min="0" max="5" step="0.1" inputmode="decimal" [ngModel]="f().nota" (ngModelChange)="ponerNumero('nota', $event)"
                         [attr.aria-invalid]="problemas().nota ? 'true' : null" [attr.aria-describedby]="problemas().nota ? 'g-nota-e' : 'g-nota-a'" />
                  <span class="pista" id="g-nota-a">Debe ser coherente con el estado: «Cerrado» exige 3,0 o más; «Reprobado», menos de 3,0.</span>
                  @if (problemas().nota) { <span class="error" id="g-nota-e">{{ problemas().nota }}</span> }</div>
              </div>
            </fieldset>
            }

            @if (editable('datos')) {
            <fieldset>
              <legend>Práctica</legend>
              <div class="campo"><label for="g-mod">Modalidad</label>
                <select #primerCampo id="g-mod" name="modalidad" [ngModel]="f().modalidad" (ngModelChange)="poner('modalidad', $event)" aria-describedby="g-mod-a">
                  @for (m of modalidadesOpciones(); track m.modalidad) { <option [value]="m.modalidad">{{ m.etiqueta }}</option> }
                </select>
                <span class="pista" id="g-mod-a">Cambiarla conserva los documentos cargados y recalcula las obligaciones.</span>
              </div>
              @if (cambiaModalidad()) {
                <div class="aviso" role="status">Cambio de modalidad: los documentos y su historial se conservan; las obligaciones que dejen de aplicar quedan como «no aplica».
                  El responsable de la ARL <strong>no cambia solo</strong>@if (sugeridoArl()) {<span>; para esta modalidad normalmente lo asume {{ sugeridoArl() }}</span>}.</div>
              }
              @if (!g.permisos?.amplia) { <p class="fijos">Periodo, empresa, docente, horas y nota los corrige administración.</p> }
            </fieldset>

            <fieldset>
              <legend>Vacante</legend>
              <div class="rej2">
                <div class="campo"><label for="g-area">Área</label><input id="g-area" name="area" [ngModel]="f().area" (ngModelChange)="poner('area', $event)" /></div>
                <div class="campo"><label for="g-cargo">Cargo</label><input id="g-cargo" name="cargo" [ngModel]="f().cargo" (ngModelChange)="poner('cargo', $event)" /></div>
                <div class="campo"><label for="g-hor">Horario</label><input id="g-hor" name="horario" [ngModel]="f().horario" (ngModelChange)="poner('horario', $event)" /></div>
                <div class="campo"><label for="g-ciu">Ciudad</label><input id="g-ciu" name="ciudad" [ngModel]="f().ciudad" (ngModelChange)="poner('ciudad', $event)" /></div>
                <div class="campo"><label for="g-rem">Remuneración</label>
                  <select id="g-rem" name="tipoRemuneracion" [ngModel]="f().tipoRemuneracion" (ngModelChange)="poner('tipoRemuneracion', $event)">
                    @if (!f().tipoRemuneracion) { <option value="">Sin informar</option> }
                    <option value="remunerada">Remunerada</option><option value="no_remunerada">No remunerada</option>
                  </select></div>
                <div class="campo"><label for="g-sal">Salario</label>
                  <input id="g-sal" name="salario" type="number" min="0" inputmode="numeric" [disabled]="f().tipoRemuneracion === 'no_remunerada'" [ngModel]="f().salario" (ngModelChange)="poner('salario', $event ?? '')"
                         [attr.aria-invalid]="problemas().salario ? 'true' : null" [attr.aria-describedby]="problemas().salario ? 'g-sal-e' : null" />
                  @if (problemas().salario) { <span class="error" id="g-sal-e">{{ problemas().salario }}</span> }</div>
                <div class="campo"><label for="g-jn">Jefe inmediato</label><input id="g-jn" name="jn" [ngModel]="f().jefeInmediatoNombre" (ngModelChange)="poner('jefeInmediatoNombre', $event)" /></div>
                <div class="campo"><label for="g-jc">Cargo del jefe</label><input id="g-jc" name="jc" [ngModel]="f().jefeInmediatoCargo" (ngModelChange)="poner('jefeInmediatoCargo', $event)" /></div>
                <div class="campo"><label for="g-je">Correo del jefe</label><input id="g-je" name="je" type="email" [ngModel]="f().jefeInmediatoCorreo" (ngModelChange)="poner('jefeInmediatoCorreo', $event)"
                         [attr.aria-invalid]="problemas().jefeInmediatoCorreo ? 'true' : null" [attr.aria-describedby]="problemas().jefeInmediatoCorreo ? 'g-je-e' : null" />
                  @if (problemas().jefeInmediatoCorreo) { <span class="error" id="g-je-e">{{ problemas().jefeInmediatoCorreo }}</span> }</div>
                <div class="campo"><label for="g-jt">Teléfono del jefe</label><input id="g-jt" name="jt" [ngModel]="f().jefeInmediatoTelefono" (ngModelChange)="poner('jefeInmediatoTelefono', $event)" /></div>
              </div>
              <div class="campo"><label for="g-fun">Funciones relevantes</label><textarea id="g-fun" name="fun" rows="3" [ngModel]="f().funcionesRelevantes" (ngModelChange)="poner('funcionesRelevantes', $event)"></textarea></div>
            </fieldset>

            <fieldset>
              <legend>ARL</legend>
              <div class="campo"><label for="g-arl">Responsable de la afiliación</label>
                <select id="g-arl" name="responsableArl" [ngModel]="f().responsableArl" (ngModelChange)="poner('responsableArl', $event)" aria-describedby="g-arl-a">
                  @if (!f().responsableArl) { <option value="">Sin informar</option> }
                  <option value="empresa">Empresa</option><option value="cun">CUN</option>
                </select>
                <span class="pista" id="g-arl-a">Solo cambia si lo eliges aquí; SIPRA nunca lo deduce de la modalidad.</span></div>
            </fieldset>
            }

            <fieldset>
              <legend>Justificación</legend>
              <div class="campo"><label for="g-just">Motivo del cambio</label>
                <textarea id="g-just" name="justificacion" rows="3" maxlength="1000" [ngModel]="justificacion()" (ngModelChange)="justificacion.set($event)"
                          [attr.aria-invalid]="mostrarJust() ? 'true' : null" [attr.aria-describedby]="mostrarJust() ? 'g-just-a g-just-e' : 'g-just-a'"></textarea>
                <span class="pista" id="g-just-a">Queda en la auditoría y en la bitácora (mínimo {{ minimo }} caracteres).</span>
                @if (mostrarJust()) { <span class="error" id="g-just-e">{{ problemas().justificacion }}</span> }</div>
            </fieldset>

            <div class="resumen" aria-live="polite">
              <h3>Resumen de cambios</h3>
              @if (cambios().length === 0) { <span class="pista">Aún no has cambiado ningún dato.</span> }
              @else { <ul>@for (c of cambios(); track c.clave) { <li><strong>{{ c.etiqueta }}:</strong> <span class="de">{{ c.de }}</span> → {{ c.a }}</li> }</ul> }
            </div>
          </div>
          <footer>
            <button type="button" class="boton" (click)="cerrarEditor()">Cancelar</button>
            <button type="submit" class="boton boton--primario" [class.cargando]="guardando()" [disabled]="!puedeGuardar() || guardando()">Guardar cambios</button>
          </footer>
        </form>
      </dialog>

      <!-- ── Cambio de estado operativo ──────────────────────────────────── -->
      <dialog #estado class="confirmar" aria-labelledby="es-titulo" (close)="alCerrar()">
        <form (ngSubmit)="confirmarEstado()" novalidate>
          <h2 id="es-titulo">Cambiar estado</h2>
          <p class="pista" style="margin:0">Estado actual: <strong>{{ g.etiquetaEstadoOperativo }}</strong></p>
          <fieldset class="destinos">
            <legend>Nuevo estado</legend>
            @for (d of destinosVisibles(); track d.estado) {
              <label class="opcion" [class.no]="!seleccionable(d)">
                <input type="radio" name="destino" [value]="d.estado" [disabled]="!seleccionable(d)" [checked]="destino() === d.estado" (change)="elegirDestino(d.estado)" />
                <span>{{ d.etiqueta }}</span>
                @if (d.motivo) { <small>{{ d.motivo }}</small> }
              </label>
            }
          </fieldset>
          @if (requiereExcepcion()) {
            <div class="excepcional" role="group" aria-labelledby="es-exc-t">
              <strong id="es-exc-t">Cierre excepcional</strong>
              <span>La práctica no cumple el requisito documental completo. Administración puede cerrarla igualmente: quedará registrada
                como <strong>cierre excepcional</strong>, con lo que faltaba y su motivo, en la auditoría y en la bitácora.</span>
              <label><input type="checkbox" name="excepcional" [checked]="excepcional()" (change)="excepcional.set($any($event.target).checked)" />
                <span>Confirmo el cierre excepcional sin el 100 % del proceso.</span></label>
            </div>
          }
          @if (destino() === 'inscrito') {
            <p class="aviso" role="status" style="margin:0">Retroceso a «Inscrito»: la práctica vuelve a estar abierta (se conserva la nota y el historial).
              Queda registrado como retroceso por administración.</p>
          }
          <div class="campo"><label for="es-just">Justificación</label>
            <textarea #justEstado id="es-just" name="justEstado" rows="3" maxlength="1000" [ngModel]="justificacionEstado()" (ngModelChange)="justificacionEstado.set($event)" aria-describedby="es-just-a"></textarea>
            <span class="pista" id="es-just-a">Obligatoria (mínimo {{ minimo }} caracteres). Queda en la auditoría y en la bitácora.</span></div>
          <div class="botones">
            <button type="button" class="boton" (click)="cerrarEstado()">Cancelar</button>
            <button type="submit" class="boton confirmar-estado" [class.boton--primario]="!destructivo()" [class.boton--peligro]="destructivo()" [class.cargando]="guardando()"
                    [disabled]="!puedeConfirmarEstado() || guardando()">Confirmar cambio</button>
          </div>
        </form>
      </dialog>
      }
    }
  `,
})
export class PracticaGobiernoComponent {
  readonly practica = input.required<Practica>();
  /** Se emite tras un cambio exitoso: el expediente recarga. */
  readonly actualizada = output<void>();

  private readonly api = inject(ApiService);
  private readonly avisos = inject(AvisosService);
  private readonly editor = viewChild<ElementRef<HTMLDialogElement>>('editor');
  private readonly dialogoEstado = viewChild<ElementRef<HTMLDialogElement>>('estado');
  private readonly primerCampo = viewChild<ElementRef<HTMLSelectElement>>('primerCampo');
  private readonly primerFecha = viewChild<ElementRef<HTMLInputElement>>('primerFecha');
  private readonly justEstado = viewChild<ElementRef<HTMLTextAreaElement>>('justEstado');
  private origenFoco: HTMLElement | null = null;

  readonly minimo = JUSTIFICACION_MINIMA;
  readonly guardando = signal(false);
  readonly modalidades = signal<ModalidadCatalogo[]>([]);
  readonly periodos = signal<Periodo[]>([]);
  readonly docentes = signal<UsuarioAdministrativo[]>([]);
  readonly excepcional = signal(false);
  readonly original = signal<FormularioPractica | null>(null);
  readonly f = signal<FormularioPractica>({
    modalidad: '', area: '', cargo: '', tipoRemuneracion: '', salario: '', responsableArl: '', horario: '', ciudad: '',
    jefeInmediatoNombre: '', jefeInmediatoCargo: '', jefeInmediatoCorreo: '', jefeInmediatoTelefono: '', funcionesRelevantes: '',
    fechaInicio: '', fechaFin: '', periodoAcademico: '', empresaRazonSocial: '', empresaNit: '', tutorId: '', horasRegistradas: '', nota: '',
  });
  readonly justificacion = signal('');
  readonly intento = signal(false);
  readonly destino = signal<EstadoOperativo | null>(null);
  readonly justificacionEstado = signal('');

  readonly terminal = computed(() => ['certificada', 'cancelada', 'anulada', 'reprobada'].includes(this.practica().estado));
  readonly destinosVisibles = computed<DestinoOperativo[]>(() => {
    const g = this.practica().gobierno;
    return g ? g.destinos.filter((d) => d.estado !== g.estadoOperativo) : [];
  });
  /** Anulado y Reprobado son finales, y el retroceso deshace un cierre: botón de peligro (sin mezclarlo con el primario). */
  readonly destructivo = computed(() => ['anulado', 'reprobado', 'inscrito'].includes(this.destino() ?? '') || this.requiereExcepcion());
  readonly destinosDisponibles = computed(() => this.destinosVisibles().filter((d) => this.seleccionable(d)).length);
  /** El destino elegido solo es posible como cierre excepcional (administración). */
  readonly requiereExcepcion = computed(() => {
    const d = this.destinosVisibles().find((x) => x.estado === this.destino());
    return !!d && !d.disponible && !!d.cierreExcepcionalDisponible;
  });
  /** Algún grupo de campos es editable en el estado actual. */
  readonly puedeEditar = computed(() => (['fechas', 'datos', 'amplia'] as GrupoCampo[]).some((gr) => this.editable(gr)));
  readonly periodosOpciones = computed(() => {
    const codigos = this.periodos().map((p) => p.codigo);
    const actual = this.practica().periodoAcademico;
    return codigos.includes(actual) ? codigos : [actual, ...codigos];
  });
  readonly docentesOpciones = computed(() => {
    const lista = this.docentes().map((d) => ({ id: d.id, nombre: d.nombre }));
    const p = this.practica();
    return !p.tutorId || lista.some((d) => d.id === p.tutorId) ? lista : [{ id: p.tutorId, nombre: p.tutorNombre ?? 'Docente actual' }, ...lista];
  });
  readonly modalidadesOpciones = computed(() => {
    const lista = this.modalidades();
    const actual = this.practica().modalidad;
    return lista.some((m) => m.modalidad === actual) ? lista : [{ modalidad: actual, etiqueta: this.etiquetaModalidad(actual) } as ModalidadCatalogo, ...lista];
  });
  readonly cambios = computed(() => {
    const o = this.original();
    return o ? cambiosFormulario(o, this.f(), (clave, valor) => this.legible(clave, valor)) : [];
  });
  readonly cambiaModalidad = computed(() => !!this.original() && this.original()!.modalidad !== this.f().modalidad);
  readonly sugeridoArl = computed(() => {
    const r = this.modalidades().find((m) => m.modalidad === this.f().modalidad)?.responsableArl ?? '';
    return r === 'cun' ? 'la CUN' : r === 'empresa' ? 'la empresa' : '';
  });
  readonly problemas = computed(() => problemasEdicion(this.f(), this.justificacion()));
  readonly mostrarJust = computed(() => (this.intento() || this.justificacion().length > 0) && !!this.problemas().justificacion);
  readonly puedeGuardar = computed(() => this.cambios().length > 0 && Object.keys(this.problemas()).length === 0);
  readonly puedeConfirmarEstado = computed(() => {
    const d = this.destinosVisibles().find((x) => x.estado === this.destino());
    const posible = !!d?.disponible || (this.requiereExcepcion() && this.excepcional());
    return posible && this.justificacionEstado().trim().length >= JUSTIFICACION_MINIMA;
  });

  /** Los `<input type="number">` entregan número o null; el formulario guarda texto. */
  ponerNumero(clave: 'horasRegistradas' | 'nota', valor: number | string | null): void {
    this.poner(clave, valor === null || valor === undefined ? '' : String(valor));
  }

  editable(grupo: GrupoCampo): boolean {
    return grupoEditable(grupo, this.practica().gobierno?.permisos, this.terminal());
  }
  seleccionable(d: DestinoOperativo): boolean { return d.disponible || !!d.cierreExcepcionalDisponible; }
  elegirDestino(estado: EstadoOperativo): void { this.destino.set(estado); this.excepcional.set(false); }

  poner<K extends keyof FormularioPractica>(clave: K, valor: FormularioPractica[K]): void {
    this.f.update((f) => ({ ...f, [clave]: valor ?? '' }));
  }

  async abrirEditor(origen: HTMLElement | null): Promise<void> {
    this.origenFoco = origen;
    const base = formularioDesdePractica(this.practica());
    this.original.set(base); this.f.set({ ...base }); this.justificacion.set(''); this.intento.set(false);
    const el = this.editor()?.nativeElement;
    if (el && !el.open) el.showModal();
    setTimeout(() => (this.primerFecha() ?? this.primerCampo())?.nativeElement.focus(), 0);
    const tareas: Promise<void>[] = [];
    if (this.editable('datos') && this.modalidades().length === 0) {
      tareas.push(firstValueFrom(this.api.catalogoModalidades()).catch(() => [] as ModalidadCatalogo[]).then((m) => this.modalidades.set(m)));
    }
    if (this.editable('amplia') && this.periodos().length === 0) {
      tareas.push(firstValueFrom(this.api.listarPeriodos()).catch(() => [] as Periodo[]).then((p) => this.periodos.set(p)));
      tareas.push(firstValueFrom(this.api.listarUsuarios({ perfil: 'tutor', estado: 'activo' })).catch(() => [] as UsuarioAdministrativo[])
        .then((d) => this.docentes.set(d)));
    }
    await Promise.all(tareas);
  }
  cerrarEditor(): void { const el = this.editor()?.nativeElement; if (el?.open) el.close(); }

  /**
   * Abre el cambio de estado. `preferido` preselecciona un destino (p. ej. «cerrado» desde el bloque de cierre); si
   * solo es posible como cierre excepcional, el diálogo pide la confirmación explícita y la justificación de siempre.
   */
  abrirEstado(origen: HTMLElement | null, preferido?: EstadoOperativo): void {
    this.origenFoco = origen;
    const elegido = preferido ? this.destinosVisibles().find((d) => d.estado === preferido && this.seleccionable(d)) : undefined;
    this.destino.set(elegido?.estado ?? this.destinosVisibles().find((d) => d.disponible)?.estado ?? null);
    this.excepcional.set(false);
    this.justificacionEstado.set('');
    const el = this.dialogoEstado()?.nativeElement;
    if (el && !el.open) el.showModal();
    setTimeout(() => (el?.querySelector<HTMLInputElement>('input[name="destino"]:checked') ?? this.justEstado()?.nativeElement)?.focus(), 0);
  }
  cerrarEstado(): void { const el = this.dialogoEstado()?.nativeElement; if (el?.open) el.close(); }

  alCerrar(): void { this.origenFoco?.focus(); this.origenFoco = null; }

  async guardar(): Promise<void> {
    this.intento.set(true);
    const o = this.original();
    if (!o || !this.puedeGuardar()) {
      if (this.problemas().justificacion) document.getElementById('g-just')?.focus();
      return;
    }
    const version = this.practica().gobierno?.actualizadaEn ?? '';
    await this.ejecutar(async () => {
      await firstValueFrom(this.api.modificarPractica(this.practica().id, cuerpoModificacion(o, this.f(), this.justificacion(), version)));
      this.cerrarEditor();
      return 'Práctica actualizada. El cambio quedó en la auditoría y en la bitácora.';
    });
  }

  async confirmarEstado(): Promise<void> {
    const destino = this.destino();
    if (!destino || !this.puedeConfirmarEstado()) return;
    const cierreExcepcional = this.requiereExcepcion() && this.excepcional();
    await this.ejecutar(async () => {
      await firstValueFrom(this.api.cambiarEstadoOperativo(this.practica().id, {
        destino, justificacion: this.justificacionEstado().trim(), actualizadaEn: this.practica().gobierno?.actualizadaEn,
        ...(cierreExcepcional ? { cierreExcepcional: true } : {}),
      }));
      this.cerrarEstado();
      return 'Estado actualizado. El cambio quedó en la auditoría y en la bitácora.';
    });
  }

  private async ejecutar(accion: () => Promise<string>): Promise<void> {
    this.guardando.set(true);
    try { this.avisos.exito(await accion()); this.actualizada.emit(); }
    catch (error) { this.avisos.error(leerError(error)); }
    finally { this.guardando.set(false); }
  }

  private etiquetaModalidad(m: string): string {
    return this.modalidades().find((x) => x.modalidad === m)?.etiqueta ?? m.replace(/_/g, ' ');
  }
  private legible(clave: keyof FormularioPractica, valor: string): string {
    if (!valor) return '';
    if (clave === 'modalidad') return this.etiquetaModalidad(valor);
    if (clave === 'tipoRemuneracion') return valor === 'remunerada' ? 'Remunerada' : 'No remunerada';
    if (clave === 'responsableArl') return valor === 'cun' ? 'CUN' : 'Empresa';
    if (clave === 'funcionesRelevantes' && valor.length > 60) return valor.slice(0, 57) + '…';
    if (clave === 'tutorId') return this.docentesOpciones().find((d) => d.id === valor)?.nombre ?? valor;
    if (clave === 'nota') return valor.replace('.', ',');
    return valor;
  }
}
