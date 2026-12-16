import 'reflect-metadata';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JwtAuthGuard } from '../src/infrastructure/auth/jwt-auth.guard';
import { PermisoEscrituraGuard } from '../src/infrastructure/auth/permiso-escritura.guard';
import {
  Autenticado, CLAVE_AUTENTICADO, CLAVE_PUBLICO, CLAVE_ROLES, Publico, Roles,
} from '../src/infrastructure/auth/roles.decorator';
import { RolesGuard } from '../src/infrastructure/auth/roles.guard';
import { Rol } from '../src/domain/value-objects/rol.vo';
import { actorDe } from './soporte-autorizacion';

/**
 * Política de acceso de TODAS las rutas. Si alguien agrega un endpoint y olvida
 * declarar su política, esta prueba falla (y, además, el guard lo rechaza en
 * ejecución): olvidar `@Roles` ya no deja la ruta abierta a cualquier sesión.
 */

interface Ruta {
  clave: string;
  controlador: string;
  metodo: string;
  verbo: string;
  ruta: string;
  roles: Rol[] | undefined;
  publico: boolean;
  autenticado: boolean;
}

const VERBOS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];
const DIRECTORIO = join(__dirname, '..', 'src', 'infrastructure', 'controllers');

async function descubrirRutas(): Promise<Ruta[]> {
  const rutas: Ruta[] = [];
  for (const archivo of readdirSync(DIRECTORIO).filter((f) => f.endsWith('.controller.ts'))) {
    const modulo = (await import(join(DIRECTORIO, archivo))) as Record<string, unknown>;
    for (const exportado of Object.values(modulo)) {
      if (typeof exportado !== 'function') continue;
      const clase = exportado as { name: string; prototype: Record<string, unknown> };
      const base = Reflect.getMetadata('path', clase) as string | undefined;
      if (base === undefined) continue; // no es un controlador

      for (const metodo of Object.getOwnPropertyNames(clase.prototype)) {
        const manejador = clase.prototype[metodo];
        if (typeof manejador !== 'function') continue;
        const verbo = Reflect.getMetadata('method', manejador) as number | undefined;
        if (verbo === undefined) continue;
        const propio = Reflect.getMetadata('path', manejador) as string;

        const meta = <T>(clave: string): T | undefined =>
          (Reflect.getMetadata(clave, manejador) ?? Reflect.getMetadata(clave, clase)) as T | undefined;
        rutas.push({
          clave: `${clase.name}.${metodo}`,
          controlador: clase.name,
          metodo,
          verbo: VERBOS[verbo],
          ruta: `/${[base, propio].filter((p) => p && p !== '/').join('/')}`,
          roles: meta<Rol[]>(CLAVE_ROLES),
          publico: meta<boolean>(CLAVE_PUBLICO) === true,
          autenticado: meta<boolean>(CLAVE_AUTENTICADO) === true,
        });
      }
    }
  }
  return rutas;
}

let RUTAS: Ruta[] = [];
beforeAll(async () => {
  RUTAS = await descubrirRutas();
});

describe('Política de acceso · cobertura de rutas', () => {
  it('descubre las rutas de todos los controladores (no es una prueba vacía)', () => {
    expect(RUTAS.length).toBeGreaterThan(80);
    expect(new Set(RUTAS.map((r) => r.controlador)).size).toBeGreaterThanOrEqual(19);
  });

  it('toda ruta declara explícitamente @Publico, @Autenticado o @Roles', () => {
    const sinPolitica = RUTAS
      .filter((r) => !r.publico && !r.autenticado && !(r.roles && r.roles.length > 0))
      .map((r) => `${r.verbo} ${r.ruta}  (${r.clave})`);
    expect(sinPolitica).toEqual([]);
  });

  it('ninguna ruta declara roles vacíos', () => {
    expect(RUTAS.filter((r) => r.roles && r.roles.length === 0).map((r) => r.clave)).toEqual([]);
  });

  it('las rutas públicas son exactamente las conocidas: una nueva exige decidirlo aquí', () => {
    const publicas = RUTAS.filter((r) => r.publico).map((r) => `${r.verbo} ${r.ruta}`).sort();
    expect(publicas).toEqual([
      'GET /auth/modo',
      'GET /auth/oidc/inicio',
      'GET /auth/perfiles',
      'GET /documentos/descarga',
      'GET /metrics',
      'GET /salud',
      'POST /auth/ingresar',
      'POST /auth/oidc/callback',
      'POST /empresas/nit/verificar',
      'POST /empresas/solicitudes',
      'POST /trabajos/procesar',
      // Carta de presentación digital: verificación pública por referencia (datos mínimos; el QR apunta aquí).
      'GET /verificacion-cartas/:referencia',
      // Consulta y descarga PÚBLICAS de la carta vigente por identificación (requerimiento funcional; con límite por IP
      // y token firmado de 10 minutos para descargar).
      'POST /cartas-presentacion/publica/consultar',
      'GET /cartas-presentacion/publica/descargar',
    ].sort());
  });
});

describe('Política de acceso · rutas sensibles', () => {
  const rolesDe = (clave: string): Rol[] | undefined => RUTAS.find((r) => r.clave === clave)?.roles;
  const ordenados = (r: Rol[] | undefined): Rol[] => [...(r ?? [])].sort();

  it('empresas: bandeja y detalle solo para administración, coordinación, extensión y la propia empresa', () => {
    const esperados = [Rol.ADMINISTRADOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.EMPRESA, Rol.EXTENSION].sort();
    expect(ordenados(rolesDe('EmpresasController.listar'))).toEqual(esperados);
    expect(ordenados(rolesDe('EmpresasController.obtener'))).toEqual(esperados);
  });

  it('documentos: consulta para estudiante, docente, auxiliar, coordinación, director (lectura) y administración; empresa y extensión fuera', () => {
    const esperados = [Rol.ADMINISTRADOR, Rol.AUXILIAR, Rol.COORDINADOR, Rol.ANALISTA, Rol.DIRECTOR, Rol.ESTUDIANTE, Rol.TUTOR].sort();
    expect(ordenados(rolesDe('DocumentosController.listar'))).toEqual(esperados);
    expect(ordenados(rolesDe('DocumentosController.enlace'))).toEqual(esperados);
  });

  it('documentos: cargar solo estudiante, docente, coordinación y administración', () => {
    expect(ordenados(rolesDe('DocumentosController.cargar')))
      .toEqual([Rol.ADMINISTRADOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.ESTUDIANTE, Rol.TUTOR].sort());
  });

  it('documentos: decidir lo hacen docente, coordinación, administración y el auxiliar (solo EPS, lo impone el caso de uso)', () => {
    expect(ordenados(rolesDe('DocumentosController.decidir')))
      .toEqual([Rol.ADMINISTRADOR, Rol.AUXILIAR, Rol.COORDINADOR, Rol.ANALISTA, Rol.TUTOR].sort());
  });

  it('validación de EPS: el auxiliar opera, el estudiante solo consulta, docente/empresa/extensión fuera', () => {
    const operan = [Rol.ADMINISTRADOR, Rol.AUXILIAR, Rol.COORDINADOR, Rol.ANALISTA].sort();
    expect(ordenados(rolesDe('ValidacionesEpsController.consultar')))
      .toEqual([...operan, Rol.ESTUDIANTE].sort());
    for (const clave of ['evidencias', 'reservar', 'liberar', 'verificar', 'bandejaAdres', 'prepararAdres', 'resultadoAdres', 'procesarAdres']) {
      expect(ordenados(rolesDe(`ValidacionesEpsController.${clave}`))).toEqual(operan);
    }
    const eps = RUTAS.filter((r) => r.controlador === 'ValidacionesEpsController');
    expect(eps).toHaveLength(9);
    for (const r of eps) {
      for (const excluido of [Rol.TUTOR, Rol.EMPRESA, Rol.EXTENSION]) expect(r.roles).not.toContain(excluido);
    }
  });

  it('Mesa de EPS: auxiliar, coordinación y administración; docente, estudiante, empresa y extensión no entran; supervisión solo coordinación y administración', () => {
    const operan = [Rol.ADMINISTRADOR, Rol.AUXILIAR, Rol.COORDINADOR, Rol.ANALISTA].sort();
    for (const clave of ['listar', 'siguiente', 'detalle', 'certificado', 'decidir']) {
      expect(ordenados(rolesDe(`MesaEpsController.${clave}`))).toEqual(operan);
    }
    expect(ordenados(rolesDe('MesaEpsController.supervision'))).toEqual([Rol.ADMINISTRADOR, Rol.COORDINADOR, Rol.ANALISTA].sort());
    const mesa = RUTAS.filter((r) => r.controlador === 'MesaEpsController');
    expect(mesa).toHaveLength(6);
    for (const r of mesa) for (const excluido of [Rol.TUTOR, Rol.ESTUDIANTE, Rol.EMPRESA, Rol.EXTENSION]) expect(r.roles).not.toContain(excluido);
    // El visor NO usa un enlace firmado público: es una ruta autenticada (P-73).
    expect(mesa.find((r) => r.metodo === 'certificado')?.publico).toBe(false);
  });

  it('bitácora: ni auxiliar, ni extensión, ni empresa; el director solo lee', () => {
    const esperados = [Rol.ADMINISTRADOR, Rol.COORDINADOR, Rol.ANALISTA, Rol.DIRECTOR, Rol.ESTUDIANTE, Rol.TUTOR].sort();
    expect(ordenados(rolesDe('BitacoraController.listar'))).toEqual(esperados);
    expect(ordenados(rolesDe('BitacoraController.estadoCierre'))).toEqual(esperados);
  });

  it('cartas: administración emite y consulta (0.69.0) pero NO anula; la anulación sigue en coordinación y analista', () => {
    for (const clave of ['CartasController.previsualizar', 'CartasController.generar', 'CartasController.listar', 'CartasController.pdf']) {
      expect(rolesDe(clave)).toContain(Rol.ADMINISTRADOR);
    }
    expect(ordenados(rolesDe('CartasController.anular'))).toEqual([Rol.ANALISTA, Rol.COORDINADOR].sort());
  });
  it('cartas: extensión y empresa no intervienen', () => {
    for (const clave of ['CartasController.generar', 'CartasController.listar', 'CartasController.pdf']) {
      expect(rolesDe(clave)).not.toContain(Rol.EXTENSION);
      expect(rolesDe(clave)).not.toContain(Rol.EMPRESA);
    }
  });

  it('consentimientos: política, aceptación e historial propio para cualquier sesión; consulta ajena y publicación restringidas', () => {
    const r = (clave: string) => RUTAS.find((x) => x.clave === clave);
    for (const clave of [
      'ConsentimientosController.politicaVigente', 'ConsentimientosController.registrar', 'ConsentimientosController.mios',
    ]) {
      expect(r(clave)?.autenticado).toBe(true);
    }
    expect(ordenados(rolesDe('ConsentimientosController.deUsuario'))).toEqual([Rol.ADMINISTRADOR, Rol.COORDINADOR, Rol.ANALISTA].sort());
    expect(rolesDe('ConsentimientosController.publicarPolitica')).toEqual([Rol.ADMINISTRADOR]);
  });

  it('administración: parámetros, diagnóstico, auditoría y cola, solo administrador', () => {
    for (const clave of [
      'AdministracionController.diagnostico', 'AdministracionController.listar',
      'AdministracionController.cambiar', 'AdministracionController.restaurar',
      'CumplimientoController.consultarAuditoria', 'TrabajosController.profundidad',
    ]) {
      expect(rolesDe(clave)).toEqual([Rol.ADMINISTRADOR]);
    }
  });
});

// ── Guards ─────────────────────────────────────────────────────────────────

class Ejemplo {
  @Publico() publica(): void { /* sin sesión */ }
  @Autenticado() autenticada(): void { /* cualquier sesión */ }
  @Roles(Rol.ADMINISTRADOR) soloAdministrador(): void { /* solo admin */ }
  @Roles(Rol.TUTOR, Rol.COORDINADOR) docentes(): void { /* tutor o coordinación */ }
  sinPolitica(): void { /* olvidada */ }
}

function contexto(
  metodo: keyof Ejemplo,
  peticion: Record<string, unknown>,
): ExecutionContext {
  return {
    getHandler: () => (Ejemplo.prototype as unknown as Record<string, () => void>)[metodo],
    getClass: () => Ejemplo,
    switchToHttp: () => ({ getRequest: () => peticion }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('@Publico pasa aun sin actor', () => {
    expect(guard.canActivate(contexto('publica', {}))).toBe(true);
  });

  it('@Autenticado pasa con cualquier rol', () => {
    for (const rol of Object.values(Rol)) {
      expect(guard.canActivate(contexto('autenticada', { actor: actorDe(rol) }))).toBe(true);
    }
  });

  it('@Roles pasa solo con un rol listado', () => {
    expect(guard.canActivate(contexto('soloAdministrador', { actor: actorDe(Rol.ADMINISTRADOR) }))).toBe(true);
    expect(() => guard.canActivate(contexto('soloAdministrador', { actor: actorDe(Rol.ESTUDIANTE) })))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(contexto('docentes', { actor: actorDe(Rol.COORDINADOR) }))).toBe(true);
    expect(() => guard.canActivate(contexto('docentes', { actor: actorDe(Rol.AUXILIAR) })))
      .toThrow(ForbiddenException);
  });

  it('@Roles sin actor → denegado', () => {
    expect(() => guard.canActivate(contexto('soloAdministrador', {}))).toThrow(ForbiddenException);
  });

  it('una ruta SIN política declarada se rechaza (falla cerrada), incluso para el administrador', () => {
    for (const rol of Object.values(Rol)) {
      expect(() => guard.canActivate(contexto('sinPolitica', { actor: actorDe(rol) })))
        .toThrow(ForbiddenException);
    }
  });
});

describe('JwtAuthGuard', () => {
  const SECRETO = 'secreto-de-pruebas-con-al-menos-treinta-y-dos-caracteres';
  const jwt = new JwtService({ secret: SECRETO });
  const guard = new JwtAuthGuard(jwt, new Reflector());
  const carga = { sub: 'u-1', correo: 'a@cun.edu.co', rol: Rol.TUTOR, escuelas: ['ESC-NEG'], empresaId: null };

  const peticion = (cabeceras: Record<string, string | undefined>): Record<string, unknown> => ({
    headers: cabeceras, ip: '10.0.0.1',
  });

  it('@Publico no exige sesión', async () => {
    await expect(guard.canActivate(contexto('publica', peticion({})))).resolves.toBe(true);
  });

  it.each([
    ['sin cabecera', undefined],
    ['sin esquema Bearer', 'Basic abc'],
    ['Bearer vacío', 'Bearer '],
    ['token malformado', 'Bearer no-es-un-jwt'],
  ])('%s → 401', async (_caso, cabecera) => {
    await expect(guard.canActivate(contexto('autenticada', peticion({ authorization: cabecera }))))
      .rejects.toThrow(UnauthorizedException);
  });

  it('token firmado con otro secreto → 401', async () => {
    const ajeno = await new JwtService({ secret: 'otro-secreto-distinto-de-al-menos-treinta-y-dos' }).signAsync(carga);
    await expect(guard.canActivate(contexto('autenticada', peticion({ authorization: `Bearer ${ajeno}` }))))
      .rejects.toThrow(UnauthorizedException);
  });

  it('token vencido → 401', async () => {
    const vencido = await jwt.signAsync(carga, { expiresIn: '-10s' });
    await expect(guard.canActivate(contexto('autenticada', peticion({ authorization: `Bearer ${vencido}` }))))
      .rejects.toThrow(UnauthorizedException);
  });

  it('token válido → el actor sale SOLO del token, no de cabeceras del cliente', async () => {
    const token = await jwt.signAsync(carga);
    const req = peticion({
      authorization: `Bearer ${token}`,
      'x-actor-rol': 'administrador',
      'user-agent': 'pruebas',
    });
    await expect(guard.canActivate(contexto('autenticada', req))).resolves.toBe(true);
    expect(req.actor).toMatchObject({
      id: 'u-1', rol: Rol.TUTOR, escuelas: ['ESC-NEG'], permiso: 'escritura', ip: '10.0.0.1', agenteUsuario: 'pruebas',
    });
  });
});

describe('PermisoEscrituraGuard', () => {
  const guard = new PermisoEscrituraGuard(new Reflector());
  const con = (metodo: string, permiso: 'consulta' | 'escritura', ruta: keyof Ejemplo = 'autenticada'): ExecutionContext =>
    contexto(ruta, { method: metodo, actor: actorDe(Rol.COORDINADOR, { permiso }) });

  it('un usuario de consulta puede leer', () => {
    for (const metodo of ['GET', 'HEAD', 'OPTIONS']) expect(guard.canActivate(con(metodo, 'consulta'))).toBe(true);
  });

  it('un usuario de consulta no puede escribir (POST, PUT, PATCH, DELETE)', () => {
    for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) {
      expect(() => guard.canActivate(con(metodo, 'consulta'))).toThrow(ForbiddenException);
    }
  });

  it('un usuario con permiso de escritura puede escribir', () => {
    expect(guard.canActivate(con('POST', 'escritura'))).toBe(true);
  });

  it('una ruta pública no se somete al permiso', () => {
    expect(guard.canActivate(contexto('publica', { method: 'POST' }))).toBe(true);
  });

  it('sin actor no bloquea (lo resuelve el guard de sesión)', () => {
    expect(guard.canActivate(contexto('autenticada', { method: 'POST' }))).toBe(true);
  });
});

describe('Matriz G1 (0.39.1) · gobierno separado de la operación, sobre las rutas reales', () => {
  const ESCRITURA = ['POST', 'PUT', 'PATCH', 'DELETE'];
  const conRol = (rol: Rol) => RUTAS.filter((r) => r.roles?.includes(rol));
  const rolesDe = (clave: string): Rol[] | undefined => RUTAS.find((r) => r.clave === clave)?.roles;

  it('@Roles es exacto: toda ruta que declara COORDINADOR declara también ANALISTA (el analista conserva lo que tenía)', () => {
    const sinAnalista = conRol(Rol.COORDINADOR).filter((r) => !r.roles?.includes(Rol.ANALISTA)).map((r) => r.clave);
    expect(sinAnalista).toEqual([]);
  });

  it('el director NO escribe en ninguna ruta salvo gobierno (usuarios y periodos)', () => {
    const escrituras = conRol(Rol.DIRECTOR).filter((r) => ESCRITURA.includes(r.verbo));
    expect([...new Set(escrituras.map((r) => r.controlador))].sort()).toEqual(['PeriodosController', 'UsuariosController']);
  });

  it('el director no entra a Mesas, validación de EPS, ARL, empresas, PQRS, cartas, vistas SINU, costos ni consentimientos ajenos', () => {
    const vetados = [
      'MesaEpsController', 'MesaRutController', 'MesaCamaraController', 'ActasIniciacionController', 'ValidacionDocumentalController',
      'ValidacionesEpsController', 'SolicitudesArlController', 'EmpresasController', 'PqrsController', 'CartasController',
      'VistasController', 'CostosIaController', 'AdministracionController',
    ];
    const indebidas = conRol(Rol.DIRECTOR).filter((r) => vetados.includes(r.controlador)).map((r) => r.clave);
    expect(indebidas).toEqual([]);
    expect(rolesDe('ConsentimientosController.deUsuario')).not.toContain(Rol.DIRECTOR);
  });

  it('el director lee: documentos (consulta y enlace), bitácora, cierre, reportes y tablero de cumplimiento', () => {
    for (const clave of ['DocumentosController.listar', 'DocumentosController.enlace', 'BitacoraController.listar', 'BitacoraController.estadoCierre']) {
      expect(rolesDe(clave)).toContain(Rol.DIRECTOR);
    }
    for (const r of RUTAS.filter((x) => ['ReportesSgpController', 'ReportesAnaliticaController'].includes(x.controlador))) {
      expect(r.roles).toContain(Rol.DIRECTOR);
    }
    expect(conRol(Rol.DIRECTOR).filter((r) => r.controlador === 'CumplimientoController').every((r) => r.verbo === 'GET')).toBe(true);
  });

  it('el director NO carga ni decide documentos', () => {
    expect(rolesDe('DocumentosController.cargar')).not.toContain(Rol.DIRECTOR);
    expect(rolesDe('DocumentosController.decidir')).not.toContain(Rol.DIRECTOR);
  });

  it('gobierno: periodos (crear, habilitar) y usuarios solo administrador + director; coordinación fuera', () => {
    const gobierno = RUTAS.filter((r) => r.controlador === 'UsuariosController' || (r.controlador === 'PeriodosController' && ESCRITURA.includes(r.verbo)));
    expect(gobierno.length).toBeGreaterThan(0);
    for (const r of gobierno) expect([...(r.roles ?? [])].sort()).toEqual([Rol.ADMINISTRADOR, Rol.DIRECTOR].sort());
  });

  it('prácticas: escrituras para coordinación operativa, nunca para el director', () => {
    for (const r of RUTAS.filter((x) => x.controlador === 'PracticasController' && ESCRITURA.includes(x.verbo))) {
      expect(r.roles).not.toContain(Rol.DIRECTOR);
    }
  });
});

describe('G5 · gobierno de la práctica sobre las rutas reales', () => {
  const ruta = (clave: string) => RUTAS.find((r) => r.clave === clave);
  it('modificar y cambiar estado operativo: coordinación, analista, administración y docente (permiso por campo/destino en el caso de uso); nunca dirección', () => {
    for (const clave of ['PracticasController.modificar', 'PracticasController.cambiarEstadoOperativo']) {
      expect([...(ruta(clave)?.roles ?? [])].sort()).toEqual([Rol.ADMINISTRADOR, Rol.ANALISTA, Rol.COORDINADOR, Rol.TUTOR].sort());
    }
  });
  it('historial de la práctica: solo internos (nunca estudiante ni empresa); es GET, sin rutas de edición', () => {
    expect([...(ruta('PracticasController.historial')?.roles ?? [])].sort())
      .toEqual([Rol.ADMINISTRADOR, Rol.ANALISTA, Rol.COORDINADOR, Rol.DIRECTOR, Rol.TUTOR].sort());
  });
  it('transición técnica: exactamente coordinación y analista', () => {
    expect([...(ruta('PracticasController.transicionar')?.roles ?? [])].sort()).toEqual([Rol.ANALISTA, Rol.COORDINADOR].sort());
  });
  it('G6 · distribución (vista previa y aplicación) y asignación manual de docente: exactamente coordinación y analista', () => {
    for (const clave of ['PracticasController.previsualizarDistribucion', 'PracticasController.aplicarDistribucion', 'PracticasController.asignarTutor']) {
      expect([...(ruta(clave)?.roles ?? [])].sort()).toEqual([Rol.ANALISTA, Rol.COORDINADOR].sort());
    }
  });
  it('ya no existen rutas superpuestas de edición (vacante, datos gobernantes)', () => {
    expect(ruta('PracticasController.actualizarVacante')).toBeUndefined();
    expect(ruta('PracticasController.corregirDatosGobernantes')).toBeUndefined();
    expect(RUTAS.filter((r) => r.controlador === 'PracticasController' && /\/(vacante|datos-gobernantes)$/.test(r.ruta))).toEqual([]);
  });
});
