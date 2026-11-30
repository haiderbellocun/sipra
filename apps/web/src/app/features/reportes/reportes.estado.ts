import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { AvisosService } from '@core/ui/avisos.service';
import { descargarBlob, leerError, nombreDeCabecera } from '@shared/utils/errores';
import {
  DetalleAnalitica, FILTROS_VACIOS, FiltrosAnalitica, ReporteAnalitica, SegmentoAnalitica, cantidadFiltros, parametros, quitar,
} from './reportes-analitica.util';
import {
  FILTROS_FUENTE_VACIOS, FiltrosFuente, FuenteReporte, ReporteFuentes, cantidadFiltrosFuente, mensajeErrorFuente, parametrosFuente,
  pestanaTrasCambioDeFuente,
} from './reportes-fuentes.util';

export type PestanaReportes = 'general' | 'estudiantes' | 'organizaciones' | 'documentos' | 'periodos' | 'exportaciones';

/** Opciones de filtro aprendidas de las respuestas (solo valores que existen en los datos del alcance). */
interface Opciones {
  periodos: string[]; escuelas: { codigo: string; nombre: string; programas: string[] }[];
  ciclos: string[]; semestres: number[]; modalidades: string[]; estados: string[]; empresas: (string | null)[];
}

/**
 * Estado de la pantalla de Reportes (una instancia por pantalla) y ÚNICO contexto de filtros: cada gráfica, el detalle y
 * el CSV leen `filtros`. Una selección en cualquier gráfica (cross-filter) cambia este contexto y todo se recalcula en el
 * servidor. El detalle (tabla granular) sigue abierto y se recarga con el nuevo contexto.
 */
@Injectable()
export class ReportesEstado {
  private readonly api = inject(ApiService);
  private readonly avisos = inject(AvisosService);

  readonly pestana = signal<PestanaReportes>('general');
  readonly filtros = signal<FiltrosAnalitica>(FILTROS_VACIOS);
  readonly datos = signal<ReporteAnalitica | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly opciones = signal<Opciones>({ periodos: [], escuelas: [], ciclos: [], semestres: [], modalidades: [], estados: [], empresas: [] });

  readonly segmento = signal<SegmentoAnalitica | null>(null);
  readonly buscar = signal('');
  readonly detalle = signal<DetalleAnalitica | null>(null);
  readonly cargandoDetalle = signal(false);
  readonly errorDetalle = signal<string | null>(null);
  readonly exportando = signal(false);

  readonly activos = computed(() => cantidadFiltros(this.filtros()));
  /** Dev sintético: periodos del dataset de pruebas (del servidor, derivados de los datos; nunca un número fijo). */
  readonly dataset = signal<readonly string[] | null>(null);
  /** El contexto de periodos es exactamente el del dataset. */
  readonly presetActivo = computed(() => {
    const d = this.dataset(), p = this.filtros().periodos;
    return !!d && d.length === p.length && d.every((x) => p.includes(x));
  });
  /** Contexto inicial: el dataset en dev sintético; sin él, todo el alcance. «Limpiar» vuelve aquí. */
  readonly inicial = computed<FiltrosAnalitica>(() => ({ ...FILTROS_VACIOS, periodos: [...(this.dataset() ?? [])] }));
  readonly enInicio = computed(() => {
    const f = this.filtros(), i = this.inicial();
    return cantidadFiltros({ ...f, periodos: [] }) === 0 && f.periodos.length === i.periodos.length && i.periodos.every((x) => f.periodos.includes(x));
  });
  private presetAplicado = false;
  readonly programas = computed(() => {
    const escuela = this.filtros().escuela;
    const lista = this.opciones().escuelas.filter((e) => !escuela || e.codigo === escuela).flatMap((e) => e.programas);
    return [...new Set(lista)].sort();
  });
  readonly nombreEscuela = (codigo: string): string => this.opciones().escuelas.find((e) => e.codigo === codigo)?.nombre ?? codigo;
  /** Nombres de programa aprendidos (solo existen con el mapping sintético de dev); sin nombre se muestra el código. */
  private readonly nombresPrograma = signal<Record<string, string>>({});
  readonly nombrePrograma = (codigo: string): string => this.nombresPrograma()[codigo] ?? codigo;
  /** Nombres de sección CIIU y municipio DIVIPOLA aprendidos de las respuestas (catálogos reales). '' = sin dato. */
  private readonly nombresSector = signal<Record<string, string>>({});
  private readonly nombresCiudad = signal<Record<string, string>>({});
  readonly nombreSector = (codigo: string): string => (codigo === '' ? 'Sin información' : this.nombresSector()[codigo] ?? codigo);
  readonly nombreCiudad = (codigo: string): string => (codigo === '' ? 'Sin municipio registrado' : this.nombresCiudad()[codigo] ?? codigo);

  private turno = 0;
  private turnoDetalle = 0;

  // ── Fuente (H5): «Actual» es la vista operativa de siempre; «Histórico» y «Todos» usan su propio contexto de filtros ──
  /** Fuente elegida. Por omisión «Actual»: la pantalla se comporta exactamente como antes de H5. */
  readonly fuente = signal<FuenteReporte>('current');
  readonly filtrosFuente = signal<FiltrosFuente>(FILTROS_FUENTE_VACIOS);
  readonly datosFuente = signal<ReporteFuentes | null>(null);
  readonly cargandoFuente = signal(false);
  readonly errorFuente = signal<string | null>(null);
  /** Periodos vistos en las respuestas por fuente (la barra de periodos no se encoge al filtrar). */
  readonly periodosFuente = signal<{ clave: string; etiqueta: string }[]>([]);
  readonly activosFuente = computed(() => cantidadFiltrosFuente(this.filtrosFuente()));
  readonly porFuente = computed(() => this.fuente() !== 'current');
  private turnoFuente = 0;

  /** Cambia la fuente. Volver a «Actual» no recarga nada: sus datos siguen vigentes. */
  cambiarFuente(f: FuenteReporte): void {
    if (f === this.fuente()) return;
    this.fuente.set(f);
    // Estudiantes, Documentos y Exportaciones no existen en Histórico ni en Todos: se pasa a General, sin pantalla intermedia.
    this.pestana.set(pestanaTrasCambioDeFuente(this.pestana(), f));
    if (f === 'current') { this.turnoFuente += 1; this.cargandoFuente.set(false); this.errorFuente.set(null); return; }
    // Las respuestas de otra fuente no se muestran mientras llega la nueva (serían cifras de otro universo).
    if (this.datosFuente()?.fuente !== f) this.datosFuente.set(null);
    void this.cargarFuente();
  }

  async cargarFuente(): Promise<void> {
    const fuente = this.fuente();
    if (fuente === 'current') return;
    const mio = ++this.turnoFuente;
    this.cargandoFuente.set(true);
    this.errorFuente.set(null);
    try {
      const r = await firstValueFrom(this.api.reporteFuentes(parametrosFuente(fuente, this.filtrosFuente())));
      if (mio !== this.turnoFuente) return;
      this.datosFuente.set(r);
      this.periodosFuente.update((v) => {
        const m = new Map(v.map((p) => [p.clave, p]));
        for (const p of r.dimensiones.periodo) m.set(p.clave, { clave: p.clave, etiqueta: p.etiqueta });
        return [...m.values()].sort((a, b) => a.clave.localeCompare(b.clave, 'es', { numeric: true }));
      });
    } catch (e) {
      if (mio === this.turnoFuente) this.errorFuente.set(mensajeErrorFuente(e instanceof HttpErrorResponse ? e.status : null, leerError(e)));
    } finally {
      if (mio === this.turnoFuente) this.cargandoFuente.set(false);
    }
  }

  filtrarFuente(cambio: Partial<FiltrosFuente>): void {
    this.filtrosFuente.update((f) => ({ ...f, ...cambio }));
    void this.cargarFuente();
  }

  /** Cross-filter en la vista por fuente: elegir de nuevo el valor activo lo quita. */
  alternarFuente<K extends Exclude<keyof FiltrosFuente, 'periodos'>>(clave: K, valor: FiltrosFuente[K]): void {
    this.filtrarFuente({ [clave]: this.filtrosFuente()[clave] === valor ? '' : valor } as Partial<FiltrosFuente>);
  }

  alternarPeriodoFuente(periodo: string): void {
    const p = this.filtrosFuente().periodos;
    this.filtrarFuente({ periodos: p.includes(periodo) ? p.filter((x) => x !== periodo) : [...p, periodo] });
  }

  quitarFuente(clave: keyof FiltrosFuente): void {
    this.filtrarFuente({ [clave]: clave === 'periodos' ? [] : '' } as Partial<FiltrosFuente>);
  }

  limpiarFuente(): void {
    this.filtrosFuente.set(FILTROS_FUENTE_VACIOS);
    void this.cargarFuente();
  }

  async cargar(): Promise<void> {
    const mio = ++this.turno;
    this.cargando.set(true);
    this.error.set(null);
    try {
      const r = await firstValueFrom(this.api.reporteAnalitica(parametros(this.filtros())));
      if (mio !== this.turno) return;
      // Primera carga en dev sintético: el contexto inicial es el dataset (antes de pintar, sin parpadeo de «Todos»).
      if (!this.presetAplicado) {
        this.presetAplicado = true;
        if (r.dataset?.periodos.length) {
          this.dataset.set(r.dataset.periodos);
          if (this.activos() === 0) { this.filtros.set(this.inicial()); return this.cargar(); }
        }
      }
      this.datos.set(r);
      this.aprender(r);
    } catch (e) {
      if (mio === this.turno) this.error.set(leerError(e));
    } finally {
      if (mio === this.turno) this.cargando.set(false);
    }
  }

  /** Cambia el contexto. Un programa elegido fija su escuela como contexto; cambiar de escuela suelta el programa ajeno. */
  filtrar(cambio: Partial<FiltrosAnalitica>): void {
    this.filtros.update((f) => {
      const nuevo = { ...f, ...cambio };
      if (cambio.escuela !== undefined && cambio.escuela !== f.escuela && cambio.programa === undefined) nuevo.programa = '';
      if (cambio.programa) {
        const escuela = this.opciones().escuelas.find((e) => e.programas.includes(cambio.programa as string));
        if (escuela && !cambio.escuela) nuevo.escuela = escuela.codigo;
      }
      return nuevo;
    });
    this.recargar();
  }

  /** Cross-filter: elegir de nuevo el valor activo lo quita (alternar). */
  alternar<K extends Exclude<keyof FiltrosAnalitica, 'periodos'>>(clave: K, valor: FiltrosAnalitica[K]): void {
    if (this.filtros()[clave] === valor) this.quitar(clave);
    else this.filtrar({ [clave]: valor } as Partial<FiltrosAnalitica>);
  }

  alternarPeriodo(periodo: string): void {
    const actuales = this.filtros().periodos;
    this.filtrar({ periodos: actuales.includes(periodo) ? actuales.filter((p) => p !== periodo) : [...actuales, periodo] });
  }

  quitar(clave: keyof FiltrosAnalitica): void {
    this.filtros.update((f) => quitar(f, clave));
    this.recargar();
  }

  /** Vuelve al contexto inicial (el dataset en dev sintético; todo el alcance en los demás ambientes). */
  limpiar(): void {
    this.filtros.set(this.inicial());
    this.recargar();
  }

  /** Contexto «Dataset v4» (dev sintético): sus periodos, conservando los demás filtros. */
  aplicarDataset(): void {
    const d = this.dataset();
    if (d) this.filtrar({ periodos: [...d] });
  }

  /** Abre la tabla granular del contexto (opcionalmente con un recorte documental). */
  async abrirDetalle(segmento: SegmentoAnalitica = {}): Promise<void> {
    this.segmento.set(segmento);
    await this.cargarDetalle();
  }

  async cargarDetalle(): Promise<void> {
    const segmento = this.segmento();
    if (!segmento) return;
    const mio = ++this.turnoDetalle;
    this.errorDetalle.set(null);
    this.cargandoDetalle.set(true);
    try {
      const d = await firstValueFrom(this.api.reporteAnaliticaDetalle(parametros(this.filtros(), segmento, this.buscar())));
      if (mio === this.turnoDetalle) this.detalle.set(d);
    } catch (e) {
      if (mio === this.turnoDetalle) this.errorDetalle.set(leerError(e));
    } finally {
      if (mio === this.turnoDetalle) this.cargandoDetalle.set(false);
    }
  }

  cerrarDetalle(): void {
    this.turnoDetalle += 1;
    this.segmento.set(null);
    this.detalle.set(null);
    this.errorDetalle.set(null);
    this.cargandoDetalle.set(false);
    this.buscar.set('');
  }

  /** CSV del contexto (y del recorte y la búsqueda de la tabla). Filtrado y auditado en el servidor. */
  async exportar(): Promise<void> {
    this.exportando.set(true);
    try {
      const r = await firstValueFrom(this.api.reporteAnaliticaCsv(parametros(this.filtros(), this.segmento() ?? {}, this.buscar())));
      descargarBlob(r.body as Blob, nombreDeCabecera(r.headers.get('content-disposition'), 'reporte-analitico.csv'));
      this.avisos.exito(`CSV generado con ${r.headers.get('x-filas') ?? '?'} fila(s) y registrado en la auditoría.`);
    } catch (e) {
      this.avisos.error(leerError(e));
    } finally {
      this.exportando.set(false);
    }
  }

  private recargar(): void {
    void this.cargar();
    if (this.segmento()) void this.cargarDetalle();
  }

  private aprender(r: ReporteAnalitica): void {
    this.nombresSector.update((n) => ({ ...n, ...r.etiquetas.sectores }));
    this.nombresCiudad.update((n) => ({ ...n, ...r.etiquetas.ciudades }));
    const nombres = Object.fromEntries(r.programas.filter((p) => p.nombre).map((p) => [p.programa, p.nombre as string]));
    if (Object.keys(nombres).length) this.nombresPrograma.update((n) => ({ ...n, ...nombres }));
    this.opciones.update((o) => {
      const escuelas = new Map(o.escuelas.map((e) => [e.codigo, { ...e, programas: [...e.programas] }]));
      for (const e of r.escuelas) {
        const previa = escuelas.get(e.escuela);
        const programas = new Set([...(previa?.programas ?? []), ...e.programas.map((p) => p.programa)]);
        escuelas.set(e.escuela, { codigo: e.escuela, nombre: e.nombre, programas: [...programas] });
      }
      const unir = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])];
      return {
        periodos: r.periodosDisponibles,
        escuelas: [...escuelas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)),
        ciclos: unir(o.ciclos, r.niveles.map((n) => n.ciclo)),
        semestres: unir(o.semestres, r.semestres.flatMap((s) => (s.semestre === null ? [] : [s.semestre]))).sort((a, b) => a - b),
        modalidades: unir(o.modalidades, r.modalidades.map((m) => m.modalidad)).sort(),
        estados: unir(o.estados, r.estadosPractica.map((e) => e.estado)).sort(),
        empresas: unir(o.empresas, r.empresas.map((e) => e.empresa)),
      };
    });
  }
}
