# SIPRA PRÁCTICAS — Documento técnico

**Sistema Integrado de Prácticas y Relacionamiento Académico-Empresarial**
Corporación Unificada Nacional de Educación Superior · Dirección de Operaciones

| Campo | Valor |
|---|---|
| Versión del documento | 0.18.4 |
| Fecha | 30 de octubre de 2026 |
| Estado del desarrollo | Proceso base del SGP (0.12), mejoras del Área de Prácticas (0.13), diseño SIPRA (0.14), movimiento de la interfaz (0.15), lectura documental con OpenAI y costos (0.16), paquete de transferencia (0.17) y repositorio independiente (0.17.1) |
| Commit de referencia | `161ef40` y siguientes de `main` (es el `4fff78f` del repositorio original: el historial se reescribió al separar la carpeta con `git subtree split`) |
| Repositorio | `ironfuentes-netizen/sipra-practicas` (repositorio privado independiente desde el 14 de octubre de 2026; antes vivió como carpeta `sipra/` del repositorio `Productoacademico`, rama `claude/sipra-practicas-setup-l0zasi`) |
| Rama principal | `main` |

> **Este es el único documento técnico del proyecto.** Se actualiza en cada
> avance y reemplaza cualquier versión anterior. No se generan documentos
> paralelos: lo que no está aquí, no está documentado.

---

## Índice

1. [Qué se construyó](#1-qué-se-construyó)
2. [Arquitectura](#2-arquitectura)
3. [Modelo de datos](#3-modelo-de-datos)
4. [Catálogo de estados y transiciones](#4-catálogo-de-estados-y-transiciones)
5. [Matriz de roles y permisos](#5-matriz-de-roles-y-permisos)
6. [Modelo de seguridad](#6-modelo-de-seguridad)
7. [Pipeline de validación documental](#7-pipeline-de-validación-documental)
8. [Cumplimiento normativo](#8-cumplimiento-normativo)
9. [Autenticación y el modo abierto de pruebas](#9-autenticación-y-el-modo-abierto-de-pruebas)
10. [Despliegue en Google Cloud](#10-despliegue-en-google-cloud)
11. [Observabilidad](#11-observabilidad)
12. [Operación local](#12-operación-local)
13. [Pruebas](#13-pruebas)
14. [Cumplimiento del estándar de la Fábrica de Software](#14-cumplimiento-del-estándar-de-la-fábrica-de-software)
15. [Estado por módulo y trabajo pendiente](#15-estado-por-módulo-y-trabajo-pendiente)
16. [Decisiones tomadas y su justificación](#16-decisiones-tomadas-y-su-justificación)
17. [Proceso base del SGP: paridad con la plataforma actual](#17-proceso-base-del-sgp-paridad-con-la-plataforma-actual)
18. [Sistema de diseño SIPRA](#18-sistema-de-diseño-sipra)
19. [Lectura documental asistida con OpenAI y costos](#19-lectura-documental-asistida-con-openai-y-costos)
20. [Guía de transferencia](#20-guía-de-transferencia)
21. [Bitácora de cambios](#21-bitácora-de-cambios)

---

## 1. Qué se construyó

Una plataforma institucional que automatiza la verificación documental del
proceso de prácticas profesionales, produce evidencia de cumplimiento
normativo verificable y libera capacidad de acompañamiento docente.

El problema no es la ausencia de un sistema. Es una desproporción aritmética:
cada tutor acompaña cerca de 1.000 estudiantes y el proceso genera entre 90.000
y 125.000 documentos por semestre. Revisar 56 documentos diarios además de la
carga docente no es materialmente posible. El objetivo del pipeline es reducir
del 100 % a un rango del 10 % al 15 % la proporción de documentos que requieren
revisión humana.

**Lo que hoy funciona de extremo a extremo y está verificado:**

| Capacidad | Verificación |
|---|---|
| Ingreso por selección de perfil, sin contraseña | Seis perfiles operativos en el ambiente de pruebas |
| Alcance de visibilidad por rol | El estudiante ve 1 expediente; la empresa, 2; el administrador, 3 |
| Compuerta de afiliación a ARL | Bloquea sin afiliación, con afiliación del mismo día y con afiliación posterior |
| Verificación de tipo real por firma binaria | Un `.txt` renombrado a `.pdf` se rechaza |
| Forense de PDF | Un certificado con productor `Microsoft Word` cae a banda roja y cortocircuita antes de consumir IA |
| Filtro antidiscriminación | Bloquea con la norma citada; el bloqueo queda en auditoría |
| Auditoría inmutable | `UPDATE` y `DELETE` rechazados por el motor, incluso ante SQL directo |
| Aislamiento entre empresas | 10 pruebas automatizadas; condición de despliegue |
| Formulario Único de Registro | Un registro vigente por estudiante y periodo; modalidad y fechas fijas; ventana del periodo; sin fines de semana; correo con los documentos por momento |
| Carta de presentación | PDF idéntico en cada reimpresión; se expide sin plazo y es válida hasta la fecha límite de registro del periodo (después, «No vigente») |
| Bitácora y cierre | El proceso cierra cuando concurren el 100 % aprobado y la calificación; «Evalúa tu proceso» es opcional (0.68.0); 3,0 aprueba; administración puede hacer un cierre excepcional con motivo |
| Solicitud de ARL | Validación automática del manual del portal con recomendación; el auxiliar decide; el certificado queda en el expediente |
| Reportes del SGP | Prácticas, bitácoras (cuatro tipos) y cartas en Excel con las columnas del manual; el libro generado se abre en la prueba |

---

## 2. Arquitectura

### 2.1 Decisión de estructura

El proyecto es un repositorio propio (`ironfuentes-netizen/sipra-practicas`),
organizado como monorepo de espacios de trabajo de npm. Hasta el 13 de octubre
de 2026 vivió como carpeta `sipra/` del repositorio de *Producto Académico*; esa
aplicación sigue publicándose en Netlify desde su repositorio y no comparte
código, datos ni despliegue con esta.

```
sipra-practicas/
├── apps/
│   ├── api/                    NestJS · arquitectura hexagonal
│   │   └── src/
│   │       ├── domain/         Modelos y reglas de negocio puras
│   │       ├── application/    Casos de uso y DTO
│   │       └── infrastructure/ Adaptadores, controladores, persistencia
│   └── web/                    Angular · componentes standalone y signals
├── infra/
│   ├── docker/                 Entorno local y observabilidad
│   └── gcp/                    Cloud Build y aprovisionamiento
└── docs/DOCUMENTO-TECNICO.md   Este documento
```

### 2.2 Arquitectura hexagonal (puertos y adaptadores)

La regla de dependencia es la garantía central: **las dependencias de código
fuente solo apuntan hacia adentro.** El dominio no conoce NestJS, ni TypeORM,
ni Google Cloud.

```
   ┌─────────────────────────────────────────────────────────────┐
   │  infrastructure/  (adaptadores)                             │
   │  ┌───────────────────────────────────────────────────────┐  │
   │  │  application/  (casos de uso)                         │  │
   │  │  ┌─────────────────────────────────────────────────┐  │  │
   │  │  │  domain/                                        │  │  │
   │  │  │  entidades · servicios de dominio · PUERTOS     │  │  │
   │  │  └─────────────────────────────────────────────────┘  │  │
   │  └───────────────────────────────────────────────────────┘  │
   └─────────────────────────────────────────────────────────────┘
              ▲ las flechas de dependencia apuntan hacia adentro
```

Esta regla **no es una convención de estilo: la hace cumplir el linter.**
`apps/api/eslint.config.mjs` prohíbe que `src/domain/**` importe `@nestjs/*`,
`typeorm`, `@google-cloud/*`, `fastify` o `pg`. Un intento rompe `npm run lint`,
que valida esta regla.

Consecuencia práctica: cambiar de proveedor de IA, de almacenamiento o de
fuente de RUES es cambiar **una línea** en `app.module.ts`.

### 2.3 Puertos definidos por el dominio

| Puerto | Adaptadores disponibles |
|---|---|
| `UsuarioRepositoryPort`, `PracticaRepositoryPort`, `DocumentoRepositoryPort`, `EmpresaRepositoryPort`, `ObligacionRepositoryPort`, `VacanteRepositoryPort`, `AuditoriaRepositoryPort` | PostgreSQL vía TypeORM |
| `AlmacenamientoPort` | Disco local · Cloud Storage |
| `ExtraccionIaPort` | Simulado determinístico (capa de texto del PDF) · **OpenAI (Responses API, salida JSON estricta)** · API de Anthropic · **Local** (`ExtraccionLocalAdapter`, token `EXTRACCION_LOCAL`) para los tipos de procesamiento solo local (§19.1) |
| `CoherenciaCruzadaPort` | Determinístico sobre extracciones |
| `RuesPort` | Simulado (pendiente el convenio de acceso real) |
| `SinuPort` | Simulado (pendiente la definición de Tecnología) |
| `NotificacionPort` | Consola · Google Workspace (adaptador construido; la cuenta de servicio con delegación no se ha activado en ningún ambiente) |

### 2.4 Stack tecnológico

Corresponde al manual *Estándares, Arquitectura y Stack Tecnológico* de la
Fábrica de Software CUN, versión 2.0.

| Capa | Tecnología | Versión |
|---|---|---|
| Backend | NestJS con adaptador **Fastify** | 11.1.6+ |
| Arquitectura backend | Hexagonal (puertos y adaptadores) + SOLID | — |
| ORM | TypeORM, esquema gobernado por migraciones | 0.3.27+ |
| Base de datos | PostgreSQL (Cloud SQL) | 16/18 |
| Caché | Redis (Memorystore) | 7 |
| Frontend | Angular, componentes standalone, signals, `OnPush` | 20.3+ |
| Documentación de API | OpenAPI v3 vía `@nestjs/swagger` | — |
| Observabilidad | `prom-client` → Prometheus → Grafana | — |
| Contenedores | Docker multi-etapa | — |
| Control de versiones | GitHub Flow | — |

---

## 3. Modelo de datos

### 3.1 Diccionario de tablas

| Tabla | Propósito | Notas |
|---|---|---|
| `usuarios` | Identidad y alcance | `rol` restringido por `CHECK`; `escuelas` es `text[]` |
| `empresas` | Registro único para prácticas y bolsa | `nit_numero` único; `senales` en `jsonb` |
| `practicas` | Expediente de práctica | Lleva la compuerta ARL como `CHECK`; desde 0.12 guarda el FUR (`numero_fur` por identidad, empresa como texto, vacante, nota, cierre) y un registro no anulado por estudiante y periodo |
| `documentos` | Soportes versionados | `hash_sha256` indexado; `banderas` y `extraccion` en `jsonb` |
| `obligaciones` | Obligaciones normativas con vencimiento | Única por `(practica_id, tipo)` |
| `vacantes` | Bolsa de empleo | Llaves foráneas a los cuatro catálogos oficiales |
| `postulaciones` | Postulaciones del estudiante | Única por `(vacante_id, estudiante_id)` |
| `habilitaciones_bolsa` | Habilitación **con vigencia**, no atributo del estudiante | Permite suspender o extender a egresados sin tocar el modelo |
| `auditoria` | Registro inmutable | Sin `UPDATE` ni `DELETE` |
| `parametros` | Sobrescrituras de los parámetros operativos (M12) | El catálogo vive en el código |
| `periodos_academicos` | Periodos con sus ventanas (`jsonb`), cronograma (jornadas de inducción, fecha de cargue), modalidades ofertadas y sincronización | Tres calendarios: presencial, virtual y 335; la ventana `solicitud_arl` se deriva del límite de dos meses |
| `cartas_presentacion` | Cartas generadas, con el contenido y su hash | Reimpresión idéntica; reporte de cartas |
| `bitacora_entradas` | Bitácora de la práctica | Solo `SELECT` e `INSERT` para `sipra_app`; «Evalúa tu proceso» único por práctica |
| `solicitudes_arl` | Solicitudes de ARL del portal | Una viva (radicada o aprobada) por práctica; `CHECK` de motivos y de certificado |
| `pqrs` | Peticiones, quejas, reclamos y sugerencias del estudiante | Radicado secuencial; `CHECK` de categoría (las dieciséis de la ayuda), tipo y estado; la unificada apunta al radicado inicial |

### 3.2 Catálogos oficiales

El modelo **no admite texto libre** en ocupación, actividad económica,
ubicación ni nivel educativo. Son tablas de referencia con llave foránea:

| Tabla | Catálogo |
|---|---|
| `cat_cno` | CNO / CIUO-08 A.C. |
| `cat_ciiu` | CIIU Rev. 4 A.C. |
| `cat_divipola` | DIVIPOLA (DANE) |
| `cat_nivel_educativo` | Lista tasada de niveles educativos |
| `cat_escuela` | Escuelas de la CUN |

Los catálogos se cargan con un **ingestor con verificación de completitud**
(`npm run catalogos:cargar`), no con semillas sueltas. El manifiesto
`catalogos/manifiesto.json` declara para cada catálogo su fuente oficial, su URL
y su **estado real**, y el ingestor **falla** si un catálogo se declara
`completo` y el conteo no coincide.

| Catálogo | Estado | Cobertura |
|---|---|---|
| DIVIPOLA — departamentos | completo | 33 de 33 |
| DIVIPOLA — municipios | **parcial** | 81 de 1.122 |
| CIIU Rev. 4 A.C. | **parcial** | 21 de 21 secciones · 90 de 525 clases |
| CNO / CIUO-08 A.C. | **parcial** | 10 de 10 grandes grupos · 106 de 436 ocupaciones |
| Niveles educativos | completo | 11 de 11 |

**Por qué están parciales y no inventados.** Los archivos del DANE no son
alcanzables desde el entorno de construcción, y el único espejo público
disponible no trae los códigos oficiales. Fabricar 1.122 códigos DIVIPOLA de
memoria habría producido un catálogo que se ve completo y está mal: sobre él se
construyen reportes que se radican ante una entidad y quedan en firme.

La decisión fue **construir el mecanismo y declarar la carencia**, no simularla.
Reemplazar un catálogo es sustituir su CSV, ajustar el manifiesto y volver a
ejecutar el ingestor.

### 3.3 Restricciones que viven en la base

La aplicación no es la única línea de defensa. El motor rechaza:

```sql
-- Una práctica activa sin afiliación anterior al inicio no puede existir.
CONSTRAINT ck_practicas_compuerta_arl CHECK (
  estado <> 'activa'
  OR modalidad IN ('validacion_experiencia', 'combinacion_funciones')
  OR (arl_verificada
      AND arl_fecha_afiliacion IS NOT NULL
      AND fecha_inicio IS NOT NULL
      AND arl_fecha_afiliacion::date < fecha_inicio::date)
)

-- Una decisión sin justificación no es una decisión.
CONSTRAINT ck_documentos_justificacion CHECK (
  estado NOT IN ('aprobado','rechazado') OR justificacion_decision IS NOT NULL
)

-- Vigencia máxima de seis meses (Resolución 2605 de 2014).
CONSTRAINT ck_vacantes_vigencia CHECK (
  vigente_hasta IS NULL OR publicada_en IS NULL
  OR vigente_hasta <= publicada_en + interval '6 months'
)
```

### 3.4 El estado de los catálogos bloquea los reportes

`cat_estado` no es metadata decorativa. El módulo M9 la consulta antes de emitir
cualquier archivo para la Unidad del SPE:

- En `dev` y `qa` genera igual, con **advertencias** y marcado como borrador,
  para poder trabajar el formato.
- En `pre` y `prod` **se niega a generar** mientras un catálogo requerido —CNO,
  CIIU, DIVIPOLA de municipios, niveles educativos— siga incompleto.

Un archivo con códigos fuera de la nomenclatura oficial se radica, queda en
firme y luego hay que corregirlo ante la entidad. Es más barato no emitirlo.

```bash
npm run catalogos:estado   # informe de cobertura; sale con código 1 si falta alguno
```

### 3.5 Migraciones

`synchronize: true` está **prohibido**. El esquema se gobierna exclusivamente
por migraciones numeradas y ejecutables en secuencia:

| Migración | Contenido |
|---|---|
| `1756000000000-EsquemaInicial` | Catálogos, tablas operativas, índices, restricciones y disparador de inmutabilidad |
| `1756000001000-RolAplicacionMinimoPrivilegio` | Rol `sipra_app` con los permisos estrictamente necesarios |
| `1756000002000-CatalogosYEstado` | Departamentos, jerarquía de CNO y CIIU, y la tabla `cat_estado` que gobierna el bloqueo de reportes |
| `1756000003000-ParametrosOperativos` | Tabla `parametros` (M12) |
| `1756000004000-ModalidadesRealesYEtapas` | Modalidades vigentes de la CUN y etapas del expediente |
| `1756000005000-ProcesoBaseSgp` | `permiso` en usuarios, rol `auxiliar`, estados `anulada` y `reprobada`, tabla `periodos_academicos` |
| `1756000006000-FormularioUnicoRegistro` | Columnas del FUR, consecutivo `numero_fur`, unicidad por periodo, tabla `cartas_presentacion` |
| `1756000007000-BitacoraYCierre` | Tabla `bitacora_entradas` (solo agregar), «Evalúa tu proceso» único, coherencia del cierre |
| `1756000008000-SolicitudesArl` | Tabla `solicitudes_arl` con una solicitud viva por práctica |
| `1756000009000-CronogramaYPqrs` | Calendario `335`, columnas de cronograma en periodos, ventana `solicitud_arl` derivada del registro FUR, cuatro tipos documentales nuevos, tabla `pqrs` |

---

## 4. Catálogo de estados y transiciones

### 4.1 Práctica

```
  inscrita ──► documentacion ──► en_validacion ──►[ARL]──► activa ──► finalizada ──► certificada
     │              │                  │                      │
     │              │                  │                      ▼
     │              │                  │                 suspendida ──► activa
     │              │                  │                      │
     └──────────────┴──────────────────┴──────────────────────┴──► cancelada
     │
     └──► finalizada   (arista prevista para modalidades sin afiliación nueva;
                        hoy ningún caso de uso la invoca: ver sección 15)
```

`[ARL]` marca la compuerta: el paso de `en_validacion` a `activa` exige
afiliación verificada con fecha **anterior** al inicio. Ninguna configuración
ni rol la omite. Las únicas exenciones son la validación de experiencia
laboral y la combinación de funciones, porque la persona ya está afiliada por
su empleador y no hay afiliación nueva que verificar.

Estados terminales: `certificada` y `cancelada`.

### 4.2 Documento

```
  recibido ──► analizando ──┬──► auto_aprobado ──► aprobado
                            ├──► en_revision   ──► aprobado | rechazado
                            ├──► ilegible      ──► (reenvío)
                            └──► devuelto      ──► (reenvío)
```

**Idempotencia y decisiones terminales.** `aprobado`, `devuelto` y `rechazado` son
terminales para el pipeline: ningún resultado automático los sobrescribe. El estado
`analizando` ahora se usa como **reclamo** del procesamiento (§7.15): solo quien pasa
`recibido → analizando` con una sentencia condicional ejecuta las capas.

**`ilegible` y `rechazado` son estados distintos.** Un documento ilegible se
devuelve para reenvío con motivo en lenguaje comprensible; no constituye una
decisión negativa sobre el estudiante. La distinción es normativa, no cosmética.

### 4.3 Empresa

```
  solicitud_recibida ──► en_verificacion ──┬──► habilitada ──► suspendida ──► habilitada
                              ▲            ├──► requiere_info ──┘
                              └────────────┴──► rechazada  (terminal)
```

### 4.4 Vacante y postulación

```
  Vacante:      borrador ──► en_validacion ──► publicada ──► reportada_spe ──► cerrada | vencida
  Postulación:  postulado ──► en_revision_empresa ──► preseleccionado ──► remitido ──► colocado | descartado
```

`remitido` y `colocado` son los únicos eventos que alimentan el informe mensual
al SPE. El resto es operación interna.

---

## 5. Matriz de roles y permisos

| Operación | Estudiante | Docente facilitador (tutor) | Coordinador | Auxiliar | Administrador | Empresa | Extensión |
|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| Ver su propio expediente | ✓ | — | — | — | — | — | — |
| Ver expedientes de su escuela | — | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| Ver expedientes de sus practicantes | — | — | — | — | — | ✓ | — |
| Registrar la práctica (FUR) | ✓ | — | ✓ (administrativo) | — | ✓ | — | — |
| Emitir carta de presentación digital (PDF con referencia y QR) | ✓ (la suya, sin plazo) | ✓ (su alcance) | ✓ (coordinador y analista, su alcance) | ✓ | ✓ (institucional, 0.69.0; no anula) | — | — |
| Modificar la práctica registrada (vacante, remuneración, responsable ARL, modalidad; G5) | — | fechas (asignado) | ✓ (coordinador y analista) | — | ✓ + edición amplia (0.68.0) | — | — |
| Cargar documentos | ✓ | ✓ | ✓ | — | ✓ | — | — |
| Decidir sobre documentos | — | ✓ | ✓ | solo `certificado_eps` | ✓ | — | — |
| Operar la validación de EPS (evidencia, reserva, consulta ADRES asistida) | resultado reducido | — | ✓ | ✓ | ✓ | — | — |
| Aprobar el plan de mejoramiento | — | ✓ | ✓ | — | — | — | — |
| Escribir en la bitácora | mensaje, «Evalúa tu proceso» | todos los tipos | mensaje, plazo, calificación | — | mensaje, plazo, calificación | — | — |
| Calificar y cerrar | — | ✓ (asignado) | ✓ | — | ✓ | — | — |
| Radicar solicitud de ARL | ✓ | — | ✓ | ✓ | ✓ | — | — |
| Decidir solicitud de ARL | — | ✓ | ✓ | ✓ | ✓ | — | — |
| Remitir certificado de ARL | — | — | ✓ | ✓ | ✓ | — | — |
| Ver puntaje y banderas internas | — | ✓ | ✓ | — | ✓ | — | — |
| Cambiar el estado de la práctica (estado operativo; G5) | — | ✓ asignado (sin Anulado ni retroceso) | ✓ (coordinador y analista) | — | ✓ + retroceso y cierre excepcional | — | — |
| Consultar el historial de cambios de la práctica (solo lectura, 0.68.0) | — | ✓ (asignado) | ✓ | — | ✓ | — | — |
| Registrar afiliación a ARL | — | — | ✓ | ✓ | ✓ | — | — |
| Asignar docente facilitador (manual) y distribuir estudiantes por periodo (G6) | — | — | ✓ (coordinador y analista) | — | — | — | — |
| Sincronizar docentes desde SINU (sin cambios en G6) | — | — | ✓ (área) | — | ✓ | — | — |
| Gestión de usuarios y de periodos | — | — | — (0.39.1: administrador y director) | — | ✓ | — | — |
| Reportes del SGP | — | ✓ (su alcance) | ✓ | ✓ | ✓ | — | — |
| Habilitar empresas | — | — | — | — | ✓ | — | — |
| Publicar vacantes | — | — | — | — | ✓ | ✓ | ✓ |
| Consultar la auditoría | — | — | — | — | ✓ | — | — |

**Gobierno ampliado de la práctica (0.68.0, validación con usuarios).** Matriz en `rol.vo.ts`; la API autoriza
**por campo** (403 si se pide un campo no permitido, nunca se ignora en silencio) y por destino:

| Acción | Docente facilitador (solo prácticas asignadas) | Coordinador y analista | Administrador |
|---|:--:|:--:|:--:|
| Corregir fechas de inicio y fin | ✓ | ✓ | ✓ |
| Vacante/FUR, remuneración, responsable ARL, modalidad | — | ✓ | ✓ |
| Periodo, empresa (razón social y NIT), docente, horas, nota | — | — | ✓ |
| Estados En práctica, Reprobado, Cerrado | ✓ | ✓ | ✓ |
| Anulado | — | ✓ | ✓ |
| Retroceso a «Inscrito» (desde En práctica, Reprobado o Cerrado; nunca desde Anulado) | — | — | ✓ |
| Cierre excepcional sin el 100 % documental | — | — | ✓ |
| Corregir una práctica ya terminada (fechas, periodo, empresa, docente, horas, nota) | — | — | ✓ |

Integridad que nadie omite: fin ≥ inicio; con la práctica en curso, el inicio sigue siendo posterior a la afiliación ARL
(compuerta en dominio y `CHECK`); la modalidad debe estar ofertada en el periodo y, si lo exige, las fechas dentro de él; el
periodo debe existir y no duplicar el registro del estudiante (409); el docente debe ser docente facilitador con la escuela
en su alcance; la nota va de 0,0 a 5,0 y debe ser coherente con el estado («Cerrado» ≥ 3,0, «Reprobado» < 3,0); con la
práctica terminada, la vacante y la modalidad exigen retrocederla antes. El NIT se vincula a la empresa habilitada que
coincida. Las obligaciones abiertas que dependen de las fechas se reprograman (ARL = inicio − 1, plaza = inicio,
certificación = fin + 30); las cumplidas no se tocan. La asignación manual de G6 sigue siendo de coordinación y analista;
administración cambia el docente con la edición amplia.

**Trazabilidad.** Cada cambio guarda en `auditoria` (inmutable) actor, rol, fecha, motivo y `cambios` `{ campo: { de, a } }`.
Los datos personales (jefe inmediato: nombre, correo y teléfono; salario) se registran solo como `{ datoPersonal: true }`,
sin valor. La nota se registra en claro (dato académico). `GET /api/v1/practicas/:id/historial` proyecta esa auditoría en
solo lectura (usuario, rol, fecha y hora, campo, anterior, nuevo, motivo, y marcas de retroceso o cierre excepcional); enmascara
también los datos personales de registros anteriores a 0.68.0 y omite las consultas. No hay ruta para editarlo ni borrarlo.
Pestaña «Historial» en el expediente.

**Gobierno y operación (G1, corregido en 0.39.1).** La columna «Coordinador»
vale para **coordinador y analista** (operación de prácticas). El **director no
es un coordinador con más permisos**: es gobierno más supervisión institucional,
y no hereda las escrituras operativas.

| Capacidad | Administrador | Director | Coordinador | Analista |
|---|:--:|:--:|:--:|:--:|
| Gestionar periodos (crear, habilitar/deshabilitar) | ✓ | ✓ | — | — |
| Gestionar usuarios administrativos | ✓ todos | ✓ solo operativos¹ | — | — |
| Ver la institución (prácticas, expedientes, documentos, bitácora, reportes, cumplimiento) | ✓ | ✓ lectura | según `escuelas`² | según `escuelas`² |
| Modificar la práctica y cambiar su estado operativo (G5, 0.43.0; ampliado en 0.68.0) | ✓ amplia | — | ✓ | ✓ |
| Distribuir estudiantes entre docentes facilitadores y asignar docente manualmente (G6, 0.44.0) | — | — | ✓ | ✓ |
| Decidir documentos | ✓ | — | ✓ | ✓ |
| Operar y supervisar Mesas (EPS, RUT, Cámara, Actas, Validación Documental) | ✓ | — | ✓ | ✓ |
| Operar ARL (radicar, decidir, remitir certificado, registrar afiliación) | ✓ | — | ✓ | ✓ |
| Administración técnica (empresas, auditoría, parámetros) | ✓ | — | — | — |

¹ Coordinador, analista, auxiliar, docente y extensión. Solo el administrador
crea, modifica o inhabilita administradores y directores.
² Vacío = Área de Prácticas, institucional; con escuelas, solo las suyas. El
director es siempre institucional (no se le guardan escuelas).

La supervisión de las Mesas incluye **liberar reservas ajenas**, que es una
escritura: por eso el director no la tiene. Una supervisión de solo lectura para
el director se definirá cuando se pida, como capacidad propia.

**`@Roles(...)` significa exactamente los roles declarados**; no hay expansión de
grupos. Las rutas de operación declaran `Rol.COORDINADOR, Rol.ANALISTA`; las de
lectura del director lo nombran a él; las de gobierno, `Rol.ADMINISTRADOR,
Rol.DIRECTOR`. Las capacidades viven en `domain/value-objects/rol.vo.ts`:
`esCoordinacionOperativa`, `escuelasDeCoordinacion`,
`esCoordinacionInstitucional` (coordinador o analista sin escuelas; nunca el
director), `puedeSupervisarInstitucionalmente`, `puedeGestionarPeriodos`,
`puedeGestionarUsuarios`, `rolesGestionablesPor` y `puedeModificarPractica`. La
interfaz compara roles de forma exacta (`core/auth/roles.ts`, `tieneRol`), solo
para decidir qué muestra.

Además del rol, cada usuario administrativo lleva un **permiso** de `consulta` o
`escritura` (SGP, gestión de usuarios). El permiso viaja en el token y una guardia
global (`permiso-escritura.guard.ts`) rechaza toda operación de escritura de un
usuario de consulta, sin importar la ruta.

**Alcance de visibilidad** (`domain/value-objects/rol.vo.ts`):

| Rol | Alcance |
|---|---|
| Estudiante | Solo el expediente cuyo `estudiante_id` coincide con su identidad |
| Empresa | Solo expedientes cuyo `empresa_id` coincide con su organización |
| Tutor | Sus asignados más las escuelas de su alcance |
| Coordinador | Las escuelas de su alcance; **sin escuelas es la coordinación del Área de Prácticas**, con alcance institucional |
| Auxiliar, Administrador, Extensión | Institucional |

---

## 6. Modelo de seguridad

### 6.1 Principios aplicados

**La identidad se resuelve siempre desde el token de sesión, nunca desde un
parámetro del cliente.** `JwtAuthGuard` construye el actor exclusivamente a
partir del JWT verificado; no existe forma de pedir «actuar como otro».

**El alcance se aplica acotando la consulta, no filtrando resultados.**
`PracticaRepositoryAdapter.condiciones()` traduce el alcance a condiciones SQL:
un expediente fuera del alcance nunca sale de la base.

**El filtrado de columnas ocurre en el servidor.** El estudiante no recibe el
puntaje de riesgo ni las banderas internas porque no se le envían — no se le
ocultan en la interfaz.

**Errores genéricos.** Un expediente fuera de alcance devuelve `404 Expediente
no encontrado`, idéntico al de un expediente inexistente: la respuesta no
confirma la existencia del registro. El intento queda en auditoría.

### 6.2 Defensa en profundidad

| Control | Aplicación | Base de datos |
|---|:--:|:--:|
| Compuerta ARL | `Practica.verificarCompuertaArl()` | `CHECK ck_practicas_compuerta_arl` |
| Decisión con justificación | `DecisionSinJustificacionError` | `CHECK ck_documentos_justificacion` |
| Auditoría inmutable | Solo se escribe hacia adelante | Disparador + revocación de `UPDATE`/`DELETE` |
| Catálogos sin texto libre | Validación de DTO | Llaves foráneas |
| Vigencia de vacantes | `Vacante.publicar()` | `CHECK ck_vacantes_vigencia` |

Verificación ejecutada contra la base real, incluso como superusuario:

```
UPDATE auditoria  → ERROR: La tabla auditoria es inmutable: no admite UPDATE
DELETE FROM auditoria → ERROR: La tabla auditoria es inmutable: no admite DELETE
INSERT práctica activa sin ARL → ERROR: viola ck_practicas_compuerta_arl
```

### 6.3 Mínimo privilegio en la base

El rol `sipra_app` recibe:

| Objeto | Permisos |
|---|---|
| Tablas operativas | `SELECT`, `INSERT`, `UPDATE`, `DELETE` |
| Catálogos | `SELECT` |
| `auditoria` | `SELECT`, `INSERT` — **nunca** `UPDATE` ni `DELETE` |

### 6.4 Superficie pública

**Política de acceso obligatoria (0.17.3).** Toda ruta declara exactamente una de
`@Publico()`, `@Autenticado()` (cualquier sesión) o `@Roles(...)`. `RolesGuard`
**rechaza** la ruta que no declare ninguna: olvidar `@Roles` ya no abre el acceso.
`test/autorizacion-rutas.spec.ts` recorre todos los controladores y falla ante
una ruta sin política o ante una ruta pública nueva que no se haya decidido allí.

Rutas sin sesión (las únicas): `auth/modo`, `auth/perfiles` y `auth/ingresar`
(solo con el ingreso abierto de `dev`), `auth/oidc/inicio` y `auth/oidc/callback`,
`empresas/solicitudes`, `empresas/nit/verificar`, `salud`, `documentos/descarga`
(la firma es la credencial, §6.5), `trabajos/procesar` (solo con `cloud_tasks`,
token de servicio) y `metrics` (token de scraping).

- **`/metrics`** existe solo con `METRICAS_HABILITADAS=true` **y** `METRICAS_TOKEN`
  (≥ 32 caracteres, `Authorization: Bearer`, comparación en tiempo constante); si
  falta cualquiera responde 404. Fuera de `dev` el token es obligatorio al arrancar
  (o `METRICAS_HABILITADAS=false`). nginx tampoco lo publica por el origen web.
- **`/trabajos/procesar`** solo responde con `COLA_DRIVER=cloud_tasks`, y exige un
  id_token de la cuenta de servicio emitido para `WORKER_URL`. Con la cola en
  proceso el trabajo corre dentro del servicio y el endpoint no existe (404).
- **Swagger** (`/docs/dev-only/swagger`) solo con `SIPRA_AMBIENTE=dev`.

**El formulario de solicitud de empresa es la superficie expuesta sin
autenticación que recibe datos.** Realiza una sola operación: insertar una solicitud. Protegido
con campo trampa (`sitioWebAlterno`) y validación de NIT.

La respuesta es **idéntica en todos los casos, incluso cuando el NIT ya está
registrado**. Confirmarlo convertiría el formulario en un verificador público
de qué empresas trabajan con la institución y permitiría enumerarlas.

Una solicitud no es una organización: mientras el administrador no apruebe, no
hay tenant, ni usuario, ni acceso.

### 6.5 Documentos

- Verificación del tipo real por **firma binaria**, no por extensión ni por
  encabezado declarado.
- Ruta de almacenamiento **no adivinable**: 16 bytes aleatorios por documento.
- Enlaces firmados de vigencia corta (10 minutos por defecto), **siempre por la
  API** (ya no se usa la URL firmada nativa del bucket, que no podría auditarse).
  El enlace firma `documento + usuario + vencimiento` con una **clave derivada y
  exclusiva** (no `JWT_SECRETO` directo), se verifica con `timingSafeEqual` y no
  lleva la ruta de almacenamiento. Al descargar se vuelve a comprobar el estado
  actual del usuario y su acceso al documento.
- Buckets privados con `--public-access-prevention` verificado en el
  aprovisionamiento.
- **Generar el enlace ≠ descargar:** emitirlo audita `documento_visualizado`
  (`etapa: enlace_generado`); la entrega real audita `documento_descargado`, con el
  usuario del enlace, la IP y el agente. Si el archivo no se entrega, no hay
  descarga registrada.
- La firma y la ruta se **redactan** de los registros (`observability/redaccion-logs.ts`).
- **Acceso por función** (`domain/value-objects/acceso-documental.vo.ts`), además de la
  visibilidad de la práctica:

  | Rol | Documentos |
  |---|---|
  | Estudiante, docente, coordinación, administración | Todos los de su alcance |
  | Auxiliar | Solo `certificado_eps`, `cedula`, `acta_inicio`, `rut_natural`, `rut_juridico`, `camara_comercio`, `certificado_arl` (el resto responde 404) |
  | Empresa, extensión | Ninguno |

  Cargan documentos: estudiante, docente, coordinación y administración.

### 6.6 Protección de datos personales

**La medida de protección más eficaz es no conservar el dato.** Las imágenes de
documentos de identidad se purgan a los 30 días de validadas; se conservan
únicamente el hash y el resultado de la validación. La purga la ejecuta un
proceso programado (`TareasProgramadasService.purgarPorRetencion`).

Ningún dato personal real entra en desarrollo: las semillas son sintéticas y
así queda declarado en el propio archivo.

**Minimización por rol (0.17.4).** La respuesta de una práctica no devuelve todo lo
que tiene la entidad: `application/use-cases/practicas/proyeccion-practica.ts`
recorta por perfil y los campos reservados llegan como `null` o neutros, de modo que
el contrato no cambia.

| Perfil | Recibe | No recibe |
|---|---|---|
| Estudiante, docente, coordinación, administración | El expediente completo | — |
| Auxiliar | Estudiante, programa, modalidad, periodo, fechas, empresa, jefe inmediato, estado, docente asignado, número FUR, afiliación a ARL | Nota, remuneración, horario, funciones, horas, avance documental |
| Empresa | Lo de su relación con el practicante (cargo, área, horario, remuneración, jefe inmediato, fechas, ARL) | Nota, docente, número FUR, regional, asignatura, avance documental, estado SGP, señales |
| Extensión | Empresa, cargo, área, ciudad, jefe inmediato, fechas | Nota, docente, remuneración, horario, funciones, horas, número FUR, avance documental, señales |

La propia empresa recibe de su ficha solo razón social, NIT, estado y fecha de
solicitud; el semáforo de pre-verificación y los datos del solicitante son internos.
Los registros operativos no llevan correos: el envío y el fallo de una notificación
registran la plantilla o una huella del destinatario (la auditoría inmutable sí
conserva a quién se avisó, como evidencia).

### 6.7 Consentimiento de tratamiento de datos

Base técnica **versionada y trazable** (migración `1756000010000`, sin ejecutar en
ningún ambiente hasta que el propietario la corra). **El sistema no contiene texto
jurídico**: la política la publica el responsable institucional.

- `politicas_consentimiento`: tipo, versión, título, finalidad, contenido (o
  referencia), `texto_sha256`, vigencia, `activa`, quién la publicó. `(tipo, versión)`
  único y **a lo sumo una activa por tipo** (índice único parcial). Una versión
  publicada **no se edita ni se elimina** (disparador): cambiar el texto es publicar
  otra versión, que retira la anterior en la misma transacción.
- `consentimientos`: evento por aceptación o revocación — persona, práctica (opcional),
  tipo, finalidad, política (versión), `aceptado`, canal, `registrado_por`, IP, agente,
  fecha. **Solo inserción**: reutiliza el disparador de la auditoría
  (`auditoria_es_inmutable`) y `sipra_app` no tiene UPDATE ni DELETE. Revocar es otro
  evento; el historial no se borra.
- API: `GET /consentimientos/politica-vigente?tipo=`, `POST /consentimientos`,
  `GET /consentimientos/mios`, `GET /consentimientos/usuarios/:id` (administración y
  Área de Prácticas, consulta puntual) y `POST /consentimientos/politicas`
  (administración). La persona sale **siempre de la sesión**; un `usuarioId` en el cuerpo
  da 400. Aceptar exige la versión vigente (409); revocar se admite sobre cualquier
  versión publicada. Un evento idéntico al último no se duplica.
- Aceptar la política de tratamiento cumple la obligación `AUTORIZACION_TRATAMIENTO`
  (la de la práctica indicada, o la de todas las del estudiante). Revocar no la reabre.
- Se audita `consentimiento_aceptado`, `consentimiento_revocado` y
  `politica_consentimiento_publicada`, nunca con el texto de la política.
- **`CONSENTIMIENTO_BLOQUEA_CARGUE=false` de fábrica:** el consentimiento se registra y
  la obligación se cumple, pero **no bloquea** la carga de documentos. Encendida, la
  carga exige tener aceptada la política vigente (general o de la práctica).

---

## 7. Pipeline de validación documental

### 7.1 Premisa que gobierna el diseño

**La inteligencia artificial no detecta documentos falsos.** Un modelo al que
se le pregunta si un certificado es auténtico responde con seguridad y con
frecuencia se equivoca, en ambas direcciones. La alteración no reside en los
píxeles: reside en los metadatos y en el contraste con fuentes externas.

Lo que la IA hace bien es **extraer** información y **razonar coherencia**. La
detección de irregularidades la realizan capas determinísticas.

### 7.2 Capas implementadas

| Capa | Qué hace | Usa IA |
|:--:|---|:--:|
| 0 | Hash SHA-256, tipo real por firma binaria, DV del NIT, métricas de captura | No |
| 1 | Metadatos del PDF: productor, `%%EOF` múltiples, tipografías, capa de texto | No |
| 2 | Extracción estructurada con confianza por campo y evidencia textual | Sí |
| 3 | Coherencia cruzada entre documentos de una misma práctica | No |
| 4 | Verificación externa: RUES por NIT | No |
| 5 | Puntaje 0–100 en tres bandas y decisión humana | No |

**Una bandera crítica cortocircuita el pipeline antes de la capa 2: no se
consumen tokens.** Ejemplo verificado: un certificado de ARL cuyo productor
declarado es `Microsoft Word 2019` obtiene puntaje 30, banda roja y `en_revision`
sin llamar al modelo.

### 7.3 Bandas y decisión

| Banda | Puntaje | Resultado |
|---|---|---|
| Verde | ≥ 85 | `auto_aprobado` — sin intervención humana |
| Amarillo | 60–84 | `en_revision` |
| Rojo | < 60 | `en_revision` con bloqueo |

**Nunca hay rechazo automático.** La banda roja escala a revisión humana; no
rechaza por sí sola.

### 7.4 La cola de trabajo y el pico de cierre

El sistema **no se dimensiona por promedio sino por pico**: 40.000 a 50.000
documentos en las dos últimas semanas del periodo.

El cargue ya no ejecuta el pipeline en línea: lo **encola**. Y son dos colas
separadas, no una con prioridades:

| Cola | Qué atiende | Por qué separada |
|---|---|---|
| `interactiva` | El cargue en curso, con una persona esperando | Cloud Tasks no ordena por prioridad dentro de una cola: la separación es la única forma real de que el estudiante que carga el último día no quede detrás del lote nocturno |
| `lote` | Procesamiento diferido, purgas, reportes | — |

| Ambiente | Adaptador |
|---|---|
| `dev`, `qa` | Cola en proceso, con las mismas dos prioridades y reintentos con espera creciente |
| `pre`, `prod` | **Cloud Tasks obligatorio** — la validación de configuración rechaza el arranque con la cola en proceso |

El worker (`POST /api/v1/trabajos/procesar`) no lo llama un usuario: lo llama la
cola con un **id_token OIDC de la cuenta de servicio**, que se verifica contra
las claves de Google antes de ejecutar nada.

Ambos caminos —cola en proceso y Cloud Tasks— entran por el mismo caso de uso,
que es lo que hace que el comportamiento observado en local sea el mismo que en
Google Cloud.

**Consecuencia de diseño que costó un ajuste.** Al encolar, el aviso al
estudiante ya no puede emitirse en el cargue: en ese momento todavía no se sabe
si el documento quedará devuelto o ilegible. El aviso vive ahora al **final** del
pipeline, donde el resultado existe. La interfaz consulta con espera creciente
hasta ver el estado real, en vez de mostrar uno supuesto.

### 7.5 Hash perceptual: la planilla reutilizada

El hash criptográfico detecta el **mismo archivo**. Basta recomprimir la foto o
recortarle un borde para burlarlo.

El hash perceptual detecta la **misma imagen**: es un dHash de **128 bits** —64
del gradiente horizontal y 64 del vertical—. Solo el horizontal sería frágil con
documentos de líneas horizontales, como una planilla rayada, donde casi todos
los vecinos laterales son iguales y el hash degenera en ceros.

**Guarda de entropía.** Un hash con muy pocos bits en 1 corresponde a una hoja
casi en blanco y se parecería a cualquier otra igual de vacía. Esos hashes se
descartan: sin la guarda, dos escaneos vacíos se acusarían mutuamente de
reutilización.

Verificado de extremo a extremo: la misma planilla cargada por dos estudiantes
distintos, reescalada a la mitad y aclarada —archivo distinto, SHA-256
distinto—, se detecta con **distancia perceptual 2 de 128**, se marca como
bandera crítica y cae a banda roja. Un documento genuinamente distinto no se
marca.

Las imágenes se decodifican sin dependencias nativas: PNG completo, y JPEG
mediante un decodificador **de solo coeficientes DC**, que da un píxel por cada
bloque de 8×8 sin necesidad de la transformada inversa del coseno. Es
exactamente la resolución que el hash necesita.

### 7.6 Saneamiento de PDF

Un PDF puede llevar JavaScript, acciones que se ejecutan al abrirlo, archivos
embebidos y formularios que envían datos a un servidor externo. Guardar eso en
un repositorio institucional y servirlo después a un tutor es exponerlo.

Se neutralizan: `/JavaScript`, `/JS`, `/OpenAction`, `/AA`, `/Launch`,
`/EmbeddedFile`, `/EmbeddedFiles`, `/SubmitForm` y `/RichMedia`.

Dos decisiones que hacen que esto sea seguro de aplicar:

1. **Se reemplaza el nombre de la clave conservando su longitud**, para no
   invalidar las tablas de referencias cruzadas del PDF, que son
   desplazamientos absolutos en bytes.
2. **El hash criptográfico se calcula sobre el ORIGINAL**, antes de sanear. El
   valor probatorio se preserva en ese hash; lo que se almacena y se sirve es la
   copia neutralizada. Qué se neutralizó queda en la auditoría del cargue.

### 7.7 El tercer resultado

El pipeline tiene **tres** resultados, no dos. Cuando la extracción no alcanza
confianza suficiente, el resultado es `ilegible` con solicitud de reenvío.

**No se emplea IA generativa para mejorar o reconstruir un documento ilegible.**
Los modelos de super-resolución no recuperan información: la generan. Un dígito
borroso se convierte en otro dígito con plena confianza visual. Sobre un
documento con valor probatorio, eso es fabricación de evidencia.

En su lugar, en orden de efectividad, y los tres ya implementados:

1. **Prevención en la captura.** `CapturaGuiadaService` calcula en el navegador
   la varianza del Laplaciano, la luminancia media, el porcentaje de píxeles
   saturados y la resolución. Una imagen fuera de foco se detiene en el
   dispositivo, sin consumir ancho de banda ni tiempo de revisión.
2. **Preprocesamiento determinístico** (sección 7.12).
3. **Lectura del PDF417 de la cédula** (sección 7.13).

El servidor vuelve a evaluar las métricas de captura: la validación en el
dispositivo es una comodidad para el estudiante, no un control de seguridad.

### 7.8 Prompt de extracción

El prompt (`construirPrompt`) prohíbe explícitamente:

1. Emitir juicio sobre autenticidad, validez o legitimidad.
2. Inferir caracteres por probabilidad o parecido visual — si no se lee con
   certeza, `valor: null` y `confianza: 0`.
3. Completar, corregir o normalizar valores que no aparezcan literalmente.
4. Usar conocimiento externo para rellenar campos ausentes.

La salida es estructurada, con confianza por campo y **evidencia textual** que
indica dónde se encontró cada dato.

### 7.9 Límite explícito de la automatización

**El plan de mejoramiento lo aprueba el tutor académico. La IA no lo aprueba ni
lo rechaza en ninguna circunstancia.** El límite se declara expresamente porque
constituye el supuesto de decisión automatizada que la normativa de protección
de datos obliga a controlar, y se hace cumplir en
`GestionarDocumentoUseCase.decidir()`.

La función de la IA aquí es **preparar la lectura, no sustituirla**.

### 7.10 Reglas de coherencia cruzada implementadas

| Código | Regla | Severidad |
|---|---|---|
| `C3_NIT_INCONSISTENTE` | El NIT difiere entre documentos | Alta |
| `C3_NIT_NO_CORRESPONDE_EMPRESA` | El NIT leído no corresponde a la empresa registrada | Alta |
| `C3_ARL_NO_ANTERIOR_AL_INICIO` | La afiliación no es anterior al inicio | **Crítica** |
| `C3_FIRMANTE_DISCREPANTE` | El firmante de la planilla no es el jefe declarado | Media |
| `C3_AFILIADO_NO_CORRESPONDE` | El afiliado no es el estudiante matriculado | Alta |
| `C3_CERTIFICADO_EXISTENCIA_VENCIDO` | Certificado de existencia con más de 90 días | Media |

### 7.12 Preprocesamiento determinístico: el segundo intento

Antes de devolverle un documento al estudiante, el pipeline agota el recurso
determinístico. Sobre una **copia** —el original queda intacto— aplica, en este
orden:

| Operación | Qué resuelve |
|---|---|
| **Enderezamiento** | Busca el ángulo que maximiza la varianza del perfil de proyección: en un documento derecho los renglones producen picos marcados, y al inclinarse se difuminan |
| **Recorte de bordes** | Elimina el margen sin contenido. Solo si gana más del 5 %, para que la operación sea idempotente y no se coma el documento en cada pasada |
| **Ecualización adaptativa** | Corrige la foto con sombra en una esquina. Por regiones con límite de amplificación, porque la ecualización global sube el ruido de la zona clara para compensar la oscura |
| **Binarización local** | Umbral por media de vecindad. El umbral global deja media hoja en negro cuando la iluminación es despareja |

**Cada paso registra sus parámetros exactos**, de modo que la operación es
reproducible y auditable. Si el segundo intento tampoco alcanza, el documento se
devuelve con la bandera `C2_LEGIBLE_TRAS_PREPROCESO` ausente: el sistema no se
atribuye un éxito que no tuvo.

Esto **no es super-resolución**. Reorganiza píxeles existentes; no genera
ninguno. La distinción es la que separa el preprocesamiento legítimo de la
fabricación de evidencia.

### 7.13 El código PDF417 de la cédula

Un OCR sobre una cédula fotografiada puede confundir un 8 con un 3 y devolverlo
con alta confianza. El PDF417 no: lleva corrección de errores Reed-Solomon, de
modo que o los datos se leen correctamente o la lectura falla.

Cuando el documento es una cédula y trae su código legible, **el pipeline
termina ahí**: no llama a la IA. Los datos salen con confianza 1 y la evidencia
declara su procedencia.

**Reparto de responsabilidades.** La decodificación la hace **ZXing** compilado
a WebAssembly. Escribir a mano un decodificador PDF417 —tablas de agrupamiento
y aritmética de Reed-Solomon sobre GF(929)— sin poder probarlo contra cédulas
reales habría sido una fuente de datos falsos con apariencia de certeza. Sobre
un documento de identidad eso es inaceptable. La prueba de ida y vuelta genera
un PDF417 real y lo lee: el camino completo está verificado.

> **Incógnita declarada.** Las **posiciones de los campos** dentro de la trama
> de la Registraduría no están confirmadas. Viven en una sola constante,
> `DISPOSICION_TRAMA`, con `confirmada: false`.
>
> Mientras siga así, el sistema usa **únicamente el número de documento** —que
> se localiza por patrón y se comprueba con el dígito NUIP— y entrega los
> nombres con **confianza 0**. La comparación con el estudiante matriculado
> devuelve `null` en vez de `false`: acusar a alguien de presentar la cédula de
> otro, con nombres leídos de posiciones supuestas, sería mucho peor que no
> comprobar nada.

### 7.14 Documentos de mayor riesgo

Dos documentos concentran el riesgo, y ambos por la misma razón: los producen
partes interesadas y no tienen contraste externo.

**La planilla de horas** se entrega al final del periodo, firmada por el jefe de
área, sin evidencia intermedia que la respalde. El control de mayor efectividad
esperada es puramente determinístico: detección de planillas repetidas entre
estudiantes, vía `C0_HASH_DUPLICADO` para el archivo idéntico y
`C0_IMAGEN_REUTILIZADA` para la misma imagen reeditada (sección 7.5).

**La certificación laboral para homologación** es el punto de mayor riesgo de
fraude del sistema: el estudiante puede producir tanto la certificación como la
planilla de aportes.

### 7.15 Idempotencia del pipeline y validación del certificado de EPS (Fase 1 EPS)

**Idempotencia.** Cloud Tasks entrega al menos una vez y Cloud Run corre varias
instancias, así que `validar_documento` puede llegar repetido o a la vez.
`PipelineValidacionUseCase.procesar()` hace un *compare-and-set* en SQL
(`UPDATE … WHERE estado = 'recibido' OR (estado = 'analizando' AND actualizado_en <= límite)`;
`affected = 1` gana). Quien no gana: si el documento ya se procesó o se decidió, termina sin
hacer nada; si hay otro procesamiento vigente, lanza `ProcesamientoEnCursoError` para que la
cola reintente. El resultado se guarda con `guardarSiEstado(…, ANALIZANDO)`: si una persona
decidió mientras tanto, el resultado automático se descarta. Un fallo inesperado devuelve el
reclamo; un reclamo caducado (15 min) lo retoma el reintento o el cron de recuperación
(`recuperarProcesamientosInterrumpidos`, cada 10 min, que re-encola en la cola de lote).
`decidir` usa el mismo mecanismo: dos decisiones simultáneas → una se aplica, la otra 409.

**Modelo de EPS** (migración `1756000011000`, creada y validada en un PostgreSQL desechable;
**no ejecutada** en ninguna base real). `validaciones_eps` (una por documento) separa seis ejes:
procesamiento, autenticidad, coincidencia, afiliación, ruta y decisión; y guarda aparte lo que el
certificado *dice* (`datos_extraidos`) de lo que una fuente oficial *confirma* (`datos_verificados`,
vacío hasta Fase 2). Reglas: un QR no es autenticidad; un certificado auténtico no es una afiliación
vigente; coincidir con el estudiante no prueba autenticidad. `evidencias_validacion_eps` registra
hechos por tipo y fuente (sin «porcentaje de confianza»), solo inserción (mismo disparador que la
auditoría), sin URLs con parámetros, credenciales ni respuestas a CAPTCHA. `candidato_autoaprobacion`
es solo una etiqueta: exige procesado + autenticidad verificada + coincidencia + afiliación activa +
vigencia + sin bandera crítica (en el dominio y como `CHECK`); `aprobado_automatico` existe en el
catálogo pero ningún código lo asigna.

**Procesamiento local.** `modoProcesamientoDe(tipo)`: el certificado de EPS se lee con el extractor
local determinístico (`EXTRACCION_LOCAL`), nunca con OpenAI ni Anthropic, y sin fallback a ellos. El
pipeline común **ya no autoaprueba** este tipo: siempre queda `en_revision` (bandera informativa
`C3_AUTOAPROBACION_NO_HABILITADA`). Los drivers externos siguen disponibles para los demás tipos.
La comparación interna (`comparacion-eps.domain-service.ts`) normaliza documento, nombre, EPS y
régimen sin red ni IA; el nombre solo no basta.

**Autorización.** El auxiliar decide únicamente `certificado_eps` (`acceso-eps.vo.ts`); no gana
capacidad genérica sobre otros tipos. Coordinación y administración operan la validación; el docente
conserva lo que ya hacía; el estudiante ve solo `pendiente | aprobado | devuelto | rechazado`;
empresa y extensión no entran. **Reserva:** `asignado_a`, `reservado_en`, `reserva_hasta` (15 min,
vence sola) con actualización condicional; versión optimista en cada escritura.

**Retención: POLÍTICA DE RETENCIÓN EPS PENDIENTE DE DEFINICIÓN INSTITUCIONAL.** `retencion_hasta`
existe vacío; no hay purga y `sipra_app` no tiene `DELETE` sobre estas tablas.

**Verificación contra PostgreSQL:** `npm run test:pg --workspace=@sipra/api` (se niega a correr si
`DB_URL` no es local) comprueba, con los adaptadores reales, reclamo único entre 25 intentos,
decisión única entre dos, una fila por documento entre 20 creaciones, reserva exclusiva, `CHECK`,
inmutabilidad de la evidencia y privilegios.

### 7.16 Lectura documental local del certificado de EPS (Fase 2 EPS)

Flujo: `archivo → texto nativo → QR → OCR solo si hace falta → campos → normalización →
comparación → ValidacionEps`. Todo dentro del proceso: **sin red, sin IA externa, sin ADRES**.

**Arquitectura.** El dominio solo conoce `LectorDocumentoLocalPort` (`extraerTextoNativo`,
`renderizarPagina`, `prepararImagen`, `detectarQr`, `ejecutarOcr`). La orquestación es
`LecturaLocalEpsService` (dominio); las reglas puras viven en `lectura-local.domain-service.ts`
(¿alcanza el texto nativo?, clasificación de QR) y `extraccion-eps-local.domain-service.ts`
(campos y combinación de fuentes). El extractor `ExtraccionLocalAdapter` (`EXTRACCION_LOCAL`) arma el
resultado; los demás tipos no pasan por aquí.

**Bibliotecas** (todas Apache-2.0/MIT, sin servicios externos):

| Paquete | Versión | Uso |
|---|---|---|
| `pdfjs-dist` | 6.4.299 | Texto nativo y rasterización de PDF. Requiere Node ≥ 22.13 (en el `node:22-alpine` actual, 22.23). |
| `@napi-rs/canvas` | 1.0.13 | Lienzo para rasterizar y preparar imágenes. Binarios precompilados (incluye `linux-x64-musl`, que es el de la imagen). |
| `tesseract.js` | 7.0.0 | OCR (WASM) con el modelo `spa`. |
| `@tesseract.js-data/spa` | 1.0.0 | Modelo de idioma **empaquetado** (`4.0.0_best_int`, 2,1 MB). |
| `zxing-wasm` | ya existía | QR además del PDF417 de la cédula; ahora comparte el cargador (`zxing.cargador.ts`). |

**PDF y rasterización.** pdf.js corre en un **hilo aparte** (`pdfjs.worker.js`, JavaScript plano que
`nest build` copia a `dist`) con límite de memoria de V8; si una operación excede su tiempo el hilo se
**termina** (cancelación real) y el siguiente pedido arranca uno limpio. Se rasteriza **una página por
vez** (escala 2 ≈ 144 dpi), se busca QR, se hace OCR si toca y se suelta la imagen: nada se escribe a disco.
Límites del certificado de EPS (`LIMITES_LECTURA_EPS`): 3 páginas leídas, 10 como máximo por documento
(más: ni se abre, queda en revisión humana), 4 Mpx por página, 30 s por operación; una imagen de
entrada con más de 24 Mpx declarados se rechaza antes de decodificarla.

**Cuándo hay OCR.** Solo como respaldo: con texto nativo utilizable (≥ 40 caracteres legibles por página)
**no hay OCR**; si falta algún campo clave y hay páginas sin texto, solo se hace OCR de esas páginas;
un PDF escaneado o una imagen sí. Un trabajador de Tesseract reutilizado (se cierra tras 60 s sin uso),
una lectura a la vez (`LECTURA_LOCAL_OCR_CONCURRENTES`, 1 por defecto). Si la lectura es pobre prueba
contraste mejorado y giros de 90°, 180° y 270°. La descarga de modelos en ejecución no existe: sin el
modelo local el OCR falla cerrado (`OCR_DATOS_IDIOMA_DIR` permite otra copia local).

**OCR escalonado y suficiencia (0.17.15).** La lectura no se da por buena porque salió texto, sino por los
**campos clave** que el parser extrae (nombre, documento, entidad, estado, fecha de expedición): 0–1 insuficiente,
2 débil, 3 o más procesable. La estrategia es determinística por página: pasada `automatica` (segmentación
automática, PSM 3, con su respaldo de contraste y giros) → solo si faltan campos clave, `bloque` (PSM 6) → y,
si todavía faltan, `reforzada` (grises con contraste, ampliada 1,5×, PSM 4); se queda con la pasada que más
campos clave dio y se detiene al completarlos, si una pasada repite el texto o si una falla. Un certificado legible
se resuelve en la primera pasada. La confianza de un campo de OCR es la media del motor (techo 0,85): con 70 llega
a 0,70, el mínimo para compararlo (antes se multiplicaba por 0,9 y una lectura de 77/100 daba 0,69: **todos** los
campos se descartaban aunque el OCR los hubiera leído). Medido sobre un escaneo real (fuera del repositorio):
144 dpi basta; 300 dpi no mejora y 400 dpi empeora y tarda ×10; la binarización adaptativa empeora (confianza 50);
ampliar 1,5× solo ayuda como tercera pasada. Estrategia futura (NO implementada): OCR local → si falla, revisión
humana; un OCR externo solo con aprobación institucional y detrás de un interruptor, porque estos documentos
contienen datos personales.

**QR.** Se detectan todos (QRCode, también en PDF y en imágenes) y se registran todos; ninguno se elige
como oficial. Su contenido es **dato no confiable**: se clasifica (`url`, `texto`, `otro`) sin abrirlo ni
resolverlo ni consultar el dominio. De una URL solo se conserva protocolo, host y ruta (sin usuario,
parámetros ni fragmento) y señales sintácticas (`esquema_no_https`, `host_ip`, `punycode`,
`credenciales_en_url`…); del texto, solo hash y longitud. **Un QR hallado no es autenticidad.**

**Campos y fuente.** `extraerCamposEps` (reglas locales) produce entidad, nombre, documento, fecha de
expedición, estado reportado y régimen; lo que no aparece es `null`. Cada campo guarda su fuente
(`texto_nativo`, `ocr`, `qr`) en `datosExtraidos.fuentes`; la confianza del OCR nunca iguala la del texto
digital, y si ambas fuentes leen valores distintos no se escoge ninguna: el campo queda sin valor y se
registra una discrepancia `fuentes_distintas`. El «ACTIVO» impreso es `estadoReportadoCertificado`, no
afiliación; autenticidad y afiliación siguen `no_evaluada` / `no_contrastada`.

**Evidencias** (migración `1756000012000`, tipo `ocr` nuevo; creada, **no ejecutada** en base real):
una por hecho —texto digital, OCR, cada QR, o «QR no encontrado»— con métricas, nombres de campos y
contenido saneado; nunca el texto del certificado ni valores personales. Se registran tras el
compare-and-set de la validación: un reintento no repite OCR (el pipeline no vuelve a ejecutar) ni
duplica evidencia. Estado `pendiente → procesando → procesado | error`; un fallo deja `error` y el
reintento lo reanuda. Un archivo corrupto es `ilegible` (reenvío); un OCR sin resultado útil, un límite
o un tiempo agotado dejan el documento en revisión humana. Nada se aprueba por una falla.

**Copia saneada.** El saneamiento solo renombra claves de acciones activas (`/JavaScript`, `/OpenAction`,
`/Launch`…): no toca texto, imágenes, QR ni anotaciones `/URI`. Con fixtures (PDF digital y escaneado,
con QR y con acción de apertura) la copia saneada rinde la misma lectura, los mismos QR y el mismo OCR:
**se mantiene el diseño actual**; no hace falta conservar el original para leer.

**Rendimiento** (equipo de desarrollo, Node 24 en Windows; `npm run lectura:benchmark`): PDF con texto
y QR ≈ 130 ms en caliente (380 ms el primero); PDF escaneado de una página ≈ 0,5 s (0,9 s el primero);
de tres páginas ≈ 1,5 s; PNG/JPEG ≈ 0,4 s; imagen rotada 90° ≈ 2,7 s (el peor caso: cuatro lecturas de
OCR). Pico de memoria del proceso ≈ 390 MB con ≈ 234 MB de base de la herramienta. Se verificó además la
lectura completa en `node:22-alpine` **sin red y sin fuentes del sistema**. Recomendación para Cloud Run:
≥ 1 GiB por instancia si procesa EPS, concurrencia moderada y OCR de una lectura por instancia (ya
serializado); sin cambios de infraestructura en esta fase.

**Pruebas sin red.** `lectura-local-sin-red.spec.ts` lee un corpus completo en un proceso aparte con un
bloqueo de red precargado en **cada hilo** (los de trabajo heredan los argumentos) y comprueba que no
hay un solo intento de conexión.

### 7.17 Verificación oficial de certificados de EPS (Fase 3 EPS)

**Idea.** Cuatro cosas distintas que nunca se confunden: un **QR encontrado** (solo se decodificó), la
**autenticidad** (una fuente oficial permitida confirmó el certificado), la **afiliación** (una fuente
confirmó el estado vigente) y la **coincidencia** (los datos corresponden al estudiante). Un verificador
puede confirmar autenticidad y no afiliación; el «ACTIVO» impreso nunca activa la afiliación.

**Inventario de mecanismos oficiales.** *Resultado: ninguno habilitado.* No se pudo confirmar, desde
fuentes públicas, un mecanismo de verificación por QR que una EPS ofrezca de forma oficial, abierta y sin
pasos humanos (la búsqueda solo encontró consultas de ADRES —Fase 4, asistida— y verificadores de otras
entidades, como certificados de cámaras de comercio o de vacunación, que no son de EPS). Por regla, **no
se inventan URLs, no se deducen endpoints inspeccionando portales ni se usan APIs vistas en DevTools**.
`VERIFICADORES_EPS_OFICIALES` está vacío; con él, **ningún** QR recibe una petición.

Para dar de alta un verificador la persona responsable aporta, por EPS (todo se valida al arrancar y una
ficha incompleta impide el arranque):

| Dato de la ficha | Campo |
|---|---|
| EPS/emisor y alias aprobados | `emisor`, `aliasesEmisor` |
| Dominio exacto y puertos | `hostsPermitidos`, `puertosPermitidos` (443 por defecto) |
| URL pública y ruta | `prefijosRuta` |
| ¿El QR apunta directo allí? ¿hay redirecciones? | `hostsRedireccionPermitidos`, `maxRedirecciones` (máx. 2, declaradas) |
| ¿Requiere intervención humana (CAPTCHA, sesión) o credenciales? | `requiereInteraccionHumana`, `requiereCredenciales` (si sí, **nunca** se consulta) |
| Formato que devuelve | `formato`, `contentTypes` |
| ¿Confirma autenticidad? ¿afiliación vigente? | `autenticaCertificado`, `confirmaAfiliacion` |
| Condiciones de uso y fuente que lo sustenta | `fuenteOficial`, `aprobadoPor`, `aprobadoEn` |

Además requiere un **adaptador específico** (`AdaptadorRespuestaEps`: qué campos espera y cómo reconoce
POSITIVAMENTE éxito y rechazo; cualquier otra estructura es `estructura_no_reconocida`). No hay lector
universal de páginas. La verificación está apagada por defecto (`VERIFICACION_EPS_HABILITADA`).

**Flujo.** Tras procesar el certificado (Fase 2) el worker llama a `VerificacionEpsUseCase`. El QR **se
vuelve a leer del archivo**: la URL completa solo vive en memoria durante la consulta (en la base queda
únicamente el origen saneado). Solo los QR cuyo host está **exactamente** en el registro (https, sin
usuario:clave, puerto y ruta declarados) pasan; el resto —URL desconocida, host parecido, `javascript:`,
`data:`, texto— recibe **cero peticiones** y deja `autenticidad = no_verificable`, ruta de revisión
manual. Varios QR oficiales distintos: no se elige uno (`qr_ambiguo`). Sin QR: nada se consulta.

**SSRF** (`ClienteHttpSeguro`, única vía de salida): (1) https, sin credenciales, sin IP literal en
ninguna notación ni nombres internos (`localhost`, `.internal`, `metadata.google.internal`), puerto
permitido; (2) el nombre se resuelve **en el `lookup` de la propia conexión** y todas las direcciones
deben ser públicas (loopback, RFC 1918, CGNAT, enlace local incluida la metadata `169.254.169.254`, ULA,
IPv4 mapeada, NAT64, multicast, documentación) — como la conexión usa esa misma respuesta no hay segunda
resolución que cambiar (DNS rebinding); (3) sin redirecciones salvo las declaradas, cada una revalidada de
cero contra la allowlist, nunca de https a http, máximo 2; (4) tiempo total (8 s), tamaño (256 KB),
Content-Type esperado, sin compresión; (5) sin cookies, sin credenciales, User-Agent institucional neutro;
no se ejecuta ni se carga nada del sitio. Verificación TLS siempre activa.

**Resultados y errores.** `verificado` / `rechazado` (la fuente lo afirma de forma explícita:
`certificado_no_encontrado`, `certificado_invalido`) / `no_verificable`. Un portal caído, un tiempo
agotado, una respuesta enorme, un HTML cambiado o un Content-Type inesperado son `no_verificable`
(`verificador_no_disponible`, `timeout`, `respuesta_demasiado_grande`, `respuesta_invalida`,
`contenido_no_esperado`, `redireccion_no_permitida`): **jamás** «auténtico» ni «falso». Las capacidades
son las DECLARADAS del verificador: lo que no declara, no lo establece aunque la respuesta lo diga.

**Comparaciones separadas** (`compararConFuenteOficial`): certificado ↔ SIPRA (Fase 1), fuente ↔
certificado y fuente ↔ SIPRA; cada discrepancia dice `comparacion`, `interno`, `certificado`, `oficial`.
Si la fuente contradice el documento, la EPS o la fecha del certificado: autenticidad `invalida`
(`datos_inconsistentes`). Si autentica un certificado de otra persona: sigue auténtico pero la coincidencia
pasa a `discrepancia`. **Aliases de EPS:** igualdad de clave canónica o alias APROBADO en el verificador;
nunca semejanza de texto (`SANITAS` ≠ `SANITAZ`; `COMPENSAR` = `EPS COMPENSAR`).

**Candidato a autoaprobación** (regla de Fase 1, sin cambios): autenticidad verificada Y coincidencia Y
afiliación activa Y vigencia Y sin banderas críticas. Autenticidad sin afiliación confirmada → **no** hay
candidatura (queda lista para ADRES asistido, Fase 4). El documento NO pasa a `auto_aprobado`.

**Persistencia** (migración `1756000013000`; creada, **no ejecutada** en base real; validada en
PostgreSQL desechable): `verificador_codigo`, `verificado_en`, `verificacion_error`,
`verificacion_iniciada_en`, y `CHECK` que impiden `verificada`/`invalida`/`activa`/`inactiva` sin
verificador y fecha. Evidencia `respuesta_eps` (fuente `eps_oficial`) con verificador, resultado, hash de la
respuesta (no el cuerpo), origen sin parámetros y nombres de los campos obtenidos. Auditoría
`verificacion_eps_iniciada/completada/fallida`, por identificadores.

**Idempotencia y concurrencia.** Un resultado definitivo no se repite; tras un intento sin conclusión no se
vuelve a consultar durante 10 minutos (el reintento manual de operación, `POST validaciones-eps/:id/verificar`,
sí puede). Un reclamo con compare-and-set por versión (caduca a los 2 minutos) deja pasar a un solo worker.
Una decisión humana previa gana.

**API.** `ValidacionEpsOperacionDto` suma `metodoValidacion` (`qr_oficial`/`sin_verificar`),
`verificador`, `verificadoEn` y `verificacionError`; el estudiante sigue viendo solo el resultado reducido.

**Pruebas** (sin Internet): servidores HTTPS locales sintéticos con certificado autofirmado generado en
memoria (`soporte-certificado.ts`; ninguna clave en el repositorio): válido, inválido, inexistente,
redirección permitida y prohibida, timeout, respuesta enorme, HTML/JSON cambiado, caída del portal; SSRF
(localhost, 127.0.0.1, 169.254.169.254, metadata, 10/8, 172.16/12, 192.168/16, ::1, enlace local, DNS a
IP privada, redirección a privada), y QR (`javascript:`, `data:`, `file:`, `ftp:`, usuario:clave, puerto,
host parecido).

### 7.18 Consulta ADRES asistida y evidencia de afiliación (Fase 4 EPS)

**Regla de oro.** Una PERSONA consulta el portal oficial de ADRES y resuelve ella misma la verificación
(CAPTCHA); SIPRA no automatiza el portal, **no resuelve ni evade CAPTCHA**, no usa endpoints privados, no
usa Playwright/Selenium/Puppeteer contra ADRES, no guarda cookies ni sesiones y no hace consultas masivas.
El resultado de ADRES/BDUA es evidencia **independiente** para contrastar la **afiliación**; no es el
certificado de EPS (ADRES no lo expide) y no prueba su autenticidad.

**Revisión de la fuente pública (26 de octubre de 2026).** Solo se leyeron páginas públicas oficiales de
ADRES (resultados de búsqueda; la lectura directa de la página falló con «Socket is closed»). Lo que ADRES
publica: el servicio «Consulte su EPS (Afiliación en la BDUA)»
(`https://www.adres.gov.co/consulte-su-eps`, la página que SIPRA abre; antes se usó `/tramites/ciudadania/consulta-afiliacion`) pide **tipo y número de documento**,
muestra **EPS actual, régimen, estado (vigente / no vigente) y fecha de afiliación**, es gratuito y está
disponible 24 horas; el resultado se puede **imprimir o guardar como PDF desde el navegador**; los datos se
**actualizan mensualmente** (carga de la BDUA); **ADRES no expide el certificado de afiliación** (genera un
reporte informativo) y avisa que conviene habilitar las ventanas emergentes. La consulta individual para
entidades (BDEX/BDUA) exige usuario y contraseña institucional: **no se usa**. *No se pudo confirmar en esas
fuentes la presencia del CAPTCHA (lo indica el área funcional) ni la apariencia exacta del PDF impreso*: por
eso el lector es por etiquetas con tolerancia a PDF de tablas y **falla cerrado** (no determinable) ante
cualquier estructura que no reconozca. Un cambio del portal solo puede producir «no determinable», nunca una
afiliación inventada.

**Flujo.**

```
afiliación no contrastada → ADRES «pendiente» → la persona TOMA el caso (reserva)
→ SIPRA prepara la consulta (tipo + número + identificador de un solo uso) → la persona abre ADRES,
  resuelve el CAPTCHA y guarda el PDF → lo carga en SIPRA → lectura local (texto nativo; OCR de respaldo)
→ contraste triple → recomendación → una persona decide
```

**Estado ADRES** (propio, separado de autenticidad, coincidencia, afiliación y decisión):
`no_requerido · pendiente · en_consulta · evidencia_recibida · procesado · error · no_determinable`. Pasa a
`pendiente` solo cuando el certificado se procesó y la afiliación sigue sin contrastar; vuelve a
`no_requerido` si una fuente oficial la establece.

**Tipo de documento.** El modelo de usuarios, la solicitud de ARL y SINU **no guardan el tipo** (se agregó
`MatriculaSinu.tipoDocumento` opcional, fuente prioritaria si SINU lo entrega). Orden: SINU > (dato
institucional y solicitud ARL: aún no existen) > **confirmación humana** (queda quién la dio). **Nunca se
infiere del número** ni se toma del certificado (solo se muestra como sugerencia). Sin tipo, la consulta
queda pendiente de información (`requiere_tipo_documento`). Catálogo: CC, TI, CE, PA.

**Preparar** (`POST validaciones-eps/:id/adres/preparar`): exige tener el caso reservado; devuelve tipo,
número (solo a quien opera; jamás en una URL), el enlace público del portal oficial (**única fuente de verdad:** la constante `PORTAL_ADRES_OFICIAL` = `https://www.adres.gov.co/consulte-su-eps`; no hay variable de entorno que la sustituya, y `portalAdresValido()` exige https, host de `adres.gov.co`, sin credenciales ni query ni fragmento) y un identificador de **un solo uso, 30 min, ligado a la
validación y a la persona** (anti-reutilización: una evidencia no puede adjuntarse a otro estudiante
cambiando un id). El servidor nunca llama a ADRES; el frontend abre el portal con un enlace
`target=_blank rel=noopener`.

**Cargar** (`POST …/adres/resultado`, multipart): PDF (se valida por contenido, ≤ 5 MB), hash SHA-256; se
guarda la **copia saneada** en almacenamiento privado (`evidencias/adres/{validacionId}/…`, sin URL
permanente); el identificador de la consulta se consume. **Duplicados:** el mismo archivo en el mismo caso no
se registra otra vez (reintento idempotente); el mismo archivo en otro caso → 409. Opcional: fecha de la
consulta declarada.

**Lectura local** (`LecturaLocalAdresService`, misma infraestructura de la Fase 2, sin IA externa): tipo y
número de documento, nombre, EPS, régimen, estado, fecha de afiliación, fecha de consulta y fecha de corte.
`consultadoEn` (cuándo se consultó) y `fuenteActualizadaEn` (hasta cuándo estaba actualizada la BDUA) se
guardan por separado: consultado hoy no es actualizado hoy.

**Contraste triple** (SIPRA/SINU · certificado · ADRES) por campo — documento, tipo, nombre, EPS (clave
canónica o alias aprobado), régimen y estado — con `coincide/diferente/no_disponible`, los pares en conflicto
y `critico` (documento, tipo, nombre y EPS). Un resultado solo queda **atado** al estudiante si el documento
es igual y el tipo y el nombre no se contradicen; si no, queda `no_determinable` y **no toca la afiliación**.

**Afiliación y autenticidad.** ADRES puede actualizar **solo** el eje de afiliación: vigente/activo → `activa`;
no vigente, retirado, suspendido, fallecido… → `inactiva`; lo demás o la ausencia de estado →
`no_determinable` (nunca se infiere por ausencia). La fuente queda en `afiliacion_fuente = adres_bdua`. La
**autenticidad no cambia**: «ADRES activa + autenticidad no verificable» sigue siendo no verificable.

**Recomendación determinística** (nunca aprueba): discrepancia crítica (p. ej. EPS del certificado ≠ EPS de
ADRES) > revisión/rechazo (ADRES inactiva o certificado inválido) > **candidato** (autenticidad verificada +
coincidencia + ADRES activa + vigencia + sin banderas críticas; solo etiqueta) > revisión documental (ADRES activa
sin autenticidad verificada) > información insuficiente. **Frescura:** se registra `consultadoEn` para definir
más adelante «válido N días»; hoy no hay política y **no hay autoaprobación efectiva**.

**Persistencia.** Migración `1756000014000` (creada, **no ejecutada** en base real; validada en PostgreSQL
desechable): columnas del estado ADRES, tipo de documento con su origen, evidencia (hash, quién, cuándo),
comparación y recomendación, con `CHECK` que impiden consulta sin identificador, evidencia sin hash o sin
persona, tipo «confirmado» sin persona y **afiliación sin fuente**; además la autenticidad sigue exigiendo un
verificador (ADRES no la establece). Evidencia `adres` (fuente `adres`, método `pdf_importado_adres_bdua`)
con hash, quién aportó y campos no identificantes; **no** se guardan CAPTCHA, cookies, tokens ni sesión.
Auditoría: `consulta_adres_preparada`, `evidencia_adres_cargada`, `evidencia_adres_procesada`,
`comparacion_adres_realizada`, por identificadores.

**Permisos y reserva.** Auxiliar, coordinación y administración, solo sobre `certificado_eps` y con el caso
reservado por quien opera; otro funcionario no procesa a la vez el mismo caso y, vencida la reserva, puede
tomarlo. Docente, estudiante, empresa y extensión no operan ADRES. El actor sale de la sesión; la identidad
consultada sale de la validación, no del llamador.

**Interfaz mínima** (`/eps`, no es la Mesa EPS de la Fase 5): bandeja con el estudiante reducido (documento
enmascarado), método, afiliación, estado ADRES y responsable; acciones «Tomar», «Consultar ADRES» (solo con el
caso tomado), «Cargar resultado» y la tabla de comparación.

**Limitaciones conocidas.** El PDF de ADRES lo aporta una persona: SIPRA verifica que se presente como de
ADRES/BDUA, que el documento corresponda y deja hash, autor y fecha, pero **no puede probar que el archivo no
fue alterado**; por eso la recomendación nunca aprueba y la decisión sigue siendo humana.

### 7.19 Spike: extensión de Chrome para la consulta ADRES (estudio, no implementación)

**Decisión: VIABLE CON RIESGOS — no se recomienda construirla ahora.** El flujo manual (consultar, guardar PDF,
subir) es la ruta base y **la extensión nunca es obligatoria**.

**Qué haría.** Recibir de SIPRA (tipo, número, identificador de consulta firmado), abrir el portal oficial,
**rellenar los dos campos normales y detenerse antes del CAPTCHA**; la persona lo resuelve; después facilitaría
la captura (preferible: abrir «Guardar como PDF», que es lo que ya soporta SIPRA; alternativa: leer solo
etiquetas permitidas del resultado visible).

**Prohibido** (no se estudia ni se haría): tocar, leer o automatizar el CAPTCHA o su iframe; inyectar
respuestas; llamar endpoints internos; interceptar tokens; copiar cookies o `sessionStorage`; ocultar la
automatización; evadir restricciones; transmitir HTML completo.

**Manifest V3 y permisos mínimos.** Sin `background` persistente (service worker). `permissions`:
`activeTab` y `scripting` (el script solo se inyecta por un gesto explícito de la persona). `host_permissions`:
únicamente el host del portal de consulta (**por confirmar por una persona**: la ayuda de ADRES menciona
ventanas emergentes, lo que puede implicar otro origen o un iframe; eso ampliaría permisos y complica el
script). `externally_connectable`: solo el origen de SIPRA. Sin `cookies`, `webRequest`, `tabs` amplios ni
`<all_urls>`. Sin código remoto (política de Chrome).

**Seguridad de los mensajes SIPRA ↔ extensión.** El mensaje lleva tipo, número y un identificador de consulta
**firmado** (HMAC con clave de servidor), de **un solo uso**, con **expiración corta**, ligado a la validación y
a la persona: justo lo que hoy implementa la consulta preparada (el servidor acepta el resultado solo si el
identificador coincide con la consulta vigente de esa validación y de esa persona; se consume al cargar). La
extensión no guarda secretos ni cookies, y lo que devuelva (datos estructurados + hash + identificador) se trataría
como cualquier otro resultado aportado por una persona: contrastado, sin aprobar nada.

**Riesgos.** El DOM del portal cambia sin aviso (mantenimiento continuo y roturas silenciosas); las condiciones
de uso de ADRES para automatización asistida no están confirmadas; políticas de la Chrome Web Store (propósito
único, permisos mínimos, política de privacidad, sin código remoto) y distribución interna (política
empresarial / listado privado); revisión de seguridad por manejar datos personales en tránsito; el beneficio es
pequeño (ahorra teclear dos campos; **no ayuda con el CAPTCHA**, que es lo que más pesa).

**Para reconsiderarla.** (1) Un piloto de la Fase 5 que muestre que el tecleo o el cambio de ventana es un
cuello de botella real; (2) confirmación por escrito de ADRES sobre este uso; (3) que una persona verifique el
flujo y el DOM reales del portal. No se publica nada ni se usa la Chrome Web Store.

### 7.20 Mesa operativa de validación de EPS (Fase 5 EPS)

Convierte la infraestructura de las Fases 1–4 en un flujo de trabajo para ~6 funcionarios. **No reconstruye
nada**: la Mesa consume los casos de uso existentes (reserva, decisión, consulta ADRES) y añade una capa de
lectura, priorización y asignación. La decisión es siempre de una persona; la recomendación es una ayuda.

**Backend** (`application/use-cases/documentos/mesa-eps.use-case.ts`, `infrastructure/controllers/mesa-eps.controller.ts`,
`domain/services/mesa-eps.domain-service.ts`):

| Ruta (`/api/v1/mesa-eps`) | Roles | Qué hace |
|---|---|---|
| `GET /` | auxiliar, coordinación, administración | Bandeja con KPIs, filtros, búsqueda y paginación |
| `GET /supervision` | coordinación, administración | Reservas por funcionario, casos sin asignar, tiempos |
| `POST /siguiente` | auxiliar, coordinación, administración | **Tomar siguiente**: elige y reserva en una sola sentencia atómica |
| `GET /:id` | ídem | Detalle: datos con fuente, autenticidad, afiliación, comparación triple, discrepancias, recomendación, evidencia, historial, versiones, tiempos |
| `GET /:id/certificado` | ídem (caso propio vigente o supervisión) | Visor protegido (ver P‑73) |
| `POST /:id/decision` | ídem | Aprobar / devolver (motivo del catálogo) / rechazar |

Tutor, estudiante, empresa y extensión no entran (403); sin sesión, 401. Coordinación con escuelas ve solo las suyas.

- **Prioridad transparente (sin IA).** Antigüedad 1 pt/día (tope 30), inicio de práctica en ≤15 días o ya iniciada +20,
  reenvío (versión > 1) +10, discrepancia crítica persistida +10, ADRES abierto +5. La misma regla está en TypeScript
  (`calcularPrioridad`) y en el SQL de `tomarSiguiente`; `test:pg` verifica que ordenan igual. Cada fila muestra sus razones.
- **Concurrencia.** `tomarSiguiente` = `UPDATE … WHERE id = (SELECT … ORDER BY prioridad DESC, recibida ASC FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING`:
  seis funcionarios simultáneos reciben seis casos distintos; con 3 casos para 6 personas, 3 reciben y 3 reciben «sin casos».
  Reservar y decidir usan comparar‑y‑fijar por versión; la reserva dura 15 min y se renueva con actividad.
- **Decisión.** Exige reserva propia vigente (revalidada en servidor) y la versión vigente del documento. Devolver exige motivo
  del catálogo (`otro` exige texto). Si la persona se aparta de la recomendación (aprobar con discrepancia crítica o posible
  rechazo; rechazar a un candidato) la justificación sube de 10 a 40 caracteres. Queda `DECISION_EPS_CONTEXTO` en la auditoría.
- **Datos personales.** La lista muestra el documento enmascarado (`••••NNNN`); valores completos y certificado solo con el caso
  tomado por la persona o por supervisión.
- **Tiempos.** `recibida_en`, `primera_revision_en` (se fija al reservar por primera vez), `decidido_en`, horas hasta la decisión,
  reenvíos. Migración `1756000015000` (con relleno de históricos e índices); **no se ejecutó en ninguna base real**.
- **Frescura de ADRES.** Configurable con `ADRES_FRESCURA_DIAS`; sin valor no se declara vencido ningún resultado (no se inventa plazo).
- **Retención.** Sigue el aviso «POLÍTICA DE RETENCIÓN EPS PENDIENTE DE DEFINICIÓN INSTITUCIONAL»; no hay purgas.

**Frontend** (`apps/web/src/app/features/eps/`): `eps.component` (KPIs clicables, vistas «Mis casos», filtros plegables, lista,
Tomar siguiente, supervisión), `eps-detalle`, `eps-visor`, `eps-comparacion`, `eps-adres`, `eps-decision` (diálogo nativo),
`eps-mesa.estado` (signals, sin lógica de negocio) y `eps.util`. Todo standalone y `OnPush`. Ningún estado se comunica solo con
color (icono + texto). Debajo de 1024 px se ve la lista **o** el detalle, con «Volver a la lista».

**P‑73 (firma del enlace en la URL).** Cerrado **solo para el visor de la Mesa**: el certificado se pide con la cabecera
`Authorization` y se muestra como `blob:` local; no hay enlace firmado ni credencial en la URL (`cache-control: private, no-store`).
**Sigue abierto** para el resto de descargas y para el JWT en `localStorage`: migrar toda la sesión a cookie HttpOnly queda fuera de
esta fase.

**Pruebas.** Backend: dominio, caso de uso (6 concurrentes, permisos, decisiones), rutas, migración, `test:pg`. Frontend: no había
infraestructura (`ng test` sin Karma/Jasmine) y el registro de npm no estaba accesible (certificado autofirmado del proxy), así que
se evitó agregar dependencias: `apps/web/pruebas/ejecutar.mjs` empaqueta con `esbuild` y corre `node --test` sobre los servicios con
signals (sin DOM); `npm test -w @sipra/web`. El renderizado se verifica con el **E2E en Chrome real** (`pruebas/e2e/mesa-eps.e2e.mjs`,
protocolo CDP, 1440/1366/1024/móvil; requiere API en dev, base desechable y `ng serve`). Limitación: los componentes no se montan en
pruebas unitarias; si se acepta una dependencia, el siguiente paso es Vitest con jsdom.

**Hallazgos corregidos.** Al arrancar el API compilado por primera vez desde la Fase 3 aparecieron dos defectos que las pruebas
unitarias no ven (no levantan `AppModule`): tres `import` pegados tras la clase en `app.module.ts` (error de inicialización en el JS
compilado) y `VerificadorEpsHttpAdapter` sin `@Inject(REGISTRO_VERIFICADORES_EPS)`. Quedó corregido; **pendiente recomendable:** una
prueba que arranque `AppModule` (humo de DI).

### 7.21 Estado piloto EPS (Fase 6 EPS)

**Veredicto.** El flujo EPS está **listo para un piloto controlado**, no para producción general. Lo construido es estable, seguro en lo
que se pudo probar, operable y medible; lo que falta lo decide el proceso (políticas) y solo lo puede demostrar un piloto con documentos
reales autorizados (calidad de lectura sobre certificados reales de varias EPS). Ninguna cifra de calidad de este documento proviene de
documentos reales: **no existe todavía un corpus real** y no se inventan resultados.

#### 7.21.1 Capacidades

Lectura local del certificado (PDF digital, escaneado, PNG, JPEG; texto nativo → QR → OCR solo si hace falta); comparación con SIPRA;
verificación oficial **apagada** (inventario de verificadores vacío); consulta ADRES asistida (la persona resuelve el CAPTCHA); Mesa de
validación para ~6 funcionarios con reserva atómica, «tomar siguiente», decisiones humanas con justificación reforzada, reenvíos
(versión vigente), supervisión y métricas; auditoría y evidencias de solo inserción; interruptores de incidente; métricas Prometheus sin PII.

#### 7.21.2 Limitaciones y riesgos que persisten

- **Calidad de lectura sin medir en real.** Depende de las EPS y de la calidad de los escaneos/fotos; se mide en el piloto (§7.21.9).
- **Sin verificación oficial de autenticidad.** Ninguna EPS tiene un mecanismo confirmado: la autenticidad queda «no verificable» y la decide una persona. Un QR no prueba nada.
- **ADRES contrasta afiliación, no autentica el certificado**, y es manual (CAPTCHA humano): el cuello de botella del flujo.
- **Sesión del navegador** (JWT en `localStorage`, 8 h sin revocación) y **sin limitación de tasa** (§7.21.6): bloqueantes para producción general (P-13, P-73).
- **Escala de la bandeja.** Hasta ~2.000 casos abiertos todo es en memoria con aviso; con 10.000 el listado muestra los 2.000 más antiguos (los KPI usan el total real).
- **Parsers nativos** (pdf.js, ZXing/WASM, decodificador de imágenes) sobre archivos de terceros: ver §7.21.5; sin antivirus.
- **Texto libre de las justificaciones** que escriben los funcionarios puede contener datos personales (queda en `auditoria` y `documentos`).
- **Evidencia anterior a la Fase 1.** Los certificados cargados antes de la migración 11 no tienen validación EPS: hay que reprocesarlos (trabajo `validar_documento`) o pedir reenvío.

#### 7.21.3 Decisiones institucionales pendientes

1. **Frescura de la consulta ADRES** (`ADRES_FRESCURA_DIAS`): FRESCURA ADRES PENDIENTE DE DEFINICIÓN DEL PROCESO. Hoy se muestra «consultada hace X días» y **nada se declara vencido**.
2. **Retención EPS** (`EPS_RETENCION_DIAS`): POLÍTICA DE RETENCIÓN EPS PENDIENTE DE DEFINICIÓN INSTITUCIONAL. Hay que decidir plazo para: certificado EPS (archivo), resultado ADRES (PDF), evidencias (hechos leídos, hashes), texto derivado de OCR y auditoría. Hoy **no se purga nada** (la única purga automática es la imagen de la cédula, 30 días) y **la auditoría histórica nunca debe borrarse como efecto colateral**: cualquier purga futura conserva auditoría y hash.
3. Umbrales de calidad y de operación de §7.21.9–7.21.10 (se proponen como candidatos).
4. Qué EPS tienen un verificador oficial aprobado (hoy ninguna) y si se autoriza una extensión del navegador (estudio de la Fase 4: no recomendada).
5. Si, y bajo qué evidencia, se evaluará algún día la autoaprobación (hoy **imposible**: el arranque se niega si `EPS_AUTOAPROBACION_HABILITADA=true`).
6. Responsables y capacidad del piloto (§7.21.9) y quién puede apagar un interruptor en un incidente.

#### 7.21.4 Arranque real, verificación de calidad y migraciones

- **Smoke de arranque** (`npm run smoke:arranque`): carga el JS **compilado**, resuelve `AppModule`, escucha en un puerto libre, exige `/salud` 200, rutas protegidas 401 y `/metrics` no abierto, y cierra. Se verificó por **mutación** que detecta los dos defectos reales de la Fase 3 (import tardío → `Cannot access … before initialization`; `@Inject` ausente → `UnknownDependenciesException`).
- **Validación local** (el despliegue sigue **manual**): pruebas del frontend, smoke de arranque, `test:pg` y la verificación de migraciones se ejecutan como comandos locales (GitHub Actions se retiró del repositorio, bitácora 0.38.4).
- **Orden exacto de migraciones (16):** `1756000000000` EsquemaInicial · `…001000` RolAplicacionMinimoPrivilegio · `…002000` CatalogosYEstado · `…003000` ParametrosOperativos · `…004000` ModalidadesRealesYEtapas · `…005000` ProcesoBaseSgp · `…006000` FormularioUnicoRegistro · `…007000` BitacoraYCierre · `…008000` SolicitudesArl · `…009000` CronogramaYPqrs · `…010000` ConsentimientoVersionado · **EPS:** `…011000` ValidacionEps · `…012000` EvidenciaEpsOcr · `…013000` VerificacionEps · `…014000` ConsultaAdres · `…015000` MesaEps. Todas tienen `up()` y `down()`.
- **Desde cero** (`npm run verificar:migraciones`, solo PostgreSQL local): 16 aplicadas en orden, segunda ejecución sin cambios, restricciones e índices válidos, 0 filas huérfanas, disparadores de inmutabilidad, privilegios de `sipra_app` (sin UPDATE/DELETE en `auditoria` ni en evidencias).
- **Reversibilidad.** `down` de 15, 14 y 13 es seguro (quita columnas, índices y restricciones propias; el de 14 restituye una restricción anterior y **se niega** si hay datos que la contradigan). El de **12 se niega a propósito** si existen evidencias de OCR (tabla de solo inserción): verificado, queda registrada y sin daño. El de **11 elimina las tablas EPS con todos sus datos**: solo para bases desechables; **en un ambiente real el rollback es corregir hacia adelante y apagar con un interruptor, no revertir migraciones**.
- **Upgrade desde pre-EPS** (migraciones 0–10 + semillas + documentos, decisiones y auditoría sintéticos): al aplicar 11–15, las 24 tablas previas conservan **conteo y contenido idénticos** (huella MD5), ningún id cambia, la auditoría previa queda completa, la 15 rellena `recibida_en` con la fecha de carga de los 4 certificados existentes, FKs válidas (38 → 48) y la aplicación arranca.

#### 7.21.5 Interruptores de incidente y archivos

| Variable | De fábrica | Efecto al apagar (sin desplegar código) |
|---|---|---|
| `EPS_VALIDACION_HABILITADA` | `true` | Mesa y decisiones responden 503; los certificados se cargan y **esperan** (el reintento es idempotente) |
| `ADRES_ASISTIDO_HABILITADO` | `true` | Preparar, cargar, procesar y bandeja ADRES responden 503 |
| `EPS_OCR_HABILITADO` | `true` | Sin OCR: se lee texto nativo y QR; lo demás pasa a revisión humana |
| `VERIFICACION_EPS_HABILITADA` | `false` | Ninguna consulta a verificadores oficiales |
| `EPS_AUTOAPROBACION_HABILITADA` | `false` | **No puede ser true**: el arranque se niega en todos los ambientes |
| `ADRES_FRESCURA_DIAS`, `EPS_RETENCION_DIAS` | sin valor | Vacío = «pendiente»; la retención es solo configuración (una prueba estática garantiza que nadie la lee para purgar) |

Los interruptores se leen en cada uso (no se cachean). Apagar no borra ni reasigna nada.

**Archivos.** Solo PDF, PNG y JPEG; tipo real por firma binaria; el nombre del archivo **nunca** forma parte de la ruta (la genera el servidor); el almacenamiento rechaza rutas que salen de su raíz; PDF sin acciones activas (`/JavaScript`, `/OpenAction`, `/AA`, `/Launch`, `/EmbeddedFile` se neutralizan sin cambiar el tamaño); pdf.js corre en un hilo aparte con límites; límites de páginas y de píxeles (una «bomba» PNG de 60.000 × 60.000 se descarta sin rasterizar); PDF cifrado, vacío o truncado → ilegible, nunca error ni aprobación. **¿Antivirus?** Para el piloto controlado el saneamiento + parsers acotados basta (documentos de estudiantes de la propia institución, pocos funcionarios, sin ejecución de contenido). **Antes de producción general se recomienda** escaneo con ClamAV (o Cloud Storage + análisis) con punto de integración en `AlmacenamientoPort.guardar` / antes de encolar `validar_documento`, y mantener actualizados `pdfjs-dist`, `@napi-rs/canvas` y `zxing-wasm` (no se pudo ejecutar `npm audit`: el registro no está accesible desde esta máquina por el certificado del proxy). No se agregó infraestructura.

#### 7.21.6 Seguridad: regresiones y backlog

- **SSRF.** La regresión encontró brechas reales en `esDireccionPrivada` (6to4 `2002::/16`, Teredo/`2001::/23`, SIIT `::ffff:0:a.b.c.d`, `100::/64`, `192.88.99.0/24`, NAT64 local): corregidas y cubiertas. Con el inventario de verificadores vacío hay **cero** salidas HTTP (verificado con espías de DNS y sockets); redirecciones, hosts parecidos, puertos, esquemas y rebinding ya estaban cubiertos.
- **ADRES.** Prueba estática: sin Puppeteer/Playwright/Selenium, sin cookies ni reCAPTCHA, ningún archivo que nombre ADRES hace HTTP, el único dominio de ADRES aparece como enlace para la persona, el flujo EPS no usa OpenAI/Anthropic y no existe extensión de Chrome.
- **PII.** Prueba con datos centinela (cédula, nombre, apellido, correo) sobre preparar/cargar/procesar y el camino de error: ni logs técnicos ni consola los contienen (con «canario» que prueba el captador), ni `auditoria.metadatos` (solo ids, enumeraciones, conteos y bytes). La auditoría demuestra quién, qué y cuándo sin copiar el documento.
- **Autorización.** Matriz por 7 perfiles × 6 operaciones de la Mesa (solo auxiliar, coordinación y administración operan; solo coordinación y administración supervisan; un perfil sin acceso no cambia nada); IDOR: un id de otra escuela o inexistente responde igual (404), sin confirmar existencia; sin tener el caso no se ven valores ni el certificado.
- **Sesión / P-73 — qué sigue abierto** (backlog por prioridad): (1) **limitación de tasa** inexistente; (2) JWT en `localStorage` → cookie `HttpOnly` + `SameSite` + CSRF; (3) revocación/rotación de `JWT_SECRETO` y cierre de sesión en servidor; (4) CSP, HSTS y cabeceras de nginx en todos los `location`; (5) firma de descarga en la URL y reutilización de `JWT_SECRETO` en **otros** flujos de descarga (cerrado solo en el visor de la Mesa). No se rediseñó la sesión.
- **Limitación de tasa (propuesta, sin implementar):** no hay `@fastify/rate-limit` ni `@nestjs/throttler` y no se puede instalar aquí; exige decidir dónde (Cloud Armor/Redis). Límites sugeridos por usuario: ingreso 10/min por IP; carga de documentos 20/min; preparar ADRES 30/min; cargar/procesar resultado 20/min; decisiones 60/min; tomar siguiente 30/min; lectura general 300/min.

#### 7.21.7 Rendimiento, concurrencia y recuperación (máquina de desarrollo; no equivale a Cloud Run)

**OCR concurrente** (`npm run lectura:benchmark:concurrente`, corpus sintético mixto, `LECTURA_LOCAL_OCR_CONCURRENTES=1`, 2 renders): arranque en frío 1,4 s; 1 documento 0,2–0,6 s; 3 simultáneos 0,9–1,2 s; **6 simultáneos 7,2–7,9 s en total (media 3,4–3,6 s por documento)**, sin errores ni vencimientos. **RSS pico 398 MB (39 % de 1 GiB; 226 MB son la base de la herramienta)**; con OCR concurrente 2 no hay mejora (370 MB, 7,2–8,3 s). Conclusión: **1 GiB sigue siendo razonable** con concurrencia moderada y OCR de una lectura por instancia; la latencia con 6 a la vez es de segundos y el trabajo es asíncrono. Con 1 vCPU puede ser varias veces más lenta: medir en el piloto. No se tocó Cloud Run.

**Mesa con volumen** (`npm run carga:mesa`, datos sintéticos de Mesa, sin OCR, PostgreSQL local; milisegundos):

| Casos abiertos | SQL de la bandeja | Listar (caso de uso) | Supervisión | Tomar siguiente | 6 simultáneos |
|---|---|---|---|---|---|
| 100 | 16–21 | 22 | 11 | 7–11 | 70 (6/6 distintos) |
| 1.000 | 58–74 | 94 | 28 | 26–32 | 62 (6/6) |
| 10.000 | 137–221 (tope 2.000 filas) | 201–228 | 44–64 | 55–81 | 163–178 (6/6) |
| 10.000 + 30.000 decididos | 172–217 | — | 147 | 74–225 | — |

- **Defecto encontrado y corregido:** con más de 2.000 abiertos, el listado y los KPI se quedaban en 2.000 sin avisar. Ahora los KPI usan un conteo SQL exacto, la bandeja avisa «se muestran los N más antiguos de M» y «Tomar siguiente» (SQL) siempre considera todos.
- **N+1 / orden en memoria / filtros:** el listado hace una consulta (más una para los nombres de reserva) y filtra y ordena en memoria sobre ≤ 2.000 filas; es la única parte que no escala, aceptable para el piloto.
- **EXPLAIN (ANALYZE, BUFFERS):** ningún barrido secuencial en las consultas principales (índice único por documento, `documentos_pkey`, `ix_documentos_estado`); el costo crece linealmente con los casos abiertos por la subconsulta de «versión vigente» y el cálculo de prioridad por candidato. **No se agregó ningún índice: no hay evidencia de que haga falta** (el índice parcial `ix_veps_mesa` ya existe). Revisar si los abiertos superan ~10.000.
- **Concurrencia operativa** (6 funcionarios × 150 acciones aleatorias simultáneas sobre 1.000 casos: tomar siguiente, renovar, liberar, decidir, adjuntar evidencia): **900 acciones en 2,7 s** (368 tomas, 161 renovaciones, 135 liberaciones, 157 decisiones, 79 evidencias): decisiones aplicadas = decisiones en base (157), 0 evidencias perdidas, 0 errores de base; las invariantes (ningún caso en dos manos, ninguna decisión pisada, ninguna evidencia perdida, cero `40P01`/`40001`) las verifica la propia herramienta y **falla** si se rompen. `test:pg` agrega 10 instancias reiniciando a la vez sobre un reclamo vencido: exactamente una lo retoma, y ninguna lo retoma antes de que caduque.
- **Recuperación sin corrupción:** almacenamiento que falla al guardar (nada cambia, la consulta sigue vigente); proceso que muere tras guardar el estado y antes de la evidencia (estado estable, `procesar` completa sin duplicar); lector que cae (queda en error recuperable); reserva que expira a mitad del flujo (409, caso intacto); reclamo de procesamiento vencido que se retoma una sola vez; reintento tras decisión humana que no la pisa.

#### 7.21.8 Observabilidad y alertas (sin PII; `/metrics` sigue exigiendo token)

| Métrica | Tipo | Para qué |
|---|---|---|
| `sipra_eps_documentos_procesados_total{ruta,ocr}` | contador | certificados leídos y por qué ruta |
| `sipra_eps_ocr_total` | contador | cuántos requirieron OCR |
| `sipra_eps_decisiones_total{decision,aparta_de_recomendacion}` | contador | decisiones humanas y cuántas se apartan de la recomendación |
| `sipra_eps_tiempo_revision_horas` | histograma | llegada → decisión |
| `sipra_eps_pendientes_revision`, `sipra_eps_pendientes_adres`, `sipra_eps_sin_asignar` | gauge (en cada scrape, caché 5 s) | backlog |
| `sipra_eps_procesamiento_atascado`, `sipra_eps_procesamiento_error` | gauge | worker muerto o fallos |
| `sipra_eps_candidatos_autoaprobacion` | gauge | **modo sombra**: casos que hubieran sido candidatos; no se aprueba nada |

**Alertas propuestas para producción** (no se configuró GCP): `procesamiento_atascado > 0` por 15 min; `procesamiento_error` creciente o > 5 % de los procesados en 1 h; `pendientes_revision` creciendo 3 h seguidas o `sin_asignar` > capacidad horaria × 2; tasa de OCR (`ocr_total` / procesados) fuera de su banda del piloto; p95 de `sipra_pipeline_duracion_seconds` y de `http_request_duration_seconds` sobre umbral; trabajos de Cloud Tasks fallidos o en cola > N; errores 5xx de `/mesa-eps/*` y errores de almacenamiento > 1 %; cualquier `403`/IDOR inusual (`sipra_accesos_fuera_de_alcance_total`); caída del tiempo hasta decisión (p90 > 72 h).

#### 7.21.9 Piloto: corpus, muestra, métricas y criterios

**Corpus.** `pilot-data/` (ignorado por Git salvo `.gitkeep` y la plantilla `manifiesto-evaluacion.plantilla.csv`): `pilot-data/documentos/` recibe archivos autorizados, anonimizados o sintéticos; el manifiesto **no tiene datos personales** (`caso_id, archivo, formato, tipo_documento, tiene_qr, hash_documento, hash_nombre, eps_esperada, regimen_esperado, estado_esperado, fecha_expedicion_esperada, observaciones`; la identidad se anota como SHA-256 normalizado con `--hash-documento` / `--hash-nombre` por entrada estándar). `npm run piloto:evaluar -w @sipra/api` lee el corpus, **no imprime valores extraídos** y entrega la matriz por campo; sin corpus no calcula nada; `-- --sintetico` es una autoprueba de la herramienta (cifras sin valor real).

**Muestra propuesta (no existe aún; 80 certificados autorizados o anonimizados):** 20 PDF digitales (10 con QR, 10 sin) · 20 PDF escaneados · 25 imágenes (JPEG/PNG; 8 rotadas, con sombra o de baja iluminación) · ≥ 6 EPS distintas · regímenes contributivo (cotizante y beneficiario) y subsidiado · 56 vigentes y 8 vencidos · 8 con discrepancia (otro nombre, otro documento, otra EPS) · 8 ilegibles o dañados · y para ADRES, 20 PDF de resultado (activos, inactivos, de otra persona, ilegibles).

**Métricas de calidad** (con la matriz *correcto / incorrecto / no extraído / ambiguo* por campo: documento, nombre, EPS, régimen, estado, fecha; no basta «se procesó»): precisión = correcto/(correcto+incorrecto), cobertura = extraídos/evaluados, exactitud = correcto/evaluados; **% que requiere OCR**; **QR**: detección, falsos positivos, no interpretables; **ADRES**: % de PDF procesables, % por OCR, % `no_determinable`; **operación**: tiempo por caso, casos/hora/funcionario, % que va a ADRES, % con discrepancias, % devuelto, reenvíos, p90 hasta la decisión, **candidatos en sombra**.

**Umbrales candidatos (a acordar con el proceso; no son definitivos):** documento: **incorrecto ≤ 1 %** (leer mal una cédula es peor que no leerla) y cobertura ≥ 90 %; nombre precisión ≥ 97 %; EPS ≥ 95 %; régimen y fecha ≥ 90 %; QR detectado ≥ 90 % donde existe y 0 falsos positivos relevantes; ADRES procesable ≥ 90 % y `no_determinable` ≤ 10 %; tiempo medio de revisión ≤ 5 min por caso con ADRES resuelto; p90 hasta decisión ≤ 48 h hábiles.

**Plan por etapas** (no se inició ningún piloto real): **Etapa 1 — equipo interno + sintéticos** (1 semana: smoke, E2E, ensayo del runbook y de los interruptores); **Etapa 2 — documentos anonimizados/autorizados** (2 semanas, la muestra de arriba, evaluación con `piloto:evaluar`, sin estudiantes reales); **Etapa 3 — piloto limitado con funcionarios reales** (3–4 semanas, una escuela o un periodo, 2–3 funcionarios, con doble revisión del 100 % al inicio y 20 % después). Responsables: Dirección de Prácticas (proceso y umbrales), Tecnología (operación, métricas, interruptores), Jurídica (retención y datos personales). **Detener y revertir** (apagar `EPS_VALIDACION_HABILITADA`; los certificados quedan en espera y el proceso manual anterior continúa) si: cualquier fallo de autorización o mezcla entre estudiantes; pérdida de evidencia o de decisión; un certificado aprobado por error atribuible al sistema; > 1 % de documentos mal leídos sin marcar; datos personales en logs; backlog sin control o `procesamiento_atascado` sostenido.

**GO / NO-GO para pasar de piloto controlado a ampliar (candidatos):** **GO** si en la Etapa 2 y 3: cero fallos críticos de autorización; cero mezcla entre estudiantes; cero pérdida de evidencia o decisión; documento incorrecto ≤ 1 % y los demás umbrales; tiempos operativos aceptados; todos los errores recuperables (sin intervención en base); ≥ 95 % de las decisiones humanas coherentes con la recomendación o justificadas; y las decisiones institucionales de §7.21.3 (1, 2 y 6) tomadas. **NO-GO** si falla cualquiera de los anteriores o no hay limitación de tasa, sesión endurecida y antivirus acordados para producción general.

**Autoaprobación en sombra.** No se activa. El piloto mide `sipra_eps_candidatos_autoaprobacion` y cuántos candidatos terminó **devolviendo o rechazando** una persona; con esa evidencia se decidirá más adelante, por escrito, si tiene sentido evaluarla.

#### 7.21.10 Runbook (no se ejecutó ningún despliegue)

1. **Desplegar:** manual con `bash infra/gcp/desplegar.sh`. Antes: validación local en verde (`lint`, pruebas, `build`), incluidos el smoke de arranque, `verificar:migraciones` y `test:pg`.
2. **Migrar:** `npm run migration:run` en la base del ambiente (nunca `synchronize`); aplicar en orden las 16; en `qa`/`pre`/`prod` solo con el responsable de datos. **Rollback = corregir hacia adelante + interruptor**, no `migration:revert` (§7.21.4).
3. **Verificar salud:** `GET /api/v1/salud` 200 y `npm run smoke:arranque` sobre el build; `/metrics` con token.
4. **Comprobar el worker:** `sipra_eps_documentos_procesados_total` crece; `sipra_eps_procesamiento_atascado = 0`; en Cloud Tasks sin trabajos fallidos. Los documentos «analizando» con reclamo vencido (15 min) se retoman solos (tarea cada 10 min).
5. **Probar la Mesa:** con perfil auxiliar sintético, tomar un caso, abrir el certificado, preparar ADRES (sin abrir el portal), decidir y verificar el historial (guion del E2E: `apps/web/pruebas/e2e/mesa-eps.e2e.mjs`).
6. **Apagar sin desplegar:** cambiar la variable y reiniciar la revisión: `EPS_VALIDACION_HABILITADA=false` (todo EPS), `ADRES_ASISTIDO_HABILITADO=false`, `EPS_OCR_HABILITADO=false`, `VERIFICACION_EPS_HABILITADA=false`. `EPS_AUTOAPROBACION_HABILITADA` no se puede encender.
7. **Recuperar la cola:** reencender y dejar que los reintentos (idempotentes) completen; un trabajo manual `validar_documento` por documento desde el panel de trabajos de administración; no borrar filas.
8. **Revisar métricas:** gauges de §7.21.8 y p90 de revisión; revisar a diario durante el piloto.

#### 7.21.11 Hallazgos corregidos en la Fase 6

1. Brechas de SSRF en rangos de transición IPv6/IPv4 (§7.21.6). 2. La supervisión de la Mesa no pasaba por el interruptor. 3. Con > 2.000 casos abiertos los KPI mentían (§7.21.7). 4. CI no corría las pruebas del frontend, ni el arranque real, ni las migraciones EPS, ni `test:pg`. 5. `FRESCURA` solo se mostraba como «sin plazo»: ahora informa los días desde la consulta sin declarar nada vencido. 6. Faltaba prueba de que ninguna purga automática alcance los datos EPS. 7. Cache del hook de diseño (`.impeccable/hook.cache.json`) ignorada en Git; `.impeccable/config.json` (ya versionado) trae una ruta absoluta de la máquina local y un ignore de `broken-image` para el visor: **se recomienda dejar de versionarlo** (decisión del propietario).

#### 7.21.12 Prueba manual con certificados reales: formato de tabla, datos faltantes y visor

La prueba manual con un certificado antiguo de EPS (el archivo vive fuera del repositorio) encontró cinco problemas. Ninguno cambió
la arquitectura ni las reglas de seguridad (lectura 100 % local, blob autenticado, auditoría `DOCUMENTO_VISUALIZADO`, P‑73 sin reabrir).

1. **Extracción incompleta — causa.** pdf.js entrega el texto en el orden en que el generador dibujó cada fragmento, y el lector deja cada fragmento en su
   línea. En las tablas de los certificados reales las **etiquetas van juntas en un bloque y los valores en otro**, sin «Etiqueta: valor»; la fecha de
   generación queda varias líneas después de su etiqueta; y algunas fuentes traen el mapa de caracteres dañado (la tilde sale como otro carácter:
   «AFILIACIYN», «generaci:n», «NZMERO»). El extractor solo reconocía frases y «Etiqueta: valor», así que únicamente salió la entidad del encabezado.
   `RC` (registro civil) tampoco existía como tipo de documento y «VIGENTE» no se normalizaba como activo.
2. **Extracción — cambio.** `extraccion-eps-lineas.domain-service.ts` (dominio puro) lee **por la forma del valor**: un tipo y número de documento (también con el tipo en
   palabras junto al número), un nombre propio junto al documento o tras la etiqueta, una palabra de estado, el tipo de afiliado y la fecha que sigue a la
   etiqueta de *generación/expedición*, con etiquetas tolerantes a un carácter dañado donde iría una tilde. Reconstruye las líneas visuales del texto nativo (palabra por
   palabra). Corre **después** de las reglas por frase. Campos nuevos: `tipo_afiliado`; `RC` en `normalizarDocumento`; «cédula ciudadanía», `el(la)/señor(a)`, el año «2.026» y «NÚMERO» dentro del documento.
   La **fecha de ingreso a la EPS nunca se usa** como fecha del certificado; sin etiqueta de generación/expedición la vigencia queda «no determinada».
   **OCR de respaldo:** si el texto digital no da los campos clave (capa superpuesta, desordenada o dañada), se hace también OCR local de las páginas con texto
   (antes solo de las páginas sin texto); la misma EPS escrita distinto por el texto y por el OCR no se toma por conflicto.
3. **Comparación.** Un dato ausente **nunca** es «coincide»: la Mesa muestra una discrepancia de severidad `insuficiente` por cada dato clave sin leer (documento, nombre, fecha de expedición;
   solo con el certificado ya procesado) y la comparación trae «Certificado vs SIPRA» (`coincide` / `diferente` / `insuficiente`). Documento o nombre distintos siguen siendo **críticos**.
4. **Recomendación.** Orden: 1) documento/tipo incorrecto (`documento_incorrecto`, bandera `C2_TIPO_INCORRECTO`), 2) discrepancia crítica de identidad, 3) certificado vencido
   (`certificado_vencido`), 4) información insuficiente, 5) autenticidad o afiliación inválidas, 6) ADRES pendiente. «Falta ADRES» ya no oculta nada anterior; la Mesa muestra la principal y «También aplica» con las demás.
   Son códigos que **solo calcula la Mesa** (no se guardan: sin migración). Aprobar contra «documento incorrecto» exige la justificación reforzada; el vencimiento no la exige ni rechaza solo.
5. **Vigencia.** Con la fecha de **expedición/generación** y `arl.dias_vigencia_eps`: «CERTIFICADO VENCIDO», fecha, días transcurridos y la regla institucional (30 días de fábrica). Es información para la
   decisión humana, no un rechazo.
6. **Visor.** Solo el visor (la Mesa no cambia): vista previa de ≥ 480 px **sin la barra del visor nativo** (no se duplican controles) y «Ampliar documento» abre un diálogo modal
   casi a pantalla completa (1280 px de ancho máximo; pantalla completa en móvil) con la barra nativa (zoom, páginas, descarga e impresión), «Cerrar» y Esc. Ampliar **reutiliza el mismo blob**: no vuelve a pedir
   el archivo ni genera otra visualización auditada. Las imágenes tienen zoom propio.

**Límites conocidos.** Si la fuente del PDF trae el mapa de caracteres dañado, el texto digital puede traer letras cambiadas en el nombre (p. ej. «Ñ» leída como «D»): la persona
debe confirmar el nombre en el visor. Un PDF con fragmentos superpuestos (varias capas del mismo texto) solo se resuelve con el OCR de respaldo.
**Reproceso.** El pipeline es idempotente por contenido: para volver a leer un certificado hay que cargar una **nueva versión con contenido distinto**; una copia idéntica no se vuelve a leer.

#### 7.21.13 Estación de trabajo de la Mesa (solo presentación)

Rediseño de la **experiencia y el layout** del detalle de la Mesa; no cambia extracción, OCR, comparación, ADRES, recomendaciones, reservas, permisos, endpoints ni modelos.

- **Antes:** una pila de doce tarjetas (≈ 5.800 px de detalle y ≈ 6.500 px de página a 1440) con el certificado fuera de la primera pantalla, y una comparación en tabla de seis columnas que partía las palabras.
- **Ahora, desde 1200 px de ventana:** al abrir un caso la lista se oculta (se puede fijar al lado y la preferencia se recuerda por navegador) y el detalle se compone en **dos columnas** que responden al ancho del propio detalle (*container query*):
  certificado fijo a la izquierda (≈ 42-45 %) y la revisión a su lado, en orden de decisión (recomendación, discrepancias, datos extraídos, autenticidad + afiliación, comparación, ADRES). Debajo, una zona secundaria
  (versiones y evidencia, historial con los 4 últimos movimientos y «Ver historial completo», tiempos) y una **barra de decisión fija** al pie.
- **Comparación:** una fila por campo (etiqueta sobre valor: SIPRA · certificado · ADRES) con «Certificado vs SIPRA» y el resultado ADRES; ninguna palabra se parte.
- **Responsive:** 1024-1199 px, lista o detalle (como en móvil) con el documento arriba y la revisión debajo; 390 px, una columna sin sticky ni scroll horizontal.
- **ADRES** conserva el flujo (se abre fuera de SIPRA; sin iframe). El visor, el blob autenticado y el modal ampliado no cambian.
- Cabecera de la Mesa más baja (KPI en una línea, filtros plegados), lista de casos más compacta. Sin tokens ni dependencias nuevas; funciona en los temas oscuro y claro.
- **Segunda pasada: aprovechar el ancho.** La medida de lectura del armazón (`main` a 78 rem) dejaba hasta 440 px vacíos a la derecha a 1920 px. `/eps` es ahora una vista de trabajo ancha (`main.ancho`, hasta 150 rem y con relleno lateral de 16 px); las demás pantallas conservan su medida. Desde 1200 px la bandeja (240–288 px, fija y con desplazamiento propio) va junto al detalle, que recibe todo el resto: certificado ≈ 40 % y revisión ≈ 60 %. «Ocultar» la bandeja (preferencia por navegador) devuelve su ancho al caso.
- La revisión es a su vez un contenedor (*container query* `rev`): discrepancias como lista estructurada (severidad | título y explicación), datos extraídos junto a autenticidad y afiliación cuando hay ≥ 46 rem, comparación como tabla Campo | SIPRA | Certificado | ADRES | Resultado desde 40 rem y como filas compactas por debajo, versiones/evidencia e historial en dos columnas desde 30 rem, tiempos en una banda de una línea y los pasos de ADRES plegados (`<details>`). El flujo ADRES no cambia (sin iframe).

<!-- FIN_PILOTO_EPS -->

---

### 7.22 Acta de iniciación de prácticas (Bloques 0–4)

Validación local del acta de iniciación (`TipoDocumento.ACTA_INICIO`). El acta **confirma o contradice** lo que SIPRA ya sabe de la práctica; **nunca lo establece ni lo modifica**, y **nunca se autoaprueba**: la decide una persona.

**Formatos.** Los tres formatos institucionales conocidos son combinaciones de dos datos independientes (remuneración y quién asume la ARL): *remunerada + empresa*, *no remunerada + CUN* y *no remunerada + empresa*. El dominio no guarda un enum combinado. El código del formato (`DPE-FO03`, `DPE-FO02`) **no** identifica el tipo: dos formatos distintos lo comparten. La clasificación usa título, estructura (secciones, rótulos, campos) y la sección donde figura la obligación de afiliar a la ARL.

**Dominio puro** (`domain/entities/acta-iniciacion.ts`, `domain/services/*-acta.*`):

| Pieza | Qué hace |
|---|---|
| `clasificacion-acta` | `iniciacion_practicas` / `documento_incorrecto` / `no_determinable`. «No pude leer» no es «no es un acta». Remuneración del título; responsable de la ARL por **dos señales independientes** (encabezado y sección de obligaciones): coinciden → confianza alta; una sola → media; se contradicen o una sección no se pudo reconocer → `no_determinable` + discrepancia crítica del documento. Nunca se escoge una. |
| `extraccion-acta` | Campos por etiqueta («Tipo/Modalidad de práctica» y «funciones/actividades» son el mismo campo). Un valor ausente es `null`. |
| `comparacion-acta` | `coincide` / `diferente` / `informacion_insuficiente` por campo. Críticos: estudiante, documento, empresa, NIT, remuneración, responsable de la ARL. Fechas y modalidad: altas. Un dato ausente jamás coincide. |
| `firmas-acta` + `localizacion-firmas` | Solo **presencia probable** (`si` / `no` / `no_determinable`). Sin autenticidad ni biometría. Zona relativa a los rótulos «FIRMA DE LA EMPRESA» / «FIRMA DEL PRÁCTICANTE». |
| `suficiencia-acta` | Propia del acta (no la de EPS): suficiente para *clasificar* ≠ suficiente para *comparar*. |

**Lectura 100 % local** (`LecturaLocalActaService`): texto nativo (pdf.js) → OCR (Tesseract) solo para páginas sin texto utilizable → `analizarActa`. `ACTA_INICIO` es de procesamiento `LOCAL` y no se autoaprueba (`politica-procesamiento`): ni OpenAI ni Anthropic ni OCR externo. La regex antigua («acta de inicio») ya no interviene. Firmas: se miden sobre la página rasterizada descontando texto impreso, líneas del formulario, bordes y ruido (`GeometriaDocumentoPort`). Mismos topes de seguridad que EPS (páginas, píxeles, tiempo).

**Validación de la remuneración y de la ARL de la práctica (Bloque 3).**

- Remuneración esperada = campo **existente** `practicas.tipo_remuneracion` (`remunerada` / `no_remunerada`). No se creó un segundo campo.
- `practicas.responsable_arl` (`empresa` | `cun`, nullable): acuerdo **explícito** de la práctica, capturado en el FUR («¿Quién asume la ARL?», obligatorio para registros nuevos). Es independiente del valor por defecto de la modalidad (`responsableArlPorDefecto`, que solo **sugiere** y puede ser «según cobertura») y de lo que diga el acta. Las prácticas anteriores quedan en `NULL` («No informado»): **no hay backfill ni se infiere de la modalidad**; la comparación dice `informacion_insuficiente`. Tras el registro solo coordinación y administración lo cambian (auditado como `responsable_arl_practica_actualizado`); el estudiante lo fija al registrar y una carga documental jamás lo toca.

**Persistencia** (migraciones `1756000016000` y `1756000017000`; `synchronize` sigue prohibido):

- `validaciones_acta_iniciacion`: **una por documento** (`UNIQUE(documento_id)`), es decir, por versión del acta. Estados: `pendiente`, `procesando`, `revision`, `aprobado_manual`, `devuelto`, `rechazado`, `error` (la Mesa de decisiones llega en el Bloque 4). Guarda `tipo_acta_detectada`, `remuneracion_detectada`, `responsable_arl_detectado`, `firma_empresa`, `firma_practicante`, método de lectura, confianza, motivos (códigos), `datos_extraidos` y `comparacion` (jsonb) y versión optimista. `CHECK`: un documento que no es un acta o no se pudo determinar **no** puede traer remuneración, ARL ni firmas «válidas»; una decisión humana dice quién y cuándo; ni el texto del documento ni imágenes de firma caben en los JSON (claves prohibidas).
- `evidencias_validacion_acta`: **solo inserción** (disparador + permisos), identificadas por `(validación, ronda, tipo)`: `lectura_documento`, `clasificacion_documental`, `comparacion`, `medicion_firmas`, `procesamiento`, `decision_humana`. Sin texto del documento.
- `down` de la 17 se **niega** si hay evidencia (solo inserción); la 16 revierte la columna sin tocar las prácticas.

**Minimización.** Solo se conserva una lista blanca de campos (nombre, documento, programa, modalidad, fechas, funciones —máx. 500 caracteres—, empresa, NIT, jefe, representante, docente monitor y datos del formato). No se conservan dirección, barrio, teléfonos, lugar de expedición, semestre, ciudad, departamento ni documentos de terceros. Un documento que no es un acta no conserva datos extraídos. La comparación persistida guarda el veredicto de cada campo, **sin** el valor de SIPRA (es canónico en Usuario/Práctica/Empresa) ni el del acta (ya están en `datos_extraidos`).

**Idempotencia y versionado.** El reintento no crea otra validación (`INSERT … ON CONFLICT DO NOTHING`), no duplica evidencias (misma ronda), no crea otra versión documental y no pisa un resultado ni una decisión humana (compare-and-set por versión). Un error abre una **ronda nueva** al reanudar; las evidencias de la anterior no se tocan. Una versión nueva del acta tiene su propia validación, evidencias, firmas y comparación: nada se copia de la anterior.

**Auditoría.** `acta_procesada` (una por procesamiento, con códigos y conteos) y `responsable_arl_practica_actualizado`. No se audita cada paso interno del OCR.

**Pendiente.** (1) Validar la extracción de valores con **al menos un acta diligenciada real, anonimizada o autorizada**: las tres plantillas reales están en blanco. (2) Calibrar los umbrales de firma con actas firmadas reales. (3) Bloque 4: Mesa de revisión (reserva, decisión, devolución), endpoints y roles (auxiliar, coordinación, administración). (4) UI del estudiante (estados «Acta en revisión» / «Necesita corrección»). Herramienta de validación manual: `apps/api/herramientas/validar-actas-reales.ts` (`SIPRA_ACTAS_DIR`, fuera del repositorio; solo imprime códigos).

**Mesa de Actas de Iniciación (Bloque 4: flujo operativo y API).** Independiente de la Mesa de EPS (no se copió `mesa-eps.use-case`; solo se compartió lo genérico: `JUSTIFICACION_MINIMA`/`REFORZADA` pasaron a `justificacion-decision.ts` y la Mesa de EPS las reexporta, sin cambio de comportamiento).

- **Roles.** Operan (bandeja, tomar, revisar, decidir, liberar lo propio): auxiliar, coordinación y administración. Supervisan y corrigen datos de la práctica: coordinación y administración. El estudiante solo ve el estado humano de SU acta. Docente, empresa y extensión no entran. El acta **solo se decide desde la Mesa**: la decisión general de documentos responde 403 para `acta_inicio` si no viene de la Mesa (se cerró el camino por el que un docente podía aprobarla). Alcance por escuela como en EPS.
- **Reserva operativa** (`validaciones_acta_iniciacion.asignado_a / reservado_en / reserva_hasta`, migración 18): 15 minutos, atómica (`UPDATE … WHERE estado='revision' AND (libre OR vencida OR propia)`): de dos personas a la vez, una recibe 200 y la otra 409. Solo un caso en `revision` se reserva; decidido, no queda reservado (`CHECK`). «Tomar siguiente» elige por prioridad y prueba reservar uno a uno: nunca dos personas con el mismo caso.
- **Endpoints** (`/actas-iniciacion`): `GET /` (bandeja), `GET /supervision`, `POST /tomar-siguiente`, `GET /practica/:practicaId/estado` (estudiante), `GET /:id` (detalle), `GET /:id/archivo` (visor, por la sesión autenticada, sin URL permanente; la apertura se audita), `POST /:id/tomar`, `POST /:id/liberar`, `POST /:id/decision`; y la corrección controlada de remuneración y responsable de la ARL, que desde 0.43.0 (G5) se hace con `PATCH /practicas/:id/datos` (solo coordinación y analista; la ruta `datos-gobernantes` se retiró).
- **Bandeja.** Solo la versión **vigente** de cada acta, en `revision`. Filtros: remuneración y responsable de la ARL del acta, discrepancias, documento incorrecto, firmas (faltantes / no determinables / completas), reenvío, antigüedad, reserva (libres / mías / otras / vencidas), prioridad mínima y nombre. Prioridad **simple y explicable, sin IA**: documento incorrecto 40, discrepancia crítica 30, firma faltante 15 (no determinable 5), reenvío 10, 2 por día en bandeja (tope 10 días), inicio ya pasado 25 / en una semana 20 / en dos 10. No es una fórmula institucional.
- **Detalle.** Estudiante (documento enmascarado salvo para quien tiene el caso tomado, supervisión o quien decidió), práctica, resumen SIPRA ↔ Acta (remuneración, responsable de la ARL, firmas, clasificación), comparación campo a campo con los valores de SIPRA recalculados **hoy** (la comparación persistida no guarda valores de SIPRA) y la sugerencia de la modalidad **aparte** (no es el dato de la práctica), versiones y historial **de esa versión** (evidencias: códigos y resultados, nunca el texto).
- **Decisión.** Siempre humana. Exige: caso reservado por quien decide (se revalida en el servidor), versión vigente y validación en `revision` (409 si está pendiente, procesando, en error, ya decidida o hay una versión más nueva; **no se crea una validación artificial**). Aprobar contra la recomendación (discrepancia crítica, documento incorrecto, firma faltante o indeterminable) exige al menos **40** caracteres (la misma regla de EPS); rechazar exige justificación (40 si el sistema ve el acta consistente); devolver exige un motivo del catálogo (con «otro», texto). Una sola decisión aplica: el compare-and-set del documento deja pasar a una y las demás reciben 409; una decisión, una evidencia, una auditoría (`decision_acta` + `decision_documento`).
- **Devolución para el estudiante.** Catálogo de motivos con *qué ocurrió* y *qué hacer* (p. ej. «El responsable de la ARL indicado en el acta no coincide con la información registrada en tu práctica.» / «Contacta a coordinación o carga el documento correcto, según corresponda.»). El estudiante recibe estados humanos (Acta pendiente de cargar / pendiente de procesar / Estamos revisando tu acta / Acta en revisión / Necesita corrección / Acta validada / Acta rechazada / Necesita revisión), nunca nombres internos de estado, códigos de discrepancia ni la lectura. Desde ese flujo no puede modificar la remuneración ni quién asume la ARL.
- **Datos que gobiernan la comparación.** Con al menos una versión del acta cargada, **nadie** cambia `tipo_remuneracion` ni `responsable_arl` por la edición común de la vacante (estudiante, docente, auxiliar, empresa: 403; coordinación y administración: deben usar la corrección controlada). La corrección controlada (coordinación/administración) exige justificación (≥10), audita anterior/nuevo/actor/fecha/motivo (`datos_practica_corregidos_acta`), no toca el acta y trata la validación así: **sin decidir** → se recalcula la comparación en una **ronda nueva** (`intentos + 1`; las evidencias anteriores se conservan; `acta_recalculada`); **decidida** → no se reabre ni se modifica; se marca `datos_practica_cambiaron_en`, queda una evidencia `cambio_datos_practica` y el detalle avisa que la comparación decidida ya no corresponde a los datos actuales (`acta_datos_cambiaron_tras_decision`); pendiente/procesando/error → no hay cálculo: usará los datos nuevos al procesarse. No se crea una versión documental (el archivo no cambió). **Reabrir una decisión terminal no existe**: si hace falta, el camino institucional es una nueva versión del acta.
- **Compuerta del responsable de la ARL (dominio).** Una práctica no avanza (inscrita → documentación → en validación → activa) mientras `responsable_arl` sea `NULL`: «Debes indicar quién asume la ARL antes de continuar.» (400). Nunca se infiere de la modalidad. Volver atrás, reanudar una suspendida, cancelar/anular y las modalidades sin colocación nueva no se bloquean. Una práctica histórica con `NULL` sigue siendo válida almacenada.
- **Migración 18** (`MesaActas`): columnas de reserva, motivo de devolución, constancia de cambio de datos, `CHECK`s (reserva coherente, solo `revision` reservada, motivo del catálogo y solo en devolución) y nuevo tipo de evidencia. Su `down` se **niega** si ya hay evidencias de cambio de datos (solo inserción): preferible un fallo explícito a borrar trazabilidad.
- **Decisión atómica (cierre del riesgo del Bloque 4).** Antes, `GestionarDocumentoUseCase.decidir` guardaba el documento (commit propio), luego auditaba y luego reflejaba la decisión en la validación (otro commit): sin unidad de trabajo entre repositorios, una interrupción dejaba «Documento terminal + Validación en `revision`». Ahora la decisión del acta es **una sola transacción** de PostgreSQL (`DecisionActaPgAdapter`, puerto `DecisionActaPort`): bloquea la fila de la validación y luego la del documento (siempre ese orden: sin interbloqueos), comprueba **dentro** de la transacción reserva propia vigente, versión vigente, validación en `revision` y documento no decidido, y escribe juntos documento (compare-and-set por estado), validación (compare-and-set por versión, quién/cuándo/motivo y reserva liberada), evidencia `decision_humana` y las dos auditorías (`decision_documento`, `decision_acta`). Todo lo que se escribe lo arma una función pura del dominio (`planificarDecisionActa`). Fuera de la transacción, y después del commit, solo quedan los efectos que pueden fallar sin invalidar la decisión: avisar al estudiante y anotar la devolución en la bitácora. Aprobar, devolver y rechazar tienen la misma garantía. Ante un fallo intermedio, ROLLBACK completo (documento intacto, validación en `revision`, reserva intacta, sin evidencia ni auditoría). Ante un reintento tras commit o decisiones simultáneas, quien llega después espera el bloqueo, lee la validación decidida y recibe 409 (`ya_decidida`) sin escribir nada (una evidencia, dos auditorías, un solo `decidido_en`). Se eliminó el camino no atómico `registrarDecisionHumana`.
- **Inconsistencia heredada («Documento decidido + Validación en `revision`»).** Solo se **detecta**; no se corrige sola ni hay proceso automático. La supervisión la cuenta (`inconsistentes`) y lista hasta 50 casos (`inconsistencias`: validación, documento, estado del documento, versión); la bandeja marca `inconsistenciaOperativa`; el detalle trae `inconsistenciaOperativa` y `puedeDecidir = false`; tomar, «tomar siguiente» y decidir no operan sobre ese caso (409 / se excluye). La reconciliación la hace una persona, de forma controlada.
- **Experiencia de usuario (Bloque 5).** Tres superficies, sin dependencias nuevas, con los tokens y el armazón actuales (claro/oscuro) y sin tocar la Mesa de EPS (solo se reutilizan sus utilidades puras: errores, fechas, justificación mínima/reforzada).
  - **Mesa de Actas** (`/actas`, `features/actas/`, auxiliar·coordinación·administración; ancho completo como la de EPS; menú propio «Actas de iniciación»). Escritorio: bandeja a la izquierda y, en el caso, **Acta | revisión** (la composición responde al ancho del propio caso con *container queries*; el Acta queda fija mientras se revisa). Menos de 1200 px: una cosa a la vez (lista → caso → decisión en barra inferior fija, por encima de la navegación móvil). KPIs solo operativos y filtrables (Pendientes, Míos, Con discrepancias, Documento incorrecto, Firmas pendientes; «por vencer» aparece solo si hay). Filtros: búsqueda + reserva + firmas + discrepancias a la vista; en «Más filtros»: prioridad, remuneración y responsable de la ARL del Acta, documento incorrecto, reenvío, antigüedad y (solo supervisión) estado. Cada caso en la bandeja: estudiante, empresa, **un** problema principal, «Prioridad · reserva · reenvío» (sin pilas de insignias).
  - **Visor**: el Acta se pide a `GET /actas-iniciacion/:id/archivo` con la sesión (cabecera `Authorization`), se muestra desde un `blob:` local (sin URL permanente ni credencial en la URL) y se libera al cambiar de caso. Se abre sola al tomar el caso; el PDF usa el visor integrado del navegador (páginas, zoom, ajuste al ancho) y hay «Ampliar» a pantalla casi completa. No hay editor.
  - **Resumen y comparación**: resultado principal con las cuatro frases (Consistente · Revisión necesaria · Documento incorrecto · No determinable; «Falta una firma» como variante) y cuatro datos clave (remuneración y responsable de la ARL con SIPRA/Acta, firma de la empresa y del practicante con «Detectada / No detectada / No se pudo determinar» y la ayuda «SIPRA detecta presencia probable de firma; no valida su autenticidad»). Tabla **Campo | SIPRA | Acta | Resultado** en el orden pedido (12 campos); en pantallas angostas cada fila se apila sin scroll horizontal; lo crítico se marca «No coincide · CRÍTICO». La sugerencia de la modalidad para la ARL va aparte, en «Datos registrados en SIPRA», y nunca mezclada con el dato de la práctica. Pestañas Versiones | Evidencia | Historial (versión activa por defecto; la evidencia y el historial son de **esa** versión; «Ver» abre otra versión con el aviso de que no es la vigente).
  - **Decisiones** (barra fija: Aprobar primario · Devolver secundario · Rechazar destructivo; diálogos nativos `<dialog>`): aprobar un Acta consistente es una confirmación simple; contra la recomendación muestra «Estás tomando una decisión distinta de la recomendación del sistema», contador *n / 40* y no deja enviar hasta cumplirlo (el servidor revalida); devolver pide un motivo del catálogo real (con «Otro», texto ≥10) y **previsualiza lo que leerá el estudiante**; rechazar explica el impacto, exige justificación y una confirmación explícita. El catálogo de motivos es **una sola fuente**: el dominio (`catalogoMotivosDevolucionActa`) lo expone en `GET /actas-iniciacion/motivos-devolucion` (`codigo`, `titulo`, `mensajeEstudiante {que, hacer}`, `requiereDetalle`; solo quien opera la Mesa) y la pantalla lo consume (`ActasMesaEstado.motivos`) sin lista propia; si no carga, no se inventa uno.
  - **Avisos**: «Los datos de la práctica cambiaron después de esta decisión» (+ «Ver historial») y «Este caso requiere revisión administrativa» (estado heredado: no se toma ni se decide). Reserva vencida bloquea decidir; la reserva se renueva sola con la actividad cuando quedan <5 min.
  - **Supervisión** (coordinación/administración): libres, tomados, por vencer, vencidos, discrepancias críticas, documentos incorrectos, carga por funcionario, conteo por estado y la lista de inconsistencias (con «Abrir el caso»). Atajos a la bandeja; sin reasignación. **Liberar la reserva de otra persona** se hace desde el caso y pide confirmación.
  - **Corrección controlada** («Corregir datos», solo coordinación/administración, en «Datos registrados en SIPRA»): remuneración, responsable de la ARL y justificación (≥10); advierte «Este cambio puede recalcular la comparación del Acta» (y, si ya hay decisión, «no modificará la decisión histórica») y al guardar dice qué ocurrió (recalculada / decisión histórica conservada / sin cálculo / sin Acta).
  - **Estudiante**: el Acta es una tarjeta del expediente (no un panel aparte) que responde **¿Qué pasó? / ¿Qué debo hacer?** con el texto del servidor (nunca un estado interno), ofrece «Subir nueva versión» (lleva a la carga con el Acta elegida) y deja la versión anterior en segundo plano («Versión 1 · Necesita corrección»). El expediente ya no ofrece decidir un Acta (la API lo negaba con 403): remite a la Mesa. **Registro de práctica**: la modalidad solo **sugiere** quién asume la ARL y **nunca marca** una opción; en un registro nuevo hay que elegir (el formulario no se envía sin elegir; error «Selecciona quién asume la ARL.» asociado al grupo, que es un `fieldset` con `legend`). Cambiar de modalidad solo cambia la sugerencia, no pisa una elección y, si difiere, avisa sin bloquear. No toca prácticas ya registradas ni `responsable_arl` almacenado.
  - **Cambios de API que pidió la pantalla** (sin tocar reglas): los KPIs de la bandeja suman `tomadas`, `porVencer` y `firmasPendientes`; y se corrigió un **defecto**: la bandeja mostraba «sin empresa» cuando la práctica la tenía por `empresa_id` (el detalle sí la mostraba); ahora usa la misma fuente.
  - **Pruebas**: unitarias del frontend (`actas-util`, `actas-mesa-estado`: 112 en total) y **E2E en Chrome real** (`apps/web/pruebas/e2e/mesa-actas.e2e.mjs`, con `apps/api/herramientas/preparar-e2e-actas.ts` que deja prácticas coherentes y genera PDF sintéticos en una carpeta temporal): recorrido estudiante → auxiliar → devolver → estudiante → reenviar → auxiliar → aprobar, rechazo, discrepancia crítica y 40 caracteres, supervisión, liberar reserva, corrección con recálculo, aviso posterior a la decisión, inconsistencia operativa, permisos, 6 anchos (1920–390) sin desborde, contraste ≥4,5:1 en claro y oscuro (medido con canvas, sRGB) y etiquetas de los controles.
- **Pendiente.** La prueba con Actas reales diligenciadas y firmadas (los tres PDF reales eran plantillas en blanco), la política institucional de prioridad y de retención, y la revisión de accesibilidad con lector de pantalla real (el E2E verifica etiquetas, teclado y foco, no la lectura por voz).

### 7.23 Documentos empresariales: RUT y Cámara de Comercio (Bloque 1: dominio, datos y políticas)

Solo dominio, modelo de datos, políticas y persistencia. **No** hay todavía lector real del RUT ni de la Cámara, Mesa, pantallas, RUES real ni verificación web (Bloques siguientes). Los documentos **siguen perteneciendo a la práctica** (`documentos.practica_id`); no se trasladan a la empresa. El procesamiento será 100 % local (pdf.js, Tesseract, ZXing, lectura geométrica, SHA-256): ningún RUT ni Cámara sale a un servicio externo, y tampoco OpenAI/Anthropic.

- **Clasificación canónica, por el CONTENIDO** (`clasificacion-documento-empresarial.domain-service.ts`): `RUT_PERSONA_NATURAL`, `RUT_PERSONA_JURIDICA`, `CAMARA_MATRICULA_PERSONA_NATURAL`, `CAMARA_MATRICULA_SOCIEDAD`, `CAMARA_EXISTENCIA_REPRESENTACION`, `DOCUMENTO_INCORRECTO`, `NO_DETERMINABLE`. Salieron de las 31 muestras reales: la Cámara tiene **tres** variantes (una matrícula mercantil de sociedad no es el certificado de existencia y representación) y el título de la matrícula no dice la persona: la dicen las etiquetas («Razón social» / «Nombres y apellidos»). Poco texto ⇒ `NO_DETERMINABLE` (no «incorrecto»); señales contradictorias ⇒ `NO_DETERMINABLE`; texto suficiente sin rasgos de RUT ni de certificado ⇒ `DOCUMENTO_INCORRECTO` (p. ej. una factura emitida por una cámara). Los motivos son códigos, nunca fragmentos del texto.
- **Expectativa ≠ verdad.** Lo que el estudiante elige (`rut_natural`, `rut_juridico`, `camara_comercio`) es una expectativa; `evaluarExpectativa` informa `coincide`, `persona_distinta` (válido como RUT, pero la persona no es la esperada), `familia_distinta`, `documento_incorrecto` o `no_determinable`. **Nunca reclasifica en silencio**: lo detectado se conserva y lo esperado se informa aparte. `camara_comercio` no fija la persona (quien llama puede aportarla).
- **Vigencia del RUT: indefinida.** La fecha de generación es un dato informativo; no existe `RUT_NO_VIGENTE` por antigüedad ni «año en curso» ni 30/60/90 días en el dominio nuevo. **Legado documentado, sin tocar:** `criterios-documentales.ts` marca `delAnoEnCurso = true` para `rut_natural`, `rut_juridico` y `camara_comercio`; de ahí dependen `conocimiento-documental.domain-service.ts` (criterio `ANO_EN_CURSO`, causal de devolución) y `validacion-arl.domain-service.ts` (`RUT_NO_VIGENTE`/`CAMARA_NO_VIGENTE` en la solicitud de ARL, desde `solicitudes_arl.fecha_expedicion_rut/camara` declaradas a mano), con las pruebas `proceso-sgp-catalogo`, `conocimiento-documental` y `solicitud-arl`, y el texto de `modalidad.entity.ts`. El módulo nuevo **no los importa** (una prueba lo impone): el legado se retirará de forma controlada, como política institucional independiente.
- **Cámara: cuatro ejes separados, nunca una bandera «vigente».** (A) `estadoRegistral` (`activo`/`cancelado`/`otro`/`no_determinable`): **ninguna** de las 14 Cámaras de muestra trae una etiqueta de estado, así que `no_determinable` es un valor normal; solo un estado explícito en el documento lo cambia, y la renovación no lo deduce; el contraste será con RUES. (B) Renovación: `ultimoAnioRenovado` y `fechaRenovacion` (opcional) como datos. (C) Antigüedad del certificado: `fechaExpedicion`, `diasDesdeExpedicion` y la política configurable **`camaraMaxDiasExpedicion`, por defecto `null` = no bloquea** hasta que CUN la defina (**pendiente de definición institucional**; no se fijó 30, 60, 90 ni 365). (D) Autenticidad. Los «60 días» que imprimen los certificados son la ventana de **verificación en línea** (`verificacionDisponibleHasta`, calculada solo si el documento lo declara): no son vigencia registral ni antigüedad.
- **Autenticidad** (`verificada`/`no_verificable`/`invalida`/`no_determinable`): por defecto `no_verificable`. Un QR, un código, una URL o una firma de PDF **presentes no la elevan**; `firmaPdfPresente` no es `firmaPdfValida` (este bloque no valida firmas, siempre `null`), y `verificada` exige una `fuente` (también en la base). Para el RUT se registran `qrPresente`, `qrDecodificado` y `qrDestinoOficial` (dominio `dian.gov.co` o subdominio, nunca «contiene»): el QR se clasifica, **no se abre**; en este bloque no hay peticiones de red.
- **Minimización** (`minimizacion-documento-empresarial.domain-service.ts`). RUT: `tipoPersona`, `nit`, `dv`, `fechaGeneracion`; persona natural `tipoDocumento`, `numeroDocumento`, `nombres`, `apellidos`; persona jurídica `razonSocial`; opcionales `ciiuPrincipal` y `divipolaMunicipio` (solo informativos). Cámara: tipo, persona, nombre o razón social, NIT/DV, matrícula, cámara, fechas, renovación, estado registral, municipio, CIIU, representante legal **solo si es persona jurídica**, expedición, código y URL de verificación **saneada** (sin credenciales, parámetros ni fragmento) y `firmaPdfPresente`. **No se persisten** dirección, correo, teléfono, responsabilidades, texto OCR ni imágenes: la entidad, las evidencias y los `CHECK` de la base los rechazan.
- **Comparación con SIPRA** (estructura y reglas básicas, `comparacion-documento-empresarial.domain-service.ts`): RUT PN: `usuarios.documento` y nombre; RUT PJ y Cámara: `empresas.nit_numero`, `nit_dv`, `razon_social` y, solo en existencia y representación, `representante_legal`. Los nombres se comparan por **conjunto de palabras** (RUT separa apellidos y nombres), la forma jurídica no distingue, y la matrícula de persona natural **no exige representante**. CIIU, DIVIPOLA y dirección **no deciden** (catálogos incompletos): salen como `informativo`. La comparación guarda solo campo y resultado, no valores. `empresas.estado` (habilitación interna) y `estadoRegistral` (registro mercantil) son conceptos distintos y no se mezclan.
- **DV como control** (`control-nit.domain-service.ts`): si el DV leído no es el que corresponde al NIT, la lectura **no es confiable** y no decide (ni coincide ni difiere); **jamás se corrige el NIT** para que cuadre. En las muestras el DV validó en los 14 RUT y en las 13 Cámaras con NIT.
- **Hash y duplicados:** SHA-256 del documento; el mismo archivo en la misma práctica con el mismo tipo se **detecta y se reporta** (`duplicado_de_documento_id`), nunca se borra. Índice `ix_documentos_practica_tipo_hash`.
- **Persistencia** (migración `1756000019000`, aditiva y reversible mientras no haya evidencias): `validaciones_documento_empresarial` (una por documento/versión; `familia_documento`, `tipo_detectado`, `tipo_persona`, `estado` ∈ pendiente/procesando/revision/error, `metodo_lectura`, `confianza`, `lectura_dudosa`, `hash_documento`, `datos_extraidos`, `comparacion`, `autenticidad`) y `evidencias_validacion_doc_empresarial` (solo inserción: disparador + permisos; idempotente por validación, intento y tipo; tipos `lectura_documento`, `clasificacion`, `comparacion`, `verificacion`, `decision_humana`; en este bloque solo se construyen las dos primeras). Lo que la base impone: familia y persona derivan de la clasificación; incorrecto/no determinable sin datos ni comparación; matrícula PN sin representante; sin claves de datos personales ni banderas de vigencia; `verificada` con fuente; hash SHA-256. **Sin backfill**: los documentos históricos no tienen fila (clasificación nula) hasta ser procesados. La aplicación no borra nada y la retención no está definida (no hay purga). El estado de decisión humana todavía no existe.
- **RUES simulado solo en desarrollo y pruebas.** `RuesSimuladoAdapter` (NIT inventados) estaba registrado en todos los ambientes. Ahora el proveedor se elige por ambiente (`politica-rues.ts`): `dev` (o `NODE_ENV=test` sin ambiente declarado) usa el simulado; **`qa`, `pre` y `prod`** usan `RuesNoDisponibleAdapter`, que no devuelve ningún dato (`fuente = 'no_disponible'`), y la pre-verificación de empresas lo registra como advertencia «RUES no disponible en este ambiente: no verificable» (no como «el NIT no aparece»). `qa` queda fuera a propósito: si CUN decide lo contrario, se cambia en `politica-rues.ts` y su prueba.
- **Verificación.** Pruebas de dominio con fixtures **sintéticos** (nunca fragmentos de documentos reales), de la migración (SQL capturado) y de la política de RUES; `npm run test:pg:empresarial` contra un PostgreSQL desechable (cada `CHECK`, evidencias de solo inserción, mínimo privilegio, creación concurrente, compare-and-set y duplicados); `verificar:migraciones` incluye la 19 (desde cero, reversión, rechazo del `down` con evidencias y upgrade con datos existentes intactos).
- **Pendiente.** Lector real del RUT (geometría; el texto nativo del RUT viene desordenado), de la Cámara y OCR; comparación completa y evidencia de comparación; verificación asistida (RUES, QR de la DIAN, código de la Cámara) sin automatizar portales; la política `camaraMaxDiasExpedicion`; el retiro controlado del legado «año en curso»; Mesa, decisión humana y pantallas; la retención de datos personales.


### 7.24 Lector local del RUT (Bloque 2)

Procesamiento 100 % LOCAL de `RUT_PERSONA_NATURAL` y `RUT_PERSONA_JURIDICA` (pdf.js con posiciones, Tesseract, ZXing, SHA-256): ningún RUT sale a un servicio externo, ni OpenAI ni Anthropic, y no hay peticiones de red. No incluye Cámara, Mesa, pantallas, RUES ni la comparación con SIPRA (Bloque 3).

- **Arquitectura.** `lectura-local-rut.domain-service.ts` (orquesta los puertos de lectura y geometría) → `interpretacion-rut.domain-service.ts` (función pura: clasifica, valida y decide qué se conserva) → `geometria-rut.domain-service.ts` (regiones del formulario). Puerto `LECTURA_RUT`, adaptador `LecturaRutLocalAdapter` y caso de uso `ValidacionRutUseCase` (`procesar(documentoId)`): lee el archivo del almacén, evalúa la expectativa del tipo elegido, detecta duplicados, guarda la validación (en `revision`) y escribe las evidencias `lectura_documento` y `clasificacion`. **Aún no lo dispara ningún endpoint ni la cola**: la conexión al flujo de carga queda para un bloque posterior.
- **Geometría, no texto lineal.** El texto nativo del RUT viene desordenado (las etiquetas primero, los valores después, cada dígito suelto). Cada campo se busca en su región: debajo de su etiqueta numerada, dentro de su columna (hasta la etiqueta siguiente de la fila) y por encima de la fila siguiente. Las etiquetas se localizan por número y primera palabra esperada; también se anclan las de dirección, correo y teléfono, **solo para delimitar filas**: su valor no se arma ni se conserva. Sirve igual para cajas de texto nativo y de OCR (umbrales más estrictos para OCR).
- **Persona natural o jurídica, por contenido.** El texto clasifica (campo 24 y señales del formulario) y la geometría corrobora: la natural con nombres/apellidos o tipo de documento escrito; la jurídica con razón social. Señales contradictorias (natural con razón social, jurídica con nombres, campo 24 en contra) ⇒ `NO_DETERMINABLE`. Un RUT escaneado cuya frase del campo 24 se perdió solo se acepta si el contenido lo respalda. Un documento que no es RUT (factura, certificado de cámara, otro) conserva su clasificación y no se extrae nada; **una palabra suelta como «DIAN» o «NIT» no hace un RUT** (se exigen al menos tres señales propias del formulario). Si el estudiante esperaba natural y el PDF es jurídico: `tipo_detectado = rut_persona_juridica` y `expectativa = persona_distinta`.
- **NIT y DV.** El DV valida el NIT leído; si no cuadra, la lectura no es confiable y **el NIT nunca se corrige**. En un RUT digital se conserva lo leído con `controlNit = dv_no_coincide` y la lectura queda dudosa; **en OCR un NIT sin DV que cuadre se descarta** (`descartado_ocr`). En persona natural la cédula se imprime dos veces (campos 5 y 26): si el campo 5 no valida, el 26 puede rescatarlo con el mismo DV, sin alterar ninguna cifra. En OCR el número de documento solo se conserva si respalda un NIT ya validado.
- **DIVIPOLA** = departamento (2 dígitos) + municipio (3), de la sección UBICACIÓN (no del lugar de expedición): `11` + `001` = `11001`. Solo se valida la estructura; no se consulta el catálogo parcial.
- **Fecha de generación** («Fecha generación documento PDF»): dato informativo, con la confianza de sus propios dígitos. Sin vigencia, «año en curso» ni 30/60/90 días. La fecha impresa en el campo 61 es otra (última actualización) y no se usa.
- **QR.** Se registran `qrPresente`, `qrDecodificado` y `qrDestinoOficial` (dominio `dian.gov.co` o subdominio, nunca «contiene»). El contenido del QR no se conserva, no se abre la URL y no hay verificación de autenticidad: `no_verificable` por defecto. En un escaneado, no decodificar el QR no prueba que no exista: `qrPresente` queda sin determinar.
- **OCR conservador.** Las páginas sin texto se rasterizan a 3× (a 2× el OCR perdía etiquetas y dígitos). Nombres y razón social solo si TODAS sus palabras superan 0,85 de confianza (media 0,90), sin ruido evidente, y con las cuatro etiquetas de nombre localizadas (sin ellas no se sabe si una parte vacía lo está de verdad); CIIU, DIVIPOLA y fecha con dígitos ≥ 0,75. Si no alcanza, el campo queda nulo: es mejor «no determinable» que un valor falso. `lecturaDudosa` se marca con confianza media < 0,88, campos críticos perdidos, persona sin corroborar o formulario no localizado.
- **Confianza.** `confianza` (documento) no certifica ningún campo: la del documento es 1 para texto digital validado (0,8 si el NIT no valida) y la media de las palabras para OCR. Cada campo lleva la suya en `datos_extraidos.confianzaCampos` (tipo de persona, NIT, DV, nombre o razón social, fecha, DIVIPOLA: la mínima de las cajas que lo componen) y `controlNit` dice el resultado del DV.
- **Qué se persiste** (`validaciones_documento_empresarial`): familia `rut`, tipo detectado y persona, método, confianza, lectura dudosa, hash SHA-256, duplicado (`duplicado_de_documento_id`, sin borrar ni impedir la lectura), datos minimizados, autenticidad y `procesada_en`. **No** se persisten dirección, correo, teléfono, responsabilidades, texto ni imágenes. Actividades secundarias no se extraen (sin contraparte en SIPRA). Sin migración nueva.
- **Muestras reales** (16 RUT, fuera del repositorio; `npm run regresion:rut` con `RUT_MUESTRAS` y un JSON local de verdad en `RUT_VERDAD`, que enmascara lo que imprime): RUT digital PN (9) y PJ (5) con 100 % de acierto en tipo de persona, NIT, DV, nombres, razón social, CIIU, DIVIPOLA, fecha y QR, sin falsos valores; RUT escaneado (2, OCR 77–81 %): tipo de persona y tipo de documento correctos, ningún NIT presentado (el DV no se pudo leer o validar), sin nombres por baja confianza, DIVIPOLA y fecha en uno de dos. La verdad de referencia de los digitales se contrastó visualmente en dos documentos; la de los dos escaneados es visual.
- **Pruebas.** Cajas sintéticas (`rut-interpretacion`), servicio, QR y caso de uso con repositorios en memoria (`rut-lectura-servicio`), PDF sintéticos con el lector REAL, incluido OCR sobre un escaneado sintético (`rut-pdf-sintetico`), y `npm run test:pg:rut` contra un PostgreSQL desechable (persistencia, evidencias, idempotencia concurrente, persona distinta, duplicado y error).
- **Pendiente.** Comparación RUT ↔ SIPRA (Bloque 3); conectar el procesamiento al flujo de carga y a la cola; calidad del OCR en fotos reales de baja resolución (el DV de un RUT fotografiado casi nunca se lee: pasar por revisión humana o pedir el PDF original); verificación asistida del QR de la DIAN; retención de datos personales.


### 7.25 Comparación RUT ↔ SIPRA y flujo de carga del RUT (Bloque 3)

La lectura del RUT (§7.24) se conecta con los datos canónicos de SIPRA y con el flujo real de carga. **La comparación NO decide aprobación**: informa, por campo, si el RUT coincide con SIPRA; la decisión humana viene después. Un RUT consistente **no** está aprobado.

- **Reglas** (`comparacion-rut.domain-service.ts`). Resultados por campo: `coincide`, `diferente`, `informacion_insuficiente`, `no_aplica`; cada campo lleva su `criticidad` (`critico` o `informativo`) y, si hace falta, un código de causa. **Persona natural** (críticos): documento (el número de documento del RUT o, sin él, el NIT si su DV valida: es la cédula) e identidad (nombre). **Persona jurídica** (críticos): NIT, DV y razón social. **Informativos**: CIIU, DIVIPOLA y fecha de generación (`no_aplica`, nunca causa de discrepancia: catálogos incompletos, datos no canónicos y la fecha del RUT no es vigencia).
- **Solo con lectura confiable.** Con `lecturaDudosa`, o sin datos leídos, los críticos quedan `informacion_insuficiente`: nunca «coincide» ni «diferente» a partir de un OCR dudoso. Un NIT cuyo DV no valida **jamás** es «NIT diferente»: NIT y DV quedan `informacion_insuficiente` (la razón social sí se compara).
- **Nombres** (persona natural): por tokens normalizados (mayúsculas, tildes, signos, partículas; el orden no importa; «PÉREZ GÓMEZ MARÍA CAMILA» = «MARÍA CAMILA PÉREZ GÓMEZ»). Sin difuso: un nombre con una parte menos (al menos dos palabras en común) coincide con la nota `nombre_parcial`; un solo apellido en común no basta. **Razón social** (jurídica), más conservadora: se ignoran mayúsculas, puntuación, tildes, espacios y la forma jurídica (S.A.S. = SAS); solo la identidad de palabras coincide, así que «ANDINA LOGISTICA SAS» ≠ «ANDINA LOGISTICA DEL NORTE SAS».
- **Persona distinta** (se esperaba natural y el documento es jurídico, o al revés): no se compara «como si fuera» la otra; los críticos quedan `no_aplica` (causa `persona_distinta`) y la expectativa lo informa. **Documento incorrecto, certificado de cámara o no determinable: no hay comparación** (`comparacion = null`; la base lo exige) y una persona lo revisa.
- **SIPRA** (`datosSipraParaRut`): el estudiante (`usuarios.documento`, `usuarios.nombre`) y la empresa de la práctica (`empresas.nit_numero`, `nit_dv`, `razon_social`); sin empresa registrada, lo que dice el FUR de la práctica (el DV solo si viene con guion; nunca se inventa). Sin ningún dato: `informacion_insuficiente`.
- **Veredicto** (no es una decisión): `consistente`, `discrepancia` (algún crítico `diferente`), `revision_necesaria` (algún crítico insuficiente) o `no_aplica`.
- **Persistencia.** `validaciones_documento_empresarial.comparacion` guarda campo + resultado + criticidad (+ causa), el veredicto, la fecha y una **huella SHA-256 de lo que SIPRA decía** (no los valores). Evidencia `comparacion` (misma ronda que la lectura y la clasificación; idempotente por validación, ronda y tipo). Nada de valores personales, direcciones, correos, teléfonos, texto ni imágenes.
- **Recálculo y «datos cambiados después».** La lectura (datos minimizados en la validación) y la comparación están separadas. `recalcularComparacion(documentoId)` recalcula con la lectura ya guardada **sin releer el PDF**; si la huella de SIPRA no cambió no hace nada; si cambió, abre una ronda nueva (`intentos + 1`) y agrega su evidencia, sin tocar las anteriores. `datosSipraCambiaron(documentoId)` compara la huella guardada con la de SIPRA hoy: es lo que una futura Mesa usará para avisar «los datos de SIPRA cambiaron después de la lectura». No hay todavía flujo de decisión histórica.
- **Integración con la carga.** El worker (`ProcesarTrabajoUseCase`) trata el RUT como EPS y Acta: marca «procesando», corre el pipeline y registra la validación (`ValidacionRutUseCase.registrarProcesamiento`); un error del pipeline deja la validación en `error` con el código `PROCESAMIENTO_FALLIDO` y el reintento la reanuda; un documento que ya volvió al estudiante (ilegible, devuelto, rechazado) no se registra. El pipeline lee el RUT con el extractor **local** (`ExtraccionLocalAdapter`): deja la lectura minimizada en `documentos.extraccion.lecturaRut` y la validación la usa sin releer el archivo; sin ella (pipeline anterior) la lee en local. Estado final: `revision` (o `error`); el estado del documento queda `en_revision`.
- **Autoaprobación legado.** Antes el RUT iba por el extractor configurado (`IA_DRIVER`, posible proveedor externo) y, con puntaje verde, podía quedar `auto_aprobado`. Ahora `politica-procesamiento.ts` lo declara **solo local** y **sin autoaprobación** (bandera `C3_AUTOAPROBACION_NO_HABILITADA`), igual que EPS y Acta. Los demás tipos no cambian (una prueba lo fija). Un documento que no es RUT recibe `C2_TIPO_INCORRECTO`; uno de otra persona, el aviso de tipo distinto; ambos en revisión.
- **Legado «año en curso»: dónde puede seguir apareciendo** (el flujo nuevo del RUT **no** lo produce; no se retiró nada). (1) `validacion-arl.domain-service.ts` → `RUT_NO_VIGENTE` / `CAMARA_NO_VIGENTE` al evaluar una solicitud de ARL, a partir de `solicitudes_arl.fecha_expedicion_rut` y `fecha_expedicion_camara` que declara el estudiante (no del PDF), más su texto en `solicitud-arl.entity.ts` y el formulario de ARL del frontend. (2) `criterios-documentales.ts` (`delAnoEnCurso`, «RUT de un año distinto al actual» en `noSeAcepta`), que alimenta el catálogo público `GET /catalogo/documentos`, los textos de `registrar-practica.use-case.ts` y, solo con extractores externos, `conocimiento-documental.domain-service.ts` (criterio `ANO_EN_CURSO` y las instrucciones al modelo): el extractor local no emite criterios. (3) El texto de las modalidades CUNbre en `modalidad.entity.ts`. (4) Pruebas que lo fijan (`proceso-sgp-catalogo`, `conocimiento-documental`, `solicitud-arl`). **Pendiente para el retiro completo:** decidir la política institucional, retirar (1) y (2) con sus pruebas y textos, y revisar la Cámara por separado.
- **Muestras reales** (16 RUT, fuera del repositorio; `npm run regresion:rut`): con un SIPRA sintético en memoria igual a lo leído, los 14 RUT digitales dan `consistente` y los 2 escaneados `revision_necesaria` (información insuficiente); falsos «diferente»: 0. Cinco mutaciones por vez (documento, nombre, NIT, DV, razón social): en los digitales cada una difiere **solo en su campo**, sin falsos positivos; en los escaneados no tienen efecto (la lectura no es confiable), que es lo correcto.
- **Pruebas.** `rut-comparacion`, `rut-flujo-carga` (caso de uso, recálculo, worker, pipeline, política y extractor local), `rut-lectura-servicio`, `rut-interpretacion`, `rut-pdf-sintetico`, y `npm run test:pg:rut` contra PostgreSQL desechable (comparación con usuario y empresa reales de la base, recálculo, evidencias intactas, idempotencia concurrente, persona distinta, duplicado y error).
- **Pendiente.** Mesa y decisión humana (con su aviso de datos cambiados); disparar `recalcularComparacion` cuando cambie el documento, el nombre o la empresa del estudiante; qué hacer con un RUT natural que no es del estudiante (hoy se compara contra él); el retiro del legado «año en curso»; Cámara.


### 7.26 Decisión humana del RUT y revisión operativa (Bloque 4)

Una persona revisa un RUT ya procesado y decide **aprobar, devolver o rechazar**. **No existe decisión automática**: el sistema compara y recomienda; decide siempre una persona, con el caso reservado por ella. Solo `rut_natural` y `rut_juridico`: la Cámara, EPS y Actas no se tocan.

- **Estados de la validación** (`validaciones_documento_empresarial.estado`): `pendiente`, `procesando`, `revision`, `aprobado_manual`, `devuelto`, `rechazado`, `error`. La base exige que un estado terminal traiga `decidido_por` y `decidido_en` (y que solo un terminal los tenga), que conserve su lectura (tipo, hash, fecha de procesamiento), que `devuelto` traiga motivo del catálogo (y que solo `devuelto` lo tenga), y que la reserva sea coherente y exista **solo en `revision`** (decidir la libera). Migración aditiva `1756000020000`; su `down()` se NIEGA si hay decisiones o constancias (evidencias de solo inserción).
- **Decisión atómica.** `DecisionRutPgAdapter` ejecuta UNA transacción: bloquea la validación y luego el documento (siempre en ese orden), comprueba con el núcleo puro `planificarDecisionRut` (ya decidida, inconsistente, no revisable, versión vieja, reserva ajena o vencida) y escribe **documento + validación + evidencia + dos auditorías** o nada. Avisos al estudiante y bitácora de la devolución ocurren **después del commit**. Con decisiones simultáneas gana una; las demás reciben 409 (`ya_decidida`). Un documento ya decidido con la validación aún en revisión se reporta como inconsistencia operativa y nunca se corrige solo.
- **Justificación** (`mesa-rut.domain-service.ts`, la misma política de las demás Mesas: 10 mínima, 40 reforzada). Aprobar un RUT que el sistema ve **consistente**: sin justificación larga. Aprobar con discrepancia crítica, persona distinta, lectura dudosa, información insuficiente, documento incorrecto o no determinable: **≥ 40**. Rechazar exige justificación; rechazar un RUT consistente exige **≥ 40**. Devolver exige un motivo del catálogo (con «otro», un texto de ≥ 10). **La recomendación nunca bloquea una decisión humana válida**: solo sube el listón de la justificación.
- **Catálogo de motivos de devolución** (en el dominio; el frontend no mantiene copia; `GET /mesa-rut/motivos-devolucion`): `documento_incorrecto`, `persona_no_coincide`, `documento_no_coincide`, `nombre_no_coincide`, `nit_no_coincide`, `dv_no_coincide`, `razon_social_no_coincide`, `documento_ilegible`, `informacion_incompleta`, `rut_no_corresponde`, `otro`. Cada uno: código, título, mensaje al estudiante (qué pasó / qué hacer) y si exige detalle. Aplican por tipo: documento y nombre a persona natural; NIT, DV y razón social a jurídica; el resto a ambas (un motivo que no aplica se rechaza con 400).
- **Reserva.** `asignado_a`, `reservado_en`, `reserva_hasta` (15 minutos): tomar, tomar siguiente (por prioridad explicable, probando el siguiente si otra persona se adelanta), liberar (el titular, un supervisor, o cualquiera si venció). La exclusión mutua es una sentencia `UPDATE … WHERE estado = 'revision' AND (libre OR vencida OR mía)` en PostgreSQL: 25 conexiones simultáneas → un ganador. Solo se lista la **última versión** de cada (práctica, tipo de RUT).
- **Quién opera — auditoría de permisos.** Se reproduce exactamente a quien **ya decidía** el RUT (`puedeDecidirDocumento`): **docente (tutor), coordinación y administración**. Supervisan (supervisión y liberar la reserva ajena): coordinación y administración. **El auxiliar NO decide el RUT hoy** (solo EPS y Acta; ve el RUT como soporte de la ARL) y no se amplió «por conveniencia»; empresa y extensión no. El estudiante solo ve el estado de **su** práctica (la ajena «no existe», 404) y carga/reemplaza. El docente solo ve las escuelas que alcanza (sin escuelas, ningún caso). Una prueba fija la igualdad con `puedeDecidirDocumento` para todos los roles.
- **Camino general cerrado.** `PATCH /documentos/:id/decision` ya **no decide un RUT** (403 «se decide en la Mesa de RUT»): una sola vía con reserva, versión vigente, justificación y atomicidad.
- **Lo que ve el estudiante** (`GET /mesa-rut/practica/:id/estado`): solo cinco campos (estado, etiqueta, qué pasó, qué hacer, si puede reenviar) y seis estados humanos: Pendiente, En procesamiento, En revisión, Necesita corrección, Aprobado, Rechazado. Nunca códigos internos, confianza, hashes, causas C0–C3 ni detalle del OCR; un error técnico se le cuenta como «En revisión». Devuelto: el «¿Qué pasó? / ¿Qué debo hacer?» sale del catálogo.
- **Detalle del operador.** Tipo esperado y detectado, PN/PJ, método (texto/OCR), lectura dudosa, y la tabla **SIPRA | RUT | RESULTADO** (PN: documento y nombre; PJ: NIT, DV y razón social; informativos: CIIU, DIVIPOLA, fecha de generación). El documento de identidad y el NIT salen **enmascarados** salvo para quien tiene el caso tomado, supervisión o quien lo decidió; el archivo (visor autenticado, sin URL permanente) solo se sirve a esas personas y su apertura se audita.
- **OCR y QR.** Con lectura dudosa se muestra «Leído por OCR · revisar contra el documento»; los críticos siguen en «No se pudo comparar» (**nunca «Diferente»**) y no se muestra una cifra de confianza como certeza. El QR solo se informa como «detectado / no determinado» y «destino oficial DIAN»; **jamás «RUT auténtico»**: la autenticidad sigue `no_verificable`.
- **Reenvío y versiones.** Un RUT nuevo tras la devolución es otra versión documental con su propia validación (lo hace el flujo de carga); la anterior queda histórica y no se reabre. La Mesa lista solo la vigente; tomar o decidir una versión vieja da 409.
- **Recálculo y datos de SIPRA cambiados.** Al abrir un caso abierto, y otra vez antes de decidirlo, se recalcula la comparación con la lectura ya guardada (sin releer el PDF; audita `rut_recalculado` si cambió); la decisión usa lo recalculado. Si SIPRA cambia **después de una decisión**, la decisión no se altera: se deja constancia **una sola vez** (columna `datos_sipra_cambiaron_en`, evidencia `cambio_datos_sipra` y auditoría `rut_datos_cambiaron_tras_decision`) y el detalle muestra «Los datos de SIPRA cambiaron después de esta validación.»; los cambios posteriores solo se muestran en vivo.
- **Evidencia y auditoría.** Evidencia `decision_humana` (de solo inserción): actor, acción, fecha, motivo y justificación, sin datos del documento. Auditoría: `rut_asignado`, `rut_liberado`, `decision_documento` + `decision_rut` (en la misma transacción), `rut_recalculado`, `rut_datos_cambiaron_tras_decision`, `documento_visualizado`.
- **API** (`/api/v1/mesa-rut`, convención propia): `GET /` bandeja con KPIs y filtros; `GET /supervision`; `POST /tomar-siguiente`; `GET /motivos-devolucion`; `GET /practica/:practicaId/estado` (estudiante); `GET /:id` detalle; `GET /:id/archivo`; `POST /:id/tomar`; `POST /:id/liberar`; `POST /:id/decision`.
- **Pruebas.** `mesa-rut-dominio` (reglas, catálogo, permisos, planificador, entidad), `mesa-rut` (caso de uso real con repositorios en memoria: decisiones, reserva, concurrencia, rollback por punto, versiones, recálculo, datos cambiados, permisos, privacidad del estudiante), `migracion-decision-rut`, y `npm run test:pg:decision-rut` contra PostgreSQL desechable (25 reservas simultáneas → 1; 12 decisiones simultáneas → 1; rollback completo en cada punto; restricciones; evidencia y auditoría inmutables). `verificar:migraciones` cubre la 20 (desde cero, reversión, upgrade).
- **Pendiente / decisiones de producto.** (1) **RUT natural de un tercero**: la política vigente es que debe corresponder al estudiante titular (si no, discrepancia en `documento`); no se soporta tercero hasta que producto lo defina. (2) Si el **auxiliar** debe poder decidir el RUT (hoy no, por coherencia con los permisos existentes). (3) Pantalla de la Mesa de RUT (no se construyó frontend). (4) Retención y purga (sin definir). (5) Retiro del legado «año en curso». (6) Cámara.


### 7.27 Frontend de la Mesa de RUT (Bloque 5)

Pantalla propia, independiente de las Mesas de EPS y de Actas (`features/rut`, ruta perezosa `/mesa-rut`, entrada «RUT» del menú solo para docente, coordinación y administración; el auxiliar no la ve ni entra). **El backend sigue siendo la fuente de verdad de la autorización**: la pantalla no la reemplaza.

- **Estructura.** Lista de casos a la izquierda, documento y revisión a la derecha (el documento queda fijo mientras se revisa), barra de decisión fija abajo. En pantallas angostas se ve una sola cosa a la vez (lista → caso). Patrón y estado (`RutMesaEstado`, signals, `OnPush`) derivados de la Mesa de Actas, sin copiar su CSS.
- **Cola.** Estudiante, empresa, tipo esperado/detectado, problema principal en una línea, antigüedad y reserva; KPI: pendientes, míos, discrepancias, leídos por OCR, persona distinta y documento incorrecto (supervisión suma «por vencer»). «Tomar siguiente» usa la reserva atómica del servidor.
- **Visor.** PDF autenticado como blob local (cabecera Authorization, sin URL permanente ni credenciales en la URL; se libera al cambiar de caso) con página, zoom, ajustar ancho y pantalla ampliada.
- **Revisión.** Resumen humano (Consistente, Revisión necesaria, Documento no corresponde, Persona distinta, Información insuficiente, Leído por OCR), método de lectura discreto («Texto digital» o «Leído por OCR · revisar contra el documento»; una lectura digital dudosa NO se dice leída por OCR), tabla **Campo | SIPRA | RUT | Resultado** con críticos (PN: documento y nombre; PJ: NIT, DV y razón social) y, aparte, informativos (CIIU, DIVIPOLA, fecha). «No coincide · CRÍTICO» con icono y texto; lo que no se pudo comparar nunca se muestra como «No coincide». Persona distinta: «El documento es un RUT válido, pero corresponde a un tipo de persona diferente al esperado.» Documento incorrecto: «El archivo no corresponde al tipo de documento esperado.» (se puede revisar el archivo; nada se rechaza solo). QR solo «detectado / no determinado» y «Destino DIAN detectado»; **autenticidad: no verificada**, nunca «RUT auténtico».
- **Decisión.** Aprobar (consistente: sin justificación larga; con discrepancia, persona distinta, lectura dudosa, información insuficiente o documento incorrecto: advertencia y 40 caracteres con contador «0 / 40»), Devolver (motivos y mensajes del catálogo de la API, filtrados por tipo de RUT; «otro» exige detalle; vista previa «¿Qué pasó? / ¿Qué debo hacer?»), Rechazar («Esta versión quedará cerrada», justificación y confirmación explícita; 40 si el sistema lo ve consistente). Sin reserva válida no se decide ni se llama a la API; el servidor revalida todo.
- **Versiones, evidencia e historial.** Pestañas con la versión vigente y las anteriores (estado, fecha, decisión y motivo); la revisión opera siempre sobre la vigente. La evidencia no muestra texto OCR ni hashes.
- **Recálculo y datos de SIPRA.** Abrir un caso abierto recalcula la comparación (botón «Recalcular comparación»); con la decisión ya tomada, «Los datos de SIPRA cambiaron después de esta validación.» y la decisión no se altera.
- **Supervisión** (coordinación y administración): libres, tomados, por vencer, vencidos, discrepancias, OCR, persona distinta, documento incorrecto, carga por funcionario y por estado; la reserva de otra persona se libera con confirmación y queda auditada.
- **Estudiante** (`sipra-rut-estudiante` en el expediente de las modalidades que exigen RUT: CUNbre): Pendiente, En procesamiento, En revisión, Necesita corrección, Aprobado, Rechazado, con «¿Qué pasó? / ¿Qué debo hacer?» y «Subir nueva versión»; sin códigos, confianza, hashes ni detalle técnico.
- **Cambios aditivos de API** (solo lectura): ítems con `tipoEsperado`, `tipoDetectado` y `personaDistinta`; KPI `lecturaDudosa` y `personaDistinta`; filtro `personaDistinta`; supervisión con `lecturaDudosa` y `personaDistinta`; versiones con `motivo`; aviso de lectura dudosa que dice «OCR» solo si el método fue OCR. Sin migraciones ni cambios de permisos.
- **Pruebas.** Frontend: `rut-util` y `rut-mesa-estado` (147 pruebas del frontend en total). API: `mesa-rut` (103). E2E en Chrome real (`pruebas/e2e/mesa-rut.e2e.mjs`, 54 pasos, PDF sintéticos generados por `herramientas/preparar-e2e-rut.ts`): estudiante → docente (toma, revisa, devuelve) → estudiante (ve el mensaje y reenvía) → docente (aprueba la versión 2), más rechazo, discrepancia crítica con 40 caracteres, lectura por OCR, persona distinta, documento incorrecto, reserva concurrente y liberar, supervisión, datos de SIPRA cambiados, permisos y responsive 1920/1440/1366/1024/768/390.
- **Limitaciones.** (1) La lectura por OCR real de un RUT escaneado sintético no es estable (se clasifica como otro documento): en el E2E el método «OCR» se marca por SQL sobre una lectura digital dudosa; el aviso sale de la misma regla. (2) El visor usa el visor PDF del navegador (en Chrome sin pantalla no renderiza el contenido; los controles actúan sobre su URL). (3) Sigue pendiente la decisión de producto sobre el RUT natural de un tercero y sobre si el auxiliar decide el RUT.


### 7.28 Decisión arquitectónica: Mesa de Validación Documental (futura)

**Estado: decisión tomada, SIN implementar.** Este apartado solo la registra para que Cámara de Comercio y los bloques siguientes la respeten. No hay ruta, frontend, agregador, API de expediente ni cambios de navegación; EPS, Actas y RUT no se tocan.

- **Problema operativo.** Hoy la revisión se reparte por documento (Mesa EPS, Mesa de Actas, Mesa de RUT y, después, Cámara). Un estudiante carga un **paquete** de documentos y el funcionario necesita revisar su **expediente**: con las Mesas actuales tiene que buscar al mismo estudiante en cuatro lugares distintos (cambio de contexto).
- **Decisión.** La experiencia operativa final será una **Mesa de Validación Documental centrada en estudiante + práctica**. Los motores especializados **no desaparecen**: cada uno conserva su dominio, lectura, comparación, decisiones, evidencia y reservas (EPS: ADRES y verificación; Actas: clasificación y firmas; RUT: PN/PJ y QR; Cámara: su propio dominio). La Mesa unificada es una **capa de orquestación**; **no** se crea un megadominio documental, **no** se duplican reglas y **no** se copian decisiones al frontend. Al elegir un documento, la Mesa usa la API y los servicios del motor correspondiente.
- **Cola futura.** Una fila por **práctica + estudiante**: estudiante, modalidad, escuela, cantidad de documentos aplicables, aprobados, pendientes, en revisión, devueltos, críticos, OCR/no determinables y antigüedad; con una vista por documento (p. ej. EPS en revisión, RUT revisión necesaria, Cámara pendiente, ARL pendiente, Acta no aplica), progreso («1 / 4 aprobados») y alertas («2 documentos requieren revisión»).
- **Detalle del expediente.** Navegación por documento (EPS, RUT, Cámara, ARL, Acta y los demás que correspondan a la modalidad) con un estado común: pendiente, procesando, revisión, necesita corrección, aprobado, rechazado, no aplica. Flujo buscado: abrir estudiante → revisar un documento → siguiente documento → … sin volver a buscar al estudiante.
- **Reservas (a analizar después; el modelo actual NO cambia).** Opción A, por documento; opción B, por expediente/práctica. **Preferencia inicial: por documento**, para que distintos especialistas trabajen documentos distintos del mismo expediente sin bloquearlo entero. La Mesa unificada solo mostraría quién tiene reservado cada documento. Hoy cada motor ya reserva por documento (una reserva por validación), así que esta opción no exige cambiar ninguno.
- **Contrato que debe cumplir cada motor** (Cámara incluida) para que la Mesa unificada lo consuma igual que EPS, RUT y Actas:
  1. validación propia, por documento y versión, con estados propios (y un estado humano derivable: pendiente, procesando, revisión, necesita corrección, aprobado, rechazado);
  2. listado/bandeja con la última versión vigente, filtros y prioridad, y alcance por escuela;
  3. detalle consultable (comparación contra SIPRA, método de lectura, avisos de datos de SIPRA cambiados, versiones, evidencia, historial);
  4. archivo por la sesión autenticada, sin URL permanente, con apertura auditada;
  5. decisión humana atómica (documento + validación + evidencia + auditoría en una transacción) con catálogo canónico de motivos de devolución en el dominio;
  6. reservas con exclusión mutua en SQL (tomar, tomar siguiente, liberar, supervisión);
  7. evidencia de solo inserción y auditoría;
  8. estado humano para el estudiante, sin códigos internos;
  9. API consistente con las existentes (mismos nombres de operaciones y formas de respuesta) y autorización declarada en cada ruta; el backend es la fuente de verdad de los permisos.
- **Siguiente paso.** Construir Cámara de Comercio de punta a punta respetando ese contrato. Solo cuando esté completa, abrir un bloque separado, **Mesa Documental Unificada**, que agregue EPS, RUT, Cámara, Actas, ARL y los demás documentos aplicables.


### 7.29 Cámara de Comercio · Bloque 1 (dominio, sin lector)

**Alcance:** dominio, políticas, comparación preparada y pruebas. No hay lector real, OCR, frontend, Mesa de Cámara, RUES real ni Mesa unificada. **Persistencia: se reutiliza** `validaciones_documento_empresarial` y sus evidencias; no hay migración nueva (ver auditoría abajo).

- **Tres variantes, por contenido.** `camara_matricula_persona_natural`, `camara_matricula_sociedad` y `camara_existencia_representacion`, más `documento_incorrecto` y `no_determinable`. Lo que el estudiante eligió (`camara_comercio`) es solo una expectativa. Una factura emitida por una Cámara es `documento_incorrecto` (motivo `emitido_por_camara_no_es_certificado`): ni «Cámara de Comercio», ni un NIT, ni una ciudad, ni «RUES» clasifican por sí solos. Una factura que además cobra un «certificado de matrícula» como concepto, o dos títulos incompatibles, quedan `no_determinable` (no se elige a la fuerza).
- **Persona natural.** Nombre del comerciante, identificación/NIT + DV, matrícula, Cámara, fecha de matrícula, último año renovado, fecha de renovación, domicilio, CIIU, expedición, código y URL de verificación, firma PDF presente. **Nunca** tiene representante legal: lo impiden la entidad (rechaza el resultado), la minimización (lo descarta) y la base (`ck_vdemp_pn_sin_representante`).
- **Sociedad.** Matrícula: representante legal **opcional** (si no figura, `no_aplica`/`opcional_en_matricula`). Existencia y representación: el representante es dato importante, pero su ausencia o ilegibilidad es `informacion_insuficiente` (`representante_no_legible_en_certificado` o `sipra_sin_representante`), nunca discrepancia ni documento inválido.
- **Cinco ejes, sin bandera «vigente».** (A) *estado registral*: `activo | cancelado | otro | no_determinable`; sin etiqueta explícita —lo normal— es `no_determinable` (`estadoRegistralDesdeEtiqueta`), y matrícula, renovación, firma o código **no** lo vuelven activo; (B) *renovación*: `ultimoAnioRenovado` y `fechaRenovacion` independientes (la fecha puede faltar); (C) *antigüedad*: `fechaExpedicion` y `diasDesdeExpedicion` (derivado, no se persiste) con `camaraMaxDiasExpedicion = null` por defecto: sin política institucional no se bloquea, devuelve ni rechaza; (D) *ventana de verificación*: `verificacionDisponibleHasta` (expedición + días que el propio certificado declara, p. ej. 60), distinta de vigencia, renovación y antigüedad; (E) *autenticidad*: `no_verificable` por defecto; `firmaPdfPresente` ≠ `firmaPdfValida`; `verificada` exige fuente.
- **Comparación preparada.** Persona natural (`compararCamaraPersonaNatural`): identificación/NIT + DV y nombre contra el titular esperado; el representante `no_aplica`. Sociedad (`compararCamara`): NIT, DV, razón social (sin mayúsculas, tildes, puntuación ni forma jurídica SAS/S.A.S.; sin coincidencia difusa agresiva) y representante por tokens según el tipo de certificado. El DV valida el NIT leído: si no cuadra, el NIT no es lectura confiable (`informacion_insuficiente`) y nunca se corrige. CIIU, domicilio, dirección y fechas son **informativos** y no producen discrepancia crítica; `cat_ciiu` y `cat_divipola` (incompletos) no deciden. La entidad exige además que el `tipoCertificado` de los datos corresponda a la clasificación.
- **Minimización.** No se persisten dirección, correo, teléfono, texto, OCR, imágenes ni el documento del representante; el representante es solo su nombre y solo en persona jurídica. La URL se sanea (sin credenciales, parámetros ni fragmento).
- **Duplicados.** Se reutiliza el SHA-256: mismo archivo, práctica y tipo → `duplicado_de_documento_id`; no se borra nada.
- **RUES.** Sin cambios: solo el simulado en dev/test; en `pre`/`qa`/`prod`, no disponible / no verificable hasta una integración real.
- **Auditoría de persistencia.** Cubre los datos de las tres variantes (jsonb), la clasificación → familia/persona, representante de persona natural, claves prohibidas y banderas de vigencia (también `vigente` en Cámara), duplicados y evidencias (`lectura_documento`, `clasificacion`, `comparacion`, `verificacion`, `decision_humana`). Gap demostrado: ninguno que exija migración. `test:pg:empresarial` ahora guarda y relee sin pérdida las tres variantes contra PostgreSQL.
- **Contrato de la Mesa documental (§7.28).** Este bloque entrega la validación propia y la comparación; lector, bandeja, detalle, archivo autenticado, decisión humana, motivos de devolución, reservas y estado para el estudiante quedan para los bloques siguientes de Cámara.


### 7.30 Cámara de Comercio · Bloque 2 (lector local, clasificación, extracción y persistencia)

**Alcance:** lector local real + clasificación por contenido + extracción + persistencia + integración con la carga. NO hay comparación con SIPRA, decisión humana, Mesa, frontend, RUES real ni Mesa unificada. Sin migración nueva.

- **Arquitectura.** `interpretarCamara` (dominio puro: texto → datos minimizados) ← `LecturaLocalCamaraService` (pdf.js, Tesseract, firma PDF estructural y SHA-256, sin red) ← `LecturaCamaraLocalAdapter` (puerto `LECTURA_CAMARA`) ← `ExtraccionLocalAdapter` (el pipeline) → `ValidacionCamaraUseCase` (validación + evidencias `lectura_documento` y `clasificacion`, idempotentes) ← `ProcesarTrabajoUseCase`. Nada de OpenAI/Anthropic, no se abre ninguna URL de verificación y no se consulta el RUES.
- **Carga.** `camara_comercio` pasa a **solo local** y **sin autoaprobación** (`politica-procesamiento.ts`): documento → worker → lector → clasificación → persistencia; estado final `revision` (o `error` con un código). Un documento incorrecto o no determinable también queda en `revision` con su clasificación; el pipeline le añade la bandera `C2_TIPO_INCORRECTO` cuando es una factura (o un RUT subido como Cámara).
- **Lectura sin orden lineal.** Cada campo se ancla a SU etiqueta y se corta en la siguiente; primera aparición (los encabezados se repiten por página); la tabla de representantes se lee por su encabezado («CARGO NOMBRE IDENTIFICACIÓN», también «Cargo/Nombre Identificación») tolerando el cargo partido alrededor del nombre. Cubre los formatos Confecámaras, Bogotá (nuevo y antiguo en mayúsculas, con la fecha de expedición sin etiqueta antes de «HORA»), Barranquilla, Chocó (matrícula con guiones: el guion se conserva, los puntos no) y Montería.
- **Documentos largos.** Límites propios (no los del EPS ni los del RUT): texto nativo de hasta 12 páginas (barato), un PDF de más de 30 ni se abre. El OCR es selectivo: solo páginas sin texto, a 3×, en orden, se **detiene en cuanto alcanza** (la existencia y representación sigue buscando al representante) y tiene un tope de 6 páginas (`ocr_paginas_omitidas`). Un híbrido con los datos críticos en el texto digital no paga OCR.
- **OCR sin valores falsos.** Cada palabra del OCR trae su confianza: un campo cuya palabra menos segura baja de 75 se **descarta** (`<campo>_descartado_ocr_baja_confianza`); un NIT cuyo DV no cuadra (o sin DV) se descarta en OCR; un representante ruidoso no se genera; la URL leída por OCR no se conserva (se registra que existe); un texto de OCR sin rasgos de certificado es `no_determinable`, no «documento incorrecto» (salvo señales positivas de factura). Con OCR, `lecturaDudosa` es siempre verdadera si un campo crítico salió de él.
- **NIT + DV.** Se extraen por separado y se controlan con `controlarNitLeido`. En texto digital un DV que no cuadra se conserva tal como se leyó, con motivo `nit_dv_no_coincide` y lectura dudosa (nunca se corrige); la comparación futura ya lo trata como no confiable.
- **Estado registral.** Solo con una etiqueta explícita («Estado de la matrícula: …»); ninguna de las muestras reales la trae, así que siempre `no_determinable`. Renovación: año y fecha independientes; sin fecha, nula. Expedición y `verificacionDisponibleHasta` (expedición + los días que el certificado declara, p. ej. 60; sin declaración, nula); `camaraMaxDiasExpedicion = null` no bloquea nada.
- **Firma PDF.** Presencia estructural (`/ByteRange`): `firmaPdfPresente`; nunca `firmaPdfValida`; la autenticidad sigue `no_verificable`. Código y URL de verificación: se registra su presencia; con OCR, «no se leyó» queda sin determinar (no «no hay»).
- **Minimización.** Se persiste solo la lista blanca (tipo de certificado, persona, nombre o razón social, NIT, DV, matrícula, Cámara, fechas de matrícula/renovación/expedición, último año renovado, municipio de domicilio, CIIU, representante solo en persona jurídica, código, URL saneada, firma presente, estado registral, `verificacionDisponibleHasta`). Nunca dirección, correo, teléfono, texto, OCR, imágenes ni el documento del representante.
- **Clasificación.** Corrección de una regla del Bloque 1 que la línea base destapó: la factura real cobra «CERTIFICADO DE MATRÍCULA MERCANTIL» como concepto, así que el título solo cuenta si hay la estructura de un certificado (fórmula «la Cámara certifica» o código de verificación); factura + estructura de certificado, o un título de persona natural con contenido de sociedad, son `no_determinable`.
- **Regla legada «año en curso» (solo se rastrea; no se retira).** El flujo nuevo no la produce. Consumidores que siguen vivos: (1) `criterios-documentales.ts` (`delAnoEnCurso = true` para RUT y Cámara) → `conocimiento-documental` genera el criterio `ANO_EN_CURSO` solo como instrucción para el lector externo de IA, que la Cámara ya no usa, y el texto «Vigente para el año en curso» de la ficha que ve el estudiante sigue ahí; (2) `validacion-arl.domain-service.ts` → `CAMARA_NO_VIGENTE` / `RUT_NO_VIGENTE` sobre la fecha que la persona escribe en la **solicitud de ARL**, flujo independiente. Retirarlos es una decisión institucional aparte.
- **Verificación.** Regresión contra las muestras reales (`npm run regresion:camara`, fuera del repositorio, enmascarada, duplicados excluidos): clasificación 14/14; en las 13 muestras digitales, todos los campos que aplican, al 100 % y sin falsos valores silenciosos; en los 2 escaneados reales, los campos críticos correctos o nulos (nunca falsos). La referencia de valores sale de un guion de etiquetas independiente y se corrigió donde el análisis manual mostró que la referencia, no el lector, estaba equivocada. PostgreSQL desechable: la validación de Cámara se procesa y persiste de punta a punta, es idempotente y no deja comparación, decisión ni reserva.


### 7.31 Cámara de Comercio · Bloque 3 (comparación Cámara ↔ SIPRA y persistencia de la comparación)

**Alcance:** comparar lo ya leído (Bloque 2) con los datos canónicos de SIPRA y persistir la comparación y su evidencia. NO aprueba, NO rechaza y NO devuelve: produce un veredicto de comparación (`consistente`, `discrepancia`, `revision_necesaria`, `no_aplica`) y discrepancias para una revisión humana futura. No hay Mesa, decisión humana, frontend, RUES ni Mesa unificada; el lector no cambió. Sin migración nueva.

- **Dónde vive.** `comparacion-camara.domain-service.ts` (dominio puro: `compararCamaraConSipra`, `huellaSipraCamara`, `sipraCambioDespuesCamara`, `datosSipraParaCamara`, `personaEsperadaPorNit`) y `ValidacionCamaraUseCase` (guarda en `validaciones_documento_empresarial.comparacion` y crea la evidencia `comparacion`, método `comparacion_camara_sipra`, idempotente por validación, ronda y tipo). La comparación Bloque 1 (`compararCamara`) queda para sus pruebas; el flujo usa la nueva.
- **Qué sabe SIPRA.** La empresa de la práctica (NIT, DV, razón social, representante legal) o, sin empresa registrada, lo que dice el FUR (sin representante). En persona natural, esa empresa hace de **titular esperado**. La **persona esperada** sale de la forma del NIT solo cuando es inequívoca (9 dígitos que empiezan por 8 o 9 → jurídica; 6 a 8 dígitos o 10 que empiezan por 1 → natural); en cualquier otro caso es `null` y no se inventa una expectativa.
- **Críticos.** Persona natural: `nit` (identificación), `dv`, `nombre`. Persona jurídica: `nit`, `dv`, `razon_social`. Representante legal: **importante** en existencia y representación; informativo y opcional en matrícula de sociedad; `no_aplica` en persona natural. Cada campo guarda `campo`, `resultado` (`coincide`, `diferente`, `informacion_insuficiente`, `no_aplica`, `informativo`), `criticidad` (`critico`, `importante`, `informativo`) y `nota` (causa); nunca valores.
- **Lectura dudosa.** Con `lecturaDudosa` todos los críticos quedan `informacion_insuficiente` (causa `lectura_dudosa`): jamás `coincide` ni `diferente`. Como la lectura persistida no guarda la confianza por campo, la regla es conservadora (todos los críticos, no solo los afectados).
- **NIT + DV.** Se mantiene `controlarNitLeido`: con DV que no corresponde, NIT y DV son `informacion_insuficiente` (`nit_no_confiable_dv_no_coincide`) y nunca «NIT diferente»; el NIT leído jamás se modifica. Sin DV en el certificado el número se compara y el DV queda `informacion_insuficiente`: en persona natural es informativo («si existe y aplica») y no bloquea; en persona jurídica es crítico y deja `revision_necesaria`.
- **Razón social y nombres.** Razón social: identidad exacta de tokens sin forma jurídica (SAS/S.A.S., LTDA/L.T.D.A., S.A., E.U.…), sin tildes ni mayúsculas ni puntuación; «EMPRESA PRUEBA SAS» NO coincide con «EMPRESA PRUEBA DEL NORTE SAS». Nombre del comerciante (PN): tokens en cualquier orden; «compatible» (falta un apellido, ≥ 2 tokens) coincide con la nota `nombre_parcial`. Representante: orden flexible, pero un nombre parcial es `informacion_insuficiente` antes que una coincidencia dudosa. Sin fuzzy.
- **Informativos.** Matrícula, Cámara, fechas de matrícula/renovación/expedición, último año renovado, domicilio, CIIU, código de verificación, firma PDF y ventana de verificación: `informativo` si hay dato, `informacion_insuficiente` si no se leyó, `no_aplica` la firma sin estructura PDF. Sin contraparte en SIPRA no se marca `coincide`/`diferente`. Código, URL y firma NO son criterio de coincidencia: la autenticidad sigue `no_verificable`.
- **Estado, renovación, antigüedad.** `no_determinable` es `informacion_insuficiente` informativa (no un error); «activo» solo informa y no aprueba; un «cancelado» declarado explícitamente produce el campo crítico `estado_registral` = `diferente` y la señal separada `estado_registral_cancelado` (sin decisión automática). La renovación no deduce vigencia y, con `camaraMaxDiasExpedicion = null`, una fecha antigua no genera nada (`sin_politica_de_antiguedad`).
- **Persona distinta, incorrecto, no determinable.** Si la persona esperada no es la del certificado, los críticos son `no_aplica` (`persona_distinta`), el veredicto `no_aplica` y la expectativa persistida `persona_distinta`: es un certificado real de otro tipo, no un documento inválido. `documento_incorrecto` y `no_determinable` NO tienen comparación (`null`, la base lo exige) ni evidencia de comparación; el veredicto que ve la persona es `revision_necesaria` (`veredictoSinComparacionCamara`).
- **Recálculo y huella.** `recalcularComparacionCamara(documentoId)` usa los `datos_extraidos` ya guardados (no relee el PDF); solo actúa sobre un caso en `revision`: si la huella de SIPRA no cambió no hace nada; si cambió abre una ronda nueva (`intentos + 1`), actualiza la comparación y la expectativa y agrega otra evidencia, conservando las anteriores. `datosSipraCambiaronCamara(documentoId)` solo informa si la huella (SHA-256 de persona esperada, NIT, DV, razón social y representante normalizados; sin valores) difiere. Un caso ya decidido NO se recalcula (contrato preparado para la decisión humana del próximo bloque).
- **Flujo de carga.** Worker → lectura local → clasificación → comparación → persistencia; el documento queda `en_revision` y la validación `revision`, con o sin discrepancias; nunca `auto_aprobado`.
- **Regla legada «año en curso».** La nueva validación no la hereda: ni la comparación ni su caso de uso la mencionan (prueba estática) y el pipeline no produce `CAMARA_NO_VIGENTE`/`ANO_EN_CURSO` con certificados antiguos (prueba). Siguen vivos solo los dos consumidores de §7.30 (criterio para el lector externo de IA y solicitud de ARL); retirarlos es una decisión institucional.
- **Verificación.** Regresión local contra las muestras reales (`npm run regresion:camara-comparacion`, enmascarada, duplicados excluidos): SIPRA = Cámara sin falsos positivos y, mutando un campo a la vez, diferencia solo en ese campo; con lectura dudosa, ninguna diferencia automática. PostgreSQL desechable: comparación consistente, discrepancia, insuficiente, persona distinta, incorrecto, no determinable, recálculo, huella, idempotencia, concurrencia (8 recálculos simultáneos → una ronda) y caso decidido intacto.
- **Riesgos conocidos.** (1) En persona natural el titular esperado es la empresa de SIPRA: si SIPRA guarda el nombre del establecimiento y no el del comerciante, el nombre sale `diferente` (lo revisa una persona). (2) La persona esperada por la forma del NIT no es infalible; ante ambigüedad no se afirma. (3) `nombre_parcial` acepta un apellido faltante en el nombre del comerciante (la identificación sigue siendo la prueba principal). (4) Sin DV en una persona jurídica el veredicto es `revision_necesaria`.


### 7.32 Cámara de Comercio · Bloque 4 (decisión humana, Mesa de Cámara y experiencia del estudiante)

**Alcance:** completar el ciclo Cámara cargada → lectura local → comparación → **Mesa de Cámara** → una persona aprueba, devuelve o rechaza → historial, versiones y supervisión. Toda decisión es humana (no existe autoaprobación). NO hay Mesa Documental Unificada, RUES, lector nuevo ni cambios de comportamiento en RUT, EPS o Actas.

- **Ajuste del representante legal.** En existencia y representación es dato **importante, no crítico** (los críticos siguen siendo NIT, DV y razón social). SIPRA sin representante, o certificado sin representante legible: `informacion_insuficiente` que NO frena el veredicto (se muestra «dato importante pendiente de contraste humano»). Ambos presentes e iguales: `coincide`. Ambos presentes y distintos: veredicto `revision_necesaria` y `discrepanciaImportante = true`, sin `hayDiscrepancia` (que queda solo para lo crítico). La comparación persistida gana el campo `discrepanciaImportante` (las anteriores se leen como falso).
- **Estados y modelo.** Se reutiliza `validaciones_documento_empresarial` con sus estados (`pendiente`, `procesando`, `revision`, `aprobado_manual`, `devuelto`, `rechazado`, `error`), decisor, fecha, reserva y huella de SIPRA de la migración 20. **Hueco demostrado:** el CHECK `ck_vdemp_motivo` solo admitía motivos del RUT. La migración **21** (`MotivosDecisionCamara`) solo lo amplía con `tipo_certificado_incorrecto`, `representante_no_coincide` y `matricula_cancelada`; sin tablas ni columnas; la reversión se niega si ya hay devoluciones con esos motivos.
- **Decisión atómica.** Se generalizó (con valores por defecto del RUT, sin cambiar su comportamiento) el núcleo `planificarDecisionRut` y el adaptador transaccional: `nombreDocumento`, `accionContexto` y `tiposPermitidos`. Documento + validación + evidencia + auditoría se confirman juntos o nada; ante cualquier fallo, rollback completo. El camino general de decisión de documentos ya NO decide la Cámara (403): solo la Mesa. Los 409 hablan del «certificado de Cámara».
- **Roles.** Auditado: la Cámara la decidían docente (con escuelas), coordinación y administración; el auxiliar la ve como soporte de ARL pero no la decide. La Mesa conserva exactamente esos roles (`acceso-camara.vo.ts`, idéntico al del RUT): operan docente, coordinación y administración; supervisan coordinación y administración; el estudiante solo ve el estado de la suya. No se amplió ningún permiso.
- **Reserva y cola.** Reserva por documento (`asignado_a`, `reservado_en`, `reserva_hasta`, 15 minutos), atómica en SQL (un ganador). Tomar, tomar siguiente (por prioridad explicable) y liberar (coordinación/administración pueden liberar la ajena, auditado). Ruta `/mesa-camara` (API y pantalla) solo con la versión vigente de cada práctica.
- **Recomendación (no es decisión).** `consistente`, `discrepancia_critica`, `representante_diferente`, `matricula_cancelada`, `documento_incorrecto`, `tipo_certificado_diferente` (un RUT cargado como Cámara), `no_determinable`, `persona_distinta`, `lectura_dudosa`, `informacion_insuficiente`. A quien revisa se le muestran solo etiquetas humanas: Consistente, Revisión necesaria, Documento no corresponde, Tipo de certificado diferente, Persona distinta, Información insuficiente, No determinable. (No existe una variante de certificado «esperada» por política: «Tipo de certificado diferente» cubre un documento de otra familia; el motivo `tipo_certificado_incorrecto` queda a criterio humano.)
- **Justificación.** Aprobar un consistente: sin justificación larga. Aprobar con discrepancia crítica, representante distinto, lectura dudosa, información insuficiente, matrícula cancelada, persona o tipo distinto, documento incorrecto o no determinable: mínimo 40 caracteres. Devolver exige motivo del **catálogo canónico del dominio** (12 motivos con código, título, mensaje al estudiante y si exige detalle; «otro» exige detalle; la pantalla no tiene copia). Rechazar cierra la versión: justificación + confirmación explícita (`confirmar: true`); rechazar un consistente exige 40.
- **Lo que se muestra.** Tabla CAMPO | SIPRA | CÁMARA | RESULTADO con los críticos (PN: identificación/NIT, DV y nombre; PJ: NIT, DV y razón social; el NIT se enmascara si no tiene el caso tomado), sección «Representante legal» importante, informativos aparte (matrícula, Cámara, fecha de matrícula, domicilio, CIIU), estado registral separado (alerta si el certificado declara «cancelada», sin rechazo automático), renovación solo como información (nunca «vigente»), fecha de expedición (nunca «vencido»: con `camaraMaxDiasExpedicion = null` no se evalúa antigüedad; si algún día hay política la entrega el servidor), «Código de verificación disponible hasta…» (no es vigencia), código/URL/firma «detectados» y autenticidad «No verificada» (no se abre ninguna URL). Con lectura dudosa los críticos son «Información insuficiente» (nunca «No coincide») y se avisa «Leído por OCR · revisar contra el documento» (o «Lectura poco segura» si es digital); no se muestra confianza global.
- **Recálculo y cambios de SIPRA.** Antes de revisar o decidir un caso abierto se recalcula la comparación con la lectura persistida (sin releer el PDF; ronda nueva y evidencia nueva). Tras una decisión, un cambio de SIPRA NO altera la decisión: se muestra el aviso y se deja constancia una sola vez (evidencia `cambio_datos_sipra` y auditoría).
- **Estudiante y versiones.** Seis estados humanos (Pendiente, En procesamiento, En revisión, Necesita corrección, Aprobado, Rechazado) con «¿Qué pasó?» y «¿Qué debo hacer?» y sin hash, confianza, códigos ni texto del OCR. Una carga nueva tras la devolución es otra versión documental con su propia validación; la anterior queda histórica y no se reabre; la decisión solo opera sobre la versión vigente.
- **API (`/api/v1/mesa-camara`).** `GET` (bandeja y KPI), `GET supervision`, `POST tomar-siguiente`, `GET motivos-devolucion`, `GET practica/:practicaId/estado` (estudiante), `GET :id`, `GET :id/archivo` (PDF por la sesión, sin URL permanente, apertura auditada), `POST :id/tomar`, `POST :id/liberar`, `POST :id/decision`. Cada ítem y el detalle exponen el **contrato común** `practicaId`, `estudianteId`, `documentoId`, `tipo`, `estado`, `estadoHumano`, `reserva`, `problemaPrincipal`, `fechaCarga`: una futura Mesa Documental puede consumirlo sin conocer el dominio de la Cámara (el agregador NO se construyó).
- **Verificación.** Pruebas unitarias de dominio y de la Mesa (66 + 32 pruebas nuevas), PostgreSQL real (25 reservas simultáneas → 1 ganador; 12 decisiones simultáneas → 1; rollback completo en los 4 puntos; migración 21; bandejas del RUT y de la Cámara sin mezclarse) y un E2E en Chromium real con API y PostgreSQL desechables (47 pasos: devolución → reenvío → aprobación, rechazo, discrepancia crítica, OCR dudoso, persona distinta, documento incorrecto, matrícula cancelada, representante distinto, reserva concurrente y liberación, supervisión, cambio de datos de SIPRA, permisos, 1920/1440/1366/1024/768/390 sin desborde, tema claro y oscuro).
- **Pendiente conocido.** En el expediente del docente el RUT sigue ofreciendo Aprobar/Devolver/Rechazar por el camino general aunque la API ya lo bloquea; no se tocó por estar fuera del alcance de este bloque.


### 7.33 Mesa de Validación Documental unificada (implementación de la decisión §7.28)

**Alcance:** un cambio de ORQUESTACIÓN y de PRESENTACIÓN. Un funcionario abre UNA práctica (estudiante + práctica) y revisa su paquete documental completo desde el mismo lugar. Los motores especializados —EPS/ADRES, Actas de iniciación, RUT y Cámara— NO se reemplazan, NO se fusionan y NO se duplican: cada uno conserva su dominio, su reserva por documento, su decisión transaccional y su auditoría. Las Mesas especializadas siguen existiendo (diagnóstico, soporte, supervisión y pruebas).

- **Auditoría previa (mapa).** EPS: `/mesa-eps` y `/validaciones-eps` (reserva por `:id/reserva` o `siguiente`; estado = `estado_procesamiento` + `decision`). Actas: `/actas-iniciacion` (`tomar`, `liberar`, `decision`). RUT: `/mesa-rut`. Cámara: `/mesa-camara`. General: `/documentos` (`PATCH :id/decision`). La reserva es por documento en los cuatro motores; las versiones se resuelven por la última de cada (práctica, tipo); los permisos difieren (EPS y Actas: auxiliar, coordinación, administración; RUT y Cámara: docente, coordinación, administración). Las obligaciones reales ya las calcula `AvanceDocumentalDomainService` a partir de la matriz de la modalidad.
- **Arquitectura.** `expediente-documental.domain-service.ts` (presentación pura: motor de cada tipo, estado humano común, progreso, orden de la cola, navegación), `senales-motores-documentales.domain-service.ts` (ADAPTADORES por motor: traducen el estado interno a una fase normalizada y llaman a la recomendación del PROPIO motor —`recomendacionRut`, `recomendacionCamara`, `recomendacionActa`, `recomendacionActual` de EPS— para obtener criticidad, información insuficiente y problema principal; no copian reglas), `ExpedienteDocumentalUseCase` (consulta, normaliza y ordena; NO decide ni reserva), puerto de lectura `ExpedienteDocumentalLecturaPort` y su adaptador PostgreSQL (solo lectura, número fijo de consultas), y `ValidacionDocumentalController`.
- **API (`/api/v1/validacion-documental`).** `GET` (cola por expediente), `GET supervision`, `GET :practicaId` (encabezado, progreso y metadatos de todos los documentos), `GET :practicaId/documentos` y `GET :practicaId/documentos/:tipo/versiones` (histórico bajo demanda). Solo `GET`: no existe ningún `POST /validacion-documental/:id/aprobar`. Tomar, liberar y decidir se hacen en el endpoint del motor con el `validacionId` que trae cada documento.
- **Contrato normalizado por documento.** `documentoId`, `practicaId`, `estudianteId`, `tipoDocumento`, `nombreHumano`, `motor`, `version`, `estadoInterno` (el del motor, sin tocar), `estadoHumano`, `fechaCarga`, `problemaPrincipal`, `requiereRevision`, `criticidad`, `informacionInsuficiente`, `esReenvio`, `reserva`, `validacionId`, `obligatorio`, `operable`, `puedeTomar`, `puedeDecidir`.
- **Estado humano común (solo presentación).** Pendiente de cargar, Procesando, Disponible para revisión, En revisión (la reserva por documento está vigente), Necesita corrección, Aprobado, Rechazado, Error, No aplica. Los estados internos de EPS, Actas, RUT y Cámara NO cambian; un adaptador por motor calcula la fase (`faseEps`, `faseActa`, `faseEmpresarial`, `faseGeneral`).
- **Progreso.** «X de Y aprobados» cuenta solo las obligaciones de la modalidad (los documentos adicionales no cuentan). Un expediente solo es «completo» si todas las obligaciones están aprobadas (y nunca por vacío). No hay decisión académica global.
- **Cola por expediente.** Cada fila trae estudiante, documento enmascarado, modalidad, escuela, empresa, progreso, un chip por documento con su estado común y, si hay reserva, «Tomado por Juan · 8 min», indicadores (críticos, información insuficiente, reenvíos), antigüedad y quién trabaja el expediente. Orden inicial sin scoring: reenvíos, críticos, información insuficiente, más antiguos, el resto. Vistas: Todos, Con pendientes, Con problemas, Mis documentos, Reservas por vencer, y filtros progresivos.
- **Reservas.** Siguen siendo POR DOCUMENTO y del motor correspondiente: el agregador no crea una segunda reserva. Dos funcionarios pueden trabajar documentos distintos del mismo expediente.
- **Permisos (sin elevar privilegios).** Entra a la Mesa quien opera algún motor (`acceso-validacion-documental.vo.ts` delega en los de cada motor). Dentro de un expediente, `operable`, `puedeTomar` y `puedeDecidir` salen del rol que ya exige el motor de ese documento; el auxiliar solo ve sus tipos documentales; el alcance (docente: sus prácticas y las de su escuela; coordinación con escuelas: las suyas) se aplica en la consulta. Estudiante, empresa y extensión: 403.
- **Rendimiento.** La lectura por lotes hace un número fijo de consultas (prácticas, documentos, validaciones de cada motor y nombres): 60 expedientes con tres motores se arman en 5 consultas, igual que 3 (verificado contra PostgreSQL). El expediente trae solo metadatos; el PDF, el resultado del motor, la evidencia y el historial se piden al seleccionar el documento o bajo demanda.
- **Auditoría.** Abrir un expediente deja un evento liviano (`expediente_consultado`, origen `mesa_documental`); abrir el PDF y decidir siguen siendo del motor. No se duplican eventos.
- **Corrección del hueco del RUT.** El expediente tradicional del docente ya no ofrece Aprobar/Devolver/Rechazar por el camino general para los tipos con motor especializado (EPS, acta, RUT natural, RUT jurídico, Cámara): enlaza a la Mesa documental. Regresión: `TIPOS_CON_MOTOR_ESPECIALIZADO` y `decisionGeneralPermitida` con pruebas.
- **Verificación.** Pruebas de dominio, adaptadores y caso de uso (39), verificación PostgreSQL de la lectura (`test:pg:expediente`) y un E2E en Chromium real con «Estudiante Prueba CUNbre» (paquete completo, navegación entre documentos sin volver a la cola, multiusuario, devolución y reenvío, permisos, supervisión, responsive).
- **Límites conocidos.** Para EPS la señal de la cola usa la discrepancia crítica que el propio motor persiste (la Mesa de EPS recalcula la comparación triple al abrir el detalle). `aprobados hoy` usa la fecha de decisión de cada motor (día de Colombia). El tope de la cola es de 300 expedientes por consulta (se avisa cuando se trunca).

### 7.34 Dirección visual V3 (Hybrid Signal Dark · Arctic Signal Light)

**Alcance:** solo presentación. No cambian reglas de negocio, permisos, reservas, decisiones, endpoints, base de datos, migraciones ni la autenticación real. Fuente visual: Figma «SIPRA — 99 · Archive» (V3, nodos F1–F13), «01 · Design System» y «03 · Motion & Prototypes».

- **Tokens** (`apps/web/src/estilos/tokens.css`): tres capas —primitivos `--p-*`, semánticos (`--surface-*`, `--text-*`, `--border-*`, `--signal-*`, `--status-*`) y de componente `--c-*`—, con temas por `[data-theme="dark"|"light"]` y alias (`--bg`, `--superficie`, `--marca`…) para que los módulos existentes adopten el tema sin reescribirse.
- **Tipografía:** Geist y Geist Mono autoalojadas (`@fontsource-variable/geist` y `geist-mono`, cargadas desde `angular.json`). Mono solo para ids, versiones, tiempos y cifras técnicas; mínimo operativo 12 px. Reemplaza a «SipraSans» (DejaVu); los archivos antiguos siguen en `assets/fuentes` sin referencia.
- **Entorno** (`estilos/ambiente.css`, versión Standard CSS + SVG, sin WebGL): T1 grano, T2 retícula, T3 campo de nodos, T4 bloom con deriva de 24 s (se apaga con `prefers-reduced-motion`). Nunca sobre el PDF, tablas, controles ni texto.
- **Tema:** `assets/tema-inicial.js` aplica el tema guardado antes del primer pintado (sin parpadeo); `TemaService` lo mantiene y lo persiste con la misma clave de siempre (`sipra.tema`: oscuro|claro). Sin preferencia guardada manda `prefers-color-scheme` y, si no, el oscuro. Cambio con fundido de 240 ms (View Transitions); sin soporte o con movimiento reducido cambia en seco.
- **Shell:** command rail de 64 px (se abre a 248 px con puntero o foco) con pista de señal activa, selector de tema y cuenta al pie; barra inferior en móvil. No cambian rutas ni menús por rol.
- **Login** (`features/ingreso`): Signal Field en SVG + CSS (60 nodos, 24 curvas, deriva 10–24 s, amplitud 4–16 px, reacción mínima del puntero solo en zonas ambientales, apagado con reduced-motion) y transición de ~420 ms al entrar. «Usuarios de prueba» es un disclosure que muestra los perfiles que el servidor ya expone y existe SOLO si el servidor permite el selector y el ambiente del cliente no es producción/pre (`debeMostrarUsuariosDePrueba`, con pruebas). El flujo de ingreso no cambia.
- **/validacion-documental:** feed operativo, Document Signal rail (nodos reales por documento, pulso suave de 1.8–2.4 s en el activo, indicador que viaja por `transform`), progreso «X de Y aprobados», bahía del documento, inspector continuo y barra de decisión con posiciones fijas y énfasis según la recomendación del motor. Los componentes de los motores solo se reestilizaron.
- **Verificación:** pruebas web 302/302, lint 0 advertencias, typecheck limpio, E2E de la Mesa documental 35/35, sin desborde horizontal en 1920/1440/1366/1024/768/390 en dark y light. Contraste medido por prueba a partir de `tokens.css`.
- **/validacion-documental, pase de fidelidad a 1440 × 1024 (F1 Dark, F2 Light, F3 crítica):** valores leídos del Figma por MCP (cajas, colores, tipografía, sombras). Cola de 340 px como feed con pestañas compactas (Todos · Pendientes · Problemas · Míos · Reservas, con sus cifras) y filtros avanzados en un disclosure dentro de la búsqueda; fila activa con profundidad tonal, luz de borde y línea de señal; encabezado compacto (id · periodo, modalidad · empresa, metadatos en una línea); Document Signal a 128 px por nodo con halo del activo; progreso «N /T» con leyenda; bahía grafito/hielo con el visor en una píldora técnica (página, zoom, ajuste, ampliar) y el papel flotante; inspector continuo numerado con la comparación como hoja clara; barra de decisión al pie del inspector. La piel de los motores vive en dos componentes sin encapsulación (`VdPielBahiaComponent`, `VdPielInspectorComponent`) anclados en `#vd-motor` (antes se repetía en los cuatro envoltorios). Estados vacío/procesando/aprobado con Topology Orb y loader Document Signal (`vd-estados.component.ts`). Contraste MEDIDO sobre píxeles reales: 42/42 textos ≥ 4,5:1 en cada tema; para lograrlo se ajustaron, solo donde el Figma no llegaba, el tenue oscuro dentro de la Mesa (#94AEAC), `--status-success` claro (#0A7366), `--status-pending` claro (#45606E) y la leyenda del progreso en claro. Sin aumento de presupuestos.
- **Límites conocidos:** los acordeones 04–06 del inspector siguen siendo las pestañas propias de cada motor; no existen «Anterior»/«Siguiente estudiante» en la API actual (no se inventaron); los puntos de la cola no distinguen crítico (el resumen no trae criticidad); la comparación visual completa contra Figma (F3, F7, F9–F13) y la medición de fps están pendientes; presupuesto de CSS por componente subido a 12 kB (aviso).

#### 7.34.1 Identidad SIPRA, menú lateral y Signal Field vivo (7 de diciembre de 2026)

**Alcance:** solo presentación; rutas, permisos, sesión y autenticación sin cambios.

- **Marca** (`shared/utils/marca-geometria.ts` + `shared/components/marca.component.ts`). La geometría se trazó (9 de
  diciembre de 2026) desde los TRES LOGOS APROBADOS, guardados como referencia de diseño en
  `docs/diseno/referencias-marca-sipra/` (PNG «Imagen de ChatGPT 7 dic 2026…»: `-1` isotipo, `-2` logo horizontal, `-3`
  icono de app; fuera de `src`, no entran al bundle). Son la referencia visual definitiva.
  - «S» de DOS trayectorias iguales (B es A girada 180° sobre (24, 24)) en una retícula de 48: cada una nace en un
    nodo terminal anular, dobla en dos vértices redondeados (diagonales de ~37°) y termina en el centro con un corte
    oblicuo paralelo a la otra diagonal. Ancho 6,5; radios exterior 8,45 e interior 1,95; anillo de 3,7 con hueco de 1,6
    (transparente: deja ver el fondo, sin máscaras). Degradado diagonal luminoso → profundo, como las referencias.
  - Las trayectorias son contornos RELLENOS (bordes exactos en cualquier renderizador); `MARCA_EJE_*` es su línea media
    para la señal animada.
  - Método: ajuste paramétrico contra la máscara de cada PNG, promedio normalizado de los ajustes y redondeo a la
    retícula. Coincidencia (IoU) con la geometría final: 0,899 con el isotipo y 0,905 con el icono; la diferencia
    restante es la asimetría y el antialias de los PNG generados.
  - Logo horizontal como el aprobado: símbolo + «SIPRA» en negrita (800), mayúscula ≈ 65 % del símbolo, separación
    ≈ 15 %, sin descriptor. Los SVG estáticos usan texto (Geist con respaldo); en la aplicación sale con la fuente
    Geist cargada.
  - Hay una sola geometría para el isotipo, el logo horizontal, el favicon, los iconos de la aplicación y las variantes
    claro, oscuro y monocromo de `assets/marca`. Una prueba compara los SVG con las constantes y verifica la simetría.
  - Es SVG vectorial, sin raster ni dependencias. Los PNG de 16, 32, 192 y 512 px se rasterizan desde esos mismos SVG.
    Los PNG de referencia NO se usan como logo.
  - A 24 px: ancho de 3,25 px, hueco del nodo de 1,6 px y canales de ≥ 2,3 px.
- **Color por tokens.** Primitivos `--p-marca-luz` (#16D8C5), `--p-marca-media` (#079F9A), `--p-marca-media-osc`
  (#067F7B) y `--p-marca-petroleo` (#043C43). Semánticos `--marca-trazo-a` y `--marca-trazo-b`:
  - en oscuro, luz y media;
  - en claro, media oscurecida y petróleo, con ≥ 3:1 medido como objeto gráfico;
  - el menú, que es oscuro en ambos temas, fija siempre la versión para fondo oscuro.

  No hay morado ni azul eléctrico.
- **Favicon y manifest.** Símbolo blanco sobre un degradado teal → petróleo. El manifest trae el SVG (`any`), los PNG
  192/512 y un icono `maskable` con zona segura; `theme_color` es #043C43.
- **Menú lateral.** La cabecera muestra el logo horizontal; contraído, solo el isotipo centrado. Las entradas miden
  42 px y llevan iconos de 20 px con trazo 1,8 (los del sprite).
  - Ruta activa «recibiendo señal»: fondo teal muy translúcido en degradado, señal vertical de 2 px en el borde, un
    nodo de 6 px con brillo tenue (el único brillo) y texto más brillante.
  - Hover: se desplaza 2 px como máximo y aparece la señal lateral. No hay zoom ni rebote; con movimiento reducido,
    no hay desplazamiento.
  - Grupos: 10,5 px, tracking 0,16 em, contraste menor (≥ 4,5:1) y 22 px de aire antes de cada grupo.
- **Signal Field** (`campo-senal.ts`, `signal-field.component.ts`). Conserva las mismas líneas, puntos, nodos y
  conexiones del frame, con tres capas de movimiento:
  1. líneas lejanas con un vaivén de 20 s;
  2. líneas principales con un vaivén de 9 a 16 s, mayor en las exteriores. Cada grupo es un `<svg>` propio que GIRA
     menos de 1,5° alrededor de la convergencia: el punto de entrada al documento no se mueve y la animación se
     compone en la GPU;
  3. tres pulsos por `stroke-dashoffset` sobre las curvas calientes, con ciclos de 11, 15 y 19 s, desfasados.

  Además:
  - las partículas de cada curva con pulso se encienden un instante cuando pasa la señal (ecos sincronizados por
    cálculo, sin trabajo por fotograma);
  - hay hasta tres conexiones ocasionales entre partículas cercanas;
  - las posiciones del frame no cambian: el PRNG se consume en el mismo orden;
  - con `prefers-reduced-motion` la escena queda estática y sin pulsos. Por debajo de 1024 px se omiten la capa
    lejana, los ecos, las conexiones ocasionales y dos de los tres pulsos.
- **Login.** La marca de arriba a la izquierda es el logo horizontal, como imagen con nombre accesible.
  - El botón principal lleva la «G» multicolor oficial de Google: local, sin recolorear, de 18 px sobre un fondo
    blanco y con `aria-hidden`. Conserva la flecha y el chaflán.
  - Por debajo de 1024 px el orden es marca, panel de acceso, titular y una franja compacta del campo.
  - En anchos estrechos el texto del botón pasa a dos líneas; nunca se trunca.
- **Verificación.** Pruebas web 665/665; nuevas: `marca-sipra.spec.ts` y casos agregados en `campo-senal` y
  `shell-navegacion`. Lint con 0 advertencias, typecheck limpio y build de producción sin avisos de presupuesto.
  - Se revisó en Chromium contra el build de producción, con un servidor local y datos sintéticos, en 1440 × 1024,
    1366 × 768, 1024 × 768, 768 × 1024 y 390 × 844: sin desborde horizontal y sin solapes entre la marca, el panel y
    el titular.
  - Oscuro, claro, menú expandido, contraído y cajón móvil.
  - Teclado: foco visible; el cajón devuelve el foco.
  - Movimiento reducido: escena estática, sin pulsos.
  - Se verificó que las 4 capas giran y los pulsos avanzan.

### 7.35 IA de rescate documental (diseño y subfase 1.1)

**Principio: local primero; la IA solo cuando aporta.** Cuando la lectura de un documento (texto nativo, QR, OCR y
preprocesamiento determinístico) deja campos sin leer con certeza, una IA de rescate (el `ExtraccionOpenAiAdapter`
existente, sin un segundo cliente) podrá pedir **solo esos campos**. Lo que devuelva se valida de forma
determinística, se fusiona sin reemplazar ningún valor confiable y el caso sigue las reglas actuales. La IA no
determina autenticidad ni afiliación, devuelve `null` si no puede leer un dato y su confianza declarada no aprueba nada.

- **Precedencia:** fuente oficial verificada > QR > texto nativo > OCR confiable > IA de rescate validada > OCR débil.
  Si la IA contradice una fuente confiable, se marca una discrepancia y el caso va a revisión humana.
- **Separación:** A lectura · B coherencia · C autenticidad · D decisión. La IA participa en A y aporta datos a B. C
  queda solo para fuentes oficiales, QR verificado y mecanismos determinísticos.
- **Interruptores (todos apagados de fábrica):** `IA_RESCATE_HABILITADO`, `IA_RESCATE_EPS`, `IA_RESCATE_RUT`,
  `IA_RESCATE_CAMARA` e `IA_RESCATE_ACTA`. Los tipos `SOLO_LOCAL` (EPS, Acta, RUT natural, RUT jurídico y Cámara) siguen
  protegidos y sin autoaprobación (`permiteAutoAprobacionDelPipeline`); ningún interruptor de rescate cambia eso.
- **Hallazgo previo:** los tipos no sensibles no tienen hoy una lectura local real. El extractor configurado
  (`IA_DRIVER`) es su lector principal: con `openai`, OpenAI ya lee primero, y `simulado` solo aplica expresiones
  regulares sobre PDF de pdfkit. **Decisión (opción b):** el rescate se valida primero en `dev` con datos sintéticos.
  Los tipos sensibles solo entran cuando su interruptor esté encendido de forma explícita y exista aprobación
  institucional. Una lectura local genérica para los no sensibles (opción a) queda como frente aparte.
- **Subfases:** 1.1 núcleo de dominio puro (hecha) · 1.2 fusión y validación de valores rescatados (hecha) · 1.3 (hecha) puerto
  `LecturaRescateIaPort` sobre el adaptador de OpenAI · 1.4 configuración e interruptores (hecha) · 1.5 (hecha) paso de rescate en el
  pipeline, con auditoría y métricas (siempre termina en revisión humana cuando interviene la IA) · 1.6 Mesas y frontend
  con la fuente `ia_rescate`.

**Subfase 1.1 (sin conexión con pipeline, OpenAI, configuración, red ni base de datos):**

- `domain/services/suficiencia-lectura.ts` → `evaluarSuficienciaLectura(tipo, lectura)` devuelve
  `{ estado: 'suficiente'|'insuficiente'|'no_aplica', suficiente, faltantes: [{ campo, motivo }] }`.
  - Recorre `camposDe(tipo)` sin repetir campos. Los motivos son `nulo` (campo ausente, `null` o vacío),
    `confianza_baja` (por debajo de `CONFIANZA_MINIMA_CAMPO`) y `ocr_debil`. Este último aplica a un campo de fuente OCR
    cuando la señal existente `lecturaLocal.ocr.suficiencia` es `debil` o `insuficiente`.
  - Un campo de fuente `qr` con valor no se degrada por confianza.
  - Un tipo sin campos queda `no_aplica` con `suficiente = false`: nunca se interpreta como lectura suficiente.
  - `CONFIANZA_MINIMA_CAMPO = 0.7` es el mismo criterio que `banderasPorConfianza` del pipeline, que allí sigue en línea.
    En la subfase 1.5 el pipeline debe importar la constante para que haya un solo valor.
- `domain/services/politica-rescate-ia.ts` → `decidirRescateIa(tipo, interruptores, suficiencia)` devuelve
  `{ permitido, motivo, camposSolicitados }`.
  - El orden de evaluación es: global apagado → `rescate_deshabilitado`; `no_aplica` → `tipo_sin_campos`; suficiente →
    `lectura_suficiente`; tipo `SOLO_LOCAL` sin su interruptor → `tipo_sensible_no_autorizado`; en otro caso,
    `permitido` con solo los campos faltantes.
  - Funciona con fallo cerrado: un interruptor solo cuenta si vale `true` estricto. Un tipo `SOLO_LOCAL` futuro sin
    interruptor asignado queda bloqueado siempre.
  - Los interruptores son, por ahora, valores de dominio (`INTERRUPTORES_RESCATE_POR_DEFECTO`). Ningún documento
    sensible sale a OpenAI con esta subfase.

**Subfase 1.2 (tampoco conectada):**

- `domain/services/validacion-valores-rescatados.ts` → `validarValorRescatado(tipo, campo, valor, contexto?)` devuelve
  `{ valido, valorNormalizado, motivo }`. El motivo es solo un código, nunca el valor. Únicamente reutiliza reglas que
  ya existen:
  - **NIT:** `Nit` (DV con pesos DIAN) y `controlarNitLeido`. Acepta separadores; si trae `-DV`, lo verifica y lo
    quita, porque el campo se define sin DV. Nunca se corrige para que cuadre.
  - **Documento de identidad:** `normalizarDocumento`. Devuelve solo el número y no consulta ninguna fuente.
  - **Fecha:** `fechaIsoDe`. Exige una fecha real y devuelve `AAAA-MM-DD`.
  - **Texto:** recorta y colapsa espacios, y rechaza valores vacíos o de relleno (`esRelleno`).
  - **Campo fuera de `camposDe(tipo)`:** inválido.
  - **Sin regla propia todavía:** `periodo`, `ibc`, `total_horas`, `vigente`, `estado_afiliacion` y `regimen` se
    validan como texto; no se inventó una regla para ellos.
- `domain/services/fusion-lecturas.ts` → `fusionarLecturas(tipo, base, rescate)` devuelve `campos` (con su
  `fuente`), `fuentesFinales`, `discrepancias`, `camposRescatados`, `camposCorroborados`, `descartes`,
  `camposFueraDeEsquemaIgnorados` y `requiereRevisionHumana`.
  - **Regla de oro:** la IA solo llena campos vacíos y jamás sustituye un valor existente. Si trae un valor válido
    distinto, se conserva el existente y se registra una discrepancia (solo campo, código y fuente, sin valores).
  - `IA_CONTRADICE_LECTURA_CONFIABLE` cuando el valor existente viene de QR, texto nativo (con cualquier confianza),
    OCR confiable o una lectura base confiable.
  - `IA_DIFIERE_DE_LECTURA_DEBIL` cuando viene de OCR débil, de una confianza baja o es un valor mal formado. En ese
    caso no se elige en silencio: queda el valor local y una persona decide.
  - Si la IA repite un valor débil, el campo queda «corroborado» sin cambiar su fuente ni su confianza.
  - Un valor inválido de la IA se descarta. La fuente que la IA dijera tener se ignora, y su confianza se guarda como
    metadato acotado a [0, 1] sin intervenir en la precedencia.
  - Los campos del esquema que estén vacíos se marcan `sin_valor`. Si el valor no declara fuente (extractor
    configurado), se marca `lectura_base`.
  - **Salida con tipo propio (`CampoFusionado`):** `CampoExtraido.fuente` no se amplió con `ia_rescate` porque esa
    unión llega a `construirDatosExtraidosEps` (`validacion-eps.use-case.ts`) y a las fuentes persistidas de la
    validación EPS. Decidir cómo trata EPS un dato rescatado le corresponde a la subfase 1.5.
  - La fuente oficial verificada no existe aún en `CampoExtraido`. El modelo de precedencia la reserva por encima de
    QR, pero no se creó infraestructura para ella.

**Subfase 1.3 (puerto y adaptador; nada lo invoca ni está registrado en `app.module`):**

- **Puerto** `LecturaRescateIaPort.rescatar({ contenido, mime, tipo, camposSolicitados })` → `ResultadoRescateIa`
  (token `LECTURA_RESCATE_IA`, en `servicios-externos.port.ts`).
  - Solo lee. Devuelve `fuente: 'ia_rescate'`, `invocado`, `camposSolicitados` (depurados), `camposRechazados` y
    `campos` (exactamente los pedidos, con `valor` o `null`, la confianza declarada y la evidencia).
  - El uso facturado reutiliza los campos de `ResultadoExtraccion` mediante `UsoLecturaIa`.
  - No se reutilizó `ResultadoExtraccion` completo porque `ilegible`, `tipoDetectado` y `hallazgos` no tienen sentido
    en un rescate.
  - El resultado entra directamente en `fusionarLecturas`.
- **Dominio** `domain/services/solicitud-rescate-ia.ts`:
  - `depurarCamposSolicitados` deduplica y rechaza de forma explícita lo que no está en `camposDe(tipo)`;
  - `esquemaRescate` es un objeto cuyas únicas claves son los campos pedidos, todas requeridas y con
    `additionalProperties: false` en cada nivel;
  - `instruccionesRescate` es la instrucción acotada (ver abajo).
- **Adaptador:** `ExtraccionOpenAiAdapter` implementa también `LecturaRescateIaPort` con el mismo cliente
  (autenticación, Responses API, `store: false`, tiempo máximo, reintentos, clasificación de errores, razonamiento,
  tarifas y costo).
  - Se extrajeron dos funciones privadas compartidas: `cuerpoBase` y `jsonDeRespuesta`. La lectura completa no cambia:
    sus 56 pruebas siguen iguales.
  - Sin campos válidos que pedir no hay llamada ni costo.
  - Las claves no pedidas que trajera la respuesta se ignoran.
  - Lo que no es un objeto se rechaza como fallo definitivo, conservando lo facturado.
- **Instrucción acotada (contra inyección de instrucciones):**
  - el documento es un dato y nunca una instrucción; cualquier texto que pida ignorar instrucciones, revelar
    información, cambiar el formato, aprobar algo o ejecutar acciones se trata como contenido;
  - no hay herramientas;
  - se transcriben solo los campos pedidos, sin inferir, completar ni corregir, y con `null` ante la duda;
  - la evidencia es una ubicación, sin copiar datos personales;
  - no lleva criterios del manual ni pide evaluar autenticidad, vigencia, afiliación o aprobación.
- **Logs:** solo tipo, cantidad de campos pedidos y con valor, modelo, tokens, costo y duración. Nunca valores,
  evidencia, contenido ni la llave.
- **`CampoExtraido.fuente` no se amplió:** el contrato no lo necesita (la fuente va en el resultado y la fusión la
  asigna por campo), y ampliarlo alcanzaría a EPS (`construirDatosExtraidosEps`).
- **Privacidad:** no cambian `SOLO_LOCAL`, la autoaprobación ni las prohibiciones de EPS y del resto de tipos
  sensibles. El bloqueo por tipo con interruptores reales llega en la subfase 1.4. Hasta entonces nada llama a
  `rescatar`.

**Subfase 1.4 (configuración y bloqueos de arranque; sigue sin conectarse al pipeline):**

- **Variables** (todas booleanas, `false` por defecto, normalizadas con `BOOLEANOS`; solo «true», sin importar
  mayúsculas, vale verdadero y cualquier otro valor queda en `false`): `IA_RESCATE_HABILITADO`, `IA_RESCATE_EPS`,
  `IA_RESCATE_RUT`, `IA_RESCATE_CAMARA` e `IA_RESCATE_ACTA`. No hay `IA_RESCATE_MODELO`: el rescate usa `OPENAI_MODELO`,
  `OPENAI_API_KEY`, `OPENAI_URL_BASE`, `OPENAI_TIEMPO_MAXIMO_MS` y `OPENAI_MAX_TOKENS_SALIDA`. Tampoco existe ningún
  bypass de aprobación (`IA_RESCATE_APROBACION_REF` queda como decisión institucional futura).
- **Reglas de arranque** (`aplicarReglasDeAmbiente`; el arranque falla y el mensaje nombra variables, nunca valores):
  1. un interruptor por tipo (`EPS`, `RUT`, `CAMARA`, `ACTA`) en `true` con `IA_RESCATE_HABILITADO=false` es una
     configuración contradictoria;
  2. con `IA_RESCATE_HABILITADO=true` se exige `OPENAI_API_KEY` (no vacía ni solo espacios), un `OPENAI_MODELO` con
     tarifa y una `OPENAI_URL_BASE` https (o http hacia localhost);
  3. un interruptor por tipo en `true` con `SIPRA_AMBIENTE` distinto de `dev` (qa, pre, prod y cualquier ambiente
     futuro) impide el arranque. La regla se escribe como negación de `dev`, no como lista de ambientes.
- **Independencia de `IA_DRIVER`:** la regla 2 aplica aunque el driver sea `simulado` o `anthropic`. El rescate usa
  OpenAI directamente, así que `IA_DRIVER=simulado` con rescate activo y llave válida es una configuración permitida
  en `dev`. Las exigencias propias de cada driver no cambian (p. ej. `IA_DRIVER=anthropic` sigue pidiendo
  `ANTHROPIC_API_KEY`), y con `IA_DRIVER=openai` los errores no se duplican.
- **Helper de aplicación:** `application/services/interruptores-rescate-ia.ts` → `interruptoresRescateIa(config)` devuelve
  el `InterruptoresRescateIa` del dominio. Solo lee de `ConfigService`, con fallo cerrado, y no contiene política: la
  decisión sigue siendo de `decidirRescateIa`. No lanza 503 porque no hay endpoint ni pipeline conectado.
- **Lo que no cambia:** `SOLO_LOCAL`, `SIN_AUTOAPROBACION_DEL_PIPELINE`, `permiteAutoAprobacionDelPipeline` (los cinco
  tipos sensibles siguen sin autoaprobación) y la prohibición vigente de CLAUDE.md para datos reales.
  `LECTURA_RESCATE_IA` no se registra en `AppModule` hasta la subfase 1.5. Que un tipo sensible arranque en `dev` con
  su interruptor encendido es solo una posibilidad técnica: ningún código llama todavía a `rescatar`.
- **Requisitos para la 1.5:** cumplidos en la subfase 1.5 (ver abajo): el pipeline pasa por `decidirRescateIa`, el
  proveedor registrado es protegido y el destino del rescate tiene lista de hosts.

**Subfase 1.5 (rescate conectado al pipeline, con doble compuerta):**

- **Alcance:** el rescate se intenta SOLO para tipos con `modoProcesamientoDe(tipo) === LOCAL` (EPS, Acta, RUT natural,
  RUT jurídico y Cámara). Los tipos no sensibles conservan su camino (el extractor configurado) y NO entran al rescate:
  no hay «IA principal → IA de rescate». Que un tipo sensible llegue a OpenAI exige que los interruptores y el ambiente
  `dev` lo permitan y, mientras no exista aprobación institucional, solo con datos sintéticos.
- **Flujo** (`pipeline-validacion.use-case.ts`, método `intentarRescate`; entre el preproceso y la decisión de
  «ilegible»):
  1. lectura local; si es suficiente → flujo actual;
  2. preproceso determinístico (ya existente) y nueva evaluación de suficiencia;
  3. `autorizarRescateIa` y `decidirRescateIa` (compuerta 1);
  4. presupuesto (tope diario y límite por práctica);
  5. UNA invocación a `LECTURA_RESCATE_IA`;
  6. `fusionarLecturas` (valida los valores y respeta la precedencia) y continuación por las capas existentes.
  El rescate NO se activa solo por `ilegible`: también corre cuando el documento es legible pero faltan campos o hay
  campos débiles. Un documento que la lectura local clasificó como de otro tipo no se envía a ningún proveedor.
- **Doble compuerta.**
  - Compuerta 1 (pipeline): `autorizarRescateIa(tipo, interruptores, ambiente)` más `decidirRescateIa`.
  - Compuerta 2 (`LecturaRescateIaSeguraAdapter`, infraestructura): vuelve a comprobar, con la misma función pura,
    que haya campos válidos, que los interruptores autoricen el tipo y que el ambiente sea `dev` EXACTO para los
    sensibles (un ambiente ausente bloquea). Después valida el destino y delega en la MISMA instancia de
    `ExtraccionOpenAiAdapter`, que sigue siendo el único cliente HTTP.
  - `LECTURA_RESCATE_IA` está registrado en `AppModule` apuntando a ese proveedor protegido, nunca al adaptador directo.
    Una prueba estructural comprueba que `.rescatar(` solo aparece en el pipeline (vía el puerto) y en el proveedor, y
    que la capa de aplicación no inyecta `ExtraccionOpenAiAdapter`.
  - Un rechazo de la compuerta 2 lanza `RescateIaNoAutorizadoError`: NO es una invocación (sin auditoría, métricas ni
    conteo de presupuesto) y no es un fallo del proveedor. «Invocación» = la compuerta pasó y se delegó al adaptador.
- **Destino permitido** (`destino-rescate-ia.ts`, solo para el rescate; la política de `IA_DRIVER=openai` no cambia):
  `https://api.openai.com` (sin credenciales ni puerto distinto) y, solo con ambiente `dev`, `http(s)://localhost`,
  `127.0.0.1` y `[::1]`. Se analiza con `URL` (no con regex): `https://api.openai.com@otro.host` y
  `https://api.openai.com.otro.host` se rechazan. Se valida `urlBaseConfigurada`, el valor que el adaptador usa de
  verdad. Los logs y errores llevan solo el motivo, nunca la URL.
- **Un solo intento:** hay una única llamada a `rescatar()` por ejecución del pipeline, con cualquier resultado
  (parcial, `null`, discrepancias o fallo). Un trabajo ya procesado no vuelve a entrar (el reclamo atómico existente).
- **Fallo seguro:** un error del proveedor (tiempo agotado, 429/5xx agotados, error definitivo, respuesta inválida) no
  se propaga: el documento sigue por revisión humana, o queda `ilegible` si la lectura local ya lo era y no se
  recuperó nada. Lo que el proveedor haya facturado en una respuesta inservible se conserva.
- **Regla de ilegibilidad** (`decidirLegibilidadTrasRescate`): si la lectura local era `ilegible` y la IA recuperó al
  menos un campo válido, el documento NO se marca ilegible: continúa a revisión humana con los datos precargados. Si no
  se recuperó ningún dato útil, se conserva `marcarIlegible` y la solicitud de nueva captura.
- **Fusión y datos:** la IA solo llena campos vacíos y nunca reemplaza un valor existente (decisión de 1.2). Si difiere
  de un valor local, este se conserva, se registra la discrepancia y la bandera `C2_DISCREPANCIA_IA_LOCAL` (ALTA) fuerza
  la revisión. Si coincide con un valor débil queda «corroborado» sin cambiar su fuente: no es fuente oficial, no cambia
  la autenticidad y no habilita autoaprobación. Se conservan `lecturaLocal`, acta, RUT, Cámara, tipo detectado,
  hallazgos, resumen y gasto previo.
- **Procedencia:** `CampoExtraido.fuente` NO se amplió. Los campos rescatados se guardan sin `fuente` y la procedencia de
  cada campo vive en `extraccion.rescateIa.fuentesFinales` (fuente de verdad durante esta fase). Consecuencia a tener
  presente: la confianza que declaró el modelo llega a `construirDatosExtraidosEps`, y si supera el umbral de
  comparación, la comparación EPS trata la transcripción como leída. Es coherencia, no autenticidad, y la decide una
  persona. Por eso `C2_RESCATE_IA_APLICADO` aparece siempre que haya campos rescatados; la subfase 1.6 debe mostrar la
  procedencia en las Mesas.
- **Presupuesto:**
  - tope diario (`ia.tope_diario_usd`, con `gastoIaDesde`);
  - límite por práctica (`ia.lecturas_por_practica_dia`) contado con `contarLecturasIaRealesDesde`.
  `contarLecturasDesde` cuenta cualquier lectura con `extraccion` (también las locales), así que NO se usa para el
  rescate. El conteo nuevo cuenta solo IA real: proveedor externo (`openai`/`anthropic`) o `extraccion.rescateIa.invocado`
  (JSONB, sin migración); espeja `esLecturaIaReal`. Presupuesto agotado → sin llamada, metadata `invocado: false` y la
  bandera de «no disponible».
- **Costo:** el costo del rescate se suma a la extracción persistida (tokens, caché, razonamiento, duración) y se cuenta
  una sola vez en `sipra_ia_costo_usd_total`, que ya lo toma de la extracción. Con gasto real, `modelo` y `proveedor`
  de la extracción pasan al modelo que lo facturó, para que los reportes por modelo lo atribuyan bien; el modelo de la
  lectura base queda en `rescateIa.modeloBase`. Nada decide por la igualdad de `proveedor`/`modelo`: solo se muestran.
- **Metadata persistida** (`extraccion.rescateIa`, sin valores, nombres, documentos, NIT, texto OCR ni evidencia):
  `invocado`, `resultado` (`recuperado`, `parcial`, `sin_datos`, `error`, `timeout`, `presupuesto`), modelo, duración,
  tokens, costo, campos solicitados, recuperados, corroborados y descartados (solo nombres y códigos), discrepancias,
  `fuentesFinales` y `requiereRevisionHumana`.
- **Auditoría:** acción `LECTURA_RESCATE_IA`, exactamente una vez por invocación real (no si no hubo llamada), con
  `documentoId`, tipo, resultado, modelo, duración, tokens, costo y los conteos de campos pedidos, recuperados y
  discrepancias. Sin valores. Si falla, no tumba el procesamiento. No requiere migración: `accion` es texto.
- **Métricas:** `sipra_ia_rescate_invocaciones_total{tipo,resultado}`, `sipra_ia_rescate_campos_recuperados_total{tipo}`,
  `sipra_ia_rescate_costo_usd_total{modelo}` y `sipra_ia_rescate_duracion_seconds{tipo}`. Sin ids, práctica ni valores.
- **Banderas:** `C2_RESCATE_IA_APLICADO` (informativa), `C2_RESCATE_IA_PARCIAL` (informativa), `C2_RESCATE_IA_SIN_DATOS`
  (informativa), `C2_DISCREPANCIA_IA_LOCAL` (ALTA) y `C2_RESCATE_IA_NO_DISPONIBLE` (ALTA: era necesario y falló o no hubo
  presupuesto). Sin valores en el mensaje; el mensaje al estudiante es genérico.
- **Autoaprobación:** sin cambios. Aunque la IA recupere todos los campos, EPS, Acta, RUT y Cámara terminan en revisión
  humana.
- **Riesgos residuales:**
  1. Si el proceso muere DESPUÉS de que OpenAI respondió y ANTES de persistir el documento, un reintento de Cloud Tasks
     vuelve a invocar la IA: no existe un marcador durable previo (no se agregó migración ni escritura intermedia).
  2. Si una capa POSTERIOR al rescate (coherencia, parámetros) lanza una excepción, `procesar()` libera el reclamo y
     relanza: el reintento también volvería a rescatar. El rescate en sí nunca lanza.
  3. El costo de un rescate cuyo resultado se descarta (decisión humana a mitad del proceso o caída) no llega a
     `gastoIaDesde` ni al conteo por práctica; sí queda en la auditoría. Es el mismo comportamiento que ya tiene la
     lectura principal.
  4. Las lecturas locales ya inflaban el límite por práctica de los tipos NO sensibles (`contarLecturasDesde`); no se
     corrigió porque está fuera del alcance (el rescate usa su propio conteo).
  5. `herramientas/evaluar-lectura.ts` construye `ExtraccionOpenAiAdapter` por su cuenta; no llama a `rescatar`, pero
     cualquier herramienta futura que lo haga se saltaría las compuertas. La prueba estructural lo detecta en `src/`.

**Procedencia y decisión (subfase 1.6A):** el motor de decisión automática (§7.36) lee la procedencia de cada dato crítico
de `rescateIa.fuentesFinales` (o de `campo.fuente`). Un dato `ia_rescate` nunca sostiene una devolución automática y, para
aprobar, debe estar corroborado por una fuente oficial. La confianza que declara el modelo no es autoridad.

### 7.36 Motor de decisión documental automática (subfase 1.6A)

**Objetivo:** que las personas revisen solo lo ambiguo. Cada documento prioritario (certificado de EPS, RUT natural y
jurídico, Cámara de Comercio y certificado de ARL) termina en UNO de tres resultados:

| Resultado | Estado del documento | Qué significa |
|---|---|---|
| Autoaprobación | `auto_aprobado` | Todo lo crítico se cumple con fuentes de autoridad suficiente. |
| Autodevolución | `auto_devuelto` (nuevo) | Hecho objetivo y confiable: documento de otro tipo o incumplimiento. El estudiante carga una nueva versión. |
| Revisión | `en_revision` | Todo lo demás. Decide una persona. |

- **No hay rechazo automático.** `rechazado` es siempre una decisión humana; el motor no tiene forma de producirlo.
- **La IA solo lee.** OpenAI no decide, no prueba autenticidad y no confirma afiliación. Una devolución apoyada en un dato
  `ia_rescate` (o en una lectura sin fuente) se convierte en revisión, por una guarda común (`consolidarDecision`).
- **Documento incorrecto antes de la IA.** El clasificador local detecta el tipo antes del rescate. El pipeline no envía a
  un proveedor externo un documento que ya sabe que es de otro tipo, y `no_determinable` va a revisión: no se devuelve un
  documento por no poder leerlo.
- **Arquitectura.** Las políticas viven en el dominio (`politicas-decision-documental.domain-service.ts`) y reciben los
  HECHOS que ya calculó cada motor especializado: validación EPS, validación empresarial de RUT y Cámara, y lectura local.
  No los recalculan ni los sustituyen; parten de `evaluarCandidatoAutoaprobacion`, `recomendacionRut` y
  `recomendacionCamara`. El caso de uso `DecisionAutomaticaDocumentalUseCase` se ejecuta al final de `procesar-trabajo`
  (después de los motores) y, para EPS, también al terminar el procesamiento de la evidencia ADRES. El acta de inicio
  tiene su política reservada (`'acta'`), pero no se implementa en 1.6A.
- **Por qué un estado nuevo y no `devuelto`:** `devuelto` es una decisión humana (`decidido_por`, terminal, atribuida a
  un actor). `auto_devuelto` no tiene actor, no está en `ESTADOS_DECIDIDOS`, abre subsanación y permite una nueva versión,
  como `ilegible`. La migración `1756000029000-DocumentoAutoDevuelto` solo amplía `ck_documentos_estado`; su reversión se
  niega si hay filas `auto_devuelto`. Las validaciones de cada motor no cambian: el estado del documento es la única marca
  de la decisión automática. Así se evita relajar `ck_veps_candidatura`, que exige `autenticidad = 'verificada'` para
  `aprobado_automatico`.

**Reglas por tipo** (propuestas; los interruptores y la guarda de IA se aplican después):

- **EPS.**
  - Documento incorrecto (desprendible de nómina, PILA, ARL, certificación laboral, tributario…) → autodevolución.
  - No determinable o procesamiento incompleto → revisión.
  - Afiliación INACTIVA confirmada por verificador o ADRES → autodevolución.
  - Vencido con fecha de texto nativo o QR → autodevolución; con fecha por OCR o IA → revisión.
  - Documento de identidad de otra persona leído por texto nativo, QR o fuente oficial → autodevolución; leído por OCR o
    IA → revisión. Un nombre distinto → siempre revisión.
  - Aprobación: procesado, coincidencia, vigente con fecha de fuente confiable (nunca solo IA), sin críticas y afiliación
    ACTIVA por una de dos rutas: QR o verificador oficial (no exige ADRES), o ADRES.
  - Identidad leída por IA: solo vale si una fuente oficial contrastó a la persona.
- **RUT.**
  - Base `recomendacionRut`: documento incorrecto o Cámara → autodevolución; variante natural/jurídica distinta con
    lectura segura → autodevolución.
  - NIT/DV inválido (`dv_no_coincide`, `nit_invalido`) leído en texto nativo y sin lectura dudosa → autodevolución.
  - Discrepancia, lectura dudosa o información insuficiente → revisión.
  - Aprobación: consistente, NIT y DV confiables, sin críticas.
  - No se impone «año en curso»: esa regla vive solo en el flujo ARL/CUNbre.
- **Cámara de Comercio.**
  - Base `recomendacionCamara`: documento incorrecto, RUT o persona distinta con lectura segura → autodevolución.
  - Matrícula cancelada, representante distinto, discrepancia, ambigüedad → revisión.
  - Aprobación = «documentalmente consistente según los controles disponibles»: sin RUES, `verificacionOficial: false` y
    motivo `sin_verificacion_rues`. No hay política de antigüedad del certificado y no se inventa una.
- **ARL.**
  - Clasificador local nuevo (`clasificacion-documental-arl.domain-service.ts`) sobre el texto NATIVO del PDF, sin OCR ni
    proveedor externo: `certificado_arl_probable`, `documento_incorrecto` (EPS, nómina, PILA, RUT, Cámara, laboral,
    contrato) o `no_determinable`.
  - Aprobación: probable; documento del estudiante y NIT de la empresa (de SIPRA) PRESENTES en el texto; ARL reconocida;
    fecha de afiliación leída localmente y no posterior al inicio de la práctica.
  - Sin fuente oficial: `verificacionOficial: false`. Un PDF escaneado (sin texto nativo) va a revisión.
- **Pipeline (endurecido al cierre de 1.6A):** `TIPOS_CON_DECISION_ESPECIALIZADA` (EPS, RUT natural y jurídico, Cámara y
  ARL) vive junto a `TipoDocumento`, y `permiteAutoAprobacionDelPipeline` devuelve `false` para todos ellos. El pipeline
  genérico NUNCA los aprueba por la banda verde, con o sin motor: no hay ningún condicional por interruptor. Con el motor
  apagado quedan en revisión; solo la política especializada puede autoaprobarlos. El acta conserva su política. Cambio
  de comportamiento: antes, un certificado de ARL con banda verde quedaba `auto_aprobado`; ahora queda en revisión. Lo
  marca la bandera informativa `C3_DECISION_POR_MOTOR_ESPECIALIZADO`.
- **Clasificador de EPS ampliado:** reconoce por señales combinadas el desprendible de nómina, la PILA, el certificado de
  ARL y la certificación laboral (`subtipoIncorrecto` interno, no son tipos del sistema). Las familias nuevas solo se
  evalúan cuando el documento no es un certificado probable. Corrige además un defecto anterior: un certificado de ARL
  pasaba como `certificado_eps_probable`. Ahora exige las señales propias de salud (régimen, tipo de afiliado, plan de
  beneficios, entidad promotora).

**Interruptores** (todos `false` de fábrica):
- `AUTO_DECISION_DOCUMENTAL_HABILITADA` (general);
- `AUTO_APROBACION_EPS`, `AUTO_APROBACION_RUT`, `AUTO_APROBACION_CAMARA` y `AUTO_APROBACION_ARL`;
- `AUTO_DEVOLUCION_DOCUMENTO_INCORRECTO` y `AUTO_DEVOLUCION_INCUMPLIMIENTO`.

Reglas de arranque:
- un interruptor específico sin el general → fallo;
- cualquiera encendido fuera de `dev` → fallo (en esta fase no hay excepción para qa, pre ni prod);
- el motor exige además `SIPRA_AMBIENTE === 'dev'` exacto en tiempo de ejecución.

`EPS_AUTOAPROBACION_HABILITADA` no se reutiliza y sigue impidiendo el arranque: era el interruptor de una autoaprobación
de EPS que nunca existió. **Nota:** CLAUDE.md declara «La autoaprobación NO existe». Este mecanismo, apagado de fábrica y
solo en `dev`, cambia esa premisa cuando se encienda; actualizar CLAUDE.md es decisión del propietario.

**Resolución automática ≠ decisión humana (cierre de 1.6A):** `ESTADOS_RESUELTOS_AUTOMATICAMENTE` = `auto_aprobado` y
`auto_devuelto`, un concepto distinto de `ESTADOS_DECIDIDOS` (que sigue significando solo «decisión humana»).
- `auto_devuelto` no lleva actor, el pipeline no lo reprocesa (solo toma `recibido`), abre subsanación y el estudiante carga
  una NUEVA versión; la versión anterior queda histórica.
- `Documento.bloqueaDecisionOrdinaria`: `aprobar`, `devolver` y `rechazar` (el flujo humano ordinario, también el de las
  Mesas de RUT, Cámara y Acta, que pasan por la entidad) lanzan `DocumentoResueltoAutomaticamenteError` (HTTP 409):
  siempre en `auto_devuelto`, y en `auto_aprobado` cuando el tipo es especializado.
- El `auto_aprobado` GENÉRICO del pipeline (p. ej. una cédula por banda verde) conserva su mecanismo de reversión, que ya
  existía y está probado: una persona puede revertirlo con la decisión ordinaria.
- No existe todavía un «override» de una resolución automática: si se necesita, deberá ser una acción explícita y auditada.

**Consistencia con las validaciones auxiliares:** las validaciones de EPS, RUT y Cámara conservan su estado interno
(`pendiente`, `candidato` o `revision`) como evidencia histórica. Operativamente manda el documento:
- la cola, el «tomar siguiente» y los KPI de EPS solo ven documentos `recibido`, `analizando` o `en_revision`;
- la bandeja y la supervisión de RUT y Cámara excluyen los documentos auto-resueltos sin decisión humana;
- reservar un caso (EPS `reservar`, RUT y Cámara `tomar`) se rechaza con 409;
- el estudiante ve «Aprobado» («Documento validado automáticamente») o «Necesita corrección», con opción de reenviar;
- el avance cuenta `auto_aprobado` como aprobado, y `auto_devuelto` ni como aprobado ni como rechazo (exige reenvío);
- la solicitud de ARL marca el soporte `auto_devuelto` como «Devuelto automáticamente: el estudiante debe cargar una
  nueva versión».

**Respeto a las personas e idempotencia:**
- solo actúa sobre `en_revision`;
- nunca sobre una validación decidida por una persona ni sobre un caso reservado por un funcionario;
- la escritura es condicional (`guardarSiEstado`): si otra decisión llegó en medio, la suya manda y no se audita lo que no
  se aplicó;
- nunca lanza.

Las colas de RUT y Cámara excluyen los documentos auto-decididos sin decisión humana; la de EPS ya filtraba por el estado
del documento.

**Auditoría:** acción `decision_automatica_documento`, una entrada por decisión, con:
- `documentoId`, tipo, resultado (`auto_aprobado` | `auto_devuelto` | `revision`) y resultado propuesto;
- política y motivos (códigos);
- si hubo rescate IA y si hubo verificación oficial;
- fuentes críticas (nombres y fuentes, sin valores);
- en una devolución, el tipo y el mensaje genérico al estudiante.

Sin datos personales ni valores.

**Mensajes al estudiante** (genéricos, sin puntajes, banderas, razonamiento de IA ni valores):
- «Documento validado automáticamente.»
- «Este archivo no corresponde al … Cargue el … correcto.»
- «El certificado está fuera de la vigencia permitida. Cargue uno actualizado.»

**Riesgos residuales:**
- **RUES** no está integrado: una Cámara aprobada es consistente, no verificada.
- **ADRES** es asistido: la ruta sin QR de EPS depende de que una persona cargue la evidencia ADRES.
- **ARL** no tiene verificación oficial, y un PDF escaneado no se clasifica (va a revisión).
- **Clasificadores:** se basan en señales y pueden fallar ante formatos nuevos. Por eso la devolución exige
  clasificación inequívoca y la ambigüedad va a revisión; conviene calibrarlos con documentos reales anonimizados antes
  de encender la autodevolución fuera de `dev`.
- **Mesas:** la presentación de la procedencia (`ia_rescate`) y de las decisiones automáticas en las Mesas es la subfase
  1.6B.

### 7.37 Evaluación documental S3 (contingencia del SGP) · capa de acceso SOLO LECTURA

Los documentos que el SGP (la plataforma anterior) guardó viven en S3. SIPRA los lee **sin escribir jamás en S3**.

- **Alcance:** bucket `new-docs-practicas`, región `us-east-1`, prefijo `docs/`. `old-docs-practicas` no está integrado:
  la configuración solo admite `new-docs-practicas` (`BUCKETS_CONTINGENCIA_S3`).
- **Puerto** `LectorContingenciaS3Port` (`domain/ports/out/lector-contingencia-s3.port.ts`): `listar`, `metadatos`,
  `existe` y `abrir`. No declara ninguna operación de escritura.
  - `listar` admite `token` (paginación real) y `desdeClave` (StartAfter, respaldo de reanudación).
  - `existe` distingue *existe*, *no existe* (404), *acceso denegado* (403) y *error AWS*. La falta de credenciales se
    propaga como error y nunca se confunde con «no existe».
- **Adaptador** `LectorContingenciaS3Adapter` (AWS SDK v3, `@aws-sdk/client-s3`). El SDK se carga diferido, solo si la
  contingencia está habilitada. El cliente se envuelve en `ClienteS3SoloLectura`, que acepta únicamente `ListObjectsV2`,
  `HeadObject` y `GetObject`, tanto en tipos como en ejecución. Una prueba recorre los archivos de la integración buscando
  comandos de escritura y debe encontrar cero.
- **Prefijo, defensa en profundidad:** además de la política IAM, la aplicación rechaza antes de llamar a AWS toda key
  que no empiece exactamente por `docs/`, o que contenga `.`/`..`, `//` o caracteres de control. Las keys se usan tal como
  las devuelve S3 (Unicode NFC/NFD, tildes, ñ, espacios): nunca se normalizan ni se reconstruyen.
- **Lectura** por streaming, con un límite doble (`S3_CONTINGENCIA_MAX_OBJECT_MB`, 50 de fábrica): se rechaza antes de
  leer si el tamaño declarado lo supera, y se corta el flujo si entrega más bytes. Nada se escribe a disco.
- **Credenciales:** cadena estándar del SDK. En local, un perfil de solo lectura (`AWS_PROFILE=sipra-historico-read`);
  al desplegar, un rol IAM. No hay llaves en el código, en `.env.example` ni en la base. El perfil local actual usa llaves
  de larga duración: conviene migrarlo a IAM Identity Center o a un rol asumido.
- **Logs:** operación, bucket, hash SHA-256 de la key (16 hex), bytes, duración, resultado y código AWS. Nunca la key, el
  mensaje de error de AWS ni el contenido.
- **Configuración:** `AWS_S3_CONTINGENCIA_ENABLED` (apagada de fábrica), `AWS_S3_REGION`, `AWS_S3_NEW_BUCKET`,
  `AWS_S3_NEW_PREFIX`, `S3_CONTINGENCIA_MAX_OBJECT_MB` y `S3_CONTINGENCIA_MAX_KEYS`. Si se habilita sin región válida o
  con un prefijo inválido, la API no arranca.
- **Smoke real opcional:** `AWS_S3_CONTINGENCIA_LIVE_TEST=true npm run s3:contingencia:smoke`. Lista 3 objetos, lee 1 KiB
  en memoria y comprueba que ETag, tamaño y fecha no cambiaron.

### 7.38 Evaluación documental S3 · carpeta → práctica → estudiante → identidad → documento

Pipeline único de **evaluación** (sustituye al «inventario» de la 0.60.0). Fuente principal: el propio bucket. El Excel
SGP no se usa: no es requisito, no es fuente y su ausencia no afecta nada.

**Flujo:** S3 → carpeta/práctica → estudiante → identidad → documento → evaluación → datos estructurados.

**Relación demostrada: carpeta = MD5(source_record_id).** El nombre de `docs/<carpeta>/` es el MD5 en hexadecimal del id
de práctica del SGP (la columna «#» de la exportación, que el histórico guarda como `source_record_id`).
- Pruebas: 632 de 632 carpetas, sin colisiones. MD5, SHA-1 y SHA-256 de la cédula dieron 0 coincidencias.
- **Una carpeta es una práctica**: un estudiante con dos prácticas tiene dos carpetas.
- La función `carpetaDeSourceRecordId` está probada. La búsqueda inversa calcula el MD5 de las prácticas **existentes** del
  serving publicado (`practicasSgpPorMd5`); no hay fuerza bruta.
- Vínculo (`decidirVinculo`, método `md5_source_record_id`, confianza `exact`):
  - `exact`: una práctica con estudiante;
  - `practica_no_disponible`: MD5 válido sin práctica en el histórico, por ejemplo posterior al corte. Se conserva y se
    resolverá en cuanto se publique un histórico nuevo, porque la etapa 3 relee el serving;
  - `unmatched`: el nombre no es un MD5;
  - `ambiguous`: más de una práctica con ese MD5.

**Etapas** (cada paso es una página de S3, un lote de documentos o un lote de carpetas, y se confirma en una transacción
corta junto con su punto de control):

1. **Descubriendo documentos.** Recorre `ListObjectsV2` de `docs/` sin descargar nada. Da el total real de objetos,
   bytes, carpetas y páginas. La barra es indeterminada, con contador, objetos/segundo y tiempo.
2. **Evaluando documentos.** Dos fases:
   - **Registro, niveles 1 y 2:** metadata (key exacta, hash, extensión, tamaño, ETag, fecha), clasificación por nombre y
     vínculo de la carpeta.
   - **Cola de contenido, nivel 3:** GetObject bajo demanda (en memoria, nunca a disco), SHA-256 del contenido, formato
     real por firma de bytes y lectura local:
     - PDF: texto nativo con pdf.js; si no hay texto útil, OCR con Tesseract de las primeras `CONTINGENCIA_S3_OCR_MAX_PAGINAS`
       páginas;
     - PNG y JPEG: OCR;
     - DOCX, XLSX y PPTX: XML del paquete;
     - DOC, XLS y PPT binarios, y GIF, TIFF, WEBP y BMP: `no_soportado` (no hay lector local seguro);
     - vacíos: `ilegible`.

     Después se clasifica por contenido, con los clasificadores EPS y ARL de SIPRA más reglas propias. El contenido manda
     sobre el nombre, pero nunca lo empeora.
   - **Prioridad de la cola:** identidad primero (EPS, ARL, contrato, certificado laboral, acta, documentos
     institucionales y el resto). Todos los documentos terminan evaluados.
   - **Porcentaje real:** documentos evaluados / total descubierto.
3. **Resolviendo estudiantes y prácticas.** Relee el serving y revalida los vínculos. Recalcula la identidad de cada
   carpeta y la consolida por estudiante:
   - cédulas exactas distintas para un mismo `student_key` → todas ambiguas;
   - una carpeta sin identidad hereda la cédula exacta de otra práctica del mismo estudiante. Si la carpeta es ambigua por
     documentos con varias personas, hereda solo si esa cédula aparece en sus propios documentos.
4. **Consolidando resultados.** Documento → práctica (`exact` solo a través de una carpeta exacta) y conteos. Solo tras una
   evaluación **completa**, marca `no_observado` lo que ya no aparece; nunca borra.

**Definición de completado** (barrera en el código):
- La ejecución solo pasa a `completado` si **todos** los objetos descubiertos están en un estado terminal: `evaluado`,
  `ilegible`, `no_soportado` o `error` (= error **definitivo**, rotulado así en la UI).
- Si al consolidar queda alguno sin estado terminal, la ejecución vuelve a «Evaluando».
- Los errores recuperables del lector local o de la lectura de S3 se reintentan hasta 3 veces (`MAX_INTENTOS_DOCUMENTO`)
  antes de ser definitivos. Las fallas de acceso a S3 (red, credenciales, permisos) no consumen intentos: los documentos
  vuelven a la cola y la ejecución se reanuda sola.
- Lo evaluado con un evaluador anterior (`datos.version` ≠ `VERSION_EVALUADOR`), o los DOC/XLS/PPT que antes no tenían
  lector, se vuelve a evaluar antes de cerrar la etapa.

**DOC/XLS/PPT binarios** (`ole_texto`, migración `1756000032000`): extracción **segura** por bytes. Busca secuencias
legibles en UTF-16LE y en 8 bits, sin interpretar la estructura OLE ni ejecutar macros. La calidad es baja, pero basta para
clasificar y extraer identificaciones y fechas.

**Datos por tipo** (`extraerDatosPorTipo`, versión `evaluacion/3`). Lo que no aparece queda `null`; nunca se inventa.

| Ámbito | Datos |
|---|---|
| Común | periodo, modalidad, empresa, fechas |
| EPS | régimen, estado, tipo de afiliado, fecha |
| ARL | clase de riesgo, estado, fecha |
| Contratos | tipo, inicio, finalización |
| Certificados laborales | cargo, desde, hasta, «con funciones» (sin copiar el texto de las funciones) |
| Planes de mejoramiento | tipo, estado, presencia de seguimiento y de documento final |
| Seguimientos | etapa, fecha, indicadores |
| Evaluación de desempeño | etapa, fecha, resultado numérico |

La razón social de una persona natural (sin sigla societaria) y los NIT van cifrados, nunca en claro.

**Resiliencia del trabajador.** El ciclo de la CLI nunca termina por un error. Ante una caída de PostgreSQL, de la red o de
AWS reintenta con espera creciente, hasta 5 minutos. Tras reiniciar el PC, se ejecuta
`C:\app_sipra_2\contingencia_s3\reanudar-evaluacion.cmd` (`trabajar`), que continúa la misma ejecución desde su punto de
control sin reprocesar lo terminal. El registro va a `C:\app_sipra_2\contingencia_s3\logs\` y no contiene PII.

**Estado de cada documento** (`estado_proceso`, separado de `tipo_documental`): descubierto, metadata_ok,
clasificado_nombre, pendiente_contenido, leyendo, texto_extraido, ocr, evaluado, no_soportado, ilegible y error.
- Ningún objeto desaparece. El catálogo `cat_tipos_documentales` (28 tipos, con `otro` y `no_determinado`) incluye los
  documentos que SIPRA no modela (planes de mejoramiento, evaluaciones de desempeño, seguimientos, manuales, finalización…).
- Estos documentos viven en `contingencia_s3`. No entran a `public.documentos` hasta que se decida qué parte pasa al
  expediente formal.

**Datos estructurados y PII.** No se guarda el texto, solo:
- `datos` (no personal): EPS, ARL, fechas, indicadores, número de identificaciones y de NIT, resultado de los
  clasificadores y motivo de lectura;
- `pii_cifrada` (AES-256-GCM): identificaciones encontradas, nombre del titular y NIT;
- `identificaciones_hmac`: HMAC-SHA256 de cada número, para comparar y buscar sin descifrar.

**Identificación.**
- Solo cuentan números **etiquetados** («C.C.», «cédula de ciudadanía», «identificado con…», «documento de identidad»),
  normalizados con `normalizarDocumento` de SIPRA y razonables (6 a 10 dígitos, sin cero inicial, no repetidos). Un NIT
  nunca es una cédula y un número suelto no cuenta.
- En los certificados de EPS se usa el campo «afiliado» del extractor de SIPRA.
- Los certificados EPS y ARL de una sola persona son evidencia de **titular**. Un documento con varias identificaciones
  (por ejemplo, un contrato con el representante legal) se marca `multiple`.

**Regla de confianza** (`decidirIdentidad`; no adivina):

| Resultado | Cuándo |
|---|---|
| `exact` | El mismo número en dos o más documentos **independientes** (contenido distinto, por SHA-256; dos copias del mismo archivo no cuentan) y sin otro titular distinto. |
| `probable` | Una sola fuente confiable y sin contradicción. |
| `ambiguous` | Titulares distintos (por ejemplo, el estudiante figura como beneficiario en la EPS de otra persona), empate entre números o solo documentos con varias personas. |
| `unmatched` | Ninguna identificación utilizable. |

Se revisó si existía una fuente institucional de cédula para las prácticas SGP y no la hay:
- `public.usuarios.documento` solo cubre la operación actual;
- el histórico guarda únicamente `student_key`, y la clave HMAC `v1` con que se calculó no está disponible localmente.

Si esa clave aparece, el camino institucional (`identidad_metodo = fuente_institucional`) tendría prioridad.

**Persistencia segura de la cédula.** SIPRA no tenía un servicio de cifrado de PII, así que `CifradorPiiS3` se creó dentro
del módulo:
- AES-256-GCM con IV aleatorio y AAD fija;
- subclaves HKDF para cifrar y para el HMAC;
- clave de entorno **separada** `CONTINGENCIA_S3_CLAVE_PII` (32 bytes en base64; en GCP, Secret Manager; en local, el
  `.env`, que está fuera de Git).

En la carpeta se guardan `cedula_cifrada`, `cedula_hmac`, `nombre_cifrado`, `identidad_estado`/`metodo`/`evidencia` (solo
códigos) e `identidad_objetos` (IDs internos de los documentos de evidencia). Un `CHECK` impide guardar cédula salvo en
`exact` o `probable`.

En la UI la cédula aparece **enmascarada** (`••••••0101`), como en las mesas. «Ver cédula»
(`POST …/carpetas/:id/identidad`) la descifra y deja en la auditoría inmutable `cedula_contingencia_consultada`, sin el
valor. La búsqueda por cédula va por `POST` y compara por HMAC.

**La clave PII también la necesita la API.** El Job cifra y la API descifra para consultar, con la MISMA clave: el mismo
secreto `sipra-contingencia-s3-pii`, versión `latest` (las llaves se derivan por HKDF; otra clave hace fallar la
autenticación GCM). La API la recibe aunque tenga `AWS_S3_CONTINGENCIA_ENABLED=false` y ninguna llave AWS: solo sirve para
descifrar en la consulta. La etapa `api` de `infra/gcp/desplegar-local.cmd` la monta y comprueba que exista;
`--set-secrets` reemplaza el conjunto completo, así que omitirla la quita en cada despliegue. Comportamiento:
- **Sin clave:** el listado y el detalle devuelven `cedula: null` y `configuracion.cedulasDisponibles=false`. La pantalla
  muestra un aviso y «sin clave» en la columna, en lugar de «—», que se reserva para «la carpeta no tiene cédula». La
  consulta individual y la búsqueda por documento responden 503 (`sin_clave_pii`). Al arrancar, la API registra
  `cedulas_no_disponibles` (solo el nombre de la variable).
- **Clave incorrecta:** el descifrado ya no falla en silencio. Se registra un aviso por consulta,
  `pii_descifrado_fallido contexto=listado|detalle|consulta_individual fallidos=N total=M`, solo con códigos y conteos:
  nunca cédulas, nombres, claves ni bytes cifrados. La consulta individual responde 503 (`pii_no_descifrable`) sin el
  error crudo del cifrado, y no se audita porque no entrega ningún valor.
- **Permisos:** todas las rutas de la contingencia exigen el rol administrador. La auditoría de «Ver cédula» registra
  `{estado, disponible}`, nunca el valor.

**Trabajador y reanudación.** El trabajo largo lo hace la CLI `npm run s3:evaluacion` (o la API en dev con
`CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO`, que en pre y prod está prohibido), con un arriendo en la base de 120 s que se
renueva en cada paso.
- Al tomar el arriendo, los documentos que quedaron «leyendo» vuelven a la cola.
- Ante una falla de S3 o de red, los documentos afectados vuelven a la cola y la ejecución pasa a `error`. El trabajador
  la reanuda solo, con espera creciente (1, 2, 4 y 8 minutos, hasta 10).
- Pausar y cancelar se aplican entre lotes, y nada se borra.
- Si se reinicia el PC: `npm run s3:evaluacion -- trabajar` continúa desde el último punto de control.
- Para la nube existe el trabajador compilado `dist/trabajador-evaluacion-s3.js` (§7.40): mismo trabajo, apto para un
  Cloud Run Job. Está preparado y probado localmente, pero aún no está desplegado.
- «Reintentar errores» reencola solo los documentos fallidos y, si hace falta, reabre la ejecución.
- Hay idempotencia por key; un documento ya evaluado con el mismo ETag no se vuelve a leer.

**Concurrencia y memoria:**
- `CONTINGENCIA_S3_CONCURRENCIA`: documentos en paralelo, 4 de fábrica;
- `CONTINGENCIA_S3_OCR_CONCURRENCIA`: OCR en paralelo, 2;
- `CONTINGENCIA_S3_OCR_MAX_PAGINAS`: páginas con OCR por documento, 2;
- con RSS por encima de `CONTINGENCIA_S3_MEMORIA_MAX_MB` (1536) la concurrencia baja a 1;
- objetos de más de `S3_CONTINGENCIA_MAX_OBJECT_MB` (50) quedan `no_soportado` sin leerse.

**Métricas reales por ejecución:**
- llamadas ListObjectsV2, HeadObject y GetObject;
- bytes leídos de S3;
- documentos con texto nativo, con OCR, no soportados, ilegibles y con error;
- errores de AWS;
- duración media;
- documentos y carpetas por minuto.

No se estima el costo económico sin tarifas: la transferencia de salida de GetObject es proporcional al volumen leído.

**API** `/api/v1/contingencia-s3/evaluacion`, solo `administrador` (rótulo «Administrador institucional»):
- estado;
- `POST ejecuciones`: completa con «EVALUAR TODO», o prueba de 1 a 1000 carpetas;
- `pausar`, `reanudar`, `cancelar` y `reintentar-errores`;
- carpetas (filtros por práctica, identidad, identificador y errores) y `buscar-por-documento`;
- detalle, `identidad` (auditada) y objetos.

Las acciones quedan auditadas (`evaluacion_s3_*`).

**Pantalla Gestión → «Evaluación documental S3»** (ruta existente `/gestion/inventario-s3`). El menú y el guard usan la
misma regla: `ROLES_EVALUACION_S3 = ['administrador']`, y la matriz menú↔guard de las pruebas lo verifica. Muestra resumen,
barra real, métricas y controles (iniciar, pausar, reanudar, cancelar y reintentar errores), las carpetas con búsqueda y
filtros, y el detalle con todos sus documentos. Consulta el estado cada 2,5 s; el navegador no es necesario para que el
trabajo avance.

**Pruebas:**
- `evaluacion-s3.spec.ts`;
- `npm run test:pg:evaluacion-s3`: 30 comprobaciones sobre PostgreSQL efímero, que cubren migración y reversión,
  privilegios, pausa, caída con documentos «leyendo», falla de red de S3, reanudación, 100 %, métricas, reglas de
  identidad, herencia entre prácticas, ninguna cédula ni texto en claro en la base, enmascarado, búsqueda por HMAC,
  reintento de errores, re-evaluación sin GetObject y que nada fuera de `contingencia_s3` cambie;
- prueba real de 5 carpetas (52 documentos, 14 con OCR, 0 errores, 64 s; identidades: 2 exactas, 1 probable y 2 ambiguas
  por contradicción real).

### 7.39 Evaluación documental S3 · VALIDACIÓN institucional de documentos históricos

**Procesar no es validar.** El **procesamiento** responde «¿pudimos leer y entender el documento?»; sus estados son
pendiente_contenido, leyendo, procesado (método texto nativo, OCR, DOCX…), ilegible, no_soportado y error definitivo.
La **validación** responde «¿cumple las reglas institucionales de SIPRA?»; sus estados son pendiente, cumple, no_cumple,
requiere_revision, no_aplica, no_evaluable y error. Un documento leído no es, por eso, un documento válido. La
migración `1756000033000` renombró `evaluado` a `procesado` y agregó la validación.

**Reglas reutilizadas** (auditoría del código; no se crearon criterios nuevos):

| Tipo | Validador o regla de SIPRA | Reglas aplicadas |
|---|---|---|
| EPS | `clasificarDocumentoEps`; `normalizarEstadoReportado`; `evaluarVigenciaCertificado` (comparacion-eps) con el parámetro `arl.dias_vigencia_eps` = 30; `decidirEps` (1.6A) para la verificación oficial | tipo, identidad, estado reportado ACTIVO, vigencia de 30 días, EPS, régimen, y afiliación verificada oficialmente (QR o ADRES: siempre no evaluable en el histórico) |
| ARL | `clasificarDocumentoArl`; `analizarCertificadoArl`; lógica de `decidirArl` (1.6A); catálogo: «la cobertura debe iniciar antes del inicio de la práctica» | tipo, identidad, ARL reconocida, cobertura no posterior al inicio, empresa (no aplica: el histórico no conserva el NIT) |
| RUT | `vigenciaRut` (vigencia indefinida) | tipo de persona, NIT presente, vigencia (no aplica), coherencia con la empresa (no evaluable) |
| Cámara | `estadoRegistralDesdeEtiqueta`; `POLITICA_CAMARA_POR_DEFECTO` (sin antigüedad máxima) | tipo, estado registral (solo con etiqueta explícita), NIT, antigüedad (no aplica) |
| Contrato laboral | catálogo: «la vigencia cubre la duración del periodo de práctica» | identidad, cubre el periodo, firmas y membrete (no evaluable: criterio visual) |
| Contrato de aprendizaje | catálogo: «fechas coherentes con las registradas» | identidad, fechas coherentes, firmas (no evaluable) |
| Certificado laboral (con funciones) | catálogo: identifica al estudiante, cargo y funciones, 30 días | identidad, cargo, funciones, vigencia de 30 días |
| Acta de inicio | catálogo: «fechas dentro del periodo»; `planificarDecisionActa` es de decisión humana y no se reutiliza | identidad, fechas dentro del periodo, firmas (no evaluable) |
| Documento de identidad | catálogo: «corresponde al estudiante» | identidad |
| Planes de mejoramiento, seguimientos, evaluaciones, manuales y otros | sin regla institucional formal | `no_aplica`; se conservan la clasificación, los datos y los vínculos |

**Vigencia histórica.**
- La regla institucional es `evaluarVigenciaCertificado(fechaExpedicion, ahora, diasVigencia)`: un máximo de 30 días entre
  la expedición y la fecha de referencia (`arl.dias_vigencia_eps`; para el certificado laboral con funciones, el catálogo).
  En la operación actual, `ahora` es la fecha actual.
- En el histórico **nunca** se usa la fecha actual. La fecha de referencia es la de la práctica en el SGP: primero
  `fecha_creacion` del registro y, en su defecto, `fecha_inicio` (serving publicado).
- El `LastModified` de S3 no se usa, porque los objetos se migraron en 2026.
- Expedición posterior a la fecha de referencia: `no_evaluable` (se desconoce la fecha real de presentación).
- Sin fecha de referencia o sin fecha de expedición: `no_evaluable`, nunca `no_cumple`.
- La fecha de expedición de la EPS es la del extractor institucional (`extraerCamposEps`) y la de afiliación ARL la de
  `analizarCertificadoArl`. Nunca se toma «la primera fecha del documento»: ese defecto (en `evaluacion/3` y `/4`) se
  corrigió en `evaluacion/5`, con relectura dirigida de las EPS y ARL ya procesadas.

**Identidad.** Cada documento se compara, por HMAC, con la cédula demostrada de la práctica: coincide (cumple),
conflicto (requiere revisión, nunca rechazo) o no evaluable. Es no evaluable cuando la identidad de la práctica no está
demostrada, cuando el documento no trae identificación o cuando la identidad salió de ese mismo documento (sería
circular). Una EPS en la que el afiliado figura como BENEFICIARIO no cuenta como evidencia de titular para la identidad
principal.

**Resultado del documento:**
- `no_cumple`: alguna regla central no se cumple;
- `requiere_revision`: alguna regla central pide revisión;
- `cumple`: todas las reglas centrales se cumplen;
- `no_evaluable`: en los demás casos, o si el documento no pudo procesarse;
- `no_aplica`: el tipo no tiene reglas institucionales.

**Persistencia.** `contingencia_s3.validaciones` guarda un registro por documento y regla: versión (`validacion/1`),
resultado, si es central, fecha de referencia y su fuente, detalle en códigos y valores no personales, y documentos de
evidencia por ID. Las reglas que dejan de aplicar se marcan no vigentes; nada se borra. En `objetos` se guardan
`validacion_estado` y los conteos de reglas cumplidas, incumplidas y en revisión. Ninguna cédula, nombre ni texto.

**Flujo.**
- La validación es incremental: tras cada lote se validan las carpetas tocadas, solo con datos ya persistidos y sin
  descargar.
- La etapa 4, **«Validando reglas institucionales»**, revalida todas las carpetas con la identidad ya consolidada. Las
  etapas quedan: 1 descubriendo, 2 procesando, 3 resolviendo, 4 validando y 5 consolidando.
- **Completado** exige procesamiento terminal **y** validación terminal en todos los documentos (barrera doble).
- `npm run s3:evaluacion -- validar <id>` valida lo ya procesado sin descargar, por ejemplo con la ejecución pausada.

**Alcance.** Es un diagnóstico dentro de `contingencia_s3`. No aprueba ni rechaza documentos actuales, no toca
`public.documentos` ni prácticas, y no crea decisiones humanas.

**UI.** Dos barras: «Procesamiento documental» (procesados / total) y «Validación de reglas institucionales»
(validados / total). Métricas de validación. Por documento: estado de procesamiento, método de lectura, estado de
validación y reglas ✓/✗/?. Al seleccionar un documento se ven sus reglas, con resultado, motivo legible y fecha de
referencia.

### 7.40 Evaluación documental S3 · trabajador compilado para Cloud Run Job

**Estado: soporte para Cloud Run Job preparado y probado localmente; pendiente de migración de datos y despliegue.**
Hoy la ejecución sigue en el PC con la CLI local (§7.38). Nada de esto está desplegado.

**Por qué.** La evaluación dura días y no debe depender de un computador. La CLI local
(`herramientas/evaluacion-s3.ts`) no puede correr en la imagen:
- no se compila a `dist`;
- usa `ts-node`, que no es dependencia de producción;
- lee `.env` del disco;
- solo acepta una base local;
- fuerza `AWS_PROFILE`, y con un perfil declarado el SDK v3 ignora las llaves del entorno.

**Punto de entrada.** `apps/api/src/trabajador-evaluacion-s3.ts` → `dist/trabajador-evaluacion-s3.js`. Es el **mismo
trabajo** que la CLI: mismo caso de uso, adaptadores y trabajador con arriendo. Conserva intactos los puntos de control,
la recuperación y la idempotencia, porque todo el estado vive en `contingencia_s3`.

```
node --max-old-space-size=3072 dist/trabajador-evaluacion-s3.js trabajar
node dist/trabajador-evaluacion-s3.js reanudar <id>     # primer arranque, tras migrar la ejecución pausada
node dist/trabajador-evaluacion-s3.js estado | pausar <id>
```

**Reglas de entrada** (`infrastructure/contingencia-s3/entrada-trabajador-s3.ts`, puras y probadas):
- solo `SIPRA_AMBIENTE=dev`;
- solo `trabajar`, `estado`, `reanudar <id>` y `pausar <id>`:
  - `completo` y `prueba` se rechazan porque crearían una ejecución o repetirían el descubrimiento;
  - `cancelar`, `reintentar` y `validar` quedan en la CLI local;
- configuración solo desde el entorno. `opcionesDataSource()` admite `DB_SOCKET_PATH` y carga un `.env` solo si
  existe; la imagen no lo trae;
- una base que no sea local (socket de Cloud SQL u otro host) exige `CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true`;
- para trabajar exige:
  - `AWS_S3_CONTINGENCIA_ENABLED=true`;
  - `CONTINGENCIA_S3_CLAVE_PII` de 32 bytes, que debe ser **la misma** clave de la base migrada;
  - credenciales no ambiguas: `AWS_PROFILE` junto con `AWS_ACCESS_KEY_ID` o `AWS_SECRET_ACCESS_KEY` no arranca;
- bucket `new-docs-practicas` y prefijo `docs/` fijos;
- **sin `s3:ListBucket`.** No continúa una ejecución cuyo inventario no terminó (`listado_terminado=false`), porque
  exigiría ListObjectsV2. Con el inventario terminado, solo usa GetObject. El usuario IAM de la nube tendrá únicamente
  `s3:GetObject` sobre `new-docs-practicas/docs/*`;
- los mensajes nombran variables, nunca valores. El contenido de S3 vive solo en memoria y nada se escribe a disco.

**Protección por ambiente.** `configuracion.ts` rechaza `AWS_S3_CONTINGENCIA_ENABLED=true` fuera de `dev`. En la nube, la
API corre con `AWS_S3_CONTINGENCIA_ENABLED=false` y `CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO=false`. Así no puede iniciar
evaluaciones ni procesar; pausar y reanudar desde la UI siguen funcionando, porque solo cambian marcas en la base. El
procesamiento vive únicamente en el Job.

**Job previsto (aún no creado):** `sipra-evaluacion-s3-dev`, con la imagen de la API.

| Parámetro | Valor |
|---|---|
| Tareas / paralelismo | 1 / 1 |
| Recursos | 4 vCPU, 4 GiB |
| `--task-timeout` | 24 h |
| `--max-retries` | 5 |
| Conexión | Conector de Cloud SQL |
| Base | Usuario `sipra_app` |
| Secretos | `DB_PASSWORD`, `CONTINGENCIA_S3_CLAVE_PII`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (usuario IAM dedicado, solo lectura) |
| Variables | `SIPRA_AMBIENTE=dev`, `AWS_S3_CONTINGENCIA_ENABLED=true`, `CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true`, `AWS_S3_REGION=us-east-1`, `DOTENV_CONFIG_QUIET=true` y concurrencias |
| `AWS_PROFILE` | Sin definir |
| IA | Ni OpenAI, ni Anthropic, ni rescate, ni decisión automática |

Un timeout, un reintento o una caída retoman desde PostgreSQL. Lo que estaba «leyendo» vuelve a la cola al tomar el
arriendo, y los terminales nunca se repiten.

**Docker.** `.dockerignore` en la raíz. Las imágenes se construyen con el monorepo como contexto, y este queda reducido a
`package*.json`, `apps/api` y `apps/web` (unos 600 archivos y 6 MB). Fuera quedan:
- `.env*`, `.aws`, llaves y credenciales;
- `**/.almacen*` (unos 25 GB de documentos de rendimiento) y `contingencia_s3/`;
- `pilot-data`, `performance` y `graphify-out`;
- volcados, bases temporales, registros y capturas de prueba;
- `node_modules` y `dist`.

La etapa final de la imagen de la API solo copia `dist`, `node_modules` y `package.json`.

**Pruebas locales hechas:**
- `test/trabajador-evaluacion-s3.spec.ts` y la regla nueva en `contingencia-s3.spec.ts`;
- el punto de entrada compilado contra un PostgreSQL **desechable**:
  - roles reales: `sipra_migrator` migra con `dist/migrar.js` y `sipra_app` ejecuta;
  - sin variables AWS y sin `AWS_PROFILE`;
  - una ejecución **sintética** pausada se reanudó, recorrió las etapas, se completó, liberó el arriendo y salió con
    código 0, sin ninguna llamada a S3;
  - `completo`, otro ambiente y una ejecución con inventario sin terminar fueron rechazados;
- el contexto de Docker se simuló con las reglas de `.dockerignore`: ninguna ruta sensible.

**Pendiente (no hecho):**
- construir la imagen con Docker Desktop y probar dentro del contenedor la carga de `@napi-rs/canvas` para Alpine
  (musl), Tesseract y el SDK de S3, y el comando `estado`. Se pospuso porque el PC no tenía memoria libre para Docker
  sin afectar la evaluación en curso;
- migrar el estado local a Cloud SQL (`contingencia_s3` más `historico.serving_*`);
- crear los secretos y el Job, y hacer el traspaso PC → nube.

#### 7.40.1 Rendimiento: instrumentación (P1) y paralelismo real (P2)

**Diagnóstico.** El Job usaba en la práctica UN trabajador Tesseract y UN hilo pdf.js:
- el trabajador construía el lector sin configuración, así que `OcrTesseractMotor` quedaba en 1;
- `CONTINGENCIA_S3_OCR_CONCURRENCIA` solo limitaba un semáforo exterior;
- `PdfTrabajador` serializa todo en un hilo (fila de 1), y al intercalar documentos reabre el PDF.

Subir el semáforo de UN motor no sirve: tesseract.js encola igual, y `setParameters(psm)` + `recognize()` de dos tareas
sobre el mismo trabajador se pisan (una prueba de control lo demuestra).

**P1 · métricas (sin base, sin texto ni PII).**
- Por documento, en memoria: `s3`, `hash`, `lectura`, `pdf_texto`, `render`, `ocr` y `extraccion` (ms), más páginas de
  texto y de OCR, intentos y giros del OCR, formato, método y estado.
- Por lote, una línea `metricas_s3 lote=… total_ms(p50/p95/max/prom)=… <fase>_ms(suma/p50/p95/max)=… paginas_ocr=…
  ocr_intentos=… ocr_rotaciones=… lote_ms=… persistencia_ms=… identidad_validacion_ms=… arriendo_renovaciones=… rss_mb=…`.
- `CONTINGENCIA_S3_METRICAS_DETALLE=true` (por defecto `false`) agrega una línea por documento con el UUID interno.
- Privacidad por construcción (`domain/contingencia-s3/metricas-lectura-s3.ts`): solo números y códigos de una lista
  blanca (`[a-z0-9_]`); cualquier otro valor sale como `otro`. Nunca key, nombre de archivo, texto, cédula, nombre, NIT,
  valores extraídos ni PII cifrada. Una falla de la instrumentación no detiene la evaluación.

**P2 · pools (solo el trabajador S3; la API no cambia).**
- `PoolOcrTesseract` (`CONTINGENCIA_S3_OCR_WORKERS`, 1–4, por defecto 1): motores INDEPENDIENTES, cada uno con su
  trabajador, su modelo, concurrencia 1, su tiempo límite y su recuperación. Una lectura toma un motor libre, corre
  completa en él (variantes y giros) y lo devuelve. Un tiempo agotado destruye y luego recrea solo ese trabajador.
- `PoolPdf` (`CONTINGENCIA_S3_PDF_WORKERS`, 1–4, por defecto 1): `PdfTrabajador` independientes, cada uno con su
  hilo, su fila de 1, su tiempo límite y su cierre. La afinidad es EXCLUSIVA: el evaluador reserva un hilo por documento
  (`conDocumentoPdf`) para el texto y los renders de sus páginas OCR, así que cada PDF se envía y se abre una vez. Ningún
  otro documento usa ese hilo mientras está reservado. El OCR corre después, fuera de la reserva, con el mismo orden y el
  mismo corte ante un fallo que antes (resultado idéntico).
- El tope de 768 MB de V8 por hilo pdf.js no se cambió: con 2 hilos son ≤ 1,5 GB en el peor caso; el RSS observado con
  2×2 fue de ~0,7 GB.
- `cerrar()` termina todos los trabajadores de ambos pools, tolera el error de uno y es idempotente.
- `CONTINGENCIA_S3_FACTOR_LOTE` (1–8, por defecto 2): documentos por lote = concurrencia × factor. No cambia la memoria
  (la concurrencia sigue acotando los documentos en memoria); un lote mayor solo amortigua la barrera del fin de lote.
- Latido del arriendo: mientras un lote de contenido está en curso, `guardar(id, dueño, {})` cada 30 s extiende
  `lease_hasta` (mismo mecanismo, mismo dueño, sin estado ni métricas). Si devuelve `false` (otro proceso es el dueño),
  no se toman más documentos y el lote termina SIN escribir. Lo tomado sigue «leyendo» y lo recupera el dueño vigente.
- Sin cambios: `VERSION_EVALUADOR` (`evaluacion/5`), `llamadasList`, puntos de control, idempotencia, recuperación de
  `leyendo`, cifrado y HMAC, clasificación, reglas EPS/ARL, validación y rescate con IA.

**Benchmark local** (`npm run benchmark:evaluacion-s3 --workspace=@sipra/api`). Caso de uso real, repositorio y S3 en
memoria, sin AWS, GCP ni base. Corpus sintético de 8 tipos × 4 copias (PDF digital, escaneado de 2 páginas, girado 90° y
180°, blanco, JPEG, PNG y corrupto), concurrencia 6, OCR de 2 páginas.

| Configuración | docs/min | factor | p50 ms | p95 ms | RSS máx MB |
|---|---:|---:|---:|---:|---:|
| actual (1 motor, 1 hilo) | 76,3 | 1,00 | 2.497 | 9.160 | 544 |
| pools 1×1 | 72,5 | 0,95 | 2.626 | 8.314 | 488 |
| pools 2×2 | 142,6 | 1,87 | 1.625 | 4.511 | 695 |
| pools 3×2 | 157,5 | 2,06 | 1.289 | 3.583 | 859 |
| pools 2×2, lote × 4 | 151,7 | 1,99 | 2.144 | 4.642 | 785 |

Todas las configuraciones hicieron 56 intentos de OCR sobre 28 páginas, y su resultado funcional es 100 % idéntico al de
`actual`. La máquina de desarrollo (12 CPU lógicas) no es Cloud Run (4 vCPU): las cifras comparan configuraciones entre
sí. En Windows la CPU de Get-Process resultó inconsistente entre corridas, así que no se usa como métrica.

**Configuración objetivo inicial** (sin desplegar): `CONTINGENCIA_S3_CONCURRENCIA=6`, `CONTINGENCIA_S3_OCR_WORKERS=2`,
`CONTINGENCIA_S3_PDF_WORKERS=2`, `CONTINGENCIA_S3_FACTOR_LOTE=2` (×4 tras observar memoria y arriendo en Cloud Run).
Revisar que `CONTINGENCIA_S3_MEMORIA_MAX_MB` no reduzca la concurrencia a 1 con el RSS mayor de los pools.

**Validación en la imagen de la API** (1 de diciembre de 2026, sin publicar ni desplegar):
- Imagen: `docker build --platform linux/amd64 -f apps/api/Dockerfile`, etiqueta local `sipra-api:validacion-p1p2-local`;
  Alpine 3.24.3 (musl), Node v22.23.4.
- Contenedor con `--network none --cpus 4 --memory 4g`, contra `/app/dist` y las dependencias de producción, con
  repositorio y S3 en memoria y corpus sintético.
- Verificado dentro del contenedor:
  - `spa.traineddata.gz` presente; cada uno de los 2 motores del pool OCR arrancó su propio trabajador con el modelo;
  - pdf.js creó 2 hilos y cada PDF se abrió una vez por hilo;
  - `@napi-rs/canvas` carga `skia.linux-x64-musl.node`;
  - al cerrar los pools, los hilos del proceso vuelven de 19 a 15 (los mismos que antes) y el proceso termina solo.
- Benchmark con la configuración objetivo (concurrencia 6, OCR 4, 2 páginas, lote × 2), 32 documentos, 2 rondas:
  - 1×1: 77,0 docs/min, ~1,4 núcleos, RSS máx 342 MB;
  - 2×2: 106,6 docs/min (×1,38), ~2,5 núcleos, RSS máx 504 MB;
  - resultados funcionales idénticos.
- Salida: el único mensaje en stderr es «Estimating resolution as N» de Tesseract (informativo); ningún aviso de pdf.js
  ni de canvas. Ninguna key, nombre de archivo, cédula, nombre, HMAC, SHA-256 ni PII cifrada en stdout ni en stderr.

#### 7.40.2 Rendimiento: OCR adaptativo (P3)

**Motivo.** En Cloud Run (concurrencia 6, pools 2×2, 4 vCPU) el Job sigue en ~13 docs/min y P1 señala al OCR. Hay lotes
con 32 intentos y 12 giros, y un documento llegó a ~114 s de OCR. P3 reduce lecturas inútiles SIN cambiar resultados.

**Lo que mostró el sondeo del corpus sintético** (antes de fijar criterios):
- Tesseract (psm 3) corrige por sí solo uno de los dos giros de 90°. El 90° sale útil en la primera lectura; el 270° se
  resuelve con el giro de 90°. El caso caro es el de 180°: original, mejorada, 90° y 180°, es decir 4 lecturas completas.
- Una página blanca o una fotografía dan 0 caracteres en TODAS las lecturas y giros. Un texto girado, aun de dos líneas
  cortas, da ≥ 24 caracteres (basura) en la orientación incorrecta. Por eso la cantidad de caracteres NO sirve para
  descartar giros, salvo cuando es exactamente cero.
- El sondeo reducido (50 % por dimensión) cuesta ~65 % de una lectura completa en páginas con texto y ~25 % en blancos o
  fotos.

**Algoritmo** (`OcrTesseractMotor.automaticaAdaptativa`, solo el modo `automatica`). Usa los mismos umbrales `util`
(confianza ≥ 70 y ≥ 60 caracteres), la misma imagen por giro (la mejorada girada), los mismos parámetros de lectura y la
misma elección final (`puntaje`):
1. **Orientación preferida del documento.** Si una página anterior se resolvió de forma confiable con un giro ≠ 0°, ese
   giro se lee primero. Si es útil, termina; si no, sigue la estrategia normal sin repetirlo. El contexto se crea por
   documento (`nuevoContextoOcr`) y nunca se comparte. Una página útil en 0° borra la preferencia; una página sin nada
   útil no la cambia.
2. **Original y mejorada**, como siempre; la primera útil termina.
3. **Sondeo de orientación** sobre la mejorada reducida (`FACTOR_SONDEO_ORIENTACION = 0,5`), en el orden histórico
   (90°, 180°, 270°). El primer sondeo útil es el ganador y corta el sondeo.
4. **Sin evidencia** (`CARACTERES_EVIDENCIA_MINIMA = 1`, es decir, ningún carácter en la original, la mejorada NI los tres
   sondeos): blanco o foto, sin giros completos.
5. **Giros completos**: primero el ganador. Si no hay ganador o no resulta útil, los demás por evidencia del sondeo; es el
   respaldo para que ningún giro legible se pierda (por ejemplo, letra pequeña que el sondeo no lee). El primero útil
   termina.

**Configuración.** `CONTINGENCIA_S3_OCR_ADAPTATIVO=true`, por defecto `false`. Solo afecta al trabajador S3; la API no lo
usa. Sin modelo nuevo, sin OSD y sin cambiar resolución, páginas, `VERSION_EVALUADOR` ni reglas.

**Métricas** (P1, solo cantidades), en la línea por lote y en el detalle:
- `ocr_intentos` (lecturas completas);
- `ocr_rotaciones`;
- `ocr_orientacion_reutilizada`;
- `ocr_pruebas_reducidas`;
- `ocr_rotaciones_evitadas`: giros completos que la fase de giros no ejecutó, de los pendientes tras fallar 0° y la
  mejorada.

**Pruebas** (`test/ocr-adaptativo.spec.ts`, Tesseract y pdf.js reales, 23 casos). Escaneado normal, 90°, 180°, 270°,
blanco, foto, texto corto legítimo, dos páginas con el mismo giro, normal + girada, ilegible y corrupto. En todos, estado,
método, páginas, confianza y TEXTO son idénticos al modo histórico, con lecturas completas ≤ las del histórico. Además:
- los tres girados extraen cédula y nombre;
- blanco y foto pasan de 5 a 2 lecturas completas;
- la página 2 reutiliza la orientación;
- la orientación no pasa a otro documento.

**Benchmark** (`COPIAS=4 RONDAS=3 CONFIGS=2x2,p3`). Se agregó 270°: 9 tipos × 4 = 36 documentos, 32 páginas OCR,
promedio de 3 rondas en la máquina de desarrollo:

| Configuración | docs/min | p50 ms | p95 ms | máx ms | RSS máx MB | intentos (por doc) | giros | evitados | sondeos |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| P2 2×2 | 128,5 | 2.299 | 5.711 | 6.026 | 823 | 68 (1,89) | 24 | 0 | 0 |
| P3 2×2 + adaptativo | 134,3 | 2.539 | 5.357 | 5.702 | 799 | 52 (1,44) | 8 | 28 | 24 |

Resultados: lecturas completas −23,5 %, giros completos −66,7 %, docs/min +4,5 % (con dispersión entre rondas), p95
−6,2 % y máximo −5,4 %. Equivalencia funcional del 100 % en las 6 corridas. El tiempo total de OCR baja solo ~2 % porque
los sondeos cuestan. En este corpus los girados son baratos para Tesseract; la ganancia esperada en Cloud Run está en
blancos y fotos (de 5 a 2 lecturas) y en documentos de varias páginas giradas (la página 2 en 1 lectura). Se verifica
con `ocr_rotaciones_evitadas` y `ocr_orientacion_reutilizada` en los logs.

**Validación en la imagen Alpine** (la misma de Cloud Run, `docker run --cpus 4 --memory 4g --network none`, solo `/app/dist`,
repositorio y S3 en memoria). Corpus sintético de 13 tipos × 3 = 39 documentos y 42 páginas con OCR. Incluye 270°, foto,
texto corto legítimo, dos páginas a 180° y normal + 180°. Concurrencia 6, OCR concurrente 4, lote ×2, 3 rondas con
orden alternado:

| Configuración | docs/min | p50 ms | p95 ms | máx ms | RSS máx MB | intentos (por doc) | giros | evitados | sondeos | reutilizada |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| P2 (OCR 2 / PDF 2) | 27,3 | 10.817 | 29.013 | 32.554 | 512 | 120 (3,08) | 54 | 0 | 0 | 0 |
| P3 (OCR 2 / PDF 2 + adaptativo) | 27,7 | 10.497 | 27.086 | 32.337 | 478 | 84 (2,15) | 24 | 42 | 48 | 3 |

En Alpine el ahorro de lecturas es mayor que en la máquina de desarrollo (−30 % y −55,6 % de giros), pero el rendimiento
casi no cambia: ×1,015 docs/min, p95 −6,6 % y tiempo total de OCR −0,7 %. Los sondeos cuestan casi lo mismo que los
giros que evitan, salvo en blancos y fotos. Hay 0 diferencias funcionales en 6 corridas × 39 documentos. Documento a
documento:
- 180° pasa de 4 a 3 lecturas completas (+2 sondeos).
- 270° queda en 3 lecturas completas, pero con 1 sondeo de más.
- Las dos páginas a 180° pasan de 8 a 4 (orientación reutilizada).
- Blanco y foto pasan de 5 a 2.
- El texto corto queda en 5 lecturas, con 3 sondeos de más.

Esa primera medición se hizo con el equipo cargado: corría a la vez otra construcción y todo fue unas 3 veces más
lento. Al día siguiente se repitió con el equipo dedicado, la misma imagen, el mismo corpus y el mismo script, y la
configuración se tomó de `CONTINGENCIA_S3_OCR_ADAPTATIVO=false|true` vía `interpretarEntrada`:

| Configuración | docs/min | p50 ms | p95 ms | máx ms | RSS máx MB | intentos (por doc) | giros | evitados | sondeos | reutilizada |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| P2 | 83,4 | 3.463 | 9.214 | 10.188 | 505 | 120 (3,08) | 54 | 0 | 0 | 0 |
| P3 | 95,0 | 3.258 | 8.059 | 8.881 | 506 | 84 (2,15) | 24 | 42 | 48 | 3 |

Resultado: ×1,139 docs/min, con P3 por encima en las 3 rondas (98,0/79,3, 94,2/83,4 y 92,7/87,4). Además, p95 −12,5 %,
máximo −12,8 % y tiempo total de OCR −10,1 %. Diferencias funcionales por campo: 0 en estado, método, clasificación,
identificadores, datos, titular, PII, páginas, caracteres y confianza.

Conclusión: P3 reduce el trabajo de OCR sin cambiar resultados. La ganancia de rendimiento es moderada y sensible a la
carga del equipo: entre ×1,0 y ×1,14 en este corpus. En el volumen real crece con la proporción de blancos, fotos y
documentos de varias páginas giradas.

**Riesgo conocido.** Una página SIN ninguna lectura útil sigue leyendo todos los giros completos, más 3 sondeos: es más cara
que antes. Ocurre con texto legítimo de menos de 60 caracteres o con una foto con algo de «ruido» reconocido como
caracteres.

#### 7.40.3 Rendimiento: cola continua (P4) y carril lento (P5)

**Motivo.** Con lotes, `pasoContenido` toma concurrencia × factor documentos, espera a que TODOS terminen
(`enParalelo`) y recién entonces persiste, recalcula identidades y valida, con 0 documentos en proceso. Un OCR extremo
(80–140 s en producción) deja ociosos los demás espacios hasta el fin del lote, y el segundo motor OCR con ellos.

**P4 · cola continua** (`CONTINGENCIA_S3_COLA_CONTINUA`, `false` por defecto; con `false` el paso es el de lotes, sin
cambios). Hay hasta `concurrencia` documentos en proceso; cuando uno termina entra el siguiente.
- **Cota de «leyendo».** En proceso + tomados sin empezar + calculados sin persistir ≤ concurrencia × factor, la misma
  cota de un lote. La toma es la misma consulta (`FOR UPDATE SKIP LOCKED`, mismo orden de prioridad); se repone cuando
  quedan menos de la mitad de los espacios en espera.
- **Un ÚNICO escritor por micro-lotes.** Se vacía al juntar K resultados (`CONTINGENCIA_S3_PERSISTIR_CADA`, 6 por
  defecto = la concurrencia) o cuando el resultado más viejo cumple T ms (`CONTINGENCIA_S3_PERSISTIR_MS`, 10 s, muy por
  debajo de los 120 s del arriendo). Nunca hay dos micro-lotes a la vez: `registrarMicroLote` bloquea la fila de la
  ejecución y las identidades se leen y escriben por carpeta. Los demás espacios siguen leyendo mientras se persiste.
- **`registrarMicroLote`.** Resultados, devoluciones y reintentos van en UNA transacción con control de arriendo. Cada
  `UPDATE` exige `estado_proceso = 'leyendo'` y la ejecución; si una fila no cuadra, `RegistroContinuoInconsistente`
  revierte todo, así que un documento nunca se cuenta dos veces. Antes, `devolverACola` y `reencolar` corrían fuera de
  la transacción y sin control de arriendo; con P4 ya no.
- **`recuperarLecturasInterrumpidas` NUNCA corre con documentos en proceso.** El cierre de la cola (`cerrarCola`, la
  misma lógica de siempre) solo llega en un paso cuya primera toma no trae nada.
- **Arriendo.** Usa el mismo latido de 30 s durante todo el paso. Si se pierde, no se toman más documentos, no se
  escribe NADA, se espera a lo que está en proceso y el paso devuelve `detenido`, igual que con lotes.
- **Pausa y cancelación.** Se consultan cada 5 s. Al detectarlas, no se toman más documentos, lo tomado sin empezar
  vuelve a la cola (sin contar el intento), se termina lo que está en proceso, se persiste y el paso siguiente aplica
  la pausa.
- **SIGTERM.** `TrabajadorEvaluacionS3.detener()` avisa al caso de uso (`solicitarDetencion`). El paso deja de tomar
  documentos y hace UN vaciado inmediato de lo ya calculado y de lo tomado sin empezar. Lo que está en proceso queda
  «leyendo» y se recupera al retomar el arriendo. Con lotes, todo lo ya calculado del lote se perdía.
- **S3 no disponible.** No se toman más documentos; el documento vuelve a la cola sin contar el intento; se persiste
  el resto y se lanza el primer error. Es la misma semántica de los lotes y de su reanudación automática.
- **Memoria.** La regla es la misma (RSS > máximo ⇒ 1 documento en proceso), pero se revisa antes de CADA toma.
- **Métricas.** Las líneas `metricas_s3` (ahora por micro-lote) y una nueva `metricas_s3_cola`: `en_proceso`,
  `carril_lento`, `en_espera`, `ocioso_ms`, `promovidos_lentos` y `vaciados`. Solo cantidades y milisegundos.

**P5 · carril lento** (`CONTINGENCIA_S3_CARRIL_LENTO`, `false` por defecto; EXIGE P4, si no, el arranque falla).
- Un documento con más de `CONTINGENCIA_S3_CARRIL_LENTO_MS` en proceso (30 s por defecto) pasa al carril lento, con
  un máximo de `CONTINGENCIA_S3_CARRIL_LENTO_MAX` a la vez (2 por defecto, de 1 a 4), y libera su espacio para otro.
- Nunca se cancela ni cambia su resultado: solo deja de frenar la cola.
- «Leyendo» queda ≤ concurrencia × factor + el máximo del carril. Con memoria reducida no se promueve ninguno.

**Sin cambio funcional.** `VERSION_EVALUADOR` (`evaluacion/5`), el OCR adaptativo, la clasificación, la identidad, la
validación y los resultados no cambian: `evaluarDocumento` es el mismo; solo cambia el orden en que terminan y se
persisten los documentos. No hay migraciones.

**Pruebas** (`test/evaluacion-s3-cola-continua.spec.ts`, 22):
- equivalencia P3 = P4 y P4+P5 = P4, con cada documento contado una vez;
- el documento lento no frena a los demás;
- cotas de proceso y de «leyendo»; un único escritor;
- sin recuperación de «leyendo» con documentos en proceso;
- vaciado por K y por T;
- reversión del micro-lote inconsistente;
- arriendo perdido, SIGTERM, pausa, S3 no disponible, reintentos y memoria;
- máximo de lentos;
- configuración.

**Benchmark en la imagen Alpine de la API.** Fecha: 7 de diciembre de 2026, sin publicar ni desplegar.
- Entorno: `--cpus 4 --memory 4g --network none`, contra `/app/dist`. Repositorio y S3 en memoria, con latencia de base
  SIMULADA (registro 120 ms, toma 15 ms, un supuesto).
- Configuración de las tres variantes: concurrencia 6, OCR 2 / PDF 2, lote ×2 y OCR adaptativo activo. Todo se tomó
  de `interpretarEntrada`.
- Corpus sintético de 14 tipos × 8 = 112 documentos, con 8 OCR EXTREMOS: 2 páginas grandes, densas y giradas 180°,
  de ~21 s solos.
- 3 rondas con el orden rotado. «Estable» = docs/min hasta el 90 % de los documentos, para excluir la cola final de
  cada corrida.

| Config. | docs/min (r1/r2/r3) | prom. | estable | p50 ms | p95 ms | máx ms | núcleos | RSS MB | espacios ociosos | espera de barrera |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| P3 | 31,7 / 36,2 / 40,5 | 36,1 | 39,7 | 3.880 | 17.540 | 23.179 | 1,79 | 586 | 48,6 % | 547 s·espacio |
| P4 | 35,2 / 42,6 / 47,6 | 41,8 | 44,4 | 6.143 | 24.984 | 30.108 | 2,30 | 604 | 7,8 % | 0 |
| P4+P5 | 41,6 / 39,5 / 47,1 | 42,7 | 45,7 | 5.809 | 24.665 | 28.021 | 2,29 | 600 | 4,6 % | 0 |

- **P4 frente a P3: ×1,157 docs/min (×1,118 en régimen estable).** P4 queda por encima en las 3 rondas: +11 %, +18 % y
  +18 %, comparando dentro de cada ronda porque el equipo tuvo una deriva entre rondas.
- La CPU útil sube de 1,79 a 2,30 núcleos y los espacios ociosos bajan del 48,6 % al 7,8 %.
- Equivalencia funcional del 100 %: 0 diferencias en 9 × 112 documentos.
- Intentos de OCR idénticos (256 en todas las corridas); cada documento se contó una vez; nunca hubo dos escritores.
- «Leyendo» quedó ≤ 12 (≤ 13 con P5); 0 errores; `llamadasList` sin uso.
- **El precio es la latencia por documento**, no el resultado: p50 +58 % y p95 +42 %. Con más documentos en proceso,
  cada uno espera más por los 2 motores OCR. Para un procesamiento histórico importa el rendimiento total, no la
  latencia individual.
- **P5 sobre P4: no concluyente** (+18 %, −7 % y −1 % por ronda; ×1,02 en promedio). Sin una mejora clara, se deja
  apagado.
- **Corpus corto:** con 42 documentos (3 extremos), la cola final domina el tiempo total y P4 quedó en ×0,88 frente a
  P3, con una dispersión entre rondas de ±20 %. El efecto de P4 solo se ve con un volumen suficiente: hay que validarlo
  en el Job real con las métricas `metricas_s3_cola`.

**Recomendación.** Activar P4 (`CONTINGENCIA_S3_COLA_CONTINUA=true`) primero en una ventana controlada del Job dev y
comparar `metricas_s3` / `metricas_s3_cola` contra el tramo anterior. P5 queda apagado hasta tener evidencia de
producción, donde los extremos son de 80–140 s.

### 7.41 Evaluación documental S3 · etapa de rescate con IA (opción B, apagada de fábrica)

**Estado: implementada y probada en local; NO desplegada ni encendida.** Su uso con documentos reales del bucket exige una
decisión institucional (ver «Política»).

**Qué es.** Una etapa APARTE, `node dist/trabajador-evaluacion-s3.js rescatar-ia <id>`, que recorre los documentos ya
evaluados por la ejecución y pide a la IA de rescate existente (§7.35, `LecturaRescateIaPort` con su segunda compuerta
`LecturaRescateIaSeguraAdapter`) SOLO los campos que la lectura local no trajo. No cambia el pipeline principal
(`evaluarDocumento` sigue 100 % local) ni la ejecución en curso. La misma etapa sirve para el histórico ya evaluado y,
corrida de nuevo más tarde, para los documentos que se evalúen después.

**Cuándo se llama a la IA** (dominio puro, `domain/contingencia-s3/rescate-ia-s3.ts` → `decidirRescateS3`):
1. el tipo tiene esquema de rescate: `certificado_eps`, `rut_natural`, `rut_juridico`, `camara_comercio` o
   `acta_inicio`. El tipo `rut` (persona no determinada) no se adivina;
2. la política existente lo autoriza: `autorizarRescateIa` (general, interruptor del tipo y `dev` exacto);
3. la validación del documento es `no_evaluable`. Un `cumple`, `no_cumple`, `requiere_revision` o `no_aplica` no se
   reprocesa;
4. el documento está `procesado` o `ilegible`, en PDF, PNG o JPEG (lo que el adaptador admite);
5. faltan campos CENTRALES (`decidirRescateIa` con la suficiencia de la lectura local):
   - EPS: estado de afiliación, fecha de expedición y documento del afiliado;
   - acta: fecha de inicio (y la final, solo junto con ella);
   - Cámara: estado de la matrícula y NIT;
   - RUT: NIT.

   Un dato que la lectura local SÍ leyó, aunque en otro formato, cuenta como leído y no se envía;
6. recuperarlo cambiaría el resultado. Se simula con las MISMAS reglas de §7.39. Si la identidad de la práctica no está
   demostrada o la práctica no tiene fechas, el documento seguiría `no_evaluable` y no se llama.

**Qué se guarda.** La migración 34 crea la tabla nueva `contingencia_s3.rescates_ia`, con una fila por documento
(llave primaria `objeto_id`). Registra:
- el estado: `omitido` (con su motivo), `en_curso`, `recuperado`, `parcial`, `sin_datos`, `fallido` o `bloqueado`;
- intentos y llamadas reales;
- proveedor, modelo, tokens, costo y duración;
- campos pedidos, recuperados y descartados (con su motivo);
- datos normalizados por la validación determinística (`validarValorRescatado`): fechas ISO y estados canónicos;
- el NIT solo como conteo y el documento solo como HMAC;
- el sha256 del contenido enviado.

No altera `objetos`, `carpetas`, `ejecuciones` ni `validaciones`. `sipra_app` tiene SELECT, INSERT y UPDATE, sin DELETE.

**Cómo se usa en la validación** (`validarConRescate`): solo si la validación local es `no_evaluable` y el rescate es del
MISMO contenido (sha256). Los datos recuperados llenan únicamente lo que faltaba; nunca sustituyen un valor leído. El
resultado nunca es `cumple` ni `no_cumple`: queda como máximo en `requiere_revision`, con la regla informativa
`datos_recuperados_ia`. La IA no aprueba, no rechaza y no decide autenticidad. Sus datos tampoco entran a la identidad de
la carpeta (`decidirIdentidad`).

**Reanudable, idempotente y acotado** (`RescateIaS3UseCase`):
- el reclamo es atómico (`INSERT … ON CONFLICT … WHERE … RETURNING`): dos procesos nunca envían el mismo documento;
- un rescate terminal no se repite;
- un reclamo `en_curso` de un proceso caído se retoma a los 15 min;
- como máximo `CONTINGENCIA_S3_RESCATE_IA_MAX_INTENTOS` (2) llamadas por documento;
- concurrencia de 1 a 4 (2 por defecto);
- tope de documentos por corrida (500 por defecto);
- presupuesto acumulado en USD por ejecución, obligatorio;
- un fallo del proveedor deja el documento `fallido` (reintentable si es transitorio) y la etapa CONTINÚA;
- se detiene limpia ante falta de saldo, ritmo (429), S3 no disponible o compuerta cerrada. En esos casos no consume
  intentos si no hubo llamada;
- no lista S3 (`llamadas_list` no cambia), no crea ejecuciones, no toca el arriendo ni escribe en `ejecuciones`;
- solo hace GetObject de los candidatos.

**Logs.** Solo conteos, motivos, llamadas y costo. Nunca nombres de archivo, cédulas, nombres, valores recuperados ni
texto.

**Diagnóstico de un HTTP 400** (`codigoError400Ia`, dominio puro). `rescates_ia.error_codigo` toma un valor de un conjunto
CERRADO, calculado solo con el estado HTTP, `error.code`, `error.param` y patrones acotados sobre el mensaje del proveedor:
`IA_400_UNSUPPORTED_FILE`, `IA_400_INVALID_FILE` (PDF corrupto, cifrado o que el proveedor no pudo procesar),
`IA_400_PARAM_DETAIL`, `IA_400_REASONING`, `IA_400_SCHEMA`, `IA_400_INPUT_FILE`, `IA_400_PARAM_<NOMBRE>` (último segmento
de `error.param`, solo `[A-Z0-9_]`; si no, `OTRO`) o `IA_ERROR_400`. El mensaje solo se examina en memoria: nunca se
guarda ni se registra. Los demás estados conservan `IA_ERROR_<estado>`. La salvaguarda del adaptador que reintenta sin
`detail` reconoce ahora también `error.param` (`…content[n].detail`) y variantes del mensaje («unknown / unrecognized
parameter … detail», incluida la ruta con puntos).

**Configuración del trabajador** (fallo cerrado; los mensajes nombran variables, nunca valores):
- `CONTINGENCIA_S3_RESCATE_IA_HABILITADO=true`;
- `CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO=true`;
- `IA_RESCATE_HABILITADO=true` y al menos un `IA_RESCATE_EPS|RUT|CAMARA|ACTA`;
- `OPENAI_API_KEY` desde Secret Manager;
- `CONTINGENCIA_S3_RESCATE_IA_PRESUPUESTO_USD`, entre 0 y 1000;
- opcionales: `..._CONCURRENCIA`, `..._MAX_DOCUMENTOS` y `..._MAX_INTENTOS`.

`trabajar` no lee ni exige nada de esto.

**Política.** Los documentos del bucket son REALES. §7.35 solo permite el rescate de tipos sensibles en `dev` y con datos
SINTÉTICOS, y §7.38 declaró la lectura S3 «100 % local». Por eso existe la variable de autorización explícita: encender
la etapa exige una decisión institucional sobre el envío de documentos reales (EPS, RUT, Cámara, actas) a OpenAI. El
código no la presupone.

**Despliegue (cuando se autorice), en este orden:**
1. migración 34 en Cloud SQL. Crea una tabla nueva; las llaves foráneas toman un bloqueo breve sobre `objetos` y
   `ejecuciones`;
2. redesplegar la imagen del trabajador principal. Con la imagen anterior, su validación ignoraría los rescates y
   podría devolver un documento a `no_evaluable`;
3. correr `rescatar-ia` como ejecución aparte del Job, por ejemplo con un `maxDocumentos` pequeño primero;
4. de preferencia, después de que la ejecución principal termine la resolución (etapa 3): la identidad consolidada
   habilita más documentos.

Si la migración 34 todavía no existe en la base, la validación funciona como antes: ante el error `42P01` se valida sin
rescate.

**Hallazgo previo, más barato que la IA.** En la copia local (55.872 documentos), unos 22.500 certificados de EPS tienen
la fecha de expedición LEÍDA localmente en formato no ISO («15 de marzo de 2022», `DD/MM/AAAA`). La regla de vigencia
la ve como ausente (`SIN_FECHA_DE_EXPEDICION`). Normalizarla con `fechaIsoDe` haría evaluables esos documentos sin costo.
El rescate NO los envía: cuentan como leídos. Corregirlo es un cambio aparte de la validación (versión `validacion/2`),
todavía no hecho.

**Pruebas:**
- `test/rescate-ia-s3.spec.ts`: 33 pruebas que cubren decisión, valores, validación, caso de uso con dobles, PII,
  concurrencia, presupuesto, reinicio y entrada del trabajador;
- `test/rescate-compuertas.spec.ts`: compuerta estructural ampliada de forma explícita;
- `test:pg:evaluacion-s3`, contra PostgreSQL real efímero:
  - migración 34 de subida y reversión, y permisos;
  - una sola llamada;
  - registro técnico;
  - `requiere_revision` con la regla informativa;
  - la ejecución no cambió (`llamadas_list`, GET, evaluados, estado y punto de control);
  - una segunda corrida sin llamadas;
  - reclamo concurrente único;
  - tope de intentos;
  - ningún dato personal en `rescates_ia`.

---

## 8. Cumplimiento normativo

### 8.1 El motor de obligaciones

**Una obligación no es una validación sobre un documento: es un estado con
fecha límite que puede estar vencido sin que nadie haya cargado nada.** El
sistema las crea automáticamente al abrirse la práctica.

| Obligación | Norma | Responsable | Vencimiento | Efecto |
|---|---|---|---|---|
| Afiliación a ARL | Decreto 055 de 2015 | CUN | Inicio menos un día | **Bloquea `activa`** |
| Certificación de práctica | Ley 2043 de 2020 | Empresa | 30 días tras finalizar | Bloquea `certificada` |
| Reporte de plaza de práctica | Ley 1780 de 2016, art. 17 | CUN | Diario | Alerta |
| Autorización de tratamiento | Ley 1581 de 2012 | Estudiante | Al registrarse | Bloquea el cargue |

Semáforo del tablero: vencida · crítica (≤3 días) · alerta (≤10 días) ·
vigente · cumplida.

### 8.2 La particularidad de la ARL en la CUN

La afiliación y el pago los realiza la institución, no la empresa. El
certificado de ARL **no es un documento susceptible de falsificación externa**:
es un documento generado internamente.

El riesgo se desplaza de fraude a **omisión** — practicantes que inician sin
afiliación, o afiliados el mismo día — y por eso el control es una compuerta, no
una validación documental.

### 8.3 Filtro antidiscriminación

**Es un bloqueo, no una advertencia.** Ocho categorías con su norma:

| Categoría | Norma |
|---|---|
| Edad | Ley 931 de 2004 |
| Sexo | Ley 1496 de 2011 · Ley 823 de 2003 |
| Fotografía | Resolución 2605 de 2014 |
| Raza | Ley 1482 de 2011 |
| Religión | Constitución Política, art. 19 |
| Origen, estado civil, apariencia | Constitución Política, art. 13 |

Cada bloqueo se registra en auditoría como evidencia de la validación aplicada.

### 8.4 Separación de marcos en la bolsa

Una única tabla de vacantes con un campo que distingue el marco aplicable:

- **`practica`**: requisito académico. No constituye intermediación laboral y
  **no entra** en el reporte de vacantes.
- **`laboral`**: intermediación laboral. Entra en el reporte diario al SPE.

Esta distinción acota la obligación regulatoria mediante un campo, sin
fragmentar la arquitectura.

### 8.5 Dependencia bloqueante

> **El módulo de bolsa de empleo queda construido pero NO debe activarse
> públicamente sin el acto administrativo de modificación de la autorización
> ante la Unidad del Servicio Público de Empleo.**

El componente tecnológico hace parte del expediente de autorización. La
sustitución de la plataforma actual por desarrollo propio exige radicar la
solicitud de modificación. **Esta gestión debe iniciarse en paralelo al
desarrollo, no al final.** Responsables: Extensión y Jurídica.

### 8.6 Reportes al Servicio Público de Empleo (M9)

Archivos planos con separador `|$$|`, generados desde
`GET /api/v1/reportes/spe/vacantes` y `/plazas`.

| Archivo | Contenido | Norma |
|---|---|---|
| Vacantes | Solo marco **laboral**; el marco práctica no constituye intermediación y no se reporta | Resolución 2605 de 2014 |
| Plazas de práctica | Prácticas ya iniciadas | Ley 1780 de 2016, art. 17 |

Cuatro decisiones que sostienen este módulo:

**El orden y la composición de los campos viven en una sola lista.**
`CAMPOS_VACANTE` y `CAMPOS_PLAZA` son el punto único a conciliar contra el
anexo técnico, de modo que ajustarlo sea editar una lista y no reescribir el
módulo.

**Un archivo no conciliado se marca por dentro.** Mientras
`SPE_ANEXO_CONFIRMADO=false`, el archivo lleva en su cabecera
`# BORRADOR_SIN_ANEXO_CONFIRMADO` y la advertencia de no radicar. Si alguien lo
radica por error, la marca queda visible para la entidad receptora. La respuesta
además viaja con `x-sipra-radicable: false`.

**Las vacantes no se marcan como reportadas sobre un borrador.** Hacerlo haría
que esa vacante nunca volviera a salir en el archivo definitivo.

**El separador se sanea en los valores.** Un `|$$|` incrustado en una
descripción partiría la fila y desplazaría todas las columnas siguientes en el
sistema receptor. También se eliminan saltos de línea y tabuladores.

Cada generación queda en la auditoría con el **hash SHA-256 del archivo
producido**, que es lo que se conserva junto al acuse para poder demostrar
después qué se envió exactamente.

> **Dependencia declarada.** La estructura exacta la fija el anexo técnico
> vigente aplicable a prestadores con plataforma propia, que conserva la
> Dirección de Extensión. Hasta que se concilie, lo generado es un **borrador
> verificable, no un radicable**.

### 8.7 Notificaciones (M10)

Las plantillas viven en el **dominio**, no en el adaptador de correo: el texto
que recibe un estudiante es una decisión de producto, no de infraestructura.

| Ambiente | Canal |
|---|---|
| `dev`, `qa` | Consola: el aviso se escribe en el registro |
| `pre` | Google Workspace, opcional |
| `prod` | **Google Workspace obligatorio** — la validación de configuración rechaza el arranque con el canal de consola, porque un aviso en el registro del servidor no le sirve de nada al estudiante |

El envío usa la **API de Gmail con cuenta de servicio y delegación en todo el
dominio**, que permite enviar «como» la cuenta institucional sin conocer su
contraseña. El JWT se firma con `node:crypto`: son treinta líneas frente al SDK
completo de Google, cuya superficie excede con mucho lo que este servicio
necesita.

**Cada intento de envío queda en la auditoría**, haya salido bien o mal. Ante un
reclamo hay que poder decir si se avisó al estudiante y cuándo. Que el correo
falle nunca tumba la operación que lo originó: el documento ya se procesó y su
estado es correcto.

Ocho eventos con plantilla: documento devuelto, documento ilegible, documento
aprobado, obligación por vencer, práctica activada, empresa habilitada,
invitación de empresa y certificado emitido.

**Dos detalles que hacen la diferencia en el texto:**

*La devolución explica qué corregir.* Un mensaje que solo dice «documento
rechazado» genera una llamada al conmutador y traslada al estudiante el costo de
averiguar qué pasó. El aviso de ilegible además **aclara que no es un rechazo**,
porque `ilegible` y `rechazado` son estados distintos y el correo tiene que
reflejarlo.

*Concordancia de género.* Los tipos documentales llevan su género gramatical.
Sin eso, un mensaje sobre una planilla termina diciendo «vuelva a cargarlo», y
un correo institucional mal escrito resta credibilidad a lo que dice.

### 8.8 Auditoría

Registro inmutable de: cada visualización y descarga con identificación del
actor; cada decisión con su justificación; cada emisión de certificado; cada
validación antidiscriminación aplicada a una vacante; cada acceso fuera de
alcance.

Detección de uso anómalo: alerta cuando un usuario consulta más de 40
expedientes en una hora. **No bloquea: notifica.**

### 8.9 Reportes V3: inteligencia operativa y definición de métricas

`/reportes` muestra cifras **reales** de SIPRA, calculadas en el servidor y de solo lectura. No hay migraciones, tablas nuevas, Redis ni campos inventados.

**Endpoints.** Los dos usan los perfiles y el alcance de los reportes SGP; el alcance es común en `alcance-reportes.ts`.

| Endpoint | Devuelve |
|---|---|
| `GET /api/v1/reportes/analitica` | Agregados |
| `GET /api/v1/reportes/analitica/detalle` | Una fila por práctica de un recorte; `formato=csv` descarga ese recorte |

- **Contexto único de filtros** (el mismo para agregados, detalle y CSV): `periodos`, `escuela`, `programa`, `ciclo` (nivel), `modalidad`, `estado`, `empresa` (o `__sin_empresa__`) y `situacion` (situación del expediente). Los siete primeros viajan a PostgreSQL; la situación se aplica sobre el avance calculado.
- **Recorte documental del detalle:** `tipo` y `estadoDocumental`. **Búsqueda:** `buscar`, por nombre del estudiante, programa o empresa, sin tildes y nunca por documento de identidad.
- El detalle en JSON trae como máximo 200 filas (`LIMITE_FILAS_JSON`), con `total` y `estudiantesUnicos` del recorte completo; el CSV lleva todas.
- **Filtrado por facetas (0.38.0).** Las distribuciones de `programa`, `ciclo`, `semestre`, `modalidad`, `tipoReceptor`, `sector`, `ciudad`, `empresa` y `situacion` (y el cruce `modalidadSituacion`) se calculan ignorando SU propio filtro y respetando todos los demás; periodo, escuela y estado de la práctica son contexto, no facetas. Así la vista muestra lo elegido resaltado y el resto atenuado.
  - `resumen`, los demás cruces, el detalle y el CSV usan siempre TODOS los filtros: ninguna métrica cambió de definición.
  - Costo: a lo sumo UNA consulta extra (la misma sin las facetas, solo si hay alguna faceta activa) y predicados en memoria con el mismo criterio del SQL; nunca una consulta por dimensión.
  - `facetas`: estudiantes y prácticas del universo de cada faceta (denominador de su distribución). Invariantes probados: cada faceta = el reporte pedido sin ese filtro; interna + externa = prácticas de su faceta; situaciones = prácticas de su faceta.
- **Campos para visualizaciones (0.38.0):** `jerarquia` (escuela → programa → nivel → semestre, estudiantes únicos), `tiempos.muestras` (una decisión por punto: tipo, programa y horas; muestra determinista de hasta 1.500, mientras mediana y p90 usan todas) y `cruces.modalidadSituacion`.
- **`dataset` (solo dev sintético):** periodos de las prácticas con el overlay sintético (consulta de `periodosSinteticos`, que en producción no se ejecuta y devuelve vacío). La vista lo usa como contexto inicial «Dataset v4»; no altera ninguna cifra.

**Dimensiones verificadas en la fuente** (no se infiere ninguna):

| Dimensión | Campo real | Entidad / fuente | Nulo | Filtro |
|---|---|---|---|---|
| Periodo | `periodo_academico` varchar(12) | `practicas` (texto sin FK) | No | `periodos` |
| Escuela | `escuela_id` → `cat_escuela.nombre` | `practicas` + catálogo | No | `escuela` |
| Programa | `programa_id` varchar(60) | `practicas` (solo código; el nombre vive en SINU, por estudiante) | No | `programa` |
| Nivel de formación | `ciclo`: `tecnico`, `tecnologo`, `profesional` (CHECK) | `practicas` | No | `ciclo` |
| Modalidad | `modalidad` (14 valores, `ModalidadPractica`) | `practicas`; «tipo de práctica» no existe como entidad aparte | No | `modalidad` |
| Estado de la práctica | `estado` (CHECK) | `practicas` | No | `estado` |
| Empresa | `empresas.razon_social` o `empresa_razon_social` (FUR) | `practicas` + `empresas` | **Sí** → «Sin empresa registrada» | `empresa` |
| Estudiante | `estudiante_id` + `usuarios.nombre` | `practicas` + `usuarios` | No | `buscar` |
| **Semestre** | **no existe en SIPRA** | solo SINU (`semestre` de la matrícula, consulta por estudiante) | — | **No disponible** |

Agregarlo exigiría N consultas a SINU por reporte o un dato que hoy no se persiste; no se infiere del periodo.

**Semestre sintético, solo en bases de prueba.** La tabla auxiliar `sintetico_semestre_practica (practica_id, semestre, seed)` la crea `herramientas/seed-reportes-1000.ts`, no una migración, así que no existe en qa, pre ni prod.

- La API solo la nombra en SQL con `REPORTES_SEMESTRE_SINTETICO=true`, y `validarEntorno` rechaza ese valor fuera de `dev`.
- Apagada (el caso de producción), la respuesta trae `dimensiones.semestre = 'no_disponible'`, `semestres = []` y los cruces de semestre vacíos; el filtro `semestre` responde 400.
- Encendida: `semestres`, `cruces.semestreModalidad` y `cruces.programaSemestre`, el filtro `semestre`, la columna en el detalle y el CSV («Semestre (dato sintético de prueba)»). La pantalla rotula el dato como sintético.
- No hay lógica de semestre en el modelo productivo.

**Perfiles y alcance.**

- Administración, coordinación, auxiliar y docente consultan la analítica. Estudiante, empresa y extensión reciben 403; extensión solo ve la pestaña Exportaciones.
- El docente alcanza solo sus escuelas.
- La coordinación de escuela alcanza las suyas; la general alcanza todo.
- Pedir una escuela fuera del alcance devuelve ceros, no un error que confirme que existe.

**Arquitectura.** Hexagonal:

- **Puerto:** `REPORTES_ANALITICA` (`domain/ports/out/reportes-analitica.port.ts`).
- **Adaptador:** `ReportesAnaliticaAdapter`. Cuatro consultas parametrizadas por petición, con el mismo `WHERE` y sin N+1: prácticas con nombre del estudiante, escuela, ciclo y empresa; todas las versiones de documentos más la última decisión auditada de cada una (CTE con `DISTINCT ON`); periodos; y el universo del alcance (`COUNT DISTINCT`), que es el denominador «de N en alcance».
- **Caso de uso:** `ReportesAnaliticaUseCase`. El avance de cada expediente se calcula con `AvanceDocumentalDomainService`, el mismo del Expediente, así que no hay reglas paralelas. Las agregaciones por dimensión y los cruces (programa×modalidad, programa×nivel, nivel×modalidad, periodo×programa, periodo×modalidad y periodo×nivel) se hacen en el servidor, en una pasada sobre el universo filtrado. Las celdas cuentan estudiantes únicos, así que no hay explosión cartesiana por versiones ni por varias prácticas. Angular nunca recibe ni agrupa las prácticas.

| Término | Definición |
|---|---|
| Estudiante | `COUNT DISTINCT estudiante_id`. Una persona con dos prácticas cuenta una vez. |
| Práctica | Una fila de `practicas`. Es la entidad real del proceso. |
| Obligación | Un documento exigido por la matriz de la modalidad, en una práctica. Su estado es el de la **última versión**: sin cargar, recibido / en análisis (`recibido`, `analizando`), en revisión, en corrección (`devuelto`, `ilegible`), rechazado, aprobado (`aprobado`, `auto_aprobado`). Las seis categorías suman los exigidos. |
| Documento (fricción) | El par práctica·tipo. Puede tener varias **versiones**. |
| Versión | Una fila de `documentos`. Las versiones nuevas **no** suman obligaciones. |
| Cargado / aprobado | «Cargado» = última versión vigente (sin devueltos, ilegibles ni rechazados). «Aprobado» exige decisión. Se muestran por separado y nunca se suman. |
| Situación del expediente | Excluyente y en este orden: completo (todo aprobado) > requiere corrección (alguna obligación en corrección o rechazada) > sin iniciar > en curso. `sin_matriz` si la modalidad no tiene matriz (no se inventa). |
| Tiempo carga → decisión | `documentos.cargado_en` → `auditoria.ocurrido_en` del último `decision_documento` de esa versión. Mediana y p90 por rango más cercano. **Nunca `actualizado_en`.** |
| Semanas | Las 12 últimas, de lunes a domingo, en hora de Colombia (UTC−5 fijo; Colombia no tiene horario de verano). Las cargas se cuentan por fecha de carga y las decisiones por su evento auditado; la última semana está en curso. |
| Periodo | `practicas.periodo_academico` (texto sin FK, p. ej. `26V04`, `2026A`). Se ordena por `periodos_academicos.fecha_inicio` (`ordenPeriodos`). Los códigos que no están en esa entidad no tienen cronología conocida: van al final, se declaran en `periodosSinFecha` y la pantalla lo advierte. Los chips muestran primero los periodos con fecha, del más reciente al más antiguo. |
| Empresas | Todas las del filtro (la vista pinta las 8 primeras y ofrece «Ver todos»), por razón social registrada. NULL se presenta como «Sin empresa registrada». |
| Nivel de formación | `practicas.ciclo`, ordenado técnico → tecnólogo → profesional. |
| Cobertura por grupo | Cada grupo (escuela, programa, nivel, modalidad, periodo) trae estudiantes, prácticas, exigidos, cargados, aprobados, completos, obligaciones por estado y su historial: versiones, documentos con versión, con reenvío, devoluciones y rechazos auditados. |
| Aprobación documental | Obligaciones aprobadas / obligaciones exigidas. |
| Devoluciones por documento | Devoluciones auditadas / documentos cargados (práctica·tipo). Es una razón, no un porcentaje; separa el volumen de la tasa. |
| Versiones por documento | Versiones cargadas / documentos cargados. |
| Porcentaje de una barra | Sobre el total del universo filtrado (estudiantes o prácticas, según la gráfica), no sobre lo visible. |
| Cruce | Estudiantes únicos por celda. Una persona en dos columnas cuenta en ambas, así que el total de una fila apilada puede superar a los estudiantes únicos de la fila. |

**Lo que no existe y no se inventa:**

- **SLA:** no hay meta institucional.
- **Tiempo hasta tomar el caso o hasta la primera revisión:** sus eventos son por motor y no son comparables.
- **Carga de trabajo por revisor:** no hay ranking de personas, por privacidad.
- **Purga:** no se aplica.

**Privacidad y exportación:**

- El detalle muestra el nombre del estudiante para gestionar, nunca documento ni correo.
- El CSV solo existe por recorte filtrado. Sale con BOM y separador `;`, con celdas protegidas contra fórmulas (`= + - @`), y se audita como `reporte_generado` con entidad `reporte_analitica`, filtros y número de filas.
- No hay «exportar todo» sin alcance.

**Rendimiento**, medido en bases sintéticas locales:

- Con 169 prácticas, la analítica responde en ~226 ms, igual que el listado de prácticas existente.
- Con 3.549 prácticas, 3.154 estudiantes y 15.716 versiones:
  - analítica sin filtros, 0,38 s; filtrada, 0,23 s;
  - detalle, 0,38 s y 84 KB (antes del límite de 200 filas eran 1,5 MB);
  - CSV de un programa, 0,24 s.

**Pantalla** (`features/reportes`):

- **Pestañas ARIA:**
  Tres niveles de lectura: visión general → análisis → detalle (tabla granular → Expediente). Desde 0.38.1 (V3.3, «la sofisticación visual no le gana a la claridad»), seis pestañas; cada gráfica debe leerse en 3–5 segundos:
  - **General (página ejecutiva):** tira de KPI agrupada por universo (Operación · Expedientes · Documentación) con denominador visible («225 / 1.000 · 22,5 %»); línea de reconciliación (situaciones = prácticas; cargadas vigentes + por reenviar + sin cargar = obligaciones exigidas); hasta dos lecturas; **composición por modalidad y situación** en barras horizontales APILADAS con cantidades absolutas (misma altura, el largo es el volumen, Top 7 + «Otras», «Ver todas», control Cantidad | %) en 7/12 junto a programas (5/12); luego nivel, semestre e interna/externa (4/12 cada uno). El Mekko de V3.2 se retiró: no se entendía qué representaban alto, ancho y segmento.
  - **Estudiantes:** **drilldown por niveles** (Escuelas → Programas → Nivel de formación → Semestre, de a uno, con miga): «Mapa» (treemap squarified, área = estudiantes, etiqueta completa solo en bloques grandes) por defecto y «Ranking» (barras) como alternativa —en móvil, siempre ranking—; «Filtrar el reporte» en una escuela o un programa. Reemplaza al Icicle (cuatro columnas de astillas, difícil de leer). Se mantienen programas (barras), HeatMap programa × semestre, perfil del programa (Radar), nivel (dona), semestre (columnas), tabla de escuelas y programas, explorador de cruces y tabla granular.
  - **Organizaciones:** KPI y lecturas; **Circle packing** sector → organización (externas; zoom por sector, clic filtra) junto al ranking de organizaciones externas (la CUN aparte); **HeatMap** programa × sector; ciudades (barras; sin mapa porque el repositorio no tiene geometría DIVIPOLA confiable) e interna/externa (dona) con el ranking de sectores; franja de la organización elegida.
  - **Documentos:** jerarquía vertical: A. salud documental (KPI con «Cargados vigentes») y situación, a todo el ancho; B. tipos con problemas: HeatMap tipo × estado (7/12) y ranking de correcciones (5/12); C. **tiempos de decisión** con cabecera (mediana, p90, decisiones) y el Swarm a todo el ancho, con la mediana por tipo plegada debajo; D. movimiento semanal (líneas) a todo el ancho; E. tablas detalladas (grupos afectados, tipos, correcciones y versiones) plegadas, a todo el ancho, una línea por fila con «…» y encabezado fijo.
  - **Períodos:** línea de cobertura y aprobación por periodo y UNA vista a la vez: **Estudiantes por programa** (por defecto: líneas por cantidad, 5 programas seleccionables, eje por fecha de inicio), composición por modalidad (Stream), **movimiento en ranking** (Bump, secundario y explicado: 1 = el programa con más estudiantes; la distancia no es volumen; selector compacto en lugar de 17 chips) y A frente a B. El AreaBump se evaluó con capturas y se descartó: «Otros programas» ocupaba ~65 % del área y las cinco bandas se cruzaban.
  - **Exportaciones:** el Excel del SGP y los archivos del SPE de antes.
  - **Descartados (y por qué):** Mekko e Icicle (V3.3: menos comprensibles que barras apiladas y drilldown), AreaBump (confuso con «Otros» dominante), Tree (el Icicle comunica mejor composición y tamaño), Network programa–sector (con 17 programas y 11 sectores es ruido; el HeatMap responde lo mismo), ParallelCoordinates (por empresa solo hay volumen, sin tasas comparables), PolarBar (más decorativo y menos preciso que la dona o la barra para tres niveles), Bullet (no hay metas institucionales confirmadas; no se inventan) y Choropleth (sin geometría confiable).
- **Contexto «Dataset v4» (dev sintético):** la primera carga aplica los periodos de `dataset` antes de pintar (1.000 estudiantes, 1.000 prácticas, 120 internas, 880 externas). «Todos» sigue existiendo (1.003, con los tres registros base) y la barra explica la diferencia con un conteo calculado («incluye 3 prácticas fuera del Dataset v4»); «Limpiar» vuelve al contexto inicial. En producción no hay `dataset`: el contexto inicial es todo el alcance y no aparece texto técnico.
- **Capa de gráficas (SVG/CSS propia, sin dependencias):** `barras`, `columnas`, `proporcion`, `dona`, `lineas`, `grupos`, `matriz` (HeatMap), `apiladas`, `mekko`, `bump`, `stream`, `swarm`, `icicle`, `pack`, `radar`, `kpis`, `insights` y `tooltip` (compartido, con punto y cifra en el color de la serie y la acción como chip; `aria-hidden`; nunca el `title` nativo). Componentes presentacionales, sin lógica de dominio.
  - **ECharts reevaluado (0.38.0):** cubriría heatmap, radar, tree, sunburst/treemap, themeRiver, graph y parallel, pero no circle packing, icicle ni bump nativos (habría que programarlos igual), dibuja en canvas por defecto (peor accesibilidad: sin botones ni `aria-pressed`), su tema vive en JavaScript (no en los tokens V3) y su núcleo con esos módulos supera los 300 kB en el chunk perezoso. La capa propia sumó ~180 kB sin minificar (16 kB transferidos). Se mantiene.
  - **Paleta BI (`--bi-*`) por familias** (V3.3), sin morado ni arcoíris: académico (blue #2563EB, sky #0284C7, cyan #0E7490), organizaciones (teal #0F766E, emerald #15803D, lime #4D7C0F), atención (amber #B45309, orange #C2410C), crítico (coral #C2412E, rose #BE123C) y neutro (slate #64748B), con variantes claras en oscuro. En claro cada tono es ≥ 3:1 como marca sobre el lienzo y las cifras de serie van en tinta (`--gr-valor`); en oscuro, en el color de la serie. Significados fijos: programa/ranking azul; comparación naranja; completo/aprobado esmeralda; en curso cielo; corrección ámbar; rechazado/riesgo rosa; sin iniciar gris; interna CUN teal; externa azul. Categorías (sectores, modalidades, escuelas) en el orden fijo c0–c9.
  - **Ritmo (V3.3):** rejilla de 12 columnas (`.ra-g12`, anchos 4/5/6/7/8/12), alturas S/M/L (240/340/460 px) y 32 px entre filas de sección, 20 px entre gráficas.
  - **Texto y superficies:** títulos en tinta fuerte, notas en muted, cifra de KPI con su acento, valores de serie en su color cuando aporta, leyendas con muestra de color y texto neutro; zonas analíticas con un tinte casi imperceptible (académica azul, organizaciones teal, documentación ámbar, tiempo cielo).
  - **HeatMap accesible:** una sola polaridad de texto y techo de intensidad por tema (45 % oscuro, 65 % claro) para que la cifra cumpla AA en toda la escala.
  - **Móvil:** Icicle → lista de la rama; HeatMap → los cruces mayores; Circle packing → lista por sector; Bump, Stream y Swarm → tabla.
  - **Interacción y motion:** hover = más contraste en la marca señalada y el resto atenuado; selección = lo no elegido a muted (gracias a las facetas); foco de teclado con anillo y el mismo tooltip; transiciones de 380 ms con easing suave al filtrar (sin rebote) y ninguna con `prefers-reduced-motion`.
- **Cross-filter (`ReportesEstado` es el único contexto):**
  - Cada barra, fila apilada, entrada de leyenda o fila de tabla agregada es un botón con `aria-pressed`; Enter o Espacio aplican el filtro y elegirlo otra vez lo quita.
  - Elegir un programa fija su escuela como contexto; quitar la escuela suelta el programa.
  - Breadcrumb «Contexto» (Todo el alcance / Periodo / Escuela / Programa / Nivel / Semestre / Modalidad / Estado / Receptor / Sector / Ciudad / Empresa / Expediente): aparece solo con filtros, muestra solo los niveles elegidos, con quitar por nivel y «Limpiar». «N de M estudiantes en alcance» va en la barra de herramientas.
  - Filtros dependientes: las opciones de programa, sector, ciudad y empresa salen del contexto (con Interna CUN no se ofrecen empresas externas ni ciudades sin internas).
  - Selección: lo no elegido se atenúa (solo la marca gráfica; el texto conserva su contraste) y lo elegido lleva `aria-pressed`, borde y negrita: no depende solo del color.
  - Recarga sin saltos: el panel baja a opacidad 0,6 con `aria-busy`, y la línea de estado (`role=status`) de la barra de pestañas dice «Actualizando…» o el error con «Reintentar», conservando las cifras anteriores.
- **Tabla granular:** una fila por práctica (una línea; el texto largo se recorta con «…» y el nombre completo queda en el `title`). Columnas esenciales: estudiante, programa, nivel, semestre, modalidad, organización, sector, ciudad, periodo, expediente y avance. «Todas las columnas» suma receptor, estado, pendientes, devoluciones y último movimiento. El encabezado y «Abrir expediente» (ruta existente `/practicas/:id`) quedan fijos. Tiene búsqueda por estudiante, programa o empresa (nunca por documento) y CSV del mismo recorte. Sigue abierta y se recarga cuando cambia el contexto.
- Las marcas gráficas son decorativas (`aria-hidden`); los controles son botones con `aria-label` completo (cifra, % y contexto) y las tablas equivalentes («Ver como tabla», tablas de periodos y de salud, la matriz como tabla real) se conservan. La paleta de categorías es la del SIPRA Charts Theme, sin arcoíris.
- Error y vacío se distinguen: «Reintentar», «Sin prácticas para estos filtros» y «Aún no hay prácticas en su alcance».
- Cada componente se mantiene bajo el presupuesto de 12 kB de estilos.

**Modo ancho solo para Reportes.** A 78rem (1184 px), la tabla granular de 13 columnas partía palabras («Técnic/o», «expedient/e»). `/reportes` se sumó a la expresión `anchoCompleto` del Shell, el mismo mecanismo de las Mesas (`main.ancho`, 150rem): 1344 px a 1440. Es un cambio de una línea, y su alcance se revisó con Graphify y grep: solo afecta la plantilla del Shell. El resto de la aplicación conserva 78rem.

**Exportaciones según el servidor:**

| Sección | Perfiles (espejo de los `@Roles` de la API) |
|---|---|
| Bases del SGP | administración, coordinación, auxiliar y docente |
| Estado de catálogos | administración, extensión y coordinación |
| Generar archivos del SPE | administración y extensión |

Extensión ya no ve la sección del SGP, que la API le niega. La coordinación ve los catálogos, pero no el botón de generar archivos del SPE, que también le es negado.

---

### 8.10 Cumplimiento V3: tablero operativo de obligaciones

**Qué es.** `/cumplimiento` monitorea obligaciones, vencimientos y casos que requieren atención. No es analítica (eso es Reportes V3, §8.9), no es el resumen de Inicio y no duplica el expediente: su acción es «Ver práctica».

**Fuente única.** `GET /api/v1/cumplimiento/tablero`, el mismo endpoint y los mismos roles de siempre (administrador, director, coordinador, analista, extensión y docente facilitador). Cambio mínimo y justificado del backend: sin él, el navegador tendría que traer todas las obligaciones de la institución y replicar alcance, semáforo, filtros y orden.

- **Arquitectura.**
  - Puerto `CumplimientoLecturaPort` (`domain/ports/out/cumplimiento-lectura.port.ts`).
  - Adaptador `CumplimientoLecturaPgAdapter`: **una** consulta parametrizada `obligaciones ⋈ practicas ⋈ usuarios ⟕ cat_escuela`, sin N+1 y con los índices existentes; sin índices nuevos ni migración.
  - Agregación pura en `domain/services/cumplimiento.domain-service.ts`.
  - El semáforo de `Obligacion` se extrajo a funciones puras (`semaforoObligacion`, `diasRestantesHasta`) sin cambiar la regla: la entidad delega en ellas.
- **Alcance G1 en SQL** (misma semántica que `Practica.visiblePara`):
  - administración, dirección y extensión: institucional;
  - coordinación o analista con escuelas: sus escuelas; sin escuelas: institucional;
  - docente: sus prácticas asignadas **y** las de sus escuelas.
- **Defectos corregidos del tablero anterior:**
  - un docente sin escuelas veía toda la institución (la lista vacía de escuelas no filtraba);
  - «cumplidas» siempre era 0 (solo se leían pendientes y vencidas);
  - truncamiento silencioso a 200 prácticas y 2.000 obligaciones;
  - las obligaciones de prácticas anuladas aparecían como vencidas.
- **Universo de los indicadores:** obligaciones de prácticas no `anulada` ni `cancelada`, dentro del alcance y de los filtros (periodo, escuela, programa, tipo, búsqueda de estudiante). `no_aplica` no entra en las aplicables: se informa aparte.
- **Categorías** (salen del semáforo del dominio, no se inventan):
  - **cumplida**;
  - **vencida**: días < 0;
  - **próxima a vencer**: crítica ≤ 3 días o alerta ≤ 10 días;
  - **en plazo**: más de 10 días.
  - Los días los calcula el servidor (`floor((fecha_límite − ahora) / 1 día)`, la misma regla del expediente).
- **Indicadores:**
  - cumplidas, vencidas, próximas, en plazo y prácticas detenidas por la compuerta ARL (en validación con una obligación `bloquea_activa` sin cumplir);
  - cumplimiento como **«X de Y obligaciones cumplidas»**: sin porcentaje, porque el universo mezcla fechas futuras y puede ser pequeño.
  - El filtro de **estado** no cambia los indicadores ni las barras: solo el listado.
- **Requiere atención:** vencidas y próximas a vencer, en orden operativo (vencidas, la más antigua primero; luego próximas, la más cercana primero; desempate estable por id). Se devuelven las 50 más urgentes y el total real.
  - «Correcciones» y «devueltos» no existen en el modelo de obligaciones, así que no forman parte de la atención.
  - Las pendientes en plazo y las cumplidas tampoco entran.
- **Listado:** el filtro completo en orden operativo, paginado en el servidor (25 por página; una página fuera de rango se acota).
- **Contrato:**
  - `generadoEn`: el momento real del cálculo; no hay corte programado.
  - `alcance`, `filtros`, `opciones` (periodos, escuelas y programas que existen en el alcance, y tipos del catálogo), `indicadores`, `porTipo`, `atencion` y `listado`.
  - Compatibilidad con Inicio: `resumen` (semáforo) y `practicasBloqueadas`.
  - El parámetro `dias` se acepta y se ignora.
  - Los filtros se validan: tipo y estado de listas cerradas, códigos con patrón, búsqueda de 80 caracteres como máximo y resuelta con la búsqueda existente de usuarios (solo estudiantes).
- **Frontend:** `features/cumplimiento/` (página, `cumplimiento-tabla`, `cumplimiento-tipos`, `cumplimiento.util`). Standalone, signals y OnPush; carga perezosa (ruta existente).
  - Encabezado «Cumplimiento» con contexto (alcance, periodo y hora de cálculo) y filtros reales.
  - Franja compacta de indicadores (`sipra-tira-metricas`).
  - Barras horizontales apiladas por tipo, con la distribución total por estado en la primera fila.
  - Requiere atención, listado paginado y el catálogo plegable.
  - Estados vacío, de carga (esqueleto) y de error recuperable («Reintentar»).
  - Las respuestas viejas se descartan.
  - La pantalla **no calcula reglas**: la prueba web lo vigila (sin aritmética de fechas, sin `sort`, sin umbrales).
- **Accesibilidad y diseño:**
  - nunca color solo: etiqueta de estado, texto de días, leyenda, textura en «vencida» y `role="img"` con la lectura completa de cada barra;
  - tabla con `caption` y `scope`, apilada bajo 760 px;
  - solo tokens existentes (`--status-*`, `--signal-*`), sin púrpura ni índigo; Signal Dark y Arctic Light.
- **Datos de QA:** 12 obligaciones sintéticas en `sipra_dev` sobre prácticas QA G6, con ids `00000000-0000-4000-8747-0000000000NN`.
  - Cubren: cumplidas, pendiente en plazo, próximas (2, 5 y 8 días), vencidas, `no_aplica` y una vencida de una práctica **anulada** (excluida a propósito).
  - Reversión: `DELETE FROM obligaciones WHERE id::text LIKE '00000000-0000-4000-8747-%';`.
  - `sipra_reportes_1000` no se tocó.
- **Capturas:** `docs/assets/cumplimiento-v3/` (`cumplimiento-dark`, `-light`, `-atencion`, `-filtros`, `-mobile`).

## 9. Autenticación y el modo abierto de pruebas

### 9.1 La decisión

En **desarrollo local** el ingreso puede hacerse **eligiendo un perfil, sin
contraseña**, para probar el sistema completo sin fricción. Desde 0.17.2 es el
**único** ambiente donde existe: `qa`, `pre` y `prod` solo admiten el ingreso
institucional (si `qa` aún no tiene credenciales OIDC, no arranca con
autenticación funcional antes que abrirse).

El riesgo de ese modo es que viaje a otro ambiente por descuido, o que se active
por una variable omitida. **El diseño lo impide.**

El modo abierto exige **las tres condiciones a la vez**:

```
SIPRA_AMBIENTE=dev
AUTH_MODO=abierto
AUTH_ABIERTO_CONFIRMADO=true
```

`SIPRA_AMBIENTE` y `AUTH_MODO` **no tienen valor por defecto**: si falta
cualquiera de las dos, el arranque falla. No hay ningún respaldo implícito a
`dev` ni a `abierto`. `ingresoAbiertoPermitido()` aplica la misma regla en el
arranque y en `AuthController` (`perfiles`, `ingresar` y `GET /auth/modo`).

### 9.2 Cómo se impide

`infrastructure/config/configuracion.ts` valida el entorno al arranque y
**rechaza el arranque** si:

- `AUTH_MODO=abierto` en cualquier ambiente distinto de `dev`, o en `dev` sin
  `AUTH_ABIERTO_CONFIRMADO=true`;
- `AUTH_MODO` o `SIPRA_AMBIENTE` sin declarar;
- `STORAGE_DRIVER` no es `gcs` en `pre` o `prod`;
- la conexión a la base no va por TLS ni por el socket de Cloud SQL;
- el `JWT_SECRETO` conserva el valor de la plantilla;
- `AUTH_MODO=oidc` sin `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` o `OIDC_REDIRECT_URI`.

Un ambiente mal configurado falla al arrancar, no en la primera petición de un
usuario.

### 9.3 Por qué activar OIDC no cuesta nada

`IngresarAbiertoUseCase` y el flujo OIDC **emiten exactamente el mismo token**.
El resto del sistema —guards, alcance, auditoría, casos de uso— no distingue
entre ambos. Activar Google Workspace es cambiar `AUTH_MODO` y cargar el
cliente OIDC: **no exige tocar una sola línea de lógica de negocio**, ni en el
backend ni en el frontend.

El frontend consulta `GET /auth/modo` y muestra el selector de perfil o el botón
de Workspace según lo que responda **el servidor**. No hay bandera del cliente
que pueda cambiarlo.

### 9.4 OIDC contra Google Workspace

Implementado en `OidcService`, sin dependencias adicionales: verificación RS256
con `node:crypto` contra las claves publicadas por Google. Valida emisor,
audiencia, vencimiento, `nonce` (obligatorio), correo verificado y **dominio
institucional**. El perfil se resuelve contra la base, no contra el token: una
cuenta de Workspace sin perfil activo en SIPRA no entra.

El retiro de un usuario del directorio revoca su acceso automáticamente **en el
siguiente ingreso**: la sesión ya emitida vive hasta su vencimiento (ver §9.7).

#### Flujo (0.17.2)

```
SPA /ingreso ── GET /auth/oidc/inicio ──▶ API: {url, state firmado}
SPA guarda el state completo en sessionStorage ── redirige a Google
Google ── GET /ingreso/callback?code&state ──▶ SPA (IngresoCallbackComponent)
SPA: compara state recibido == guardado · borra code/state de la URL
SPA ── POST /auth/oidc/callback {code, state} ──▶ API
API: verifica firma y vigencia del state · canjea el código · exige el nonce
API ──▶ SPA: SesionDto · establecer() · borra el state temporal · /inicio
```

`OIDC_REDIRECT_URI` apunta al **frontend** (`/ingreso/callback`) y debe estar
registrada tal cual en el cliente OAuth.

### 9.5 El `state` firmado

`state = base64url(carga) . base64url(HMAC-SHA256)`, con la carga
`{ csrf, nonce, exp }`: `csrf` y `nonce` son aleatorios **independientes** de
256 bits cada uno y `exp` vence a los 10 minutos. La clave del HMAC se deriva de
`JWT_SECRETO` con una etiqueta propia; la carga no contiene secretos ni datos
personales. El servidor no guarda nada (sin Redis ni tabla).

El cliente conserva el `state` completo y lo compara al regresar; el servidor
verifica firma y vigencia, recupera el `nonce` y exige que el `id_token` lo
traiga idéntico (comparación en tiempo constante). El `code` y el `state`
viajan por POST, así que no quedan en la URL de la API ni en sus registros.

**Límite aceptado:** el `state` firmado puede reutilizarse dentro de sus 10
minutos por quien posea a la vez el `state` y un `code` válido. El uso único
estricto (invalidar el `state` al consumirlo, con Redis) queda como **mejora
futura**, fuera de P0-A.

### 9.6 Qué está probado y qué no

- **Implementado y probado con simulaciones:** `oidc-service.spec.ts` (state,
  nonce, `id_token`, canje), `auth-controller.spec.ts` (callback, usuarios,
  DTO, matriz del ingreso abierto) y `configuracion-entorno.spec.ts`. Google se
  simula con `fetch` y un par de claves RSA generado en la prueba.
- **Validado contra un proveedor OIDC real: pendiente.** Requiere
  `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` y el URI de retorno registrado.
- **Frontend:** verificado con compilación, tipos, lint y revisión estática.
  **Deuda técnica:** no existe infraestructura de pruebas del frontend (la
  comparación del `state` en el cliente no tiene prueba automatizada); será un
  bloque propio.

### 9.7 Sesión: pendientes conocidos (fuera de P0-A)

El JWT (HS256, `JWT_EXPIRACION`, 8 h por defecto) se guarda en `localStorage`;
no hay cierre de sesión en el servidor, lista de revocación ni consulta del
estado del usuario en cada petición, y el cliente no lee `exp`.

---

## 10. Despliegue en Google Cloud

### 10.1 Los cuatro ambientes

> La solicitud a la Dirección de Tecnología es de **cuatro proyectos separados**
> de Google Cloud —dev, qa, pre y prod—, **no** de cuatro carpetas ni cuatro
> buckets dentro del mismo proyecto. De otro modo se pierde el aislamiento de
> permisos, facturación, secretos y riesgo.

| Ambiente | Datos | Cloud SQL | Autenticación | Almacenamiento |
|---|---|---|---|---|
| `dev` | Sintéticos | `db-g1-small`, zonal | Abierta | Local o GCS |
| `qa` | Anonimizados | `db-g1-small`, zonal | Abierta | GCS |
| `pre` | Anonimizados | `db-custom-2-7680`, zonal | **OIDC** | **GCS** |
| `prod` | Reales, auditados | `db-custom-4-15360`, **regional**, PITR | **OIDC** | **GCS** |

### 10.2 Componentes

| Capa | Servicio | Configuración |
|---|---|---|
| API | Cloud Run | `--no-allow-unauthenticated`, `--ingress=internal-and-cloud-load-balancing`, escala a cero fuera de prod |
| Base de datos | Cloud SQL for PostgreSQL | Sin IP pública, TLS obligatorio, conector por socket |
| Almacenamiento | Cloud Storage | Buckets privados con prevención de acceso público, versionado |
| Frontend | Cloud Storage + CDN | Sin servidor de aplicación que mantener |
| Secretos | Secret Manager | Inyectados como variables; jamás en el código |
| Procesos por lote | Cloud Run Jobs + Cloud Scheduler | Zona horaria `America/Bogota` |
| Cola de trabajo | Cloud Tasks | Absorbe el pico de cierre de periodo |
| Observabilidad | Cloud Logging y Cloud Monitoring | Endpoint `/metrics` compatible con Prometheus |
| IA | API de OpenAI (Responses API; Anthropic como alternativa) | Único componente externo al ecosistema; llave en Secret Manager |

### 10.3 Aprovisionamiento

```bash
cd infra/gcp
./aprovisionar-ambiente.sh dev  cun-sipra-dev  <cuenta-facturacion>
./aprovisionar-ambiente.sh qa   cun-sipra-qa   <cuenta-facturacion>
./aprovisionar-ambiente.sh pre  cun-sipra-pre  <cuenta-facturacion>
./aprovisionar-ambiente.sh prod cun-sipra-prod <cuenta-facturacion>

./tareas-programadas.sh dev cun-sipra-dev
```

El script crea proyecto, APIs, Artifact Registry, Cloud SQL, buckets privados,
secretos, cuenta de servicio de mínimo privilegio y cola de Cloud Tasks. Al
terminar **verifica explícitamente que los buckets no sean públicos**.

Las contraseñas se generan con `openssl rand` y se cargan directamente en
Secret Manager: **no se envían por correo ni quedan en el historial de la
terminal**.

### 10.4 Despliegue

```bash
gcloud builds submit --config infra/gcp/cloudbuild.yaml \
  --substitutions=_AMBIENTE=qa,_REGION=us-central1
```

Diez pasos: dependencias → lint → pruebas → **aislamiento** → imagen →
publicación → frontend → migraciones → API → web.

**Sin pruebas verdes no se construye imagen. Sin la prueba de aislamiento en
verde no hay despliegue.**

Las migraciones corren como Cloud Run Job antes del despliegue, usando el
conector de Cloud SQL y los secretos, sin abrir la base a la red.

#### 10.4.1 Despliegue local sin Cloud Build (`infra/gcp/desplegar-local.cmd`)

**Estado: guion preparado y no ejecutado.** Es el procedimiento real mientras la cuenta institucional no pueda usar
Cloud Build ni administrar el IAM del proyecto (patrón ProySocial): Windows + Docker Desktop → `docker build` →
Artifact Registry → `docker push` → Cloud Run.

Se usa en `dev`, en el proyecto `it-fab-contenido-edu-3` (`us-east1`), sobre la instancia compartida
`proysocial-piloto-sql`: base `sipra`, `sipra_migrator` para migrar y `sipra_app` para ejecutar. Todos los valores son
parametrizables por variable de entorno.

**Una etapa por invocación**, sin cadena automática. Las etapas que cambian la nube piden escribir `SI`, y la reanudación
pide escribir el id de la ejecución.

| Etapa | Qué hace |
|---|---|
| `verificar` | Git limpio, Docker, sesión de gcloud, registro, instancia y existencia de los secretos (nunca su valor) |
| `construir` | `docker build` de API y web con la etiqueta = commit, más una prueba de humo de la imagen sin red |
| `publicar` | `docker push` |
| `migraciones` | Job `sipra-migraciones-dev` con `sipra_migrator` y solo su secreto (despliega y ejecuta) |
| `evaluacion-s3` | Despliega, **sin ejecutar**, el Job `sipra-evaluacion-s3-dev` (§7.40) |
| `evaluacion-s3-estado`, `-reanudar <id>`, `-trabajar` | Ejecutan ese Job |
| `api` | `sipra-api-dev` |
| `web` | `sipra-web-dev` |
| `comprobar` | Salud y ejecuciones (solo lectura) |

Detalle de la etapa `api`:
- contingencia S3 apagada (`AWS_S3_CONTINGENCIA_ENABLED=false`, `CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO=false`), sin
  secretos AWS, `IA_DRIVER=simulado`, sin rescate IA ni decisión automática;
- `AUTH_MODO` sin valor por defecto. Con `oidc` el servicio es público y la autenticación la hace la aplicación. Con
  `abierto` (solo dev) queda **privado**.

**Nunca:** Cloud Build, `permisos.sh`, IAM del proyecto, crear, regenerar o leer secretos, contraseñas en argumentos,
crear evaluaciones S3 ni listar S3. La imagen se identifica por el commit, y el guion se niega a construir con cambios
sin confirmar.

### 10.5 Cuenta de servicio

Roles concedidos, y solo estos:

`cloudsql.client` · `secretmanager.secretAccessor` · `logging.logWriter` ·
`monitoring.metricWriter` · `cloudtrace.agent` · `cloudtasks.enqueuer`

El acceso a Storage se concede **sobre el bucket de documentos únicamente**, no
sobre todo Storage del proyecto.

### 10.6 Dimensionamiento

El sistema **no se dimensiona por promedio sino por pico**. La carga se
concentra en las últimas dos semanas del periodo, con 40.000 a 50.000
documentos.

En consecuencia: procesamiento asíncrono por cola, escalado automático,
procesamiento nocturno en lote y **prioridad para el cargue en curso**, de modo
que un estudiante que carga el último día no quede detrás de miles de trabajos.

Una infraestructura dimensionada al promedio falla en el cierre de periodo.

### 10.7 Respaldo y recuperación

Respaldo diario con retención de 30 días. Recuperación a un punto en el tiempo
en producción. Versionado en el bucket de documentos. Objetivo de recuperación:
4 horas. Punto objetivo de recuperación: 1 hora. Prueba de restauración
semestral documentada.

### 10.8 Transferencia internacional

Google Cloud no dispone de región en Colombia; las más próximas están en Brasil
y Chile. **El alojamiento fuera del territorio nacional constituye transferencia
internacional de datos personales y debe documentarse.** Corresponde a la
Dirección Jurídica verificar la situación de las jurisdicciones efectivamente
utilizadas contra la Circular Externa 005 de 2017 de la Superintendencia.

---

### 10.9 Puesta en marcha: una sola acción manual

El proyecto se aprovisiona con `infra/gcp/arranque-unico.sh`, que se ejecuta una
vez desde Cloud Shell —ya autenticado— y es idempotente. Crea servicios, Cloud
SQL, bucket privado, secretos, colas, la identidad de la aplicación con mínimo
privilegio y la autorización de despliegue para GitHub.

**Sin claves descargables.** GitHub Actions no guarda un archivo de credenciales:
se autentica por federación de identidades contra Google, y la confianza queda
atada por condición a un único repositorio. Ningún otro repositorio, propio o
ajeno, puede pedir credenciales de este proyecto; y revocar el acceso es quitar
un vínculo en la nube, no perseguir una clave que ya circuló.

**Cambio de repositorio (14 de octubre de 2026).** El proveedor de identidades
de `dev` se creó cuando el código vivía en `ironfuentes-netizen/Productoacademico`,
y tanto la condición del proveedor como el `principalSet` llevan ese nombre.
`arranque-unico.sh` usa ya `ironfuentes-netizen/sipra-practicas` por defecto y,
si el proveedor existe, actualiza su condición al volver a ejecutarse. A mano
equivale a:

```bash
gcloud iam workload-identity-pools providers update-oidc github \
  --location=global --workload-identity-pool=github \
  --attribute-condition="assertion.repository=='ironfuentes-netizen/sipra-practicas'"
gcloud iam service-accounts add-iam-policy-binding \
  sipra-despliegue@cun-it-fab-contenido-practicas.iam.gserviceaccount.com \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/<número del proyecto>/locations/global/workloadIdentityPools/github/attribute.repository/ironfuentes-netizen/sipra-practicas"
```

Y, para que el repositorio antiguo deje de poder desplegar,
`remove-iam-policy-binding` con el mismo rol y el `principalSet` de
`ironfuentes-netizen/Productoacademico`.

De ahí en adelante todo despliegue sale de `git push`: el flujo corre lint,
la suite completa de pruebas (583) y la de aislamiento entre empresas —bloqueante— antes de tocar
la nube, publica las dos imágenes, aplica migraciones y catálogos como paso
propio, despliega y comprueba que la plataforma responde.

**El frontend expone la API bajo su mismo origen.** El contenedor de nginx
recibe la URL del servicio de la API y la sirve bajo `/api`, así que el paquete
de Angular sigue llamando a rutas relativas: sin host embebido, sin CORS y sin
balanceador. La misma imagen sirve para cualquier ambiente.

> **Sobre los ambientes.** El primer despliegue va a `cun-it-fab-contenido-practicas`,
> el proyecto asignado a prácticas, como ambiente `dev`. El estándar pide cuatro
> proyectos separados —dev, qa, pre y prod— para no compartir facturación,
> permisos ni radio de impacto entre ambientes; el script recibe proyecto,
> región y ambiente como parámetros, así que sumar los otros tres es el mismo
> comando con otros argumentos, no otro trabajo.


### 10.10 Cloud SQL por IP privada: por qué no se usa el conector

Aprovisionar y conceder son capacidades distintas. La cuenta que puso en
marcha el ambiente tiene `roles/iam.admin` y `roles/iam.serviceAccountAdmin`
sobre el proyecto y hereda lo necesario para crear recursos, pero **no puede
modificar la política de IAM del proyecto**. Y el conector de Cloud SQL —el
socket `/cloudsql/…` que usan Cloud Run y Cloud Build— exige que la cuenta de
servicio tenga `roles/cloudsql.client`, un rol que Google Cloud solo permite
conceder a nivel de proyecto: no existe política de IAM sobre una instancia.

En lugar de esperar una autorización, se elimina la necesidad del rol. La
aplicación llega a la base **por IP privada dentro de una VPC del proyecto**:

| Pieza | Recurso | Lo crea |
|---|---|---|
| Red | `sipra-red` (modo personalizado) | `infra/gcp/red-privada.sh` |
| Subred | `sipra-subred-<región>`, `10.10.0.0/24`, acceso privado a APIs de Google | ídem |
| Rango para servicios de Google | `sipra-rango-servicios`, `/20`, propósito `VPC_PEERING` | ídem |
| Emparejamiento | `servicenetworking.googleapis.com` ↔ `sipra-red` | ídem |
| Instancia | `sipra-<ambiente>` adherida a la red, **sin IP pública** | ídem |
| Salida de Cloud Run | *Direct VPC egress*, solo rangos privados | `desplegar.sh` |

Nada de esto pasa por IAM del proyecto: es red, y la red la administra quien
crea recursos. `desplegar.sh` detecta si la instancia tiene IP privada y elige
el modo: con ella, `--network/--subnet` y `DB_HOST`; sin ella, el conector y
`DB_SOCKET_PATH`. El código de la aplicación no distingue uno del otro.

**Y es la configuración correcta, no un rodeo.** Google recomienda IP privada
para Cloud SQL: la instancia deja de tener superficie en internet y solo la
alcanza lo que vive en la VPC. El conector resuelve un problema —llegar a una
base con IP pública sin abrirla— que la red privada no tiene. La conexión va
además cifrada (`DB_SSL=true`).

**Lo que sí sigue exigiendo IAM de proyecto** y queda pendiente para cuando
alguien con `roles/resourcemanager.projectIamAdmin` lo conceda a
`sipra-app-<ambiente>`: `roles/logging.logWriter` y
`roles/monitoring.metricWriter`. Sin ellos la plataforma funciona —Cloud Run
recoge la salida estándar del contenedor por su cuenta— pero la aplicación no
puede escribir registros estructurados ni métricas propias en Cloud
Monitoring. `infra/gcp/permisos.sh` lo intenta en cada despliegue y, mientras
falle, imprime la orden exacta.

**Alternativas descartadas.** Abrir la IP pública de Cloud SQL a `0.0.0.0/0`
con contraseña y certificado, o sacar la base de desarrollo fuera del
proyecto. Ambas resuelven el bloqueo hoy y ambas cambian la postura de
seguridad del ambiente; la red privada lo resuelve sin cambiarla.

---

## 11. Observabilidad

Endpoint `/api/v1/metrics` en formato Prometheus, protegido con `METRICAS_TOKEN`
(`Authorization: Bearer`; ver §6.4). En local, `infra/docker/prometheus.yml` lo
consulta con `credentials_file` (`infra/docker/metricas.token`, fuera de git).

### 11.1 Cuatro señales de oro

| Métrica | Alerta |
|---|---|
| `http_requests_total` | Tráfico y tasa de errores 5xx > 1 % durante 5 min |
| `http_request_duration_seconds` | P95 > 500 ms durante 10 min |
| Saturación (`sipra_*` por defecto) | CPU > 80 % sostenido 15 min |

### 11.2 Métricas de negocio

| Métrica | Para qué |
|---|---|
| `sipra_documentos_procesados_total` | Volumen por tipo, banda y estado |
| `sipra_documentos_auto_aprobados_total` | **Tasa de auto-aprobación: el indicador clave del proyecto** |
| `sipra_pipeline_duracion_seconds` | Latencia del pipeline, con y sin cortocircuito |
| `sipra_ia_costo_usd_total` | Consumo real contra el tope presupuestal |
| `sipra_practicas_bloqueadas_arl` | Prácticas detenidas por la compuerta |
| `sipra_obligaciones_vencidas` | Obligaciones vencidas por tipo |
| `sipra_vacantes_bloqueadas_antidiscriminacion_total` | Evidencia del filtro |
| `sipra_accesos_fuera_de_alcance_total` | Detección de uso anómalo |

**Alerta destacada:** si la auto-aprobación cae por debajo del 60 %, el cuello
de botella del tutor reaparece. La regla está en
`infra/docker/alertas.yml` y su descripción lo explica.

---

## 12. Operación local

```bash
git clone https://github.com/ironfuentes-netizen/sipra-practicas.git
cd sipra-practicas
cp .env.example .env          # ajustar JWT_SECRETO

npm install
npm run infra:up              # PostgreSQL 18 y Redis por Docker
npm run migration:run
npm run catalogos:cargar      # catálogos oficiales, con verificación de completitud
npm run catalogos:estado      # informe de cobertura
npm run seed                  # datos sintéticos

npm run dev                   # API en :3000 · web en :4200
```

| Recurso | URL |
|---|---|
| Aplicación | http://localhost:4200 |
| API | http://localhost:3000/api/v1 |
| Documentación OpenAPI (solo `dev`) | http://localhost:3000/docs/dev-only/swagger |
| Métricas (con `METRICAS_TOKEN`) | http://localhost:3000/api/v1/metrics |
| Grafana (perfil `observabilidad`) | http://localhost:3001 |

**Reiniciar `ng serve` cuando cambie `angular.json`.** El servidor de desarrollo lee la lista `styles` solo al
arrancar; ni el modo watch ni HMR la recargan. Desde la 0.27.0 los tokens y Geist viven en hojas propias
(`estilos/tokens.css`, `estilos/ambiente.css`, `@fontsource-variable/*`); un servidor arrancado antes sirve solo
`estilos.css`, que usa esas variables sin definirlas, y la aplicación entera sale sin estilos (Times, sin shell ni
layout). Remedio: detener `npm run dev:web`, volver a iniciarlo y recargar sin caché. La prueba
`pruebas/estilos-globales.spec.ts` vigila la configuración y las variables, no el proceso en ejecución.

### 12.1 Perfiles sembrados

| Perfil | Correo | Qué demuestra |
|---|---|---|
| Estudiante | `laura.ramirez@estudiante.cun.edu.co` | Ve solo su expediente, sin señal interna |
| Estudiante | `andres.mora@estudiante.cun.edu.co` | Práctica detenida por la compuerta ARL |
| Tutor | `tutor.negocios@cun.edu.co` | Bandeja de estudiantes por señal de riesgo |
| Coordinador de prácticas | `coordinacion.practicas@cun.edu.co` | Área de Prácticas: registro FUR administrativo, usuarios, periodos, sincronización (es el que ofrece el selector) |
| Coordinador (consulta) | `analista.practicas@cun.edu.co` | Coordinación con permiso de **consulta**: ve todo, no escribe. Sigue siendo `coordinador`: G1 no reasigna perfiles |
| Director | `direccion.practicas@cun.edu.co` | Gobierno operativo institucional (G1) |
| Analista de prácticas | `analista.ingenierias@cun.edu.co` | Perfil propio (G1), restringido a `ESC-ING` con el mismo mecanismo que la coordinación |
| Coordinador de escuela | `coordinacion.ingenierias@cun.edu.co` | Alcance limitado a `ESC-ING` |
| Auxiliar | `auxiliar.practicas@cun.edu.co` | Portal de ARL: valida, decide y remite el certificado |
| Administrador | `admin.practicas@cun.edu.co` | Alcance institucional, auditoría, empresas |
| Empresa | `camila.restrepo@logisticasandinas.com.co` | Solo sus practicantes |
| Extensión | `extension.bolsa@cun.edu.co` | Bolsa de empleo y reportes |

### 12.2 Escenarios funcionales sintéticos (E01–E20, solo `dev`)

Veinte estudiantes SINTÉTICOS, cada uno con una práctica en una situación del proceso, para validar la aplicación con
usuarios en `dev` (local o el desplegado en GCP). No reemplazan ni tocan las semillas base (§12.1).

```bash
# Local (base de desarrollo) — o contra la base de dev en GCP a través del Cloud SQL Auth Proxy en 127.0.0.1
SIPRA_AMBIENTE=dev npm run seed:escenarios --workspace=@sipra/api -- crear --base sipra_dev
SIPRA_AMBIENTE=dev npm run seed:escenarios --workspace=@sipra/api -- verificar --base sipra_dev
# Solo si los escenarios se sembraron con la versión anterior (PDF genéricos): reemplaza sus archivos
SIPRA_AMBIENTE=dev npm run seed:escenarios --workspace=@sipra/api -- actualizar-documentos --base sipra_dev
```

- **Código.** `seeds/escenarios-practicas.datos.ts` (quiénes y qué situación), `escenarios-practicas.construccion.ts`
  (construcción con el dominio), `escenarios-practicas.verificacion.ts` (guardas y comprobaciones) y la herramienta
  `sembrar-escenarios-practicas.ts`. Documentos: `documentos-sinteticos.ts` (generador reutilizable) y
  `escenarios-practicas.documentos.ts` (qué documento lleva cada versión). Pruebas: `test/escenarios-practicas.spec.ts` y
  `test/documentos-sinteticos.spec.ts`.
- **Con el dominio, no con SQL a mano.** La práctica nace `inscrita` y llega a su estado por `Practica.transicionarA`
  (compuerta ARL y responsable de la ARL incluidos), `calificar` y `cerrar`. Antes se validan la modalidad ofertada,
  las fechas hábiles dentro del periodo (`validarFechasDePractica`) y la duración (`RequisitosDomainService`). Los
  documentos siguen el ciclo de `Documento` (análisis → revisión → `aprobar`/`devolver`/`marcarIlegible`). EPS y acta
  se registran con `ValidacionEps`/`ValidacionActa`, y la comparación del acta la calcula `recalcularComparacion`.
  Las obligaciones salen de `ObligacionesDomainService`. Se persiste con los mappers reales, con INSERT estricto.
- **Guardas.**
  - `SIPRA_AMBIENTE` exactamente `dev`, sin valor por defecto: qa, pre y prod se rechazan.
  - `--base` igual a `current_database()` y sin nombre de otro ambiente.
  - Conexión local (o Cloud SQL Auth Proxy) o socket de Cloud SQL.
  - Se aborta si algún usuario ajeno usa un correo o documento de los escenarios.
- **Idempotente.**
  - IDs fijos y reconocibles `00000000-0000-4000-8e5c-TTNN…` (TT tipo, NN escenario). No chocan con `…-8000-…`
    (semillas base), `…-9xxx-…` (carga) ni `5eed1000-…` (reportes).
  - Un escenario cuya práctica ya existe no se toca; cada escenario va en su propia transacción.
  - No borra nada (tampoco los tres estudiantes base) y no escribe auditoría: es carga de datos, como `ejecutar-semillas.ts`.
- **Sin PII real.**
  - Correos `prueba.estudianteNN@estudiante.cun.edu.co`, nombres «Estudiante Sintético Escenario ENN».
  - Documentos del rango reservado `199900NN7D` con dígito de verificación NUIP válido (`Pdf417DomainService.verificarNumero`).
  - Un PDF institucional SINTÉTICO por versión (ver «Documentos de capacitación» más abajo), guardado con el puerto de
    almacenamiento configurado (local o el bucket GCS de dev): «Ver documento» funciona con los visores actuales.
  - La salida solo muestra códigos, conteos e IDs.
- **Docentes.**
  - Se reparten entre los `tutor` activos con alcance sobre la escuela del programa, al de menor carga.
  - Si ninguno cubre la escuela, va al de menor carga en general y la verificación lo avisa.
- **Programas.** Los del catálogo de matrícula disponible en dev (SINU simulado):
  - `ADM-PRO` (profesional, `ESC-NEG`);
  - `SIS-TGO` (tecnólogo, `ESC-ING`);
  - `COM-TEC` (técnico, `ESC-COM`).
  - `ESC-SOC` no tiene programa en ese catálogo: no se inventa uno.
  - El SINU simulado responde por documento a las 20 matrículas sintéticas, porque la carta las exige. No entran en
    el listado por periodo ni en la sincronización de docentes.
- **Periodos.** Los sembrados: 2026B, 2026C, 2026D, 26V05, 26V06, 26P05 y 26P06. Si falta alguno, la herramienta
  aborta y no crea periodos.
- **`verificar`** comprueba:
  - 20 estudiantes y 20 prácticas, rol estudiante, activos;
  - correos y documentos únicos (también frente al resto de usuarios);
  - patrón sintético; sin huérfanos;
  - docente válido, periodo existente y fechas dentro de él, programa del catálogo;
  - estado coherente (compuerta ARL; cierre con nota y fecha);
  - los tres estudiantes base presentes;
  - el archivo de cada documento en el almacenamiento con su huella;
  - documentos: PDF no vacío, marca sintética en los metadatos, ruta de la práctica, sin duplicados (ruta, huella,
    versión), nombres naturales;
  - contenido: E07 coincide, E08 muestra otra identificación, E09 la expedición vencida, E06 y E10 son escaneos sin
    capa de texto, E12 coincide, E13 cambia el responsable de la ARL, E14 la remuneración (texto del PDF leído con
    pdf.js); E11 con dos versiones; E15 y E16 con todo lo exigido aprobado;
  - lecturas registradas coherentes (coincidencia, vigencia y discrepancia crítica de EPS y actas).

**Documentos de capacitación (0.71.0).** Para que el docente tenga que LEER el documento y contrastarlo con SIPRA, como
en la operación real:

- **Plantillas propias** (pdfkit, carta, una página, determinista): certificado EPS, certificado ARL, acta de inicio de
  práctica, plan de mejoramiento, formato seguimiento final PSO-F012 y certificación de finalización. Membrete, logo
  vectorial, número y fecha, tablas, firmas manuscritas dibujadas, sello, QR, pie y número de página.
- **Emisores ficticios.**
  - EPS: «Salud Andina EPS», «Bienestar Integral EPS» y «Nueva Vida Salud».
  - ARL: «Protección Laboral Andina ARL».
  - Organizaciones: la empresa sintética de las semillas base o, si la base no la tiene, «Servicios Empresariales Andinos
    S.A.S.». Nunca una empresa real registrada en dev.
  - Modalidades articuladas: «Fundación Tejido Comunitario Andino».
  - NIT del rango 99999xxxx (no asignado), dominios `.example` (RFC 2606), teléfonos con prefijo 000.
  - Jefes y firmantes con nombres inventados.
  - Logos, sellos y firmas se dibujan con primitivas: nada copiado de una persona u organización real.
- **Salvaguardas.**
  - Pie discreto en todas las páginas: «SIMULACIÓN SIPRA · DOCUMENTO SINTÉTICO · SIN VALIDEZ».
  - Metadatos: `Subject` con esa marca y `Keywords` con `SIMULACION-SIPRA`; `verificar` la busca.
  - El QR contiene un texto de simulación, sin URL.
- **Sin pistas.** Los PDF no anuncian errores. Las discrepancias son de negocio y se descubren comparando con SIPRA:
  - E08: otra identificación;
  - E09: expedición del 2 de marzo de 2026;
  - E13: «Afiliación a ARL a cargo de: la institución (CUN)» frente a «empresa» en SIPRA;
  - E14: «No remunerada» frente a remunerada.

  Los nombres de archivo son naturales (`certificado-afiliacion-2026.pdf`, `acta-inicio-practica.pdf`,
  `plan-mejoramiento-v1.pdf`/`-v2.pdf`, `formato-seguimiento-final.pdf`, `certificacion-finalizacion.pdf`). El código
  E01–E20 solo existe en los datos internos y en la salida técnica.
- **Coherencia con lo registrado.** La lectura sintética que se guarda en la base (EPS leída, número, expedición;
  remuneración y responsable de ARL del acta) sale de las MISMAS funciones que el PDF: la Mesa muestra lo que el
  documento dice.
- **Versiones y escaneos.**
  - E11: la v1 omite el cronograma (motivo de la devolución) y la v2 lo incluye, con la misma identidad visual.
  - E06 (EPS, lectura insuficiente) y E10 (plan ilegible) son escaneos degradados, con inclinación, contraste bajo,
    ruido, una zona borrosa y JPEG. Siguen siendo PDF válidos, sin capa de texto, aptos para OCR y revisión.
- **Almacenamiento.**
  - Ruta `practicas/<práctica>/<tipo>/<nombre opaco derivado del id del documento>`.
  - Se escribe con el puerto de almacenamiento: local o el bucket GCS de dev, nunca directo.
  - Repetir reescribe el mismo objeto, sin duplicar.
- **`actualizar-documentos`.**
  - Para escenarios sembrados con la versión anterior. Regenera cada PDF con los datos que YA están en la base (práctica
    y versión).
  - Actualiza solo nombre, ruta, tamaño y huella del documento, y la EPS leída de la validación sintética.
  - Idempotente; no borra el archivo anterior. Los nombres de jefe de esas prácticas antiguas se conservan.

| Esc. | Situación | Estado | Periodo · modalidad |
|---|---|---|---|
| E01 | Recién inscrito (con docente, sin documentos) | Inscrito | 26V06 · pasantía |
| E02 | Inscrito sin docente | Inscrito | 26P06 · social |
| E03 | En práctica normal (iniciales aprobados) | En práctica | 2026D · pasantía |
| E04 | En práctica sin documentos, inicio pasado | En práctica | 26P05 · Estado Joven |
| E05 | **Sustituto** de «0 documentos exigidos»: la matriz oficial exige documentos en TODAS las modalidades. Combinación de funciones (sin compuerta ARL), sin documentos | En práctica | 2026D · combinación de funciones |
| E06 | EPS cargada, lectura insuficiente: pendiente en la Mesa | Inscrito (documentación) | 26V06 · pasantía |
| E07 | EPS válida (coincide, vigente): lista para aprobar | Inscrito | 26P06 · investigación |
| E08 | EPS inconsistente (documento distinto, bandera crítica) | Inscrito | 2026D · monitoría |
| E09 | EPS vencida | Inscrito | 26V06 · pasantía |
| E10 | Plan de mejoramiento ilegible | En práctica | 2026D · pasantía |
| E11 | Plan devuelto (v1) y reenviado (v2 en revisión) | En práctica | 26P05 · social |
| E12 | Acta correcta (sin discrepancia crítica) | Inscrito (validación) | 2026D · pasantía |
| E13 | Acta inconsistente: ARL = CUN frente a empresa | Inscrito (validación) | 26P06 · pasantía |
| E14 | Acta «no remunerada» frente a SIPRA «remunerada»: probar la corrección administrativa controlada | Inscrito (validación) | 26V06 · pasantía |
| E15 | Listo para cierre normal: 100 % aprobado, nota 4,2, «Evalúa tu proceso» sin responder | En práctica | 26V05 · pasantía |
| E16 | Como E15 con «Evalúa tu proceso» respondido, nota 3,9 | En práctica | 26P05 · pasantía |
| E17 | Cierre excepcional: nota 3,8 y faltan documentos | En práctica | 2026C · social |
| E18 | Reprobado (nota 2,4) | Reprobado | 2026C · pasantía |
| E19 | Cerrado aprobado (nota 4,6) | Cerrado | 2026B · pasantía |
| E20 | Carta: periodo con límite de registro conocido (26V06, 16-ene-2027). «No vigente» se prueba moviendo ese límite desde gestión de periodos | Inscrito | 26V06 · pasantía |

Despliegue: el cambio del SINU simulado (matrículas por documento) llega a dev en GCP con el siguiente despliegue de
la API; sin él, la carta de los escenarios avisa que no encuentra la matrícula. Los documentos sintéticos no requieren
despliegue: los escribe la herramienta, desde el PC, en el almacenamiento de dev.

### 12.3 Capacitación docente: escenarios independientes por docente (solo `dev`)

Cada docente activo recibe su PROPIO grupo con los 20 escenarios de §12.2: 20 estudiantes sintéticos, sus prácticas,
documentos (49 PDF), validaciones, obligaciones y bitácora. El docente entra con su cuenta y los encuentra en los
módulos de siempre (Prácticas, expediente, mesas). Lo que haga en su grupo no toca el de otro docente ni los 20
escenarios base, que se conservan.

```bash
# Plan (solo lee; funciona también ANTES de migrar)
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- planificar --base sipra_dev --almacen local
# Crear los grupos que falten (idempotente)
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- crear       --base sipra_dev --almacen local [--docente <uuid>]
# Integridad, asignación, documentos y aislamiento
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- verificar   --base sipra_dev --almacen local [--docente <uuid>]
# Restablecer UN docente (el código lo muestra «planificar»)
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- restablecer --base sipra_dev --almacen local --docente <uuid> --confirmar RESTABLECER-G001-V01 --administrador <uuid>
```

- **Código.**
  - Migración `1756000035000-CapacitacionDocente`.
  - Herramienta en `seeds/`: `capacitacion-docente.datos.ts` (identificadores, nombres, alcance, clasificación),
    `capacitacion-docente.retiro.ts` (retiro por el dominio) y `sembrar-capacitacion-docente.ts`.
  - Reutiliza la construcción, la verificación y el generador de PDF de §12.2 con un «espacio» de IDs y estudiante
    por grupo (`ContextoEscenario.espacio`, `PatronSintetico`).
  - Lectura para la API: `CapacitacionLecturaPort` → `CapacitacionLecturaAdapter`.
  - Pruebas: `test/capacitacion-docente.spec.ts` y `apps/web/pruebas/capacitacion-docente.spec.ts`.
- **Registro.**
  - `capacitacion_grupos`: número de grupo 1–899, docente único, generación 1–99 y conteo de restablecimientos.
  - `capacitacion_practicas`: práctica → grupo (NULL = escenario base), generación, escenario E01–E20 y vigencia.
  - Un CHECK ata el ID de la práctica a su grupo y generación; un índice único impide dos escenarios vigentes iguales
    en un grupo. `sipra_app` tiene SELECT, INSERT y UPDATE, sin DELETE.
- **Identificadores.** Espacio propio, que no choca con los de §12.2 ni con las semillas:
  - IDs `00000000-0000-4GGG-aVVV-TTNN…` (GGG grupo, VVV generación);
  - documentos `19GGGVVNN` + DV NUIP válido;
  - correos `nombre.apellido.cGGGVVNN@estudiante.cun.edu.co`;
  - nombres ficticios realistas, deterministas y distintos dentro del grupo.
- **Quién recibe grupo.** `tutor` activo, con permiso `escritura` y no sintético (ni `00000000-0000-…` ni correo de
  prueba). Los demás se REPORTAN en `planificar` con su motivo: `cuenta_sintetica`, `inactivo`, `solo_consulta`,
  `sin_programa` (sus escuelas existen pero ninguna tiene programa, hoy `ESC-SOC`). No se inventan asignaciones ni se
  amplían permisos. **Un docente sin escuela asignada SÍ recibe grupo** (0.73.0, caso de los 12 docentes
  institucionales de dev): sus escenarios usan los programas válidos del catálogo y su cuenta no cambia (sigue sin
  escuelas); su acceso a ellos es por pertenencia al grupo.
- **Alcance.** Cada escenario conserva su programa si el docente lo tiene; si no, toma por turno uno de los programas
  de sus escuelas o, si no tiene escuelas, del catálogo de matrícula (`ADM`/`ESC-NEG`, `SIS`/`ESC-ING`,
  `COM`/`ESC-COM`). Periodo, modalidad, fechas y situación no
  cambian. El docente queda asignado en 19 prácticas; **E02 queda sin docente** para el ejercicio de asignación
  administrativa.
- **Permisos y aislamiento (0.73.0).** No se crea ningún permiso ni rol. Para las prácticas REALES la matriz de §5 no
  cambia. Para los escenarios de capacitación, el DOCENTE queda aislado aunque comparta escuela con otros:
  - **Regla.** Un docente alcanza un escenario de capacitación solo si es el dueño del grupo o su tutor asignado.
    Consecuencias: E02 (sin docente) lo ve el dueño del grupo; si administración le asigna otro tutor, ese tutor también
    lo alcanza; los 20 escenarios base solo los ve su tutor asignado.
  - **Dónde se aplica.**
    - En el dominio: `Practica.visiblePara` usa `DatosPractica.capacitacion`, que el repositorio adjunta al leer
      (`PracticaRepositoryAdapter.conCapacitacion`, una consulta por lote). Así quedan cubiertos expediente, historial,
      documentos (listar, abrir, descargar, decidir), bitácora y calificación, cierre, carta, solicitud de ARL, ADRES y
      los casos de las mesas. Un acceso ajeno responde 404 genérico y queda auditado (`acceso_fuera_de_alcance`).
    - En SQL, con el mismo predicado (`capacitacion-sql.ts`), en todo lo que el docente consulta por escuela: listado
      de prácticas (`capacitacionPropiaDe`, que fija el caso de uso y no el cliente), cola de las Mesas de RUT y de
      Cámara, expediente documental, tablero de cumplimiento, detalle analítico y CSV, reporte SGP de prácticas y
      costos de IA por estudiante. El listado vuelve a filtrar con `visiblePara` como segunda barrera.
  - **Pertenencia al grupo (docentes sin escuela).** El alcance del docente se expresa en SQL igual que en
    `visiblePara`: prácticas de sus escuelas, las que tiene asignadas y los escenarios VIGENTES de su grupo
    (`FiltroPracticas.alcanceDocente`, `sqlCapacitacionPropia`), en el listado, el expediente documental, el
    cumplimiento y la cola RUT/Cámara. La bitácora reconoce al dueño del grupo como docente, la carta
    de un escenario se resuelve por `visiblePara` (no por escuela) y la asignación administrativa del E02 acepta como
    tutor al dueño del grupo aunque no tenga escuela. Un docente sin escuela no gana NINGÚN acceso a prácticas reales:
    solo las que ya tenga asignadas como tutor (sin cambios). Los reportes SGP, la analítica y los costos de IA siguen
    acotados a escuelas, sin cambios: para él quedan vacíos.
  - **Quién no cambia.** Administración conserva el acceso institucional a todos los grupos. Coordinación, analista,
    director, auxiliar y extensión conservan su alcance de siempre (por escuela o institucional). Las mesas de EPS y de
    Actas no las opera el docente.
  - **Residual.** Los conteos agregados sin identidades (totales de la analítica, supervisión de mesas, reporte de
    fuentes) siguen contando los escenarios de la escuela.
  - Lo que solo hace administración (asignar el docente de E02, corrección administrativa de E14) sigue igual.
- **Documentos.** El mismo generador institucional de 0.71.0 (emisores ficticios, marca de simulación en el pie y en
  los metadatos, sin pistas), con los datos del estudiante del grupo. Rutas
  `practicas/<práctica del grupo>/<tipo>/<nombre opaco>`: ningún grupo comparte archivo con otro.
- **Etiqueta y filtros.**
  - `GET /api/v1/practicas` agrega `capacitacion`. Perfiles internos: `{ etiqueta: 'Capacitación' }`. Administración
    también recibe grupo, docente responsable, escenario y título. Estudiante y empresa: `null`.
  - Filtros: `capacitacion=solo|excluir` (internos), y `retiradas`, `capacitacionDocente` y `capacitacionEscenario` solo
    administración (`filtroCapacitacionPara` descarta los demás).
  - El listado excluye SIEMPRE las prácticas retiradas, salvo `capacitacion=retiradas`.
  - Web: etiqueta discreta «Capacitación» junto al nombre, y en el panel de filtros Capacitación, Docente responsable y
    Escenario (los dos últimos solo administración). Estado, escuela y programa usan los filtros de siempre.
  - El docente nunca ve el código ni el título del escenario: revelarían la inconsistencia que debe encontrar.
- **Cartas.** El SINU simulado responde la matrícula de un documento del rango de capacitación solo si su estudiante
  está activo y tiene práctica vigente de un grupo; programa y periodo salen de esa práctica.
- **Restablecer** (un docente, con `--docente`, `--confirmar RESTABLECER-Gnnn-Vnn` y `--administrador <uuid>`):
  - es un acto ADMINISTRATIVO: `--administrador` debe ser un usuario administrador activo;
  - en la misma transacción se escribe un registro de auditoría inmutable `capacitacion_grupo_restablecido`
    (actor = el administrador; entidad `capacitacion_grupo`, id = el docente; metadatos: grupo, generación retirada y
    nueva, y conteos; sin nombres, correos ni documentos);
  - las generaciones anteriores se conservan en `capacitacion_practicas` (no vigentes, con fecha de retiro) junto con
    sus prácticas, documentos y decisiones: la trazabilidad es completa;
  - auditoría, evidencias, consentimientos y cartas son inmutables; por eso no se borra NADA;
  - se crea una generación NUEVA (IDs, estudiantes, documentos y archivos nuevos);
  - la anterior se RETIRA por el dominio: la práctica llega a un estado final (anulada; en práctica → suspendida →
    cancelada; los finales quedan igual), lo pendiente se devuelve para que salga de las mesas (documentos, EPS y actas,
    motivo `otro` en el acta) a nombre del administrador que restablece, y los estudiantes quedan inactivos;
  - avance optimista de la generación: dos ejecuciones simultáneas no restablecen dos veces;
  - otros docentes, escenarios base y datos reales no se tocan.
- **Guardas.** Las de §12.2 (`SIPRA_AMBIENTE=dev`, `--base` = `current_database()`, conexión local o Cloud SQL Auth
  Proxy) más `--almacen`:
  - con `STORAGE_DRIVER=gcs` debe coincidir con `GCS_BUCKET`, no parecer de qa/pre/prod y existir;
  - en local, `--almacen local`;
  - se aborta si un usuario ajeno usa un correo o documento del grupo.
  La herramienta no escribe auditoría (carga de datos) y su salida solo lleva IDs, códigos y conteos.
- **`verificar`.**
  - Por grupo: 20 estudiantes y 20 prácticas vigentes, registro completo, comprobaciones de §12.2 con el patrón del
    grupo, docente en 19 y E02 sin docente, escuelas dentro del alcance, documentos del rango, archivos presentes con
    huella y marca, y el PDF de E07 con SU estudiante.
  - Global: ningún documento de identidad repetido, ningún documento de capacitación colgado de otro grupo o de una
    práctica real, y ninguna práctica real en el registro.

**Probado en local (16-dic-2026)**, en una transacción revertida sobre `sipra_dev` con la migración aplicada dentro de
ella: 122 comprobaciones, 0 fallas; al revertir no queda ninguna fila ni tabla. Se comprobó:
- crear 4 grupos (80 escenarios); repetir crea 0;
- ESC-SOC reportado y sin grupo; el docente sin escuela recibe grupo (ADM/SIS/COM) y su cuenta sigue sin escuelas;
- docente sin escuela: listado = sus 20 escenarios y nada más (ni otro grupo ni prácticas reales), consulta directa de
  su E07 sí y del ajeno no, su E02 visible, expediente documental y cumplimiento solo de su grupo, y el otro docente no
  recibe ninguno de sus escenarios;
- `verificar` sin fallas;
- A aprueba su E07 y el E07 de B no cambia; rutas distintas;
- dos docentes de ESC-NEG: ninguno ve el E07 ni el E02 del otro; una práctica real de la escuela sigue visible para
  ambos; administración y coordinación ven los dos grupos; el listado, el expediente documental (también pedido por
  ID), el cumplimiento, la analítica, la cola RUT/Cámara y los costos de IA excluyen el grupo ajeno;
- filtros del listado y exposición por rol;
- matrícula sintética para la carta;
- restablecer A: generación 1 en estados finales, 0 pendientes en mesas, 20 estudiantes inactivos, B y los datos
  reales idénticos (huella de filas), nada borrado, UN registro de auditoría a nombre del administrador, pendientes
  devueltos a su nombre y las dos generaciones trazables en el registro;
- `verificar` de nuevo sin fallas.

**Plan local** (`planificar` real sobre `sipra_dev`):

| Grupo | Docente | Escuela | Programa | Estudiantes | Documentos |
|---|---|---|---|---|---|
| G001 | `2688378d…` | ESC-ING | SIS | 20 | 49 |
| G002 | `998e2e3a…` | ESC-NEG | ADM | 20 | 49 |
| — | `fcf6afa6…` | ESC-ING | — | excluido: solo consulta | — |

Total: 40 estudiantes y 98 PDF. Las cuentas `00000000-…` son de semillas y se excluyen.

**GCP dev** (`it-fab-contenido-edu-3`). Requiere que la API desplegada incluya esta versión (migración, etiqueta,
filtros, SINU simulado). Desde el PC, con el Cloud SQL Auth Proxy en 127.0.0.1 y el `.env` de dev
(`STORAGE_DRIVER=gcs`, `GCS_BUCKET=<bucket de dev>`, `JWT_SECRETO`, credenciales de la base):

```bash
# 1. Plan, sin escribir nada (puede correr antes de migrar)
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- planificar --base <base de dev> --almacen <bucket de dev>
# 2. Con autorización: desplegar la API (aplica la migración 1756000035000) y luego
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- crear      --base <base de dev> --almacen <bucket de dev>
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- verificar  --base <base de dev> --almacen <bucket de dev>
# 3. Restablecer a un docente después de una sesión
SIPRA_AMBIENTE=dev npm run seed:capacitacion --workspace=@sipra/api -- restablecer --base <base de dev> --almacen <bucket de dev> --docente <uuid> --confirmar <código de «planificar»> --administrador <uuid>
```

Si los 20 escenarios base no existen en dev, `crear` solo registra los que encuentre; se siembran antes con
`seed:escenarios crear` (§12.2).

**Despliegue de la versión consolidada en dev (Windows CMD, una etapa por vez).** Requiere el árbol Git limpio
(commit hecho por el propietario). NO se ejecuta la etapa `evaluacion-s3`: el Job S3 conserva su imagen y su
configuración.

```bat
infra\gcp\desplegar-local.cmd verificar
infra\gcp\desplegar-local.cmd construir
infra\gcp\desplegar-local.cmd publicar
rem Aplica la migración 1756000035000 (solo crea capacitacion_grupos y capacitacion_practicas)
infra\gcp\desplegar-local.cmd migraciones
rem API (conserva CONTINGENCIA_S3_CLAVE_PII ← sipra-contingencia-s3-pii) y web
infra\gcp\desplegar-local.cmd api
infra\gcp\desplegar-local.cmd web
infra\gcp\desplegar-local.cmd comprobar
```

**Carga desde el PC (CMD)**, con el Cloud SQL Auth Proxy en 127.0.0.1:5434 y una red que no intercepte el TLS de
Cloud SQL (puerto 3307; con inspección TLS el proxy falla con «certificate signed by unknown authority»):

```bat
cloud-sql-proxy.exe --port 5434 it-fab-contenido-edu-3:us-east1:proysocial-piloto-sql
rem En otra consola, desde la raíz del repositorio:
set SIPRA_AMBIENTE=dev
set DB_HOST=127.0.0.1
set DB_PORT=5434
set DB_NAME=sipra
set DB_USER=sipra_app
set DB_SSL=false
set STORAGE_DRIVER=gcs
set GCS_BUCKET=it-fab-contenido-edu-3-sipra-dev-docs
for /f "delims=" %p in ('gcloud secrets versions access latest --secret=sipra-db-password --project=it-fab-contenido-edu-3') do set "DB_PASSWORD=%p"
rem 1. Plan en solo lectura
set PGOPTIONS=-c default_transaction_read_only=on
npm run seed:capacitacion --workspace=@sipra/api -- planificar --base sipra --almacen it-fab-contenido-edu-3-sipra-dev-docs
set PGOPTIONS=
rem 2. Con autorización: crear y verificar
npm run seed:capacitacion --workspace=@sipra/api -- crear     --base sipra --almacen it-fab-contenido-edu-3-sipra-dev-docs
npm run seed:capacitacion --workspace=@sipra/api -- verificar --base sipra --almacen it-fab-contenido-edu-3-sipra-dev-docs
rem 3. Restablecer un docente (código de «planificar»; administrador que lo autoriza)
npm run seed:capacitacion --workspace=@sipra/api -- restablecer --base sipra --almacen it-fab-contenido-edu-3-sipra-dev-docs --docente <uuid> --confirmar RESTABLECER-Gnnn-Vnn --administrador <uuid>
set DB_PASSWORD=
```

**Guía de ejercicios.** El docente recibe solo la consigna; el resultado esperado es para el facilitador.

| Esc. | Consigna para el docente | Resultado esperado (facilitador) |
|---|---|---|
| E01 | Revise el expediente del estudiante recién inscrito. | Identifica que aún no hay documentos y qué se le exige. |
| E02 | Ubique a este estudiante y su acompañamiento. | Nota que no tiene docente y lo escala; la asignación la hace administración. |
| E03 | Revise la práctica en curso. | Confirma que los iniciales están aprobados y sigue el seguimiento. |
| E04 | Revise la práctica en curso. | Detecta que inició sin documentos y gestiona el requerimiento. |
| E05 | Revise los documentos de esta modalidad. | Reconoce que la modalidad exige documentos y que faltan, sin compuerta ARL. |
| E06 | Revise el certificado de salud en la Mesa. | Lee el escaneo: la lectura automática fue insuficiente, decide con el documento. |
| E07 | Revise el certificado de salud en la Mesa. | Todo coincide y está vigente: aprueba. |
| E08 | Revise el certificado de salud en la Mesa. | La identificación no es la del estudiante: devuelve. |
| E09 | Revise el certificado de salud en la Mesa. | La expedición está vencida: devuelve. |
| E10 | Revise el plan de mejoramiento. | El escaneo es ilegible: lo marca ilegible o lo devuelve. |
| E11 | Revise el plan de mejoramiento reenviado. | Compara v1 (devuelta) con v2 y decide la v2. |
| E12 | Revise el acta de inicio. | Coincide con SIPRA: aprueba. |
| E13 | Revise el acta de inicio. | La ARL del acta no corresponde a lo registrado: devuelve. |
| E14 | Revise el acta de inicio. | La remuneración no coincide: lo reporta; la corrección es administrativa. |
| E15 | Revise si la práctica puede cerrarse. | Todo aprobado, nota 4,2: procede el cierre normal; nota que «Evalúa tu proceso» está sin responder. |
| E16 | Revise si la práctica puede cerrarse. | Cierre normal con nota 3,9 y la evaluación del proceso respondida. |
| E17 | Revise si la práctica puede cerrarse. | Faltan documentos: solo procede el cierre excepcional, justificado. |
| E18 | Revise la práctica cerrada. | Reprobada (2,4): consulta, sin acciones de cierre. |
| E19 | Revise la práctica cerrada. | Cerrada y aprobada (4,6): consulta del histórico. |
| E20 | Emita la carta de presentación. | Carta con la matrícula sintética y el límite de registro del periodo. |

---

## 13. Pruebas

373 pruebas en veintinueve suites, todas en verde.

| Suite | Qué prueba |
|---|---|
| `nit.spec.ts` | Algoritmo DIAN del dígito de verificación |
| `cronograma-periodo.spec.ts` | Regla de dos meses, inducción en la segunda semana, cargue dos semanas antes del cierre, ejemplo 26V04 del documento |
| `plazo-cargue.spec.ts` | Ocho días calendario tras el fin de la práctica; la devolución reabre el plazo |
| `ayuda-y-pqrs.spec.ts` | Las 123 preguntas en dieciséis categorías, búsqueda sin tildes, radicado, unificación, respuesta y alcance por rol |
| `compuerta-arl.spec.ts` | Los tres modos de fallo de la compuerta y la exención de homologación |
| `aislamiento-empresas.spec.ts` | **Aislamiento entre empresas y por rol** |
| `antidiscriminacion.spec.ts` | Las ocho categorías del filtro |
| `forense.spec.ts` | Firma binaria, metadatos de PDF, puntaje y bandas |
| `hash-perceptual.spec.ts` | Reescalado, brillo, recorte, guarda de entropía |
| `saneamiento-pdf.spec.ts` | Neutralización de objetos activos y conservación de longitud |
| `reportes-spe.spec.ts` | Separador, saneamiento de valores, marca de borrador |
| `reporte-bloqueado.spec.ts` | **El bloqueo por catálogos incompletos en `pre` y `prod`** |
| `preprocesamiento.spec.ts` | Enderezamiento, recorte idempotente, ecualización, binarización |
| `pipeline-preproceso.spec.ts` | Que el pipeline reintente y no se atribuya éxitos ajenos |
| `pdf417.spec.ts` | Trama, dígito NUIP y la negativa a pronunciarse sobre el titular |
| `pdf417-adaptador.spec.ts` | **Ida y vuelta real: se genera un PDF417 y se lee** |
| `plantillas-notificacion.spec.ts` | Texto, concordancia de género y escapado del HTML |
| `parametros.spec.ts`, `parametros-caso-uso.spec.ts` | Parámetros operativos y normativos (M12) |
| `requisitos-por-etapa.spec.ts` | Documentos exigidos por etapa y modalidad |
| `proceso-sgp-catalogo.spec.ts` | Las quince modalidades del selector del SGP, momentos, criterios documentales y estados equivalentes |
| `periodo-academico.spec.ts`, `periodos-gestion.spec.ts` | Ventanas, fines de semana, fechas dentro del periodo; gestión de periodos |
| `registro-fur.spec.ts` | Todas las reglas del Formulario Único de Registro |
| `avance-y-carta.spec.ts` | Porcentajes cargado y aprobado por momento; composición de la carta |
| `bitacora-y-cierre.spec.ts` | Tipos de entrada, «Evalúa tu proceso», calificación 0,0–5,0 y el cierre automático |
| `solicitud-arl.spec.ts` | Validación automática del portal de ARL, decisión, certificado y consolidado |
| `usuarios-y-sincronizacion.spec.ts` | Gestión de usuarios administrativos, vistas SINU y sincronizador de docentes |
| `reportes-sgp.spec.ts` | Los tres reportes del SGP; **abre el libro Excel generado** |

### 13.1 La prueba de aislamiento

```bash
npm run test:aislamiento
```

**Condición de despliegue.** Si una empresa alcanza un solo registro de otra, la
construcción falla. No es un check informativo: está en Cloud Build, antes de que
se construya la imagen, y se ejecuta localmente con el comando anterior.

Incluye el caso adverso de que un usuario de empresa y el estudiante de una
práctica ajena compartan identificador por error.

### 13.2 Verificaciones locales

El repositorio ya no tiene flujos de GitHub Actions (bitácora 0.38.4). Además de
`npm run lint`, `npm test`, `npm run test:web` y `npm run build`, contra una
PostgreSQL **local**:

1. `npm run migration:run` aplica las migraciones; `npm run verificar:migraciones`
   las comprueba desde cero, con el disparador de inmutabilidad de `auditoria`
   y la ausencia de `UPDATE`/`DELETE` para `sipra_app`.
2. **Compuerta ARL en el motor** (dentro de `verificar:migraciones`, sobre la base
   desde cero ya sembrada): **intenta** insertar una práctica `activa`, modalidad
   `pasantia`, con `arl_verificada = false` y claves foráneas válidas tomadas de
   una práctica sembrada; exige que la rechace exactamente
   `ck_practicas_compuerta_arl` (SQLSTATE 23514), no otra causa. Revierte siempre.
3. `npm run test:pg` verifica concurrencia y restricciones en el motor.
4. `npm run smoke:arranque` arranca el JS compilado.
5. `npm run verificar:secretos` (Node, multiplataforma; no requiere base) recorre
   los archivos que Git versionaría —versionados y nuevos no ignorados; quedan
   fuera `node_modules`, `.git`, `dist` y lo ignorado— en busca de claves de
   OpenAI, Anthropic y Google, secretos OAuth de Google, claves privadas PEM,
   JSON de cuenta de servicio y archivos `.env` sensibles (se admite
   `.env.example`). Sale con 0 si está limpio y con 1 si encuentra algo; nunca
   imprime el valor completo. Las excepciones sintéticas se declaran en
   `PERMITIDOS` dentro de `apps/api/herramientas/verificar-secretos.mjs`.

Las garantías se verifican, no se asumen.

### 13.3 Pruebas de carga locales (`performance/`)

Tooling, procedimiento y resultados completos están en `performance/README.md`. La base `sipra_performance` y la API
de performance (`:3100`) están separadas de `sipra_dev`, y los datos son 100 % sintéticos. El generador es externo:
k6 nativo en otro equipo de la LAN.

**P11 · carga sostenida de upload: APROBADA (26 de noviembre de 2026).** Caso: PDF de 2.096.839 bytes,
`carta_aceptacion`, sin OCR, IA simulada, un estudiante distinto por upload. Modelo abierto a 8 uploads/s.

| Corrida | Uploads | Errores | p95 / p99 | Integridad | Compuerta |
|---|---|---|---|---|---|
| `external-3000-003` (525 s) | 3.000 / 3.000 | 0 | 171 / 479 ms | OK | CONTINUAR |
| `external-6000-001` (900 s, ≈ 12 GB) | 6.000 / 6.000 | 0 | 175 / 420 ms | OK | CONTINUAR |

- En `external-6000-001`: la API no se reinició (CPU pico 49,9 % de un núcleo, RSS 334 MB, event loop p99 25,5 ms);
  PostgreSQL tuvo 7 conexiones pico, 0 deadlocks y 0 rollbacks; el disco creció unos 2 MB por upload.
- **No representa 6.000 usuarios concurrentes.** Son 6.000 uploads totales a una presión sostenida de 8/s durante 15
  minutos.
- No mide el punto de saturación ni la infraestructura de producción: Cloud Tasks, Cloud Storage, Cloud SQL, OCR e IA
  reales y autenticación OIDC quedan fuera.
- `external-3000-002` se descartó por 2 timeouts de transporte en la red, no de SIPRA. Detalle en `performance/README.md`.
- La siguiente fase propuesta (P12, saturación por tasa y concurrencia) está descrita allí y no se ha ejecutado.

---

## 14. Cumplimiento del estándar de la Fábrica de Software

Contra el manual *Estándares, Arquitectura y Stack Tecnológico*, versión 2.0.

| Estándar | Sección | Cumplimiento |
|---|---|---|
| Principios SOLID en TypeScript | 2.0 | ✔ SRP por caso de uso; DIP vía puertos; OCP en los adaptadores intercambiables |
| Arquitectura hexagonal estricta | 3.1 | ✔ **Con la regla de dependencia impuesta por el linter** |
| Estructura de directorios `domain/application/infrastructure` | 3.2 | ✔ |
| Swagger / OpenAPI v3 obligatorio | 3.3 | ✔ En `/docs/dev-only/swagger`, con `@ApiTags`, `@ApiOperation`, `@ApiResponse`, `@ApiProperty` |
| Versionado en la URL (`/api/v1`) | 3.3 | ✔ |
| `@nestjs/config` con validación por `class-validator` | 3.4 | ✔ Y con reglas adicionales por ambiente |
| `.env` fuera de Git | 3.4 | ✔ En `.gitignore` y verificado por el escaneo de secretos |
| **Fastify** como adaptador HTTP | 3.5 | ✔ |
| `removeComments: true`, `sourceMap: false` | 3.5 | ✔ |
| Docker multi-etapa | 3.5 | ✔ Con usuario sin privilegios y `HEALTHCHECK` |
| Angular con componentes standalone y signals | 4.0 | ✔ |
| Estructura `core/features/shared/layout` | 4.1 | ✔ |
| `ChangeDetectionStrategy.OnPush` obligatorio | 4.2 | ✔ **Impuesto por regla de ESLint** |
| ESLint compartido y versionado | 4.3 | ✔ |
| Nomenclatura `feature.type.ts` en `kebab-case` | 4.3 | ✔ |
| Carga perezosa de todas las features | 4.4 | ✔ Diez fragmentos separados |
| `aot: true`, `optimization: true` | 4.4 | ✔ |
| **Presupuestos de tamaño** | 4.4 | ✔ 600 kB de advertencia, 1 MB de error — actual: **314 kB / 90 kB comprimido** |
| TypeORM como ORM estándar | 6.1 | ✔ |
| Esquema por migraciones; `synchronize` prohibido | 6.1 | ✔ |
| Índices en columnas de `WHERE` y `JOIN` | 6.1 | ✔ |
| Redis para caché | 6.2 | ◐ Provisto en la infraestructura; sin uso aún |
| Mínimo privilegio en la base | 6.3 | ✔ Rol `sipra_app` |
| TLS obligatorio en tránsito | 6.3 | ✔ Exigido por la validación de configuración |
| `pgcrypto` para datos sensibles en reposo | 6.3 | ◐ Extensión habilitada; sin columnas cifradas aún |
| Respaldo y PITR | 6.3 | ✔ En el aprovisionamiento |
| Endpoint `/metrics` con `prom-client` | 7.1 | ✔ |
| Cuatro señales de oro | 7.2 | ✔ |
| Métricas de negocio instrumentadas | 7.3 | ✔ Ocho métricas propias |
| GitHub Flow, `main` siempre desplegable | 8.1 | ✔ |
| CI en cada Pull Request | 8.1 | ◐ GitHub Actions retirado por decisión de operación (0.38.4); validación con comandos locales y Cloud Build |
| Pirámide de pruebas | 8.3 | ◐ Base unitaria sólida; integración y E2E pendientes |

Leyenda: ✔ cumplido · ◐ parcial, con el pendiente identificado.

**Desviaciones deliberadas, con justificación:**

| Desviación | Justificación |
|---|---|
| PostgreSQL 16 en local, 18 en `docker-compose` | El estándar pide 18. Cloud SQL ofrece 16 como versión estable soportada; la migración del esquema es compatible. Se documenta para que Tecnología decida. |
| Prometheus autogestionado vs. Cloud Monitoring | El endpoint `/metrics` es el mismo. Tecnología elige el recolector sin cambiar la aplicación. |
| Sin NgRx | El estado es local por vista y los signals bastan. El manual exige justificación del Tech Lead para introducir NgRx, no para omitirlo. |

---

## 15. Estado por módulo y trabajo pendiente

Esta sección es el backlog del proyecto. Lo construyeron seis revisiones
independientes del repositorio y lo contrastaron cuatro verificadores contra
el código (13 de octubre de 2026, commit `4fff78f` del repositorio original, `161ef40` aquí); cada ítem cita su
evidencia. El mismo contenido se entrega en el paquete de transferencia como
`04-pendientes/PENDIENTES.md` y `pendientes.csv`.

**Alcance verificado:** la verificación se hizo el 13 de octubre de 2026 sobre el repositorio original (`Productoacademico`, rama `claude/sipra-practicas-setup-l0zasi`, commit `4fff78f` del 9 de octubre de 2026): la carpeta `sipra/` más los flujos `.github/workflows/sipra-*.yml` que entonces vivían en la raíz de ese repositorio. Desde el 14 de octubre de 2026 ese mismo código es este repositorio independiente: el commit `4fff78f` equivale aquí a `161ef40` (el historial se reescribió con `git subtree split`) y los flujos pasaron a `.github/workflows/ci.yml` y `desplegar.yml`. Las rutas con `../` en la columna de evidencia aluden a la raíz del repositorio original; P-59 y P-67 quedaron resueltos con la separación. Este documento reemplaza al backlog inicial de 58 ítems: cuatro verificadores contrastaron cada ítem con el código, con `docs/DOCUMENTO-TECNICO.md` y con la API de GitHub. Resultado: ocho ítems **inexactos** corregidos (P-03, P-04, P-19, P-34, P-37, P-47, P-52, P-55), cuatro filas de la tabla de módulos corregidas (M1, M4b, M10, M12), el resto ampliado con la evidencia nueva, y **20 ítems añadidos (P-59 a P-78)** que el backlog inicial omitió. La suite de la API se ejecutó de nuevo: **37 suites, 583 pruebas en verde**; cobertura medida con `jest --coverage`: 42,0 % de sentencias (dominio 83,7 %, aplicación 53,1 %, infraestructura 15,8 %).

### 15.1 Estado por módulo

Símbolos: ✔ completo · ◐ parcial. La columna «0.16» es el estado que declaraba la versión anterior de este documento; «0.17» es el estado según la verificación del código.

| Módulo | 0.16 | 0.17 | Falta | Ítems |
|---|:--:|:--:|---|---|
| M1 · Identidad, perfiles y permisos | ✔ | ◐ | Flujo OIDC de extremo a extremo (`nonce` inerte, `state` sin validar, sin ruta de retorno, variables no inyectadas); alta de estudiantes (hoy nadie podría entrar en producción); JWT de 8 h sin refresco ni revocación; sincronización desde SINU; invitaciones de un solo uso; guards y OIDC sin pruebas | P-01, P-60, P-19, P-13, P-69 |
| M2 · Gestión de prácticas | ✔ | ✔ | Flujo propio de validación de experiencia (comité, acta, cruce PILA); etiqueta y textos con el nombre antiguo `homologacion_experiencia` | P-34, P-49 |
| M3 · Gestión documental | ✔ | ✔ | Decodificación JPEG progresivo para el hash perceptual; HEIC y orientación EXIF; descarga firmada sin auditar; firma de descarga en la URL | P-41, P-40, P-73 |
| M4 · Validación e IA | ◐ | ◐ | Calibración con documentos reales; reglas de capa 3 que no operan (NIT en `null`, jefe del FUR); segunda pasada de escalamiento; costos reales; DPA con OpenAI | P-17, P-65, P-27, P-25, P-11 |
| M4b · Cola de trabajo | ✔ | ◐ | Cloud Tasks nunca ejercitado en ningún ambiente; sin pruebas del adaptador ni del *worker*; *worker* sin idempotencia y tiempos incoherentes; prueba de carga | P-05, P-70, P-16 |
| M5 · Cumplimiento y obligaciones | ✔ | ✔ | Afiliación en lote y novedades PILA; consentimiento de tratamiento sin flujo de aceptación y `BLOQUEA_CARGUE` sin aplicar; aviso previo de vencimiento; barrido, purga y consolidado dependen de `@Cron` sin garantía en Cloud Run (estado en nube «no probado») | P-23, P-62, P-61, P-06 |
| M6 · Empresas | ✔ | ✔ | RUES real; invitación de 72 h y creación del usuario `empresa`; verificación antibots; formulario público de solicitud ausente en la web; alta provisional para el piloto | P-20, P-35, P-64, P-60 |
| M7 · Bolsa de empleo | ◐ | ◐ | Postulaciones; ciclo de vida de la vacante; ocultación del lado del servidor; **activación sujeta al acto administrativo del SPE** | P-29, P-66, P-12 |
| M8 · Acompañamiento y señales | ✔ | ✔ | Decisión pendiente sobre el pulso mensual de dos toques | P-36 |
| M9 · Reportes regulatorios | ◐ | ◐ | Catálogos completos; anexo técnico y NIT del prestador; informe estadístico mensual; plantillas SNIES | P-08, P-09, P-31 |
| M10 · Notificaciones | ✔ | ◐ | Google Workspace nunca activado en ningún ambiente (`CORREO_DRIVER=consola`; `prod` no arranca así; §2.3 lo marca «pendiente»); seis plantillas sin emisor; notificación dentro de la plataforma; WhatsApp (requiere celular del estudiante) | P-07, P-61, P-32, P-54 |
| M11 · Auditoría | ✔ | ✔ | Uso anómalo evaluado solo al listar prácticas; descarga no auditada; alerta por correo | P-40 |
| M12 · Administración | ✔ | ◐ | Sin pantalla de Parámetros en la web (solo Swagger/`curl`); 4 de 13 parámetros declarados sin lector; historial por parámetro | P-30, P-55, P-33 |
| M13 · Proceso base del SGP (sección 17) | ✔ | ✔ | Firmas digitales certificadas; acta de inicio digital; nota a C-Digital; certificado de práctica no emitido | P-38, P-37, P-21, P-63 |

### 15.2 Hallazgos de la verificación que cambian el panorama

Lo que el siguiente ingeniero debe saber antes de leer el detalle:

- **SIPRA no existe en `main`.** `origin/main` solo contiene Producto Académico; la rama de trabajo está 56 commits adelante y 0 atrás (`git rev-list --left-right --count origin/main...HEAD` → `0 56`), y el `netlify.toml` de la raíz publica `.` sin exclusiones, así que fusionar sin más expondría `sipra/**` en el sitio público (P-59). **Resuelto el 14 de octubre de 2026** con el repositorio independiente: aquí `main` es la rama principal y Netlify no interviene.
- **El flujo de despliegue de GitHub Actions nunca ha desplegado nada.** 37 ejecuciones al 13 de octubre de 2026, las recientes todas en `failure` en el paso `google-github-actions/auth@v2`, porque `NUMERO_PROYECTO`, `CONEXION_SQL` y `BUCKET` siguen en `PENDIENTE`; `sipra-ci.yml` nunca se había ejecutado en el repositorio original (solo se disparaba en `main` o PR); `dev` se publica a mano con `desplegar.sh` desde Cloud Shell; y ambos workflows vivían fuera de `sipra/` (P-03, P-67; lo segundo quedó resuelto el 14 de octubre de 2026: en este repositorio son `.github/workflows/ci.yml` y `desplegar.yml`). `ci.yml` ya corrió en verde en este repositorio; `desplegar.yml` sigue fallando en la autenticación con Google en cada push a `main` hasta que se complete o se retire (P-03).
- **El guion «oficial» de aprovisionamiento y `cloudbuild.yaml` nunca se han ejecutado.** `dev` se creó con `arranque-unico.sh`; `aprovisionar-ambiente.sh` arrastra `--require-ssl` (causa documentada de un fallo) y hay **seis familias de nombres divergentes** (SA, secretos incluidos los de IA, buckets, base, colas, frontend); `cloudbuild.yaml` no inyecta `DB_USER`/`DB_NAME`, cola, correo ni OIDC, así que no puede producir un `pre`/`prod` que arranque (P-02, P-04).
- **OIDC no cierra de extremo a extremo.** `nonce` llega `undefined` y la comprobación se omite cuando es falsy, `state` nunca se valida, el SPA no tiene ruta de retorno y ningún despliegue inyecta `OIDC_CLIENT_ID`/`OIDC_REDIRECT_URI` (`oidc.service.ts:112`, `auth.controller.ts:95-118`) (P-01).
- **En producción ningún estudiante podría entrar.** No existe ninguna vía para dar de alta estudiantes (ni desde SINU ni por cargue); OIDC rechaza toda cuenta sin perfil activo y el modo abierto está prohibido en `pre`/`prod` (`gestionar-usuarios.use-case.ts:18-19`, `auth.controller.ts:109-114`) (P-60, P-19).
- **Cloud Tasks nunca se ha ejercitado y no tiene pruebas.** Todos los despliegues usan `en_proceso`; el *worker* reprocesa sin comprobar el estado terminal (cada reintento vuelve a gastar en IA) y el `dispatchDeadline` de 300 s supera el `--timeout=120` del servicio (`cola.adapter.ts:161`, `procesar-trabajo.use-case.ts:41-59`) (P-05, P-70).
- **Las tareas programadas no corren en la nube.** No existen los Cloud Run Jobs que `tareas-programadas.sh` invoca, la SA de Scheduler no tiene permiso de ejecutar jobs y los `@Cron` dependen de una instancia viva con `--min-instances=0` (P-06).
- **El consentimiento de datos no se recoge en la plataforma.** La obligación `AUTORIZACION_TRATAMIENTO` se crea vencida en cada práctica, nadie puede cumplirla, `BLOQUEA_CARGUE` no se aplica y no hay pantalla de aceptación (`obligaciones.domain-service.ts:22, 36, 44`) (P-62).
- **Seis plantillas de notificación no tienen emisor y el correo real nunca se ha activado.** `OBLIGACION_POR_VENCER`, `DOCUMENTO_APROBADO`, `PRACTICA_ACTIVADA`, `EMPRESA_HABILITADA`, `INVITACION_EMPRESA` y `CERTIFICADO_EMITIDO` tienen plantilla y cero usos; `CORREO_DRIVER=consola` en todos los despliegues y `prod` no arranca así (P-61, P-07).
- **Cuatro de los trece parámetros operativos no los lee nadie y no hay pantalla.** `documentos.similitud_maxima`, `documentos.tamano_maximo_mb`, `auditoria.consultas_por_hora` y `plan_mejoramiento.dias_plazo` se cambian con motivo, quedan en auditoría y no surten efecto; «ampliar el plan de mejoramiento a 4 semanas» no es un cambio de 0 días (P-55, P-30).
- **Superficie expuesta que el backlog no veía.** `/api/v1/metrics` es público; la sonda de salud responde 200 con la base caída; la firma de descarga viaja en la URL y queda en Cloud Logging; el JWT se guarda en `localStorage`; las cabeceras de seguridad de nginx no se aplican a `index.html` ni a los estáticos por herencia de `add_header` (P-71, P-72, P-73, P-13).
- **583 pruebas en verde no significan cobertura.** 42 % de sentencias; `infrastructure` 15,8 %; los tres guards y `oidc.service.ts` no tienen ninguna prueba; `npm audit --omit=dev` reporta 16 vulnerabilidades (7 altas); `main` no tiene protección de rama y el plan actual de GitHub no permite activarla (P-69, P-51, P-68).

### 15.3 Cómo leer el backlog y resumen por grupo

> Nota sobre las referencias: en la evidencia, `§15.1` y `§15.2` remiten a la
> numeración de la versión 0.16 del documento técnico; hoy corresponden al
> estado por módulo (15.1) y a la ruta crítica institucional (15.6).

| Campo | Convención |
|---|---|
| ID | `P-01` … `P-58` conservan la numeración del backlog inicial; `P-59` … `P-78` son los hallazgos de la verificación, numerados por grupo |
| Evidencia | `archivo:línea` relativo a la raíz de este repositorio (hasta el 14 de octubre de 2026, la carpeta `sipra/`); `../.github/...` y `../netlify.toml` aluden a la raíz del repositorio original `Productoacademico`, donde vivían los flujos (hoy `.github/workflows/ci.yml` y `desplegar.yml` aquí); `§n` del documento técnico (`§15.1`, con línea cuando el verificador la dio); «GitHub API» = consulta directa a la API de GitHub Actions |
| Prioridad | **Bloqueante** = sin esto no hay producción (o no hay entrega, o no hay piloto, según se indique) · **Alta** · **Media** · **Baja** |
| Estimación | Días de un ingeniero sénior, rango; excluye los tiempos de gestión institucional. En los ítems corregidos o nuevos se usa la cifra del verificador |
| Dependencia externa | Qué área o tercero debe entregar algo antes de poder cerrar el ítem |
| Fuente | Cuando el backlog inicial y un verificador discrepan, prevalece el verificador (leyó el código después). Cada ítem nuevo cita la evidencia del verificador que lo encontró |

| Grupo | Ítems | Estimación técnica (días sénior) | Dependen de un tercero |
|---|:--:|:--:|:--:|
| A · Bloqueantes para salir a producción | 19 (P-01 a P-17, P-59 ✔, P-60) | 44 – 72 | 13 de 19 |
| B · Integraciones reales pendientes | 11 (P-18 a P-28) | 31 – 52 | 9 de 11 |
| C · Funcionalidad faltante del proceso | 20 (P-29 a P-42, P-61 a P-66) | 52 – 86 | 8 de 20 |
| D · Calidad, pruebas y operación | 23 (P-43 a P-53, P-67 ✔, P-68 a P-78) | 32 – 50 | 4 de 23 |
| E · Mejoras y evoluciones | 5 (P-54 a P-58) | 11 – 18 | 2 de 5 |
| **Total** | **78** (2 resueltos) | **≈ 168 – 278** | **36 de 78** |

> ✔ = resuelto el 14 de octubre de 2026 con la migración al repositorio independiente (P-59 y P-67); sus días se descontaron de los totales y las filas conservan el hallazgo original como historial.

> Las tres gestiones de la sección 15.6 (autorización ante el SPE, validación jurídica, acceso a SINU) siguen abiertas y son la ruta crítica institucional. La verificación añade una ruta crítica **técnica** previa a cualquier ambiente nuevo: P-04 → P-06 → P-05 → P-03 (P-59, que la encabezaba, ya está resuelto), y P-60 antes de P-01.

---

### 15.4 Backlog detallado

#### A) Bloqueantes para salir a producción

| ID · Área | Título y descripción | Evidencia | Qué se necesita | Dep. externa | Prioridad | Días | Riesgo si no se hace |
|---|---|---|---|---|:--:|:--:|---|
| **P-01** · Autenticación | **Cerrar el flujo OIDC de extremo a extremo.** `GET auth/oidc/callback` devuelve JSON (`SesionDto`) y lee `code` y `nonce` por *query string*; Google devuelve `code` y `state`, así que `nonce` llega `undefined` y `verificarIdToken` **omite** la comprobación cuando `nonceEsperado` es falsy: la protección anti-repetición está inerte, no solo mal ubicada. `state` se genera pero nunca se valida. El SPA guarda el nonce en `sessionStorage`, redirige a Google y no tiene ruta de retorno (`grep -rn oidc apps/web/src` → solo `sesion.service.ts:64` y `modelos.ts`). Ningún camino de despliegue inyecta `OIDC_CLIENT_ID` ni `OIDC_REDIRECT_URI` (`configuracion.ts:208-212` rechaza el arranque en `oidc` sin ellos) y el secreto `sipra-oidc-secret-<amb>` se crea con el marcador `PENDIENTE-CARGAR-CLIENTE-OIDC`. | `infrastructure/controllers/auth.controller.ts:95-118` · `infrastructure/auth/oidc.service.ts:35-54, 56-74, 112` · `apps/web/src/app/core/auth/sesion.service.ts:61-69` · `apps/web/src/app/app.routes.ts:8-130` (sin ruta de retorno) · `infrastructure/config/configuracion.ts:208-212` · `infra/gcp/cloudbuild.yaml:106, 122` · `infra/gcp/aprovisionar-ambiente.sh:106-107` · `.env.example:37-41` | Ruta de retorno en el SPA (o redirección de la API con código de un solo uso), validar `state`, llevar el nonce del cliente al canje y hacer obligatoria su comprobación, inyectar `OIDC_CLIENT_ID`/`OIDC_REDIRECT_URI` en `desplegar.sh`, `cloudbuild.yaml` y el workflow, registrar el cliente OAuth en Google Cloud Console con el dominio real, cargar el secreto real, prueba manual con cuenta `@cun.edu.co`. Requiere P-60 para que existan perfiles de estudiante que admitir. | Sí — Tecnología (Workspace, Cloud Console, dominio) | Bloqueante | 3 – 5 | `pre`/`prod` rechazan `AUTH_MODO=abierto` (`configuracion.ts:182-187`) y con `oidc` nadie puede ingresar. |
| **P-02** · Infraestructura | **Aprovisionar `qa`, `pre` y `prod` como proyectos separados.** Solo `dev` está en línea (`cun-it-fab-contenido-practicas`) y **no** se creó con `aprovisionar-ambiente.sh` sino con `arranque-unico.sh` + `red-privada.sh` (DT §10.9, bitácora 0.10): el guion que DT §10.3 indica para los cuatro ambientes **nunca se ha ejecutado** y arrastra dos decisiones ya descartadas en la práctica: `--require-ssl` (causa documentada del fallo «connection requires a valid client certificate») y `--no-assign-ip` sin `--network`. | `§10.1, §10.3, §10.9` (909-921, 937-955, 1012-1040) · bitácora 0.10 (DT 2233-2270) · `infra/gcp/aprovisionar-ambiente.sh:29-38, 60-72, 110-113` · `infra/gcp/arranque-unico.sh:17-28, 66-68, 102` · `README.md:15-24, 43-44` | Decidir el guion canónico y corregirlo (P-04) **antes** de aprovisionar; cuatro proyectos con facturación propia; ejecutar aprovisionamiento, `red-privada.sh` y `permisos.sh` por ambiente; verificar buckets privados con versionado, VPC y Cloud SQL (`REGIONAL` + PITR en `prod`). | Sí — Dirección de Tecnología (proyectos, IAM, facturación) | Bloqueante | 5 – 8 | No existe ruta física a producción. |
| **P-03** · CI/CD | **Pipeline multiambiente que realmente despliegue, con promoción y aprobación.** Corrección al backlog inicial: `sipra-desplegar.yml` (hoy `.github/workflows/desplegar.yml` en este repositorio) **nunca ha completado un despliegue**. GitHub registra 37 ejecuciones de «SIPRA · desplegar en Google Cloud», las recientes todas en `failure`; en la última (run 37989027205, commit `4fff78f`) pasan Lint, Pruebas y Aislamiento y falla el paso 8 `google-github-actions/auth@v2` porque `NUMERO_PROYECTO`, `CONEXION_SQL` y `BUCKET` siguen en `PENDIENTE` y el proveedor de identidad queda `projects/PENDIENTE/...`. `dev` se publica a mano con `bash infra/gcp/desplegar.sh` desde Cloud Shell. El workflow además despliega la API nueva **antes** de correr las migraciones (al revés de `cloudbuild.yaml` y `desplegar.sh`), ejecuta `npm run seed` en cada despliegue y fija `AUTH_MODO=abierto`, `COLA_DRIVER=en_proceso`, `IA_DRIVER=simulado`, `CORREO_DRIVER=consola`. `sipra-ci.yml` (hoy `ci.yml`) **nunca se había ejecutado** (se disparaba solo en `main` o PR y el proyecto nunca estuvo en `main` del repositorio original, ver P-59); en este repositorio corrió por primera vez el 14 de octubre de 2026 y está en verde. `cloudbuild.yaml` está parametrizado por `_AMBIENTE` pero no lo invoca nadie. **Añadido el 14 de octubre:** el proveedor de identidades de `dev` se creó con `REPO_GITHUB=ironfuentes-netizen/Productoacademico`, así que, aunque se rellenen los valores `PENDIENTE`, Google rechazará los tokens del repositorio `sipra-practicas` hasta actualizar la condición del proveedor y el `principalSet` (§10.9). | `../.github/workflows/sipra-desplegar.yml:13-16, 23-30, 59-64, 78-106` · `../.github/workflows/sipra-ci.yml:6-11` · `infra/gcp/cloudbuild.yaml:11-15, 82-124` · `infra/gcp/desplegar.sh:198-214` · `README.md:43-44` · GitHub API: `actions/workflows` (2 workflows), `actions/workflows/355038450/runs` (37 ejecuciones, últimas 8 `failure`), `actions/runs/37989027205/jobs` (paso 8 `failure`, 9-16 `skipped`) | Completar o retirar el workflow actual (valores reales, migraciones antes del despliegue, semillas solo en `dev`), *Environments* de GitHub con aprobación manual para `pre`/`prod`, matriz por ambiente o disparador de Cloud Build, etiquetas de imagen inmutables (`SIPRA_ETIQUETA`), procedimiento de *rollback* (hoy no existe `update-traffic` ni manejo de revisiones en ningún guion). P-59 quedó resuelto con el repositorio independiente; depende de P-04 (`cloudbuild.yaml` arrancable). Antes de probar el flujo: volver a ejecutar `infra/gcp/arranque-unico.sh` (ya apunta a `sipra-practicas` y actualiza el proveedor existente) o aplicar a mano los dos comandos de §10.9, y retirar el `principalSet` del repositorio antiguo. | No | Bloqueante | 3 – 4 | Despliegues manuales no reproducibles; producción con configuración de pruebas; la afirmación «todo despliegue sale de `git push`» (DT §10.9) no es cierta. |
| **P-04** · Infraestructura | **Unificar nombres, guion canónico y variables de despliegue entre scripts.** Corrección: no son dos convenciones ni cinco archivos, sino **seis familias de nombres divergentes**. (1) **SA**: `sipra-api-<amb>` (aprovisionar, cloudbuild) vs `sipra-app-<amb>` (arranque-unico, desplegar.sh, workflow). (2) **Secretos**: `sipra-db-password-<amb>` / `sipra-jwt-<amb>` / `sipra-oidc-secret-<amb>` (cloudbuild) vs `sipra-<amb>-db-pass` / `sipra-<amb>-jwt` (resto); y los de IA: `aprovisionar-ambiente.sh` crea `sipra-anthropic-<amb>` y **ningún** secreto de OpenAI, mientras `desplegar.sh`, `permisos.sh`, README y `cloudbuild.yaml:108` exigen `sipra-<amb>-openai` y `cloudbuild.yaml:109` espera `sipra-<amb>-anthropic`. (3) **Buckets**: `sipra-<amb>-documentos` vs `<proyecto>-sipra-<amb>-docs` vs `BUCKET=PENDIENTE`. (4) **Base de datos**: `sipra` vs `sipra_<amb>`; `cloudbuild.yaml` no declara `DB_NAME`, así que `opciones-datasource.ts:33` caería a `sipra_dev`. (5) **Colas**: el adaptador exige `sipra-documentos-<amb>` y `sipra-lote-<amb>`; *(resuelto en Fase 1 EPS: ambos scripts crean ahora las dos con esa convención; no se ejecutaron)*. (6) **Frontend**: bucket `sipra-<amb>-web` (cloudbuild) vs nginx en Cloud Run (desplegar.sh, workflow). Además **roles**: `logging.logWriter`, `monitoring.metricWriter`, `cloudtrace.agent` se conceden a `sipra-api-<amb>`, pero `dev` corre con `sipra-app-dev`. Y `cloudbuild.yaml` **no puede producir un `pre`/`prod` que arranque** aunque se corrijan los nombres: el paso `desplegar-api` no fija `DB_USER` ni `DB_NAME` (`configuracion.ts:201-205` rechaza), ni `COLA_DRIVER=cloud_tasks` con `GCP_PROYECTO`/`GCP_CUENTA_SERVICIO`/`WORKER_URL`, ni `CORREO_DRIVER=workspace` con `WORKSPACE_*`, ni `OIDC_CLIENT_ID`/`OIDC_REDIRECT_URI`; el job de migraciones tampoco declara `DB_USER`/`DB_NAME`. | `infra/gcp/aprovisionar-ambiente.sh:63, 69-70, 73-74, 82, 101-105, 110-118, 127-129` · `infra/gcp/cloudbuild.yaml:93-95, 106-109, 117, 122-123, 134-137` · `infra/gcp/arranque-unico.sh:23, 25, 66-68, 78, 102, 124-127` · `infra/gcp/desplegar.sh:28, 59-67, 119, 202-203, 217-218, 226-230` · `infra/gcp/permisos.sh:18-22` · `../.github/workflows/sipra-desplegar.yml:29, 82, 84-85` · `infrastructure/adapters/cola/cola.adapter.ts:124-130` · `infrastructure/persistence/postgres/opciones-datasource.ts:31-33` · `infrastructure/config/configuracion.ts:201-258` · `README.md:53` · `apps/web/Dockerfile:1-2` · `§10.2-§10.4` (930, 939-971) | Elegir **un** guion de aprovisionamiento (`aprovisionar-ambiente.sh` corregido o `arranque-unico.sh` generalizado) y retirar el otro; una sola convención de SA, secretos (incluidos OpenAI/Anthropic), buckets, base, colas y frontend aplicada a todos los archivos; completar variables y secretos de `cloudbuild.yaml` para `pre`/`prod`; corregir DT §10.2-§10.4, que describen `cloudbuild.yaml` y «Cloud Storage + CDN» cuando lo que funciona es `desplegar.sh` + nginx; probar `cloudbuild.yaml` en `qa`. | No | Bloqueante | 3 – 5 | El primer despliegue con el guion oficial falla por SA, secreto, cola o bucket inexistente; `IA_DRIVER=openai` falla en el primer despliegue de `qa`/`pre`/`prod`; quien siga el documento técnico no llega a un ambiente que arranque. |
| **P-05** · Cola de trabajo | **Cloud Tasks nunca se ha ejercitado y el *worker* no es idempotente.** El adaptador y el *worker* existen, pero `COLA_DRIVER=en_proceso` en los tres caminos de despliegue; `GCP_CUENTA_SERVICIO` y `WORKER_URL` no aparecen en ningún guion ni workflow (`configuracion.ts:230-242` los exige y obliga a `cloud_tasks` en `pre`/`prod`). Tres riesgos que el backlog inicial no recogía: (a) **tiempos incoherentes**: `dispatchDeadline` de 300 s frente a `--timeout=120` del servicio, `proxy_read_timeout 120s` de nginx y `OPENAI_TIEMPO_MAXIMO_MS=120000`; una lectura con segundo intento (DT §19.4, `intentos: 2`) supera los 120 s, Cloud Run corta y Cloud Tasks reintenta; (b) **sin idempotencia**: `procesar-trabajo.use-case.ts` y `pipeline-validacion.use-case.ts` reprocesan sin comprobar el estado terminal del documento, así que con `--max-attempts=5` cada reintento vuelve a gastar en IA; (c) los nombres de cola que crean los guiones no coinciden con los que espera el adaptador (ver P-04). Sin pruebas unitarias del adaptador ni del *worker* (P-70). | `infrastructure/adapters/cola/cola.adapter.ts:117-185` (nombres `:128-129`, `dispatchDeadline` `:161`) · `infrastructure/controllers/trabajos.controller.ts:35-57, 77-88` · `infrastructure/config/configuracion.ts:102, 230-242` · `application/use-cases/documentos/procesar-trabajo.use-case.ts:41-59` · `application/use-cases/documentos/pipeline-validacion.use-case.ts:67-72` · `infra/gcp/desplegar.sh:217, 220` · `infra/gcp/cloudbuild.yaml:121-122` · `infra/gcp/aprovisionar-ambiente.sh:127-129` · `../.github/workflows/sipra-desplegar.yml:84, 87` · `apps/web/nginx.conf:39` · `.env.example:84-95` | Crear las colas con el nombre exacto, SA con `cloudtasks.enqueuer`, API sin acceso anónimo con la SA como invocadora, comprobación de estado al inicio del *worker* (o clave de idempotencia por `documentoId` + versión), `--timeout` ≥ 300 s en el servicio que atiende `/trabajos/procesar`, prueba de reintentos y duplicados en `qa`. | Sí — GCP del ambiente | Bloqueante | 4 – 7 | `pre`/`prod` no arrancan; cada reintento duplica el gasto en IA; el pico de 40 000–50 000 documentos (`§7.4`) no se absorbe. |
| **P-06** · Procesos por lote | **Los Cloud Run Jobs de las tareas programadas no existen y Cloud Scheduler no podría ejecutarlos.** `tareas-programadas.sh` crea trabajos de Cloud Scheduler que invocan `sipra-<nombre>-<amb>:run` para `obligaciones`, `purga`, `vacantes`, `reporte-spe` y `sinu`, pero el único job que se despliega es `sipra-migraciones-<amb>` y la API no tiene entrada de proceso para ellos (`apps/api/src` solo tiene `main.ts`, `crear-aplicacion.ts`, `migrar.ts`). `ScheduleModule.forRoot()` está registrado, así que los `@Cron` corren solo mientras haya instancia viva (`--min-instances=0`). Desalineaciones: el servicio tiene `consolidado-arl` a las 7:00 que el `.sh` no programa; el `.sh` programa `reporte-spe` y `sinu` sin método ni job detrás (el `sinu` del servicio es `sincronizarDocentes`); y la cuenta `sipra-api-<amb>` que usa Scheduler como `--oauth-service-account-email` **no recibe** `roles/run.invoker` ni `roles/run.developer` en ningún guion. El comentario `tareas-programadas.service.ts:15` remite a un `infra/gcp/README.md` inexistente. | `infra/gcp/tareas-programadas.sh:9, 13-22, 26-38` · `infra/gcp/desplegar.sh:198-205, 220` · `infra/gcp/cloudbuild.yaml:88-96` · `infra/gcp/aprovisionar-ambiente.sh:116-118` · `infrastructure/modules/tareas-programadas.service.ts:13-17, 35, 47, 55, 66, 89` · `infrastructure/modules/app.module.ts:176` | Entrada `tareas.ts <nombre>` que invoque cada método (incluidos el consolidado de ARL y el reporte diario al SPE), `gcloud run jobs deploy` por tarea en `desplegar.sh`/`cloudbuild.yaml`, permiso de ejecución de jobs a la SA de Scheduler, o bien `min-instances=1` + cerrojo para no duplicar entre instancias; alinear nombres entre el `.sh` y el servicio. | No | Bloqueante | 2,5 – 4,5 | Obligaciones nunca vencen, la purga de cédulas a 30 días no corre (Ley 1581), las vacantes no vencen, el consolidado de ARL no sale. |
| **P-07** · Correo | **Activar Google Workspace (cuenta de servicio con delegación en todo el dominio).** El adaptador está completo (JWT firmado con `node:crypto`, alcance `gmail.send`, suplantación del remitente). Todos los despliegues van con `consola`; `cloudbuild.yaml` ni siquiera declara `CORREO_DRIVER` ni monta `WORKSPACE_*`; `prod` rechaza el arranque sin `workspace`. Nunca se ha enviado un correo real. No hay procesamiento de rebotes (búsqueda de «rebote» y «bounce» → 0): cada intento queda en auditoría con `enviado`, `referencia` y `motivo`, nada más. Advertencia para Tecnología: la delegación exige una **clave privada descargable** de la SA, lo que choca con el principio «sin claves descargables» de DT §10.9 y debe quedar explícito. | `infrastructure/adapters/externos/workspace.adapter.ts:19-25, 33-70, 117-163` · `infrastructure/config/configuracion.ts:122-125, 243-258` · `infrastructure/modules/notificaciones.service.ts:49-76` · `infra/gcp/desplegar.sh:217` · `infra/gcp/cloudbuild.yaml:106-123` · `../.github/workflows/sipra-desplegar.yml:84` | SA con delegación y alcance `gmail.send`, clave privada en Secret Manager (`WORKSPACE_CLAVE_PRIVADA`) con la excepción documentada, remitente institucional, SPF/DKIM, `CORREO_DRIVER`/`WORKSPACE_*` en los tres caminos de despliegue, prueba de entregabilidad, manejo de rebotes. | Sí — Tecnología (administración de Workspace) | Bloqueante | 2 – 3 | `prod` no arranca; el estudiante no recibe devoluciones ni plazos. |
| **P-08** · Catálogos | **Cargar los archivos oficiales completos del DANE y del SENA.** Conteos verificados sobre los CSV: municipios 81 de 1 122; CIIU 21 secciones + 90 clases de 525; CNO 10 grandes grupos + 106 ocupaciones de 436. El manifiesto declara `parcial` con las `url_oficial` y las instrucciones de reemplazo; el ingestor verifica conteos; `GenerarReporteSpeUseCase` bloquea los reportes en `pre`/`prod` mientras siga `parcial` y la CI comprueba que un `completo` falso sea rechazado. | `infrastructure/persistence/postgres/catalogos/manifiesto.json:16-86` · `catalogos/*.csv` (`wc -l`: 82, 112, 117 con encabezado) · `test/reporte-bloqueado.spec.ts:1-60` · `../.github/workflows/sipra-ci.yml:105-127` · `§3.2, §3.4` (182-262) | Descargar de las URL oficiales, exportar CSV con las mismas columnas, marcar `completo` en el manifiesto, `npm run catalogos:cargar` (falla si el conteo no coincide). | Sí — acceso a los archivos oficiales (gestión) | Bloqueante para M9 | 1 – 2 | Reportes al SPE no radicables; vacantes sin ocupaciones ni municipios reales. |
| **P-09** · Reportes SPE | **Conciliar el anexo técnico del SPE y registrar el NIT del prestador.** `SPE_ANEXO_CONFIRMADO=false` y `SPE_NIT_PRESTADOR='000000000'` por defecto; los archivos llevan `# BORRADOR_SIN_ANEXO_CONFIRMADO` en cabecera y el controlador calcula `x-sipra-radicable` como `!esBorrador && advertencias.length === 0`. `CAMPOS_VACANTE`/`CAMPOS_PLAZA` son el punto único a conciliar. | `configuracion.ts:113-116` · `.env.example:97-103` · `domain/services/reportes-spe.domain-service.ts:19-22, 57-60, 136-160` · `infrastructure/controllers/reportes.controller.ts:77-95` · `§8.6, §15.1` (769-807, 1303-1305) | Lista de campos del anexo vigente para prestadores con plataforma propia (Extensión), ajustar `CAMPOS_VACANTE`/`CAMPOS_PLAZA`, NIT real, actualizar `test/reportes-spe.spec.ts`. | Sí — Dirección de Extensión | Bloqueante para M9 | 1 – 3 | Radicación manual; archivos solo como borrador. |
| **P-10** · Jurídica | **Validación de tratamiento de datos y transferencia internacional.** Región `us-central1` fija en seis lugares (`configuracion.ts`, los cuatro guiones de `infra/gcp` y el workflow); no hay región en Colombia (Circular Externa 005 de 2017). DT §10.8 declara la transferencia y remite a Jurídica; el pie del documento advierte que las referencias normativas requieren validación jurídica. La decisión automatizada del pipeline y la retención de 30 días existen como se describe. El texto de la autorización es insumo de P-62: hoy el consentimiento **no se recoge** en la plataforma. | `§10.8, §15.2 (2), §6.6, §7.9` (454-465, 1002-1008, 1341-1342) · `configuracion.ts:84` · `infra/gcp/aprovisionar-ambiente.sh:20` · `infra/gcp/arranque-unico.sh:18` · `infra/gcp/desplegar.sh:17` · `infra/gcp/cloudbuild.yaml:17` · `../.github/workflows/sipra-desplegar.yml:26` · `infrastructure/modules/tareas-programadas.service.ts:61-86` | Documento de transferencia, aviso de privacidad y texto de la autorización (obligación «Autorización de tratamiento», `§8.1`), política de retención (30 días cédulas), análisis de decisión automatizada (`GestionarDocumentoUseCase.decidir`), decisión sobre región (Chile/Brasil). | Sí — Dirección Jurídica | Bloqueante | 0,5 – 1 (técnico) | No se puede encender con datos reales. |
| **P-11** · Jurídica / IA | **Acuerdo de tratamiento con OpenAI (DPA, retención cero).** El adaptador envía el PDF (`input_file`, base64) o la imagen (`input_image`) completos y la lectura (campos, evidencias, resumen) se guarda en `documentos.extraccion` (`jsonb`). Mitigaciones ya presentes que conviene citar en la gestión: las peticiones van con `store: false` y la purga por retención reduce la lectura guardada a modelo/tokens/costo. Nada de eso sustituye el acuerdo contractual. | `infrastructure/adapters/ia/openai.adapter.ts:185, 201-223, 253` · `infrastructure/persistence/postgres/entities/todas.orm-entity.ts:117` · `application/use-cases/documentos/procesar-trabajo.use-case.ts:112-146` · `§19.4, §10.2` (1728-1748) | DPA con OpenAI, *zero data retention* si está disponible, inventario de datos enviados, decisión sobre documentos de identidad (hoy el PDF417 evita la IA cuando se lee). | Sí — Jurídica | Bloqueante | 0,5 | Transferencia a un tercero sin base contractual. |
| **P-12** · Bolsa de empleo | **Acto administrativo ante la Unidad del SPE y ocultar la bolsa hasta entonces, del lado del servidor.** La ruta `/bolsa` no tiene `canActivate`, pero `rolGuard` se declara expresamente «NO un control de seguridad»: la ocultación debe ser en la API. `GET /bolsa/vacantes` no tiene `@Roles` (cualquier sesión lista vacantes) y no existe ninguna bandera de ambiente para la bolsa (`grep -i bolsa` en `configuracion.ts` y `.env.example` → 0). El controlador documenta la dependencia del acto administrativo. | `§8.5, §15.2 (1)` (758-767, 1339-1340) · `apps/web/src/app/app.routes.ts:100-105` · `apps/web/src/app/core/guards/sesion.guard.ts:12-24` · `infrastructure/controllers/bolsa.controller.ts:15-22, 42-53` | Gestión de Extensión y Jurídica; bandera de ambiente evaluada en la API (y `@Roles` en el listado) para no exponer vacantes en marco `laboral` hasta la autorización; guard en la ruta web. | Sí — Unidad del SPE | Bloqueante para M7 | 0,5 (técnico) | Intermediación laboral sin autorización. |
| **P-13** · Seguridad de red y sesión | **Endurecer la exposición de la API, el frontend y la sesión del navegador.** En `dev` API y web se despliegan `--allow-unauthenticated`; `cloudbuild.yaml` ya usa `--no-allow-unauthenticated --ingress=internal-and-cloud-load-balancing`, pero el proxy de nginx no adjunta ningún token de identidad, así que esa configuración produciría 403 sin balanceador o IAP delante: endurecer la API obliga a rediseñar el camino web→API, no solo a cambiar una bandera. No hay *rate limiting* (sin `@fastify/rate-limit` ni `@nestjs/throttler`), la CSP de la API está desactivada, el JWT dura 8 h sin revocación ni *refresh* y `salir()` solo borra el almacenamiento local (no hay cierre de sesión en el servidor). **Frontend:** el JWT completo se guarda en `localStorage` (expuesto a cualquier XSS); los `add_header` de seguridad de `nginx.conf` están a nivel de `server`, pero los bloques `location` de estáticos y de `index.html` declaran su propio `add_header Cache-Control` y nginx **no hereda** en ese caso: el documento principal y los artefactos se sirven **sin** `X-Frame-Options`, `nosniff`, `Referrer-Policy` ni `X-Robots-Tag`; no hay `Content-Security-Policy`, `Strict-Transport-Security` ni `Permissions-Policy` en ninguna parte del frontend. | `infra/gcp/desplegar.sh:219, 229` · `infra/gcp/cloudbuild.yaml:115-116` · `../.github/workflows/sipra-desplegar.yml:86, 120` · `apps/api/src/crear-aplicacion.ts:29-32` · `infrastructure/config/configuracion.ts:63` · `apps/web/nginx.conf:8-11, 20-26, 32-41` · `apps/web/src/app/core/auth/sesion.service.ts:71-80` · `apps/api/package.json` (sin `@fastify/rate-limit` ni `@nestjs/throttler`) · `§10.2` | Balanceador HTTPS con dominio institucional y certificado (o IAP) y token de identidad en el camino nginx→API, Cloud Armor o `@fastify/rate-limit` (formulario público de empresas, `§6.4`), lista de revocación o rotación de `JWT_SECRETO` y cierre de sesión en servidor, token fuera de `localStorage` (cookie `HttpOnly` o memoria), repetir las cabeceras en cada `location` o moverlas a un `include`, definir CSP, HSTS y Permissions-Policy. | Sí — Tecnología (dominio, certificados) | Bloqueante | 4 – 6 | Superficie pública abusable; sesiones no revocables; la página se sirve sin ninguna cabecera de seguridad. |
| **P-14** · Respaldo | **Runbook y ensayo de restauración.** `aprovisionar-ambiente.sh` activa PITR y `REGIONAL` solo en `prod` y retiene 30 respaldos, pero `arranque-unico.sh` (el que sí creó `dev`) solo fija `--backup-start-time`; el versionado del bucket de documentos existe únicamente en `aprovisionar-ambiente.sh`, no en `arranque-unico.sh`. DT §10.7 promete RTO 4 h, RPO 1 h y «prueba de restauración semestral documentada», que no existe. | `infra/gcp/aprovisionar-ambiente.sh:29-38, 60-72, 88-89` · `infra/gcp/arranque-unico.sh:77-80, 103-105` · `§10.7` (995-1000) | Procedimiento de restauración (clon/PITR de Cloud SQL + versionado del bucket), activar versionado en `dev`, ensayo en `qa`, registro con tiempos medidos. | No | Alta | 1 – 2 | RTO/RPO no demostrables ante una pérdida. |
| **P-15** · Observabilidad | **Alertas en Cloud Monitoring y roles de métricas.** Las seis reglas (`TasaDeErroresAlta`, `LatenciaP95Alta`, `TasaAutoAprobacionBaja`, `ObligacionesArlVencidas`, `AccesosFueraDeAlcance`, `CostoIaSobreTope`) existen solo para el Prometheus local; en GCP no hay políticas, canal ni recolección de `/metrics` en ningún guion; `permisos.sh` intenta `logging.logWriter` y `monitoring.metricWriter` y, si falla, imprime la orden; DT §10.10 los declara pendientes para `sipra-app-<amb>`. | `infra/docker/alertas.yml:1-57` · `infra/docker/prometheus.yml:1-19` · `infra/gcp/permisos.sh:24, 67-88` · `§10.10` (1076-1083), `§11` (1092-1122) | Políticas equivalentes (uptime de `/api/v1/salud`, 5xx > 1 %, P95 > 500 ms, auto-aprobación < 60 %, costo IA, ARL vencidas), canal de correo/chat, recolección de `/metrics` con Managed Prometheus desde la red interna (ver P-71), conceder los dos roles a la SA que realmente corre. | Sí — IAM de proyecto (Tecnología) | Alta | 2 – 3 | Incidentes y caída de la auto-aprobación sin aviso. |
| **P-16** · Rendimiento | **Prueba de carga con el volumen de pico.** Avance (0.53.0): ya hay tooling k6 en `performance/` y la carga sostenida LOCAL de upload (P11) quedó aprobada: 6.000 uploads a 8/s, 0 errores, integridad OK (§13.3). Sigue sin medirse en `qa`, con la infraestructura real, el cierre de periodo ni el punto de saturación. | `§7.4, §10.6, §15` (M4b) (505-536, 983-993, 1285) · búsqueda en `sipra/` sin resultados en código | Guion (k6 o artillery) contra `qa` con Cloud Tasks real: cargue concurrente, profundidad de cola, P95, `max-instances`, costo de IA por hora. | No (requiere P-05) | Alta | 3 – 5 | Colapso en las dos últimas semanas del periodo. |
| **P-17** · Lectura con IA | **Calibrar el pipeline con documentos reales durante el piloto.** El arnés `ia:evaluar` genera un corpus sintético con pdfkit y solo instancia `simulado` u `openai`; es el único archivo de `herramientas/` (y queda fuera del lint, P-76). La tasa de auto-aprobación (indicador del proyecto) no se puede afirmar. Los umbrales son parámetros operativos `pipeline.umbral_verde` / `pipeline.umbral_amarillo` con validación de coherencia; la regla `TasaAutoAprobacionBaja` fija el 60 % como alarma. | `apps/api/herramientas/evaluar-lectura.ts:1-40, 250-266` · `application/use-cases/administracion/parametros.use-case.ts:107-108, 148-150` · `infra/docker/alertas.yml:25-36` · `§15.1` («Calibración del pipeline»), `§19.2` (1284, 1312-1314) | Muestra anonimizada por tipo documental (con aval jurídico), corrida `ia:evaluar --driver=openai` extendida a corpus real, matriz de confusión por tipo y criterio, ajuste de umbrales y de `CRITERIOS_DOCUMENTALES`, medición de la banda amarilla. | Sí — datos reales (Jurídica, Área de Prácticas) | Alta (bloqueante para escalar más allá del piloto) | 5 – 8 | Devoluciones falsas o aprobaciones indebidas; el objetivo del 10–15 % de revisión humana no se demuestra. |
| **P-59** · Entrega / repositorio | **Resuelto el 14 de octubre de 2026: SIPRA tiene repositorio propio.** Hallazgo original: SIPRA no existía en `main` del repositorio `Productoacademico` (`git ls-tree origin/main` solo mostraba la app Producto Académico y la rama `claude/sipra-practicas-setup-l0zasi` estaba **56 commits adelante y 0 atrás**), de modo que `sipra-ci.yml` nunca había corrido y fusionar habría publicado `sipra/**` en `productoacademico.netlify.app` (`netlify.toml` con `publish = "."` sin exclusiones). Resolución: la carpeta `sipra/` se separó con `git subtree split` a este repositorio privado, `ironfuentes-netizen/sipra-practicas`, conservando los 57 commits de historial; la rama principal es `main`; los flujos de GitHub Actions pasaron a `.github/workflows/`; Netlify no interviene. | `git subtree split --prefix=sipra` (57 commits) · `git log --oneline main` en este repositorio · `.github/workflows/ci.yml:6-8` · GitHub Actions: ejecución 38628704343 de «SIPRA · integración continua» en verde (14 de octubre de 2026) | Queda decidir si la carpeta `sipra/` del repositorio Producto Académico se retira o se deja como historial (decisión del propietario). | No | Resuelto | 0 | Ninguno, siempre que no se sigan haciendo cambios en la copia antigua: desde ahora todo cambio de SIPRA se hace aquí. |
| **P-60** · Identidad / piloto | **Cargue inicial de estudiantes del periodo y alta provisional de usuarios `empresa` y `estudiante`.** No hay código que cree usuarios `estudiante` desde SINU ni desde un cargue: `gestionar-usuarios.use-case.ts:18-19` lo delega a «la matrícula (SINU)» sin implementarlo y todos los usos de `sinu.buscarPorDocumento` son de solo consulta. `CrearUsuarioDto.rol` está restringido a `ROLES_ADMINISTRATIVOS` (sin `empresa` ni `estudiante`) y el caso de uso fija `empresaId: null`; los estudiantes y el único usuario `empresa` del sistema provienen de las semillas. Con OIDC obligatorio en `pre`/`prod` y el rechazo de cuentas sin perfil activo, **ningún estudiante podría entrar** al piloto hasta cargar sus perfiles, independientemente de P-18. | `application/use-cases/administracion/gestionar-usuarios.use-case.ts:18-19, 48, 54-72` · `application/dtos/usuario.dto.ts:13` · `domain/value-objects/rol.vo.ts:37-43` · `application/use-cases/practicas/registrar-practica.use-case.ts:120` · `application/use-cases/administracion/vistas-sinu.use-case.ts:73, 112` · `infrastructure/controllers/auth.controller.ts:108-114` · `infrastructure/config/configuracion.ts:182-187` · `infrastructure/persistence/postgres/seeds/ejecutar-semillas.ts:205-218` | Cargue inicial de estudiantes del periodo (CSV del listado de matriculados o desde el simulado de SINU) y alta manual provisional por administrador de usuarios `empresa` (con `empresaId`) y `estudiante` (con `programaId`) mientras llegan P-19 y P-35; debe estar listo **antes** de encender OIDC (P-01). | Sí — Registro / Área de Prácticas (listado de matriculados); arranca con el simulado | Bloqueante para el piloto | 3 – 4 | El piloto en `pre` no puede empezar; en `qa`/`pre` no hay forma de incorporar estudiantes ni empresas sin tocar la base a mano. |

---

#### B) Integraciones reales pendientes

| ID · Área | Título y descripción | Evidencia | Qué se necesita | Dep. externa | Prioridad | Días | Riesgo si no se hace |
|---|---|---|---|---|:--:|:--:|---|
| **P-18** · SINU | **Adaptador HTTP real de SINU (matrícula y asignación docente).** La configuración admite `SINU_DRIVER=http`, `SINU_BASE_URL`, `SINU_API_KEY`, pero `app.module.ts` enlaza **siempre** el simulado y no existe ninguna clase HTTP (`grep 'class .*Sinu'` → solo el simulado). El diagnóstico de administración reporta ese driver como si tuviera efecto, lo que induce a error. `.env.example:73` declara `SINU_VENTANA_SINCRONIZACION_CRON`, variable que ningún archivo de `src` lee (el cron está fijo en `tareas-programadas.service.ts:35`); `CORREO_DRIVER` aparece dos veces en `.env.example` (`:76` y `:108`). | `configuracion.ts:118-120` · `infrastructure/modules/app.module.ts:253-254` · `infrastructure/adapters/externos/externos.adapter.ts:57-129` · `domain/ports/out/servicios-externos.port.ts:91-126` · `infrastructure/controllers/administracion.controller.ts:81` · `.env.example:69-76, 108` · `§15.2 (3)` (1320-1324, 1343-1344) | Método de acceso (`§15.2 (3)`: API, vista o réplica), adaptador que implemente los tres métodos de `SinuPort`, mapeo de `MatriculaSinu`, factoría por driver en `app.module.ts`, pruebas de contrato; mientras tanto, retirar o conectar las variables muertas y corregir el diagnóstico. | Sí — Tecnología / SINU | Alta | 5 – 10 | Matrícula, docentes y vistas SINU con datos sintéticos; sincronizador sin efecto real; variables que prometen lo que no hacen. |
| **P-19** · Identidad | **Alta y sincronización de estudiantes desde SINU e invitaciones de un solo uso (M1).** Corrección: «los usuarios se crean a mano» era impreciso. Los **docentes** ya se crean y asignan automáticamente desde SINU (simulado) en la sincronización diaria; los **administrativos** sí se crean a mano; lo que **no existe** es ninguna vía para dar de alta **estudiantes** (P-60 cubre el cargue inicial del piloto; este ítem, la sincronización permanente). Las invitaciones de un solo uso no existen (`grep -i invitac` → solo la plantilla de correo). | `application/use-cases/administracion/vistas-sinu.use-case.ts:153-206` · `application/use-cases/administracion/gestionar-usuarios.use-case.ts:18-19, 48` · `infrastructure/modules/tareas-programadas.service.ts:35` · `infrastructure/controllers/auth.controller.ts:108-114` · `domain/services/plantillas-notificacion.domain-service.ts:268-277` · `§15` (M1) (1281) | Tarea de sincronización de estudiantes (alta/baja por periodo) sobre `SinuPort`, que puede empezar con el simulado antes de P-18 y cerrarse con el adaptador real; tokens de un solo uso con vencimiento para administrativos y docentes. | Sí — P-18 para datos reales (arranca con el simulado) | Alta | 3 – 5 | Gestión manual de cientos de estudiantes cada periodo; sin P-60 ni esto, nadie entra en producción. |
| **P-20** · RUES | **Consulta real al RUES por NIT.** `RuesSimuladoAdapter` responde tres NIT fijos; `app.module.ts:253` lo enlaza sin factoría; el caso de uso ya tolera la indisponibilidad (el `catch` deja señal `advertencia`). No hay otra implementación de `RuesPort`. | `infrastructure/adapters/externos/externos.adapter.ts:8-55` · `infrastructure/modules/app.module.ts:253` · `application/use-cases/empresas/gestionar-empresa.use-case.ts:102-147` · `domain/ports/out/servicios-externos.port.ts:77-89` · `§2.3, §15` (M6) (134, 1287) | Convenio o servicio (Confecámaras/RUES), adaptador con caché (si se conserva Redis, ver P-47), factoría por driver. | Sí — convenio de acceso (Tecnología/Jurídica) | Alta | 3 – 5 | Habilitación de empresas sin contraste externo. |
| **P-21** · C-Digital | **Carga de la nota en C-Digital tras el cierre.** `cierre.domain-service.ts` calcula la aprobación con `nota` y `NOTA_MINIMA_APROBACION`; no hay puerto ni adaptador hacia C-Digital (la única mención en `src` es una pregunta frecuente). La carga sigue manual. | `domain/services/cierre.domain-service.ts:1-48` · `domain/entities/preguntas-frecuentes.ts:441` · `§15.1` («Nota a C-Digital»), `§17.4` (1326-1328, 1528-1536) | Mismo método de acceso que SINU; puerto nuevo; registro en auditoría del envío. | Sí — Tecnología | Media | 3 – 5 | Doble digitación del docente. |
| **P-22** · EPS | **Verificación de afiliación a EPS en ADRES o RUAF.** El servicio de dominio deja la EPS como `revision_manual` cuando el régimen es especial/FOMAG o falta fecha y, cuando cumple la vigencia, solo anota «se contrasta en ADRES o RUAF» sin consulta alguna. No existe puerto para ADRES/RUAF. | `domain/services/validacion-arl.domain-service.ts:9-18, 100-115` · `§17.4` (1322-1324, 1530) | Acceso (BDUA de ADRES o RUAF por convenio), puerto y adaptador, mantener «revisión manual» como respaldo. | Sí — ADRES/RUAF | Media | 3 – 6 | Carga del auxiliar en cada solicitud de ARL. |
| **P-23** · ARL | **Archivo de afiliación en lote y novedades PILA (M5).** El consolidado diario se envía por correo a las 7:00 (`enviarConsolidadoDiario`); Capital Social expide el certificado y el auxiliar lo remite a mano. No hay archivo de afiliación en lote ni novedades/retiros (`lote`, `pila` en el caso de uso → 0). | `infrastructure/modules/tareas-programadas.service.ts:43-52` · `application/use-cases/practicas/solicitud-arl.use-case.ts:219-295, 314-321` · `§15` (M5), `§15.1` (1286, 1321-1322) | Formato que acepte Capital Social/ARL, generación por lote desde las aprobadas, registro de retiros (novedades). | Sí — Capital Social / ARL | Media | 4 – 6 | Afiliaciones una a una. |
| **P-24** · Cédula (PDF417) | **Confirmar la disposición de la trama con la Registraduría.** `DISPOSICION_TRAMA.confirmada = false` con posiciones supuestas; el pipeline entrega nombres y apellidos con confianza 0 mientras no se confirme y la comparación de titular queda en `null` (DT §7.13). Existen `test/pdf417.spec.ts` y `test/pdf417-adaptador.spec.ts`. | `domain/services/pdf417.domain-service.ts:30-50` · `application/use-cases/documentos/pipeline-validacion.use-case.ts:538-566` · `test/pdf417.spec.ts` · `§7.13, §15.1` (659-686, 1307-1310) | Especificación oficial o muestra controlada con consentimiento; ajustar la constante; ampliar `test/pdf417.spec.ts`. | Sí — Registraduría / consentimientos | Media | 0,5 – 1 | No se detecta la cédula de otra persona. |
| **P-25** · Costos de IA | **Recalibrar el estimador con `usage` real.** `gpt-6-luna` lleva `publicada: false` en su regla de imagen: se asume el multiplicador de la familia. Los supuestos están en `SUPUESTOS_PREDETERMINADOS`. El arnés `ia:evaluar` ya reporta tokens y costo reales, así que la recalibración tiene herramienta. | `domain/entities/tarifas-ia.ts:17-18, 71-80` · `domain/services/costos-ia.domain-service.ts:59-83` · `apps/api/herramientas/evaluar-lectura.ts:1-19` · `§19.5` (1766-1775) | Primeras 200 lecturas reales, comparar tokens estimados vs reales por tipo, ajustar los supuestos. | Sí — llave de OpenAI | Media | 1 – 2 | Presupuesto por estudiante errado. |
| **P-26** · Costos de IA | **Batch API o `service_tier: flex` para el lote nocturno (−50 %).** El descuento es solo un campo informativo (`descuentoLotePorcentaje`); el adaptador llama `POST {urlBase}/responses` de forma síncrona y no envía `service_tier` ni usa la Batch API; la cola `lote` existe en ambos adaptadores. | `domain/entities/tarifas-ia.ts:47-48` · `infrastructure/adapters/ia/openai.adapter.ts:178, 322` · `infrastructure/adapters/cola/cola.adapter.ts:24, 124-130` · `§19.5` (1750-1799) | Adaptador de lote (JSONL, sondeo de resultados) o `flex` como alternativa simple; decidir qué va a lote (reprocesos, segunda pasada). | No | Media | 4 – 6 | Costo doble en lote (hoy ≈ 13 USD por 1 000 estudiantes: impacto bajo). |
| **P-27** · Lectura con IA | **Segunda pasada con modelo mayor para casos dudosos.** `gpt-5.6-terra` y `gpt-6.1-sol` llevan `recomendacion: 'escalamiento'`, pero `escalamiento` no aparece en `src` fuera de `tarifas-ia.ts`: ningún camino del pipeline hace una segunda lectura con otro modelo; `OPENAI_MODELO_ESCALAMIENTO` no existe en `configuracion.ts`. El acumulado `gastoPrevioUsd` (DT §19.4) ya sumaría una segunda pasada. | `domain/entities/tarifas-ia.ts:55, 88-94, 102-109` · `infrastructure/config/configuracion.ts:88-105` · `§19.5` (1733-1735, 1761-1762) | Regla en `PipelineValidacionUseCase` (banda amarilla + criterios no determinables → segunda lectura con `OPENAI_MODELO_ESCALAMIENTO`), parámetro operativo, acumulación con `gastoPrevioUsd`. | No | Media | 3 – 4 | Más documentos a revisión humana de los necesarios. |
| **P-28** · Lectura con IA | **Verificar el adaptador de Anthropic con llave real.** Modelo por defecto `claude-sonnet-5`, URL `api.anthropic.com/v1/messages`, cabecera `anthropic-version: 2023-06-01`, salida JSON libre con limpieza de cercas, `max_tokens: 2048`; a diferencia del de OpenAI, **no tiene** tiempo máximo (`AbortSignal`), ni reintento, ni clasificación de errores. El arnés solo construye simulado u OpenAI. Si el identificador de modelo y la tarifa son vigentes no puede determinarse desde el repositorio. | `infrastructure/adapters/ia/extraccion.adapter.ts:218-300` · `infrastructure/config/configuracion.ts:104-105, 259-261` · `domain/entities/tarifas-ia.ts:222-229` · `apps/api/herramientas/evaluar-lectura.ts:250-266` | Confirmar modelo y tarifa vigentes, salida estructurada, tiempo máximo y reintentos como en OpenAI, extender el arnés a `--driver=anthropic`. | Sí — llave | Baja | 1 – 2 | La alternativa de proveedor no está probada. |

---

#### C) Funcionalidad faltante del proceso

| ID · Área | Título y descripción | Evidencia | Qué se necesita | Dep. externa | Prioridad | Días | Riesgo si no se hace |
|---|---|---|---|---|:--:|:--:|---|
| **P-29** · Bolsa de empleo | **Postulaciones: casos de uso, API y pantalla.** Existen la entidad, los estados, las tablas `postulaciones` y `habilitaciones_bolsa` y un DTO, pero no hay puerto de repositorio, caso de uso, ruta ni interfaz. Más amplio de lo descrito: `habilitaciones_bolsa` no tiene entidad ORM (`todas.orm-entity.ts` solo declara `PostulacionOrm`) y `listar()` para estudiante no comprueba habilitación alguna; la pantalla web solo lista vacantes y valida texto (no hay formulario para crear ni publicar: `api.service.ts` tiene `publicarVacante` sin uso y no existe `crearVacante`); la única prueba del módulo es `antidiscriminacion.spec.ts` y `GestionarVacanteUseCase` no tiene pruebas. | `domain/entities/vacante.entity.ts:20-33` · `application/dtos/vacante.dto.ts:43-46` · `application/use-cases/vacantes/gestionar-vacante.use-case.ts:34-139` · `infrastructure/controllers/bolsa.controller.ts:29-84` (validar-texto, listar, crear, publicar) · `infrastructure/persistence/postgres/migrations/1756000000000-EsquemaInicial.ts:253-280` · `infrastructure/persistence/postgres/entities/todas.orm-entity.ts:165-175` (sin `HabilitacionBolsaOrm`) · `domain/ports/out/repositorios.port.ts:128-134` · `apps/web/src/app/features/bolsa/bolsa.component.ts:104-128` · `apps/web/src/app/core/services/api.service.ts:278-292` · `§4.4, §15` (M7) | Puerto y adaptador (incluida la entidad de habilitaciones), casos de uso (postular, cambiar estado, listar por empresa y estudiante), habilitación con vigencia comprobada en `listar()`, pantallas para estudiante, empresa y Extensión (incluido crear/publicar vacante), notificaciones, auditoría y pruebas. Requiere P-66 (ciclo de la vacante). | Sí — P-12 para activar | Alta | 6 – 10 | M7 inoperante aun con la autorización del SPE. |
| **P-30** · Administración | **Pantalla de Parámetros (M12) en la web.** La API expone `GET/PUT/DELETE administracion/parametros` (líneas 105-168; el `DELETE` va en 148-168), pero en la web no hay ruta `parametros`, ni entrada de menú en `shell.component.ts`, ni modelo en `modelos.ts`, ni método en `api.service.ts` (`grep -i parametro apps/web/src/app` → 0); hoy la Dirección solo podría cambiarlos por Swagger o `curl`. | `infrastructure/controllers/administracion.controller.ts:105-168` · `apps/web/src/app/app.routes.ts:8-130` (sin `parametros`) · `apps/web/src/app/core/services/api.service.ts` (sin `parametros`) · `apps/web/src/app/layout/shell.component.ts` (sin entrada) · bitácora 0.8 | Componente con lista, naturaleza (operativo/normativo con norma citada), edición con motivo ≥ 10 caracteres, restauración a fábrica; servicio en `api.service.ts`; junto con P-55 para que cada cambio surta efecto. | No | Alta | 2 – 3 | El beneficio central de M12 («parametrizar sin desplegar») no llega al usuario. |
| **P-31** · Reportes SPE | **Informe estadístico mensual (remitidos/colocados) y plantillas SNIES.** Solo existen `GET reportes/spe/vacantes`, `GET reportes/spe/plazas` (diarios) y `GET reportes/catalogos`; «SNIES» aparece únicamente en el documento técnico. `ESTADOS_REPORTABLES_SPE` (`remitido`, `colocado`) está definida y no la usa ningún archivo de `src` ni de `test`; el informe mensual depende además de P-29 (sin postulaciones no hay remitidos ni colocados que contar). | `infrastructure/controllers/reportes.controller.ts:24-68` · `domain/entities/vacante.entity.ts:29-33` · `§15` (M9) (1290, 326-337) · `grep -rn ESTADOS_REPORTABLES_SPE apps/api/src apps/api/test` → solo la definición | Formato del informe mensual (Extensión) y plantillas SNIES (Registro/Planeación), casos de uso y exportación. | Sí — Extensión / Registro | Media | 4 – 6 | Reportes manuales mes a mes. |
| **P-32** · Notificaciones | **Bandeja de notificaciones dentro de la plataforma.** `NotificacionPort` solo tiene `enviar()` (correo); no hay tabla `notificaciones`, ni entidad ORM (14 entidades, ninguna de notificaciones), ni servicio ni componente de bandeja/campana en la web. | `domain/ports/out/servicios-externos.port.ts:146-149` · `infrastructure/persistence/postgres/entities/todas.orm-entity.ts` · `§15` (M10), `§17.4` (1287, 1535) | Tabla `notificaciones`, puerto, marcar leído, campana en `layout/shell.component`, sondeo o SSE. | No | Media | 4 – 6 | Dependencia total del correo. |
| **P-33** · Administración | **Historial de cambios por parámetro.** La auditoría guarda valor anterior, nuevo, autor y motivo, pero se registra con `entidad: 'parametro'` y `entidadId: null`; la clave viaja solo en `metadatos.clave` y `AuditoriaRepositoryPort.listar` no filtra por metadatos: el historial por clave exige ampliar el puerto y el adaptador (consulta sobre `metadatos->>'clave'`) además del endpoint y la vista. | `infrastructure/controllers/administracion.controller.ts:138-141, 160-163` · `domain/ports/out/repositorios.port.ts:136-147` · `§15` (M12) · bitácora 0.8 | Filtro por metadatos en puerto y adaptador, endpoint `GET parametros/:clave/historial` y vista (junto con P-30). | No | Baja | 1 – 2 | Trazabilidad solo por la auditoría general. |
| **P-34** · Prácticas | **Flujo propio de validación de experiencia laboral: comité, acta y cruce con PILA.** Corrección: la modalidad **no** «pasa directo a `finalizada`». El grafo permite `inscrita → finalizada` para las modalidades sin afiliación nueva, pero ningún caso de uso ni controlador invoca esa transición (arista muerta); en la práctica sigue el flujo normal y lo que se exime es la compuerta ARL (`verificarCompuertaArl` retorna de inmediato para `SIN_AFILIACION_NUEVA`), exención que cubre también `combinacion_funciones`. Sí hay controles documentales (certificado laboral con funciones y contrato en formalización, ARL en inicio, plan en avance, formato de seguimiento final en cierre). El mensaje de error aún habla de «homologación» (nombre anterior; ver P-49). Lo que realmente falta: flujo de comité/decisión con acta y el cruce certificación laboral vs planilla de aportes (PILA), señalado como el mayor riesgo de fraude. | `domain/entities/practica.entity.ts:3-7, 162-166, 233-236, 256-268` · `domain/entities/modalidad.entity.ts:39, 360-384` · `domain/services/obligaciones.domain-service.ts:25` · migración `1756000004000-ModalidadesRealesYEtapas.ts:20` · `§4.1` (285-304), `§7.14` (697-700), `§15` (M2) | Definición con el Área de Prácticas (documentos, decisión, actas), transiciones de comité, cruce certificación laboral vs PILA, retirar la arista muerta o usarla, corregir el mensaje. | Sí — Área de Prácticas | Media | 4 – 6 | Fraude no controlado en la modalidad más sensible. |
| **P-35** · Empresas | **Invitación de administrador de empresa de un solo uso (72 h), creación del usuario `empresa` y verificación antibots.** La plantilla promete «un solo uso y vence en 72 horas», pero `EventoNotificable.INVITACION_EMPRESA` tiene cero emisores y **no existe ninguna vía en operación para crear un usuario con rol `empresa`**: `CrearUsuarioDto.rol` está restringido a `ROLES_ADMINISTRATIVOS` y el caso de uso fija `empresaId: null`; el único usuario `empresa` lo crea la semilla. Habilitar una empresa (`decidir → habilitar`) no crea usuario ni envía invitación. El formulario público tiene solo el campo trampa `sitioWebAlterno` (dos rutas públicas: `POST empresas/solicitudes` y `POST empresas/nit/verificar`). | `domain/services/plantillas-notificacion.domain-service.ts:137-138, 268-281` · `application/dtos/usuario.dto.ts:13` · `domain/value-objects/rol.vo.ts:37-43` · `application/use-cases/administracion/gestionar-usuarios.use-case.ts:72` · `application/use-cases/empresas/gestionar-empresa.use-case.ts:38, 170-200` · `infrastructure/controllers/empresas.controller.ts:24-25, 46-47` · `infrastructure/persistence/postgres/seeds/ejecutar-semillas.ts:215-218` · `§6.4, §15` (M6) (431-443) | Tabla de invitaciones (hash del token, vencimiento), emisión al habilitar, endpoint de aceptación que crea el usuario `empresa` con `empresaId`, reCAPTCHA/Turnstile en el formulario público (ajustar CSP del frontend, P-13), *rate limit*; el formulario público en sí es P-64. | No (cuenta de Turnstile/reCAPTCHA) | Alta | 3 – 5 | Empresas habilitadas sin usuario para operar; abuso del formulario público. |
| **P-36** · Acompañamiento | **Pulso mensual de dos toques.** `AcompanamientoDomainService.evaluar` solo usa reenvíos, estados de documentos, obligaciones, respuesta de la empresa y cierre de periodo; «pulso» no aparece en `apps/api/src` ni `apps/web/src`. Decisión pendiente de la Dirección. | `domain/services/acompanamiento.domain-service.ts:5-40` · `grep -rni pulso` → 0 · `§15` (M8), `§15.1` (1286, 1314-1316) | Decisión; luego formulario de dos preguntas, recordatorio y alimentación de la señal. | Sí — Dirección | Baja | 2 – 4 | Sin información entre inicio y cierre. |
| **P-37** · Proceso SGP | **Acta de inicio digital generada desde la plataforma.** Corrección: la evidencia del backlog inicial era solo documental y mezclaba dos trabajos. La comparación «jefe del FUR vs firmante del acta» cuesta 0,5–1 día y va en P-65 (los insumos ya existen). Lo que falta por completo es el **acta de inicio digital con campos**: hoy el acta se carga como documento externo y la regla `C3_FIRMANTE_DISCREPANTE` compara `planilla_horas.nombre_firmante` contra `carta_aceptacion.firma_representante`, no el acta. | `infrastructure/adapters/ia/extraccion.adapter.ts:336-340, 387-397` · `domain/entities/campos-extraccion.ts:23-26` · `domain/entities/criterios-documentales.ts:86-100` · `§17.4, §7.10` (626-636, 1530-1531) | Formulario del acta (partes, jefe inmediato, fechas, funciones), generación PDF con el patrón de `cartas_presentacion`, aceptación de la empresa, registro como documento del expediente. | No | Media | 3 – 5 | Revisión manual del auxiliar en cada acta; doble digitación. |
| **P-38** · Documentos | **Firmas digitales certificadas.** Los criterios exigen «Firma digital del jefe inmediato; el nombre escrito no es firma» y `FIRMA_VALIDA`, pero la única verificación es el campo `firmas_presentes` que el modelo rellena visualmente; no hay validación PAdES/CMS ni lista de certificadoras (`pades`, `pkcs`, `certificadora`, `ONAC` → 0). | `domain/entities/criterios-documentales.ts:40, 157` · `domain/entities/campos-extraccion.ts:25, 43, 73, 81, 89, 119` · `§15` (M13), `§17.4, §17.5, §7.1` (1291, 1532) | Validación de firmas PAdES/CMS en PDF, lista de certificadoras acreditadas, resultado como bandera determinística. | Sí — ONAC / certificadoras | Baja | 4 – 6 | Firma falsa no detectable. |
| **P-39** · Matriz documental | **Ratificar las matrices de pasantía investigativa, Estado Joven y asesoría/asistencia técnica.** Las tres llevan `matrizPendienteDeRatificar: true` y el servicio de requisitos lo expone como `requiereRatificacion` al expediente; el documento institucional no las describe. | `domain/entities/modalidad.entity.ts:135, 270-281, 447-458, 461-472` · `domain/services/requisitos.domain-service.ts:36-37` · `test/proceso-sgp-catalogo.spec.ts` · `§17.5` último párrafo (1525-1527) | Confirmación del Área de Prácticas; ajustar matriz y `test/proceso-sgp-catalogo.spec.ts`. | Sí — Área de Prácticas | Media | 0,5 – 1 | Exigir documentos equivocados en tres modalidades. |
| **P-40** · Auditoría | **Detección de uso anómalo: evaluarla donde ocurre, auditar la descarga y avisar por correo.** `verificarUsoAnomalo` solo escribe un `warn` y tiene un **único** llamador, `GET /practicas` (listado), cuyo resultado booleano se descarta; `GET /practicas/:id`, `GET /documentos/:id/enlace` y `GET /documentos/descarga` no la invocan: quien recorra expedientes o descargue documentos directamente nunca dispara la alerta. Además el contador suma `expediente_consultado`, `documento_visualizado` y `documento_descargado`, pero `DOCUMENTO_DESCARGADO` **nunca se registra**: `GET documentos/descarga` es `@Publico()`, verifica la firma y sirve el archivo sin auditar (la auditoría ocurre solo al generar el enlace), pese a que DT §8.8 promete «cada visualización y descarga». | `infrastructure/modules/auditoria.service.ts:64-76` · `infrastructure/controllers/practicas.controller.ts:70` (único llamador) · `infrastructure/controllers/documentos.controller.ts:111-114, 141-166` · `application/use-cases/documentos/gestionar-documento.use-case.ts:227` · `infrastructure/adapters/persistence/postgres/repositorios.adapter.ts:370-379` · `domain/entities/auditoria.entity.ts:56` · `infrastructure/observability/metricas.service.ts:80` · `§8.8, §15` (M11) (852-854) | Registrar `DOCUMENTO_DESCARGADO` al servir (con la ruta como `entidadId`), mover la verificación a un interceptor o invocarla en los tres endpoints, evento notificable al administrador con plantilla (la métrica `sipra_accesos_fuera_de_alcance_total` ya existe), pruebas unitarias. | No | Media | 2 – 2,5 | La alerta no llega a nadie y no se dispara en los accesos que importan; la auditoría subestima las descargas. |
| **P-41** · Cargue desde celular | **Fotos de teléfono: HEIC, orientación EXIF y JPEG progresivo.** Firmas binarias solo PDF/JPEG/PNG; el `<input>` del expediente acepta solo esos tres MIME (y la pista dice «PDF sin contraseña» aunque admite imágenes); el adaptador de OpenAI rechaza HEIC/TIFF/BMP con «no hay conversión posible»; el decodificador local devuelve `null` ante JPEG progresivo (SOF2), por lo que no hay hash perceptual para esas fotos (planilla reutilizada sin detectar); «exif», «orientation» y «heic» no aparecen en `src`. | `domain/services/forense.domain-service.ts:9-13` · `apps/web/src/app/features/practicas/expediente.component.ts:210-211` · `infrastructure/adapters/ia/openai.adapter.ts:39-40, 210-214` · `infrastructure/adapters/imagen/decodificador.adapter.ts:185-193, 233-234` · `§15` (M3) (1282) | Conversión HEIC→JPEG (o rechazo claro en la captura guiada), rotación por EXIF, decodificación progresiva o conversión previa, pruebas con fotos reales de varios teléfonos. | No | Alta | 3 – 5 | Rechazos masivos de fotos de iPhone; planillas repetidas sin detectar. |
| **P-42** · Datos | **Migración de datos históricos del SGP actual (por confirmar).** Ni el documento ni el código mencionan carga inicial, datos históricos ni migración desde el SGP actual; la única referencia a la «plataforma actual» es la sección 17 (paridad funcional). La única carga existente son las semillas sintéticas. | `grep -ni 'históric'`, «carga inicial», «migración de datos», «SGP actual» en `docs/`, `README.md` → solo líneas 38, 765, 1413 (sección 17) · `apps/api/src` → 0 · `infrastructure/persistence/postgres/seeds/ejecutar-semillas.ts` | Definir si hay carga inicial (prácticas activas del periodo, usuarios, empresas), formato de exportación del SGP, guion de carga idempotente. P-46 depende de esta definición. | Sí — Área de Prácticas / dueño del SGP | Media (alta si hay corte de periodo) | 5 – 10 | Arranque en vacío a mitad de periodo. |
| **P-61** · Notificaciones | **Seis plantillas de notificación sin emisor.** De los dieciocho `EventoNotificable`, `DOCUMENTO_APROBADO`, `OBLIGACION_POR_VENCER`, `PRACTICA_ACTIVADA`, `EMPRESA_HABILITADA`, `INVITACION_EMPRESA` y `CERTIFICADO_EMITIDO` tienen plantilla pero cero usos fuera de `plantillas-notificacion.domain-service.ts` (los otros doce sí se emiten). DT §8.7 afirma que los ocho eventos originales se notifican. El más grave es `OBLIGACION_POR_VENCER`: el motor solo marca vencidas, nunca avisa antes. | `domain/services/plantillas-notificacion.domain-service.ts:14-45, 125-159` · `infrastructure/modules/tareas-programadas.service.ts:54-59` · `grep -rn 'EventoNotificable.<EVENTO>' apps/api/src` por evento · `§8.7` (830-832) | Emitir cada evento desde su caso de uso (aprobación de documento, activación de práctica, habilitación de empresa, aviso previo de vencimiento con ventana parametrizable); `INVITACION_EMPRESA` con P-35 y `CERTIFICADO_EMITIDO` con P-63; prueba que recorra el catálogo y falle ante una plantilla sin emisor. | No | Alta | 1 – 2 | El estudiante no recibe aviso antes de vencer una obligación ni confirmación de aprobación; el documento promete notificaciones que no salen. |
| **P-62** · Datos personales / Cumplimiento | **Autorización de tratamiento de datos sin flujo de aceptación.** La obligación `AUTORIZACION_TRATAMIENTO` se crea en cada práctica con `fechaLimite: ahora` y efecto `BLOQUEA_CARGUE`, pero ningún caso de uso la cumple (el único `cumplir()` del sistema es el de ARL), `BLOQUEA_CARGUE` no se aplica en ninguna parte de `application/` ni `infrastructure/`, `AccionAuditada.AUTORIZACION_TRATAMIENTO` no se usa y no hay pantalla ni endpoint de aceptación. Resultado: toda práctica muestra una obligación vencida que nadie puede cerrar y el consentimiento de la Ley 1581 **no se recoge en la plataforma**. Lo mismo ocurre con `REPORTE_PLAZA_PRACTICA` y `CERTIFICACION_PRACTICA`: se crean y nunca pasan a `cumplida`. | `domain/services/obligaciones.domain-service.ts:22, 36, 44` · `domain/entities/obligacion.entity.ts:62-68, 114-116` · `application/use-cases/practicas/gestionar-practica.use-case.ts:247` (único `cumplir()`) · `infrastructure/controllers/cumplimiento.controller.ts:22-47` (solo consultas) | Pantalla y endpoint de aceptación con el texto aprobado por Jurídica (P-10), registro auditado (`AUTORIZACION_TRATAMIENTO` con fecha y versión del texto), aplicar `BLOQUEA_CARGUE` en el cargue de documentos, cumplir `REPORTE_PLAZA_PRACTICA` al generar el reporte y `CERTIFICACION_PRACTICA` al emitir el certificado (P-63). | Sí — Jurídica (texto de la autorización) | Alta | 2 – 3 | Sin consentimiento registrado no se puede operar con datos reales; obligaciones «vencidas» permanentes que confunden al estudiante y al tutor. |
| **P-63** · Certificación | **El certificado de práctica no se emite.** El estado `certificada` se alcanza en el cierre sin generar documento alguno; no hay caso de uso, PDF ni código de verificación público, aunque la plantilla promete «Cualquier tercero puede verificar su autenticidad con el código» y DT §8.8 dice que cada emisión queda auditada. `AccionAuditada.CERTIFICADO_EMITIDO` y `EventoNotificable.CERTIFICADO_EMITIDO` no tienen uso. | `application/use-cases/practicas/bitacora.use-case.ts:265-298` · `domain/services/plantillas-notificacion.domain-service.ts:283-291` · `grep -rn CERTIFICADO_EMITIDO apps/api/src` → solo definiciones · `§8.8` (848-850) | Caso de uso de emisión (reutilizando `infrastructure/adapters/pdf/pdfkit.adapter.ts` y el patrón de `cartas_presentacion`), código de verificación y endpoint público de consulta, auditoría y notificación, cumplimiento de `CERTIFICACION_PRACTICA` (P-62). | No | Media | 2 – 4 | El estudiante termina sin certificado; la promesa de verificación por terceros es falsa. |
| **P-64** · Empresas | **El formulario público de solicitud de empresa no existe en la web.** `POST empresas/solicitudes` es `@Publico()` y DT §6.4 lo describe como «la única superficie expuesta sin autenticación», pero ningún componente de Angular lo invoca: `api.service.ts` solo consume `empresas/nit/verificar` y `grep -rn 'solicitudes' apps/web/src` no devuelve ninguna llamada de empresa; no hay ruta pública. Una empresa solo puede pedir su registro por Swagger o `curl`. | `infrastructure/controllers/empresas.controller.ts:24-45` · `apps/web/src/app/core/services/api.service.ts:252` · `apps/web/src/app/app.routes.ts` (sin ruta pública) · `§6.4` (431-443) | Ruta pública en el SPA con el formulario (NIT, razón social, contacto, campo trampa), llamadas a `empresas/nit/verificar` y `empresas/solicitudes`, mensajes de resultado; antibots y *rate limit* junto con P-35. | No | Alta | 1 – 2 | El canal de entrada de empresas descrito en el documento no existe para el usuario. |
| **P-65** · Validación (capa 3) | **Dos reglas de coherencia cruzada que no operan: NIT de empresa en `null` y jefe del FUR fuera del contexto.** (1) `C3_NIT_NO_CORRESPONDE_EMPRESA` figura como implementada en DT §7.10 y el adaptador la contiene, pero el pipeline pasa siempre `nitEmpresa: null` al contexto de la capa 3 aunque la práctica guarda `empresaNit`: el cruce NIT leído vs empresa registrada nunca se dispara. (2) El FUR guarda `jefeInmediatoNombre` y la extracción del acta devuelve `nombre_responsable`, `cargo_responsable` y `firmas_presentes`, pero el contexto solo recibe `nitEmpresa`, `fechaInicio` y `nombreEstudiante`: la comparación jefe-del-acta vs firmante sigue siendo manual (desglosado de P-37). | `application/use-cases/documentos/pipeline-validacion.use-case.ts:266-285` · `infrastructure/adapters/ia/extraccion.adapter.ts:336-340, 360-371, 387-397` · `domain/entities/practica.entity.ts:82-85, 108` · `domain/entities/campos-extraccion.ts:23-26` · `§7.10` (626-636) | Pasar `empresaNit` y `jefeInmediatoNombre` al contexto de la capa 3, añadir la regla jefe vs firmante, pruebas unitarias de ambas reglas. | No | Media | 1 – 1,5 | Un documento de otra empresa o firmado por otra persona pasa la capa 3 sin alerta. |
| **P-66** · Bolsa de empleo | **Ciclo de vida de la vacante incompleto.** `EstadoVacante.EN_VALIDACION` y `CERRADA` no los usa ningún caso de uso ni ruta (el grafo `borrador → en_validacion → publicada` de DT §4.4 no existe: se publica desde borrador); no hay endpoint para cerrar ni editar una vacante; la tarea `vencerVacantes` recorre `listarPendientesReporteSpe()`, que filtra `marco: 'laboral'`, así que las vacantes de marco `practica` nunca pasan a `vencida`; no hay pruebas de `GestionarVacanteUseCase` ni del vencimiento. | `infrastructure/modules/tareas-programadas.service.ts:88-100` · `infrastructure/adapters/persistence/postgres/repositorios.adapter.ts:330-336` · `domain/ports/out/repositorios.port.ts:128-134` · `EstadoVacante.EN_VALIDACION` y `EstadoVacante.CERRADA` en `application/` y `controllers/` → 0 · `§4.4` (329) | Transición de validación (Extensión) antes de publicar, endpoints de edición y cierre, consulta propia para el vencimiento sin filtro de marco, pruebas del caso de uso y de la tarea. Antes o junto con P-29. | No | Media | 1 – 2 | Vacantes de práctica que nunca vencen; publicación sin validación de Extensión. |

---

#### D) Calidad, pruebas y operación

| ID · Área | Título y descripción | Evidencia | Qué se necesita | Dep. externa | Prioridad | Días | Riesgo si no se hace |
|---|---|---|---|---|:--:|:--:|---|
| **P-43** · Web · pruebas | **Pruebas unitarias de Angular (hoy 0) y target `test`.** No existe ningún `*.spec.ts` bajo `apps/web`. El script `test` usa banderas de Karma (`ng test --watch=false --browsers=ChromeHeadless`), pero `angular.json` solo define `build` y `serve`, y en `package-lock.json` no hay `karma`, `jasmine-core` ni `vitest`: `npm test --workspace=@sipra/web` falla de inmediato. El `npm test` de la raíz delega solo en la API, y la CI y Cloud Build ejecutan ese mismo script. | `find apps/web -name '*.spec.ts'` = 0 · `apps/web/package.json:13` · `apps/web/angular.json` (targets `build`, `serve`) · `package.json:20` · `../.github/workflows/sipra-ci.yml:40-41` · `infra/gcp/cloudbuild.yaml:41-45` · `package-lock.json` (sin karma/jasmine/vitest) | Vitest o Karma con el builder de Angular 20, pruebas de `SesionService`, `sesionGuard`/`rolGuard`, `sesionInterceptor`, `CapturaGuiadaService`, expediente y registro; agregar el target a CI. | No | Alta | 4 – 6 | Regresiones de interfaz sin detección. |
| **P-44** · E2E | **Pruebas de extremo a extremo automatizadas.** No hay carpeta `e2e` ni referencia a Playwright o Cypress fuera de `node_modules`, ni paso E2E en `sipra-ci.yml` o `cloudbuild.yaml`; los recorridos de las bitácoras 0.12/0.13/0.16 fueron manuales. El job `migraciones` de la CI ya levanta `postgres:18-alpine` con migraciones, catálogos y semillas: un flujo Playwright puede colgarse de ese mismo job sin infraestructura nueva. | `§14` (1263), bitácoras (1969) · `../.github/workflows/sipra-ci.yml:63-102` · búsqueda de `e2e`, `playwright`, `cypress` → 0 | Playwright con PostgreSQL en CI: ingreso abierto, FUR, cargue → pipeline, decisión docente, solicitud de ARL, PQRS. | No | Alta | 5 – 8 | Regresiones de flujo. |
| **P-45** · API · pruebas | **Pruebas de integración de repositorios contra PostgreSQL.** Las 37 suites (583 pruebas) usan dobles: ningún archivo de `apps/api/test` importa `DataSource`, `typeorm`, `pg` ni Testcontainers; `aislamiento-empresas.spec.ts` solo importa el dominio. Cobertura de líneas: `infrastructure/persistence` 0 de 770 líneas (0 %), `adapters` 21,1 %, `controllers` 7,3 %, frente a `domain` 83,7 % y `application` 53,1 %. La CI verifica contra PostgreSQL real solo migraciones, catálogos, semillas, el rechazo del manifiesto alterado, la inmutabilidad de `auditoria` y el `CHECK` de ARL; el `condiciones()` del alcance por empresa nunca se ejecuta sobre SQL real. Prioridad subida a Alta por recomendación del verificador: el aislamiento entre empresas es «condición de despliegue» y hoy solo se prueba en memoria. | búsqueda de `DataSource`, `typeorm` y `testcontainers` en `apps/api/test` → 0 · `apps/api/test/aislamiento-empresas.spec.ts:1-4` · `../.github/workflows/sipra-ci.yml:95-152` · `apps/api/coverage/lcov.info` por capa · `§13.1` (1198-1222) | Suite de integración con Testcontainers o el servicio de CI: `condiciones()` del alcance, índices únicos, `CHECK`, `date[]`. | No | Alta | 3 – 5 | El aislamiento entre empresas no se prueba sobre SQL real. |
| **P-46** · Datos de prueba | **Procedimiento de anonimización para `qa` y `pre`.** DT §10.1 declara datos «Anonimizados» para esos ambientes, pero el único mecanismo existente son las semillas sintéticas; no hay guion, SQL ni documento («anonimiz», «enmascar», «seudonim» → solo la tabla de §10.1). Depende de P-42 (no está definido de dónde saldría la exportación a anonimizar). | `§10.1` (916-921) · `infrastructure/persistence/postgres/seeds/` (solo `catalogos.ts` y `ejecutar-semillas.ts`) | Guion de anonimización (hash de cédulas, nombres sintéticos, fechas desplazadas) desde una exportación, con aval jurídico. | Sí — Jurídica / fuente de datos | Media | 2 – 4 | `pre` no representa producción. |
| **P-47** · Caché | **Redis declarado sin uso y sin instancia en la nube: decidir si se retira.** Corrección: no está «aprovisionado». Ningún archivo de `src` importa `cache-manager`, `ioredis`, `redis` ni `CacheModule`; en Google Cloud **no existe ninguna instancia de Memorystore** (`aprovisionar-ambiente.sh` solo habilita la API `redis.googleapis.com`; ningún guion crea la instancia ni el conector VPC); el único Redis real es el contenedor local. El uso sugerido para las claves JWK de Google ya está resuelto en memoria con caché de una hora por instancia (`clavesCache`). Memorystore no es un tercero sino un recurso del propio proyecto. DT §14 también exagera («Provisto en la infraestructura»). | `infrastructure/config/configuracion.ts:51-53, 136` · `apps/api/package.json:48` · `infra/docker/docker-compose.yml:35-45` · `infra/gcp/aprovisionar-ambiente.sh:52` (única mención en `infra/gcp`) · `infrastructure/auth/oidc.service.ts:182-189` · `§14` (1253) | Decidir usos reales (parámetros, RUES) y entonces crear Memorystore con *VPC egress*, o retirar variables, contenedor y dependencia con justificación en §14 como desviación deliberada (opción más barata). | No | Baja | 2 – 3 | Costo y complejidad sin beneficio; documento que afirma lo que no existe. |
| **P-48** · Datos en reposo | **Cifrado de columnas sensibles con `pgcrypto`.** La única referencia es `CREATE EXTENSION IF NOT EXISTS "pgcrypto"` y su único uso efectivo es `gen_random_uuid()` en dos claves primarias; no hay `pgp_sym_encrypt`, `createCipheriv` ni columnas cifradas en las diez migraciones (los usos de `crypto` en `src` son hashes y HMAC). Agrega peso que `documentos.extraccion` guarda la lectura completa de la IA con datos personales. | migración `1756000000000-EsquemaInicial.ts:15, 271, 286` · búsqueda de `pgp_sym`, `createCipheriv` y `encrypt(` en `apps/api/src` → 0 · `§14` (1256) | Definir columnas con P-10 (documento, teléfono, `extraccion`), cifrado en el adaptador o en columna, claves en Secret Manager/KMS. | No | Media | 3 – 5 | Desviación del estándar 6.3. |
| **P-49** · Documentación | **Pasada de coherencia al documento técnico y a las referencias muertas.** Verificado una a una: encabezado 0.15.2 / 5 de octubre con bitácora 0.16 del 9 de octubre; índice con «19. Bitácora» cuando §19 es OpenAI y §20 la bitácora (sin entrada 20); §7.10 salta a §7.12; §17.5 antes de §17.4; §10.2 «Frontend: Cloud Storage + CDN»; §2.3 Workspace «pendiente» vs §15 M10 ✔; §13 «373 pruebas en veintinueve suites» (tabla que omite 8 suites) y «175 pruebas» en §10.9 línea 1026 (real: 583/37); `infra/gcp/README.md` citado en `tareas-programadas.service.ts:15` y `.env.example:4` sin existir. Adiciones del verificador: bitácora desordenada (0.13 antes de 0.12); §14 cita 314 kB / 90 kB y la compilación da 327,87 kB / 93,16 kB; §14 línea 1271 es autocontradictoria («PostgreSQL 16 en local, 18 en docker-compose»); §14 afirma «usuario sin privilegios y HEALTHCHECK» (cierto solo en la API); `apps/web/Dockerfile:1` y `cloudbuild.yaml:127-138` publican el frontend a un bucket; `crear-aplicacion.ts:14` cita `infra/netlify` (no existe); §3.3, §4.1 y la fila M2 de §15 citan `homologacion_experiencia` (renombrada a `validacion_experiencia`) y `etiquetas.pipe.ts:77` conserva la etiqueta muerta; `SINU_VENTANA_SINCRONIZACION_CRON` y `CORREO_DRIVER` duplicado en `.env.example`; DT §10.3-§10.4 describen un camino de despliegue que no es el real (ver P-04); y el backlog inicial fechaba el commit `4fff78f` el 13 de octubre cuando `git log` lo registra el 9. | `docs/DOCUMENTO-TECNICO.md:8-12, 20-42, 138, 227, 295-300, 626-637, 930, 939-971, 1026, 1166-1196, 1241, 1249, 1271, 1282, 1516-1528, 1655, 1826-1828, 2292, 2320` · `infrastructure/modules/tareas-programadas.service.ts:15` · `.env.example:4, 73, 76, 108` · `apps/web/Dockerfile:1, 19-25` · `infra/gcp/cloudbuild.yaml:127-138` · `apps/api/src/crear-aplicacion.ts:14, 74` · `apps/web/src/app/shared/pipes/etiquetas.pipe.ts:77` · `git log --date=iso -1` → 2026-10-09 | Actualizar encabezado, índice, numeración, cifras y bitácora; corregir §2.3, §10.2-§10.4, §14 y §15; retirar referencias muertas en código y `.env.example`; crear la sección de operación (P-50) en el mismo documento. | No | Alta (entrega) | 1 – 2 | El siguiente ingeniero se guía por datos obsoletos o sigue un camino de despliegue que falla. |
| **P-50** · Operación | **Runbooks de operación y procedimiento de *rollback*.** Lo único escrito es README («`bash infra/gcp/desplegar.sh` desde Cloud Shell»), DT §10.3, §10.4 y §12. No existe procedimiento para rotación de `JWT_SECRETO`/contraseña de BD (la rotación de la llave de OpenAI es apenas un mensaje en `desplegar.sh:59-67`), tope de IA alcanzado, incidente de fuga, purga fallida, reproceso de un documento ni restauración (P-14). Agravantes: la única ruta de despliegue que funciona es manual; no hay comando de *rollback* (`update-traffic`, revisiones → 0 en los tres caminos); `desplegar.sh` no ejecuta lint ni pruebas antes de desplegar. Prioridad subida a Alta por el verificador. | `README.md:43-44` · `§10.3-§10.4, §10.9, §12` (937-971, 1012-1028, 1123-1145) · `infra/gcp/desplegar.sh` (280 líneas; sin `rollback`, `traffic`, `revisi`, `npm test`) · `infra/gcp/desplegar.sh:59-67` | Sección de operación en el documento técnico con comandos exactos y responsables: despliegue y *rollback* por revisión, rotación de secretos, tope de IA, fuga, purga fallida, reproceso, restauración. | No | Alta | 1 – 2 | Operación dependiente de una persona; sin vuelta atrás ante un despliegue malo. |
| **P-51** · Seguridad | **`npm audit`, actualización de dependencias y *pentest*.** `npm audit --omit=dev` del 13 de octubre de 2026 reporta **16 vulnerabilidades en dependencias de producción (7 altas, 9 moderadas, 0 críticas)**, con severidad alta en `fastify`, `@nestjs/platform-fastify`, `@fastify/static`, `@grpc/grpc-js`, `@angular/router`, `brace-expansion` y `fast-uri`. No existe `.github/dependabot.yml` ni `renovate.json`; la CI solo escanea patrones de credenciales y archivos `.env`; ningún script, workflow ni `cloudbuild.yaml` invoca `audit`. | `npm audit --omit=dev --json` (13-oct-2026): total 16, high 7, moderate 9 · `../.github/workflows/sipra-ci.yml:154-177` · `../.github/` (solo dos workflows) · `package-lock.json` | `npm audit --omit=dev` en CI, Dependabot, corrección de las 7 altas (sumar 1–2 días si exige actualización mayor de Fastify), pentest externo sobre formulario público, descarga de documentos y *worker*. | Sí — proveedor de pentest | Alta | 1 – 3 | Vulnerabilidades conocidas en producción sin aviso. |
| **P-52** · Base de datos | **Versión de PostgreSQL: tres versiones distintas (18 local/CI, 17 en `dev`, 16 en el guion oficial).** Corrección: no son dos. `docker-compose` y la CI usan `postgres:18-alpine`; `aprovisionar-ambiente.sh` crea Cloud SQL con `POSTGRES_16`; `arranque-unico.sh` (el que realmente creó `dev`) lo crea con `POSTGRES_17`. El único ambiente vivo corre 17, el guion «oficial» crearía 16 y las pruebas se hacen sobre 18. DT §14 lo describe al revés. Prioridad subida a Media. | `infra/docker/docker-compose.yml:7` · `../.github/workflows/sipra-ci.yml:68` · `infra/gcp/aprovisionar-ambiente.sh:63` · `infra/gcp/arranque-unico.sh:78` · `§14` (1271), `§10.9` (1014, 1035) | Decisión de Tecnología y alineación de `docker-compose`, `sipra-ci.yml` y los dos guiones con la versión de Cloud SQL (junto con P-04). | Sí — Tecnología | Media | 0,5 | Diferencias sutiles (`date[]`, colación) no cubiertas por CI; `qa`/`pre`/`prod` en una versión distinta de `dev`. |
| **P-53** · Costos de IA | **Mantenimiento de la tabla de tarifas y retiros de modelos.** Retiros registrados: `gpt-4.1-nano` 2026-10-23; `gpt-5`, `gpt-5-mini`, `gpt-5-nano` 2026-12-11; `gpt-5.4-nano` y `gpt-5.1` 2027-04-01. Precisión al riesgo: el arranque **no** rechaza un modelo retirado; solo rechaza un `OPENAI_MODELO` que no esté en la tabla (y al listar los conocidos excluye los que tienen `retiro`). Un modelo retirado que siga en la tabla pasa la validación y falla en tiempo de llamada (la lectura cae a revisión manual). No hay comparación de `retiro` con la fecha actual ni aviso previo. | `domain/entities/tarifas-ia.ts:141, 161, 169, 176, 183, 205` · `infrastructure/config/configuracion.ts:265-270` · `README.md:60-65` · `§19.5` | Revisión trimestral de precios y retiros; verificación `retiro < hoy` al arranque con aviso previo; prueba en `tarifas-ia.spec.ts` que falle cuando un modelo recomendado haya pasado su fecha. | No | Baja (recurrente) | 0,5 por revisión | Estimaciones y tope diario desfasados; lecturas que caen a revisión manual sin aviso cuando el modelo se retira. |
| **P-67** · Repositorio | **Resuelto el 14 de octubre de 2026: los flujos de GitHub Actions viven dentro del repositorio.** Hallazgo original: `sipra-ci.yml` y `sipra-desplegar.yml` estaban en `.github/workflows` de la raíz de `Productoacademico`, fuera de `sipra/`, y en ese repositorio quedó registrado un workflow huérfano (`sipra-sonda-puente.yml`, 3 ejecuciones el 9 de septiembre de 2026, ya borrado del código). Resolución: en este repositorio son `.github/workflows/ci.yml` y `.github/workflows/desplegar.yml`, se ejecutan desde la raíz y sin filtros `paths`. | `ls .github/workflows` → `ci.yml`, `desplegar.yml` | El workflow huérfano sigue registrado en GitHub para el repositorio original; se borra solo desde allí (o deja de importar si se retira `sipra/` de ese repositorio). | No | Resuelto | 0 | Ninguno. |
| **P-68** · Gobierno del repositorio | **Sin protección de rama en `main` y sin forma de activarla en el plan actual.** `GET /repos/.../branches/main/protection` responde 403 «Upgrade to GitHub Pro or make this repository public»: repositorio privado en plan gratuito, sin reglas de PR obligatorio, revisión ni checks requeridos. `sipra-ci.yml:2-3` declara «todo cambio entra por Pull Request con revisión» y DT §14 afirma «CI en cada Pull Request», pero nada lo impone; `sipra-desplegar.yml` dispara el despliegue en cualquier `push`. No hay `CODEOWNERS` ni plantilla de PR. | GitHub API `branches/main/protection` → 403 · `../.github/workflows/sipra-ci.yml:2-3` · `../.github/workflows/sipra-desplegar.yml:14-15` · `../.github/` (solo los dos workflows) · `§14` (1262) | Decisión de Tecnología (plan GitHub Team u organización institucional, o repositorio propio), reglas de protección con checks requeridos (`sipra-ci`), `CODEOWNERS` y plantilla de PR. | Sí — Tecnología (plan GitHub / organización) | Alta | 0,5 (técnico) | «`main` siempre desplegable» no está garantizado; cualquier push despliega. |
| **P-69** · API · pruebas | **Cobertura sin umbral y guards/OIDC sin ninguna prueba.** `jest --coverage` de hoy: 42,0 % sentencias, 34,3 % ramas, 43,0 % líneas; por capa `domain` 83,7 %, `application` 53,1 %, `infrastructure` 15,8 % (`controllers` 7,3 %, `auth` 6,7 %, `persistence` 0 %, `adapters` 21,1 %, `dtos` 7,8 %). La configuración de Jest no define `coverageThreshold` y ni la CI ni Cloud Build ejecutan `test:cov`. `jwt-auth.guard.ts`, `roles.guard.ts`, `permiso-escritura.guard.ts` y `oidc.service.ts` no tienen ninguna prueba (ningún `*.spec.ts` los referencia), pese a ser la autorización del sistema. | `apps/api/package.json:82-107` (Jest sin `coverageThreshold`) · `apps/api/coverage/lcov.info` agregada por capa · `apps/api/test/*.spec.ts` (sin referencia a los guards ni a `oidc.service`) · `../.github/workflows/sipra-ci.yml` y `infra/gcp/cloudbuild.yaml` (sin `test:cov`) | Umbral por capa en Jest y `test:cov` en CI; pruebas de los tres guards y de `OidcService` con tokens firmados (incluida la comprobación de `nonce`/`state` que P-01 debe hacer obligatoria). | No | Alta | 3 – 4 | La autorización del sistema puede romperse sin que ninguna prueba lo detecte. |
| **P-70** · Cola de trabajo · pruebas | **El adaptador de Cloud Tasks y el *worker* no tienen pruebas unitarias.** Ningún archivo de `apps/api/test` menciona `CloudTasks`, `ColaPort` ni `encolar`, pese a que `ColaCloudTasksAdapter` es obligatorio en `pre`/`prod` y `POST /trabajos/procesar` es la entrada del *worker*. P-45 cubre repositorios y P-05 la puesta en marcha real; este ítem cubre la cobertura unitaria. | `infrastructure/adapters/cola/cola.adapter.ts:118-185` · `infrastructure/controllers/trabajos.controller.ts:36` · `infrastructure/config/configuracion.ts:237-242` · `apps/api/test/*.ts` (sin `CloudTasks`, `ColaPort`, `encolar`) | Pruebas del adaptador (nombres de cola, `oidcToken`, `dispatchDeadline`, cuerpo de la tarea) con el cliente de Cloud Tasks doblado, y del *worker* ante reintentos y duplicados (idempotencia de P-05). | No | Alta | 1 – 2 | El componente obligatorio de producción es el único sin pruebas; una regresión se descubre en `pre`. |
| **P-71** · Observabilidad / seguridad | **`/api/v1/metrics` es público.** `salud.controller.ts` marca el endpoint con `@Publico()` y lo oculta de Swagger; con `--allow-unauthenticated` cualquiera en Internet lee `sipra_ia_costo_usd_total`, `sipra_documentos_*`, `sipra_accesos_fuera_de_alcance_total` y el tráfico por ruta. DT §11 no lo menciona. | `infrastructure/controllers/salud.controller.ts:39-47` · `infra/gcp/desplegar.sh:219` · `../.github/workflows/sipra-desplegar.yml:86` · `§11` | Token de *scraping*, restricción por IP o ingreso interno; con Managed Prometheus (P-15) la recolección puede hacerse desde la propia red. | No | Media | 0,5 | Métricas de negocio y de costo expuestas a terceros. |
| **P-72** · Operación | **La sonda de salud responde 200 con la base caída y reporta siempre la versión `0.1.0`.** `salud.controller.ts` devuelve HTTP 200 con `estado: 'degradado'` cuando `SELECT 1` falla; el `HEALTHCHECK` de la imagen (`r.ok`), las comprobaciones finales de `desplegar.sh` y del workflow solo miran el código 200, así que ninguna detecta una pérdida de conectividad con Cloud SQL. `@nestjs/terminus` está declarado pero no se importa en ningún archivo. `version` lee `npm_package_version`, que no existe al arrancar con `node dist/main.js`. | `infrastructure/controllers/salud.controller.ts:23-36` · `apps/api/Dockerfile:42-45` · `infra/gcp/desplegar.sh:261-262` · `../.github/workflows/sipra-desplegar.yml:128-131` · `apps/api/package.json:46` | 503 en `degradado`, usar Terminus o retirar la dependencia, versión inyectada en la imagen por `--build-arg` (ver P-74). | No | Media | 0,5 | Un despliegue sin base se da por bueno; no se sabe qué versión corre. |
| **P-73** · Seguridad | **La firma de descarga viaja en la URL, queda en los registros y reutiliza `JWT_SECRETO`.** `almacenamiento.adapter.ts` construye `/api/v1/documentos/descarga?ruta=…&expira=…&firma=…`; `app.module.ts:157` solo redacta `authorization` y `cookie`, y `pino-http` registra `req.url` completo: cada enlace firmado (válido mientras no venza) termina en Cloud Logging junto con la ruta del documento. La clave del HMAC reutiliza `JWT_SECRETO`, lo que acopla la rotación de sesiones con la validez de los enlaces. | `infrastructure/adapters/storage/almacenamiento.adapter.ts:14-19, 39` · `infrastructure/modules/app.module.ts:157` | Redactar `req.url`/`req.query.firma` en el logger (o pasar la firma por cabecera) y derivar una clave propia para los enlaces. | No | Media | 0,5 – 1 | Quien lea los logs descarga documentos de estudiantes; rotar el JWT invalida todos los enlaces. |
| **P-74** · Versionado | **No hay versionado del producto ni correlación entre imagen desplegada y documento.** No existen etiquetas de git (`git tag` vacío); `package.json`, `apps/api/package.json` y `apps/web/package.json` declaran `0.1.0`; Swagger fija `setVersion('0.1.0')`; el documento técnico va por 0.15.2/0.16 y las imágenes se etiquetan solo con `SHORT_SHA`/`GITHUB_SHA`. Quien reciba el proyecto no puede saber qué versión del documento corresponde a lo que está en `dev`. | `git tag` → vacío · `package.json:3` · `apps/api/package.json` · `apps/web/package.json` · `apps/api/src/crear-aplicacion.ts:74` · `infra/gcp/cloudbuild.yaml` (`SHORT_SHA`) · `../.github/workflows/sipra-desplegar.yml` (`GITHUB_SHA`) | Etiquetas semver desde la bitácora, `version` propagada a `/salud` y a Swagger por `--build-arg`, etiqueta de imagen = versión + SHA. | No | Media | 0,5 | Imposible correlacionar incidentes, documento y despliegue. |
| **P-75** · Contenedores | **La imagen del frontend corre como root y sin `HEALTHCHECK`.** `apps/web/Dockerfile` usa `nginx:alpine` sin crear usuario ni `USER` y no define `HEALTHCHECK`, al contrario que la API; DT §14 afirma «usuario sin privilegios y HEALTHCHECK» para Docker en general. | `apps/web/Dockerfile:19-25` · `apps/api/Dockerfile:30-43` · `§14` (1241) | `nginx-unprivileged` o usuario propio, `HEALTHCHECK` sobre `/index.html`, corregir §14. | No | Baja | 0,5 | Desviación del estándar y del propio documento. |
| **P-76** · Calidad estática | **`apps/api/herramientas/` queda fuera del lint y de la verificación de tipos.** El script `lint` cubre `{src,test}/**/*.ts` y `tsconfig.json` solo incluye `src` y `test`; `herramientas/evaluar-lectura.ts` (el arnés `ia:evaluar`, pieza clave de P-17 y P-25) solo se compila al ejecutarse con `ts-node`, así que `npm run lint` y `npm run build` pasan aunque esté roto. | `apps/api/package.json:19` · `apps/api/tsconfig.json:28` · `apps/api/herramientas/evaluar-lectura.ts` | Incluir `herramientas` en `lint` y en un `tsconfig` de verificación (`tsc --noEmit`). | No | Baja | 0,25 | El arnés de calibración se rompe sin aviso justo cuando se necesite (P-17). |
| **P-77** · Pruebas | **Suites que dependen de la fecha real del sistema.** 9 de las 37 suites usan `new Date()` y solo 1 fija el reloj (`useFakeTimers`/`setSystemTime`); la salida de hoy genera, por ejemplo, `860013779_VACANTES_20261013.txt` con la fecha corriente en `reportes-spe`. Riesgo de pruebas intermitentes en cambios de periodo, mes o año (ventanas del cronograma, plazos de cargue, vencimientos). | `apps/api/test/*.spec.ts` (9 con `new Date()`, 1 con `setSystemTime`) · salida de `npm test` del 13 de octubre de 2026 | Reloj inyectable o `jest.useFakeTimers` en esas suites. | No | Baja | 1 | Suite roja en un cambio de año o cierre de periodo sin cambio de código. |
| **P-78** · Observabilidad local | **Grafana sin tableros aprovisionados e imágenes `latest` sin versión fija.** `docker-compose.yml` define `grafana` bajo el perfil `observabilidad`, pero `infra/docker/` solo contiene `alertas.yml`, `docker-compose.yml` y `prometheus.yml`: no hay `provisioning/` de fuentes de datos ni JSON de dashboards, así que las ocho métricas de negocio de §11.2 no tienen visualización lista (P-15 cubre alertas, P-57 la vista en la aplicación). Además `prom/prometheus:latest` y `grafana/grafana:latest` no fijan versión, frente a `postgres:18-alpine` y `redis:7-alpine`. | `infra/docker/docker-compose.yml:48, 56-64` · `ls infra/docker` · `§11.2` (1104-1120) | Datasource Prometheus y un dashboard versionado con las métricas `sipra_*`; fijar versiones de ambas imágenes. | No | Baja | 0,5 | El tablero local arranca vacío; el entorno de observabilidad puede dejar de funcionar sin cambio en el repositorio. |

---

#### E) Mejoras y evoluciones

| ID · Área | Título y descripción | Evidencia | Qué se necesita | Dep. externa | Prioridad | Días | Riesgo si no se hace |
|---|---|---|---|---|:--:|:--:|---|
| **P-54** · Notificaciones | **WhatsApp como canal adicional.** WhatsApp aparece una sola vez en todo el repositorio (fila M10 de §15); no existe adaptador, plantilla ni configuración. `NotificacionPort` es el punto de extensión correcto (dos adaptadores: consola y Workspace). Prerrequisito de datos que faltaba: la tabla `usuarios` **no tiene columna de teléfono** (solo `empresas.telefono` y `practicas.jefe_inmediato_telefono`); cualquier canal distinto del correo institucional exige capturar el celular en el FUR con consentimiento explícito registrado (P-10, P-62). | `§15` (M10) (1291, única mención) · `domain/ports/out/servicios-externos.port.ts:146` · `infrastructure/adapters/externos/externos.adapter.ts:133` · `workspace.adapter.ts:27` · migración `1756000000000-EsquemaInicial.ts:79` · migración `1756000006000-FormularioUnicoRegistro.ts:26` | Columna de celular en `usuarios` y captura en el FUR con consentimiento; cuenta de WhatsApp Business/Meta, plantillas aprobadas, adaptador sobre `NotificacionPort`. | Sí — Meta Business | Baja | 4 – 6 | Ninguno operativo; menor alcance al estudiante. |
| **P-55** · Administración / Operación | **Conectar los cuatro parámetros declarados sin lector e implementar el plazo del plan de mejoramiento.** Corrección: «ya es un parámetro, no exige despliegue, 0 días» es falso. De los 13 parámetros operativos, **4 se declaran, se pueden cambiar con motivo y quedan en auditoría, pero nadie los lee**: `documentos.similitud_maxima` (el pipeline usa la constante `UMBRAL_SIMILITUD = 16`), `documentos.tamano_maximo_mb` (se usa la variable `DOC_TAMANO_MAXIMO_MB` fijada al arrancar como límite de multipart), `auditoria.consultas_por_hora` (constante `UMBRAL_CONSULTAS_POR_HORA = 40`) y `plan_mejoramiento.dias_plazo` (ninguna lógica calcula un plazo del plan de mejoramiento: en `domain/services` la palabra solo aparece en la tabla de páginas del estimador de costos y en `gestionar-documento.use-case.ts:243-250` solo se restringe quién lo aprueba). Las 11 lecturas reales están en `pipeline-validacion:384, 399`, `gestionar-documento:289`, `costos-ia:105, 137`, `bitacora:317`, `gestionar-practica:354-356`, `registrar-practica:97`, `solicitud-arl:379-380`. Cambiar 14 → 28 desde Swagger hoy queda auditado y **no produce ningún efecto**. | `domain/entities/parametro.entity.ts:102-113, 140-146, 179-184` · `domain/services/hash-perceptual.domain-service.ts:22, 112-114` · `application/use-cases/documentos/pipeline-validacion.use-case.ts:630` · `infrastructure/config/configuracion.ts:74` · `infrastructure/controllers/documentos.controller.ts:78` · `apps/api/src/crear-aplicacion.ts:35` · `domain/entities/auditoria.entity.ts:56` · `infrastructure/modules/auditoria.service.ts:68` · `domain/services/costos-ia.domain-service.ts:35, 45` · `test/parametros-caso-uso.spec.ts:100-113` · `§15.1` (1328-1333), bitácora 0.8 (2206-2210) | Conectar cada clave a su consumidor (el tamaño máximo leído por petición, dejando el límite de Fastify como techo); definir con el Área de Prácticas el hito de referencia del plan de mejoramiento, crear la obligación o fecha límite y leer `plan_mejoramiento.dias_plazo`; prueba que recorra `CATALOGO_PARAMETROS` y falle ante una clave operativa sin lector; después, la decisión de la Dirección (14 → 28) con motivo desde P-30. | Sí — Dirección / Área de Prácticas (hito y ventana) | Media | 2 – 4 | Un cambio auditado que no surte efecto mina la confianza en M12; la ventana del plan de mejoramiento no se controla. |
| **P-56** · Código | **Retirar los restos del «ambiente puente».** Inventario exacto: el modo `en_linea` en la validación de configuración y en el adaptador de cola (`enLinea`, `drenar()` síncrono, campo `ejecutadoEnLinea` del puerto); el comentario de `crear-aplicacion.ts:12-15` que remite a `infra/netlify`, **carpeta que no existe** (`infra/` solo contiene `docker/` y `gcp/`); el comentario «contenedor sin servidor» del transporte de pino; las líneas de `.env.example`; la entrada «Netlify (ambiente puente)» de `.gitignore`; las bitácoras 0.4–0.6. Conservar el `export sembrar()` (lo usa `migrar.ts`). Ninguna prueba referencia `en_linea`: retirarlo no rompe la suite. | `infrastructure/config/configuracion.ts:76-81` · `infrastructure/adapters/cola/cola.adapter.ts:30-37, 48-53` · `domain/ports/out/servicios-externos.port.ts:176` · `apps/api/src/crear-aplicacion.ts:12-15` · `infrastructure/modules/app.module.ts:148-152` · `infrastructure/persistence/postgres/seeds/ejecutar-semillas.ts:383-384` · `apps/api/src/migrar.ts:40` · `.env.example:86-88` · `.gitignore:19-20` · `DT` bitácoras 0.4–0.6 (2059-2149) | Eliminar el modo y sus ramas, el comentario de `infra/netlify`, actualizar `.env.example`, `.gitignore` y el documento. | No | Baja | 0,5 – 1 | Complejidad, una opción de configuración confusa y una referencia a una carpeta que el siguiente ingeniero buscará sin encontrarla. |
| **P-57** · Dirección | **Tablero de indicadores dentro de la aplicación.** Dentro de la aplicación solo hay dos vistas con cifras: el tablero de obligaciones (`TableroCumplimiento`) y «Costos de IA». La tasa de auto-aprobación («indicador clave» según §11.2) solo se incrementa como contador de Prometheus en el procesador de trabajos; ningún endpoint ni componente la expone, y no hay series por periodo o escuela. Incluso el tablero local de Grafana arranca vacío (P-78). | `infra/docker/prometheus.yml` · `infra/docker/docker-compose.yml:45-64` · `application/use-cases/obligaciones/tablero-cumplimiento.use-case.ts:26-30` · `infrastructure/controllers/costos-ia.controller.ts:77` · `application/use-cases/documentos/procesar-trabajo.use-case.ts:70-71` · `apps/web/src/app/features/costos/costos-ia.component.ts` · `apps/web/src/app/features/inicio/inicio.component.ts:184, 235` · `§11.2` (1104-1120) | Vista para Dirección con series por periodo y escuela a partir de `auditoria` y `documentos`, incluida la tasa de auto-aprobación. | No | Baja | 3 – 5 | Decisiones sin datos en la propia herramienta. |
| **P-58** · Accesibilidad | **Auditoría formal WCAG 2.1 AA.** §18.4 declara botones de 44 px, foco visible de 3 px, error en texto y `prefers-reduced-motion`, y el código lo respalda (`:focus-visible` con `outline: 3px`, medios de movimiento reducido, `lang="es-CO"`, 41 atributos `aria-*`/`role`). Pero no hay ninguna verificación: ni axe, Lighthouse o pa11y en `package.json`/`angular.json`, ni paso de accesibilidad en `sipra-ci.yml`, ni enlace «saltar al contenido»; las bitácoras 0.14/0.15 registran solo «lint, compilación y recorrido con capturas». | `§18.4` (1598-1605), bitácoras 0.14/0.15 (1903-1927) · `apps/web/src/estilos.css:126-128, 288-309` · `apps/web/src/index.html:2` · `apps/web/package.json`, `apps/web/angular.json` (sin axe/lighthouse) · `../.github/workflows/sipra-ci.yml` (sin paso de accesibilidad) | Lighthouse/axe en CI, enlace «saltar al contenido», revisión con lector de pantalla, corrección de hallazgos (no estimable hasta correrla). | No | Baja | 1 – 2 | Barreras para estudiantes con discapacidad. |

---

### 15.5 Ruta sugerida

1. **Semana 0 — entrega limpia** (antes de cualquier otra cosa): P-59 y P-67 quedaron resueltos el 14 de octubre de 2026 con el repositorio independiente y `ci.yml` ya corre en verde en `main` (ejecuciones 38628704343 y 38629565838); restan P-49 y P-74.
2. **Semana 1 — destrabar gestiones** (no cuestan código): P-02, P-07, P-08, P-09, P-10 (incluye el texto de la autorización que necesita P-62), P-11, P-12, P-18 (método de acceso), P-24, P-68 (plan de GitHub). Iniciarlas en paralelo porque sus plazos son institucionales.
3. **Semanas 1–2 — coherencia de infraestructura**: P-04 (guion canónico, nombres, `cloudbuild.yaml` arrancable, P-52 de paso) → P-06 → P-05 + P-70 → P-03 → P-02 (aprovisionar `qa`). Sin esto ningún ambiente nuevo arranca igual que `dev`.
4. **Semanas 2–3 — identidad y exposición**: P-60 (alta de estudiantes) **antes** de P-01 → P-13 (incluye cabeceras y sesión) → P-71, P-72, P-73 → P-15 → P-14 → P-69.
5. **Semanas 3–5 — piloto en `qa`**: P-46, P-17, P-25, P-41, P-16; funcionalidad que el piloto expone de inmediato: P-62, P-61, P-64, P-65; abrir P-30 + P-55 para que la Dirección mueva umbrales sin Swagger y los cambios surtan efecto.
6. **Después del piloto**: integraciones (P-18 a P-23), bolsa (P-66, P-29 tras P-12), certificado (P-63), pruebas (P-43, P-44, P-45) y el resto por prioridad.

### 15.6 Ruta crítica que no depende del desarrollo

Tres gestiones tienen plazos propios y deben estar en curso:

1. **Modificación de la autorización ante la Unidad del SPE.** Bloquea la bolsa
   de empleo. Responsables: Extensión y Jurídica.
2. **Validación jurídica de tratamiento de datos y transferencia internacional.**
   Requiere semanas. Responsable: Jurídica.
3. **Definición del método de acceso a SINU.** Determina el diseño de la
   sincronización. Responsable: Tecnología.

Iniciar el desarrollo sin estas tres gestiones en curso significa terminar la
aplicación y no poder encenderla.


### 15.7 Supuestos de la estimación

- Un ingeniero sénior con el repositorio ya corriendo en local (`npm run infra:up`, migraciones, semillas) y acceso al proyecto `dev` de GCP.
- Las estimaciones no incluyen esperas de terceros (convenios, proyectos de GCP, decisiones de la Dirección) ni la revisión jurídica.
- Los ítems con «Sí» en dependencia externa pueden empezar por la parte técnica (puerto, adaptador con simulador) y cerrarse cuando llegue el insumo.
- Los ítems P-59 a P-78 y las estimaciones recalculadas usan la cifra del verificador; cuando dio una sola cifra se toma como mínimo y máximo. Los totales por grupo suman los mínimos y los máximos de cada ítem, redondeados al entero; el total general se redondea desde la suma exacta (168,25 – 277,75 días), por lo que puede diferir en uno o dos días de la suma de las filas.
- P-42 está marcado «por confirmar»: si la Dirección decide arrancar en vacío al inicio de un periodo, se descarta (y P-46 cambia de fuente).

### 15.8 Pendientes visuales globales (V3)

Registrados el 10 de noviembre de 2026 tras la auditoría de dependencias del frontend con Graphify; se implementan en la siguiente fase visual. Ninguno cambia sesión real, OIDC, roles, permisos ni usuarios sintéticos.

> **Estado (10 de noviembre de 2026): V3-01 y V3-02 resueltos en la subfase Shell V3-02 (bitácora 0.29.0).** Se conserva abajo el análisis original.

**V3-01 · Control de tema en `/ingreso`.** Hoy el login respeta el tema (`tema-inicial.js` fija `data-theme` antes del primer pintado y `ingreso`/`signal-field` usan `:host-context([data-theme])`), pero no ofrece cómo cambiarlo: el único control vive en la plantilla de `layout/shell.component.ts` (píldora del rail y botón móvil), que no se monta antes de iniciar sesión.
- Reutilizar `TemaService` (`core/ui/tema.service.ts`, `providedIn: 'root'`), la clave `sipra.tema` y los valores `oscuro`/`claro`; nada de un segundo servicio ni otra clave.
- Extraer un control presentacional (por ejemplo, `shared/components/control-tema.component.ts`) que llame a `alternar()` y lea `esClaro()`. Adoptarlo primero solo en `ingreso`, en la zona superior derecha («Acceso institucional · ES-CO»). El shell lo adopta en su propia fase.
- Sin parpadeo: el primer pintado ya lo resuelve `tema-inicial.js`; el control solo alterna.
- Detalle a corregir al tocarlo: `TemaService.aplicar()` no actualiza `<meta name="theme-color">`, que `tema-inicial.js` sí fija.
- Archivos: `features/ingreso/ingreso.component.ts` y el control nuevo. Riesgo bajo: el servicio ya está en la raíz y el login es una ruta fuera del shell.
- Pruebas: `tema.spec.ts`, `login-contraste.spec.ts`, `estilos-globales.spec.ts` y verificación manual de que el tema persiste entre `/ingreso` y el shell.

**V3-02 · «Cerrar sesión» visible con usuarios de prueba.** El cierre ya existe y es único: `SesionService.salir()` (`core/auth/sesion.service.ts`) borra la señal y `sipra.sesion`, descarta el `state` OIDC y navega a `/ingreso`. Lo llaman:
- el menú de cuenta del shell (avatar del rail en escritorio, botón de cuenta en móvil), con «Cerrar sesión» siempre y «Cambiar usuario» en `modo === 'abierto'`;
- el interceptor ante un 401;
- `cambiarUsuario()`, que es un alias de `salir()`.

El problema es de descubrimiento: el avatar solo muestra iniciales y la cinta «Ambiente de pruebas» no ofrece la salida.
- Sin un segundo mecanismo: toda salida llama a `sesion.salir()`.
- En el menú de cuenta, con `modo === 'abierto'`, rotular «Usuario de prueba · <rol>» y unificar «Cambiar usuario»/«Cerrar sesión» en una sola acción.
- Dar al avatar del rail un rótulo visible al pasar el puntero o al recibir el foco.
- Opcional: en la cinta (que ya solo existe con `modo === 'abierto'`), un enlace discreto «Salir» que llame a la misma función.
- En móvil, el mismo menú desde el botón de cuenta.
- Tras salir, `/ingreso` sigue mostrando «Usuarios de prueba» porque lo decide `debeMostrarUsuariosDePrueba()` (servidor + `entorno`), no la sesión.
- Archivos: `layout/shell.component.ts`. Riesgo medio: el shell envuelve todas las rutas autenticadas.
- Pruebas: `sesion.spec.ts`, `usuarios-prueba.spec.ts`, los E2E de las mesas y verificación manual del ciclo ingresar → salir → `/ingreso` con «Usuarios de prueba» visible.

---

## 16. Decisiones tomadas y su justificación

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| Repositorio propio `ironfuentes-netizen/sipra-practicas` (desde el 14 de octubre de 2026) | Seguir como carpeta `sipra/` del repositorio de *Producto Académico* | Son dos productos sin nada en común (código, datos, despliegue); compartir repositorio mezclaba historiales, obligaba a filtros de rutas en la CI y arriesgaba publicar `sipra/**` en Netlify. La decisión inicial de montarlo como subcarpeta fue un error de arranque que se corrigió conservando el historial completo |
| Compuerta ARL en el dominio **y** como `CHECK` | Solo en la aplicación | Una regla que la institución no puede permitirse omitir no debe depender de que la aplicación esté bien escrita |
| Auditoría inmutable por disparador **y** por permisos | Solo por convención | Ante una inspección, «no la modificamos» vale menos que «no se puede modificar» |
| `AUTH_MODO` decidido por el servidor | Bandera del cliente | El cliente no debe poder elegir cómo se autentica |
| Modo abierto prohibido en `pre` y `prod` por validación de arranque | Confiar en el despliegue | El descuido es la vía más probable de que el modo de pruebas llegue a producción |
| Regla de dependencia impuesta por el linter | Documentarla y confiar | Una arquitectura que no se verifica se erosiona en el primer sprint con prisa |
| Extracción simulada como driver por defecto | Exigir la clave de API desde el día uno | El equipo puede construir y probar sin depender del habilitante T4 de la semana 1 |
| Adaptadores `async` aunque hoy resuelvan síncronamente | Firmas síncronas | Sustituir el simulado por el real no cambia una línea del caso de uso |
| Prueba de aislamiento como paso bloqueante de Cloud Build | Prueba informativa | Una fuga entre empresas es un incidente de protección de datos, no un defecto |
| Sin IA generativa para reconstruir documentos ilegibles | Super-resolución | Sobre un documento con valor probatorio, generar píxeles es fabricar evidencia |
| Catálogos parciales declarados como tales | Completar los códigos de memoria | Un catálogo que se ve completo y está mal produce reportes que se radican y quedan en firme |
| El estado del catálogo bloquea el reporte en `pre` y `prod` | Advertir y dejar pasar | Corregir un archivo ya radicado ante la entidad cuesta más que no emitirlo |
| Dos colas separadas en vez de una con prioridades | Una cola con campo de prioridad | Cloud Tasks no ordena por prioridad dentro de una cola: sería una prioridad de mentira |
| Hash perceptual de 128 bits con guarda de entropía | dHash de 64 bits | Con 64 bits una planilla rayada degenera en ceros; sin la guarda, dos hojas en blanco se acusan entre sí |
| El hash criptográfico se calcula antes de sanear | Sanear y luego hashear | El valor probatorio es del documento recibido, no de la copia que guardamos |
| Marcar el borrador dentro del propio archivo | Marcarlo solo en la interfaz | Si se radica por error, la marca tiene que viajar con el archivo |
| ZXing para decodificar el PDF417 | Decodificador propio | Un decodificador sin validar contra cédulas reales es una fuente de datos falsos con apariencia de certeza |
| La comparación de titular devuelve `null`, no `false` | Comparar igual con las posiciones supuestas | Acusar a un estudiante de presentar la cédula de otro, con nombres leídos de posiciones inventadas, es peor que no comprobar nada |
| Preprocesar y reintentar antes de devolver | Devolver al primer intento fallido | Cada devolución cuesta un ciclo del estudiante; el recurso determinístico es gratis |
| Plantillas de correo en el dominio | Plantillas en el adaptador | Lo que lee un estudiante es una decisión de producto, no de infraestructura |
| Los documentos sintéticos llevan NUIP válido | Números ficticios cualesquiera | Un dato de prueba que no supera las propias validaciones enseña al equipo a ignorar las banderas |

---

### 16.1 Por qué NestJS y Angular, y no Python con React

La especificación consolidada de septiembre propone en su sección 8 «frontend
React/TypeScript, API y worker Python en Cloud Run». Está enunciada como
**propuesta técnica**, no como mandato, y se decide no adoptarla. Tres razones,
en orden de peso:

1. **El estándar institucional ya eligió.** El manual *Estándares, Arquitectura
   y Stack Tecnológico* de la Fábrica de Software CUN v2.0 fija NestJS con
   Fastify y Angular. Un proyecto que se aparta del estándar obliga a la
   institución a mantener dos ecosistemas, dos cadenas de dependencias y dos
   conjuntos de personas que sepan operarlos.
2. **Lo construido funciona y está comprobado.** Reescribir en otro lenguaje no
   traslada las 583 pruebas ni las garantías que sostienen: la compuerta de ARL
   en el motor de base de datos, la auditoría inmutable, el aislamiento entre
   empresas. Se volverían a escribir, y algunas se perderían por el camino.
3. **Nada de lo que la especificación exige depende del lenguaje.** OpenAI se
   consume por HTTP; Cloud Run ejecuta contenedores; Cloud Tasks y Cloud SQL son
   agnósticos. Lo que la propuesta pedía se cumple igual.

Lo que sí se adopta de esa sección es todo lo demás: Cloud Run, Cloud SQL,
almacenamiento privado, colas, Secret Manager, cuatro ambientes y OpenAI como
proveedor de extracción documental.

**Perfiles.** La especificación pide exactamente cuatro. Se conservan los seis
vigentes: coordinador de escuela y Dirección de Extensión no son variantes
administrativas sino alcances distintos —Extensión opera la bolsa de empleo y
los reportes al Servicio Público de Empleo, y el coordinador ve su escuela y no
la institución entera—. Fundirlos en un superadministrador obligaría a repartir
ese alcance con permisos sueltos, que es precisamente lo que la matriz de roles
evita.

---

## 17. Proceso base del SGP: paridad con la plataforma actual

La versión 0.12 implementa, paso a paso, el proceso que hoy corre en el
Sistema de Gestión de Prácticas (SGP) y en el portal de gestión de ARL, tal
como lo describen los cuatro manuales institucionales (estudiante, docente
facilitador, coordinación y portal de ARL). Es la **base** sobre la que se
harán las mejoras: primero se reproduce lo que existe, con sus reglas exactas,
y sobre eso se decide qué cambiar.

### 17.1 Correspondencia con el SGP

| SGP / portal de ARL | SIPRA | Dónde vive la regla |
|---|---|---|
| Actores: administrador, coordinador y analista, auxiliar, docente, practicante | Roles `administrador`, `coordinador` (sin escuelas = Área de Prácticas), `auxiliar`, `tutor`, `estudiante`; permiso `consulta`/`escritura` | `rol.vo.ts`, `permiso-escritura.guard.ts` |
| Estados Inscrito · En práctica · Cerrado · Anulado · Reprueba | Equivalencia sobre los estados de SIPRA (`EQUIVALENCIA_SGP`); `anulada` y `reprobada` nuevos y finales | `practica.entity.ts` |
| Quince modalidades del selector | Matriz `MATRIZ_MODALIDADES` con `etiquetaSgp`, articulada o externa, documentos por momento, duración y condiciones | `modalidad.entity.ts` |
| Tres momentos documentales | `MomentoExpediente`; el avance se calcula sobre la matriz | `avance-documental.domain-service.ts` |
| Gestión de periodos: ventanas, sincronización, modalidades ofertadas | `PeriodoAcademico` con ventanas por tipo y cronograma; tres calendarios (presencial, virtual, 335) | `periodo.entity.ts`, `GestionarPeriodosUseCase` |
| Carta de presentación | Composición en el dominio, PDF con pdfkit, hash y reimpresión idéntica | `carta-presentacion.entity.ts`, `CartaPresentacionUseCase` |
| Formulario Único de Registro | `RegistrarPracticaUseCase` con todas las reglas del manual | `registrar-practica.use-case.ts` |
| Botón de edición (vacante) | `actualizarVacante`: nunca modalidad ni fechas | `practica.entity.ts` |
| Bitácora, tipos de mensaje, Evalúa tu proceso, calificación docente | `EntradaBitacora` (solo se agrega), `BitacoraUseCase`, cierre automático | `bitacora.entity.ts`, `cierre.domain-service.ts` |
| Plazo de ocho días para subsanar | Anotación automática al devolver un documento y correo al estudiante | `documentos.dias_subsanacion` |
| Portal de ARL: solicitud, validación, decisión, certificado, consolidado | `SolicitudArl`, `ValidacionArlDomainService`, `SolicitudArlUseCase`, tarea diaria | `solicitud-arl.entity.ts` |
| Gestión de usuarios | `GestionarUsuariosUseCase` (eliminar = inhabilitar) | `gestionar-usuarios.use-case.ts` |
| Vistas y sincronizador prácticas–docente | `VistasSinuUseCase`; SINU solo se lee | `vistas-sinu.use-case.ts` |
| Reportes de prácticas, bitácoras y cartas | `ReportesSgpUseCase` con las columnas del manual; Excel con exceljs | `reportes-sgp.use-case.ts` |
| Preguntas y respuestas de Desarrollo Profesional; tickets de soporte | Centro de ayuda (`PREGUNTAS_FRECUENTES`, 123 entradas) y PQRS con radicado, unificación y respuesta en el radicado inicial | `preguntas-frecuentes.ts`, `pqrs.entity.ts`, `PqrsUseCase` |

### 17.2 Reglas que el código hace cumplir

- **Un registro vigente por estudiante y periodo.** Índice único parcial
  `ux_practicas_registro_por_periodo` que excluye las anuladas: anular es la
  forma de habilitar un registro nuevo, como en el SGP.
- **Modalidad y fechas inmutables.** No existe método de dominio que las cambie
  después de registrar. Las fechas caen dentro del periodo (salvo el contrato
  de aprendizaje) y nunca en sábado ni domingo.
- **Ventanas del periodo.** El estudiante registra y genera la carta solo en su
  ventana; coordinación puede registrar en periodos cerrados solo si el
  parámetro `registro.coordinacion_periodos_cerrados` lo permite.
- **Cierre por concurrencia de condiciones.** 100 % de documentos aprobados y
  calificación registrada. Desde 0.68.0 «Evalúa tu proceso» sigue habilitado
  (también con la práctica cerrada, una sola vez) pero **no es requisito**. Se
  comprueba cada vez que una condición cambia. La única excepción es el **cierre
  excepcional** de administración (motivo obligatorio, práctica en curso con nota
  aprobatoria), que queda marcado en la auditoría con los requisitos omitidos. La
  base exige nota y fecha de cierre en toda práctica cerrada o reprobada.
- **Calificación de 0,0 a 5,0 con un decimal; aprueba desde 3,0.** Solo con el
  100 % aprobado y solo por el docente asignado o coordinación. Es una regla
  institucional: no es parámetro.
- **La bitácora no se corrige.** El rol de aplicación solo tiene `SELECT` e
  `INSERT` sobre `bitacora_entradas`. «Evalúa tu proceso» es único por práctica
  por índice.
- **Solicitud de ARL.** Solo modalidades cubiertas por la CUN (articuladas; la
  pasantía del tercer sector según convenio), con cinco días hábiles de
  anticipación (`arl.dias_habiles_anticipacion`), EPS de máximo treinta días
  (`arl.dias_vigencia_eps`), RUT y Cámara del año en curso, soportes tomados
  del expediente. Lo que exige ojo humano queda como *revisión manual*; la
  recomendación no decide.
- **El certificado de ARL no se vuelve a cargar.** Al remitirlo queda aprobado
  en el expediente, la compuerta se verifica antes de guardar y la práctica
  registra la afiliación.
- **El alcance acota la consulta.** Bandeja, bitácora, solicitudes de ARL y
  reportes aplican el alcance del actor en el servidor.
- **Cronograma del proceso (0.13).** Al crear un periodo, el límite para
  registrar y solicitar la ARL es dos meses después del inicio y la inducción
  cae en la segunda semana; administración y dirección (0.39.1) ajustan cada
  fecha dentro del periodo. La fecha de cargue de documentos del cronograma es
  el «hasta» del cargue del estudiante (G2). El estudiante no radica la
  solicitud de ARL fuera de la ventana `solicitud_arl`.
- **Cargue de documentos del estudiante (G2, 0.40.0; reemplaza el plazo de la
  0.13).**
  - **Cargue ordinario.** Manda la ventana del periodo de su práctica. Solo
    carga si el periodo está activo, el cargue está habilitado
    (`cargue_estudiante_habilitado`, independiente de `activo`) y `desde ≤ hoy
    ≤ hasta`, en día académico de Colombia e inclusivo: el día «hasta» completo
    cuenta.
  - **Falla cerrada.** Si el periodo no existe o no tiene ventana, no hay
    cargue. El fin de la práctica más ocho días ya **no** extiende el cargue
    ordinario.
  - **Subsanación.** Es una excepción estrecha, por tipo de documento, y solo
    con la ventana cerrada por fecha:
    - un documento devuelto o ilegible, cuya última versión sigue así, se puede
      volver a cargar hasta el día de la devolución más
      `documentos.dias_subsanacion` (ocho días del manual del docente
      facilitador);
    - un «plazo de subsanación» que el docente registra en la bitácora habilita
      solo los documentos que nombra.

    Ninguna de las dos reabre el expediente, y con el cargue inhabilitado o el
    periodo inactivo no hay excepción.
  - **Dónde se decide.** La API rechaza `POST /documentos/practica/:id` antes
    de leer el multipart (`prevalidarCargue`) y vuelve a exigir la regla por
    tipo antes de procesar o guardar bytes.
  - **Otros perfiles.** Docente, coordinación, analista y administración no
    dependen de esta ventana; el director no carga.
- **Matriz documental oficial (0.13).** La pasantía dura de uno a tres meses
  (la extensión la pide la empresa y la registra coordinación, con marca en la
  auditoría); el segundo contrato de aprendizaje exige subir de nivel en la
  cadena de formación y nunca hay un tercero por registro del estudiante; los
  semilleros entregan artículo científico o reporte de semilleros; la pasantía
  internacional sustituye EPS y ARL por el correo de aprobación y el seguro
  médico internacional.
- **PQRS (0.13).** Solo el estudiante radica; un segundo requerimiento abierto
  en la misma categoría se unifica con el radicado inicial, sin nuevo correo;
  responden coordinación, auxiliares y administración; la respuesta se puede
  complementar hasta el cierre; cada estudiante solo ve las suyas.

### 17.3 Ruta del estudiante en la interfaz

1. **Registrar mi práctica**: carta de presentación (paso 1) y Formulario Único
   de Registro (paso 2), con la matriz documental de la modalidad elegida.
2. **Solicitud de ARL** (solo modalidades cubiertas por la CUN): radicar con
   los soportes ya cargados; seguimiento del estado y de los motivos.
3. **Gestionar la práctica**: documentos por momento con porcentajes cargado y
   aprobado, bitácora con el docente, condiciones de cierre, datos de la
   práctica y edición de la vacante.
4. **Cronograma del periodo** en Inicio, en el registro y en la solicitud de
   ARL: inicio, jornadas de inducción, último día para registrar y solicitar la
   ARL (con los días que faltan), fecha de cargue y cierre.
5. **Centro de ayuda**: las 123 preguntas de Desarrollo Profesional por
   categoría, con búsqueda y enlaces contextuales desde las pantallas.
6. **PQRS**: radicar, ver el radicado y la respuesta, cerrar conforme; al
   radicar se sugieren las preguntas de la ayuda que podrían resolver el caso.

Coordinación, docente y auxiliar usan las mismas pantallas con las acciones que
les corresponden, más gestión de prácticas con los filtros del manual, portal
de ARL, gestión de usuarios y de periodos (con el cronograma editable), vistas
SINU, reportes y la bandeja de PQRS.

### 17.5 Recursos institucionales incorporados en 0.13

| Recurso | Qué aportó | Dónde quedó |
|---|---|---|
| *Periodos académicos y cronograma del proceso de prácticas* | Tres calendarios (presencial 2026A–D, virtual 26V01–06, 335 26P01–06); dos meses desde el inicio para registrar y solicitar la ARL; dos jornadas de inducción en la segunda semana; fecha de cargue de documentos antes del cierre | `PeriodoAcademico.ventanasHabituales`, `cronograma()`, semillas con nueve periodos, tarjeta de cronograma en la interfaz |
| *PQRS Desarrollo Profesional* (123 preguntas) | Catálogo de ayuda en dieciséis categorías con las rutas del SGP traducidas a SIPRA; reglas de trámite (unificación de tickets, nota a SINU en 10–15 días hábiles, ocho días para cargar pendientes, máximo dos contratos de aprendizaje, extensión de pasantía) | `preguntas-frecuentes.ts`, `pqrs.entity.ts`, `PqrsUseCase`, reglas en `RegistrarPracticaUseCase` y `GestionarDocumentoUseCase` |
| *Documentación a cargar para cada tipo de práctica* | Lista oficial de documentos por modalidad y sus criterios de revisión (firma digital del jefe, membrete, fechas que coinciden, 15 % de IA en el plan, etc.); pasantía de uno a tres meses; pasantía internacional ratificada | `MATRIZ_MODALIDADES`, `criterios-documentales.ts`, cuatro tipos documentales nuevos |

Quedan por ratificar con el Área de Prácticas las matrices de pasantía
investigativa, Estado Joven y asesoría y asistencia técnica, que el documento
no describe.

### 17.4 Lo que se difiere a la fase de mejoras

- Acta de inicio digital con campos y validación automática del jefe frente a
  la firma (§9.3 del manual del portal): hoy revisión manual.
- Consulta a ADRES o RUAF para la EPS y firmas digitales certificadas.
- Carga de la nota en C-Digital y sincronización real con SINU (depende del
  método de acceso, sección 15.2).
- Notificación dentro de la plataforma además del correo.

---

## 18. Sistema de diseño SIPRA

La versión 0.14 aplica a la interfaz el **paquete de diseño oscuro SIPRA v1.0**
aprobado por la institución (fondo carbón, verde esmeralda y objetos
ilustrados; sin fotografías ni personas). El paquete es la fuente del diseño;
aquí se documenta cómo se trasladó al código.

### 18.1 Identidad

- Nombre **SIPRA** con el descriptor **Prácticas y empleo CUN**. La sigla no
  se explica en la interfaz; el nombre completo del sistema queda en la
  descripción del documento HTML y en la pantalla de ingreso.
- Símbolo de conexión en SVG (`assets/marca/`), incrustado con `currentColor`
  en el panel lateral y en el ingreso para que tome el verde del tema. Favicon
  e iconos de aplicación (192 y 512 px) del paquete; `manifest.webmanifest`
  con nombre, colores e iconos.
- El logo institucional de la CUN no se reproduce: el paquete lo deja como
  descriptor en texto.

### 18.2 Tokens

Los tokens del paquete (`SIPRA-Tokens.json`) se exponen en `estilos.css` con
los nombres estables que ya usaban los componentes, así ningún componente
cambió para adoptar el diseño:

| Paquete | Token de la aplicación | Oscuro (aprobado) | Claro (derivado) |
|---|---|---|---|
| fondo | `--bg` | `#0B0F14` | `#F2F6F4` |
| superficie | `--superficie` | `#18232B` | `#FFFFFF` |
| elevada | `--superficie-2` | `#203039` | `#E7EFEB` |
| borde | `--borde` | `#415A63` | `#C7D5CF` |
| texto / secundario | `--texto` / `--texto-tenue` | `#F5F7F6` / `#B6C5BE` | `#0B0F14` / `#4B625C` |
| verde (acciones) | `--marca`, `--ok` | `#32D69B` | `#0A6E5A` / `#0A7A58` |
| bosque | `--acento`, degradado `--hero` | `#0A6E5A` | `#32D69B` |
| aviso / error / info | `--aviso` / `--peligro` / `--info` | `#F6C76B` / `#FF8E98` / `#72C8FF` | `#8A5B00` / `#B42836` / `#0B5E9E` |
| radios control / tarjeta / hero | `--r-sm` / `--r-md` / `--r-lg` | 12 / 18 / 20 px | igual |
| espaciado | `--sp-1…7` | 4, 8, 12, 16, 24, 32, 48 | igual |

El tema oscuro es el predeterminado porque es el diseño aprobado; el
conmutador del encabezado alterna con un tema claro que conserva la misma
paleta con el verde bosque como color de acción (contraste AA sobre blanco).
La preferencia se guarda en el navegador.

### 18.3 Tipografía, iconos e ilustraciones

- **DejaVu Sans** (incluida y licenciada en el paquete) como `SipraSans`, en
  regular y negrita, recortada a Latín con `fonttools` y servida como WOFF2
  (unos 30 KB por peso) desde `assets/fuentes/`, con la licencia al lado y
  respaldo `system-ui, Segoe UI, Arial`. Cuerpo 16/24, etiquetas 14/20,
  sección 24/32 y título 40/48 en el ingreso; el texto funcional no baja de
  14 px.
- El **sprite de 24 iconos** del paquete (retícula 24, trazo 1.8,
  `currentColor`) se incrusta en el shell y reemplaza los iconos propios del
  menú; cada entrada usa el icono del paquete que corresponde a su función.
- Las **ilustraciones** (objetos geométricos en verde, SVG escalable) van en
  el ingreso y en los estados vacíos de inicio, prácticas, ayuda, PQRS y
  solicitud de ARL, siempre con el mensaje en texto y una acción para
  continuar (ficha 12).

### 18.4 Componentes y accesibilidad

Botones de 44 px mínimos con radio 12 (primario relleno esmeralda, secundario
con borde, deshabilitado en gris de borde); campos con etiqueta visible,
fondo carbón y error en texto además del color; estados como pastilla con
punto, color y texto (ficha 11); foco visible de 3 px; `prefers-reduced-motion`
respetado. Las reglas del proceso no cambian con el diseño: los estados
visuales reflejan lo que decide el dominio.

### 18.5 Movimiento y respuesta (0.15)

El diseño estático se completó con una capa de movimiento corta (150 a 300 ms)
que responde a lo que la persona hace, nunca decorativa, y que se apaga por
completo con `prefers-reduced-motion`:

- **Avisos flotantes.** `AvisosService` (`core/ui`) y el anfitrión
  `sipra-avisos` en el shell reemplazan las franjas fijas de éxito y error de
  todas las pantallas: entran por abajo, se leen con `aria-live`, llevan una
  barra de tiempo y se cierran solos (5 s el éxito, 9 s el error) o con el
  botón. Un aviso idéntico al anterior no se repite. El ingreso, que vive
  fuera del shell, conserva su aviso en línea.
- **Esqueletos de carga.** `sipra-esqueleto` (filas, tarjetas, cifras o
  bloque) ocupa el lugar del contenido en inicio, prácticas, expediente,
  ayuda, bolsa, empresas, cumplimiento, auditoría y reportes, para que la
  pantalla no salte al llegar los datos.
- **Entrada escalonada.** Tarjetas, avisos y vacíos aparecen con un fundido y
  un desplazamiento de 10 px; dentro de un contenedor `.escalonado` (cifras,
  listas, cronograma, categorías de ayuda, radicados) lo hacen en cascada de
  40 ms.
- **Transiciones entre vistas.** Sobre las View Transitions del enrutador, el
  contenido nuevo sube y aparece mientras el anterior se desvanece; el panel
  lateral, la barra superior, la barra inferior y la cinta de pruebas tienen
  nombre de transición propio y no se mueven.
- **Cambio de tema.** El botón, ahora con icono de sol o luna, revela el tema
  nuevo con un círculo que crece desde el punto donde se hizo clic
  (`startViewTransition`); sin soporte o con movimiento reducido, cambia en
  seco.
- **Tacto.** Los botones se elevan al pasar y se comprimen al presionar; el
  primario proyecta un halo del verde de acción; filas de bandeja y tabla se
  iluminan y se desplazan 2 px; las barras de porcentaje del expediente crecen
  desde cero y animan sus cambios.
- **Pestañas del expediente.** Indicador que crece desde el centro y panel que
  entra con fundido al cambiar.
- **Formularios.** El botón primario muestra un indicador giratorio mientras
  guarda (`.boton.cargando`, con `pointer-events` apagados); la PQRS valida
  asunto y descripción mientras se escribe, con el error en texto y en el
  borde y el contador de caracteres.

### 18.6 Lo que no entra al repositorio

Las 17 fichas (PNG y SVG), el catálogo HTML del paquete y las tipografías TTF
completas quedan en el paquete de diseño que custodia la institución; el
repositorio lleva solo lo que la aplicación sirve. Cualquier cambio de marca
se hace sobre el paquete y se vuelve a trasladar aquí, versionado.

---

## 19. Lectura documental asistida con OpenAI y costos

La capa 2 del pipeline (sección 4) lee cada documento cargado con un modelo
de OpenAI y devuelve **lo que el documento dice**, si **cumple los criterios
del manual** y si es **legible**. No decide: la decisión sigue siendo del
puntaje de la capa 5 y, cuando este no alcanza, de una persona. Un documento
nunca se rechaza solo. Excepción por política: los tipos de procesamiento solo
local (EPS, acta de iniciación, RUT y Cámara de Comercio) no usan el proveedor
configurado ni se autoaprueban (§19.1, §19.3).

### 19.1 Arquitectura

| Pieza | Dónde | Qué hace |
|---|---|---|
| `campos-extraccion.ts` | dominio | Campos a leer por tipo documental y su semántica (qué es «fecha de expedición» frente a «fecha de afiliación», cómo se escribe un NIT, qué cuenta como firma). |
| `ConocimientoDocumentalDomainService` | dominio | Construye la instrucción institucional por tipo a partir de `CRITERIOS_DOCUMENTALES` (manual del docente facilitador y del portal de ARL): origen, vigencia, firmas, criterios, causales de devolución, reglas generales de cargue y el catálogo completo de tipos. |
| `ExtraccionOpenAiAdapter` | infraestructura | Llama a `POST /v1/responses` con el PDF o la imagen en base64, exige salida `json_schema` estricta (campos y criterios solo de la lista permitida, `tipo_detectado` solo del catálogo), reintenta una vez los fallos transitorios (429 de ritmo, 5xx, tiempo agotado) y valora cada lectura con la tarifa vigente a partir del `usage` real. |
| `tarifas-ia.ts` | dominio | Tabla de tarifas verificada el 9 de octubre de 2026, reglas de tokens por imagen (parches de 32 px o mosaicos de 512 px según familia) y fórmula de costo con caché. |
| `CostosIaDomainService` | dominio | Estimación por estudiante: matriz documental de cada modalidad × páginas típicas × tokens por página × tarifa. |
| `CostosIaUseCase` + `CostosIaController` | aplicación / infraestructura | `GET /costos-ia/{configuracion,tarifas,estimacion,comparativa,resumen}` para administración y coordinación. |
| `ia.tope_diario_usd` | parámetro operativo (M12) | Tope de gasto por día (hora de Colombia). Alcanzado, los documentos nuevos van a revisión humana sin lectura automática. Cero lo desactiva. En el ambiente abierto (ingreso sin contraseña) nunca supera el techo `IA_TOPE_DIARIO_USD` del despliegue: allí cualquiera puede tomar el perfil administrador, y el techo solo lo cambia quien despliega. |
| `ia.lecturas_por_practica_dia` | parámetro operativo (M12) | Lecturas automáticas por práctica y día (40 de fábrica). Frena cargues en bucle; lo que pase del límite entra igual y lo revisa una persona. |

`IA_DRIVER` elige el adaptador: `simulado` (sin llave; lee la capa de texto de
los PDF, incluidos los flujos comprimidos), `openai` o `anthropic`. Cambiar de
proveedor es cambiar una variable: el dominio no sabe cuál está detrás.

**Política por tipo documental** (`domain/services/politica-procesamiento.ts`,
verificada en el código el 12 de noviembre de 2026). `IA_DRIVER` aplica solo a
los tipos en modo `configurado`. Los de modo `procesamiento_local`
—`certificado_eps`, `acta_inicio`, `rut_natural`, `rut_juridico` y
`camara_comercio`, por llevar datos de salud, identificación o contacto— se leen
únicamente con `ExtraccionLocalAdapter` (token `EXTRACCION_LOCAL`), sea cual sea
`IA_DRIVER`:

- nunca salen a un proveedor externo;
- no consumen el tope diario ni el límite de lecturas por práctica, porque no
  tienen costo de IA;
- si no hay extractor local disponible, el documento queda en revisión humana
  sin recurrir a uno externo;
- **nunca se autoaprueban** (`permiteAutoAprobacionDelPipeline`): con puntaje
  verde quedan en revisión con la bandera `C3_AUTOAPROBACION_NO_HABILITADA`.

Cambiar esta lista es una decisión institucional, no técnica. Los motores
especializados de esos tipos (Mesa Única, §7.15 y siguientes) usan la misma
lectura local.

### 19.2 El «entrenamiento»: base de conocimiento, no afinamiento

No se afina (fine-tuning) ningún modelo. Afinar exigiría documentos reales de
estudiantes —prohibido por la regla de datos sintéticos— y ningún proveedor
garantiza que un modelo afinado lea mejor un certificado colombiano que uno
instruido con precisión. El entrenamiento consiste en:

1. **Instrucción por tipo documental**, generada desde los mismos datos del
   dominio que alimentan la lista de chequeo del revisor. Si el manual cambia,
   cambia una sola vez. Incluye: prohibiciones absolutas (no juzgar
   autenticidad, no inferir caracteres, no completar con conocimiento externo),
   convenciones de lectura de documentos colombianos (fechas, NIT con dígito de
   verificación, cédulas, firmas válidas), ficha del tipo esperado, reglas
   generales de cargue, campos con su significado, criterios a responder con
   código estable (`CRIT_n`, `NOACEPTA_n`, `FIRMAS`, `VIGENCIA`,
   `ANO_EN_CURSO`) y catálogo de tipos para `tipo_detectado`.
2. **Esquema de salida estricto**: el modelo no puede inventar nombres de
   campo, códigos de criterio ni tipos.
3. **Arnés de evaluación** (`npm run ia:evaluar`): corpus sintético de
   documentos buenos, de tipo equivocado (planilla PILA por certificado de
   ARL, consulta del Sisbén por certificado de EPS), vencidos e ilegibles, con
   los valores esperados conocidos. Mide exactitud por campo, detección de
   tipo, ilegibilidad, criterios en «no», tokens, costo y tiempo. Con el
   driver simulado comprueba el arnés (26/26 campos, 10/10 tipos); con
   `--driver=openai` mide al modelo y entrega los `usage` reales con los que
   se recalibra el estimador.

### 19.3 Tres resultados y revisión manual

| Lo que pasa | Bandera | Severidad | Resultado |
|---|---|---|---|
| Lectura limpia, criterios en «sí», tipo correcto | — | — | Puntaje ≥ umbral verde → `auto_aprobado` (solo tipos en modo `configurado`; los de procesamiento local quedan `en_revision` con `C3_AUTOAPROBACION_NO_HABILITADA`, §19.1) |
| Documento de otro tipo | `C2_TIPO_INCORRECTO` | alta | `en_revision` |
| Un criterio del manual en «no» | `C2_CRITERIO_<código>` | alta | `en_revision` |
| Criterios no determinables con el documento | `C2_CRITERIOS_NO_DETERMINABLES` | informativa | No pesa; se anota para el revisor |
| Tipo sin campos de extracción (informes, entregables, formatos de cierre) | `C2_REVISION_HUMANA_OBLIGATORIA` | alta | `en_revision`; la lectura solo orienta |
| El proveedor falla, rehúsa, se corta o la llave no sirve | `C2_EXTRACCION_NO_DISPONIBLE` | alta | `en_revision` (antes era media y el documento podía aprobarse solo: corregido) |
| Tope diario alcanzado | `C2_TOPE_DIARIO_ALCANZADO` | alta | `en_revision` sin gastar |
| Límite de lecturas de la práctica alcanzado | `C2_LIMITE_LECTURAS_PRACTICA` | alta | `en_revision` sin gastar |
| Nada leído y tipo sin detectar | `C2_SIN_LECTURA_AUTOMATICA` | alta | `en_revision` |
| Borroso, oscuro, recortado, en blanco | — | — | `ilegible`: se pide nuevo cargue con el motivo detectado; el docente también puede decidir |

En el expediente, `en_revision` e `ilegible` se muestran como **«Revisión
manual requerida»**, y los roles internos ven la **lectura asistida**
(resumen, tipo detectado, criterios respondidos, campos con confianza, tokens
y costo). El estudiante no recibe nada de eso: solo el mensaje comprensible de
cada bandera.

### 19.4 Trazabilidad del gasto

Cada lectura se guarda en `documentos.extraccion` con `modelo`, `proveedor`,
`tokensEntrada`, `tokensSalida`, `tokensCache`, `tokensRazonamiento`,
`costoUsd` (tarifa vigente al leer; no se recalcula), `leidoEn`, `intentos`
(2 cuando hubo segunda lectura sobre la copia preprocesada: ambas se suman) y
`gastoPrevioUsd` (lo gastado por lecturas anteriores del mismo documento si
el pipeline se vuelve a ejecutar; nada se pierde del acumulado). Una respuesta
inservible del proveedor (incompleta, rehusada, inválida) se guarda como
lectura `fallida` con sus tokens y costo. Un modelo fuera de la tabla no vale
cero: se valora con una tarifa de respaldo conservadora y queda marcado
`tarifaDesconocida` (y la validación de entorno rechaza arrancar con un
`OPENAI_MODELO` sin tarifa). Al purgar el archivo por retención, la lectura se
reduce a lo que sostiene los costos (modelo, tokens, costo, fecha): campos,
evidencias, resumen y detalles se van con el documento. De ahí
salen el tope diario, la métrica `sipra_ia_costo_usd_total{modelo}` y la
página **Costos de IA** (gasto por periodo, modelo, tipo, modalidad y
estudiante; la coordinación de una escuela solo ve a sus estudiantes, y la
página no muestra cédulas). El diagnóstico de administración comprueba la
llave, el modelo y los parámetros con una petición mínima real (unos veinte
tokens), y el guion de despliegue lo informa.

### 19.5 Costos

Tarifas Standard de OpenAI, USD por millón de tokens, verificadas el
9 de octubre de 2026 en la página oficial de precios (lote y Flex: −50 %):

| Modelo | Entrada | En caché | Salida | Estado |
|---|---|---|---|---|
| **gpt-6-luna** (predeterminado) | 0,10 | 0,01 | 0,50 | Vigente; el más económico del catálogo |
| gpt-5.6-luna | 0,20 | 0,02 | 1,20 | Vigente; regla de imagen publicada |
| gpt-5.4-mini | 0,75 | 0,075 | 4,50 | Vigente |
| gpt-4.1-mini | 0,40 | 0,10 | 1,60 | Vigente, sin razonamiento |
| gpt-5.6-terra | 2,00 | 0,20 | 12,00 | Escalamiento para casos dudosos |
| gpt-6.1-sol | 2,00 | 0,10 | 10,00 | Escalamiento |
| gpt-5-mini / gpt-5-nano / gpt-5 | 0,25 / 0,05 / 1,25 | | 2 / 0,4 / 10 | Se apagan el 11 de diciembre de 2026 |
| gpt-4.1-nano | 0,10 | 0,025 | 0,40 | Se apaga el 23 de octubre de 2026 |

Supuestos del estimador (todos ajustables en la página y por consulta):
página carta escaneada a 200 ppp (1700 × 2200 px) en `detail: high`
(≈ 2 890 tokens de imagen por página en la familia GPT‑6/5.6: reducción
proporcional al tope de 2 500 parches × 1,2), 500 tokens de capa de texto por
página, instrucción de ≈ 2 000 tokens por tipo más ≈ 500 del esquema JSON y
40 del mensaje, 400 tokens de respuesta más 300 de razonamiento con esfuerzo
bajo, y factor de reenvíos 1,25 (documentos devueltos, ilegibles o
reintentados tras preproceso). OpenAI no publica el multiplicador de imagen
de gpt‑6‑luna: se asume el de su familia hasta calibrarlo con el `usage` de
las primeras lecturas.

Costo estimado **por estudiante** con gpt‑6‑luna (una práctica completa,
todos los documentos de la matriz, con reenvíos):

| Modalidad | Documentos | Páginas | USD | COP (TRM 4 000) |
|---|---|---|---|---|
| Pasantía, combinación de funciones, práctica social, Estado Joven, asesoría | 6 | 14 | 0,0105 | ≈ 42 |
| Pasantía internacional | 6 | 15 | 0,011 | ≈ 43 |
| Contrato de aprendizaje, práctica técnica en investigación | 6 | 16 | 0,011 | ≈ 45 |
| Validación de experiencia laboral | 6 | 17 | 0,012 | ≈ 47 |
| Práctica investigativa / pasantía investigativa | 6 | 20 | 0,013 | ≈ 52 |
| Monitoría (tres informes largos) | 6 | 32 | 0,018 | ≈ 72 |
| CUNbre naciente | 13 | 24 | 0,020 | ≈ 78 |
| CUNbre consolidado | 14 | 28 | 0,022 | ≈ 88 |
| **Promedio** | | | **0,013** | **≈ 52** |
| **Por 1 000 estudiantes** | | | **≈ 13,1** | **≈ 52 000** |

Comparativa (promedio por estudiante, mismos supuestos): gpt‑6‑luna 0,013 ·
gpt‑5.6‑luna 0,027 · gpt‑4.1‑mini 0,067 · gpt‑5.4‑mini 0,103 · gpt‑6.1‑sol
0,261 · gpt‑5.6‑terra 0,274 · gpt‑6‑astra 1,307 USD. gpt‑5‑nano saldría más
barato (0,010) pero se apaga el 11 de diciembre de 2026: la comparativa
ordena primero los modelos sin retiro anunciado y deja al final los que no se
recomiendan. El tope diario de fábrica (50 USD) cubre unas 3 800 lecturas
diarias con gpt‑6‑luna.

### 19.6 Activación

```bash
# 1. Guardar la llave en Secret Manager (nunca en el repositorio):
printf '%s' 'sk-…' | gcloud secrets create sipra-dev-openai --replication-policy=automatic --data-file=-
# 2. Desplegar con el driver activo:
IA_DRIVER=openai bash infra/gcp/desplegar.sh            # OPENAI_MODELO y OPENAI_ESFUERZO opcionales
# 3. Comprobar: el guion imprime «lectura asistida: Llave válida; modelo gpt-6-luna disponible».
```

`validarEntorno` rechaza `IA_DRIVER=openai` sin `OPENAI_API_KEY`, con un
`OPENAI_MODELO` vacío o sin tarifa registrada, y con `OPENAI_URL_BASE` que no
sea https (salvo localhost, para el simulador local). Variables:
`OPENAI_MODELO` (gpt‑6‑luna), `OPENAI_ESFUERZO` (`low`; `none` cuando la
calidad lo permita; si el modelo no admite el valor, el adaptador lo degrada
al vecino válido y lo avisa), `OPENAI_URL_BASE`, `OPENAI_TIEMPO_MAXIMO_MS`
(120 000), `OPENAI_MAX_TOKENS_SALIDA` (4 000), `IA_TOPE_DIARIO_USD` (techo
absoluto del tope en el ambiente abierto). El tope diario y el límite por
práctica se administran en Parámetros, sin desplegar. `desplegar.sh` valida
driver, esfuerzo y secreto antes de construir, rechaza el secreto con el
texto de ejemplo, y despliega la API con `--no-cpu-throttling`: con la cola
en proceso la lectura corre después de responder la petición y necesita CPU
asignada; en pre y prod la cola es Cloud Tasks. Cloud Build arranca con
`_IA_DRIVER=simulado` y usa el mismo nombre de secreto.

## 20. Guía de transferencia

Esta sección existe para que otro ingeniero tome el proyecto sin depender de
quien lo construyó. Dice qué se entrega, qué accesos pedir, cómo arrancar el
primer día, dónde vive cada cosa, cómo se hacen los cambios habituales y qué
decisiones siguen abiertas. El detalle de cada tema está en la sección que se
cita; aquí está el mapa.

### 20.1 Qué se entrega

| Pieza | Dónde | Estado |
|---|---|---|
| Código fuente completo (API, web, infraestructura, pruebas) | Repositorio privado `ironfuentes-netizen/sipra-practicas`, rama `main`, con el historial completo del desarrollo. Copia en el paquete de entrega: `02-codigo/sipra-fuente/` | Compila; lint sin advertencias; 583 pruebas en verde |
| Este documento técnico | `docs/DOCUMENTO-TECNICO.md` (también en Word y PDF dentro del paquete) | Al día con el código (versión 0.17.1) |
| Guía rápida y ambiente de pruebas | `README.md`; `01-documentacion/guia-ambiente-de-pruebas.html` | Al día |
| Reglas para trabajar con asistentes de código | `CLAUDE.md` | Al día |
| Especificación de la API | `01-documentacion/openapi-sipra.json` (72 rutas, 86 operaciones); en vivo en `/docs/dev-only/swagger` | Generada desde el código |
| Esquema de base de datos | `03-base-de-datos/esquema.sql` (DDL exacto), `diccionario-de-datos-generado.md`, `modelo-entidad-relacion.svg` (15 tablas operativas; los 7 catálogos `cat_*` se omiten del diagrama por legibilidad y están en el diccionario) | Generados desde las migraciones aplicadas |
| Datos sintéticos de prueba | `03-base-de-datos/datos-sinteticos-semilla.sql` y `apps/api/src/infrastructure/persistence/postgres/seeds/` | Ningún dato real |
| Capturas de pantalla de toda la interfaz | `01-documentacion/capturas-de-pantalla/` | 43 pantallas |
| Backlog detallado | Sección 15 de este documento y `04-pendientes/` del paquete | Verificado contra el código |
| Ambiente de pruebas en la nube | Proyecto `cun-it-fab-contenido-practicas`, servicios `sipra-api-dev` y `sipra-web-dev` en Cloud Run (us-central1), Cloud SQL `sipra-dev`, bucket `cun-it-fab-contenido-practicas-sipra-dev-docs` | Operando con ingreso abierto y lector simulado; OpenAI se activa con el secreto `sipra-dev-openai` |

No se entregan credenciales de ningún tipo: la llave de OpenAI, las
contraseñas de la base y el secreto JWT viven en Secret Manager del proyecto
de Google Cloud; el repositorio solo contiene la llave pública de ejemplo
`.env.example`.

### 20.2 Accesos que debe solicitar quien recibe

| Acceso | Para qué | A quién pedirlo |
|---|---|---|
| Escritura en el repositorio de GitHub `ironfuentes-netizen/sipra-practicas` | Continuar el desarrollo | Dueño del repositorio (`ironfuentes-netizen`) |
| Rol de editor (o los roles mínimos: Cloud Run Admin, Cloud SQL Admin, Secret Manager Admin, Storage Admin, Cloud Build Editor, Service Account User) en `cun-it-fab-contenido-practicas` | Desplegar, leer registros, rotar secretos | Administrador de Google Cloud de la CUN |
| Llave de OpenAI (o permiso para crearla en la organización de la CUN) | Lectura documental asistida; la llave actual vive en el secreto `sipra-dev-openai` | Quien administre la cuenta de OpenAI institucional |
| Contacto de Tecnología para SINU | Definir el método de acceso (API, vista de base o archivo) y sustituir el adaptador simulado | Dirección de Tecnología |
| Contacto de Extensión y Jurídica | Autorización del SPE, anexo técnico, tratamiento de datos y transferencia internacional | Dirección de Extensión; Jurídica |
| Archivos oficiales del DANE (CIIU, CNO, Divipola) | Completar los catálogos; sin ellos los reportes regulatorios quedan bloqueados en pre y prod | Área que custodie los archivos; descarga oficial del DANE |
| Cuenta de servicio de Google Workspace con delegación | Correo real (`CORREO_DRIVER=workspace`) y OIDC en pre y prod | Administrador de Workspace de la CUN |

### 20.3 El primer día: arrancar, probar, construir

Requisitos: Node 22, npm 10, Docker (o PostgreSQL 16+ local), Git.

```bash
git clone https://github.com/ironfuentes-netizen/sipra-practicas.git
cd sipra-practicas
cp .env.example .env            # ajustar JWT_SECRETO (32+ caracteres) y DB_*
npm install
npm run infra:up                # PostgreSQL y Redis por Docker (infra/docker)
npm run migration:run           # 10 migraciones, en orden
npm run seed                    # 11 usuarios, prácticas, empresas y periodos sintéticos
npm run dev                     # API en :3000, web en :4200
```

Después, antes de tocar nada, confirmar que la base de partida está sana:

```bash
npm run lint                    # 0 advertencias en API y web
npm test                        # 583 pruebas
npm run test:aislamiento        # condición de despliegue
npm run build                   # API (nest) y web (angular, con presupuestos)
npm run ia:evaluar              # arnés de lectura documental con el lector simulado
```

Recorrido mínimo en la interfaz (http://localhost:4200): entrar como
practicante (`laura.ramirez@estudiante.cun.edu.co`), cargar un PDF en el
expediente, cambiar a docente facilitador y ver el documento con sus banderas,
decidir; entrar como administración y abrir Costos de IA, Parámetros
(`/administracion/parametros` por API) y Auditoría.

Sin Docker: instalar PostgreSQL, crear usuario y base `sipra`, ajustar `.env`
y omitir `npm run infra:up` (Redis es opcional en local).

### 20.4 Mapa del código

**API (`apps/api/src`)**, arquitectura hexagonal estricta (sección 2):

| Carpeta | Qué contiene | Regla |
|---|---|---|
| `domain/entities` | Entidades con sus reglas (`Practica`, `Documento`, `Empresa`, `Periodo`, `Pqrs`, `SolicitudArl`, `Parametro`…), enums de estado, matriz de modalidades (`modalidad.entity.ts`), criterios documentales del manual, campos de extracción, tarifas de IA | No importa nada de NestJS, TypeORM, Google Cloud, Fastify ni pg: lo impide `eslint.config.mjs` |
| `domain/services` | Reglas que cruzan entidades: forense, hash perceptual, preprocesamiento, PDF417, requisitos por etapa, obligaciones, cierre, acompañamiento, antidiscriminación, plantillas de notificación, base de conocimiento documental, estimador de costos | Puro TypeScript; se prueba sin base ni red |
| `domain/ports/out` | Contratos hacia afuera: repositorios y servicios externos (almacenamiento, IA, coherencia, RUES, SINU, notificación, cola, PDF417, PDF, hojas de cálculo) | Cada símbolo `Symbol('…')` se inyecta en `app.module.ts` |
| `application/use-cases` | Casos de uso por módulo (prácticas, documentos, empresas, vacantes, obligaciones, reportes, administración, auth) y `dtos/` | Orquestan dominio y puertos; no saben de HTTP |
| `infrastructure/controllers` | Controladores HTTP (`/api/v1`): uno por recurso | Solo traducen HTTP ↔ casos de uso; `@Roles` decide quién entra |
| `infrastructure/auth` | Guardias JWT y de roles, permiso de escritura, OIDC | `AUTH_MODO` abierto u OIDC emiten el mismo token |
| `infrastructure/adapters` | Implementaciones de los puertos: PostgreSQL (TypeORM), almacenamiento local/GCS, IA (simulado, OpenAI, Anthropic), externos (RUES/SINU simulados, correo consola/Workspace), cola (en proceso, en línea, Cloud Tasks), PDF417, pdfkit, exceljs | Cambiar de proveedor es cambiar una línea en `app.module.ts` |
| `infrastructure/persistence/postgres` | Entidades ORM (`todas.orm-entity.ts`), migraciones, semillas, ingestor de catálogos, `data-source.ts` | `synchronize` prohibido: todo cambio de esquema es una migración |
| `infrastructure/config` | `configuracion.ts`: variables de entorno validadas y reglas por ambiente | Rechaza el arranque ante combinaciones peligrosas |
| `infrastructure/observability` | Métricas Prometheus e interceptor | `/api/v1/metrics` |
| `infrastructure/modules` | `app.module.ts` (cableado), auditoría, notificaciones, tareas programadas | — |
| `herramientas/` | `evaluar-lectura.ts`, arnés de evaluación de la lectura documental | `npm run ia:evaluar` |
| `test/` | 37 suites de jest sobre dominio, aplicación y adaptadores con dobles | `npm test` |

**Web (`apps/web/src/app`)**, Angular 20 standalone con signals y `OnPush`:

| Carpeta | Qué contiene |
|---|---|
| `features/` | Una carpeta por pantalla: ingreso, inicio, registro (FUR), practicas (lista y expediente), arl, bolsa, empresas, cumplimiento, reportes, vistas (SINU), gestion (usuarios, periodos), pqrs, ayuda, auditoria, costos (Costos de IA) |
| `layout/shell.component.ts` | Panel lateral, menú por rol, tema oscuro/claro, avisos flotantes |
| `core/services/api.service.ts` | Cliente único de la API; los componentes no arman URLs |
| `core/models/modelos.ts` | Tipos de la API en el cliente |
| `core/auth`, `core/guards`, `core/interceptors` | Sesión (token en memoria y almacenamiento local), guardias por rol, cabecera de autorización |
| `core/ui/avisos.service.ts` | Avisos flotantes (éxito, error, información) |
| `shared/components`, `shared/pipes`, `shared/utils` | Esqueletos de carga, estados, cronograma, etiquetas en español, formato de moneda |
| `src/estilos.css`, `src/assets` | Sistema de diseño SIPRA (sección 18): tokens, tipografía, iconos, ilustraciones |

**Infraestructura (`infra/`)**: `gcp/desplegar.sh` (despliegue desde Cloud
Shell, el que se usa hoy), `gcp/cloudbuild.yaml` (flujo de integración
continua para los cuatro ambientes), `gcp/aprovisionar-ambiente.sh`,
`permisos.sh`, `red-privada.sh`, `tareas-programadas.sh`, `nube-imagen.yaml`;
`docker/` para el entorno local. El repositorio no tiene flujos de GitHub
Actions (retirados en 0.38.4).

### 20.5 Cómo se hacen los cambios habituales

| Quiero… | Toco, en este orden |
|---|---|
| Agregar un endpoint | DTO en `application/dtos` → método en el caso de uso → ruta en el controlador con `@Roles` → método en `apps/web/.../api.service.ts` y modelo en `modelos.ts` → prueba en `test/` |
| Agregar una tabla o columna | Entidad ORM en `todas.orm-entity.ts` → migración nueva en `migrations/` (nombre con marca de tiempo; registrarla en `todas.migracion.ts`) → `npm run migration:run` → mapper en `adapters/persistence/postgres/mappers.ts` → puerto y adaptador si hace falta → reflejarlo en la sección 3 de este documento |
| Agregar una pantalla | Componente standalone `OnPush` en `features/<nombre>/` → ruta perezosa en `app.routes.ts` con `rolGuard` → entrada en el menú de `shell.component.ts` → etiquetas en `etiquetas.pipe.ts` |
| Agregar un parámetro operativo | Entrada en `CATALOGO_PARAMETROS` (`domain/entities/parametro.entity.ts`) → leerlo con `ParametrosUseCase.numero/booleano` donde se use; queda editable desde la API de administración sin desplegar |
| Agregar un tipo documental | Enum `TipoDocumento` → ficha en `criterios-documentales.ts` (criterios del manual) → campos en `campos-extraccion.ts` → matriz de modalidades (`modalidad.entity.ts`) → páginas típicas en `costos-ia.domain-service.ts` → etiqueta en la web |
| Sustituir un adaptador simulado por uno real (SINU, RUES, correo) | Nueva clase que implemente el puerto en `infrastructure/adapters/externos` → variable `*_DRIVER` en `configuracion.ts` → factoría en `app.module.ts` → prueba con dobles del cliente HTTP |
| Cambiar un umbral del pipeline | No se despliega: `PUT /administracion/parametros/pipeline.umbral_verde` con motivo (sección 7.3 y M12) |
| Cambiar precios o modelos de IA | Tabla `TARIFAS_IA` y `VIGENCIA_TARIFAS` en `domain/entities/tarifas-ia.ts`; `OPENAI_MODELO` por variable de entorno |
| Publicar en el ambiente de pruebas | `bash infra/gcp/desplegar.sh` desde Cloud Shell en la raíz del repositorio; con OpenAI: `IA_DRIVER=openai bash infra/gcp/desplegar.sh` (sección 19.6) |

Toda regla que el manual institucional fije va al dominio con sus palabras y
con una prueba; lo que el manual no dice, no se inventa.

### 20.6 Flujos de negocio de punta a punta

1. **Registro de la práctica** (sección 17): el estudiante diligencia el
   Formulario Único de Registro dentro de las ventanas del periodo; se genera
   la carta de presentación con consecutivo; coordinación puede registrar en
   nombre del estudiante.
2. **Expediente documental** (secciones 4, 7 y 19): la matriz de modalidades
   dice qué documentos exige cada etapa; cada cargue pasa por el pipeline
   (forense → PDF417 → lectura asistida → coherencia cruzada → puntaje) y
   termina en `auto_aprobado`, `en_revision` o `ilegible`; nunca se rechaza
   solo. El docente facilitador decide con justificación; toda decisión queda
   en la auditoría inmutable.
3. **Compuerta de ARL** (secciones 8.1 y 8.2): la práctica no puede iniciar
   sin afiliación vigente anterior a la fecha de inicio; en las modalidades
   articuladas la CUN afilia y el auxiliar gestiona la solicitud desde el
   portal de ARL.
4. **Acompañamiento y cierre** (secciones 8 y 17): bitácora, señales de
   riesgo, obligaciones con vencimiento, nota del docente y cierre.
5. **Empresas y bolsa** (secciones 4.3, 4.4 y 8.4): verificación de NIT,
   habilitación por administración, vacantes con filtro antidiscriminación;
   la bolsa espera el acto administrativo del SPE.
6. **Reportes** (sección 8.6 y 17): reportes de prácticas, bitácoras y cartas
   en Excel; reportes regulatorios bloqueados hasta completar catálogos.
7. **PQRS y ayuda** (0.13): centro de ayuda con 123 preguntas y solicitudes
   con trazabilidad.
8. **Costos de IA** (sección 19.5): tarifas, estimación por estudiante y
   gasto real.

### 20.7 Operación y diagnóstico

- `GET /api/v1/salud` (estado y base) y `GET /api/v1/metrics` (Prometheus).
- `GET /api/v1/administracion/diagnostico` (administrador): almacenamiento
  (escribe, lee y borra un objeto) y lectura asistida (llave, modelo y una
  petición mínima real). `desplegar.sh` lo ejecuta al final e imprime el
  resultado.
- Registros: Cloud Logging del servicio `sipra-api-<ambiente>`; en local, la
  consola de la API (nivel con `LOG_NIVEL`).
- Si un documento queda en `recibido` sin avanzar: la cola en proceso perdió
  el trabajo (instancia apagada); se reprocesa con `POST /trabajos/procesar`
  (ver `trabajos.controller.ts`; `GET /trabajos/profundidad` muestra la cola),
  o se pasa a Cloud Tasks (obligatorio en pre y prod).
- Si todo va a revisión humana con `C2_EXTRACCION_NO_DISPONIBLE`: el
  proveedor de IA falla; mirar el diagnóstico y el detalle de la bandera.
- Tope diario de IA y límite por práctica: Parámetros (`ia.tope_diario_usd`,
  `ia.lecturas_por_practica_dia`); en el ambiente abierto el tope no supera
  `IA_TOPE_DIARIO_USD`.
- Respaldos: Cloud SQL con copias automáticas (sección 10.7); los documentos
  con purga programada (sección 6.6) se eliminan del almacenamiento a las
  2:00 a. m. por una tarea programada, y su lectura asistida se reduce a lo
  que sostiene los costos.

### 20.8 Decisiones abiertas que no son de código

| Decisión | Quién | Qué bloquea |
|---|---|---|
| Autorización del SPE para la bolsa de empleo | Extensión y Jurídica | Activar postulaciones y reportes al SPE |
| Validación jurídica del tratamiento de datos y de la transferencia internacional (los documentos de los estudiantes, incluidas cédulas, se envían al proveedor de IA en Estados Unidos) | Jurídica y protección de datos | Activar la lectura asistida con datos reales en producción |
| Método de acceso a SINU | Tecnología | Sincronización real de matrícula y docentes; nota a C-Digital |
| Archivos oficiales del DANE | Área responsable de catálogos | Reportes regulatorios en pre y prod |
| Pulso mensual de dos toques | Dirección de Operaciones | Alcance de la señal de acompañamiento |
| Calibración de umbrales con documentos reales durante el piloto | Área de Prácticas con el equipo técnico | Tasa de aprobación automática confiable |
| Modelo y tope de gasto de IA definitivos | Dirección de Operaciones | Presupuesto; hoy gpt‑6‑luna, 50 USD diarios |

### 20.9 Glosario mínimo

| Término | Significado |
|---|---|
| FUR | Formulario Único de Registro de la práctica |
| SGP | Sistema de Gestión de Prácticas actual, cuyo proceso base replica SIPRA (sección 17) |
| SINU | Sistema académico de matrícula de la CUN; fuente única de verdad, solo lectura |
| ARL / EPS | Administradora de riesgos laborales / entidad promotora de salud |
| RUES | Registro Único Empresarial y Social (verificación de NIT) |
| SPE | Servicio Público de Empleo (autorización de la bolsa y reportes) |
| PILA | Planilla integrada de liquidación de aportes |
| PDF417 | Código de barras del reverso de la cédula colombiana |
| Modo abierto | Ingreso por selección de perfil sin contraseña; solo dev y qa |
| Capa 0‑5 | Etapas del pipeline documental: forense, calidad, lectura asistida, coherencia, verificación externa, decisión |
| Banda verde / amarilla / roja | Puntaje del pipeline: aprobación automática, revisión humana, revisión prioritaria; nunca rechazo automático |

---

## 21. Bitácora de cambios

### 0.73.0 — 16 de diciembre de 2026

Capacitación docente: escenarios independientes por docente (§12.3).
- **Herramienta `seed:capacitacion`** con `planificar`, `crear`, `verificar` y `restablecer`; solo `dev`, idempotente,
  con guardas de base y de almacenamiento antes de escribir. Cada docente elegible recibe 20 estudiantes sintéticos con
  los escenarios E01–E20 adaptados a su alcance, 49 PDF propios y E02 sin docente. Los no elegibles se reportan con su
  motivo; no se amplían permisos ni se inventan asignaciones.
- **Migración `1756000035000-CapacitacionDocente`**: `capacitacion_grupos` y `capacitacion_practicas`, sin DELETE para
  `sipra_app`. Los 20 escenarios base se registran como grupo base.
- **Restablecer sin borrar**: nueva generación; la anterior se retira por el dominio (estado final, pendientes
  devueltos, estudiantes inactivos).
- **API y web**: campo `capacitacion` en el listado (etiqueta para internos, detalle solo para administración), filtros
  `capacitacion`, `capacitacionDocente` y `capacitacionEscenario`, prácticas retiradas fuera del listado, matrícula
  sintética del SINU simulado para las cartas de los grupos.
- **Corrección**: la comprobación de esquema de `seed:escenarios` contaba también `historico.practicas` y abortaba
  («no tiene el esquema de SIPRA migrado»); ahora mira solo el esquema actual.
- **Pruebas**: `test/capacitacion-docente.spec.ts` (API) y `pruebas/capacitacion-docente.spec.ts` (web); E2E local en
  transacción revertida con 80 comprobaciones sin fallas.
- **Aislamiento por docente**: un docente solo alcanza su propio grupo aunque comparta escuela, en el dominio
  (`visiblePara`) y en cada consulta SQL por escuela (listado, colas RUT y Cámara, expediente documental, cumplimiento,
  analítica, reporte SGP, costos de IA). Las prácticas reales y administración no cambian.
- **Auditoría del restablecimiento**: exige `--administrador`; registro `capacitacion_grupo_restablecido` en la misma
  transacción; lo pendiente se devuelve a nombre de ese administrador; las generaciones anteriores quedan trazables.
- **Pruebas**: `test/capacitacion-aislamiento.spec.ts` (dos docentes de la misma escuela: expediente, historial,
  gobierno, listado, documentos, decisión, bitácora y calificación; dos docentes SIN escuela: consulta, cambio de
  fechas, listado, documentos, bitácora y asignación del E02) y E2E local con 122 comprobaciones.
- **Docentes sin escuela asignada** (12 docentes institucionales de dev, todos sin escuela): reciben grupo con los
  programas del catálogo, sin asignarles escuelas; su acceso es por pertenencia al grupo. Motivo `sin_escuela`
  eliminado. Previsto en GCP: 12 grupos, 240 estudiantes, 588 PDF.

### 0.72.0 — 15 de diciembre de 2026

Incidente: la consulta de carpetas S3 en GCP mostraba «—» en todas las cédulas, aunque estaban cifradas en la base
(118.771 carpetas con `cedula_cifrada`).
- **Causa raíz.** `sipra-api-dev` nunca tuvo `CONTINGENCIA_S3_CLAVE_PII`, en ninguna de sus revisiones 00001 a 00006: la
  etapa `api` de `desplegar-local.cmd` no la montaba. Sin clave, el caso de uso devolvía `null` sin avisar y la pantalla
  ocultaba «Ver cédula», así que el 503 nunca se veía. La consulta SQL, el DTO y la serialización estaban bien. El Job tenía
  la clave y cifraba con normalidad.
- **Corrección en GCP dev** (revisión `sipra-api-dev-00007-zp2`). Solo se agregó
  `CONTINGENCIA_S3_CLAVE_PII ← sipra-contingencia-s3-pii:latest`, el mismo secreto y la misma versión que usa el Job,
  sin rotar la clave. La comparación con la 00006 no muestra ningún otro cambio: misma imagen, los mismos 25 valores,
  OIDC, `AWS_S3_CONTINGENCIA_ENABLED=false`, ninguna llave AWS y la misma cuenta de servicio, que ya tenía
  `secretAccessor`. El Job no se tocó.
- **Corrección permanente.** El secreto se agregó a la etapa `api` del guion. En el código:
  - el caso de uso cuenta los fallos de descifrado y avisa solo con códigos y conteos (`alAvisar`);
  - nuevo código `pii_no_descifrable`, que el controlador responde con 503;
  - aviso de arranque `cedulas_no_disponibles`;
  - en la pantalla, aviso cuando `cedulasDisponibles=false` y el texto «sin clave» en la cédula (`textoCedula`).
  Detalle en §7.38.
- **Pruebas.** `test/evaluacion-s3-cedulas.spec.ts` (15) cubre:
  - clave presente, ausente e incorrecta;
  - enmascaramiento;
  - avisos sin datos sensibles;
  - roles;
  - auditoría sin el valor;
  - el guion de despliegue.
  En la web, 3 casos en `pruebas/inventario-s3.spec.ts`.

### 0.71.0 — 15 de diciembre de 2026

Ambiente de capacitación: documentos sintéticos con apariencia institucional, y retiro de la pantalla «Vistas SINU».

- **Documentos de los escenarios E01–E20** (§12.2).
  - Nuevo generador `seeds/documentos-sinteticos.ts` con seis plantillas: EPS, ARL, acta de inicio, plan de
    mejoramiento, seguimiento final PSO-F012 y certificación de finalización.
  - Emisores ficticios, pie y metadatos «SIMULACIÓN SIPRA · SIN VALIDEZ», QR sin URL, determinista.
  - Variantes por escenario: EPS correcta, inconsistente, vencida y escaneada; acta consistente e inconsistente.
  - E11 con v1 incompleta y v2 corregida; expedientes completos en E15, E16 y E19.
  - Nombres de archivo naturales y ruta determinista por documento: repetir no duplica archivos.
  - La lectura sintética guardada sale de las mismas funciones que el PDF.
  - Jefes y funciones de las prácticas nuevas con datos ficticios realistas.
  - La empresa de los documentos solo puede ser la sintética de las semillas base, o una organización ficticia.
- **`seed:escenarios`.**
  - Nuevo comando `actualizar-documentos` para bases sembradas con la versión anterior.
  - `verificar` comprueba además: marca sintética, ruta, duplicados y nombres; el contenido de las discrepancias y de
    las coincidencias, leído con pdf.js; E11 con dos versiones; E15 y E16 completos; y la coherencia de las lecturas
    registradas.
- **Vistas SINU retirada de la interfaz.**
  - Sin entrada de menú, sin ruta `/vistas`, sin migas.
  - Se eliminaron `features/vistas/vistas.component.ts`, los tres métodos de `ApiService` y sus tres modelos, que solo
    usaba esa pantalla.
  - Prueba de navegación: menú exacto del administrador y ausencia de la pantalla.
  - El backend NO se tocó: `SinuPort`, los adaptadores, el SINU simulado y sus matrículas siguen igual.
  - `VistasSinuUseCase` NO se puede retirar: la tarea programada `sincronizarPeriodosActivos` (sincronización diaria de
    docentes) lo usa.
  - Los endpoints `GET /vistas/sinu/estudiante`, `GET /vistas/sinu/matriculas` y `POST /vistas/sincronizar-docentes`
    quedan sin consumidor en la web. Se conservan, protegidos por rol, hasta decidir si se retiran.
- **Pruebas.**
  - `test/documentos-sinteticos.spec.ts`: 17 pruebas.
  - Navegación web: 2 pruebas nuevas.
  - Punta a punta contra la base local, en una transacción revertida: crear 20; la repetición crea 0; `verificar` pasa
    12 de 12 comprobaciones (49/49 archivos); `actualizar-documentos` da 0, luego 2 tras simular una siembra anterior,
    luego 0; no queda nada en la base.

### 0.70.0 — 15 de diciembre de 2026

Escenarios funcionales sintéticos para validar con usuarios en `dev` (§12.2).

- **Nueva herramienta `seed:escenarios`** (`crear` y `verificar`), exclusiva de `dev`: 20 estudiantes sintéticos
  (E01–E20) con una práctica cada uno, construidos con las entidades y servicios del dominio. Es idempotente, con IDs
  reservados `00000000-0000-4000-8e5c-…`, y no borra nada.
- **SINU simulado.** Responde por documento a las 20 matrículas sintéticas (la carta exige matrícula). El listado por
  periodo y la sincronización de docentes no cambian.
- **E05.** «0 documentos exigidos» no es reproducible: la matriz oficial exige documentos en todas las modalidades. Se
  sustituye por combinación de funciones sin documentos.
- **Pruebas.** `test/escenarios-practicas.spec.ts` (21 pruebas). Prueba de punta a punta contra la base local de
  desarrollo, dentro de una transacción revertida: 20 creados; la segunda ejecución crea 0; `verificar` pasa sus 10
  comprobaciones (49/49 archivos con su huella); no queda nada en la base.

### 0.69.0 — 15 de diciembre de 2026

UX del módulo de Prácticas: las capacidades de 0.68.0 se hacen visibles. No cambia ninguna regla de gobierno; el servidor
sigue siendo la autoridad.

- **API.**
  - `PracticaRespuestaDto` agrega `estadoOperativo`, `etiquetaEstadoOperativo` y `acciones`
    `{ cambiarEstado, editar, carta, historial }`. Las acciones se calculan con la misma matriz que autoriza las rutas
    (`permisosGobiernoDe` y `accionesPracticaPara`) y la API vuelve a exigir todo.
  - `ROLES_EMITEN_CARTA` y `ROLES_VEN_HISTORIAL_PRACTICA` pasan a `rol.vo.ts`.
- **Carta de presentación.**
  - Administración emite (vista previa, generación, PDF, consulta) con alcance institucional. **No anula**: la anulación
    sigue en coordinación y analista.
  - El personal puede pedir la carta con `practicaId` sin el documento: el servidor resuelve el estudiante por la práctica.
    Si la práctica está fuera de alcance, responde 404, igual que una inexistente.
  - La pantalla de cartas acepta `?practica=<id>&periodo=<código>` (nunca la cédula en la URL).
- **Expediente.**
  - El encabezado muestra «Estado de la práctica» (operativo) y, solo cuando aporta, el dato técnico con otro nombre
    («Proceso documental: En validación», «Situación: Suspendida»).
  - Barra de acciones: «Cambiar estado» (principal), «Editar práctica», «Carta de presentación» y «Ver historial», según
    `p.acciones`.
  - `PracticaGobiernoComponent` queda como la ÚNICA instancia, en el encabezado. El bloque de cierre, la pestaña «Datos»
    («Datos administrativos de la práctica» → «Editar datos») y los atajos `?accion=estado|editar|historial` abren sus
    mismos diálogos.
  - Cierre del proceso: «Requisitos de cierre» (documentación aprobada, calificación docente) separados de «Opcional»
    (evaluación del proceso por el estudiante). «Cerrar práctica» depende de `puedeCerrar` del servidor; «Cierre
    excepcional» abre el diálogo de estado con «Cerrado» preseleccionado (confirmación y justificación).
- **Listado.**
  - Columna Estado con el estado operativo y el detalle técnico secundario.
  - Con 0 documentos exigidos muestra «Sin documentos exigidos», no porcentajes.
  - Menú «⋮» por fila (Ver expediente, Cambiar estado, Editar práctica, Carta de presentación, Ver historial) según
    `p.acciones`.
- **Pruebas.**
  - API: permisos de carta, carta desde la práctica y acciones proyectadas por perfil.
  - Web: nueva `acciones-practica.spec.ts`; se actualizaron `carta-presentacion` y `gobierno-practica-g5`.

### 0.68.1 — 15 de diciembre de 2026

Importación masiva de usuarios administrativos por CLI (`herramientas/importar-usuarios.ts`,
`npm run usuarios:importar --workspace=@sipra/api -- --archivo <csv> --actor <correo-admin> [--aplicar]`). Se eligió
una herramienta one-shot en lugar de un endpoint para no agregar superficie a la API. Cada fila se valida con
`CrearUsuarioDto` y se crea con `GestionarUsuariosUseCase.crear`: correo institucional, roles (G1), duplicados y el
evento `USUARIO_CREADO` en la auditoría, firmado por el administrador de `--actor` (`agente_usuario =
herramienta:importar-usuarios`). Sin `--aplicar` es un ensayo. Idempotente: correo existente ⇒ «ya existente»;
documento de otro usuario ⇒ «omitido». Fija activo = true, permiso = escritura, escuelas = []; mapea `tutor` al rol
`tutor` («Docente facilitador»). La salida no contiene correos, nombres ni documentos. Sin migraciones.

### 0.68.0 — 14 de diciembre de 2026

Ajustes de la validación con usuarios (bloques A–F). Sin migraciones: `auditoria.accion` es `varchar` y los `CHECK`
vigentes cubren las reglas.

- **A · Menú.** Se retiraron «Empresas», «Bolsa de empleo» (se usa SISE) y PQRS (se usa Camiticket) del menú, de las rutas
  y de los enlaces; las carpetas de esas features se conservan. Ayuda remite a Camiticket.
- **B · Señal de acompañamiento** (`acompanamiento.domain-service.ts`). Se eliminó «empresa sin responder» para todos los
  perfiles (su cálculo era incorrecto). Una práctica terminada siempre está «al día». Nuevo disparador de atención: ningún
  documento cargado con inicio en 15 días o menos (o ya pasado). El riesgo por 0/0 documentos exige práctica activa con la
  fecha de fin ya pasada. El listado muestra los motivos y una explicación «¿Cómo se calcula la señal?».
- **C · «Evalúa tu proceso»** sigue habilitado, incluso con la práctica cerrada (una vez), pero ya no es requisito de cierre.
- **D · Carta de presentación.** Se expide sin plazo. Es válida hasta la fecha límite de registro FUR del periodo
  (`cronograma().limiteRegistro`, fin del día en Colombia), que aparece en el texto de la carta y en el snapshot
  (`validaHasta`). Vencida, la consulta pública y la verificación la muestran «No vigente» pero sigue consultable y
  descargable; «reemplazada» o «anulada» prevalecen.
- **E · Gobierno ampliado** (§5): docente asignado (fechas y estados), administración (edición amplia, retroceso a «Inscrito»
  con motivo, cierre excepcional con motivo). Nuevos métodos de dominio `retrocederAInscrita`, `corregirFechas`,
  `cambiarPeriodo`, `cambiarEmpresa`, `corregirNota` y `Obligacion.reprogramar`. Datos personales enmascarados en la
  auditoría. Web: el editor muestra cada grupo de campos según `gobierno.permisos` y el diálogo de estado ofrece el cierre
  excepcional con confirmación explícita.
- **F · Historial** de solo lectura (`GET /practicas/:id/historial` y pestaña en el expediente).
- **Pruebas:** nuevas `acompanamiento-senal.spec.ts` y `gobierno-practica-ampliado.spec.ts`. Se actualizaron
  `bitacora-y-cierre`, `carta-presentacion-digital`, `gobierno-practica-g5`, `roles-gobierno` y `autorizacion-rutas`, y en web
  `shell-navegacion`, `carta-presentacion`, `gobierno-practica-g5` y `expediente-v3`.

### 0.67.1 — 9 de diciembre de 2026

- Web (§7.34.1): la marca se retrazó desde los tres logos aprobados (isotipo, horizontal e icono de app) en
  `assets/marca`. Reemplaza la geometría aproximada de 0.67.0.
  - Trayectorias como contornos rellenos con corte oblicuo, nodos anulares con hueco transparente y degradado diagonal.
  - Logo horizontal: símbolo + «SIPRA» en negrita, sin descriptor.
  - Variantes nuevas: isotipo y logo horizontal monocromo (claro y oscuro). Favicon, icono de app (`maskable`) y PNG
    regenerados desde la misma geometría.
- Verificación: pruebas web, lint, typecheck y build de producción; capturas del login, del menú expandido y
  contraído y del favicon; lámina de comparación contra los PNG de referencia.

### 0.67.0 — 7 de diciembre de 2026

- Trabajador S3 (§7.40.3), P4: cola continua detrás de `CONTINGENCIA_S3_COLA_CONTINUA` (`false` por defecto).
  - Persiste por micro-lotes (`CONTINGENCIA_S3_PERSISTIR_CADA` = 6, `CONTINGENCIA_S3_PERSISTIR_MS` = 10 s) con un
    único escritor.
  - `registrarMicroLote` hace todo en una transacción con control de arriendo y exige `leyendo`; si algo no cuadra,
    se revierte.
  - Nunca recupera «leyendo» con documentos en proceso.
  - Ante SIGTERM persiste lo ya calculado.
- P5: carril lento detrás de `CONTINGENCIA_S3_CARRIL_LENTO` (`false` por defecto; exige P4), con umbral de 30 s y un
  máximo de 2. No cancela documentos ni cambia resultados.
- Métrica nueva `metricas_s3_cola`. Benchmark del repositorio con las configuraciones `p4` y `p4p5`.
- Sin cambio funcional: `VERSION_EVALUADOR` sigue en `evaluacion/5`; el OCR adaptativo, la clasificación, la identidad
  y la validación no cambian; sin migraciones.
- Web (§7.34.1): identidad SIPRA definitiva.
  - S de dos trayectorias con dos nodos, con una sola geometría para el isotipo, el logo horizontal, el favicon y los
    iconos.
  - Tokens de marca nuevos y manifest actualizado.
  - Menú lateral rediseñado: ruta activa «recibiendo señal» y grupos discretos.
  - Signal Field en tres capas: vaivén lento, vaivén de las principales y pulsos con ecos.
  - Botón de Google Workspace con la «G» oficial local.
  - Login móvil con el acceso primero.
- Verificación:
  - API: `lint` con 0 advertencias, `tsc` limpio y `npm test` con 158 suites y 4.006 pruebas (22 nuevas de P4/P5).
  - Web: `lint`, typecheck, 665/665 pruebas y build de producción.
  - Benchmark Alpine P3/P4/P4+P5 (§7.40.3).

### 0.66.0 — 2 de diciembre de 2026

- P3 validado en la imagen Alpine de la API (§7.40.2), con 4 CPU, 4 GiB y sin red. Equivalencia funcional del 100 %;
  intentos de OCR −30 % y giros −55,6 %. Con el equipo cargado, docs/min ×1,015 y p95 −6,6 %; con el equipo dedicado,
  ×1,139 docs/min, p95 −12,5 % y P3 por encima en las 3 rondas.
  `CONTINGENCIA_S3_OCR_ADAPTATIVO` sigue en `false` por defecto y `VERSION_EVALUADOR` sigue en `evaluacion/5`.

- Trabajador S3 (§7.40.2), P3: OCR adaptativo detrás de `CONTINGENCIA_S3_OCR_ADAPTATIVO`, apagado de fábrica. Incluye
  orientación preferida por documento, sondeo de orientación sobre imagen reducida y ningún giro completo en páginas sin
  un solo carácter. Usa los mismos umbrales, la misma imagen por giro y la misma elección final que el modo histórico.
- Métricas nuevas: `ocr_orientacion_reutilizada`, `ocr_pruebas_reducidas` y `ocr_rotaciones_evitadas`.
- Benchmark P2 vs P3 (36 documentos, 3 rondas): lecturas completas −23,5 %, giros −66,7 %, docs/min +4,5 % y p95 −6 %;
  resultados funcionales idénticos.
- Sin cambio funcional: `VERSION_EVALUADOR` sigue en `evaluacion/5`; sin migraciones; la API no cambia.
- Verificación: `npm test` (API) 157 suites y 3.984 pruebas; `lint` y `tsc` en verde.

### 0.65.0 — 1 de diciembre de 2026

- Trabajador S3 (§7.40.1), P1: métricas de rendimiento por documento y por lote, en memoria y logs, con privacidad por
  construcción (solo números y códigos de lista blanca). Detalle opcional con `CONTINGENCIA_S3_METRICAS_DETALLE`.
- P2: pool de motores Tesseract independientes (`CONTINGENCIA_S3_OCR_WORKERS`) y pool de hilos pdf.js con afinidad
  exclusiva por documento (`CONTINGENCIA_S3_PDF_WORKERS`). Factor de lote configurable (`CONTINGENCIA_S3_FACTOR_LOTE`) y
  latido del arriendo durante el lote. Todos con valores por defecto equivalentes al comportamiento histórico; la API no
  cambia.
- Sin cambio funcional: `VERSION_EVALUADOR` sigue en `evaluacion/5`, sin migraciones, sin listar S3.
- Benchmark local: 76,3 → 142,6 docs/min con 2×2 (×1,87) y 157,5 con 3×2 (×2,06); resultados funcionales idénticos.
- Verificación: `npm test` (API) 156 suites y 3.961 pruebas; `lint` y `tsc` en verde.

### 0.64.1 — 1 de diciembre de 2026

- Rescate S3 (§7.41): diagnóstico seguro de los HTTP 400 del proveedor. `error_codigo` distingue archivo no admitido,
  archivo inválido, `detail`, razonamiento, esquema, parte `input_file` y parámetro (`IA_400_*`); `IA_ERROR_400` solo si
  nada lo identifica. Nunca se persiste el mensaje del proveedor, PII, nombres de archivo ni claves S3. Sin cambio funcional
  del rescate.
- Adaptador OpenAI: la salvaguarda que reintenta sin `detail` reconoce `error.param` y más variantes del mensaje.
- Verificación: `npm test` (API) 153 suites y 3.921 pruebas; `lint` y `tsc` en verde.

### 0.64.0 — 1 de diciembre de 2026

- Evaluación documental S3: nueva etapa APARTE de rescate con IA (§7.41, opción B), apagada de fábrica y sin desplegar.
  - Comando `rescatar-ia <id>` del trabajador compilado.
  - Llama a la IA de rescate existente (§7.35) SOLO para documentos `no_evaluable` de EPS, RUT, Cámara o acta.
  - Solo pide los campos centrales que la lectura local no trajo, y solo si recuperarlos cambiaría la validación.
  - Resultado máximo: `requiere_revision`; nunca aprueba ni rechaza.
  - Reanudable e idempotente, con reclamo atómico, tope de intentos, concurrencia, presupuesto en USD y tope por corrida.
  - No lista S3, no crea ejecuciones y no toca la ejecución ni su punto de control.
- Migración 34 (`1756000034000-EvaluacionS3RescateIa`): tabla nueva `contingencia_s3.rescates_ia`; no altera tablas
  existentes. `verificar-migraciones` y `test:pg:evaluacion-s3` la incluyen.
- `datosParaValidar` incorpora el rescate aplicable (mismo sha256); sin la tabla, valida como antes.
- Encenderla exige `CONTINGENCIA_S3_RESCATE_IA_DATOS_REALES_AUTORIZADO=true`: los documentos son reales y §7.35 solo
  admite rescate sensible con datos sintéticos (decisión institucional pendiente).
- Hallazgo documentado: unos 22.500 EPS de la copia local tienen la fecha de expedición leída en formato no ISO, y la
  vigencia queda `no_evaluable`. Se corrige localmente sin IA; queda pendiente.
- Verificación:
  - `npm test` (API): 153 suites y 3.900 pruebas;
  - `lint`, `build` (API y web), `test:web` (643), `test:aislamiento` (10/10) y `verificar:secretos`: en verde;
  - `verificar:migraciones`: TODO OK (deudas heredadas sin cambio);
  - `test:pg:evaluacion-s3`: TODO EN VERDE, contra PostgreSQL efímero.

### 0.63.2 — 30 de noviembre de 2026

- `apps/api/Dockerfile`: se elimina `COPY /repo/apps/api/node_modules`.
  - Con npm workspaces y el `package-lock.json` actual, todas las dependencias de la API quedan en `/repo/node_modules`;
    el lock no tiene ninguna entrada bajo `apps/api/node_modules`.
  - La línea solo funcionaba porque, sin `.dockerignore`, el contexto arrastraba el `apps/api/node_modules` de la
    instalación local de Windows.
- Probado en local (sin red ni secretos):
  - build correcto;
  - carga del SDK de S3, `@napi-rs/canvas` (binario musl, dibuja) y Tesseract con el modelo `spa` local;
  - presentes `dist/main.js`, `dist/migrar.js` y `dist/trabajador-evaluacion-s3.js`;
  - el trabajador compilado rechaza `completo` y un ambiente distinto de dev;
  - la imagen solo trae `dist`, `node_modules` y `package.json`, corre como usuario `sipra` y no contiene `.env`,
    llaves ni datos.
  - Tamaño: unos 841 MB.

### 0.63.1 — 30 de noviembre de 2026

- `infra/gcp/desplegar-local.cmd` (§10.4.1): despliegue local sin Cloud Build, por etapas y con confirmación. Preparado,
  no ejecutado.
- `verificar:secretos`: nueva excepción por **valor exacto y archivo** (`SINTETICOS_PERMITIDOS`), más estrecha que
  `PERMITIDOS`, para la llave ficticia de `config-ia-rescate.spec.ts`. Los patrones no cambian y el archivo se sigue
  escaneando completo. El escáner queda en verde.
- Web: se quita el `??` innecesario de la tabla de documentos de la Evaluación S3 (NG8102). `ROTULO_PROCESO` cubre los
  11 estados de proceso del backend.

### 0.63.0 — 30 de noviembre de 2026

**Evaluación documental S3 · trabajador compilado para Cloud Run Job** (detalle en §7.40). Está preparado y probado
localmente, pendiente de migración y despliegue; la ejecución sigue en el PC.

- Nuevo `apps/api/src/trabajador-evaluacion-s3.ts`, que compila a `dist/trabajador-evaluacion-s3.js`. Es el mismo trabajo
  que la CLI local:
  - configuración solo desde el entorno y conexión por `opcionesDataSource()`, con `DB_SOCKET_PATH`;
  - una base remota exige `CONTINGENCIA_S3_BASE_REMOTA_CONFIRMADA=true`;
  - no fuerza `AWS_PROFILE`;
  - solo `trabajar`, `estado`, `reanudar` y `pausar`;
  - no continúa ejecuciones sin inventario terminado, así que no necesita `s3:ListBucket`.
- Reglas de entrada puras en `infrastructure/contingencia-s3/entrada-trabajador-s3.ts`.
- `configuracion.ts`: `AWS_S3_CONTINGENCIA_ENABLED=true` fuera de `dev` impide el arranque.
- `.dockerignore` en la raíz: el contexto de construcción pasa de decenas de GB a unos 6 MB, sin `.env`, credenciales,
  `.almacen`, `contingencia_s3`, volcados ni registros.
- Pruebas: API 152 suites y 3.866 pruebas. Además, prueba de punta a punta del trabajador compilado contra un PostgreSQL
  desechable, con `sipra_migrator` y `sipra_app` y una ejecución sintética sin S3.
- Pendiente: la prueba de la imagen en Docker (no había memoria libre con la evaluación corriendo), la migración del
  estado a Cloud SQL y la creación del Job.

### 0.62.0 — 29 de noviembre de 2026

**Evaluación documental S3 · validación institucional** (detalle en §7.39). Procesar y validar quedan separados.

- Migración `1756000033000-EvaluacionS3Validacion`:
  - `evaluado` pasa a `procesado`;
  - `validacion_estado` y la tabla `contingencia_s3.validaciones` (resultado por regla);
  - etapa «validando» y métricas de validación;
  - corrección: la EPS de un BENEFICIARIO no es evidencia de titular.
- Reglas reutilizadas: `evaluarVigenciaCertificado` (30 días, `arl.dias_vigencia_eps`), `normalizarEstadoReportado`,
  `decidirArl` (1.6A), `vigenciaRut`, `estadoRegistralDesdeEtiqueta` y `CRITERIOS_DOCUMENTALES`. La vigencia histórica
  se mide contra la fecha de la práctica SGP, nunca contra la actual.
- `evaluacion/5`: la fecha de expedición EPS y la de afiliación ARL salen de los extractores institucionales (no de «la
  primera fecha»). Relectura dirigida de EPS y ARL al reanudar.
- Barrera doble de completado (procesamiento y validación). La UI muestra dos barras y el detalle de reglas por
  documento.

### 0.61.0 — 29 de noviembre de 2026

**Evaluación documental S3** (detalle en §7.38). Reemplaza el «inventario» de la 0.60.0 por un pipeline único de
evaluación. Sin dependencia del Excel.

- Migración `1756000031000-EvaluacionDocumentalS3`. Traduce estados y etapas y agrega:
  - `estado_proceso` por documento, cola con prioridad, resultado de lectura, `datos` (no personales), PII cifrada y
    HMAC de las identificaciones;
  - identidad cifrada por carpeta y `practica_no_disponible`;
  - métricas reales de S3 y de lectura.
- Carpeta → práctica por la búsqueda inversa `MD5(source_record_id)` de las prácticas existentes (sin fuerza bruta). Se
  retira `CONTINGENCIA_S3_ID_SGP_MAXIMO`.
- Lectura local de contenido (pdf.js, Tesseract, DOCX/XLSX/PPTX), clasificación por contenido, datos estructurados e
  identidad con regla de confianza. `CifradorPiiS3` (AES-256-GCM + HMAC, `CONTINGENCIA_S3_CLAVE_PII`).
- Trabajador con recuperación de lecturas interrumpidas y reanudación automática tras fallas transitorias. La CLI
  `s3:evaluacion` sustituye a `s3:inventario`.
- API `/contingencia-s3/evaluacion`: reintentar errores, búsqueda por cédula (HMAC, POST) y consulta auditada de la cédula.
- Pantalla Gestión → **Evaluación documental S3**: menú y guard con la misma regla (`ROLES_EVALUACION_S3`).
- Barrera de completado, reintentos (3) antes del error definitivo, lectura local de DOC/XLS/PPT binarios (`ole_texto`,
  migración `1756000032000`), datos por tipo (`evaluacion/3`) y trabajador resistente a caídas de PostgreSQL.
- Nuevas variables: `CONTINGENCIA_S3_CLAVE_PII`, `CONTINGENCIA_S3_CONCURRENCIA`, `CONTINGENCIA_S3_OCR_CONCURRENCIA`,
  `CONTINGENCIA_S3_OCR_MAX_PAGINAS` y `CONTINGENCIA_S3_MEMORIA_MAX_MB`. Dependencia explícita: `jszip`.

### 0.60.0 — 29 de noviembre de 2026

**Contingencia documental del SGP en Amazon S3** (detalle en §7.37 y §7.38). Solo lectura sobre S3. Todo apagado de
fábrica.

- Capa de acceso: `LectorContingenciaS3Port` y `LectorContingenciaS3Adapter` (AWS SDK v3, solo ListObjectsV2,
  HeadObject y GetObject), restricción al prefijo `docs/`, streaming con límite de tamaño, logs con el hash de la key y
  smoke real opcional. Nueva dependencia: `@aws-sdk/client-s3`. `@aws-sdk/*` queda prohibido en el dominio y en la capa de
  aplicación (ESLint).
- Inventario persistente: migración `1756000030000-ContingenciaS3Inventario` (esquema `contingencia_s3`: `ejecuciones`,
  `carpetas`, `objetos` y `cat_tipos_documentales`), caso de uso, adaptador PostgreSQL, trabajador con arriendo, CLI
  `s3:inventario` y API `/contingencia-s3/inventario` (solo administrador, auditada).
- Pantalla Gestión → Inventario S3.
- Hallazgo: la carpeta es MD5 del id de práctica SGP; el vínculo carpeta → práctica → estudiante seudónimo es exacto.
- Nuevas variables: `AWS_S3_CONTINGENCIA_ENABLED`, `AWS_S3_REGION`, `AWS_S3_NEW_BUCKET`, `AWS_S3_NEW_PREFIX`,
  `S3_CONTINGENCIA_MAX_OBJECT_MB`, `S3_CONTINGENCIA_MAX_KEYS`, `CONTINGENCIA_S3_TRABAJADOR_EN_PROCESO` (solo dev) y
  `CONTINGENCIA_S3_ID_SGP_MAXIMO`.

### 0.59.1 — 27 de noviembre de 2026

**Cierre y endurecimiento de la subfase 1.6A** (detalle en §7.36). Sin funcionalidades nuevas y con todos los
interruptores apagados.

- ARL siempre es de decisión especializada: `TIPOS_CON_DECISION_ESPECIALIZADA` en `permiteAutoAprobacionDelPipeline`, sin
  condicionales por interruptor en el pipeline. Un ARL con banda verde ya no queda `auto_aprobado`.
- `ESTADOS_RESUELTOS_AUTOMATICAMENTE` y `Documento.bloqueaDecisionOrdinaria`: la decisión humana ordinaria sobre
  `auto_devuelto` (y sobre `auto_aprobado` de un tipo especializado) responde 409. Las reservas de EPS, RUT y Cámara se
  rechazan sobre documentos auto-resueltos.
- La solicitud de ARL trata `auto_devuelto` como «devuelto automáticamente», no como rechazo.
- CLAUDE.md actualizado a la arquitectura real (lectura local primero, rescate detrás de `IA_RESCATE_*`, motor de
  decisión apagado y solo en dev, sin rechazo automático). Se conservan todas las protecciones de datos.
- Pruebas: `decision-automatica-consistencia` (nueva) y casos de ARL fail-closed en `pipeline-rescate-ia`. Se actualizaron
  los invariantes que afirmaban que ARL era autoaprobable por banda (`pipeline-eps-local`, `rut-flujo-carga`) y los
  arneses en memoria de las bandejas de RUT y Cámara, que ahora replican el SQL real.

### 0.59.0 — 27 de noviembre de 2026

**Motor de decisión documental automática · subfase 1.6A** (detalle en §7.36). Todo apagado de fábrica y solo en `dev`;
no hay rechazo automático y la IA nunca sostiene una devolución.

- Dominio nuevo:
  - `decision-automatica-documental.domain-service.ts`: resultados, códigos, procedencia, guardas e interruptores;
  - `politicas-decision-documental.domain-service.ts`: EPS, RUT, Cámara y ARL;
  - `clasificacion-documental-arl.domain-service.ts`: clasificador local y corroboración de ARL.
- Clasificador de EPS: subtipos de documento incorrecto (nómina, PILA, ARL, laboral) y corrección del falso
  `certificado_eps_probable` de un certificado de ARL.
- Estado `auto_devuelto` en `documentos`: migración `1756000029000`, retrocompatible, con reversión protegida; métodos
  `aplicarAutoAprobacion` y `aplicarAutoDevolucion`; avance, subsanación, señales, vista del estudiante y web.
- `DecisionAutomaticaDocumentalUseCase`, enganchado al final de `procesar-trabajo` y tras procesar ADRES; colas de RUT y
  Cámara sin documentos auto-decididos.
- Siete interruptores `AUTO_*` con reglas de arranque; auditoría `decision_automatica_documento`.
- Pipeline: con el motor encendido, la banda verde no aprueba ARL.
- Verificador `herramientas/verificar-migracion-auto-devuelto-pg.ts`, ejecutado contra un PostgreSQL efímero.
- Pruebas nuevas: `decision-automatica-politicas`, `decision-automatica-use-case`, `clasificacion-documentos-incorrectos`
  y `config-decision-automatica`, más casos 1.6A en `pipeline-rescate-ia`.

### 0.58.0 — 27 de noviembre de 2026

**IA de rescate documental · subfase 1.5 (integración segura al pipeline).** Detalle en §7.35. No hay migraciones, ni
cambios en `SOLO_LOCAL`, la autoaprobación, ADRES, RUES, las Mesas ni el frontend, y ninguna prueba llamó a OpenAI.

- Pipeline: paso de rescate entre el preproceso y la decisión de «ilegible», solo para tipos de procesamiento local,
  con un único intento por ejecución y fallo seguro.
- Doble compuerta: `autorizarRescateIa` (dominio) en el pipeline y en el nuevo `LecturaRescateIaSeguraAdapter`, que
  además restringe el destino (`api.openai.com`; localhost solo en `dev`) y delega en la misma instancia de
  `ExtraccionOpenAiAdapter`. `LECTURA_RESCATE_IA` queda registrado en `AppModule` apuntando a ese proveedor.
- Dominio nuevo: `destino-rescate-ia.ts` y `resultado-rescate-ia.ts` (clasificación, regla de ilegibilidad, incorporación
  del rescate, metadata, banderas y `esLecturaIaReal`).
- Presupuesto: nuevo `contarLecturasIaRealesDesde` (solo IA real, sin migración) en el puerto y en el adaptador Postgres.
- Auditoría `LECTURA_RESCATE_IA`, cuatro métricas `sipra_ia_rescate_*` y cinco banderas `C2_*` de rescate.
- `ResultadoExtraccion.rescateIa` (metadata sin valores). `CampoExtraido.fuente` no se amplió.
- Se invirtió el invariante de 1.4 «LECTURA_RESCATE_IA no registrado» a «registrado solo con el proveedor protegido».
- Pruebas nuevas: `pipeline-rescate-ia`, `rescate-compuertas` y `resultado-rescate-ia`.

### 0.57.0 — 27 de noviembre de 2026

**IA de rescate documental · subfase 1.4 (configuración, interruptores y bloqueos de arranque).** Detalle en §7.35.
No cambian el pipeline, la base, las Mesas ni el frontend; `LECTURA_RESCATE_IA` sigue sin registrarse y no se hizo
ninguna llamada a OpenAI.

- Cinco variables nuevas, apagadas de fábrica: `IA_RESCATE_HABILITADO`, `IA_RESCATE_EPS`, `IA_RESCATE_RUT`,
  `IA_RESCATE_CAMARA`, `IA_RESCATE_ACTA` (en `BOOLEANOS` y en `.env.example`).
- Reglas de arranque: contradicción general/específico, exigencias de OpenAI con el general encendido (con
  independencia de `IA_DRIVER`) y bloqueo de los interruptores sensibles fuera de `dev`.
- Nuevo `application/services/interruptores-rescate-ia.ts`.
- Pruebas nuevas: `test/config-ia-rescate.spec.ts`.

### 0.56.0 — 27 de noviembre de 2026

**IA de rescate documental · subfase 1.3 (puerto y reutilización del adaptador de OpenAI).** Detalle en §7.35. Nada
invoca el rescate: no cambian el pipeline, la configuración, los interruptores, la base, las Mesas ni el frontend, y
ninguna prueba sale a la red.

- Puerto `LecturaRescateIaPort` y tipos `SolicitudRescateIa`, `ResultadoRescateIa` y `UsoLecturaIa` en
  `servicios-externos.port.ts`.
- Nuevo `domain/services/solicitud-rescate-ia.ts`: depuración de campos, esquema estricto e instrucción acotada contra
  la inyección de instrucciones.
- `ExtraccionOpenAiAdapter.rescatar` usa el mismo cliente, los mismos reintentos y la misma tarifa. Se refactorizó
  internamente en `cuerpoBase` y `jsonDeRespuesta` sin cambiar el comportamiento de `extraer`.
- `CampoExtraido.fuente` no se amplió.
- Pruebas nuevas: `test/solicitud-rescate-ia.spec.ts` y `test/openai-rescate.spec.ts`.

### 0.55.0 — 27 de noviembre de 2026

**IA de rescate documental · subfase 1.2 (fusión de lecturas y validación determinística de valores rescatados).**
Diseño en §7.35. Es dominio puro y nada lo invoca todavía: no cambian el pipeline, los adaptadores, la configuración,
la base ni el frontend.

- Nuevo `domain/services/validacion-valores-rescatados.ts`. Valida NIT, documento, fecha y texto reutilizando `Nit`,
  `controlarNitLeido`, `normalizarDocumento`, `fechaIsoDe` y `esRelleno`; no crea reglas nuevas.
- Nuevo `domain/services/fusion-lecturas.ts`. La IA solo llena campos vacíos. Cualquier contradicción con un valor
  existente se registra como discrepancia sin valores y se conserva el valor local.
- `servicios-externos.port.ts` no se modificó: la fusión tiene su propio tipo de salida con la fuente `ia_rescate`.
- Pruebas nuevas: `test/validacion-valores-rescatados.spec.ts` y `test/fusion-lecturas.spec.ts`.

### 0.54.0 — 26 de noviembre de 2026

**IA de rescate documental · subfase 1.1 (núcleo de dominio puro).** Diseño y alcance en §7.35. No cambia el
comportamiento del producto: nada invoca todavía estas funciones.

- Nuevos `domain/services/suficiencia-lectura.ts` (qué campos del esquema faltan y por qué: `nulo`, `confianza_baja`,
  `ocr_debil`; `no_aplica` explícito para tipos sin campos) y `domain/services/politica-rescate-ia.ts` (si se puede
  intentar un rescate y de qué campos; interruptores apagados de fábrica y tipos `SOLO_LOCAL` protegidos).
- `CONFIANZA_MINIMA_CAMPO = 0.7`, con su origen documentado: es el mismo criterio de `banderasPorConfianza`. Se
  unificará al integrar el pipeline (subfase 1.5).
- La autoaprobación no cambia: EPS, Acta, RUT natural, RUT jurídico y Cámara siguen sin autoaprobación del pipeline.
- Pruebas nuevas: `test/suficiencia-lectura.spec.ts` y `test/politica-rescate-ia.spec.ts`.
- Decisión: opción (b). El rescate se valida primero en `dev` con datos sintéticos; la lectura local genérica para
  tipos no sensibles queda como frente aparte.

### 0.53.0 — 26 de noviembre de 2026

**Performance · P11 carga sostenida de upload: APROBADA.** Solo tooling y documentación en `performance/`; no cambia el
producto ni las migraciones. Ambiente local `sipra_performance`; no es un despliegue. Resumen en §13.3 y detalle en
`performance/README.md` («Cierre de P11»).

**Resultados.**

- `external-3000-003`: 3.000/3.000, 0 errores, p95 171 ms, p99 479 ms, integridad OK, compuerta CONTINUAR.
- `external-6000-001`: 6.000/6.000, 0 errores, p95 175 ms, p99 420 ms, integridad OK, compuerta CONTINUAR. Fueron
  900 s a 8 uploads/s, ≈ 12 GB enviados.
- **No equivale a 6.000 usuarios concurrentes.**

**Incidente.** `external-3000-002` tuvo 2 timeouts de transporte en la red y no vale como resultado.

- Uno no persistió nada.
- El otro persistió completo en ≈ 60 ms después de que el cliente cortara (`persistidosSin201 = 1`).
- La API estaba sana durante todo el incidente.

**Tooling.**

- `pc-sipra-iniciar.sh`:
  - nombre de corrida único (se niega sin escribir nada si ya hay artefactos);
  - PostgreSQL solo en localhost y sin muestreos vivos;
  - suspensión del equipo en 0;
  - red validada por la ruta real hacia el generador (`red-generador.ps1`): no asume Ethernet, porque aquí negocia
    100 Mbps y la prueba usa Wi‑Fi;
  - disco calculado con el consumo medido (2,1 MB por upload).
- `ventana.cjs`: la compuerta y la campaña calculan cobertura y picos solo dentro de la ventana real de k6
  (`summary.json → ventanaK6`), con el desfase de reloj entre equipos estimado por la integridad.
- `muestrear.cjs`: lectura de calentamiento del event loop.
- Kit del PC B: `correr-escalon.ps1` se niega a correr si `lib\resumen.js` no escribe la ventana real (el caso de
  `-003`).
- Dataset sintético ampliado a 13.000 estudiantes.

**Siguiente fase propuesta (sin ejecutar):** P12, saturación por tasa y concurrencia.

### 0.52.0 — 24 de noviembre de 2026

**Histórico del SGP · carga real, saneamiento de datos personales, serving y paridad visual de Reportes.** Detalle en
el §31 de `docs/HISTORICO-PRACTICAS-AUDITORIA.md`. Ambiente local `sipra_dev`; no es un despliegue.

**Saneamiento de datos personales (§31.2).** La primera carga real encontró correos, celulares y números de documento
en campos de texto libre del SGP: 114 registros en el primer barrido y 121 con la regla final. No se publicó el
serving.

- **Regla única** en `domain/historico/saneamiento-pii-historico.ts`, aplicada antes de persistir:
  - patrones: correo con TLD, celular `3XXXXXXXXX` y 7+ dígitos continuos, sin concatenar dígitos separados;
  - campos: ciudad (original y normalizada), cargo, horario y área; en salario, solo correo y celular.
- El campo queda en `NULL` y la marca `PII_SUSPECT_*` registra solo el hecho. El `content_hash` recibe un marcador
  fijo en lugar del valor anulado.
- `npm run historico:barrido-pii -- --file …`: barrido de lo persistible antes de un APPLY; sale con código 1 ante
  cualquier hallazgo.

**Carga limpia.**

- Reversión de la importación contaminada por el mecanismo existente, seguida de `VACUUM FULL` de
  `historico.practicas`.
- Reimportación con la misma clave HMAC v1:
  - 143.659 vigentes, 68.435 estudiantes, 79 periodos y 19 programas;
  - 424 EMPRESA PROPIA y B/C preservados;
  - limpias 52.632 y observadas 91.027.
- Validación: PII directa 0 en las 103 columnas textuales de todo el schema `historico`.
- Después: `ANALYZE` y serving SGP publicado (143.659 filas).
- `public.practicas` sin cambios.
- **Backup.** El backup previo de `sipra_dev` pesaba 0 bytes. Se creó otro sin los datos de `historico.*` (no
  perpetúa la PII) y sin secretos.

**Reportes V3, paridad visual (§31.6).** Histórico y Todos usan las mismas gráficas y la misma rejilla que Actual.

- La API `unificada` agrega `cruces` (periodo×programa, periodo×modalidad y modalidad×estado) y `periodoPorFuente`.
- Lo que solo existe en el expediente de SIPRA se muestra como «No disponible para información histórica».
- **Ajustes en componentes compartidos**, que solo actúan con volúmenes grandes:
  - total de la dona;
  - eje de barras abreviado;
  - rotulado de ejes temporales con muchas categorías;
  - eje histórico ordenado por año.
- **QA** con datos reales en navegador: 5 anchos y 2 temas, sin overflow.

**H5-PERF-01: ABIERTA.**

| Caso | Mediana real |
|---|---|
| Completo | ≈4,0 s |
| Filtrado | ≈1,8 s |

- La causa son unas 15 pasadas completas sin índice.
- La migración 29 hace falta para los filtros, y el caso completo pide precomputar los agregados por publicación.
  Ninguna de las dos se implementó.

**Sin cambios:** `sipra_reportes_1000`, Cumplimiento, Bolsa y exportaciones. La clave HMAC no está en el
repositorio, `.env`, documentos ni Graphify.

**Regresiones PostgreSQL de cierre (§31.9).**

- Con CREATEDB temporal: `test:pg:serving` 27/27, `test:pg:historico` 87/87 y `test:pg:analitica` 22/22.
- `verificar:migraciones`: 150 comprobaciones, 0 fallas y 14 deudas heredadas conocidas.
- Ninguna base temporal quedó en el servidor, y `sipra_dev` se volvió a validar sin diferencias.
- **Histórico cerrado.** H5-PERF-01 queda como deuda técnica abierta.

### 0.51.1 — 20 de noviembre de 2026

**Histórico del SGP · cierre funcional de H5 y preparación de la carga real.** Detalle en §29.6 y §30 de
`docs/HISTORICO-PRACTICAS-AUDITORIA.md`.

- **H5 cerrado funcionalmente**, con la deuda de rendimiento **H5-PERF-01**: los filtros por periodo son más lentos que
  H4 con 10.000. Se medirá con los datos reales; sin migración 29 ni índices nuevos por ahora.
- **Hash del archivo real verificado** e igual al de la auditoría.
- **Dry run final** idéntico a H2/H3: 143.659 registros, 902.533 fantasmas, 68.435 estudiantes, 79 periodos,
  3 truncadas.
- **Carga real detenida** con `HISTORICO_HMAC_KEY_REQUIRED`: no hay clave institucional definitiva.
- Datos reales importados: 0. Sin cambios de código.

### 0.51.0 — 20 de noviembre de 2026

**Histórico del SGP · H5: Reportes V3 por fuente (Actual / Histórico / Todos).** Detalle en el §29 de
`docs/HISTORICO-PRACTICAS-AUDITORIA.md`. Datos reales importados: 0. Cumplimiento V3, Bolsa de empleo y
`sipra_reportes_1000` sin cambios.

- **Serving analítico precomputado** (migración `1756000028000-HistoricoServingAnalitico`):
  - `historico.serving_practicas` (proyección H4 y elegibilidad por métrica) y `historico.serving_publicacion`
    (puntero);
  - refresco atómico: construir, validar y cambiar el puntero en una transacción, bajo un bloqueo consultivo;
  - lo publican `historico:import --apply`, `historico:revert` y `historico:serving`.
- **Mínimo privilegio:** `sipra_app` solo tiene `SELECT` sobre el serving, el puntero y `practica_correspondencia`
  (sin escritura). Sin acceso a las versiones crudas.
- **API:** `GET /api/v1/reportes/analitica/unificada?source=current|historical|all`.
  - Mismo alcance G1; 400 para un `source` inválido.
  - 503 controlado si no hay serving; Actual nunca depende de él.
  - `GET /reportes/analitica`, sin `source`, no cambió.
  - La H5 da exactamente lo mismo que H4.
- **Identidad:** `HISTORICO_HMAC_KEY` opcional y tolerante. Sin ella, los estudiantes únicos de Todos son una cota
  superior con aviso. Nueva variable `HISTORICO_SISTEMA_REPORTES` (`SGP`; `SGP_SINTETICO` solo en dev).
- **Web:**
  - selector de fuente accesible (`radiogroup`, teclado, marca y no solo color);
  - vista `reportes-unificado` en General, Organizaciones y Períodos;
  - Estudiantes y Documentos «no disponible» en Histórico y Todos; Exportaciones siempre de la operación;
  - rango temporal y tooltip de estado al corte;
  - organizaciones sin correspondencia agrupadas; esqueleto, error y reintento.
- **Verificación:**
  - API: 131 suites y 3.425 pruebas (18 nuevas de fuentes y 4 de migración 28 y arquitectura);
  - web: 613 pruebas;
  - lint (0 advertencias), build, aislamiento (10/10), escaneo de secretos y smoke de arranque;
  - QA en navegador: 5 perfiles con acceso más 2 sin acceso, temas claro y oscuro, 1440 a 390;
  - probador HTTP por rol sin datos personales.
- **PostgreSQL** (CREATEDB temporal del propietario):
  - `test:pg:serving` 27/27 (nuevo), `test:pg:historico` 87/87, `test:pg:analitica` 22/22;
  - `verificar:migraciones`: 150 comprobaciones, 0 fallas y 14 deudas heredadas;
  - 0 bases temporales al cierre.
- **Defectos hallados en PostgreSQL y corregidos**, sin relajar pruebas:
  - indicador documental SGP no nulo sin filas del SGP (ahora igual que H4);
  - histórico fuera de alcance contado en 0 (lógica NULL de `escuela_id`);
  - CTE anchas materializadas con derrame a disco: 658 → ≈ 200 ms de motor con 10.000.
- **Rendimiento con 10.000:**
  - Historical: H4 261 ms → H5 186 ms (−28,6 %); All: 298 → 179 ms (−39,9 %).
  - Filtrado por periodo: H5 más lento (21 → 106 ms y 27 → 90 ms).
  - Veredicto y opciones en §29.6: el serving aún no justifica su complejidad frente a H4.
- **Infraestructura:** `herramientas/soporte-base-temporal.ts` borra las bases temporales aunque un autovacuum ajeno
  impida `DROP … WITH (FORCE)`.

### 0.50.0 — 20 de noviembre de 2026

**Histórico del SGP · H4: capa analítica unificada.** Detalle en el §28 de `docs/HISTORICO-PRACTICAS-AUDITORIA.md`.
No se conecta a ningún controlador (H5). Reportes V3 y Cumplimiento V3 sin cambios. Datos reales importados: 0.

- **Consulta encapsulada en repositorio + agregación en el dominio** (sin vista ni vista materializada):
  - `source` `current` / `historical` / `all`;
  - identidad analítica estable;
  - modelo común con claves de dimensión seguras.
- **Unión:** solo lo CONFIRMADO se deduplica, con SIPRA ganando; candidatos y ambiguos se cuentan e informan.
- **Estudiantes únicos por identidad:** HMAC del documento actual en memoria, por versión de clave; sin clave, cota
  superior.
- **Calidad:** política H3 por métrica; tasas solo sobre estados finales; «Indicador documental SGP» aparte.
- **Migración `1756000027000-HistoricoCorrespondenciaPracticas`:** registro de correspondencias de práctica SGP ↔
  SIPRA (método `sgp_id` o `manual`, con revisor, sin FK a `public`, sin acceso de `sipra_app`).
- **Rendimiento:** el plan con 10.000 registros mostró un *nested loop* de 10.000 × 500 por estadísticas vacías
  (907 ms). La lectura del catálogo de organizaciones pasa a una consulta aparte unida en memoria: SQL en 16 ms y
  ningún índice nuevo.
- **Verificación:**
  - 26 pruebas nuevas (incluida una de arquitectura que impide al histórico entrar a Cumplimiento o Reportes);
  - suite de la API 130 suites y 3.403 pruebas;
  - `test:pg:analitica` en verde (confirmado, candidato, ambiguo, `failed`, `reverted`, estudiantes únicos, PII y
    10.000 registros);
  - `test:pg:historico` 85/85;
  - `verificar:migraciones` con 145 comprobaciones, 0 fallas y 13 deudas heredadas;
  - lint, build, aislamiento, smoke de arranque y escaneo de secretos;
  - CURRENT = operación = Reportes V3 en `sipra_dev`.

### 0.49.0 — 19 de noviembre de 2026

**Histórico del SGP · H3: preparación de la importación real.** Detalle en el §27 de
`docs/HISTORICO-PRACTICAS-AUDITORIA.md`. Datos reales importados: 0; solo hubo simulacros.

- **Calidad separada por dominio.** La calidad de la ORGANIZACIÓN (`organization_flags` y las marcas del catálogo)
  ya no vuelve observada la práctica.
  - En el simulacro real, las prácticas observadas bajan de 89,5 % a 63,3 %, y las observadas por alias de empresa
    pasan de 67,5 % a 0.
  - De las observadas, 73.615 lo son solo por `MISSING_LEVEL`, que no excluye de ninguna métrica.
  - 16.170 de 44.070 organizaciones requieren revisión.
- **Migración `1756000026000-HistoricoPreparacionCarga`**, solo en `historico`: añade `organization_flags`,
  `organization_type_hint`, `duplicado_de`, `mapping_status` y `load_mode`. Admite las versiones H2 sin reescribirlas.
- **Política de calidad por métrica** (`politica-calidad-historico.ts`), con «Indicador documental SGP» separado de
  Cumplimiento.
- **Solapamiento** configurable (`HISTORICO_OVERLAP_POLICY`, COMBINED por omisión) con matriz y prueba de no doble
  conteo.
- **P-42 investigado:** no existe ni se perdió un identificador del SGP en SIPRA, porque nunca hubo carga inicial.
- **Programa → SINU** en `config/historico/programas-sgp.json`: 19 programas pendientes, nunca por similitud.
- **Propuesta segura de correspondencias** (NIT exacto, DV compatible, candidato único; solo `propuesta`).
- **Carga por lotes** (`batched`, por omisión): versiones no vigentes, finalización atómica, `failed` con purga y
  recuperación de procesos caídos.
- **Lector XLSX en flujo propio:** sin temporales en disco (`exceljs` copiaba la hoja con PII al temporal del
  sistema), sin cargar cadenas personales y equivalente fila a fila al anterior.
  - Con un tope de heap, el pico baja de 1.021 MB a unos 531–581 MB.
- **Verificación:**
  - 141 pruebas del histórico; suite de la API 128 suites y 3.377 pruebas;
  - lint, build, aislamiento, smoke de arranque y escaneo de secretos;
  - QA en `sipra_dev`, que encontró y corrigió el estado de correspondencia;
  - `test:pg:historico` 85/85;
  - `verificar:migraciones` con 141 comprobaciones, 0 fallas y 11 deudas heredadas;
  - benchmark de 10.000 registros sintéticos: APPLY por lotes 22,9 s, repetido 0,02 s, reversión 0,42 s y pico de
    317 MB; extrapolación de unos 5–6 minutos para 143.659.

### 0.48.0 — 19 de noviembre de 2026

**Histórico del SGP · H2: infraestructura de importación controlada.** Detalle en el §26 de
`docs/HISTORICO-PRACTICAS-AUDITORIA.md`. Datos reales importados: 0. La carga real queda para H3.

- **Agrega:**
  - migración `1756000025000-HistoricoSgp`: esquema `historico` con importaciones, versiones de prácticas,
    organizaciones, alias y correspondencias. No toca `public`; `sipra_app` no tiene acceso al esquema;
  - variante minimizada: sin nombre, correo ni teléfono, sin datos del jefe ni funciones, sin copia de la fila;
    estudiante, docente y organización viven como claves HMAC-SHA256 con prefijo de propósito y versión de clave;
  - importador CLI (`historico:dry-run`, que es el modo por defecto, `historico:import --apply` con doble compuerta,
    `historico:revert` de la última importación, `historico:fixture`) y `test:pg:historico`;
  - `HISTORICO_HMAC_KEY`, `HISTORICO_HMAC_KEY_VERSION` y `HISTORICO_IMPORT_APPLY` en `.env.example`, solo con marcadores;
  - un patrón nuevo en `verificar:secretos`.
- **Garantías:**
  - idempotencia por SHA-256 del archivo;
  - versionado por `content_hash` y claves seudónimas, sin sobrescribir;
  - una sola versión vigente, garantizada por un índice único parcial;
  - versiones inmutables (disparador);
  - bloqueo consultivo y transacción única;
  - reversión por importación (LIFO).
- **`verificar:migraciones`:** sección H estricta para la 25. Los bloques heredados que asumen la 20 como última
  corren en «modo deuda» (separados, visibles, sin decidir la salida); la protección de la 22 no cambia.
- **Verificación:**
  - 104 pruebas unitarias nuevas; suite de la API 125 suites y 3.340 pruebas;
  - `test:pg:historico` 67/67;
  - `verificar:migraciones` sin fallas (9 deudas heredadas);
  - aislamiento 10/10, lint, build, smoke de arranque y escaneo de secretos.
- **`sipra_dev`:** migración aplicada y fixture sintético cargado, versionado y revertido.
- **Simulacro del Excel real** (sin escribir): 143.659 registros reales, 902.533 filas fantasma descartadas,
  68.435 estudiantes y 79 periodos, en 69 s con unos 1 GB de memoria.

### 0.47.1 — 19 de noviembre de 2026

**Auditoría de la fuente histórica de prácticas** (sin código). Perfil de solo lectura del Excel
histórico de la plataforma anterior (143.659 registros reales de 2018-10 a 2026-09; la hoja declara
1.046.195 filas por una celda rellenada hasta el final). Granularidad: una fila = un registro de
inscripción a la asignatura de práctica, clave de origen `#`. Propuesta de esquema `historico`
separado del modelo operativo; nada importado ni migrado. Informe sin datos personales en
`docs/HISTORICO-PRACTICAS-AUDITORIA.md`; el Excel no entra al repositorio. Diseño de integración
(§25 de ese informe): el Excel es el SGP, mismo dominio que `Practica` pero fotos al corte. Se definen
`historico` (versionado por `content_hash`, claves HMAC, marcas de calidad, variante minimizada sin
datos personales) y `analytics.practicas` (fuente `current`/`historical`, regla de solapamiento por
periodo frontera + correspondencia, ligada a P-42). Cumplimiento y la operación no leen el histórico.

### 0.47.0 — 18 de noviembre de 2026

**Cumplimiento V3** (§8.10). Pantalla operativa de obligaciones sobre el mismo `GET /cumplimiento/tablero` y los mismos roles; cambio mínimo del backend con puerto, adaptador de PostgreSQL (una consulta, alcance G1 en SQL) y agregación pura de dominio. Sin migración, sin índices, sin endpoints ni exportaciones nuevos.

- **Corrige:**
  - fuga de alcance del docente sin escuelas;
  - «cumplidas» siempre en 0;
  - truncamiento a 200/2.000;
  - obligaciones de prácticas anuladas contadas como vencidas.
- **Agrega:**
  - filtros (periodo, escuela, programa, tipo, estado y búsqueda de estudiante);
  - indicadores «X de Y»;
  - desglose por tipo;
  - «Requiere atención» en orden operativo;
  - listado paginado en el servidor;
  - `generadoEn`.
- **Compatibilidad:** Inicio sigue usando `practicasBloqueadas` sin cambios.
- **Fuera de alcance:** Bolsa de empleo, permisos G1–G6, Reportes V3, la carta de presentación y el armazón no se modificaron.
- **Pruebas nuevas:**
  - `apps/api/test/cumplimiento-v3.spec.ts` (13): dominio, alcance por rol, filtros, paginación, compatibilidad y búsqueda;
  - `apps/web/pruebas/cumplimiento-v3.spec.ts` (13): textos, barras, garantías estáticas.
- **QA en navegador** (API 3000 → `sipra_dev`, web 4200):
  - seis roles autorizados con cifras idénticas a la API;
  - auxiliar sin entrada en el menú y sin 403 desde Inicio;
  - filtros, búsqueda, vacío, error con reintento y «Ver práctica»;
  - 1440/1366/1024/768/390, menú expandido, colapsado y cajón, temas oscuro y claro, sin desborde horizontal.

### 0.46.1 — 18 de noviembre de 2026

**Carta de presentación · consulta PÚBLICA por identificación y QR funcional.** No hay migración; no cambian la generación, las plantillas, el PDF, el snapshot, el hash, el disparador ni el versionado.

- **Causa del fallo del QR.** Dos causas, ambas de configuración:
  - **URL del QR:** `URL_PUBLICA_WEB` no estaba definida, así que el QR usaba el primer origen de `CORS_ORIGENES` (`http://localhost:…`); en un celular, «localhost» es el propio teléfono.
  - **Escucha local:** el servidor web de desarrollo (`ng serve`, y el servidor estático de QA) escucha solo en `127.0.0.1`.
  - **Solución:**
    - **Siempre:** la URL sale **solo** de configuración (`URL_PUBLICA_WEB`); nada de localhost, IP ni dominio en el código. Es https obligatorio en pre/prod y queda documentada en `.env.example`.
    - **En producción:** `https://<dominio-sipra>`.
    - **En QA local desde un teléfono:** `URL_PUBLICA_WEB=http://<IP-del-PC>:4200` y `ng serve --host 0.0.0.0`. La web llama a la API por la ruta relativa `/api/v1` (proxy), así que no hay más cambios.
  - Las cartas ya emitidas no cambian: su QR conserva la URL con que se emitieron (inmutables).
- **Funciones distintas.**
  - **El QR verifica** una carta que ya se tiene (`/verificar-carta/<REF>`: estado, estudiante, identificación enmascarada, programa, nivel, modalidad y fecha; no descarga).
  - **La identificación busca y descarga** (`/consultar-carta`). Las dos páginas se enlazan entre sí.
- **Consulta pública por identificación** (requerimiento funcional: la empresa no necesita cuenta).
  - **Página:** `/consultar-carta`, pública y fuera del armazón. Pide un solo dato: el número de identificación.
  - **API:** `POST /api/v1/cartas-presentacion/publica/consultar` con `{ documento }`. La cédula va en el cuerpo, nunca en la URL ni en el historial del navegador.
  - **Normalización:** quita espacios y puntos y exige 4–20 letras o dígitos, por lo que lo demás se rechaza con 400 y un mensaje neutro. La coincidencia es **exacta** (`usuarios.documento`, consulta parametrizada); `12345` no encuentra `123456789`.
  - **Resultado:** solo cartas **vigentes**, que pueden ser varias (genérica, a empresa, por periodo), de la más reciente a la más antigua. De cada una: estado, estudiante, programa, nivel, modalidad, fecha de expedición, destinatario, referencia y un token de descarga.
  - **Nada interno:** nunca reemplazadas ni anuladas, hash, autor, historial, expediente ni correo.
  - **Sin resultado** —estudiante inexistente, sin carta, o solo con cartas anuladas o reemplazadas— la respuesta es siempre la misma: «No encontramos una carta de presentación vigente asociada a este número de identificación.».
- **Descarga pública:** `GET /api/v1/cartas-presentacion/publica/descargar?token=…`.
  - **Token** (`application/services/token-carta-publica.ts`): HMAC-SHA256 con clave derivada exclusiva (`sipra:cartas-publicas:v1`), el mismo patrón de los enlaces firmados de documentos. Contiene solo el id interno de la carta (UUID aleatorio) y el vencimiento, en 10 minutos y formato opaco. Cambiar el id o el vencimiento invalida la firma.
  - **Validación al descargar:** firma, vencimiento y que la carta **siga vigente**; si se anuló o reemplazó entre la consulta y la descarga, responde 410 «La carta consultada ya no se encuentra vigente.».
  - **Archivo:** entrega el PDF **histórico** con su SHA-256 verificado, nunca uno regenerado.
  - La descarga interna (`/cartas-presentacion/:id/pdf`) sigue exigiendo sesión; el UUID de una carta no sirve como token.
- **Límite de solicitudes** (`infrastructure/seguridad/limitador-publico.service.ts`). SIPRA no tenía throttling; este es el único mecanismo, aplicado por IP (`trustProxy`):
  - consulta: 10 por minuto y 60 por hora;
  - **pausa adaptativa:** 8 consultas sin resultado o inválidas en 15 minutos dejan la IP en pausa 15 minutos, sin CAPTCHA (SIPRA no tiene uno y no se agregó un proveedor externo);
  - descarga: 30 por minuto; verificación por referencia: 60 por minuto;
  - respuesta 429: «Demasiadas consultas desde esta conexión…».
- **Auditoría y métricas (minimización).**
  - **`carta_consultada_publicamente`**, solo si se encontró carta: referencias mostradas, id interno del estudiante e IP. **Nunca** la identificación consultada.
  - **`carta_descargada_publicamente`:** referencia e IP.
  - **Consultas sin resultado:** no se auditan; solo cuentan en la métrica `sipra_cartas_publicas_total{operacion, resultado}`, sin PII.
- **Pruebas.**
  - **API:** `carta-presentacion-digital.spec.ts`, ahora 56 pruebas.
    - **Consulta:** vigente; exacta y no parcial; sin carta, inexistente, solo anulada o solo reemplazada con el mismo mensaje; genérica y a empresa descargables; inyección y entradas inválidas rechazadas; auditoría sin cédula.
    - **Token:** válido, vencido, alterado (id o vencimiento), otro secreto, UUID directo, carta anulada o reemplazada tras emitirlo, PDF alterado.
    - **Limitador:** 10 por minuto, pausa tras 8 fallidas, descarga y verificación.
    - **Robustez:** el calentamiento del lector pdf.js y ZXing pasó a `beforeAll`, porque con el equipo cargado el primer test agotaba sus 60 s.
    - **Rutas:** las dos rutas públicas nuevas quedaron en la lista blanca de `autorizacion-rutas.spec.ts`.
  - **Web:** `pruebas/consulta-carta-publica.spec.ts`; suite 581/581.
  - **Navegador real, sin sesión y con perfil limpio (equivalente a incógnito):**
    - Se emitió una carta sintética **nueva** con `URL_PUBLICA_WEB` apuntando a la IP LAN del PC. El QR **leído del PDF** codifica `http://<IP>:4203/verificar-carta/<REF>`.
    - Esa URL, abierta por la IP LAN con agente y táctil de móvil a 390 px, muestra «Carta válida · vigente».
    - **`/consultar-carta` a 390 px:** cédula parcial → mensaje genérico; cédula con puntos y espacios → solo la vigente, sin datos internos y sin desborde; **descarga real del PDF, idéntico por SHA-256**.
    - **Carta anulada después de la consulta** → «ya no se encuentra vigente».
    - **Por la API:** inexistente con el mismo mensaje, inyección 400, UUID como token 403, descarga interna sin sesión 401, cédula por GET 404 y ráfaga → 429.
    - **Arctic Light** en escritorio.
- **Riesgos.**
  - **Enumeración:** la cédula es el único dato, por requerimiento. La mitigan el límite por IP, la pausa adaptativa, las respuestas indistinguibles y la exposición mínima, pero no la eliminan.
  - **Límite por instancia:** está en memoria, así que con varias instancias de Cloud Run el cupo se multiplica. En pre/prod debe complementarse con una regla de **Cloud Armor** sobre `/api/v1/cartas-presentacion/publica/*` y `/api/v1/verificacion-cartas/*`, o moverse a un almacén compartido.
  - **Sin CAPTCHA.**
  - **Celular físico:** el escaneo con un teléfono real queda **pendiente de configuración** en cada ambiente (`URL_PUBLICA_WEB`, `ng serve --host 0.0.0.0` y firewall en local; dominio https en pre/prod).
- **Capturas:** `docs/assets/carta-presentacion/`: `consulta-publica-movil.webp`, `consulta-publica-light.webp` y `verificacion-qr-lan-movil.webp`.

### 0.46.0 — 18 de noviembre de 2026

**Carta de presentación digital del estudiante.** SIPRA genera la carta institucional en PDF: no la redacta el estudiante, se puede verificar y no se edita. Se integra en el Paso 1 de «Registro FUR y cartas» (sin módulo nuevo) y **reutiliza** la carta existente (tabla `cartas_presentacion`, ventana `CARTA_PRESENTACION`, auditoría, pdfkit y almacenamiento), extendiéndola.

- **Fuentes.** Tres cartas institucionales vigentes aportadas por el usuario: Monitoría y Pasantía (PDF A4) y Contrato de aprendizaje (plantilla DOCX), firmadas por la Coordinación de Desarrollo Profesional (Dirección de Operaciones).
  - Se usaron solo para la estructura, la redacción y el diseño. Sus datos personales **no** entraron al repositorio: pruebas y capturas usan datos sintéticos.
  - Del DOCX se tomaron dos recursos institucionales: el **membrete** CUN (curvas y pie, reducido a 34 KB) y el **logo** CUN.
  - La **firma manuscrita** personal **no** se incorporó.
- **Redacción** (`domain/services/carta-presentacion.plantilla.ts`, única fuente; sin `if/else` de párrafos en Angular).
  - **Estructura de las cartas:** encabezado institucional, fecha, «SEÑORES:» + destinatario, saludo, presentación con modalidad y vigencia, programa y nivel, salud y seguro estudiantil, ARL, extensión, verificación por `practicas@cun.edu.co`, despedida y firmante.
  - **Destinatario genérico único:** «A QUIEN CORRESPONDA» (las cartas alternaban con «A QUIEN INTERESE»).
  - **Vigencia por modalidad:**
    - Monitoría: «duración mínima de un mes y máxima de dos meses…».
    - Pasantía: «…de un mes y máxima de tres meses…».
    - Contrato de aprendizaje: «a partir de la firma del contrato».
    - Las demás modalidades del catálogo derivan la vigencia de su duración mínima y máxima, o «la duración establecida para la modalidad», sin inventar plazos.
  - **Programa y nivel** salen de SINU (`programaNombre` y ciclo → TÉCNICO, TECNOLÓGICO o PROFESIONAL). El tipo de documento sale de SINU cuando lo entrega; si no, «documento de identidad».
  - **Correcciones** respecto de las fuentes: «esta carta», «de acuerdo con el Decreto…», singular del estudiante.
- **ARL dinámica** (ya no es un párrafo fijo).
  - **Empresa:** «La empresa deberá afiliar al estudiante ante la Administradora de Riesgos Laborales (ARL), de acuerdo con el Decreto 055 de 2015.».
  - **CUN:** «La afiliación… estará a cargo de la Corporación Unificada Nacional de Educación Superior – CUN…»; nunca dice que la empresa afilia.
  - **Carta genérica sin práctica:** «…se definirá al formalizar el registro de la práctica…»; no se infiere el responsable desde la modalidad.
  - **Práctica sin responsable de ARL:** bloqueo «Falta definir quién asume la afiliación a ARL.».
  - Los textos para CUN y para la carta genérica no estaban en las fuentes: quedan **pendientes de ratificación institucional**.
- **Flujo** (`sipra-carta-presentacion`).
  - El usuario elige el periodo (y el personal, el documento del estudiante) y luego para qué carta: la genérica con una modalidad ofertada en el periodo, o una ligada a su práctica (a la organización vinculada o «A QUIEN CORRESPONDA»).
  - La vista previa del servidor muestra destinatario, estudiante, documento, programa, nivel, modalidad, responsable de ARL, el texto principal, los bloqueos y las advertencias. Después vienen la confirmación («Se generará una carta institucional con estos datos…»), el resultado (fecha, referencia, destinatario, Descargar PDF y Verificar) y el historial compacto.
  - **Nada se digita:** nombre, documento, programa y nivel vienen de SIPRA/SINU. La organización es la **vinculada** a la práctica: la relación con la empresa habilitada o el nombre del FUR. Se retiró el campo libre de «organización».
- **Generación del PDF** (`CartaPdfAdapter`, pdfkit en el servidor; sin capturas del navegador ni servicios externos).
  - Una página A4 con membrete, logo y encabezado. El tamaño del cuerpo se ajusta (11 → 9 pt) para caber.
  - El pie integra «REF: XXXXX-XXXXX», un QR discreto, «Verifica esta carta en SIPRA» y el correo. Ya no queda la referencia sola en una segunda página, como en las cartas fuente.
  - El PDF institucional no cambia con el tema de la aplicación.
- **Firmante.** Es configuración institucional, no código ni CMS:
  - `CARTA_FIRMANTE_NOMBRE`, `CARTA_FIRMANTE_CARGO` (por defecto «Coordinador de Desarrollo Profesional») y `CARTA_FIRMANTE_DEPENDENCIA` (por defecto «Dirección de Operaciones»).
  - `CARTA_FIRMA_IMAGEN`: ruta de una firma **aprobada**, opcional.
  - Sin nombre configurado, la carta sale con el cargo y el personal ve un aviso. Ningún nombre ni firma personal está en el repositorio.
- **Referencia y QR.**
  - **Referencia:** se genera en el backend con `crypto.randomInt`. Son 10 símbolos sin ambiguos (≈ 8·10¹⁴ combinaciones), es única por índice y nunca se reutiliza; el identificador interno sigue siendo el UUID.
  - **QR:** se genera con ZXing (escritor WASM local, ya en el proyecto) y apunta **solo** a `URL_PUBLICA_WEB/verificar-carta/<REF>` (https obligatorio en pre/prod; si falta, el primer origen de CORS).
- **Verificación pública.**
  - **API:** `GET /api/v1/verificacion-cartas/:referencia` (`@Publico`, registrada en la lista blanca de rutas públicas).
  - **Web:** `/verificar-carta/:referencia`, fuera del armazón y sin sesión.
  - Muestra solo estado, estudiante, identificación enmascarada (cuatro últimos dígitos), programa, nivel, modalidad y fecha de expedición, siempre desde el snapshot. Una referencia inexistente o inválida da «Carta no encontrada».
- **Snapshot, inmutabilidad y versionado** (migración `1756000024000-CartaPresentacionDigital`).
  - **Columnas nuevas:** `referencia` (única), `estado` (vigente, reemplazada o anulada), `reemplazada_por`, `ruta_archivo`, `pdf_sha256`, `snapshot`, `modalidad`, `anulada_en` y `motivo_anulacion`.
  - **Restricciones:** estados coherentes, y una carta digital completa o ninguna de esas columnas. Tras la QA se corrigió que `pdf_sha256` nulo no pasara el CHECK.
  - **Disparador en el motor:** una carta emitida no cambia su referencia, snapshot, archivo, hash, contenido, estudiante ni fecha, y no se borra. Su estado solo pasa de vigente a reemplazada o anulada.
  - **Archivo:** el PDF emitido se guarda en el almacenamiento existente (`cartas-presentacion/<estudiante>/<uuid>.pdf`) con su SHA-256. La descarga entrega **ese** archivo y se bloquea si el hash no coincide.
  - **Versionado:** una carta nueva del mismo estudiante, periodo, destinatario y práctica **reemplaza** a la vigente en una transacción (con un bloqueo por estudiante). La anterior conserva su PDF y su snapshot.
  - **Anulación:** coordinación y analista anulan con motivo.
  - **Cartas históricas** (sin referencia): siguen consultables y se reimprimen desde su contenido.
- **Permisos** (G1 respetado).
  - **Emiten:** el estudiante (la suya, en la ventana del periodo), y docente facilitador, auxiliar, coordinación y analista (en su alcance por escuela o asignación, sin depender de la ventana, que es la regla existente).
  - **Administración:** solo consulta.
  - **Dirección:** no entra a cartas (matriz G1).
  - El backend valida actor, estudiante, práctica, alcance, ventana y datos.
- **Auditoría.**
  - `carta_presentacion_generada` registra: actor, estudiante, práctica, referencia, modalidad, destinatario, responsable de ARL, fecha, `pdfSha256` y cartas reemplazadas.
  - `carta_descargada` registra cada descarga, y `carta_anulada` va con su motivo.
- **Configuración nueva:** `URL_PUBLICA_WEB`, `CARTA_FIRMANTE_*` y `CARTA_FIRMA_IMAGEN` (en `.env.example`). Los recursos del PDF se copian al build (`nest-cli.json`).
- **Pruebas.**
  - **API:**
    - `test/carta-presentacion-digital.spec.ts` (43): las tres modalidades con textos distintos, el resto del catálogo, destinatario genérico o de empresa, ARL (empresa, CUN o sin definir; nunca CUN con «la empresa deberá afiliar»), fecha colombiana, referencia, enmascarado y nombre de archivo seguro.
    - Además, el PDF real: una página, textos, tres imágenes y el **QR leído del PDF rasterizado**. Y el flujo completo: vista previa sin escrituras, bloqueos, ventana, SINU, organización por relación, inmutabilidad, integridad del archivo, versionado con snapshot y PDF intactos, verificación, anulación, permisos, alcance y auditoría.
    - Se actualizaron `avance-y-carta`, `reportes-sgp`, `periodo-cargue-estudiante` (orden de migraciones) y `autorizacion-rutas` (ruta pública nueva).
    - Suite completa: 117 suites, 3.210/3.210. Aislamiento: 10/10.
  - **PostgreSQL desechable:** `npm run test:pg:carta` (16/16): emisión con reemplazo, inmutabilidad, no borrado, unicidad, restricciones, doble anulación y seis emisiones simultáneas con una sola vigente.
  - **`verificar:migraciones`:** la 24 baja y vuelve a subir limpia.
    - **Deuda previa (desde G1):** la fase de reversión de la herramienta asume que la 20 es la última. La 22 se niega por diseño a revertirse con director o analista sembrados, por lo que dos comprobaciones heredadas fallan. No se relajó la protección.
  - **Web:** `pruebas/carta-presentacion.spec.ts`; suite 572/572. Lint con 0 advertencias, build de API y web, y `verificar:secretos` limpio.
  - **Navegador** (sipra_dev, datos sintéticos): todas las comprobaciones en verde.
    - **Estudiante, Signal Dark:** monitoría genérica, vista previa, confirmación, emisión, historial y descarga idéntica.
    - **Verificación pública:** válida, inexistente, reemplazada y anulada.
    - **Estudiante con empresa, Arctic Light:** destinatario y ARL «la empresa»; ventana cerrada, bloqueada también en la API.
    - **Móvil 390:** contrato de aprendizaje sin desbordes.
    - **Coordinación:** emite por documento, reemplaza y anula.
    - **Permisos:** administración consulta y no emite; dirección 403; un estudiante no ve la carta de otro.
  - **QA visual:** los tres PDF rasterizados y revisados.
- **Migración aplicada en `sipra_dev`.** Se emitieron cartas sintéticas para tres estudiantes de prueba.
- **Evidencia:** `docs/assets/carta-presentacion/` (capturas de interfaz y verificación, y los PDF de monitoría, pasantía y contrato de aprendizaje).
- **Riesgos y pendientes.**
  - **Ratificación institucional pendiente:** la redacción de ARL «CUN» y «por definir», y el uso del membrete.
  - **Firmante sin nombre** hasta configurarlo, y firma aprobada no cargada.
  - **Sin límite de peticiones** en la verificación pública; el espacio de referencias hace inviable enumerarlas.
  - **Tipo de documento:** sale de SINU; si no viene, «documento de identidad».

### 0.45.0 — 18 de noviembre de 2026

**Armazón y navegación (ajuste de UX posterior a G6, para todos los perfiles).** Cambio solo de frontend: no hay cambios en el backend, en las rutas, en los endpoints ni en los permisos de G1–G6.

- **Antes.**
  - Un rail de 64 px que se abría al pasar el puntero, con ~21 entradas planas: navegación, análisis, cuatro mesas de motores, administración y soporte mezclados.
  - Al pie, el control de tema y la cuenta, que quedaba cortada.
  - En móvil, una barra inferior con las cinco primeras entradas.
- **Configuración central** (`layout/navegacion.ts`).
  - Grupos `NavGroup { id, etiqueta, items }` y entradas `NavItem { ruta, etiqueta, icono, roles, rutasActivas? }`, filtrados por el rol de la sesión con `tieneRol`; los grupos vacíos no se muestran.
  - Los roles de cada entrada son **exactamente** los del `rolGuard` de su ruta; una prueba lo verifica para cada perfil leyendo `app.routes.ts`. La API sigue siendo la autoridad.
  - Mismo orden para todos los perfiles.
- **Grupos.** Títulos discretos (11 px, mayúsculas, color tenue):
  - **Principal:** Inicio.
  - **Operación:** Prácticas, Registrar mi práctica (estudiante), Solicitud de ARL, Registro FUR y cartas, Cumplimiento, Empresas, Bolsa de empleo.
  - **Análisis:** Reportes, Costos de IA, Vistas SINU (nombre conservado).
  - **Validación:** Validación documental.
  - **Gestión:** periodos, usuarios y Auditoría, ya no después de Soporte.
  - **Soporte:** PQRS y Ayuda.
- **Validación documental, punto único.** EPS, Actas, RUT y Cámara salen del primer nivel, pero sus rutas históricas (`/eps`, `/actas`, `/mesa-rut`, `/mesa-camara`) se conservan.
  - Se alcanzan desde la fila «Mesas:» de la cola de Validación documental (`sipra-vd-mesas`), que muestra solo las mesas que el rol puede abrir (docente: RUT y Cámara; auxiliar: EPS y Actas).
  - Estando en una mesa o en un expediente, «Validación documental» aparece activa (`rutasActivas`).
- **Barra lateral = solo navegación.** Ya no lleva tema, avatar, nombre ni salida.
  - Logo fijo (56 px) y área de navegación con scroll propio.
  - Entradas de ~40 px.
  - Estado activo: fondo de selección, texto e icono con contraste y una barra de acento de 3 px, sin brillo.
  - Se puede **contraer** a iconos (264 → 68 px) desde la barra superior, con tooltip al pasar el puntero y al enfocar. El estado se recuerda en el navegador (`sipra.menu.colapsado`, con try/catch).
- **Barra superior global** (sticky, 56 px). A la izquierda, el botón de contraer (☰ en móvil) y el título de la vista; a la derecha, el **tema** y la **cuenta**.
  - **Tema:** `sipra-control-tema` (TemaService sin cambios, sin recargar). Es un switch accesible con texto «Claro»/«Oscuro»; en pantallas angostas es un icono con tooltip.
  - **Cuenta:** avatar con iniciales, nombre y rol truncables con su texto completo en `title`. El panel muestra nombre, rol, correo y «Cerrar sesión», la única acción existente.
- **Responsive.**
  - **≥ 1024 px:** barra lateral.
  - **< 1024 px (tablet y móvil):** la navegación es un cajón `<dialog>` que se abre con ☰. Se cierra al navegar o con Esc y devuelve el foco. Se retiró la barra inferior.
  - Validación documental descuenta la barra superior en sus altos (`--alto-barra`). Su navegación de mesas va en un componente propio para respetar el presupuesto de estilos.
- **Iconos.** Dos símbolos nuevos en el sprite existente (auditoría y costos), para no repetir iconos; no hay dependencias nuevas.
- **Corrección asociada.** Inicio pedía el tablero de cumplimiento a cualquier perfil interno, y el auxiliar recibía 403. Ahora solo lo pide con los roles de `GET /cumplimiento/tablero`.
- **Pruebas.**
  - **Web:** `pruebas/shell-navegacion.spec.ts`, con la matriz perfil → enlace → `rolGuard`, grupos, orden, grupos vacíos, perfiles, mesas, ruta hija activa, contraída, cajón, foco y tema/cuenta en la barra superior. Se actualizaron `kit-v3-controles`, `cargue-estudiante-g2` y `vd-scroll`. Suite 559/559 con typecheck; lint con 0 advertencias, build web dentro del presupuesto y `verificar:secretos` limpio.
  - **Navegador real** (administrador, director, coordinador, analista, docente, auxiliar y estudiante): todas las comprobaciones en verde.
    - **Por perfil:** menú esperado y en orden, sin grupos vacíos ni mesas en primer nivel, y cada enlace visible abre su ruta y queda activo sin ningún 403 de la API.
    - **Barra superior:** tema sin recargar; cuenta con correo, sin recortes; cierre de sesión.
    - **Barra contraída:** tooltip con teclado y estado recordado.
    - **Mesas:** las cuatro desde Validación documental, con la entrada padre activa.
    - **Anchos:** 1440, 1366 y 1024 sin desborde, con logo y barra superior fijos; 768 y 390 con cajón, Esc y retorno del foco.
- **Capturas:** `docs/assets/shell-nav/`.

### 0.44.1 — 18 de noviembre de 2026

**Gestión de periodos · filtro por año** (ajuste solo de frontend; sin backend, sin endpoints nuevos ni consultas extra).
- **Ubicación.** Columna izquierda, debajo de «+ Crear periodo» y sobre la lista: etiqueta «Año» y un select compacto. La estructura maestro/detalle no cambia; el filtro y la lista comparten la columna fija en escritorio.
- **Opciones.**
  - Se construyen a partir de los periodos ya cargados: «Todos los años» y luego los años, del más reciente al más antiguo. No hay años fijos.
  - El año sale de `fechaInicio` (año UTC de la fecha ISO, que es el día calendario que entrega la API), **nunca del código**. Así, «2026D» (19 oct 2026 – 26 feb 2027) es de 2026 y «27V01» (1 ene 2027) es de 2027, sin corrimiento por la zona horaria de Bogotá.
- **Valor inicial.** El año actual si tiene periodos; si no, el más reciente.
- **Filtrado.** Solo afecta a la lista. El detalle nunca muestra un periodo oculto por el filtro:
  - Al cambiar de año se conserva la selección si sigue visible; si no, se elige el periodo de inicio más reciente del año.
  - Si un año no tiene periodos: «No hay períodos registrados para este año.», y «+ Crear periodo» sigue disponible.
- **Crear.** Si el periodo nuevo es de otro año, el filtro pasa a ese año y el periodo queda seleccionado.
- **Sin cambios** en permisos (administración y dirección), edición, ventanas, modalidades, cargue ni sincronización.
- **Accesibilidad y diseño.** Label asociado, teclado y foco visible; solo tokens actuales. En móvil, el select ocupa el ancho disponible sin desbordes.
- **Pruebas.**
  - Web: `pruebas/periodos-anio.spec.ts` cubre los 10 casos pedidos más fecha simple y zona horaria; suite 537/537. Lint con 0 advertencias, build web y `verificar:secretos` limpio.
  - Navegador (sipra_dev), todas las comprobaciones en verde: opciones dinámicas, 2026 por defecto, 2026D en 2026, 2027, «Todos», cambio de selección, foco, crear «25QA1» (periodo sintético de 2025 creado desde la interfaz, que lleva el filtro a 2025), director en claro y 390 px.
  - El estado vacío no se puede alcanzar con datos reales (los años salen de periodos existentes); está cubierto por las pruebas unitarias.
- **Capturas:** `docs/assets/periodos-anio/`.

### 0.44.0 — 18 de noviembre de 2026

**Gobierno operativo · G6: Distribución homogénea de estudiantes por docente facilitador.** Requerimiento institucional: «Los estudiantes deben distribuirse homogéneamente entre los docentes facilitadores». La distribución la hacen solo **coordinación y analista**. Administración, dirección, docente, auxiliar y estudiante reciben 403 y no ven la acción. Siempre es sobre **un periodo**, se previsualiza antes de aplicar, es determinística, auditable y segura frente a concurrencia, y **nunca mueve asignaciones existentes**. En la interfaz se dice «Docente facilitador»; internamente sigue siendo `tutor`.

- **Universo elegible.** Prácticas del periodo elegido, **sin docente** (`tutor_id IS NULL`) y **no terminales**: quedan fuera `certificada`, `cancelada`, `anulada` y `reprobada` (`ESTADOS_TERMINALES_PRACTICA`). Inscrito y En práctica sí reciben docente. El universo se acota al alcance del actor: con escuelas, solo las suyas; sin escuelas (Área de Prácticas), todas. Opcionalmente se elige **una escuela** de forma explícita; nunca se infiere de los filtros del listado.
- **Docentes elegibles.** Rol `tutor`, **activo**, permiso de **escritura** y **al menos una escuela** en su alcance. Para el docente, alcance vacío **no es institucional**: significa «solo sus asignados» (G1/G4), así que no recibe estudiantes automáticamente. Una práctica solo va a un docente cuyo alcance incluye su escuela. Los excluidos (inhabilitado, solo consulta, sin escuelas) se listan con el motivo.
- **Algoritmo** (`domain/services/distribucion-docentes.domain-service.ts`, dominio puro y sin SQL).
  - **(1) Voraz «menos cargado primero».**
    - Las prácticas se ordenan por (escuela, programa, estudiante, id).
    - La carga inicial de cada docente es la que **ya tiene en el mismo periodo** (prácticas no terminales) dentro de las escuelas de su alcance; las asignaciones de otros periodos no cuentan.
    - Los empates se resuelven por nombre normalizado (sin tildes ni mayúsculas) y luego por id.
  - **(2) Mejora hasta el óptimo (semi-matching).** Mientras exista un camino de reasignación, solo con prácticas **nuevas** y respetando el alcance, desde un docente con carga L hasta otro con ≤ L−2, se mueve una práctica por tramo.
    - Cada movimiento reduce estrictamente la suma de cuadrados, así que el proceso termina.
    - Cuando no queda ningún camino, el reparto es óptimo para la carga máxima y la dispersión.
    - Resultado: diferencia ≤ 1 cuando las restricciones lo permiten (100 / 6 → 17, 17, 17, 17, 16, 16), también con docentes de varias escuelas, donde el voraz solo no lo lograba.
    - Si las escuelas no lo permiten (por ejemplo, una escuela con mucha demanda y pocos docentes), el resultado es el mejor posible y no se fuerzan estudiantes fuera de alcance.
  - **Prácticas sin ningún docente elegible:** se informan como «No asignables» por escuela, con el motivo «No hay docentes activos con alcance compatible.».
  - **Determinismo:** mismos datos, mismo resultado, sin importar el orden de entrada; no hay azar.
- **Vista previa** (`GET /api/v1/practicas/distribucion-docentes?periodo=…&escuela=…`). **No escribe.**
  - Devuelve el periodo (y si está activo), las escuelas, los pendientes, los asignables, los sin docente compatible y, por docente: escuelas, actual, nuevos y final.
  - Incluye también los no asignables, los docentes excluidos, `puedeAplicar` con su motivo y una **huella**: el SHA-256 del texto canónico de prácticas pendientes, docentes (estado, permiso y alcance) y cargas.
- **Aplicación** (`POST /api/v1/practicas/distribucion-docentes` con `{ periodoAcademico, escuelaId?, huella }`).
  - Recalcula con datos frescos. Si la huella cambió, responde **409** «Las asignaciones cambiaron desde la vista previa. Genera una nueva distribución.».
  - Escribe en **una transacción** (`DistribucionDocentesPgAdapter`):
    - bloquea las prácticas del lote en orden de id (`FOR UPDATE`, siempre el mismo orden, sin interbloqueos);
    - ejecuta `UPDATE … WHERE tutor_id IS NULL AND estado no terminal` para todo el lote, y si no se actualizaron **todas** las filas revierte todo (409);
    - inserta la auditoría y la bitácora en bloques de 500.
  - Todo o nada: los «no asignables» conocidos desde la vista previa quedan fuera del lote y no impiden aplicar el resto.
  - **Periodo inactivo:** la vista previa se permite como consulta, pero la aplicación se rechaza (400). Es la opción conservadora: no había una regla previa.
  - **Rendimiento:** dos lecturas agregadas (pendientes del periodo y cargas `GROUP BY tutor_id, escuela_id`), sin N+1.
- **Asignaciones existentes y rebalanceo.** Nunca se mueven. No hay rebalanceo automático; si se necesita, será una acción separada y explícita.
- **Asignación manual endurecida** (`PATCH /practicas/:id/tutor`).
  - Solo coordinación y analista; administración ya no.
  - El usuario debe existir, ser docente facilitador, estar activo, tener permiso de escritura y la escuela de la práctica en su alcance.
  - No se asigna a prácticas terminales.
  - **Reemplazar** un docente ya asignado exige justificación (mínimo 10 caracteres).
  - Queda auditada (`tutor_asignado`, método `manual`, de → a) y con una nota en la bitácora.
- **Auditoría e historial.**
  - El evento de lote `distribucion_docentes_aplicada` registra: actor, rol, periodo, escuelas, asignados, docentes, no asignables, huella, `loteId`, carga final por docente y fecha.
  - Hay un evento `tutor_asignado` por práctica (práctica, docente, método `automatico`, `loteId`, periodo).
  - La bitácora de cada práctica registra, por ejemplo: «Docente facilitador asignado: Laura Gómez. Distribución automática del periodo 2026C, por Analista de prácticas (Nombre).».
  - No hubo migración: el enumerado de acciones es de código.
- **Frontend.**
  - El botón «Distribuir estudiantes» está en la cabecera de **Prácticas**, solo para coordinación y analista. No hay módulo nuevo ni cambios en Gestión de usuarios.
  - El panel lateral (`sipra-distribucion-docentes`, OnPush, `<dialog>` nativo) permite elegir:
    - el **periodo** (obligatorio, sin opción «Todos»; marca los inactivos; por defecto el del filtro o el vigente);
    - el alcance: «Todas las escuelas de mi alcance» o «Una escuela».
  - Cambiar el periodo o el alcance descarta la vista previa.
  - La vista previa muestra cifras compactas (Pendientes, Docentes, Asignables, Sin docente compatible), una tabla compacta (Docente, Escuela(s), Actual, Nuevos, Final), los no asignables por escuela y los docentes que no reciben, con el motivo.
  - **Confirmación** en un diálogo aparte: «Se asignarán X estudiantes a Y docentes facilitadores. Las asignaciones existentes no serán modificadas.».
  - Ante un 409, la vista se descarta y se pide generar una nueva.
  - **Éxito:** «Distribución completada» con Asignados, Docentes y Sin docente compatible; luego se recarga el listado.
  - En móvil, el panel ocupa el ancho completo, las cifras van en 2 columnas y la tabla oculta la columna de escuelas.
- **Contador de G4.** No se integró en Gestión de usuarios: la carga por docente se ve en la vista previa (columna «Actual» por periodo). Acoplar G4 a un agregado por periodo no aportaba más.
- **Pruebas.**
  - **API:**
    - `test/distribucion-docentes-g6.spec.ts` (52): algoritmo (1/1, 10/2, 11/2, 100/6, carga previa, docente inactivo, escuelas incompatibles, multiescuela, sin docente elegible, determinismo con permutaciones, desempate, 10.000 prácticas en ~60 ms), permisos, periodo, vista previa sin escrituras, terminales, periodo inactivo, 409 por vista obsoleta, doble aplicación, carrera tras la huella, alcance, auditoría, asignación manual y el DTO del periodo.
    - Rutas: bloque G6 en `autorizacion-rutas.spec.ts`.
    - Suite completa: 116 suites, 3.170/3.170. Aislamiento: 10/10.
  - **PostgreSQL real** (`npm run test:pg:distribucion`, base desechable, 20/20):
    - lecturas agregadas;
    - aplicación atómica con auditoría y bitácora;
    - lote obsoleto sin ninguna escritura;
    - 8 rondas de lotes solapados en orden inverso, con un ganador, sin doble asignación ni interbloqueos;
    - dos coordinadores con la misma vista previa: uno aplica y el otro recibe 409;
    - 3.000 prácticas: vista previa ~0,1 s, aplicación ~1–2 s, diferencia ≤ 1.
  - **Web:** `pruebas/distribucion-docentes-g6.spec.ts`; suite 523/523. Lint con 0 advertencias, build de API y web, y `verificar:secretos` limpio.
  - **Navegador real** (API 3101 → `sipra_dev`, web 4203): todas las comprobaciones pasaron.
    - **Administración y dirección:** sin botón; 403 en la API.
    - **Docente:** 403.
    - **Coordinación de ESC-ING:** 403 sobre ESC-NEG y universo solo ESC-ING.
    - **Periodo inactivo:** solo consulta.
    - **Vista previa sin escrituras:** 24 pendientes, 21 asignables y 3 no asignables de ESC-SOC; docentes inhabilitado y de solo consulta excluidos con su motivo.
    - **Caso con restricciones:** 9/9/4/4, el óptimo posible: ESC-ING solo la cubren dos docentes.
    - **Caso balanceado (11 de ESC-ING):** 6/5.
    - **Confirmación y vista obsoleta:** confirmación con foco en Cancelar; asignación manual intermedia → 409 en la interfaz sin escrituras.
    - **Analista (claro):** aplica 20 → «Distribución completada»; la asignación manual no se movió.
    - **Historial y móvil:** nota de historial en el expediente; móvil 390 px sin desbordes.
  - **Datos sintéticos «QA G6» en `sipra_dev`:**
    - periodos `26G06` (activo), `26G07` (inactivo) y `26G08` (balanceado);
    - docentes «Docente QA G6 Multiescuela» (ESC-ING y ESC-NEG) y «Docente QA G6 Inhabilitado»;
    - 43 estudiantes «Estudiante QA G6 NN» con sus prácticas, algunas ya distribuidas por la QA.
  - Base desechable `sipra_pg_g6` en el PostgreSQL local de pruebas. `sipra_reportes_1000` no se tocó.
- **Capturas:** `docs/assets/g6/`.
- **Riesgos y pendientes.**
  - **Sincronización de docentes desde SINU:** sigue reasignando según SINU (y permitida a administración). Es otro mecanismo, previo a G6, y puede cambiar asignaciones hechas por la distribución si el periodo tiene la sincronización habilitada; hay que definir cuál manda.
  - **Rebalanceo explícito:** no existe (fuera de G6).
  - **Contador por docente en Gestión de usuarios:** no se incluyó.

### 0.43.0 — 18 de noviembre de 2026

**Gobierno operativo · G5: Gobierno y modificación controlada de prácticas.** Una práctica registrada solo la modifican **coordinación y analista** (`puedeModificarPractica`), con justificación y auditoría. **Administración y dirección NO modifican prácticas**: ven el expediente, pero no tienen botones y la API les responde 403. Tampoco modifican docente facilitador, auxiliar, extensión, empresa ni estudiante. El estudiante ya no edita la vacante después del registro.
- **Rutas (API).**
  - `PATCH /practicas/:id/datos`: edición única posterior al registro.
  - `PATCH /practicas/:id/estado-operativo`: cambio de estado operativo.
  - Ambas tienen `@Roles(COORDINADOR, ANALISTA)` y una validación de alcance (`exigirVisible`).
  - Se retiraron `PATCH :id/vacante` y `PATCH :id/datos-gobernantes`.
  - El `PATCH :id/estado` técnico se conserva solo para coordinación y analista; la interfaz ya no lo usa.
  - `GET /practicas/:id` proyecta `gobierno` con: estado operativo y su etiqueta, versión (`actualizadaEn`), `puedeModificar`, destinos con disponibilidad y motivo, y pendientes.
- **Campos modificables (lista cerrada).** Modalidad, área, cargo, remuneración, salario, responsable de la ARL, horario, ciudad, datos del jefe inmediato y funciones.
  - **No se editan:** fechas, periodo, empresa, estado, nota ni horas. Las fechas y el periodo dependen de la oferta del periodo; la empresa altera la comparación RUT/Cámara/acta.
  - Pasar a «no remunerada» limpia el salario.
  - Sin cambios efectivos no se guarda ni se audita nada.
- **Cambio de modalidad.** Se valida que la modalidad se oferte en el periodo y, cuando aplica, que las fechas queden dentro del periodo (`ModalidadNoOfertadaError` → 400). Se rechaza en estados finales (`CambioModalidadError`).
  - **Documentos:** se conservan con su historial; no se borra nada.
  - **Obligaciones:** se concilian con `ObligacionesDomainService.reconciliar`. Las cumplidas se conservan; las abiertas que ya no aplican pasan a `no_aplica` con su observación (el registro se mantiene); las que faltan se crean.
  - **Responsable de la ARL:** nunca se infiere de la modalidad. Si no coincide con el sugerido, o falta, queda como pendiente visible («Revisar quién asume la ARL…»).
  - **Acta de iniciación:** si hay una cargada, `alCambiarDatosDeLaPractica` recalcula la comparación (modalidad incluida) o deja constancia del cambio posterior a la decisión.
- **Estados operativos (capa sobre la máquina técnica, que se conserva).**

  | Operativo | Técnicos |
  |---|---|
  | Inscrito | inscrita, documentacion, en_validacion |
  | En práctica | activa, suspendida, finalizada |
  | Anulado | anulada, cancelada |
  | Reprobado | reprobada |
  | Cerrado | certificada |

  Coincide con `EQUIVALENCIA_SGP`.
  - **«Inscrito»:** no admite retroceso; si el registro tiene errores, se anula.
  - **«En práctica»:** recorre la cadena técnica con todas las invariantes del dominio: responsable de la ARL, compuerta ARL y bloqueos de la obligación de afiliación (Decreto 055 de 2015). Antes se hace un ensayo en seco sobre una copia, de modo que **no hay bypass de la ARL**.
  - **«Anulado»:** usa `anulada` cuando está permitido; desde `suspendida`, `cancelada`.
  - **«Reprobado»:** solo cuando la transición técnica lo permite.
  - **«Cerrado»:** usa el flujo de cierre existente (`BitacoraUseCase.cerrar`). Exige 100 % de documentos, «Evalúa tu proceso» y una calificación aprobatoria, y solo se aplica desde «En práctica». **No hay bypass del cierre.**
  - Cada destino bloqueado muestra su motivo en lenguaje operativo.
- **Auditoría e historial.**
  - Un evento `practica_modificada` registra `{ cambios: { campo: { de, a } }, obligaciones?, pendientes?, actaIniciacion? }`, y un evento `estado_operativo_cambiado` registra `{ de, a, tecnico: { de, a } }`, ambos con la justificación (mínimo 10 caracteres).
  - En la bitácora queda una nota de sistema, por ejemplo «Nombre cambió Modalidad: Pasantía → Contrato de aprendizaje.» o «Nombre cambió el estado operativo: Inscrito → Anulado. Motivo: …».
  - **Concurrencia optimista:** `actualizadaEn` distinta devuelve 409.
  - No se requirió migración: `AccionAuditada` es un enumerado de código.
- **Frontend.** El componente `sipra-practica-gobierno` (OnPush) está en «Gestión del expediente» (pestaña «Datos de la práctica»). Muestra el estado operativo, los pendientes y los botones «Editar práctica» y «Cambiar estado», solo con `gobierno.puedeModificar`; para otros perfiles muestra un aviso y no renderiza diálogos.
  - **Editor:** panel lateral `<dialog>` (520 px; ancho completo en móvil) con las secciones Práctica, Vacante, ARL y Justificación.
    - Incluye un resumen «de → a», «Guardar» deshabilitado sin cambios o con errores, y errores ligados a su campo.
    - Al cambiar la modalidad, un aviso indica que los documentos se conservan y que la ARL no cambia sola.
    - Solo envía los campos cambiados y la versión.
  - **Diálogo de estado:** muestra el estado actual, los destinos operativos (los bloqueados deshabilitados y con su motivo) y la justificación obligatoria. Anulado y Reprobado usan el botón de peligro.
  - **Foco:** foco inicial, Esc y retorno del foco.
  - **Retirado del expediente:** el editor de vacante y los botones «Pasar a …».
  - **Se mantiene:** el registro de la afiliación a ARL.
- **Pruebas.**
  - **API:**
    - `test/gobierno-practica-g5.spec.ts` (32).
    - Rutas: nuevo bloque G5 en `autorizacion-rutas.spec.ts`.
    - `mesa-actas.spec.ts` y `responsable-arl-permisos.spec.ts` se actualizaron a las reglas de G5: administración y dirección 403; el estudiante ya no edita después del registro.
    - Suite completa: 115 suites, 3.117/3.117. Aislamiento: 10/10.
  - **Web:**
    - `pruebas/gobierno-practica-g5.spec.ts`; `expediente-v3.spec.ts` se ajustó.
    - En `usuarios-g4.spec.ts` se corrigió el acceso por índice que rompía `typecheck:pruebas` (venía de 0.42.0; la lógica probada no cambia).
    - Suite: 505/505.
  - **Lint, build y secretos:** lint con 0 advertencias, build de API y web, y `verificar:secretos` limpio.
  - **Navegador real** (API 3101 → `sipra_dev`, web 4203, datos sintéticos): todas las comprobaciones pasaron.
    - **Coordinador:** editor, foco, Guardar deshabilitado, resumen, error de justificación, aviso de modalidad, guardado con el responsable de la ARL intacto, nota en la bitácora y 409 por versión vieja.
    - **Diálogo de estado:** bloqueos con su motivo.
    - **Analista:** anula.
    - **Director y administrador:** sin botones y 403 en `/datos`, `/estado-operativo` y `/estado`.
    - **Estudiante:** sin botones ni diálogos, y 403.
    - **Móvil 390 px:** sin desplazamiento horizontal y panel a ancho completo.
    - **Temas:** oscuro y claro.
  - **Datos modificados en `sipra_dev`:**
    - Se creó por la API de administración «Analista QA G5 Sintético» (`analista.qa.g5@cun.edu.co`, institucional, escritura), porque la base no tenía analista.
    - Las prácticas sintéticas `…00a3` y `…0042` quedaron modificadas y anuladas por la QA.
- **Capturas:** `docs/assets/g5/`.
- **Riesgos y pendientes.**
  - **Edición de fechas, periodo y empresa:** fuera de G5; requiere definir la regla con el Área de Prácticas.
  - **«En práctica → Anulado»:** la máquina técnica no lo permite desde `activa` (se ofrece Reprobado o cierre); cambiarlo es una decisión de negocio.
  - **Completitud documental para «En práctica»:** no la exige el dominio; se conserva el comportamiento previo.

### 0.42.0 — 17 de noviembre de 2026

**Gobierno operativo · G4: Gestión de usuarios V3.** Rediseño del módulo existente (`/gestion/usuarios`, solo administración y dirección). G4 **consume** la autorización de G1 y no la cambia: roles, matriz, capacidades y alcance siguen iguales, y el backend sigue respondiendo 403 a lo no permitido.
- **Estructura.** Cabecera breve («Administra los perfiles operativos y sus alcances dentro de SIPRA.») con «+ Nuevo usuario»; franja de cifras (usuarios activos, docentes facilitadores, analistas e inhabilitados, sobre todos los usuarios cargados); filtros compactos; tabla; e inspector lateral para crear y editar. Ya no hay formulario permanente.
- **Filtros.** Búsqueda por nombre (sin tildes), correo o documento; perfil; estado; escuela; y «Limpiar filtros». Se aplican en el cliente sobre el listado administrativo completo, sin recargar.
- **Tabla.** Usuario (con el documento), correo, perfil, alcance legible, permiso, estado (texto más señal), último acceso y un menú «⋯» accesible por teclado (`aria-haspopup`, `role="menu"`, flechas y Esc).
  - **Alcance legible:** «Institucional», el nombre corto de la escuela o «N escuelas»; para el docente, «Sus estudiantes asignados» o «Asignados + …».
  - **Acciones por fila:** solo las que el actor puede hacer (no se ofrece nada que termine en 403). Sin acciones permitidas, la fila no tiene menú.
- **Perfiles por actor (espejo de `rolesGestionablesPor`).** El administrador gestiona los siete perfiles administrativos; el director solo los operativos (coordinador, analista, auxiliar, docente facilitador y extensión). Rótulos: «Director», «Coordinador de prácticas», «Analista de prácticas» (perfil propio) y «Docente facilitador» (internamente sigue siendo `tutor`). Estudiantes (matrícula SINU) y empresas no se gestionan en este módulo.
- **Alcance (semántica del dominio, sin cambios).**
  - Administrador, director, auxiliar y extensión: siempre «Institucional», sin selector.
  - Coordinador y analista: «Institucional» o «Escuelas específicas».
  - Docente facilitador: «Sus estudiantes asignados» o «Asignados y escuelas específicas».
  - Las escuelas se eligen con casillas del catálogo institucional (antes se escribían códigos separados por comas). Solo se envían para los perfiles que las usan; en los demás no se tocan.
- **Inspector.** Es un `<dialog>` nativo lateral (460 px; ancho completo en móvil) con foco inicial en el nombre, Esc y retorno del foco.
  - **Al editar:** el correo es de solo lectura y el perfil no cambia, porque el backend no lo admite. Se muestran estado, escuelas, fecha de creación y último acceso.
  - **Permiso «Consulta / Escritura»:** con su explicación. El permiso nunca amplía el perfil.
  - **Validación:** con mensajes para quien llena el formulario (correo `@cun.edu.co`, documento y escuelas).
- **Inhabilitar y reactivar.** «Inhabilitar» abre una confirmación accesible («Inhabilitar a [nombre]»: el usuario deja de acceder y su historial se conserva), con el foco en «Cancelar». «Reactivar usuario» usa la actualización existente (`activo = true`), sin crear otro usuario. La protección propia se explica en el menú («No puedes inhabilitar tu propio usuario.»).
- **Backend (mínimo).** `GET /catalogo/escuelas` (solo lectura, cualquier sesión) mediante `CatalogoRepositoryPort.escuelas()` sobre `cat_escuela`. No hay migración ni cambios en usuarios, roles ni DTO.
- **Pendiente para G6.** La carga de estudiantes por docente facilitador no está disponible de forma limpia (requiere una consulta agregada nueva); no se implementó. El inspector queda preparado para mostrarla.
- **Pruebas.**
  - Web: `pruebas/usuarios-g4.spec.ts`; la suite web queda en 492/492.
  - API: `test/catalogo-escuelas.spec.ts`; las de usuarios, roles y rutas sin cambios.
  - Navegador real (administrador y director, datos sintéticos): 33 comprobaciones, entre ellas perfiles por actor, filtros, inspector, validación, crear, editar, inhabilitar, reactivar, protección propia, menú con teclado, móvil sin desplazamiento horizontal (390 a 1440 px) y que el director no tenga acciones sobre administradores ni directores. En la API directa, el director recibe 403 al modificar, inhabilitar o crear administradores y directores.
  - En `sipra_dev` se crearon por la propia interfaz el director sintético de las semillas (`direccion.practicas@cun.edu.co`) y un «Docente QA G4 Sintético» (`docente.qa.g4@cun.edu.co`), que quedó activo y con permiso de consulta.
- **Capturas:** `docs/assets/g4/`.

### 0.41.0 — 17 de noviembre de 2026

**Gobierno operativo · G3: aviso institucional sobre la afiliación a ARL.** Solo interfaz: no cambia el backend, el dominio, la compuerta ARL (`ck_practicas_compuerta_arl`), la sugerencia por modalidad, `responsableArlPractica` ni las solicitudes de ARL. Tampoco cambia nada de G2.
- **Finalidad.** Es informativa. El texto institucional se muestra EXACTO: «La afiliación a ARL por parte de la CUN aplica únicamente para prácticas articuladas y entidades del tercer sector». Debajo va la orientación «Revisa quién será responsable de tu afiliación antes de continuar con el registro de la práctica.». No es un error, ni un bloqueo, ni un `alert()`.
- **Sin consentimiento.** No hay casilla «Acepto», tabla, marca de tiempo ni evidencia. «Entendido» y la X solo cierran. La regla de ARL la sigue haciendo cumplir el backend.
- **Dónde aparece.** En el Formulario Único de Registro (`/registro`), en el grupo «¿Quién asume la ARL?».
  - Se abre solo la primera vez que el ESTUDIANTE llega a ese grupo: al desplazarse hasta él o al enfocar sus opciones.
  - Si el grupo ya se ve al cargar la pantalla, eso no cuenta como llegar: nunca aparece apenas se entra.
  - Una vez por instancia del formulario: es estado de interfaz, sin base de datos ni `localStorage`, de modo que un registro futuro vuelve a mostrarlo.
  - Coordinación, analista, dirección, administración, docente y auxiliar no reciben la apertura automática.
- **Reapertura.** El botón «Información sobre ARL», junto a la pregunta, abre el MISMO diálogo para cualquier perfil.
- **Accesibilidad.** Es un `<dialog>` nativo con `showModal()`, el mismo patrón de los diálogos de las Mesas:
  - `aria-modal`, con título y descripción asociados;
  - foco inicial en «Entendido» y foco atrapado (Tab y Mayús+Tab giran dentro del diálogo);
  - Esc cierra; el clic fuera no cierra, como en el resto de diálogos de SIPRA;
  - al cerrar, el foco vuelve a quien lo abrió (o al botón «Información sobre ARL» si lo abrió el desplazamiento).
  - Si el aviso se abre porque el estudiante enfocó una opción, salir del grupo no lo marca como «tocado»: el error «Selecciona quién asume la ARL.» no aparece antes de que pueda elegir. La validación normal no cambia.
- **Diseño.** V3, con tokens del sistema (Signal Dark / Arctic Light), escudo del sprite existente (`#sipra-seguridad`) y una pequeña señal ámbar. Ancho de 560 px y, en móvil, el ancho disponible con márgenes de 19 px.
- **Hallazgos del dominio.** «Articulada» ya está modelada en el catálogo de modalidades (`MATRIZ_MODALIDADES[].articulada`). «Tercer sector» NO está modelado como tipo de entidad ni de organización: solo aparece como texto en una condición de la pasantía. No se inventó ninguna clasificación ni regla automática; el aviso conserva el mensaje institucional.
- **Archivos.** `features/registro/aviso-arl.ts` (texto y regla de apertura), `aviso-arl.component.ts` (diálogo) y `registro.component.ts` (integración). El envío del FUR no cambia.
- **Pruebas.**
  - Web: `pruebas/aviso-arl-g3.spec.ts`; la suite web queda en 463/463.
  - Navegador real (CDP, con emulación de foco): no se abre al entrar; se abre al llegar; texto exacto; foco inicial; foco atrapado; Esc; foco devuelto; no se reabre solo; «Información sobre ARL» lo reabre con el teclado; coordinación sin apertura automática; sin desborde horizontal en 1440, 1366, 1024, 768 y 390 px.
  - API de registro y ARL sin cambios (55/55).
- **Capturas:** `docs/assets/g3/`.

### 0.40.0 — 17 de noviembre de 2026

**Gobierno operativo · G2: periodos académicos y control estricto del cargue documental del estudiante.**

**Estado anterior.** El plazo de cargue era el posterior de tres fechas: el «hasta» de la ventana del periodo, el fin de la práctica más `documentos.dias_subsanacion` y cada devolución más esos días. Cualquier devolución reabría el cargue de todo el expediente. Si no había periodo ni ventana, el estudiante seguía cargando (`limites.length === 0`). El controlador leía el archivo completo antes de validar. La hora de corte era el día UTC (a las 7 p. m. de Colombia ya era «mañana»). El cargue solo se podía cerrar borrando la ventana o desactivando el periodo entero.

**Regla nueva.**
- **Ventana del periodo.** Es la autoridad del cargue ordinario. Estado efectivo en el dominio: `PeriodoAcademico.estadoCargueEstudiante(ahora)` devuelve `abierto`, `aun_no_abre`, `cerrado_por_fecha`, `inhabilitado`, `periodo_inactivo` o `sin_ventana`, y `sin_periodo` cuando la práctica no tiene periodo. Fechas académicas inclusivas en día de Colombia (`diaAcademicoColombia`).
- **Habilitación manual.** `cargue_estudiante_habilitado` es independiente de `activo`: inhabilitar no borra las fechas.
- **Fechas.** `fijarVentanaCargueEstudiante` exige `inicioPeriodo ≤ desde ≤ hasta ≤ finPeriodo` y mantiene `fecha_cargue_documentos` igual a «hasta», así el cronograma no tiene dos verdades. La ventana de cargue del estudiante ya no se borra: se inhabilita.
- **Subsanación.** Por tipo y solo con la ventana cerrada por fecha (§17.2). Incluye el plazo de la bitácora, que antes se anotaba pero el cargue ignoraba.
- **Hallazgo documentado.** El «fin de la práctica + ocho días» venía de PQRS n.º 54 (§17.2, 0.13). Por instrucción de G2 deja de extender el cargue ordinario. Los ocho días de subsanación tras una devolución sí se conservan: los fija el manual del docente facilitador.

**Persistencia.** Migración 23 `CargueEstudiantePeriodo1756000023000`: `ALTER TABLE periodos_academicos ADD COLUMN cargue_estudiante_habilitado boolean NOT NULL DEFAULT true`. Los periodos existentes quedan habilitados y no se toca ninguna fecha ni ventana.
- **Aplicada en `sipra_dev`** con `npm run migration:run`, después de respaldar `periodos_academicos` y `migrations` con `pg_dump`.
- **Comprobado:** la columna es booleana, no nula y TRUE por defecto; los 9 periodos quedaron en TRUE; la huella de códigos, fechas, ventanas, estados y modalidades es idéntica antes y después.
- **No aplicada en `sipra_reportes_1000`.**

**API.**
- **Servicio único.** `CargueEstudianteService` reúne periodo, versiones documentales, plazos de la bitácora y el parámetro; lo usan el cargue y el detalle de la práctica.
- **Cargue.** `GestionarDocumentoUseCase.prevalidarCargue` (perfil, práctica visible, periodo, habilitación, ventana o subsanación vigente) se llama en `DocumentosController.cargar` **antes** de `request.parts()`. Respuesta 403 con mensaje operativo.
- **Detalle de la práctica.** `GET /practicas/:id` proyecta `cargueEstudiante {permitido, estado, desde, hasta, mensaje, subsanaciones[]}`.
- **Periodos.** `POST /periodos` acepta `cargueEstudiante {habilitado, desde, hasta}`; `PATCH /periodos/:codigo` acepta `cargueEstudianteHabilitado` y `ventanaCargueEstudiante`. La respuesta incluye `cargueEstudiante {habilitado, estado, desde, hasta}`.
- **Auditoría.** La acción `periodo_actualizado` registra `{campo, anterior, nuevo}` por cada cambio (activo, habilitación, desde, hasta, nombre, cronograma, ventanas…), junto con actor, rol y periodo.

**Interfaz.**
- **Gestión de periodos** (solo administración y dirección): resumen compacto (calendario, fechas, estado del periodo, cargue y ventana) y sección «Cargue de documentos del estudiante». Tiene un interruptor con etiqueta real (`role="switch"`), confirmación al inhabilitar, «Guardar ventana de cargue», validación previa y aviso de fecha ya pasada. El formulario de creación propone fechas visibles y editables. La pestaña de ventanas ya no muestra el término interno del cargue del estudiante.
- **Expediente del estudiante.** Una línea compacta por estado (habilitado, próximamente, cerrado, temporalmente inhabilitado). Los botones «Cargar» y «Subir nueva versión» se deshabilitan por tipo, con motivo y `aria-describedby`; la zona de carga queda deshabilitada. «Corrección habilitada hasta …» aparece solo sobre el documento con subsanación. Sin proyección, falla cerrada. Utilidades en `shared/utils/cargue-estudiante.ts`, que solo presentan.

**Pruebas.**
- API: `plazo-cargue.spec.ts` reescrita (25) y `periodo-cargue-estudiante.spec.ts` (25). Cubren dominio en los bordes, cargue antes, durante y después, inhabilitado, periodo inactivo e inexistente, subsanación por tipo, prevalidación, otros perfiles, director, gestión, auditoría, permisos y que el controlador no lea el multipart si la prevalidación falla.
- Web: `cargue-estudiante-g2.spec.ts`.
- Prueba directa contra la API real (puerto temporal, `sipra_dev`): el estudiante recibió 403 en 0,2 s sin que se procesara el archivo; el coordinador pasa a la verificación del archivo.

**Capturas:** `docs/assets/g2/`. Los estados «inhabilitado», «abierto» y «cerrado» del expediente se simularon interceptando la respuesta en el navegador, sin modificar datos.

**Semillas: periodo inexistente «2026-2» (corregido al cierre de G2).** Al cierre de G2 se encontró que `sembrarPracticas()` insertaba las tres prácticas sintéticas con `periodo_academico = '2026-2'`, un periodo que no existe en `sembrarPeriodos()` (los códigos son `2026A–D`, `26V0x` y `26P0x`). Además usaba fechas relativas a hoy. Con G2 esos estudiantes quedaban, correctamente, en falla cerrada (`sin_periodo`).
- **Fuente corregida.** Fechas FIJAS dentro de un periodo sembrado: caso 1 en `2026C` (18 ago → 27 nov 2026); casos 2 y 3 en `2026D` (23 nov 2026 → 19 feb 2027 y 7 dic 2026 → 26 feb 2027).
- **Comprobación nueva en la propia semilla.** Falla con mensaje claro si una práctica apunta a un periodo inexistente o cae fuera de sus fechas. No se agregó un periodo «2026-2» ni una clave foránea.
- **Preparador E2E.** El mismo defecto estaba en `herramientas/preparar-e2e-validacion-documental.ts` (práctica CUNBRE, 2 nov 2026 → 2 feb 2027): ahora usa `2026D`.
- **Reparación controlada de `sipra_dev`.** `npm run seed` no repara filas existentes (`ON CONFLICT DO NOTHING`), así que se hizo a mano:
  - se respaldaron `practicas` con `pg_dump`;
  - se actualizó SOLO `periodo_academico` de las cuatro prácticas sintéticas conocidas (`…041` → `2026C`; `…042`, `…043` y `…0a3` → `2026D`), en una transacción, con las condiciones `id` exacto y `periodo_academico = '2026-2'`;
  - el resto de columnas quedó idéntico (huella);
  - resultado: 0 prácticas con periodo inexistente.

  Pendiente no bloqueante: la fila `…041` conserva las fechas relativas con que se sembró (16 sep → 15 dic 2026), y su fin supera en 11 días el de `2026C`. Solo se autorizó corregir el periodo.

**Migraciones en el entorno persistente de Reportes (`sipra_reportes_1000`, 127.0.0.1:5433).** Estaba en la migración 21. Con `DB_NAME=sipra_reportes_1000 npm run migration:run`, después de respaldar `periodos_academicos` y `migrations`, se aplicaron las pendientes: 22 (roles director y analista) y 23 (habilitación del cargue). No se volvió a sembrar ni a regenerar el dataset.
- **Conteos idénticos:** 1026 usuarios, 1003 prácticas, 6807 documentos, 93 empresas, 9 periodos, 5372 auditorías y 1000 semestres.
- **Huellas idénticas:** periodos y las cuatro del dataset (`seed-reportes-1000.ts huella`; la de prácticas sigue siendo la del dataset v4, `dca96f0a711ec8b4bb35d67df3e949e4`).
- **Cambio:** solo estructural (la columna nueva, TRUE en los 9 periodos, y el CHECK de roles ampliado).
- **Nota:** la herramienta `seed-reportes-1000.ts` se niega a correr en el puerto 5433 (guarda de cuando el dataset vivía en otro puerto). La huella se calculó con su misma consulta, solo lectura.

**Deuda técnica (no bloqueante).**
- G2 corrige el día académico de Colombia solo para `CARGUE_ESTUDIANTE`. Las ventanas de registro FUR, solicitud de ARL y carta de presentación siguen usando el día UTC: a partir de las 7 p. m. de Colombia ya cuentan el día siguiente.
- El simulador de SINU (`externos.adapter.ts`) sigue usando el periodo «2026-2» en sus matrículas de ejemplo.

### 0.39.1 — 17 de noviembre de 2026

**Corrección de G1: gobierno separado de la operación.** La versión 0.39.0 trataba al director como parte de una «familia de coordinación» y expandía `@Roles(Rol.COORDINADOR)` a coordinador, analista y director. Riesgo: el director heredaba en silencio todas las escrituras operativas (decidir documentos, operar y supervisar Mesas, ARL, estados y datos de la práctica, asignación de docentes), y cualquier ruta futura con `COORDINADOR` lo habría incluido sin revisión.
- **Sin expansión implícita:** `@Roles(...)` vuelve a significar exactamente los roles declarados. Se eliminan `expandirRoles`, `ROLES_COORDINACION`, `esCoordinacion` y `puedeGobernarPracticas`.
- **Rutas (89 declaraciones):** donde estaba `Rol.COORDINADOR` ahora también está `Rol.ANALISTA`, de forma explícita; el analista conserva lo que tenía como coordinador. El director se nombra solo en lecturas (documentos: consulta y enlace; bitácora y cierre; reportes SGP, analítica y catálogos; tablero de cumplimiento) y en gobierno.
- **Gobierno:** periodos (crear, habilitar) y gestión de usuarios pasan a **administrador + director**; la coordinación ya no los gestiona. El director gestiona perfiles operativos; solo el administrador gobierna administradores y directores.
- **Capacidades** (`rol.vo.ts`): `esCoordinacionOperativa`, `esCoordinacionInstitucional` (sin director), `puedeSupervisarInstitucionalmente`, `puedeGestionarPeriodos`, `puedeGestionarUsuarios`, `rolesGestionablesPor` y `puedeModificarPractica` (exclusiva de coordinador y analista; preparada para G5, todavía sin consumir).
- **Corregido de paso:** 0.39.0 no había incluido al analista en los controles que empezaban por `Rol.COORDINADOR`. Eran responsable de la ARL, corrección de datos gobernantes, PQRS, vistas SINU y destinatarios de avisos de ARL. Ahora son explícitos para coordinador y analista; el director no recibe avisos de ARL.
- **Migración 22 aplicada en `sipra_dev`** con `npm run migration:run`, después de respaldar `usuarios` y `migrations` con `pg_dump`. Validada en una transacción revertida: acepta los nueve roles, rechaza uno inválido y la huella de `usuarios` (12 filas) no cambia. Los usuarios sintéticos de director y analista de las semillas no se cargaron en esa base.
- **Pruebas:** matriz por capacidad y por objeto de valor (`test/roles-gobierno.spec.ts`) y auditoría sobre las rutas reales (`autorizacion-rutas.spec.ts`). Comprueba que el director no escribe fuera de usuarios y periodos, que no entra a Mesas, ARL ni administración técnica, y que toda ruta con coordinador declara al analista.

### 0.39.0 — 17 de noviembre de 2026

**Gobierno operativo · G1: roles y matriz de permisos.** *La «familia de coordinación» y la expansión de `@Roles` de esta entrada se retiraron en 0.39.1.* Solo modelo de autorización; no se implementan periodos nuevos, cargues, distribución ni el aviso de ARL.
- **Roles nuevos:** `Rol.DIRECTOR = 'director'` (gobierno operativo institucional; no es administrador técnico) y `Rol.ANALISTA = 'analista'` (Área de Prácticas). **El analista deja de estar fusionado con el coordinador.** `Rol.COORDINADOR` no cambia.
- **Familia de coordinación** (`ROLES_COORDINACION`): coordinador, analista y director heredan lo que el sistema concedía a la coordinación. `@Roles(Rol.COORDINADOR)` se expande en un solo lugar (`roles.decorator.ts`); los ~45 controles en casos de uso y objetos de valor usan ahora `esCoordinacion`, `escuelasDeCoordinacion` y `esCoordinacionInstitucional` en lugar de comparar con `Rol.COORDINADOR`.
- **Alcance:** director, siempre institucional (`Practica.visiblePara`, filtros de la bandeja, reportes, Mesas); analista, el mismo mecanismo de `escuelas` que la coordinación (vacío = institucional). No hay un segundo modelo de alcance.
- **Gestión de usuarios:** `ROLES_ADMINISTRATIVOS` incluye director y analista (siete perfiles; sin estudiantes ni empresas). Solo el administrador crea o modifica administradores y directores; el director gestiona los perfiles operativos. Al director no se le guardan escuelas.
- **Capacidades para G2–G6** en `rol.vo.ts`: `puedeGestionarUsuarios`, `rolesGestionablesPor`, `puedeGestionarPeriodos`, `puedeGobernarPracticas`.
- **Migración 22** `RolesGobiernoOperativo1756000022000`: amplía el CHECK `ck_usuarios_rol` con `director` y `analista`; no toca filas; su `down()` se niega si existen usuarios con esos roles.
- **Compatibilidad:** los usuarios `coordinador` siguen siéndolo (incluido `analista.practicas@cun.edu.co`, coordinador con permiso de consulta); no se infieren perfiles. Semillas: dos usuarios sintéticos nuevos, director y analista.
- **Interfaz:** tipo `Rol`, guardia de rutas, menú y controles de visibilidad usan `tieneRol` (`core/auth/roles.ts`); etiquetas «Director» y «Analista de prácticas»; el formulario de usuarios ofrece analista y, solo al administrador, director. Sin rediseño.
- **Pruebas:** `test/roles-gobierno.spec.ts` (33) y `pruebas/roles-gobierno.spec.ts` (3). Las pruebas de matriz de acceso existentes (rutas, documentos, Mesas de EPS y Actas) incorporan a la familia de coordinación en vez de solo `coordinador`.

### 0.38.4 — 12 de noviembre de 2026

**Retiro de GitHub Actions.** Decisión de operación del proyecto; sin cambios de código.
- Se eliminaron `.github/workflows/ci.yml` y `.github/workflows/desplegar.yml`: el repositorio no ejecuta flujos en *push*, *pull request* ni de forma manual.
- Las validaciones siguen disponibles como comandos locales (`npm run lint`, `npm test`, `npm run test:web`, `npm run test:aislamiento`, `npm run build`, `npm run migration:run`, `npm run smoke:arranque`, `npm run test:pg`, `npm run verificar:migraciones`); `package.json` no cambia.
- El despliegue en GCP se mantiene mediante `infra/gcp/desplegar.sh` desde Cloud Shell.
- README: sin la insignia de CI ni GitHub Actions en el stack. §2, §7.21.4, §7.21.10, §13, §14 y §20 actualizadas. Las entradas anteriores de la bitácora y de la auditoría conservan su texto histórico.
- **Controles del flujo retirado, conservados en local** (§13.2):
  - `verificar:migraciones` incorpora el intento real de insertar una práctica activa sin ARL; antes solo comprobaba que la restricción existiera.
  - Nuevo `npm run verificar:secretos` (`apps/api/herramientas/verificar-secretos.mjs`). El comentario de `apps/api/eslint.config.mjs` ya no menciona la integración continua; ninguna regla del linter cambió.
- `infra/gcp/arranque-unico.sh` conserva, sin cambios, la federación de identidades creada para GitHub Actions; se decidirá aparte si se retira.

### 0.38.3 — 12 de noviembre de 2026

**Documentación de la lectura asistida.** Solo documentación; sin cambios de código.
- **README:** nueva sección breve «Validación documental asistida» (qué hace y qué principio sigue; sin llaves, secretos, precios, modelo ni procedimientos de despliegue). La sección antigua del README sobre OpenAI no se trasladó tal cual: el detalle ya vivía en §19 de este documento.
- **§19 contrastada con el código actual.** Era correcta salvo dos omisiones, ahora documentadas:
  1. la política de procesamiento solo local (EPS, acta de iniciación, RUT y Cámara de Comercio): `ExtraccionLocalAdapter`, sin proveedor externo, sin tope ni límite y sin respaldo externo;
  2. la ausencia de autoaprobación para esos tipos (`C3_AUTOAPROBACION_NO_HABILITADA`).
- La tabla de puertos de §2 incluye el adaptador local.

### 0.38.2 — 12 de noviembre de 2026

**Reportes · Organizaciones: etiquetas legibles en «Sectores y organizaciones».** Solo frontend; sin cambios de datos, filtros ni métricas.
- **Nombres de sector fuera de las burbujas:** van en canales laterales unidos por una guía discreta.
  - Cada nombre ocupa 1–2 líneas de palabras completas a 12 px, sin «…» si caben; las burbujas no se deforman y su área sigue siendo el número de estudiantes.
  - La utilidad `envolverEtiqueta` mide con canvas y nunca corta una palabra.
- **Guías:** cada sector va al lado (izquierda o derecha) cuya guía cruza menos círculos, y la guía elegida es la más corta que no cruza ninguno, cuando existe.
- **Nombre completo siempre disponible:**
  - tooltip BI con hover y foco (nombre, estudiantes, organizaciones y % de los estudiantes en organizaciones externas; «Clic para explorar organizaciones»);
  - `aria-label`, una leyenda seleccionable de 2 columnas y, al ampliar, una cabecera y una miga sin recorte.
- **Al ampliar un sector:** el lienzo recorta y solo se dibuja ese sector.
- **Organizaciones dentro de su sector:** un nombre corto (sin las palabras comunes a todo el sector ni la forma jurídica) solo si cabe; si no, sin texto. El nombre completo, los estudiantes y la ciudad van en el tooltip.
- **Disposición de la fila:** pasa de 7/5 a 8/4 para dar ancho a los canales. En móvil, lista de sectores con cantidad e indicador.
- **QA en 1440 × 1024:**
  - 10 sectores; 8 nombres completos en el gráfico y 2 abreviados (los dos más pequeños, de 86 y 89 caracteres), con su nombre completo en el tooltip, la leyenda y la miga;
  - 0 solapes entre etiquetas y 0 etiquetas sobre círculos; 2 guías de sectores centrales pasan sobre un vecino.
- **Pruebas:** web 420 y captura `organizaciones-circle-labels.webp`.

### 0.38.1 — 12 de noviembre de 2026

**Reportes V3.3: comprensión.** Sin cambios en el seed v4, permisos, CSV, reglas de dominio ni definiciones de métricas.

- **Auditoría de comprensión** (sobre las capturas de V3.2):
  - General «Composición de la operación» (Mekko): CONFUSO;
  - Estudiantes «Estructura académica» (Icicle): CONFUSO a nivel de nivel y semestre;
  - Documentos: REQUIERE EXPLICACIÓN (tablas y tiempos apretados, nombres en varias líneas);
  - Períodos «Ranking de programas» (Bump) como vista principal: CONFUSO (se lee la distancia como volumen).
- **Reconciliación de KPI** (API y SQL sobre `sipra_reportes_1000`, Dataset v4):
  - todo cierra: 1.000 estudiantes y 1.000 prácticas; situaciones 225 + 425 + 275 + 75 = 1.000; 120 + 880 = 1.000;
  - obligaciones: 6.210 = 3.000 aprobadas + 844 en revisión + 521 recibidas + 400 en corrección + 74 rechazadas + 1.371 sin cargar;
  - lo único que no cuadraba a la vista era «cargadas + sin cargar = exigidas» (4.365 + 1.371 ≠ 6.210): no es un error, la «cargada» del dominio es la versión vigente que no requiere reenvío. La identidad es 4.365 vigentes + 474 por reenviar + 1.371 sin cargar = 6.210. Se corrigió la presentación, no la definición, y una prueba de la API fija la identidad.
- **Cambios:** composición en barras apiladas absolutas (reemplaza al Mekko); drilldown treemap/ranking (reemplaza al Icicle); Documentos en bloques verticales; Períodos abre en líneas por cantidad (el Bump queda secundario; AreaBump descartado); KPI agrupados con denominadores; paleta por familias; rejilla de 12 columnas y alturas S/M/L; lecturas en lenguaje operativo (por ejemplo, «Publicidad y Mercadeo pasó de 8 a 18 estudiantes»).
- **Prueba con persona no técnica** (respuestas leídas solo de la pantalla): modalidad con más estudiantes (Pasantía · 300), en corrección (275), programa con más (Ingeniería de Sistemas · 73), semestre con más (6 · 182), documento que más tarda (Carta de finalización, mediana 32,8 h), programa que creció (Publicidad y Mercadeo, de 8 a 18) y dónde (Bogotá 22,2 % de las externas; Educación recibe de 17 programas).
- **Verificación:** recorrido de 24 comprobaciones; sin desborde en 1920–390; contraste AA en ambos temas: 316 mediciones, mínimo 4,90.
- **Capturas:** `general-v33`, `estudiantes-v33`, `documentos-v33`, `periodos-v33` y `v32-v33-{general,estudiantes,documentos,periodos}`.
- **Pruebas:**
  - API: reconciliación de KPI (43 en la suite de analítica);
  - web: 415 (reconciliación, KPI agrupados, rejilla y alturas, composición, drilldown y squarify, Documentos y Períodos);
  - lint con 0 advertencias y build de producción (inicial 360,42 kB; chunk de Reportes 543 kB, 59 kB transferidos).

### 0.38.0 — 12 de noviembre de 2026

**Reportes V3.2: analítica visual y filtrado por facetas.** Sin cambios en el seed v4, las definiciones de métricas, los permisos, el CSV ni el dominio documental.

- **Universo 1.000 / 1.003:** la base tiene 1.000 registros del seed y 3 fixtures base; no había error aritmético (121 + 882 = 1.003). Nuevo contexto inicial «Dataset v4» en dev sintético (periodos derivados de los datos por el servidor, sin cifras fijas): 1.000 estudiantes, 1.000 prácticas, 120 + 880, situaciones = 1.000. «Todos» = 1.003, explicado en la barra.
- **Backend (solo lo necesario):** filtrado por facetas (una consulta extra como máximo), `facetas`, `dataset`, `jerarquia`, `tiempos.muestras` y `cruces.modalidadSituacion` (§8.9).
- **Visualizaciones:** Mekko, Icicle, Circle packing, Bump, Stream, Swarm, Radar y HeatMap (programa × sector, programa × semestre, tipo × estado); se mantienen Bar, Line, columnas, dona, 100 % y agrupadas donde son el tipo correcto. Descartados con su motivo: AreaBump, Tree, Network, ParallelCoordinates, PolarBar, Bullet y Choropleth.
- **Fusionado o retirado de V3.1:** situación del expediente y modalidad de General → Mekko; señal documental → KPI y Documentos; evolución de programas en líneas → Bump; periodo × modalidad y periodo × nivel apilados → Stream; ranking de sectores → Organizaciones junto a interna/externa.
- **Paleta BI y jerarquía de texto** (§8.9); lecturas deterministas (máximo dos por pestaña).
- **Verificación** (web 4200 → API 3000 → `sipra_reportes_1000` en 5433):
  - recorrido de 28 comprobaciones: preset, «Todos», facetas (lo elegido resaltado y el resto atenuado), «Limpiar», zoom del Icicle, Radar, zoom y filtro del Circle packing, Swarm, HeatMap, Bump, Stream y A/B;
  - sin desborde en 1920, 1440, 1366, 1024, 768 y 390, con los fallback móviles activos;
  - contraste AA en ambos temas: 282 mediciones, mínimo 4,90.
- **Capturas:** `general-v31` / `general-v32`, `organizaciones-v31` / `organizaciones-v32`, `estudiantes-v32`, `documentos-v32`, `periodos-v32` y las comparativas `comparativa-general-v31-v32` y `comparativa-organizaciones-v31-v32`.
- **Pruebas:** API 2.983 en 111 suites (8 nuevas: facetas e invariantes, dataset, jerarquía, muestras, alcance); web 410 (16 nuevas: preset, Todos, facetas en la tira, Mekko, Bump, Stream, Swarm, Icicle, Circle packing, Radar, lecturas, fallback móvil, paleta y contraste, reduced motion). Lint con 0 advertencias y build de producción: inicial 360,42 kB sin cambios; chunk perezoso de Reportes 496 kB (56 kB transferidos).

### 0.37.5 — 12 de noviembre de 2026

**Reportes V3.1: capa visual BI.** Sin cambios de backend, API, SQL, métricas, permisos, cross-filter, CSV ni del dataset v4 (los 3 fixtures base siguen: «Todos» = 1003; los 7 periodos del seed = 1000).

- **Problema:** las gráficas eran barras sobre rieles (indicadores de progreso), sin escala ni ejes.
- **Decisión:** capa propia SVG/CSS consumiendo tokens V3; sin dependencia nueva. ECharts se descartó por peso del chunk, canvas por defecto (accesibilidad) y tema en JS; Nivo no aplica (React) y sirvió solo como referencia de proporciones, ejes, leyendas, etiquetas, interacción y motion (§8.9).
- **Componentes:** barras, columnas, proporción 100 %, dona, líneas, agrupadas, matriz de calor, apiladas con escala, tira de KPI y tooltip compartido; `reportes-graficos.util.ts`; SIPRA Charts Theme (`--gr-*`).
- **Pestañas:** se recupera **Organizaciones** (General, Estudiantes, Organizaciones, Documentos, Períodos, Exportaciones). General con KPI + dos visualizaciones en el primer viewport; tipos de gráfica según la pregunta (ranking = barras; composición = 100 %; 2–4 categorías = dona; distribución académica = columnas; tiempo = líneas; A/B = agrupadas; cruce = matriz o apilada).
- **Verificación** (web 4200 → API 3000 → `sipra_reportes_1000` en 5433):
  - recorrido en navegador: tooltip con cifra, % y escuela; clic y Enter aplican el filtro y un segundo clic lo quita; 7 periodos → 1000; 120 / 880; KPI de Organizaciones 90 / 89 / 120 / 11 / 12 / 60; CUN fuera del ranking; franja de organización y «Ver estudiantes»;
  - sin desborde horizontal en 1920, 1440, 1366, 1024, 768 y 390 (Top 5 en móvil);
  - contraste AA: 214 mediciones en ambos temas, mínimo 4,81.
- **Capturas** en `docs/assets/reportes-v3/`: `general-bi-dark`, `general-bi-light`, `organizaciones-dark`, `estudiantes-bi-dark`, `documentos-bi-dark`, `periodos-bi-light`, `cross-filter-bi`, `mobile-bi` y la comparación `antes-programas` / `despues-programas` / `antes-despues-programas`.
- **Pruebas:** web 394 (382 + 12: escala, tonos, KPI, interna/externa, responsive, Organizaciones —KPI y lecturas—, tema, selección, tooltip, motion y leyendas); typecheck de pruebas, lint con 0 advertencias y build de producción (inicial 360,42 kB sin cambios; chunk perezoso de Reportes 317 kB / 40 kB transferidos).

### 0.37.4 — 11 de noviembre de 2026

**Reportes V3: prueba visual final (UX/UI).** Sin cambios de backend, de métricas ni del dataset v4 (huella `dca96f0a711ec8b4bb35d67df3e949e4`).

- **Estructura:** visión general → análisis → detalle. Se mantienen las pestañas General, Estudiantes, Documentos, Períodos y Exportaciones (§8.9).
- **Fusionado o retirado:**
  - la pestaña **Organizaciones** se fusionó en Estudiantes (organizaciones externas, sector, ciudad y el explorador de cruces) y en Documentos (dimensión «Interna / externa»);
  - las secciones de cruces separadas pasaron a un solo explorador;
  - de General salieron el estado de la práctica (queda como filtro), las empresas, el sector y la ciudad (viven en Estudiantes);
  - el movimiento semanal pasó a una tabla plegable en Documentos;
  - la doble pila de obligaciones de Documentos quedó como una tira y una pila.
- **Encabezado compacto:**
  - el h1 queda solo para lectores de pantalla, porque el Shell ya muestra «Reportes»;
  - una línea de ayuda;
  - el contexto aparece solo con filtros.
  - El primer gráfico subió de y=531 a y=370 (1440×1024) y a y=390 (1366×768). En 390×844 el rótulo «Periodo» ya no se parte en vertical y el primer gráfico entra en la primera pantalla.
- **Comportamiento:**
  - selección con énfasis y atenuación;
  - empresas del filtro según el contexto;
  - estado de recarga y error sin saltos;
  - tabla granular densa con columnas esenciales, encabezado fijo y «Abrir expediente» fijo a la derecha;
  - A/B de Períodos por defecto entre los dos últimos periodos con fecha.
- **Verificación en navegador** (API 3101, web 4203, base desechable `sipra_reportes_1000`): cuatro recorridos hasta el Expediente, con conteos por nivel:
  - **R1:** 1003 → 264 → 73 → 39 → 11 → 4 → 1 (escuela, programa, nivel, semestre 8, modalidad, sector; luego ciudad y empresa).
  - **R2:** interna 121 → 17 → 2 → 2. Con interna, solo se ofrecen Bogotá, Educación y la CUN.
  - **R3:** externa 882 → 117 → 26 → 26 → 5.
  - **R4:** 73 → 12 → 3 → tipo documental 1.
  - **Otros estados:** vacío de búsqueda; error simulado con cifras conservadas y «Reintentar»; teclado (flechas en pestañas, Enter en barras y en la X de cada miga).
  - **Calidad visual:** contraste AA (180 mediciones, mínimo 4,90) y sin desborde horizontal en 1920, 1440, 1366, 1024, 768 y 390.
- **Capturas** `.webp` en `docs/assets/reportes-v3/`: `general-dark`, `general-light`, `estudiantes-dark`, `documentos-dark`, `periodos-light`, `cross-filter-dark`, `granular-dark` y `mobile-dark`.
- **Pruebas:** `pruebas/reportes-v3.spec.ts` se ajustó a la estructura nueva y suma las aserciones de selección, contexto de empresas, línea de estado, columna fija y A/B. Resultados:
  - web: 382 pruebas;
  - API: 2.975 pruebas en 111 suites;
  - aislamiento: 10;
  - lint con 0 advertencias, build de producción dentro de presupuesto y smoke de arranque OK.

### 0.37.3 — 11 de noviembre de 2026

**Cierre de `reportes_seed_1000` v4: invariantes interna/externa y ubicación internacional.**

- **Fuente única de interna/externa:** la regla del dominio `definicionModalidad(m).articulada`. No existe `es_interna` ni `tipo_receptor` persistido; `tipoReceptor` es una propiedad calculada del DTO de Reportes (`tipoReceptor(modalidad)`).
- **Pruebas:**
  - **`test/seed-reportes-1000.spec.ts`**, 7 casos sobre el generador puro (`herramientas/seed-reportes-1000.generador.ts`, sin base): articulada ⇒ CUN, no articulada ⇒ externa, 120/880, 0 mal asignadas, 1.000 con receptora, pasantía internacional ⇒ receptora internacional sin DIVIPOLA, documentos de la matriz real y reproducibilidad.
  - **Comando `verificar` (10 invariantes contra la base):** `crear` lo ejecuta siempre y falla si alguna no se cumple.
- **Ubicación:** SIPRA no guarda país.
  - **Producción:** una empresa sin `divipola_municipio` es «Sin municipio registrado», también si está en el exterior.
  - **Dev sintético:** tabla auxiliar `sintetico_empresa_ubicacion` con `REPORTES_UBICACION_SINTETICA=true`, que se rechaza fuera de `dev`.
  - **Buckets:** «Internacional · sin DIVIPOLA» (clave `__internacional__`) separado de «Sin información», con filtro propio.
- **Huella de datos idéntica a la v4 aprobada:** los datos no cambiaron.

### 0.37.2 — 11 de noviembre de 2026

**Reportes V3: organización receptora (sector, ciudad, interna CUN) y `reportes_seed_1000` v4.**

- **Modelo real, sin dimensiones auxiliares:**
  - Sector económico = sección CIIU de `empresas.ciiu` (`cat_ciiu`).
  - Ciudad = `empresas.divipola_municipio` (`cat_divipola`).
  - **Práctica interna CUN = modalidad articulada del dominio** (`definicionModalidad(m).articulada`, «escenario dentro de la institución»: monitoria, social, investigación, práctica técnica de investigación, pasantía investigativa y CUNbre naciente y consolidado); externa, las demás. No hay un campo aparte.
  - Todo es productivo: no requiere variables de dev.
- **API:**
  - filtros `tipoReceptor` (como lista de modalidades en SQL), `sector` y `ciudad` (incluido `__sin_dato__`), aplicados después del alcance;
  - `sectores`, `ciudades`, `receptores` (con cobertura documental), `empresas` con sector, ciudad y tipo, y `etiquetas` con los nombres de catálogo;
  - cruces programa × sector, programa × ciudad, nivel × sector, modalidad × sector, receptor × programa y receptor × nivel;
  - detalle y CSV con organización, tipo de receptor, sector y ciudad, sin NIT, dirección ni contacto.
- **Web:**
  - General con tipo de receptor, empresas (top 10 y «Ver todos»), sector y ciudad;
  - pestaña nueva **Organizaciones**: interna frente a externa (descriptivo, sin causalidad) y los cruces;
  - salud documental por receptor, sector y ciudad;
  - filtros, breadcrumb y columnas de la tabla granular.
- **Seed v4 (versión 4 del generador):** todas las prácticas tienen receptora.
  - **Internas:** 120, todas en un registro sintético «CUN · Práctica interna» (CIIU 8544, Bogotá).
  - **Externas:** 880, en 89 empresas sintéticas de 3 a 30 estudiantes (media 9,9), con clases CIIU y municipios del catálogo verificados antes de insertar.
  - **Exterior:** las receptoras de pasantía internacional (60) no tienen municipio DIVIPOLA.
  - **Modalidades:** para que interna equivalga a articulada, las 7 modalidades articuladas suman 120 y las 7 externas, 880.
  - **Afinidades:** las de programa → sector son pesos del generador, no reglas de negocio.

### 0.37.1 — 11 de noviembre de 2026

**`reportes_seed_1000` v3: fidelidad al catálogo y situación balanceada** (versión del generador 3).

- **Periodos:** solo los que existen en `periodos_academicos`: 2026A, 2026B, 26V04, 26V05, 26V06, 26P05 y 26P06 (127–153 por periodo). `crear` aborta si alguno falta.
  - 335 es un **calendario**, no un periodo: sus periodos en el catálogo son 26P05 y 26P06.
  - 26V01–26V03 siguen la nomenclatura documentada del calendario virtual, pero no están en el catálogo sembrado: quedan fuera hasta que se confirmen.
  - 2056C no aparece en el catálogo, el código, la documentación ni los fixtures: código solicitado, no reconocido y no corregido.
- **Nombres de programa en dev:** tabla auxiliar `sintetico_programa` (código sintético → nombre), con `REPORTES_PROGRAMAS_SINTETICOS=true` solo en `dev`, igual que el semestre.
  - La respuesta trae `programas[].nombre`, `dimensiones.nombrePrograma`, el nombre en el detalle y la búsqueda, y una columna en el CSV rotulada como dato sintético.
  - En producción, `nombre` es null y la pantalla muestra el código.
- **Situación del expediente:** se fija una situación objetivo por práctica y se generan los documentos que la producen. El servicio de dominio deriva completo 225, en curso 425, requiere corrección 275 y sin iniciar 75.
  - Los estados de práctica se eligen coherentes con cada situación (por ejemplo, certificada solo con expediente completo).

### 0.37.0 — 11 de noviembre de 2026

**Reportes V3: dataset sintético de volumen `reportes_seed_1000`.**

- **Herramienta `herramientas/seed-reportes-1000.ts`** (`crear | borrar | estado | huella`), con consultas de QA en `herramientas/seed-reportes-1000.qa.sql`.
  - **Guardas:** host local, puerto distinto de 5433, base `sipra_reportes_*` o `sipra_e2e_*` y `--base` igual a `current_database()`. Imprime base, puerto y `data_directory`.
  - **Reproducible:** semilla 20261111 y fecha de referencia fija. Dos bases limpias dan la misma huella de prácticas, documentos, semestres y decisiones.
  - **Idempotente:** IDs deterministas `5eed1000-<tipo><versión>-…`. Recrear no duplica, y `borrar` elimina solo ese prefijo y las escuelas `SYN-ESC-*`.
  - **Auditoría:** las decisiones sintéticas (`metadatos.seed`) son inmutables y se conservan. La versión del generador va en los IDs para que una auditoría vieja nunca recaiga sobre documentos nuevos, y una comprobación aborta si alguna la contradice.
- **Contenido:** 1.000 estudiantes y 1.000 prácticas (1 a 1).
  - **Escuelas y programas:** 4 escuelas `SYN-ESC-*` y 17 programas `SYN-*` (45–73 estudiantes por programa).
  - **Semestres y nivel:** semestres 4–9 (151–182 por semestre). La regla 4 → técnico, 5–6 → tecnólogo, 7–9 → profesional es **solo de este dataset**.
  - **Modalidades:** las 14 reales (30–200 estudiantes cada una; de 12 a 14 por programa).
  - **Periodos:** 26V01–26V06, 2026A, 2026B, 2056C y 335 (71–117 por periodo). 26V01–26V03, 2056C y 335 no existen en `periodos_academicos` y no se crearon.
  - **Estados y documentos:** 8 estados reales de práctica; documentos según la matriz real de cada modalidad, con 1 a 4 versiones y decisiones auditadas coherentes (ninguna anterior a su carga).
  - **Personas y empresas:** 15 docentes sintéticos y 12 empresas sintéticas (más 3 reutilizadas).
- **API:**
  - semestre sintético aislado (`REPORTES_SEMESTRE_SINTETICO`, solo `dev`);
  - orden cronológico de periodos por la entidad real (`ordenPeriodos`, `periodosSinFecha`).
- **Web:**
  - semestre en General, Estudiantes (programa × semestre, semestre × modalidad), Documentos (semestre × estado documental), filtros, breadcrumb y detalle, rotulado como dato sintético;
  - periodos en orden cronológico;
  - corrección: el texto solo para lectores de la tabla granular ensanchaba la página 55 px con 1.000 filas (`.ra-desliza` ahora es `position: relative`).

### 0.36.0 — 10 de noviembre de 2026

**Reportes V3: jerarquía analítica, cross-filter y tabla granular.** Ver §8.9.

- **Dimensiones verificadas:**
  - Nivel de formación = `practicas.ciclo` (real).
  - Programa = código (`programa_id`); su nombre solo existe en SINU.
  - **El semestre no existe en SIPRA:** se declara no disponible y no se infiere.
- **API:**
  - filtros `ciclo`, `empresa` (con «sin empresa») y `situacion`;
  - `universo` del alcance;
  - `niveles`, `programas`, empresas completas y seis cruces con estudiantes únicos por celda;
  - cobertura con obligaciones por estado e historial (versiones, reenvíos, devoluciones, rechazos);
  - detalle con nivel, pendientes y devoluciones, búsqueda `buscar` y límite de 200 filas en JSON;
  - CSV con nivel, pendientes y devoluciones.
  - Sin migraciones.
- **Web:**
  - contexto único con breadcrumb y quitar por nivel;
  - cross-filter con teclado en barras, pilas, leyendas y tablas;
  - componentes `reportes-barras` (top N con «Ver todos») y `reportes-apiladas` (con «Ver como tabla»);
  - salud documental por dimensión con tasas;
  - periodos A frente a B y evolución de programas;
  - tabla granular con búsqueda y «Abrir expediente»;
  - modo ancho solo en `/reportes`;
  - Exportaciones alineada con los `@Roles` del servidor (corrige lo que veía extensión).
- **Pruebas:**
  - API: `reportes-analitica.spec.ts`, 24 casos. Cierran general → programa → detalle, seis cruces contra el detalle del filtro combinado, nivel, volumen frente a tasa, situación, empresa nula, búsqueda, alcance del docente con las dimensiones nuevas, límite y CSV.
  - Web: `reportes-v3.spec.ts`, 22 casos.
- **Verificado:**
  - API: 110 suites y 2.955 pruebas, aislamiento 10/10, smoke de arranque, lint 0, build.
  - Web: 377/377, lint 0, build de producción sin advertencias.
  - Recorrido real en el navegador: 154 → COM-TEC 22 → Técnico 22 → Pasantía 7 → «Requiere corrección» con Enter 3 → tabla de 3 prácticas y 3 estudiantes → `/practicas/:id`.
  - Contraste AA en ambos temas, mínimo 4,90:1; sin desbordes a 1440 ni a 390.

### 0.35.0 — 10 de noviembre de 2026

**Reportes V3: inteligencia operativa de prácticas.** Detalle y definiciones de métricas en §8.9.

- **API, de solo lectura:**
  - `GET /reportes/analitica` y `/reportes/analitica/detalle`, con CSV filtrado y auditado;
  - puerto `REPORTES_ANALITICA` con su adaptador PostgreSQL;
  - caso de uso que reutiliza `AvanceDocumentalDomainService`;
  - alcance por escuelas compartido con los reportes SGP (`alcance-reportes.ts`; `ReportesSgpUseCase` lo usa sin cambiar su comportamiento).
  - Sin migraciones.
- **Web:**
  - `/reportes` con pestañas General, Estudiantes, Documentos, Períodos y Exportaciones;
  - estado `ReportesEstado` (carga, error, vacío y detalle);
  - lógica pura en `reportes-analitica.util.ts` y modelo en `core/models/reportes-analitica.model.ts`;
  - el Excel del SGP y los archivos del SPE pasan sin cambios a `reportes-exportaciones.component.ts`.
- **Pruebas:**
  - API: `test/reportes-analitica.spec.ts`, 14 casos: autorización, alcance, filtros, agregados, cero datos, detalle igual a resumen, sin doble conteo por versiones ni por varias prácticas, semanas de Bogotá, CSV seguro y auditado.
  - Web: `pruebas/reportes-v3.spec.ts`, 16 casos.
- **Verificado:**
  - API: 110 suites y 2.945 pruebas, lint 0, build, aislamiento 10/10, smoke de arranque.
  - Web: 371/371, lint 0, build de producción sin advertencias de presupuesto.
  - Base sintética en el ambiente desechable (3101/4203): las cifras cuadran con SQL directo (71 prácticas, 68 estudiantes, 156 aprobados; docente 52, que es su alcance); estudiante y extensión reciben 403.
  - Sin desbordes a 1440, 1024 y 390.
  - Contraste AA en ambos temas: mínimo 4,90:1, tras subir `--text-muted` a `--text-secondary` en claro.

### 0.34.0 — 10 de noviembre de 2026

**Validación documental V3: consolidación de motores.**

- **Validación documental es la Mesa Única.** El funcionario revisa ahí todo el expediente.
- **Los motores son adaptadores.** EPS, RUT, Cámara y Actas son adaptadores especializados que conservan su lógica, sus estados (`*MesaEstado`) y sus reglas de decisión, sin megacomponente.
- **Las rutas históricas no son la experiencia operativa principal.** `/eps`, `/mesa-rut`, `/mesa-camara` y `/actas` se mantienen por compatibilidad, E2E, soporte y supervisión.

Auditoría medida en la Mesa Única (base sintética recién sembrada, coordinación, ambos temas, caso libre y tomado). Antes, al cambiar de motor:

- la barra de decisión de EPS medía 125 px frente a 74, porque «Devolver al estudiante» no cabía en una fila;
- la bahía se desplazaba 18 px al tomar el caso (el nodo activo del Document Signal sumaba una línea);
- EPS mostraba sus datos y su comparación como tarjetas con valores de 16/600, y el Acta sus criterios como tarjetas con «Detectada» a 18/700;
- había píldoras de estado en EPS y Cámara;
- el documento general era un bloque aparte;
- la línea de metadatos del encabezado se solapaba cuando el chip de reserva estrechaba la columna.

Cambios, solo de presentación:

- **Barra de decisión:** una fila en todos los motores (los botones se reparten el ancho; Rechazar discreto); sin cambios en condiciones, motivos ni justificaciones.
- **Document Signal:** alto fijo por nodo (`vd-signal-rail`).
- **Nueva piel `sipra-vd-piel-normal`** (`ViewEncapsulation.None`, anclada en `#vd-motor`, separada para respetar el presupuesto de 12 kB):
  - criterios clave del Acta, datos extraídos y comparación de EPS como filas con hairline y valores en mono;
  - etiquetas de sección como señal sin píldora;
  - numeración continua 01–0N también cuando EPS agrupa secciones.
- **Documento general:** la misma estructura de franja, bahía (con la píldora del documento) e inspector numerado, con la decisión al pie en el mismo orden Rechazar · Devolver · Aprobar. Lógica y ganchos de E2E intactos.
- **Encabezado:** pares de la línea de metadatos sin encogerse, con separador y desvanecido.

Resultado medido: bahía `[440, 401, 534 × 928]`, inspector `[990, 401, 434 × 854]` y barra `[990, 950, 434 × 74]` idénticos en los cuatro motores, en ambos temas, libre o tomado. Tomar habilita las decisiones de inmediato en los cuatro.

Verificación:

- contraste 17–18/18 por motor en cada tema;
- E2E: Validación documental 35/35, RUT 54/54, Actas 51/51, Cámara 47/47, EPS 26/26;
- web 355/355;
- el grafo se actualizó con `graphify update` (sin LLM).

### 0.33.1 — 10 de noviembre de 2026

**Arquitectura de revisión: Mesa Única.** La experiencia operativa del funcionario es `/validacion-documental`: revisa ahí todos los documentos del expediente. EPS, RUT, Cámara y Actas son motores especializados dentro de esa mesa. Las rutas históricas (`/eps`, `/mesa-rut`, `/mesa-camara`, `/actas`) se mantienen por compatibilidad, E2E, soporte y supervisión, pero no son la experiencia que se sigue diseñando. Ambos caminos usan la misma clase de estado de cada motor (p. ej. `RutMesaEstado`, provista también por `sipra-vd-rut`), así que la regla de decisión es una sola.

**Corrección: decisiones bloqueadas justo después de «Tomar el caso».** El E2E de la Mesa de RUT quedaba en 53/54 de forma reproducible (3 de 3 corridas sobre base limpia).

- **Qué pasaba:** tras tomar, el servidor ya respondía `puedeDecidir: true` con la reserva propia y vigente, pero la pantalla mostraba «Tomado por usted» y el visor con Aprobar, Devolver y Rechazar deshabilitados («En este momento no se puede decidir»).
- **Causa:** `tomar()` mantenía `ocupado = true` hasta terminar `Promise.all([refrescarDetalle(), cargar()])`. La recarga de la bandeja, que no influye en el caso, terminaba después del detalle y del archivo y retenía la decisión.
- **Corrección:** en `tomar()` de los cuatro motores (`eps-`, `rut-`, `camara-`, `actas-mesa.estado.ts`) se espera solo el detalle y la bandeja se recarga aparte (`void this.cargar()`, que maneja sus errores). `puedeDecidir` sigue igual: servidor + reserva vigente + no ocupado. No se añadió ninguna condición y el test no se modificó.
- **Verificación:** RUT 54/54 en 3 corridas; Actas 51/51; Cámara 47/47; EPS 26/26; Validación documental 35/35; web 355/355.

### 0.33.0 — 10 de noviembre de 2026

**Vistas estudiante V3 (RUT, Cámara, Acta), embebidas en el Expediente.** Solo presentación en `rut/rut-estudiante`, `camara/camara-estudiante` y `actas/acta-estudiante`, cuyo único consumidor según el grafo es el expediente.

Se conservan:

- entradas, salida `cargar`, consultas (`estadoDeMiRut/Camara/Acta`) y textos del servidor;
- botones («Cargar», «Subir nueva versión», «Subir un nuevo …»), versiones y ganchos de E2E (`data-*-estado`, `data-*-mensaje`).

Cambios:

- **Estado:** `sipra-senal-estado`, con la etiqueta exacta.
- **Explicación:** nuevo componente del Kit V3 `shared/components/explicacion-documento.component.ts` (`sipra-explicacion-documento`).
  - Muestra «¿Qué pasó?» y «¿Qué debo hacer?» con una línea de señal del tono, sin caja; en revisión y corrección el rótulo de la acción va en ámbar.
  - Aprobado: silenciosa, sin línea ni fondo.
  - La acción existente se proyecta; `role="status"`.
- **Archivo y versiones:** en mono, en segundo plano.

No se agregaron campos: las vistas no exponen lo leído del documento, por diseño.

Verificación:

- contraste medido 12/12 (RUT y Cámara) y 4/4 (Acta) en cada tema;
- E2E de la Mesa de Actas 51/51 y de la Mesa de Cámara 47/47, que recorren pendiente, revisión, devolución, nueva versión y aprobado en la vista del estudiante;
- E2E de la Mesa de RUT 53/54. Todos sus pasos del estudiante pasan; falla, en dos corridas sobre base limpia, el paso del funcionario «al tomar el caso… las decisiones deben habilitarse», cuyo código no se tocó (queda para la fase de Mesas);
- web 355/355 (`vistas-estudiante-v3.spec.ts`).

### 0.32.1 — 10 de noviembre de 2026

**Validación documental: ergonomía de scroll (≥ 1024).** La mesa estaba fijada al viewport: `.cuerpo` tenía `height: calc(100dvh − cinta)` con `overflow: hidden`. Con encabezado y Document Signal (~355 px), la bahía y el inspector quedaban en ~615 px a 1024 de alto y en ~360 a 768, sin forma de desplazar la página.

Ahora:

- `.cuerpo` crece (`min-height`) y la página se desplaza.
- La cola es sticky, con el alto del viewport, y desplaza su propia lista.
- `.p-doc` toma el alto del viewport: al bajar el encabezado, bahía e inspector ocupan toda la pantalla (928 px a 1440×1024).
- La barra de decisión pasa de `absolute` a `sticky` al pie de la columna del inspector, sin salir del motor, y se ve con o sin desplazamiento.
- Scrollbars finas con tokens.

La rueda mueve la región bajo el puntero (cola → lista, inspector → inspector, PDF → visor y luego página). Verificado a 1440×1024, 1440×900, 1366×768 y 1920×1080. E2E de la Mesa 35/35 (incluye 390 px); `pruebas/vd-scroll.spec.ts`. Sin cambios de plantilla, lógica, reservas ni decisiones.

### 0.32.0 — 10 de noviembre de 2026

**Expediente V3 (`/practicas/:id`, capa A).** Cambian `features/practicas/expediente.component.ts` y un componente nuevo de la feature, `expediente-senal.component.ts`. Las vistas de dominio (`acta-`, `rut-`, `camara-estudiante`) no se tocaron: se montan con las mismas entradas y salidas. Llamadas, carga (input, tipos, captura guiada), decisiones, bitácora, cierre, vacante, ARL, transiciones y permisos son los de siempre.

- **Contexto:** migas «← Prácticas / Expediente»; kicker con FUR, periodo y estado SGP; nombre; modalidad, ciclo, programa, empresa y docente (o «sin docente asignado»); estado y señal con `sipra-senal-estado`; nota.
- **Atención:** «necesita una corrección» y «por qué está señalada» se muestran con línea de señal, sin caja.
- **Progreso:** Document Signal con un nodo por documento exigido, en el orden real de `avance.momentos` y sin tipos fijos.
  - Cada nodo muestra el estado en texto de `guiaDocumento`.
  - Es un botón que cambia a «Documentos», enfoca la fila y la resalta 1,2 s (`afterNextRender`).
  - En móvil pasa a lista vertical; con más de 8 nodos, desvanecido de desplazamiento.
  - Junto al rail, cifras reales (aprobados, cargados y pendientes, «de N») y condiciones de ARL y cierre.
- **Documentos:** pestañas como reglas con `aria-selected`; filas con hairline. El aprobado queda en silencio; la devolución lleva motivo con línea ámbar. Versiones y archivo en mono; estados con `sipra-senal-estado`. Carga con `sipra-carga-senal`; expediente fuera de alcance con `sipra-estado-vacio` y regreso.

**Kit V3:**

- `sipra-senal-estado`: entradas opcionales `tono`/`texto` y tonos de estado de documento, con el criterio de `sipra-estado` y sin lógica de dominio.
- `sipra-tira-metricas`: variante `estrecha`; en claro, el contexto usa `--text-secondary`.

Inicio y Prácticas se volvieron a medir sin cambios.

Los estilos del expediente se mantienen bajo el presupuesto de 12 kB por componente al separar el Document Signal; el presupuesto no se subió.

Contraste medido sobre píxeles: 32/32 en ambos temas; Inicio 21/21 y Prácticas 29/29. Pruebas: `expediente-v3.spec.ts`; web 340/340; 15 comprobaciones funcionales en navegador sin modificar datos.

### 0.31.0 — 10 de noviembre de 2026

**Prácticas V3 (lista, Operations Workspace).** Solo cambió `features/practicas/practicas.component.ts`, una pantalla hoja según el grafo. No toqué el expediente. La consulta, los 13 controles de filtro (con sus ids), la señal en el cliente, el orden, «Limpiar» y la navegación al expediente por el enlace del nombre son los de siempre. Cambia la presentación:

- **Encabezado compacto**, con la acción existente.
- **Franja de cifras del listado visible:** conteos directos de estado `activa` y de señal.
- **Barra de herramientas:** búsqueda de 38 px, «Filtros» con contador de filtros activos y un panel en divulgación progresiva (`aria-expanded`/`aria-controls`), señal, Filtrar, Limpiar y conteo.
- **Lista estructurada en `<table>`:**
  - estudiante (programa, ciclo, regional y FUR);
  - disparadores de señal con línea crítica (solo para internos);
  - práctica (modalidad y empresa), periodo y último movimiento, docente;
  - estado con punto + texto y el estado SGP;
  - telemetría de cargados/aprobados con microseñal de 40 px;
  - señal.

  La fila del estudiante lleva borde de señal. Las columnas secundarias salen por debajo de 1280 y 1180 px; por debajo de 900 px cada práctica se apila en una fila.
- **Vacíos:** se distinguen «Sin práctica registrada», «Sin resultados para estos filtros» (con «Limpiar filtros») y «Sin resultados». La carga usa Document Signal.

**Kit V3 compartido con Inicio**, extraído porque ambos lo necesitan exactamente igual. Inicio sustituyó sus versiones locales sin cambiar de apariencia.

- `shared/components/senal-estado.component.ts` (`sipra-senal-estado`, `tonoDe`);
- `tira-metricas.component.ts` (`sipra-tira-metricas`, variante `compacta`);
- `carga-senal.component.ts` (`sipra-carga-senal`);
- `estado-vacio.component.ts` (`sipra-estado-vacio`, Topology Orb).

Encabezado de sección y enlaces de acción no se extrajeron: solo Inicio los usa.

Contraste medido sobre píxeles: Prácticas 29/29 e Inicio 21/21 en ambos temas. En claro, la señal «ok» pasa a #06695d. Pruebas: `practicas-v3.spec.ts` (sin choques con clases globales, filtros e ids, divulgación, enlace real, tres vacíos, kit) y `inicio-v3.spec.ts` actualizado.

### 0.30.0 — 10 de noviembre de 2026

**Inicio V3 (Operations Home).** Solo cambió `features/inicio/inicio.component.ts`, una pantalla hoja según el grafo. Los datos, las llamadas y el orden de prioridad son los mismos; solo cambia la presentación:

- **Contexto sin caja:** rol, fecha y chip del periodo; saludo; ruta del rol.
- **«Siguiente paso»** (estudiante y auxiliar): el CTA primario de siempre, con chaflán, y *command links* con fila, metadato y flecha.
- **Franja de métricas:** las mismas cifras, con punto de señal y contexto «de N».
- **«Requiere tu atención»:** la lista priorizada, con estados en punto + texto y disparadores con línea crítica.
- **Para el estudiante, «Mi práctica»:** telemetría `aprobados/exigidos`, nodos por momento y la lista de `pendientes`, todos datos ya existentes en `avance`.
- **«Próximos hitos»:** envuelve `sipra-cronograma` sin modificarlo.
- **Estados:** vacío con Topology Orb; carga con Document Signal en vez de esqueleto.
- **Movimiento:** entrada de 220 ms y hover de 160 ms; nada se anima con movimiento reducido.

Las clases son propias porque los nombres genéricos de `estilos.css` (`.hero`, `.n`, `.t`, `.vacio`, `.cargando`, `.mono`, `.et`) chocaban con ellos; `pruebas/inicio-v3.spec.ts` lo vigila. Contraste medido sobre píxeles: coordinación 21/21 y estudiante 16/16 en ambos temas. En claro, el enlace usa #03587a y los avisos #7a4a00/#b8231f.

**Corrección del Kit V3:** con el rail replegado, `sipra-control-tema` y `sipra-control-cuenta` se encogían a 2–5 px como ítems flex. Ahora llevan `flex: none` y el punto del avatar se posiciona contra el botón.

### 0.29.0 — 10 de noviembre de 2026

Shell V3-02: primeros componentes del Kit V3 (opt-in, encapsulados, sin tocar hojas globales).

- **`shared/components/control-tema.component.ts`** (`sipra-control-tema`, variantes `rail`, `icono` y `etiqueta`). Es un `button role="switch"` («Tema claro» + `aria-checked`) que solo delega en `TemaService.alternar()`. Tiene pulgar e icono de 220 ms, micro‑señal y tooltip, y se queda quieto con movimiento reducido. Lo usan el rail y la barra móvil del shell y, ahora también, `/ingreso`, arriba a la derecha (la cabecera «Acceso institucional · ES-CO» se corre 48 px; el resto del login queda intacto).
- **`shared/components/control-cuenta.component.ts`** (`sipra-control-cuenta`, variantes `rail` y `barra`). Usa el patrón de divulgación: `aria-expanded`/`aria-controls`; Escape y clic fuera cierran; el foco va a «Cerrar sesión» al abrir y vuelve al disparador. El panel muestra «Usuario de prueba» (con `modo === 'abierto'`) o «Cuenta», junto con nombre, rol y «Cerrar sesión» con icono, que siempre llama a `SesionService.salir()`. «Cambiar usuario» sale del menú; la función sigue en el servicio. El avatar del rail lleva tooltip y una marca ámbar si la sesión es de prueba.
- **Corrección:** el menú anterior usaba `position: fixed` dentro del `.dock` (con `backdrop-filter` y `overflow: hidden`) y quedaba recortado. Ahora el panel se abre dentro del rail y el rail no se repliega mientras está abierto.
- **`TemaService`:** actualiza `<meta name="theme-color">` (`COLOR_BARRA`, los mismos valores que `tema-inicial.js`).
- **Pruebas:**
  - `tema.spec.ts`: alternancia, recarga y theme-color.
  - `kit-v3-controles.spec.ts`: rol, iniciales, un solo mecanismo de sesión y tema, y accesibilidad declarada.
  - web: 321/321.
  - E2E de Validación Documental: 35/35.
  - 28 comprobaciones de interacción en navegador: login y shell en ambos temas, primer pintado, persistencia, cuenta normal y de prueba, cierre, móvil 390 y movimiento reducido.

### 0.28.2 — 10 de noviembre de 2026

Auditoría de dependencias del frontend con el grafo de Graphify (solo lectura) para ordenar la migración a V3. Se registran dos pendientes visuales globales en §15.8: V3-01, control de tema en `/ingreso`, y V3-02, «Cerrar sesión» visible con usuarios de prueba. Sin cambios de código.

### 0.28.1 — 9 de noviembre de 2026

Incidente «aplicación sin estilos» en `localhost:4200`: el `ng serve` llevaba corriendo desde el 30 de octubre, antes del cambio de `styles` en `angular.json` (0.27.0), y servía un `styles.css` de 106 reglas sin tokens ni Geist. No era una regresión del código: tras reiniciarlo con `npm run dev:web` sirve las mismas 138 reglas, fuentes y tokens que el build de producción (ver §12). Se agrega `pruebas/estilos-globales.spec.ts`, que comprueba: las hojas globales y su orden en `angular.json`; que existan en disco; que ninguna configuración las reemplace; que no haya variables globales sin definir; los alias heredados; que el tema oscuro resuelva sin `data-theme`; y que todo selector sin encapsular quede anclado en `#vd-motor`. Sin cambios de CSS, backend ni lógica.

### 0.28.0 — 9 de noviembre de 2026

Validación documental V3 a 1440 × 1024 contra Figma F1/F2/F3 (ver §7.34): cola como Operations Feed, encabezado compacto, Document Signal y progreso, bahía del documento con barra técnica, inspector continuo, hoja de comparación, barra de decisión, estados vacío/carga y entorno con los blooms, la retícula y el campo de nodos del Figma. Login congelado. Sin cambios de backend, endpoints, permisos, reservas, migraciones ni reglas; el E2E de la Mesa sigue 35/35.

### 0.27.0 — 9 de noviembre de 2026

Dirección visual V3 (ver §7.34): tokens en tres capas con temas Dark/Light, Geist y Geist Mono autoalojadas, entorno CSS+SVG, command rail con selector de tema, login Signal Field con «Usuarios de prueba» solo en desarrollo, y Validación documental con Document Signal. Sin cambios de backend, migraciones ni reglas.

### 0.26.0 — 9 de noviembre de 2026

Mesa de Validación Documental unificada (ver §7.33): orquestación por estudiante + práctica sobre los motores EPS, Actas, RUT y Cámara, sin reemplazarlos ni duplicar sus reglas. Agregador de solo lectura (lectura por lotes, contrato normalizado, estado humano común por adaptadores, progreso, cola ordenada, supervisión, versiones bajo demanda), ruta `/validacion-documental`, reserva y decisión siguen siendo de cada motor. Se corrige el hueco del expediente tradicional (sin decisiones generales para tipos con motor especializado). Sin migración.

### 0.25.0 — 6 de noviembre de 2026

Cámara de Comercio, Bloque 4 (ver §7.32): el representante legal pasa a dato importante (no crítico); decisión humana atómica (aprobar, devolver, rechazar) reutilizando la infraestructura empresarial; Mesa de Cámara (bandeja, reserva, visor, comparación SIPRA ↔ Cámara, supervisión, recálculo y avisos de cambio de SIPRA); estado humano del estudiante y versiones. Migración 21 (solo amplía el CHECK de motivos de devolución). El camino general de decisión ya no decide la Cámara. Sin lector nuevo ni cambios de comportamiento en RUT, EPS y Actas.

### 0.24.0 — 6 de noviembre de 2026

Cámara de Comercio, Bloque 3 (ver §7.31): comparación Cámara ↔ SIPRA por variante (persona natural, matrícula de sociedad, existencia y representación) con resultado, criticidad y causa por campo, veredicto de comparación (no decide), huella de los datos de SIPRA, persistencia de la comparación y de su evidencia (idempotente), recálculo sin releer el PDF y flujo de carga completo (siempre en revisión). `L.T.D.A.` se reconoce como forma jurídica. Sin migración; lector, RUT, EPS y Actas sin cambios de comportamiento.

### 0.23.0 — 5 de noviembre de 2026

Cámara de Comercio, Bloque 2 (ver §7.30): lector local (texto nativo, OCR selectivo por palabra con confianza, firma PDF estructural, SHA-256), clasificación por contenido, extracción minimizada, persistencia (validación + evidencias de lectura y clasificación) e integración con la carga. `camara_comercio` pasa a solo local y sin autoaprobación. Corrección de la regla de factura del Bloque 1. Sin comparación, decisión ni Mesa; sin migración; EPS, Actas y RUT sin cambios de comportamiento.

### 0.22.0 — 5 de noviembre de 2026

Cámara de Comercio, Bloque 1 (solo dominio; ver §7.29). Clasificación: factura emitida por una Cámara y factura con título de certificado (`no_determinable`). Comparación: matrícula de persona natural contra el titular esperado; representante opcional en matrícula de sociedad e `informacion_insuficiente` en existencia y representación. Vigencia: `estadoRegistralDesdeEtiqueta`. Entidad: el tipo de certificado debe corresponder a la clasificación. Sin migración nueva, sin lector, frontend ni Mesa; EPS, Actas y RUT intactos.

### 0.21.1 — 4 de noviembre de 2026

Decisión arquitectónica registrada, sin cambios de código (ver §7.28): la revisión final será una **Mesa de Validación Documental** centrada en estudiante + práctica, como capa de orquestación sobre los motores especializados (EPS, Actas, RUT y Cámara, que conservan su dominio, decisiones, evidencia y reservas). Reserva por documento como preferencia inicial, sin cambiar el modelo actual. Contrato común que Cámara de Comercio debe cumplir. Sin ruta, frontend, agregador ni API de expediente.

### 0.21.0 — 4 de noviembre de 2026

Documentos empresariales, Bloque 5: frontend de la Mesa de RUT (ver §7.27). Pantalla propia con cola, visor autenticado, comparación SIPRA ↔ RUT, decisión (aprobar, devolver, rechazar) con justificación reforzada y catálogo de motivos de la API, versiones, evidencia, historial, supervisión y estado humano para el estudiante. La autenticidad se muestra siempre como no verificada. Campos aditivos de solo lectura en la API; sin migraciones, permisos nuevos, Cámara, RUES real ni cambios en el lector. Verificado con pruebas del frontend, E2E en Chrome (54 pasos) y responsive de 390 a 1920.

### 0.20.0 — 4 de noviembre de 2026

Documentos empresariales, Bloque 4: decisión humana del RUT y revisión operativa (ver §7.26). Estados `aprobado_manual`, `devuelto` y `rechazado`; decisión **atómica** (documento + validación + evidencia + auditoría en una transacción de PostgreSQL, avisos después del commit); reserva de 15 minutos con exclusión mutua en SQL; catálogo canónico de motivos de devolución en el dominio; justificación reforzada solo cuando se aparta de la recomendación; la recomendación nunca bloquea una decisión válida; estado humano para el estudiante sin datos técnicos; detalle SIPRA | RUT | RESULTADO con valores enmascarados, OCR dudoso nunca como «diferente» y QR sin «auténtico»; recálculo antes de decidir y constancia única de «datos de SIPRA cambiaron» tras una decisión. Operan los mismos roles que ya decidían el RUT (docente, coordinación, administración): el auxiliar no. `PATCH /documentos/:id/decision` ya no decide un RUT. Migración aditiva `1756000020000` (columnas y restricciones; `down()` se niega con decisiones). Sin Cámara, RUES real, frontend ni cambios en el lector.

### 0.19.2 — 3 de noviembre de 2026

Documentos empresariales, Bloque 3: comparación RUT ↔ SIPRA y flujo de carga (ver §7.25). Comparación por campo con criticidad y causa, solo con lectura confiable (dudosa o DV que no valida ⇒ información insuficiente), persona distinta ⇒ no aplica, documento incorrecto o no determinable ⇒ sin comparación; huella de lo que SIPRA decía para detectar cambios posteriores y recálculo sin releer el PDF (ronda nueva, evidencias anteriores intactas). El RUT entra al worker de carga con lectura local, queda en revisión (o error con código) y **ya no se autoaprueba ni sale a un proveedor externo**. El legado «año en curso» queda inventariado y sin retirar. Sin migraciones, Cámara, Mesa, frontend ni RUES.

### 0.19.1 — 3 de noviembre de 2026

Documentos empresariales, Bloque 2: lector local del RUT (ver §7.24). Lectura por geometría del formulario (digital y OCR), clasificación persona natural/jurídica por contenido con contradicciones ⇒ no determinable, NIT validado por DV sin corregirlo jamás (en OCR se descarta si no cuadra), DIVIPOLA por estructura, fecha de generación informativa, QR registrado sin abrirse, OCR conservador y confianza por campo; caso de uso que persiste la validación y sus evidencias de forma idempotente, con duplicados reportados. Sin migraciones, Cámara, Mesa, frontend ni RUES. Verificado con muestras reales fuera del repositorio, PDF sintéticos con el lector real y PostgreSQL desechable.

### 0.19.0 — 3 de noviembre de 2026

Documentos empresariales (RUT y Cámara de Comercio), Bloque 1: dominio, modelo de datos, políticas y persistencia (ver §7.23). Clasificación canónica por contenido (siete categorías, tres variantes de Cámara) con expectativa del estudiante separada de la verdad; RUT con vigencia indefinida (el legado «año en curso» se documenta y no se toca); Cámara con estado registral, renovación, antigüedad (política `camaraMaxDiasExpedicion`, por defecto `null`) y autenticidad como ejes separados; autenticidad `no_verificable` por defecto; modelo minimizado; DV como control; hash y duplicados reportados; migración aditiva `1756000019000` (dos tablas y un índice) y evidencias de solo inserción. Seguridad: el RUES simulado ya solo existe en dev y pruebas; en qa, pre y prod no devuelve datos. Sin lector, Mesa, pantallas ni cambios en EPS, Actas, FUR ni login.

### 0.18.4 — 30 de octubre de 2026

Cierre preliminar al piloto del módulo de Actas. (1) Los motivos de devolución tienen una sola fuente, el dominio, expuesta por `GET /actas-iniciacion/motivos-devolucion`; la pantalla ya no mantiene una copia y se prueba que usa el catálogo recibido. (2) El formulario de registro ya no marca por la persona quién asume la ARL: la modalidad solo sugiere, hay que elegir, y cambiar de modalidad no pisa la elección. Sin cambios en registros existentes, OCR, clasificación, firmas, reservas ni decisiones.

### 0.18.3 — 30 de octubre de 2026

Acta de iniciación, Bloque 5: experiencia de usuario (ver §7.22). Mesa de Actas en `/actas` (bandeja, visor autenticado, resumen, comparación SIPRA ↔ Acta, versiones/evidencia/historial por versión, decisiones con justificación reforzada, avisos de datos cambiados e inconsistencia operativa, supervisión, liberar reserva y corrección controlada de remuneración y responsable de la ARL), el Acta dentro del expediente del estudiante (qué pasó / qué hacer / reenvío) y mejor redacción de la sugerencia de ARL en el registro. API: los KPIs de la bandeja suman tomadas, por vencer y firmas pendientes; defecto corregido: la bandeja no mostraba la empresa asociada por `empresa_id`. Validación: pruebas web 112/112, E2E en Chrome real 52/52 sobre una base y un API desechables (sin tocar el API ni la base de desarrollo), lint y build sin advertencias.

### 0.18.2 — 30 de octubre de 2026

Acta de iniciación: la decisión humana pasa a ser **una operación atómica** (ver §7.22). Documento, validación (quién, cuándo, motivo, reserva liberada), evidencia y auditoría se confirman en una sola transacción de PostgreSQL con bloqueo de filas en orden fijo y comprobaciones dentro de ella; ante cualquier fallo intermedio, ROLLBACK completo. Reintentos y decisiones simultáneas: una confirma y las demás reciben 409 sin escribir nada. Notificación al estudiante y bitácora se hacen después del commit. Se detecta (sin corregir) el estado heredado «Documento decidido + Validación en revisión»: supervisión, bandeja y detalle lo marcan y el caso no se toma ni se decide. Sin migración nueva ni cambios de UX. Pruebas: fallos forzados en cada punto (A, B, C y entre auditorías) con las tres decisiones, retry, 2 y 10 decisiones simultáneas y decisiones mezcladas con reservas, en memoria y contra PostgreSQL local desechable.

### 0.18.1 — 30 de octubre de 2026

Acta de iniciación, Bloque 4: Mesa de Actas y API (ver §7.22). Reserva atómica de 15 minutos, bandeja con prioridad explicable (sin IA) y filtros, detalle con comparación SIPRA ↔ Acta, decisión humana única (aprobar / devolver con motivo del catálogo / rechazar; 40 caracteres para apartarse de la recomendación, la misma regla de EPS), supervisión (libres, tomados, por vencer, vencidos, por funcionario, por estado y por discrepancia), visor autenticado y estado humano para el estudiante. El acta solo se decide desde la Mesa y solo cuando está lista para revisión (antes, 409 sin crear validación). Con un acta cargada, remuneración y responsable de la ARL ya no se editan por la vía común: corrección controlada de coordinación/administración con justificación y auditoría; una validación sin decidir se recalcula en una ronda nueva y una decidida solo deja constancia (no se reabre). Compuerta del responsable de la ARL en el dominio de la práctica. Migración 18 verificada desde cero, con reversión (negada con evidencia de solo inserción) y con upgrade sobre datos existentes.

### 0.18.0 — 30 de octubre de 2026

Acta de iniciación de prácticas, Bloques 0–3 (ver §7.22). Dominio puro (clasificación por contenido con dos señales independientes para la ARL, extracción por etiqueta, comparación contra SIPRA, presencia probable de firmas), lectura 100 % local (pdf.js, OCR Tesseract, medición de zonas de firma; `ACTA_INICIO` pasa a procesamiento local y sin autoaprobación) y persistencia: `practicas.responsable_arl` (acuerdo explícito; el FUR pregunta «¿Quién asume la ARL?» y la modalidad solo sugiere; los registros históricos quedan en `NULL` sin backfill), `validaciones_acta_iniciacion` y `evidencias_validacion_acta` (solo inserción, idempotentes por documento y ronda, sin texto del documento ni imágenes de firma). La remuneración esperada es el campo existente `tipo_remuneracion`. Auditoría: `acta_procesada` y `responsable_arl_practica_actualizado`. Migraciones 16 y 17, verificadas desde cero, con reversión y con upgrade sobre datos existentes en un PostgreSQL local desechable. Corrección encontrada al leer un acta con OCR degradado: una obligación de ARL ya no se atribuye a una sección si no se reconocen las dos (antes podía afirmar la ARL contraria). Pendiente: probar con un acta diligenciada real y la Mesa (Bloque 4).

### 0.17.20 — 28 de octubre de 2026

Pulido visual y de accesibilidad (P3), solo frontend. Auditoría de contraste real en tema claro y oscuro (razón WCAG calculada sobre el fondo efectivo de cada texto): ningún texto queda bajo 4,5:1 (el mínimo medido es 4,67:1, en botones deshabilitados, exentos). El único incumplimiento era no textual: el borde de los campos (≈1,5:1 en claro, ≈2,2:1 en oscuro, por debajo del 3:1 de WCAG 1.4.11); ahora usa `--borde-campo`, derivado de los tokens existentes (3,45:1 claro, 6,84:1 oscuro), sin paleta nueva. Defectos corregidos: índice de Ayuda apilado letra por letra en móvil (especificidad CSS), «Cumplimiento» partido en la barra inferior, lista «A quién llamar hoy» de Inicio aplastada en móvil, botones y fechas de las ventanas de periodos superpuestos entre 900 y 1400 px, subtítulo del cronograma partido en 1024 px, pestañas de periodos ocultas por scroll horizontal, panel cerrado «Crear periodo» convertido en un botón (ya no es una tarjeta), placeholder largo de la búsqueda de Ayuda y campo de búsqueda con radio y alto del resto de campos. Se verificó en 7 anchos (1920, 1440, 1366, 1024, 768, 390, 360) × 2 temas: sin desborde horizontal, sin palabras partidas, sin texto recortado sin título; teclado y foco visible en periodos, `<details>` y banner móvil.

### 0.17.19 — 28 de octubre de 2026

Pasada UX del frontend (P1 y P2); solo presentación: ni API, ni modelos, ni reglas de negocio, ni permisos. P1: sidebar con pie siempre visible, inicio sin cifras para el estudiante, estados de documento en lenguaje humano (`guia-documento.ts`: qué pasó y qué hacer), bandeja de la Mesa con una insignia de problema por caso y discrepancias agrupadas por campo. P2: (A) la zona secundaria de la Mesa pasa a pestañas accesibles Versiones | Evidencia | Historial (Versiones por defecto; solo se dibuja el panel abierto; flechas, Inicio y Fin cambian de pestaña) y la evidencia se muestra sin códigos internos (`eps.util.ts`); (B) Gestión de periodos como maestro/detalle con pestañas Ventanas | Cronograma | Modalidades (de ~4.700 a ~940 px en 1440×900); (C) Ayuda abre en una categoría, índice fijo y lista «Todas» por tandas (de ~6.500 a ~1.440 px); (D) Registrar práctica por secciones reales (Datos de la práctica, Fechas, Funciones) con aviso de qué falta; (E) ARL con requisitos listados y «qué documentos no se aceptan» plegado; (G) las alertas del análisis (`banderas.ts`, 39 códigos C0–C3) se traducen y el código queda solo en el `title` para diagnóstico; (H) el banner «Ambiente de pruebas» se compacta bajo 768 px con botón «Detalle» (`aria-expanded`). Validación: pruebas web 69/69, lint sin advertencias, build sin advertencias, E2E de la Mesa 26/26 en entorno aislado (esquema desechable, ya borrado) y barrido en 1920×1080, 1440×900, 1366×768, 1024×768, 768×1024 y 390×844 en tema oscuro y claro sin desborde horizontal.

### 0.17.18 — 28 de octubre de 2026

Clasificación documental local previa a ADRES. Un archivo cargado como certificado de EPS se clasifica por su CONTENIDO (no por el nombre del archivo) con señales ponderadas, en `clasificacion-documental-eps.domain-service.ts`: `certificado_eps_probable`, `documento_incorrecto` (se leyó y trae señales fuertes de otro tipo —laboral, tributario— con pocas de afiliación) o `no_determinable` (vacío, ilegible, ambiguo o señales contradictorias; NO es «incorrecto»). Nombrar una EPS casi no pesa: una EPS también emite cartas laborales. El veredicto y sus códigos de motivo (sin texto) viajan en `datosExtraidos.tipoDocumentoDetectado`/`motivosClasificacion` (jsonb: sin migración) y en la evidencia de lectura. Con `documento_incorrecto`: recomendación única «Documento incorrecto», una sola discrepancia documental, la lectura sigue siendo «leída», y ADRES queda «no requerido» (no «pendiente», sin botón; el API responde 409 al intentar prepararla). `no_determinable` tampoco consulta ADRES hasta la revisión de una persona. Validaciones anteriores a la clasificación conservan su comportamiento. La decisión (devolver) sigue siendo humana. Además, `pdfjs.worker.js` pasaba `maxPixeles` como `maxImageSize` y pdf.js no dibujaba las imágenes incrustadas de más de 4 Mpx (un escaneo a 300 dpi): la página salía en blanco y el OCR no leía nada; ahora el tope de la imagen incrustada es ×6 (el de la página rasterizada no cambia). Un evento de clasificación como tipo de evidencia propio exigiría ampliar el `CHECK` de `evidencias_validacion_eps` (como en la migración 1756000012000); por ahora el veredicto va dentro de la evidencia de lectura.

### 0.17.17 — 28 de octubre de 2026

Discrepancias de la Mesa: cada una aparece una sola vez. Con tres fuentes que difieren hay hasta tres pares legítimos (SIPRA–ADRES, certificado–ADRES, SIPRA–certificado) con el mismo título, y parecían repetidas. `construirDiscrepancias` añade `codigo` y `fuentes` a cada una y las deduplica con una clave determinística (campo · causa · fuentes ordenadas · severidad; nunca el texto visible), de modo que el mismo par por dos caminos o escrito al revés cuenta una vez y pares distintos se conservan. La Mesa agrupa en pantalla el mismo campo y causa bajo un solo título, con una línea por par.

### 0.17.16 — 28 de octubre de 2026

Resultado de ADRES (PDF de la consulta BDUA) leído como TABLA. Causa: pdf.js entrega cada celda como fragmentos sueltos y las etiquetas salen partidas («TIPO DE» / «IDENTIFICACIÓN»); el parser tomaba «IDENTIFICACIÓN» como la etiqueta del número y leía «CC» como su valor (sin documento), y «REGIMEN» leía «FECHA DE» (otro fragmento de etiqueta). Además la tabla de afiliación es HORIZONTAL (encabezados y luego la fila de datos). Ahora `extraerDatosAdres`: (1) normaliza líneas, (2) reconstruye etiquetas partidas (hasta 4 líneas, gana la conocida más larga), (3) lee la tabla vertical (etiqueta → valor) y la horizontal (encabezados → datos en el mismo orden), (4) valida cada valor por su FORMA (tipo CC/TI/CE/RC/PA, número, estado, régimen, fechas, tipo de afiliado; un valor que no la tiene queda `null` y no desplaza a los demás), (5) reconstruye la entidad de varias líneas y arma `nombre` = nombres + apellidos (se conservan por separado). `31/12/2999` en la finalización = la afiliación continúa (`afiliacionContinua`; la fecha original se conserva). La fecha de impresión se lee en MM/DD/AAAA si el día no cabe como mes. `claveEps` ignora «CAJA DE COMPENSACIÓN FAMILIAR» (ADRES) para reconocer «EPS Compensar». La Mesa muestra los campos leídos (`adres.resultado`; documento y nombre solo con el caso tomado).

### 0.17.15 — 28 de octubre de 2026

OCR de certificados escaneados. Causa: la confianza de los campos leídos por OCR (media × 0,9) quedaba bajo el mínimo de comparación (0,70) con medias de hasta 77, y `construirDatosExtraidosEps` descartaba todos los campos aunque la extracción los tuviera. Corregido (media, techo 0,85). Parser: tratamiento y paréntesis dañados («ElLa) Señora)»), `CERTIFICA QUE:`, logotipo partido («Alian Salud» / «eps»), firma «X EPS.», fecha en prosa («a los N días del mes de … del año AAAA»), «Tipo afiliado», etiquetas dañadas («Tipc de Aniado»); la fecha de afiliación nunca es la de expedición. OCR escalonado y determinístico con criterio de suficiencia por campos clave, segmentación automática explícita (PSM 3) y variantes `bloque` y `reforzada`. Pruebas: parser (variantes), estrategia (mock), regresión de la confianza y un escaneado sintético «ALIAN SALUD» de extremo a extremo.

### 0.17.14 — 28 de octubre de 2026

- **ADRES:** «Abrir el portal oficial» apunta a `https://www.adres.gov.co/consulte-su-eps`. La URL vive solo en `PORTAL_ADRES_OFICIAL` (se retiró `ADRES_PORTAL_URL`); el validador rechaza http, dominios que imiten a ADRES, credenciales, query y fragmento.
- **Mesa, «Datos extraídos» vacíos:** la causa fue un archivo idéntico a otro ya presentado (`C0_HASH_DUPLICADO`): el pipeline lo detiene antes de leerlo y la validación queda «procesada» con todos los campos nulos, que la Mesa pintaba como «—» y «Método de lectura: Sin determinar». El detalle devuelve ahora `certificado.lectura` (`leida` · `sin_lectura` · `pendiente` · `fallida`, con motivo) y la Mesa muestra «Procesamiento pendiente», «Procesamiento fallido» o «Certificado sin lectura» con su causa, sin rejilla vacía. No se copian datos de otra versión ni se cambia la extracción.

### 0.17.13 — 28 de octubre de 2026

Mesa EPS, segunda pasada de UX (§7.21.13), solo presentación: variante de contenido ancho para `/eps` en el armazón, bandeja compacta fija junto al detalle (240–288 px), revisión adaptable por *container queries* (comparación en tabla con ancho suficiente), secundarias y tiempos más compactos, pasos de ADRES plegados. Sin cambios de backend ni de lógica.

### 0.17.12 — 27 de octubre de 2026

Estación de trabajo de la Mesa EPS (§7.21.13). Solo presentación, sin cambios de lógica ni de backend:

- Detalle en dos columnas (certificado fijo + revisión), comparación por campo sin palabras partidas, discrepancias y datos extraídos compactos, historial con «ver completo», versiones en pastillas y barra de decisión fija.
- Lista de casos más angosta y compacta (se oculta con un caso abierto en escritorio); cabecera y KPI más bajos.
- Reducción medida a 1440×900: de ≈ 6.540 px a ≈ 3.250 px de página; probado en 1440, 1366, 1024 y 390 px, en oscuro y claro, con datos de peor caso.

### 0.17.11 — 27 de octubre de 2026

Prueba manual con certificados reales de EPS (§7.21.12). Sin despliegue y sin migraciones nuevas:

- **Extractor local** por líneas para certificados tipo tabla, con tildes dañadas y texto fragmentado; `tipo_afiliado` y `RC`; la fecha de ingreso a la EPS nunca se toma por la de expedición; OCR local de respaldo cuando el texto digital no da los campos clave.
- **Comparación:** dato ausente = «información insuficiente», nunca «coincide»; columna «Certificado vs SIPRA».
- **Recomendación** con orden explícito (incorrecto > crítica > vencido > insuficiente > autenticidad > ADRES) y «También aplica».
- **Vigencia** explicada (fecha de expedición, días y regla institucional).
- **Visor:** vista previa grande sin barra duplicada y vista ampliada modal.
- **Sesión:** menú de cuenta en el encabezado con «Cambiar usuario» y «Cerrar sesión».
- **Pruebas nuevas:** formatos reales (12 casos), PDF sintético real por pdf.js, OCR de respaldo, orden de la recomendación, sesión.

### 0.17.10 — 27 de octubre de 2026

Fase 6 EPS · piloto controlado, seguridad, rendimiento y preparación (§7.21). Sin despliegue, sin migraciones en ambientes reales:

- **Smoke de arranque real** del JS compilado (detecta los dos defectos de la Fase 3 por mutación) y CI ampliado: pruebas web, smoke, `test:pg`, migraciones EPS.
- **Migraciones** verificadas desde cero, con reversión controlada del bloque EPS y upgrade desde pre-EPS con datos sintéticos (`verificar:migraciones`).
- **Interruptores de incidente** (`EPS_VALIDACION_HABILITADA`, `ADRES_ASISTIDO_HABILITADO`, `EPS_OCR_HABILITADO`), autoaprobación imposible de encender, `ADRES_FRESCURA_DIAS` y `EPS_RETENCION_DIAS` como políticas pendientes; la frescura muestra «consultada hace X días».
- **Correcciones:** brechas SSRF (rangos de transición), supervisión sin interruptor, KPI topados en 2.000 casos (ahora conteo exacto y aviso).
- **Pruebas nuevas:** regresión estática ADRES/EPS/retención, seguridad de archivos hostiles, PII en logs y auditoría, matriz de autorización e IDOR, recomendación ≠ decisión, recuperación de errores, reinicio.
- **Herramientas:** `carga:mesa`, `lectura:benchmark:concurrente`, `piloto:evaluar` y la carpeta `pilot-data/` (fuera de Git). Métricas EPS sin PII (incluye el modo sombra de candidatos).

### 0.17.9 — 27 de octubre de 2026

Fase 5 EPS · Mesa operativa de validación para funcionarios (§7.20):

- Mesa `/eps`: KPIs, vistas «Mis casos», filtros y búsqueda, prioridad transparente, reserva, **tomar siguiente atómico**,
  visor protegido, comparación triple, discrepancias, recomendación (ayuda, no decisión), ADRES asistido, decisiones con
  justificación reforzada, historial, versiones, supervisión y tiempos.
- Migración `1756000015000` (no ejecutada en base real); nueva auditoría `decision_eps_contexto`; rutas `/api/v1/mesa-eps`.
- P‑73 cerrado solo para el visor; sesión en `localStorage` sin cambios.
- Pruebas de frontend mínimas (`node --test` + esbuild) y E2E en Chrome real por CDP.
- Corregidos dos defectos de arranque heredados de la Fase 3 (imports tardíos en `app.module.ts`; `@Inject` del registro de verificadores).

### 0.17.8 — 26 de octubre de 2026

Fase 4 EPS · consulta ADRES asistida y evidencia de afiliación (sin automatizar CAPTCHA, sin endpoints privados):

- **Consulta ADRES asistida** (§7.18): preparar (identificador de un solo uso), abrir el portal oficial en el
  navegador de la persona, cargar el resultado como PDF, lectura local, contraste triple, recomendación.
- **Estado ADRES** propio en `ValidacionEps` y **fuente de la afiliación** (`verificador_oficial` / `adres_bdua`).
- Migración `1756000014000` (no ejecutada en base real), evidencia `adres`, auditoría y rutas
  `validaciones-eps/adres/bandeja`, `:id/adres/preparar`, `:id/adres/resultado`, `:id/adres/procesar`.
- **Interfaz mínima** `/eps` (bandeja, consultar, cargar resultado, comparación).
- **Spike de la extensión de Chrome** (§7.19): VIABLE CON RIESGOS, no recomendada por ahora.
- **Pendientes (Fase 5):** Mesa EPS completa, política de frescura de ADRES, política de retención de EPS,
  verificadores oficiales de EPS cuando existan, pruebas con resultados reales anonimizados.

### 0.17.7 — 26 de octubre de 2026

Fase 3 EPS · verificación oficial de autenticidad (sin ADRES, sin RUAF, sin CAPTCHA, sin scraping):

- **Registro de verificadores** (allowlist exacta) y puerto `VerificadorCertificadoEpsPort`; **inventario
  vacío**: no se confirmó ningún mecanismo oficial de EPS (§7.17). Verificación apagada por defecto.
- **`ClienteHttpSeguro`** con defensa SSRF, DNS fijado en la conexión, redirecciones revalidadas, límites de
  tiempo y tamaño.
- **Conclusiones por capacidades declaradas**: autenticidad ≠ afiliación; fallos de red ≠ certificado falso.
- Comparación fuente ↔ certificado ↔ SIPRA con discrepancias estructuradas; aliases de EPS solo aprobados.
- **Migración `1756000013000`** (no ejecutada en base real), evidencia `respuesta_eps`, auditoría de
  verificación, ruta de reintento para operación y campos nuevos en el DTO de operación.
- **Pendientes (Fase 4):** ADRES asistido; alta documentada de verificadores oficiales con su adaptador;
  política de retención de EPS.

### 0.17.6 — 26 de octubre de 2026

Fase 2 EPS · lectura documental local (sin consultas externas, sin ADRES, sin aprobación automática):

- **Lectura local** del certificado de EPS: texto nativo (pdf.js en un hilo aislado), rasterización con
  límites, QR (ZXing) y OCR (Tesseract, modelo `spa` empaquetado) solo como respaldo (§7.16).
- **Dependencias nuevas** (`apps/api`): `pdfjs-dist`, `@napi-rs/canvas`, `tesseract.js`,
  `@tesseract.js-data/spa`. Sin red en ejecución.
- **Trazabilidad por fuente** en `datosExtraidos.fuentes`; discrepancias `fuentes_distintas`.
- **Evidencias** `texto_pdf`, `ocr` y `qr`; migración `1756000012000` (no ejecutada en base real; aplicada,
  revertida y reaplicada en PostgreSQL desechable). Estado `procesando`/`error` del procesamiento.
- **Seguridad:** contenido de QR clasificado sin seguirlo; URLs sin parámetros; prueba de ausencia de red.
- Herramientas: `npm run lectura:benchmark`; `test:pg` verifica también la evidencia `ocr`.
- **Pendientes:** verificadores reales de QR y ADRES (Fase 3); bandeja visual; retención de EPS.

### 0.17.5 — 26 de octubre de 2026

Fase 1 EPS · fundaciones de dominio, idempotencia y modelo de validación (sin QR, OCR, consultas
a EPS/ADRES/RUAF, extensión ni IA externa para EPS):

- **Idempotencia del pipeline** y **protección de decisiones terminales** (§4.2, §7.15).
- **Modelo `ValidacionEps` / `EvidenciaValidacionEps`** con ejes separados, normalización y
  comparación interna, regla de candidatura sin efecto real, reserva por funcionario (§7.15).
- **Autorización:** el auxiliar decide solo `certificado_eps` (§5); `certificado_eps` deja de
  autoaprobarse en el pipeline común y se procesa en local, sin proveedor externo.
- **Colas:** `sipra-documentos-<ambiente>` y `sipra-lote-<ambiente>` en ambos scripts de GCP
  (no ejecutados).
- **Migración `1756000011000`** (no ejecutada en base real); cadena completa, incluida la de
  consentimiento `1756000010000`, aplicada, revertida y reaplicada en un PostgreSQL desechable.
- **Auditoría:** `validacion_eps_iniciada/procesada/asignada/liberada`, `evidencia_eps_registrada`,
  `decision_eps`, siempre por identificadores.
- **Pendientes:** retención EPS; lector de PDF/OCR (Fase 2); verificadores de QR/ADRES; bandeja
  visual; la sincronización decisión-documento ↔ validación no es transaccional (si falla, se
  registra y la decisión del documento prevalece).

### 0.17.4 — 26 de octubre de 2026

Fase 3 · P0-B2, consentimiento versionado y minimización de datos:

- **Consentimiento** (§6.7): políticas versionadas y eventos append-only, migración
  `1756000010000` (creada, **no ejecutada**), endpoints, auditoría y cumplimiento de la
  obligación `AUTORIZACION_TRATAMIENTO`. Compuerta de carga detrás de
  `CONSENTIMIENTO_BLOQUEA_CARGUE=false`. Sin texto jurídico.
- **Minimización** (§6.6): proyección por rol de la práctica (auxiliar, empresa,
  extensión) y de la ficha de empresa para la propia empresa. DT §5: extensión y
  auxiliar dejan de figurar con «puntaje y banderas internas» (el auxiliar nunca las
  recibió; extensión sí, hasta ahora).
- **Registros:** sin correos en los registros operativos de notificaciones y del token
  de servicio.
- El expediente, la lista de prácticas y la ficha de empresa del frontend toleran los
  campos reservados (sin «0 %» ni «sin docente» engañosos).
- **Pendientes:** texto aprobado por Jurídica; pantalla de aceptación; activar el
  bloqueo; ejecutar la migración; el driver `consola` de correo escribe mensajes
  completos en el registro (solo debe usarse en desarrollo).

### 0.17.3 — 26 de octubre de 2026

Fase 3 · P0-B1, autorización y superficie de seguridad:

- **Política de acceso explícita:** `@Autenticado()` nuevo; `RolesGuard` falla
  cerrado; meta-prueba de todas las rutas (§6.4).
- **Empresas:** `GET /empresas` y `/:id` solo para administración, coordinación,
  extensión y la propia empresa (controlador y caso de uso). Estudiantes, docentes
  y auxiliares reciben la empresa de su práctica dentro del expediente.
- **Documentos:** acceso por función (§6.5). `POST documentos/practica/:id` ya no
  admite empresa, extensión ni auxiliar (empresa y extensión podían cargar si veían
  la práctica). El expediente del frontend tolera la ausencia de documentos y de
  bitácora.
- **Bitácora:** auxiliar y extensión ya no la leen (controlador y caso de uso).
- **Cartas:** extensión deja de generarlas y consultarlas (DT §5).
- **Worker, métricas, Swagger, enlaces firmados y nginx** (§6.4 y §6.5); en nginx las
  cabeceras de seguridad se repiten en los bloques con `add_header` propio.
- **`verificarTokenDeServicio`** exige la audiencia (`WORKER_URL`) y no falla con 500
  ante un token ilegible.
- `cloudbuild.yaml` fija `METRICAS_HABILITADAS=false` hasta que exista el token en
  Secret Manager.
- **Pendientes conocidos (fuera de P0-B1):** `/vistas/sinu/estudiante` y
  `/vistas/sinu/matriculas` no acotan por escuela (falta el mapeo programa–escuela);
  cartas y consolidado de ARL tampoco acotan por escuela; la proyección de práctica
  para `empresa` incluye `nota` y `avance`; consentimiento de datos (P0-B2); cookie
  HttpOnly, CSRF y revocación de sesión; CSP; límite de peticiones.

### 0.17.2 — 26 de octubre de 2026

Fase 3 · P0-A, autenticación (rama `fase3/p0-a-autenticacion`):

- **OIDC de extremo a extremo.** El callback devolvía JSON al navegador y el SPA
  nunca recibía la sesión. Ahora Google regresa al frontend
  (`/ingreso/callback`, `IngresoCallbackComponent`), que reenvía `code` y
  `state` por `POST /auth/oidc/callback`; el SPA usa `establecer()`.
- **`state` firmado** con `csrf` y `nonce` independientes y vencimiento (§9.5);
  el cliente lo compara y el servidor lo verifica. **`nonce` obligatorio**: antes
  la comprobación se omitía porque Google no devuelve `nonce` en la URL.
- **Modo abierto solo en `dev` y con tres llaves** (§9.1). `AUTH_MODO` y
  `SIPRA_AMBIENTE` pierden su valor por defecto; nueva variable
  `AUTH_ABIERTO_CONFIRMADO`. `qa` deja de admitirlo. `cloudbuild.yaml`,
  `desplegar.sh`, `desplegar.yml`, `ci.yml`, `aprovisionar-ambiente.sh` y
  `.env.example` se ajustaron.
- Pruebas: `oidc-service.spec.ts` y `auth-controller.spec.ts` nuevos; la matriz
  del modo abierto en `configuracion-entorno.spec.ts`.
- **Pendiente:** validación contra Google real (§9.6); uso único del `state`
  con Redis (§9.5); pruebas del frontend; sesión (§9.7).

### 0.17.1 — 14 de octubre de 2026

Repositorio independiente:

- SIPRA PRÁCTICAS deja de ser la carpeta `sipra/` del repositorio
  `Productoacademico` y pasa al repositorio privado
  `ironfuentes-netizen/sipra-practicas`, con su historial completo (57
  commits, separados con `git subtree split`); la rama principal es `main`.
- Los flujos de GitHub Actions entran al repositorio como
  `.github/workflows/ci.yml` y `.github/workflows/desplegar.yml` (antes
  `sipra-ci.yml` y `sipra-desplegar.yml` en la raíz del repositorio original),
  sin filtros de rutas y ejecutándose desde la raíz.
- Referencias actualizadas en el encabezado, §15 (P-59 y P-67 resueltos,
  totales descontados), §16 (decisión del repositorio), §20 (acceso,
  clonación, ubicación de los flujos), README y CLAUDE.md. El commit de
  referencia `4fff78f` del repositorio original equivale aquí a `161ef40`.
- La primera ejecución de `ci.yml` en la historia del proyecto destapó una
  verificación vacía: el paso «Verificar que la auditoría sea inmutable»
  hacía `UPDATE auditoria` sobre una tabla sin filas (las semillas no
  escriben auditoría) y, como la protección es un disparador por fila, el
  `UPDATE` de 0 filas «pasaba» y el paso fallaba al revés. Ahora inserta una
  fila de prueba y exige que el rechazo venga del disparador; la compuerta
  ARL exige que el `INSERT` falle por `ck_practicas_compuerta_arl` y no por
  otro error. Ambos pasos se probaron en local contra una copia de la base,
  incluido el caso negativo (sin disparador, el paso falla). Con el arreglo,
  la integración continua quedó en verde (ejecución 38628704343: lint, pruebas
  y compilación; aislamiento; migraciones; escaneo de secretos). El flujo de
  despliegue sigue fallando en la autenticación con Google por los valores
  `PENDIENTE` (P-03).
- Correcciones tras una revisión cruzada del repositorio independiente (cinco
  revisores y dos refutadores por hallazgo): §2.1, §10.3, §12 y §20.1 dejan de
  suponer la carpeta `sipra/`; §10.9 documenta cómo volver a atar el proveedor
  de identidades de Google al repositorio nuevo y `arranque-unico.sh` lo hace
  solo (valor por defecto de `REPO_GITHUB` y actualización del proveedor si ya
  existe); la verificación de la compuerta ARL en `ci.yml` usa una modalidad
  vigente (`pasantia`) en lugar de la retirada `empresarial`; `.env.example`
  define `CORREO_DRIVER` una sola vez; la semilla nombra a la coordinadora de
  consulta igual que el README y el ambiente de pruebas; cifras de pruebas
  (175 y 225 → 583) y totales por grupo recalculados desde los ítems (A 44 – 72,
  D 32 – 50); el volcado de datos sintéticos del paquete incluye `obligaciones`
  y `vacantes`.
- Fuera de eso no hay cambios funcionales: el código de la aplicación es el
  mismo del último commit del repositorio original (`5ec8936`, aquí `4617479`).

### 0.17 — 13 de octubre de 2026

Paquete de transferencia del proyecto a otro ingeniero:

- Sección 20, **Guía de transferencia**: qué se entrega, accesos que pedir,
  primer día, mapa del código, cómo se hacen los cambios habituales, flujos de
  punta a punta, operación y diagnóstico, decisiones abiertas y glosario.
- Sección 15 reescrita como **backlog verificado contra el código**: 78
  ítems en cinco grupos, construidos por seis revisiones independientes del
  repositorio y contrastados por cuatro verificadores; estados por módulo
  corregidos (M1, M4b, M10 y M12 pasan a parciales) y doce hallazgos que
  cambian el panorama (SIPRA no está en `main`, el flujo de despliegue de
  GitHub Actions nunca ha funcionado, OIDC no cierra de extremo a extremo,
  Cloud Tasks nunca se ha ejercitado, el consentimiento de datos no tiene
  flujo de aceptación, entre otros).
- Coherencia documental: la restricción de la compuerta ARL cita las
  modalidades reales (`validacion_experiencia`, `combinacion_funciones`); la
  transición a `finalizada` queda marcada como arista sin uso; el índice
  incluye las secciones 19 y 20; la etiqueta muerta `homologacion_experiencia`
  sale de la web.
- Paquete exportado fuera del repositorio: documentación en Markdown, Word y
  PDF (técnico, resumen ejecutivo, anexo de inventario, pendientes), código
  fuente y flujos de GitHub Actions, esquema SQL exacto, diccionario de datos
  generado, diagrama entidad‑relación, datos sintéticos, especificación
  OpenAPI y 43 capturas de pantalla.

### 0.16 — 9 de octubre de 2026

Lectura documental asistida con OpenAI (sección 19):

- Driver `IA_DRIVER=openai` sobre la Responses API: PDF o imagen en base64,
  salida JSON estricta, reintento único de fallos transitorios, costo por
  lectura a partir del `usage` real y la tabla de tarifas vigente.
- Base de conocimiento documental (`ConocimientoDocumentalDomainService`):
  la instrucción por tipo sale de los criterios del manual; los campos por
  tipo pasan al dominio (`campos-extraccion.ts`) con su semántica. Se amplían
  los campos de contrato de aprendizaje, certificado laboral con funciones,
  contrato laboral, carta de finalización, PSO‑F012 y seguro internacional.
- Pipeline: los criterios en «no» se convierten en banderas altas; los tipos
  sin campos van siempre a revisión humana; una falla del proveedor ya no
  deja el documento en banda verde (antes bandera media → auto‑aprobado);
  tope diario de gasto como parámetro operativo `ia.tope_diario_usd`; la
  lectura se guarda con `leidoEn` y se conserva aunque el documento resulte
  ilegible; el motivo de ilegibilidad llega al estudiante.
- Costos: tarifas verificadas, estimador por estudiante y modalidad,
  comparativa de modelos, gasto real agrupado (`/costos-ia/*`) y página
  **Costos de IA** (administración y coordinación) con conversión a pesos.
- Expediente: distintivo «Revisión manual requerida» y bloque de lectura
  asistida para roles internos; DTO con `lectura`.
- Diagnóstico de administración comprueba llave y modelo; `desplegar.sh`
  acepta `IA_DRIVER=openai` y exige el secreto `sipra-<ambiente>-openai`;
  Cloud Build parametriza `_IA_DRIVER` y `_OPENAI_MODELO`.
- Lector simulado: descomprime los flujos Flate y lee cadenas hexadecimales,
  con lo que extrae campos de PDF generados por pdfkit y similares; más
  patrones de tipo. El adaptador de Anthropic comparte la base de
  conocimiento y devuelve los mismos hallazgos que el de OpenAI.
- Robustez del adaptador: respeta `Retry-After`, baja el esfuerzo de
  razonamiento si el modelo lo rechaza, reintenta sin `detail` si la API no lo
  admite, registra el gasto de respuestas inservibles (incompletas,
  rehusadas) como lectura fallida y deja como «no determinable» todo criterio
  que el modelo omita. Las variantes `-pro`/`-codex` no heredan la tarifa del
  modelo base.
- Arnés `npm run ia:evaluar` con corpus sintético; pruebas nuevas del
  adaptador, la base de conocimiento, el estimador y el pipeline.
- Revisión adversaria (98 agentes, 18 hallazgos confirmados) y correcciones:
  techo del tope diario en el ambiente abierto, límite de lecturas por
  práctica y día, alcance por escuela y sin cédulas en Costos de IA, modelo
  sin tarifa valorado con tarifa de respaldo y rechazado al arrancar, esfuerzo
  de razonamiento resuelto por modelo y salvaguarda que lee `error.param`,
  petición mínima real en el diagnóstico, saneamiento de llaves en mensajes
  de error, parámetros de consulta validados, lectura minimizada al purgar,
  reglas de tokens por imagen corregidas (reducción proporcional, lado máximo
  de Astra, redondeo en mosaicos, presupuesto de los modelos deprecados),
  esquema y mensaje en el estimador, validación temprana en `desplegar.sh`,
  `--no-cpu-throttling` y Cloud Build con `simulado` por defecto. 122
  pruebas más (583 en total); la configuración de Costos de IA muestra el
  esfuerzo efectivo y las fechas sin hora del filtro se interpretan como
  días de Colombia.

### 0.15.2 — 7 de octubre de 2026

Preparación del ambiente de pruebas para las auditorías:

- El selector de ingreso del ambiente abierto lista **todas** las personas de
  cada perfil («Entrar como»), con lo que las distingue; la API devuelve
  `usuarios` por perfil.
- El guion de despliegue **crea el bucket privado de documentos** si no
  existe: en dev no existía y cada carga fallaba con un 500. La API responde
  ahora con un 503 explícito cuando el almacenamiento no está disponible.
- Enlaces de documentos en Cloud Storage: si la identidad no puede firmar URL
  del bucket, el enlace lo firma la API y el archivo se sirve a través de
  ella; la ruta de descarga ya no es exclusiva del almacenamiento local.
- El extractor simulado (`IA_DRIVER=simulado`) deja de marcar como ilegibles
  los PDF escaneados o sin los campos esperados: pasan a **revisión humana**
  con los campos ausentes señalados. «Ilegible» queda para archivos vacíos o
  truncados. Así el ambiente de pruebas no devuelve documentos válidos.
  Un documento del que no se leyó nada recibe la bandera
  `C2_SIN_LECTURA_AUTOMATICA` (severidad alta): nunca se aprueba solo.
- Dockerfiles con reintentos de npm; nginx sirve el manifiesto con su tipo.
- README: ambiente de pruebas en la nube, enlaces y usuarios.

### 0.15 — 5 de octubre de 2026

Capa de movimiento y respuesta de la interfaz (sección 18.5): avisos
flotantes con `AvisosService` en lugar de franjas fijas en todas las
pantallas; esqueletos de carga; entrada escalonada de tarjetas y listas;
transiciones entre vistas con marco estable; cambio de tema con revelado
circular e icono; respuesta al tacto en botones, filas y barras de avance;
pestañas animadas en el expediente; botones con indicador de guardado y
validación en vivo del formulario de PQRS. Sin cambios en la API.
Verificación: lint y compilación de producción, recorrido local con capturas
y prueba de interacción del aviso flotante.

### 0.14 — 5 de octubre de 2026

Paquete de diseño oscuro SIPRA v1.0 aplicado a la interfaz (sección 18):
tokens de color, radios y espaciado; DejaVu Sans como `SipraSans` en WOFF2;
símbolo y descriptor «Prácticas y empleo CUN» en el panel lateral y el ingreso;
favicon, iconos de aplicación y manifiesto; sprite de 24 iconos en el menú;
ilustraciones en el ingreso y en los estados vacíos; botones, campos,
etiquetas y foco según las fichas 10 y 11; tema oscuro predeterminado con
alternativa clara derivada. Sin cambios en la API ni en las reglas del
proceso. Verificación: lint y compilación de producción de la web, recorrido
local con capturas de escritorio y móvil.


### 0.1 — 28 de agosto de 2026

Fundación del proyecto. Corresponde a las semanas 1 a 3 del plan de ocho
semanas (gobierno y arquitectura, modelo de datos y seguridad, prácticas y
cumplimiento), con adelantos de las semanas 4 a 7.

**Arquitectura y base**
- Monorepo con espacios de trabajo de npm.
- Backend NestJS 11 sobre Fastify, arquitectura hexagonal, regla de dependencia
  impuesta por ESLint.
- Frontend Angular 20 con componentes standalone, signals, `OnPush` y carga
  perezosa de todas las features.
- Dos migraciones de TypeORM: esquema inicial y rol de mínimo privilegio.

**Dominio**
- Entidades: `Practica`, `Documento`, `Empresa`, `Obligacion`, `Usuario`,
  `Vacante`, auditoría.
- Servicios de dominio: obligaciones, acompañamiento, antidiscriminación,
  forense.
- Objeto de valor `Nit` con el algoritmo DIAN.

**Seguridad**
- Compuerta ARL en dominio y en base.
- Auditoría inmutable por disparador y por permisos.
- Alcance aplicado en la consulta; filtrado de columnas en el servidor.
- Validación de configuración que prohíbe el modo abierto en `pre` y `prod`.

**Pipeline**
- Capas 0, 1, 2, 3 y 5 implementadas. Cortocircuito ante bandera crítica.
- Captura guiada en el navegador con varianza del Laplaciano.
- Tres resultados: aprobado, en revisión e ilegible.

**Infraestructura**
- Dockerfiles multi-etapa con usuario sin privilegios.
- Cloud Build de diez pasos para los cuatro ambientes.
- Script de aprovisionamiento de GCP y de tareas programadas.
- GitHub Actions con verificación de las garantías del motor y escaneo de
  secretos.

**Verificación**
- 48 pruebas en verde, incluidas 10 de aislamiento.
- Flujos probados de extremo a extremo contra PostgreSQL real y en navegador.

### 0.2 — 28 de agosto de 2026

Semana 4 del plan, con adelantos de la 5 y la 7.

**Catálogos oficiales**
- Ingestor con validación estructural y verificación de completitud; declarar
  `completo` sin demostrarlo hace fallar la carga.
- Manifiesto con procedencia, URL oficial y estado real de cada catálogo.
- Tabla `cat_estado` y bloqueo de los reportes regulatorios en `pre` y `prod`
  mientras un catálogo requerido siga incompleto.

**Cola de trabajo**
- Puerto `ColaPort` con adaptador en proceso y adaptador de Cloud Tasks.
- Dos colas separadas: la interactiva atiende el cargue en curso.
- Endpoint worker que verifica el id_token OIDC de la cuenta de servicio.
- El aviso al estudiante se movió al final del pipeline, que es donde el
  resultado existe.

**Gestión documental**
- Hash perceptual dHash de 128 bits con guarda de entropía.
- Decodificador PNG completo y decodificador JPEG de solo coeficientes DC, sin
  dependencias nativas.
- Detección de imagen reutilizada entre expedientes.
- Saneamiento de PDF conservando la longitud y el hash del original.

**Reportes regulatorios (M9)**
- Archivos planos de vacantes y de plazas con separador `|$$|`.
- Marca de borrador dentro del archivo mientras el anexo no esté conciliado.
- Hash del archivo en la auditoría y en la respuesta.
- Vista de reportes con el estado de los catálogos.

**Correcciones**
- La zona de carga de documentos era un `div` con manejador de clic: no era
  alcanzable por teclado. Ahora es un botón.
- `cat_cno.nivel` significaba nivel ocupacional; la jerarquía del catálogo pasó
  a columna propia para no cargar dos sentidos en el mismo nombre.

**Verificación**
- 93 pruebas en verde.
- Flujos probados contra PostgreSQL real y en navegador.

### 0.3 — 8 de septiembre de 2026

Semana 5 del plan, con adelantos de la 6 y la 7.

**Preprocesamiento determinístico**
- Enderezamiento por proyección, recorte idempotente de bordes, ecualización
  adaptativa con límite de amplificación y binarización por umbral local.
- El pipeline reintenta la extracción sobre la copia preprocesada antes de
  devolver el documento; si tampoco alcanza, no se atribuye el éxito.
- Cada paso registra sus parámetros: la operación es reproducible y auditable.

**Lectura del PDF417 de la cédula**
- Decodificación con ZXing en WebAssembly, con prueba de ida y vuelta real.
- Cuando el código se lee, el pipeline termina ahí: sin OCR y sin IA, con los
  datos en confianza 1.
- Las posiciones de los campos de nombre quedan declaradas como no conciliadas,
  y el sistema se abstiene de usarlas para acusar a nadie.

**Notificaciones por Google Workspace**
- API de Gmail con cuenta de servicio y delegación en todo el dominio; el JWT se
  firma con `node:crypto`.
- Ocho plantillas en el dominio, con concordancia de género y escapado del HTML.
- Cada intento de envío queda en auditoría, haya salido bien o mal.
- El canal de consola queda prohibido en producción.

**Correcciones de fallos encontrados al construir**
- El umbral de Otsu marca el último valor de la clase oscura: la comparación
  `<` dejaba fuera la tinta de su propia clase y el recorte veía la imagen
  vacía.
- El adaptador resolvía el WASM por `zxing-wasm/package.json`, que el paquete no
  expone en su mapa de `exports`: habría fallado también en Node.
- Los números de documento sintéticos no tenían dígito NUIP válido y levantaban
  una falsa alarma en cada ejecución.
- Los avisos decían «vuelva a cargarlo» de una planilla: faltaba la concordancia
  de género.

**Verificación**
- 175 pruebas en verde.
- Cédula con PDF417 cargada de extremo a extremo: auto-aprobada con 98/100,
  leída del código sin OCR ni IA.

---

*Documento elaborado por la Dirección de Operaciones. Las referencias
normativas requieren validación de la Dirección Jurídica antes de la radicación
definitiva.*

### 0.4 — 9 de septiembre de 2026

Puesta en marcha de un ambiente navegable.

**Ambiente puente**
- `main.ts` se dividió: `crearAplicacion()` construye la aplicación y `main.ts`
  abre el puerto. Cloud Run sigue usando exactamente el mismo camino.
- Adaptador sin servidor que inyecta las peticiones en la misma aplicación Nest,
  sin lógica de negocio y sin tocar el dominio.
- `COLA_DRIVER=en_linea`: donde el proceso se congela al responder, el trabajo
  se atiende antes de contestar. Prohibido en preproducción y producción por la
  validación de configuración, igual que el modo de autenticación abierto.

**Verificación**
- 175 pruebas en verde, lint y compilación limpios.
- Recorrido de punta a punta a través del adaptador contra PostgreSQL real:
  selector de perfiles, emisión de token, listado de prácticas y de empresas,
  carga de documento por multipart y ejecución completa del pipeline en la misma
  petición. El alcance por rol se comporta igual que en el servidor: 401 sin
  token, 403 al estudiante sobre el tablero de cumplimiento.

**Lo que el puente no resuelve**
- Sigue faltando lo que depende de terceros: los cuatro proyectos de Google
  Cloud y su facturación, el anexo técnico del SPE, los archivos oficiales del
  DANE, la disposición de la trama PDF417 de la Registraduría y el método de
  acceso a SINU.

### 0.5 — 9 de septiembre de 2026

Ambiente puente listo para desplegar.

**Base de datos**
- La conexión admite ahora una sola cadena (`DB_URL`) además de los campos
  sueltos que usan Cloud SQL y el entorno local; así la entregan los Postgres
  gestionados. `validarEntorno` exige una forma u otra y rechaza el arranque si
  falta, en lugar de descubrirlo en la primera consulta.
- El adaptador del puente prepara la base en el primer arranque —migraciones,
  catálogos y semillas— bajo cerrojo consultivo, de forma idempotente.

**Dos huecos que el empaquetado dejó a la vista**
- Las migraciones se resolvían por comodín sobre el disco, dependiendo de
  `__dirname`. Un empaquetador reescribe esa ruta y las migraciones no fallan:
  simplemente no corren, que es peor. Ahora se declaran una a una en
  `migrations/todas.migracion.ts`, igual que las entidades.
- `nest build` no copiaba los archivos de catálogo (CSV y manifiesto) a `dist`,
  y la imagen de Docker copia solo `dist`. El cargador habría fallado también
  en Cloud Run. Corregido en `nest-cli.json`, no en el puente.

**Verificación**
- 175 pruebas más las 10 de aislamiento entre empresas, lint y compilación
  limpios.
- El paquete que produce el empaquetador de la plataforma —no el código suelto—
  se ejecutó contra una base vacía: migró, cargó catálogos, sembró y quedó
  sirviendo en 2,0 s. Selector de perfiles, emisión de token, prácticas,
  cumplimiento y empresas correctos; 403 donde el rol no alcanza.

### 0.6 — 9 de septiembre de 2026

Primer despliegue del ambiente puente, y lo que enseñó.

**El fallo**
- La API respondía 502: `Cannot find module 'dotenv'`. La pantalla de ingreso,
  además, lo presentaba como si faltara configurar Google Workspace.
- Causa: el adaptador importaba la API por ruta relativa a `dist/`. Así el
  empaquetador incrusta el código pero deja sueltos los `require` de Nest,
  TypeORM, Fastify y el resto, que en ejecución no resuelve nadie. `dotenv` era
  solo el primero de la lista.
- Corrección: la API se declara con `exports` y se importa por nombre de
  paquete. El empaquetador la copia entera con sus dependencias.

**Lo que el fallo dejó a la vista**
- La pantalla de ingreso caía al bloque de Google Workspace —el último `@else`—
  cuando `/auth/modo` no respondía, y el usuario terminaba pulsando un botón
  inútil en lugar de enterarse del problema real. Ahora distingue ambos casos y,
  sin respuesta del servidor, no ofrece ninguna forma de ingreso.
- Una excepción al construir la aplicación tumbaba el proceso y la respuesta
  llegaba vacía. El adaptador la envuelve y responde JSON con el motivo en dev
  y qa; fuera de ahí, genérico. Ese cambio fue lo que permitió identificar la
  causa sin acceso a los registros.
- El formateo legible de la bitácora quedó condicionado a que haya terminal.
  Donde no la hay se registra JSON, que es lo que esperan Cloud Logging y
  cualquier recolector.

**Verificación**
- 175 pruebas más las 10 de aislamiento, lint y compilación limpios.
- El paquete producido por el empaquetador se ejecutó **sin ninguna ayuda de
  resolución de módulos**, que es la condición que antes ocultaba el error:
  base vacía, migrada, sembrada y sirviendo en 1,6 s, con el alcance por rol
  intacto.

### 0.7 — 10 de septiembre de 2026

Traslado a Google Cloud.

**Aprovisionamiento en una sola pasada**
- `infra/gcp/arranque-unico.sh`: servicios, Cloud SQL sin redes autorizadas,
  bucket con prevención de acceso público, secretos generados en el momento,
  colas, identidad de aplicación de mínimo privilegio y federación de
  identidades para GitHub. Idempotente.
- Despliegue continuo por `git push`, con lint, pruebas y aislamiento entre
  empresas como condición previa a tocar la nube.

**Correcciones que el traslado dejó ver**
- La validación de entorno exigía `DB_HOST` incluso cuando la conexión entra
  por el socket del conector de Cloud SQL, que es como conecta Cloud Run: el
  arranque habría fallado allí. Ahora acepta host, socket o cadena completa.
- El contenedor del frontend no sabía servir la API. Ahora la expone bajo su
  mismo origen por plantilla de nginx, de modo que el paquete de Angular
  conserva sus rutas relativas.

**Lo que sigue pendiente de terceros**
- Los otros tres proyectos de Google Cloud y su separación de facturación.
- El anexo técnico del SPE, los archivos oficiales del DANE, la disposición de
  la trama PDF417 de la Registraduría y el método de acceso a SINU.

### 0.8 — 10 de septiembre de 2026

M12 · Administración: parametrizar sin desplegar.

**Qué resuelve.** La tasa de aprobación automática es el indicador del proyecto
y solo se puede afirmar calibrando los umbrales contra documentos reales
durante el piloto. Con los valores compilados, cada ajuste era un despliegue.
Ahora son un cambio registrado que surte efecto de inmediato.

**La distinción que define el módulo.** No todo umbral es negociable. Los
parámetros **operativos** los mueve la Dirección según lo que observe; los
**normativos** los fija una norma, el sistema los muestra con la norma citada y
se niega a cambiarlos. Permitir que una pantalla de administración relajara la
compuerta de ARL o la vigencia de una vacante convertiría el incumplimiento en
un descuido de dos clics.

**Diseño.** El catálogo —clave, tipo, rango, unidad, naturaleza y para qué
sirve— vive en el código; la base guarda solo lo que se apartó del valor de
fábrica. Una clave que nadie declaró no se puede escribir y una fila huérfana no
altera el comportamiento. La lectura se sirve de un mapa en memoria con ventana
de refresco, porque se consulta en cada validación; si la base no responde se
continúa con el último valor conocido, que es preferible a una validación que no
ocurre.

**Barreras comprobadas contra la base real**
- Un parámetro normativo no se cambia, y el error cita la norma.
- Los dos umbrales del pipeline no pueden cruzarse: dejaría sin efecto la banda
  de revisión humana.
- Un valor fuera de rango o de otro tipo se rechaza antes de escribirse.
- Un cambio sin motivo escrito de al menos diez caracteres no se acepta, ni en
  la API ni en el motor.
- Solo el rol administrador entra: coordinador recibe 403.
- Cada cambio queda en la auditoría inmutable con valor anterior, valor nuevo,
  autor y motivo. Ese registro no admite UPDATE ni como superusuario.

**Consumidores conectados.** El pipeline lee sus umbrales al validar; el
acompañamiento, su ventana de silencio y su anticipación ante vencimientos. El
dominio no consulta la base por su cuenta: recibe los valores vigentes de quien
lo invoca, y así sigue siendo puro y comprobable.

**Verificación**
- 204 pruebas —29 nuevas— más las 10 de aislamiento, lint y compilación limpios.
- Recorrido completo contra PostgreSQL: cambio en caliente, efecto inmediato sin
  reiniciar el servicio, restauración a fábrica y rastro auditado.

### 0.9 — 15 de septiembre de 2026

Decisiones de arquitectura ante la especificación consolidada.

- Se conserva NestJS con Fastify y Angular. La propuesta de Python con React
  viene enunciada como propuesta, no como mandato, y apartarse del estándar de
  la Fábrica de Software obligaría a la institución a sostener dos ecosistemas
  sin ganar nada que la especificación exija: OpenAI se consume por HTTP y Cloud
  Run ejecuta contenedores, sea cual sea el lenguaje.
- Se conservan los seis perfiles. Coordinador de escuela y Dirección de
  Extensión son alcances distintos, no variantes administrativas.
- Se adopta el resto de la sección 8: Cloud Run, Cloud SQL, almacenamiento
  privado, colas, Secret Manager, cuatro ambientes y OpenAI para extracción.

### 0.10 — 15 de septiembre de 2026

Puesta en marcha en `cun-it-fab-contenido-practicas`.

- Construcción de imágenes por archivo de configuración de Cloud Build:
  `gcloud builds submit --tag` no admite un Dockerfile fuera de la raíz del
  contexto, y aquí hay dos imágenes que necesitan el monorepo completo porque
  su `npm ci` lee el `package-lock.json` de la raíz. Ambas imágenes construidas
  y publicadas en Artifact Registry.
- `infra/gcp/permisos.sh`: concede lo mínimo a la cuenta de servicio
  distinguiendo lo que se da sobre el recurso de lo que solo existe a nivel de
  proyecto, y nombra lo que falta en vez de fallar más adelante.
- `desplegar.sh` prefiere la cuenta de mínimo privilegio `sipra-app-<ambiente>`
  y acepta `SIPRA_ETIQUETA` para reutilizar imágenes ya construidas.
- El proyecto tiene desactivadas las concesiones automáticas de IAM —la cuenta
  de cómputo por defecto no tiene ningún rol— y la cuenta que despliega no
  puede modificar la política del proyecto, así que `roles/cloudsql.client` no
  se puede conceder. Diagnóstico confirmado con `add-iam-policy-binding`
  fallando de forma reproducible.
- `infra/gcp/red-privada.sh`: VPC propia, rango reservado, emparejamiento con
  Service Networking e instancia adherida sin IP pública. `desplegar.sh`
  detecta la IP privada y conecta por *Direct VPC egress* con TLS, sin conector
  y sin el rol. Sección 10.10 reescrita: pasa de bloqueo a decisión de diseño.
- `permisos.sh` concede además `serviceAccountUser` sobre la cuenta de la
  aplicación a quien despliega: Cloud Run exige poder actuar como ella.
- La instancia se había creado con `--require-ssl`, que en Cloud SQL exige
  certificado de cliente, no solo cifrado; la aplicación fallaba con
  "connection requires a valid client certificate". Se pasa a
  `ENCRYPTED_ONLY`: TLS obligatorio sin certificado de cliente.
- **Ambiente `dev` en línea** el 17 de septiembre de 2026, tras conceder
  Tecnología los roles de IAM y de Service Networking: base por IP privada
  sin IP pública, identidad `sipra-app-dev`, migraciones, catálogos y datos
  sintéticos aplicados como Cloud Run Job, API y frontend en Cloud Run.
  - Plataforma: `https://sipra-web-dev-62q7xac77q-uc.a.run.app`
  - API: `https://sipra-api-dev-62q7xac77q-uc.a.run.app`
  - Comprobación: `/api/v1/salud`, `/api/v1/auth/modo` y
    `/api/v1/auth/perfiles` responden 200 a través del frontend.

### 0.11 — 22 de septiembre de 2026

El frontend adopta la identidad visual del prototipo.

- `estilos.css` reescrito con la identidad *corporativo sobrio*: azul
  institucional CUN como marca (`oklch(38% .098 254)` en claro), escala
  tipográfica fluida (`--fs-*`), espaciado en pasos de 4 px (`--sp-*`),
  radios y sombras del prototipo, etiquetas de estado con punto, tablas y
  formularios con altura táctil. Los nombres de token se conservan: los nueve
  componentes mejoran sin tocar su lógica.
- Armazón nuevo: panel lateral fijo con iconos en escritorio, barra inferior
  en móvil, barra superior con el título de la vista y conmutador de tema
  (automático / claro / oscuro, guardado en el navegador). La cinta de
  «ambiente de pruebas» queda fija en escritorio y el panel descuenta su alto.
- Ingreso con sello de marca y rejilla de perfiles; inicio con encabezado de
  rol, fecha, tarjetas de cifra con borde de tono y lista «a quién llamar hoy».
- `desplegar.sh` acepta `SIPRA_ETIQUETA_API` para reconstruir solo el frontend
  cuando el cambio es visual.
- Verificación: compilación y lint limpios; capturas en claro, oscuro y móvil
  contra un servidor simulado con datos sintéticos.

### 0.13 — 5 de octubre de 2026

Primeras mejoras sobre la base del SGP, a partir de tres recursos del Área de
Prácticas (sección 17.5):

- **Cronograma por periodo**: calendario `335`, límite de registro y de
  solicitud de ARL dos meses después del inicio, jornadas de inducción y fecha
  de cargue de documentos; ventana `solicitud_arl` propia; gestión de periodos
  con el cronograma editable; tarjeta de cronograma en Inicio, registro y
  solicitud de ARL; semillas con nueve periodos en los tres calendarios.
- **Matriz documental oficial**: pasantía de uno a tres meses con extensión
  solo por coordinación; máximo dos contratos de aprendizaje con cadena de
  formación; artículo científico y reporte de semilleros; pasantía
  internacional con correo de aprobación y seguro médico; criterios de revisión
  actualizados; plazo de cargue de ocho días tras el fin de la práctica.
- **Centro de ayuda**: las 123 preguntas de Desarrollo Profesional en dieciséis
  categorías, con búsqueda sin tildes y enlaces contextuales.
- **PQRS**: tabla `pqrs`, radicado, unificación de duplicados en el radicado
  inicial, respuesta con correo al estudiante, bandeja para coordinación,
  auxiliares y administración; eventos `pqrs_radicada` y `pqrs_respondida`
  en notificaciones y auditoría.
- Corrección: los elementos de un `date[]` llegan como `Date` desde pg; el
  mapeador de periodos los admite.
- Verificación: 373 pruebas en 29 suites, lint sin advertencias en API y web,
  compilación de producción, recorrido local (periodos en tres calendarios,
  creación y ajuste del cronograma, ayuda, PQRS con unificación y respuesta) y
  capturas de escritorio y móvil sin errores de consola.

### 0.12 — 28 de septiembre de 2026

Proceso base del SGP y del portal de ARL, implementado a partir de los cuatro
manuales institucionales (sección 17). Ocho entregas en la rama:

- **Catálogo base**: rol `auxiliar`, permiso `consulta`/`escritura` con guardia
  global, estados `anulada` y `reprobada`, las quince modalidades del selector
  del SGP con su matriz por momentos, criterios documentales del manual,
  periodos académicos con ventanas y dos calendarios.
- **Formulario Único de Registro, carta de presentación y avance documental**:
  todas las reglas del FUR, un registro vigente por periodo, número de FUR por
  identidad, carta en PDF con reimpresión idéntica, porcentajes cargado y
  aprobado por momento.
- **Bitácora, «Evalúa tu proceso», calificación docente y cierre**: tipos de
  mensaje del manual, plazo de ocho días al devolver, cierre automático por
  concurrencia de las tres condiciones, bitácora de solo agregar.
- **Solicitud de ARL**: portal de ARL dentro de SIPRA con la validación
  automática del manual, decisión del auxiliar con motivos, certificado que
  queda en el expediente y consolidado diario para Capital Social.
- **Usuarios administrativos, vistas SINU y sincronizador de docentes**.
- **Reportes del SGP** en Excel: prácticas (siete bloques), bitácoras (cuatro
  tipos) y cartas; exceljs como dependencia nueva.
- **Gestión de periodos y catálogo del proceso** por API.
- **Frontend**: registro y cartas, gestionar la práctica (momentos, bitácora,
  cierre, vacante), solicitud de ARL, gestión de prácticas con filtros,
  usuarios, periodos, vistas SINU y reportes; menú por perfil.
- Semilla nueva: coordinación del Área de Prácticas con escritura; el selector
  del ambiente abierto prefiere el perfil que puede operar el proceso.
- Verificación: 346 pruebas en 26 suites, lint sin advertencias en API y web,
  aislamiento entre empresas en verde, compilación de producción; recorrido
  completo contra PostgreSQL local con las semillas (registro FUR, bitácora,
  «Evalúa tu proceso», periodos, sincronización, reportes en Excel, carta en
  PDF) y capturas de las pantallas en escritorio y móvil sin errores de consola.
