import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Evaluación documental S3 · VALIDACIÓN institucional (DOCUMENTO-TECNICO §7.39). Separa PROCESAR (¿se leyó y entendió?)
 * de VALIDAR (¿cumple las reglas de SIPRA?):
 *  - objetos: el estado de procesamiento `evaluado` pasa a llamarse `procesado`; nueva `validacion_estado` (pendiente,
 *    cumple, no_cumple, requiere_revision, no_aplica, no_evaluable, error) con su resumen de reglas;
 *  - `contingencia_s3.validaciones`: un resultado por documento y regla (versión, fecha contextual y su fuente, detalle en
 *    códigos, documentos de evidencia por ID). Nunca texto del documento ni datos personales;
 *  - ejecuciones: etapa `validando` y métricas de validación;
 *  - corrección de datos: una EPS en la que el afiliado figura como BENEFICIARIO no es evidencia de «titular».
 * Todo dentro del esquema aislado; sin DELETE para `sipra_app`. Reversión: elimina la validación y restaura los nombres.
 */
const ETAPAS = ['descubriendo', 'evaluando', 'resolviendo', 'validando', 'consolidando'];
const ESTADOS = ['pendiente', ...ETAPAS, 'pausado', 'completado', 'cancelado', 'error'];
const ACTIVOS = ['pendiente', ...ETAPAS, 'pausado', 'error'];
const ETAPAS_V31 = ['descubriendo', 'evaluando', 'resolviendo', 'consolidando'];
const ESTADOS_V31 = ['pendiente', ...ETAPAS_V31, 'pausado', 'completado', 'cancelado', 'error'];
const ACTIVOS_V31 = ['pendiente', ...ETAPAS_V31, 'pausado', 'error'];
const PROCESO = ['descubierto', 'metadata_ok', 'clasificado_nombre', 'pendiente_contenido', 'leyendo', 'texto_extraido', 'ocr', 'procesado', 'no_soportado', 'ilegible', 'error'];
const PROCESO_V31 = PROCESO.map((x) => (x === 'procesado' ? 'evaluado' : x));
const VALIDACION = ['pendiente', 'cumple', 'no_cumple', 'requiere_revision', 'no_aplica', 'no_evaluable', 'error'];
const RESULTADOS = ['cumple', 'no_cumple', 'no_aplica', 'no_evaluable', 'requiere_revision'];
const lista = (v: readonly string[]): string => v.map((x) => `'${x}'`).join(', ');

export class EvaluacionS3Validacion1756000033000 implements MigrationInterface {
  name = 'EvaluacionS3Validacion1756000033000';

  public async up(q: QueryRunner): Promise<void> {
    // ── objetos: procesamiento renombrado + validación ──
    await q.query('ALTER TABLE contingencia_s3.objetos DROP CONSTRAINT ck_cs3_objeto_proceso');
    await q.query(`UPDATE contingencia_s3.objetos SET estado_proceso = 'procesado' WHERE estado_proceso = 'evaluado'`);
    await q.query(`ALTER TABLE contingencia_s3.objetos
      ADD CONSTRAINT ck_cs3_objeto_proceso CHECK (estado_proceso IN (${lista(PROCESO)})),
      ADD COLUMN validacion_estado   varchar(20) NOT NULL DEFAULT 'pendiente',
      ADD COLUMN validacion_version  varchar(20) NULL,
      ADD COLUMN validado_en         timestamptz NULL,
      ADD COLUMN reglas_cumplidas    smallint NOT NULL DEFAULT 0,
      ADD COLUMN reglas_incumplidas  smallint NOT NULL DEFAULT 0,
      ADD COLUMN reglas_revision     smallint NOT NULL DEFAULT 0,
      ADD CONSTRAINT ck_cs3_objeto_validacion CHECK (validacion_estado IN (${lista(VALIDACION)}))`);
    await q.query(`CREATE INDEX ix_cs3_objetos_validacion ON contingencia_s3.objetos (ultima_ejecucion_id, validacion_estado)`);
    // Corrección: el afiliado BENEFICIARIO no es titular (su número puede ser el del cotizante).
    await q.query(`UPDATE contingencia_s3.objetos SET identificacion_titular = false
      WHERE tipo_documental = 'certificado_eps' AND datos->>'tipoAfiliado' = 'BENEFICIARIO' AND identificacion_titular`);

    await q.query(`
      CREATE TABLE contingencia_s3.validaciones (
        objeto_id          uuid NOT NULL REFERENCES contingencia_s3.objetos (id) ON DELETE RESTRICT,
        regla_id           varchar(48) NOT NULL,
        regla_version      varchar(20) NOT NULL,
        resultado          varchar(20) NOT NULL,
        central            boolean NOT NULL,
        fecha_contextual   date NULL,
        fuente_fecha       varchar(48) NULL,
        detalle            jsonb NOT NULL DEFAULT '{}',
        evidencia_objetos  uuid[] NOT NULL DEFAULT '{}',
        evaluado_en        timestamptz NOT NULL DEFAULT now(),
        vigente            boolean NOT NULL DEFAULT true,
        PRIMARY KEY (objeto_id, regla_id),
        CONSTRAINT ck_cs3_val_resultado CHECK (resultado IN (${lista(RESULTADOS)})),
        CONSTRAINT ck_cs3_val_detalle CHECK (jsonb_typeof(detalle) = 'object')
      )`);
    await q.query(`CREATE INDEX ix_cs3_validaciones_regla ON contingencia_s3.validaciones (regla_id, resultado) WHERE vigente`);

    // ── ejecuciones: etapa «validando» y métricas ──
    await q.query('DROP INDEX IF EXISTS contingencia_s3.ux_cs3_ejecucion_activa');
    await q.query(`ALTER TABLE contingencia_s3.ejecuciones DROP CONSTRAINT ck_cs3_ej_estado, DROP CONSTRAINT ck_cs3_ej_etapa,
      ADD CONSTRAINT ck_cs3_ej_estado CHECK (estado IN (${lista(ESTADOS)})),
      ADD CONSTRAINT ck_cs3_ej_etapa CHECK (etapa IN (${lista(ETAPAS)})),
      ADD COLUMN validacion_cursor       varchar(255) NULL,
      ADD COLUMN validaciones_terminales bigint NOT NULL DEFAULT 0,
      ADD COLUMN val_cumple              bigint NOT NULL DEFAULT 0,
      ADD COLUMN val_no_cumple           bigint NOT NULL DEFAULT 0,
      ADD COLUMN val_requiere_revision   bigint NOT NULL DEFAULT 0,
      ADD COLUMN val_no_aplica           bigint NOT NULL DEFAULT 0,
      ADD COLUMN val_no_evaluable        bigint NOT NULL DEFAULT 0,
      ADD COLUMN val_error               bigint NOT NULL DEFAULT 0`);
    await q.query(`CREATE UNIQUE INDEX ux_cs3_ejecucion_activa ON contingencia_s3.ejecuciones (bucket) WHERE estado IN (${lista(ACTIVOS)})`);

    await q.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sipra_app') THEN
          GRANT SELECT, INSERT, UPDATE ON TABLE contingencia_s3.validaciones TO sipra_app;
        END IF;
      END
      $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP INDEX IF EXISTS contingencia_s3.ux_cs3_ejecucion_activa');
    await q.query(`UPDATE contingencia_s3.ejecuciones SET estado = CASE WHEN estado = 'validando' THEN 'consolidando' ELSE estado END,
      etapa = CASE WHEN etapa = 'validando' THEN 'consolidando' ELSE etapa END`);
    await q.query(`ALTER TABLE contingencia_s3.ejecuciones DROP CONSTRAINT ck_cs3_ej_estado, DROP CONSTRAINT ck_cs3_ej_etapa,
      DROP COLUMN validacion_cursor, DROP COLUMN validaciones_terminales, DROP COLUMN val_cumple, DROP COLUMN val_no_cumple,
      DROP COLUMN val_requiere_revision, DROP COLUMN val_no_aplica, DROP COLUMN val_no_evaluable, DROP COLUMN val_error,
      ADD CONSTRAINT ck_cs3_ej_estado CHECK (estado IN (${lista(ESTADOS_V31)})),
      ADD CONSTRAINT ck_cs3_ej_etapa CHECK (etapa IN (${lista(ETAPAS_V31)}))`);
    await q.query(`CREATE UNIQUE INDEX ux_cs3_ejecucion_activa ON contingencia_s3.ejecuciones (bucket) WHERE estado IN (${lista(ACTIVOS_V31)})`);
    await q.query('DROP TABLE IF EXISTS contingencia_s3.validaciones');
    await q.query('DROP INDEX IF EXISTS contingencia_s3.ix_cs3_objetos_validacion');
    await q.query(`ALTER TABLE contingencia_s3.objetos DROP CONSTRAINT ck_cs3_objeto_validacion, DROP CONSTRAINT ck_cs3_objeto_proceso,
      DROP COLUMN validacion_estado, DROP COLUMN validacion_version, DROP COLUMN validado_en, DROP COLUMN reglas_cumplidas,
      DROP COLUMN reglas_incumplidas, DROP COLUMN reglas_revision`);
    await q.query(`UPDATE contingencia_s3.objetos SET estado_proceso = 'evaluado' WHERE estado_proceso = 'procesado'`);
    await q.query(`ALTER TABLE contingencia_s3.objetos ADD CONSTRAINT ck_cs3_objeto_proceso CHECK (estado_proceso IN (${lista(PROCESO_V31)}))`);
  }
}
