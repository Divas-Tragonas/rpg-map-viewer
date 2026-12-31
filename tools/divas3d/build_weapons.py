"""Armes del joc per a l'app 3D: python build_weapons.py [--tipus] [--models id ...] [--no-build | --nous]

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
from divas3d_config import ASSETS, BUILD, INDEX, SHEETS

# EquipmentType del joc → tipus d'arma de l'app (src/lib/three/attackFx.ts, WeaponKind)
KIND = {
    'Longsword': 'espasa', 'Shortsword': 'espasa', 'Rapier': 'espasa', 'Greatsword': 'espasa_gran',
    'Scimitar': 'cimitarra', 'Dagger': 'daga', 'Handaxe': 'destral', 'Battleaxe': 'destral_gran',
    'Greataxe': 'destral_gran', 'Mace': 'maça', 'Morningstar': 'maça', 'Flail': 'maça', 'LightHammer': 'martell',
    'Warhammer': 'martell', 'Maul': 'martell', 'Spear': 'llança', 'Trident': 'llança', 'Pike': 'llança',
    'Halberd': 'alabarda', 'Glaive': 'alabarda', 'Quarterstaff': 'basto', 'Club': 'garrot', 'Greatclub': 'garrot',
    'Shortbow': 'arc', 'Longbow': 'arc', 'LightCrossbow': 'ballesta', 'HandCrossbow': 'ballesta',
    'HeavyCrossbow': 'ballesta', 'Javelin': 'javelina', 'Shield': 'escut', 'Sickle': 'destral', 'WarPick': 'destral',
    'Sling': 'fona',
}
# plantilla base preferida per a cada tipus de l'app (la primera que existeixi a Weapon.txt)
BASE = {
    'espasa': ['WPN_Longsword', 'WPN_Shortsword'], 'espasa_gran': ['WPN_Greatsword'], 'cimitarra': ['WPN_Scimitar'],
    'daga': ['WPN_Dagger'], 'destral': ['WPN_Handaxe'], 'destral_gran': ['WPN_Greataxe', 'WPN_Battleaxe'],
    'maça': ['WPN_Mace', 'WPN_Morningstar'], 'martell': ['WPN_Warhammer', 'WPN_LightHammer'], 'llança': ['WPN_Spear'],
    'alabarda': ['WPN_Halberd', 'WPN_Glaive'], 'basto': ['WPN_Quarterstaff'], 'garrot': ['WPN_Club'],
    'arc': ['WPN_Shortbow', 'WPN_Longbow'], 'ballesta': ['WPN_LightCrossbow', 'WPN_HandCrossbow'],
    'javelina': ['WPN_Javelin'], 'escut': ['ARM_Shield'], 'fona': ['WPN_Sling'],
}
# Models sense `Equipment` a la plantilla (les armes al joc són dels personatges col·locats als nivells): el conjunt
# d'equip del joc (Stats/Generated/Equipment.txt) que porta el mateix tipus de criatura o classe. Els EQP_CC_* són
# els equips inicials de cada classe de la creació de personatge. Sense entrada: atacs naturals o civils (zombi, gul,
# vampir, nobles…) o personatges dels jugadors (els tria el DM).
MODEL_EQP = {
    'goblin_archer': 'EQP_Goblin_Shortbow', 'goblin_shaman': 'EQP_Goblin_Staff', 'bugbear': 'EQP_Bugbear_MorningStar',
    'ogre': 'EQP_Ogre_Greatclub', 'minotaur': 'EQP_Minotaur_Greatclub', 'skeleton': 'EQP_Skeleton_AnimateDead',
    'npc_dknight': 'EQP_DeathKnight', 'npc_cultist': 'EQP_Cultist_Daggers', 'npc_monk': 'EQP_CC_Monk',
    'npc_barbarian': 'EQP_CC_Barbarian', 'npcf_barbarian': 'EQP_CC_Barbarian', 'npc_druid': 'EQP_CC_Druid',
    'npc_mage': 'EQP_CC_Wizard', 'npc_elf_mage': 'EQP_CC_Wizard', 'npc_drow_mage': 'EQP_CC_Wizard',
    'npc_dwarf_mage': 'EQP_CC_Wizard', 'npc_halfling_mage': 'EQP_CC_Wizard', 'npcf_witch': 'EQP_CC_Warlock',
    'npcf_bard': 'EQP_CC_Bard', 'npc_archer': 'EQP_CC_Ranger', 'npc_elf': 'EQP_CC_Fighter',
    # v7.60: arquers propis (abans l'elf i el drow arquer eren el mateix model que el guerrer)
    'npc_elf_archer': 'EQP_CC_Ranger', 'npc_drow_archer': 'EQP_CC_Ranger', 'npc_halfling': 'EQP_CC_Rogue',
    'npc_knight': 'EQP_CC_Paladin', 'npcf_warrior': 'EQP_CC_Fighter', 'npcf_valkyrie': 'EQP_CC_Fighter',
    'npc_halfling_fighter': 'EQP_CC_Fighter', 'npc_guard': 'EQP_LOW_CountingHouseGuard_Melee',
    'npc_bandit': 'CHA_GreatclubBandit', 'npc_drow': 'SCL_Drow_Longsword_Lantern', 'npc_dwarf': 'EQP_Duergar_GreatAxe',
    # el hobgoblin de 5e porta espasa llarga i arc llarg; al joc no té conjunt propi: el del guerrer (espasa + arc)
    'hobgoblin': 'EQP_CC_Fighter', 'npc_sildar': 'EQP_CC_Fighter',
    # el Gota (aliat, model propi sense plantilla): la cimitarra del goblin, com a la il·lustració
    'npc_gota': 'EQP_Goblin_Scimitar',
}
RANGED = {'arc', 'ballesta', 'fona'}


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
def _quat_mat(t, r, sc):
    x, y, z, w = r or (0, 0, 0, 1)
    sx, sy, sz = sc or (1, 1, 1)
    m = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    tx, ty, tz = t or (0, 0, 0)
    return [[m[0][0] * sx, m[0][1] * sy, m[0][2] * sz, tx], [m[1][0] * sx, m[1][1] * sy, m[1][2] * sz, ty],
            [m[2][0] * sx, m[2][1] * sy, m[2][2] * sz, tz], [0, 0, 0, 1]]


def _mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def _inv_rigid(m):
    # inversa d'una transformació afí (rotació × escala + translació), per a l'os d'enfundada
    a = [row[:3] for row in m[:3]]
    det = (a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
           + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]))
    inv = [[(a[(j + 1) % 3][(i + 1) % 3] * a[(j + 2) % 3][(i + 2) % 3] - a[(j + 1) % 3][(i + 2) % 3] * a[(j + 2) % 3][(i + 1) % 3]) / det
            for j in range(3)] for i in range(3)]
    t = [-sum(inv[i][k] * m[k][3] for k in range(3)) for i in range(3)]
    return [inv[0] + [t[0]], inv[1] + [t[1]], inv[2] + [t[2]], [0, 0, 0, 1]]


def node_matrix(glb, name):
    """Matriu de món (4×4, files) del node `name` del GLB de LSLib de l'arma, o None."""
    import struct
    if not glb or not os.path.exists(glb):
        return None
    with open(glb, 'rb') as fh:
        f = fh.read()
    j = json.loads(f[20:20 + struct.unpack('<I', f[12:16])[0]])
    nodes = j.get('nodes', [])
    par = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    idx = next((i for i, n in enumerate(nodes) if n.get('name') == name), None)
    if idx is None:
        return None
    m, k = None, idx
    while k is not None:
        n = nodes[k]
        local = _quat_mat(n.get('translation'), n.get('rotation'), n.get('scale'))
        m = local if m is None else _mul(local, m)
        k = par.get(k)
    return m


def sheath(row, glb):
    """Com penja el joc l'arma enfundada: el node SourceBoneSheathed de l'arma (Dummy_Sheath) va a sobre de l'os
    BoneMainSheathed del personatge. Transformació de l'arma respecte a l'os = inversa de la del node dins de
    l'arma. Retorna {'os', 'matriu' (16, column-major), 'os_origen'} o None."""
    if not row.get('os_enfundada'):
        return None
    return attach(glb, row['os_enfundada'], row.get('os_origen_enfundada') or 'Dummy_Sheath')


def attach(glb, bone, src):
    m = node_matrix(glb, src)
    if m is None:
        return None
    inv = _inv_rigid(m)
    return {'os': bone, 'os_origen': src, 'matriu': [round(inv[r][c], 6) for c in range(4) for r in range(4)]}


def versatile(row, glb):
    """A dues mans (armes versàtils com la llança): el joc canvia el node de l'arma que va a la mà
    (SourceBoneVersatileUnsheathed, p. ex. Dummy_Attachment_Versatile) i l'os (BoneVersatileUnsheathed)."""
    if not row.get('os_origen_versatil'):
        return None
    return attach(glb, row.get('os_versatil') or row['os'], row['os_origen_versatil'])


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
    # Subconjunt d'animació (docs/3d-bg3-motor.md §6): WeaponAnimationSetData tria el subconjunt pel WeaponType de
    # cada mà; el WeaponType surt d'EquipmentTypes (WeaponType_OneHanded; WeaponType_TwoHanded si l'arma és «Twohanded»,
    # o si és «Versatile» i es porta a dues mans).
    one, two = et.get('WeaponType_OneHanded'), et.get('WeaponType_TwoHanded')
    if et.get('Name') == 'Shield':
        row['subconjunt'] = 'Shield1H'
    elif one:
        row['subconjunt'] = two if row['dues_mans'] and two else one
        if 'versatile' in (props or '').lower() and two and two != row['subconjunt']:
            row['subconjunt_dues_mans'] = two
    # el GLB que LSLib fa del GR2 (build_model.gr2_glb), amb els nodes Dummy_* de l'arma
    lslib_glb = os.path.join(BUILD, 'models', wid, os.path.basename(vis['gr2'])[:-4] + '.glb')
    row['os_origen_versatil'] = et.get('SourceBoneVersatileUnsheathed')
    row['os_versatil'] = et.get('BoneVersatileUnsheathed')
    if no_build:
        row['enfundada'], row['versatil'] = sheath(row, lslib_glb), versatile(row, lslib_glb)
        return row
    p = os.path.join(BUILD, 'plans', f'{wid}.json')
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(plan, open(p, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    import build_model
    try:
        out = build_model.build(wid)
        row.update(glb_hi=out['hi'], glb_lo=out['lo'])
        row['enfundada'], row['versatil'] = sheath(row, lslib_glb), versatile(row, lslib_glb)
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

    dst = os.path.join(SHEETS, 'weapons-map.json')
    old = json.load(open(dst, encoding='utf-8')) if os.path.exists(dst) else {}

    def item_row(name):
        rt = field(weapons, name, 'RootTemplate')
        if not rt or rt not in tm:
            return {'error': f'{name}: sense RootTemplate'}
        # només armes i escuts (els conjunts d'equip també porten armadura, torxes, llanternes…)
        if KIND.get((etypes.get(tfield(tm, rt, 'EquipmentTypeID') or '', {})).get('Name') or '') is None:
            return {'error': f'{name}: no és una arma'}
        if rt not in by_item:
            nb = no_build
            if '--nous' in a:   # només les que no tenen GLB encara
                prev = next((x for x in old.get('armes', {}).values() if x.get('template') == rt), {})
                nb = bool(prev.get('glb_hi') and os.path.exists(os.path.join(ASSETS, prev['glb_hi'])))
            r = build_weapon(rt, tm, etypes, nb, field(weapons, name, 'Weapon Properties'))
            if nb:   # sense construir: el GLB és el de l'última construcció
                prev = old.get('armes', {}).get(r.get('id'), {})
                for k in ('glb_hi', 'glb_lo', 'avisos', 'error'):
                    if k in prev and k not in r:
                        r[k] = prev[k]
            r['stat'] = name
            by_item[rt] = r
            rows.append(r)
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
            eq, font = t and tfield(tm, t, 'Equipment'), 'plantilla'
            if (not eq or eq not in equip) and m['id'] in MODEL_EQP:
                eq, font = MODEL_EQP[m['id']], 'triat (MODEL_EQP)'
            if not eq or eq not in equip:
                per_model[m['id']] = {'equipment': eq, 'nota': 'sense equip al joc (atacs naturals, civil o personatge del grup)'}
                continue
            got = []
            for it in equip[eq]['items']:
                r = item_row(it)
                if r.get('id') and not r.get('error') and r['id'] not in got:
                    got.append(r['id'])
            # principal: la primera del conjunt d'armes inicial (Melee/Ranged); distància i escut a part
            by_id = {x['id']: x for x in rows if x.get('id')}
            wk = {i: by_id[i].get('kind') for i in got}
            ranged = [i for i in got if wk[i] in RANGED]
            melee = [i for i in got if wk[i] not in RANGED and wk[i] != 'escut']
            main = (ranged + melee) if equip[eq]['weaponset'] == 'Ranged' else (melee + ranged)
            per_model[m['id']] = {'equipment': eq, 'font': font, 'weaponset': equip[eq]['weaponset'],
                                  'armes': main[:1] + [i for i in got if i not in main[:1]],
                                  'distancia': next((i for i in ranged if i not in main[:1]), None),
                                  'escut': next((i for i in got if wk[i] == 'escut'), None)}
            print(m['id'], eq, got)
    res = {'armes': {**old.get('armes', {}), **{r['id']: r for r in rows if r.get('id')}},
           'tipus': {k: w for k, w in {**old.get('tipus', {}), **{k: w for k, w in kinds.items() if w}}.items() if k in BASE},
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
