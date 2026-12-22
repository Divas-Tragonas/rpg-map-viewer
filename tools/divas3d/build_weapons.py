"""Armes del joc per a l'app 3D: python build_weapons.py [--tipus] [--models id ...] [--no-build]

Dues coses (fonts i cadena a docs/3d-bg3-motor.md §6):
  · --tipus: una arma del joc per a cada tipus de l'app (espasa, cimitarra, arc…), la plantilla base del tipus
    a Weapon.txt (p. ex. WPN_Scimitar). Les fa servir qualsevol model quan el DM diu l'arma de l'atac.
  · --models: l'arma de l'equip de cada criatura, com la porta al joc: plantilla `Equipment`
    (EQP_Goblin_Scimitar) → Stats/Generated/Equipment.txt → Data/Weapon.txt (RootTemplate) → plantilla d'objecte
    (EquipmentTypeID, VisualTemplate) → VisualBank → GR2. Sense --models ni --tipus fa totes dues coses per a tots
    els models de WORK/sheets/models.json.
L'os on va cada arma surt d'EquipmentTypes.lsx (BoneMainUnsheathed, BoneOffHandUnsheathed, …Sheathed).
Escriu WORK/sheets/weapons-map.json; `pipeline.py catalog` en fa `armes` (tipus → GLB i ossos) i `armesModel`
(model → la seva arma). Cada GLB es construeix amb build_model.build (mateixes textures i optimització).
"""
import json, os, re, sys
import xml.etree.ElementTree as ET
import bg3x, resolve
from divas3d_config import BUILD, INDEX, SHEETS

# EquipmentType del joc → tipus d'arma de l'app (src/lib/three/attackFx.ts, WeaponKind)
KIND = {
    'Longsword': 'espasa', 'Shortsword': 'espasa', 'Rapier': 'espasa', 'Greatsword': 'espasa_gran',
    'Scimitar': 'cimitarra', 'Dagger': 'daga', 'Handaxe': 'destral', 'Battleaxe': 'destral_gran',
    'Greataxe': 'destral_gran', 'Mace': 'maça', 'Morningstar': 'maça', 'Flail': 'maça', 'LightHammer': 'martell',
    'Warhammer': 'martell', 'Maul': 'martell', 'Spear': 'llança', 'Trident': 'llança', 'Pike': 'llança',
    'Halberd': 'alabarda', 'Glaive': 'alabarda', 'Quarterstaff': 'basto', 'Club': 'garrot', 'Greatclub': 'garrot',
    'Shortbow': 'arc', 'Longbow': 'arc', 'LightCrossbow': 'ballesta', 'HandCrossbow': 'ballesta',
    'HeavyCrossbow': 'ballesta', 'Javelin': 'javelina', 'Shield': 'escut', 'Sickle': 'destral', 'WarPick': 'destral',
}
# plantilla base preferida per a cada tipus de l'app (la primera que existeixi a Weapon.txt)
BASE = {
    'espasa': ['WPN_Longsword', 'WPN_Shortsword'], 'espasa_gran': ['WPN_Greatsword'], 'cimitarra': ['WPN_Scimitar'],
    'daga': ['WPN_Dagger'], 'destral': ['WPN_Handaxe'], 'destral_gran': ['WPN_Greataxe', 'WPN_Battleaxe'],
    'maça': ['WPN_Mace', 'WPN_Morningstar'], 'martell': ['WPN_Warhammer', 'WPN_LightHammer'], 'llança': ['WPN_Spear'],
    'alabarda': ['WPN_Halberd', 'WPN_Glaive'], 'basto': ['WPN_Quarterstaff'], 'garrot': ['WPN_Club'],
    'arc': ['WPN_Shortbow', 'WPN_Longbow'], 'ballesta': ['WPN_LightCrossbow', 'WPN_HandCrossbow'],
    'javelina': ['WPN_Javelin'], 'escut': ['ARM_Shield'],
}


def v(x):
    return x.get('value', x.get('handle')) if isinstance(x, dict) else x


# ── estadístiques (fitxers de text de Stats/Generated)
def stats_files(name):
    rows = bg3x.find("path LIKE ? AND path LIKE '%/Stats/Generated/%'", (f'%/{name}',))
    paths = sorted({r[1] for r in rows}, key=lambda p: ('Dev' in p, p))
    bg3x.extract(paths)
    return [bg3x.local(p) for p in paths]


def parse_entries(files):
    """`new entry "X"` / `using "Y"` / `data "K" "V"` → {X: {'using': Y, K: V}} (els posteriors manen)."""
    out, cur = {}, None
    for f in files:
        with open(f, encoding='utf-8', errors='replace') as fh:
            lines = fh.readlines()
        for line in lines:
            m = re.match(r'\s*new entry "([^"]+)"', line)
            if m:
                cur = out.setdefault(m.group(1), {})
                continue
            if cur is None:
                continue
            m = re.match(r'\s*using "([^"]+)"', line)
            if m:
                cur['using'] = m.group(1)
            m = re.match(r'\s*data "([^"]+)" "([^"]*)"', line)
            if m:
                cur[m.group(1)] = m.group(2)
    return out


def field(entries, name, key, depth=0):
    e = entries.get(name)
    if not e or depth > 10:
        return None
    return e.get(key) or (field(entries, e['using'], key, depth + 1) if e.get('using') else None)


def parse_equipment(files):
    """`new equipment "EQP_X"` → [noms d'entrada] (i el conjunt d'armes inicial)."""
    out, cur = {}, None
    for f in files:
        with open(f, encoding='utf-8', errors='replace') as fh:
            lines = fh.readlines()
        for line in lines:
            m = re.match(r'\s*new equipment "([^"]+)"', line)
            if m:
                cur = out[m.group(1)] = {'items': [], 'weaponset': None}
                continue
            if cur is None:
                continue
            m = re.match(r'\s*add initialweaponset "([^"]+)"', line)
            if m:
                cur['weaponset'] = m.group(1)
            m = re.match(r'\s*add equipment entry "([^"]+)"', line)
            if m:
                cur['items'].append(m.group(1))
    return out


# ── plantilles (RootTemplates) i tipus d'equip
def templates():
    cache = os.path.join(INDEX, 'templates_items.json')
    if os.path.exists(cache):
        return json.load(open(cache, encoding='utf-8'))
    out = {}
    for r in bg3x.find("path LIKE '%RootTemplates/_merged.lsf'"):
        bg3x.extract([r[1]])
        d = json.load(open(bg3x.to_lsj(r[1]), encoding='utf-8-sig'))
        for o in d['save']['regions']['Templates']['GameObjects']:
            k = v(o.get('MapKey'))
            out[k] = {f: v(o.get(f)) for f in ('Name', 'Type', 'ParentTemplateId', 'VisualTemplate', 'EquipmentTypeID', 'Equipment')}
    json.dump(out, open(cache, 'w', encoding='utf-8'))
    return out


def tfield(tm, k, f, depth=0):
    e = tm.get(k)
    if not e or depth > 20:
        return None
    return e.get(f) or tfield(tm, e.get('ParentTemplateId'), f, depth + 1)


def equipment_types():
    """EquipmentTypes.lsx → {uuid: {Name, BoneMainUnsheathed, …}}."""
    out = {}
    for r in bg3x.find("path LIKE '%/EquipmentTypes/%.lsx'"):
        bg3x.extract([r[1]])
        for node in ET.parse(bg3x.local(r[1])).iter('node'):
            if node.get('id') != 'EquipmentType':
                continue
            a = {x.get('id'): x.get('value') for x in node.findall('attribute')}
            if a.get('UUID'):
                out[a['UUID']] = a
    return out


# ── construir una arma
def build_weapon(item_uuid, tm, etypes, no_build=False, props=''):
    vt = tfield(tm, item_uuid, 'VisualTemplate')
    et = etypes.get(tfield(tm, item_uuid, 'EquipmentTypeID') or '', {})
    vis = vt and resolve.visual(vt, 'Weapon')
    if not vis:
        return {'error': f'sense visual (VisualTemplate {vt})', 'template': item_uuid}
    wid = vis['name'].lower() if vis['name'].upper().startswith('WPN_') else 'wpn_' + vis['name'].lower()
    mats = {o['material']: resolve.material(o['material']) for o in vis['objects'] if o['material']}
    plan = {'id': wid, 'template': {'uuid': item_uuid, 'name': tm[item_uuid]['Name'], 'display': None},
            'character_visual': {'id': None, 'name': ''},
            # l'arma és el seu propi esquelet (Dummy_Root i, si en té, ossos de la corda de l'arc)
            'skeleton': {'id': vis.get('skeleton'), 'gr2': vis['gr2'], 'name': vis['name']},
            'parts': [vis], 'materials': mats}
    row = {'id': wid, 'template': item_uuid, 'template_name': tm[item_uuid]['Name'], 'visual': vis['name'],
           'gr2': vis['gr2'], 'equipment_type': et.get('Name'), 'kind': KIND.get(et.get('Name') or ''),
           'os': et.get('BoneMainUnsheathed') or 'Dummy_R_Hand', 'os_ma_esquerra': et.get('BoneOffHandUnsheathed'),
           'os_enfundada': et.get('BoneMainSheathed'), 'os_origen_enfundada': et.get('SourceBoneSheathed'),
           # a dues mans: les propietats de l'arma a Weapon.txt («Twohanded»), no l'EquipmentType (que també
           # porta l'animació de dues mans de les armes versàtils)
           'dues_mans': 'twohanded' in (props or '').lower(), 'propietats': props or None}
    if no_build:
        return row
    p = os.path.join(BUILD, 'plans', f'{wid}.json')
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(plan, open(p, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    import build_model
    try:
        out = build_model.build(wid)
        row.update(glb_hi=out['hi'], glb_lo=out['lo'])
        # errors de textures (prepare_textures els apunta al pla però no para): l'arma surt però s'avisa
        tp = os.path.join(BUILD, 'plans', f'{wid}.tex.json')
        if os.path.exists(tp):
            errs = [f"{m.get('name')}: {m['out']['error']}" for m in json.load(open(tp, encoding='utf-8'))['materials'].values()
                    if (m.get('out') or {}).get('error')]
            if errs:
                row['avisos'] = errs
    except Exception as e:   # p. ex. un GR2 sense esquelet: queda apuntat i no entra al catàleg
        row['error'] = str(e)[:400]
    return row


def main(a):
    tm, etypes = templates(), equipment_types()
    weapons = parse_entries(stats_files('Weapon.txt') + stats_files('Armor.txt'))
    equip = parse_equipment(stats_files('Equipment.txt'))
    no_build = '--no-build' in a
    rows, by_item = [], {}

    def item_row(name):
        rt = field(weapons, name, 'RootTemplate')
        if not rt or rt not in tm:
            return {'error': f'{name}: sense RootTemplate'}
        if rt not in by_item:
            by_item[rt] = build_weapon(rt, tm, etypes, no_build, field(weapons, name, 'Weapon Properties'))
            rows.append(by_item[rt])
        return by_item[rt]

    do_types = '--tipus' in a or '--models' not in a
    do_models = '--models' in a or '--tipus' not in a
    kinds = {}
    if do_types:
        for kind, names in BASE.items():
            name = next((n for n in names if n in weapons), None)
            r = item_row(name) if name else {'error': 'cap plantilla base'}
            kinds[kind] = r.get('id') if not r.get('error') else None
            print(kind, '→', name, r.get('glb_hi') or r.get('error'))
    per_model = {}
    if do_models:
        sheet = json.load(open(os.path.join(SHEETS, 'models.json'), encoding='utf-8-sig'))
        models = sheet.get('rows', sheet) if isinstance(sheet, dict) else sheet
        ids = a[a.index('--models') + 1:] if '--models' in a else []
        ids = [x for x in ids if not x.startswith('--')]
        for m in models:
            if ids and m['id'] not in ids:
                continue
            t = m.get('bg3_template')
            eq = t and tfield(tm, t, 'Equipment')
            if not eq or eq not in equip:
                per_model[m['id']] = {'equipment': eq, 'nota': 'la plantilla no porta equip (cal triar-ne una arma)'}
                continue
            got = []
            for it in equip[eq]['items']:
                r = item_row(it)
                if r.get('id') and not r.get('error'):
                    got.append(r['id'])
            per_model[m['id']] = {'equipment': eq, 'weaponset': equip[eq]['weaponset'], 'armes': got}
            print(m['id'], eq, got)
    dst = os.path.join(SHEETS, 'weapons-map.json')
    old = json.load(open(dst, encoding='utf-8')) if os.path.exists(dst) else {}
    res = {'armes': {**old.get('armes', {}), **{r['id']: r for r in rows if r.get('id')}},
           'tipus': {**old.get('tipus', {}), **{k: w for k, w in kinds.items() if w}},
           'models': {**old.get('models', {}), **per_model}}
    json.dump(res, open(dst, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    errs = [r for r in rows if r.get('error')]
    warn = [r for r in rows if r.get('avisos')]
    print(f'{len(rows)} armes ({len(errs)} amb error, {len(warn)} amb textures que han fallat), {len(per_model)} models →', dst)
    for r in warn:
        print('  AVÍS', r['id'], '; '.join(r['avisos'])[:300])
    for r in errs:
        print('  ERROR', r.get('template_name') or r.get('template'), r['error'][:200])


if __name__ == '__main__':
    main(sys.argv[1:])
