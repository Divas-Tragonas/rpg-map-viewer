"""Resol una criatura de BG3 en un pla d'extracció (JSON).

  python resolve.py <uuid de plantilla | uuid de CharacterVisual | nom anglès> [--id model_id] [--out pla.json]

Cadena: plantilla → CharacterVisual (BaseVisual, BodySetVisual, Slots) → VisualBank (GR2, objectes LOD,
material de cada objecte, esquelet) → MaterialBank (Texture2D i VirtualTexture) → TextureBank (.dds) o
VirtualTextureBank (GTex). Si un enllaç no resol, el camp queda buit i el preflight ho detecta."""
import json, os, re, sqlite3, sys
import bg3x
from divas3d_config import INDEX, BUILD

banks = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
crs = sqlite3.connect(os.path.join(INDEX, 'creatures.sqlite'))


def v(x):
    return x.get('value', x.get('handle')) if isinstance(x, dict) else x


def res(rid, bank=None):
    q = 'SELECT bank, name, json, src FROM res WHERE id=?' + (' AND bank=?' if bank else '')
    r = banks.execute(q, (rid, bank) if bank else (rid,)).fetchone()
    if not r:
        return None
    d = json.loads(r[2])
    d['_bank'], d['_name'], d['_src'] = r[0], r[1], r[3]
    return d


# paràmetres de textura que ens interessen (BG3 → rol)
ROLE = {
    'basecolor': 'BM', 'body_color_texture': 'BM', 'albedo': 'BM', 'diffuse': 'BM',
    'normalmap': 'NM', 'normal': 'NM', 'fur_normalmap': 'NM',
    'physicalmap': 'PM', 'physical': 'PM',
    'msk': 'MSK', 'mskcloth': 'MSK', 'mskskin': 'MSK', 'idmsk': 'IDMSK', 'hairmsk': 'HMSK',
}


_shader_defaults = {}


def shader_textures(shader):
    """Textures per defecte del material font (.lsf del shader): {paràmetre: id de TextureBank}."""
    if shader not in _shader_defaults:
        d = {}
        try:
            bg3x.extract([shader])
            reg = json.load(open(bg3x.to_lsj(shader), encoding='utf-8'))['save']['regions']['Material']
            for p in reg.get('Texture2DParameters', []):
                n = (v(p.get('ParameterName')) or '').strip()
                if n:
                    d[n] = v(p.get('ID'))
        except Exception as e:   # sense el .lsf es fa servir l'ID que porta la instància
            print('shader', shader, e)
        _shader_defaults[shader] = d
    return _shader_defaults[shader]


def material(mid):
    m = res(mid, 'MaterialBank')
    if not m:
        return {'id': mid, 'estat': 'no_resol'}
    out = {'id': mid, 'name': m['_name'], 'shader': v(m.get('SourceFile')), 'textures': {}, 'vt': None,
           'vectors': {}, 'scalars': {}}
    # Un paràmetre amb Enabled = false NO vol dir «sense textura»: el shader la mostreja igual, amb el valor per
    # defecte del material font (.lsf). Es desa amb enabled=False perquè prepare_textures decideixi per shader
    # quan cal (el pelatge CHAR_Fur de l'ogre els té tots així i sortia com una cinta grisa, v6.46).
    for p in m.get('Texture2DParameters', []):
        name = (v(p.get('ParameterName')) or '').strip()
        if not name:
            continue
        en = bool(v(p.get('Enabled')))
        tid = v(p.get('ID')) if en else (shader_textures(out['shader']).get(name) or v(p.get('ID')))
        t = res(tid, 'TextureBank')
        out['textures'][name] = {'dds': v(t.get('SourceFile')) if t else None, 'name': t and t['_name'],
                                 'srgb': t and v(t.get('SRGB')), 'role': ROLE.get(name.lower()), 'enabled': en}
    for p in m.get('VirtualTextureParameters', []):
        if not v(p.get('Enabled')):
            continue
        t = res(v(p.get('ID')), 'VirtualTextureBank')
        if t:
            out['vt'] = {'gtex': v(t.get('GTexFileName')), 'name': t['_name']}
    for p in m.get('VectorParameters', []) + m.get('Vector3Parameters', []):
        if v(p.get('Enabled')) is not False:
            out['vectors'][v(p.get('ParameterName'))] = v(p.get('Value'))
        else:
            # igual que les textures: desactivat = el valor del material font (.lsf), que la instància ja porta
            # copiat (comprovat amb CHAR_BASE_VT i CHAR_BASE_AlphaTest_VT). L'armadura dels goblins arquer i xaman
            # no té cap color activat ni preset al CharacterVisual: al joc surt amb aquests (cuir marró, tela blava)
            out.setdefault('vectors_def', {})[v(p.get('ParameterName'))] = v(p.get('Value'))
    for p in m.get('ScalarParameters', []):
        if v(p.get('Enabled')) is not False:
            out['scalars'][v(p.get('ParameterName'))] = v(p.get('Value'))
    return out


def visual(vid, slot=None):
    d = res(vid, 'VisualBank')
    if not d:
        return None
    objs = []
    for o in d.get('Objects', []):
        objs.append({'object': v(o.get('ObjectID')), 'lod': v(o.get('LOD')), 'material': v(o.get('MaterialID'))})
    # malles de simulació de roba: el motor les simula i hi enganxa la malla visible (ClothProxyMapping,
    # MapKey = la malla de simulació), però no les pinta. Pintades, surten per sota de la de debò a les vores
    proxies = [v(o.get('MapKey')) for cp in d.get('ClothProxyMapping', []) for o in (cp.get('Object') or [])
               if v(o.get('MapKey'))]
    return {'visual': vid, 'name': d['_name'], 'cloth_proxies': proxies, 'slot': slot or v(d.get('Slot')), 'gr2': v(d.get('SourceFile')),
            'skeleton': v(d.get('SkeletonResource')), 'attach_bone': v(d.get('AttachBone')),
            'bounds': [v(d.get('BoundsMin')), v(d.get('BoundsMax'))], 'objects': objs,
            # material del cuir cabellut que el motor posa a la malla Scalp del cap quan es porta aquest cabell
            'scalp': v(d.get('ScalpMaterialId')) or None,
            # parts del cos nu que la peça amaga (el motor les treu pel color de vèrtex del cos, vegeu assemble.py)
            'mask_slots': [v(x.get('Object')) for x in d.get('VertexColorMaskSlots', []) if v(x.get('Object'))],
            'cloth': cloth(d)}


def cloth(d):
    """Roba simulada d'una peça del VisualBank (v6.71). El motor simula les malles de `ClothParams` (una per
    malla de simulació, UUID = ObjectID) i hi enganxa les malles visibles de `ClothProxyMapping`: cada vèrtex
    visible segueix fins a 3 vèrtexs de simulació propers (`ClosestVertices`, uint16 en base64 + zlib, 0xFFFF =
    cap). El canal R del color de vèrtex diu quant simula cada vèrtex. Nosaltres no simulem: assemble.py
    reparteix els pesos dels vèrtexs simulats (pas «roba»). Retorna None si la peça no en té."""
    import base64, struct, zlib
    params = {}
    for cp in d.get('ClothParams', []):
        uid = v(cp.get('UUID'))
        if uid:
            params[uid] = {k: v(x) for k, x in cp.items() if k != 'UUID' and isinstance(x, dict)}
    maps = []
    for cp in d.get('ClothProxyMapping', []):
        for o in cp.get('Object') or []:
            key = v(o.get('MapKey'))
            for mv in o.get('MapValue') or []:
                for t in mv.get('Object') or []:
                    raw, idx = v(t.get('ClosestVertices')), []
                    try:
                        b = zlib.decompress(base64.b64decode(raw))
                        idx = list(struct.unpack('<%dH' % (len(b) // 2), b))
                    except Exception as e:   # format desconegut: es desa igual, sense descodificar
                        print('ClosestVertices', key, e)
                    maps.append({'proxy': key, 'render': v(t.get('Name')), 'nb': v(t.get('NbClosestVertices')),
                                 'per_vertex': 3, 'vertices': len(idx) // 3,
                                 'max_index': max([i for i in idx if i != 0xFFFF], default=-1),
                                 'closest_b64': raw})
    if not params and not maps:
        return None
    # proxy (malla de simulació, no es pinta) = només les MapKey del mapatge. ClothParams també el porten malles
    # visibles (la cuirassa del goblin: Mesh.0 i Cloth_Mesh.1): vol dir «té roba», no «és proxy»
    proxies = sorted({m['proxy'] for m in maps})
    render = {m['render'] for m in maps if m['render']} | (set(params) - set(proxies))
    return {'proxies': proxies, 'render': sorted(render), 'params': params, 'mapping': maps}


def find_template(q):
    r = crs.execute('SELECT uuid, name, display, visual FROM creatures WHERE uuid=? OR visual=?', (q, q)).fetchone()
    if r:
        return r
    rows = crs.execute('SELECT uuid, name, display, visual FROM creatures WHERE display=? COLLATE NOCASE '
                       'AND visual IS NOT NULL ORDER BY length(name)', (q,)).fetchall()
    return rows[0] if rows else None


def visual_by_name(name):
    r = banks.execute("SELECT id FROM res WHERE bank='VisualBank' AND name=?", (name,)).fetchone()
    return r and r[0]


def material_id_by_name(name):
    r = banks.execute("SELECT id FROM res WHERE bank='MaterialBank' AND name=?", (name,)).fetchone()
    return r and r[0]


def race_variants(p):
    """Cabells i barbes: els presets del joc diuen la versió humana (HAIR_HUM_M_…) i el motor la canvia per la
    de la raça del cap (HAIR_DWR_M_…) en temps real. Aquí es fa el mateix si la variant existeix (fase 9: el
    nan sortia calb, amb la barba humana amagada dins la cara)."""
    head = next((x for x in p['parts'] if x['slot'] == 'Head'), None)
    m = head and re.match(r'([A-Z]{3}_[MF])_', head.get('name') or '')
    race = m and m.group(1)
    if not race or race.startswith('HUM_'):
        return p
    for i, x in enumerate(p['parts']):
        nm = x.get('name') or ''
        if x['slot'] in ('Hair', 'Beard') and '_HUM_' in nm:
            alt = re.sub(r'_HUM_[MF]_', f'_{race}_', nm, count=1)
            vid = visual_by_name(alt)
            part = vid and visual(vid, x['slot'])
            if part:
                part['bone'] = x.get('bone', '')
                p['parts'][i] = part
                for o in part['objects']:
                    if o['material'] and o['material'] not in p['materials']:
                        p['materials'][o['material']] = material(o['material'])
    return p


def compose(spec, model_id=None):
    """Personatge muntat per peces (fase 9, §10.1): {"base": preset del creador de personatges (cap,
    cabells, barba, cos nu), "drop": [slots que es treuen], "nude_body": false per treure el cos nu,
    "add": [[slot, nom de VisualBank], ...]}. Totes les peces han de ser del mateix tipus de cos."""
    p = plan(spec['base'], model_id)
    drop = set(spec.get('drop', []))
    if spec.get('nude_body') is False:
        drop.add('Body')
    p['parts'] = [x for x in p['parts'] if x['slot'] not in drop]
    if spec.get('outfit'):
        # tota la roba d'un altre preset (p. ex. HUM_M_ARM_Bandit_C): s'hi afegeixen les seves peces que no
        # són de cap ni cos nu, i els seus colors (MaterialOverrides) passen a ser els del personatge
        o = plan(spec['outfit'], model_id)
        keep = {'Head', 'Hair', 'Beard', 'Underwear', 'Body_Naked', 'NakedBody'}
        have = {x['gr2'] for x in p['parts']}
        for x in o['parts']:
            if x['slot'] not in keep and x['gr2'] not in have:
                p['parts'].append(x)
        for k, m in o['materials'].items():
            p['materials'].setdefault(k, m)
        p['character_visual'] = o.get('character_visual') or p.get('character_visual')
    for slot, name in spec.get('add', []):
        vid = visual_by_name(name)
        part = vid and visual(vid, slot)
        if not part:
            raise SystemExit(f'No trobo la peça {name}')
        p['parts'].append(part)
        for o in part['objects']:
            if o['material'] and o['material'] not in p['materials']:
                p['materials'][o['material']] = material(o['material'])
    p['compose'] = spec
    return apply_scalp(helmet_hair(race_variants(p)))


# HairType del VisualBank → tros del nom dels cabells de casc (`<RAÇA>_HAIR_Helmet_<tipus>_<A|B|C>`)
HAIR_TYPES = {1: 'Straight_Long', 2: 'Straight_Short', 3: 'Wavy_Long', 4: 'Wavy_Short', 5: 'Curly_Long',
              6: 'Curly_Short', 7: 'Dreads_Long', 8: 'Dreads_Short', 9: 'Afro_Long', 10: 'Afro_Short'}


def helmet_hair(p):
    """Cabells sota un casc, barret o caputxa (compose `cabell_casc`: "A", "B" o "C"). El joc no deixa el cabell
    sencer sota el casc: la plantilla de cada objecte de cap (`Equipment` → `ShortHair`, `DreadShortHair`…, una
    entrada per tipus de cabell i per raça) el canvia per un «cabell de casc» del paquet `[PAK]_Helmet_Hair`: la
    mateixa mena de cabell (el `HairType` del cabell original) però retallat i aixafat perquè quedi a dins. Els
    cascos fan servir la variant A, els barrets la C. Els NPC del joc amb caputxa o toca (Hood_A, Wimple_B) no
    porten cabell al CharacterVisual."""
    letter = (p.get('compose') or {}).get('cabell_casc')
    if not letter:
        return p
    hair_i = next((i for i, x in enumerate(p['parts']) if x['slot'] == 'Hair'), None)
    head = next((x for x in p['parts'] if x['slot'] == 'Head'), None)
    if hair_i is None or not head:
        return p
    hd = res(p['parts'][hair_i]['visual'], 'VisualBank') or {}
    kind = HAIR_TYPES.get(v(hd.get('HairType')))
    m = re.match(r'([A-Z]{3}(?:_[A-Z]{2})?_[MF]S?)_', head.get('name') or '')
    if not kind or not m:
        raise SystemExit(f"cabell_casc: no sé el tipus de {p['parts'][hair_i]['name']} o la raça de {head.get('name')}")
    name = f'{m.group(1)}_HAIR_Helmet_{kind}_{letter}'
    vid = visual_by_name(name)
    part = vid and visual(vid, 'Hair')
    if not part:
        raise SystemExit(f'cabell_casc: no trobo {name}')
    part['bone'] = p['parts'][hair_i].get('bone', '')
    p['parts'][hair_i] = part
    for o in part['objects']:
        if o['material'] and o['material'] not in p['materials']:
            p['materials'][o['material']] = material(o['material'])
    return p


def apply_scalp(p):
    """Cuir cabellut (v7.21): el cap porta una malla `*_Scalp_Mesh` amb un material invisible; quan el cabell té
    `ScalpMaterialId` (CHAR_Scalp), el motor la pinta amb aquell material: una capa del color del cabell enganxada
    a la pell, perquè entre els fils no es vegi la pell. Compose `scalp`: nom d'un material de MaterialBank per
    als cabells que no en porten (p. ex. `HUM_M_NKD_Hair_Shared_Scalp`), o false per no posar-n'hi."""
    spec = p.get('compose') or {}
    if spec.get('scalp') is False:
        return p
    hair = next((x for x in p['parts'] if x['slot'] == 'Hair'), None)
    mid = hair and hair.get('scalp')
    if spec.get('scalp') and (not mid or spec.get('scalp_force')):
        mid = material_id_by_name(spec['scalp'])
    if not mid:
        return p
    if mid not in p['materials']:
        p['materials'][mid] = material(mid)
    for x in p['parts']:
        if x['slot'] != 'Head':
            continue
        for o in x['objects']:
            if '_Scalp_Mesh' in (o['object'] or ''):
                o['material'] = mid
    return p


def plan(q, model_id=None):
    if isinstance(q, str) and q.endswith('.json') and os.path.exists(q):
        return compose(json.load(open(q, encoding='utf-8')), model_id)
    t = find_template(q)
    cv_id = t[3] if t else q
    cv = res(cv_id, 'CharacterVisualBank')
    if not cv and not t:
        # també per nom de preset (p. ex. Goblins_Male_Melee_Preset_A): hi ha plantilles el visual de les
        # quals és en un pak que no hem indexat, però els presets sí que hi són
        r = banks.execute("SELECT id FROM res WHERE bank='CharacterVisualBank' AND name=?", (q,)).fetchone()
        if r:
            cv_id = r[0]
            cv = res(cv_id, 'CharacterVisualBank')
    if not cv:
        raise SystemExit(f'No trobo CharacterVisual per a {q}')
    parts = []
    base = res(v(cv.get('BaseVisual')), 'VisualBank')
    skel = None
    if base:
        skel = v(base.get('SkeletonResource'))
    body = visual(v(cv.get('BodySetVisual')), 'Body') if v(cv.get('BodySetVisual')) else None
    if body:
        parts.append(body)
    for s in cv.get('Slots', []):
        p = visual(v(s.get('VisualResource')), v(s.get('Slot')))
        if p:
            p['bone'] = v(s.get('Bone'))
            parts.append(p)
    sk = res(skel, 'SkeletonBank') if skel else None
    mats = {}
    for p in parts:
        for o in p['objects']:
            if o['material'] and o['material'] not in mats:
                mats[o['material']] = material(o['material'])
    return race_variants({
        'id': model_id or (t[1] if t else cv['_name']).lower(),
        'template': t and {'uuid': t[0], 'name': t[1], 'display': t[2]},
        'character_visual': {'id': cv_id, 'name': cv['_name']},
        'skeleton': {'id': skel, 'gr2': sk and v(sk.get('SourceFile')), 'name': sk and sk['_name']},
        'parts': parts, 'materials': mats,
    })


if __name__ == '__main__':
    a = sys.argv[1:]
    mid = a[a.index('--id') + 1] if '--id' in a else None
    out = a[a.index('--out') + 1] if '--out' in a else None
    p = plan(a[0], mid)
    s = json.dumps(p, indent=1, ensure_ascii=False)
    if out:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w', encoding='utf-8').write(s)
    print(s)
