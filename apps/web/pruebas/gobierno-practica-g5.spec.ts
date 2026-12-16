import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  CAMPOS_PRACTICA, FormularioPractica, cambiosFormulario, cuerpoModificacion, grupoEditable, problemasEdicion,
} from '../src/app/features/practicas/gobierno-practica';

// G5 · Gobierno y modificación controlada de prácticas (presentación). El servidor autoriza, valida y audita.
const src = (...p: string[]) => readFileSync(join(process.cwd(), 'src', 'app', ...p), 'utf8');
const comp = src('features', 'practicas', 'practica-gobierno.component.ts');
const plantilla = /template: `([\s\S]*?)`,\n\}\)/.exec(comp)?.[1] ?? '';
const exp = src('features', 'practicas', 'expediente.component.ts');
const plantillaExp = /template: `([\s\S]*?)`,\n\}\)/.exec(exp)?.[1] ?? '';
const api = src('core', 'services', 'api.service.ts');

const base: FormularioPractica = {
  modalidad: 'pasantia', area: 'TI', cargo: 'Practicante', tipoRemuneracion: 'remunerada', salario: '1300000', responsableArl: 'empresa',
  horario: 'L-V', ciudad: 'Bogotá', jefeInmediatoNombre: 'Jefe Sintético', jefeInmediatoCargo: 'Líder', jefeInmediatoCorreo: 'jefe@ejemplo.test',
  jefeInmediatoTelefono: '3000000000', funcionesRelevantes: 'Soporte',
  fechaInicio: '2026-08-18', fechaFin: '2026-11-27', periodoAcademico: '2026-2', empresaRazonSocial: 'Empresa Sintética', empresaNit: '901458772',
  tutorId: 't-1', horasRegistradas: '', nota: '',
};
const legible = (_c: keyof FormularioPractica, v: string) => v;

describe('G5 · formulario de la práctica', () => {
  it('sin cambios no hay resumen (Guardar queda deshabilitado)', () => {
    assert.deepEqual(cambiosFormulario(base, { ...base }, legible), []);
  });
  it('el resumen muestra «de → a» por campo', () => {
    const c = cambiosFormulario(base, { ...base, modalidad: 'contrato_aprendizaje', cargo: 'Aprendiz' }, legible);
    assert.deepEqual(c.map((x) => [x.etiqueta, x.de, x.a]), [['Modalidad', 'pasantia', 'contrato_aprendizaje'], ['Cargo', 'Practicante', 'Aprendiz']]);
  });
  it('el cuerpo envía SOLO lo que cambió, con justificación y versión (control optimista)', () => {
    const cuerpo = cuerpoModificacion(base, { ...base, cargo: 'Aprendiz' }, '  Ajuste pactado con la empresa ', 'v-1');
    assert.deepEqual(cuerpo, { justificacion: 'Ajuste pactado con la empresa', actualizadaEn: 'v-1', cargo: 'Aprendiz' });
  });
  it('el responsable de la ARL solo viaja si se cambió explícitamente (nunca se infiere de la modalidad)', () => {
    const cuerpo = cuerpoModificacion(base, { ...base, modalidad: 'contrato_aprendizaje' }, 'Cambio de modalidad acordado', 'v');
    assert.equal('responsableArl' in cuerpo, false);
    assert.equal(cuerpo['modalidad'], 'contrato_aprendizaje');
  });
  it('no se «borran» modalidad, remuneración ni responsable; pasar a no remunerada no envía salario', () => {
    const vacio = cuerpoModificacion(base, { ...base, responsableArl: '', tipoRemuneracion: '' }, 'Justificación suficiente', 'v');
    assert.equal('responsableArl' in vacio, false); assert.equal('tipoRemuneracion' in vacio, false);
    const nr = cuerpoModificacion(base, { ...base, tipoRemuneracion: 'no_remunerada' }, 'Justificación suficiente', 'v');
    assert.equal(nr['tipoRemuneracion'], 'no_remunerada'); assert.equal('salario' in nr, false);
    const sal = cuerpoModificacion(base, { ...base, salario: '1500000' }, 'Justificación suficiente', 'v');
    assert.equal(sal['salario'], 1500000);
  });
  it('justificación obligatoria (mínimo 10) y correo válido', () => {
    assert.ok(problemasEdicion(base, 'corta').justificacion);
    assert.equal(problemasEdicion(base, 'Motivo suficiente').justificacion, undefined);
    assert.ok(problemasEdicion({ ...base, jefeInmediatoCorreo: 'no-es-correo' }, 'Motivo suficiente').jefeInmediatoCorreo);
  });
  it('el estado técnico, la ARL verificada y los identificadores internos NO son campos editables', () => {
    const claves = CAMPOS_PRACTICA.map((c) => c.clave as string);
    for (const prohibido of ['estado', 'arlVerificada', 'empresaId', 'periodoId', 'cerradaEn']) assert.ok(!claves.includes(prohibido), prohibido);
  });
  it('cada campo pertenece a un grupo de permiso: fechas, datos o edición amplia', () => {
    const grupo = (c: string) => CAMPOS_PRACTICA.find((x) => x.clave === c)?.grupo;
    assert.equal(grupo('fechaInicio'), 'fechas'); assert.equal(grupo('fechaFin'), 'fechas');
    for (const c of ['periodoAcademico', 'empresaRazonSocial', 'empresaNit', 'tutorId', 'horasRegistradas', 'nota']) assert.equal(grupo(c), 'amplia', c);
    for (const c of ['modalidad', 'cargo', 'salario', 'responsableArl', 'jefeInmediatoCorreo']) assert.equal(grupo(c), 'datos', c);
  });
  it('grupos editables según permisos; con la práctica terminada solo administración, y nunca la vacante', () => {
    const docente = { estado: true, fechas: true, datos: false, amplia: false };
    const admin = { estado: true, fechas: true, datos: true, amplia: true };
    assert.equal(grupoEditable('fechas', docente, false), true);
    assert.equal(grupoEditable('datos', docente, false), false);
    assert.equal(grupoEditable('fechas', docente, true), false);
    assert.equal(grupoEditable('amplia', admin, true), true);
    assert.equal(grupoEditable('fechas', admin, true), true);
    assert.equal(grupoEditable('datos', admin, true), false);
    assert.equal(grupoEditable('fechas', undefined, false), false);
  });
  it('fechas, horas y nota viajan con su tipo; el fin no puede ser anterior al inicio; la nota con un decimal', () => {
    const c = cuerpoModificacion(base, { ...base, fechaFin: '2026-12-04', horasRegistradas: '320', nota: '4.5' }, 'Justificación suficiente', 'v');
    assert.deepEqual(c, { justificacion: 'Justificación suficiente', actualizadaEn: 'v', fechaFin: '2026-12-04', horasRegistradas: 320, nota: 4.5 });
    assert.ok(problemasEdicion({ ...base, fechaFin: '2026-08-01' }, 'Motivo suficiente').fechaFin);
    assert.ok(problemasEdicion({ ...base, nota: '4.55' }, 'Motivo suficiente').nota);
    assert.ok(problemasEdicion({ ...base, nota: '6' }, 'Motivo suficiente').nota);
    assert.ok(problemasEdicion({ ...base, horasRegistradas: '1.5' }, 'Motivo suficiente').horasRegistradas);
    const vacio = cuerpoModificacion(base, { ...base, fechaInicio: '', tutorId: '' }, 'Justificación suficiente', 'v');
    assert.equal('fechaInicio' in vacio, false); assert.equal('tutorId' in vacio, false);
  });
});

describe('G5 · componente de gobierno', () => {
  it('OnPush y <dialog> nativo para el editor y el cambio de estado', () => {
    assert.match(comp, /ChangeDetectionStrategy\.OnPush/);
    assert.match(plantilla, /<dialog #editor class="cajon"/);
    assert.match(plantilla, /<dialog #estado class="confirmar"/);
  });
  it('barra de acciones: «Cambiar estado» (principal) y «Editar práctica» solo con el permiso que proyecta el servidor', () => {
    assert.match(plantilla, /@if \(practica\(\)\.gobierno\?\.permisos\?\.estado\) \{\s*<button #botonEstado type="button" class="boton boton--primario"/);
    assert.match(plantilla, /@if \(puedeEditar\(\)\) \{\s*<button #botonEditar/);
    assert.ok(plantilla.indexOf('Cambiar estado') < plantilla.indexOf('Editar práctica'), 'Cambiar estado va primero');
    assert.match(plantilla, /<ng-content \/>/);
    // Los diálogos no se renderizan para quien no modifica.
    const j = plantilla.indexOf('@if (g.puedeModificar)');
    assert.ok(j > 0 && plantilla.indexOf('<dialog #editor') > j && plantilla.indexOf('<dialog #estado') > j);
  });
  it('abrirEstado admite un destino preferido (cierre excepcional desde el bloque de cierre) sin saltarse la confirmación', () => {
    assert.match(comp, /abrirEstado\(origen: HTMLElement \| null, preferido\?: EstadoOperativo\): void/);
    assert.match(comp, /d\.estado === preferido && this\.seleccionable\(d\)/);
  });
  it('Guardar deshabilitado sin cambios o con problemas; resumen de cambios visible', () => {
    assert.match(plantilla, /\[disabled\]="!puedeGuardar\(\) \|\| guardando\(\)"/);
    assert.match(comp, /puedeGuardar = computed\(\(\) => this\.cambios\(\)\.length > 0 && Object\.keys\(this\.problemas\(\)\)\.length === 0\)/);
    assert.match(plantilla, /Resumen de cambios/);
  });
  it('el diálogo de estado muestra el estado actual, los destinos bloqueados con su motivo y exige justificación', () => {
    assert.match(plantilla, /Estado actual: <strong>\{\{ g\.etiquetaEstadoOperativo \}\}<\/strong>/);
    assert.match(plantilla, /\[disabled\]="!seleccionable\(d\)"/);
    assert.match(plantilla, /@if \(d\.motivo\) \{ <small>\{\{ d\.motivo \}\}<\/small> \}/);
    assert.match(comp, /this\.justificacionEstado\(\)\.trim\(\)\.length >= JUSTIFICACION_MINIMA/);
  });
  it('cada sección del editor depende de su grupo de permiso', () => {
    assert.match(plantilla, /@if \(editable\('fechas'\)\) \{\s*<fieldset>\s*<legend>Fechas<\/legend>/);
    assert.match(plantilla, /@if \(editable\('amplia'\)\) \{\s*<fieldset>\s*<legend>Administración<\/legend>/);
    assert.match(plantilla, /@if \(editable\('datos'\)\) \{\s*<fieldset>\s*<legend>Práctica<\/legend>/);
  });
  it('cierre excepcional: solo cuando el servidor lo ofrece, con confirmación explícita y marcado en la petición', () => {
    assert.match(comp, /seleccionable\(d: DestinoOperativo\): boolean \{ return d\.disponible \|\| !!d\.cierreExcepcionalDisponible; \}/);
    assert.match(plantilla, /@if \(requiereExcepcion\(\)\)/);
    assert.match(plantilla, /Confirmo el cierre excepcional sin el 100 % del proceso/);
    assert.match(comp, /const posible = !!d\?\.disponible \|\| \(this\.requiereExcepcion\(\) && this\.excepcional\(\)\)/);
    assert.match(comp, /\.\.\.\(cierreExcepcional \? \{ cierreExcepcional: true \} : \{\}\)/);
  });
  it('el retroceso a «Inscrito» se advierte y usa el botón de peligro', () => {
    assert.match(plantilla, /@if \(destino\(\) === 'inscrito'\)/);
    assert.match(comp, /\['anulado', 'reprobado', 'inscrito'\]\.includes/);
  });
  it('usa las rutas G5 y envía la versión', () => {
    assert.match(api, /\/practicas\/\$\{id\}\/datos/);
    assert.match(api, /\/practicas\/\$\{id\}\/estado-operativo/);
    assert.match(comp, /actualizadaEn: this\.practica\(\)\.gobierno\?\.actualizadaEn/);
  });
  it('el expediente ya no tiene el editor de vacante ni los botones técnicos de transición; una sola instancia del gobierno', () => {
    assert.doesNotMatch(exp, /guardarVacante|puedeEditarVacante|transicionarPractica|transicionesPosibles/);
    assert.equal((plantillaExp.match(/<sipra-practica-gobierno /g) ?? []).length, 1);
    assert.match(plantillaExp, /<sipra-practica-gobierno \[practica\]="p" \(actualizada\)="recargar\(\)">/);
  });
});

describe('Historial de la práctica (solo lectura)', () => {
  const hist = src('features', 'practicas', 'practica-historial.component.ts');
  const plantillaHist = /template: `([\s\S]*?)`,\n\}\)/.exec(hist)?.[1] ?? '';
  it('OnPush, solo GET y sin acciones de edición o borrado', () => {
    assert.match(hist, /ChangeDetectionStrategy\.OnPush/);
    assert.match(api, /historialPractica\(id: string\): Observable<EntradaHistorial\[\]> \{\s*return this\.http\.get</);
    assert.doesNotMatch(api, /http\.(patch|put|post|delete)[^;]*\/historial/);
    assert.doesNotMatch(plantillaHist, /<button|\(click\)|<input|<textarea/);
  });
  it('muestra usuario y rol, fecha y hora, campo, anterior, nuevo y motivo; el dato personal sin valor', () => {
    assert.match(plantillaHist, /e\.actorNombre \?\? e\.actorCorreo/);
    assert.match(plantillaHist, /e\.actorRolEtiqueta/);
    assert.match(plantillaHist, /e\.ocurridoEn \| date: 'd MMM y, h:mm a'/);
    assert.match(plantillaHist, /<th scope="col">Campo<\/th><th scope="col">Anterior<\/th><th scope="col">Nuevo<\/th>/);
    assert.match(plantillaHist, /@if \(c\.datoPersonal\) \{\s*<td colspan="2" class="personal">Dato personal modificado \(el valor no se registra\)<\/td>/);
    assert.match(plantillaHist, /<strong>Motivo:<\/strong> \{\{ e\.motivo \}\}/);
  });
  it('el expediente ofrece la pestaña «Historial» según lo que proyecta el servidor (p.acciones.historial)', () => {
    assert.match(plantillaExp, /@if \(p\.acciones\.historial\) \{\s*<button type="button" role="tab"[^>]*>Historial<\/button>/);
    assert.match(plantillaExp, /@if \(pestana\(\) === 'historial' && p\.acciones\.historial\)/);
    assert.match(plantillaExp, /<sipra-practica-historial \[practicaId\]="p\.id" \[version\]="p\.gobierno\?\.actualizadaEn" \/>/);
  });
});
