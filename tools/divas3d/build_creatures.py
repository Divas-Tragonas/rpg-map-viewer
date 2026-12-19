"""Catàleg de plantilles de personatge de BG3 → WORK/index/creatures.sqlite.
Una fila per plantilla 'character', amb herència de ParentTemplateId resolta per a
nom, visual, raça, stats i etiquetes. Ús: python build_creatures.py"""
import json, os, sqlite3
import bg3x
from divas3d_config import INDEX

FIELDS = ('DisplayName', 'CharacterVisualResourceID', 'Race', 'Stats', 'Icon', 'Archetype',
          'AnimationSetResourceID', 'Equipment', 'SpeakerGroupList', 'Title')


def val(o, k):
    v = o.get(k)
    if isinstance(v, dict):
        return v.get('value', v.get('handle'))
    return v


def tags(o):
    out = []
    for t in o.get('Tags') or []:
        for x in t.get('Tag', []):
            out.append(val(x, 'Object'))
    return out


def main():
    tmpls = {}
    for r in bg3x.find("path LIKE '%RootTemplates/_merged.lsf'"):
        d = json.load(open(bg3x.to_lsj(r[1]), encoding='utf-8-sig'))
        for o in d['save']['regions']['Templates']['GameObjects']:
            if val(o, 'Type') != 'character':
                continue
            k = val(o, 'MapKey')
            e = {f: val(o, f) for f in FIELDS}
            e.update(Name=val(o, 'Name'), Parent=val(o, 'ParentTemplateId'), Tags=tags(o), src=r[1])
            tmpls[k] = e   # els paquets posteriors (Dev, X) sobreescriuen
    banks = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))

    def loca(h):
        if not h:
            return None
        r = banks.execute('SELECT text FROM loca WHERE handle=?', (h,)).fetchone()
        return r[0] if r else None

    def resolve(k, f, depth=0):
        e = tmpls.get(k)
        if not e or depth > 20:
            return None
        v = e.get(f)
        if v in (None, '', []):
            return resolve(e['Parent'], f, depth + 1)
        return v

    con = sqlite3.connect(os.path.join(INDEX, 'creatures.sqlite'))
    con.executescript('''DROP TABLE IF EXISTS creatures;
      CREATE TABLE creatures(uuid TEXT PRIMARY KEY, name TEXT, display TEXT, visual TEXT, race TEXT,
        stats TEXT, icon TEXT, animset TEXT, parent TEXT, tags TEXT, src TEXT);
      CREATE INDEX ix_cr_display ON creatures(display); CREATE INDEX ix_cr_name ON creatures(name);''')
    rows = []
    for k, e in tmpls.items():
        rows.append((k, e['Name'], loca(resolve(k, 'DisplayName')), resolve(k, 'CharacterVisualResourceID'),
                     resolve(k, 'Race'), resolve(k, 'Stats'), resolve(k, 'Icon'),
                     resolve(k, 'AnimationSetResourceID'), e['Parent'],
                     json.dumps(e['Tags'] or resolve(k, 'Tags') or []), e['src']))
    con.executemany('INSERT INTO creatures VALUES (?,?,?,?,?,?,?,?,?,?,?)', rows)
    con.commit()
    print('plantilles', len(rows), 'amb visual', sum(1 for r in rows if r[3]))


if __name__ == '__main__':
    main()
