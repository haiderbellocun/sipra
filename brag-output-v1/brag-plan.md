# /brag — SIPRA PRÁCTICAS

## Respuestas de inspección

- **Qué es:** la plataforma de la CUN que reúne el expediente de prácticas y verifica sus documentos (EPS, ARL, acta, RUT, Cámara…) en una sola Mesa de validación.
- **Para quién:** las personas que revisan, uno por uno, los soportes de cientos de prácticas (auxiliares, coordinadores, analistas, tutores).
- **Qué la distingue:** lee cada soporte en el propio servidor (pdf.js, Tesseract), sin enviarlo afuera, y **nunca rechaza sola**: `rechazado` es siempre una decisión humana.
- **La frase más llamativa:** «La máquina lee. Tú decides.» Y, con humor: 3.984 pruebas automáticas.
- **Gancho visual:** una carta escrita a mano dirigida a quien revisa papeles.
- **UI real que se muestra:** la línea «Document signal» de la Mesa única de validación documental, con sus seis documentos, y el inspector con Aprobar / Devolver / Rechazar.
- **Tono:** a partir de la indicación del usuario, «cálido y artesanal, como una carta escrita a mano; colores suaves, movimientos lentos y orgánicos, humor ligero, cero lenguaje corporativo». Se apoya en el preset `polished` (pocas escenas, pausas largas, fundidos suaves) con calidez de `default`.
- **Texto para compartir:** «Una carta para quien revisa los papeles de las prácticas.»

## Ángulo

Una carta de agradecimiento escrita a mano. Quien revisa documentos de prácticas es la destinataria; SIPRA es el regalo. El humor es suave: todos los certificados se parecen, y el sistema viene «hecho a mano y con 3.984 pruebas».

## Identidad visual

- Fondo de papel cálido `#f4ecdf` con grano y manchas de acuarela muy tenues (teal `#079f9a` y ámbar `#f2a93b`).
- Tinta: petróleo de la marca `#043c43`; acentos con el teal de la marca `#079f9a` y el ámbar suave del estado «en revisión».
- Letra manuscrita: Ink Free (fuente del sistema). La UI usa **Geist** y **Geist Mono**, las mismas fuentes de la aplicación (`@fontsource-variable`). El isotipo es el SVG oficial de `assets/marca`.
- Movimiento lento y orgánico: curvas sinusoidales, papeles que se mecen y la letra que aparece trazo a trazo. Sin cortes secos.
- **Datos:** todos los registros son ficticios («Estudiante Ejemplo 0327», «Empresa Sintética Sierra S.A.S.»), al estilo del corpus sintético del proyecto. Ningún dato real.

## Música

80 BPM (1 tiempo = 0,75 s; compás = 3 s), en Fa mayor. Piano eléctrico suave, bajo cálido, caja de música dispersa y un shaker de escobillas apenas audible. Progresión: Fmaj7 · Am7 · B♭maj7 · C6 · Fmaj7 · Dm7 · B♭maj7 · C → Fa final. Los efectos (roce de papel, pulsaciones de caja de música en cada documento aprobado, un toque de madera en el clic) caen en corcheas sobre la misma rejilla, en el mismo tono y por debajo de la música.

## Storyboard (32 tiempos = 24 s, 720 cuadros a 30 fps)

| # | Tiempos | Segundos | Escena | Texto en pantalla | Transición / sonido |
|---|---|---|---|---|---|
| 1 · Gancho | 0–5 | 0–3,75 | Una hoja de carta sobre el escritorio; la fecha y luego el saludo se escriben a mano. | «Bogotá, diciembre de 2026» · «Querida persona que revisa los papeles de las prácticas:» | Entra el piano; leve rasgueo de pluma. |
| 2 | 5–10 | 3,75–7,5 | La carta se aparta. Caen, mecidos, siete documentos (EPS, ARL, RUT, Cámara, acta…) y forman una pila. | «Sabemos que son cientos.» / «Y que todos se parecen.» | Roces de papel en corcheas. |
| 3 · Revelación | 10–14 | 7,5–10,5 | La pila se dispersa; aparece el isotipo y el nombre. | «SIPRA Prácticas» · «hecha pensando en ti» · nombre completo, CUN | Fundido por el papel; entra la caja de música. |
| 4 · Momento 1 | 14–20 | 10,5–15 | Tarjeta de la Mesa (expediente ficticio) con la línea «Document signal»: cinco documentos pasan a Aprobado uno a uno; el sexto queda «Requiere revisión». Contador 0/6 → 5/6. | Nota al margen: «lee cada soporte aquí mismo, sin enviarlo a ningún lado» | Una nota de caja de música por cada aprobación (corcheas). |
| 5 · Momento 2 | 20–25 | 15–18,75 | El inspector de la Carta de finalización con Aprobar / Devolver / Rechazar. Un círculo a mano rodea «Rechazar»; el cursor pulsa «Aprobar». | «La máquina lee.» / «Tú decides.» · «(nunca rechaza sola)» · aviso «Aprobado por una persona» | Toque de madera en el clic, en el tiempo 24. |
| 6 · Cierre | 25–32 | 18,75–24 | Vuelve la carta: despedida, firma, isotipo y una posdata. | «Con cariño,» · «el equipo de SIPRA Prácticas» · «CUN» · «P.D.: hecha a mano y con 3.984 pruebas.» | Acorde final de Fa que se apaga. |

Tiempos de lectura: cada línea queda fija al menos 0,3 s por palabra desde que termina de escribirse.
