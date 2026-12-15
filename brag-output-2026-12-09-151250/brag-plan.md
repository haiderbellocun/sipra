# Brag Plan: SIPRA Prácticas

## What is this app?
La plataforma de prácticas de la CUN: reúne el expediente, lee los certificados (EPS, ARL, RUT, Cámara…) en su propio servidor, los compara con ADRES y reparte el trabajo de revisión en una Mesa donde siempre decide una persona.

## The angle
Un amigo te cuenta, sin rodeos y con algo de humor, cómo se ve tu semana de revisión de prácticas con SIPRA. El héroe es quien revisa: la app le quita el papeleo, pero nunca le quita la decisión («DECIDE SIEMPRE UNA PERSONA», el propio pie de la pantalla de ingreso).

## Hook (first 2-3 seconds)
Una pila de papeles que cae, uno tras otro, sobre un escritorio cálido mientras la voz pregunta «¿Prácticas? Ya sabes…». El texto «papel por papel» queda sobre la pila.

## Key moments (the middle)
- El ingreso: «Continuar con Google Workspace» y la sesión que ya conoce el rol y las escuelas.
- La compuerta ARL: la práctica intenta pasar de «En validación» a «Activa» y rebota con un candado.
- El certificado de EPS cae en «Cargar y procesar» y los «Datos extraídos del certificado» se llenan uno a uno.
- «Vigencia del certificado» + «Recomendación del sistema», con la frase de la app: «La recomendación es una ayuda, no una decisión automática: la decisión es suya.»
- ADRES asistido: abrir el portal oficial, resolver tú el CAPTCHA, subir el PDF; «Comparación SIPRA · certificado · ADRES» → «Sin discrepancias».
- La Mesa: tres personas pulsan «Tomar siguiente» y cada una recibe un caso distinto, con su reserva.

## Outro / punchline
«Menos papeleo. Más tiempo para las personas.» Pequeña firma «SIPRA Prácticas · CUN», sin logo solemne.

## User flow worth showing
Ingresar → cargar el certificado de EPS → leer, validar vigencia y recibir la recomendación → contrastar con ADRES → la persona decide; en paralelo, el equipo toma casos de la Mesa sin pisarse.

## Ajuste frente al recorrido sugerido
- **Consentimientos: no se muestran.** El backend tiene políticas de consentimiento versionadas, pero la plataforma todavía no recoge la aceptación (no hay pantalla; pendiente P-62 del documento técnico). Mostrarlo sería inventar. En su lugar va la **compuerta ARL**, que sí existe en el dominio y como `CHECK` en la base («ninguna configuración ni rol la omite»).
- Datos: todos ficticios («Estudiante Ejemplo 0412», «EPS Sintética Andina», documento «•••• 0412», compañeros como «Tú», «Caro», «Andrés» con iniciales). Ningún nombre, cédula ni documento real.

## Tone
- Preset: default
- Creative direction: «humano, cálido, con humor suave, hablando de tú; colores cálidos, tipografía redondeada, transiciones suaves con algo de rebote, música alegre de fondo, más baja cuando habla la voz; prohibido "solución integral", "excelencia", "innovación", "transformación", "calidad"».
- Interpretation: escenas de 5–8 s que siguen a la voz; cada pantalla de la app entra con un rebote suave (spring ~0,6) y se queda quieta mientras la voz habla; el humor vive en la voz y en detalles pequeños (el candado que rebota, el CAPTCHA «lo resuelves tú»).

## Format: landscape — 1920x1080
## Duration: 57,9 s (petición explícita del usuario: 45–60 s). Las escenas se ajustan a la duración real de cada línea de voz (50,0 s de voz en total).

## Visual identity (from the project)
- Background: crema cálido #FBF3E6 (derivado del papel; la app es oscura/fría, el usuario pidió calidez)
- Accent: teal de marca #079F9A (`--p-marca-media`), ámbar #F2A93B (`--p-amber-400`), coral suave #FF8F85 (`--p-red-300`) solo para el rebote de la compuerta
- Text: petróleo #043C43 (`--p-marca-petroleo`)
- Display font: Nunito 800/900 (redondeada, pedida por el usuario; empaquetada en Hyperframes)
- Body font: Nunito; las pantallas de la app usan Geist (fuente real de SIPRA, `@fontsource-variable/geist`)
- Strongest visual element: tarjetas de la app (EPS, ADRES, Mesa) con los textos reales de sus componentes Angular, sobre el escritorio cálido

## Share copy (draft)
Revisar prácticas papel por papel ya no tiene por qué ser así: SIPRA lee el certificado de EPS, te recomienda y te ayuda con ADRES, pero la decisión siempre es tuya.

## Audio direction
- Role: cama alegre y cálida con acentos suaves
- Music: `happy-beats-business-moves-vol-9-by-ende-dot-app.mp3` (relajada, ~115 BPM)
- Music treatment: entra a 0,35, baja a ~0,13 mientras habla la voz, sube un poco en los respiros entre escenas y en el cierre; fade-out de 1,5 s al final
- Music cue guidance: preset `assets/music/cues/happy-beats-business-moves-vol-9-by-ende-dot-app.music-cues.json` leído; tempo 114,84 BPM (tiempo ≈ 0,527 s). Strong cues: 4,23 s, 6,34 s, 10,54 s. Rejilla para secuencias: tiempos alternos (≈1,05 s) para textos que se leen; cada tiempo para acentos (marcas ✓, puntos)
- Audio-reactive treatment: sutil; el resplandor cálido detrás de la tarjeta principal respira con el RMS de la música. Sin ecualizadores
- SFX posture: moderado y blando; papel/cartas para la pila, clics para el cursor, madera ligera para los datos que se llenan, una campanita para «Sin discrepancias»
- Audio-coupled moments: pila de papeles, clic en Workspace, rebote del candado ARL, campos extraídos uno a uno, clic «Aprobar», CAPTCHA resuelto, «Tomar siguiente» ×3
- Restraint rule: nada agudo ni fuerte encima de la voz; los efectos por debajo de la música

## Voiceover script
Voz Kokoro `ef_dora` (español nativo; la voz por defecto `af_heart` es inglesa, el usuario eligió Dora). Tú, cálido, conversacional. Siglas escritas para pronunciarse bien en el TTS.

1. Problema — «¿Prácticas? Ya sabes: certificados de EPS, actas, sellos… y tú revisando papel por papel, a mano.»
2. Ingreso — «Con SIPRA entras con tu cuenta institucional, y tu sesión ya sabe qué rol tienes y qué escuelas gestionas.»
3. ARL — «Y hay una regla que no se negocia: sin afiliación a ARL, ninguna práctica arranca. Ni pidiéndolo por favor.»
4. EPS — «Subes el certificado de EPS y SIPRA lo lee por ti: tipo de afiliado, estado, fecha de expedición. Y lo lee aquí mismo.»
5. Recomendación — «Te dice si está vigente y te da una recomendación. Pero es solo eso, una ayuda: la decisión final siempre es tuya.»
6. ADRES — «¿Y ADRES? Abres el portal oficial, resuelves tú el captcha y subes el PDF. SIPRA compara todo y te avisa si algo no cuadra.»
7. Mesa — «En la Mesa de validación, cada quien pulsa "Tomar siguiente" y recibe su propio caso. Nadie se pisa con nadie.»
8. Cierre — «Menos papeleo, más tiempo para las personas. Eso es SIPRA.»

## Storyboard
(duraciones objetivo; se ajustan a la voz generada)

### Scene 1 — Papel por papel — ~6 s
Escritorio cálido; caen 6 documentos (Certificado de EPS, Acta de inicio, ARL, RUT, Cámara de Comercio, Plan de práctica) y forman una pila; aparece «papel por papel» en Nunito 900.
Sequential/interaction: sí — los documentos caen uno a uno.
Audio intent: entrada alegre, ligera ironía. Audio-coupled idea: carta/papel por cada documento.
Transition mood: soft → la pila se desliza fuera y entra la tarjeta de ingreso con rebote.

### Scene 2 — Ingreso — ~6 s
Tarjeta «ACCESO · Ingresa a SIPRA», texto real «Usa tu cuenta institucional. Tu sesión se asocia a tu rol y a las escuelas que gestionas.», botón «Continuar con Google Workspace»; el cursor hace clic; aparecen dos chips: «Rol: Auxiliar» y «Escuelas: 2».
Sequential/interaction: sí — clic del cursor.
Transition mood: soft bounce → Scene 3.

### Scene 3 — Sin ARL no arranca — ~6 s
Pastilla de estado «En validación» que intenta deslizarse a «Activa» y rebota contra un candado; etiqueta «Falta: afiliación a ARL».
Sequential/interaction: sí — intento y rebote.
Audio-coupled idea: golpecito blando en el rebote.
Transition mood: soft → Scene 4.

### Scene 4 — Lectura del certificado — ~7 s
Panel «Cargar y procesar»; el archivo «certificado-eps.pdf» cae, barra de proceso; columna «Datos extraídos del certificado»: Tipo de afiliado: Cotizante · Afiliación efectiva: Activo · Expedición: 28/11/2026 · EPS: EPS Sintética Andina, uno a uno (cada ~0,5 s, todos visibles ≥2 s). Etiqueta pequeña «Lectura local».
Transition mood: soft (la misma tarjeta se transforma) → Scene 5.

### Scene 5 — La decisión es tuya — ~7 s
«Vigencia del certificado: Vigente», «Recomendación del sistema: ✓ Candidato: cumple los criterios», nota real «La recomendación es una ayuda, no una decisión automática: la decisión es suya.»; botones Aprobar · Devolver al estudiante · Rechazar; el cursor pulsa Aprobar.
Transition mood: soft → Scene 6.

### Scene 6 — ADRES asistido — ~8 s
Ventana de navegador mínima «Portal oficial de ADRES» con un CAPTCHA y la nota manuscrita «lo resuelves tú»; luego «Resultado de ADRES (PDF)» se carga y aparece «Comparación SIPRA · certificado · ADRES» con tres columnas ✓ y «Sin discrepancias».
Audio-coupled idea: campanita en «Sin discrepancias».
Transition mood: soft → Scene 7.

### Scene 7 — La Mesa — ~7 s
Lista «Mesa de validación de EPS» con 5 casos ficticios; tres avatares (Tú, Caro, Andrés) pulsan «Tomar siguiente» en sucesión y cada caso se pinta con su color y la marca «Reservado»; contador «Reservas vigentes: 3».
Sequential/interaction: sí — tres reservas, una por tiempo alterno.
Transition mood: soft → Scene 8.

### Scene 8 — Cierre — ~5 s
«Menos papeleo.» / «Más tiempo para las personas.» en grande y redondeado; debajo, pequeño, «SIPRA Prácticas · CUN». La música sube y se apaga.

**Music mood for this video:** upbeat, cálido
**Audio summary:** música alegre que se hace a un lado cuando habla Dora, con efectos blandos en cada gesto de la app, y que vuelve a subir para despedirse.
