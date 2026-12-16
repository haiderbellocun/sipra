import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { detalleEstado, textoAvance, tonoEstadoOperativo } from '../src/app/features/practicas/estado-practica.util';

// 0.69.0 · UX de Prácticas: acciones visibles sin explorar pestañas. Las reglas siguen en el servidor (p.acciones,
// gobierno.permisos); aquí se verifica que la interfaz solo MUESTRA lo que el servidor autoriza.
const src = (...p: string[]) => readFileSync(join(process.cwd(), 'src', 'app', ...p), 'utf8');
const plantillaDe = (c: string) => /template: `([\s\S]*?)`,\n\}\)/.exec(c)?.[1] ?? '';
const exp = src('features', 'practicas', 'expediente.component.ts');
const pExp = plantillaDe(exp);
const lista = src('features', 'practicas', 'practicas.component.ts');
const pLista = plantillaDe(lista);
const nav = src('layout', 'navegacion.ts');

describe('Estado de la práctica: operativo como principal, técnico como dato secundario', () => {
  it('el detalle técnico lleva otro nombre y solo aparece cuando aporta información', () => {
    assert.deepEqual(detalleEstado('en_validacion'), { etiqueta: 'Proceso documental', valor: 'En validación' });
    assert.deepEqual(detalleEstado('documentacion'), { etiqueta: 'Proceso documental', valor: 'En documentación' });
    assert.equal(detalleEstado('activa'), null);
    assert.equal(detalleEstado('certificada'), null);
    assert.equal(detalleEstado('inscrita'), null);
  });
  it('tonos por estado operativo', () => {
    assert.equal(tonoEstadoOperativo('en_practica'), 'ok');
    assert.equal(tonoEstadoOperativo('reprobado'), 'peligro');
    assert.equal(tonoEstadoOperativo('desconocido'), 'neutra');
  });
  it('listado y encabezado muestran etiquetaEstadoOperativo (del servidor) y ya no el par estado técnico + estadoSgp', () => {
    assert.match(pLista, /<sipra-senal-estado \[tono\]="tonoOperativo\(p\.estadoOperativo\)" \[texto\]="p\.etiquetaEstadoOperativo" \/>/);
    assert.doesNotMatch(pLista, /\{\{ p\.estadoSgp \}\}/);
    assert.match(pExp, /<span class="k">Estado de la práctica<\/span>/);
    assert.doesNotMatch(pExp, /\{\{ p\.estadoSgp \}\}/);
  });
});

describe('0 de 0 documentos: «Sin documentos exigidos», nunca 100 % ni riesgo por sí solo', () => {
  it('texto explícito', () => {
    assert.equal(textoAvance({ exigidos: 0, aprobados: 0 }), 'Sin documentos exigidos');
    assert.equal(textoAvance({ exigidos: 8, aprobados: 3 }), '3 de 8 aprobados');
  });
  it('el listado no pinta porcentajes cuando no hay exigidos', () => {
    assert.match(pLista, /@if \(veAvance\(\) && p\.avance\.exigidos === 0\) \{\s*<span class="sin-exigidos">\{\{ avanceTexto\(p\.avance\) \}\}<\/span>/);
  });
});

describe('Expediente: acciones en el encabezado, sin pasar por pestañas', () => {
  it('barra de acciones justo después del encabezado, antes de las pestañas', () => {
    const cab = pExp.indexOf('</header>');
    const barra = pExp.indexOf('<div class="barra-acciones">');
    const pestanas = pExp.indexOf('<div class="pestanas"');
    assert.ok(cab > 0 && barra > cab && pestanas > barra);
  });
  it('carta e historial se proyectan en la barra SOLO si el servidor los autoriza (p.acciones)', () => {
    assert.match(pExp, /@if \(p\.acciones\.carta && !esEstudiante\(\)\) \{\s*<a class="boton" routerLink="\/registro" \[queryParams\]="\{ practica: p\.id, periodo: p\.periodoAcademico \}">Carta de presentación<\/a>/);
    assert.match(pExp, /@if \(p\.acciones\.historial\) \{\s*<button type="button" class="boton" \(click\)="verHistorial\(\)">Ver historial<\/button>/);
    assert.match(pExp, /@if \(hayAcciones\(\)\) \{/);
  });
  it('la carta se abre con la práctica y el periodo, nunca con la cédula en la URL', () => {
    assert.doesNotMatch(exp + lista, /queryParams\]="\{[^}]*(documento|cedula)/);
  });
  it('«Datos» tiene encabezado y botón «Editar datos» que abre el MISMO editor (sin flujo paralelo)', () => {
    assert.match(pExp, /<h2>Datos administrativos de la práctica<\/h2>\s*@if \(p\.acciones\.editar\) \{\s*<button #botonEditarDatos[^>]*\(click\)="editar\(botonEditarDatos\)">Editar datos<\/button>/);
    assert.match(exp, /editar\(origen: HTMLElement \| null\): void \{ void this\.gobierno\(\)\?\.abrirEditor\(origen\); \}/);
  });
  it('atajos del listado (?accion=) se atienden una sola vez y solo si la acción está autorizada', () => {
    assert.match(exp, /readonly accion = input<string \| undefined>\(undefined\);/);
    assert.match(exp, /pedida === 'estado' && a\.cambiarEstado/);
    assert.match(exp, /pedida === 'editar' && a\.editar/);
    assert.match(exp, /pedida === 'historial' && a\.historial/);
    assert.match(exp, /if \(this\.accionAtendida \|\| !this\.practica\(\)\) return;/);
  });
});

describe('Cierre del proceso: requisitos y opcional separados; «Evalúa tu proceso» nunca cierra ni bloquea', () => {
  it('requisitos: documentación aprobada y calificación docente; opcional: evaluación del estudiante', () => {
    const i = pExp.indexOf('Requisitos de cierre');
    const o = pExp.indexOf('<span class="grupo-cierre">Opcional</span>');
    assert.ok(i > 0 && o > i);
    assert.ok(pExp.indexOf('Documentación aprobada') > i && pExp.indexOf('Documentación aprobada') < o);
    assert.ok(pExp.indexOf('Calificación docente') > i && pExp.indexOf('Calificación docente') < o);
    assert.ok(pExp.indexOf('Evaluación del proceso por el estudiante') > o);
  });
  it('«Cerrar práctica» depende de c.puedeCerrar (servidor), no de la evaluación; el excepcional abre el diálogo de estado', () => {
    assert.match(pExp, /@if \(c\.puedeCerrar && puedeCalificar\(\)\) \{ <button[^>]*\(click\)="cerrar\(\)"[^>]*>Cerrar práctica<\/button> \}/);
    assert.doesNotMatch(pExp, /evaluaTuProceso[^\n]*cerrar\(\)/);
    assert.match(pExp, /@else if \(cierreExcepcionalDisponible\(\)\) \{\s*<button #botonExcepcional[^>]*>Cierre excepcional<\/button>/);
    assert.match(exp, /abrirCierreExcepcional\(origen: HTMLElement\): void \{ this\.gobierno\(\)\?\.abrirEstado\(origen, 'cerrado'\); \}/);
    assert.match(exp, /d\.estado === 'cerrado' && !d\.disponible && d\.cierreExcepcionalDisponible/);
  });
});

describe('Listado: menú de acciones por fila', () => {
  it('reemplaza la flecha por «⋮» con nombre accesible y solo las acciones autorizadas', () => {
    assert.doesNotMatch(pLista, /tabindex="-1" aria-hidden="true">→<\/a>/);
    assert.match(pLista, /<summary \[attr\.aria-label\]="'Acciones para la práctica de ' \+ p\.estudianteNombre">⋮<\/summary>/);
    assert.match(pLista, /Ver expediente/);
    assert.match(pLista, /@if \(p\.acciones\.cambiarEstado\) \{ <li><a [^>]*\[queryParams\]="\{ accion: 'estado' \}">Cambiar estado<\/a><\/li> \}/);
    assert.match(pLista, /@if \(p\.acciones\.editar\) \{ <li><a [^>]*\[queryParams\]="\{ accion: 'editar' \}">Editar práctica<\/a><\/li> \}/);
    assert.match(pLista, /@if \(p\.acciones\.carta && !estudiante\) \{/);
    assert.match(pLista, /@if \(p\.acciones\.historial\) \{ <li><a [^>]*\[queryParams\]="\{ accion: 'historial' \}">Ver historial<\/a><\/li> \}/);
    assert.match(lista, /host: \{ '\(keydown\.escape\)': 'cerrarMenu\(\$event\)' \}/);
  });
});

describe('Se mantienen fuera: Empresas, Bolsa de empleo, PQRS y «empresa sin responder»', () => {
  it('ni en la navegación ni en las pantallas de prácticas', () => {
    assert.doesNotMatch(nav, /'\/empresas'|'\/bolsa'|'\/pqrs'/);
    assert.doesNotMatch(pExp + pLista, /empresa sin responder/i);
  });
});
