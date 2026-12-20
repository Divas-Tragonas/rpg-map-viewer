"""Lectura i escriptura dels fulls JSON (font de veritat). Cada full és una llista de files (dict).
Fulls d'assets: WORK/sheets (contenen rutes i noms del joc). Fulls de l'app: <repo>/docs/3d/sheets."""
import json, os, time
from contextlib import contextmanager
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
    tmp = f'{path(name)}.{os.getpid()}.tmp'   # escriptura atòmica: qui llegeix mai veu un full a mitges
    json.dump(rows, open(tmp, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    os.replace(tmp, path(name))


def key_of(name, row):
    k = KEYS[name]
    return tuple(row.get(x) for x in k) if isinstance(k, tuple) else row.get(k)


@contextmanager
def locked(name):
    """Bloqueig entre processos (directori atòmic): diversos `pipeline.py model` en paral·lel (fase 9)
    perdien files en llegir i reescriure el mateix full alhora."""
    lk = path(name) + '.lock'
    t0 = time.time()
    while True:
        try:
            os.makedirs(lk)
            break
        except FileExistsError:
            if time.time() - t0 > 120:   # bloqueig orfe d'un procés mort
                os.rmdir(lk)
            time.sleep(0.05)
    try:
        yield
    finally:
        os.rmdir(lk)


def upsert(name, row):
    with locked(name):
        return _upsert(name, row)


def _upsert(name, row):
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
