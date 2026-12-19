"""Lectura i escriptura dels fulls JSON (font de veritat). Cada full és una llista de files (dict).
Fulls d'assets: WORK/sheets (contenen rutes i noms del joc). Fulls de l'app: <repo>/docs/3d/sheets."""
import json, os
from divas3d_config import SHEETS

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
APP_SHEETS = os.path.join(REPO, 'docs', '3d', 'sheets')

KEYS = {'models': 'id', 'rigs': 'id', 'materials': 'id', 'maps': 'id', 'bestiary-map': 'clau_app',
        'animations': ('rig', 'slot'), 'features': 'id', 'events': 'esdeveniment'}
APP = {'features', 'events'}


def path(name):
    return os.path.join(APP_SHEETS if name in APP else SHEETS, f'{name}.json')


def load(name):
    p = path(name)
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else []


def save(name, rows):
    os.makedirs(os.path.dirname(path(name)), exist_ok=True)
    json.dump(rows, open(path(name), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)


def key_of(name, row):
    k = KEYS[name]
    return tuple(row.get(x) for x in k) if isinstance(k, tuple) else row.get(k)


def upsert(name, row):
    rows = load(name)
    k = key_of(name, row)
    for i, r in enumerate(rows):
        if key_of(name, r) == k:
            r.update(row)
            rows[i] = r
            break
    else:
        rows.append(row)
    save(name, rows)
    return row
