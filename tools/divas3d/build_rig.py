"""Llibreria d'animacions d'un esquelet: python build_rig.py <RIG>
Llegeix WORK/sheets/rig_<RIG>_slots.json (slot → nom curt del GR2, o «cap»), extreu i converteix cada
clip amb Divine (conform a l'esquelet base), en llegeix les corbes de Granny amb gr2info (C#, LSLib), en fa
la llibreria amb build_anims.mjs (claus = la corba mostrejada a 60 Hz, vegeu grannyCurve.mjs) i escriu el resum
a WORK/sheets/anims_<RIG>.json (durada, velocitat nativa, os d'arrel). Afegeix també a la llibreria
tots els altres clips de cos sencer de l'esquelet («Més animacions») si es passa --all."""
import re, hashlib, json, os, shutil, subprocess, sys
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


def gr2info(gr2s, work):
    """Corbes de cada GR2 llegides amb LSLib (gr2info/, C#): `Animation.Duration` i, per os, grau, knots i
    controls. L'export a glTF de LSLib escriu els punts de control de la B-spline com si fossin claus i no
    porta la durada; build_anims.mjs en refà la corba (grannyCurve.mjs). Retorna {gr2: json}. Es desa a
    <nom>.gr2info.json de la carpeta del rig."""
    if not os.path.exists(GR2INFO):
        dotnet = os.path.join(TOOLS, 'dotnet', 'dotnet.exe')
        r = subprocess.run([dotnet if os.path.exists(dotnet) else 'dotnet', 'build', os.path.join(HERE, 'gr2info'), '-c', 'Release',
                            f'-p:LSLIB_DIR={os.path.dirname(bg3x.DIVINE)}'], capture_output=True, text=True)
        if r.returncode or not os.path.exists(GR2INFO):
            raise RuntimeError('no s\'ha pogut compilar gr2info: ' + r.stdout[-800:])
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
                    # Tercer intent: si l'únic que falla és un os d'efectes o un Dummy (els walk/run 1HS de HUM_F porten
                    # Dummy_HornFX), es converteix sense conform; build_anims.mjs lliga les pistes pel nom de l'os i
                    # descarta les dels ossos que l'esquelet no té (v6.63; abans la humana perdia caminar i córrer)
                    bad = re.search(r"bone '([^']+)' that cannot be found", str(e))
                    if not ok and bad and re.search(r'^Dummy_|FX', bad.group(1)):
                        try:
                            bg3x.run(['-a', 'convert-model', '-s', bg3x.local(p), '-d', out])
                            errors.append((slot, f'sense conform (os {bad.group(1)} descartat)'))
                            ok = True
                        except RuntimeError:
                            pass
                    if not ok:
                        errors.append((slot, str(e).splitlines()[1][:160] if len(str(e).splitlines()) > 1 else str(e)[:160]))
                        outs = None
                        break
            outs.append(out)
        if not outs:
            continue
        c = {'clip': slot, 'glb': outs if len(outs) > 1 else outs[0], 'inPlace': slot in IN_PLACE, 'src': '+'.join(ps)}
        # Corbes de Granny de cada tros (mateix ordre que glb) i, per als bucles, la durada de BG3
        info = gr2info(ps, work)
        if len(info) == len(ps):
            c['gr2info'] = [info[p] for p in ps] if len(ps) > 1 else info[ps[0]]
            if slot in LOOP and len(ps) == 1:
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
    for s in summary:
        s['src'] = src_of.get(s['clip'])
    # corbes: 'mostres' = les claus són la corba de Granny mostrejada (build_anims.mjs + grannyCurve.mjs), no
    # els punts de control de LSLib. El catàleg el passa a l'app (loader.ts avisa si una llibreria no el porta).
    res = {'rig': rig, 'hi': dst, 'lo': dst, 'corbes': 'mostres', 'clips': summary, 'errors': errors,
           'slots': {k: (k if v != 'cap' and k in paths else 'cap') for k, v in spec['slots'].items()}}
    json.dump(res, open(os.path.join(SHEETS, f'anims_{rig}.json'), 'w', encoding='utf-8'), indent=1)
    print(json.dumps({k: res[k] for k in ('rig', 'hi', 'errors')}), len(summary), 'clips')
    for s in summary:
        if not s['clip'].startswith('x:'):
            print(' ', s)
    return res


if __name__ == '__main__':
    build(sys.argv[1], '--all' in sys.argv)
