"""Màgies del joc per a l'app 3D: python build_spells.py [--no-vfx] [--dump tipus] [tipus ...]

Per a cada tipus de màgia de l'app (src/types/index.ts, SpellType) busca el conjur equivalent de BG3 i en treu:
  · conjurs: entrada de Stats/Generated/Data/Spell_*.txt (amb herència `using`), SpellAnimation, camps d'efecte.
  · rigs: els clips de preparar/llançar/recuperar de cada esquelet. Els GUID de SpellAnimation són tipus
    d'animació (MapKey) dels AnimationSets de la cascada (AnimationWaterfall + AnimationSetOverrides del VisualBank
    <RIG>_Base, subconjunt per defecte ''). impacte_t = event de text `Cast` (TextKeyType 8) del clip de llançar.
  · vfx: textures de partícules (webp) i dades de l'efecte (.lsfx) de cada fase: preparar, projectil, raig,
    impacte, aura. Cadena: camp d'efecte → MultiEffectInfo → EffectBank → .lsfx → component → MaterialBank →
    TextureBank → DDS.
Escriu WORK/sheets/spells-map.json i WORK/assets3d/vfx/. Format i fonts: docs/3d-bg3-lsfx.md.
Només llegeix el joc. Re-executable: les conversions es desen a WORK/build/spells (memòria cau).
"""
import hashlib, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import bg3x, animsets, auto_rig
from build_weapons import parse_entries, field
from divas3d_config import WORK, BUILD, ASSETS, SHEETS, TEXCONV

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(BUILD, 'spells')
VFX = os.path.join(ASSETS, 'vfx')
PY_PIL = os.path.join(WORK, 'tools', 'py', 'Scripts', 'python.exe')   # Python amb Pillow (el del sistema no en té)

# ordre de càrrega dels mòduls (els posteriors manen). Honour = regles del mode Honor: no.
LOAD_ORDER = ['Shared', 'SharedDev', 'Gustav', 'GustavDev', 'GustavX']

# Tipus de l'app → conjur de BG3. `bg3` = entrada genèrica; `variants` = regex d'entrades del mateix conjur que
# poden tenir animació pròpia d'una criatura (es proven per als rigs de criatura); `rigs` = entrada forçada.
TYPES = {
    'fireball': {'bg3': 'Projectile_Fireball', 'variants': r'Fireball', 'rigs': {'DRAGON_Red': 'Projectile_Fireball_Dragon'}},
    'lightning': {'bg3': 'Zone_LightningBolt', 'variants': r'LightningBolt|LightningBreath'},
    'magic_beam': {'bg3': 'Projectile_EldritchBlast', 'variants': r'EldritchBlast',
                   'nota': 'Raig màgic genèric: Eldritch Blast (raig de força) és el raig màgic bàsic de BG3.'},
    'magic_missile': {'bg3': 'Projectile_MagicMissile', 'variants': r'MagicMissile'},
    'hideous_laughter': {'bg3': 'Target_HideousLaughter', 'variants': r'HideousLaughter'},
    'burning_hands': {'bg3': 'Zone_BurningHands', 'variants': r'BurningHands'},
    'ray_of_frost': {'bg3': 'Projectile_RayOfFrost', 'variants': r'RayOfFrost'},
    'shocking_grasp': {'bg3': 'Target_ShockingGrasp', 'variants': r'ShockingGrasp'},
    'mage_hand': {'bg3': 'Target_MageHand', 'variants': r'^Target_MageHand'},
    'prestidigitation': {'bg3': 'Target_MinorIllusion', 'variants': r'MinorIllusion',
                         'nota': 'BG3 no té Prestidigitació. El més proper és Il·lusió menor (truc d\'il·lusió sense '
                                 'dany, efecte petit en una zona); alternativa: Shout_Thaumaturgy.'},
    'mage_armor': {'bg3': 'Target_MageArmor', 'variants': r'MageArmor'},
    'shield': {'bg3': 'Shout_Shield_Wizard', 'variants': r'Shout_Shield_'},
    'detect_magic': {'bg3': 'Shout_DetectThoughts', 'variants': r'DetectThoughts',
                     'nota': 'BG3 no té Detectar màgia. El més proper és Detectar pensaments (endevinació sobre '
                             'un mateix, mode self); alternativa: Shout_SeeInvisibility.'},
    'light': {'bg3': 'Target_Light', 'variants': r'^Target_Light$'},
    'sacred_flame': {'bg3': 'Target_SacredFlame', 'variants': r'SacredFlame'},
    'thaumaturgy': {'bg3': 'Shout_Thaumaturgy', 'variants': r'Thaumaturgy'},
    'bless': {'bg3': 'Target_Bless', 'variants': r'Bless'},
    'cure_wounds': {'bg3': 'Target_CureWounds', 'variants': r'CureWounds'},
    'charm_person': {'bg3': 'Target_CharmPerson', 'variants': r'CharmPerson'},
    'sleep': {'bg3': 'Target_Sleep', 'variants': r'_Sleep'},
    'grease': {'bg3': 'Target_Grease', 'variants': r'Grease'},
    'breath_fire': {'bg3': 'Zone_BreathWeapon_Fire_Cone', 'variants': r'BreathWeapon_Fire|FireBreath',
                    'rigs': {'DRAGON_Red': 'Projectile_Fireball_Dragon'},
                    'nota': 'Alè de dracònid (con). El drac vermell del joc no té alè: el seu atac de foc és '
                            'Projectile_Fireball_Dragon (bola de foc per la boca), que és el que es fa servir per a DRAGON_Red.'},
    'breath_cold': {'bg3': 'Zone_BreathWeapon_Cold', 'variants': r'BreathWeapon_Cold|IceBreath'},
    'breath_poison': {'bg3': 'Zone_BreathWeapon_Poison', 'variants': r'BreathWeapon_Poison'},
    'breath_acid': {'bg3': 'Zone_BreathWeapon_Acid', 'variants': r'BreathWeapon_Acid'},
    'fire_bolt': {'bg3': 'Projectile_FireBolt', 'variants': r'FireBolt'},
    'necrotic_ray': {'bg3': 'Projectile_RayOfEnfeeblement', 'variants': r'RayOfEnfeeblement',
                     'rigs': {'SPEC_A': 'Target_WoundingRay_Spectator'},
                     'nota': 'Cap conjur de BG3 és «raig necròtic» tal qual. Rajos necròtics: Ray of Enfeeblement '
                             '(raig negre, humanoides) i el Wounding Ray de l\'espectador (dany necròtic, SPEC_A). '
                             'Chill Touch és necròtic però és una mà, no un raig.'},
    'eye_ray': {'bg3': 'Target_ConfusionRay_Spectator', 'variants': r'Ray_Spectator',
                'nota': 'Rajos oculars de l\'espectador (SPEC_A): Confusion/Paralyzing/Fear/Wounding comparteixen '
                        'animació (DFLT_CMBT_Skill_Ray_01). Es tria el de confusió (lila, com el color de l\'app).'},
    'hold': {'bg3': 'Target_HoldPerson', 'variants': r'HoldPerson|HoldMonster',
             'rigs': {'SPEC_A': 'Target_ParalyzingRay_Spectator'}},
    'dread': {'bg3': 'Shout_FrightfulPresence_Dragon', 'variants': r'FrightfulPresence|FearRay_Spectator',
              'rigs': {'SPEC_A': 'Target_FearRay_Spectator'},
              'nota': 'Terror de criatura (mode self): Frightful Presence del drac. Per a l\'espectador, Fear Ray.'},
    'cloud': {'bg3': 'Target_StinkingCloud', 'variants': r'StinkingCloud',
              'nota': 'Núvol verd de criatura: Stinking Cloud (núvol verinós). Alternativa: Target_FogCloud.'},
    'vanish': {'bg3': 'Target_Invisibility', 'variants': r'Invisibility', 'rigs': {'IMP': 'Shout_Invisibility_Imp'},
               'nota': 'Desaparèixer (self): Invisibilitat. L\'imp té la seva (Shout_Invisibility_Imp). '
                       'Alternativa amb teleport: Target_MistyStep.'},
    'thunder': {'bg3': 'Zone_Thunderwave', 'variants': r'Thunderwave'},
    'entangle': {'bg3': 'Target_Entangle', 'variants': r'Entangle'},
    'radiant_bolt': {'bg3': 'Projectile_GuidingBolt', 'variants': r'GuidingBolt',
                     'nota': 'Llum sagrada en línia: Guiding Bolt (projectil radiant).'},
    'acid_arrow': {'bg3': 'Projectile_AcidArrow', 'variants': r'AcidArrow'},
}
PRIORITY = ['fireball', 'ray_of_frost', 'magic_missile', 'fire_bolt', 'cure_wounds', 'burning_hands', 'lightning',
            'sacred_flame', 'shield', 'bless']
HUMANOIDS = ['HUM_M', 'HUM_F', 'ELF_M', 'DWR_M', 'HFL_M', 'GOB_M', 'HOB_M', 'HUM_MS']
# Criatures: una variant del conjur només val si el nom de l'entrada diu la criatura (Projectile_FOR_Ogre_FireBolt
# per a l'ogre, sí; Projectile_LOW_Rolan_Fireball_HeatMetal per a l'espectador, no).
RIG_HINT = {'OGRE_M': 'Ogre', 'IMP': 'Imp', 'DRAGON_Red': 'Dragon', 'SPEC_A': 'Spectator', 'GHOUL': 'Ghoul',
            'WOLF': 'Wolf', 'BEAR': 'Bear', 'OWLBEAR': 'Owlbear', 'MINOTAUR': 'Minotaur', 'OOZE': 'Ooze',
            'DOPPEL': 'Doppelganger', 'BAT': 'Bat', 'FROG_Familiar': 'Frog', 'GOLEM_Adamantine': 'Golem',
            'ELEM_Flesh': 'FleshGolem', 'ELEM_Mud': 'Mud', 'ZOM_HUM_M': 'Zombie'}

# Posicions de SpellAnimation (9 posicions separades per `;`, cadascuna `GUID,GUID,GUID`). Deduït resolent els
# GUID a clips (docs/3d-bg3-lsfx.md §1).
SLOTS = ['prepare', 'antic', 'cast', 'recover', 'prepare_loop', 'dash', 'cancel', 'cast_self', 'recover_self']
EFFECT_FIELDS = re.compile(r'Effect$|^Trajectories$|^TargetProjectiles$')

UUID = auto_rig.UUID


def s(x):
    return x.get('value', x.get('handle')) if isinstance(x, dict) else x


def comp(n):
    """LSJ → valors plans."""
    if isinstance(n, dict):
        if 'type' in n and ('value' in n or 'handle' in n):
            return n.get('value', n.get('handle'))
        return {k: comp(x) for k, x in n.items()}
    if isinstance(n, list):
        return [comp(x) for x in n]
    return n


def jload(p):
    return json.load(open(p, encoding='utf-8-sig'))


def jcache(name, build):
    p = os.path.join(CACHE, name)
    if os.path.exists(p):
        return jload(p)
    d = build()
    os.makedirs(CACHE, exist_ok=True)
    json.dump(d, open(p, 'w', encoding='utf-8'))
    return d


# ── conjurs
def spells():
    rows = bg3x.find("path LIKE '%/Stats/Generated/Data/Spell_%'")
    paths = []
    for mod in LOAD_ORDER:
        paths += sorted(r[1] for r in rows if f'/{mod}/' in r[1])
    bg3x.extract(paths)
    return parse_entries([bg3x.local(p) for p in paths])


# ── cascada d'animacions
_cas = {}


def cascade(rig):
    if rig in _cas:
        return _cas[rig]
    r = animsets.db().execute("SELECT json FROM res WHERE bank='VisualBank' AND name=?", (rig + '_Base',)).fetchone()
    out = []
    if r:
        vis = json.loads(r[0])
        sets = [x for x in auto_rig._vals(vis, 'AnimationWaterfall') if isinstance(x, str) and UUID.match(x)]
        sets += [x for x in auto_rig._vals(vis, 'AnimationSetOverrides') if isinstance(x, str) and UUID.match(x)]
        for sid in dict.fromkeys(sets):
            n, d = animsets.anim_set(sid)
            if n and 'CINE' not in n.upper():   # com auto_rig.game_clips: fora els conjunts de cinemàtica
                out.append((n, d))
    _cas[rig] = out
    return out


def resolve_type(rig, g):
    """GUID de tipus d'animació → (nom GR2, json del recurs) al subconjunt '' (o la seva cadena de FallBack)."""
    for _, d in cascade(rig):
        sub, seen = '', set()
        while sub in d and sub not in seen:
            seen.add(sub)
            aid = d[sub]['anims'].get(g)
            if aid:
                name, j = animsets.anim_res(aid)
                if name and j:
                    return name, j
                break
            sub = d[sub]['fallback'] or None
    return None, None


def short(rig, name):
    pre = rig + '_Rig_'
    return name[len(pre):] if name.lower().startswith(pre.lower()) else '@' + name


def cast_time(j):
    for ev in j.get('Events', []) or []:
        if s(ev.get('TextKeyType')) == 8 and s(ev.get('ID')) == 'Cast':
            return float(s(ev.get('Time')))
    return None


def slots(sa):
    out = {}
    for i, part in enumerate((sa or '').split(';')[:len(SLOTS)]):
        g = part.split(',')[0].strip()   # (normal, _LOW, _HIGH) segons l'alçada de l'objectiu: el normal
        if g:
            out[SLOTS[i]] = g
    return out


def rig_clips(rig, sa):
    sl = slots(sa)
    got = {}
    for k, g in sl.items():
        name, j = resolve_type(rig, g)
        if name:
            got[k] = (name, j)
    if 'cast' not in got:
        return None
    out = {}
    prep = list(dict.fromkeys(got[k][0] for k in ('prepare', 'prepare_loop') if k in got))
    if prep:
        out['preparar'] = '+'.join(short(rig, n) for n in prep)
    seq, t0 = [], 0.0
    if 'antic' in got:
        seq.append(got['antic'][0])
        t0 = float(s(got['antic'][1].get('Duration')) or 0)
    seq.append(got['cast'][0])
    out['llancar'] = '+'.join(short(rig, n) for n in seq)
    ct = cast_time(got['cast'][1])
    if ct is not None:
        out['impacte_t'] = round(t0 + ct, 4)
    if 'recover' in got:
        out['recuperar'] = short(rig, got['recover'][0])
    if 'cast_self' in got:
        out['llancar_propi'] = short(rig, got['cast_self'][0])
    out['_propi'] = not out['llancar'].startswith('@')
    return out


# ── índex d'efectes (EffectBank, MaterialBank, TextureBank, VisualBank, MeshProxyBank de Content/Assets/Effects)
# MeshProxyBank: malles d'emissor («Emitter.Mesh.Mesh Proxy GUID», [PAK]_Proxy) [V _merged.lsf]
def fx_index():
    def build():
        rows = bg3x.find("path LIKE '%Content/Assets/Effects/%'")
        ps = sorted({r[1] for r in rows}, key=lambda p: (next((i for i, m in enumerate(LOAD_ORDER) if f'/{m}/' in p), 9), p))
        bg3x.extract(ps)
        with ThreadPoolExecutor(8) as ex:
            lsj = list(ex.map(bg3x.to_lsj, ps))
        idx, byname = {}, {}
        for p, j in zip(ps, lsj):
            for bank, v in jload(j)['save']['regions'].items():
                if bank not in ('EffectBank', 'MaterialBank', 'TextureBank', 'VisualBank', 'MeshProxyBank'):
                    continue
                for res in v.get('Resource', []):
                    e = comp(res)
                    e.pop('Dependencies', None)
                    e['bank'] = bank
                    if bank in ('VisualBank', 'MeshProxyBank'):
                        e = {k: e.get(k) for k in ('ID', 'Name', 'SourceFile', 'Template', 'bank', 'Objects')}
                    idx[e['ID']] = e
                    if bank == 'EffectBank':
                        byname[e.get('EffectName') or e.get('Name')] = e['ID']
        return {'idx': idx, 'byname': byname}
    return jcache('fx_index2.json', build)


def mei_paths():
    rows = bg3x.find("path LIKE '%/MultiEffectInfos/%'")
    out = {}
    for mod in LOAD_ORDER:
        for r in rows:
            if f'/{mod}/' in r[1]:
                out[os.path.basename(r[1]).rsplit('.', 1)[0].lower()] = r[1]
    return out


# camps d'un EffectInfo (ResourceEffectInfo de bg3se, ExtIdeHelpers.lua) [V: les 369 EffectInfo extretes]
MEI_LISTS = ('SourceBone', 'TargetBone', 'SourceSkeletonSlot', 'TargetSkeletonSlot', 'SourceTag', 'SourceIgnoreTag',
             'TargetTag', 'TargetIgnoreTag', 'SourceSurface', 'TargetSurface')
MEI_FLAGS = ('MainHand', 'OffHand', 'KeepRotation', 'KeepScale', 'DetachSource', 'DetachTarget', 'UseDistance',
             'UseOrientDirection', 'UseScaleOverride', 'SourceCheckEquipmentTagConditions',
             'TargetCheckEquipmentTagConditions')


def mei_info(e):
    """EffectInfo (LSJ pla) → tots els camps. Les llistes perden els buits i els espais (« Dummy_L_HandFX» a
    Thaumaturgy_CastEffect); `Enabled` absent val true."""
    out = {'effect': e.get('EffectResourceGuid'), 'enabled': e.get('Enabled', True) is not False}
    for k in MEI_LISTS:
        vals = [str(b.get('Value') or '').strip() for b in e.get(k, []) or []]
        out[k] = [v for v in vals if v]
        if k.endswith('SkeletonSlot') and e.get(k):
            out[k + '_raw'] = vals   # «» o «1»: el valor tal qual (també els buits)
    for k in MEI_FLAGS:
        out[k] = bool(e.get(k, k == 'KeepScale'))
    for k in ('StartTextKey', 'EndTextKey', 'BindSourceTo', 'BindTargetTo', 'Pivot', 'MinDistance', 'MaxDistance',
              'DamageType', 'VerbalIntent'):
        if e.get(k) not in (None, ''):
            out[k] = e.get(k)
    # compatibilitat (build_spells.spell_vfx): els ossos de destí i després els d'origen
    out['bones'] = out['TargetBone'] + out['SourceBone']
    out['pivot'] = e.get('Pivot')
    return out


def mei(guid, paths):
    p = paths.get(guid.lower())
    if not p:
        return None
    bg3x.extract([p])
    d = comp(jload(bg3x.to_lsj(p))['save']['regions']['MultiEffectInfos'])
    return {'name': d.get('Name'), 'uuid': d.get('UUID'), 'infos': [mei_info(e) for e in d.get('EffectInfo', []) or []]}


def clip_keys(j, t0=0.0):
    """esdeveniments de text d'un clip (Events del recurs d'animació) → {ID: temps + t0}; el primer de cada ID."""
    out = {}
    for ev in j.get('Events', []) or []:
        k, t = s(ev.get('ID')), s(ev.get('Time'))
        if k and t is not None and k not in out:
            out[k] = round(float(t) + t0, 4)
    return out


def rig_keys(rig, sa):
    """claus de text dels clips d'un conjur per a un esquelet (com rig_clips): preparar = clip de preparar (des del
    seu inici); llancar = antic + cast seguits (com el clip `llancar` de l'app: impacte_t = la clau Cast d'aquí)."""
    got = {}
    for k, g in slots(sa).items():
        name, j = resolve_type(rig, g)
        if name:
            got[k] = (name, j)
    if 'cast' not in got:
        return None
    out = {}
    if 'prepare' in got:
        out['preparar'] = clip_keys(got['prepare'][1])
        out['preparar_durada'] = round(float(s(got['prepare'][1].get('Duration')) or 0), 4)
    t0, ll = 0.0, {}
    if 'antic' in got:
        ll.update(clip_keys(got['antic'][1]))
        t0 = float(s(got['antic'][1].get('Duration')) or 0)
    for k, v in clip_keys(got['cast'][1], t0).items():
        ll.setdefault(k, v)
    out['llancar'] = ll
    out['llancar_durada'] = round(t0 + float(s(got['cast'][1].get('Duration')) or 0), 4)
    return out


def projectile_templates():
    def build():
        out = {}
        for r in bg3x.find("path LIKE '%RootTemplates/_merged.lsf'"):
            if '/Honour/' in r[1]:
                continue
            bg3x.extract([r[1]])
            for o in jload(bg3x.to_lsj(r[1]))['save']['regions']['Templates']['GameObjects']:
                if s(o.get('Type')) != 'projectile':
                    continue
                out[s(o.get('MapKey'))] = {k: s(x) for k, x in o.items() if isinstance(x, dict)}
        return out
    return jcache('projectiles.json', build)


def tget(tm, k, f, depth=0):
    e = tm.get(k)
    if not e or depth > 10:
        return None
    return e.get(f) or tget(tm, e.get('ParentTemplateId'), f, depth + 1)


FLIGHT_RE = re.compile(r'Path|Bezier|Trajector|Beam|FX|Speed|Accel|Velocity|LifeTime|Rotat|Curve|Shift|Offset|Distance|'
                       r'MovingObject|CastBone|DefaultBehaviour')


def flight_fields(tm, t):
    """tots els camps d'una plantilla de projectil que diuen com vola i què deixa anar, amb els heretats. Un False o un 0 de la
    filla és seu: no s'hi posa el de la mare (tget sí que ho fa)"""
    out = {}
    for _ in range(10):
        e = tm.get(t)
        if not e:
            break
        for k, v in e.items():
            if v not in (None, '') and FLIGHT_RE.search(k):
                out.setdefault(k, v)
        t = e.get('ParentTemplateId')
    return out


# ── .lsfx
def lsfx(src):
    """.lsfx → {Duration, phases, components[{Type, Name, Start, End, Track, props{FullName: valor}}]}."""
    bg3x.extract([src])
    p = bg3x.local(src)
    j = p[:-5] + '.lsj'
    if not os.path.exists(j):
        bg3x.run(['-a', 'convert-resource', '-s', p, '-d', j])
    d = jload(j)['save']['regions']['Effect']
    out = {'Duration': s(d.get('Duration')), 'phases': [], 'components': []}
    for P in d.get('Phases', []) or []:
        for ph in P.get('Phase', []) or []:
            out['phases'].append({k: s(v) for k, v in ph.items() if isinstance(v, dict)})
    for ec in d.get('EffectComponents', []) or []:
        for c in ec.get('EffectComponent', []) or []:
            props = {}
            for PP in c.get('Properties', []) or []:
                for pr in PP.get('Property', []) or []:
                    props[s(pr['FullName'])] = prop(pr)
            out['components'].append({'Type': s(c.get('Type')), 'Name': s(c.get('Name')), 'Start': s(c.get('StartTime')),
                                      'End': s(c.get('EndTime')), 'Track': s(c.get('Track')), 'props': props})
    return out


def prop(p):
    t = s(p.get('Type'))
    if 'Value' in p:
        return s(p['Value'])
    if 'Min' in p:
        return {'min': s(p['Min']), 'max': s(p['Max'])}
    for F in p.get('Frames', []) or []:
        return {'ft': s(F.get('FrameType')), 'k': [{k: s(v) for k, v in f.items()} for f in F.get('Frame', []) or []]}
    return None


def kmax(v, default=None):
    """valor màxim d'una corba (FrameType 0: Value; 1: D = valor a l'inici del tram) o d'un escalar."""
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, dict) and v.get('k'):
        vals = [f.get('Value', f.get('D')) for f in v['k']]
        vals = [float(x) for x in vals if x is not None]
        return max(vals) if vals else default
    return default


def color_of(v):
    """gradient de color (tipus 3) → el color més lluminós (#rrggbb)."""
    if not isinstance(v, dict) or not v.get('k'):
        return None
    best = None
    for f in v['k']:
        c = [float(x) for x in str(f.get('Color', '1 1 1 1')).split()]
        lum = sum(c[:3])
        if best is None or lum > best[0]:
            best = (lum, c)
    c = best[1]
    return '#' + ''.join(f'{max(0, min(255, round(x * 255))):02x}' for x in c[:3])


# ── materials i textures
# nom del paràmetre de textura → prioritat (la imatge principal primer; la distorsió i la rampa no són la imatge)
TEX_PRI = ['Texture', 'MainTexture', 'BaseColor', 'BaseColorTexture', 'Emissive', 'EmissiveTexture', 'Albedo',
           'Flipbook', 'MaskTexture', 'Mask']
TEX_SKIP = re.compile(r'Distortion|Normal|Dissolve|VertexColor', re.I)
RAMP = re.compile(r'^ColorRamp$|GradientMap', re.I)   # + qualsevol textura VFX_*_GM_* (rampes de color del joc)


def mat_info(fx, mid):
    m = fx['idx'].get(mid)
    if not m or m['bank'] != 'MaterialBank':
        return None
    cands, ramp = [], None
    for t in m.get('Texture2DParameters', []) or []:
        tr = fx['idx'].get(t.get('ID'))
        if not tr or not tr.get('SourceFile'):
            continue
        pn = t.get('ParameterName') or ''
        if RAMP.search(pn) or '_GM_' in os.path.basename(tr['SourceFile']):
            if t.get('Enabled'):   # una rampa desactivada és la per defecte del material (gris): no diu el color
                ramp = ramp or (pn, tr['SourceFile'])
            continue
        if TEX_SKIP.search(pn):
            continue
        pri = next((i for i, n in enumerate(TEX_PRI) if n.lower() == pn.lower()), len(TEX_PRI))
        # paràmetre desactivat = textura per defecte del material font (docs/3d-bg3-motor.md §5): val, però després
        cands.append((0 if t.get('Enabled') else 1, pri, pn, tr['SourceFile']))
    cands.sort()
    tex = (cands[0][2], cands[0][3]) if cands else None
    uv = next((v.get('Value') for v in m.get('Vector2Parameters', []) or [] if v.get('ParameterName') == 'Texture_Flipbook_UVCount'), None)
    fr = next((v.get('Value') for v in m.get('ScalarParameters', []) or [] if v.get('ParameterName') == 'Texture_Flipbook_Framerate'), None)
    src = m.get('SourceFile') or ''
    return {'name': m.get('Name'), 'source': src, 'tex': tex, 'ramp': ramp, 'uvcount': uv, 'framerate': fr,
            'additiu': 'Additive' in src or 'Additive' in (m.get('Name') or '')}


def _png(dds):
    bg3x.extract([dds])
    src = bg3x.local(dds)
    outdir = os.path.join(CACHE, 'png')
    os.makedirs(outdir, exist_ok=True)
    base = os.path.splitext(os.path.basename(src))[0].lower() + '.png'
    hit = [f for f in os.listdir(outdir) if f.lower() == base]
    if not hit:
        subprocess.run([TEXCONV, '-nologo', '-y', '-ft', 'png', '-f', 'R8G8B8A8_UNORM', '-o', outdir, src],
                       capture_output=True, check=True)
        hit = [f for f in os.listdir(outdir) if f.lower() == base]
    return os.path.join(outdir, hit[0])


def _publish(tmp, tag, ext):
    h = hashlib.sha1(open(tmp, 'rb').read()).hexdigest()[:6]
    os.makedirs(VFX, exist_ok=True)
    name = f'{tag}.{h}.{ext}'
    for f in os.listdir(VFX):   # treure versions antigues del mateix tag
        if f.startswith(tag + '.') and f.endswith('.' + ext) and f != name:
            os.remove(os.path.join(VFX, f))
    os.replace(tmp, os.path.join(VFX, name))
    return 'vfx/' + name


_PIL = r"""import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA')
r,g,b,a=im.split()
gray=(r.tobytes()==g.tobytes()==b.tobytes()) and a.getextrema()==(255,255)
if sys.argv[3]=='ramp':
    w,h=im.size; px=[im.getpixel((x,h//2)) for x in range(w//2,w)]
    c=[sum(p[i] for p in px)//len(px) for i in range(3)]
    print('#%02x%02x%02x'%tuple(c)); im=im.resize((min(w,256),max(1,min(h,8))))
else:
    im=Image.merge('RGBA',(Image.new('L',im.size,255),)*3+(r,)) if gray else im
    im.thumbnail((512,512)); print(int(gray))
im.save(sys.argv[2],'WEBP',quality=90,method=6)
"""


def tex_to_webp(dds, tag, mode='tex'):
    """DDS del joc → assets3d/vfx/<tag>.<sha1[:6]>.webp (≤ 512 px). Textures d'un canal (BC4): blanc amb alfa.
    mode 'ramp': rampa de color (GradientMap); retorna també el color mitjà de la meitat dreta."""
    png = _png(dds)
    tmp = os.path.join(CACHE, 'tmp_' + tag + '.webp')
    r = subprocess.run([PY_PIL, '-I', '-c', _PIL, png, tmp, mode], capture_output=True, text=True, check=True)
    out = r.stdout.strip()
    return _publish(tmp, tag, 'webp'), (out if mode == 'ramp' else out == '1')


def mesh_to_glb(gr2, tag):
    """GR2 d'efecte → assets3d/vfx/<tag>.<sha1[:6]>.glb (Divine convert-model)."""
    bg3x.extract([gr2])
    src = bg3x.local(gr2)
    out = os.path.join(CACHE, 'glb', os.path.splitext(os.path.basename(src))[0] + '.glb')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if not os.path.exists(out):
        bg3x.run(['-a', 'convert-model', '-s', src, '-d', out])
    tmp = os.path.join(CACHE, 'tmp_' + tag + '.glb')
    with open(out, 'rb') as a, open(tmp, 'wb') as b:
        b.write(a.read())
    return _publish(tmp, tag, 'glb')


# ── d'un efecte a una Part
VISUAL = ('ParticleSystem', 'Billboard', 'Ribbon', 'Ribbon 2.0', 'Model', 'Decal', 'OverlayMaterial')


def lum(hexc):
    if not hexc:
        return 1.0
    return max(int(hexc[i:i + 2], 16) for i in (1, 3, 5)) / 255


def comp_info(fx, c):
    """material, malla i color d'un component visual."""
    p = c['props']
    mesh = p.get('Particle.Appearance.Mesh GUID') or p.get('Model Appearance.Mesh GUID') or ''
    mesh = mesh if UUID.match(str(mesh)) else None
    mid = p.get('Particle.Appearance.Material GUID') or p.get('Appearance.Material GUID') or p.get('Material GUID') or ''
    if not UUID.match(str(mid)) and mesh:   # el component Model no porta material: el diu el VisualBank
        vis = fx['idx'].get(mesh) or {}
        mid = next((o.get('MaterialID') for o in vis.get('Objects', []) or [] if o.get('MaterialID')), '')
    mat = mat_info(fx, mid) if UUID.match(str(mid or '')) else None
    col = color_of(p.get('Particle.Appearance.Color') or p.get('Appearance.Color') or p.get('Model Appearance.Color')
                   or next((v for k, v in p.items() if k.endswith('Color') and isinstance(v, dict)), None))
    if c['Type'] == 'OverlayMaterial':
        mesh = None   # «Debug Mesh» només és per a l'editor
    return mat, mesh, col


def score(c, mat, mesh, col):
    p = c['props']
    if not mat or not mat.get('tex'):
        return -1
    dur = (c['End'] or 0) - (c['Start'] or 0)
    size = kmax(p.get('Particle.Appearance.Uniform Scale'), None) or kmax(p.get('Appearance.Size'), None) \
        or kmax(p.get('Appearance.Uniform Scale'), 1) or 1
    n = kmax(p.get('Emitter.Behavior.Maximum Particle Count'), 1) or 1
    fb = (p.get('Particle.Appearance.Render Options - Flipbook.Horizontal Image Count') or 1) * \
         (p.get('Particle.Appearance.Render Options - Flipbook.Vertical Image Count') or 1)
    k = {'ParticleSystem': 1.2, 'Billboard': 1.0, 'Ribbon': 0.8, 'Ribbon 2.0': 0.8, 'OverlayMaterial': 0.1}.get(c['Type'], 0.4)
    if mesh and c['Type'] == 'ParticleSystem':
        k *= 0.5
    if 'Background' in (mat.get('name') or ''):   # resplendor fosc de fons (PrepareBackground): no és l'efecte
        k *= 0.3
    return max(dur, 0.05) * min(size, 10) ** 0.5 * (1 + min(n, 50) / 10) * (1.5 if fb > 1 else 1) * k * (0.2 + lum(col))


def effect_best(fx, eid):
    """el component visual dominant d'un efecte: (puntuació, component, material, malla, color, fitxer) o None."""
    e = fx['idx'].get(eid)
    if not e or e['bank'] != 'EffectBank' or not e.get('SourceFile'):
        return None
    try:
        L = lsfx(e['SourceFile'])
    except Exception:   # noqa
        return None
    best = None
    for c in L['components']:
        if c['Type'] not in VISUAL:
            continue
        mat, mesh, col = comp_info(fx, c)
        sc = score(c, mat, mesh, col)
        if re.search(r'Overlay|EyeFX', e['SourceFile']):   # capes sobre la pell / els ulls: no són la partícula
            sc *= 0.3
        if sc > 0 and (best is None or sc > best[0]):
            best = (sc, c, mat, mesh, col, e['SourceFile'])
    return best


def effect_part(fx, best, tag, src_label):
    _, c, mat, mesh, col, srcfile = best
    p = c['props']
    is_ps = c['Type'] == 'ParticleSystem'
    cols = p.get('Particle.Appearance.Render Options - Flipbook.Horizontal Image Count') or 1
    rows = p.get('Particle.Appearance.Render Options - Flipbook.Vertical Image Count') or 1
    guess = []
    if (cols, rows) == (1, 1) and mat.get('uvcount'):
        u = [int(float(x)) for x in str(mat['uvcount']).split()]
        cols, rows = u[0], u[1]
    fps = p.get('Particle.Appearance.Render Options - Flipbook.Frame Rate')
    if fps is None:
        fps = mat.get('framerate') or 0
    if cols * rows > 1 and p.get('Particle.Appearance.Render Options - Flipbook.Use Image Controller'):
        life = kmax(p.get('Emitter.Behavior.Lifespan'), None)
        if life:   # la imatge la mana el temps de vida de la partícula (Image Controller 0→1)
            fps = cols * rows / life
            guess.append(f'fps = {cols}×{rows} imatges / vida {life} s (Image Controller)')
    if is_ps:
        size = kmax(p.get('Particle.Appearance.Uniform Scale'), 1.0) * (kmax(p.get('System.Appearance.Uniform Scale'), 1.0) or 1.0)
    elif c['Type'] == 'Billboard':
        size = (kmax(p.get('Appearance.Size'), 1.0) or 1.0) * (p.get('Appearance.Uniform Scale') or 1.0)
    elif c['Type'] == 'OverlayMaterial':
        size = None
        guess.append('OverlayMaterial: capa sobre la malla del personatge (no té mida; «capa»: true)')
    else:
        # Malla: l'escala del component no és una mida en metres (la malla porta la seva); l'app fa servir
        # «mida» com a metres (amplada del raig, sprite de l'impacte), així que no se n'hi posa.
        size = None
        guess.append('malla: sense mida (l\'escala del component no són metres; la malla porta la seva)')
    texpath, gray = tex_to_webp(mat['tex'][1], tag)
    part = {'tex': texpath, 'cols': int(cols), 'rows': int(rows), 'fps': float(fps or 0), 'color': col or '#ffffff',
            'additiu': bool(mat['additiu']), 'mida': round(float(size), 3) if size is not None else None,
            'durada': round(float((c['End'] or 0) - (c['Start'] or 0)), 3)}
    colnote = 'color = el més lluminós del gradient del component'
    if mat.get('ramp'):
        rp, rcol = tex_to_webp(mat['ramp'][1], tag + '_ramp', 'ramp')
        part['rampa'] = rp
        if (col or '#ffffff').lower() == '#ffffff':
            part['color'] = rcol
            colnote = f'color = mitjana de la meitat clara de la rampa {os.path.basename(mat["ramp"][1])} [I]'
    elif not col:
        guess.append('color blanc per defecte')
    if c['Type'] == 'OverlayMaterial':
        part['capa'] = True
    if is_ps:
        n = p.get('Emitter.Behavior.Maximum Particle Count')
        if n:
            part['particules'] = int(n)
    if mesh:
        vis = fx['idx'].get(mesh) or {}
        if vis.get('SourceFile'):
            try:
                part['malla'] = mesh_to_glb(vis['SourceFile'], tag)
                # amb malla, l'escala és de la malla (no metres): l'app llegeix «mida» com a metres
                part['mida'] = None
                guess.append('mida: cap (és l\'escala de la malla, no metres)')
                if '/VAT/' in vis['SourceFile']:
                    guess.append('malla VAT (s\'anima amb una textura de vèrtexs que no s\'exporta)')
            except Exception as ex:   # noqa
                guess.append(f'malla no convertida: {str(ex)[:80]}')
    note = f"{srcfile} · {c['Type']} «{c['Name']}» · material {mat['name']} ({os.path.basename(mat['source'])})" \
           f" · textura {mat['tex'][0]}={os.path.basename(mat['tex'][1])}{' (un canal: blanc + alfa)' if gray else ''}" \
           f" · additiu segons el nom del material [I] · mida = Uniform Scale/Size màxim [I] · {colnote}"
    if guess:
        note += ' · suposicions: ' + ', '.join(guess)
    part['font'] = note + f' · camp {src_label}'
    return part


# ── Peces (v6.89): totes les partícules i billboards principals d'un efecte, per pintar-les juntes a l'app
# Textures que el joc fa servir per deformar o retallar una altra (soroll, càustiques, cèl·lules, ones) o dades
# (VAT de posicions): no són la imatge de la partícula. Pintades soles surten com un quadrat (comparativa v6.88).
NO_IMATGE = re.compile(r'Tileable|Noise|Caustic|Cells|Gaussian|Wave_Warp|Anisotropic|Distortion|_VAT_|Gradient_Angle',
                       re.I)
MAX_PECES = 8
SAMPLES = 9


def curve_at(v, t, default=None):
    """valor d'una propietat a t (0..1): escalar, rang (mitjana), corba lineal (ft 0) o cúbica (ft 1).
    Cúbica: cada clau tanca un tram que comença a la clau anterior (o a 0); valor = A·dt³+B·dt²+C·dt+D, amb D el
    valor a l'inici del tram i dt en unitats de t (comprovat: el tram acaba al D de la clau següent)."""
    if isinstance(v, bool):
        return default
    if isinstance(v, (int, float)):
        return float(v)
    if not isinstance(v, dict):
        return default
    if 'min' in v:
        try:
            return (float(v['min']) + float(v['max'])) / 2
        except (TypeError, ValueError):
            return default
    k = v.get('k') or []
    if not k:
        return default
    if v.get('ft') == 1:
        prev = 0.0
        for f in k:
            T = float(f.get('Time', 0))
            if t <= T or f is k[-1]:
                dt = max(0.0, min(t, T) - prev)
                A, B, C, D = (float(f.get(x, 0) or 0) for x in 'ABCD')
                return A * dt ** 3 + B * dt ** 2 + C * dt + D
            prev = T
    pts = [(float(f.get('Time', 0)), float(f.get('Value', 0) or 0)) for f in k if f.get('Value') is not None]
    if not pts:
        return default
    if t <= pts[0][0]:
        return pts[0][1]
    for (t0, v0), (t1, v1) in zip(pts, pts[1:]):
        if t <= t1:
            return v0 + (v1 - v0) * ((t - t0) / (t1 - t0) if t1 > t0 else 0)
    return pts[-1][1]


def curve_samples(v, default=1.0, nd=3):
    """corba → [[t, v]] a SAMPLES punts (o un sol valor si és constant)."""
    vals = [curve_at(v, i / (SAMPLES - 1), default) for i in range(SAMPLES)]
    vals = [default if x is None else x for x in vals]
    if max(vals) - min(vals) < 1e-4:
        return round(vals[0], nd)
    return [[round(i / (SAMPLES - 1), 3), round(x, nd)] for i, x in enumerate(vals)]


def gradient(v):
    """gradient de color (tipus 3) → [[t, '#rrggbb', alfa]] (o None)."""
    if not isinstance(v, dict) or not v.get('k'):
        return None
    out = []
    for f in v['k']:
        c = [float(x) for x in str(f.get('Color', '1 1 1 1')).split()] + [1, 1, 1, 1]
        out.append([round(float(f.get('Time', 0)), 3),
                    '#' + ''.join(f'{max(0, min(255, round(x * 255))):02x}' for x in c[:3]), round(c[3], 3)])
    return out


def emitter_shape(p):
    """forma de l'emissor. El número de `Emitter.Type` no està documentat: es tria la forma que té valors propis
    (els valors per defecte de l'editor són 2,0 a totes); sense cap, un punt. [I]"""
    g = lambda k, d=None: curve_at(p.get(k), 0.5, d)
    sph, cyr, cyh = g('Emitter.Sphere.Radius', 2.0), g('Emitter.Cylinder.Radius', 2.0), g('Emitter.Cylinder.Height', 2.0)
    crb, crt, ch = g('Emitter.Cone.Radius Bottom'), g('Emitter.Cone.Radius Top'), g('Emitter.Cone.Height')
    box = g('Emitter.Box.Box Dimensions', 2.0)
    t = p.get('Emitter.Type')
    if crb is not None or crt is not None or ch is not None:
        return {'tipus': 'con', 'r': round(crb or 0, 3), 'r2': round(crt or crb or 0, 3), 'h': round(ch or 0, 3), 'joc': t}
    if abs(sph - 2.0) > 1e-3:
        return {'tipus': 'esfera', 'r': round(sph, 3), 'joc': t}
    if abs(cyr - 2.0) > 1e-3 or abs(cyh - 2.0) > 1e-3:
        return {'tipus': 'cilindre', 'r': round(cyr, 3), 'h': round(cyh, 3), 'joc': t}
    if abs(box - 2.0) > 1e-3:
        return {'tipus': 'caixa', 'r': round(box / 2, 3), 'joc': t}
    return {'tipus': 'punt', 'joc': t}


def piece(fx, c, mat, col, tag, os_):
    """un component (ParticleSystem o Billboard) → peça per a l'app (vegeu docs/3d-bg3-lsfx.md §6)."""
    p = c['props']
    ps = c['Type'] == 'ParticleSystem'
    cols = p.get('Particle.Appearance.Render Options - Flipbook.Horizontal Image Count') or 1
    rows = p.get('Particle.Appearance.Render Options - Flipbook.Vertical Image Count') or 1
    if (cols, rows) == (1, 1) and mat.get('uvcount'):
        u = [int(float(x)) for x in str(mat['uvcount']).split()]
        cols, rows = u[0], u[1]
    if (cols, rows) == (1, 1):   # la graella també surt al nom de la textura: VFX_BC4_06x06_MSK_Fire_Burst_02
        m = re.search(r'_(\d\d)x(\d\d)_', os.path.basename(mat['tex'][1]))
        if m:
            cols, rows = int(m.group(1)), int(m.group(2))
    texpath, _ = tex_to_webp(mat['tex'][1], tag)
    life_v = p.get('Emitter.Behavior.Lifespan')
    vida = curve_at(life_v, 0.5, None)
    if isinstance(life_v, dict) and 'min' in life_v:
        vida = [round(float(life_v['min']), 3), round(float(life_v['max']), 3)]
    elif vida is not None:
        vida = round(vida, 3)
    pc = {
        'tipus': 'particules' if ps else 'billboard',
        'tex': texpath, 'cols': int(cols), 'rows': int(rows), 'additiu': bool(mat['additiu']),
        't0': round(float(c['Start'] or 0), 3), 't1': round(float(c['End'] or 0), 3), 'os': os_,
    }
    fr = p.get('Particle.Appearance.Render Options - Flipbook.Frame Rate')
    if cols * rows > 1:
        pc['fps'] = float(fr if fr is not None else (mat.get('framerate') or 24))
        if p.get('Particle.Appearance.Render Options - Flipbook.Use Image Controller'):
            pc['perVida'] = True   # el fotograma va amb la vida de la partícula (0 → 1)
        if p.get('Particle.Appearance.Render Options - Flipbook.Use Random Start Frame'):
            pc['inicaleatori'] = True
    if mat.get('ramp'):
        pc['rampa'], _ = tex_to_webp(mat['ramp'][1], tag + '_ramp', 'ramp')
    if ps:
        pc['color'] = gradient(p.get('Particle.Appearance.Color')) or [[0, col or '#ffffff', 1]]
        sysc = gradient(p.get('System.Appearance.Color'))
        if sysc and any(x[1] != '#ffffff' or x[2] != 1 for x in sysc):
            pc['colorSistema'] = sysc   # multiplica, al llarg de la vida del component
        pc['mida'] = curve_samples(p.get('Particle.Appearance.Uniform Scale'), 1.0)
        su = p.get('System.Appearance.Uniform Scale')
        if su is not None:
            pc['midaSistema'] = curve_samples(su, 1.0)
        a = p.get('Particle.Appearance.Alpha')
        if a is not None:
            pc['alfa'] = curve_samples(a, 1.0)
        br = curve_at(p.get('Particle.Appearance.Brightness'), 0.5, None)
        if br is not None and abs(br - 1) > 1e-3:
            pc['brillantor'] = round(br, 3)
        pc['vida'] = vida if vida is not None else 1.0
        pc['max'] = int(curve_at(p.get('Emitter.Behavior.Maximum Particle Count'), 0.5, 50) or 50)
        ini = p.get('Emitter.Behavior.Initial Particle Count')
        if ini is not None:
            pc['inicial'] = int(round(curve_at(ini, 0.5, 0) or 0))
        rate = p.get('Emitter.Behavior.Emit Rate')
        if rate is not None:
            pc['ritme'] = curve_samples(rate, 0.0, 2)
        v = p.get('Emitter.Behavior.Initial Velocity')
        if v is not None:
            pc['vel'] = round(curve_at(v, 0.5, 0) or 0, 3)
        ang = p.get('Emitter.Behavior.Emit Velocity Angles')
        if ang is not None:
            pc['angle'] = round(curve_at(ang, 0.5, 0) or 0, 2)
        ax = str(p.get('Emitter.Behavior.Emit Velocity Axis') or '0 1 0').split()
        pc['eix'] = [float(x) for x in ax[:3]]
        pc['forma'] = emitter_shape(p)
        if p.get('Particle.Appearance.Render Options - Axis Aligned.Align To Velocity'):
            pc['alineat'] = True
        r0 = p.get('Particle.Appearance.Initial Rotation')
        if r0 is not None:
            pc['rot'] = round(curve_at(r0, 0.5, 0) or 0, 2)
            if isinstance(r0, dict) and 'min' in r0:
                pc['rotAleatori'] = True
        rv = p.get('Particle.Appearance.Initial Rotation Speed') or p.get('Particle.Appearance.Rotation Speed')
        if rv is not None:
            pc['rotVel'] = round(curve_at(rv, 0.5, 0) or 0, 3)
        if p.get('Emitter.Behavior.Infinite Lifespan'):
            pc['infinit'] = True
    else:
        pc['color'] = gradient(p.get('Appearance.Color')) or [[0, col or '#ffffff', 1]]
        sz = p.get('Appearance.Size')
        us = curve_at(p.get('Appearance.Uniform Scale'), 0.5, 1.0) or 1.0
        pc['mida'] = curve_samples(sz, 1.0) if sz is not None else 1.0
        if us != 1.0:
            pc['midaSistema'] = round(us, 3)
        a = p.get('Appearance.Alpha')
        if a is not None:
            pc['alfa'] = curve_samples(a, 1.0)
        br = curve_at(p.get('Appearance.Brightness'), 0.5, None)
        if br is not None and abs(br - 1) > 1e-3:
            pc['brillantor'] = round(br, 3)
        off = p.get('Offset')
        if isinstance(off, str) and off.strip() not in ('0 0 0', ''):
            pc['despl'] = [float(x) for x in off.split()[:3]]
    pc['font'] = f"{c['Type']} «{c['Name']}» · {mat['name']} · {os.path.basename(mat['tex'][1])}"
    return pc


def bone_role(bones):
    b = ' '.join(bones or [])
    return 'mà' if re.search(r'Hand', b, re.I) else 'arrel' if re.search(r'Root|Ground', b, re.I) else ''


def effect_pieces(fx, cands, tag):
    """Fins a MAX_PECES components visuals (partícules i billboards amb imatge de debò) de tots els efectes del camp,
    per puntuació. Es salten les capes de pell i ulls, les partícules de malla i les textures que no són imatge."""
    found = []
    for eid, bones in cands:
        e = fx['idx'].get(eid)
        if not e or e['bank'] != 'EffectBank' or not e.get('SourceFile'):
            continue
        if re.search(r'Overlay|EyeFX', e['SourceFile']):
            continue
        try:
            L = lsfx(e['SourceFile'])
        except Exception:   # noqa
            continue
        for c in L['components']:
            if c['Type'] not in ('ParticleSystem', 'Billboard'):
                continue
            mat, mesh, col = comp_info(fx, c)
            if mesh or not mat or not mat.get('tex') or NO_IMATGE.search(os.path.basename(mat['tex'][1])):
                continue
            sc = score(c, mat, mesh, col)
            if sc > 0:
                found.append((sc, c, mat, col, bone_role(bones)))
    found.sort(key=lambda x: -x[0])
    out = []
    for i, (sc, c, mat, col, os_) in enumerate(found[:MAX_PECES]):
        try:
            out.append(piece(fx, c, mat, col, f'{tag}_{i}', os_))
        except Exception as ex:   # noqa
            print('  peça no exportada:', tag, i, str(ex)[:80])
    return out


def effect_ids(fx, val, meis):
    """valor d'un camp d'efecte → [(id EffectBank, ossos)]."""
    out = []
    for tok in re.split(r'[;,]', val or ''):
        tok = tok.strip()
        if not tok:
            continue
        if UUID.match(tok):
            m = mei(tok, meis)
            if m:
                on = [(i['effect'], i['bones']) for i in m['infos'] if i['enabled'] and i['effect']]
                # MultiEffectInfo amb tots els EffectInfo desactivats (SHIELD_StatusEffect): es fan servir igualment,
                # marcats, perquè no hi ha res més (el joc potser no els mostra)
                out += on or [(i['effect'], i['bones'] + ['<Enabled=false>']) for i in m['infos'] if i['effect']]
            elif tok in fx['idx']:
                out.append((tok, []))
        elif tok in fx['byname']:
            out.append((fx['byname'][tok], []))
    return out


def best_part(fx, cands, tag, label):
    """De tots els efectes del camp, el component amb més puntuació (vegeu score)."""
    best, off = None, False
    for eid, bones in cands:
        b = effect_best(fx, eid)
        if b and (best is None or b[0] > best[0]):
            best, off = b, '<Enabled=false>' in bones
    if off:
        label += ' · ATENCIÓ: EffectInfo amb Enabled=false al MultiEffectInfo (potser el joc no el mostra)'
    return effect_part(fx, best, tag, label) if best else None


def statuses():
    rows = bg3x.find("path LIKE '%/Stats/Generated/Data/Status_%'")
    paths = []
    for mod in LOAD_ORDER:
        paths += sorted(r[1] for r in rows if f'/{mod}/' in r[1])
    bg3x.extract(paths)
    return parse_entries([bg3x.local(p) for p in paths])


def _split(text, sep):
    """parteix per `sep` fora de parèntesis i claudàtors"""
    out, d, cur = [], 0, ''
    for c in text:
        d += (c in '([') - (c in ')]')
        if c == sep and d == 0:
            out.append(cur); cur = ''
        else:
            cur += c
    return [x.strip() for x in out + [cur]]


def functors(text):
    """les funcions d'un camp de l'Stats (`AI_IGNORE:IF(Item()):ApplyStatus(LIGHT,100,20);…`):
    [(prefixos, condicions, funció, arguments)]"""
    out = []
    for f in _split(text or '', ';'):
        pre, conds = [], []
        while f:
            m = re.match(r'(IF|[A-Z][A-Z_]+)(?=[:(])', f)
            if m and f[m.end()] == ':':
                pre.append(m.group(1)); f = f[m.end() + 1:].strip()
            elif m and m.group(1) == 'IF':
                cond = _split(f[m.end():], ':')[0]
                conds.append(cond[1:-1]); f = f[m.end() + len(cond) + 1:].strip()
            else:
                break
        m = re.match(r'(\w+)\((.*)\)\W*$', f, re.S)
        if m:
            out.append((pre, conds, m.group(1), _split(m.group(2), ',')))
    return out


def applied_statuses(E, entry):
    """[(estat, qui)] que posa el conjur, segons les seves funcions. `qui`: `diana`; `llancador` (SELF, o un crit que només es
    toca a si mateix); `arma` (ApplyEquipmentStatus: Light encén l'arma, no el cos); `invocat` (els estats de Summon: la
    il·lusió, no el personatge que hi hagi al lloc). No compten les que només són per a objectes (`IF(Item())`: l'alè de foc
    encén torxes i barrils, no criatures), les d'una aptitud de classe (`IF(HasPassive(…))`) ni les de la IA. El text de la
    descripció (TooltipStatusApply), només si no n'hi ha cap."""
    propi = entry.startswith('Shout_') and re.search(r'(?<!not )\bSelf\(\)', field(E, entry, 'TargetConditions') or 'Self()')
    base = 'llancador' if propi else 'diana'
    out = []
    for k in ('SpellProperties', 'SpellSuccess', 'SpellFail', 'TooltipStatusApply'):
        if k == 'TooltipStatusApply' and out:
            break
        for pre, conds, fn, args in functors(field(E, entry, k)):
            if 'AI_ONLY' in pre or any(re.search(r'(?<!not )\b(Item\(\)|HasPassive\()', c) and not re.search(r'\bor\b', c) for c in conds):
                continue
            if fn == 'ApplyStatus':
                who = args[0] if re.match(r'(SELF|TARGET|SOURCE|SWAP|OBSERVER_\w+)$', args[0]) else ''
                out.append((args[1 if who else 0], 'llancador' if who in ('SELF', 'SOURCE') else base))
            elif fn == 'ApplyEquipmentStatus' and len(args) > 1:
                out.append((args[1], 'arma'))
            elif fn == 'Summon':
                out += [(a.strip("' "), 'invocat') for a in args[5:] if a.strip("' ")]
    return out


def spell_status(E, S, entry):
    """el primer estat del conjur que té efecte: (estat, el seu StatusEffect, qui el porta)"""
    for st, qui in applied_statuses(E, entry):
        se = field(S, st, 'StatusEffect')
        if se:
            return st, se, qui
    return None, None, None


def spell_vfx(fx, E, entry, typ, meis, tm, S):
    f = lambda k: field(E, entry, k)
    roles = {}
    prep = effect_ids(fx, f('PrepareEffect'), meis)
    if prep:
        roles['preparar'] = (prep, 'PrepareEffect')
    traj = f('Trajectories') or ''
    tr_ids = [t for t in re.split(r'[;,]', traj) if t.strip()]
    for t in tr_ids:
        t = t.strip()
        trail, beam, imp = tget(tm, t, 'TrailFX'), tget(tm, t, 'BeamFX'), tget(tm, t, 'ImpactFX')
        if trail and fx['byname'].get(trail) and 'projectil' not in roles:
            roles['projectil'] = ([(fx['byname'][trail], [])], f'Trajectories {t} TrailFX={trail}')
        if beam and fx['byname'].get(beam) and 'raig' not in roles:
            roles['raig'] = ([(fx['byname'][beam], [])], f'Trajectories {t} BeamFX={beam}')
        if imp and fx['byname'].get(imp) and 'impacte' not in roles:
            roles['impacte'] = ([(fx['byname'][imp], [])], f'Trajectories {t} ImpactFX={imp}')
    be = effect_ids(fx, f('BeamEffect'), meis)
    if be:
        roles['raig'] = (be, 'BeamEffect')
    for k in ('HitEffect', 'ImpactEffect', 'TargetHitEffect', 'TargetEffect', 'PositionEffect', 'TargetGroundEffect'):
        ids = effect_ids(fx, f(k), meis)
        if not ids:
            continue
        if 'impacte' not in roles and (k != 'TargetEffect' or not entry.startswith(('Shout_',))):
            roles['impacte'] = (ids, k)
        elif 'aura' not in roles:
            roles['aura'] = (ids, k)
    ce = effect_ids(fx, f('CastEffect'), meis)
    if ce:
        # CastEffect: a les zones (cons) i als crits és l'efecte principal; als altres, el flaix de la mà
        main = entry.startswith(('Zone_', 'Shout_'))
        if main and 'impacte' not in roles:
            roles['impacte'] = (ce, 'CastEffect')
        elif main and 'aura' not in roles:
            roles['aura'] = (ce, 'CastEffect')
        elif 'llancar' not in roles:
            roles['llancar'] = (ce, 'CastEffect')
    st, se, _ = spell_status(E, S, entry)
    ids = effect_ids(fx, se, meis) if se else []
    dmg = 'Damage' in (f('HitAnimationType') or '')
    if ids and (not dmg or 'aura' not in roles):   # l'efecte que queda posat (estat): és l'aura de debò
        roles['aura'] = (ids, f'StatusEffect de l\'estat {st}')
    out = {}
    for role, (ids, label) in roles.items():
        tag = f'{typ}_{ {"preparar": "prep", "projectil": "proj", "raig": "beam", "impacte": "hit", "aura": "aura", "llancar": "cast"}[role] }'
        pt = best_part(fx, ids, tag, label)
        pcs = effect_pieces(fx, ids, tag)
        if pt or pcs:
            out[role] = pt or {}
            if pcs:
                out[role]['peces'] = pcs
    return out


# ── principal
def main(argv):
    want = [a for a in argv if not a.startswith('--')]
    do_vfx = '--no-vfx' not in argv
    E = spells()
    rigs = list(dict.fromkeys(HUMANOIDS + [r['id'] for r in jload(os.path.join(ASSETS, 'catalog.json'))['rigs']]))
    out_path = os.path.join(SHEETS, 'spells-map.json')
    prev = jload(out_path) if os.path.exists(out_path) else {}
    types = [t for t in TYPES if not want or t in want]
    conj, rigmap = prev.get('conjurs', {}), prev.get('rigs', {})
    for typ in types:
        cfg = TYPES[typ]
        entry = cfg['bg3']
        if entry not in E:
            conj[typ] = {'bg3': None, 'nota': f'{entry} no és a les dades'}
            continue
        efs = {}
        for k in sorted({k for e in E.values() for k in e}):
            if EFFECT_FIELDS.search(k):
                v = field(E, entry, k)
                if v:
                    efs[k] = v
        c = {'bg3': entry, 'spell_animation': field(E, entry, 'SpellAnimation') or '', 'efectes': efs}
        it = field(E, entry, 'SpellAnimationIntentType')
        if it:
            c['intent'] = it
        if cfg.get('nota'):
            c['nota'] = cfg['nota']
        conj[typ] = c
    variants = {t: [k for k in E if re.search(TYPES[t]['variants'], k) and field(E, k, 'SpellAnimation')]
                for t in types}
    for rig in rigs:
        rm = rigmap.get(rig, {})
        for typ in types:
            rm.pop(typ, None)
            cfg = TYPES[typ]
            human = rig in HUMANOIDS
            hint = RIG_HINT.get(rig, rig.split('_')[0])
            vs = [] if human else [k for k in variants[typ] if re.search(r'(^|_)' + hint + r'(_|$)', k, re.I)]
            order = ([cfg['rigs'][rig]] if rig in cfg.get('rigs', {}) else []) + [cfg['bg3']] + sorted(vs, key=len)
            got = None
            for ent in dict.fromkeys(order):
                if ent not in E:
                    continue
                rc = rig_clips(rig, field(E, ent, 'SpellAnimation'))
                if not rc:
                    continue
                if not human and not rc['_propi']:
                    continue   # criatures: només clips propis (no els de HUM_M de la cascada)
                got = rc
                if ent != cfg['bg3']:
                    got['bg3'] = ent
                break
            if got:
                got.pop('_propi')
                rm[typ] = got
        if rm:
            rigmap[rig] = rm
    res = {'conjurs': conj, 'rigs': rigmap, 'vfx': prev.get('vfx', {})}
    if do_vfx:
        fx = fx_index()
        meis = mei_paths()
        tm = projectile_templates()
        S = statuses()
        for typ in sorted(types, key=lambda t: (PRIORITY.index(t) if t in PRIORITY else 99, t)):
            entry = conj[typ].get('bg3')
            if not entry:
                continue
            v = spell_vfx(fx, E, entry, typ, meis, tm, S)
            st, se, _ = spell_status(E, S, entry)
            if st:
                conj[typ]['efectes'][f'StatusEffect({st})'] = se
            res['vfx'][typ] = v
            print(f'{typ:18} {entry:32} vfx: {", ".join(v) or "-"}')
    os.makedirs(SHEETS, exist_ok=True)
    json.dump(res, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('escrit', out_path, '·', len(conj), 'conjurs ·', len(rigmap), 'rigs')


if __name__ == '__main__':
    main(sys.argv[1:])
