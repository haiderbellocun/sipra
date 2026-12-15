# Música y efectos de /brag (80 BPM, Fa mayor). Todo sobre la misma rejilla de corcheas.
import numpy as np, wave, sys

SR = 44100
DUR = 24.0
N = int(SR * DUR)
BEAT = 0.75
E8 = BEAT / 2
rng = np.random.default_rng(11)

mus = np.zeros((N, 2))
fx = np.zeros((N, 2))

def hz(n):  # n: número MIDI
    return 440.0 * 2 ** ((n - 69) / 12)

def add(buf, t0, sig, pan=0.0, gain=1.0):
    i = int(round(t0 * SR))
    if i >= N: return
    sig = sig[: N - i]
    l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
    buf[i:i + len(sig), 0] += sig * l * gain
    buf[i:i + len(sig), 1] += sig * r * gain

def env(n, att=0.01, dec=2.0):
    t = np.arange(n) / SR
    a = np.clip(t / att, 0, 1)
    return a * np.exp(-t / dec)

def piano_e(nota, largo=2.8, vel=1.0):
    n = int(largo * SR); t = np.arange(n) / SR; f = hz(nota)
    s = np.sin(2*np.pi*f*t) + .35*np.sin(2*np.pi*2*f*t)*np.exp(-t/.6) + .12*np.sin(2*np.pi*3*f*t)*np.exp(-t/.3)
    s *= 1 + .12 * np.sin(2*np.pi*4.2*t)            # trémolo suave
    e = env(n, .012, 1.4)
    e[-int(.25*SR):] *= np.linspace(1, 0, int(.25*SR))
    return s * e * vel

def bajo(nota, largo=1.4):
    n = int(largo * SR); t = np.arange(n) / SR; f = hz(nota)
    s = np.sin(2*np.pi*f*t) + .25*np.sin(2*np.pi*2*f*t)
    e = env(n, .02, .9); e[-int(.15*SR):] *= np.linspace(1, 0, int(.15*SR))
    return s * e

def campana(nota, largo=1.6):
    n = int(largo * SR); t = np.arange(n) / SR; f = hz(nota)
    s = np.sin(2*np.pi*f*t) + .25*np.sin(2*np.pi*2.76*f*t)*np.exp(-t/.25) + .1*np.sin(2*np.pi*5.4*f*t)*np.exp(-t/.1)
    return s * env(n, .004, .55)

def ruido_filtrado(largo, lo, hi):
    n = int(largo * SR)
    x = rng.standard_normal(n)
    X = np.fft.rfft(x); fr = np.fft.rfftfreq(n, 1/SR)
    X[(fr < lo) | (fr > hi)] = 0
    return np.fft.irfft(X, n)

# Progresión: un acorde por compás (3 s)
F, A, C, E, G, Bb, D = 65, 69, 72, 76, 67, 70, 62
ACORDES = [
    ([53, 60, 64, 69], 41),   # Fmaj7 (voces: F3 C4 E4 A4) · bajo F2
    ([57, 60, 64, 67], 45),   # Am7
    ([58, 62, 65, 69], 46),   # Bbmaj7
    ([60, 64, 67, 69], 48),   # C6
    ([53, 60, 64, 69], 41),   # Fmaj7
    ([57, 62, 65, 69], 50),   # Dm7 (con A en el bajo de voces)
    ([58, 62, 65, 69], 46),   # Bbmaj7
    ([55, 60, 64, 70], 48),   # C7 (se resuelve a F en 22,5)
]
for b, (voces, raiz) in enumerate(ACORDES):
    t0 = b * 3.0
    entra = 1.0 if b > 0 else 0.85
    for k, v in enumerate(voces):
        rasgueo = k * 0.018            # leve arpegiado, como a mano
        add(mus, t0 + rasgueo, piano_e(v, 2.9, .16 * entra), pan=-.3 + .2 * k)
        if b < 7:
            add(mus, t0 + 2 * BEAT + rasgueo, piano_e(v + 12 if k == 3 else v, 1.4, .07), pan=.25 - .15 * k)
    if b >= 1 and b < 7:
        add(mus, t0, bajo(raiz, 1.45), gain=.22)
        add(mus, t0 + 2 * BEAT, bajo(raiz + 7, 1.4), gain=.15)
    elif b == 7:
        add(mus, t0, bajo(raiz, 1.45), gain=.22)

# Resolución final en Fa (22,5 s) que se apaga
for k, v in enumerate([53, 60, 65, 69, 72]):
    add(mus, 22.5 + k * .022, piano_e(v, 1.5, .15), pan=-.3 + .15 * k)
add(mus, 22.5, bajo(41, 1.5), gain=.24)
add(mus, 22.5, campana(84, 1.5), pan=.3, gain=.09)

# Caja de música dispersa (pentatónica de Fa), desde el compás 3
MELODIA = [(6.0, 81), (6.75, 79), (7.125, 77), (7.875, 84), (8.25, 81), (9.0, 79), (9.75, 77),
           (15.0, 81), (15.75, 84), (16.5, 86), (17.25, 84), (18.75, 81), (19.5, 79), (20.25, 77), (21.0, 74), (21.75, 77)]
for t0, n in MELODIA:
    add(mus, t0, campana(n), pan=.35, gain=.075)

# Escobillas: ruido suave en corcheas, a partir del compás 2
for i in range(int(3.0 / E8), int(22.5 / E8)):
    t0 = i * E8
    acento = .9 if i % 2 == 0 else .55
    s = ruido_filtrado(.12, 5000, 11000) * env(int(.12*SR), .004, .035)
    add(mus, t0, s, pan=.4 if i % 2 else -.2, gain=.022 * acento)

# ── Efectos (mismo tono, misma rejilla, por debajo de la música)
# Roce de papel al posarse cada documento (corcheas desde 4,5 s)
for i in range(7):
    s = ruido_filtrado(.32, 700, 4500)
    n = len(s); t = np.arange(n) / SR
    s *= np.sin(np.pi * np.clip(t / .32, 0, 1)) ** 2
    add(fx, 4.5 + i * E8, s, pan=-.5 + i * .16, gain=.05)
# Revelación: campanas Fa-La-Do al aparecer el isotipo (7,875 s)
for k, n in enumerate([77, 81, 84]):
    add(fx, 7.875 + k * .04, campana(n, 1.8), pan=-.2 + .2 * k, gain=.07)
# Una nota de caja de música por cada documento aprobado (corcheas desde 11,625 s)
for i, n in enumerate([72, 74, 77, 79, 81]):
    add(fx, 11.625 + i * E8, campana(n, 1.2), pan=-.4 + .2 * i, gain=.09)
add(fx, 11.625 + 5 * E8, campana(67, 1.0), pan=.4, gain=.05)   # «requiere revisión»: nota baja y tenue
# Clic de madera al aprobar (18,0 s, tiempo 24)
n = int(.09 * SR); t = np.arange(n) / SR
clic = (np.sin(2*np.pi*hz(84)*t) * .6 + ruido_filtrado(.09, 1500, 6000) * .4) * env(n, .001, .018)
add(fx, 18.0, clic, pan=-.2, gain=.12)
# Corazón dibujado (21,75 s): campana suave
add(fx, 21.75, campana(89, 1.4), pan=.3, gain=.05)

# ── Mezcla: reverberación de sala pequeña, compartida, y limitador suave
mezcla = mus + fx * 0.9
largo_ir = int(1.8 * SR); t = np.arange(largo_ir) / SR
ir = rng.standard_normal((largo_ir, 2)) * np.exp(-t / .45)[:, None]
ir /= np.sqrt((ir ** 2).sum(axis=0))
M = 1 << int(np.ceil(np.log2(N + largo_ir)))
hum = np.zeros_like(mezcla)
for c in range(2):
    hum[:, c] = np.fft.irfft(np.fft.rfft(mezcla[:, c], M) * np.fft.rfft(ir[:, c], M), M)[:N]
salida = mezcla + hum * .22
# Entrada y salida suaves
fi = int(.04 * SR); salida[:fi] *= np.linspace(0, 1, fi)[:, None]
fo = int(1.0 * SR); salida[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
salida = np.tanh(salida * 1.6) / np.tanh(1.6)
salida *= 0.89 / np.max(np.abs(salida))
pcm = (salida * 32767).astype(np.int16)
with wave.open(sys.argv[1] if len(sys.argv) > 1 else 'musica.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('ok', pcm.shape)
