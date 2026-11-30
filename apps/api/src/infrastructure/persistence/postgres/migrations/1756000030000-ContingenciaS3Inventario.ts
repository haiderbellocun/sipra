import { MigrationInterface, QueryRunner } from 'typeorm';

// Valores CONGELADOS en la migración (no se importan del dominio: una migración no cambia si el código evoluciona).
const ETAPAS = ['contando', 'inventariando', 'vinculando_estudiantes', 'clasificando', 'finalizando'];
const ESTADOS = ['pendiente', ...ETAPAS, 'pausado', 'completado', 'cancelado', 'error'];
const ACTIVOS = ['pendiente', ...ETAPAS, 'pausado', 'error'];
const CATALOGO: [string, string, string | null][] = [
  ['certificado_eps', 'Certificado de afiliación a EPS', 'certificado_eps'],
  ['certificado_arl', 'Certificado o constancia de ARL', 'certificado_arl'],
  ['certificado_laboral', 'Certificado laboral', 'certificacion_laboral'],
  ['certificado_laboral_funciones', 'Certificado laboral con funciones', 'certificado_laboral_funciones'],
  ['contrato_laboral', 'Contrato laboral', 'contrato_laboral'],
  ['contrato_aprendizaje', 'Contrato de aprendizaje', 'contrato_aprendizaje'],
  ['rut_natural', 'RUT persona natural', 'rut_natural'],
  ['rut_juridico', 'RUT persona jurídica', 'rut_juridico'],
  ['rut', 'RUT (tipo de persona no determinado)', null],
  ['camara_comercio', 'Certificado de Cámara de Comercio', 'camara_comercio'],
  ['acta_inicio', 'Acta de iniciación', 'acta_inicio'],
  ['manual_funciones', 'Manual de funciones', null],
  ['evaluacion_desempeno', 'Evaluación de desempeño', null],
  ['formato_seguimiento', 'Formato de seguimiento', null],
  ['formato_seguimiento_final', 'Formato de seguimiento final', 'formato_seguimiento_final'],
  ['plan_mejoramiento', 'Plan de mejoramiento', 'plan_mejoramiento'],
  ['propuesta_plan_mejoramiento', 'Propuesta de plan de mejoramiento', null],
  ['avance_plan_mejoramiento', 'Avance del plan de mejoramiento', 'avance_plan_mejoramiento'],
  ['documento_final_plan_mejoramiento', 'Documento final del plan de mejoramiento', null],
  ['formato_finalizacion', 'Formato de finalización', null],
  ['carta_finalizacion', 'Carta de finalización', 'carta_finalizacion'],
  ['plan_practica', 'Plan de práctica', null],
  ['plantilla_profesional', 'Plantilla profesional', null],
  ['planilla_aportes', 'Planilla de aportes', 'planilla_aportes'],
  ['documento_identidad', 'Documento de identidad', 'cedula'],
  ['hoja_vida', 'Hoja de vida', null],
  ['otro', 'Otro documento (reconocido, no modelado)', null],
  ['no_determinado', 'No determinado', null],
];

/**
 * Contingencia documental del SGP en S3 · inventario persistente (DOCUMENTO-TECNICO §7.38).
 *
 * Esquema DEDICADO `contingencia_s3`, aislado de la operación (`public`) y del histórico importado (`historico`): no hay
 * llaves foráneas hacia ellos. El vínculo con la práctica histórica es por clave natural (`source_system`,
 * `source_record_id`) y el estudiante se guarda como la MISMA clave seudónima HMAC del histórico (`student_key`); no
 * se guarda ninguna cédula en claro. La key de S3 sí se guarda exacta: es necesaria para volver a leer el objeto.
 *
 * Idempotencia: una carpeta por (bucket, identificador) y un objeto por (bucket, SHA-256 de la key). Una sola ejecución
 * activa por bucket (índice único parcial). Nada se borra: lo que deja de verse se MARCA tras una reconciliación completa.
 *
 * Mínimo privilegio (`sipra_app`): USAGE del esquema, SELECT del catálogo y SELECT/INSERT/UPDATE del inventario. Sin
 * DELETE. Reversión: elimina el esquema completo (no contiene datos de ninguna otra parte del sistema).
 */
export class ContingenciaS3Inventario1756000030000 implements MigrationInterface {
  name = 'ContingenciaS3Inventario1756000030000';

  public async up(q: QueryRunner): Promise<void> {
    const lista = (v: readonly string[]): string => v.map((x) => `'${x}'`).join(', ');
    await q.query('CREATE SCHEMA IF NOT EXISTS contingencia_s3');

    await q.query(`
      CREATE TABLE contingencia_s3.cat_tipos_documentales (
        codigo      varchar(48) PRIMARY KEY,
        nombre      varchar(120) NOT NULL,
        tipo_sipra  varchar(48) NULL,
        activo      boolean NOT NULL DEFAULT true,
        CONSTRAINT ck_cs3_tipo_codigo CHECK (codigo ~ '^[a-z][a-z0-9_]{1,47}$')
      )`);
    for (const [codigo, nombre, tipoSipra] of CATALOGO) {
      await q.query('INSERT INTO contingencia_s3.cat_tipos_documentales (codigo, nombre, tipo_sipra) VALUES ($1, $2, $3)', [codigo, nombre, tipoSipra]);
    }

    await q.query(`
      CREATE TABLE contingencia_s3.ejecuciones (
        id                      uuid PRIMARY KEY,
        bucket                  varchar(63) NOT NULL,
        prefijo                 varchar(255) NOT NULL,
        alcance                 varchar(10) NOT NULL,
        limite_carpetas         integer NULL,
        estado                  varchar(24) NOT NULL,
        etapa                   varchar(24) NOT NULL,
        solicitado_por          uuid NULL,
        creado_en               timestamptz NOT NULL DEFAULT now(),
        iniciado_en             timestamptz NULL,
        actualizado_en          timestamptz NOT NULL DEFAULT now(),
        finalizado_en           timestamptz NULL,
        pausa_solicitada        boolean NOT NULL DEFAULT false,
        cancelacion_solicitada  boolean NOT NULL DEFAULT false,
        lease_dueno             varchar(64) NULL,
        lease_hasta             timestamptz NULL,
        total_objetos           bigint NULL,
        total_bytes             bigint NULL,
        objetos_contados        bigint NOT NULL DEFAULT 0,
        bytes_contados          bigint NOT NULL DEFAULT 0,
        paginas_contadas        integer NOT NULL DEFAULT 0,
        carpetas_contadas       integer NOT NULL DEFAULT 0,
        conteo_token            text NULL,
        conteo_ultima_clave     text NULL,
        conteo_ultima_carpeta   varchar(255) NULL,
        carpeta_limite          varchar(255) NULL,
        objetos_procesados      bigint NOT NULL DEFAULT 0,
        bytes_procesados        bigint NOT NULL DEFAULT 0,
        paginas_procesadas      integer NOT NULL DEFAULT 0,
        inventario_token        text NULL,
        inventario_ultima_clave text NULL,
        carpetas                integer NOT NULL DEFAULT 0,
        vinculo_cursor          varchar(255) NULL,
        clasificacion_cursor    uuid NULL,
        documentos_clasificados bigint NOT NULL DEFAULT 0,
        no_determinados         bigint NOT NULL DEFAULT 0,
        vinculos_exact          integer NOT NULL DEFAULT 0,
        vinculos_probable       integer NOT NULL DEFAULT 0,
        vinculos_ambiguous      integer NOT NULL DEFAULT 0,
        vinculos_unmatched      integer NOT NULL DEFAULT 0,
        errores                 integer NOT NULL DEFAULT 0,
        segundos_activos        numeric(12,1) NOT NULL DEFAULT 0,
        segundos_etapa          numeric(12,1) NOT NULL DEFAULT 0,
        objetos_por_minuto      numeric(12,1) NULL,
        mensaje                 varchar(300) NULL,
        error_codigo            varchar(60) NULL,
        CONSTRAINT ck_cs3_ej_alcance CHECK (alcance IN ('prueba', 'completo')),
        CONSTRAINT ck_cs3_ej_limite CHECK ((alcance = 'prueba') = (limite_carpetas IS NOT NULL)
          AND (limite_carpetas IS NULL OR limite_carpetas BETWEEN 1 AND 1000)),
        CONSTRAINT ck_cs3_ej_estado CHECK (estado IN (${lista(ESTADOS)})),
        CONSTRAINT ck_cs3_ej_etapa CHECK (etapa IN (${lista(ETAPAS)})),
        CONSTRAINT ck_cs3_ej_fin CHECK ((estado IN ('completado', 'cancelado')) = (finalizado_en IS NOT NULL)),
        CONSTRAINT ck_cs3_ej_conteos CHECK (objetos_contados >= 0 AND objetos_procesados >= 0 AND errores >= 0)
      )`);
    await q.query(`CREATE UNIQUE INDEX ux_cs3_ejecucion_activa ON contingencia_s3.ejecuciones (bucket) WHERE estado IN (${lista(ACTIVOS)})`);
    await q.query('CREATE INDEX ix_cs3_ejecuciones_recientes ON contingencia_s3.ejecuciones (bucket, creado_en DESC)');

    await q.query(`
      CREATE TABLE contingencia_s3.carpetas (
        id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket               varchar(63) NOT NULL,
        identificador        varchar(255) NOT NULL,
        prefijo              text NOT NULL,
        prefijo_hash         char(64) NOT NULL,
        objetos              integer NOT NULL DEFAULT 0,
        bytes                bigint NOT NULL DEFAULT 0,
        fecha_min            timestamptz NULL,
        fecha_max            timestamptz NULL,
        id_practica_sgp      integer NULL,
        source_system        varchar(20) NULL,
        source_record_id     varchar(40) NULL,
        student_key          char(64) NULL,
        hmac_key_version     varchar(10) NULL,
        vinculo_estado       varchar(10) NOT NULL DEFAULT 'unmatched',
        vinculo_metodo       varchar(24) NULL,
        vinculo_confianza    varchar(5) NULL,
        vinculo_evidencia    text[] NOT NULL DEFAULT '{}',
        vinculo_resuelto_en  timestamptz NULL,
        primera_vez_en       timestamptz NOT NULL DEFAULT now(),
        ultima_vez_en        timestamptz NOT NULL DEFAULT now(),
        ultima_ejecucion_id  uuid NULL REFERENCES contingencia_s3.ejecuciones (id) ON DELETE RESTRICT,
        no_observada         boolean NOT NULL DEFAULT false,
        CONSTRAINT ux_cs3_carpeta UNIQUE (bucket, identificador),
        CONSTRAINT ck_cs3_carpeta_hash CHECK (prefijo_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_cs3_carpeta_vinculo CHECK (vinculo_estado IN ('exact', 'probable', 'ambiguous', 'unmatched')),
        CONSTRAINT ck_cs3_carpeta_metodo CHECK (vinculo_metodo IS NULL OR vinculo_metodo IN ('md5_id_practica_sgp', 'ocr_local', 'manual')),
        CONSTRAINT ck_cs3_carpeta_confianza CHECK (vinculo_confianza IS NULL OR vinculo_confianza IN ('alta', 'media', 'baja')),
        CONSTRAINT ck_cs3_carpeta_student_key CHECK (student_key IS NULL OR student_key ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_cs3_carpeta_exacta CHECK (vinculo_estado <> 'exact'
          OR (student_key IS NOT NULL AND source_record_id IS NOT NULL AND vinculo_metodo IS NOT NULL AND hmac_key_version IS NOT NULL)),
        CONSTRAINT ck_cs3_carpeta_agregados CHECK (objetos >= 0 AND bytes >= 0)
      )`);
    await q.query('CREATE INDEX ix_cs3_carpetas_ejecucion ON contingencia_s3.carpetas (ultima_ejecucion_id, identificador)');
    await q.query('CREATE INDEX ix_cs3_carpetas_vinculo ON contingencia_s3.carpetas (bucket, vinculo_estado, identificador)');
    await q.query('CREATE INDEX ix_cs3_carpetas_estudiante ON contingencia_s3.carpetas (student_key) WHERE student_key IS NOT NULL');
    await q.query('CREATE INDEX ix_cs3_carpetas_practica ON contingencia_s3.carpetas (source_system, source_record_id) WHERE source_record_id IS NOT NULL');

    await q.query(`
      CREATE TABLE contingencia_s3.objetos (
        id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        carpeta_id               uuid NOT NULL REFERENCES contingencia_s3.carpetas (id) ON DELETE RESTRICT,
        bucket                   varchar(63) NOT NULL,
        clave                    text NOT NULL,
        clave_hash               char(64) NOT NULL,
        nombre                   text NOT NULL,
        extension                varchar(16) NULL,
        tamano                   bigint NOT NULL,
        etag                     varchar(80) NULL,
        ultima_modificacion      timestamptz NULL,
        clase_almacenamiento     varchar(32) NULL,
        mime                     varchar(120) NULL,
        tipo_documental          varchar(48) NOT NULL REFERENCES contingencia_s3.cat_tipos_documentales (codigo),
        clasificacion_metodo     varchar(20) NOT NULL,
        clasificacion_confianza  varchar(5) NOT NULL,
        clasificacion_evidencia  text[] NOT NULL DEFAULT '{}',
        clasificador_version     varchar(20) NOT NULL,
        estado_procesamiento     varchar(16) NOT NULL DEFAULT 'inventariado',
        sha256_contenido         char(64) NULL,
        practica_vinculo_estado  varchar(10) NOT NULL DEFAULT 'unmatched',
        practica_source_record_id varchar(40) NULL,
        inventariado_en          timestamptz NOT NULL DEFAULT now(),
        primera_vez_en           timestamptz NOT NULL DEFAULT now(),
        ultima_vez_en            timestamptz NOT NULL DEFAULT now(),
        metadata_cambiada_en     timestamptz NULL,
        ultima_ejecucion_id      uuid NULL REFERENCES contingencia_s3.ejecuciones (id) ON DELETE RESTRICT,
        no_observado             boolean NOT NULL DEFAULT false,
        CONSTRAINT ux_cs3_objeto UNIQUE (bucket, clave_hash),
        CONSTRAINT ck_cs3_objeto_hash CHECK (clave_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_cs3_objeto_sha CHECK (sha256_contenido IS NULL OR sha256_contenido ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_cs3_objeto_tamano CHECK (tamano >= 0),
        CONSTRAINT ck_cs3_objeto_metodo CHECK (clasificacion_metodo IN ('filename', 'metadata', 'contenido_nativo', 'ocr_local', 'manual')),
        CONSTRAINT ck_cs3_objeto_confianza CHECK (clasificacion_confianza IN ('alta', 'media', 'baja')),
        CONSTRAINT ck_cs3_objeto_estado CHECK (estado_procesamiento IN ('inventariado', 'cambiado', 'leido', 'ilegible', 'no_soportado')),
        CONSTRAINT ck_cs3_objeto_practica CHECK (practica_vinculo_estado IN ('exact', 'probable', 'ambiguous', 'unmatched'))
      )`);
    await q.query('CREATE INDEX ix_cs3_objetos_carpeta ON contingencia_s3.objetos (carpeta_id, clave_hash)');
    await q.query('CREATE INDEX ix_cs3_objetos_ejecucion ON contingencia_s3.objetos (ultima_ejecucion_id)');
    await q.query('CREATE INDEX ix_cs3_objetos_tipo ON contingencia_s3.objetos (tipo_documental)');

    await q.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sipra_app') THEN
          GRANT USAGE ON SCHEMA contingencia_s3 TO sipra_app;
          GRANT SELECT ON TABLE contingencia_s3.cat_tipos_documentales TO sipra_app;
          GRANT SELECT, INSERT, UPDATE ON TABLE contingencia_s3.ejecuciones, contingencia_s3.carpetas, contingencia_s3.objetos TO sipra_app;
        END IF;
      END
      $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP SCHEMA IF EXISTS contingencia_s3 CASCADE');
  }
}
