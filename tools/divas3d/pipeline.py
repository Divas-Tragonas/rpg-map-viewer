"""Orquestra el pipeline i omple els fulls.

  python pipeline.py model <id> --q <uuid|nom> --rig <RIG> --nom "<nom en català>" --mida Medium [--yaw 180]
  python pipeline.py rig <RIG> [--all]
  python pipeline.py catalog [--verificats|--all]   (per defecte: «fet» i «verificat»; avisa dels que tenen errors)
  python pipeline.py verify <id> <ok|ko> "<nota>" [captura] [--force]   (marca el model; «ok» exigeix verify_all.mjs sense errors)
"""
import json, os, sys, time
import sheets
from divas3d_config import BUILD, ASSETS

SLOTS = ['idle', 'idle_combat', 'walk', 'run', 'attack_melee_1', 'attack_melee_2', 'attack_melee_3', 'attack_ranged',
         'cast_short', 'cast_long', 'hit', 'hit_heavy', 'dodge', 'death', 'knockdown', 'prone_loop', 'get_up',
         'stunned_loop', 'heal_receive', 'emote_ready', 'emote_taunt', 'emote_victory', 'talk']
LOOP = {'idle', 'idle_combat', 'walk', 'run', 'prone_loop', 'stunned_loop'}  # = LOOP_SLOTS de loopSeam.mjs
IMPACT = {'attack_melee_1': 0.45, 'attack_melee_2': 0.45, 'attack_melee_3': 0.45, 'attack_ranged': 0.5,
          'cast_short': 0.5, 'cast_long': 0.6}
MIDA_M = {'Tiny': 0.5, 'Small': 1.0, 'Medium': 1.5, 'Large': 3.0, 'Huge': 4.5, 'Gargantuan': 6.0}


def arg(a, k, d=None):
    return a[a.index(k) + 1] if k in a else d


def cmd_model(a):
    import build_model, resolve
    mid = a[0]
    q = arg(a, '--q')
    out = build_model.build(mid, q)
    plan = json.load(open(os.path.join(BUILD, 'plans', f'{mid}.tex.json'), encoding='utf-8'))
    hi = out['hi_info']
    bounds = [p['bounds'] for p in plan['parts'] if p['slot'] in ('Body', 'NakedBody')]
    alt = None
    if bounds and bounds[0][1]:
        alt = round(float(bounds[0][1].split()[1]), 2)
    mats = []
    for m_id, m in plan['materials'].items():
        mats.append(m_id)
        o = m.get('out', {})
        sheets.upsert('materials', {
            'id': m_id, 'model': mid, 'nom': m.get('name') or 'cap (no és al MaterialBank)', 'shader_bg3': m.get('shader') or 'cap',
            'bm': o.get('bm', 'cap'), 'nm': o.get('nm', 'cap'), 'pm': o.get('pm', 'cap'), 'msk': o.get('mask', 'cap'),
            'vt_gtex': (m.get('vt') or {}).get('gtex', 'cap'),
            'mapatge_canals': 'VT: c0=color, c1 normal X=A Y=G, c2 R=metall G=rugositat B=oclusió' if m.get('vt') else 'DDS directe',
            'colors_tint': o.get('tint') or ('cap' if not o.get('bm') else 'textura'), 'alpha': {'cut': 'tall', 'hide': 'amagat'}.get(m.get('alpha'), 'opac'),
            'doble_cara': bool(m.get('double_sided')), 'estat': 'fet' if (o.get('bm') or m.get('alpha') == 'hide' or 'eye' in (m.get('name') or '').lower()) else 'pendent',
            'verificat_visual': '', 'notes': o.get('error', '') or ('color pla (ulls)' if not o.get('bm') and m.get('alpha') != 'hide' else '')})
    t = plan.get('template') or {}
    row = {'id': mid, 'nom_ca': arg(a, '--nom', mid), 'origen': 'bg3', 'bg3_template': t.get('uuid', ''),
           'bg3_visual': plan['character_visual']['id'], 'rig': arg(a, '--rig'),
           'peces': [p['gr2'] for p in plan['parts']], 'materials': mats,
           'glb_hi': out['hi'], 'glb_lo': out['lo'], 'alcada_m': alt, 'mida_5e': arg(a, '--mida', 'Medium'),
           'escala': float(arg(a, '--escala', 1)), 'offset_peus_m': 0, 'yaw_deg': float(arg(a, '--yaw', 180)),
           'arma_dreta': arg(a, '--arma', 'cap'), 'arma_esquerra': 'cap', 'miniatura': f'thumbs/{mid}.webp',
           'estat': 'fet', 'verificat_visual': '', 'notes': f"ossos {hi['bones']}, afegits {hi.get('added_bones', 0)}"}
    sheets.upsert('models', row)
    print('model', row)


def cmd_rig(a):
    import build_rig
    rig = a[0]
    res = build_rig.build(rig, '--all' in a)
    clips = {c['clip']: c for c in res['clips']}
    spec = json.load(open(os.path.join(sheets.SHEETS, f'rig_{rig}_slots.json'), encoding='utf-8'))
    for slot in SLOTS:
        c = clips.get(slot)
        short = spec['slots'].get(slot, 'cap')
        sheets.upsert('animations', {
            'rig': rig, 'slot': slot, 'anim_origen': short if c else 'cap', 'gr2_origen': c and c.get('src') or 'cap',
            'durada_s': c and c['dur'] or 0, 'bucle': slot in LOOP, 'en_lloc': bool(c and c['inPlace']),
            'velocitat_nativa_m_s': c['speed'] if c and slot in ('walk', 'run') else 'cap',
            'impacte_t': IMPACT.get(slot, 'cap'), 'clip_glb': slot if c else 'cap',
            # Bucle net (build_anims.mjs + check_loops.mjs): com s'ha tancat i si la costura passa.
            'bucle_periode_s': (c.get('loop') or {}).get('period', 'cap') if c and slot in LOOP else 'n/a',
            'bucle_periode_font': (c.get('loop') or {}).get('periodSource', 'cap') if c and slot in LOOP else 'n/a',
            'bucle_tancament': (c.get('loop') or {}).get('mode', 'cap') if c and slot in LOOP else 'n/a',
            'bucle_net': (c.get('loop') or {}).get('ok', False) if c and slot in LOOP else 'n/a',
            'estat': 'fet' if c else ('bloquejat' if short != 'cap' else 'verificat'),
            'verificat_visual': '' if c else 'no existeix per a aquest esquelet (cap)'})
    sheets.upsert('rigs', {'id': rig, 'skeleton_gr2': spec['skeleton_gr2'], 'os_arrel': 'Root_M',
                           'os_mans': spec.get('hands', 'cap'), 'nombre_ossos': None,
                           'llibreria_anims_hi': res['hi'], 'llibreria_anims_lo': res['lo'],
                           'eix_moviment_arrel': 'cap (BG3 ja dona els cicles en lloc)',
                           'clips_extra': len([c for c in res['clips'] if c['clip'].startswith('x:')]),
                           'estat': 'fet'})


def cmd_verify(a):
    mid, ok, note = a[0], a[1] == 'ok', a[2]
    shot = a[3] if len(a) > 3 and not a[3].startswith('--') else ''
    if ok and '--force' not in a:
        # un model només es pot donar per bo si la verificació automàtica (verify/verify_all.mjs) no hi troba errors
        from divas3d_config import EVIDENCE
        lp = os.path.join(EVIDENCE, 'verify', 'last.json')
        last = json.load(open(lp, encoding='utf-8')).get(mid) if os.path.exists(lp) else None
        if not last:
            raise SystemExit(f'{mid}: abans cal `node verify/verify_all.mjs {mid}` (o --force)')
        if last['result'] == 'ERROR':
            raise SystemExit(f'{mid}: la verificació automàtica té errors ({last["when"]}):\n  ' + '\n  '.join(last['errors']))
    rows = sheets.load('models')
    for r in rows:
        if r['id'] == mid:
            r['estat'] = 'verificat' if ok else 'pendent'
            r['verificat_visual'] = shot or note
            r['notes'] = (r.get('notes') or '') + f' | verificació: {note}'
            for m in sheets.load('materials'):
                if m.get('model') == mid and m['estat'] == 'fet':
                    m['estat'] = 'verificat' if ok else m['estat']
                    m['verificat_visual'] = shot or note
                    sheets.upsert('materials', m)
    sheets.save('models', rows)


def cmd_catalog(a):
    # Per defecte, tots els models construïts («fet» i «verificat»): un model refet torna a «fet» fins que se'l
    # verifica, i abans desapareixia de l'app en regenerar el catàleg (en quedaven 18 de 59). Els que tenen
    # errors a l'última verificació automàtica (verify/verify_all.mjs) entren igualment però s'avisen.
    # --verificats: només els «verificat»; --all: també els que no estan ni fets.
    strict, allrows = '--verificats' in a, '--all' in a
    ok = lambda r: allrows or r.get('estat') == 'verificat' or (not strict and r.get('estat') == 'fet')
    from divas3d_config import EVIDENCE
    lp = os.path.join(EVIDENCE, 'verify', 'last.json')
    last = json.load(open(lp, encoding='utf-8')) if os.path.exists(lp) else {}
    bad = [r['id'] for r in sheets.load('models') if ok(r) and (last.get(r['id']) or {}).get('result') == 'ERROR']
    if bad:
        print(f'AVÍS: {len(bad)} models amb errors a la verificació automàtica:', ', '.join(bad))
    models = [r for r in sheets.load('models') if ok(r)]
    rigs = {r['id']: r for r in sheets.load('rigs')}
    anims = sheets.load('animations')
    cat = {'version': time.strftime('%Y%m%d-%H%M'), 'models': [], 'rigs': [], 'maps': [], 'bestiari': {}}
    # Alçada real (terra → punt més alt, malla deformada) mesurada per check_proportions.mjs. La de la
    # fila (`alcada_m`) és la de la peça Body, que acaba al coll: un humà hi fa 1,71 m i al joc ~1,93.
    hf = os.path.join(sheets.SHEETS, 'alcades.json')
    measured = json.load(open(hf, encoding='utf-8')) if os.path.exists(hf) else {}
    used = set()
    for m in models:
        if not os.path.exists(os.path.join(ASSETS, m['glb_hi'])):
            continue
        cat['models'].append({'id': m['id'], 'nom': m['nom_ca'], 'rig': m['rig'], 'hi': m['glb_hi'], 'lo': m['glb_lo'],
                              'thumb': m['miniatura'] if os.path.exists(os.path.join(ASSETS, m['miniatura'])) else None,
                              'alcada': measured.get(m['id']) or m['alcada_m'], 'mida': m['mida_5e'], 'escala': m['escala'],
                              'offsetPeus': m['offset_peus_m'], 'yaw': m.get('yaw_deg', 0),
                              # roba simulada (v6.78, build_cloth.mjs): va lligada al GLB hi (mateix hash)
                              'roba': (lambda r: r if os.path.exists(os.path.join(ASSETS, r)) else None)(m['glb_hi'][:-len('.hi.glb')] + '.cloth.json')})
        used.add(m['rig'])
    for rid in sorted(used):
        r = rigs.get(rid)
        if not r:
            continue
        rows = [x for x in anims if x['rig'] == rid]
        summ = json.load(open(os.path.join(sheets.SHEETS, f'anims_{rid}.json'), encoding='utf-8'))
        cat['rigs'].append({
            'id': rid, 'hi': r['llibreria_anims_hi'], 'lo': r['llibreria_anims_lo'],
            'slots': {x['slot']: x['clip_glb'] for x in rows if x['clip_glb'] != 'cap'},
            'velocitats': {x['slot']: x['velocitat_nativa_m_s'] for x in rows if isinstance(x['velocitat_nativa_m_s'], (int, float))},
            'impacte': {x['slot']: x['impacte_t'] for x in rows if isinstance(x['impacte_t'], (int, float)) and x['clip_glb'] != 'cap'},
            'durades': {x['slot']: x['durada_s'] for x in rows if x['clip_glb'] != 'cap'},
            'periodes': {x['slot']: x['bucle_periode_s'] for x in rows
                         if x.get('bucle_periode_font') == 'bg3' and isinstance(x.get('bucle_periode_s'), (int, float))},
            'extres': sorted(c['clip'] for c in summ['clips'] if c['clip'].startswith('x:')),
            # 'mostres': claus = corba de Granny mostrejada (build_anims.mjs + grannyCurve.mjs). Sense, llibreria
            # d'abans (punts de control de LSLib): loader.ts avisa que cal refer-la.
            **({'corbes': summ['corbes']} if summ.get('corbes') else {})})
        # Subconjunts per arma (build_rig.py + animsets.py; docs/3d-bg3-motor.md §6): subconjunt (WeaponType de la mà
        # principal [+ la de l'esquerra], com WeaponAnimationSetData.lsx) → slot → clip de la mateixa llibreria. Els
        # clips porten durada, període (bucles, clau = nom del clip) i impacte (l'event «Cast» del joc).
        subs = {k: v for k, v in (summ.get('subconjunts') or {}).items() if v}
        if subs:
            rr = cat['rigs'][-1]
            rr['subconjunts'] = subs
            byc = {c['clip']: c for c in summ['clips'] if not c.get('error')}
            for row in subs.values():
                for clip in row.values():
                    c = byc.get(clip)
                    if not c:
                        continue
                    rr['durades'][clip] = c['dur']
                    if (c.get('loop') or {}).get('periodSource') == 'bg3':
                        rr['periodes'][clip] = c['loop']['period']
                    if isinstance(c.get('impacte_bg3'), (int, float)):
                        rr['impacte'][clip] = c['impacte_bg3']
        # Conjurs del joc (build_spells.py + build_rig.py): tipus de màgia → clips de preparar / llançar / recuperar
        if summ.get('conjurs'):
            cat['rigs'][-1]['conjurs'] = summ['conjurs']
        # Esprint (opcional): el clip extra_sprint, si el rig en té, com a tercera marxa.
        sp = next((c for c in summ['clips'] if c['clip'] == 'extra_sprint' and not c.get('missing')), None)
        if sp and isinstance(sp.get('speed'), (int, float)) and sp['speed'] > 0:
            cat['rigs'][-1]['slots']['sprint'] = 'extra_sprint'
            cat['rigs'][-1]['velocitats']['sprint'] = sp['speed']
            cat['rigs'][-1]['durades']['sprint'] = sp['dur']
            if (sp.get('loop') or {}).get('periodSource') == 'bg3':
                cat['rigs'][-1]['periodes']['sprint'] = sp['loop']['period']
    # Velocitats de marxa del joc (build_speeds.py → marxes.json; docs/3d.md «Velocitat nativa»): LocomotionParams de
    # la plantilla, amb herència. Rig: la marxa més repetida entre els seus models amb plantilla; model: la seva si
    # és diferent. Sense dada del joc, res (l'app hi posa la seva).
    mp = os.path.join(sheets.SHEETS, 'marxes.json')
    if os.path.exists(mp):
        from build_speeds import marxa
        mx = json.load(open(mp, encoding='utf-8'))
        own = {m['id']: marxa(mx.get(m['id'])) for m in cat['models']}
        for rr in cat['rigs']:
            opts = [json.dumps(own[m['id']], sort_keys=True) for m in cat['models'] if m['rig'] == rr['id'] and own[m['id']]]
            if opts:
                rr['marxes'] = json.loads(max(set(opts), key=opts.count))
        rig_m = {rr['id']: rr.get('marxes') for rr in cat['rigs']}
        for m in cat['models']:
            if own[m['id']] and own[m['id']] != rig_m.get(m['rig']):
                m['marxes'] = own[m['id']]
    # --maps: també els escenaris «fet» (per verificar-los a l'app abans de marcar-los).
    ok_map = lambda r: ok(r) or ('--maps' in a and r.get('estat') == 'fet')
    for m in sheets.load('maps'):
        if ok_map(m):
            cat['maps'].append({k: m.get(v) for k, v in (('id', 'id'), ('nom', 'nom_ca'), ('hi', 'glb_hi'), ('lo', 'glb_lo'),
                                                       ('cenital', 'imatge_cenital'), ('alcades', 'mapa_alcades'), ('uvtt', 'uvtt'),
                                                       ('pxPerMetre', 'px_per_metre'), ('casellaPx', 'mida_casella_px'),
                                                       ('limits', 'limits_xz'), ('tallSostre', 'tall_sostre_m'),
                                                       ('alcadaMax', 'alcada_max_m'), ('llums', 'llums'))})
    have = {m['id'] for m in cat['models']}
    for b in sheets.load('bestiary-map'):
        if b.get('model') in have:
            cat['bestiari'][b['clau_app']] = b['model']
    # personatges dels jugadors (fase 9, §10.1): primer nom normalitzat (sense accents, minúscules) → model
    cat['personatges'] = {b['clau']: b['model'] for b in sheets.load('personatges-map') if b.get('model') in have}
    # armes del joc (build_weapons.py): tipus de l'app → GLB i ossos d'EquipmentTypes; model → la seva arma
    wp = os.path.join(sheets.SHEETS, 'weapons-map.json')
    if os.path.exists(wp):
        w = json.load(open(wp, encoding='utf-8'))
        ok_w = {k: r for k, r in w.get('armes', {}).items() if r.get('glb_hi') and not r.get('error')
                and os.path.exists(os.path.join(ASSETS, r['glb_hi']))}
        def entry(r):
            e = {'id': r['id'], 'hi': r['glb_hi'], 'lo': r.get('glb_lo') or r['glb_hi'], 'tipus': r.get('kind'),
                 'os': r.get('os'), 'osEsquerra': r.get('os_ma_esquerra'), 'osEnfundada': r.get('os_enfundada'),
                 'duesMans': bool(r.get('dues_mans'))}
            # subconjunt d'animació (rigs[].subconjunts) i, si és versàtil, el de portar-la a dues mans
            if r.get('subconjunt'):
                e['subconjunt'] = r['subconjunt']
            if r.get('subconjunt_dues_mans'):
                e['subconjuntDuesMans'] = r['subconjunt_dues_mans']
            # enfundada / a dues mans: os del personatge + matriu de l'arma respecte a l'os (column-major), com el
            # joc amb SourceBoneSheathed / SourceBoneVersatileUnsheathed (build_weapons.attach)
            if r.get('enfundada'):
                e['enfundada'] = {'os': r['enfundada']['os'], 'matriu': r['enfundada']['matriu']}
            if r.get('versatil'):
                e['versatil'] = {'os': r['versatil']['os'], 'matriu': r['versatil']['matriu']}
            return e
        cat['armes'] = {kind: entry(ok_w[wid]) for kind, wid in w.get('tipus', {}).items() if wid in ok_w}
        cat['armesModel'] = {}
        for mid, x in w.get('models', {}).items():
            if mid in have and x.get('armes') and x['armes'][0] in ok_w:
                e = entry(ok_w[x['armes'][0]])
                for k in ('distancia', 'escut'):   # la resta del conjunt d'equip del joc (opcional)
                    if x.get(k) in ok_w:
                        e[k] = entry(ok_w[x[k]])
                cat['armesModel'][mid] = e
        print('armes', len(cat['armes']), 'tipus,', len(cat['armesModel']), 'models amb arma pròpia')
    # Efectes de les màgies trets del joc (build_spells.py): tipus de màgia → parts; només les que tenen textura (o malla)
    spp = os.path.join(sheets.SHEETS, 'spells-map.json')
    if os.path.exists(spp):
        have_file = lambda rel: bool(rel) and os.path.exists(os.path.join(ASSETS, rel))
        vfx = {}
        for tipus, parts in (json.load(open(spp, encoding='utf-8')).get('vfx') or {}).items():
            # peces (v6.89): totes les partícules de la fase, sense la `font` (és per a qui llegeix spells-map)
            clean = lambda p: {f: ([{a: b for a, b in x.items() if a != 'font'} for x in v if have_file(x.get('tex'))]
                                   if f == 'peces' else v) for f, v in p.items() if f != 'font'}
            ok_p = {k: clean(p) for k, p in parts.items()
                    if isinstance(p, dict) and (have_file(p.get('tex')) or have_file(p.get('malla'))
                                                or any(have_file(x.get('tex')) for x in p.get('peces') or []))}
            if ok_p:
                vfx[tipus] = ok_p
        if vfx:
            cat['vfx'] = vfx
        print('vfx', len(vfx), 'màgies;', sum(1 for r in cat['rigs'] if r.get('conjurs')), 'rigs amb conjurs')
    json.dump(cat, open(os.path.join(ASSETS, 'catalog.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print('personatges', len(cat['personatges']))
    print('catalog', len(cat['models']), 'models', len(cat['rigs']), 'rigs', len(cat['maps']), 'maps', len(cat['bestiari']), 'bestiari')


if __name__ == '__main__':
    {'model': cmd_model, 'rig': cmd_rig, 'catalog': cmd_catalog, 'verify': cmd_verify}[sys.argv[1]](sys.argv[2:])
