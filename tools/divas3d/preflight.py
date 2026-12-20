"""Preflight del mode 3D (§4.3): creua tots els fulls i llista què falta.

Només llegeix. Carrega els fulls d'assets (WORK/sheets) i els de l'app (docs/3d/sheets), i:
  1. llista cada cel·la buida, amb «?» o amb un `estat` diferent de `verificat` o `bloquejat`;
  2. comprova les referències entre fulls (model.rig, model.materials, bestiary-map.model,
     events.slot per a cada esquelet en ús, maps…);
  3. comprova que existeix cada fitxer citat (glb, miniatures, captures);
  4. escriu WORK/evidence/preflight-AAAAMMDD-HHMM.md i surt amb codi 1 si hi ha forats.

Ús:  python preflight.py [--quiet]
"""
import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from divas3d_config import ASSETS, EVIDENCE, SHEETS, WORK  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
APP_SHEETS = os.path.join(REPO, 'docs', '3d', 'sheets')

# Fulls canònics (els auxiliars, com anims_<RIG>.json, no són taules del disseny).
ASSET_SHEETS = ['models', 'rigs', 'materials', 'animations', 'maps', 'bestiary-map']
APP = ['features', 'events']
DONE = {'verificat', 'bloquejat'}
# Columnes que poden quedar buides sense que sigui un forat.
OPTIONAL = {
    'models': {'notes', 'arma_dreta', 'arma_esquerra'},
    'materials': {'notes', 'colors_tint', 'msk', 'vt_gtex', 'pm', 'nm'},
    'bestiary-map': {'notes'},
    'animations': {'impacte_t', 'velocitat_nativa_m_s'},
    'rigs': {'clips_extra'},
    'maps': {'notes', 'llums'},
}
# Columnes que són fitxers: (full, columna, carpeta base).
FILE_COLS = [
    ('models', 'glb_hi', 'assets'), ('models', 'glb_lo', 'assets'), ('models', 'miniatura', 'assets'),
    ('models', 'verificat_visual', 'work'), ('materials', 'verificat_visual', 'work'),
    ('rigs', 'llibreria_anims_hi', 'assets'), ('rigs', 'llibreria_anims_lo', 'assets'),
    ('maps', 'glb_hi', 'assets'), ('maps', 'glb_lo', 'assets'), ('maps', 'imatge_cenital', 'assets'),
    ('maps', 'mapa_alcades', 'assets'), ('maps', 'uvtt', 'assets'), ('maps', 'verificat_visual', 'work'),
    ('features', 'test_visual', 'work'),
]
KEY = {'animations': lambda r: f"{r.get('rig')}/{r.get('slot')}", 'bestiary-map': lambda r: r.get('clau_app'),
       'events': lambda r: r.get('esdeveniment')}
VALID_NONE = {'cap', 'n/a'}


def key_of(sheet, row):
    return (KEY.get(sheet) or (lambda r: r.get('id')))(row)


def is_empty(v):
    if v is None:
        return True
    if isinstance(v, str):
        s = v.strip()
        return s in ('', '?') or s.endswith(' ?')
    if isinstance(v, (list, dict)):
        return len(v) == 0
    return False


def cell_holes(sheet, rows):
    """Cel·les buides o «?» i files sense acabar (estat ≠ verificat/bloquejat)."""
    out = []
    opt = OPTIONAL.get(sheet, set())
    for r in rows:
        k = key_of(sheet, r)
        for col, v in r.items():
            if col in opt:
                continue
            if is_empty(v):
                out.append((sheet, k, col, 'buida o «?»'))
        est = r.get('estat')
        if est is not None and est not in DONE:
            out.append((sheet, k, 'estat', f'«{est}» (no és verificat ni bloquejat)'))
    return out


def ref_holes(sheets):
    """Referències entre fulls que no resolen."""
    out = []
    rigs = {r.get('id') for r in sheets.get('rigs', [])}
    mats = {r.get('id') for r in sheets.get('materials', [])}
    models = {r.get('id') for r in sheets.get('models', [])}
    anim = {(r.get('rig'), r.get('slot')) for r in sheets.get('animations', [])}
    for m in sheets.get('models', []):
        if m.get('rig') not in VALID_NONE and m.get('rig') not in rigs:
            out.append(('models', m.get('id'), 'rig', f"«{m.get('rig')}» no és a rigs.json"))
        for mid in m.get('materials') or []:
            if mid not in mats:
                out.append(('models', m.get('id'), 'materials', f'«{mid}» no és a materials.json'))
    for b in sheets.get('bestiary-map', []):
        mod = b.get('model')
        if mod and mod not in VALID_NONE and mod not in models:
            out.append(('bestiary-map', b.get('clau_app'), 'model', f'«{mod}» no és a models.json'))
    rigs_in_use = {m.get('rig') for m in sheets.get('models', []) if m.get('rig') not in VALID_NONE}
    for e in sheets.get('events', []):
        for slot in str(e.get('slot') or '').split('|'):
            slot = slot.strip()
            if not slot or slot in VALID_NONE:
                continue
            for rig in sorted(x for x in rigs_in_use if x):
                if (rig, slot) not in anim:
                    out.append(('events', e.get('esdeveniment'), 'slot', f'«{slot}» no té fila a animations.json per a {rig}'))
    return out


def file_holes(sheets, assets_dir, work_dir):
    out = []
    bases = {'assets': assets_dir, 'work': work_dir}
    for sheet, col, base in FILE_COLS:
        for r in sheets.get(sheet, []):
            v = r.get(col)
            if is_empty(v) or (isinstance(v, str) and v.strip() in VALID_NONE):
                continue
            for p in (v if isinstance(v, list) else [v]):
                p = str(p).split(' — ')[-1].split(', ')[0].strip()
                full = p if os.path.isabs(p) else os.path.join(bases[base], p.replace('/', os.sep))
                if not os.path.exists(full):
                    out.append((sheet, key_of(sheet, r), col, f'no existeix: {p}'))
    return out


def load_rows(path):
    with open(path, encoding='utf-8') as f:
        d = json.load(f)
    return d if isinstance(d, list) else None


def load_all():
    sheets, missing = {}, []
    for name in ASSET_SHEETS + APP:
        p = os.path.join(APP_SHEETS if name in APP else SHEETS, f'{name}.json')
        if not os.path.exists(p):
            missing.append(name)
            continue
        rows = load_rows(p)
        if rows is None:
            missing.append(name)
            continue
        sheets[name] = rows
    return sheets, missing


def run(sheets, missing, assets_dir=ASSETS, work_dir=WORK):
    holes = [(m, '-', '-', 'el full no existeix') for m in missing]
    for name, rows in sheets.items():
        holes += cell_holes(name, rows)
    holes += ref_holes(sheets)
    holes += file_holes(sheets, assets_dir, work_dir)
    return holes


def report(holes, sheets):
    now = datetime.datetime.now()
    lines = [f'# Preflight {now:%Y-%m-%d %H:%M}', '']
    lines.append('| Full | Files |')
    lines.append('|---|---|')
    for n in ASSET_SHEETS + APP:
        lines.append(f'| {n} | {len(sheets.get(n, []))} |')
    lines += ['', f'**Forats: {len(holes)}**', '']
    if holes:
        lines.append('| Full | Fila | Columna | Problema |')
        lines.append('|---|---|---|---|')
        for s, k, c, p in holes:
            lines.append(f'| {s} | {k} | {c} | {p} |')
    return now, '\n'.join(lines) + '\n'


def main():
    sheets, missing = load_all()
    holes = run(sheets, missing)
    now, md = report(holes, sheets)
    os.makedirs(EVIDENCE, exist_ok=True)
    out = os.path.join(EVIDENCE, f'preflight-{now:%Y%m%d-%H%M}.md')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(md)
    if '--quiet' not in sys.argv:
        by = {}
        for s, *_ in holes:
            by[s] = by.get(s, 0) + 1
        print(f'preflight: {len(holes)} forats {by} → {out}')
    return 1 if holes else 0


if __name__ == '__main__':
    sys.exit(main())
