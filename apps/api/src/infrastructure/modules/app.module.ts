import { LECTOR_CONTINGENCIA_S3, LectorContingenciaS3Port } from '../../domain/ports/out/lector-contingencia-s3.port';
import { EVALUACION_S3_REPOSITORIO, EvaluacionS3RepositorioPort } from '../../domain/ports/out/evaluacion-s3.port';
import { EvaluacionS3UseCase } from '../../application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { EvaluacionS3PostgresAdapter } from '../adapters/persistence/postgres/evaluacion-s3.adapter';
import { TrabajadorEvaluacionS3 } from '../contingencia-s3/trabajador-evaluacion-s3';
import { configuracionEvaluacionS3 } from '../contingencia-s3/configuracion-evaluacion-s3';
import { CifradorPiiS3 } from '../contingencia-s3/cifrador-pii-s3';
import { EvaluadorContenidoS3 } from '../contingencia-s3/evaluador-contenido-s3';
import { ContingenciaS3Controller, TRABAJADOR_EVALUACION_S3 } from '../controllers/contingencia-s3.controller';
import { LectorContingenciaS3Adapter, configuracionContingenciaS3 } from '../adapters/contingencia-s3/lector-contingencia-s3.adapter';
import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { CAPACITACION_LECTURA } from '../../domain/ports/out/capacitacion.port';
import { CapacitacionLecturaAdapter } from '../adapters/persistence/postgres/capacitacion-lectura.adapter';

import { IngresarAbiertoUseCase } from '../../application/use-cases/auth/ingresar-abierto.use-case';
import {
  ListarPerfilesDisponiblesUseCase,
} from '../../application/use-cases/auth/listar-perfiles.use-case';
import {
  GestionarDocumentoUseCase,
} from '../../application/use-cases/documentos/gestionar-documento.use-case';
import { CargueEstudianteService } from '../../application/use-cases/documentos/cargue-estudiante.service';
import {
  PipelineValidacionUseCase,
} from '../../application/use-cases/documentos/pipeline-validacion.use-case';
import {
  ProcesarTrabajoUseCase,
} from '../../application/use-cases/documentos/procesar-trabajo.use-case';
import {
  GestionarEmpresaUseCase,
} from '../../application/use-cases/empresas/gestionar-empresa.use-case';
import {
  TableroCumplimientoUseCase,
} from '../../application/use-cases/obligaciones/tablero-cumplimiento.use-case';
import {
  GestionarPracticaUseCase,
} from '../../application/use-cases/practicas/gestionar-practica.use-case';
import {
  GestionarVacanteUseCase,
} from '../../application/use-cases/vacantes/gestionar-vacante.use-case';
import {
  GenerarReporteSpeUseCase,
} from '../../application/use-cases/reportes/generar-reporte-spe.use-case';
import {
  ParametrosUseCase,
} from '../../application/use-cases/administracion/parametros.use-case';

import {
  GENERADOR_PDF, GENERADOR_CARTA_PDF, GENERADOR_HOJA_CALCULO,
  ALMACENAMIENTO, COHERENCIA_CRUZADA, COLA, EXTRACCION_IA, EXTRACCION_LOCAL, LECTOR_CODIGO_BARRAS, LECTURA_RESCATE_IA,
  NOTIFICACION, RUES, SINU,
} from '../../domain/ports/out/servicios-externos.port';
import {
  AUDITORIA_REPOSITORY, CATALOGO_REPOSITORY, COSTOS_IA_REPOSITORY, DOCUMENTO_REPOSITORY, EMPRESA_REPOSITORY,
  BITACORA_REPOSITORY, SOLICITUD_ARL_REPOSITORY, PQRS_REPOSITORY, CARTA_REPOSITORY, OBLIGACION_REPOSITORY, PARAMETRO_REPOSITORY, PERIODO_REPOSITORY, PRACTICA_REPOSITORY,
  REPORTE_REPOSITORY,
  USUARIO_REPOSITORY, VACANTE_REPOSITORY,
} from '../../domain/ports/out/repositorios.port';

import {
  CoherenciaCruzadaAdapter, ExtraccionAnthropicAdapter, ExtraccionSimuladaAdapter,
} from '../adapters/ia/extraccion.adapter';
import { ExtraccionOpenAiAdapter } from '../adapters/ia/openai.adapter';
import { LecturaRescateIaSeguraAdapter } from '../adapters/ia/lectura-rescate-ia-segura.adapter';
import {
  NotificacionConsolaAdapter, RuesNoDisponibleAdapter, RuesSimuladoAdapter, SinuSimuladoAdapter,
} from '../adapters/externos/externos.adapter';
import { ambientePermiteRuesSimulado } from '../../domain/services/politica-rues';
import { VALIDACION_DOCUMENTO_EMPRESARIAL_REPOSITORY } from '../../domain/ports/out/validacion-documento-empresarial.port';
import { LECTURA_RUT } from '../../domain/ports/out/lectura-rut.port';
import { LecturaRutLocalAdapter } from '../adapters/lectura-local/lectura-rut-local.adapter';
import { ValidacionRutUseCase } from '../../application/use-cases/documentos/validacion-rut.use-case';
import { LECTURA_CAMARA } from '../../domain/ports/out/lectura-camara.port';
import { LecturaCamaraLocalAdapter } from '../adapters/lectura-local/lectura-camara-local.adapter';
import { ValidacionCamaraUseCase } from '../../application/use-cases/documentos/validacion-camara.use-case';
import { DecisionAutomaticaDocumentalUseCase } from '../../application/use-cases/documentos/decision-automatica-documental.use-case';
import { ValidacionDocumentoEmpresarialRepositoryAdapter } from '../adapters/persistence/postgres/validacion-documento-empresarial.adapter';
import {
  NotificacionWorkspaceAdapter,
} from '../adapters/externos/workspace.adapter';
import {
  AuditoriaRepositoryAdapter, DocumentoRepositoryAdapter, EmpresaRepositoryAdapter,
  BitacoraRepositoryAdapter, SolicitudArlRepositoryAdapter, PqrsRepositoryAdapter, CartaRepositoryAdapter, ObligacionRepositoryAdapter, PeriodoRepositoryAdapter, PracticaRepositoryAdapter, UsuarioRepositoryAdapter,
  VacanteRepositoryAdapter,
} from '../adapters/persistence/postgres/repositorios.adapter';
import {
  CatalogoRepositoryAdapter, CostosIaRepositoryAdapter, ReporteRepositoryAdapter,
} from '../adapters/persistence/postgres/reportes.adapter';
import {
  ParametroRepositoryAdapter,
} from '../adapters/persistence/postgres/parametros.adapter';
import {
  AlmacenamientoGcsAdapter, AlmacenamientoLocalAdapter,
} from '../adapters/storage/almacenamiento.adapter';
import {
  ColaCloudTasksAdapter, ColaEnProcesoAdapter,
} from '../adapters/cola/cola.adapter';
import {
  DecodificadorImagenAdapter,
} from '../adapters/imagen/decodificador.adapter';
import { Pdf417Adapter } from '../adapters/codigo-barras/pdf417.adapter';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { REDACCION_LOGS } from '../observability/redaccion-logs';
import { OidcService } from '../auth/oidc.service';
import { RolesGuard } from '../auth/roles.guard';
import { PermisoEscrituraGuard } from '../auth/permiso-escritura.guard';
import { validarEntorno } from '../config/configuracion';
import { AuthController } from '../controllers/auth.controller';
import { BolsaController } from '../controllers/bolsa.controller';
import { CumplimientoController } from '../controllers/cumplimiento.controller';
import { DocumentosController } from '../controllers/documentos.controller';
import { EmpresasController } from '../controllers/empresas.controller';
import { PracticasController } from '../controllers/practicas.controller';
import { SaludController } from '../controllers/salud.controller';
import { ReportesController } from '../controllers/reportes.controller';
import { AdministracionController } from '../controllers/administracion.controller';
import { TrabajosController } from '../controllers/trabajos.controller';
import { CartasController, CartasPublicasController, VerificacionCartasController } from '../controllers/cartas.controller';
import { LimitadorPublicoService } from '../seguridad/limitador-publico.service';
import { BitacoraController } from '../controllers/bitacora.controller';
import { SolicitudesArlController } from '../controllers/solicitudes-arl.controller';
import { UsuariosController } from '../controllers/usuarios.controller';
import { VistasController } from '../controllers/vistas.controller';
import { ReportesSgpController } from '../controllers/reportes-sgp.controller';
import { PeriodosController } from '../controllers/periodos.controller';
import { CatalogoController } from '../controllers/catalogo.controller';
import { PqrsController } from '../controllers/pqrs.controller';
import { ConsentimientosController } from '../controllers/consentimientos.controller';
import { ValidacionesEpsController } from '../controllers/validaciones-eps.controller';
import { ValidacionEpsUseCase } from '../../application/use-cases/documentos/validacion-eps.use-case';
import { VALIDACION_EPS_REPOSITORY } from '../../domain/ports/out/validacion-eps.port';
import { VALIDACION_ACTA_REPOSITORY } from '../../domain/ports/out/validacion-acta.port';
import { ValidacionActaUseCase } from '../../application/use-cases/documentos/validacion-acta.use-case';
import { ValidacionActaRepositoryAdapter } from '../adapters/persistence/postgres/validacion-acta.adapter';
import { DECISION_ACTA } from '../../domain/ports/out/decision-acta.port';
import { DECISION_RUT } from '../../domain/ports/out/decision-rut.port';
import { DecisionRutPgAdapter } from '../adapters/persistence/postgres/decision-rut.adapter';
import { DecisionActaPgAdapter } from '../adapters/persistence/postgres/decision-acta.adapter';
import { DISTRIBUCION_DOCENTES } from '../../domain/ports/out/distribucion-docentes.port';
import { DistribucionDocentesPgAdapter } from '../adapters/persistence/postgres/distribucion-docentes.adapter';
import { CUMPLIMIENTO_LECTURA } from '../../domain/ports/out/cumplimiento-lectura.port';
import { CumplimientoLecturaPgAdapter } from '../adapters/persistence/postgres/cumplimiento-lectura.adapter';
import { DistribucionDocentesUseCase } from '../../application/use-cases/practicas/distribucion-docentes.use-case';
import { VerificacionEpsUseCase } from '../../application/use-cases/documentos/verificacion-eps.use-case';
import { ConsultaAdresUseCase } from '../../application/use-cases/documentos/consulta-adres.use-case';
import { MesaEpsUseCase } from '../../application/use-cases/documentos/mesa-eps.use-case';
import { MesaEpsController } from '../controllers/mesa-eps.controller';
import { ActasIniciacionController } from '../controllers/actas-iniciacion.controller';
import { MesaRutController } from '../controllers/mesa-rut.controller';
import { MesaRutUseCase } from '../../application/use-cases/documentos/mesa-rut.use-case';
import { RutEstudianteUseCase } from '../../application/use-cases/documentos/rut-estudiante.use-case';
import { MesaCamaraController } from '../controllers/mesa-camara.controller';
import { MesaCamaraUseCase } from '../../application/use-cases/documentos/mesa-camara.use-case';
import { CamaraEstudianteUseCase } from '../../application/use-cases/documentos/camara-estudiante.use-case';
import { ValidacionDocumentalController } from '../controllers/validacion-documental.controller';
import { ExpedienteDocumentalUseCase } from '../../application/use-cases/documentos/expediente-documental.use-case';
import { EXPEDIENTE_DOCUMENTAL_LECTURA } from '../../domain/ports/out/expediente-documental.port';
import { ExpedienteDocumentalLecturaAdapter } from '../adapters/persistence/postgres/expediente-documental.adapter';
import { MesaActasUseCase } from '../../application/use-cases/documentos/mesa-actas.use-case';
import { ActaEstudianteUseCase } from '../../application/use-cases/documentos/acta-estudiante.use-case';
import { LECTOR_DOCUMENTO_LOCAL } from '../../domain/ports/out/lector-documento-local.port';
import { GEOMETRIA_DOCUMENTO } from '../../domain/ports/out/geometria-documento.port';
import { LecturaActaLocalAdapter } from '../adapters/lectura-local/lectura-acta-local.adapter';
import { LectorDocumentoLocalAdapter } from '../adapters/lectura-local/lector-documento-local.adapter';
import { ExtraccionLocalAdapter } from '../adapters/ia/extraccion-local.adapter';
import { ADAPTADORES_RESPUESTA_EPS, VERIFICADOR_CERTIFICADO_EPS } from '../../domain/ports/out/verificador-certificado-eps.port';
import {
  REGISTRO_VERIFICADORES_EPS, RegistroVerificadoresEps, VERIFICADORES_EPS_OFICIALES,
} from '../../domain/services/registro-verificadores-eps';
import { ClienteHttpSeguro } from '../adapters/verificacion-eps/cliente-http-seguro';
import { VerificadorEpsHttpAdapter } from '../adapters/verificacion-eps/verificador-eps-http.adapter';
import { ValidacionEpsRepositoryAdapter } from '../adapters/persistence/postgres/validacion-eps.adapter';
import { ConsentimientoUseCase } from '../../application/use-cases/consentimientos/consentimiento.use-case';
import {
  CONSENTIMIENTO_REPOSITORY, POLITICA_CONSENTIMIENTO_REPOSITORY,
} from '../../domain/ports/out/consentimiento.port';
import {
  ConsentimientoRepositoryAdapter, PoliticaConsentimientoRepositoryAdapter,
} from '../adapters/persistence/postgres/consentimiento.adapter';
import { CostosIaController } from '../controllers/costos-ia.controller';
import { CostosIaUseCase } from '../../application/use-cases/administracion/costos-ia.use-case';
import { PqrsUseCase } from '../../application/use-cases/administracion/pqrs.use-case';
import { GestionarPeriodosUseCase } from '../../application/use-cases/administracion/gestionar-periodos.use-case';
import { ReportesSgpUseCase } from '../../application/use-cases/reportes/reportes-sgp.use-case';
import { ReportesAnaliticaUseCase } from '../../application/use-cases/reportes/reportes-analitica.use-case';
import { IDENTIDAD_ANALITICA, ReportesFuentesUseCase, SISTEMA_HISTORICO } from '../../application/use-cases/reportes/reportes-fuentes.use-case';
import { LECTURA_ANALITICA_UNIFICADA } from '../../domain/ports/out/analitica-unificada.port';
import { SERVING_HISTORICO_LECTURA } from '../../domain/ports/out/serving-analitico.port';
import { AnaliticaUnificadaPostgresAdapter } from '../adapters/persistence/postgres/analitica-unificada.adapter';
import { ServingAnaliticoPostgresAdapter } from '../adapters/persistence/postgres/serving-analitico.adapter';
import { IdentidadAnaliticaHmac } from '../historico/identidad-analitica.adapter';
import { DataSource } from 'typeorm';
import { REPORTES_ANALITICA } from '../../domain/ports/out/reportes-analitica.port';
import { ReportesAnaliticaAdapter } from '../adapters/persistence/postgres/reportes-analitica.adapter';
import { ReportesAnaliticaController } from '../controllers/reportes-analitica.controller';
import { ExcelJsAdapter } from '../adapters/hojas/exceljs.adapter';
import { GestionarUsuariosUseCase } from '../../application/use-cases/administracion/gestionar-usuarios.use-case';
import { VistasSinuUseCase } from '../../application/use-cases/administracion/vistas-sinu.use-case';
import { SolicitudArlUseCase } from '../../application/use-cases/practicas/solicitud-arl.use-case';
import { BitacoraUseCase } from '../../application/use-cases/practicas/bitacora.use-case';
import { RegistrarPracticaUseCase } from '../../application/use-cases/practicas/registrar-practica.use-case';
import { CartaPresentacionUseCase } from '../../application/use-cases/practicas/carta-presentacion.use-case';
import { PdfKitAdapter } from '../adapters/pdf/pdfkit.adapter';
import { CartaPdfAdapter } from '../adapters/pdf/carta-pdf.adapter';
import { MetricasInterceptor } from '../observability/metricas.interceptor';
import { MetricasService } from '../observability/metricas.service';
import { ENTIDADES_ORM } from '../persistence/postgres/entities/todas.orm-entity';
import { opcionesDataSource } from '../persistence/postgres/opciones-datasource';
import { AuditoriaService } from './auditoria.service';
import { NotificacionesService } from './notificaciones.service';
import { TareasProgramadasService } from './tareas-programadas.service';

/**
 * Composición de dependencias. Aquí —y solo aquí— la infraestructura se enlaza
 * con los puertos que define el dominio. Cambiar de proveedor de IA o de
 * almacenamiento es cambiar una línea de esta lista.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
      validate: validarEntorno,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: {
          level: config.get<string>('LOG_NIVEL') ?? 'info',
          // El formateo legible es una comodidad de terminal: se apoya en
          // módulos que resuelven rutas desde `require.main`, que en un
          // contenedor sin servidor no existe, y eso tumba el arranque entero.
          // Sin terminal se registra JSON, que además es lo que esperan
          // Cloud Logging y cualquier recolector.
          transport:
            process.stdout.isTTY && config.get<string>('NODE_ENV') === 'development'
              ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss' } }
              : undefined,
          // Nunca se registran cuerpos de petición, cabeceras de autorización ni la
          // firma de los enlaces de descarga.
          redact: REDACCION_LOGS,
        },
      }),
    }),
    TypeOrmModule.forRootAsync({
      useFactory: () => ({ ...opcionesDataSource(), autoLoadEntities: false }),
    }),
    TypeOrmModule.forFeature(ENTIDADES_ORM),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRETO'),
        signOptions: {
          expiresIn: (config.get<string>('JWT_EXPIRACION') ??
            '8h') as JwtSignOptions['expiresIn'],
        },
      }),
    }),
    ScheduleModule.forRoot(),
  ],
  controllers: [
    AuthController, PracticasController, DocumentosController,
    EmpresasController, CumplimientoController, BolsaController, SaludController,
    TrabajosController, ReportesController, AdministracionController, ContingenciaS3Controller, CartasController, VerificacionCartasController, CartasPublicasController,
    BitacoraController, SolicitudesArlController, UsuariosController, VistasController, ReportesSgpController,
    PeriodosController, CatalogoController, PqrsController, CostosIaController, ConsentimientosController, ValidacionesEpsController, MesaEpsController, ActasIniciacionController, MesaRutController, MesaCamaraController, ValidacionDocumentalController,
    ReportesAnaliticaController,
  ],
  providers: [
    // ── Puertos de salida → adaptadores ──────────────────────────────────
    UsuarioRepositoryAdapter,
    { provide: USUARIO_REPOSITORY, useExisting: UsuarioRepositoryAdapter },
    { provide: PRACTICA_REPOSITORY, useClass: PracticaRepositoryAdapter },
    { provide: CAPACITACION_LECTURA, useClass: CapacitacionLecturaAdapter },
    { provide: DOCUMENTO_REPOSITORY, useClass: DocumentoRepositoryAdapter },
    { provide: EMPRESA_REPOSITORY, useClass: EmpresaRepositoryAdapter },
    { provide: OBLIGACION_REPOSITORY, useClass: ObligacionRepositoryAdapter },
    { provide: VACANTE_REPOSITORY, useClass: VacanteRepositoryAdapter },
    { provide: AUDITORIA_REPOSITORY, useClass: AuditoriaRepositoryAdapter },
    { provide: CATALOGO_REPOSITORY, useClass: CatalogoRepositoryAdapter },
    { provide: REPORTE_REPOSITORY, useClass: ReporteRepositoryAdapter },
    { provide: REPORTES_ANALITICA, useClass: ReportesAnaliticaAdapter },
    // Histórico en Reportes V3 (H5): solo lectura. La API lee el serving publicado; nunca escribe en `historico`.
    { provide: LECTURA_ANALITICA_UNIFICADA, useFactory: (ds: DataSource) => new AnaliticaUnificadaPostgresAdapter(ds), inject: [DataSource] },
    { provide: SERVING_HISTORICO_LECTURA, useFactory: (ds: DataSource) => new ServingAnaliticoPostgresAdapter(ds), inject: [DataSource] },
    {
      provide: IDENTIDAD_ANALITICA, inject: [ConfigService],
      useFactory: (config: ConfigService) => IdentidadAnaliticaHmac.desdeEntornoTolerante({
        HISTORICO_HMAC_KEY: config.get<string>('HISTORICO_HMAC_KEY'), HISTORICO_HMAC_KEY_VERSION: config.get<string>('HISTORICO_HMAC_KEY_VERSION'),
      }),
    },
    { provide: SISTEMA_HISTORICO, inject: [ConfigService], useFactory: (config: ConfigService) => config.get<string>('HISTORICO_SISTEMA_REPORTES') ?? 'SGP' },
    { provide: COSTOS_IA_REPOSITORY, useClass: CostosIaRepositoryAdapter },
    { provide: PARAMETRO_REPOSITORY, useClass: ParametroRepositoryAdapter },
    { provide: PERIODO_REPOSITORY, useClass: PeriodoRepositoryAdapter },
    { provide: CARTA_REPOSITORY, useClass: CartaRepositoryAdapter },
    { provide: BITACORA_REPOSITORY, useClass: BitacoraRepositoryAdapter },
    { provide: SOLICITUD_ARL_REPOSITORY, useClass: SolicitudArlRepositoryAdapter },
    { provide: PQRS_REPOSITORY, useClass: PqrsRepositoryAdapter },
    { provide: POLITICA_CONSENTIMIENTO_REPOSITORY, useClass: PoliticaConsentimientoRepositoryAdapter },
    { provide: CONSENTIMIENTO_REPOSITORY, useClass: ConsentimientoRepositoryAdapter },
    { provide: VALIDACION_EPS_REPOSITORY, useClass: ValidacionEpsRepositoryAdapter },
    { provide: VALIDACION_ACTA_REPOSITORY, useClass: ValidacionActaRepositoryAdapter },
    { provide: VALIDACION_DOCUMENTO_EMPRESARIAL_REPOSITORY, useClass: ValidacionDocumentoEmpresarialRepositoryAdapter },
    // Lectura LOCAL del RUT (geometría de pdf.js, Tesseract, ZXing): sin servicios externos.
    LecturaRutLocalAdapter,
    { provide: LECTURA_RUT, useExisting: LecturaRutLocalAdapter },
    ValidacionRutUseCase,
    LecturaCamaraLocalAdapter,
    { provide: LECTURA_CAMARA, useExisting: LecturaCamaraLocalAdapter },
    ValidacionCamaraUseCase,
    // Motor de decisión documental automática (§7.36): apagado de fábrica; solo dev.
    DecisionAutomaticaDocumentalUseCase,
    { provide: DECISION_ACTA, useClass: DecisionActaPgAdapter },
    { provide: DISTRIBUCION_DOCENTES, useClass: DistribucionDocentesPgAdapter },
    { provide: CUMPLIMIENTO_LECTURA, useClass: CumplimientoLecturaPgAdapter },
    DistribucionDocentesUseCase,
    { provide: DECISION_RUT, useClass: DecisionRutPgAdapter },
    { provide: EXPEDIENTE_DOCUMENTAL_LECTURA, useClass: ExpedienteDocumentalLecturaAdapter },
    { provide: GENERADOR_PDF, useClass: PdfKitAdapter },
    { provide: GENERADOR_CARTA_PDF, useClass: CartaPdfAdapter },
    LimitadorPublicoService,
    { provide: GENERADOR_HOJA_CALCULO, useClass: ExcelJsAdapter },

    AlmacenamientoLocalAdapter,
    AlmacenamientoGcsAdapter,
    // Contingencia documental del SGP en S3: SOLO LECTURA; apagada de fábrica (el SDK se carga solo al primer uso habilitado).
    {
      provide: LECTOR_CONTINGENCIA_S3,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new LectorContingenciaS3Adapter(configuracionContingenciaS3((k) => config.get(k))),
    },
    // Inventario persistente S3 (§7.38): esquema aislado contingencia_s3; trabajador en proceso solo en dev (opt-in).
    { provide: EVALUACION_S3_REPOSITORIO, inject: [DataSource], useFactory: (ds: DataSource) => new EvaluacionS3PostgresAdapter(ds) },
    {
      // Evaluador de contenido solo si este proceso ejecuta el trabajo (dev, opt-in); cifrador si hay clave de PII.
      provide: EvaluacionS3UseCase,
      inject: [LECTOR_CONTINGENCIA_S3, EVALUACION_S3_REPOSITORIO, ConfigService, LectorDocumentoLocalAdapter],
      useFactory: (lector: LectorContingenciaS3Port, repo: EvaluacionS3RepositorioPort, config: ConfigService, local: LectorDocumentoLocalAdapter) => {
        const registro = new Logger('EvaluacionS3');
        const c = { ...configuracionEvaluacionS3((k) => config.get(k)), alAvisar: (linea: string) => registro.warn(linea) };
        const clave = config.get<string>('CONTINGENCIA_S3_CLAVE_PII');
        // Sin la clave, la consulta muestra «—» en las cédulas: se avisa al arrancar (solo el nombre de la variable).
        if (!clave?.trim()) registro.warn('cedulas_no_disponibles: CONTINGENCIA_S3_CLAVE_PII no está configurada en este servicio');
        const evaluador = c.habilitada && c.trabajadorEnProceso ? new EvaluadorContenidoS3(local, {
          maxPaginasTexto: 10, maxPaginasOcr: Number(config.get('CONTINGENCIA_S3_OCR_MAX_PAGINAS') ?? 2), ocrConcurrentes: Number(config.get('CONTINGENCIA_S3_OCR_CONCURRENCIA') ?? 2),
        }) : null;
        return new EvaluacionS3UseCase(lector, repo, evaluador, clave?.trim() ? CifradorPiiS3.desdeBase64(clave) : null, c);
      },
    },
    {
      provide: TRABAJADOR_EVALUACION_S3,
      inject: [EVALUACION_S3_REPOSITORIO, EvaluacionS3UseCase, ConfigService],
      useFactory: (repo: EvaluacionS3RepositorioPort, uc: EvaluacionS3UseCase, config: ConfigService) => {
        const c = configuracionEvaluacionS3((k) => config.get(k));
        return new TrabajadorEvaluacionS3(repo, uc, { habilitado: c.habilitada && c.trabajadorEnProceso, segundosArriendo: c.segundosArriendo, bucket: c.bucket, autoReanudar: true });
      },
    },
    {
      provide: ALMACENAMIENTO,
      inject: [ConfigService, AlmacenamientoLocalAdapter, AlmacenamientoGcsAdapter],
      useFactory: (
        config: ConfigService,
        local: AlmacenamientoLocalAdapter,
        gcs: AlmacenamientoGcsAdapter,
      ) => (config.get<string>('STORAGE_DRIVER') === 'gcs' ? gcs : local),
    },

    ColaEnProcesoAdapter,
    ColaCloudTasksAdapter,
    {
      provide: COLA,
      inject: [ConfigService, ColaEnProcesoAdapter, ColaCloudTasksAdapter],
      useFactory: (
        config: ConfigService,
        enProceso: ColaEnProcesoAdapter,
        cloudTasks: ColaCloudTasksAdapter,
      ) => (config.get<string>('COLA_DRIVER') === 'cloud_tasks' ? cloudTasks : enProceso),
    },

    DecodificadorImagenAdapter,
    { provide: LECTOR_CODIGO_BARRAS, useClass: Pdf417Adapter },

    ExtraccionSimuladaAdapter,
    ExtraccionAnthropicAdapter,
    ExtraccionOpenAiAdapter,
    // IA de rescate (§7.35): el token apunta al proveedor PROTEGIDO, que vuelve a comprobar configuración, ambiente y
    // destino y delega en la MISMA instancia de ExtraccionOpenAiAdapter (único cliente HTTP). Nunca al adaptador directo.
    { provide: LECTURA_RESCATE_IA, useClass: LecturaRescateIaSeguraAdapter },
    {
      provide: EXTRACCION_IA,
      inject: [ConfigService, ExtraccionSimuladaAdapter, ExtraccionAnthropicAdapter, ExtraccionOpenAiAdapter],
      useFactory: (
        config: ConfigService,
        simulada: ExtraccionSimuladaAdapter,
        anthropic: ExtraccionAnthropicAdapter,
        openai: ExtraccionOpenAiAdapter,
      ) => {
        const driver = config.get<string>('IA_DRIVER');
        if (driver === 'openai') return openai;
        if (driver === 'anthropic') return anthropic;
        return simulada;
      },
    },
    // Extractor LOCAL y determinístico: el único que usan los tipos con procesamiento local
    // (certificado de EPS). Nunca sale a un proveedor externo, sea cual sea `IA_DRIVER`.
    // Lectura LOCAL (pdf.js, ZXing, Tesseract): texto nativo, QR y OCR sin salir del proceso.
    // Una sola instancia del lector sirve a sus dos puertos: lectura y geometría (ubicar texto y medir zonas de firma).
    LectorDocumentoLocalAdapter,
    { provide: LECTOR_DOCUMENTO_LOCAL, useExisting: LectorDocumentoLocalAdapter },
    { provide: GEOMETRIA_DOCUMENTO, useExisting: LectorDocumentoLocalAdapter },
    LecturaActaLocalAdapter,
    ExtraccionLocalAdapter,
    { provide: EXTRACCION_LOCAL, useExisting: ExtraccionLocalAdapter },
    { provide: COHERENCIA_CRUZADA, useClass: CoherenciaCruzadaAdapter },
    // RUES simulado SOLO en desarrollo y pruebas. En qa, pre y prod no hay datos simulados: «no disponible / no verificable».
    RuesSimuladoAdapter,
    RuesNoDisponibleAdapter,
    {
      provide: RUES,
      inject: [ConfigService, RuesSimuladoAdapter, RuesNoDisponibleAdapter],
      useFactory: (config: ConfigService, simulado: RuesSimuladoAdapter, noDisponible: RuesNoDisponibleAdapter) =>
        ambientePermiteRuesSimulado(config.get<string>('SIPRA_AMBIENTE'), process.env.NODE_ENV) ? simulado : noDisponible,
    },
    { provide: SINU, useClass: SinuSimuladoAdapter },
    NotificacionConsolaAdapter,
    NotificacionWorkspaceAdapter,
    {
      provide: NOTIFICACION,
      inject: [ConfigService, NotificacionConsolaAdapter, NotificacionWorkspaceAdapter],
      useFactory: (
        config: ConfigService,
        consola: NotificacionConsolaAdapter,
        workspace: NotificacionWorkspaceAdapter,
      ) => (config.get<string>('CORREO_DRIVER') === 'workspace' ? workspace : consola),
    },

    // ── Casos de uso ──────────────────────────────────────────────────────
    IngresarAbiertoUseCase,
    ListarPerfilesDisponiblesUseCase,
    GestionarPracticaUseCase,
    RegistrarPracticaUseCase,
    CartaPresentacionUseCase,
    BitacoraUseCase,
    SolicitudArlUseCase,
    GestionarUsuariosUseCase,
    VistasSinuUseCase,
    ReportesSgpUseCase,
    ReportesAnaliticaUseCase,
    ReportesFuentesUseCase,
    GestionarPeriodosUseCase,
    PqrsUseCase,
    ConsentimientoUseCase,
    ValidacionEpsUseCase,
    ValidacionActaUseCase,
    MesaActasUseCase,
    MesaRutUseCase,
    RutEstudianteUseCase,
    MesaCamaraUseCase,
    CamaraEstudianteUseCase,
    ExpedienteDocumentalUseCase,
    ActaEstudianteUseCase,
    // Verificación OFICIAL de certificados de EPS: registro de destinos permitidos (hoy vacío),
    // cliente HTTP con defensa SSRF y un adaptador por verificador (ninguno habilitado todavía).
    { provide: REGISTRO_VERIFICADORES_EPS, useFactory: () => new RegistroVerificadoresEps(VERIFICADORES_EPS_OFICIALES) },
    { provide: ADAPTADORES_RESPUESTA_EPS, useValue: [] },
    { provide: ClienteHttpSeguro, useFactory: () => new ClienteHttpSeguro() },
    { provide: VERIFICADOR_CERTIFICADO_EPS, useClass: VerificadorEpsHttpAdapter },
    VerificacionEpsUseCase,
    ConsultaAdresUseCase,
    MesaEpsUseCase,
    PipelineValidacionUseCase,
    ProcesarTrabajoUseCase,
    GestionarDocumentoUseCase,
    CargueEstudianteService,
    GestionarEmpresaUseCase,
    TableroCumplimientoUseCase,
    GestionarVacanteUseCase,
    GenerarReporteSpeUseCase,
    ParametrosUseCase,
    CostosIaUseCase,

    // ── Transversales ─────────────────────────────────────────────────────
    OidcService,
    MetricasService,
    AuditoriaService,
    NotificacionesService,
    TareasProgramadasService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermisoEscrituraGuard },
    { provide: APP_INTERCEPTOR, useClass: MetricasInterceptor },
  ],
})
export class AppModule implements OnModuleInit {
  constructor(
    private readonly config: ConfigService,
    private readonly colaEnProceso: ColaEnProcesoAdapter,
    private readonly procesarTrabajo: ProcesarTrabajoUseCase,
  ) {}

  /**
   * La cola en proceso necesita saber quién ejecuta los trabajos. Se enlaza
   * aquí y no por inyección directa para no crear una dependencia circular
   * entre la cola y el caso de uso que la usa.
   */
  onModuleInit(): void {
    if (this.config.get<string>('COLA_DRIVER') !== 'cloud_tasks') {
      this.colaEnProceso.registrarEjecutor((trabajo) => this.procesarTrabajo.ejecutar(trabajo));
    }
  }
}

