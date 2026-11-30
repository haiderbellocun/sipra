import { readFileSync } from 'fs';
import { join } from 'path';
import {
  EntradaTrabajadorInvalida, baseEsLocal, exigeListado, interpretarEntrada,
} from '../src/infrastructure/contingencia-s3/entrada-trabajador-s3';

/**
 * Trabajador COMPILADO de la evaluación S3 (Cloud Run Job, §7.40): reglas de entrada. Sin red, sin base, sin AWS.
 * Clave PII sintética (32 bytes fijos); ninguna credencial, ni siquiera de ejemplo.
 */

const ID = '827cd973-3f71-4179-ac7d-ecf5e5e067f7';
const CLAVE_PII_SINTETICA = Buffer.alloc(32, 7).toString('base64');
const LOCAL = { SIPRA_AMBIENTE: 'dev', DB_HOST: 'localhost' };
const TRABAJO = { ...LOCAL, AWS_S3_CONTINGENCIA_ENABLED: 'true', CONTINGENCIA_S3_CLAVE_PII: CLAVE_PII_SINTETICA };
const NUBE = {
  SIPRA_AMBIENTE: 'dev', DB_SOCKET_PATH: '/cloudsql/proyecto:region:instancia', CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA: 'true',
  AWS_S3_CONTINGENCIA_ENABLED: 'true', CONTINGENCIA_S3_CLAVE_PII: CLAVE_PII_SINTETICA,
};
const falla = (argv: string[], env: Record<string, string | undefined>, patron: RegExp): void => {
  expect(() => interpretarEntrada(argv, env)).toThrow(EntradaTrabajadorInvalida);
  expect(() => interpretarEntrada(argv, env)).toThrow(patron);
};

describe('Trabajador compilado de la evaluación S3 · comandos', () => {
  it('acepta solo trabajar, estado, reanudar <id> y pausar <id>', () => {
    expect(interpretarEntrada(['trabajar'], TRABAJO)).toMatchObject({ comando: 'trabajar', trabaja: true, ejecucionId: null });
    expect(interpretarEntrada(['estado'], LOCAL)).toMatchObject({ comando: 'estado', trabaja: false, clavePii: null });
    expect(interpretarEntrada(['reanudar', ID], TRABAJO)).toMatchObject({ comando: 'reanudar', trabaja: true, ejecucionId: ID });
    expect(interpretarEntrada(['pausar', ID], LOCAL)).toMatchObject({ comando: 'pausar', trabaja: false, ejecucionId: ID });
  });

  it('rechaza lo que crea una ejecución o repite el descubrimiento (completo, prueba)', () => {
    falla(['completo'], TRABAJO, /prohibido/);
    falla(['prueba', '20'], TRABAJO, /prohibido/);
  });

  it('cancelar, reintentar y validar quedan solo en la CLI local; un comando desconocido o vacío no arranca', () => {
    for (const c of ['cancelar', 'reintentar', 'validar']) falla([c, ID], TRABAJO, /CLI local/);
    falla(['borrar'], TRABAJO, /no admitido/);
    falla([], TRABAJO, /no admitido/);
  });

  it('reanudar y pausar exigen un UUID; trabajar y estado no admiten argumentos', () => {
    falla(['reanudar'], TRABAJO, /UUID/);
    falla(['pausar', 'no-es-un-uuid'], LOCAL, /UUID/);
    falla(['trabajar', ID], TRABAJO, /argumentos/);
    falla(['reanudar', ID, 'extra'], TRABAJO, /argumentos/);
  });
});

describe('Trabajador compilado de la evaluación S3 · ambiente, base y AWS', () => {
  it('solo dev: qa, pre, prod o sin ambiente no arrancan (ni siquiera para estado)', () => {
    for (const a of ['qa', 'pre', 'prod', undefined]) falla(['estado'], { ...LOCAL, SIPRA_AMBIENTE: a }, /SIPRA_AMBIENTE=dev/);
  });

  it('base local: localhost, 127.0.0.1 o ::1; el socket de Cloud SQL y cualquier otro host son remotos', () => {
    expect(baseEsLocal({})).toBe(true);
    expect(baseEsLocal({ DB_HOST: '127.0.0.1' })).toBe(true);
    expect(baseEsLocal({ DB_URL: 'postgres://u@localhost:5432/b' })).toBe(true);
    expect(baseEsLocal({ DB_HOST: 'localhost', DB_SOCKET_PATH: '/cloudsql/p:r:i' })).toBe(false);
    expect(baseEsLocal({ DB_HOST: '10.0.0.5' })).toBe(false);
    expect(baseEsLocal({ DB_URL: 'postgres://u@db.interna:5432/b' })).toBe(false);
  });

  it('base remota exige CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true; con ella arranca por el socket', () => {
    falla(['trabajar'], { ...NUBE, CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA: undefined }, /CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA/);
    falla(['estado'], { SIPRA_AMBIENTE: 'dev', DB_HOST: 'otra-maquina' }, /CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA/);
    expect(interpretarEntrada(['trabajar'], NUBE)).toMatchObject({ baseRemota: true, trabaja: true, region: 'us-east-1' });
  });

  it('trabajar exige la contingencia encendida y la clave PII de 32 bytes; estado y pausar no', () => {
    falla(['trabajar'], { ...TRABAJO, AWS_S3_CONTINGENCIA_ENABLED: undefined }, /AWS_S3_CONTINGENCIA_ENABLED=true/);
    falla(['trabajar'], { ...TRABAJO, CONTINGENCIA_S3_CLAVE_PII: undefined }, /CONTINGENCIA_S3_CLAVE_PII/);
    falla(['trabajar'], { ...TRABAJO, CONTINGENCIA_S3_CLAVE_PII: Buffer.alloc(16).toString('base64') }, /32 bytes/);
    expect(interpretarEntrada(['estado'], { ...LOCAL, AWS_S3_CONTINGENCIA_ENABLED: 'false' }).clavePii).toBeNull();
  });

  it('sin AWS_PROFILE arranca (credenciales del entorno); perfil y llaves del entorno a la vez no (el SDK ignoraría las llaves)', () => {
    expect(interpretarEntrada(['trabajar'], { ...NUBE, AWS_ACCESS_KEY_ID: 'valor-de-prueba', AWS_SECRET_ACCESS_KEY: 'valor-de-prueba' }).trabaja).toBe(true);
    expect(interpretarEntrada(['trabajar'], { ...TRABAJO, AWS_PROFILE: 'perfil-local' }).trabaja).toBe(true);
    falla(['trabajar'], { ...NUBE, AWS_PROFILE: 'perfil-local', AWS_ACCESS_KEY_ID: 'valor-de-prueba' }, /AWS_PROFILE/);
  });

  it('los mensajes nombran variables, nunca valores', () => {
    try {
      interpretarEntrada(['trabajar'], { ...NUBE, AWS_PROFILE: 'perfil-secreto', AWS_SECRET_ACCESS_KEY: 'valor-que-no-debe-salir', CONTINGENCIA_S3_CLAVE_PII: 'Y29ydGE=' });
      throw new Error('debió fallar');
    } catch (e) {
      expect((e as Error).message).not.toMatch(/perfil-secreto|valor-que-no-debe-salir|Y29ydGE=/);
    }
  });

  it('bucket y prefijo fijos; región validada; concurrencias acotadas', () => {
    falla(['trabajar'], { ...TRABAJO, AWS_S3_NEW_BUCKET: 'otro-bucket' }, /AWS_S3_NEW_BUCKET/);
    falla(['trabajar'], { ...TRABAJO, AWS_S3_NEW_PREFIX: '../' }, /AWS_S3_NEW_PREFIX/);
    falla(['trabajar'], { ...TRABAJO, AWS_S3_REGION: 'cualquiera' }, /AWS_S3_REGION/);
    falla(['trabajar'], { ...TRABAJO, CONTINGENCIA_S3_CONCURRENCIA: '64' }, /CONTINGENCIA_S3_CONCURRENCIA/);
    expect(interpretarEntrada(['trabajar'], { ...TRABAJO, CONTINGENCIA_S3_CONCURRENCIA: '6', CONTINGENCIA_S3_OCR_CONCURRENCIA: '3', CONTINGENCIA_S3_MEMORIA_MAX_MB: '3072' }))
      .toMatchObject({ concurrencia: 6, ocrConcurrencia: 3, memoriaMaxMb: 3072, maxObjetoBytes: 50 * 1048576 });
  });
});

describe('Trabajador compilado de la evaluación S3 · sin listar S3 y sin disco', () => {
  it('continuar solo lo inventariado: una ejecución sin inventario terminado exigiría s3:ListBucket', () => {
    expect(exigeListado(null)).toBe(false);
    expect(exigeListado({ estado: 'evaluando', listadoTerminado: true })).toBe(false);
    expect(exigeListado({ estado: 'pausado', listadoTerminado: true })).toBe(false);
    expect(exigeListado({ estado: 'completado', listadoTerminado: false })).toBe(false);
    for (const estado of ['pendiente', 'descubriendo', 'evaluando', 'pausado', 'error']) expect(exigeListado({ estado, listadoTerminado: false })).toBe(true);
  });

  it('el punto de entrada no lee .env, no fuerza AWS_PROFILE, no escribe al disco y no crea ejecuciones', () => {
    const fuente = readFileSync(join(__dirname, '../src/trabajador-evaluacion-s3.ts'), 'utf8');
    expect(fuente).not.toMatch(/readFileSync|writeFile|createWriteStream|mkdtemp|AWS_PROFILE\s*\?\?=/);
    expect(fuente).not.toMatch(/\.iniciar\(|reintentarErrores|cancelar\(/);
    expect(fuente).toMatch(/opcionesDataSource\(\)/);
  });
});
