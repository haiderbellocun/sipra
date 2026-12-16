import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { AvisosService } from '@core/ui/avisos.service';
import {
  CarpetaS3, DetalleCarpetaS3, EjecucionEvaluacionS3, EstadoEvaluacionS3Respuesta, IdentidadReveladaS3, IdentidadS3, ObjetoS3, PaginadoS3, ReglaS3, VinculoS3,
} from '@core/models/inventario-s3.model';
import { leerError } from '@shared/utils/errores';
import {
  ROTULO_ESTADO, ROTULO_IDENTIDAD, ROTULO_PROCESO, ROTULO_VALIDACION, ROTULO_VINCULO, motivoRegla, rotuloRegla, textoValidacion, tonoValidacion, barraIndeterminada, bytesTexto, duracionTexto, enMarcha, entero, pendientesContenido, porSegundo, textoDatos,
  CEDULA_SIN_CLAVE, porcentajeTexto, puedeCancelar, textoCedula, puedeIniciar, puedePausar, puedeReanudar, puedeReintentar, rotuloTipo, textoEtapa, textoProgreso, tonoEstado,
  tonoIdentidad, tonoVinculo,
} from './inventario-s3.util';

/** Consulta de estado mientras la evaluación avanza (polling ligero; el frontend nunca consulta S3). */
export const INTERVALO_SONDEO_MS = 2500;
const CONFIRMACION = 'EVALUAR TODO';

/**
 * Evaluación documental S3 (contingencia del SGP, §7.38). Solo administración («Administrador institucional»).
 * Monitorea el trabajo (que corre en un trabajador independiente del navegador): descubrir → evaluar → resolver →
 * consolidar, y permite consultar carpeta → práctica → estudiante → documentos. La cédula se muestra ENMASCARADA; en claro
 * solo con «Ver cédula», que el servidor audita.
 */
@Component({
  selector: 'sipra-evaluacion-documental-s3',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display:grid; gap:var(--sp-4); }
    .intro summary { cursor:pointer; font-weight:600; font-size:var(--fs-sm); min-height:36px; display:flex; align-items:center; width:fit-content; }
    .cabecera { display:grid; gap:var(--sp-3); }
    .cabecera header { display:flex; flex-wrap:wrap; gap:var(--sp-2) var(--sp-4); align-items:center; }
    .cabecera h2 { margin:0; font-size:var(--fs-lg); flex:1 1 18rem; }
    .mono { font-family:var(--fuente-mono, ui-monospace, monospace); font-size:var(--fs-xs); }
    .bucket { color:var(--texto-tenue); font-size:var(--fs-sm); }
    .etapa { font-weight:600; font-size:var(--fs-sm); margin:0; }
    .mensaje { font-size:var(--fs-sm); color:var(--texto-tenue); margin:0; }
    .barra { position:relative; height:10px; border-radius:5px; background:var(--superficie-2); overflow:hidden; border:1px solid var(--borde); }
    .barra i { position:absolute; inset:0 auto 0 0; background:var(--marca); border-radius:5px; transition:width .4s ease; }
    .barra.indeterminada i { width:30%; animation:vaiven 1.4s ease-in-out infinite; }
    .barra.validacion i { background:var(--ok, var(--marca)); }
    .reglas { display:grid; gap:var(--sp-1); margin:0; padding:0; list-style:none; }
    .reglas li { display:grid; grid-template-columns:minmax(10rem,14rem) auto 1fr; gap:var(--sp-2); align-items:baseline; font-size:var(--fs-sm); padding:4px 0; border-bottom:1px solid var(--borde); }
    .reglas .motivo { color:var(--texto-tenue); font-size:var(--fs-xs); }
    @keyframes vaiven { 0% { left:-30%; } 100% { left:100%; } }
    @media (prefers-reduced-motion: reduce) { .barra i { transition:none; } .barra.indeterminada i { animation:none; width:100%; opacity:.35; } }
    .progreso { display:flex; flex-wrap:wrap; justify-content:space-between; gap:var(--sp-2); font-size:var(--fs-sm); font-variant-numeric:tabular-nums; }
    .progreso strong { font-size:var(--fs-lg); }
    h3.sub { margin:var(--sp-2) 0 0; font-size:var(--fs-xs); text-transform:uppercase; letter-spacing:.06em; color:var(--texto-tenue); }
    .resumen { display:grid; gap:var(--sp-2) var(--sp-4); grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr)); margin:0; padding:var(--sp-2) 0;
      border-top:1px solid var(--borde); border-bottom:1px solid var(--borde); }
    .resumen div { display:grid; gap:2px; } .resumen dt { font-size:var(--fs-xs); color:var(--texto-tenue); }
    .resumen dd { margin:0; font-weight:600; font-size:var(--fs-sm); font-variant-numeric:tabular-nums; }
    .controles { display:flex; flex-wrap:wrap; gap:var(--sp-2); align-items:end; }
    .controles .campo { margin:0; max-width:140px; }
    .confirmar { display:grid; gap:var(--sp-2); padding:var(--sp-3); border:1px solid var(--aviso); border-radius:var(--r-sm); background:var(--aviso-suave); }
    .confirmar p { margin:0; font-size:var(--fs-sm); }
    .tabla-envoltura { overflow-x:auto; }
    table { width:100%; min-width:900px; border-collapse:collapse; font-size:var(--fs-sm); }
    th, td { text-align:left; padding:var(--sp-2); border-bottom:1px solid var(--borde); vertical-align:top; overflow-wrap:normal; }
    th { font-size:var(--fs-xs); color:var(--texto-tenue); text-transform:uppercase; letter-spacing:.04em; font-weight:600; }
    td.num { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
    td.mono, td.nw { white-space:nowrap; }
    tr.fila { cursor:pointer; } tr.fila:hover { background:var(--superficie-2); } tr.fila.sel { background:var(--marca-suave); }
    tr.fila:focus-visible { outline:2px solid var(--marca); outline-offset:-2px; }
    .tipos { display:flex; flex-wrap:wrap; gap:4px; } .tipos .etiqueta { white-space:nowrap; }
    .paginacion { display:flex; gap:var(--sp-2); align-items:center; justify-content:flex-end; font-size:var(--fs-sm); padding-top:var(--sp-2); }
    .filtros { display:flex; flex-wrap:wrap; gap:var(--sp-2) var(--sp-3); align-items:end; margin-bottom:var(--sp-2); }
    .filtros .campo { margin:0; }
    .marca { display:flex; gap:6px; align-items:center; font-size:var(--fs-sm); min-height:36px; }
    .detalle { display:grid; gap:var(--sp-3); }
    .detalle h3 { margin:0; font-size:var(--fs-md, 1rem); }
    .nota { font-size:var(--fs-xs); color:var(--texto-tenue); margin:0; }
  `],
  template: `
    <details class="intro">
      <summary>Qué es la evaluación documental S3</summary>
      <p class="pista" style="max-width:76ch;margin:var(--sp-2) 0 0">
        SIPRA evalúa en SOLO LECTURA todos los documentos que el SGP guardó en <span class="mono">{{ config()?.bucket }}/{{ config()?.prefijo }}</span>.
        Cada carpeta es una práctica del SGP (su nombre es el MD5 del id de la práctica): se relaciona con la práctica y el estudiante del histórico,
        se lee el contenido de cada documento en este equipo (texto nativo u OCR local, sin servicios externos), se clasifica y se extraen datos
        estructurados. La cédula se obtiene de los propios documentos con reglas de evidencia y se guarda cifrada. El proceso corre en un trabajador
        independiente: esta pantalla solo lo monitorea y lo controla.
      </p>
    </details>

    @if (!config()?.habilitada && cargado()) {
      <p class="tarjeta vacio">La contingencia S3 no está habilitada en la API de este ambiente: se puede monitorear, pero no iniciar desde aquí.</p>
    }
    @if (cargado() && config() && !config()!.cedulasDisponibles) {
      <p class="tarjeta vacio" role="status" data-cedulas-no-disponibles>
        Cédulas no disponibles en este servicio: falta la clave de identidad de la contingencia (CONTINGENCIA_S3_CLAVE_PII). Las
        cédulas guardadas siguen cifradas en la base y no se pierden; aquí se muestran como «{{ sinClave }}» hasta configurar la clave.
      </p>
    }

    <section class="tarjeta cabecera" aria-labelledby="t-ev">
      <header>
        <h2 id="t-ev">Evaluación documental S3 <span class="bucket mono">{{ config()?.bucket }}/{{ config()?.prefijo }}</span></h2>
        @if (ej(); as e) { <span [class]="'etiqueta etiqueta--' + tono(e)">{{ rotuloEstado[e.estado] }}</span> }
      </header>

      @if (ej(); as e) {
        <p class="etapa">{{ etapa(e) }}{{ e.alcance === 'prueba' ? ' · prueba de ' + e.limiteCarpetas + ' carpetas' : ' · evaluación completa' }}</p>
        <h3 class="sub">Procesamiento documental</h3>
        <div class="progreso"><span>{{ progreso(e) }}</span><strong>{{ pct(e.porcentaje) }}</strong></div>
        <div class="barra" [class.indeterminada]="indeterminada(e)" role="progressbar" aria-label="Procesamiento documental"
             aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="e.porcentaje" [attr.aria-valuetext]="progreso(e)">
          <i [style.width.%]="e.porcentaje ?? 0"></i>
        </div>
        <h3 class="sub">Validación de reglas institucionales</h3>
        <div class="progreso"><span>{{ validacion(e) }}</span><strong>{{ pct(e.porcentajeValidacion) }}</strong></div>
        <div class="barra validacion" [class.indeterminada]="e.porcentajeValidacion === null" role="progressbar" aria-label="Validación de reglas"
             aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="e.porcentajeValidacion" [attr.aria-valuetext]="validacion(e)">
          <i [style.width.%]="e.porcentajeValidacion ?? 0"></i>
        </div>
        @if (e.mensaje) { <p class="mensaje" aria-live="polite">{{ e.mensaje }}</p> }

        @if (e.etapa === 'descubriendo') {
          <dl class="resumen">
            <div><dt>Páginas S3 recorridas</dt><dd>{{ n(e.paginasContadas) }}</dd></div>
            <div><dt>Documentos encontrados</dt><dd>{{ n(e.objetosContados) }}</dd></div>
            <div><dt>Carpetas encontradas</dt><dd>{{ n(e.carpetasContadas) }}</dd></div>
            <div><dt>Volumen encontrado</dt><dd>{{ bytes(e.bytesContados) }}</dd></div>
            <div><dt>Objetos/segundo</dt><dd>{{ ps(e.objetosPorMinuto) }}</dd></div>
            <div><dt>Tiempo transcurrido</dt><dd>{{ dur(e.segundosActivos) }}</dd></div>
          </dl>
        } @else {
          <h3 class="sub">Documentos</h3>
          <dl class="resumen">
            <div><dt>Descubiertos</dt><dd>{{ n(e.totalObjetos) }}</dd></div>
            <div><dt>Clasificados por nombre</dt><dd>{{ n(e.objetosProcesados) }}</dd></div>
            <div><dt>Pendientes de contenido</dt><dd>{{ n(pendientes(e)) }}</dd></div>
            <div><dt>Procesados (terminales)</dt><dd>{{ n(e.documentosEvaluados) }}</dd></div>
            <div><dt>Con contenido leído</dt><dd>{{ n(e.documentosContenido) }}</dd></div>
            <div><dt>OCR</dt><dd>{{ n(e.documentosOcr) }}</dd></div>
            <div><dt>Ilegibles</dt><dd>{{ n(e.documentosIlegibles) }}</dd></div>
            <div><dt>No soportados</dt><dd>{{ n(e.documentosNoSoportados) }}</dd></div>
            <div><dt>Errores definitivos</dt><dd>{{ n(e.documentosError) }}{{ e.errorCodigo ? ' · ' + e.errorCodigo : '' }}</dd></div>
          </dl>
          <h3 class="sub">Identidad</h3>
          <dl class="resumen">
            <div><dt>Carpetas totales</dt><dd>{{ n(e.carpetas) }} ({{ n(e.carpetasEvaluadas) }} evaluadas)</dd></div>
            <div><dt>Prácticas relacionadas</dt><dd>{{ n(e.practicasRelacionadas) }}</dd></div>
            <div><dt>Prácticas no disponibles</dt><dd>{{ n(e.practicasNoDisponibles) }}</dd></div>
            <div><dt>Estudiantes relacionados</dt><dd>{{ n(e.estudiantes) }}</dd></div>
            <div><dt>Cédulas exactas</dt><dd>{{ n(e.cedulasExact) }}</dd></div>
            <div><dt>Probables</dt><dd>{{ n(e.cedulasProbable) }}</dd></div>
            <div><dt>Ambiguas</dt><dd>{{ n(e.cedulasAmbiguous) }}</dd></div>
            <div><dt>Sin identificar</dt><dd>{{ n(e.cedulasUnmatched) }}</dd></div>
          </dl>
          <h3 class="sub">Validación</h3>
          <dl class="resumen">
            <div><dt>Validados (terminales)</dt><dd>{{ n(e.validacionesTerminales) }}</dd></div>
            <div><dt>Cumplen</dt><dd>{{ n(e.valCumple) }}</dd></div>
            <div><dt>No cumplen</dt><dd>{{ n(e.valNoCumple) }}</dd></div>
            <div><dt>Requieren revisión</dt><dd>{{ n(e.valRequiereRevision) }}</dd></div>
            <div><dt>No aplica</dt><dd>{{ n(e.valNoAplica) }}</dd></div>
            <div><dt>No evaluables</dt><dd>{{ n(e.valNoEvaluable) }}</dd></div>
            <div><dt>Errores de validación</dt><dd>{{ n(e.valError) }}</dd></div>
          </dl>
          <h3 class="sub">Métricas</h3>
          <dl class="resumen">
            <div><dt>Documentos/minuto</dt><dd>{{ n(e.objetosPorMinuto) }}</dd></div>
            <div><dt>Carpetas/minuto</dt><dd>{{ n(e.carpetasPorMinuto) }}</dd></div>
            <div><dt>Leído desde S3</dt><dd>{{ bytes(e.bytesLeidos) }}</dd></div>
            <div><dt>No determinados</dt><dd>{{ n(e.noDeterminados) }}</dd></div>
            <div><dt>Llamadas S3 (List/Get)</dt><dd>{{ n(e.llamadasList) }} / {{ n(e.llamadasGet) }}</dd></div>
            <div><dt>Errores AWS</dt><dd>{{ n(e.erroresAws) }}</dd></div>
            <div><dt>Duración media</dt><dd>{{ e.duracionMediaMs === null ? '—' : n(e.duracionMediaMs) + ' ms' }}</dd></div>
            <div><dt>Tiempo transcurrido</dt><dd>{{ dur(e.segundosActivos) }}</dd></div>
            <div><dt>Última actualización</dt><dd>{{ hora(e.actualizadoEn) }}</dd></div>
          </dl>
        }
      } @else if (cargado()) {
        <p class="mensaje">Aún no se ha ejecutado ninguna evaluación.</p>
      }

      <div class="controles">
        @if (puedeIniciar(ej())) {
          <button type="button" class="boton boton--primario compacto" [disabled]="ocupado() || !config()?.habilitada" (click)="confirmando.set(true)">Iniciar evaluación completa…</button>
          <div class="campo"><label for="lim">Carpetas de prueba</label><input id="lim" type="number" min="1" max="1000" [(ngModel)]="limite" /></div>
          <button type="button" class="boton compacto" [disabled]="ocupado() || !config()?.habilitada" (click)="iniciarPrueba()">Iniciar prueba</button>
        }
        @if (ej(); as e) {
          @if (puedePausar(e)) { <button type="button" class="boton compacto" [disabled]="ocupado()" (click)="accion('pausar')">Pausar</button> }
          @if (puedeReanudar(e)) { <button type="button" class="boton boton--primario compacto" [disabled]="ocupado()" (click)="accion('reanudar')">Reanudar</button> }
          @if (puedeCancelar(e)) { <button type="button" class="boton compacto" [disabled]="ocupado()" (click)="accion('cancelar')">Cancelar</button> }
          @if (puedeReintentar(e)) { <button type="button" class="boton compacto" [disabled]="ocupado()" (click)="accion('reintentar-errores')">Reintentar errores ({{ n(e.documentosError) }})</button> }
        }
      </div>
      @if (confirmando()) {
        <div class="confirmar" role="group" aria-labelledby="t-conf">
          <p id="t-conf"><strong>Evaluación completa de {{ config()?.bucket }}/{{ config()?.prefijo }}.</strong> Lee cada documento bajo demanda (GetObject, solo lectura)
            y lo evalúa en este equipo; puede tardar días y queda corriendo en el trabajador aunque cierre el navegador.</p>
          <div class="controles">
            <button type="button" class="boton boton--primario compacto" [disabled]="ocupado()" (click)="iniciarTodo()">Confirmar: evaluar todo</button>
            <button type="button" class="boton compacto" (click)="confirmando.set(false)">Volver</button>
          </div>
        </div>
      }
      <p class="nota">Cancelar o pausar nunca borra resultados. El trabajador se reanuda solo tras una falla de red o de AWS.</p>
    </section>

    <section class="tarjeta" aria-labelledby="t-carp">
      <h2 id="t-carp" style="font-size:var(--fs-lg)">Carpetas → práctica → estudiante → documentos</h2>
      <div class="filtros">
        <div class="campo"><label for="f-v">Práctica</label>
          <select id="f-v" [(ngModel)]="filtroVinculo" (ngModelChange)="buscar()">
            <option value="">Todas</option><option value="exact">Exacta</option><option value="practica_no_disponible">No disponible</option>
            <option value="ambiguous">Ambigua</option><option value="unmatched">Sin vínculo</option>
          </select></div>
        <div class="campo"><label for="f-id">Identidad</label>
          <select id="f-id" [(ngModel)]="filtroIdentidad" (ngModelChange)="buscar()">
            <option value="">Todas</option><option value="exact">Exacta</option><option value="probable">Probable</option>
            <option value="ambiguous">Ambigua</option><option value="unmatched">Sin identificar</option>
          </select></div>
        <div class="campo"><label for="f-i">Carpeta (inicio)</label>
          <input id="f-i" [(ngModel)]="filtroIdentificador" (keyup.enter)="buscar()" maxlength="32" autocomplete="off" /></div>
        <div class="campo"><label for="f-doc">Cédula</label>
          <input id="f-doc" [(ngModel)]="filtroDocumento" (keyup.enter)="buscar()" inputmode="numeric" maxlength="20" autocomplete="off" /></div>
        <label class="marca"><input type="checkbox" [(ngModel)]="filtroErrores" (ngModelChange)="buscar()" /> Con errores</label>
        <button type="button" class="boton compacto" (click)="buscar()">Buscar</button>
      </div>
      @if (carpetas(); as c) {
        @if (c.total === 0) { <p class="mensaje">No hay carpetas con ese filtro.</p> } @else {
          <div class="tabla-envoltura">
            <table>
              <thead><tr><th scope="col">Carpeta</th><th scope="col">Práctica SGP</th><th scope="col">Estudiante</th><th scope="col">Cédula</th>
                <th scope="col">Identidad</th><th scope="col" class="num">Evaluados / total</th><th scope="col" class="num">Errores</th><th scope="col">Tipos</th></tr></thead>
              <tbody>
                @for (f of c.filas; track f.id) {
                  <tr class="fila" [class.sel]="detalle()?.id === f.id" tabindex="0" (click)="abrir(f)" (keydown.enter)="abrir(f)">
                    <td class="mono">{{ f.identificador.slice(0, 12) }}…</td>
                    <td class="nw"><span [class]="'etiqueta etiqueta--' + tonoV(f.vinculoEstado)">{{ f.sourceRecordId ?? rotuloVinculo[f.vinculoEstado] }}</span></td>
                    <td class="mono">{{ f.estudiante ?? '—' }}</td>
                    <td class="mono">{{ cedula(f.cedula) }}</td>
                    <td><span [class]="'etiqueta etiqueta--' + tonoI(f.identidadEstado)">{{ rotuloIdentidad[f.identidadEstado] }}</span></td>
                    <td class="num">{{ n(f.documentosEvaluados) }} / {{ n(f.objetos) }}</td>
                    <td class="num">{{ n(f.documentosError) }}</td>
                    <td><span class="tipos">@for (t of f.tipos.slice(0, 3); track t.tipo) { <span class="etiqueta etiqueta--neutra">{{ tipo(t.tipo) }} · {{ t.cantidad }}</span> }</span></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="paginacion">
            <span>{{ n(c.total) }} carpetas · página {{ c.pagina }} de {{ paginas(c) }}</span>
            <button type="button" class="boton compacto" [disabled]="c.pagina <= 1" (click)="pagina.set(c.pagina - 1); cargarCarpetas()">Anterior</button>
            <button type="button" class="boton compacto" [disabled]="c.pagina >= paginas(c)" (click)="pagina.set(c.pagina + 1); cargarCarpetas()">Siguiente</button>
          </div>
        }
      }
    </section>

    @if (detalle(); as d) {
      <section class="tarjeta detalle" aria-labelledby="t-det">
        <h3 id="t-det">Carpeta <span class="mono">{{ d.identificador }}</span></h3>
        <dl class="resumen">
          <div><dt>Práctica SGP</dt><dd>{{ d.sourceRecordId ?? '—' }} · {{ rotuloVinculo[d.vinculoEstado] }}</dd></div>
          <div><dt>Método</dt><dd>{{ d.vinculoMetodo === 'md5_source_record_id' ? 'MD5 del id de práctica (exacto)' : (d.vinculoMetodo ?? '—') }}</dd></div>
          <div><dt>Estudiante (seudónimo)</dt><dd class="mono">{{ d.estudiante ?? '—' }}</dd></div>
          <div><dt>Prácticas del estudiante</dt><dd>{{ d.practicasDelEstudiante ?? '—' }}</dd></div>
          <div><dt>Identidad</dt><dd>{{ rotuloIdentidad[d.identidadEstado] }}{{ d.identidadMetodo === 'otra_practica_del_estudiante' ? ' · heredada de otra práctica' : '' }}</dd></div>
          <div><dt>Cédula</dt><dd class="mono">{{ revelada()?.cedula ?? cedula(d.cedula) }}
            @if (d.cedula && !revelada()) { <button type="button" class="boton compacto" style="margin-left:6px" (click)="verIdentidad(d.id)">Ver cédula</button> }</dd></div>
          @if (revelada()?.nombre) { <div><dt>Nombre (del certificado)</dt><dd>{{ revelada()!.nombre }}</dd></div> }
          @if (d.practica; as p) {
            <div><dt>Periodo</dt><dd>{{ p.periodo ?? '—' }}</dd></div>
            <div><dt>Programa</dt><dd>{{ p.programa ?? '—' }}</dd></div>
            <div><dt>Modalidad · estado</dt><dd>{{ p.modalidad ?? '—' }} · {{ p.estado ?? '—' }}</dd></div>
          }
          <div><dt>Documentos</dt><dd>{{ n(d.documentosEvaluados) }} / {{ n(d.objetos) }} · {{ bytes(d.bytes) }}</dd></div>
          <div><dt>Evidencia de identidad</dt><dd style="font-weight:400">{{ d.identidadEvidencia.join(', ') || '—' }}</dd></div>
        </dl>
        @if (objetos(); as o) {
          <div class="tabla-envoltura">
            <table>
              <thead><tr><th scope="col">Archivo</th><th scope="col">Tipo documental</th><th scope="col">Estado procesamiento</th><th scope="col">Método lectura</th>
                <th scope="col">Estado validación</th><th scope="col" class="num">Reglas ✓ / ✗ / ?</th><th scope="col">Datos</th><th scope="col" class="num">Tamaño</th></tr></thead>
              <tbody>
                @for (x of o.filas; track x.id) {
                  <tr class="fila" [class.sel]="docSel()?.id === x.id" tabindex="0" (click)="verReglas(x)" (keydown.enter)="verReglas(x)">
                    <td>{{ x.nombre }}@if (x.noObservado) { <span class="etiqueta etiqueta--aviso">no observado</span> }</td>
                    <td>{{ tipo(x.tipoDocumental) }}<br /><span class="nota">{{ metodoClas(x.clasificacionMetodo) }} · {{ x.clasificacionConfianza }}</span></td>
                    <td class="nw">{{ rotuloProceso[x.estadoProceso] }}{{ x.errorCodigo ? ' · ' + x.errorCodigo : '' }}</td>
                    <td class="nw">{{ x.lecturaMetodo ?? '—' }}{{ x.lecturaCalidad ? ' · ' + x.lecturaCalidad : '' }}</td>
                    <td class="nw"><span [class]="'etiqueta etiqueta--' + tonoVal(x.validacionEstado)">{{ rotuloValidacion[x.validacionEstado] }}</span></td>
                    <td class="num">{{ x.reglasCumplidas }} / {{ x.reglasIncumplidas }} / {{ x.reglasRevision }}</td>
                    <td>{{ resumenDatos(x) }}</td>
                    <td class="num">{{ bytes(x.tamano) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (o.total > o.tamano) {
            <div class="paginacion">
              <span>{{ n(o.total) }} documentos · página {{ o.pagina }} de {{ paginas(o) }}</span>
              <button type="button" class="boton compacto" [disabled]="o.pagina <= 1" (click)="cargarObjetos(d.id, o.pagina - 1)">Anterior</button>
              <button type="button" class="boton compacto" [disabled]="o.pagina >= paginas(o)" (click)="cargarObjetos(d.id, o.pagina + 1)">Siguiente</button>
            </div>
          }
          <p class="nota">Nombres de archivo con secuencias de 6 o más dígitos enmascaradas. «Ver cédula» queda en la auditoría. Seleccione un documento para ver sus reglas.</p>
          @if (docSel(); as ds) {
            <div class="detalle" aria-live="polite">
              <h3>{{ tipo(ds.tipoDocumental) }} · <span [class]="'etiqueta etiqueta--' + tonoVal(ds.validacionEstado)">{{ rotuloValidacion[ds.validacionEstado] }}</span></h3>
              @if (reglas(); as rs) {
                @if (rs.length === 0) { <p class="mensaje">{{ ds.validacionEstado === 'no_aplica' ? 'Sin regla institucional para este tipo de documento: se conservan su clasificación y sus datos.' : 'Aún sin reglas evaluadas.' }}</p> }
                <ul class="reglas">
                  @for (r of rs; track r.reglaId) {
                    <li>
                      <span>{{ rotuloRegla(r.reglaId) }}{{ r.central ? '' : ' (informativa)' }}</span>
                      <span [class]="'etiqueta etiqueta--' + tonoVal(r.resultado)">{{ rotuloValidacion[r.resultado] }}</span>
                      <span class="motivo">{{ motivo(r) ?? '' }}{{ r.fechaContextual ? ' · fecha de referencia ' + r.fechaContextual + ' (' + r.fuenteFecha + ')' : '' }}</span>
                    </li>
                  }
                </ul>
              }
            </div>
          }
        }
      </section>
    }
  `,
})
export class EvaluacionDocumentalS3Component implements OnInit {
  private readonly api = inject(ApiService);
  private readonly avisos = inject(AvisosService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly estado = signal<EstadoEvaluacionS3Respuesta | null>(null);
  protected readonly cargado = signal(false);
  protected readonly ocupado = signal(false);
  protected readonly confirmando = signal(false);
  protected readonly carpetas = signal<PaginadoS3<CarpetaS3> | null>(null);
  protected readonly detalle = signal<DetalleCarpetaS3 | null>(null);
  protected readonly revelada = signal<IdentidadReveladaS3 | null>(null);
  protected readonly objetos = signal<PaginadoS3<ObjetoS3> | null>(null);
  protected readonly pagina = signal(1);
  protected readonly docSel = signal<ObjetoS3 | null>(null);
  protected readonly reglas = signal<ReglaS3[] | null>(null);
  protected readonly config = computed(() => this.estado()?.configuracion ?? null);
  protected readonly sinClave = CEDULA_SIN_CLAVE;
  /** Enmascarada si existe; «sin clave» si el servicio no puede descifrar; «—» si la carpeta no tiene cédula. */
  protected cedula(enmascarada: string | null): string {
    return textoCedula(enmascarada, this.config()?.cedulasDisponibles ?? true);
  }
  protected readonly ej = computed(() => this.estado()?.ejecucion ?? null);

  protected limite = 20;
  protected filtroVinculo: VinculoS3 | '' = '';
  protected filtroIdentidad: IdentidadS3 | '' = '';
  protected filtroIdentificador = '';
  protected filtroDocumento = '';
  protected filtroErrores = false;
  protected readonly rotuloEstado = ROTULO_ESTADO;
  protected readonly rotuloVinculo = ROTULO_VINCULO;
  protected readonly rotuloIdentidad = ROTULO_IDENTIDAD;
  protected readonly rotuloProceso = ROTULO_PROCESO;
  protected readonly rotuloValidacion = ROTULO_VALIDACION;
  protected readonly rotuloRegla = rotuloRegla;
  protected readonly motivo = motivoRegla;
  protected readonly tonoVal = tonoValidacion;
  protected readonly validacion = textoValidacion;
  protected readonly n = entero;
  protected readonly pct = porcentajeTexto;
  protected readonly ps = porSegundo;
  protected readonly pendientes = pendientesContenido;
  protected readonly bytes = bytesTexto;
  protected readonly dur = duracionTexto;
  protected readonly etapa = textoEtapa;
  protected readonly progreso = textoProgreso;
  protected readonly tipo = rotuloTipo;
  protected readonly tono = (e: EjecucionEvaluacionS3) => tonoEstado(e.estado);
  protected readonly tonoV = tonoVinculo;
  protected readonly tonoI = tonoIdentidad;
  protected readonly indeterminada = barraIndeterminada;
  protected readonly puedeIniciar = puedeIniciar;
  protected readonly puedePausar = puedePausar;
  protected readonly puedeReanudar = puedeReanudar;
  protected readonly puedeCancelar = puedeCancelar;
  protected readonly puedeReintentar = puedeReintentar;
  protected readonly paginas = (p: { total: number; tamano: number }) => Math.max(1, Math.ceil(p.total / p.tamano));
  protected readonly hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO');
  protected readonly metodoClas = (m: string) => ({ filename: 'Por nombre', contenido_nativo: 'Por contenido', ocr_local: 'Por OCR local', manual: 'Manual' }[m] ?? m);
  protected readonly resumenDatos = (x: ObjetoS3): string => textoDatos(x.datos as Record<string, unknown> | null, x.identificaciones);

  private ultimoEstado: string | null = null;

  ngOnInit(): void {
    void this.refrescar();
    void this.cargarCarpetas();
    const reloj = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (enMarcha(this.ej())) void this.refrescar();
    }, INTERVALO_SONDEO_MS);
    this.destroyRef.onDestroy(() => clearInterval(reloj));
  }

  async refrescar(): Promise<void> {
    try {
      const r = await firstValueFrom(this.api.estadoInventarioS3());
      this.estado.set(r);
      const actual = r.ejecucion ? `${r.ejecucion.id}:${r.ejecucion.estado}` : null;
      if (this.ultimoEstado !== null && actual !== this.ultimoEstado) void this.cargarCarpetas();
      this.ultimoEstado = actual;
    } catch (e) {
      this.avisos.error(leerError(e, 'No fue posible consultar la evaluación.'));
    } finally {
      this.cargado.set(true);
    }
  }

  buscar(): void {
    this.pagina.set(1);
    void this.cargarCarpetas();
  }

  async cargarCarpetas(): Promise<void> {
    try {
      const doc = this.filtroDocumento.replace(/\D/g, '');
      this.carpetas.set(await firstValueFrom(doc
        ? this.api.buscarCarpetasPorDocumentoS3(doc, this.pagina())
        : this.api.carpetasInventarioS3({
          vinculo: this.filtroVinculo, identidad: this.filtroIdentidad, identificador: this.filtroIdentificador.trim().toLowerCase() || undefined,
          conErrores: this.filtroErrores || undefined, pagina: this.pagina(), tamano: 25,
        })));
    } catch (e) {
      this.avisos.error(leerError(e, 'No fue posible consultar las carpetas.'));
    }
  }

  async abrir(c: CarpetaS3): Promise<void> {
    try {
      this.revelada.set(null);
      this.docSel.set(null);
      this.detalle.set(await firstValueFrom(this.api.carpetaInventarioS3(c.id)));
      await this.cargarObjetos(c.id, 1);
    } catch (e) {
      this.avisos.error(leerError(e, 'No fue posible abrir la carpeta.'));
    }
  }

  async verReglas(x: ObjetoS3): Promise<void> {
    this.docSel.set(x);
    this.reglas.set(null);
    try {
      this.reglas.set(await firstValueFrom(this.api.reglasDocumentoS3(x.id)));
    } catch (e) {
      this.avisos.error(leerError(e, 'No fue posible consultar las reglas del documento.'));
    }
  }

  async verIdentidad(id: string): Promise<void> {
    try {
      this.revelada.set(await firstValueFrom(this.api.identidadCarpetaS3(id)));
    } catch (e) {
      this.avisos.error(leerError(e, 'No fue posible consultar la identidad.'));
    }
  }

  async cargarObjetos(id: string, pagina: number): Promise<void> {
    this.objetos.set(await firstValueFrom(this.api.objetosCarpetaInventarioS3(id, pagina)));
  }

  async iniciarPrueba(): Promise<void> {
    await this.ejecutar(() => firstValueFrom(this.api.iniciarInventarioS3({ alcance: 'prueba', limiteCarpetas: Number(this.limite) })), 'Prueba iniciada');
  }

  async iniciarTodo(): Promise<void> {
    await this.ejecutar(() => firstValueFrom(this.api.iniciarInventarioS3({ alcance: 'completo', confirmacion: CONFIRMACION })), 'Evaluación completa iniciada');
    this.confirmando.set(false);
  }

  async accion(a: 'pausar' | 'reanudar' | 'cancelar' | 'reintentar-errores'): Promise<void> {
    const e = this.ej();
    if (!e) return;
    const textos = { pausar: 'Pausa solicitada', reanudar: 'Evaluación reanudada', cancelar: 'Cancelación solicitada: los resultados se conservan',
      'reintentar-errores': 'Los documentos con error volvieron a la cola' };
    await this.ejecutar(() => firstValueFrom(this.api.accionInventarioS3(e.id, a)), textos[a]);
  }

  private async ejecutar(f: () => Promise<unknown>, exito: string): Promise<void> {
    this.ocupado.set(true);
    try {
      await f();
      this.avisos.exito(exito);
      await this.refrescar();
    } catch (e) {
      this.avisos.error(leerError(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
