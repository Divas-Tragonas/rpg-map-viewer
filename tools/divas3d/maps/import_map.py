"""Importador d'escenaris 3D per a l'app (§7.5). Accepta qualsevol fitxer de WORK/incoming-maps.

    python import_map.py <fitxer|nom a incoming-maps> [--id ID] [--nom "Nom"] [--ppm 64]
                         [--escala auto|F] [--tall 2.6]
    python import_map.py --prova      → genera la masmorra de prova (Poly Haven) i la importa

Surt a assets3d/maps/:
  <id>.<hash>.hi.glb / .lo.glb   escenari (gltf-transform: WebP, meshopt)
  <id>.<hash>.cenital.webp       imatge cenital (fons 2D, Preparar i pla B)
  <id>.<hash>.alcades.png        mapa d'alçades: 16 bits repartits en R (alt) i G (baix), 0..alcada_max_m;
                                 A = 0 on no hi ha terra
  <id>.<hash>.dd2vtt             Universal VTT: imatge + graella + parets + portes + llums
i omple la fila de sheets/maps.json (estat «fet»; «verificat» quan se n'han mirat les captures).
"""
import argparse, base64, hashlib, io, json, os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from divas3d_config import WORK, BUILD, ASSETS, BLENDER, EVIDENCE  # noqa: E402
import sheets  # noqa: E402
from PIL import Image  # noqa: E402

INCOMING = os.path.join(WORK, 'incoming-maps')
FORMATS = ('.glb', '.gltf', '.fbx', '.obj', '.dae', '.blend')
POST = os.path.join(os.path.dirname(HERE), 'gltf_post.mjs')
PROVA_TEX = ['cobblestone_floor_01', 'castle_brick_07', 'medieval_blocks_02', 'wood_planks']


def run(cmd, tag):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
    line = next((l for l in r.stdout.splitlines() if l.startswith(tag)), None)
    if r.returncode != 0 or not line:
        sys.stderr.write(r.stdout[-3000:] + r.stderr[-3000:])
        raise SystemExit(f'ha fallat: {tag}')
    return line


def heightmap_png(hj, dst):
    """heights.json → PNG RGBA: R/G = 16 bits d'alçada (0..alt_max), A = hi ha terra."""
    vals = [v for v in hj['v'] if v >= 0]
    alt_max = max(1.0, (int(max(vals, default=0) * 2) + 1) / 2) if vals else 1.0
    im = Image.new('RGBA', (hj['w'], hj['h']))
    px = []
    for v in hj['v']:
        if v < 0:
            px.append((0, 0, 0, 0))
        else:
            q = int(round(max(0.0, v) / alt_max * 65535))
            px.append((q >> 8, q & 255, 0, 255))
    im.putdata(px)
    im.save(dst, optimize=True)
    return alt_max


def make_prova():
    from polyhaven import fetch
    tex = {t: fetch(t) for t in PROVA_TEX}
    os.makedirs(os.path.join(BUILD, 'maps'), exist_ok=True)
    tj = os.path.join(BUILD, 'maps', 'prova_tex.json')
    json.dump(tex, open(tj, 'w', encoding='utf-8'))
    out = os.path.join(INCOMING, 'masmorra_prova.blend')
    run([BLENDER, '-b', '-P', os.path.join(HERE, 'bl_dungeon.py'), '--', tj, out], 'DUNGEON')
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('fitxer', nargs='?')
    ap.add_argument('--prova', action='store_true')
    ap.add_argument('--id'); ap.add_argument('--nom')
    ap.add_argument('--ppm', type=int, default=64)
    ap.add_argument('--escala', default='auto')
    ap.add_argument('--tall', type=float, default=2.6)
    a = ap.parse_args()

    if a.prova:
        src = make_prova()
        a.id = a.id or 'masmorra_prova'
        a.nom = a.nom or 'Masmorra de prova'
    else:
        if not a.fitxer:
            fs = sorted(f for f in os.listdir(INCOMING) if f.lower().endswith(FORMATS))
            raise SystemExit('Escenaris a incoming-maps:\n  ' + '\n  '.join(fs or ['(cap)']))
        src = a.fitxer if os.path.isabs(a.fitxer) else os.path.join(INCOMING, a.fitxer)
    if not os.path.exists(src):
        raise SystemExit(f'no existeix: {src}')
    if not src.lower().endswith(FORMATS):
        raise SystemExit(f'format no suportat (accepto {", ".join(FORMATS)})')
    mid = a.id or os.path.splitext(os.path.basename(src))[0].lower().replace(' ', '_')
    nom = a.nom or mid.replace('_', ' ').capitalize()

    out = os.path.join(BUILD, 'maps', mid)
    shutil.rmtree(out, ignore_errors=True)
    print(run([BLENDER, '-b', '-P', os.path.join(HERE, 'bl_import_map.py'), '--', src, out,
               str(a.ppm), str(a.escala), str(a.tall)], 'IMPORT_MAP'))
    meta = json.load(open(os.path.join(out, 'meta.json'), encoding='utf-8'))

    dst = os.path.join(ASSETS, 'maps')
    os.makedirs(dst, exist_ok=True)
    for f in os.listdir(dst):
        if f.startswith(mid + '.'):
            os.remove(os.path.join(dst, f))
    h = hashlib.sha1(open(os.path.join(out, 'src.glb'), 'rb').read()
                     + open(os.path.join(out, 'cenital.png'), 'rb').read()).hexdigest()[:8]
    base = f'{mid}.{h}'
    for q, size in (('hi', 2048), ('lo', 512)):
        r = subprocess.run(['node', POST, os.path.join(out, 'src.glb'), os.path.join(dst, f'{base}.{q}.glb'),
                            '--size', str(size)], capture_output=True, text=True)
        if r.returncode != 0:
            raise SystemExit(r.stderr[-2000:])

    im = Image.open(os.path.join(out, 'cenital.png'))
    buf = io.BytesIO()
    im.save(buf, 'WEBP', quality=88, method=5)
    open(os.path.join(dst, f'{base}.cenital.webp'), 'wb').write(buf.getvalue())
    alt_max = heightmap_png(json.load(open(os.path.join(out, 'heights.json'))), os.path.join(dst, f'{base}.alcades.png'))

    cw, ch = meta['mapa_casella']
    uvtt = {
        'format': 0.3,
        'resolution': {'map_origin': {'x': 0, 'y': 0}, 'map_size': {'x': cw, 'y': ch},
                       'pixels_per_grid': meta['mida_casella_px']},
        'line_of_sight': meta['parets'],
        'objects_line_of_sight': [],
        'portals': [{'position': {'x': (p[0]['x'] + p[1]['x']) / 2, 'y': (p[0]['y'] + p[1]['y']) / 2},
                     'bounds': p, 'rotation': 0, 'closed': True, 'freestanding': False} for p in meta['portes']],
        'lights': [{'position': {'x': round(l['x'] / 1.5, 3), 'y': round(l['z'] / 1.5, 3)},
                    'range': round(l['abast'] / 1.5, 2), 'intensity': l['intensitat'],
                    'color': l['color'].lstrip('#') + 'ff', 'shadows': True} for l in meta['llums']],
        'image': base64.b64encode(buf.getvalue()).decode('ascii'),
    }
    json.dump(uvtt, open(os.path.join(dst, f'{base}.dd2vtt'), 'w', encoding='utf-8'))

    ev = os.path.join(EVIDENCE, 'maps', mid)
    os.makedirs(ev, exist_ok=True)
    shutil.copy(os.path.join(out, 'cenital.png'), os.path.join(ev, 'cenital.png'))
    Image.open(os.path.join(dst, f'{base}.alcades.png')).getchannel('R').resize(
        (im.width // 4, im.height // 4)).save(os.path.join(ev, 'alcades_R.png'))

    rel = lambda f: f'maps/{f}'
    row = {
        'id': mid, 'nom_ca': nom, 'origen': 'procedural' if a.prova else 'internet',
        'fitxer_origen': os.path.basename(src), 'glb_hi': rel(f'{base}.hi.glb'), 'glb_lo': rel(f'{base}.lo.glb'),
        'metres_per_unitat': meta['escala'], 'limits_xz': meta['limits_xz'],
        'imatge_cenital': rel(f'{base}.cenital.webp'), 'mapa_alcades': rel(f'{base}.alcades.png'),
        'uvtt': rel(f'{base}.dd2vtt'), 'px_per_metre': meta['px_per_metre'],
        'mida_casella_px': meta['mida_casella_px'], 'origen_graella': [0, 0],
        'alcada_terra_per_defecte': 0, 'alcada_max_m': alt_max, 'tall_sostre_m': a.tall,
        'llums': meta['llums'], 'estat': 'fet', 'notes': '; '.join(meta['avisos']) or '',
    }
    old = next((r for r in sheets.load('maps') if r.get('id') == mid), {})
    if old.get('verificat_visual'):
        row['verificat_visual'] = old['verificat_visual']
    sheets.upsert('maps', row)
    print('MAPA', json.dumps({k: row[k] for k in ('id', 'glb_hi', 'imatge_cenital', 'px_per_metre', 'limits_xz',
                                                   'alcada_max_m')}, ensure_ascii=False),
          'parets', len(meta['parets']), 'portes', len(meta['portes']), 'llums', len(meta['llums']))


if __name__ == '__main__':
    main()
