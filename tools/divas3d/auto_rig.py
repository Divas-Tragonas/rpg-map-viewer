"""Proposta automàtica de slots per a un esquelet (fase 9): python auto_rig.py <RIG> [--force] [--per-nom]

Des de la v6.54 els candidats són els clips que el joc assigna a la criatura (game_clips: AnimationWaterfall del
visual <RIG>_Base), no tots els fitxers que comencen pel prefix; --per-nom torna al comportament d'abans.

Llegeix els noms dels GR2 d'animació de l'esquelet (<RIG>_Rig_*) i tria per a cada slot el clip que
millor encaixa amb una llista de patrons per ordre de preferència (els noms de BG3 són iguals per a
tots els humanoides: postura 1HS/DFLT/BOW + categoria IDLE/LOCO/CMBT/REAC/DIE/STAT + acció). Els
atacs dels humanoides s'encadenen Antic+Attack+Recover quan hi són. Escriu WORK/sheets/rig_<RIG>_slots.json
(no el sobreescriu si ja existeix, llevat de --force). La proposta s'ha de mirar al full de contactes
(capture_models.mjs) abans de marcar res com a verificat."""
import json, os, re, sys
import bg3x
from divas3d_config import SHEETS

SKIP = ('_Additive', 'EMOT_', '_Head_', 'PM_', 'CC_', 'TPose', '_Face', 'Portrait', 'Dialog', '_ADD_', 'Lipsync',
        # plans de cinemàtica i d'escenes: el drac va acabar amb una «mort» que era SCENE_TUT_DragonFall (6,35 m enlaire)
        'SCENE_', 'CINE_', '_TUT_', 'KeyArt', '_END_')

# slot → patrons (regex sobre el nom curt sense prefix), de més a menys preferit
P = {
    'idle': [r'^(1HS_|DFLT_)?IDLE_Still_Peace_01$', r'^(1HS_|DFLT_)?IDLE_Still_Peace', r'IDLE_Still_Peace', r'IDLE_.*Peace.*(?<!Start)(?<!End)$', r'IDLE_Still', r'IDLE_'],
    'idle_combat': [r'^(1HS_|DFLT_)?IDLE_Still_Combat_01$', r'IDLE_Still_Combat', r'IDLE_.*Combat'],
    'walk': [r'^(1HS_|DFLT_)?LOCO_Walk_F_Peace_01$', r'LOCO_Walk_F_Peace', r'LOCO_Walk_F_Combat', r'LOCO_Walk_F', r'LOCO_Walk'],
    'run': [r'^(1HS_|DFLT_)?LOCO_Run_F_Peace_01$', r'LOCO_Run_F_Peace', r'LOCO_Run_F_Combat', r'LOCO_Run_F', r'LOCO_Run'],
    'extra_sprint': [r'^(1HS_|DFLT_)?LOCO_Sprint_F', r'LOCO_Sprint'],
    'attack_melee_1': [r'^1HS_CMBT_Melee_RHand_01_Attack$', r'^(DFLT_)?CMBT_Melee_RHand_01_Attack$', r'CMBT_Melee_RHand_01_Attack$', r'CMBT_Melee_.*_01_Attack$', r'CMBT_Melee_.*Attack$', r'CMBT_?Melee_RHand_01_Attack$', r'CMBT_Melee',
                       # criatures que només ataquen amb habilitats (el drac: Multiattack, MightySlam)
                       r'CMBT_Skill_Multiattack.*_Attack$', r'CMBT_Skill_(?!.*(Dash|Fly|Jump|Shove)).*(Slam|Bite|Claw|Slash|Swipe|Strike|Attack).*_Attack$'],
    'attack_melee_2': [r'^1HS_CMBT_Melee_RHand_01_Attack_HIGH$', r'CMBT_Melee_RHand_02_Attack$', r'CMBT_Melee_LHand_01_Attack$', r'CMBT_Melee_.*_02_Attack$', r'CMBT_Melee_.*Attack_HIGH$', r'CMBT_Skill_.*Slash.*Attack$', r'CMBT_Melee_.*Attack$'],
    'attack_melee_3': [r'^DFLT_CMBT_Skill_Shove_01_Attack$', r'CMBT_Skill_Shove_01_Attack$', r'CMBT_Melee_.*_03_Attack$', r'CMBT_Skill_.*_Attack$'],
    'attack_ranged': [r'^BOW_CMBT_Ranged_RHand_01_Attack$', r'^BOW_CMBT_Range_RHand_01_Attack$', r'^BOW_CMBT_Range_.*RHand_01_Attack$', r'CMBT_Ranged_RHand_01_Attack$', r'CMBT_Ranged_.*Attack$', r'CMBT_Ranged',
                      # al final: criatures sense arc que disparen amb una habilitat (el foc del drac)
                      r'CMBT_Skill_.*(Fireball|Breath|Bolt|Ray|Spit).*_Attack$'],
    'cast_short': [r'^DFLT_SPL_Somatic_ThrowHorizontal_01$', r'^DFLT_SPL_Somatic_Projectile_01_Cast$', r'SPL_Somatic_Projectile.*_Cast$', r'SPL_.*_Damage_01_Cast$', r'SPL_Somatic_Throw', r'SPL_Somatic_.*_01$', r'SPL_.*_01$', r'CMBT_Skill_.*Attack$', r'REAC_Magic_NonDamage'],
    'cast_long': [r'^DFLT_CMBT_Skill_Throw_01_Attack$', r'^DFLT_SPL_Somatic_Aoe_Rise_01_Cast$', r'SPL_Somatic_Aoe.*_Cast$', r'SPL_.*_Summon_01_Cast$', r'SPL_.*_01_Cast$', r'SPL_.*(Cast|Channel).*Loop', r'SPL_Verbal_.*_01$', r'SPL_.*_02$', r'CMBT_Skill_.*(Howl|Roar).*Attack$'],
    'hit': [r'^(1HS_|DFLT_)?REAC_Hit_F_Combat_01$', r'REAC_Hit_F_Combat', r'REAC_Hit_F', r'REAC_Hit_'],
    'hit_heavy': [r'^(1HS_|DFLT_)?REAC_Hit_B_Combat_01$', r'REAC_Hit_B', r'REAC_Hit_(L|R)', r'REAC_Hit_F_.*_02'],
    'dodge': [r'^(1HS_|DFLT_)?REAC_Dodge_F', r'REAC_Dodge'],
    'death': [r'^DFLT_DIE_Physical_Stationary_Front_01$', r'DIE_Physical_Stationary_Front', r'DIE_Physical_.*Front', r'DIE_Physical', r'DIE_(?!Generic_Deathpose)'],
    'knockdown': [r'^DFLT_STAT_Fallen_01_Peace_Start$', r'STAT_Fallen_.*Start', r'STAT_Fallen'],
    'prone_loop': [r'^DFLT_STAT_Fallen_01_Peace_Loop$', r'STAT_Fallen_.*Loop'],
    'get_up': [r'^DFLT_STAT_Fallen_01_Peace_End$', r'STAT_Fallen_.*End'],
    'stunned_loop': [r'STAT_Dazed_.*Loop', r'STAT_Stunned.*Loop', r'STAT_Paralyzed.*Loop'],
    'heal_receive': [r'REAC_Magic_NonDamage_Combat_01$', r'REAC_Magic_NonDamage', r'REAC_Magic'],
    'emote_ready': [r'^1HS_CMBT_Initiative_01$', r'CMBT_Initiative_01(_End)?$', r'CMBT_Initiative'],
    'emote_taunt': [r'DFLT_CUST_Cheering_02$', r'CUST_Cheering', r'CINE_React_(Barking|Roar|Howl)', r'CMBT_Skill_.*(Roar|Howl|Taunt).*Attack$', r'CUST_'],
    'emote_victory': [r'^1HS_CMBT_Victory_01$', r'CMBT_Victory_01(_End)?$', r'CMBT_Victory'],
    'extra_ko': [r'STAT_KO_.*Loop'],
    'extra_deathpose': [r'DIE_Generic_Deathpose'],
}
STANCE = ('1HS_', 'DFLT_', '')
# clips d'un personatge concret de la història (la mort de Myrnath, el ratpenat de l'Astarion, les tropes de
# Ketheric): mai per a un slot genèric, només als emotes
NAMED = re.compile(r'(Astarion|Ketheric|Myrnath|Shadowheart|Karlach|Laezel|Lae_zel|Gale|Wyll|Minthara|Halsin|Orin|'
                   r'Gortash|Raphael|Jaheira|Minsc|Volo|Withers|Kagha|Nere|Dror|Balthazar|Isobel|Aylin|Lorroakan|Thorm)', re.I)


MAIN = set()   # clips de la carpeta principal de l'esquelet (els d'altres carpetes sovint no conformen)


def rank(short):
    st = next((i for i, s in enumerate(STANCE) if short.startswith(s)), len(STANCE))
    return (0 if short in MAIN else 1, st, 0 if '_01' in short else 1, len(short), short)


def pick(shorts, pats, avoid=()):
    for pat in pats:
        c = sorted((s for s in shorts if re.search(pat, s) and s not in avoid), key=rank)
        if c:
            return c[0]
    return None


def chain(short, shorts):
    """Antic + Attack + Recover si les tres peces hi són (els humanoides les tenen per separat)."""
    m = re.match(r'(.*)_Attack(_HIGH)?$', short)
    if not m:
        return short
    hi = m.group(2) or ''
    antic, rec = m.group(1) + '_Antic', m.group(1) + '_Recover' + hi
    if rec not in shorts and hi:
        rec = m.group(1) + '_Recover'
    if antic in shorts and rec in shorts:
        return f'{antic}+{short}+{rec}'
    return short


UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')


def _vals(node, key=None, inside=False):
    """Tots els valors (string) d'un node LSJ; amb key, només els que pengen d'una clau que la conté."""
    if isinstance(node, dict):
        if 'type' in node and ('value' in node or 'handle' in node):
            if inside or key is None:
                yield node.get('value', node.get('handle'))
            return
        for k, v in node.items():
            yield from _vals(v, key, inside or (key is not None and key.lower() in k.lower()))
    elif isinstance(node, list):
        for x in node:
            yield from _vals(x, key, inside)


def game_clips(rig):
    """Clips que el joc fa servir de debò per a aquest esquelet (des. 2026, dades comprovades al PC):
    VisualBank <RIG>_Base → AnimationWaterfall (AnimationSets per ordre; el primer que té un tipus guanya) +
    AnimationSetOverrides → AnimationSetBank (subconjunts per arma, Animation[].Object = {MapKey: tipus, ID: recurs})
    → AnimationBank (SourceFile = GR2). Es descarten els conjunts de cinemàtica (CINE). Retorna
    {nom curt GR2 sense .gr2 → (ordre del conjunt, nom del conjunt)} o {} si no es troba la cadena."""
    import sqlite3
    from divas3d_config import INDEX
    db = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
    r = db.execute("SELECT json FROM res WHERE bank='VisualBank' AND name=?", (rig + '_Base',)).fetchone()
    if not r:
        return {}
    vis = json.loads(r[0])
    sets = [x for x in _vals(vis, 'AnimationWaterfall') if isinstance(x, str) and UUID.match(x)]
    sets += [x for x in _vals(vis, 'AnimationSetOverrides') if isinstance(x, str) and UUID.match(x) and x not in sets]
    out = {}
    for order, sid in enumerate(dict.fromkeys(sets)):
        row = db.execute("SELECT name, json FROM res WHERE bank='AnimationSetBank' AND id=?", (sid,)).fetchone()
        if not row or 'CINE' in (row[0] or '').upper():
            continue
        ids = {x for x in _vals(json.loads(row[1]), 'ID') if isinstance(x, str) and UUID.match(x)}
        for aid in ids:
            a = db.execute("SELECT name, json FROM res WHERE bank='AnimationBank' AND id=?", (aid,)).fetchone()
            if not a:
                continue
            src = next((x for x in _vals(json.loads(a[1]), 'SourceFile') if isinstance(x, str)), '') or ''
            name = os.path.basename(src)[:-4] if src.lower().endswith('.gr2') else a[0]
            if name and name not in out:
                out[name] = (order, row[0])
    return out


def locate(rig):
    pre = (rig + '_Rig_').lower()
    rows = bg3x.find('name LIKE ? AND path LIKE ?', (pre + '%', '%/_Anims/%'))
    if not rows:
        raise SystemExit(f'cap animació {rig}_Rig_*')
    dirs = {}
    for r in rows:
        d = r[1].rsplit('/', 1)[0]
        dirs[d] = dirs.get(d, 0) + 1
    adir = max(dirs, key=dirs.get)
    sk = bg3x.find('name=?', ((rig + '_Base.GR2').lower(),))
    if not sk:
        # p. ex. HOB_M: l'esquelet és HUM_MS_Base.GR2 a la carpeta de la criatura (…/Hobgoblins/_Male/)
        par = adir.rsplit('/', 1)[0]
        sk = [r for r in bg3x.find('name LIKE ? AND path LIKE ?', ('%_base.gr2', par + '/%'))
              if r[1].rsplit('/', 1)[0] == par and '_NKD_' not in r[1]]
    sk.sort(key=lambda r: ('Dev' in r[1], r[1].count('/')))
    shorts = sorted({os.path.basename(r[1])[len(pre):-4] for r in rows})
    MAIN.clear()
    MAIN.update(os.path.basename(r[1])[len(pre):-4] for r in rows if r[1].rsplit('/', 1)[0] == adir)
    return adir, sk[0][1] if sk else None, shorts


def propose(rig, by_name=False):
    adir, skel, shorts = locate(rig)
    shorts = [s for s in shorts if not any(w in s for w in SKIP)]
    pre = rig + '_Rig_'
    game = {} if by_name else game_clips(rig)
    font = 'noms dels fitxers'
    if game:
        # només els clips que el joc assigna a la criatura; els d'un altre esquelet de la cascada (p. ex. el goblin
        # cau a HUM_M_Base) entren com a «@<nom sencer>», que build_rig.py ja sap buscar i conformar
        # el prefix sense distingir majúscules: part dels fitxers de l'os mussol són «Owlbear_Rig_…» i els del
        # llim «Ooze_Rig_…» (abans no comptaven com a propis i guanyaven els de l'ós)
        own = {n[len(pre):].lower() for n in game if n.lower().startswith(pre.lower())}
        others = {}
        for n in sorted(game, key=lambda n: game[n][0]):   # ordre de la cascada: el primer conjunt mana
            if not n.lower().startswith(pre.lower()) and '_Rig_' in n:
                others.setdefault(n.split('_Rig_', 1)[1], '@' + n)
        kept = [x for x in shorts if x.lower() in own]
        # els clips de zombi només per a zombis: l'elf queia «com un zombi» perquè ZOM_HUM_M és a la seva cascada
        alias = {k: v for k, v in others.items() if k.lower() not in own and not any(w in k for w in SKIP)
                 and (rig.startswith('ZOM') or not v.startswith('@ZOM_'))}
        font = f'AnimationWaterfall de {rig}_Base ({len(kept)} clips propis, {len(alias)} d\'altres esquelets)'
        # Primer els clips propis; els d'un altre esquelet de la cascada (HUM_M per al goblin, l'elf…) només
        # quan la criatura no en té cap que encaixi (abans guanyaven per ordre de patró i l'elf moria com un zombi)
        pools = [kept, list(alias)]
    else:
        alias = {}
        pools = [shorts]
    all_shorts = shorts
    slots, used = {}, set()
    for slot in ['idle', 'idle_combat', 'walk', 'run', 'attack_melee_1', 'attack_melee_2', 'attack_melee_3',
                 'attack_ranged', 'cast_short', 'cast_long', 'hit', 'hit_heavy', 'dodge', 'death', 'knockdown',
                 'prone_loop', 'get_up', 'stunned_loop', 'heal_receive', 'emote_ready', 'emote_taunt',
                 'emote_victory', 'extra_sprint', 'extra_ko', 'extra_deathpose']:
        avoid = set(used) if slot.startswith('attack_melee') or slot in ('hit_heavy', 'cast_long') else set()
        s, pool = None, None
        for i, pl in enumerate(pools):
            # un arc d'humà per a un zombi o un gul no: als morts vivents, l'atac a distància només si és seu
            if i > 0 and slot == 'attack_ranged' and rig.startswith(('ZOM_', 'GHOUL', 'SKEL')):
                continue
            # gestos personalitzats (CUST_: la mort de Myrnath, el descans llarg) només als emotes
            cand = pl if slot.startswith('emote') else [x for x in pl if 'CUST_' not in x and not NAMED.search(x)]
            s = pick(cand, P[slot], avoid)
            if s:
                pool = pl
                break
        if not s and game:
            # cap clip de la cascada encaixa: com abans, pel nom entre tots els fitxers de l'esquelet
            s, pool = pick(all_shorts, P[slot], avoid), all_shorts
        if s and slot.startswith(('attack_', 'cast_long')):
            used.add(s)
            s = chain(s, pool)   # Antic/Recover del mateix esquelet que l'Attack
        elif s and slot == 'hit':
            used.add(s)
        slots[slot] = '+'.join(alias.get(x, x) for x in s.split('+')) if s else 'cap'
    slots['talk'] = 'cap'
    anim_dir = adir.split('Characters/', 1)[-1]
    return {'rig': rig, 'anim_dir': anim_dir, 'prefix': rig + '_Rig_', 'skeleton_gr2': skel,
            'notes': f'proposta automàtica (auto_rig.py, font: {font}); cal passar verify/verify_all.mjs',
            'font_clips': font, 'n_clips': len(shorts), 'slots': slots}


if __name__ == '__main__':
    rig = sys.argv[1]
    dst = os.path.join(SHEETS, f'rig_{rig}_slots.json')
    spec = propose(rig, by_name='--per-nom' in sys.argv)
    if '--fallback' in sys.argv:
        # slots buits → clips d'un altre esquelet compatible (p. ex. ELF_M agafa les reaccions de HUM_M)
        other = sys.argv[sys.argv.index('--fallback') + 1]
        fb = propose(other)
        for k, v in spec['slots'].items():
            if v == 'cap' and fb['slots'].get(k, 'cap') != 'cap':
                spec['slots'][k] = '+'.join('@' + fb['prefix'] + x for x in fb['slots'][k].split('+'))
        spec['notes'] += f'; slots buits omplerts amb {other} (@)'
    if os.path.exists(dst) and '--force' in sys.argv:
        # un slot que el full ja té i la proposta deixa buit es conserva (el drac no té LOCO_Walk: el seu full fet a
        # mà fa servir el vol en lloc de caminar)
        old = json.load(open(dst, encoding='utf-8')).get('slots', {})
        for k, v in old.items():
            if spec['slots'].get(k, 'cap') == 'cap' and v != 'cap':
                spec['slots'][k] = v
                print('conservo', k, v)
    if os.path.exists(dst) and '--force' not in sys.argv:
        print('ja existeix (no el toco):', dst)
    else:
        json.dump(spec, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print(json.dumps(spec, ensure_ascii=False, indent=1))
