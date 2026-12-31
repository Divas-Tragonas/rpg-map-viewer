"""Construeix un model a partir del seu pla (resolve.py):
  python build_model.py <id> [--q <uuid|nom>] [--lod 0]
1. resolve (si no hi ha pla) → 2. textures → 3. GR2 → GLB (Divine) → 4. Blender assemble →
5. gltf-transform: assets3d/models/<id>.<hash>.hi.glb i .lo.glb"""
import hashlib, json, os, re, shutil, subprocess, sys
import bg3x, dae_dups, resolve, prepare_textures
from divas3d_config import BUILD, ASSETS, BLENDER, DIVINE

HERE = os.path.dirname(os.path.abspath(__file__))
GLTF = ['node', os.path.join(HERE, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js')]
GR2_OPTS = []   # matriu de proves 2026-12-19: cap opció canvia el GLB del llop; per defecte, sense opcions


def gr2_glb(gr2, out):
    """Escala de recanvi: A = Divine directe a GLB; B = Divine a DAE (l'importa Blender 4.5)."""
    if os.path.exists(out):
        return out
    return _nodup(_gr2_dae(gr2, out))


def _nodup(dae):
    """DAE sense cares repetides (dae_dups.py): Blender en descarta una de cada parella i la roba de dues capes
    quedava foradada (la túnica del sectari)."""
    if not dae.endswith('.dae'):
        return dae
    fixed = dae[:-4] + '.nodup.dae'
    if not os.path.exists(fixed) or os.path.getmtime(fixed) < os.path.getmtime(dae):
        rep = dae_dups.fix(dae, fixed)
        if rep:
            print('DAE amb cares repetides separades:', os.path.basename(dae), rep)
    return fixed


def _gr2_dae(gr2, out):
    dae = out[:-4] + '.dae'
    if os.path.exists(out):
        return out
    if os.path.exists(dae):
        return dae
    os.makedirs(os.path.dirname(out), exist_ok=True)
    try:
        bg3x.run(['-a', 'convert-model', '-s', bg3x.local(gr2), '-d', out] + GR2_OPTS)
        return out
    except RuntimeError as e:
        print('GLB directe falla (recanvi B, DAE):', os.path.basename(gr2), str(e).splitlines()[0][:160])
        if os.path.exists(out):
            os.remove(out)
        bg3x.run(['-a', 'convert-model', '-s', bg3x.local(gr2), '-d', dae])
        return dae


def optimize(src, dst, size, extra=()):
    cmd = ['node', os.path.join(HERE, 'gltf_post.mjs'), src, dst, '--size', str(size)] + list(extra)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])


def build(mid, q=None):
    plan_path = os.path.join(BUILD, 'plans', f'{mid}.json')
    if q or not os.path.exists(plan_path):
        p = resolve.plan(q or mid, mid)
        os.makedirs(os.path.dirname(plan_path), exist_ok=True)
        json.dump(p, open(plan_path, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    tex_path = prepare_textures.prepare(plan_path)
    plan = json.load(open(tex_path, encoding='utf-8'))
    work = os.path.join(BUILD, 'models', mid)
    os.makedirs(work, exist_ok=True)
    gr2s = [plan['skeleton']['gr2']] + [p['gr2'] for p in plan['parts']]
    bg3x.extract([g for g in gr2s if g])
    # gr2_glb no refà un GLB que ja hi és: si el model canvia d'esquelet (p. ex. el Gota, de goblin adult GOB_M a
    # nen GOB_CHD), el skeleton.glb de l'anterior quedava i les peces es reajustaven (retarget) a l'esquelet vell
    sk_glb, sk_src = os.path.join(work, 'skeleton.glb'), os.path.join(work, 'skeleton.src')
    if not os.path.exists(sk_src) or open(sk_src, encoding='utf-8').read() != plan['skeleton']['gr2']:
        for f in (sk_glb, sk_glb[:-4] + '.dae'):
            if os.path.exists(f):
                os.remove(f)
    skel = gr2_glb(plan['skeleton']['gr2'], sk_glb)
    open(sk_src, 'w', encoding='utf-8').write(plan['skeleton']['gr2'])
    parts = []
    for p in plan['parts']:
        glb = gr2_glb(p['gr2'], os.path.join(work, os.path.basename(p['gr2'])[:-4] + '.glb'))
        objs = {}
        proxies = set(p.get('cloth_proxies') or [])
        for o in p['objects']:
            if o['lod'] == 0 and o['object'] not in proxies:
                objs[o['object'].split('.')[1]] = o['material']
        naked = p.get('slot') == 'NakedBody' or '_NKD_Body' in os.path.basename(p['gr2'])
        parts.append({'glb': glb, 'objects': objs, 'naked_body': naked})
        # compose «escala_peces»: {nom de la peça: [escala, pivot]} (assemble.py; p. ex. la boina del Gota)
        ep = ((plan.get('compose') or {}).get('escala_peces') or {}).get(os.path.basename(p['gr2'])[:-4])
        if ep:
            parts[-1]['escala'], parts[-1]['pivot'] = (ep, 0.3) if isinstance(ep, (int, float)) else ep
    # roba simulada (v6.71): assemble.py reparteix els pesos dels vèrtexs simulats de les malles visibles
    # (pas «roba»); les malles de simulació ja no hi són (cloth_proxies)
    for pp, p in zip(parts, plan['parts']):
        c = p.get('cloth')
        if c:
            pp['cloth'] = {'render': [r.split('.')[1] for r in c['render'] if '.' in r]}
    # BG3 no pinta les parts del cos nu que l'equip tapa: cada peça diu quines (VertexColorMaskSlots)
    # (només l'equip: algun cos nu, com el del mitjà, porta la seva pròpia llista i s'amagava els braços)
    hide = sorted({s for pp, p in zip(parts, plan['parts']) if not pp['naked_body']
                   for s in p.get('mask_slots') or []})
    out = {}
    for q_, dec in (('hi', 1.0), ('lo', 0.5)):
        cfg = {'skeleton': skel, 'skeleton_name': plan['skeleton'].get('name') or '',
               'parts': parts, 'materials': plan['materials'], 'decimate': dec, 'hide_body_slots': hide,
               # compose «subdivisio»: false per no subdividir el cap (al cap de nen del Gota pinçava les comissures)
               'subdivisio': (plan.get('compose') or {}).get('subdivisio', True),
               # compose «ulleres»: muntura rodona feta a mà (el joc no en té), enganxada a l'os del cap
               'ulleres': (plan.get('compose') or {}).get('ulleres'),
               # compose «sense_bigoti»: buida el bigoti d'una barba (assemble.py, cut_moustache)
               'sense_bigoti': (plan.get('compose') or {}).get('sense_bigoti'),
               # compose «barba_fosca»: pell més fosca sota la barba (assemble.beard_darken), 0,16 o false
               'barba_fosca': (plan.get('compose') or {}).get('barba_fosca', 0.16),
               # ombres de contacte cuites (blender/bake_ao.py, v7.37): mida de l'atles (0 = sense; DIVAS_NO_AO=1)
               'ao': 0 if os.environ.get('DIVAS_NO_AO') else
                     (plan.get('compose') or {}).get('ao', 2048 if q_ == 'hi' else 1024),
               'ao_samples': 128 if q_ == 'hi' else 48,
               'out': os.path.join(work, f'{mid}.{q_}.raw.glb'),
               'blend': os.path.join(work, f'{mid}.{q_}.blend') if q_ == 'hi' else None}
        cp = os.path.join(work, f'assemble_{q_}.json')
        json.dump(cfg, open(cp, 'w', encoding='utf-8'), indent=1)
        for _ in range(3):
            r = subprocess.run([BLENDER, '-b', '-P', os.path.join(HERE, 'blender', 'assemble.py'), '--', cp],
                               capture_output=True, text=True, encoding='utf-8', errors='replace')
            # Blender peta important el DAE d'una malla amb «holes» (la barba del bugbear): es treuen les normals
            # d'aquella malla al DAE corregit i es torna a provar (vegeu dae_dups.strip_normals)
            crash = 'EXCEPTION_ACCESS_VIOLATION' in r.stdout + r.stderr and re.findall(
                r'Mesh \[ME([^\]]+)\] : contains \d+ unsupported loops', r.stdout + r.stderr)
            if not crash:
                break
            mesh = crash[-1]
            daes = [pp['glb'] for pp in parts if pp['glb'].endswith('.nodup.dae')
                    and mesh in open(pp['glb'], encoding='utf-8', errors='replace').read()]
            if not daes:
                break
            print('Blender peta amb', mesh, '→ sense normals pròpies a', os.path.basename(daes[0]))
            dae_dups.strip_normals(daes[0], [mesh])
        m = re.search(r'ASSEMBLE_JSON (.*)', r.stdout)
        if not m:
            raise RuntimeError('assemble: ' + r.stdout[-1500:] + r.stderr[-800:])
        info = json.loads(m.group(1))
        tmp = os.path.join(work, f'{mid}.{q_}.opt.glb')
        cut = [m.get('name') for m in plan['materials'].values() if m.get('alpha') == 'cut']
        optimize(cfg['out'], tmp, 2048 if q_ == 'hi' else 512, ['--cut', ','.join(c for c in cut if c)])
        h = hashlib.sha1(open(tmp, 'rb').read()).hexdigest()[:6]
        dst = os.path.join(ASSETS, 'models', f'{mid}.{h}.{q_}.glb')
        # DIVAS_KEEP_OLD=1: no esborra el GLB d'abans (el catàleg hi apunta fins que es regenera; sense, el model
        # desapareix de l'app mentre es refà). Qui ho demana l'ha d'esborrar després de `pipeline.py catalog`
        for old in ([] if os.environ.get('DIVAS_KEEP_OLD') else os.listdir(os.path.join(ASSETS, 'models'))):
            if old.startswith(mid + '.') and old.endswith(f'.{q_}.glb'):
                os.remove(os.path.join(ASSETS, 'models', old))
        shutil.copy(tmp, dst)
        out[q_] = 'models/' + os.path.basename(dst)
        out[q_ + '_info'] = info
        print(q_, out[q_], os.path.getsize(dst) // 1024, 'KB', info)
    # roba simulada (v6.78): dades per a l'app, lligades al GLB hi d'aquest build
    if any(p.get('cloth') for p in plan['parts']):
        r = subprocess.run(['node', os.path.join(HERE, 'build_cloth.mjs'), mid, '--hi', out['hi']],
                           capture_output=True, text=True, encoding='utf-8', errors='replace')
        print(r.stdout.strip() or r.stderr[-800:])
    return out


if __name__ == '__main__':
    a = sys.argv[1:]
    print(json.dumps(build(a[0], a[a.index('--q') + 1] if '--q' in a else None), indent=1))
