import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Evaluación documental S3 (DOCUMENTO-TECNICO §7.38). Evoluciona el esquema aislado `contingencia_s3` de «inventario» a
 * «evaluación»: pipeline único descubrir → evaluar → resolver → consolidar.
 *
 *  - ejecuciones: estados/etapas nuevos (se traducen los existentes) y métricas reales (llamadas S3, bytes leídos, OCR…).
 *  - carpetas: `practica_no_disponible` (MD5 válido sin práctica en el histórico; se conserva), método
 *    `md5_source_record_id`, e IDENTIDAD del estudiante: cédula CIFRADA (AES-256-GCM, clave fuera de la base) + HMAC para
 *    búsquedas, nombre cifrado, estado de confianza y documentos de evidencia por ID interno (nunca texto).
 *  - objetos: `estado_proceso` (separado del tipo documental) que reemplaza a `estado_procesamiento`, cola de lectura con
 *    prioridad, resultado de lectura (método, calidad, páginas), datos estructurados NO personales (`datos`), PII cifrada
 *    y HMAC de las identificaciones encontradas. Nunca el texto completo.
 *
 * Sin DELETE para `sipra_app` (se mantiene). Reversión: restaura la forma de la migración 30 (los datos nuevos se pierden).
 */
const ETAPAS = ['descubriendo', 'evaluando', 'resolviendo', 'consolidando'];
const ESTADOS = ['pendiente', ...ETAPAS, 'pausado', 'completado', 'cancelado', 'error'];
const ACTIVOS = ['pendiente', ...ETAPAS, 'pausado', 'error'];
const ETAPAS_V30 = ['contando', 'inventariando', 'vinculando_estudiantes', 'clasificando', 'finalizando'];
const ESTADOS_V30 = ['pendiente', ...ETAPAS_V30, 'pausado', 'completado', 'cancelado', 'error'];
const ACTIVOS_V30 = ['pendiente', ...ETAPAS_V30, 'pausado', 'error'];
const PROCESO = ['descubierto', 'metadata_ok', 'clasificado_nombre', 'pendiente_contenido', 'leyendo', 'texto_extraido', 'ocr', 'evaluado',
  'no_soportado', 'ilegible', 'error'];
const lista = (v: readonly string[]): string => v.map((x) => `'${x}'`).join(', ');
const A_NUEVO: Record<string, string> = { contando: 'descubriendo', inventariando: 'evaluando', vinculando_estudiantes: 'resolviendo', clasificando: 'consolidando', finalizando: 'consolidando' };
const A_V30: Record<string, string> = { descubriendo: 'contando', evaluando: 'inventariando', resolviendo: 'vinculando_estudiantes', consolidando: 'clasificando' };
const traducir = (col: string, mapa: Record<string, string>): string => `CASE ${col} ${Object.entries(mapa).map(([a, b]) => `WHEN '${a}' THEN '${b}'`).join(' ')} ELSE ${col} END`;

export class EvaluacionDocumentalS31756000031000 implements MigrationInterface {
  name = 'EvaluacionDocumentalS31756000031000';

  public async up(q: QueryRunner): Promise<void> {
    // ── ejecuciones ──
    await q.query('DROP INDEX IF EXISTS contingencia_s3.ux_cs3_ejecucion_activa');
    await q.query('ALTER TABLE contingencia_s3.ejecuciones DROP CONSTRAINT ck_cs3_ej_estado, DROP CONSTRAINT ck_cs3_ej_etapa');
    await q.query(`UPDATE contingencia_s3.ejecuciones SET estado = ${traducir('estado', A_NUEVO)}, etapa = ${traducir('etapa', A_NUEVO)}`);
    await q.query(`ALTER TABLE contingencia_s3.ejecuciones
      ADD CONSTRAINT ck_cs3_ej_estado CHECK (estado IN (${lista(ESTADOS)})),
      ADD CONSTRAINT ck_cs3_ej_etapa CHECK (etapa IN (${lista(ETAPAS)})),
      ADD COLUMN listado_terminado        boolean NOT NULL DEFAULT false,
      ADD COLUMN documentos_evaluados     bigint NOT NULL DEFAULT 0,
      ADD COLUMN documentos_contenido     bigint NOT NULL DEFAULT 0,
      ADD COLUMN documentos_ocr           bigint NOT NULL DEFAULT 0,
      ADD COLUMN documentos_no_soportados bigint NOT NULL DEFAULT 0,
      ADD COLUMN documentos_ilegibles     bigint NOT NULL DEFAULT 0,
      ADD COLUMN documentos_error         bigint NOT NULL DEFAULT 0,
      ADD COLUMN bytes_leidos             bigint NOT NULL DEFAULT 0,
      ADD COLUMN llamadas_list            integer NOT NULL DEFAULT 0,
      ADD COLUMN llamadas_head            integer NOT NULL DEFAULT 0,
      ADD COLUMN llamadas_get             bigint NOT NULL DEFAULT 0,
      ADD COLUMN errores_aws              integer NOT NULL DEFAULT 0,
      ADD COLUMN duracion_evaluacion_ms   bigint NOT NULL DEFAULT 0,
      ADD COLUMN carpetas_evaluadas       integer NOT NULL DEFAULT 0,
      ADD COLUMN estudiantes              integer NOT NULL DEFAULT 0,
      ADD COLUMN practicas_relacionadas   integer NOT NULL DEFAULT 0,
      ADD COLUMN practicas_no_disponibles integer NOT NULL DEFAULT 0,
      ADD COLUMN cedulas_exact            integer NOT NULL DEFAULT 0,
      ADD COLUMN cedulas_probable         integer NOT NULL DEFAULT 0,
      ADD COLUMN cedulas_ambiguous        integer NOT NULL DEFAULT 0,
      ADD COLUMN cedulas_unmatched        integer NOT NULL DEFAULT 0,
      ADD COLUMN segundos_evaluacion      numeric(12,1) NOT NULL DEFAULT 0`);
    await q.query(`CREATE UNIQUE INDEX ux_cs3_ejecucion_activa ON contingencia_s3.ejecuciones (bucket) WHERE estado IN (${lista(ACTIVOS)})`);

    // ── carpetas ──
    await q.query(`ALTER TABLE contingencia_s3.carpetas
      DROP CONSTRAINT ck_cs3_carpeta_vinculo, DROP CONSTRAINT ck_cs3_carpeta_metodo, DROP CONSTRAINT ck_cs3_carpeta_confianza,
      ALTER COLUMN vinculo_estado TYPE varchar(24)`);
    await q.query('ALTER TABLE contingencia_s3.objetos ALTER COLUMN practica_vinculo_estado TYPE varchar(24)');
    await q.query(`UPDATE contingencia_s3.carpetas SET vinculo_estado = 'practica_no_disponible', vinculo_metodo = 'md5_source_record_id'
      WHERE vinculo_estado = 'unmatched' AND identificador ~ '^[0-9a-f]{32}$'`);
    await q.query(`UPDATE contingencia_s3.carpetas SET vinculo_metodo = 'md5_source_record_id', vinculo_confianza = 'exact' WHERE vinculo_estado = 'exact'`);
    await q.query(`ALTER TABLE contingencia_s3.carpetas
      ADD CONSTRAINT ck_cs3_carpeta_vinculo CHECK (vinculo_estado IN ('exact', 'probable', 'ambiguous', 'unmatched', 'practica_no_disponible')),
      ADD CONSTRAINT ck_cs3_carpeta_metodo CHECK (vinculo_metodo IS NULL OR vinculo_metodo IN ('md5_source_record_id', 'md5_id_practica_sgp', 'ocr_local', 'manual')),
      ADD CONSTRAINT ck_cs3_carpeta_confianza CHECK (vinculo_confianza IS NULL OR vinculo_confianza IN ('exact', 'alta', 'media', 'baja')),
      ADD COLUMN documentos_evaluados  integer NOT NULL DEFAULT 0,
      ADD COLUMN documentos_error      integer NOT NULL DEFAULT 0,
      ADD COLUMN identidad_estado      varchar(10) NOT NULL DEFAULT 'unmatched',
      ADD COLUMN identidad_metodo      varchar(32) NULL,
      ADD COLUMN identidad_evidencia   text[] NOT NULL DEFAULT '{}',
      ADD COLUMN identidad_objetos     uuid[] NOT NULL DEFAULT '{}',
      ADD COLUMN identidad_resuelta_en timestamptz NULL,
      ADD COLUMN cedula_cifrada        bytea NULL,
      ADD COLUMN cedula_hmac           char(64) NULL,
      ADD COLUMN nombre_cifrado        bytea NULL,
      ADD CONSTRAINT ck_cs3_carpeta_identidad CHECK (identidad_estado IN ('exact', 'probable', 'ambiguous', 'unmatched')),
      ADD CONSTRAINT ck_cs3_carpeta_identidad_metodo CHECK (identidad_metodo IS NULL
        OR identidad_metodo IN ('contenido_documentos', 'otra_practica_del_estudiante', 'fuente_institucional', 'manual')),
      ADD CONSTRAINT ck_cs3_carpeta_cedula CHECK ((cedula_cifrada IS NULL) = (cedula_hmac IS NULL)
        AND (cedula_hmac IS NULL OR cedula_hmac ~ '^[0-9a-f]{64}$')
        AND (identidad_estado IN ('exact', 'probable') OR cedula_cifrada IS NULL))`);
    await q.query('CREATE INDEX ix_cs3_carpetas_cedula ON contingencia_s3.carpetas (cedula_hmac) WHERE cedula_hmac IS NOT NULL');
    await q.query('CREATE INDEX ix_cs3_carpetas_identidad ON contingencia_s3.carpetas (bucket, identidad_estado, identificador)');

    // ── objetos ──
    await q.query(`ALTER TABLE contingencia_s3.objetos
      ADD COLUMN estado_proceso            varchar(20) NOT NULL DEFAULT 'descubierto',
      ADD COLUMN prioridad                 smallint NOT NULL DEFAULT 7,
      ADD COLUMN formato_real              varchar(16) NULL,
      ADD COLUMN lectura_metodo            varchar(16) NULL,
      ADD COLUMN lectura_calidad           varchar(5) NULL,
      ADD COLUMN paginas                   integer NULL,
      ADD COLUMN paginas_leidas            integer NULL,
      ADD COLUMN caracteres                integer NULL,
      ADD COLUMN confianza_ocr             numeric(4,3) NULL,
      ADD COLUMN intentos                  smallint NOT NULL DEFAULT 0,
      ADD COLUMN error_codigo              varchar(60) NULL,
      ADD COLUMN evaluado_en               timestamptz NULL,
      ADD COLUMN duracion_ms               integer NULL,
      ADD COLUMN datos                     jsonb NULL,
      ADD COLUMN pii_cifrada               bytea NULL,
      ADD COLUMN identificaciones_hmac     text[] NOT NULL DEFAULT '{}',
      ADD COLUMN identificacion_titular    boolean NOT NULL DEFAULT false,
      ADD COLUMN identificacion_multiple   boolean NOT NULL DEFAULT false`);
    await q.query(`UPDATE contingencia_s3.objetos SET estado_proceso = CASE estado_procesamiento
        WHEN 'leido' THEN 'evaluado' WHEN 'ilegible' THEN 'ilegible' WHEN 'no_soportado' THEN 'no_soportado' ELSE 'pendiente_contenido' END`);
    await q.query(`ALTER TABLE contingencia_s3.objetos DROP CONSTRAINT ck_cs3_objeto_estado, DROP COLUMN estado_procesamiento,
      ADD CONSTRAINT ck_cs3_objeto_proceso CHECK (estado_proceso IN (${lista(PROCESO)})),
      ADD CONSTRAINT ck_cs3_objeto_prioridad CHECK (prioridad BETWEEN 1 AND 9),
      ADD CONSTRAINT ck_cs3_objeto_lectura CHECK (lectura_metodo IS NULL OR lectura_metodo IN ('texto_nativo', 'ocr', 'docx', 'xlsx', 'pptx', 'texto_plano')),
      ADD CONSTRAINT ck_cs3_objeto_calidad CHECK (lectura_calidad IS NULL OR lectura_calidad IN ('alta', 'media', 'baja')),
      ADD CONSTRAINT ck_cs3_objeto_datos CHECK (datos IS NULL OR jsonb_typeof(datos) = 'object'),
      ADD CONSTRAINT ck_cs3_objeto_practica2 CHECK (practica_vinculo_estado IN ('exact', 'probable', 'ambiguous', 'unmatched', 'practica_no_disponible'))`);
    await q.query('ALTER TABLE contingencia_s3.objetos DROP CONSTRAINT ck_cs3_objeto_practica');
    // Cola de lectura: solo los pendientes, en orden de prioridad (identidad primero).
    await q.query(`CREATE INDEX ix_cs3_objetos_cola ON contingencia_s3.objetos (ultima_ejecucion_id, prioridad, carpeta_id, id)
      WHERE estado_proceso = 'pendiente_contenido'`);
    await q.query(`CREATE INDEX ix_cs3_objetos_errores ON contingencia_s3.objetos (ultima_ejecucion_id) WHERE estado_proceso = 'error'`);
    await q.query(`CREATE INDEX ix_cs3_objetos_identidad ON contingencia_s3.objetos (carpeta_id) WHERE cardinality(identificaciones_hmac) > 0`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP INDEX IF EXISTS contingencia_s3.ix_cs3_objetos_cola, contingencia_s3.ix_cs3_objetos_errores, contingencia_s3.ix_cs3_objetos_identidad');
    await q.query(`ALTER TABLE contingencia_s3.objetos ADD COLUMN estado_procesamiento varchar(16) NOT NULL DEFAULT 'inventariado'`);
    await q.query(`UPDATE contingencia_s3.objetos SET estado_procesamiento = CASE estado_proceso
        WHEN 'evaluado' THEN 'leido' WHEN 'ilegible' THEN 'ilegible' WHEN 'no_soportado' THEN 'no_soportado' ELSE 'inventariado' END,
        practica_vinculo_estado = CASE WHEN practica_vinculo_estado = 'practica_no_disponible' THEN 'unmatched' ELSE practica_vinculo_estado END`);
    await q.query(`ALTER TABLE contingencia_s3.objetos
      DROP CONSTRAINT ck_cs3_objeto_proceso, DROP CONSTRAINT ck_cs3_objeto_prioridad, DROP CONSTRAINT ck_cs3_objeto_lectura,
      DROP CONSTRAINT ck_cs3_objeto_calidad, DROP CONSTRAINT ck_cs3_objeto_datos, DROP CONSTRAINT ck_cs3_objeto_practica2,
      DROP COLUMN estado_proceso, DROP COLUMN prioridad, DROP COLUMN formato_real, DROP COLUMN lectura_metodo, DROP COLUMN lectura_calidad,
      DROP COLUMN paginas, DROP COLUMN paginas_leidas, DROP COLUMN caracteres, DROP COLUMN confianza_ocr, DROP COLUMN intentos,
      DROP COLUMN error_codigo, DROP COLUMN evaluado_en, DROP COLUMN duracion_ms, DROP COLUMN datos, DROP COLUMN pii_cifrada,
      DROP COLUMN identificaciones_hmac, DROP COLUMN identificacion_titular, DROP COLUMN identificacion_multiple,
      ADD CONSTRAINT ck_cs3_objeto_estado CHECK (estado_procesamiento IN ('inventariado', 'cambiado', 'leido', 'ilegible', 'no_soportado')),
      ADD CONSTRAINT ck_cs3_objeto_practica CHECK (practica_vinculo_estado IN ('exact', 'probable', 'ambiguous', 'unmatched'))`);
    await q.query('ALTER TABLE contingencia_s3.objetos ALTER COLUMN practica_vinculo_estado TYPE varchar(10)');

    await q.query('DROP INDEX IF EXISTS contingencia_s3.ix_cs3_carpetas_cedula, contingencia_s3.ix_cs3_carpetas_identidad');
    await q.query(`ALTER TABLE contingencia_s3.carpetas
      DROP CONSTRAINT ck_cs3_carpeta_vinculo, DROP CONSTRAINT ck_cs3_carpeta_metodo, DROP CONSTRAINT ck_cs3_carpeta_confianza,
      DROP CONSTRAINT ck_cs3_carpeta_identidad, DROP CONSTRAINT ck_cs3_carpeta_identidad_metodo, DROP CONSTRAINT ck_cs3_carpeta_cedula,
      DROP COLUMN documentos_evaluados, DROP COLUMN documentos_error, DROP COLUMN identidad_estado, DROP COLUMN identidad_metodo,
      DROP COLUMN identidad_evidencia, DROP COLUMN identidad_objetos, DROP COLUMN identidad_resuelta_en, DROP COLUMN cedula_cifrada,
      DROP COLUMN cedula_hmac, DROP COLUMN nombre_cifrado`);
    await q.query(`UPDATE contingencia_s3.carpetas SET vinculo_estado = 'unmatched' WHERE vinculo_estado = 'practica_no_disponible'`);
    await q.query('ALTER TABLE contingencia_s3.carpetas ALTER COLUMN vinculo_estado TYPE varchar(10)');
    await q.query(`UPDATE contingencia_s3.carpetas SET vinculo_metodo = 'md5_id_practica_sgp' WHERE vinculo_metodo = 'md5_source_record_id'`);
    await q.query(`UPDATE contingencia_s3.carpetas SET vinculo_confianza = 'alta' WHERE vinculo_confianza = 'exact'`);
    await q.query(`ALTER TABLE contingencia_s3.carpetas
      ADD CONSTRAINT ck_cs3_carpeta_vinculo CHECK (vinculo_estado IN ('exact', 'probable', 'ambiguous', 'unmatched')),
      ADD CONSTRAINT ck_cs3_carpeta_metodo CHECK (vinculo_metodo IS NULL OR vinculo_metodo IN ('md5_id_practica_sgp', 'ocr_local', 'manual')),
      ADD CONSTRAINT ck_cs3_carpeta_confianza CHECK (vinculo_confianza IS NULL OR vinculo_confianza IN ('alta', 'media', 'baja'))`);

    await q.query('DROP INDEX IF EXISTS contingencia_s3.ux_cs3_ejecucion_activa');
    await q.query(`ALTER TABLE contingencia_s3.ejecuciones DROP CONSTRAINT ck_cs3_ej_estado, DROP CONSTRAINT ck_cs3_ej_etapa,
      DROP COLUMN listado_terminado, DROP COLUMN documentos_evaluados, DROP COLUMN documentos_contenido, DROP COLUMN documentos_ocr,
      DROP COLUMN documentos_no_soportados, DROP COLUMN documentos_ilegibles, DROP COLUMN documentos_error, DROP COLUMN bytes_leidos,
      DROP COLUMN llamadas_list, DROP COLUMN llamadas_head, DROP COLUMN llamadas_get, DROP COLUMN errores_aws, DROP COLUMN duracion_evaluacion_ms,
      DROP COLUMN carpetas_evaluadas, DROP COLUMN estudiantes, DROP COLUMN practicas_relacionadas, DROP COLUMN practicas_no_disponibles,
      DROP COLUMN cedulas_exact, DROP COLUMN cedulas_probable, DROP COLUMN cedulas_ambiguous, DROP COLUMN cedulas_unmatched,
      DROP COLUMN segundos_evaluacion`);
    await q.query(`UPDATE contingencia_s3.ejecuciones SET estado = ${traducir('estado', A_V30)}, etapa = ${traducir('etapa', A_V30)}`);
    await q.query(`ALTER TABLE contingencia_s3.ejecuciones
      ADD CONSTRAINT ck_cs3_ej_estado CHECK (estado IN (${lista(ESTADOS_V30)})),
      ADD CONSTRAINT ck_cs3_ej_etapa CHECK (etapa IN (${lista(ETAPAS_V30)}))`);
    await q.query(`CREATE UNIQUE INDEX ux_cs3_ejecucion_activa ON contingencia_s3.ejecuciones (bucket) WHERE estado IN (${lista(ACTIVOS_V30)})`);
  }
}
