/* eslint-disable no-console */
/**
 * IMPORTACIÓN MASIVA DE USUARIOS ADMINISTRATIVOS desde un CSV (herramienta one-shot).
 *
 *   npm run usuarios:importar --workspace=@sipra/api -- --archivo <ruta.csv> --actor <correo-administrador> [--aplicar]
 *
 * No agrega superficie a la API ni escribe en PostgreSQL por su cuenta: cada fila pasa por
 * `GestionarUsuariosUseCase.crear`, igual que la pantalla Gestión → Usuarios. Se conservan así la validación del
 * correo institucional, la de roles (incluida la regla G1: solo un administrador crea administradores), el control de
 * duplicados y el evento `USUARIO_CREADO` en la auditoría, firmado por el administrador indicado en `--actor`.
 * Antes, la fila se valida con `CrearUsuarioDto` (class-validator), como lo haría el `ValidationPipe` global: ahí
 * vive la validación de documento (`^[A-Za-z0-9]{4,30}$`) y de correo.
 *
 * Sin `--aplicar` es un ensayo: consulta la base, pero no crea nada.
 *
 * Idempotente: si el correo ya existe, la fila cuenta como «ya existente» y no se toca; si el documento ya pertenece
 * a otro usuario, se omite y se reporta. Volver a correrla no duplica nada.
 *
 * Valores fijos de esta carga: activo = true, permiso = escritura, escuelas = [].
 * Mapeo de roles: administrador, analista, auxiliar → igual; tutor → `tutor` («Docente facilitador»).
 *
 * La salida no contiene correos, nombres ni documentos: solo número de fila, rol y código del motivo.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource } from 'typeorm';
import { CrearUsuarioDto } from '../src/application/dtos/usuario.dto';
import { GestionarUsuariosUseCase } from '../src/application/use-cases/administracion/gestionar-usuarios.use-case';
import { Actor } from '../src/application/use-cases/practicas/gestionar-practica.use-case';
import { Rol } from '../src/domain/value-objects/rol.vo';
import {
  AuditoriaRepositoryAdapter, UsuarioRepositoryAdapter,
} from '../src/infrastructure/adapters/persistence/postgres/repositorios.adapter';
import { AuditoriaOrm, UsuarioOrm } from '../src/infrastructure/persistence/postgres/entities/todas.orm-entity';
import { opcionesDataSource } from '../src/infrastructure/persistence/postgres/opciones-datasource';

const MAPEO_ROL: Readonly<Record<string, Rol>> = {
  administrador: Rol.ADMINISTRADOR,
  analista: Rol.ANALISTA,
  tutor: Rol.TUTOR, // «Docente facilitador»
  auxiliar: Rol.AUXILIAR,
};
const COLUMNAS = ['correo', 'nombre', 'documento', 'rol'] as const;

type Resultado = 'creado' | 'ya_existente' | 'omitido' | 'error';
interface Fila { fila: number; resultado: Resultado; rol: string; motivo?: string }

function argumento(nombre: string): string | undefined {
  const i = process.argv.indexOf(nombre);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** CSV simple (con soporte de comillas dobles); quita el BOM y las líneas vacías. */
function leerCsv(ruta: string): Record<string, string>[] {
  const texto = readFileSync(ruta, 'utf8').replace(/^﻿/, '');
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== '');
  const partir = (linea: string): string[] => {
    const celdas: string[] = [];
    let actual = '';
    let comillas = false;
    for (let i = 0; i < linea.length; i++) {
      const c = linea[i];
      if (c === '"') {
        if (comillas && linea[i + 1] === '"') { actual += '"'; i++; } else comillas = !comillas;
      } else if (c === ',' && !comillas) { celdas.push(actual); actual = ''; } else actual += c;
    }
    celdas.push(actual);
    return celdas.map((x) => x.trim());
  };
  const encabezado = partir(lineas[0]).map((h) => h.toLowerCase());
  const faltantes = COLUMNAS.filter((c) => !encabezado.includes(c));
  if (faltantes.length) throw new Error(`Faltan columnas en el CSV: ${faltantes.join(', ')}`);
  return lineas.slice(1).map((l) => {
    const celdas = partir(l);
    return Object.fromEntries(encabezado.map((h, i) => [h, celdas[i] ?? '']));
  });
}

function codigoDeError(e: unknown): string {
  const nombre = (e as { constructor?: { name?: string } })?.constructor?.name ?? 'Error';
  const mensaje = e instanceof Error ? e.message : String(e);
  return `${nombre}: ${mensaje}`;
}

async function principal(): Promise<void> {
  const archivo = argumento('--archivo');
  const correoActor = argumento('--actor')?.trim().toLowerCase();
  const aplicar = process.argv.includes('--aplicar');
  if (!archivo || !correoActor) {
    throw new Error('Uso: --archivo <ruta.csv> --actor <correo-administrador> [--aplicar]');
  }

  const opciones = opcionesDataSource();
  const ds = new DataSource({ ...opciones, migrationsRun: false, synchronize: false, logging: false });
  await ds.initialize();
  try {
    const [{ base, host, puerto }] = await ds.query(
      'SELECT current_database() AS base, inet_server_addr()::text AS host, inet_server_port() AS puerto',
    );
    console.log(`Destino: base «${base}» en ${host ?? 'socket local'}:${puerto ?? '-'} · ambiente ${process.env.SIPRA_AMBIENTE ?? '(sin definir)'}`);
    console.log(aplicar ? 'Modo: APLICAR (crea usuarios y registra auditoría)' : 'Modo: ENSAYO (no crea nada; agregue --aplicar)');

    const usuarios = new UsuarioRepositoryAdapter(ds.getRepository(UsuarioOrm));
    const auditoria = new AuditoriaRepositoryAdapter(ds.getRepository(AuditoriaOrm));
    const casoDeUso = new GestionarUsuariosUseCase(usuarios, auditoria);

    // El actor es un administrador real y activo: firma la auditoría de cada creación.
    const admin = await usuarios.buscarPorCorreo(correoActor);
    const d = admin?.instantanea();
    if (!d || !d.activo || d.rol !== Rol.ADMINISTRADOR || d.permiso !== 'escritura') {
      throw new Error('El --actor debe ser un usuario ADMINISTRADOR activo con permiso de escritura en esta base');
    }
    const actor: Actor = {
      id: d.id, correo: d.correo, rol: d.rol, permiso: d.permiso, escuelas: d.escuelas, empresaId: null,
      ip: null, agenteUsuario: 'herramienta:importar-usuarios',
    };

    const filas = leerCsv(archivo);
    const resultados: Fila[] = [];
    const vistosCorreo = new Set<string>();
    const vistosDocumento = new Set<string>();

    for (const [i, crudo] of filas.entries()) {
      const fila = i + 2; // línea del CSV (1 = encabezado)
      const rolCsv = (crudo.rol ?? '').trim().toLowerCase();
      const rol = MAPEO_ROL[rolCsv];
      if (!rol) { resultados.push({ fila, resultado: 'omitido', rol: rolCsv || '(vacío)', motivo: 'rol_no_mapeado' }); continue; }

      const dto = plainToInstance(CrearUsuarioDto, {
        correo: crudo.correo, nombre: crudo.nombre, documento: crudo.documento,
        rol, permiso: 'escritura', escuelas: [], activo: true,
      });
      const errores = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
      if (errores.length) {
        resultados.push({ fila, resultado: 'omitido', rol, motivo: `invalido:${errores.map((e) => e.property).join('+')}` });
        continue;
      }
      const correo = dto.correo.trim().toLowerCase();
      const documento = dto.documento.trim();

      try {
        if (vistosCorreo.has(correo)) { resultados.push({ fila, resultado: 'ya_existente', rol, motivo: 'correo_repetido_en_csv' }); continue; }
        if (vistosDocumento.has(documento)) { resultados.push({ fila, resultado: 'omitido', rol, motivo: 'documento_repetido_en_csv' }); continue; }
        vistosCorreo.add(correo);
        vistosDocumento.add(documento);

        const existente = await usuarios.buscarPorCorreo(correo);
        if (existente) {
          const e = existente.instantanea();
          const difiere = e.rol !== rol ? `;rol_actual=${e.rol}` : '';
          const inactivo = e.activo ? '' : ';inactivo';
          resultados.push({ fila, resultado: 'ya_existente', rol, motivo: `correo_existente${difiere}${inactivo}` });
          continue;
        }
        if (await usuarios.buscarPorDocumento(documento)) {
          resultados.push({ fila, resultado: 'omitido', rol, motivo: 'documento_de_otro_usuario' });
          continue;
        }
        if (aplicar) await casoDeUso.crear(dto, actor);
        resultados.push({ fila, resultado: 'creado', rol, motivo: aplicar ? undefined : 'ensayo' });
      } catch (e) {
        // Carrera con otro alta (ConflictException) o regla del caso de uso: se reporta, no se reintenta.
        const conflicto = (e as Error)?.constructor?.name === 'ConflictException';
        resultados.push({ fila, resultado: conflicto ? 'ya_existente' : 'error', rol, motivo: codigoDeError(e) });
      }
    }

    console.log('\nFila  Resultado      Rol             Motivo');
    for (const r of resultados) {
      console.log(`${String(r.fila).padEnd(5)} ${r.resultado.padEnd(14)} ${r.rol.padEnd(15)} ${r.motivo ?? ''}`);
    }
    const contar = (x: Resultado): number => resultados.filter((r) => r.resultado === x).length;
    console.log('\nResumen' + (aplicar ? '' : ' (ENSAYO: «creados» = se crearían)'));
    console.log(`  creados:        ${contar('creado')}`);
    console.log(`  ya existentes:  ${contar('ya_existente')}`);
    console.log(`  omitidos:       ${contar('omitido')}`);
    console.log(`  errores:        ${contar('error')}`);
    console.log(`  total filas:    ${resultados.length}`);
    if (contar('error') > 0) process.exitCode = 2;
  } finally {
    await ds.destroy();
  }
}

principal().catch((e: unknown) => {
  console.error(`Importación abortada: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
