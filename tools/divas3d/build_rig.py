"""Llibreria d'animacions d'un esquelet: python build_rig.py <RIG>
Llegeix WORK/sheets/rig_<RIG>_slots.json (slot → nom curt del GR2, o «cap»), extreu i converteix cada
clip amb Divine (conform a l'esquelet base), en fa la llibreria amb build_anims.mjs i escriu el resum
a WORK/sheets/anims_<RIG>.json (durada, velocitat nativa, os d'arrel). Afegeix també a la llibreria
tots els altres clips de cos sencer de l'esquelet («Més animacions») si es passa --all."""
import hashlib, json, os, shutil, subprocess, sys
import bg3x
from divas3d_config import BUILD, ASSETS, SHEETS

HERE = os.path.dirname(os.path.abspath(__file__))
IN_PLACE = {'walk', 'run', 'extra_sprint'}
SKIP_WORDS = ('_Additive', 'EMOT_', '_Head_', 'PM_', 'CC_Portrait', 'TPose')


def find_clip(spec, short):
    name = (spec['prefix'] + short + '.gr2').lower()
    r = bg3x.find('name=? AND path LIKE ?', (name, f"%{spec['anim_dir']}%"))
    if not r:
        r = bg3x.find('name=?', (name,))
    r.sort(key=lambda x: ('Dev' in x[1], 'GustavX' in x[1]))
    return r[0][1] if r else None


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
                    errors.append((slot, str(e).splitlines()[0][:200]))
                    outs = None
                    break
            outs.append(out)
        if not outs:
            continue
        clips.append({'clip': slot, 'glb': outs if len(outs) > 1 else outs[0], 'inPlace': slot in IN_PLACE,
                      'src': '+'.join(ps)})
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
    res = {'rig': rig, 'hi': dst, 'lo': dst, 'clips': summary, 'errors': errors,
           'slots': {k: (k if v != 'cap' and k in paths else 'cap') for k, v in spec['slots'].items()}}
    json.dump(res, open(os.path.join(SHEETS, f'anims_{rig}.json'), 'w', encoding='utf-8'), indent=1)
    print(json.dumps({k: res[k] for k in ('rig', 'hi', 'errors')}), len(summary), 'clips')
    for s in summary:
        if not s['clip'].startswith('x:'):
            print(' ', s)
    return res


if __name__ == '__main__':
    build(sys.argv[1], '--all' in sys.argv)
