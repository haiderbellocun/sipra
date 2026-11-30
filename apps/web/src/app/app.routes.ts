import { Routes } from '@angular/router';
import { rolGuard, sesionGuard } from './core/guards/sesion.guard';

/**
 * Todas las rutas de features se cargan de forma perezosa: el paquete inicial
 * solo contiene el shell y el ingreso.
 */
export const rutas: Routes = [
  {
    path: 'ingreso',
    title: 'Ingreso · SIPRA PRÁCTICAS',
    loadComponent: () =>
      import('./features/ingreso/ingreso.component').then((m) => m.IngresoComponent),
  },
  {
    path: 'ingreso/callback',
    title: 'Ingreso · SIPRA PRÁCTICAS',
    loadComponent: () =>
      import('./features/ingreso/callback.component').then((m) => m.IngresoCallbackComponent),
  },
  {
    // Pública (sin sesión): la empresa consulta y descarga la carta VIGENTE con la identificación del estudiante.
    path: 'consultar-carta',
    title: 'Consultar carta de presentación · SIPRA PRÁCTICAS',
    loadComponent: () =>
      import('./features/verificacion/consultar-carta.component').then((m) => m.ConsultarCartaComponent),
  },
  {
    // Pública (sin sesión): a esta ruta apunta el QR de cada carta de presentación.
    path: 'verificar-carta/:referencia',
    title: 'Verificación de carta · SIPRA PRÁCTICAS',
    loadComponent: () =>
      import('./features/verificacion/verificar-carta.component').then((m) => m.VerificarCartaComponent),
  },
  {
    path: '',
    canActivate: [sesionGuard],
    loadComponent: () => import('./layout/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'inicio' },
      {
        path: 'inicio',
        title: 'Inicio · SIPRA PRÁCTICAS',
        loadComponent: () =>
          import('./features/inicio/inicio.component').then((m) => m.InicioComponent),
      },
      {
        path: 'registro',
        title: 'Registrar mi práctica · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('estudiante', 'coordinador', 'analista', 'administrador', 'tutor', 'auxiliar')],
        loadComponent: () =>
          import('./features/registro/registro.component').then((m) => m.RegistroComponent),
      },
      {
        path: 'arl',
        title: 'Solicitud de ARL · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('estudiante', 'auxiliar', 'coordinador', 'analista', 'administrador', 'tutor')],
        loadComponent: () => import('./features/arl/arl.component').then((m) => m.ArlComponent),
      },
      {
        path: 'eps',
        title: 'Validación de EPS · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('auxiliar', 'coordinador', 'analista', 'administrador')],
        loadComponent: () => import('./features/eps/eps.component').then((m) => m.EpsComponent),
      },
      {
        path: 'actas',
        title: 'Actas de iniciación · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('auxiliar', 'coordinador', 'analista', 'administrador')],
        loadComponent: () => import('./features/actas/actas.component').then((m) => m.ActasComponent),
      },
      {
        // Un solo registro para /validacion-documental y /validacion-documental/:practicaId: así la pantalla se conserva al abrir otro expediente.
        matcher: (segmentos) => (segmentos[0]?.path === 'validacion-documental' && segmentos.length <= 2
          ? (segmentos[1] ? { consumed: segmentos, posParams: { practicaId: segmentos[1] } } : { consumed: segmentos })
          : null),
        title: 'Validación documental · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('tutor', 'auxiliar', 'coordinador', 'analista', 'administrador')],
        loadComponent: () => import('./features/validacion-documental/validacion-documental.component').then((m) => m.ValidacionDocumentalComponent),
      },
      {
        path: 'mesa-rut',
        title: 'Mesa de RUT · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('tutor', 'coordinador', 'analista', 'administrador')],
        loadComponent: () => import('./features/rut/rut.component').then((m) => m.RutComponent),
      },
      {
        path: 'mesa-camara',
        title: 'Mesa de Cámara de Comercio · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('tutor', 'coordinador', 'analista', 'administrador')],
        loadComponent: () => import('./features/camara/camara.component').then((m) => m.CamaraComponent),
      },
      {
        path: 'ayuda',
        title: 'Centro de ayuda · SIPRA PRÁCTICAS',
        loadComponent: () => import('./features/ayuda/ayuda.component').then((m) => m.AyudaComponent),
      },
      {
        path: 'pqrs',
        title: 'PQRS · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('estudiante', 'coordinador', 'analista', 'administrador', 'auxiliar')],
        loadComponent: () => import('./features/pqrs/pqrs.component').then((m) => m.PqrsComponent),
      },
      {
        path: 'gestion/usuarios',
        title: 'Gestión de usuarios · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('administrador', 'director')],
        loadComponent: () =>
          import('./features/gestion/usuarios.component').then((m) => m.UsuariosComponent),
      },
      {
        path: 'gestion/periodos',
        title: 'Gestión de periodos · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('administrador', 'director')],
        loadComponent: () =>
          import('./features/gestion/periodos.component').then((m) => m.PeriodosComponent),
      },
      {
        path: 'gestion/inventario-s3',
        title: 'Evaluación documental S3 · SIPRA PRÁCTICAS',
        // Mismo rol que ROLES_EVALUACION_S3 del menú (literal: la matriz menú↔guard de las pruebas lo lee del código).
        canActivate: [rolGuard('administrador')],
        loadComponent: () =>
          import('./features/gestion/inventario-s3.component').then((m) => m.EvaluacionDocumentalS3Component),
      },
      {
        path: 'vistas',
        title: 'Vistas SINU · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('coordinador', 'analista', 'administrador', 'auxiliar', 'tutor')],
        loadComponent: () =>
          import('./features/vistas/vistas.component').then((m) => m.VistasComponent),
      },
      {
        path: 'practicas',
        title: 'Prácticas · SIPRA PRÁCTICAS',
        loadComponent: () =>
          import('./features/practicas/practicas.component').then((m) => m.PracticasComponent),
      },
      {
        path: 'practicas/:id',
        title: 'Expediente · SIPRA PRÁCTICAS',
        loadComponent: () =>
          import('./features/practicas/expediente.component').then((m) => m.ExpedienteComponent),
      },
      {
        path: 'cumplimiento',
        title: 'Cumplimiento · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('administrador', 'director', 'coordinador', 'analista', 'extension', 'tutor')],
        loadComponent: () =>
          import('./features/cumplimiento/cumplimiento.component').then(
            (m) => m.CumplimientoComponent,
          ),
      },
      {
        path: 'empresas',
        title: 'Empresas · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('administrador', 'coordinador', 'analista', 'extension', 'empresa')],
        loadComponent: () =>
          import('./features/empresas/empresas.component').then((m) => m.EmpresasComponent),
      },
      {
        path: 'bolsa',
        title: 'Bolsa de empleo · SIPRA PRÁCTICAS',
        loadComponent: () =>
          import('./features/bolsa/bolsa.component').then((m) => m.BolsaComponent),
      },
      {
        path: 'reportes',
        title: 'Reportes · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('administrador', 'director', 'extension', 'coordinador', 'analista', 'auxiliar', 'tutor')],
        loadComponent: () =>
          import('./features/reportes/reportes.component').then((m) => m.ReportesComponent),
      },
      {
        path: 'costos-ia',
        title: 'Costos de IA · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('administrador', 'coordinador', 'analista')],
        loadComponent: () =>
          import('./features/costos/costos-ia.component').then((m) => m.CostosIaComponent),
      },
      {
        path: 'auditoria',
        title: 'Auditoría · SIPRA PRÁCTICAS',
        canActivate: [rolGuard('administrador')],
        loadComponent: () =>
          import('./features/auditoria/auditoria.component').then((m) => m.AuditoriaComponent),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
