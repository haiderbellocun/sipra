# HANDOFF — SIPRA PRÁCTICAS

Resumen de traspaso al 30 de noviembre de 2026. El detalle técnico vive en `docs/DOCUMENTO-TECNICO.md` (único
documento técnico, con bitácora); este archivo solo orienta a quien retoma el trabajo.

## 1. Objetivo de la aplicación

**SIPRA PRÁCTICAS** — Sistema Integrado de Prácticas y Relacionamiento Académico-Empresarial de la CUN. Automatiza la
verificación documental del proceso de prácticas (EPS, ARL, RUT, Cámara de Comercio, actas, contratos, certificados) y
produce evidencia de cumplimiento normativo (auditoría inmutable, compuerta ARL, reportes).

- Monorepo npm: `apps/api` (NestJS 11 + Fastify, hexagonal, TypeORM, PostgreSQL) y `apps/web` (Angular 20, standalone,
  signals, OnPush).
- Ambientes GCP separados: `dev`, `qa`, `pre`, `prod`. Despliegue **manual** con `bash infra/gcp/desplegar.sh`.
- Reglas del código y de Git: ver `CLAUDE.md` (los asistentes no escriben en Git).

## 2. Estado de Git

- **Rama actual:** `main`, sincronizada con `origin/main` (0 commits por delante ni por detrás).
- **Cambios sin commitear** (preparación del trabajador S3 para la nube, §7.40; pendientes de revisión y commit del
  propietario):
  - nuevos: `.dockerignore`, `infra/gcp/desplegar-local.cmd`, `apps/api/src/trabajador-evaluacion-s3.ts`,
    `apps/api/src/infrastructure/contingencia-s3/entrada-trabajador-s3.ts`, `apps/api/test/trabajador-evaluacion-s3.spec.ts`
    y este `HANDOFF.md`;
  - modificados: `apps/api/src/infrastructure/config/configuracion.ts`, `apps/api/test/contingencia-s3.spec.ts`,
    `apps/api/herramientas/verificar-secretos.mjs`, `apps/web/src/app/features/gestion/inventario-s3.component.ts`,
    `docs/DOCUMENTO-TECNICO.md` y `CLAUDE.md`.

### Últimos commits

| Commit | Descripción |
|---|---|
| `ef57af1` | `chore(git): excluir artefactos de contingencia S3, credenciales y capturas de prueba` — solo `.gitignore` (+23 líneas) |
| `1345058` | `aws` — Evaluación documental S3 (contingencia SGP) completa: capa S3 de solo lectura, inventario, procesamiento de contenido local, identidad cifrada, **validación institucional** (`validacion/1`), migraciones `1756000030000`–`1756000033000`, UI «Evaluación documental S3», demo de Reportes en dev. 52 archivos, +7.772/−15 |
| `0759f98` | `feat(documentos): agregar decision automatica especializada` |
| `3dad215` | `feat(ai): integrar rescate documental seguro al pipeline` |
| `f2d57c7` | `feat(ai): agregar configuracion segura para rescate documental` |
| `4c8abac` | `feat(ai): agregar puerto y adaptador de rescate documental` |
| `d87068b` | `feat(ai): agregar fusion y validacion de rescate documental` |
| `b8e950f` | `feat(ai): agregar nucleo de dominio para rescate documental` |

> El mensaje de `1345058` («aws») es poco descriptivo; ya está publicado, así que no se reescribe el historial.

## 3. Exclusiones agregadas a `.gitignore` (commit `ef57af1`)

Se suman a las existentes (`.env`, `.env.*` salvo `.env.example`, `*.log`, `dist/`, `.almacen/`, `pilot-data/*`, etc.):

- **Contingencia S3:** `contingencia_s3/` (registros, scripts locales y cualquier descarga) y `*.log.*` (registros
  rotados).
- **Credenciales y llaves (Google/AWS/TLS):** `.aws/`, `*.pem`, `*.p12`, `*.pfx`, `*.key`, `service-account*.json`,
  `credenciales*.json`, `gcp-*-key.json`.
- **Bases temporales y volcados:** `*.dump`, `*.sqlite`, `*.sqlite3`, `pgdata*/`.
- **Capturas de pruebas de navegador:** `.playwright-mcp/`, `playwright-report/`, `test-results/`.

Ninguna regla nueva oculta archivos ya versionados.

### Auditoría de secretos (30-nov-2026, sobre lo publicado)

- Sin Access Keys `AKIA`/`ASIA` en el árbol ni en el historial; sin llaves privadas, cuentas de servicio ni tokens reales.
- Los valores reales del `.env` local (clave PII, HMAC del histórico, llave OpenAI) no aparecen en ningún archivo
  versionado. AWS se usa por **perfil de solo lectura** (`sipra-historico-read`), sin llaves en `.env`.
- Contraseña de BD y secreto JWT de **desarrollo local** siguen en `.env.example` / `docker-compose.yml` /
  `opciones-datasource.ts` desde `0efa0ef`: aceptable solo para dev; qa/pre/prod deben tomarlos de Secret Manager.

## 4. Verificación (30-nov-2026)

| Comprobación | Resultado |
|---|---|
| `npm run lint` | 0 advertencias (API y web) |
| `npm test` (API) | 152 suites, 3.866 pruebas en verde |
| `npm run test:web` | 643 pruebas en verde + typecheck (antes del arreglo NG8102) |
| `npm run build` | OK. Se corrigió NG8102; el build web que lo confirma queda para la ventana de traspaso, por falta de RAM con la evaluación en curso |
| `npm run test:aislamiento` | 10/10 |
| `verificar:migraciones`, `test:pg`, `test:pg:evaluacion-s3` | OK contra PostgreSQL local desechable |
| `npm run verificar:secretos` | **En verde**: excepción por valor exacto para la llave ficticia de la prueba |
| `npm run smoke:arranque` | No se corrió; se hará en la ventana de traspaso, con el trabajador local detenido |

## 5. Trabajo en curso: Evaluación documental S3

Diagnóstico aislado en el esquema `contingencia_s3` de `sipra_dev` (local). **No** toca el expediente oficial
(`public.documentos`, prácticas, decisiones ni el histórico). Detalle en §7.37–7.39 del documento técnico.

- Bucket `new-docs-practicas`, prefijo `docs/`, solo lectura; carpeta = MD5(`source_record_id`).
- Ejecución única `827cd973-3f71-4179-ac7d-ecf5e5e067f7`, corriendo como proceso independiente (CLI
  `npm run s3:evaluacion -- trabajar`). Registro y script de reanudación fuera del repo, en
  `C:\app_sipra_2\contingencia_s3\` (`reanudar-evaluacion.cmd`, `logs\evaluacion-completa.log`).
- Estado al 30-nov: 1.071.614 objetos inventariados; ~47.700 procesados; 0 errores de AWS; 0 errores de documento.
  Ritmo actual ~115–215 objetos/min → **varios días** para completar.
- Validación institucional (terminales ~47.700): cumple 6 · no_cumple 451 · requiere_revision 6.970 · no_aplica 3.146 ·
  no_evaluable 37.164. Los `cumple` crecerán cuando las identidades se consoliden (etapa 4).
- Comandos útiles: `npm run s3:evaluacion -- estado | pausar <id> | reanudar <id> | validar <id>`.
  **No** crear otra ejecución ni repetir el descubrimiento S3.
- **Paso a la nube: soporte para Cloud Run Job preparado y probado localmente, pendiente de migración y despliegue**
  (§7.40).
  - Trabajador compilado: `node --max-old-space-size=3072 dist/trabajador-evaluacion-s3.js trabajar`. El primer
    arranque usa `reanudar 827cd973-3f71-4179-ac7d-ecf5e5e067f7`.
  - Usa `sipra_app`, solo `s3:GetObject` (sin ListBucket) y solo dev.
  - Job previsto `sipra-evaluacion-s3-dev`: 1 tarea, 4 vCPU, 4 GiB, timeout de 24 h y 5 reintentos.
  - La API en la nube irá con `AWS_S3_CONTINGENCIA_ENABLED=false` y `CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO=false`.
  - El PC y la nube **nunca** deben procesar a la vez. El traspaso es: pausar el PC, volcar, detener, restaurar en
    Cloud SQL, `reanudar` en la nube y comprobar que `llamadas_list` no cambia.

## 6. Pendientes

1. ~~`verificar:secretos`~~ **Resuelto:** excepción por valor exacto y archivo (`SINTETICOS_PERMITIDOS`).
2. ~~Advertencia NG8102~~ **Corregida.** Falta confirmarla con `npm run build --workspace=@sipra/web` en la ventana de
   traspaso.
3. **Correr `npm run smoke:arranque`** en la ventana de traspaso, con el trabajador local ya detenido. Arranca la API
   compilada unos segundos contra `sipra_dev`: ~300–500 MB de RAM y un pico breve de CPU.
4. **Despliegue a GCP** con `infra\gcp\desplegar-local.cmd` (preparado, sin ejecutar; §10.4.1), etapa por etapa.
   Antes hay que crear los secretos que faltan: JWT, clave PII y llaves AWS de solo lectura. También hay que crear el
   bucket de documentos y definir la autenticación de `sipra-api-dev`. Confirmar que en qa/pre/prod los secretos (BD, JWT,
   `CONTINGENCIA_S3_CLAVE_PII`) salen de Secret Manager, que `AUTH_MODO=abierto` no esté activo y que la contingencia S3
   siga apagada fuera de `dev` (el trabajador en proceso solo en `dev`).
5. **Evaluación S3:** dejar que el trabajador termine (procesamiento **y** validación terminales en todos los objetos;
   luego etapas 3–5: resolver, validar, consolidar). Vigilar el registro y, si se cae el equipo, reanudar con
   `reanudar-evaluacion.cmd` (retoma la misma ejecución desde su punto de control).
6. **Decisiones institucionales pendientes** (no inventar valores): `ADRES_FRESCURA_DIAS`, `EPS_RETENCION_DIAS`,
   política de antigüedad de Cámara, y la autorización de autodecisión documental y rescate IA fuera de `dev`.
7. **Evaluación S3 en Cloud Run Job** (en este orden):
   1. Construir la imagen de la API con Docker Desktop y probar dentro del contenedor `@napi-rs/canvas` (musl),
      Tesseract, el SDK de S3 y `estado` contra una base de prueba. Se pospuso porque el PC tenía solo ~1,3 GB de RAM
      libre con la evaluación corriendo.
   2. Crear los secretos: `CONTINGENCIA_S3_CLAVE_PII` con **el mismo valor** del `.env` local, y las llaves del usuario
      IAM dedicado con solo `s3:GetObject` sobre `new-docs-practicas/docs/*`.
   3. Migraciones en Cloud SQL hasta la 33 con la imagen del mismo commit.
   4. Copiar el estado: `contingencia_s3.{ejecuciones, carpetas, objetos, validaciones}` y
      `historico.{serving_publicacion, serving_practicas}`, con `pg_dump -Fc --data-only` y `pg_restore --single-transaction`
      por Cloud SQL Auth Proxy, seguido de `ANALYZE`. **Sin el histórico, la etapa de resolución marcaría todo como «práctica
      no disponible».**
   5. Crear el Job y hacer el traspaso.
   6. Decisión institucional sobre datos documentales reales (nombres de archivo y serving SGP) en la instancia compartida.
8. **Uso posterior del diagnóstico S3:** definir con la institución cómo se presentan los resultados (hoy solo los ve el
   Administrador institucional en «Evaluación documental S3»); no hay carga al expediente oficial.
