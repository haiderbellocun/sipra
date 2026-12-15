# Brag Plan: SIPRA — Rol administrador

## Qué es
Recorrido de 82,8 s por lo que puede hacer el administrador institucional de SIPRA, con pantallas REALES de la app en local.

## Fuente de imágenes
- App real en local: API en :3190 y web en :4390 (instancias aparte, sin cambios de código), contra la base desechable `sipra_e2e_video`
  (PostgreSQL 18 en Docker, :55432). Datos: migraciones + catálogos oficiales + `npm run seed` + `seed-reportes-1000` (copia con chequeo
  de esquema corregido). Correos semilla → `@sipra-demo.test`; dígito de NIT corregido en 81 empresas sintéticas.
- Ingreso: botón «Entrar» del perfil Administrador institucional (AUTH_MODO=abierto, sin contraseña).
- Capturas con Playwright a 2× (3840×2160); cámara con zoom suave y anillo de foco encima. Única intervención: difuminado de respaldo
  en `s5a` sobre una tarjeta ajena al encuadre (dominio semilla «tecnocaribe.com.co»).
- Evaluación documental S3: excluida por decisión del usuario.

## Paleta y fuente (apps/web/src/estilos/tokens.css)
--p-marca-media #079F9A · --p-marca-luz #16D8C5 · --p-marca-media-osc #067F7B · --p-marca-petroleo #043C43 · --p-neutral-900 #071923 ·
--p-neutral-200 #D3E4EE · blanco. Fuente: Geist Variable (@fontsource-variable/geist). Logo: assets/marca/logo-horizontal-fondo-oscuro.svg.

## Escenas (inicio de la voz = inicio de la escena + 0,35 s)
| # | Pantalla | Duración |
|---|---|---|
| 1 | Ingreso → perfil Administrador institucional | 7,36 s |
| 2 | Inicio: indicadores y «A quién llamar hoy» | 7,40 s |
| 3 | Gestión de usuarios: tabla, «Nuevo usuario», Editar/Inhabilitar, «Reactivar usuario» | 9,58 s |
| 4 | Gestión de periodos: lista, Cronograma, ventana de cargue | 10,56 s |
| 5 | Empresas: Habilitar / Requerir información / Rechazar, Suspender, justificación | 9,77 s |
| 6 | Validación documental: cola ordenada y Aprobar / Devolver / Rechazar | 7,31 s |
| 7 | Reportes y Costos de IA (modo simulado, sin costo) | 11,91 s |
| 8 | Auditoría: registro inmutable | 11,07 s |
| 9 | Ayuda + cierre «Ya tienes las llaves… y el timón.» | 7,79 s |

## Audio
- Voz: ElevenLabs, voz de ELEVENLABS_VOICE_ID, eleven_multilingual_v2, es (estabilidad 0,45 · similitud 0,8 · estilo 0,2 · velocidad 1,0).
- Música: «Happy Beats / Business Moves Vol. 12», Sascha Ende (ende.app, CC BY 4.0): 0,20 entre frases y 0,07 bajo la voz.
- Dos clics suaves (Entrar, Nuevo usuario). Mezcla final −15,9 LUFS, pico −1,5 dBFS.
