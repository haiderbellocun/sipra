# Hyperframes Composition Brief: SIPRA Prácticas

## Objective
Video de lanzamiento cálido y con voz en off que recorre varias funcionalidades reales de SIPRA Prácticas.

## Output
- Composition directory: `composition/`
- Rendered video: `brag.mp4`
- Format: landscape — 1920x1080, 30 fps
- Duration: 57,9 s (el usuario pidió 45–60 s; las escenas siguen la duración real de cada línea de voz)

## Source Material
- Project root: `C:\app_sipra_2\sipra-practicas-main`
- Primary files read: `README.md`, `CLAUDE.md`, `apps/web/src/app/app.routes.ts`, `features/ingreso/ingreso.component.ts`, `features/eps/*.ts` (`eps.util.ts`: rótulos de recomendación), `features/arl/*.ts`, `features/registro/aviso-arl*.ts`, `features/validacion-documental/*`, `estilos/tokens.css`, `docs/DOCUMENTO-TECNICO.md` (§6.7 consentimiento, P-62, compuerta ARL)
- Product name: SIPRA Prácticas
- Tagline / strongest claim: «DECIDE SIEMPRE UNA PERSONA» (pie de la pantalla de ingreso)
- Copy that must appear verbatim (textos reales de la UI):
  - «Ingresa a SIPRA» · «Usa tu cuenta institucional. Tu sesión se asocia a tu rol y a las escuelas que gestionas.» · «Continuar con Google Workspace»
  - «Cargar y procesar» · «Datos extraídos del certificado» · «Tipo de afiliado» · «Afiliación efectiva»
  - «Vigencia del certificado» · «Recomendación del sistema» · «Candidato: cumple los criterios» · «La recomendación es una ayuda, no una decisión automática: la decisión es suya.» · «Devolver al estudiante»
  - «Consulte en ADRES este documento:» · «Resultado de ADRES (PDF)» · «Comparación SIPRA · certificado · ADRES» · «Sin discrepancias»
  - «Mesa de validación de EPS» · «Tomar siguiente» · «Reservas vigentes» · «Sin asignar»
  - «Ninguna configuración ni rol la omite.» (regla de la compuerta ARL)

## Creative Direction
- Tone preset: default
- Creative direction: humano, cálido, humor suave, de tú; colores cálidos, tipografía redondeada, transiciones suaves con rebote, música alegre que baja bajo la voz; sin lenguaje corporativo
- Angle: un amigo te cuenta cómo cambia la revisión de prácticas; la app quita el papeleo pero la decisión sigue siendo de la persona
- Hook: «Papel / por papel.» con una pila de certificados cayendo
- Outro / punchline: «Menos papeleo. Más tiempo para las personas.»
- Avoid: lenguaje corporativo (prohibidos «solución integral», «excelencia», «innovación», «transformación», «calidad»), relleno abstracto, datos reales, mostrar consentimientos (no existen en la UI: P-62)

## Visual Identity
- Background: #FBF3E6 con manchas de acuarela teal (#079F9A al 20 %) y ámbar (#F2A93B al 24 %)
- Text: #043C43 (petróleo de la marca)
- Accent: #079F9A / #067F7B; ámbar #F2A93B / #8F5600; coral #B8231F solo para la compuerta
- Display font: Nunito 800–900 (empaquetada)
- Body font: Nunito; las tarjetas de la app usan Geist (`assets/fonts/geist.woff2`, fuente real de SIPRA)

## Storyboard
Ver `brag-plan.md`. Escenas: 1 Papel por papel (6,9 s) · 2 Ingreso (6,65 s) · 3 Sin ARL no arranca (7,25 s) · 4 Lectura del certificado de EPS (7,75 s) · 5 La decisión es tuya (7,45 s) · 6 ADRES asistido (8,5 s) · 7 La Mesa (7,15 s) · 8 Cierre (6,25 s).

## Audio
- Voz: Kokoro `ef_dora` (español), 8 líneas en `assets/voice/l1–l8.wav`, una por escena, 0,3 s después de cada corte
- Music: `happy-beats-business-moves-vol-9-by-ende-dot-app.mp3` (CC BY 4.0, Sascha Ende / ende.app)
- Music treatment: 0,34 entre frases, 0,13 bajo la voz (lane `volume` de `data-automation`), 0,38 en el cierre y fade-out final de 1,6 s
- Music cue guidance: preset `music-cues.json` del track (114,84 BPM); secuencias en rejilla de ~0,53 s (documentos, columnas de ADRES) y tiempos alternos (~1,05 s) para textos que se leen
- Audio-reactive treatment: sutil; el brillo ámbar detrás de las tarjetas sigue el RMS de la música (extraído con `extract-audio-data.py` de media-use, muestreado cada 0,25 s)
- SFX: drop_001–003 (papeles, chips, columnas), mouseclick1 (clics), impactSoft_medium_001 (rebote de la compuerta), impactWood_light (datos extraídos), card-slide-1 (archivo y reservas), bong_001 («Aprobado por una persona», «Sin discrepancias»)
- Mezcla final: normalizada a −16 LUFS (pico −1,5 dBTP) al fijar la portada

## Hyperframes Instructions
Composición Hyperframes nativa: `index.html` con 8 sub-composiciones en `compositions/`, `hyperframes check` como única compuerta (0 errores, 0 advertencias, contraste 31/31).
