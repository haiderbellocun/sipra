import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Equals, IsBoolean, IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID,
  Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import {
  CicloAcademico, ESTADOS_OPERATIVOS, EstadoOperativo, EstadoPractica, ModalidadPractica, OrigenRegistro, SenalAcompanamiento,
  RESPONSABLES_ARL_PRACTICA, ResponsableArlPractica, TipoRemuneracion,
} from '../../domain/entities/practica.entity';
import { AvanceDocumental } from '../../domain/services/avance-documental.domain-service';
import { CargueEstudianteDto } from './cargue-estudiante.dto';

export class CrearPracticaDto {
  @ApiProperty() @IsUUID() estudianteId!: string;
  @ApiProperty() @IsString() programaId!: string;
  @ApiProperty() @IsString() escuelaId!: string;
  @ApiProperty({ enum: CicloAcademico }) @IsEnum(CicloAcademico) ciclo!: CicloAcademico;
  @ApiProperty({ example: '2026-2' }) @IsString() periodoAcademico!: string;
  @ApiProperty({ enum: ModalidadPractica }) @IsEnum(ModalidadPractica) modalidad!: ModalidadPractica;
  @ApiPropertyOptional() @IsOptional() @IsUUID() empresaId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() cargo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() jefeInmediatoNombre?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() jefeInmediatoCorreo?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() fechaInicio?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() fechaFin?: string;
}

/**
 * Formulario Único de Registro (SGP, Paso 2). Los datos básicos del estudiante
 * no vienen aquí: se toman de SINU y no son modificables. La modalidad y las
 * fechas quedan fijas una vez registradas.
 */
export class RegistrarPracticaDto {
  @ApiProperty({ example: '2026C' }) @IsString() @MaxLength(12) periodoAcademico!: string;
  @ApiProperty({ enum: ModalidadPractica }) @IsEnum(ModalidadPractica) modalidad!: ModalidadPractica;

  // ── Empresa ──
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(200) empresaRazonSocial!: string;
  @ApiProperty({ description: 'NIT o identificador tributario. Alfanumérico para empresas extranjeras.' })
  @IsString() @Matches(/^[A-Za-z0-9.-]{4,30}$/, { message: 'El NIT solo admite letras, números, punto y guion' })
  empresaNit!: string;

  // ── Vacante ──
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) area!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(150) cargo!: string;
  @ApiProperty({ enum: ['remunerada', 'no_remunerada'] })
  @IsEnum(['remunerada', 'no_remunerada'] as never) tipoRemuneracion!: TipoRemuneracion;
  @ApiProperty({
    enum: RESPONSABLES_ARL_PRACTICA,
    description: '¿Quién asume la afiliación a la ARL en esta práctica? La modalidad solo sugiere un valor en el formulario: ' +
      'quien registra lo confirma o lo cambia. El acta de iniciación no lo establece: lo confirma o lo contradice.',
  })
  @IsEnum(RESPONSABLES_ARL_PRACTICA) responsableArl!: ResponsableArlPractica;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) salario?: number;
  @ApiProperty({ example: 'Lunes a viernes, 8:00 a 17:00' }) @IsString() @MaxLength(200) horario!: string;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(150) jefeInmediatoNombre!: string;
  @ApiProperty() @IsString() @MaxLength(120) jefeInmediatoCargo!: string;
  @ApiProperty() @IsEmail() @MaxLength(180) jefeInmediatoCorreo!: string;
  @ApiProperty() @IsString() @MaxLength(40) jefeInmediatoTelefono!: string;
  @ApiProperty() @IsString() @MaxLength(80) ciudad!: string;
  @ApiProperty() @IsString() @MinLength(20) funcionesRelevantes!: string;
  @ApiProperty() @IsDateString() fechaInicio!: string;
  @ApiProperty() @IsDateString() fechaFin!: string;

  @ApiProperty({ description: 'Debe ser true: acepta los términos y condiciones.' })
  @IsBoolean() @Equals(true, { message: 'Debe aceptar los términos y condiciones' })
  aceptaTerminos!: boolean;

  @ApiPropertyOptional({
    description: 'Solo coordinación: documento del estudiante para el registro FUR administrativo.',
  })
  @IsOptional() @IsString() @MaxLength(30) estudianteDocumento?: string;
  @ApiPropertyOptional({
    enum: CicloAcademico,
    description: 'Respaldo cuando SINU no devuelve la matrícula; en operación lo fija SINU.',
  })
  @IsOptional() @IsEnum(CicloAcademico) cicloDeclarado?: CicloAcademico;
}

/** Edición posterior al registro: solo la vacante (SGP, botón de lápiz). */
export class ActualizarVacanteDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) area?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) cargo?: string;
  @ApiPropertyOptional({ enum: ['remunerada', 'no_remunerada'] })
  @IsOptional() @IsEnum(['remunerada', 'no_remunerada'] as never) tipoRemuneracion?: TipoRemuneracion;
  @ApiPropertyOptional({
    enum: RESPONSABLES_ARL_PRACTICA,
    description: 'Solo coordinación y administración lo cambian después del registro (el estudiante lo fija al registrar).',
  })
  @IsOptional() @IsEnum(RESPONSABLES_ARL_PRACTICA) responsableArl?: ResponsableArlPractica;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) salario?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) horario?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) jefeInmediatoNombre?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) jefeInmediatoCargo?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(180) jefeInmediatoCorreo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) jefeInmediatoTelefono?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) ciudad?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() funcionesRelevantes?: string;
}

/**
 * G5 · Modificación controlada de una práctica registrada. Lista CERRADA de campos, con permiso POR CAMPO (rol.vo):
 *  · docente facilitador (sus prácticas asignadas): solo fechas;
 *  · coordinación y analista: vacante/FUR, remuneración, responsable de la ARL, modalidad y fechas;
 *  · administración: además periodo, empresa, docente asignado, horas y nota (edición amplia).
 * Nunca: estado técnico ni ARL verificada (tienen su propio flujo). La justificación es obligatoria y `actualizadaEn`
 * (la versión que se editó) evita sobrescribir en silencio un cambio de otra persona.
 */
export class ModificarPracticaDto {
  @ApiPropertyOptional({ enum: ModalidadPractica }) @IsOptional() @IsEnum(ModalidadPractica) modalidad?: ModalidadPractica;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) area?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) cargo?: string;
  @ApiPropertyOptional({ enum: ['remunerada', 'no_remunerada'] })
  @IsOptional() @IsEnum(['remunerada', 'no_remunerada'] as never) tipoRemuneracion?: TipoRemuneracion;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsNumber() @Min(0) salario?: number | null;
  @ApiPropertyOptional({ enum: RESPONSABLES_ARL_PRACTICA }) @IsOptional() @IsEnum(RESPONSABLES_ARL_PRACTICA) responsableArl?: ResponsableArlPractica;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) horario?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) jefeInmediatoNombre?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) jefeInmediatoCargo?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(180) jefeInmediatoCorreo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) jefeInmediatoTelefono?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) ciudad?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) funcionesRelevantes?: string;
  @ApiPropertyOptional({ description: 'Fecha de inicio (AAAA-MM-DD). Docente asignado, coordinación, analista y administración.' })
  @IsOptional() @IsDateString() fechaInicio?: string;
  @ApiPropertyOptional({ description: 'Fecha de finalización (AAAA-MM-DD). Debe ser igual o posterior al inicio.' })
  @IsOptional() @IsDateString() fechaFin?: string;
  @ApiPropertyOptional({ description: 'Solo administración: periodo académico existente que oferte la modalidad.' })
  @IsOptional() @IsString() @MaxLength(20) periodoAcademico?: string;
  @ApiPropertyOptional({ description: 'Solo administración: razón social de la organización receptora.' })
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) empresaRazonSocial?: string;
  @ApiPropertyOptional({ description: 'Solo administración: NIT o identificación de la organización (se vincula si es una empresa habilitada).' })
  @IsOptional() @IsString() @MinLength(3) @MaxLength(40) empresaNit?: string;
  @ApiPropertyOptional({ description: 'Solo administración: docente facilitador (activo, con escritura y la escuela en su alcance).' })
  @IsOptional() @IsUUID() tutorId?: string;
  @ApiPropertyOptional({ description: 'Solo administración: horas registradas (entero ≥ 0).' })
  @IsOptional() @IsInt() @Min(0) horasRegistradas?: number;
  @ApiPropertyOptional({ description: 'Solo administración: nota de 0,0 a 5,0, coherente con el estado.' })
  @IsOptional() @IsNumber() @Min(0) @Max(5) nota?: number;
  @ApiProperty({ description: 'Motivo del cambio; queda en la auditoría (mínimo 10 caracteres).' })
  @IsString() @MinLength(10) @MaxLength(1000) justificacion!: string;
  @ApiPropertyOptional({ description: 'Versión que se editó (`gobierno.actualizadaEn`); si la práctica cambió después, 409.' })
  @IsOptional() @IsString() actualizadaEn?: string;
}

/** G5 · Cambio manual de estado OPERATIVO (Inscrito, En práctica, Anulado, Reprobado, Cerrado). */
export class CambiarEstadoOperativoDto {
  @ApiProperty({ enum: ESTADOS_OPERATIVOS }) @IsIn([...ESTADOS_OPERATIVOS]) destino!: EstadoOperativo;
  @ApiProperty({ description: 'Motivo del cambio; queda en la auditoría (mínimo 10 caracteres).' })
  @IsString() @MinLength(10) @MaxLength(1000) justificacion!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() actualizadaEn?: string;
  @ApiPropertyOptional({ description: 'Solo administración y destino «cerrado»: cierre EXCEPCIONAL sin el 100 % documental.' })
  @IsOptional() @IsBoolean() cierreExcepcional?: boolean;
}

export class DestinoOperativoDto {
  @ApiProperty({ enum: ESTADOS_OPERATIVOS }) estado!: EstadoOperativo;
  @ApiProperty() etiqueta!: string;
  @ApiProperty() disponible!: boolean;
  @ApiPropertyOptional({ nullable: true, description: 'Por qué no está disponible, en lenguaje operativo' }) motivo!: string | null;
  @ApiPropertyOptional({ description: 'Solo administración: «Cerrado» bloqueado por el requisito documental, disponible como cierre excepcional' })
  cierreExcepcionalDisponible?: boolean;
}

/** Qué puede editar quien consulta (lo decide el servidor; la interfaz solo lo refleja). */
/** Atajos de la interfaz: qué acciones ofrecer a quien consulta. No sustituyen la autorización de cada ruta. */
/**
 * Capacitación docente (§12.3). Todos los perfiles internos ven solo la etiqueta; el grupo, el docente responsable y el
 * escenario (que revela la inconsistencia del ejercicio) solo los recibe administración.
 */
export class CapacitacionPracticaDto {
  @ApiProperty({ example: 'Capacitación' }) etiqueta!: string;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Solo administración. G001…; null = escenarios base.' }) grupo?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Solo administración' }) docenteId?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Solo administración' }) docenteNombre?: string | null;
  @ApiPropertyOptional({ description: 'Solo administración (E01–E20)' }) escenario?: string;
  @ApiPropertyOptional({ description: 'Solo administración' }) escenarioTitulo?: string;
  @ApiPropertyOptional({ description: 'Solo administración: false = generación retirada al restablecer' }) vigente?: boolean;
}

export class AccionesPracticaDto {
  @ApiProperty() cambiarEstado!: boolean;
  @ApiProperty() editar!: boolean;
  @ApiProperty() carta!: boolean;
  @ApiProperty() historial!: boolean;
}

export class PermisosGobiernoDto {
  @ApiProperty() estado!: boolean;
  @ApiProperty() fechas!: boolean;
  @ApiProperty({ description: 'Vacante/FUR, remuneración, responsable de la ARL y modalidad' }) datos!: boolean;
  @ApiProperty({ description: 'Periodo, empresa, docente, horas y nota (solo administración)' }) amplia!: boolean;
}

/** G5 · Gobierno de la práctica en el detalle: estado operativo para todos; acciones solo para quien modifica. */
export class GobiernoPracticaDto {
  @ApiProperty({ enum: ESTADOS_OPERATIVOS }) estadoOperativo!: EstadoOperativo;
  @ApiProperty() etiquetaEstadoOperativo!: string;
  @ApiProperty({ description: 'Versión para el control optimista de las modificaciones' }) actualizadaEn!: string;
  @ApiProperty({ description: 'Puede cambiar algo de la práctica (estado, fechas o datos)' }) puedeModificar!: boolean;
  @ApiProperty({ type: PermisosGobiernoDto }) permisos!: PermisosGobiernoDto;
  @ApiProperty({ type: [DestinoOperativoDto] }) destinos!: DestinoOperativoDto[];
  @ApiProperty({ type: [String], description: 'Asuntos para revisar (p. ej., responsable de la ARL frente a la modalidad)' }) pendientes!: string[];
}

export class TransicionPracticaDto {
  @ApiProperty({ enum: EstadoPractica }) @IsEnum(EstadoPractica) destino!: EstadoPractica;
  @ApiProperty({ description: 'Justificación registrada en auditoría. Obligatoria.' })
  @IsString() @MinLength(10) justificacion!: string;
}

export class RegistrarArlDto {
  @ApiProperty({ description: 'Fecha de afiliación. Debe ser anterior al inicio de la práctica.' })
  @IsDateString() fechaAfiliacion!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() documentoId?: string;
}

export class RegistrarHorasDto {
  @ApiProperty() @IsInt() @Min(0) horas!: number;
}

export class AsignarTutorDto {
  @ApiProperty() @IsUUID() tutorId!: string;
  @ApiPropertyOptional({ description: 'Obligatoria (mínimo 10) al reemplazar un docente ya asignado.' })
  @IsOptional() @IsString() @MaxLength(1000) justificacion?: string;
}

export class PracticaRespuestaDto {
  @ApiProperty() id!: string;
  @ApiProperty() estudianteId!: string;
  @ApiProperty() estudianteNombre!: string;
  @ApiProperty() programaId!: string;
  @ApiProperty() escuelaId!: string;
  @ApiProperty({ enum: CicloAcademico }) ciclo!: CicloAcademico;
  @ApiProperty() periodoAcademico!: string;
  @ApiProperty({ enum: ModalidadPractica }) modalidad!: ModalidadPractica;
  @ApiProperty({ enum: EstadoPractica }) estado!: EstadoPractica;
  @ApiProperty({ nullable: true }) tutorId!: string | null;
  @ApiProperty({ nullable: true }) tutorNombre!: string | null;
  @ApiProperty({ nullable: true }) empresaId!: string | null;
  @ApiProperty({ nullable: true }) empresaRazonSocial!: string | null;
  @ApiProperty({ nullable: true }) empresaNit!: string | null;
  @ApiProperty({ nullable: true }) numeroFur!: number | null;
  @ApiProperty({ nullable: true }) regional!: string | null;
  @ApiProperty({ nullable: true }) asignatura!: string | null;
  @ApiProperty({ nullable: true }) area!: string | null;
  @ApiProperty({ nullable: true }) cargo!: string | null;
  @ApiProperty({ nullable: true }) tipoRemuneracion!: TipoRemuneracion | null;
  @ApiProperty({ nullable: true, enum: RESPONSABLES_ARL_PRACTICA, description: 'Quién asume la ARL en esta práctica; null en registros anteriores a este dato.' })
  responsableArl!: ResponsableArlPractica | null;
  @ApiProperty({ nullable: true }) salario!: number | null;
  @ApiProperty({ nullable: true }) horario!: string | null;
  @ApiProperty({ nullable: true }) jefeInmediatoNombre!: string | null;
  @ApiProperty({ nullable: true }) jefeInmediatoCargo!: string | null;
  @ApiProperty({ nullable: true }) jefeInmediatoCorreo!: string | null;
  @ApiProperty({ nullable: true }) jefeInmediatoTelefono!: string | null;
  @ApiProperty({ nullable: true }) ciudad!: string | null;
  @ApiProperty({ nullable: true }) funcionesRelevantes!: string | null;
  @ApiProperty({ nullable: true }) nota!: number | null;
  @ApiProperty() registradaPor!: OrigenRegistro;
  @ApiProperty({ description: 'Equivalente en el SGP: Inscrito, En práctica, Cerrado, Anulado, Reprueba.' })
  estadoSgp!: string;
  @ApiProperty({ description: 'Estado operativo institucional: inscrito, en_practica, anulado, reprobado, cerrado.' })
  estadoOperativo!: string;
  @ApiProperty({ description: 'Etiqueta del estado operativo: Inscrito, En práctica, Anulado, Reprobado, Cerrado.' })
  etiquetaEstadoOperativo!: string;
  @ApiProperty({ type: () => AccionesPracticaDto, description: 'Acciones que el servidor autoriza a quien consulta (la API las vuelve a exigir).' })
  acciones!: AccionesPracticaDto;
  @ApiProperty({ description: 'Porcentajes de cargue y aprobación y detalle por momento.' })
  avance!: AvanceDocumental;
  @ApiPropertyOptional({
    type: () => CargueEstudianteDto,
    description: 'G2 · solo en el detalle: estado del cargue del estudiante según la ventana del periodo, calculado en el servidor',
  })
  cargueEstudiante?: CargueEstudianteDto;
  @ApiPropertyOptional({ type: () => GobiernoPracticaDto, description: 'G5 · solo en el detalle' })
  gobierno?: GobiernoPracticaDto;
  @ApiProperty({ nullable: true }) fechaInicio!: string | null;
  @ApiProperty({ nullable: true }) fechaFin!: string | null;
  @ApiProperty({ nullable: true }) horasRegistradas!: number | null;
  @ApiProperty() arlVerificada!: boolean;
  @ApiProperty({ enum: SenalAcompanamiento }) senal!: SenalAcompanamiento;
  @ApiProperty({ type: [String] }) disparadoresSenal!: string[];
  @ApiProperty({ type: [String], description: 'Estados a los que puede transicionar ahora.' })
  transicionesPosibles!: EstadoPractica[];
  @ApiProperty() ultimaActividad!: string;
  @ApiPropertyOptional({ type: () => CapacitacionPracticaDto, nullable: true, description: 'Solo en escenarios sintéticos de capacitación' })
  capacitacion?: CapacitacionPracticaDto | null;
}

/** Historial de la práctica: una fila por cambio relevante (proyección de solo lectura de la auditoría). */
export class CambioHistorialDto {
  @ApiProperty() campo!: string;
  @ApiProperty() etiqueta!: string;
  @ApiProperty({ nullable: true, type: String }) anterior!: string | null;
  @ApiProperty({ nullable: true, type: String }) nuevo!: string | null;
  @ApiProperty({ description: 'Dato personal: se informa que cambió, nunca su valor' }) datoPersonal!: boolean;
}

export class EntradaHistorialDto {
  @ApiProperty() ocurridoEn!: string;
  @ApiProperty() accion!: string;
  @ApiProperty() etiquetaAccion!: string;
  @ApiProperty({ nullable: true, type: String }) actorId!: string | null;
  @ApiProperty({ nullable: true, type: String }) actorNombre!: string | null;
  @ApiProperty({ nullable: true, type: String }) actorCorreo!: string | null;
  @ApiProperty({ nullable: true, type: String }) actorRol!: string | null;
  @ApiProperty({ nullable: true, type: String }) actorRolEtiqueta!: string | null;
  @ApiProperty({ nullable: true, type: String }) motivo!: string | null;
  @ApiProperty({ type: [CambioHistorialDto] }) cambios!: CambioHistorialDto[];
  @ApiProperty({ type: [String] }) detalles!: string[];
}
