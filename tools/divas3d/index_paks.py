"""Indexa tots els .pak de BG3 a WORK/index/bg3.sqlite (taula files(pak, path, size)).

Només llegeix el joc (Divine list-package). Torna a indexar només els .pak que han canviat
(mida o data). Ús:  python index_paks.py [--force]
Config: divas3d_config.py (WORK, BG3_DATA, DIVINE).
"""
import os, sqlite3, subprocess, sys, time
from divas3d_config import WORK, BG3_DATA, DIVINE

DB = os.path.join(WORK, 'index', 'bg3.sqlite')


def paks():
    for root, _, files in os.walk(BG3_DATA):
        for f in files:
            if f.lower().endswith('.pak'):
                yield os.path.join(root, f)


def main():
    force = '--force' in sys.argv
    con = sqlite3.connect(DB)
    con.executescript('''
      CREATE TABLE IF NOT EXISTS paks(pak TEXT PRIMARY KEY, size INTEGER, mtime REAL, nfiles INTEGER, indexed_at TEXT);
      CREATE TABLE IF NOT EXISTS files(pak TEXT, path TEXT, name TEXT, ext TEXT, size INTEGER);
      CREATE INDEX IF NOT EXISTS ix_files_path ON files(path);
      CREATE INDEX IF NOT EXISTS ix_files_name ON files(name);
      CREATE INDEX IF NOT EXISTS ix_files_ext ON files(ext);
    ''')
    for p in sorted(paks()):
        rel = os.path.relpath(p, BG3_DATA).replace('\\', '/')
        st = os.stat(p)
        row = con.execute('SELECT size, mtime FROM paks WHERE pak=?', (rel,)).fetchone()
        if row and not force and row[0] == st.st_size and abs(row[1] - st.st_mtime) < 1:
            continue
        t0 = time.time()
        out = subprocess.run([DIVINE, '-g', 'bg3', '-a', 'list-package', '-s', p],
                             capture_output=True, text=True, encoding='utf-8', errors='replace')
        rows = []
        for line in out.stdout.splitlines():
            parts = line.split('\t')
            if len(parts) < 2:
                continue
            path = parts[0]
            try:
                size = int(parts[1])
            except ValueError:
                continue
            name = path.rsplit('/', 1)[-1]
            ext = name.rsplit('.', 1)[-1].lower() if '.' in name else ''
            rows.append((rel, path, name.lower(), ext, size))
        con.execute('DELETE FROM files WHERE pak=?', (rel,))
        con.executemany('INSERT INTO files VALUES (?,?,?,?,?)', rows)
        con.execute('INSERT OR REPLACE INTO paks VALUES (?,?,?,?,?)',
                    (rel, st.st_size, st.st_mtime, len(rows), time.strftime('%Y-%m-%d %H:%M')))
        con.commit()
        err = out.stderr.strip().splitlines()[-1:] if out.returncode else []
        print(f'{rel}: {len(rows)} fitxers ({time.time() - t0:.1f}s) {err}', flush=True)
    con.close()


if __name__ == '__main__':
    main()
