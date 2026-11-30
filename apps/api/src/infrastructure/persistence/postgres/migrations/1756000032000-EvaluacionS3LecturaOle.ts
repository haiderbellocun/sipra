import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Evaluación documental S3 (§7.38): admite el método de lectura `ole_texto` (DOC/XLS/PPT binarios leídos localmente por
 * bytes, sin interpretar el formato). Reversión: los documentos leídos así vuelven a `no_soportado` sin método.
 */
export class EvaluacionS3LecturaOle1756000032000 implements MigrationInterface {
  name = 'EvaluacionS3LecturaOle1756000032000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE contingencia_s3.objetos DROP CONSTRAINT ck_cs3_objeto_lectura,
      ADD CONSTRAINT ck_cs3_objeto_lectura CHECK (lectura_metodo IS NULL OR lectura_metodo IN ('texto_nativo', 'ocr', 'docx', 'xlsx', 'pptx', 'texto_plano', 'ole_texto'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`UPDATE contingencia_s3.objetos SET lectura_metodo = NULL, lectura_calidad = NULL, estado_proceso = 'no_soportado' WHERE lectura_metodo = 'ole_texto'`);
    await q.query(`ALTER TABLE contingencia_s3.objetos DROP CONSTRAINT ck_cs3_objeto_lectura,
      ADD CONSTRAINT ck_cs3_objeto_lectura CHECK (lectura_metodo IS NULL OR lectura_metodo IN ('texto_nativo', 'ocr', 'docx', 'xlsx', 'pptx', 'texto_plano'))`);
  }
}
