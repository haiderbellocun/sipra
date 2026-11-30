import type { ConfiguracionEvaluacionS3 } from '../../application/use-cases/contingencia-s3/evaluacion-s3.use-case';

/** Configuración de la evaluación documental S3 desde las variables ya validadas por `configuracion.ts`. */
export function configuracionEvaluacionS3(get: (clave: string) => unknown): ConfiguracionEvaluacionS3 {
  const cadena = (k: string, defecto: string): string => { const v = get(k); return typeof v === 'string' && v !== '' ? v : defecto; };
  const entero = (k: string, defecto: number): number => { const v = Number(get(k)); return Number.isInteger(v) && v > 0 ? v : defecto; };
  return {
    habilitada: get('AWS_S3_CONTINGENCIA_ENABLED') === true || get('AWS_S3_CONTINGENCIA_ENABLED') === 'true',
    trabajadorEnProceso: get('CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO') === true || get('CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO') === 'true',
    bucket: cadena('AWS_S3_NEW_BUCKET', 'new-docs-practicas'),
    prefijo: cadena('AWS_S3_NEW_PREFIX', 'docs/'),
    tamanoPagina: Math.min(1000, entero('S3_CONTINGENCIA_MAX_KEYS', 1000)),
    loteVinculo: 500,
    lotePropagacion: 500,
    segundosArriendo: 120,
    concurrencia: Math.min(8, entero('CONTINGENCIA_S3_CONCURRENCIA', 4)),
    memoriaMaxMb: entero('CONTINGENCIA_S3_MEMORIA_MAX_MB', 1536),
    maxObjetoBytes: entero('S3_CONTINGENCIA_MAX_OBJECT_MB', 50) * 1048576,
  };
}
