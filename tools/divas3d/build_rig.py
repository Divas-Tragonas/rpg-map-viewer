"""Llibreria d'animacions d'un esquelet: python build_rig.py <RIG>
Llegeix WORK/sheets/rig_<RIG>_slots.json (slot → nom curt del GR2, o «cap»), extreu i converteix cada
clip amb Divine (conform a l'esquelet base), en llegeix les corbes de Granny amb gr2info (C#, LSLib), en fa
la llibreria amb build_anims.mjs (claus = la corba mostrejada a 60 Hz, vegeu grannyCurve.mjs) i escriu el resum
a WORK/sheets/anims_<RIG>.json (durada, velocitat nativa, os d'arrel). Afegeix també a la llibreria
tots els altres clips de cos sencer de l'esquelet («Més animacions») si es passa --all."""
import fnmatch, re, hashlib, json, os, shutil, subprocess, sys
import bg3x
from divas3d_config import BUILD, ASSETS, SHEETS, TOOLS

HERE = os.path.dirname(os.path.abspath(__file__))
IN_PLACE = {'walk', 'run', 'extra_sprint'}
# Bucles: el mateix que LOOP_SLOTS de src/lib/three/loopSeam.mjs (+ l'esprint)
LOOP = {'idle', 'idle_combat', 'walk', 'run', 'prone_loop', 'stunned_loop', 'extra_sprint'}
SKIP_WORDS = ('_Additive', 'EMOT_', '_Head_', 'PM_', 'CC_Portrait', 'TPose')


def find_clip(spec, short):
    # «@HUM_M_Rig_…»: clip d'un altre esquelet amb els mateixos noms d'ossos (els elfs mascles no tenen
    # reaccions pròpies i fan servir les humanes); el conform l'adapta a les proporcions d'aquest esquelet
    name = (short[1:] if short.startswith('@') else spec['prefix'] + short).lower() + '.gr2'
    r = bg3x.find('name=? AND path LIKE ?', (name, f"%{spec['anim_dir']}%"))
    if not r:
        r = bg3x.find('name=?', (name,))
    r.sort(key=lambda x: ('Dev' in x[1], 'GustavX' in x[1]))
    return r[0][1] if r else None


GR2INFO = os.path.join(os.path.dirname(bg3x.DIVINE), 'gr2info.exe')


def gr2info_build():
    """Compila gr2info (gr2info/, C#) si no hi és o si el codi és més nou que l'executable (p. ex. el mode --strip)."""
    src = os.path.join(HERE, 'gr2info', 'Program.cs')
    if os.path.exists(GR2INFO) and os.path.getmtime(GR2INFO) >= os.path.getmtime(src):
        return
    dotnet = os.path.join(TOOLS, 'dotnet', 'dotnet.exe')
    r = subprocess.run([dotnet if os.path.exists(dotnet) else 'dotnet', 'build', os.path.join(HERE, 'gr2info'), '-c', 'Release',
                        f'-p:LSLIB_DIR={os.path.dirname(bg3x.DIVINE)}'], capture_output=True, text=True)
    if r.returncode or not os.path.exists(GR2INFO):
        raise RuntimeError('no s\'ha pogut compilar gr2info: ' + r.stdout[-800:])


def strip_conform(src, out, skel, first_err, work, extra=None):
    """Conform d'un clip que porta pistes d'ossos d'efectes o Dummy que l'esquelet base no té (els walk/run 1HS de
    HUM_F porten Dummy_HornFX): `gr2info --strip` en treu les pistes a una còpia (<rig>/_strip/) i el conform es
    fa sobre la còpia; si en surt un altre os d'aquesta mena, també es treu (fins a 8). Retorna la llista d'ossos
    tretos, o None si l'error no és d'aquesta mena o el conform continua fallant. `extra` (full de slots, `strip_ossos`):
    una regex d'altres ossos que es poden treure (la rata: orelles, nas i puntes dels dits, que RAT_Base no té; v7.65)."""
    gr2info_build()
    bones, err = [], first_err
    tmp = os.path.join(work, '_strip', os.path.basename(src))
    os.makedirs(os.path.dirname(tmp), exist_ok=True)
    for _ in range(16 if extra else 8):
        bad = re.search(r"bone '([^']+)' that cannot be found", err)
        if not bad or not (re.search(r'^Dummy_|FX', bad.group(1)) or (extra and re.search(extra, bad.group(1)))) or bad.group(1) in bones:
            return None
        bones.append(bad.group(1))
        rx = '^(' + '|'.join(re.escape(b) for b in bones) + ')$'
        r = subprocess.run([GR2INFO, '--strip', src, tmp, rx], capture_output=True, text=True, encoding='utf-8', errors='replace')
        if r.returncode:
            print('  gr2info --strip:', (r.stderr or r.stdout)[-400:])
            return None
        try:
            bg3x.run(['-a', 'convert-model', '-s', tmp, '-d', out, '-e', 'conform', '--conform-path', skel])
            return bones
        except RuntimeError as e:
            err = str(e)
    return None


def gr2info(gr2s, work):
    """Corbes de cada GR2 llegides amb LSLib (gr2info/, C#): `Animation.Duration` i, per os, grau, knots i
    controls. L'export a glTF de LSLib escriu els punts de control de la B-spline com si fossin claus i no
    porta la durada; build_anims.mjs en refà la corba (grannyCurve.mjs). Retorna {gr2: json}. Es desa a
    <nom>.gr2info.json de la carpeta del rig."""
    gr2info_build()
    out = {g: os.path.join(work, os.path.basename(g)[:-4] + '.gr2info.json') for g in gr2s}
    todo = [g for g in gr2s if not os.path.exists(out[g])]
    if todo:
        lst = os.path.join(work, 'gr2info.txt')
        with open(lst, 'w', encoding='utf-8') as f:
            for g in todo:
                f.write(bg3x.local(g) + '\t' + out[g] + '\n')
        r = subprocess.run([GR2INFO, '--batch', lst], capture_output=True, text=True, encoding='utf-8', errors='replace')
        if r.returncode:
            print('  gr2info:', (r.stderr or r.stdout)[-600:])
    return {g: out[g] for g in gr2s if os.path.exists(out[g])}


def conform_alts(spec):
    """Malles (GR2) dels models que fan servir l'esquelet d'aquest rig (plans de build/plans) + spec['conform_alt']."""
    if '_alts' not in spec:
        alts = list(spec.get('conform_alt', []))
        for f in sorted(os.listdir(os.path.join(BUILD, 'plans'))):
            if f.endswith('.json') and not f.endswith('.tex.json'):
                try:
                    pl = json.load(open(os.path.join(BUILD, 'plans', f), encoding='utf-8'))
                except ValueError:
                    continue
                if (pl.get('skeleton') or {}).get('gr2', '').lower() == spec['skeleton_gr2'].lower():
                    alts += [x['gr2'] for x in pl.get('parts', []) if x.get('gr2')]
        spec['_alts'] = list(dict.fromkeys(alts))
        bg3x.extract(spec['_alts'])
    return spec['_alts']


def build(rig, all_clips=False):
    spec = json.load(open(os.path.join(SHEETS, f'rig_{rig}_slots.json'), encoding='utf-8'))
    work = os.path.join(BUILD, 'anims', rig)
    os.makedirs(work, exist_ok=True)
    bg3x.extract([spec['skeleton_gr2']])
    skel = os.path.join(work, 'skeleton.glb')
    if not os.path.exists(skel):
        bg3x.run(['-a', 'convert-model', '-s', bg3x.local(spec['skeleton_gr2']), '-d', skel])
    jobs = [(slot, short) for slot, short in spec['slots'].items() if short != 'cap']
    # Subconjunts per arma (animsets.subset_slots, docs/3d-bg3-motor.md §6): «<Subconjunt>:<slot>» quan el joc
    # dona un altre clip per a aquella arma. Un mateix clip de diversos subconjunts es construeix un sol cop.
    import animsets
    subsets, by_clip = {}, {s: k for k, s in jobs}
    for sub, row in ({} if spec.get('sense_subconjunts') else animsets.subset_slots(rig, spec['slots'])).items():
        for slot, short in row.items():
            if short not in by_clip:
                by_clip[short] = f'{sub}:{slot}'
                jobs.append((by_clip[short], short))
            subsets.setdefault(sub, {})[slot] = by_clip[short]
    # Conjurs del joc (build_spells.py → WORK/sheets/spells-map.json): tipus de màgia de l'app → clips de preparar,
    # llançar i recuperar d'aquest rig, amb el nom «<tipus>:<fase>» (o el del clip que ja hi és, si és el mateix).
    spells, sp_path = {}, os.path.join(SHEETS, 'spells-map.json')
    if os.path.exists(sp_path) and not spec.get('sense_conjurs'):
        for tipus, row in (json.load(open(sp_path, encoding='utf-8')).get('rigs', {}).get(rig) or {}).items():
            e = {}
            for fase in ('preparar', 'llancar', 'recuperar'):
                short = row.get(fase)
                if not short:
                    continue
                if short not in by_clip:
                    by_clip[short] = f'{tipus}:{fase}'
                    jobs.append((by_clip[short], short))
                e[fase] = by_clip[short]
            if e.get('llancar'):
                if isinstance(row.get('impacte_t'), (int, float)):
                    e['impacte_t'] = row['impacte_t']
                spells[tipus] = e
    if all_clips:
        used = {s for _, s in jobs}
        for r in bg3x.find('name LIKE ? AND path LIKE ?', (spec['prefix'].lower() + '%', f"%{spec['anim_dir']}%")):
            short = os.path.basename(r[1])[len(spec['prefix']):-4]
            if short not in used and not any(w in short for w in SKIP_WORDS):
                jobs.append(('x:' + short, short)); used.add(short)
    # «A+B+C»: seqüència de trossos que build_anims.mjs encadena (atacs dels humanoides: Antic+Attack+Recover)
    paths = {}
    for slot, short in jobs:
        ps = [find_clip(spec, s) for s in short.split('+')]
        if all(ps):
            paths[slot] = ps
        else:
            print('FALTA', slot, short)
    bg3x.extract(list({p for ps in paths.values() for p in ps}))
    clips, errors = [], []
    for slot, ps in paths.items():
        outs = []
        for p in ps:
            out = os.path.join(work, os.path.basename(p)[:-4] + '.glb')
            if not os.path.exists(out):
                try:
                    bg3x.run(['-a', 'convert-model', '-s', bg3x.local(p), '-d', out, '-e', 'conform',
                              '--conform-path', bg3x.local(spec['skeleton_gr2'])])
                except RuntimeError as e:
                    # Els conjurs dels humanoides porten pistes d'ossos d'efectes (Dummy_HornFX…) que
                    # l'esquelet base no té i el conform falla: sense conform, build_anims.mjs les
                    # lliga pel nom de l'os i descarta les que no hi són.
                    # Segon intent: conform contra les malles dels models d'aquest esquelet, que porten els
                    # ossos extra (orelles de la rata, Dummy_EyeFX de l'ós…) que l'esquelet base no té.
                    ok = False
                    for alt in conform_alts(spec):
                        try:
                            bg3x.run(['-a', 'convert-model', '-s', bg3x.local(p), '-d', out, '-e', 'conform',
                                      '--conform-path', bg3x.local(alt)])
                            errors.append((slot, 'conform amb ' + os.path.basename(alt)))
                            ok = True
                            break
                        except RuntimeError:
                            continue
                    # Tercer intent: si el que falla és un os d'efectes o un Dummy (els walk/run 1HS de HUM_F porten
                    # Dummy_HornFX), se'n treu la pista amb `gr2info --strip` a una còpia i el conform es fa sobre la
                    # còpia (convertir sense conform no funciona: Divine no exporta animacions sense esquelet).
                    if not ok:
                        tret = strip_conform(bg3x.local(p), out, bg3x.local(spec['skeleton_gr2']), str(e), work, spec.get('strip_ossos'))
                        if tret:
                            errors.append((slot, f"conform sense les pistes de {', '.join(tret)}"))
                            ok = True
                    if not ok:
                        errors.append((slot, str(e).splitlines()[1][:160] if len(str(e).splitlines()) > 1 else str(e)[:160]))
                        outs = None
                        break
            outs.append(out)
        if not outs:
            continue
        base = slot.split(':')[-1] if not slot.startswith('x:') else slot   # «Sword2H:walk» → walk
        c = {'clip': slot, 'glb': outs if len(outs) > 1 else outs[0], 'inPlace': base in IN_PLACE, 'src': '+'.join(ps)}
        # Clips d'un altre esquelet («@…») de proporcions diferents (spec 'escala_estrangers', p. ex. GOB_CHD amb els
        # de combat del GOB_M): build_anims.mjs hi posa les llargades d'os d'aquest esquelet i escala l'arrel
        if spec.get('escala_estrangers') and not any(os.path.basename(p).lower().startswith(spec['prefix'].lower()) for p in ps):
            c['estranger'], c['escala'] = True, spec['escala_estrangers']
        # Retoc a mà d'ossos (spec 'retoc_ossos': {"slots": [patrons fnmatch del slot; els subconjunts són «Bow:idle»…],
        # "ossos": {os: [x,y,z,w]}}): build_anims.mjs multiplica la rotació d'aquests ossos per la correcció (en l'espai
        # local de l'os). Per al polze del goblin_melee, que al clip del joc penja per sota de l'empunyadura. Traient la
        # clau del full i refent el rig torna al del joc.
        ro = spec.get('retoc_ossos')
        if ro and any(fnmatch.fnmatch(slot, pat) for pat in ro.get('slots', [])):
            c['retoc'] = ro['ossos']
        # Corbes de Granny de cada tros (mateix ordre que glb) i, per als bucles, la durada de BG3
        info = gr2info(ps, work)
        if len(info) == len(ps):
            c['gr2info'] = [info[p] for p in ps] if len(ps) > 1 else info[ps[0]]
            if base in LOOP and len(ps) == 1:
                c['period'] = json.load(open(info[ps[0]], encoding='utf-8')).get('duration')
        else:
            errors.append((slot, 'sense gr2info: claus de LSLib tal qual (polígon de control)'))
        clips.append(c)
    sp = os.path.join(work, 'spec.json')
    raw = os.path.join(work, f'{rig}.raw.glb')
    json.dump({'rig': rig, 'skeleton': skel, 'out': raw, 'clips': clips}, open(sp, 'w'), indent=1)
    r = subprocess.run(['node', os.path.join(HERE, 'build_anims.mjs'), sp], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-1500:])
    summary = json.loads(r.stdout.strip().splitlines()[-1])
    opt = os.path.join(work, f'{rig}.opt.glb')
    r = subprocess.run(['node', os.path.join(HERE, 'gltf_post.mjs'), raw, opt, '--anim'], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-1500:])
    # Comprovació automàtica dels bucles: cap idle/walk… pot saltar en fer la volta (check_loops.mjs).
    r = subprocess.run(['node', os.path.join(HERE, 'check_loops.mjs'), opt, '--strict'], capture_output=True, text=True)
    print(r.stdout.strip())
    if r.returncode:
        errors.append(('bucles', 'algun bucle salta: ' + ' | '.join(l for l in r.stdout.splitlines() if 'SALTA' in l or 'salta' in l)[:300]))
    h = hashlib.sha1(open(opt, 'rb').read()).hexdigest()[:6]
    os.makedirs(os.path.join(ASSETS, 'anims'), exist_ok=True)
    for old in os.listdir(os.path.join(ASSETS, 'anims')):
        if old.startswith(rig + '.'):
            os.remove(os.path.join(ASSETS, 'anims', old))
    dst = f'anims/{rig}.{h}.glb'
    shutil.copy(opt, os.path.join(ASSETS, dst))
    src_of = {c['clip']: c['src'] for c in clips}
    built = set(src_of)   # `paths` també té els slots que no s'han pogut convertir: només val el que s'ha construït
    for s in summary:
        s['src'] = src_of.get(s['clip'])
        # instant de l'impacte segons el joc (event de text «Cast» del recurs d'animació), per als atacs i conjurs
        if s['src'] and s['clip'].split(':')[-1].startswith(('attack_', 'cast_')):
            t = animsets.impact_time([os.path.basename(x)[:-4] for x in s['src'].split('+')])
            if t is not None:
                s['impacte_bg3'] = t
    # corbes: 'mostres' = les claus són la corba de Granny mostrejada (build_anims.mjs + grannyCurve.mjs), no
    # els punts de control de LSLib. El catàleg el passa a l'app (loader.ts avisa si una llibreria no el porta).
    res = {'rig': rig, 'hi': dst, 'lo': dst, 'corbes': 'mostres', 'clips': summary, 'errors': errors,
           'slots': {k: (k if v != 'cap' and k in built else 'cap') for k, v in spec['slots'].items()},
           # subconjunt de l'arma → slot → clip de la llibreria (només els que s'han pogut construir)
           'subconjunts': {sub: {sl: c for sl, c in row.items() if c in built} for sub, row in subsets.items()},
           # tipus de màgia → {preparar?, llancar, recuperar?, impacte_t?} (només si el clip de llançar s'ha construït)
           'conjurs': {t: {k: v for k, v in e.items() if k == 'impacte_t' or v in built} for t, e in spells.items()
                       if e['llancar'] in built}}
    json.dump(res, open(os.path.join(SHEETS, f'anims_{rig}.json'), 'w', encoding='utf-8'), indent=1)
    print(json.dumps({k: res[k] for k in ('rig', 'hi', 'errors')}), len(summary), 'clips')
    for s in summary:
        if not s['clip'].startswith('x:') and ':' not in s['clip']:
            print(' ', s)
    return res


if __name__ == '__main__':
    build(sys.argv[1], '--all' in sys.argv)
