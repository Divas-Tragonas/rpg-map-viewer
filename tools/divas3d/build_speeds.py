"""Velocitats de marxa del joc → WORK/sheets/marxes.json.

BG3 no deriva la velocitat de les animacions: la plantilla del personatge (RootTemplates/_merged.lsf,
GameObjects de tipus «character») porta `LocomotionParams[0]` amb `MovementSpeedStroll / Walk / Run /
Sprint / Dash` en m/s del món. Si una plantilla no en defineix un, l'hereta de `ParentTemplateId`; si cap
plantilla de la cadena el defineix, el posa el motor (valor que no és a les dades i que aquí no s'inventa:
el camp queda fora i l'app fa servir el seu).
Voladors: les stats del personatge (Stats/Generated/Data/Character.txt, camp `Stats` de la plantilla, amb
herència per `using`) porten `data "Flags" "Floating"` (ratpenat, imp, espectador…).

Ús: python build_speeds.py      (després: python pipeline.py catalog)
"""
import json, os, re
import bg3x, sheets
from divas3d_config import SHEETS

# Ordre de càrrega: els mòduls posteriors sobreescriuen. Honour (mode Honor) no hi entra.
MODULES = ['Shared', 'SharedDev', 'Gustav', 'GustavDev', 'GustavX']
FIELDS = {'stroll': 'MovementSpeedStroll', 'walk': 'MovementSpeedWalk', 'run': 'MovementSpeedRun',
          'sprint': 'MovementSpeedSprint', 'dash': 'MovementSpeedDash'}


def val(o, k):
    v = o.get(k)
    return v.get('value', v.get('handle')) if isinstance(v, dict) else v


def templates():
    out = {}
    for mod in MODULES:
        p = f'Public/{mod}/RootTemplates/_merged.lsf'
        bg3x.extract([p])
        d = json.load(open(bg3x.to_lsj(p), encoding='utf-8-sig'))
        for o in d['save']['regions']['Templates']['GameObjects']:
            if val(o, 'Type') != 'character':
                continue
            loco = (o.get('LocomotionParams') or [{}])[0]
            out[val(o, 'MapKey')] = {'name': val(o, 'Name'), 'parent': val(o, 'ParentTemplateId'),
                                     'stats': val(o, 'Stats'), 'mod': mod,
                                     **{k: val(loco, f) for k, f in FIELDS.items() if loco.get(f) is not None}}
    return out


def char_stats():
    out = {}
    for mod in MODULES:
        p = f'Public/{mod}/Stats/Generated/Data/Character.txt'
        bg3x.extract([p])
        cur = None
        for line in open(bg3x.local(p), encoding='utf-8-sig'):
            m = re.match(r'new entry "([^"]+)"', line)
            if m:
                cur = out.setdefault(m.group(1), {})
                continue
            if cur is None:
                continue
            m = re.match(r'using "([^"]+)"', line)
            if m:
                cur['using'] = m.group(1)
            m = re.match(r'data "Flags" "([^"]*)"', line)
            if m:
                cur['flags'] = m.group(1)
    return out


def main():
    T, S = templates(), char_stats()

    def resolve(k, f, depth=0):
        e = T.get(k)
        if not e or depth > 30:
            return None
        return (e[f], e['name']) if e.get(f) is not None else resolve(e['parent'], f, depth + 1)

    def flags(name, depth=0):
        e = S.get(name)
        if not e or depth > 30:
            return ''
        return e['flags'] if 'flags' in e else flags(e.get('using'), depth + 1)

    rows = {}
    for m in sheets.load('models'):
        k = m.get('bg3_template')
        if not k or k not in T:
            continue
        r = {'model': m['id'], 'rig': m['rig'], 'plantilla': T[k]['name'], 'uuid': k, 'fonts': {}}
        for f in FIELDS:
            v = resolve(k, f)
            if v:
                r[f], r['fonts'][f] = v
        st = (resolve(k, 'stats') or (None,))[0]
        r['stats'] = st
        if 'Floating' in flags(st).split(';'):
            r['vola'] = True
        rows[m['id']] = r
    os.makedirs(SHEETS, exist_ok=True)
    json.dump(rows, open(os.path.join(SHEETS, 'marxes.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print('marxes', len(rows), 'models amb plantilla;', sum(1 for r in rows.values() if 'walk' in r), 'amb walk,',
          sum(1 for r in rows.values() if 'run' in r), 'amb run,', sum(1 for r in rows.values() if r.get('vola')), 'voladors')


def marxa(r):
    """Fila de marxes.json → objecte `marxes` del catàleg (o None si el joc no hi diu res)."""
    if not r:
        return None
    o = {k: r[k] for k in ('walk', 'run', 'sprint') if isinstance(r.get(k), (int, float))}
    if r.get('vola'):
        o['vola'] = True
    if not o:
        return None
    o['font'] = r['plantilla']
    return o


if __name__ == '__main__':
    main()
