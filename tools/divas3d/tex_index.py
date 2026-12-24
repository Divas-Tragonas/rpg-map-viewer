"""Índex de TOTS els TextureBank del joc (v6.95, ronda 2 A8): python tex_index.py

L'índex d'efectes (build_spells.fx_index) només llegeix els bancs de Content/Assets/Effects; els materials d'efecte, però,
fan servir textures d'altres bancs (rampes per defecte dels materials font, roques, lianes, normals d'escuts…): sense
aquestes, export_fx.tex_file tornava null i l'app hi posava un quadrat blanc. Aquí s'indexen:
  · els TextureBank de banks.sqlite (personatges i armes, ja indexats per animsets);
  · els de la resta de Content/**/*.lsf (decals, natura, tilesets, decoració, [PAK]_Surfaces, _References…), extrets a
    BUILD/fx/raw (mai a WORK/extract) i convertits a .lsj.
Escriu BUILD/fx/tex_index.json { ID: {Name, SourceFile, SRGB, Width, Height, bank, src} }.
`vt_load()` fa el mateix amb els VirtualTextureBank (BUILD/fx/vt_index.json { ID: {Name, GTexFileName, src} }): les fulles
d'Entangle porten els mapes en una textura virtual.
"""
import json, os, re, sqlite3, sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import bg3x
from divas3d_config import BUILD, BG3_DATA, EXTRACT, INDEX

RAW = os.path.join(BUILD, 'fx', 'raw')
OUT = os.path.join(BUILD, 'fx', 'tex_index.json')
VT_OUT = os.path.join(BUILD, 'fx', 'vt_index.json')
SKIP = ('Content/Assets/Effects/', '/Characters/', 'HLOD', 'Dialogs', '/Sounds/', 'Voicebarks', 'CharacterVisuals',
        '/Weapons/', 'Timeline', 'Cinematic')


def _val(x):
    return x.get('value', x.get('handle')) if isinstance(x, dict) else x


def _raw(p):
    e = os.path.join(EXTRACT, p.replace('/', os.sep))
    return e if os.path.exists(e) else os.path.join(RAW, p.replace('/', os.sep))


def _extract(paths):
    by = defaultdict(list)
    for p in paths:
        if not os.path.exists(_raw(p)):
            by[bg3x.pak_of(p)].append(p)
    for pk, ps in by.items():
        src = os.path.join(BG3_DATA, pk.replace('/', os.sep))
        for i in range(0, len(ps), 150):
            rx = '^(' + '|'.join(re.escape(x) for x in ps[i:i + 150]) + ')$'
            bg3x.run(['-a', 'extract-package', '-s', src, '-d', RAW, '-x', rx, '--use-regex'])


def _lsj(p):
    src = _raw(p)
    dst = os.path.splitext(src)[0] + '.lsj'
    if os.path.abspath(dst).startswith(os.path.abspath(EXTRACT)):
        dst = os.path.join(RAW, 'lsj', os.path.relpath(dst, EXTRACT))
    if not os.path.exists(dst):
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        try:
            bg3x.run(['-a', 'convert-resource', '-s', src, '-d', dst])
        except Exception as ex:   # noqa
            print('  no convertit', p, str(ex)[:120])
            return None
    return dst


def _sqlite(bank):
    """(ID, Name, src, atributs) de cada recurs del banc a banks.sqlite"""
    db = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
    for rid, name, src, js in db.execute('SELECT id, name, src, json FROM res WHERE bank=?', (bank,)):
        try:
            yield rid, name, src, json.loads(js)
        except Exception:   # noqa
            continue


def _content(bank, skip):
    """(fitxer, recurs) de cada recurs del banc als Content/**/*.lsf sense cap tros de `skip` al camí"""
    rows = bg3x.find("path LIKE '%/Content/%' AND path LIKE '%.lsf'")
    ps = sorted({r[1] for r in rows if not any(s in r[1] for s in skip)})
    print('fitxers', len(ps))
    _extract(ps)
    with ThreadPoolExecutor(8) as ex:
        lsj = list(ex.map(_lsj, ps))
    for p, f in zip(ps, lsj):
        if not f:
            continue
        try:
            regs = json.load(open(f, encoding='utf-8-sig'))['save']['regions']
        except Exception:   # noqa
            continue
        for res in (regs.get(bank) or {}).get('Resource', []) or []:
            yield p, res


def _write(out, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    json.dump(out, open(dst, 'w', encoding='utf-8'))
    print(os.path.basename(dst), len(out))
    return out


def build():
    out = {}
    def add(rid, name, src, res):
        g = lambda k: _val(res.get(k))
        out[rid] = {'Name': name, 'SourceFile': g('SourceFile'), 'SRGB': g('SRGB'), 'Width': g('Width'),
                    'Height': g('Height'), 'bank': 'TextureBank', 'src': src}
    for rid, name, src, res in _sqlite('TextureBank'):
        add(rid, name, src, res)
    for p, res in _content('TextureBank', SKIP):
        add(_val(res.get('ID')), _val(res.get('Name')), p, res)
    return _write(out, OUT)


def vt_build():
    """textures virtuals: les de personatges i armes són a banks.sqlite; aquí, també les de Content/Assets/Effects"""
    out = {}
    for rid, name, src, res in _sqlite('VirtualTextureBank'):
        out[rid] = {'Name': name, 'GTexFileName': _val(res.get('GTexFileName')), 'src': src}
    for p, res in _content('VirtualTextureBank', SKIP[1:]):
        out[_val(res.get('ID'))] = {'Name': _val(res.get('Name')), 'GTexFileName': _val(res.get('GTexFileName')), 'src': p}
    return _write(out, VT_OUT)


def load():
    if os.path.exists(OUT):
        return json.load(open(OUT, encoding='utf-8'))
    return build()


def vt_load():
    if os.path.exists(VT_OUT):
        return json.load(open(VT_OUT, encoding='utf-8'))
    return vt_build()


if __name__ == '__main__':
    build() if '--load' not in sys.argv else print(len(load()))
