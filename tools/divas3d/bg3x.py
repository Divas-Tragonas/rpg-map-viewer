"""Ajudants comuns: consultar l'índex, extreure fitxers concrets i convertir recursos.
Tot va a WORK/extract/<ruta interna>. Només lectura dels .pak."""
import os, re, sqlite3, subprocess
from collections import defaultdict
from divas3d_config import WORK, BG3_DATA, DIVINE, EXTRACT, INDEX

_db = None


def db():
    global _db
    if _db is None:
        _db = sqlite3.connect(os.path.join(INDEX, 'bg3.sqlite'))
    return _db


def find(where, args=()):
    return db().execute(f'SELECT pak, path, size FROM files WHERE {where}', args).fetchall()


def pak_of(path):
    r = db().execute('SELECT pak FROM files WHERE path=? COLLATE NOCASE ORDER BY pak DESC', (path,)).fetchall()
    # els pedaços (Patch*) guanyen als paquets base
    paks = [x[0] for x in r]
    for p in paks:
        if p.startswith('Patch'):
            return p
    return paks[0] if paks else None


def local(path):
    return os.path.join(EXTRACT, path.replace('/', os.sep))


def run(args):
    r = subprocess.run([DIVINE, '-g', 'bg3'] + args, capture_output=True, text=True,
                       encoding='utf-8', errors='replace')
    if r.returncode != 0:
        raise RuntimeError(f'Divine {args[:2]}: {r.stdout[-500:]} {r.stderr[-500:]}')
    return r.stdout


def extract(paths):
    """Extreu una llista de rutes internes (agrupades per paquet, una regex per paquet)."""
    by = defaultdict(list)
    out = []
    for p in paths:
        dst = local(p)
        out.append(dst)
        if os.path.exists(dst):
            continue
        pk = pak_of(p)
        if not pk:
            raise FileNotFoundError(p)
        by[pk].append(p)
    for pk, ps in by.items():
        src = os.path.join(BG3_DATA, pk.replace('/', os.sep))
        if len(ps) == 1:
            os.makedirs(os.path.dirname(local(ps[0])), exist_ok=True)
            run(['-a', 'extract-single-file', '-s', src, '-d', local(ps[0]), '-f', ps[0]])
        else:
            for i in range(0, len(ps), 200):
                chunk = ps[i:i + 200]
                rx = '^(' + '|'.join(re.escape(x) for x in chunk) + ')$'
                run(['-a', 'extract-package', '-s', src, '-d', EXTRACT, '-x', rx, '--use-regex'])
    return out


def to_lsj(path):
    """Converteix un .lsf/.lsx extret a .lsj (JSON) i en retorna la ruta."""
    src = local(path) if not os.path.isabs(path) else path
    dst = os.path.splitext(src)[0] + '.lsj'
    if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src):
        run(['-a', 'convert-resource', '-s', src, '-d', dst])
    return dst
