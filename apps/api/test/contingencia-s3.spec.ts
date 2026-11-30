import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { Readable } from 'stream';
import {
  ErrorContingenciaS3, acotarMaxKeys, hashClaveObjeto, prefijoDeListado, validarClaveContingencia,
} from '../src/domain/contingencia-s3/clave-contingencia';
import {
  ClienteS3SoloLectura, ComandosLecturaS3, ConfiguracionContingenciaS3, LectorContingenciaS3Adapter, configuracionContingenciaS3,
  fabricaClienteS3Real,
} from '../src/infrastructure/adapters/contingencia-s3/lector-contingencia-s3.adapter';
import { validarEntorno } from '../src/infrastructure/config/configuracion';

/**
 * Contingencia documental S3 (SOLO LECTURA). Cliente AWS simulado: ninguna prueba sale a la red. Keys y nombres
 * 100 % sintéticos, con la forma de los reales (carpeta hexadecimal + nombre con tildes, ñ y espacios).
 */

const BASE: Record<string, unknown> = {
  SIPRA_AMBIENTE: 'dev', AUTH_MODO: 'abierto', AUTH_ABIERTO_CONFIRMADO: 'true',
  JWT_SECRETO: 'secreto-de-pruebas-con-al-menos-treinta-y-dos-caracteres', DB_HOST: 'localhost', DB_USER: 'sipra', DB_PASSWORD: 'sipra', DB_NAME: 'sipra',
};
const S3_OK = { AWS_S3_CONTINGENCIA_ENABLED: 'true', AWS_S3_REGION: 'us-east-1', AWS_S3_NEW_BUCKET: 'new-docs-practicas', AWS_S3_NEW_PREFIX: 'docs/' };

const CONFIG: ConfiguracionContingenciaS3 = {
  habilitada: true, region: 'us-east-1', bucket: 'new-docs-practicas', prefijo: 'docs/', maxObjetoBytes: 1024, maxKeys: 1000,
};
// Datos sintéticos con la forma de los reales: nombre, «cédula» ficticia y caracteres Unicode.
const NOMBRE_SINTETICO = 'Pérez Ñandú José';
const CEDULA_SINTETICA = '1000000001';
const CLAVE = `docs/0a1b2c3d4e5f60718293a4b5c6d7e8f9/Certificación EPS ${NOMBRE_SINTETICO} ${CEDULA_SINTETICA}.pdf`;
const CLAVE_NFD = CLAVE.normalize('NFD');

class Comando { constructor(readonly tipo: string, readonly input: Record<string, unknown>) {} }
const COMANDOS = {
  ListObjectsV2Command: class extends Comando { constructor(i: Record<string, unknown>) { super('List', i); } },
  HeadObjectCommand: class extends Comando { constructor(i: Record<string, unknown>) { super('Head', i); } },
  GetObjectCommand: class extends Comando { constructor(i: Record<string, unknown>) { super('Get', i); } },
} as unknown as ComandosLecturaS3;

const errorAws = (name: string, estado: number) => Object.assign(new Error(`${name}: detalle con ${CLAVE}`), { name, $metadata: { httpStatusCode: estado } });

function crear(responder: (c: Comando) => unknown, config: Partial<ConfiguracionContingenciaS3> = {}) {
  const enviados: Comando[] = [];
  const logs: string[] = [];
  let fabricas = 0;
  const cliente: ClienteS3SoloLectura = {
    enviar: async (c) => { enviados.push(c as unknown as Comando); return responder(c as unknown as Comando); },
  };
  const lector = new LectorContingenciaS3Adapter({ ...CONFIG, ...config }, async () => { fabricas += 1; return { cliente, comandos: COMANDOS }; },
    { log: (m) => logs.push(m), warn: (m) => logs.push(m) });
  return { lector, enviados, logs, fabricas: () => fabricas };
}
const leerTodo = async (r: Readable): Promise<Buffer> => { const t: Buffer[] = []; for await (const x of r) t.push(x as Buffer); return Buffer.concat(t); };
const sinPii = (logs: string[]): void => {
  const todo = logs.join('\n');
  for (const prohibido of [CLAVE, CLAVE_NFD, NOMBRE_SINTETICO, CEDULA_SINTETICA, 'Pérez', 'Certificación', '.pdf', 'detalle con']) {
    expect(todo).not.toContain(prohibido);
  }
};

describe('Contingencia S3 · configuración', () => {
  it('apagada de fábrica y sin variables AWS: el arranque no cambia', () => {
    const c = validarEntorno(BASE);
    expect(c.AWS_S3_CONTINGENCIA_ENABLED).toBe(false);
    expect(c.AWS_S3_NEW_PREFIX).toBe('docs/');
    expect(c.S3_CONTINGENCIA_MAX_OBJECT_MB).toBe(50);
  });

  it('habilitada con región, bucket y prefijo válidos arranca; la config del adaptador sale de esas variables', () => {
    const c = validarEntorno({ ...BASE, ...S3_OK, S3_CONTINGENCIA_MAX_OBJECT_MB: '20' });
    const a = configuracionContingenciaS3((k) => (c as unknown as Record<string, unknown>)[k]);
    expect(a).toEqual({ habilitada: true, region: 'us-east-1', bucket: 'new-docs-practicas', prefijo: 'docs/', maxObjetoBytes: 20 * 1024 * 1024, maxKeys: 1000 });
  });

  it('habilitada solo en dev: qa, pre y prod no arrancan con AWS_S3_CONTINGENCIA_ENABLED=true; apagada sí', () => {
    const NUBE = { AUTH_MODO: 'oidc', OIDC_CLIENT_ID: 'cliente', OIDC_CLIENT_SECRET: 'secreto', OIDC_REDIRECT_URI: 'https://sipra.ejemplo/ingreso/callback', AUTH_ABIERTO_CONFIRMADO: 'false', METRICAS_HABILITADAS: 'false' };
    expect(() => validarEntorno({ ...BASE, ...NUBE, ...S3_OK, SIPRA_AMBIENTE: 'qa' })).toThrow(/AWS_S3_CONTINGENCIA_ENABLED=true está prohibido en el ambiente "qa"/);
    for (const amb of ['pre', 'prod']) {
      expect(() => validarEntorno({ ...BASE, ...NUBE, ...S3_OK, SIPRA_AMBIENTE: amb })).toThrow(new RegExp(`AWS_S3_CONTINGENCIA_ENABLED=true está prohibido en el ambiente "${amb}"`));
    }
    expect(validarEntorno({ ...BASE, ...NUBE, SIPRA_AMBIENTE: 'qa', AWS_S3_CONTINGENCIA_ENABLED: 'false' }).AWS_S3_CONTINGENCIA_ENABLED).toBe(false);
  });

  it('habilitada sin región, sin bucket, con otro bucket o con un prefijo peligroso → no arranca', () => {
    expect(() => validarEntorno({ ...BASE, ...S3_OK, AWS_S3_REGION: undefined })).toThrow(/AWS_S3_REGION/);
    expect(() => validarEntorno({ ...BASE, ...S3_OK, AWS_S3_NEW_BUCKET: undefined })).toThrow(/AWS_S3_NEW_BUCKET/);
    expect(() => validarEntorno({ ...BASE, ...S3_OK, AWS_S3_NEW_BUCKET: 'old-docs-practicas' })).toThrow(/AWS_S3_NEW_BUCKET/);
    for (const p of ['', '/', '/docs/', 'docs', '../docs/', 'docs/../', 'do cs/']) {
      expect(() => validarEntorno({ ...BASE, ...S3_OK, AWS_S3_NEW_PREFIX: p })).toThrow(/AWS_S3_NEW_PREFIX/);
    }
    expect(() => validarEntorno({ ...BASE, ...S3_OK, S3_CONTINGENCIA_MAX_OBJECT_MB: '0' })).toThrow(/S3_CONTINGENCIA_MAX_OBJECT_MB/);
  });

  it('deshabilitada: ninguna operación crea cliente ni sale a AWS', async () => {
    const { lector, enviados, fabricas } = crear(() => ({}), { habilitada: false });
    expect(lector.habilitada).toBe(false);
    await expect(lector.listar()).rejects.toMatchObject({ codigo: 'deshabilitada' });
    await expect(lector.metadatos(CLAVE)).rejects.toMatchObject({ codigo: 'deshabilitada' });
    await expect(lector.abrir(CLAVE)).rejects.toMatchObject({ codigo: 'deshabilitada' });
    expect(fabricas()).toBe(0);
    expect(enviados).toHaveLength(0);
  });

  it('el .env.example no declara llaves AWS', () => {
    const ejemplo = readFileSync(join(__dirname, '../../../.env.example'), 'utf8');
    expect(ejemplo).not.toMatch(/^\s*AWS_(ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN)\s*=/m);
    expect(ejemplo).not.toMatch(/AKIA[0-9A-Z]{16}/);
  });
});

describe('Contingencia S3 · prefijo permitido', () => {
  it('acepta keys bajo docs/ (incluidas Unicode) y devuelve la MISMA cadena, sin normalizar', () => {
    expect(validarClaveContingencia('docs/abc123/documento.pdf', 'docs/')).toBe('docs/abc123/documento.pdf');
    expect(validarClaveContingencia(CLAVE, 'docs/')).toBe(CLAVE);
    expect(validarClaveContingencia(CLAVE_NFD, 'docs/')).toBe(CLAVE_NFD);
    expect(CLAVE_NFD).not.toBe(CLAVE);
  });

  it('rechaza todo lo que no empieza EXACTAMENTE por el prefijo o intenta salir de él', () => {
    for (const k of ['index.php', '../otro', 'docs', 'docs/', 'Docs/a.pdf', ' docs/a.pdf', '/docs/a.pdf', 'docsx/a.pdf', 'docs/../index.php',
      'docs/a/../../x', 'docs/./a.pdf', 'docs//a.pdf', 'docs/a\u0000.pdf', 'docs/a\n.pdf', 'otro/docs/a.pdf']) {
      expect(() => validarClaveContingencia(k, 'docs/')).toThrow(ErrorContingenciaS3);
    }
    expect(() => validarClaveContingencia(42, 'docs/')).toThrow(ErrorContingenciaS3);
  });

  it('el error de rechazo no contiene la key, solo su hash', () => {
    const k = `fuera/${NOMBRE_SINTETICO}.pdf`;
    try { validarClaveContingencia(k, 'docs/'); throw new Error('no rechazó'); } catch (e) {
      expect((e as ErrorContingenciaS3).codigo).toBe('clave_fuera_de_prefijo');
      expect((e as Error).message).not.toContain(NOMBRE_SINTETICO);
      expect((e as Error).message).toContain(hashClaveObjeto(k).slice(0, 16));
    }
  });

  it('subprefijo de listado: se suma al permitido y no puede escapar; maxKeys se acota', () => {
    expect(prefijoDeListado('docs/')).toBe('docs/');
    expect(prefijoDeListado('docs/', '0a1b')).toBe('docs/0a1b');
    for (const s of ['../', '/x', 'a/../../', '..']) expect(() => prefijoDeListado('docs/', s)).toThrow(ErrorContingenciaS3);
    expect(acotarMaxKeys(undefined, 1000)).toBe(1000);
    expect(acotarMaxKeys(5000, 1000)).toBe(1000);
    expect(acotarMaxKeys(0, 1000)).toBe(1);
    expect(acotarMaxKeys(3, 1000)).toBe(3);
    expect(acotarMaxKeys(50, 10)).toBe(10);
  });

  it('hashClaveObjeto: SHA-256 de los bytes exactos (NFC y NFD dan hashes distintos)', () => {
    expect(hashClaveObjeto(CLAVE)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashClaveObjeto(CLAVE)).not.toBe(hashClaveObjeto(CLAVE_NFD));
  });
});

describe('Contingencia S3 · operaciones de lectura (cliente simulado)', () => {
  it('ListObjectsV2: siempre bajo docs/, paginación real con token y sin salir del prefijo', async () => {
    const paginas: Record<string, unknown> = {
      inicio: { Contents: [{ Key: CLAVE, Size: 10, ETag: '"e1"', StorageClass: 'STANDARD', LastModified: new Date(0) }], IsTruncated: true, NextContinuationToken: 'tok-2' },
      'tok-2': { Contents: [{ Key: 'docs/f2/b.docx', Size: 5 }, { Key: 'index.php', Size: 1 }], IsTruncated: false },
    };
    const { lector, enviados, logs } = crear((c) => paginas[(c.input.ContinuationToken as string) ?? 'inicio']);
    const p1 = await lector.listar({ maxKeys: 1 });
    expect(enviados[0].input).toEqual({ Bucket: 'new-docs-practicas', Prefix: 'docs/', MaxKeys: 1 });
    expect(p1).toMatchObject({ truncada: true, siguiente: 'tok-2' });
    expect(p1.objetos[0]).toEqual({ clave: CLAVE, claveHash: hashClaveObjeto(CLAVE), tamano: 10, ultimaModificacion: new Date(0), etag: '"e1"', claseAlmacenamiento: 'STANDARD' });
    const p2 = await lector.listar({ token: p1.siguiente!, subprefijo: 'f2' });
    expect(enviados[1].input).toEqual({ Bucket: 'new-docs-practicas', Prefix: 'docs/f2', MaxKeys: 1000, ContinuationToken: 'tok-2' });
    expect(p2.objetos.map((o) => o.clave)).toEqual(['docs/f2/b.docx']); // index.php descartado
    expect(p2).toMatchObject({ truncada: false, siguiente: null });
    await expect(lector.listar({ subprefijo: '../' })).rejects.toMatchObject({ codigo: 'clave_fuera_de_prefijo' });
    expect(enviados).toHaveLength(2);
    sinPii(logs);
  });

  it('HeadObject: metadatos con la key EXACTA (Unicode sin alterar)', async () => {
    const { lector, enviados, logs } = crear(() => ({
      ContentLength: 321, ContentType: 'application/pdf', ETag: '"abc"', LastModified: new Date(1), VersionId: 'v1', Metadata: { origen: 'sgp' },
    }));
    for (const k of [CLAVE, CLAVE_NFD]) {
      const m = await lector.metadatos(k);
      expect(m).toEqual({ claveHash: hashClaveObjeto(k), tamano: 321, tipoContenido: 'application/pdf', ultimaModificacion: new Date(1), etag: '"abc"',
        versionId: 'v1', claseAlmacenamiento: null, metadatos: { origen: 'sgp' } });
    }
    expect(enviados.map((c) => c.input.Key)).toEqual([CLAVE, CLAVE_NFD]);
    expect(enviados.every((c) => c.tipo === 'Head')).toBe(true);
    sinPii(logs);
  });

  it('una key fuera de docs/ se rechaza ANTES de llamar a AWS', async () => {
    const { lector, enviados } = crear(() => ({}));
    for (const k of ['index.php', '../otro', 'docs/../x']) {
      await expect(lector.metadatos(k)).rejects.toMatchObject({ codigo: 'clave_fuera_de_prefijo' });
      await expect(lector.abrir(k)).rejects.toMatchObject({ codigo: 'clave_fuera_de_prefijo' });
      await expect(lector.existe(k)).rejects.toMatchObject({ codigo: 'clave_fuera_de_prefijo' });
    }
    expect(enviados).toHaveLength(0);
  });

  it('objectExists: distingue existe, no existe (404), acceso denegado (403) y error AWS; sin credenciales se propaga', async () => {
    expect((await crear(() => ({ ContentLength: 1 })).lector.existe(CLAVE)).estado).toBe('existe');
    const casos: [Error, unknown][] = [
      [errorAws('NotFound', 404), { estado: 'no_existe' }],
      [errorAws('NoSuchKey', 404), { estado: 'no_existe' }],
      [errorAws('AccessDenied', 403), { estado: 'acceso_denegado', codigoAws: 'AccessDenied' }],
      [errorAws('Forbidden', 403), { estado: 'acceso_denegado', codigoAws: 'Forbidden' }],
      [errorAws('SlowDown', 503), { estado: 'error', codigoAws: 'SlowDown', estadoHttp: 503 }],
      [errorAws('InternalError', 500), { estado: 'error', codigoAws: 'InternalError', estadoHttp: 500 }],
    ];
    for (const [error, esperado] of casos) {
      const { lector, logs } = crear(() => { throw error; });
      expect(await lector.existe(CLAVE)).toEqual(esperado);
      sinPii(logs);
    }
    const sinCred = Object.assign(new Error('Could not load credentials from any providers'), { name: 'CredentialsProviderError' });
    const { lector, logs } = crear(() => { throw sinCred; });
    await expect(lector.existe(CLAVE)).rejects.toMatchObject({ codigo: 'sin_credenciales' });
    expect(logs.join()).toMatch(/resultado=sin_credenciales aws=CredentialsProviderError/);
  });

  it('errores 404/403/sin credenciales en HeadObject y GetObject: códigos propios, sin la key ni el mensaje de AWS', async () => {
    for (const [error, codigo] of [[errorAws('NotFound', 404), 'no_existe'], [errorAws('AccessDenied', 403), 'acceso_denegado'],
      [Object.assign(new Error('x'), { name: 'CredentialsProviderError' }), 'sin_credenciales']] as const) {
      const { lector, logs } = crear(() => { throw error; });
      for (const op of [() => lector.metadatos(CLAVE), () => lector.abrir(CLAVE)]) {
        const e = (await op().then(() => null, (x: unknown) => x)) as ErrorContingenciaS3;
        expect(e).toBeInstanceOf(ErrorContingenciaS3);
        expect(e.codigo).toBe(codigo);
        expect(e.message).not.toContain(NOMBRE_SINTETICO);
        expect(e.message).not.toContain('detalle con');
      }
      sinPii(logs);
    }
  });

  it('GetObject: streaming del contenido, sin escribir a disco; rango opcional', async () => {
    const contenido = Buffer.from('%PDF-1.7 sintético');
    const { lector, enviados, logs } = crear((c) => ({ ContentLength: contenido.length, ContentType: 'application/pdf', Body: Readable.from([contenido]),
      ...(c.input.Range ? { ContentLength: 5 } : {}) }));
    const r = await lector.abrir(CLAVE);
    expect(r.metadatos.tamano).toBe(contenido.length);
    expect(await leerTodo(r.cuerpo)).toEqual(contenido);
    await lector.abrir(CLAVE, { rango: { desde: 0, hasta: 4 } });
    expect(enviados[1].input).toEqual({ Bucket: 'new-docs-practicas', Key: CLAVE, Range: 'bytes=0-4' });
    await expect(lector.abrir(CLAVE, { rango: { desde: 5, hasta: 1 } })).rejects.toBeInstanceOf(ErrorContingenciaS3);
    sinPii(logs);
  });

  it('límite de tamaño: rechaza ANTES de leer si el tamaño declarado lo supera, y corta el flujo si miente', async () => {
    const grande = Readable.from([Buffer.alloc(10)]);
    const { lector, logs } = crear(() => ({ ContentLength: 2048, Body: grande }));
    await expect(lector.abrir(CLAVE)).rejects.toMatchObject({ codigo: 'objeto_demasiado_grande' });
    expect(grande.destroyed).toBe(true);
    await expect(lector.abrir(CLAVE, { rango: { desde: 0, hasta: 4096 } })).rejects.toMatchObject({ codigo: 'objeto_demasiado_grande' });
    // ContentLength ausente / falso: el guardia corta al pasar el límite.
    const mentiroso = crear(() => ({ ContentLength: 10, Body: Readable.from([Buffer.alloc(600), Buffer.alloc(600)]) }));
    const r = await mentiroso.lector.abrir(CLAVE);
    await expect(leerTodo(r.cuerpo)).rejects.toMatchObject({ codigo: 'objeto_demasiado_grande' });
    sinPii([...logs, ...mentiroso.logs]);
  });

  it('logs: bucket, operación, hash, bytes, duración y resultado; nunca key, nombre, cédula ni contenido', async () => {
    const { lector, logs } = crear(() => ({ ContentLength: 3, Body: Readable.from([Buffer.from('abc')]) }));
    await lector.metadatos(CLAVE);
    await leerTodo((await lector.abrir(CLAVE)).cuerpo);
    expect(logs).toHaveLength(2);
    for (const l of logs) {
      expect(l).toMatch(/^op=(HeadObject|GetObject) bucket=new-docs-practicas objeto=[0-9a-f]{16} bytes=3 ms=\d+ resultado=ok$/);
      expect(l).toContain(hashClaveObjeto(CLAVE).slice(0, 16));
    }
    sinPii(logs);
  });
});

describe('Contingencia S3 · solo lectura por construcción', () => {
  const archivos = [
    join(__dirname, '../src/infrastructure/adapters/contingencia-s3/lector-contingencia-s3.adapter.ts'),
    join(__dirname, '../src/domain/ports/out/lector-contingencia-s3.port.ts'),
    join(__dirname, '../src/domain/contingencia-s3/clave-contingencia.ts'),
    ...readdirSync(join(__dirname, '../herramientas')).filter((f) => /contingencia-s3/.test(f)).map((f) => join(__dirname, '../herramientas', f)),
  ];

  it('ningún archivo de la integración referencia comandos o utilidades de escritura de S3', () => {
    const ESCRITURA = /\b(PutObject|DeleteObjects?|CopyObject|UploadPart|CreateMultipartUpload|CompleteMultipartUpload|AbortMultipartUpload|PutObjectAcl|PutObjectTagging|DeleteObjectTagging|PutBucket\w*|DeleteBucket\w*|RestoreObject|@aws-sdk\/lib-storage)\b/;
    expect(archivos.length).toBeGreaterThanOrEqual(4);
    for (const f of archivos) expect(readFileSync(f, 'utf8')).not.toMatch(ESCRITURA);
  });

  it('el cliente real (SDK) rechaza en ejecución todo comando que no sea ListObjectsV2/HeadObject/GetObject, sin red', async () => {
    const { cliente } = await fabricaClienteS3Real('us-east-1');
    class PutObjectFalso { input = { Bucket: 'new-docs-practicas', Key: 'docs/x' }; }
    await expect(cliente.enviar(new PutObjectFalso() as never)).rejects.toThrow(/solo se permiten/);
  });

  it('el puerto expone solo listar, metadatos, existe y abrir', () => {
    const { lector } = crear(() => ({}));
    const metodos = Object.getOwnPropertyNames(Object.getPrototypeOf(lector)).filter((m) => m !== 'constructor' && !['dentroDelPrefijo', 'aMetadatos', 'limitarFlujo', 'operar', 'habilitada'].includes(m));
    expect(metodos.sort()).toEqual(['abrir', 'existe', 'listar', 'metadatos']);
  });
});
