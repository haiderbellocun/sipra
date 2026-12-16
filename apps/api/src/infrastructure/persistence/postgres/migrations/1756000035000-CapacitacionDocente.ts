import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Capacitación docente (DOCUMENTO-TECNICO §12.3). Registro de los grupos de escenarios SINTÉTICOS por docente y de las
 * prácticas de capacitación, para identificarlas (etiqueta y filtro del listado) y restablecerlas sin borrar nada.
 *
 *  - `capacitacion_grupos`: un grupo por docente (número estable 1–899, que entra en los IDs reservados y en el rango
 *    sintético de documentos), con su generación vigente. Restablecer = generación nueva; la anterior queda retirada.
 *  - `capacitacion_practicas`: una fila por práctica sintética (grupo NULL = los 20 escenarios base E01–E20), con su
 *    escenario, generación y si sigue vigente.
 *
 * Solo IDs, códigos y fechas: ningún dato personal. Sin DELETE para `sipra_app` (nada se borra: al restablecer se
 * marca `vigente = false`). Reversión: elimina las dos tablas (las prácticas sintéticas siguen existiendo).
 */
export class CapacitacionDocente1756000035000 implements MigrationInterface {
  name = 'CapacitacionDocente1756000035000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE capacitacion_grupos (
        numero            smallint PRIMARY KEY,
        docente_id        uuid NOT NULL UNIQUE REFERENCES usuarios (id) ON DELETE RESTRICT,
        generacion        smallint NOT NULL DEFAULT 1,
        restablecimientos smallint NOT NULL DEFAULT 0,
        creado_en         timestamptz NOT NULL DEFAULT now(),
        restablecido_en   timestamptz NULL,
        CONSTRAINT ck_capacitacion_grupo_numero CHECK (numero BETWEEN 1 AND 899),
        CONSTRAINT ck_capacitacion_grupo_generacion CHECK (generacion BETWEEN 1 AND 99),
        CONSTRAINT ck_capacitacion_grupo_restablecimientos CHECK (restablecimientos = generacion - 1)
      )`);
    await q.query(`
      CREATE TABLE capacitacion_practicas (
        practica_id  uuid PRIMARY KEY REFERENCES practicas (id) ON DELETE RESTRICT,
        grupo        smallint NULL REFERENCES capacitacion_grupos (numero) ON DELETE RESTRICT,
        generacion   smallint NOT NULL DEFAULT 1,
        escenario    varchar(3) NOT NULL,
        vigente      boolean NOT NULL DEFAULT true,
        creado_en    timestamptz NOT NULL DEFAULT now(),
        retirado_en  timestamptz NULL,
        CONSTRAINT ck_capacitacion_practica_escenario CHECK (escenario ~ '^E(0[1-9]|1[0-9]|20)$'),
        CONSTRAINT ck_capacitacion_practica_retiro CHECK (vigente = (retirado_en IS NULL)),
        CONSTRAINT ck_capacitacion_practica_id CHECK (
          (grupo IS NULL AND practica_id::text LIKE '00000000-0000-4000-8e5c-02%')
          OR (grupo IS NOT NULL AND practica_id::text LIKE '00000000-0000-4' || lpad(grupo::text, 3, '0') || '-a' || lpad(generacion::text, 3, '0') || '-02%'))
      )`);
    // Una sola práctica VIGENTE por grupo y escenario (la base: una por escenario).
    await q.query(`CREATE UNIQUE INDEX ux_capacitacion_vigente ON capacitacion_practicas (coalesce(grupo, 0), escenario) WHERE vigente`);
    await q.query('CREATE INDEX ix_capacitacion_practicas_grupo ON capacitacion_practicas (grupo, vigente)');
    await q.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sipra_app') THEN
          GRANT SELECT, INSERT, UPDATE ON TABLE capacitacion_grupos TO sipra_app;
          GRANT SELECT, INSERT, UPDATE ON TABLE capacitacion_practicas TO sipra_app;
        END IF;
      END
      $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS capacitacion_practicas');
    await q.query('DROP TABLE IF EXISTS capacitacion_grupos');
  }
}
