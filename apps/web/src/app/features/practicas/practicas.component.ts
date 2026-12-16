import { tieneRol } from '@core/auth/roles';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SesionService } from '@core/auth/sesion.service';
import { ApiService } from '@core/services/api.service';
import { ModalidadCatalogo, Periodo, Practica } from '@core/models/modelos';
import { CargaSenalComponent } from '@shared/components/carga-senal.component';
import { EstadoVacioComponent } from '@shared/components/estado-vacio.component';
import { SenalEstadoComponent } from '@shared/components/senal-estado.component';
import { MetricaV3, TiraMetricasComponent } from '@shared/components/tira-metricas.component';
import { EtiquetaPipe } from '@shared/pipes/etiquetas.pipe';
import { detalleCapacitacion, docentesResponsables, ESCENARIOS_CAPACITACION } from './capacitacion.util';

/** Valores por defecto de los filtros del panel (los de «Limpiar»). */
const FILTROS_INICIALES = {
  busqueda: '', periodo: '', programa: '', regional: '', modalidad: '', estado: '', asignacion: '' as '' | 'asignado' | 'sin_asignacion',
  nivel: '', movimientoDesde: '', movimientoHasta: '', cargadoMinimo: null as number | null, aprobadoMinimo: null as number | null,
  cantidad: 200, capacitacion: '' as '' | 'solo' | 'excluir' | 'retiradas', capacitacionDocente: '', capacitacionEscenario: '',
};

/**
 * Gestión de prácticas (SGP, apartado Prácticas) · V3 Operations Workspace: la bandeja con los filtros
 * del manual de coordinación. El alcance se aplica en el servidor; aquí solo se elige qué pedir.
 * Misma consulta, mismos filtros, mismo orden y misma navegación al expediente (enlace del nombre);
 * cambia la presentación: encabezado compacto, franja de cifras del listado, barra de herramientas con
 * filtros en divulgación progresiva y una lista estructurada (tabla) que en móvil se apila por fila.
 * Clases propias: evitan los nombres globales de estilos.css (.tabla, .fila, .campo, .pista, .boton…).
 */
import { DistribucionDocentesComponent } from './distribucion-docentes.component';
import { detalleEstado, textoAvance, tonoEstadoOperativo } from './estado-practica.util';
import { puedeDistribuir } from './distribucion-docentes.util';

@Component({
  selector: 'sipra-practicas',
  standalone: true,
  imports: [RouterLink, FormsModule, DatePipe, EtiquetaPipe, SenalEstadoComponent, TiraMetricasComponent, CargaSenalComponent, EstadoVacioComponent, DistribucionDocentesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'cerrarMenu($event)' },
  styles: [`
    :host { display: block; --enlace: var(--signal-default); --peligro: var(--status-critical); }
    :host-context([data-theme="dark"]) { --text-muted: #94aeac; }
    :host-context([data-theme="light"]) { --enlace: #03587a; --peligro: #b8231f; }
    .sr { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .cod { font-family: var(--fuente-mono); }

    /* ── Encabezado compacto ── */
    .cabecera { display: flex; gap: 12px 32px; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; animation: entra 200ms var(--ease-out) both; }
    .kicker { margin: 0; font: 600 12px/16px var(--fuente); letter-spacing: .08em; text-transform: uppercase; color: var(--text-secondary); }
    .cabecera h1 { margin: 2px 0 2px; font: 600 24px/30px var(--fuente); letter-spacing: -.02em; color: var(--text-primary); }
    .cabecera .ayuda { margin: 0; max-width: 92ch; font-size: 13px; line-height: 20px; color: var(--text-secondary); }
    .accion {
      display: inline-flex; align-items: center; gap: 10px; min-height: 38px; padding: 0 16px; font: 600 14px/20px var(--fuente);
      color: var(--text-primary); text-decoration: none; border: 1px solid var(--border-strong); border-radius: 6px;
      background: color-mix(in srgb, var(--text-primary) 5%, transparent); transition: border-color 160ms var(--ease-out), background 160ms var(--ease-out);
    }
    .acciones-cab { display: flex; gap: 8px; flex-wrap: wrap; }
    button.accion { cursor: pointer; }
    .accion:hover { text-decoration: none; border-color: color-mix(in srgb, var(--signal-active) 60%, var(--border-strong)); }
    .accion.primaria { color: var(--text-inverse); background: var(--signal-active); border-color: transparent; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%); }

    .tira { margin: 12px 0 0; animation: entra 200ms var(--ease-out) 30ms both; }

    /* ── Barra de herramientas: búsqueda + filtros (divulgación) + señal + acciones + conteo ── */
    .herramientas { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0 0; padding: 8px 0; border-top: 1px solid var(--vd-regla, var(--border-subtle)); border-bottom: 1px solid var(--vd-regla, var(--border-subtle)); }
    .buscar { position: relative; flex: 1 1 320px; max-width: 460px; }
    .buscar svg { position: absolute; left: 11px; top: 11px; width: 16px; height: 16px; fill: none; stroke: var(--text-muted); stroke-width: 1.8; stroke-linecap: round; }
    .ctl {
      height: 38px; padding: 0 10px; font: inherit; font-size: 13px; color: var(--text-primary);
      background: var(--vd-campo, color-mix(in srgb, var(--surface-raised) 70%, transparent)); border: 1px solid var(--border-default); border-radius: 6px;
      transition: border-color 160ms var(--ease-out);
    }
    .ctl:hover { border-color: var(--border-strong); }
    .ctl:focus-visible, .bt:focus-visible { outline: 2px solid var(--signal-active); outline-offset: 1px; }
    .buscar .ctl { width: 100%; padding-left: 34px; }
    select.ctl { padding-right: 28px; }
    .bt {
      display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px; font: 500 13px/1 var(--fuente); cursor: pointer;
      color: var(--text-primary); background: transparent; border: 1px solid var(--border-default); border-radius: 6px;
      transition: border-color 160ms var(--ease-out), background 160ms var(--ease-out);
    }
    .bt:hover { border-color: var(--border-strong); background: color-mix(in srgb, var(--text-primary) 5%, transparent); }
    .bt[aria-expanded="true"] { border-color: color-mix(in srgb, var(--signal-active) 60%, var(--border-strong)); }
    .bt.primario { color: var(--text-inverse); background: var(--signal-active); border-color: transparent; font-weight: 600; }
    .bt:disabled { opacity: .55; cursor: default; }
    .bt svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .contador { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; display: inline-grid; place-items: center; font: 600 11px/1 var(--fuente-mono); color: var(--text-inverse); background: var(--signal-active); }
    .conteo { margin-left: auto; font: 500 12px/16px var(--fuente-mono); color: var(--text-secondary); }

    .panel { display: grid; gap: 12px 16px; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); padding: 16px 0 14px; border-bottom: 1px solid var(--vd-regla, var(--border-subtle)); animation: abre 180ms var(--ease-out) both; }
    .panel[hidden] { display: none; }
    .panel label { display: grid; gap: 4px; font-size: 12px; font-weight: 600; color: var(--text-secondary); }
    .panel .ctl { width: 100%; }

    /* ── Lista estructurada ── */
    .cabecera + .lista-zona { margin-top: 20px; }
    .lista-zona { margin-top: 8px; min-height: 200px; animation: entra 200ms var(--ease-out) 60ms both; }
    table.lista { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
    .lista thead th { padding: 8px 12px; text-align: left; font: 600 11px/16px var(--fuente); letter-spacing: .06em; text-transform: uppercase; color: var(--text-secondary); background: color-mix(in srgb, var(--surface-canvas) 92%, transparent); border-bottom: 1px solid var(--border-default); white-space: nowrap; }
    .lista td { padding: 11px 12px; vertical-align: top; overflow-wrap: normal; word-break: normal; hyphens: manual; border-bottom: 1px solid var(--vd-regla, var(--border-subtle)); color: var(--text-primary); }
    .lista tbody tr { position: relative; transition: background 160ms var(--ease-out); }
    .lista tbody tr:hover { background: color-mix(in srgb, var(--text-primary) 4%, transparent); }
    .lista tbody tr:hover td:first-child { box-shadow: inset 2px 0 0 color-mix(in srgb, var(--signal-active) 70%, transparent); }
    /* Práctica actual del estudiante: borde de señal + tono. */
    .lista tbody tr.actual { background: color-mix(in srgb, var(--signal-active) 7%, transparent); }
    .lista tbody tr.actual td:first-child { box-shadow: inset 2px 0 0 var(--signal-active); }
    .nombre { font-size: 14px; font-weight: 600; line-height: 20px; }
    .nombre a { color: var(--text-primary); text-decoration: none; }
    .nombre a:hover { color: var(--enlace); text-decoration: underline; }
    .nombre a:focus-visible { outline: 2px solid var(--signal-active); outline-offset: 2px; border-radius: 2px; }
    .meta { margin-top: 2px; font-size: 12px; line-height: 16px; color: var(--text-secondary); }
    .meta .cod, .sub .cod { color: var(--text-muted); }
    .cap { display: inline-block; margin-left: 6px; padding: 0 6px; border: 1px solid var(--border); border-radius: 999px; font-size: 11px; line-height: 16px; color: var(--text-secondary); vertical-align: 1px; }
    .sub { margin-top: 2px; font-size: 12px; line-height: 16px; color: var(--text-secondary); }
    .motivos { list-style: none; margin: 4px 0 0; padding: 0; font-size: 12px; line-height: 16px; color: var(--text-secondary); max-width: 32ch; }
    .motivos[data-tono='en_riesgo'] { color: var(--peligro); }
    .motivos li + li { margin-top: 2px; }
    .criterios { margin: 0 0 12px; font-size: 13px; line-height: 20px; color: var(--text-secondary); }
    .criterios summary { cursor: pointer; font-weight: 600; color: var(--text-primary); }
    .criterios ul { margin: 8px 0 0; padding-left: 18px; }
    .nw { white-space: nowrap; }

    /* Avance: telemetría compacta (porcentaje mono + microseñal de 40 px). */
    .tel { display: grid; grid-template-columns: 56px 40px auto; align-items: center; gap: 2px 8px; font-size: 12px; line-height: 18px; white-space: nowrap; }
    .tel .tel-et { color: var(--text-secondary); }
    .tel .pista-av { position: relative; height: 3px; border-radius: 2px; background: var(--border-default); overflow: hidden; }
    .tel .pista-av i { position: absolute; inset: 0 auto 0 0; width: var(--p); background: var(--signal-default); border-radius: 2px; }
    .tel .pista-av.ok i { background: var(--status-success); }
    .tel b { font: 500 12px/18px var(--fuente-mono); color: var(--text-primary); }
    .ir { width: 44px; text-align: right; }
    .sub .k { color: var(--text-muted); }
    .sin-exigidos { font-size: 12px; color: var(--text-secondary); }
    /* Menú de acciones por fila: <details> nativo (teclado y lector de pantalla sin JS propio). */
    .menu-acc { position: relative; display: inline-block; }
    .menu-acc > summary { list-style: none; display: inline-grid; place-items: center; width: 36px; height: 36px; border: 1px solid transparent; border-radius: var(--r-sm, 6px);
      color: var(--text-secondary); cursor: pointer; font: 700 18px/1 var(--fuente); transition: background-color 160ms var(--ease-out), color 160ms var(--ease-out); }
    .menu-acc > summary::-webkit-details-marker { display: none; }
    .menu-acc > summary:hover, .menu-acc[open] > summary { color: var(--text-primary); border-color: var(--border-subtle); background: var(--superficie-2, transparent); }
    .menu-acc > summary:focus-visible { outline: 2px solid var(--signal-active); outline-offset: 2px; }
    .menu-acc ul { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 220px; margin: 0; padding: 6px; list-style: none; text-align: left;
      background: var(--superficie, var(--bg-elevated)); border: 1px solid var(--border-subtle); border-radius: var(--r-md, 8px); box-shadow: 0 10px 30px rgb(0 0 0 / .18); }
    .menu-acc li a { display: block; padding: 9px 10px; border-radius: 6px; color: var(--text-primary); text-decoration: none; font-size: 14px; line-height: 18px; }
    .menu-acc li a:hover, .menu-acc li a:focus-visible { background: var(--superficie-2, rgb(127 127 127 / .12)); outline: none; }
    .menu-acc li a.principal { font-weight: 600; }

    @keyframes entra { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    @keyframes abre { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) {
      .cabecera, .tira, .lista-zona, .panel { animation: none; }
      .lista tbody tr, .menu-acc > summary, .ctl, .bt, .accion { transition: none; }
    }

    /* Tableta: fuera las columnas secundarias; identidad, estado y avance se conservan. */
    @media (width < 1280px) { .lista .c-docente { display: none; } }
    @media (width < 1180px) { .lista .c-periodo { display: none; } }

    /* Móvil: cada práctica es una fila apilada (práctica · estado · contexto · avance · acción). */
    @media (width < 900px) {
      .cabecera h1 { font-size: 22px; line-height: 28px; }
      .buscar { flex-basis: 100%; max-width: none; }
      .conteo { flex-basis: 100%; margin-left: 0; }
      table.lista, .lista tbody { display: block; }
      .lista thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      .lista tbody tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; padding: 12px 4px; border-bottom: 1px solid var(--vd-regla, var(--border-subtle)); }
      .lista td { display: block; padding: 0; border: 0; }
      .lista .c-estudiante { grid-column: 1; }
      .lista .c-estado { grid-column: 2; grid-row: 1; text-align: right; }
      .lista .c-practica, .lista .c-avance, .lista .c-senal { grid-column: 1 / -1; }
      .lista .c-docente { display: none; }
      .lista .c-periodo { display: flex; gap: 10px; align-items: baseline; grid-column: 1 / -1; font-size: 12px; }
      .lista .c-periodo .sub { margin: 0; }
      .lista .ir { grid-column: 2; grid-row: 2; justify-self: end; width: auto; }
      .lista tbody tr.actual td:first-child, .lista tbody tr:hover td:first-child { box-shadow: none; }
      .lista tbody tr.actual { box-shadow: inset 2px 0 0 var(--signal-active); padding-left: 10px; }
      .tel { grid-template-columns: auto 40px auto auto 40px auto; justify-content: start; column-gap: 8px; }
      .tel b:nth-of-type(1) { margin-right: 12px; }
    }
  `],
  template: `
    @let interno = sesion.esInterno();
    @let estudiante = sesion.rol() === 'estudiante';
    <header class="cabecera">
      <div>
        <p class="kicker">Prácticas</p>
        <h1>{{ estudiante ? 'Mi práctica' : 'Gestión de prácticas' }}</h1>
        <p class="ayuda">
          @if (estudiante) {
            Su registro del periodo y el avance documental por momentos. Abra el expediente para cargar documentos y hablar con su docente.
          } @else {
            Consulta y validación de los registros del periodo vigente y de los anteriores. El alcance se aplica en el servidor: lo que no le corresponde no llega al navegador.
          }
        </p>
      </div>
      @if (estudiante) {
        <a routerLink="/registro" class="accion primaria">Registrar mi práctica</a>
      } @else if (esCoordinacionOAdmin()) {
        <div class="acciones-cab">
          @if (puedeDistribuir()) {
            <button #botonDistribuir type="button" class="accion" (click)="abrirDistribucion(botonDistribuir)">Distribuir estudiantes</button>
          }
          <a routerLink="/registro" class="accion">Registro FUR administrativo</a>
        </div>
      }
    </header>
    @if (puedeDistribuir()) {
      <sipra-distribucion-docentes [periodos]="periodos()" [periodoFiltro]="f.periodo" (aplicada)="consultar()" />
    }

    @if (interno) {
      @if (!cargando()) { <sipra-tira-metricas class="tira compacta" [metricas]="metricas()" etiqueta="Cifras del listado" /> }

      <div class="herramientas" role="search" aria-label="Buscar y filtrar prácticas">
        <div class="buscar">
          <label for="f-busqueda" class="sr">Buscar</label>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
          <input id="f-busqueda" class="ctl" type="search" [(ngModel)]="f.busqueda" (keyup.enter)="consultar()"
                 placeholder="Documento, correo institucional o nombre del estudiante" />
        </div>
        <button type="button" class="bt" [attr.aria-expanded]="panelAbierto()" aria-controls="filtros-practicas" (click)="panelAbierto.set(!panelAbierto())">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
          Filtros
          @if (filtrosActivos(); as n) { <span class="contador" [attr.aria-label]="n + ' filtros activos'">{{ n }}</span> }
        </button>
        <select class="ctl" [ngModel]="filtroSenal()" (ngModelChange)="filtroSenal.set($event)" aria-label="Señal de acompañamiento">
          <option value="">Todas las señales</option>
          <option value="en_riesgo">En riesgo</option>
          <option value="requiere_atencion">Requiere atención</option>
          <option value="al_dia">Al día</option>
        </select>
        <button type="button" class="bt primario" (click)="consultar()" [disabled]="cargando()">Filtrar</button>
        <button type="button" class="bt" (click)="limpiar()">Limpiar</button>
        <span class="conteo" aria-live="polite">{{ visibles().length }} registro(s)</span>
      </div>

      <div class="panel" id="filtros-practicas" [hidden]="!panelAbierto()">
        <label for="f-periodo">Periodo
          <select id="f-periodo" class="ctl" [(ngModel)]="f.periodo">
            <option value="">Todos</option>
            @for (p of periodos(); track p.codigo) { <option [value]="p.codigo">{{ p.codigo }} · {{ p.nombre }}</option> }
          </select>
        </label>
        <label for="f-programa">Programa <input id="f-programa" class="ctl" [(ngModel)]="f.programa" placeholder="Código, p. ej. ADM-PRO" /></label>
        <label for="f-regional">Regional <input id="f-regional" class="ctl" [(ngModel)]="f.regional" placeholder="Bogotá, Medellín…" /></label>
        <label for="f-modalidad">Modalidad de práctica
          <select id="f-modalidad" class="ctl" [(ngModel)]="f.modalidad">
            <option value="">Todas</option>
            @for (m of modalidades(); track m.modalidad) { <option [value]="m.modalidad">{{ m.etiquetaSgp }}</option> }
          </select>
        </label>
        <label for="f-estado">Estado
          <select id="f-estado" class="ctl" [(ngModel)]="f.estado">
            <option value="">Todos</option>
            @for (e of estados; track e.valor) { <option [value]="e.valor">{{ e.etiqueta }}</option> }
          </select>
        </label>
        <label for="f-asignacion">Asignación docente
          <select id="f-asignacion" class="ctl" [(ngModel)]="f.asignacion">
            <option value="">Todas</option><option value="asignado">Asignado</option><option value="sin_asignacion">Sin asignación</option>
          </select>
        </label>
        <label for="f-nivel">Nivel de práctica
          <select id="f-nivel" class="ctl" [(ngModel)]="f.nivel">
            <option value="">Todos</option><option value="tecnico">Técnico</option><option value="tecnologo">Tecnólogo</option><option value="profesional">Profesional</option>
          </select>
        </label>
        <label for="f-desde">Movimiento desde <input id="f-desde" class="ctl" type="date" [(ngModel)]="f.movimientoDesde" /></label>
        <label for="f-hasta">Movimiento hasta <input id="f-hasta" class="ctl" type="date" [(ngModel)]="f.movimientoHasta" /></label>
        <label for="f-cargado">% cargados mínimo <input id="f-cargado" class="ctl" type="number" min="0" max="100" [(ngModel)]="f.cargadoMinimo" /></label>
        <label for="f-aprobado">% aprobados mínimo <input id="f-aprobado" class="ctl" type="number" min="0" max="100" [(ngModel)]="f.aprobadoMinimo" /></label>
        @if (interno) {
          <label for="f-capacitacion">Capacitación
            <select id="f-capacitacion" class="ctl" [(ngModel)]="f.capacitacion">
              <option value="">Todas</option><option value="solo">Solo capacitación</option><option value="excluir">Sin capacitación</option>
              @if (esAdmin()) { <option value="retiradas">Capacitación retirada</option> }
            </select>
          </label>
        }
        @if (esAdmin()) {
          <label for="f-cap-docente">Docente responsable
            <select id="f-cap-docente" class="ctl" [(ngModel)]="f.capacitacionDocente">
              <option value="">Todos</option>
              @for (d of docentesCapacitacion(); track d.id) { <option [value]="d.id">{{ d.nombre }}</option> }
            </select>
          </label>
          <label for="f-cap-escenario">Escenario de capacitación
            <select id="f-cap-escenario" class="ctl" [(ngModel)]="f.capacitacionEscenario">
              <option value="">Todos</option>
              @for (e of escenariosCapacitacion; track e.codigo) { <option [value]="e.codigo">{{ e.codigo }} · {{ e.titulo }}</option> }
            </select>
          </label>
        }
        <label for="f-cantidad">Cantidad
          <select id="f-cantidad" class="ctl" [(ngModel)]="f.cantidad">
            <option [ngValue]="50">50</option><option [ngValue]="200">200</option><option [ngValue]="500">500</option>
          </select>
        </label>
      </div>
    }

    <section class="lista-zona" aria-label="Listado de prácticas">
      @if (cargando()) {
        <sipra-carga-senal texto="Consultando prácticas…" />
      } @else if (visibles().length === 0) {
        @if (estudiante) {
          <sipra-estado-vacio titulo="Sin práctica registrada" texto="Aún no tiene una práctica registrada en este periodo.">
            <a routerLink="/registro" class="accion primaria" style="margin-top:8px">Registrar mi práctica</a>
          </sipra-estado-vacio>
        } @else if (hayFiltros()) {
          <sipra-estado-vacio titulo="Sin resultados para estos filtros" texto="No hay registros que coincidan con el filtro.">
            <button type="button" class="bt" style="margin-top:8px" (click)="limpiar()">Limpiar filtros</button>
          </sipra-estado-vacio>
        } @else {
          <sipra-estado-vacio titulo="Sin resultados" texto="No hay registros que coincidan con el filtro." />
        }
      } @else {
        @if (interno) {
          <details class="criterios">
            <summary>¿Cómo se calcula la señal?</summary>
            <ul>
              <li><b>En riesgo:</b> tercer reenvío del mismo documento; obligación vencida o a punto de vencer; práctica activa que pasó su fecha de fin sin ningún documento.</li>
              <li><b>Requiere atención:</b> días sin actividad; segundo reenvío; documentos devueltos o en revisión, o ningún documento, con el inicio a 15 días o menos.</li>
              <li><b>Al día:</b> ningún motivo anterior. Una práctica recién inscrita sin documentos (0/0) está al día hasta que se acerca su inicio. Las prácticas terminadas no llevan señal de alerta.</li>
            </ul>
          </details>
        }
        <table class="lista">
          <thead>
            <tr>
              <th scope="col" class="c-estudiante">Estudiante</th>
              <th scope="col" class="c-practica">Práctica</th>
              <th scope="col" class="c-periodo">Periodo</th>
              <th scope="col" class="c-docente">Docente</th>
              <th scope="col" class="c-estado">Estado</th>
              <th scope="col" class="c-avance">Cargados / aprobados</th>
              @if (interno) { <th scope="col" class="c-senal">Señal</th> }
              <th scope="col" class="ir"><span class="sr">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            @for (p of visibles(); track p.id; let primero = $first) {
              <tr [class.actual]="estudiante && primero">
                <td class="c-estudiante">
                  <div class="nombre"><a [routerLink]="['/practicas', p.id]">{{ p.estudianteNombre }}</a>@if (p.capacitacion) { <span class="cap" title="Estudiante sintético de capacitación docente">{{ p.capacitacion.etiqueta }}</span> }</div>
                  @if (detalleCapacitacion(p.capacitacion); as dc) { <div class="meta cap-detalle">{{ dc }}</div> }
                  <div class="meta">{{ p.programaId }} · {{ p.ciclo | etiqueta }}{{ p.regional ? ' · ' + p.regional : '' }}@if (p.numeroFur) { · <span class="cod">FUR {{ p.numeroFur }}</span> }</div>
                </td>
                <td class="c-practica">
                  <div>{{ p.modalidad | etiqueta }}</div>
                  <div class="sub">{{ p.empresaRazonSocial ?? '—' }}</div>
                </td>
                <td class="c-periodo nw">
                  <div class="cod">{{ p.periodoAcademico }}</div>
                  <div class="sub"><span class="cod">{{ p.ultimaActividad | date: 'd MMM y' }}</span></div>
                </td>
                <td class="c-docente">{{ p.tutorNombre ?? (veDocente() ? 'Sin asignación' : '—') }}</td>
                <td class="c-estado">
                  <!-- Estado de la práctica = operativo institucional; el técnico solo como dato secundario, con otro nombre. -->
                  <sipra-senal-estado [tono]="tonoOperativo(p.estadoOperativo)" [texto]="p.etiquetaEstadoOperativo" />
                  @if (detalle(p.estado); as d) { <div class="sub"><span class="k">{{ d.etiqueta }}:</span> {{ d.valor }}</div> }
                </td>
                <td class="c-avance">
                  @if (veAvance() && p.avance.exigidos === 0) {
                    <span class="sin-exigidos">{{ avanceTexto(p.avance) }}</span>
                  } @else if (veAvance()) {
                    <div class="tel">
                      <span class="tel-et">Cargados</span><span class="pista-av" aria-hidden="true"><i [style.--p]="p.avance.porcentajeCargado + '%'"></i></span><b>{{ p.avance.porcentajeCargado }} %</b>
                      <span class="tel-et">Aprobados</span><span class="pista-av ok" aria-hidden="true"><i [style.--p]="p.avance.porcentajeAprobado + '%'"></i></span><b>{{ p.avance.porcentajeAprobado }} %</b>
                    </div>
                  } @else { — }
                </td>
                @if (interno) {
                  <td class="c-senal">
                    <sipra-senal-estado [valor]="p.senal" />
                    @if (p.disparadoresSenal.length > 0) {
                      <ul class="motivos" [attr.data-tono]="p.senal" aria-label="Motivo de la señal">
                        @for (m of p.disparadoresSenal; track m) { <li>{{ m }}</li> }
                      </ul>
                    }
                  </td>
                }
                <td class="ir">
                  <details class="menu-acc">
                    <summary [attr.aria-label]="'Acciones para la práctica de ' + p.estudianteNombre">⋮</summary>
                    <ul>
                      <li><a class="principal" [routerLink]="['/practicas', p.id]">Ver expediente</a></li>
                      @if (p.acciones.cambiarEstado) { <li><a [routerLink]="['/practicas', p.id]" [queryParams]="{ accion: 'estado' }">Cambiar estado</a></li> }
                      @if (p.acciones.editar) { <li><a [routerLink]="['/practicas', p.id]" [queryParams]="{ accion: 'editar' }">Editar práctica</a></li> }
                      @if (p.acciones.carta && !estudiante) { <li><a routerLink="/registro" [queryParams]="{ practica: p.id, periodo: p.periodoAcademico }">Carta de presentación</a></li> }
                      @if (p.acciones.historial) { <li><a [routerLink]="['/practicas', p.id]" [queryParams]="{ accion: 'historial' }">Ver historial</a></li> }
                    </ul>
                  </details>
                </td>
              </tr>
            }
          </tbody>
        </table>
      }
    </section>
  `,
})
export class PracticasComponent implements OnInit {
  readonly sesion = inject(SesionService);
  protected readonly tonoOperativo = tonoEstadoOperativo;
  protected readonly detalle = detalleEstado;
  protected readonly avanceTexto = textoAvance;
  /** Esc (escuchado en el host) cierra el menú de acciones de la fila donde está el foco y devuelve el foco a su «⋮». */
  cerrarMenu(evento: Event): void {
    const menu = (evento.target as Element | null)?.closest<HTMLDetailsElement>('details.menu-acc');
    if (menu?.open) { menu.open = false; menu.querySelector('summary')?.focus(); }
  }
  /** El avance documental y el docente solo se muestran a quien los recibe del servidor. */
  readonly veAvance = computed(() => tieneRol(['estudiante', 'tutor', 'coordinador', 'analista', 'director', 'administrador'], this.sesion.rol()));
  readonly esAdmin = computed(() => this.sesion.rol() === 'administrador');
  readonly escenariosCapacitacion = ESCENARIOS_CAPACITACION;
  readonly detalleCapacitacion = detalleCapacitacion;
  /** Docentes responsables ya vistos (se conservan al filtrar, para poder cambiar de docente sin limpiar). */
  private readonly docentesVistos = signal<{ id: string; nombre: string }[]>([]);
  readonly docentesCapacitacion = computed(() => this.docentesVistos());
  readonly esCoordinacionOAdmin = computed(() => tieneRol(['coordinador', 'analista', 'administrador'], this.sesion.rol()));
  /** G6 · distribuir estudiantes entre docentes facilitadores: solo coordinación y analista. */
  readonly puedeDistribuir = computed(() => puedeDistribuir(this.sesion.rol()));
  private readonly distribucion = viewChild(DistribucionDocentesComponent);
  abrirDistribucion(origen: HTMLElement): void { void this.distribucion()?.abrir(origen); }
  readonly veDocente = computed(() => !tieneRol(['empresa', 'extension'], this.sesion.rol()));
  private readonly api = inject(ApiService);

  readonly practicas = signal<Practica[]>([]);
  readonly periodos = signal<Periodo[]>([]);
  readonly modalidades = signal<ModalidadCatalogo[]>([]);
  readonly cargando = signal(true);
  readonly filtroSenal = signal('');
  readonly panelAbierto = signal(false);

  /** Filtros del formulario (objeto mutable enlazado con ngModel). */
  readonly f = { ...FILTROS_INICIALES };

  readonly estados = [
    { valor: 'inscrita', etiqueta: 'Inscrito (registro)' }, { valor: 'documentacion', etiqueta: 'Inscrito (en documentación)' },
    { valor: 'en_validacion', etiqueta: 'Inscrito (en validación)' }, { valor: 'activa', etiqueta: 'En práctica' },
    { valor: 'finalizada', etiqueta: 'En práctica (finalizada)' }, { valor: 'certificada', etiqueta: 'Cerrado' },
    { valor: 'reprobada', etiqueta: 'Reprueba' }, { valor: 'anulada', etiqueta: 'Anulado' },
    { valor: 'suspendida', etiqueta: 'Suspendida' }, { valor: 'cancelada', etiqueta: 'Cancelada' },
  ];

  readonly visibles = computed(() => {
    const senal = this.filtroSenal();
    return this.practicas().filter((p) => !senal || p.senal === senal);
  });

  /** Cifras del listado visible: conteos directos sobre lo que ya llegó (sin lógica nueva). */
  readonly metricas = computed<MetricaV3[]>(() => {
    const v = this.visibles();
    const de = `de ${v.length}`;
    return [
      { n: v.length, t: 'En el listado', tono: 'info', contexto: 'registros' },
      { n: v.filter((p) => p.estado === 'activa').length, t: 'En práctica', tono: 'ok', contexto: de },
      { n: v.filter((p) => p.senal === 'requiere_atencion').length, t: 'Requieren atención', tono: 'aviso', contexto: de },
      { n: v.filter((p) => p.senal === 'en_riesgo').length, t: 'En riesgo', tono: 'peligro', contexto: de },
    ];
  });

  /** Filtros del panel distintos del valor inicial (la búsqueda y la señal están a la vista). */
  filtrosActivos(): number {
    const claves = ['periodo', 'programa', 'regional', 'modalidad', 'estado', 'asignacion', 'nivel', 'movimientoDesde', 'movimientoHasta', 'cargadoMinimo', 'aprobadoMinimo', 'cantidad', 'capacitacion', 'capacitacionDocente', 'capacitacionEscenario'] as const;
    return claves.filter((k) => (this.f[k] ?? '') !== (FILTROS_INICIALES[k] ?? '')).length;
  }

  hayFiltros(): boolean {
    return this.filtrosActivos() > 0 || !!this.f.busqueda.trim() || !!this.filtroSenal();
  }

  async ngOnInit(): Promise<void> {
    if (this.sesion.esInterno()) {
      void firstValueFrom(this.api.listarPeriodos()).then((p) => this.periodos.set(p)).catch(() => undefined);
      void firstValueFrom(this.api.catalogoModalidades()).then((m) => this.modalidades.set(m)).catch(() => undefined);
    }
    await this.consultar();
  }

  async consultar(): Promise<void> {
    this.cargando.set(true);
    try {
      const lista = await firstValueFrom(this.api.listarPracticas({
        ...this.f,
        cargadoMinimo: this.f.cargadoMinimo ?? undefined,
        aprobadoMinimo: this.f.aprobadoMinimo ?? undefined,
      }));
      this.practicas.set(lista);
      if (this.esAdmin()) this.docentesVistos.set(docentesResponsables([...this.docentesVistos().map((d) => ({ etiqueta: '', docenteId: d.id, docenteNombre: d.nombre })), ...lista.map((p) => p.capacitacion)]));
    } catch {
      this.practicas.set([]);
    } finally {
      this.cargando.set(false);
    }
  }

  async limpiar(): Promise<void> {
    Object.assign(this.f, { ...FILTROS_INICIALES });
    this.filtroSenal.set('');
    await this.consultar();
  }
}
