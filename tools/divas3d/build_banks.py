"""Extreu i converteix els bancs de recursos (_merged.lsf de Content/Assets/{Characters,Weapons,...})
i en fa WORK/index/banks.sqlite: res(id, bank, name, src, json).
També carrega english.loca a loca(handle, text). Ús: python build_banks.py"""
import json, os, re, sqlite3, sys
import bg3x
from divas3d_config import INDEX

FOLDERS = ('Characters', 'Weapons', 'Armor', 'Shields', 'Clothing', 'Accessories', 'Helmets', 'Equipment')


def flat(node):
    """Converteix un node LSJ a dict pla {attr: value}; els fills es guarden tal qual."""
    out = {}
    for k, v in node.items():
        if isinstance(v, dict) and 'type' in v:
            out[k] = v.get('value', v.get('handle'))
        else:
            out[k] = v
    return out


def main():
    con = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
    con.executescript('''
      CREATE TABLE IF NOT EXISTS res(id TEXT, bank TEXT, name TEXT, src TEXT, json TEXT);
      CREATE INDEX IF NOT EXISTS ix_res_id ON res(id);
      CREATE INDEX IF NOT EXISTS ix_res_name ON res(name);
      CREATE TABLE IF NOT EXISTS loca(handle TEXT PRIMARY KEY, text TEXT);
    ''')
    # loca
    if con.execute('SELECT COUNT(*) FROM loca').fetchone()[0] == 0:
        xml = bg3x.local('Localization/English/english.xml')
        txt = open(xml, encoding='utf-8-sig').read()
        rows = re.findall(r'<content contentuid="([^"]+)"[^>]*>(.*?)</content>', txt, re.S)
        con.executemany('INSERT OR REPLACE INTO loca VALUES (?,?)', rows)
        con.commit()
        print('loca', len(rows))
    like = ' OR '.join(f"path LIKE '%/Content/Assets/{f}/%'" for f in FOLDERS)
    # Els CharacterVisual de la majoria de criatures (zombis, etc.) són fora d'Assets:
    # Public/<mòdul>/Content/[PAK]_CharacterVisuals/_merged.lsf
    like += " OR path LIKE '%/Content/[PAK]_CharacterVisuals/%'"
    files = [r[1] for r in bg3x.find(f"name='_merged.lsf' AND ({like})")]
    done = {r[0] for r in con.execute('SELECT DISTINCT src FROM res')}
    files = [f for f in files if f not in done]
    print('fitxers per processar', len(files), flush=True)
    for i in range(0, len(files), 100):
        bg3x.extract(files[i:i + 100])
    for n, f in enumerate(files):
        try:
            lsj = bg3x.to_lsj(f)
            data = json.load(open(lsj, encoding='utf-8-sig'))
        except Exception as e:
            print('ERR', f, str(e)[:200])
            continue
        rows = []
        for bank, body in data['save']['regions'].items():
            if not isinstance(body, dict):
                continue
            for _, items in body.items():
                if not isinstance(items, list):
                    continue
                for it in items:
                    d = flat(it)
                    rid = d.get('ID') or d.get('MapKey') or ''
                    rows.append((rid, bank, d.get('Name', ''), f, json.dumps(it)))
        con.executemany('INSERT INTO res VALUES (?,?,?,?,?)', rows)
        if n % 100 == 0:
            con.commit()
            print(n, f, len(rows), flush=True)
    con.commit()
    print(con.execute('SELECT bank, COUNT(*) FROM res GROUP BY bank ORDER BY 2 DESC').fetchall())


if __name__ == '__main__':
    main()
