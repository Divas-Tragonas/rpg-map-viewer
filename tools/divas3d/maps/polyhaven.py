"""Textures PBR CC0 de Poly Haven (API pública, sense compte). Es baixen a WORK/dl/polyhaven/<id>/.

    python polyhaven.py cobblestone_floor_01 castle_brick_07 ...   → imprimeix les rutes en JSON
"""
import json, os, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from divas3d_config import WORK  # noqa: E402

API = 'https://api.polyhaven.com/files/'
DL = os.path.join(WORK, 'dl', 'polyhaven')
# Mapa de Poly Haven → nom curt nostre. nor_gl: normal amb la convenció de glTF (Y amunt).
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'Rough': 'rough'}
UA = {'User-Agent': 'divas3d-map-tools/1.0'}


def _get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def fetch(asset_id, res='1k'):
    """Baixa (si cal) diff/nor/rough d'una textura i en retorna les rutes locals."""
    out = os.path.join(DL, asset_id)
    os.makedirs(out, exist_ok=True)
    meta_p = os.path.join(out, 'files.json')
    if os.path.exists(meta_p):
        files = json.load(open(meta_p, encoding='utf-8'))
    else:
        files = json.loads(_get(API + asset_id))
        json.dump(files, open(meta_p, 'w', encoding='utf-8'))
    paths = {}
    for k, short in MAPS.items():
        f = files.get(k, {}).get(res, {}).get('jpg')
        if not f:
            continue
        p = os.path.join(out, f'{short}_{res}.jpg')
        if not os.path.exists(p) or os.path.getsize(p) != f.get('size'):
            open(p, 'wb').write(_get(f['url']))
        paths[short] = p
    if 'diff' not in paths:
        raise RuntimeError(f'{asset_id}: Poly Haven no té la textura difusa a {res}')
    return paths


if __name__ == '__main__':
    print(json.dumps({a: fetch(a) for a in sys.argv[1:]}, indent=1))
