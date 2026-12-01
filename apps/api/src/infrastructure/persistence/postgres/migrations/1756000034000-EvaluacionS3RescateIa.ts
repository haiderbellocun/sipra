import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Evaluación documental S3 · IA de RESCATE (DOCUMENTO-TECNICO §7.41). Una tabla NUEVA y aislada,
 * `contingencia_s3.rescates_ia`: un registro por documento con la decisión técnica (omitido con su motivo, en curso,
 * recuperado, parcial, sin datos, fallido, bloqueado), los intentos y llamadas reales al proveedor, el modelo, los
 * tokens, el costo y los nombres de los campos pedidos, recuperados y descartados.
 *
 * NO altera `objetos`, `carpetas`, `ejecuciones` ni `validaciones`: la ejecución en curso no cambia de forma ni de
 * semántica (sus conteos, `llamadas_list` y puntos de control siguen iguales). Los datos recuperados se superponen al
 * VALIDAR (nunca al procesar) y solo si el contenido es el mismo (sha256).
 *
 * Sin valores personales: el número de documento solo como HMAC; los demás campos son fechas o estados canónicos; el
 * NIT solo como conteo. La llave primaria `objeto_id` hace que un documento tenga UN solo rescate (idempotencia: un
 * reinicio no duplica llamadas). Sin DELETE para `sipra_app`. Reversión: elimina la tabla.
 */
const ESTADOS = ['omitido', 'en_curso', 'recuperado', 'parcial', 'sin_datos', 'fallido', 'bloqueado'];
const lista = (v: readonly string[]): string => v.map((x) => `'${x}'`).join(', ');

export class EvaluacionS3RescateIa1756000034000 implements MigrationInterface {
  name = 'EvaluacionS3RescateIa1756000034000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE contingencia_s3.rescates_ia (
        objeto_id             uuid PRIMARY KEY REFERENCES contingencia_s3.objetos (id) ON DELETE RESTRICT,
        ejecucion_id          uuid NOT NULL REFERENCES contingencia_s3.ejecuciones (id) ON DELETE RESTRICT,
        tipo                  varchar(48) NOT NULL,
        estado                varchar(12) NOT NULL,
        motivo                varchar(48) NULL,
        transitorio           boolean NOT NULL DEFAULT false,
        intentos              smallint NOT NULL DEFAULT 0,
        llamadas_ia           smallint NOT NULL DEFAULT 0,
        campos_solicitados    text[] NOT NULL DEFAULT '{}',
        campos_recuperados    text[] NOT NULL DEFAULT '{}',
        campos_descartados    jsonb NOT NULL DEFAULT '[]',
        datos                 jsonb NOT NULL DEFAULT '{}',
        identificaciones_hmac text[] NOT NULL DEFAULT '{}',
        sha256_contenido      char(64) NULL,
        proveedor             varchar(16) NULL,
        modelo                varchar(64) NULL,
        tokens_entrada        integer NOT NULL DEFAULT 0,
        tokens_salida         integer NOT NULL DEFAULT 0,
        costo_usd             numeric(12,6) NOT NULL DEFAULT 0,
        duracion_ms           integer NOT NULL DEFAULT 0,
        error_codigo          varchar(60) NULL,
        version               varchar(20) NULL,
        tomado_en             timestamptz NULL,
        creado_en             timestamptz NOT NULL DEFAULT now(),
        actualizado_en        timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_cs3_rescate_estado CHECK (estado IN (${lista(ESTADOS)})),
        CONSTRAINT ck_cs3_rescate_intentos CHECK (intentos >= 0 AND intentos <= 10 AND llamadas_ia >= 0 AND llamadas_ia <= 10),
        CONSTRAINT ck_cs3_rescate_costo CHECK (costo_usd >= 0 AND tokens_entrada >= 0 AND tokens_salida >= 0),
        CONSTRAINT ck_cs3_rescate_sha CHECK (sha256_contenido IS NULL OR sha256_contenido ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_cs3_rescate_datos CHECK (jsonb_typeof(datos) = 'object' AND jsonb_typeof(campos_descartados) = 'array'),
        CONSTRAINT ck_cs3_rescate_hmac CHECK (identificaciones_hmac <@ ARRAY[]::text[] OR array_to_string(identificaciones_hmac, ',') ~ '^[0-9a-f]{64}(,[0-9a-f]{64})*$')
      )`);
    await q.query('CREATE INDEX ix_cs3_rescates_ejecucion ON contingencia_s3.rescates_ia (ejecucion_id, estado)');
    await q.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sipra_app') THEN
          GRANT SELECT, INSERT, UPDATE ON TABLE contingencia_s3.rescates_ia TO sipra_app;
        END IF;
      END
      $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS contingencia_s3.rescates_ia');
  }
}
