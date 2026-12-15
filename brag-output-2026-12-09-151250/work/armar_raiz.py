# Arma composition/index.html: escenas, voz, música con ducking, efectos y fondo audio-reactivo.
import json, os, wave

BASE = os.path.dirname(os.path.abspath(__file__))
COMP = os.path.join(BASE, '..', 'composition')

ESCENAS = [  # id, archivo, inicio, duración
    ('s1', 's1-papeles', 0.0, 6.9), ('s2', 's2-ingreso', 6.9, 6.65), ('s3', 's3-arl', 13.55, 7.25),
    ('s4', 's4-eps', 20.8, 7.75), ('s5', 's5-decision', 28.55, 7.45), ('s6', 's6-adres', 36.0, 8.5),
    ('s7', 's7-mesa', 44.5, 7.15), ('s8', 's8-cierre', 51.65, 6.25),
]
TOTAL = 57.9

def dur_wav(p):
    with wave.open(p) as w:
        return w.getnframes() / w.getframerate()

voces = []
for i, (sid, _, ini, _) in enumerate(ESCENAS):
    off = 0.5 if i == 0 else 0.3
    d = dur_wav(os.path.join(COMP, 'assets', 'voice', f'l{i+1}.wav'))
    voces.append((f'vo{i+1}', f'assets/voice/l{i+1}.wav', round(ini + off, 3), round(d, 3)))

# Ducking de la música: 0,34 sin voz, 0,13 bajo la voz
pts = [{'t': 0, 'v': 0.34}]
for _, _, s, d in voces:
    pts.append({'t': round(s - 0.22, 3), 'v': 0.34 if len(pts) > 1 else 0.34})
    pts.append({'t': round(s, 3), 'v': 0.13})
    pts.append({'t': round(s + d, 3), 'v': 0.13})
    pts.append({'t': round(s + d + 0.28, 3), 'v': 0.3})
fin_voz = voces[-1][2] + voces[-1][3]
pts.append({'t': round(fin_voz + 0.6, 3), 'v': 0.38})
pts.append({'t': round(TOTAL - 1.6, 3), 'v': 0.38})
pts.append({'t': TOTAL, 'v': 0.0})
# Ordenar y quitar puntos que retroceden (huecos muy cortos)
pts.sort(key=lambda p: p['t'])
limpio = []
for p in pts:
    if limpio and p['t'] <= limpio[-1]['t']:
        limpio[-1] = p
    else:
        limpio.append(p)
auto = json.dumps({'version': 1, 'lanes': [{'target': 'volume', 'points': limpio}]}, separators=(',', ':'))

# Efectos: (inicio, archivo, volumen)
D = ['assets/sfx/interface/drop_001.ogg', 'assets/sfx/interface/drop_002.ogg', 'assets/sfx/interface/drop_003.ogg']
CLIC = 'assets/sfx/ui/mouseclick1.ogg'
sfx = []
for i in range(6):
    sfx.append((0.45 + i * 0.53 + 0.4, D[i % 3], 0.5))
sfx += [(6.9 + 2.2, CLIC, 0.7), (6.9 + 3.5, D[1], 0.45), (6.9 + 4.55, D[2], 0.45)]
sfx += [(13.55 + 3.38, 'assets/sfx/impact/impactSoft_medium_001.ogg', 0.75)]
sfx += [(20.8 + 0.8, 'assets/sfx/casino/card-slide-1.ogg', 0.5), (20.8 + 1.85, CLIC, 0.7)]
sfx += [(20.8 + 3.35 + i * 0.62, 'assets/sfx/impact/impactWood_light_000.ogg' if i % 2 == 0 else 'assets/sfx/impact/impactWood_light_002.ogg', 0.45) for i in range(4)]
sfx += [(28.55 + 5.55, CLIC, 0.7), (28.55 + 5.75, 'assets/sfx/interface/bong_001.ogg', 0.5)]
sfx += [(36.0 + 2.2, CLIC, 0.7), (36.0 + 4.9, 'assets/sfx/casino/card-slide-1.ogg', 0.5)]
sfx += [(36.0 + 5.0 + i * 0.53, D[i], 0.42) for i in range(3)]
sfx += [(36.0 + 6.6, 'assets/sfx/interface/bong_001.ogg', 0.6)]
sfx += [(44.5 + 1.95 + i * 1.05, CLIC, 0.6) for i in range(3)]
sfx += [(44.5 + 2.05 + i * 1.05, 'assets/sfx/casino/card-slide-1.ogg', 0.35) for i in range(3)]
sfx.sort()
import subprocess
FFPROBE = os.path.join(BASE, 'venv', 'Lib', 'site-packages', 'static_ffmpeg', 'bin', 'win32', 'ffprobe.EXE')
def largo(src):
    out = subprocess.run([FFPROBE, '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', os.path.join(COMP, src)], capture_output=True, text=True).stdout
    return round(float(out.strip()), 3)
carriles = []  # fin de cada carril
lineas_sfx = []
for n, (t, src, vol) in enumerate(sfx):
    k = next((j for j, fin in enumerate(carriles) if fin <= t), None)
    if k is None:
        carriles.append(0); k = len(carriles) - 1
    L = largo(src)
    carriles[k] = t + L
    lineas_sfx.append(f'<audio id="fx{n+1:02d}" class="clip" data-start="{t:.3f}" data-duration="{L}" data-track-index="{20+k}" data-volume="{vol}" src="{src}"></audio>')

# Datos audio-reactivos: RMS de la música cada 0,25 s, suavizado
datos = json.load(open(os.path.join(BASE, 'musica-audio.json')))
fr = datos['frames']
rms = []
paso = 0.25
t = 0.0
while t < TOTAL:
    a = int(t * 30); b = min(int((t + paso) * 30), len(fr))
    seg = [f['rms'] for f in fr[a:b]] or [0]
    rms.append(round(sum(seg) / len(seg), 3))
    t += paso
mx = max(rms) or 1
rms = [round(r / mx, 3) for r in rms]

hosts = '\n'.join(
    f'      <div id="{sid}" data-composition-id="{sid}" data-composition-src="compositions/{f}.html" data-start="{ini}" data-duration="{d}" '
    f'data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>'
    for sid, f, ini, d in ESCENAS)
lineas_voz = '\n'.join(
    f'      <audio id="{vid}" class="clip" data-start="{s}" data-duration="{d}" data-track-index="3" data-volume="1" src="{src}"></audio>'
    for vid, src, s, d in voces)

html = f'''<!doctype html>
<html lang="es-CO" data-composition-variables='[
  {{"id":"color-ground","type":"color","label":"Fondo","default":"#FBF3E6"}},
  {{"id":"color-ink","type":"color","label":"Tinta","default":"#043C43"}},
  {{"id":"color-accent","type":"color","label":"Acento","default":"#079F9A"}},
  {{"id":"color-sun","type":"color","label":"Ámbar","default":"#F2A93B"}}
]'>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      :root {{
        --color-ground: #FBF3E6;
        --color-ink: #043C43;
        --color-ink-soft: #3D5A5C;
        --color-accent: #079F9A;
        --color-accent-ink: #067F7B;
        --color-sun: #F2A93B;
        --color-sun-ink: #8F5600;
        --color-coral-ink: #B8231F;
        --font-display: "Nunito";
      }}
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: var(--color-ground); }}
      #root {{ position: relative; width: 1920px; height: 1080px; overflow: hidden; font-family: var(--font-display); }}
      #fondo {{ position: absolute; inset: 0; background: radial-gradient(130% 100% at 50% 35%, #FDF8EF 0%, #FBF3E6 55%, #F3E4CC 100%); }}
      .mancha {{ position: absolute; border-radius: 50%; filter: blur(90px); }}
      #m1 {{ left: -260px; top: -240px; width: 900px; height: 760px; background: rgba(7, 159, 154, 0.2); }}
      #m2 {{ left: 1240px; top: 560px; width: 900px; height: 700px; background: rgba(242, 169, 59, 0.24); }}
      #brillo {{ position: absolute; left: 560px; top: 200px; width: 1100px; height: 760px; border-radius: 50%; filter: blur(110px);
        background: rgba(242, 169, 59, 0.22); opacity: 0.4; }}
      #grano {{ position: absolute; inset: 0; opacity: 0.18; mix-blend-mode: multiply; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{TOTAL}" data-width="1920" data-height="1080">
      <div id="fondo" data-layout-ignore>
        <div class="mancha" id="m1"></div>
        <div class="mancha" id="m2"></div>
        <div id="brillo"></div>
        <svg id="grano" width="1920" height="1080"><filter id="ruido"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 .45  0 0 0 0 .36  0 0 0 0 .25  0 0 0 .8 0"/></filter><rect width="100%" height="100%" filter="url(#ruido)"/></svg>
      </div>
{hosts}
      <audio id="musica" class="clip" data-start="0" data-duration="{TOTAL}" data-track-index="10" data-volume="1" data-automation='{auto}' src="assets/music/happy-beats-business-moves-vol-9-by-ende-dot-app.mp3"></audio>
{lineas_voz}
      {chr(10).join('      ' + l for l in lineas_sfx).lstrip()}
    </div>
    <script>
      const tl = gsap.timeline({{ paused: true }});
      // Fondo vivo y lento: las manchas de acuarela se desplazan a lo largo de toda la pieza.
      tl.fromTo("#m1", {{ x: 0, y: 0 }}, {{ x: 380, y: 160, duration: {TOTAL}, ease: "sine.inOut" }}, 0);
      tl.fromTo("#m2", {{ x: 0, y: 0 }}, {{ x: -420, y: -140, duration: {TOTAL}, ease: "sine.inOut" }}, 0);
      // Audio-reactivo (sutil): el brillo cálido respira con el RMS de la música, muestreado cada {paso} s.
      const RMS = {json.dumps(rms)};
      RMS.forEach(function (r, i) {{
        tl.to("#brillo", {{ opacity: 0.25 + r * 0.55, scale: 0.97 + r * 0.06, duration: {paso}, ease: "sine.inOut" }}, i * {paso});
      }});
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
'''
open(os.path.join(COMP, 'index.html'), 'w', encoding='utf-8').write(html)
print('voces', voces)
print('sfx', len(sfx), 'carriles', len(carriles), 'puntos ducking', len(limpio))
