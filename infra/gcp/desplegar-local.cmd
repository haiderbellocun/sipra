@echo off
rem ═══════════════════════════════════════════════════════════════════════════
rem SIPRA PRÁCTICAS — despliegue SIN Cloud Build (Windows + Docker Desktop)
rem
rem   PC Windows → docker build → Artifact Registry → docker push → Cloud Run (Jobs y servicios)
rem   → Cloud SQL (conector) → Secret Manager
rem
rem Una ETAPA por invocación. Nada corre en cadena: cada etapa se ejecuta a mano, se revisa y se
rem pasa a la siguiente. Las etapas que cambian algo en la nube piden confirmación escrita.
rem
rem   infra\gcp\desplegar-local.cmd ayuda
rem   infra\gcp\desplegar-local.cmd verificar
rem   infra\gcp\desplegar-local.cmd construir
rem   infra\gcp\desplegar-local.cmd publicar
rem   infra\gcp\desplegar-local.cmd migraciones
rem   infra\gcp\desplegar-local.cmd evaluacion-s3
rem   infra\gcp\desplegar-local.cmd evaluacion-s3-estado
rem   infra\gcp\desplegar-local.cmd evaluacion-s3-reanudar <id-ejecucion>
rem   infra\gcp\desplegar-local.cmd evaluacion-s3-trabajar
rem   infra\gcp\desplegar-local.cmd evaluacion-s3-rescatar-ia <id-ejecucion>
rem   infra\gcp\desplegar-local.cmd api
rem   infra\gcp\desplegar-local.cmd web
rem   infra\gcp\desplegar-local.cmd comprobar
rem
rem Lo que este guion NUNCA hace: usar Cloud Build; llamar permisos.sh; tocar el IAM del proyecto;
rem crear, regenerar ni leer secretos (solo comprueba que EXISTEN); poner contraseñas en argumentos;
rem crear una evaluación S3 nueva ni listar S3 (el Job solo admite trabajar/estado/reanudar/pausar);
rem encender la IA de rescate en el Job principal (la etapa de rescate usa un Job APARTE, §7.41).
rem
rem Todos los valores se pueden sobrescribir con variables de entorno ANTES de llamar al guion, p. ej.:
rem   set SIPRA_ETIQUETA=0123456789ab & infra\gcp\desplegar-local.cmd api
rem ═══════════════════════════════════════════════════════════════════════════
setlocal EnableExtensions EnableDelayedExpansion
for /f "tokens=2 delims=:" %%c in ('chcp') do set "CP_ANTERIOR=%%c"
chcp 65001 >nul

rem ── Infraestructura real (parametrizable) ──────────────────────────────────
if not defined PROYECTO        set "PROYECTO=it-fab-contenido-edu-3"
if not defined REGION          set "REGION=us-east1"
if not defined REPOSITORIO     set "REPOSITORIO=sipra"
if not defined INSTANCIA_SQL   set "INSTANCIA_SQL=proysocial-piloto-sql"
if not defined CONEXION_SQL    set "CONEXION_SQL=%PROYECTO%:%REGION%:%INSTANCIA_SQL%"
if not defined BASE            set "BASE=sipra"
if not defined USUARIO_APP     set "USUARIO_APP=sipra_app"
if not defined USUARIO_MIGRA   set "USUARIO_MIGRA=sipra_migrator"
if not defined AMBIENTE        set "AMBIENTE=dev"

rem ── Secretos existentes en Secret Manager: solo NOMBRES (este guion nunca los crea ni lee su valor) ──
if not defined SECRETO_DB_APP     set "SECRETO_DB_APP=sipra-db-password"
if not defined SECRETO_DB_MIGRA   set "SECRETO_DB_MIGRA=sipra-migrator-db-password"
if not defined SECRETO_JWT        set "SECRETO_JWT=sipra-jwt"
if not defined SECRETO_CLAVE_PII  set "SECRETO_CLAVE_PII=sipra-contingencia-s3-pii"
if not defined SECRETO_AWS_ID     set "SECRETO_AWS_ID=sipra-aws-access-key-id"
if not defined SECRETO_AWS_CLAVE  set "SECRETO_AWS_CLAVE=sipra-aws-secret-access-key"
rem Solo lo usa la etapa evaluacion-s3-rescatar-ia (Job aparte); el procesamiento normal no lo exige.
if not defined SECRETO_OPENAI     set "SECRETO_OPENAI=sipra-openai-api-key"

rem ── Identidad de ejecución (patrón ProySocial: cuenta de cómputo por defecto, sin tocar IAM) ──
if not defined SA                 set "SA=806151784585-compute@developer.gserviceaccount.com"

rem ── Nombres de recursos ────────────────────────────────────────────────────
set "REGISTRO=%REGION%-docker.pkg.dev/%PROYECTO%/%REPOSITORIO%"
set "JOB_MIGRA=sipra-migraciones-%AMBIENTE%"
set "JOB_S3=sipra-evaluacion-s3-%AMBIENTE%"
set "JOB_S3_RESCATE=sipra-evaluacion-s3-rescate-ia-%AMBIENTE%"
set "SERVICIO_API=sipra-api-%AMBIENTE%"
set "SERVICIO_WEB=sipra-web-%AMBIENTE%"
if not defined BUCKET_DOCS set "BUCKET_DOCS=it-fab-contenido-edu-3-sipra-dev-docs"
set "ARGS_S3=--max-old-space-size=3072,dist/trabajador-evaluacion-s3.js"

rem Raíz del repositorio (este archivo vive en infra\gcp).
pushd "%~dp0..\.." || (echo No se encontró la raíz del repositorio. & exit /b 1)

rem Etiqueta de imagen: el commit actual (o SIPRA_ETIQUETA para reutilizar una ya publicada).
if defined SIPRA_ETIQUETA (set "ETIQUETA=%SIPRA_ETIQUETA%") else (
  for /f %%i in ('git rev-parse --short^=12 HEAD 2^>nul') do set "ETIQUETA=%%i"
)
if not defined ETIQUETA (echo No se pudo obtener la etiqueta desde Git. & goto :fin_error)
set "IMAGEN_API=%REGISTRO%/api:%ETIQUETA%"
set "IMAGEN_WEB=%REGISTRO%/web:%ETIQUETA%"

set "ETAPA=%~1"
if not defined ETAPA set "ETAPA=ayuda"
if /i "%ETAPA%"=="ayuda"                  goto :ayuda
if /i "%ETAPA%"=="verificar"              goto :verificar
if /i "%ETAPA%"=="construir"              goto :construir
if /i "%ETAPA%"=="publicar"               goto :publicar
if /i "%ETAPA%"=="migraciones"            goto :migraciones
if /i "%ETAPA%"=="evaluacion-s3"          goto :evaluacion_s3
if /i "%ETAPA%"=="evaluacion-s3-estado"   goto :evaluacion_s3_estado
if /i "%ETAPA%"=="evaluacion-s3-reanudar" goto :evaluacion_s3_reanudar
if /i "%ETAPA%"=="evaluacion-s3-trabajar" goto :evaluacion_s3_trabajar
if /i "%ETAPA%"=="evaluacion-s3-rescatar-ia" goto :evaluacion_s3_rescatar_ia
if /i "%ETAPA%"=="api"                    goto :api
if /i "%ETAPA%"=="web"                    goto :web
if /i "%ETAPA%"=="comprobar"              goto :comprobar
echo Etapa desconocida: %ETAPA%. Vea: infra\gcp\desplegar-local.cmd ayuda
goto :fin_error

rem ═══════════════════════════════════════════════════════════════════════════
:ayuda
echo.
echo  SIPRA · despliegue local sin Cloud Build · proyecto %PROYECTO% · región %REGION% · ambiente %AMBIENTE%
echo  Imagen: %ETIQUETA%   Cloud SQL: %CONEXION_SQL%   Base: %BASE%
echo.
echo  Orden habitual (una etapa por vez, revisando cada salida):
echo    1. verificar                 árbol Git limpio, Docker, gcloud, secretos existentes
echo    2. construir                 docker build de API y web (local)
echo    3. publicar                  docker push a Artifact Registry
echo    4. migraciones               Job %JOB_MIGRA% con %USUARIO_MIGRA% (despliega y ejecuta, con confirmación)
echo    5. evaluacion-s3             despliega el Job %JOB_S3% con %USUARIO_APP% (NO lo ejecuta)
echo       evaluacion-s3-estado      ejecuta el Job solo con «estado» (solo lectura)
echo       evaluacion-s3-reanudar ID primer arranque: reanuda la ejecución migrada (pausada)
echo       evaluacion-s3-trabajar    ejecución normal («trabajar») tras un timeout o reintentos agotados
echo       evaluacion-s3-rescatar-ia ID
echo                                 rescate con IA (§7.41) en el Job APARTE %JOB_S3_RESCATE%:
echo                                 despliega ese Job y lo ejecuta con «rescatar-ia ID» (espera a que termine).
echo                                 No crea evaluaciones S3, no lista S3 y no cambia el Job %JOB_S3%.
echo                                 Exige el secreto %SECRETO_OPENAI% y, ANTES de llamar al guion:
echo                                   CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO=true  (exacto)
echo                                   CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD=n            (USD, mayor que 0 y hasta 1000)
echo                                   IA_RESCATE_EPS / _RUT / _CAMARA / _ACTA = true o false   (al menos uno true)
echo                                 Opcionales: CONTINGENCIA_S3_RESCATE_IA_MAX_DOCUMENTOS ^(500^),
echo                                   CONTINGENCIA_S3_RESCATE_IA_CONCURRENCIA ^(2; 1-4^), CONTINGENCIA_S3_RESCATE_IA_MAX_INTENTOS ^(2; 1-3^)
echo                                 Primera prueba, p. ej.:
echo                                   set CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO=true
echo                                   set CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD=1
echo                                   set CONTINGENCIA_S3_RESCATE_IA_MAX_DOCUMENTOS=10
echo                                   set CONTINGENCIA_S3_RESCATE_IA_CONCURRENCIA=1
echo                                   set CONTINGENCIA_S3_RESCATE_IA_MAX_INTENTOS=1
echo                                   set IA_RESCATE_EPS=true
echo                                   infra\gcp\desplegar-local.cmd evaluacion-s3-rescatar-ia ^<id-ejecucion^>
echo    6. api                       servicio %SERVICIO_API% (contingencia S3 apagada; sin secretos AWS)
echo    7. web                       servicio %SERVICIO_WEB%
echo    8. comprobar                 salud y estado posterior
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:verificar
rem SOLO LECTURA: comprueba que los recursos EXISTEN. Nunca crea nada, nunca lee ni imprime valores de secretos.
echo.
echo ▸ Verificación previa (solo lectura; no cambia nada)
set /a FALTAS=0
call :comprobar_git || set /a FALTAS+=1
where docker >nul 2>&1 || (echo   ✗ Docker no está instalado. & set /a FALTAS+=1)
call docker info >nul 2>&1 && (echo   ✓ Docker en marcha) || echo   AVISO: Docker Desktop no está en marcha ^(necesario solo para construir y publicar^)
where gcloud >nul 2>&1 || (echo   ✗ gcloud no está instalado. & goto :fin_error)
set "CUENTA_GCLOUD="
for /f "delims=" %%a in ('gcloud auth list --filter^=status:ACTIVE --format^="value(account)" 2^>nul') do if not defined CUENTA_GCLOUD set "CUENTA_GCLOUD=%%a"
if not defined CUENTA_GCLOUD (echo   ✗ gcloud sin sesión activa: ejecute gcloud auth login & goto :fin_error)
echo   ✓ gcloud con sesión activa: !CUENTA_GCLOUD!
echo.
echo   Recursos (proyecto %PROYECTO%, región %REGION%):
call gcloud artifacts repositories describe %REPOSITORIO% --location=%REGION% --project=%PROYECTO% >nul 2>&1 && (echo   ✓ Artifact Registry %REPOSITORIO%) || (echo   ✗ no existe el repositorio de Artifact Registry %REPOSITORIO% en %REGION% & set /a FALTAS+=1)
call gcloud sql instances describe %INSTANCIA_SQL% --project=%PROYECTO% >nul 2>&1 && (echo   ✓ Cloud SQL %INSTANCIA_SQL% ^(%CONEXION_SQL%^)) || (echo   ✗ no se pudo leer la instancia %INSTANCIA_SQL% & set /a FALTAS+=1)
call gcloud sql databases describe %BASE% --instance=%INSTANCIA_SQL% --project=%PROYECTO% >nul 2>&1 && (echo   ✓ base %BASE%) || (echo   ✗ no existe la base %BASE% en %INSTANCIA_SQL% & set /a FALTAS+=1)
set "HAY_APP=" & set "HAY_MIGRA="
for /f "delims=" %%u in ('gcloud sql users list --instance^=%INSTANCIA_SQL% --project^=%PROYECTO% --format^="value(name)" 2^>nul') do (
  if "%%u"=="%USUARIO_APP%" set "HAY_APP=1"
  if "%%u"=="%USUARIO_MIGRA%" set "HAY_MIGRA=1"
)
if defined HAY_APP (echo   ✓ usuario %USUARIO_APP%) else (echo   ✗ no existe el usuario %USUARIO_APP% & set /a FALTAS+=1)
if defined HAY_MIGRA (echo   ✓ usuario %USUARIO_MIGRA%) else (echo   ✗ no existe el usuario %USUARIO_MIGRA% & set /a FALTAS+=1)
call gcloud storage buckets describe gs://%BUCKET_DOCS% --project=%PROYECTO% >nul 2>&1 && (echo   ✓ bucket gs://%BUCKET_DOCS%) || (echo   ✗ no existe el bucket gs://%BUCKET_DOCS% & set /a FALTAS+=1)
echo.
echo   Secretos (solo existencia, con gcloud secrets describe):
for %%s in (%SECRETO_DB_APP% %SECRETO_DB_MIGRA% %SECRETO_JWT% %SECRETO_CLAVE_PII% %SECRETO_AWS_ID% %SECRETO_AWS_CLAVE%) do (
  call :existe_secreto %%s && (echo   ✓ secreto %%s) || (echo   ✗ falta el secreto %%s & set /a FALTAS+=1)
)
rem Informativo: el secreto de OpenAI solo lo exige la etapa de rescate; su ausencia no bloquea nada más.
call :existe_secreto %SECRETO_OPENAI% && (echo   ✓ secreto %SECRETO_OPENAI% ^(solo rescate IA^)) || echo   AVISO: no existe %SECRETO_OPENAI% ^(solo lo exige evaluacion-s3-rescatar-ia^)
echo.
call :cuenta_servicio || set /a FALTAS+=1
echo   Cuenta de servicio de ejecución ^(Jobs y API^): !SA!
echo.
if !FALTAS! gtr 0 (echo   ✗ Verificación con !FALTAS! faltante^(s^): no continúe hasta resolverlos. & goto :fin_error)
echo   ✓ Verificación completa: todo existe.
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:construir
call :comprobar_git || goto :fin_error
call docker info >nul 2>&1 || (echo   ✗ Docker Desktop no está en marcha. & goto :fin_error)
echo.
echo ▸ docker build (local) · contexto: raíz del monorepo, filtrado por .dockerignore
call docker build --platform linux/amd64 -f apps\api\Dockerfile -t %IMAGEN_API% . || goto :fin_error
echo   ✓ %IMAGEN_API%
call docker build --platform linux/amd64 -f apps\web\Dockerfile -t %IMAGEN_WEB% . || goto :fin_error
echo   ✓ %IMAGEN_WEB%
echo.
echo   Prueba de humo de la imagen de la API (sin red, sin credenciales):
call docker run --rm --network none %IMAGEN_API% node -e "require('@aws-sdk/client-s3');require('@napi-rs/canvas');require('tesseract.js');require('fs').accessSync('dist/trabajador-evaluacion-s3.js');console.log('  ✓ SDK S3, canvas, Tesseract y trabajador presentes')" || goto :fin_error
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:publicar
call docker info >nul 2>&1 || (echo   ✗ Docker Desktop no está en marcha. & goto :fin_error)
call :confirmar "Publicar %IMAGEN_API% y %IMAGEN_WEB% en Artifact Registry" || goto :fin_error
call gcloud auth configure-docker %REGION%-docker.pkg.dev --quiet >nul || goto :fin_error
call docker push %IMAGEN_API% || goto :fin_error
call docker push %IMAGEN_WEB% || goto :fin_error
echo   ✓ imágenes publicadas con la etiqueta %ETIQUETA%
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:migraciones
call :imagen_publicada %IMAGEN_API% || goto :fin_error
call :existe_secreto %SECRETO_DB_MIGRA% || (echo   ✗ falta el secreto %SECRETO_DB_MIGRA% & goto :fin_error)
call :cuenta_servicio || goto :fin_error
echo.
echo ▸ Job %JOB_MIGRA%: migraciones con %USUARIO_MIGRA% (solo su secreto; sin JWT ni AUTH)
call :confirmar "Desplegar y EJECUTAR las migraciones sobre %BASE% en %INSTANCIA_SQL%" || goto :fin_error
call gcloud run jobs deploy %JOB_MIGRA% --project=%PROYECTO% --region=%REGION% --image=%IMAGEN_API% ^
  --command=node --args=dist/migrar.js ^
  --service-account=%SA% --set-cloudsql-instances=%CONEXION_SQL% ^
  --set-env-vars=NODE_ENV=production,SIPRA_AMBIENTE=%AMBIENTE%,DB_SOCKET_PATH=/cloudsql/%CONEXION_SQL%,DB_USER=%USUARIO_MIGRA%,DB_NAME=%BASE%,DOTENV_CONFIG_QUIET=true ^
  --set-secrets=DB_PASSWORD=%SECRETO_DB_MIGRA%:latest ^
  --tasks=1 --max-retries=0 --task-timeout=15m --quiet || goto :fin_error
call gcloud run jobs execute %JOB_MIGRA% --project=%PROYECTO% --region=%REGION% --wait --quiet || goto :fin_error
echo   ✓ migraciones aplicadas
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:evaluacion_s3
call :imagen_publicada %IMAGEN_API% || goto :fin_error
for %%s in (%SECRETO_DB_APP% %SECRETO_CLAVE_PII% %SECRETO_AWS_ID% %SECRETO_AWS_CLAVE%) do (
  call :existe_secreto %%s || (echo   ✗ falta el secreto %%s & goto :fin_error)
)
call :cuenta_servicio || goto :fin_error
echo.
echo ▸ Job %JOB_S3% (solo se DESPLIEGA; ejecutarlo es otra etapa)
echo   1 tarea · 4 vCPU · 4 GiB · timeout 24 h · 5 reintentos · %USUARIO_APP% · sin AWS_PROFILE · sin IA
echo   ATENCIÓN: el trabajador del PC y el de la nube NUNCA deben procesar a la vez.
call :confirmar "Desplegar (sin ejecutar) el Job %JOB_S3%" || goto :fin_error
call gcloud run jobs deploy %JOB_S3% --project=%PROYECTO% --region=%REGION% --image=%IMAGEN_API% ^
  --command=node --args=%ARGS_S3%,trabajar ^
  --service-account=%SA% --set-cloudsql-instances=%CONEXION_SQL% ^
  --tasks=1 --parallelism=1 --cpu=4 --memory=4Gi --task-timeout=24h --max-retries=5 ^
  --set-env-vars=NODE_ENV=production,SIPRA_AMBIENTE=%AMBIENTE%,DB_SOCKET_PATH=/cloudsql/%CONEXION_SQL%,DB_USER=%USUARIO_APP%,DB_NAME=%BASE%,AWS_S3_CONTINGENCIA_ENABLED=true,CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true,AWS_S3_REGION=us-east-1,DOTENV_CONFIG_QUIET=true,CONTINGENCIA_S3_CONCURRENCIA=6,CONTINGENCIA_S3_OCR_CONCURRENCIA=3,CONTINGENCIA_S3_MEMORIA_MAX_MB=3072 ^
  --set-secrets=DB_PASSWORD=%SECRETO_DB_APP%:latest,CONTINGENCIA_S3_CLAVE_PII=%SECRETO_CLAVE_PII%:latest,AWS_ACCESS_KEY_ID=%SECRETO_AWS_ID%:latest,AWS_SECRET_ACCESS_KEY=%SECRETO_AWS_CLAVE%:latest ^
  --quiet || goto :fin_error
echo   ✓ Job %JOB_S3% desplegado (no ejecutado)
goto :fin_ok

:evaluacion_s3_estado
echo ▸ %JOB_S3% · «estado» (solo lectura: no toma el arriendo ni procesa)
call gcloud run jobs execute %JOB_S3% --project=%PROYECTO% --region=%REGION% --args=%ARGS_S3%,estado --wait --quiet || goto :fin_error
echo   Revise la salida en Cloud Logging (ejecución más reciente del Job).
goto :fin_ok

:evaluacion_s3_reanudar
set "ID_EJECUCION=%~2"
if not defined ID_EJECUCION (echo   ✗ Indique el id de la ejecución: evaluacion-s3-reanudar ^<id^> & goto :fin_error)
echo ▸ %JOB_S3% · PRIMER ARRANQUE: reanudar la ejecución %ID_EJECUCION% migrada en estado «pausado»
echo   Requisitos: estado copiado y verificado en Cloud SQL; trabajador del PC DETENIDO y pausado.
call :confirmar_texto "%ID_EJECUCION%" "Escriba el id de la ejecución para confirmar" || goto :fin_error
call gcloud run jobs execute %JOB_S3% --project=%PROYECTO% --region=%REGION% --args=%ARGS_S3%,reanudar,%ID_EJECUCION% --async --quiet || goto :fin_error
echo   ✓ ejecución lanzada (asíncrona). Siga el avance con la etapa evaluacion-s3-estado o en la UI.
goto :fin_ok

:evaluacion_s3_trabajar
echo ▸ %JOB_S3% · «trabajar» (continúa la ejecución en marcha desde su punto de control)
echo   Úselo tras un timeout de 24 h o reintentos agotados. Nunca con el trabajador del PC procesando.
call :confirmar "Lanzar una ejecución del Job %JOB_S3%" || goto :fin_error
call gcloud run jobs execute %JOB_S3% --project=%PROYECTO% --region=%REGION% --async --quiet || goto :fin_error
echo   ✓ ejecución lanzada (asíncrona)
goto :fin_ok

:evaluacion_s3_rescatar_ia
rem Rescate con IA (§7.41) en un Job APARTE. El Job principal %JOB_S3% no se toca: ni su imagen, ni sus variables,
rem ni sus secretos. Fallo cerrado: toda validación ocurre ANTES de cualquier llamada a gcloud. Los valores se leen
rem del entorno dentro de PowerShell (nunca se interpolan en un comando) y solo se admiten formatos sin comas.
set "ID_EJECUCION=%~2"
if not defined ID_EJECUCION (echo   ✗ Indique el id de la ejecución: evaluacion-s3-rescatar-ia ^<id^> & goto :fin_error)
call :coincide ID_EJECUCION "\A[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z" || (echo   ✗ El id de la ejecución debe ser un UUID. & goto :fin_error)
call :coincide CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO "\Atrue\z" || (echo   ✗ Los documentos son reales: declare CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO=true ^(exacto^) solo con la autorización institucional. & goto :fin_error)
if not defined CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD (echo   ✗ Falta CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD ^(presupuesto en USD, obligatorio^). & goto :fin_error)
call :coincide CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD "\A[0-9]{1,4}(\.[0-9]{1,4})?\z" || (echo   ✗ CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD debe ser un número en USD ^(p. ej. 1 o 2.5^). & goto :fin_error)
powershell -NoProfile -NonInteractive -Command "$v = [double]$env:CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD; if ($v -gt 0 -and $v -le 1000) { exit 0 } else { exit 1 }" >nul 2>&1 || (echo   ✗ CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD debe ser mayor que 0 y hasta 1000. & goto :fin_error)
for %%v in (CONTINGENCIA_S3_RESCATE_IA_MAX_DOCUMENTOS CONTINGENCIA_S3_RESCATE_IA_CONCURRENCIA CONTINGENCIA_S3_RESCATE_IA_MAX_INTENTOS) do (
  if defined %%v call :coincide %%v "\A[0-9]{1,6}\z" || (echo   ✗ %%v debe ser un entero. & goto :fin_error)
)
set /a TIPOS_RESCATE=0
for %%v in (IA_RESCATE_EPS IA_RESCATE_RUT IA_RESCATE_CAMARA IA_RESCATE_ACTA) do (
  if not defined %%v set "%%v=false"
  call :coincide %%v "\A(true|false)\z" || (echo   ✗ %%v debe ser exactamente true o false. & goto :fin_error)
  call :coincide %%v "\Atrue\z" && set /a TIPOS_RESCATE+=1
)
if !TIPOS_RESCATE! equ 0 (echo   ✗ Encienda al menos un tipo: IA_RESCATE_EPS, IA_RESCATE_RUT, IA_RESCATE_CAMARA o IA_RESCATE_ACTA = true. & goto :fin_error)

call :imagen_publicada %IMAGEN_API% || goto :fin_error
for %%s in (%SECRETO_DB_APP% %SECRETO_CLAVE_PII% %SECRETO_AWS_ID% %SECRETO_AWS_CLAVE% %SECRETO_OPENAI%) do (
  call :existe_secreto %%s || (echo   ✗ falta el secreto %%s & goto :fin_error)
)
call :cuenta_servicio || goto :fin_error

rem Los interruptores generales se encienden SOLO aquí, en el Job aparte, tras pasar todas las validaciones.
set "ENV_RESCATE=CONTINGENCIA_S3_RESCATE_IA_HABILITADO=true,CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO=true,IA_RESCATE_HABILITADO=true"
set "ENV_RESCATE=!ENV_RESCATE!,IA_RESCATE_EPS=!IA_RESCATE_EPS!,IA_RESCATE_RUT=!IA_RESCATE_RUT!,IA_RESCATE_CAMARA=!IA_RESCATE_CAMARA!,IA_RESCATE_ACTA=!IA_RESCATE_ACTA!"
set "ENV_RESCATE=!ENV_RESCATE!,CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD=!CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD!"
for %%v in (CONTINGENCIA_S3_RESCATE_IA_MAX_DOCUMENTOS CONTINGENCIA_S3_RESCATE_IA_CONCURRENCIA CONTINGENCIA_S3_RESCATE_IA_MAX_INTENTOS) do (
  if defined %%v set "ENV_RESCATE=!ENV_RESCATE!,%%v=!%%v!"
)

rem Solo lectura: la imagen del Job principal. Con una imagen anterior a la etapa, su revalidación ignoraría los rescates.
set "IMAGEN_PRINCIPAL="
for /f "delims=" %%i in ('gcloud run jobs describe %JOB_S3% --project^=%PROYECTO% --region^=%REGION% --format^="value(spec.template.spec.template.spec.containers[0].image)" 2^>nul') do set "IMAGEN_PRINCIPAL=%%i"

echo.
echo ▸ Rescate con IA (§7.41) · Job APARTE %JOB_S3_RESCATE% · ejecución %ID_EJECUCION%
echo   Comando: node --max-old-space-size=3072 dist/trabajador-evaluacion-s3.js rescatar-ia %ID_EJECUCION%
echo   Imagen %IMAGEN_API% · 1 tarea · 2 vCPU · 4 GiB · timeout 24 h · SIN reintentos · %USUARIO_APP%
echo   Tipos: EPS=!IA_RESCATE_EPS! RUT=!IA_RESCATE_RUT! Cámara=!IA_RESCATE_CAMARA! Acta=!IA_RESCATE_ACTA!
echo   Presupuesto USD=!CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD! · máx. documentos=!CONTINGENCIA_S3_RESCATE_IA_MAX_DOCUMENTOS! · concurrencia=!CONTINGENCIA_S3_RESCATE_IA_CONCURRENCIA! · máx. intentos=!CONTINGENCIA_S3_RESCATE_IA_MAX_INTENTOS!   ^(vacío = valor por defecto del trabajador^)
echo   OPENAI_API_KEY desde el secreto %SECRETO_OPENAI% ^(su valor nunca se lee ni se imprime^)
echo   No crea evaluaciones S3, no lista S3, no toma el arriendo ni cambia el Job %JOB_S3%.
if not defined IMAGEN_PRINCIPAL echo   AVISO: no se pudo leer la imagen del Job %JOB_S3%.
if defined IMAGEN_PRINCIPAL if /i not "!IMAGEN_PRINCIPAL!"=="%IMAGEN_API%" (
  echo   AVISO: el Job %JOB_S3% usa otra imagen ^(!IMAGEN_PRINCIPAL!^). Si es anterior a la etapa de rescate, al
  echo          revalidar una carpeta ignoraría los datos rescatados ^(quedan guardados y se aplican con la imagen nueva^).
)
call :confirmar_texto "%ID_EJECUCION%" "Escriba el id de la ejecución para confirmar el envío a OpenAI" || goto :fin_error
call gcloud run jobs deploy %JOB_S3_RESCATE% --project=%PROYECTO% --region=%REGION% --image=%IMAGEN_API% ^
  --command=node --args=%ARGS_S3%,rescatar-ia,%ID_EJECUCION% ^
  --service-account=%SA% --set-cloudsql-instances=%CONEXION_SQL% ^
  --tasks=1 --parallelism=1 --cpu=2 --memory=4Gi --task-timeout=24h --max-retries=0 ^
  --set-env-vars=NODE_ENV=production,SIPRA_AMBIENTE=%AMBIENTE%,DB_SOCKET_PATH=/cloudsql/%CONEXION_SQL%,DB_USER=%USUARIO_APP%,DB_NAME=%BASE%,AWS_S3_CONTINGENCIA_ENABLED=true,CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true,AWS_S3_REGION=us-east-1,DOTENV_CONFIG_QUIET=true,!ENV_RESCATE! ^
  --set-secrets=DB_PASSWORD=%SECRETO_DB_APP%:latest,CONTINGENCIA_S3_CLAVE_PII=%SECRETO_CLAVE_PII%:latest,AWS_ACCESS_KEY_ID=%SECRETO_AWS_ID%:latest,AWS_SECRET_ACCESS_KEY=%SECRETO_AWS_CLAVE%:latest,OPENAI_API_KEY=%SECRETO_OPENAI%:latest ^
  --quiet || goto :fin_error
echo   ✓ Job %JOB_S3_RESCATE% desplegado. Ejecutando y esperando el resultado...
call gcloud run jobs execute %JOB_S3_RESCATE% --project=%PROYECTO% --region=%REGION% --wait --quiet || (echo   ✗ El rescate terminó con error ^(revise en Cloud Logging detenido_por y los conteos^). & goto :fin_error)
echo   ✓ Rescate terminado. Revise en Cloud Logging la línea «rescate IA · FINAL» ^(list= debe ser igual al del inicio^).
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:api
call :imagen_publicada %IMAGEN_API% || goto :fin_error
rem La autenticación NO tiene valor por defecto: se declara antes de llamar (AUTH_MODO=oidc u abierto).
if not defined AUTH_MODO (echo   ✗ Declare AUTH_MODO antes de esta etapa ^(oidc o abierto^). & goto :fin_error)
rem La clave PII es la MISMA del Job (mismo secreto, :latest): sin ella la consulta de carpetas S3 muestra «—» en las cédulas.
rem --set-secrets REEMPLAZA el conjunto completo: si no va aquí, cada despliegue la quita. Nunca se rota desde este guion.
for %%s in (%SECRETO_DB_APP% %SECRETO_JWT% %SECRETO_CLAVE_PII%) do (
  call :existe_secreto %%s || (echo   ✗ falta el secreto %%s & goto :fin_error)
)
rem AUTH_MODO=abierto (ingreso sin contraseña, solo dev) deja el servicio PRIVADO: solo por gcloud run services proxy. Nunca público.
set "AUTH_ENV=AUTH_MODO=%AUTH_MODO%"
set "AUTH_SECRETOS="
set "VISIBILIDAD=--no-allow-unauthenticated"
if /i "%AUTH_MODO%"=="oidc" (
  if not defined OIDC_CLIENT_ID (echo   ✗ AUTH_MODO=oidc exige OIDC_CLIENT_ID & goto :fin_error)
  if not defined OIDC_REDIRECT_URI (echo   ✗ AUTH_MODO=oidc exige OIDC_REDIRECT_URI & goto :fin_error)
  if not defined SECRETO_OIDC (echo   ✗ AUTH_MODO=oidc exige SECRETO_OIDC ^(nombre del secreto del cliente^) & goto :fin_error)
  call :existe_secreto !SECRETO_OIDC! || (echo   ✗ falta el secreto !SECRETO_OIDC! & goto :fin_error)
  set "AUTH_ENV=AUTH_MODO=oidc,OIDC_CLIENT_ID=!OIDC_CLIENT_ID!,OIDC_REDIRECT_URI=!OIDC_REDIRECT_URI!"
  set "AUTH_SECRETOS=,OIDC_CLIENT_SECRET=!SECRETO_OIDC!:latest"
  set "VISIBILIDAD=--allow-unauthenticated"
) else if /i "%AUTH_MODO%"=="abierto" (
  if /i not "%AMBIENTE%"=="dev" (echo   ✗ AUTH_MODO=abierto solo existe en dev. & goto :fin_error)
  set "AUTH_ENV=AUTH_MODO=abierto,AUTH_ABIERTO_CONFIRMADO=true"
  echo   AVISO: AUTH_MODO=abierto: la API queda PRIVADA ^(--no-allow-unauthenticated^); la web no podrá llamarla por su proxy.
) else (echo   ✗ AUTH_MODO debe ser oidc o abierto & goto :fin_error)
rem Almacenamiento de documentos: bucket privado (STORAGE_DRIVER=gcs). Debe existir; este guion no lo crea.
call gcloud storage buckets describe gs://%BUCKET_DOCS% --project=%PROYECTO% >nul 2>&1 || (echo   ✗ No existe gs://%BUCKET_DOCS% ^(defina BUCKET_DOCS o créelo^). & goto :fin_error)
call :cuenta_servicio || goto :fin_error
echo.
echo ▸ Servicio %SERVICIO_API% · %USUARIO_APP% · contingencia S3 APAGADA · sin secretos AWS · clave PII de consulta · sin IA ni decisión automática
call :confirmar "Desplegar %SERVICIO_API% con la imagen %ETIQUETA%" || goto :fin_error
call gcloud run deploy %SERVICIO_API% --project=%PROYECTO% --region=%REGION% --image=%IMAGEN_API% ^
  --service-account=%SA% --set-cloudsql-instances=%CONEXION_SQL% %VISIBILIDAD% ^
  --port=8080 --memory=2Gi --cpu=1 --no-cpu-throttling --min-instances=0 --max-instances=4 --timeout=120 ^
  --set-env-vars=NODE_ENV=production,SIPRA_AMBIENTE=%AMBIENTE%,API_PREFIJO=api,API_VERSION=1,!AUTH_ENV!,DB_SOCKET_PATH=/cloudsql/%CONEXION_SQL%,DB_USER=%USUARIO_APP%,DB_NAME=%BASE%,STORAGE_DRIVER=gcs,GCS_BUCKET=%BUCKET_DOCS%,COLA_DRIVER=en_proceso,IA_DRIVER=simulado,IA_RESCATE_HABILITADO=false,AUTO_DECISION_DOCUMENTAL_HABILITADA=false,AWS_S3_CONTINGENCIA_ENABLED=false,CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO=false,SINU_DRIVER=simulado,CORREO_DRIVER=consola,METRICAS_HABILITADAS=false,LOG_NIVEL=info,DOTENV_CONFIG_QUIET=true,GCP_PROYECTO=%PROYECTO%,GCP_REGION=%REGION% ^
  --set-secrets=DB_PASSWORD=%SECRETO_DB_APP%:latest,JWT_SECRETO=%SECRETO_JWT%:latest,CONTINGENCIA_S3_CLAVE_PII=%SECRETO_CLAVE_PII%:latest!AUTH_SECRETOS! ^
  --quiet || goto :fin_error
echo   ✓ %SERVICIO_API% desplegado
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:web
call :imagen_publicada %IMAGEN_WEB% || goto :fin_error
set "URL_API="
for /f "delims=" %%u in ('gcloud run services describe %SERVICIO_API% --project^=%PROYECTO% --region^=%REGION% --format^="value(status.url)" 2^>nul') do set "URL_API=%%u"
if not defined URL_API (echo   ✗ No existe %SERVICIO_API%: despliegue primero la etapa api. & goto :fin_error)
echo.
echo ▸ Servicio %SERVICIO_WEB% · estáticos + proxy /api → %URL_API%
call :confirmar "Desplegar %SERVICIO_WEB% con la imagen %ETIQUETA%" || goto :fin_error
call gcloud run deploy %SERVICIO_WEB% --project=%PROYECTO% --region=%REGION% --image=%IMAGEN_WEB% ^
  --set-env-vars=API_URL=!URL_API! --allow-unauthenticated ^
  --port=8080 --memory=256Mi --cpu=1 --min-instances=0 --max-instances=4 --quiet || goto :fin_error
echo   ✓ %SERVICIO_WEB% desplegado
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
:comprobar
echo.
echo ▸ Comprobación posterior (solo lectura)
set "URL_WEB="
for /f "delims=" %%u in ('gcloud run services describe %SERVICIO_WEB% --project^=%PROYECTO% --region^=%REGION% --format^="value(status.url)" 2^>nul') do set "URL_WEB=%%u"
if defined URL_WEB (
  echo   Web: !URL_WEB!
  for /f %%c in ('curl -s -o nul -w "%%{http_code}" --max-time 90 "!URL_WEB!/api/v1/salud"') do echo   GET /api/v1/salud por la web → %%c
) else echo   AVISO: %SERVICIO_WEB% no está desplegado
echo.
echo   Últimas ejecuciones de los Jobs:
call gcloud run jobs executions list --project=%PROYECTO% --region=%REGION% --job=%JOB_MIGRA% --limit=3 2>nul
call gcloud run jobs executions list --project=%PROYECTO% --region=%REGION% --job=%JOB_S3% --limit=3 2>nul
echo.
echo   Evaluación S3: confirme con «evaluacion-s3-estado» que llamadas_list NO cambia (sin redescubrimiento)
echo   y que existe UNA sola ejecución en marcha (la migrada).
goto :fin_ok

rem ═══════════════════════════════════════════════════════════════════════════
rem Subrutinas
:comprobar_git
for /f "delims=" %%r in ('git rev-parse --abbrev-ref HEAD 2^>nul') do set "RAMA=%%r"
set "SUCIO="
for /f "delims=" %%l in ('git status --porcelain 2^>nul') do set "SUCIO=1"
if defined SUCIO (
  echo   ✗ El árbol Git tiene cambios sin confirmar: la imagen no correspondería al commit %ETIQUETA%.
  exit /b 1
)
echo   ✓ Git limpio · rama %RAMA% · etiqueta %ETIQUETA%
exit /b 0

:existe_secreto
rem Solo comprueba que el secreto EXISTE; jamás lee ni imprime su valor.
call gcloud secrets describe %~1 --project=%PROYECTO% >nul 2>&1
exit /b %errorlevel%

:coincide
rem %1 = NOMBRE de una variable de entorno; %2 = expresión regular .NET (sin acento circunflejo: CALL lo duplica).
rem El valor lo lee PowerShell del entorno: nunca se interpola en el comando ni se imprime.
powershell -NoProfile -NonInteractive -Command "if ([string][Environment]::GetEnvironmentVariable('%~1') -cmatch '%~2') { exit 0 } else { exit 1 }" >nul 2>&1
exit /b %errorlevel%

:imagen_publicada
call gcloud artifacts docker images describe %~1 --project=%PROYECTO% >nul 2>&1 && exit /b 0
echo   ✗ No existe la imagen %~1 en Artifact Registry (etapas construir y publicar, o defina SIPRA_ETIQUETA).
exit /b 1

:cuenta_servicio
rem La cuenta de servicio es EXPLÍCITA (SA, fijada arriba o por el entorno); no se calcula con gcloud.
if not defined SA (echo   ✗ Falta SA ^(cuenta de servicio de ejecución^). & exit /b 1)
exit /b 0

:confirmar
echo.
set "RESPUESTA="
set /p "RESPUESTA=  %~1. Escriba SI para continuar: "
if /i "%RESPUESTA%"=="SI" exit /b 0
echo   Cancelado: no se hizo nada.
exit /b 1

:confirmar_texto
echo.
set "RESPUESTA="
set /p "RESPUESTA=  %~2: "
if "%RESPUESTA%"=="%~1" exit /b 0
echo   Cancelado: el texto no coincide; no se hizo nada.
exit /b 1

:fin_ok
popd
if defined CP_ANTERIOR chcp %CP_ANTERIOR% >nul
endlocal
exit /b 0

:fin_error
popd
if defined CP_ANTERIOR chcp %CP_ANTERIOR% >nul
endlocal
exit /b 1
