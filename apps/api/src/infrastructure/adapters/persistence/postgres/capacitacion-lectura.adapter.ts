import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { CapacitacionLecturaPort, MarcaCapacitacion } from '../../../../domain/ports/out/capacitacion.port';
import { ESCENARIOS } from '../../../persistence/postgres/seeds/escenarios-practicas.datos';

const TITULOS = new Map(ESCENARIOS.map((e) => [e.codigo, e.titulo]));

/** Registro de capacitación (`capacitacion_practicas` + `capacitacion_grupos`), en una sola consulta por lote. */
@Injectable()
export class CapacitacionLecturaAdapter implements CapacitacionLecturaPort {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async porPracticas(ids: readonly string[]): Promise<Map<string, MarcaCapacitacion>> {
    const mapa = new Map<string, MarcaCapacitacion>();
    if (ids.length === 0) return mapa;
    const filas: { practica_id: string; grupo: number | null; generacion: number; escenario: string; vigente: boolean; docente_id: string | null; docente_nombre: string | null }[] =
      await this.ds.query(
        `SELECT c.practica_id, c.grupo, c.generacion, c.escenario, c.vigente, g.docente_id, u.nombre AS docente_nombre
           FROM capacitacion_practicas c
           LEFT JOIN capacitacion_grupos g ON g.numero = c.grupo
           LEFT JOIN usuarios u ON u.id = g.docente_id
          WHERE c.practica_id = ANY($1::uuid[])`,
        [[...ids]],
      );
    for (const f of filas) {
      mapa.set(f.practica_id, {
        grupo: f.grupo === null ? null : Number(f.grupo), generacion: Number(f.generacion), escenario: f.escenario,
        escenarioTitulo: TITULOS.get(f.escenario) ?? f.escenario, docenteId: f.docente_id, docenteNombre: f.docente_nombre, vigente: f.vigente,
      });
    }
    return mapa;
  }
}
