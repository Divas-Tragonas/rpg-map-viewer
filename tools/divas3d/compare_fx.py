# Compara les màgies gravades (`capture_fx.mjs`) amb els vídeos del joc (bg3.wiki): fulls amb els mateixos instants i la
# mateixa mida en metres, i una taula amb el que es pot mesurar (quan, quant de temps, quin color, com de gran i quant crema).
#
#   python compare_fx.py --joc <dir> --app <dir> --out <dir> [--abans <dir>] [--nomes fireball,grease] [--sense-fulls]
#
# --joc: <tipus>.mp4 del joc (només 15 en tenen); --app: <tipus>.mp4 de l'app; --abans: la gravació anterior, per veure si
# alguna ha empitjorat. Escriu <out>/<tipus>_<sencer|qui|diana>.jpg, <out>/compara.md i <out>/compara.json.
# Els números diuen on mirar; si s'hi assembla, ho diu qui mira els fulls (docs/3d-bg3-lsfx.md §7.6).
import argparse, concurrent.futures as cf, json, os, shutil, subprocess, sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

FFMPEG = os.environ.get('DIVAS_FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'

# Cada vídeo del joc, a 1280×720: peus de qui llança i de la diana (o centre de l'àrea) en píxels, i píxels per metre allà.
# Mesurat amb l'anella de selecció (0,95 m de diàmetre) i amb els cercles d'àrea (Fireball 4 m de radi, Stinking Cloud 6,
# Grease 4, Acid Arrow 2); els marcats amb `~` surten de la perspectiva del terra (±15 %).
# (l'anella de selecció del joc fa 1,06 m de diàmetre, no 0,95; les dianes que surten d'una superfície ja es mesuraven bé)
JOC = {
    'acid_arrow':    ((838, 373, 75), (613, 490, 102)),
    'burning_hands': ((432, 411, 83.8), (560, 608, 117)),    # ~ diana
    'cloud':         ((851, 533, 65.4), (539, 408, 50)),
    'cure_wounds':   ((581, 480, 107), (400, 560, 145)),   # ~ qui llança
    'detect_magic':  ((656, 552, 149), (656, 552, 149)),
    'fire_bolt':     ((320, 451, 86.6), (904, 490, 90)),    # ~ diana
    'fireball':      ((136, 392, 74), (844, 410, 51.5)),
    'grease':        ((384, 464, 72.6), (821, 405, 58.8)),
    'hold':          ((395, 485, 134), (746, 624, 169)),   # ~ diana (un nen)
    'lightning':     ((275, 450, 64.2), (720, 330, 54)),     # ~ diana: mig camí del llamp, que surt del quadre
    'magic_missile': ((261, 515, 84), (493, 355, 69)),     # ~ diana
    'necrotic_ray':  ((734, 328, 70), (560, 632, 155)),    # ~ diana (un nen)
    'ray_of_frost':  ((288, 376, 87.7), (1036, 510, 98.6)),   # ~ diana
    'thunder':       ((261, 515, 84), (493, 355, 69)),     # ~ diana
    'vanish':        ((630, 552, 142), (630, 552, 142)),
}
# La càmera de la demo (`view=magia`, 8 m), a 960×540. Les màgies sobre un mateix no tenen diana a part.
APP = ((175, 385, 90.2), (730, 255, 65.8))
SOBRE_SI = {'detect_magic', 'vanish'}
# metres d'ample que es veuen al full de la diana (l'àrea sencera, si en té)
AMPLE = {'fireball': 12, 'cloud': 15, 'grease': 11, 'thunder': 9, 'lightning': 9, 'acid_arrow': 7}
TEMPS = (-1.0, -.5, -.2, 0, .1, .2, .35, .6, 1.0, 1.8)       # segons respecte del moment de més llum
CEL = (320, 200)
FPS = 30


def quadres(p, w=960, h=540):
    r = subprocess.run([FFMPEG, '-v', 'error', '-i', str(p), '-vf', f'fps={FPS},scale={w}:{h}:flags=area', '-f', 'rawvideo',
                        '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(r, np.uint8).reshape(-1, h, w, 3)


def lineal(u8):
    c = u8.astype(np.float32) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def oklab(rgb):
    l, m, s = np.cbrt(np.maximum(0, np.array([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566],
                                              [.0883024619, .2817188376, .6299787005]]) @ rgb))
    return np.array([.2104542553 * l + .7936177850 * m - .0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + .4505937099 * s,
                     .0259040371 * l + .7827717662 * m - .8086757660 * s])


def signatura(V, ppm):
    """El que canvia respecte del primer moment (quieta, sense màgia): llum afegida a cada fotograma, i color, mida i zones
    cremades al moment de més llum. `ppm`: píxels per metre on passa, per dir la mida en metres quadrats."""
    P = V[:, ::2, ::2]
    base = np.median(P[:4], 0)
    lb = lineal(base)
    llum, taca = [], []
    for f in P:
        d = np.maximum(0, (lineal(f) - lb).max(2) - .02)
        llum.append(float(d.mean()) * 1000)
        taca.append(float((d > .08).mean()))
    llum, taca = np.array(llum), np.array(taca)
    k = int(llum.argmax())
    viu = np.flatnonzero(llum > .1 * llum[k])
    mig = llum > .5 * llum[k]
    a = b = k
    while a > 0 and mig[a - 1]: a -= 1
    while b < len(mig) - 1 and mig[b + 1]: b += 1

    def color(i):
        # la llum afegida on no s'ha cremat: allà on tot és 255 no se sap de quin color era
        f = P[min(max(i, 0), len(P) - 1)]
        d = np.maximum(0, lineal(f) - lb)
        q = (d.max(2) > .04) & (f.max(2) < 250)
        return d[q].mean(0) if q.any() else np.zeros(3)
    c0, c1 = color(k), color(k + round(.4 * FPS))
    cremat = 100 * float(((P[k] >= 250).all(2) & (base < 235).any(2)).mean())
    px = P.shape[1] * P.shape[2]
    return {'inici': viu[0] / FPS, 'pic': k / FPS, 'final': viu[-1] / FPS, 'mig': (b - a + 1) / FPS, 'llum': float(llum[k]),
            'cremat': cremat, 'mida': float(np.sqrt(taca.max() * px * 4) / ppm), 'color': c0.tolist(), 'despres': c1.tolist()}, llum


def hexa(c):
    c = np.array(c, float)
    c = c / max(1e-6, c.max())
    s = np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)
    return '#' + ''.join(f'{int(round(255 * v)):02x}' for v in np.clip(s, 0, 1))


def matis(a, b):
    """Distància de matís i saturació (OKLab a la mateixa claror); 0 = igual, > 0,08 es veu de seguida."""
    f = lambda c: oklab(np.array(c, float) / max(1e-6, max(c)))
    x, y = f(a), f(b)
    return float(np.hypot(x[1] - y[1], x[2] - y[2]))


def retall(f, on, ample):
    x, y, s = on
    w, h = f.shape[1], f.shape[0]
    cw = ample * s
    ch = cw * CEL[1] / CEL[0]
    cx, cy = x, y - .8 * s
    box = (int(cx - cw / 2), int(cy - ch * .55), int(cx + cw / 2), int(cy + ch * .45))
    im = Image.fromarray(f).crop(box)
    return im.resize(CEL, Image.LANCZOS)


def full(files, nom, out):
    """`files`: [(etiqueta, fotogrames, fotograma del pic, on (x, y, px/m) | None, metres)]: una fila per vídeo, partida en dos."""
    n = len(TEMPS) // 2
    im = Image.new('RGB', (n * CEL[0], 2 * len(files) * CEL[1]))
    d = ImageDraw.Draw(im)
    for r, (et, V, k, on, m) in enumerate(files):
        for i, t in enumerate(TEMPS):
            j = k + round(t * FPS)
            x, y = (i % n) * CEL[0], ((i // n) * len(files) + r) * CEL[1]
            if 0 <= j < len(V):
                im.paste(retall(V[j], on, m) if on else Image.fromarray(V[j]).resize(CEL, Image.LANCZOS), (x, y))
            d.rectangle((x, y, x + 118, y + 13), fill=(0, 0, 0))
            d.text((x + 3, y + 1), f'{et} {t:+.2f} s' + ('' if 0 <= j < len(V) else ' (fora)'), fill=(255, 230, 120))
    im.save(out / nom, quality=88)


def una(t, a):
    joc, app, abans = Path(a.joc) / f'{t}.mp4', Path(a.app) / f'{t}.mp4', Path(a.abans) / f'{t}.mp4' if a.abans else None
    if not app.exists(): return t, None
    V = {'app': quadres(app)}
    if t in JOC and joc.exists(): V['joc'] = quadres(joc)
    if abans and abans.exists(): V['abans'] = quadres(abans)
    k_joc = .75                                               # els vídeos del joc són a 1280; aquí tot a 960
    ref = tuple((x * k_joc, y * k_joc, s * k_joc) for x, y, s in JOC[t]) if t in JOC else None
    lloc = {'joc': ref, 'app': APP if t not in SOBRE_SI else (APP[0], APP[0])}
    lloc['abans'] = lloc['app']
    r, pic = {}, {}
    for n, f in V.items():
        s, _ = signatura(f, lloc[n][1][2])
        r[n], pic[n] = s, round(s['pic'] * FPS)
    if not a.sense_fulls:
        ordre = [n for n in ('joc', 'app', 'abans') if n in V]
        out = Path(a.out)
        full([(n, V[n], pic[n], None, 0) for n in ordre], f'{t}_sencer.jpg', out)
        full([(n, V[n], pic[n], lloc[n][0], 5) for n in ordre], f'{t}_qui.jpg', out)
        if t not in SOBRE_SI: full([(n, V[n], pic[n], lloc[n][1], AMPLE.get(t, 6)) for n in ordre], f'{t}_diana.jpg', out)
    return t, r


def fila(t, r):
    j, a, b = r.get('joc'), r['app'], r.get('abans')
    f1 = lambda s: f"{s['pic'] - s['inici']:.2f} · {s['final'] - s['pic']:.2f} · {s['mig']:.2f}"
    av = []
    if j:
        dm, dd = matis(j['color'], a['color']), matis(j['despres'], a['despres'])
        if dm > .08: av.append(f'color {dm:.2f}')
        if dd > .08: av.append(f'color després {dd:.2f}')
        for k, nom, lim in (('mida', 'mida', 1.5), ('mig', 'durada', 1.8)):
            q = a[k] / max(j[k], 1e-3)
            if q > lim or q < 1 / lim: av.append(f'{nom} ×{q:.2f}')
        if a['cremat'] > 2 * j['cremat'] + .5: av.append(f"crema {a['cremat']:.1f} % (joc {j['cremat']:.1f} %)")
        if b:
            pitjor = dm - matis(j['color'], b['color'])
            if pitjor > .03: av.append(f'color pitjor que abans (+{pitjor:.2f})')
    c = lambda s: f"{hexa(s['color'])} → {hexa(s['despres'])}"
    return (f"| {t} | {f1(j) if j else '—'} | {f1(a)} | {c(j) if j else '—'} | {c(a)} | "
            f"{j['mida']:.1f} | {a['mida']:.1f} |" if j else f'| {t} | — | {f1(a)} | — | {c(a)} | — | {a["mida"]:.1f} |') + f" {'; '.join(av) or '—'} |"


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--joc', required=True)
    p.add_argument('--app', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--abans')
    p.add_argument('--nomes')
    p.add_argument('--sense-fulls', action='store_true')
    a = p.parse_args()
    Path(a.out).mkdir(parents=True, exist_ok=True)
    tots = a.nomes.split(',') if a.nomes else sorted(f.stem for f in Path(a.app).glob('*.mp4'))
    with cf.ThreadPoolExecutor(max(1, min(4, (os.cpu_count() or 2) - 1))) as ex:
        R = {t: r for t, r in ex.map(lambda t: una(t, a), tots) if r}
    lin = ['# Màgies: app contra joc', '',
           'Temps en segons: del començament al moment de més llum · fins al final · a més de mitja llum. Color: el de la llum',
           'afegida, al moment de més llum i 0,4 s després. Mida: costat (m) del quadrat amb la mateixa superfície encesa.', '',
           '| Màgia | temps joc | temps app | color joc | color app | mida joc | mida app | avisos |', '|---|---|---|---|---|---|---|---|']
    lin += [fila(t, r) for t, r in R.items()]
    (Path(a.out) / 'compara.md').write_text('\n'.join(lin) + '\n', encoding='utf-8')
    (Path(a.out) / 'compara.json').write_text(json.dumps(R, indent=1), encoding='utf-8')
    print('\n'.join(lin[6:]))


if __name__ == '__main__':
    sys.exit(main())
