import { readFileSync } from 'fs';
import { join } from 'path';
import { EvaluacionS3UseCase, SolicitudEvaluacionInvalida } from '../src/application/use-cases/contingencia-s3/evaluacion-s3.use-case';
import { CifradorPiiS3 } from '../src/infrastructure/contingencia-s3/cifrador-pii-s3';
import { CLAVE_ROLES } from '../src/infrastructure/auth/roles.decorator';
import { ContingenciaS3Controller } from '../src/infrastructure/controllers/contingencia-s3.controller';
import { AccionAuditada } from '../src/domain/entities/auditoria.entity';
import { configuracionContenido } from './soporte-evaluacion-s3-memoria';

/**
 * Cédulas en la consulta de la contingencia S3 (incidente de dic. 2026: la API no tenía CONTINGENCIA_S3_CLAVE_PII y
 * la pantalla mostraba «—»). Clave presente, ausente o distinta; enmascaramiento; avisos SIN valores; permisos;
 * auditoría de la consulta individual. Todos los datos son sintéticos.
 */

const CEDULA = '1000000101';
const NOMBRE = 'ESTUDIANTE SINTETICO UNO';
const CARPETA_ID = '00000000-0000-4000-8000-0000000000c1';

const claveJob = CifradorPiiS3.nuevaClave();
const cifradorJob = CifradorPiiS3.desdeBase64(claveJob);

function fila() {
  return {
    id: CARPETA_ID, identificador: 'a'.repeat(32), objetos: 3, documentosEvaluados: 3, errores: 0, vinculoEstado: 'exact', sourceRecordId: '36492',
    identidadEstado: 'exact', studentKey: 'clave-estudiante-sintetica', tipos: [],
    cedulaCifrada: cifradorJob.cifrar(CEDULA), nombreCifrado: cifradorJob.cifrar(NOMBRE),
  };
}

function montar(cifrador: CifradorPiiS3 | null) {
  const avisos: string[] = [];
  const repo = {
    listarCarpetas: jest.fn(async () => ({ filas: [fila(), { ...fila(), id: 'otra', cedulaCifrada: null }], total: 2, pagina: 1, tamano: 25 })),
    detalleCarpeta: jest.fn(async (id: string) => (id === CARPETA_ID ? { ...fila(), vinculoMetodo: null, vinculoEvidencia: [], identidadMetodo: null } : null)),
  };
  const uc = new EvaluacionS3UseCase({} as never, repo as never, null, cifrador, { ...configuracionContenido(), alAvisar: (l) => avisos.push(l) });
  return { uc, avisos, repo };
}

/** Ningún aviso puede llevar la cédula, el nombre, la clave ni bytes cifrados. */
function sinDatosSensibles(lineas: string[]): void {
  const todo = lineas.join('\n');
  expect(todo).not.toContain(CEDULA);
  expect(todo).not.toContain(CEDULA.slice(-4));
  expect(todo).not.toContain(NOMBRE);
  expect(todo).not.toContain(claveJob);
  expect(todo).not.toMatch(/[A-Za-z0-9+/]{24,}={0,2}/); // nada con forma de base64 (clave o cifrado)
}

describe('Contingencia S3 · cédulas en la consulta', () => {
  describe('clave presente (la misma que usó el Job)', () => {
    const { uc, avisos } = montar(CifradorPiiS3.desdeBase64(claveJob));

    it('el listado devuelve la cédula ENMASCARADA, nunca en claro', async () => {
      const r = await uc.carpetas({});
      expect(r.filas[0].cedula).toBe('••••••0101');
      expect(JSON.stringify(r)).not.toContain(CEDULA);
      expect(r.filas[1].cedula).toBeNull(); // carpeta sin cédula: sigue siendo «—»
    });

    it('el detalle también la enmascara y no expone el nombre', async () => {
      const d = await uc.carpeta(CARPETA_ID);
      expect(d?.cedula).toBe('••••••0101');
      expect(d?.tieneNombre).toBe(true);
      expect(JSON.stringify(d)).not.toContain(CEDULA);
      expect(JSON.stringify(d)).not.toContain(NOMBRE);
    });

    it('solo la consulta individual devuelve el valor en claro', async () => {
      await expect(uc.revelarIdentidad(CARPETA_ID)).resolves.toEqual({ estado: 'exact', cedula: CEDULA, nombre: NOMBRE });
    });

    it('el estado informa cedulasDisponibles=true y no hay avisos', async () => {
      const repo = { ultima: async () => null };
      const e = await new EvaluacionS3UseCase({} as never, repo as never, null, CifradorPiiS3.desdeBase64(claveJob), configuracionContenido()).estado();
      expect(e.configuracion.cedulasDisponibles).toBe(true);
      expect(avisos).toEqual([]);
    });
  });

  describe('clave ausente (el incidente)', () => {
    const { uc, avisos } = montar(null);

    it('listado y detalle devuelven null (la UI muestra «sin clave»), sin fallar', async () => {
      expect((await uc.carpetas({})).filas.map((f) => f.cedula)).toEqual([null, null]);
      expect((await uc.carpeta(CARPETA_ID))?.cedula).toBeNull();
    });

    it('la consulta individual y la búsqueda por documento responden sin_clave_pii (503 en el controlador)', async () => {
      await expect(uc.revelarIdentidad(CARPETA_ID)).rejects.toMatchObject({ codigo: 'sin_clave_pii' });
      await expect(uc.carpetas({ documento: CEDULA })).rejects.toMatchObject({ codigo: 'sin_clave_pii' });
    });

    it('el estado informa cedulasDisponibles=false', async () => {
      const repo = { ultima: async () => null };
      const e = await new EvaluacionS3UseCase({} as never, repo as never, null, null, configuracionContenido()).estado();
      expect(e.configuracion.cedulasDisponibles).toBe(false);
      expect(avisos).toEqual([]); // la falta de clave se avisa al arrancar (app.module), no por consulta
    });
  });

  describe('clave incorrecta (distinta de la del Job)', () => {
    const { uc, avisos } = montar(CifradorPiiS3.desdeBase64(CifradorPiiS3.nuevaClave()));

    it('no muestra nada y AVISA con código y conteos (antes el fallo se tragaba en silencio)', async () => {
      avisos.length = 0;
      const r = await uc.carpetas({});
      expect(r.filas.map((f) => f.cedula)).toEqual([null, null]);
      expect(avisos).toEqual(['pii_descifrado_fallido contexto=listado fallidos=1 total=2']);
      expect((await uc.carpeta(CARPETA_ID))?.cedula).toBeNull();
      expect(avisos[1]).toBe('pii_descifrado_fallido contexto=detalle fallidos=1 total=1');
      sinDatosSensibles(avisos);
    });

    it('la consulta individual responde pii_no_descifrable, sin el error crudo del cifrado', async () => {
      avisos.length = 0;
      const e = await uc.revelarIdentidad(CARPETA_ID).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(SolicitudEvaluacionInvalida);
      expect((e as SolicitudEvaluacionInvalida).codigo).toBe('pii_no_descifrable');
      expect((e as Error).message).not.toMatch(/auth|tag|decipher/i);
      expect(avisos).toEqual(['pii_descifrado_fallido contexto=consulta_individual fallidos=1 total=1']);
      sinDatosSensibles(avisos);
    });
  });

  describe('permisos y auditoría', () => {
    it('listado, detalle, búsqueda por documento e identidad exigen el rol administrador', () => {
      const proto = ContingenciaS3Controller.prototype as unknown as Record<string, object>;
      for (const r of ['carpetas', 'buscarPorDocumento', 'carpeta', 'identidad']) {
        expect(Reflect.getMetadata(CLAVE_ROLES, proto[r])).toEqual(['administrador']);
      }
    });

    function controlador(uc: EvaluacionS3UseCase) {
      const registrar = jest.fn(async () => undefined);
      const c = new ContingenciaS3Controller(uc, {} as never, { registrar } as never);
      return { c, registrar };
    }
    const actor = { id: 'usuario-sintetico', rol: 'administrador' } as never;

    it('la consulta individual se AUDITA con estado y disponibilidad, nunca con el valor', async () => {
      const { c, registrar } = controlador(montar(CifradorPiiS3.desdeBase64(claveJob)).uc);
      await expect(c.identidad(CARPETA_ID, actor)).resolves.toMatchObject({ cedula: CEDULA });
      expect(registrar).toHaveBeenCalledTimes(1);
      expect(registrar).toHaveBeenCalledWith(actor, AccionAuditada.CEDULA_CONTINGENCIA_CONSULTADA, 'contingencia_s3_carpeta', CARPETA_ID, { estado: 'exact', disponible: true });
      expect(JSON.stringify(registrar.mock.calls)).not.toContain(CEDULA);
      expect(JSON.stringify(registrar.mock.calls)).not.toContain(NOMBRE);
    });

    it('sin clave o con clave incorrecta responde 503 y no entrega nada', async () => {
      for (const cif of [null, CifradorPiiS3.desdeBase64(CifradorPiiS3.nuevaClave())]) {
        const { c, registrar } = controlador(montar(cif).uc);
        await expect(c.identidad(CARPETA_ID, actor)).rejects.toMatchObject({ status: 503 });
        expect(registrar).not.toHaveBeenCalled();
      }
    });

    it('el aviso de arranque sin clave solo nombra la variable', () => {
      const s = readFileSync(join(__dirname, '..', 'src/infrastructure/modules/app.module.ts'), 'utf8');
      expect(s).toMatch(/cedulas_no_disponibles: CONTINGENCIA_S3_CLAVE_PII no está configurada/);
      expect(s).toMatch(/alAvisar: \(linea: string\) => registro\.warn\(linea\)/);
    });
  });

  describe('despliegue (regresión del incidente)', () => {
    const guion = readFileSync(join(__dirname, '..', '..', '..', 'infra/gcp/desplegar-local.cmd'), 'utf8');
    const etapaApi = guion.slice(guion.indexOf('\n:api'), guion.indexOf('✓ %SERVICIO_API% desplegado'));

    it('la etapa api monta la clave PII del MISMO secreto que el Job, y comprueba que exista', () => {
      expect(etapaApi).toMatch(/--set-secrets=[^\r\n]*CONTINGENCIA_S3_CLAVE_PII=%SECRETO_CLAVE_PII%:latest/);
      expect(etapaApi).toMatch(/for %%s in \([^)]*%SECRETO_CLAVE_PII%[^)]*\) do \(\r?\n\s*call :existe_secreto/);
      expect(guion).toMatch(/set "?SECRETO_CLAVE_PII=sipra-contingencia-s3-pii"?/);
    });

    it('la API sigue sin AWS: contingencia apagada y sin llaves AWS', () => {
      expect(etapaApi).toContain('AWS_S3_CONTINGENCIA_ENABLED=false');
      expect(etapaApi).not.toMatch(/AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY/);
    });
  });
});
