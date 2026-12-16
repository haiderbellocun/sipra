import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { MATRICULAS_ESCENARIOS, PROGRAMAS_ESCENARIOS } from '../../persistence/postgres/seeds/escenarios-practicas.datos';
import { RANGO_DOCUMENTOS_CAPACITACION } from '../../persistence/postgres/seeds/capacitacion-docente.datos';
import {
  MatriculaSinu, MensajeNotificacion, NotificacionPort, ResultadoEnvio, ResultadoRues,
  AsignacionDocenteSinu, RuesPort, SinuPort,
} from '../../../domain/ports/out/servicios-externos.port';

/**
 * RUES simulado. La consulta real depende del convenio de acceso que gestione
 * la Dirección de Tecnología; el puerto ya está definido y el reemplazo no
 * toca el caso de uso.
 */
@Injectable()
export class RuesSimuladoAdapter implements RuesPort {
  private readonly log = new Logger(RuesSimuladoAdapter.name);

  /** Registro de referencia para el ambiente de pruebas. */
  private readonly registro: Record<string, ResultadoRues> = {
    '901458772': {
      encontrado: true,
      razonSocial: 'SOLUCIONES LOGÍSTICAS ANDINAS S.A.S.',
      estadoMatricula: 'activa',
      fechaMatricula: new Date('2019-03-14T00:00:00Z'),
      representanteLegal: 'Camila Restrepo Duarte',
    },
    '830045123': {
      encontrado: true,
      razonSocial: 'TECNOLOGÍA Y SERVICIOS DEL CARIBE LTDA',
      estadoMatricula: 'activa',
      fechaMatricula: new Date('2011-08-02T00:00:00Z'),
      representanteLegal: 'Jorge Enrique Pardo Silva',
    },
    '900777001': {
      encontrado: true,
      razonSocial: 'INVERSIONES MERIDIANO S.A.S.',
      estadoMatricula: 'cancelada',
      fechaMatricula: new Date('2021-11-19T00:00:00Z'),
      representanteLegal: 'Ana María Gutiérrez Peña',
    },
  };

  async consultarPorNit(nitNumero: string): Promise<ResultadoRues> {
    const limpio = nitNumero.replace(/\D/g, '');
    this.log.debug(`Consulta RUES simulada para NIT ${limpio}`);
    return {
      ...(this.registro[limpio] ?? {
        encontrado: false,
        razonSocial: null,
        estadoMatricula: null,
        fechaMatricula: null,
        representanteLegal: null,
      }),
      fuente: 'simulada',
    };
  }
}

/**
 * RUES en ambientes donde no hay una consulta real (qa, pre y prod mientras no exista el adaptador oficial).
 * No devuelve datos de ninguna clase: el resultado es «no disponible / no verificable», que NO es «el NIT no existe».
 */
@Injectable()
export class RuesNoDisponibleAdapter implements RuesPort {
  async consultarPorNit(): Promise<ResultadoRues> {
    return { encontrado: false, razonSocial: null, estadoMatricula: null, fechaMatricula: null, representanteLegal: null, fuente: 'no_disponible' };
  }
}

/**
 * SINU en modo simulado. SINU es la fuente única de verdad académica y la
 * plataforma solo lee: no existe una operación de escritura en este puerto.
 */
@Injectable()
export class SinuSimuladoAdapter implements SinuPort {
  /** Base de datos para las matrículas de capacitación docente (opcional: sin ella, solo las fijas). */
  constructor(@Optional() @InjectDataSource() private readonly ds?: DataSource) {}

  private readonly matriculas: MatriculaSinu[] = [
    {
      documentoEstudiante: '1032456786',
      nombreEstudiante: 'Laura Sofía Ramírez Ortiz',
      correoInstitucional: 'laura.ramirez@estudiante.cun.edu.co',
      programaId: 'ADM-PRO',
      programaNombre: 'Administración de Empresas',
      escuelaId: 'ESC-NEG',
      ciclo: 'profesional',
      periodoAcademico: '2026-2',
      asignaturaPractica: 'Práctica Profesional I',
      codigoAsignatura: 'ADM-PP1', regional: 'Bogotá', telefono: '3001234567', semestre: 8, pensum: 'ADM-2019',
    },
    {
      documentoEstudiante: '1019887659',
      nombreEstudiante: 'Andrés Felipe Mora Castaño',
      correoInstitucional: 'andres.mora@estudiante.cun.edu.co',
      programaId: 'SIS-TGO',
      programaNombre: 'Tecnología en Desarrollo de Software',
      escuelaId: 'ESC-ING',
      ciclo: 'tecnologo',
      periodoAcademico: '2026-2',
      asignaturaPractica: 'Práctica Tecnológica',
      codigoAsignatura: 'SIS-PT', regional: 'Medellín', telefono: '3109876543', semestre: 5, pensum: 'SIS-2021',
    },
    {
      documentoEstudiante: '1023445561',
      nombreEstudiante: 'Valentina Ochoa Ruiz',
      correoInstitucional: 'valentina.ochoa@estudiante.cun.edu.co',
      programaId: 'COM-TEC',
      programaNombre: 'Técnico Profesional en Procesos Comerciales',
      escuelaId: 'ESC-COM',
      ciclo: 'tecnico',
      periodoAcademico: '2026-2',
      asignaturaPractica: 'Práctica Técnica',
      codigoAsignatura: 'COM-PTC', regional: 'Cali', telefono: '3157654321', semestre: 3, pensum: 'COM-2022',
    },
  ];

  async listarMatriculasPractica(periodoAcademico: string): Promise<MatriculaSinu[]> {
    return this.matriculas.filter((m) => m.periodoAcademico === periodoAcademico);
  }

  /**
   * Además de las tres matrículas base, las de los 20 estudiantes SINTÉTICOS de los escenarios funcionales (E01–E20):
   * la carta de presentación exige la matrícula. Solo por documento: no entran en el listado por periodo ni en las
   * asignaciones de docentes que sincroniza el SGP.
   */
  async buscarPorDocumento(documento: string): Promise<MatriculaSinu | null> {
    return this.matriculas.find((m) => m.documentoEstudiante === documento)
      ?? MATRICULAS_ESCENARIOS.find((m) => m.documentoEstudiante === documento)
      ?? await this.matriculaCapacitacion(documento);
  }

  /**
   * Capacitación docente (§12.3): la matrícula SINTÉTICA de un estudiante de un grupo se deriva de su práctica vigente
   * registrada en `capacitacion_practicas` (programa adaptado al alcance del docente). Solo el rango sintético del grupo;
   * nunca otro documento.
   */
  private async matriculaCapacitacion(documento: string): Promise<MatriculaSinu | null> {
    if (!this.ds || !RANGO_DOCUMENTOS_CAPACITACION.test(documento)) return null;
    const [f]: { nombre: string; correo: string; programa_id: string; escuela_id: string; ciclo: string; periodo_academico: string }[] = await this.ds.query(
      `SELECT u.nombre, u.correo, p.programa_id, p.escuela_id, p.ciclo, p.periodo_academico
         FROM usuarios u
         JOIN practicas p ON p.estudiante_id = u.id
         JOIN capacitacion_practicas c ON c.practica_id = p.id AND c.grupo IS NOT NULL AND c.vigente
        WHERE u.documento = $1 AND u.activo
        LIMIT 1`,
      [documento],
    );
    const programa = f ? Object.values(PROGRAMAS_ESCENARIOS).find((x) => x.programaId === f.programa_id) : undefined;
    if (!f || !programa) return null;
    return {
      documentoEstudiante: documento, tipoDocumento: 'CC', nombreEstudiante: f.nombre, correoInstitucional: f.correo,
      programaId: programa.programaId, programaNombre: programa.programaNombre, escuelaId: programa.escuelaId, ciclo: programa.ciclo,
      periodoAcademico: f.periodo_academico, asignaturaPractica: programa.asignatura, codigoAsignatura: programa.codigoAsignatura,
      regional: programa.regional, telefono: null, semestre: programa.semestre, pensum: programa.pensum,
    };
  }

  /**
   * Asignaciones sintéticas: cada matrícula de práctica tiene docente en el
   * mismo periodo, salvo la de procesos comerciales, que queda «sin
   * asignación» para que el filtro del SGP tenga qué mostrar.
   */
  async listarAsignacionesDocentes(periodoAcademico: string): Promise<AsignacionDocenteSinu[]> {
    const docentes = [
      { documentoDocente: '79654321', nombreDocente: 'Carlos Andrés Pérez Gómez', correoDocente: 'carlos.perez@cun.edu.co' },
      { documentoDocente: '52987123', nombreDocente: 'Diana Marcela Torres Ruiz', correoDocente: 'diana.torres@cun.edu.co' },
    ];
    return this.matriculas
      .filter((m) => m.escuelaId !== 'ESC-COM')
      .map((m, i) => ({
        documentoEstudiante: m.documentoEstudiante,
        periodoAcademico,
        asignaturaPractica: m.asignaturaPractica,
        ...docentes[i % docentes.length],
      }));
  }
}

/** Notificaciones por consola en desarrollo; Workspace en los demás ambientes. */
@Injectable()
export class NotificacionConsolaAdapter implements NotificacionPort {
  private readonly log = new Logger('Notificación');
  private readonly remitente: string;

  constructor(config: ConfigService) {
    this.remitente = config.get<string>('CORREO_REMITENTE') ?? 'practicas@cun.edu.co';
  }

  async enviar(mensaje: MensajeNotificacion): Promise<ResultadoEnvio> {
    this.log.log(
      `\n  De:      ${this.remitente}` +
        `\n  Para:    ${mensaje.destinatario}` +
        `\n  Asunto:  ${mensaje.asunto}` +
        `\n  ${mensaje.cuerpo.split('\n').join('\n  ')}`,
    );
    return { enviado: true, referencia: `consola-${Date.now().toString(36)}` };
  }
}
