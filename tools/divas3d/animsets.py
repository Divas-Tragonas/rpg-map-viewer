"""Lectura dels AnimationSets del joc (subconjunts per arma). Vegeu docs/3d-bg3-motor.md §6."""
import json, os, sqlite3
from divas3d_config import INDEX

_db = None


def db():
    global _db
    if _db is None:
        _db = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
    return _db


def _s(x):
    return x.get('value') if isinstance(x, dict) else x


def anim_set(sid):
    """{subconjunt: {'fallback': guid, 'anims': {tipus: id_recurs}}} d'un AnimationSet."""
    r = db().execute("SELECT name, json FROM res WHERE bank='AnimationSetBank' AND id=?", (sid,)).fetchone()
    if not r:
        return None, {}
    d = json.loads(r[1])
    out = {}
    for aset in d.get('AnimationSet', []):
        for bank in aset.get('AnimationBank', []):
            for ss in bank.get('AnimationSubSets', []):
                for o in ss.get('Object', []):
                    key = _s(o.get('MapKey'))
                    e = out.setdefault(key, {'fallback': _s(o.get('FallBackSubSet')) or '', 'anims': {}})
                    for an in o.get('Animation', []):
                        for a in an.get('Object', []):
                            e['anims'][_s(a.get('MapKey'))] = _s(a.get('ID'))
    return r[0], out


_res = {}


def anim_res(aid):
    """recurs d'AnimationBank → (nom curt del GR2, json)"""
    if aid not in _res:
        a = db().execute("SELECT name, json FROM res WHERE bank='AnimationBank' AND id=?", (aid,)).fetchone()
        if not a:
            _res[aid] = (None, None)
        else:
            d = json.loads(a[1])
            src = _s(d.get('SourceFile')) or ''
            name = os.path.basename(src)[:-4] if src.lower().endswith('.gr2') else a[0]
            _res[aid] = (name, d)
    return _res[aid]


# ── subconjunts per arma (docs/3d-bg3-motor.md §6)
UUID_RE = __import__('re').compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
# slots de l'app que tenen versió per arma (els altres, mort, caiguda…, són iguals amb qualsevol arma)
SUB_SLOTS = ['idle', 'idle_combat', 'walk', 'run', 'attack_melee_1', 'attack_melee_2', 'attack_melee_3',
             'attack_ranged', 'cast_short', 'cast_long', 'hit', 'hit_heavy', 'emote_ready']
# subconjunts que fan servir les armes de l'app (nom = WeaponType de la mà principal [+ el de la mà esquerra],
# tal com els escriu WeaponAnimationSetData.lsx). Les dues armes (DWS…) i els instruments no hi són.
SUBSETS = ['Slashing1H', 'Piercing1H', 'Small1H', 'Sword2H', 'Generic2H', 'Polearm2H', 'Spear2H', 'Javelin1H',
           'Staff2H', 'Bow2H', 'Crossbow2H', 'Crossbow1H', 'Sling1H', 'Slashing1H+Shield1H', 'Shield1H']


def weapon_subsets():
    """WeaponAnimationSetData.lsx → {nom: guid del subconjunt}; nom = MainHand[+OffHand] ('Shield1H' si només escut)."""
    import xml.etree.ElementTree as ET
    import bg3x
    out = {}
    for r in bg3x.find("path LIKE '%/WeaponAnimationSetData/%.lsx'"):
        bg3x.extract([r[1]])
        for node in ET.parse(bg3x.local(r[1])).iter('node'):
            if node.get('id') != 'WeaponAnimationSet':
                continue
            a = {x.get('id'): x.get('value') for x in node.findall('attribute')}
            name = '+'.join(x for x in (a.get('MainHand'), a.get('OffHand')) if x) or '?'
            out.setdefault(name, a['AnimationSetUUID'])
    return out


def waterfall(rig):
    """[(nom del conjunt, subconjunts)] de la cascada del visual <RIG>_Base, sense els de cinemàtica."""
    r = db().execute("SELECT json FROM res WHERE bank='VisualBank' AND name=?", (rig + '_Base',)).fetchone()
    if not r:
        return []
    from auto_rig import _vals
    vis = json.loads(r[0])
    ids = [x for x in _vals(vis, 'AnimationWaterfall') if isinstance(x, str) and UUID_RE.match(x)]
    out = []
    for sid in dict.fromkeys(ids):
        name, subs = anim_set(sid)
        if name and 'CINE' not in name.upper() and subs:
            out.append((name, subs))
    return out


def _types_of(wf, clip):
    """tipus (GUID) que apunten a aquest clip a la cascada, del més comú (a més subconjunts) al menys."""
    import collections
    c = collections.Counter()
    for _, subs in wf:
        for sk, e in subs.items():
            for t, a in e['anims'].items():
                if (anim_res(a)[0] or '').lower() == clip.lower():
                    c[t] += 1
    # empat (el goblin té quatre tipus per al mateix atac): guanya el tipus que surt a més subconjunts de la cascada
    # (el genèric de l'atac, que totes les armes redefineixen), no un de propi d'una habilitat
    tot = collections.Counter(t for _, subs in wf for e in subs.values() for t in e['anims'] if t in c)
    return sorted(c, key=lambda t: (-c[t], -tot[t], t))


def resolve(wf, sub, t):
    """Clip del tipus t al subconjunt `sub` (i els seus FallBackSubSet), sense caure al per defecte ('').
    Ordre [I]: primer el subconjunt a tota la cascada, després el seu fallback (l'arma abans que l'esquelet)."""
    chain, seen = [], set()
    s = sub
    while s and s not in seen:
        seen.add(s)
        chain.append(s)
        s = next((subs[s]['fallback'] for _, subs in wf if s in subs and subs[s]['fallback']), '')
    for s in chain:
        for _, subs in wf:
            a = (subs.get(s) or {}).get('anims', {}).get(t)
            if a and anim_res(a)[0]:
                return anim_res(a)[0]
    return None


def subset_slots(rig, spec_slots):
    """{subconjunt: {slot: clip («A+B+C» als atacs, «@nom» si és d'un altre esquelet)}}: els slots que el subconjunt
    (o el seu FallBackSubSet) té de debò a la cascada, encara que sigui el mateix clip que el per defecte
    (spec_slots = rig_<RIG>_slots.json['slots']; build_rig.py hi fa servir el clip del slot i no el duplica)."""
    wf = waterfall(rig)
    if not wf:
        return {}
    guid = weapon_subsets()
    # criatures que no porten armes (zombi, gul): el seu conjunt propi no té cap subconjunt d'arma; sense això
    # heretarien els d'HUM_M de la cascada i el zombi atacaria amb l'espasa a dues mans d'un humà
    if not any(guid.get(n) in wf[0][1] for n in SUBSETS):
        return {}
    pre = rig + '_Rig_'
    full = lambda s: s[1:] if s.startswith('@') else pre + s
    short = lambda n: n[len(pre):] if n.lower().startswith(pre.lower()) else '@' + n
    types = {}
    for slot in SUB_SLOTS:
        v = spec_slots.get(slot, 'cap')
        if v == 'cap':
            continue
        types[slot] = [(_types_of(wf, full(p)) or [None])[0] for p in v.split('+')]
    out = {}
    for name in SUBSETS:
        g = guid.get(name)
        if not g:
            continue
        row = {}
        for slot, ts in types.items():
            if not ts or ts[len(ts) // 2 if len(ts) == 3 else 0] is None:
                continue
            pieces = [resolve(wf, g, t) if t else None for t in ts]
            main = pieces[1] if len(ts) == 3 else pieces[0]
            if not main and slot.startswith('cast_'):
                # Els conjurs genèrics només són al subconjunt per defecte (''), que el joc fa servir amb qualsevol
                # arma, i no porten cap event SheathedOverride (els del bard sí): es llancen amb l'arma a la mà.
                # Es posa el clip de sempre perquè l'app (Token3D) no guardi l'arma en llançar.
                row[slot] = spec_slots[slot]
                continue
            if not main:
                continue
            if len(ts) == 3 and not all(pieces):
                pieces = [main]
            # també quan és el mateix clip que el per defecte: el subconjunt el té de debò, i l'app (Token3D.poseTakesWeapon)
            # només deixa l'arma a la mà amb els clips del subconjunt
            row[slot] = '+'.join(short(p) for p in pieces)
        if row:
            out[name] = row
    return out


def by_name(name):
    """json del recurs d'AnimationBank amb aquest nom (= nom del GR2 sense extensió), o None."""
    r = db().execute("SELECT json FROM res WHERE bank='AnimationBank' AND name=? COLLATE NOCASE", (name,)).fetchone()
    return json.loads(r[0]) if r else None


def impact_time(names):
    """Segon de l'impacte d'un clip encadenat (noms dels GR2 per ordre): l'event de text de tipus 8 («Cast»: el
    moment en què el joc aplica el cop o llança el conjur) del primer tros que en té, més la durada dels trossos
    d'abans. None si cap tros en té. [C] l'event; [I] que sigui l'instant de l'impacte (coincideix amb VFX_*_Hit)."""
    t = 0.0
    for n in names:
        d = by_name(n)
        if not d:
            return None
        for e in d.get('Events', []):
            if _s(e.get('TextKeyType')) == 8:
                return round(t + float(_s(e.get('Time')) or 0), 3)
        t += float(_s(d.get('Duration')) or 0)
    return None
