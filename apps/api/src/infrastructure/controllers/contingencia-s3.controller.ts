import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Actor } from '../../application/use-cases/practicas/gestionar-practica.use-case';
import { EvaluacionS3UseCase, SolicitudEvaluacionInvalida } from '../../application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { AccionAuditada } from '../../domain/entities/auditoria.entity';
import type { EstadoIdentidad, EstadoVinculo } from '../../domain/contingencia-s3/evaluacion-s3';
import { Rol } from '../../domain/value-objects/rol.vo';
import { ActorActual } from '../auth/actor.decorator';
import { Roles } from '../auth/roles.decorator';
import { TrabajadorEvaluacionS3 } from '../contingencia-s3/trabajador-evaluacion-s3';
import { AuditoriaService } from '../modules/auditoria.service';

export const TRABAJADOR_EVALUACION_S3 = Symbol('TRABAJADOR_EVALUACION_S3');

class IniciarEvaluacionDto {
  @IsIn(['prueba', 'completo']) alcance!: 'prueba' | 'completo';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) limiteCarpetas?: number;
  @IsOptional() @IsString() @MaxLength(40) confirmacion?: string;
}

class FiltroCarpetasDto {
  @IsOptional() @IsIn(['exact', 'probable', 'ambiguous', 'unmatched', 'practica_no_disponible']) vinculo?: EstadoVinculo;
  @IsOptional() @IsIn(['exact', 'probable', 'ambiguous', 'unmatched']) identidad?: EstadoIdentidad;
  @IsOptional() @IsString() @Matches(/^[0-9a-fA-F]{1,32}$/) identificador?: string;
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() conErrores?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pagina?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) tamano?: number;
}

/** Búsqueda por documento: por POST para que la cédula nunca viaje en una URL ni quede en registros de acceso. */
class BuscarPorDocumentoDto {
  @IsString() @Matches(/^[0-9.\s]{5,20}$/) documento!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pagina?: number;
}

class PaginaDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pagina?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) tamano?: number;
}

/**
 * Evaluación documental S3 de la contingencia del SGP (§7.38). Solo ADMINISTRACIÓN (rótulo «Administrador institucional»).
 * El frontend nunca consulta S3: lee de aquí (PostgreSQL). Sin keys de S3 ni tokens; nombres de archivo enmascarados;
 * cédula ENMASCARADA en listados y en claro solo por `POST …/identidad` (auditado, sin registrar el valor).
 */
@ApiTags('contingencia-s3')
@ApiBearerAuth()
@Controller('contingencia-s3/evaluacion')
export class ContingenciaS3Controller {
  constructor(
    private readonly casoDeUso: EvaluacionS3UseCase,
    @Inject(TRABAJADOR_EVALUACION_S3) private readonly trabajador: TrabajadorEvaluacionS3,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  @Roles(Rol.ADMINISTRADOR)
  @ApiOperation({ summary: 'Estado de la evaluación documental S3 (progreso, etapa y métricas)' })
  estado() {
    return this.casoDeUso.estado();
  }

  @Post('ejecuciones')
  @HttpCode(201)
  @Roles(Rol.ADMINISTRADOR)
  @ApiOperation({ summary: 'Inicia una evaluación: completa (confirmación «EVALUAR TODO») o de prueba (N carpetas)' })
  async iniciar(@Body() dto: IniciarEvaluacionDto, @ActorActual() actor: Actor) {
    const v = await this.traducir(() => this.casoDeUso.iniciar(actor.id, dto));
    await this.auditoria.registrar(actor, AccionAuditada.EVALUACION_S3_INICIADA, 'contingencia_s3_ejecucion', v.id, { alcance: v.alcance, limiteCarpetas: v.limiteCarpetas, bucket: v.bucket });
    void this.trabajador.despertar();
    return v;
  }

  @Post('ejecuciones/:id/pausar')
  @HttpCode(200)
  @Roles(Rol.ADMINISTRADOR)
  async pausar(@Param('id', ParseUUIDPipe) id: string, @ActorActual() actor: Actor) {
    const v = await this.traducir(() => this.casoDeUso.pausar(id));
    await this.auditoria.registrar(actor, AccionAuditada.EVALUACION_S3_PAUSADA, 'contingencia_s3_ejecucion', id, { etapa: v.etapa });
    return v;
  }

  @Post('ejecuciones/:id/reanudar')
  @HttpCode(200)
  @Roles(Rol.ADMINISTRADOR)
  async reanudar(@Param('id', ParseUUIDPipe) id: string, @ActorActual() actor: Actor) {
    const v = await this.traducir(() => this.casoDeUso.reanudar(id));
    await this.auditoria.registrar(actor, AccionAuditada.EVALUACION_S3_REANUDADA, 'contingencia_s3_ejecucion', id, { etapa: v.etapa });
    void this.trabajador.despertar();
    return v;
  }

  @Post('ejecuciones/:id/cancelar')
  @HttpCode(200)
  @Roles(Rol.ADMINISTRADOR)
  async cancelar(@Param('id', ParseUUIDPipe) id: string, @ActorActual() actor: Actor) {
    const v = await this.traducir(() => this.casoDeUso.cancelar(id));
    await this.auditoria.registrar(actor, AccionAuditada.EVALUACION_S3_CANCELADA, 'contingencia_s3_ejecucion', id, { etapa: v.etapa });
    return v;
  }

  @Post('ejecuciones/:id/reintentar-errores')
  @HttpCode(200)
  @Roles(Rol.ADMINISTRADOR)
  @ApiOperation({ summary: 'Vuelve a encolar SOLO los documentos con error' })
  async reintentarErrores(@Param('id', ParseUUIDPipe) id: string, @ActorActual() actor: Actor) {
    const r = await this.traducir(() => this.casoDeUso.reintentarErrores(id));
    await this.auditoria.registrar(actor, AccionAuditada.EVALUACION_S3_ERRORES_REINTENTADOS, 'contingencia_s3_ejecucion', id, { documentos: r.documentos });
    void this.trabajador.despertar();
    return r;
  }

  @Get('carpetas')
  @Roles(Rol.ADMINISTRADOR)
  carpetas(@Query() q: FiltroCarpetasDto) {
    return this.traducir(() => this.casoDeUso.carpetas(q));
  }

  @Post('carpetas/buscar-por-documento')
  @HttpCode(200)
  @Roles(Rol.ADMINISTRADOR)
  buscarPorDocumento(@Body() dto: BuscarPorDocumentoDto) {
    return this.traducir(() => this.casoDeUso.carpetas({ documento: dto.documento, pagina: dto.pagina }));
  }

  @Get('carpetas/:id')
  @Roles(Rol.ADMINISTRADOR)
  async carpeta(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.casoDeUso.carpeta(id);
    if (!c) throw new NotFoundException('Carpeta no encontrada');
    return c;
  }

  @Post('carpetas/:id/identidad')
  @HttpCode(200)
  @Roles(Rol.ADMINISTRADOR)
  @ApiOperation({ summary: 'Cédula y nombre en claro de la carpeta (auditado; el valor no se registra)' })
  async identidad(@Param('id', ParseUUIDPipe) id: string, @ActorActual() actor: Actor) {
    const r = await this.traducir(() => this.casoDeUso.revelarIdentidad(id));
    if (!r) throw new NotFoundException('Carpeta no encontrada');
    await this.auditoria.registrar(actor, AccionAuditada.CEDULA_CONTINGENCIA_CONSULTADA, 'contingencia_s3_carpeta', id, { estado: r.estado, disponible: r.cedula !== null });
    return r;
  }

  @Get('carpetas/:id/objetos')
  @Roles(Rol.ADMINISTRADOR)
  async objetos(@Param('id', ParseUUIDPipe) id: string, @Query() q: PaginaDto) {
    const r = await this.casoDeUso.objetos(id, q.pagina, q.tamano);
    if (!r) throw new NotFoundException('Carpeta no encontrada');
    return r;
  }

  @Get('objetos/:id/reglas')
  @Roles(Rol.ADMINISTRADOR)
  @ApiOperation({ summary: 'Reglas institucionales aplicadas a un documento (resultado, fecha contextual y motivo; sin datos personales)' })
  async reglas(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.casoDeUso.reglasDeDocumento(id);
    if (!r) throw new NotFoundException('Documento no encontrado');
    return r;
  }

  private async traducir<T>(f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      if (!(e instanceof SolicitudEvaluacionInvalida)) throw e;
      if (e.codigo === 'deshabilitada' || e.codigo === 'sin_clave_pii' || e.codigo === 'pii_no_descifrable') throw new ServiceUnavailableException(e.message);
      if (e.codigo === 'no_encontrada') throw new NotFoundException(e.message);
      if (e.codigo === 'ya_en_curso' || e.codigo === 'transicion_invalida') throw new ConflictException(e.message);
      throw new BadRequestException(e.message);
    }
  }
}
