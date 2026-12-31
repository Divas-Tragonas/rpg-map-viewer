"""Efectes de màgia sencers del joc per a l'app (v6.95): python export_fx.py [tipus ...] | --llums

A diferència de build_spells.py (que en treu una Part i fins a 8 peces per fase), aquí s'exporta cada efecte .lsfx
SENCER: tots els components (partícules, billboards, malles, decals, capes, llums, cintes, forces) amb totes les
propietats i corbes, i cada material amb TOTS els paràmetres (els `Enabled = false` amb el valor per defecte del
material font, com fa el joc), totes les seves textures i les malles GR2 → GLB. L'app els reprodueix amb
`src/lib/three/bg3fx/` (shaders traduïts dels del joc, docs/3d-bg3-lsfx.md §7).

Escriu a WORK/assets3d/fx/:
  spells.json                  { tipus: { bg3, nota?, fases: { fase: { camp, efectes: [{ nom, ossos, actiu }] } }, projectil? } }
  effects/<EffectName>.json    { nom, durada, fases, comps: [{ tipus, nom, t0, t1, pista, props, mat?, malla? }] }
  materials.json               { <material>: { font, kind?, scalars, vectors, tex: { param: { f, srgb } | null } } }
  tex/<fitxer>.png | .hdr      textures del joc descomprimides (BC4 → R; BC6H → .hdr lineal; VT_<gtex>_{BM,NM,PM}: textura virtual)
  mesh/<fitxer>.glb            malles d'efecte (Divine convert-model)
  lights.json                  { <uuid>: { n, I, R, c?, pla?, pre?, mes? } } plantilles de llum dels efectes (light_templates)
`--llums` només refà lights.json (llegeix els effects/*.json que ja hi ha). No escriu a WORK/extract: el que no hi ha s'extreu a WORK/build/fx/raw. Només llegeix el joc.
"""
import json, os, re, shutil, struct, subprocess, sys
import bg3x
import build_spells as bs
import vfx_shader
import dae_glb
import tex_index
import prepare_textures
from divas3d_config import ASSETS, BUILD, BG3_DATA, EXTRACT, TEXCONV, SHEETS

FX = os.path.join(ASSETS, 'fx')
RAW = os.path.join(BUILD, 'fx', 'raw')
CACHE = os.path.join(BUILD, 'fx')


# ── mai escriure a WORK/extract: capa a build/fx/raw
def _local(path):
    o = os.path.join(EXTRACT, path.replace('/', os.sep))
    return o if os.path.exists(o) else os.path.join(RAW, path.replace('/', os.sep))


def _extract(paths, local=None):
    out = []
    for p in paths:
        dst = (local or _local)(p)
        out.append(dst)
        if os.path.exists(dst):
            continue
        pk = bg3x.pak_of(p)
        if not pk:
            raise FileNotFoundError(p)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        bg3x.run(['-a', 'extract-single-file', '-s', os.path.join(BG3_DATA, pk.replace('/', os.sep)), '-d', dst, '-f', p])
    return out


def _to_lsj(path):
    src = _local(path) if not os.path.isabs(path) else path
    dst = os.path.splitext(src)[0] + '.lsj'
    if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
        return dst
    if os.path.abspath(dst).startswith(os.path.abspath(EXTRACT)):
        dst = os.path.join(RAW, 'lsj', os.path.relpath(dst, EXTRACT))
        if os.path.exists(dst):
            return dst
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    bg3x.run(['-a', 'convert-resource', '-s', src, '-d', dst])
    return dst


bg3x.local, bg3x.extract, bg3x.to_lsj = _local, _extract, _to_lsj
vfx_shader.get = lambda p: _extract([p])[0]


def lsfx_full(src):
    _extract([src])
    d = bs.jload(_to_lsj(src))['save']['regions']['Effect']
    out = {'durada': bs.s(d.get('Duration')), 'fases': [], 'comps': []}
    for P in d.get('Phases', []) or []:
        for ph in P.get('Phase', []) or []:
            out['fases'].append({'d': bs.s(ph.get('Duration')), 'n': bs.s(ph.get('PlayCount'))})
    for ec in d.get('EffectComponents', []) or []:
        for c in ec.get('EffectComponent', []) or []:
            props, ins = {}, {}
            for PP in c.get('Properties', []) or []:
                for pr in PP.get('Property', []) or []:
                    v = prop(pr)
                    if v is not None:
                        props[bs.s(pr['FullName'])] = v
                    # propietat lligada a una entrada del motor («Distance To Target», «Target Visual», «Bone Rest Position»)
                    if bs.s(pr.get('Input')):
                        ins[bs.s(pr['FullName'])] = bs.s(pr['Input'])
            mods = []
            for MM in c.get('Modules', []) or []:
                for m in MM.get('Module', []) or []:
                    md = {k: bs.s(v) for k, v in m.items() if isinstance(v, dict)}
                    # propietats que el mòdul controla (FullName: «Offset», «Particle.Appearance.Color»…): el motor hi
                    # posa el valor en temps d'execució [I fort: nom]; camp nou (ronda 3), la v6.95 no el llegeix
                    fn = [bs.s(o.get('Object')) for o in m.get('FullName') or [] if isinstance(o, dict)]
                    if fn:
                        md['props'] = fn
                    mods.append(md)
            e = {'tipus': bs.s(c.get('Type')), 'nom': bs.s(c.get('Name')), 't0': r3(bs.s(c.get('StartTime'))),
                 't1': r3(bs.s(c.get('EndTime'))), 'pista': bs.s(c.get('Track')), 'props': props}
            if bs.s(c.get('ID')):
                e['id'] = bs.s(c.get('ID'))
            if bs.s(c.get('ParentComponent')):
                e['pare'] = bs.s(c.get('ParentComponent'))
            if mods:
                e['moduls'] = mods
            if ins:
                e['entrades'] = ins
            out['comps'].append(e)
    return out


def r3(x):
    # 7 xifres significatives: les corbes cúbiques tenen trams de 1e-4 i coeficients de 1e7 (arrodonir t a 4 decimals
    # les trencava)
    return float(f'{x:.7g}') if isinstance(x, float) else x


def _col(c):
    return [r3(float(x)) for x in str(c).split()]


def prop(p):
    """propietat del .lsfx → valor compacte. Corbes: {'k': [[t, v]]} (FrameType 0, lineal) o {'c': [[t, A, B, C, D]]}
    (FrameType 1, cúbica); gradients {'g': [[t, r, g, b, a]]}; rangs {'r': [min, max]}."""
    if 'Value' in p:
        v = bs.s(p['Value'])
        if isinstance(v, str) and re.fullmatch(r'-?[\d.e+-]+( -?[\d.e+-]+){1,3}', v.strip()):
            return _col(v)
        return r3(v)
    if 'Min' in p:
        return {'r': [r3(bs.s(p['Min'])), r3(bs.s(p['Max']))]}
    curves = []
    for F in p.get('Frames', []) or []:
        ft = bs.s(F.get('FrameType'))
        ks = [{k: bs.s(v) for k, v in f.items()} for f in F.get('Frame', []) or []]
        if ks and 'Color' in ks[0]:
            curves.append({'g': [[r3(f.get('Time', 0))] + _col(f['Color']) for f in ks]})
        elif ft == 1:
            curves.append({'c': [[r3(f.get('Time', 0)), r3(f.get('A', 0)), r3(f.get('B', 0)), r3(f.get('C', 0)), r3(f.get('D', 0))] for f in ks]})
        else:
            curves.append({'k': [[r3(f.get('Time', 0)), r3(f.get('Value', 0))] for f in ks]})
    if not curves:
        return None
    # tres corbes = X, Y, Z (Axis Scale, Local Origin, Emit Velocity Axis Rotation) [V motor_lsfx.md §1.6]
    # quatre corbes = X, Y, Z, W (Dynamic Value → paràmetre dinàmic del material, un canal per corba) [V .lsfx]
    if len(curves) == 4 and all('g' not in c for c in curves):
        return {'xyzw': curves}
    if len(curves) == 3 and all('g' not in c for c in curves):
        return {'xyz': curves}
    # dues corbes = mínim i màxim (un aleatori per partícula); si la segona és tota 0 s'ignora [V motor_lsfx.md §2]
    if len(curves) >= 2 and 'g' not in curves[1]:
        vals = [x for row in next(iter(curves[1].values())) for x in row[1:]]
        if any(abs(v) > 1e-9 for v in vals):
            return {'mm': curves[:2]}
    return curves[0]
    return None


# ── materials, textures, malles
_src_params = {}
_src_state = {}


def source_params(src):
    if src not in _src_params:
        try:
            _src_params[src] = vfx_shader.params(src)
        except Exception as ex:   # noqa
            print('  material font il·legible', src, ex)
            _src_params[src] = {}
    return _src_params[src]


def source_state(src):
    if src not in _src_state:
        try:
            _src_state[src] = vfx_shader.state(src)
        except Exception as ex:   # noqa
            print('  estat del material font il·legible', src, ex)
            _src_state[src] = {}
    return _src_state[src]


def dds_format(src):
    """format DXGI del DDS (capçalera DX10) o, si no en té, el FourCC (bytes)"""
    with open(src, 'rb') as f:
        b = f.read(132)
    return int.from_bytes(b[128:132], 'little') if b[84:88] == b'DX10' else b[84:88]


def dds_channels(src):
    """canals que dona la GPU per al format del DDS: BC4 → (R, 0, 0, 1), BC5 → (R, G, 0, 1); altres → None"""
    fmt = dds_format(src)
    return 1 if fmt in (79, 80, 81, b'BC4U', b'BC4S', b'ATI1') else 2 if fmt in (82, 83, 84, b'BC5U', b'BC5S', b'ATI2') else None


# formats amb variant sRGB (RGBA8, BC1, BC2, BC3, BGRA8, BC7) i FourCC equivalents. La marca `SRGB` del banc només hi compta
# en aquests: BC4, BC5 i BC6H es llegeixen sempre lineals [V format DXGI]
SRGB_OK = {27, 28, 29, 70, 71, 72, 73, 74, 75, 76, 77, 78, 87, 88, 90, 91, 92, 93, 97, 98, 99, b'DXT1', b'DXT3', b'DXT5', b'\0\0\0\0'}
_srgb_ok = {}


def srgb_ok(dds):
    if dds not in _srgb_ok:
        try:
            _srgb_ok[dds] = dds_format(_extract([dds])[0]) in SRGB_OK
        except (OSError, IndexError):
            _srgb_ok[dds] = not re.search(r'(?:^|_)BC[456]H?_', os.path.basename(dds), re.I)
    return _srgb_ok[dds]


def bc4_rg_fix(src, png):
    """texconv escampa el canal R d'un BC4 a RGB (com a gris); a la GPU G i B valen 0 [V format BC4/BC5]"""
    n = dds_channels(src)
    if not n:
        return
    from PIL import Image
    im = Image.open(png).convert('RGBA')
    r, g, b, a = im.split()
    z = Image.new('L', im.size, 0)
    Image.merge('RGBA', (r, g if n == 2 else z, z, Image.new('L', im.size, 255))).save(png)


def vat_f16(src, out):
    """DDS → DDS R16G16B16A16_FLOAT (texconv) → .f16 (vegeu tex_file); la GPU llegeix BC5 com (R,G,0,1) [V format]"""
    import numpy as np
    tmp = os.path.join(CACHE, 'vat')
    os.makedirs(tmp, exist_ok=True)
    subprocess.run([TEXCONV, '-nologo', '-y', '-o', tmp, '-ft', 'dds', '-f', 'R16G16B16A16_FLOAT', '-m', '1', src],
                   capture_output=True, text=True)
    hit = [f for f in os.listdir(tmp) if f.lower() == os.path.basename(src).lower()]
    if not hit:
        return False
    b = open(os.path.join(tmp, hit[0]), 'rb').read()
    h, w = struct.unpack_from('<II', b, 12)
    off = 128 + (20 if b[84:88] == b'DX10' else 0)
    a = np.frombuffer(b, dtype=np.float16, count=w * h * 4, offset=off).reshape(h, w, 4).copy()
    ch = dds_channels(src)
    if ch == 1:
        a[..., 1:3] = 0; a[..., 3] = 1
    elif ch == 2:
        a[..., 2] = 0; a[..., 3] = 1
    with open(out, 'wb') as f:
        f.write(b'FX16' + struct.pack('<II', w, h) + a.tobytes())
    return True


_TEX = None
TEX_MISS = set()


def tex_res(fx, tid):
    """recurs TextureBank: primer l'índex d'efectes; si no hi és, el de tots els bancs (tex_index.py, ronda 2 A8)"""
    global _TEX
    t = fx['idx'].get(tid)
    if t and t.get('bank') == 'TextureBank':
        return t
    if _TEX is None:
        _TEX = tex_index.load()
    return _TEX.get(tid)


def tex_file(fx, tid):
    t = tex_res(fx, tid)
    if not t or t.get('bank') != 'TextureBank' or not t.get('SourceFile'):
        return None
    dds = t['SourceFile']
    base = os.path.splitext(os.path.basename(dds))[0]
    # BC6H (HDR) → .hdr; textures VAT (posicions de 10 bits o més: amb 8 bits la malla tremola) → .f16 (mitja precisió
    # en coma flotant, sense pèrdua per a 10 bits): «FX16» + amplada, alçada (uint32) + RGBA float16 per files de dalt a baix
    vat = '_VAT_' in base.upper()
    hdr = not vat and ('_BC6H_' in base.upper() or base.upper().startswith('VFX_BC6H'))
    ext = 'f16' if vat else 'hdr' if hdr else 'png'
    out = os.path.join(FX, 'tex', base + '.' + ext)
    if not os.path.exists(out):
        src = _extract([dds])[0]
        os.makedirs(os.path.dirname(out), exist_ok=True)
        if vat:
            if not vat_f16(src, out):
                print('  textura VAT no convertida', dds)
                return None
        else:
            args = [TEXCONV, '-nologo', '-y', '-o', os.path.dirname(out)]
            args += ['-ft', 'hdr'] if hdr else ['-ft', 'png', '-f', 'R8G8B8A8_UNORM']
            r = subprocess.run(args + [src], capture_output=True, text=True)
            made = os.path.join(os.path.dirname(out), base + '.' + ext)
            hit = [f for f in os.listdir(os.path.dirname(out)) if f.lower() == (base + '.' + ext).lower()]
            if not hit:
                print('  textura no convertida', dds, r.stdout[-200:])
                return None
            if hit[0] != os.path.basename(out):
                os.replace(os.path.join(os.path.dirname(out), hit[0]), made)
            if not hdr:
                bc4_rg_fix(src, made)
    return {'f': f'fx/tex/{os.path.basename(out)}', 'srgb': bool(t.get('SRGB')) and not hdr and not vat and srgb_ok(dds),
            'mida': [t.get('Width'), t.get('Height')]}


VT_MAPS = (('BaseColor', 'BM'), ('NormalMap', 'NM'), ('PhysicalMap', 'PM'))
_VT = None


def vt_files(vid):
    """mapes d'un material amb textura virtual (GTex): capa 0 color + alfa, 1 normal (X a l'alfa, Y al verd) i 2 físic
    (R metall, G rugositat, B oclusió), com a prepare_textures. {} si no es pot treure."""
    global _VT
    if _VT is None:
        _VT = tex_index.vt_load()
    t = _VT.get(vid) or {}
    gtex = t.get('GTexFileName')
    if not gtex:
        return {}
    dst = [os.path.join(FX, 'tex', f'VT_{gtex}_{suf}.png') for _, suf in VT_MAPS]
    if not os.path.exists(dst[0]):
        # vtextract busca els .gtp al costat del .gts: tot a RAW, encara que algun dels dos ja sigui a WORK/extract
        raw = lambda q: os.path.join(RAW, q.replace('/', os.sep))
        keep = bg3x.local, bg3x.extract
        bg3x.local, bg3x.extract = raw, lambda ps: _extract(ps, raw)
        try:
            layers = prepare_textures.vt_layers(gtex, CACHE)
        except Exception as ex:   # noqa
            print('  textura virtual no extreta', t.get('Name'), gtex, str(ex)[:200])
            return {}
        finally:
            bg3x.local, bg3x.extract = keep
        os.makedirs(os.path.dirname(dst[0]), exist_ok=True)
        for s, d in zip(layers, dst):
            if s:
                shutil.copyfile(s, d)
    from PIL import Image
    return {par: {'f': f'fx/tex/{os.path.basename(d)}', 'srgb': par == 'BaseColor', 'mida': list(Image.open(d).size), 'actiu': True}
            for (par, _), d in zip(VT_MAPS, dst) if os.path.exists(d)}


def mesh_file(fx, vid):
    v = fx['idx'].get(vid) or {}
    gr2 = v.get('SourceFile')
    if not gr2:
        return None, None
    base = os.path.splitext(os.path.basename(gr2))[0]
    out = os.path.join(FX, 'mesh', base + '.glb')
    # es refà si el convertidor és més nou que el GLB
    if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'dae_glb.py')):
        src = _extract([gr2])[0]
        os.makedirs(os.path.dirname(out), exist_ok=True)
        # sempre via DAE (dae_glb.py): Divine no escriu el GLB d'algunes malles d'efecte
        dae = os.path.join(CACHE, 'dae', base + '.dae')
        try:
            if not os.path.exists(dae):
                os.makedirs(os.path.dirname(dae), exist_ok=True)
                bg3x.run(['-a', 'convert-model', '-s', os.path.abspath(src), '-d', os.path.abspath(dae)])
            dae_glb.convert(dae, out)
        except Exception as ex:   # noqa
            print('  malla no convertida', gr2, str(ex)[:160])
            return None, None
    mat = next((o.get('MaterialID') for o in v.get('Objects', []) or [] if o.get('MaterialID')), None)
    return f'fx/mesh/{base}.glb', mat


MATS = {}
_MAT_DONE = set()


def material(fx, mid):
    m = fx['idx'].get(mid)
    if not m or m.get('bank') != 'MaterialBank':
        return None
    name = m.get('Name') or mid
    # es refà un cop per execució (els de materials.json d'abans poden tenir textures que ara sí que es troben)
    if name in MATS and name in _MAT_DONE:
        return name
    _MAT_DONE.add(name)
    src = m.get('SourceFile') or ''
    sp = source_params(src) if src else {}
    scal, vec, tex = {}, {}, {}
    # valors per defecte del material font
    for e in sp.get('ScalarParameters', []):
        scal[e['ParameterName']] = e.get('Value', e.get('BaseValue'))
    for k in ('Vector2Parameters', 'Vector3Parameters', 'VectorParameters'):
        for e in sp.get(k, []):
            vec[e['ParameterName']] = _col(e.get('Value') or e.get('BaseValue') or '')
    src_tex = {}
    for e in sp.get('Texture2DParameters', []):
        key = e['ParameterName'] or e.get('reg') or 't?'
        src_tex[key] = e.get('ID')
    # valors del material de l'efecte (només els Enabled; els altres ja són els del font)
    for e in m.get('ScalarParameters', []) or []:
        if e.get('Enabled') or e['ParameterName'] not in scal:
            scal[e['ParameterName']] = e.get('Value') if e.get('Enabled') else e.get('BaseValue', e.get('Value'))
    for k in ('Vector2Parameters', 'Vector3Parameters', 'VectorParameters'):
        for e in m.get(k, []) or []:
            if e.get('Enabled') or e['ParameterName'] not in vec:
                vec[e['ParameterName']] = _col(e.get('Value') if e.get('Enabled') else (e.get('BaseValue') or e.get('Value')))
    inst_tex = {}
    for e in m.get('Texture2DParameters', []) or []:
        key = e.get('ParameterName') or 't?'
        inst_tex[key] = (e.get('ID'), bool(e.get('Enabled')))
    regs = {e['ParameterName'] or e.get('reg'): e.get('reg') for e in sp.get('Texture2DParameters', [])}
    for key in dict.fromkeys(list(src_tex) + list(inst_tex)):
        iid, en = inst_tex.get(key, (None, False))
        tid = iid if en and iid else (src_tex.get(key) or iid)
        tf = tex_file(fx, tid) if tid else None
        if not tf:
            TEX_MISS.add((name, key, tid or '', en))
        if tf:
            tf['actiu'] = en
            if regs.get(key):
                tf['reg'] = regs[key]
        tex[key] = tf
    # materials que no són de VFX (fulles i restes d'Entangle: BASE_AlphaTest_FX_VT): els mapes són a la textura virtual. Les
    # capes i els decals de VFX també en declaren una (la del personatge, `UseVT`), que els nostres shaders no fan servir
    if os.path.basename(src).startswith('BASE_'):
        vt = next((e['ID'] for e in sp.get('VirtualTextureParameters', []) if e.get('ID')), None)
        for e in m.get('VirtualTextureParameters', []) or []:
            if e.get('ID') and (e.get('Enabled') or not vt):
                vt = e['ID']
        got = vt_files(vt) if vt else {}
        if not got:
            TEX_MISS.add((name, 'VirtualTexture', vt or '', True))
        tex.update(got)
    out = {'font': os.path.basename(src)[:-4] if src else None, 'scalars': scal, 'vectors': vec, 'tex': tex}
    # canal de pintat (RenderChannel de bg3se: 0 Default, 1 Background, 2 NearBackground, 3 Foreground, 4 NearForeground,
    # 5 SeparateAlpha): els discos de fons (`…_PrepareBackground_…`) van darrere de les estrelles i espurnes del mateix lloc
    est = source_state(src) if src else {}
    canal = m.get('RenderChannel', est.get('RenderChannel'))
    if canal is not None:
        out['canal'] = canal
    if est:
        out['estat'] = est
    MATS[name] = out
    return name


MESH_KEYS = ('Particle.Appearance.Mesh GUID', 'Model Appearance.Mesh GUID', 'Appearance.Mesh GUID')
MAT_KEYS = ('Particle.Appearance.Material GUID', 'Appearance.Material GUID', 'Material GUID', 'Model Appearance.Material GUID')
SKIP_TYPES = ('Sound', 'BoundingSphere')


def effect(fx, eid, done):
    e = fx['idx'].get(eid)
    if not e or e.get('bank') != 'EffectBank' or not e.get('SourceFile'):
        return None
    name = e.get('EffectName') or e.get('Name')
    if name in done:
        return name
    L = lsfx_full(e['SourceFile'])
    comps = []
    for c in L['comps']:
        if c['tipus'] in SKIP_TYPES:
            continue
        p = c['props']
        mesh = next((p[k] for k in MESH_KEYS if bs.UUID.match(str(p.get(k) or ''))), None)
        mid = next((p[k] for k in MAT_KEYS if bs.UUID.match(str(p.get(k) or ''))), None)
        if c['tipus'] == 'OverlayMaterial':
            mesh = None   # «Debug Mesh» només és de l'editor
        if mesh:
            c['malla'], vmat = mesh_file(fx, mesh)
            mid = mid or vmat
        if mid:
            c['mat'] = material(fx, mid)
            if not c['mat']:
                # GUID que no és a cap banc del joc (p. ex. les cintes d'Eldritch Blast): el joc no hi té material
                c.pop('mat')
                c['mat_absent'] = mid
        # malla de l'emissor (Emitter.Type 7): GLB d'on surten les partícules (no es pinta)
        em = p.get('Emitter.Mesh.Mesh Proxy GUID')
        if isinstance(em, str) and bs.UUID.match(em):
            c['emissor'] = mesh_file(fx, em)[0]
        # efecte enganxat a cada partícula: s'exporta també (s'hi refereix pel nom)
        at = p.get('Particle.Appearance.Attached Fx')
        if isinstance(at, str) and at in fx['byname']:
            c['adjunt'] = effect(fx, fx['byname'][at], done)
        elif isinstance(at, str) and at and at != '<click to select effect>':
            print('  efecte adjunt no trobat', at)
        for k in list(p):
            if k in MESH_KEYS or k in MAT_KEYS or p[k] in ('', '<click to select effect>'):
                p.pop(k)
        sfx = p.get('Particle.Behavior.Particle Death.Spawn Fx')
        if isinstance(sfx, str) and sfx in fx['byname']:
            c['mort'] = effect(fx, fx['byname'][sfx], done)
        comps.append(c)
    out = {'nom': name, 'lsfx': e['SourceFile'], 'durada': L['durada'], 'bucle': bool(e.get('Looping')),
           'fases': L['fases'], 'comps': comps}
    os.makedirs(os.path.join(FX, 'effects'), exist_ok=True)
    json.dump(out, open(os.path.join(FX, 'effects', name + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    done.add(name)
    return name


# ── etiquetes, condicions i MultiEffectInfo sencers (ronda 2: A1, A3, A4)
# qui llança i qui rep, a l'app: un humà normal (sense classe, sense torxa ni equip especial) [I: el joc les mira a
# l'entitat i, amb *CheckEquipmentTagConditions, també a l'equip que porta]
ENT_TAGS = {'HUMAN', 'HUMANOID'}
_tags = {}


def tag_name(g):
    if g not in _tags:
        name = g
        rows = bg3x.find("path LIKE ? AND path LIKE '%/Tags/%'", ('%' + g + '%',))
        if rows:
            try:
                _extract([rows[0][1]])
                d = bs.comp(bs.jload(_to_lsj(rows[0][1]))['save']['regions'])
                name = (d.get('Tags') or {}).get('Name') or g
            except Exception:   # noqa
                pass
        _tags[g] = name
    return _tags[g]


def conditions(info):
    """motius pels quals el joc NO pintaria aquest EffectInfo per a un humà normal que llança sobre un humà."""
    why = []
    if not info['enabled']:
        why.append('Enabled=false')
    for side in ('Source', 'Target'):
        need = [tag_name(g) for g in info[side + 'Tag']]
        ign = [tag_name(g) for g in info[side + 'IgnoreTag']]
        if need and not set(need) & ENT_TAGS:
            why.append(f'{side}Tag {"|".join(need)}')
        if set(ign) & ENT_TAGS:
            why.append(f'{side}IgnoreTag {"|".join(set(ign) & ENT_TAGS)}')
        if info[side + 'Surface']:
            why.append(f'{side}Surface (cal ser damunt d\'una superfície)')
    return why


def effect_entry(fx, info, done):
    """EffectInfo → entrada de spells.json amb TOTS els camps (A1). `ossos` = TargetBone, `font` = SourceBone: un sol
    efecte va de l'os d'origen (qui llança) a l'os de destí; només es repeteix per a cada os d'un MATEIX camp (A4)."""
    eid = info['effect']
    n = effect(fx, eid, done) if eid else None
    if not n:
        return None
    why = conditions(info)
    e = {'nom': n, 'actiu': not why, 'ossos': info['TargetBone'], 'font': info['SourceBone']}
    if why:
        e['motiu'] = why
    for k, o in (('StartTextKey', 'clau'), ('EndTextKey', 'clau_fi'), ('Pivot', 'pivot'),
                 ('BindSourceTo', 'lligar_font'), ('BindTargetTo', 'lligar_diana')):
        if info.get(k) not in (None, ''):
            e[o] = info[k]
    e['marques'] = [k for k in bs.MEI_FLAGS if info[k]]
    for k in ('MinDistance', 'MaxDistance', 'DamageType', 'VerbalIntent'):
        if info.get(k):
            e[k] = info[k]
    tags = {k: [tag_name(g) for g in info[k]] for k in ('SourceTag', 'SourceIgnoreTag', 'TargetTag', 'TargetIgnoreTag') if info[k]}
    if tags:
        e['etiquetes'] = tags
    for k in ('SourceSkeletonSlot', 'TargetSkeletonSlot'):
        if info.get(k + '_raw') is not None:
            e.setdefault('slots', {})[k] = info[k + '_raw']
    for k in ('SourceSurface', 'TargetSurface'):
        if info[k]:
            e.setdefault('superficies', {})[k] = info[k]
    eff = json.load(open(os.path.join(FX, 'effects', n + '.json'), encoding='utf-8'))
    if not any(c['tipus'] not in ('Sound',) for c in eff['comps']):
        e['so'] = True   # només so (els VFX_Sound_*): no pinta res
    return e


def field_effects(fx, val, meis, done):
    """valor d'un camp d'efecte (GUIDs de MultiEffectInfo i/o noms d'efecte) → (entrades, noms dels MEI)."""
    out, names = [], []
    for tok in re.split(r'[;,]', val or ''):
        tok = tok.strip()
        if not tok:
            continue
        if bs.UUID.match(tok):
            m = bs.mei(tok, meis)
            if m:
                names.append(m['name'])
                for info in m['infos']:
                    e = effect_entry(fx, info, done)
                    if e:
                        out.append(e)
                continue
            if tok in fx['idx']:
                n = effect(fx, tok, done)
                if n:
                    out.append({'nom': n, 'actiu': True, 'ossos': [], 'font': []})
        elif tok in fx['byname']:
            n = effect(fx, fx['byname'][tok], done)
            if n:
                out.append({'nom': n, 'actiu': True, 'ossos': [], 'font': []})
    return out, names


# camp de l'Stats → fase (una fase per camp: el lloc i el moment els decideix spell.ts amb el camp)
FIELD_ROLE = (('PrepareEffect', 'preparar'), ('CastEffect', 'llancar'), ('BeamEffect', 'raig'), ('HitEffect', 'cop'),
              ('TargetEffect', 'diana'), ('PositionEffect', 'posicio'), ('TargetGroundEffect', 'terra'),
              ('ImpactEffect', 'impacte_camp'), ('TargetHitEffect', 'cop_diana'))
STATS = ('SpellType', 'CastTextEvent', 'CastEffectTextEvent', 'HitDelay', 'CastTargetHitDelay', 'AreaRadius', 'Range',
         'TargetRadius', 'Shape', 'SurfaceType', 'SpellProperties', 'SpellSuccess', 'VerbalIntent', 'HitAnimationType',
         'SpellAnimationIntentType', 'ProjectileCount', 'ProjectileDelay', 'Angle', 'Base', 'ExplodeRadius')


def roles(fx, E, entry, meis, tm, S, done):
    f = lambda k: bs.field(E, entry, k)
    out, proj = {}, None
    for k, role in FIELD_ROLE:
        effs, names = field_effects(fx, f(k), meis, done)
        if effs:
            out[role] = {'camp': k, 'mei': names, 'efectes': effs}
    for t in [t.strip() for t in re.split(r'[;,]', f('Trajectories') or '') if t.strip()]:
        tr = {k: bs.tget(tm, t, k) for k in ('TrailFX', 'BeamFX', 'ImpactFX', 'CastBone', 'InitialSpeed', 'Acceleration')}
        proj = proj or {'plantilla': t, **bs.flight_fields(tm, t), **{k: v for k, v in tr.items() if v not in (None, '')}}
        for key, role in (('TrailFX', 'projectil'), ('BeamFX', 'raig'), ('ImpactFX', 'impacte')):
            if role == 'raig' and 'raig' in out and out['raig']['camp'] == 'BeamEffect':
                role = 'raig_plantilla'
            if tr[key] and fx['byname'].get(tr[key]) and role not in out:
                n = effect(fx, fx['byname'][tr[key]], done)
                if n:
                    out[role] = {'camp': f'Trajectories {t} {key}={tr[key]}',
                                 'efectes': [{'nom': n, 'actiu': True, 'ossos': [], 'font': []}]}
    st, se, qui = bs.spell_status(E, S, entry)
    ip = f('InterruptPrototype')
    if ip and fx['byname'].get(f'VFX_Status_Passive_{ip}_01'):
        # reaccions (Shield): l'efecte visible és el de l'estat passiu de la interrupció
        n = effect(fx, fx['byname'][f'VFX_Status_Passive_{ip}_01'], done)
        out['estat'] = {'camp': f'InterruptPrototype {ip}', 'qui': 'llancador',
                        'efectes': [{'nom': n, 'actiu': True, 'ossos': [], 'font': []}]}
    elif se:
        effs, names = field_effects(fx, se, meis, done)
        if effs:
            out['estat'] = {'camp': f"StatusEffect de l'estat {st}", 'mei': names, 'qui': qui, 'efectes': effs}
    return out, proj


# ── superfícies (CreateSurface de SpellProperties → plantilla `surface` de RootTemplates)
_surf = None
DISC = 'fx/mesh/SURFACE_Disc_01.glb'


def surface_templates():
    global _surf
    if _surf is None:
        _surf = {}
        for r in bg3x.find("path LIKE '%RootTemplates/_merged.lsf'"):
            if '/Honour/' in r[1]:
                continue
            _extract([r[1]])
            for o in bs.jload(_to_lsj(r[1]))['save']['regions']['Templates']['GameObjects']:
                if bs.s(o.get('Type')) == 'surface':
                    c = bs.comp(o)
                    _surf[c.get('Name')] = c
    return _surf


# ── plantilles de llum (`Appearance.Light UUID` dels components Light → RootTemplates, Type «light»)
# Plantilles de llum que NO s'escriuen a fx/lights.json: sense entrada, l'app hi posa la plantilla normal (com abans de la
# v6.98). Pendent (docs/3d-bg3-lsfx.md §7.3): no és una correcció, només deixar-ho com estava fins que es mesuri.
LLUMS_EXCLOSES = {
    # VFX_LTS_LightCantrip_01 (Intensity 6000, Radius 11, Gain 5): només la fa servir VFX_Status_Light_Cantrip_01 (màgia
    # Light); amb l'escala de la v6.98 tot el terra sortia blanc
    'e369b467-79a1-445f-8696-3caa25db9d58',
}


def light_templates():
    """effects/*.json → fx/lights.json: la plantilla de cada llum dels efectes, amb els camps heretats de ParentTemplateId.
    El component multiplica Intensity i Radius de la plantilla i n'hereta la forma de caure (FlatFalloff) i l'exposició
    (PreExpose) [V LightTemplate de bg3se]."""
    want = {}
    d = os.path.join(FX, 'effects')
    for f in sorted(os.listdir(d)):
        if f.endswith('.json'):
            for c in bs.jload(os.path.join(d, f))['comps']:
                u = c['props'].get('Appearance.Light UUID') if c['tipus'] == 'Light' else None
                if isinstance(u, str) and u:
                    want.setdefault(u, []).append(f[:-5])
    T = {}
    for r in bg3x.find("path LIKE '%RootTemplates/%.lsf'"):
        if '/Honour/' in r[1] or not (r[1].endswith('/_merged.lsf') or os.path.basename(r[1])[:-4] in want):
            continue
        _extract([r[1]])
        for o in bs.jload(_to_lsj(r[1]))['save']['regions']['Templates']['GameObjects']:
            if 'light' in str(bs.s(o.get('Type')) or '').lower():
                c = bs.comp(o)
                T[c.get('MapKey')] = c

    def field(u, k, depth=0):
        t = T.get(u)
        if t is None or depth > 10:
            return None
        return t[k] if t.get(k) is not None else field(t.get('ParentTemplateId') or t.get('TemplateName'), k, depth + 1)

    out = {}
    for u, effs in sorted(want.items(), key=lambda x: -len(x[1])):
        if u in LLUMS_EXCLOSES:
            print('  plantilla de llum exclosa (LLUMS_EXCLOSES)', u, effs[:3])
            continue
        if u not in T:
            print('  plantilla de llum no trobada', u, len(effs), effs[:3])
            continue
        g = lambda k: field(u, k)
        e = {'n': g('Name'), 'I': float(g('Intensity') if g('Intensity') is not None else 1), 'R': float(g('Radius') if g('Radius') is not None else 1)}
        col = g('Color')
        if col is not None:
            e['c'] = [float(x) for x in (col.split() if isinstance(col, str) else col)][:3]
        for a, k in (('pla', 'FlatFalloff'), ('pre', 'PreExpose')):
            if g(k):
                e[a] = True
        mes = {k: g(k) for k in ('LightType', 'Gain', 'UseTemperature', 'Kelvin', 'Shadow', 'IsFlickering', 'Amount', 'Speed',
                                 'ScatteringScale', 'Angle', 'LightChannelFlag') if g(k) not in (None, '', False)}
        if mes:
            e['mes'] = mes
        out[u] = e
        print(f"  {len(effs):4} {e['n']:52} I {e['I']:g} R {e['R']:g}", 'pla' if e.get('pla') else '', 'pre' if e.get('pre') else '', e.get('c', ''), mes)
    json.dump(out, open(os.path.join(FX, 'lights.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('plantilles de llum', len(out), '→ fx/lights.json')


def disc_glb(out, n=48, rings=8, rim=0.12):
    """disc d'1 m de radi al pla XZ (y = 0) per a la malla de la superfície: UV0 planar (u = x/2 + 0,5, v = 0,5 − z/2,
    com la caixa d'un decal), UV1 = UV0, COLOR_0 = blanc amb alfa 1 a dins que baixa a 0 a la vora (darrer `rim` del
    radi) [I: el joc genera la malla de cel·les de la superfície amb la vora fosa (EoCSurfaceMeshGenerate.bshd)]."""
    import math
    import numpy as np
    P, C, idx = [[0.0, 0.0, 0.0]], [[1, 1, 1, 1]], []
    for r in range(1, rings + 1):
        rr = r / rings
        a = 1.0 if rr <= 1 - rim else max(0.0, (1 - rr) / rim)
        for i in range(n):
            t = 2 * math.pi * i / n
            P.append([rr * math.cos(t), 0.0, rr * math.sin(t)])
            C.append([1, 1, 1, a])
    for i in range(n):
        idx += [0, 1 + (i + 1) % n, 1 + i]
    for r in range(1, rings):
        b0, b1 = 1 + (r - 1) * n, 1 + r * n
        for i in range(n):
            j = (i + 1) % n
            idx += [b0 + i, b0 + j, b1 + i, b0 + j, b1 + j, b1 + i]
    pos = np.array(P, np.float32)
    nor = np.tile(np.array([[0, 1, 0]], np.float32), (len(P), 1))
    uv = np.stack([pos[:, 0] * 0.5 + 0.5, 0.5 - pos[:, 2] * 0.5], 1).astype(np.float32)
    col = np.array(C, np.float32)
    ind = np.array(idx, np.uint32)
    bin_, views, accs, attrs = bytearray(), [], [], {}
    for name, a, typ in (('POSITION', pos, 'VEC3'), ('NORMAL', nor, 'VEC3'), ('TEXCOORD_0', uv, 'VEC2'),
                         ('TEXCOORD_1', uv, 'VEC2'), ('COLOR_0', col, 'VEC4')):
        off = len(bin_)
        bin_ += a.tobytes()
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': a.nbytes, 'target': 34962})
        acc = {'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(a), 'type': typ}
        if name == 'POSITION':
            acc['min'], acc['max'] = pos.min(0).tolist(), pos.max(0).tolist()
        accs.append(acc)
        attrs[name] = len(accs) - 1
    off = len(bin_)
    bin_ += ind.tobytes()
    views.append({'buffer': 0, 'byteOffset': off, 'byteLength': ind.nbytes, 'target': 34963})
    accs.append({'bufferView': len(views) - 1, 'componentType': 5125, 'count': len(ind), 'type': 'SCALAR'})
    gl = {'asset': {'version': '2.0', 'generator': 'divas3d export_fx.py disc_glb'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
          'nodes': [{'mesh': 0}], 'meshes': [{'primitives': [{'attributes': attrs, 'indices': len(accs) - 1}]}],
          'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    js = json.dumps(gl, separators=(',', ':')).encode()
    while len(js) % 4:
        js += b' '
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'wb') as fo:
        fo.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
        fo.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
        fo.write(struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))


def _v2(v, d=(0.0, 0.0)):
    try:
        a = [float(x) for x in str(v).split()]
        return a if len(a) == 2 else list(d)
    except ValueError:
        return list(d)


# mida d'una casella de la graella de superfícies del joc (la de l'AiGrid): 0,5 m [I: el joc la fa servir per a tota la
# lògica de superfícies; que `GridSize` es compti en caselles i no en metres és una hipòtesi, v729/notes.md]
SURFACE_TILE = 0.5

GRID_KEYS = ('GridSize', 'SpawnCell', 'SurfaceNeeded', 'RandomPlacement', 'Height', 'Scale', 'Rotation', 'SurfaceRadiusMax')


def surface_grid(vd, radius, rnd):
    """cel·les amb visual d'una entrada SurfaceVisualData → [(x, y, z, escala, gir)], en metres des del centre. Una graella
    de `GridSize` caselles de SURFACE_TILE m; `SpawnCell` = % de cel·les que en tenen; `SurfaceNeeded` = % de la cel·la que ha de ser superfície (sense,
    n'hi ha prou que hi sigui el centre); `RandomPlacement` = % de la cel·la que se'n pot apartar; `Height`, `Scale` i
    `Rotation` (graus), a l'atzar entre els dos valors [V camps de SurfaceTemplate (bg3se); I què vol dir cada un]"""
    g = float(vd.get('GridSize') or 1.0) * SURFACE_TILE
    h, sc, ro = _v2(vd.get('Height')), _v2(vd.get('Scale'), (1, 1)), _v2(vd.get('Rotation'))
    rp, cell = float(vd.get('RandomPlacement') or 0), float(vd.get('SpawnCell') or 100)
    need = float(vd.get('SurfaceNeeded') or 0)
    inside = lambda x, z: x * x + z * z <= radius * radius
    sub = [(k + 0.5) / 5 - 0.5 for k in range(5)]
    m, j, out = int(radius // g) + 1, rp / 100.0 * g, []
    for ix in range(-m, m + 1):
        for iz in range(-m, m + 1):
            x, z = ix * g, iz * g
            if need > 0:
                ok = sum(inside(x + a * g, z + b * g) for a in sub for b in sub) * 4 >= need
            else:
                ok = inside(x, z)
            if not ok or rnd.random() * 100 > cell:
                continue
            out.append((round(x + rnd.uniform(-j, j), 3), round(rnd.uniform(*h), 3), round(z + rnd.uniform(-j, j), 3),
                        round(rnd.uniform(*sc), 3), round(rnd.uniform(*ro), 1)))
    return out


def surface(fx, stype, radius, turns, done):
    """superfície del joc → efecte sintètic `SURFACE_<plantilla>` (mateix format que effects/*.json, perquè el
    reproductor el pinti): la malla de la superfície (disc del radi de CreateSurface) amb el DecalMaterial de la
    plantilla, i les InstanceVisual/FX/IntroFX repartides per les cel·les (`surface_grid`). Les entrades que són efectes
    (el fum d'un núvol, bombolles…) s'exporten com els altres i queden a `repartits`, amb un punt per cel·la."""
    import random
    T = surface_templates()
    t = T.get('Surface' + stype)
    if not t:
        return None, f'plantilla Surface{stype} no trobada'
    name = 'SURFACE_' + t['Name']
    dur = round(6.0 * float(turns), 3) if float(turns) > 0 else 6.0   # torns de 6 s; 0 = la del joc (DefaultLifeTime)
    if not os.path.exists(os.path.join(FX, DISC[3:])):
        disc_glb(os.path.join(FX, DISC[3:]))
    comps, notes, spread = [], [], []
    dm = t.get('DecalMaterial')
    mname = material(fx, dm) if dm else None
    if mname:
        comps.append({'tipus': 'Model', 'nom': 'DecalMaterial', 't0': 0.0, 't1': dur, 'pista': 0, 'malla': DISC, 'mat': mname,
                      'props': {'Offset': [0.0, 0.02, 0.0], 'Scale And Rotation.Uniform Scale': float(radius)},
                      'superficie': 'decal'})
    elif dm:
        notes.append(f'DecalMaterial {dm} fora de l\'índex')
    rnd = random.Random(t['Name'])
    for grp in ('IntroFX', 'FX', 'InstanceVisual'):
        for G in t.get(grp) or []:
            for vd in (G or {}).get(grp) or []:
                vis = vd.get('Visual')
                res = fx['idx'].get(vis) or {}
                if res.get('bank') == 'EffectBank' or vis in fx['byname']:
                    n = effect(fx, vis if res.get('bank') == 'EffectBank' else fx['byname'][vis], done)
                    pts = surface_grid(vd, radius, rnd)
                    if n and pts:
                        spread.append({'nom': n, 'grup': grp, 'punts': pts})
                    notes.append(f'{grp}: efecte {n or vis}, {len(pts) if n else 0} cel·les {({k: vd.get(k) for k in GRID_KEYS})}')
                    continue
                if res.get('bank') != 'VisualBank':
                    notes.append(f'{grp}: visual {vis} fora de l\'índex')
                    continue
                malla, vmat = mesh_file(fx, vis)
                vm = material(fx, vmat) if vmat else None
                pts = surface_grid(vd, radius, rnd)
                notes.append(f'{grp}: malla {malla}, {len(pts)} cel·les {({k: vd.get(k) for k in GRID_KEYS})}')
                for i, (x, y, z, sc, ro) in enumerate(pts):
                    comps.append({'tipus': 'Model', 'nom': f'{grp}_{i}', 't0': 0.0, 't1': dur, 'pista': 1,
                                  'malla': malla, 'mat': vm, 'superficie': grp,
                                  'props': {'Offset': [x, y, z], 'Scale And Rotation.Uniform Scale': sc,
                                            'Scale And Rotation.Initial Rotation': ro}})
    out = {'nom': name, 'lsfx': f'RootTemplates surface {t.get("MapKey")}', 'durada': dur, 'bucle': False,
           'fases': [{'d': dur, 'n': 1}], 'comps': comps,
           'superficie': {k: t.get(k) for k in ('Name', 'MapKey', 'SurfaceType', 'MaterialType', 'SurfaceCategory',
                                                'DecalMaterial', 'FadeInSpeed', 'FadeOutSpeed', 'DefaultLifeTime',
                                                'Summon', 'ObscuredStateOverride', 'SurfaceGrowTimer', 'EnableLightSpawning',
                                                'SpawnLightTemplateID', 'SpawnLightRandomVerticalRangeOffset')
                           if t.get(k) not in (None, '')}}
    out['superficie'].update({'radi': float(radius), 'torns': float(turns)})
    if spread:
        out['repartits'] = spread
    if notes:
        out['superficie']['notes'] = notes
    os.makedirs(os.path.join(FX, 'effects'), exist_ok=True)
    json.dump(out, open(os.path.join(FX, 'effects', name + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    done.add(name)
    return name, notes


def surfaces_of(E, entry):
    """CreateSurface(radi, torns, tipus[, …]) de SpellProperties/SpellSuccess → [(tipus, radi, torns)]."""
    out = []
    for k in ('SpellProperties', 'SpellSuccess'):
        for m in re.finditer(r'CreateSurface\(\s*([\d.]+)\s*,\s*([\d.-]+)\s*,\s*(\w+)', bs.field(E, entry, k) or ''):
            out.append((m.group(3), float(m.group(1)), float(m.group(2))))
    return out


# ── invocacions (ronda 3, agent 4): Summon(plantilla, torns, …) de SpellProperties → plantilla de personatge
# (RootTemplates) → CharacterVisual → VisualBank (GR2 i material) → malla posada amb el primer fotograma del clip
# d'estar quiet del seu esquelet, i els efectes que porta el clip d'aparèixer (UTIL_Spawn: esdeveniments d'efecte).
_GLB_CT = {5126: 'f4', 5125: 'u4', 5123: 'u2', 5121: 'u1'}
_GLB_NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def _glb_read(p):
    b = open(p, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', b[o:o + 4])[0]
    return j, b[o + 8:o + 8 + bl]


def _glb_acc(j, bin_, i):
    import numpy as np
    a = j['accessors'][i]
    v = j['bufferViews'][a['bufferView']]
    dt = np.dtype('<' + _GLB_CT[a['componentType']])
    n = _GLB_NC[a['type']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    st = v.get('byteStride')
    if st and st != n * dt.itemsize:
        raw = np.frombuffer(bin_, np.uint8, a['count'] * st, o).reshape(a['count'], st)[:, :n * dt.itemsize]
        arr = raw.copy().view(dt).reshape(a['count'], n)
    else:
        arr = np.frombuffer(bin_, dt, a['count'] * n, o).reshape(a['count'], n)
    if a.get('normalized'):
        return arr / np.iinfo(dt).max
    return arr.astype(np.float64) if dt.kind == 'f' else arr.astype(np.int64)


def _trs(n):
    import numpy as np
    if 'matrix' in n:
        return np.array(n['matrix'], float).reshape(4, 4).T
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    M = np.eye(4)
    M[:3, :3] = R * np.array(n.get('scale', [1, 1, 1]), float)
    M[:3, 3] = n.get('translation', [0, 0, 0])
    return M


def _write_glb(out, arrays, idx, gen, targets=None, extras=None):
    """GLB d'una sola malla (mateix format que dae_glb: el que llegeix fxMesh). `targets`: morph targets (llista de
    [(nom d'atribut, array de diferències)]), que GLTFLoader posa a `geometry.morphAttributes`; `extras` → mesh.extras."""
    bin_, views, accs, attrs = bytearray(), [], [], {}

    def put(name, a, typ):
        off = len(bin_)
        bin_.extend(a.tobytes())
        while len(bin_) % 4:
            bin_.append(0)
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': a.nbytes, 'target': 34962})
        acc = {'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(a), 'type': typ}
        if name == 'POSITION':
            acc['min'], acc['max'] = a.min(0).tolist(), a.max(0).tolist()
        accs.append(acc)
        return len(accs) - 1
    for name, a, typ in arrays:
        attrs[name] = put(name, a, typ)
    tg = [{name: put(name, a, 'VEC3') for name, a in t} for t in (targets or [])]
    off = len(bin_)
    bin_ += idx.tobytes()
    views.append({'buffer': 0, 'byteOffset': off, 'byteLength': idx.nbytes, 'target': 34963})
    accs.append({'bufferView': len(views) - 1, 'componentType': 5125, 'count': len(idx), 'type': 'SCALAR'})
    prim = {'attributes': attrs, 'indices': len(accs) - 1}
    mesh = {'primitives': [prim]}
    if tg:
        prim['targets'] = tg
        mesh['weights'] = [0.0] * len(tg)
    if extras:
        mesh['extras'] = extras
    gl = {'asset': {'version': '2.0', 'generator': gen}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
          'meshes': [mesh], 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    js = json.dumps(gl, separators=(',', ':')).encode()
    while len(js) % 4:
        js += b' '
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'wb') as fo:
        fo.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
        fo.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
        fo.write(struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))


def _clip_len(aj, ab):
    """durada (s) de la primera animació d'un GLB de Divine (0 sense animació)."""
    an = (aj.get('animations') or [None])[0]
    if not an:
        return 0.0
    return max(float(_glb_acc(aj, ab, an['samplers'][ch['sampler']]['input'])[-1, 0]) for ch in an['channels'])


def _pose_world(aj, ab, t):
    """matrius de món (nom d'os → 4×4) de l'esquelet del GLB amb el clip mostrejat a t (interpolació lineal; els quaternions
    amb nlerp). t = 0 dona el primer punt de control, com abans."""
    import numpy as np
    nodes = [dict(n) for n in aj['nodes']]
    an = (aj.get('animations') or [None])[0]
    if an:
        for ch in an['channels']:
            sm = an['samplers'][ch['sampler']]
            ti = _glb_acc(aj, ab, sm['input'])[:, 0]
            vo = _glb_acc(aj, ab, sm['output'])
            if t <= ti[0] or len(ti) == 1:
                val = vo[0]
            elif t >= ti[-1]:
                val = vo[len(ti) - 1]
            else:
                i = int(np.searchsorted(ti, t)) - 1
                u = 0.0 if sm.get('interpolation') == 'STEP' else (t - ti[i]) / max(ti[i + 1] - ti[i], 1e-9)
                a0, a1 = vo[i], vo[i + 1]
                if ch['target']['path'] == 'rotation':
                    if float(np.dot(a0, a1)) < 0:
                        a1 = -a1
                    val = a0 * (1 - u) + a1 * u
                    val = val / max(np.linalg.norm(val), 1e-12)
                else:
                    val = a0 * (1 - u) + a1 * u
            nd = nodes[ch['target']['node']]
            nd.pop('matrix', None)
            nd[ch['target']['path']] = [float(x) for x in val]
    par = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}

    def world(i):
        M = _trs(nodes[i])
        while i in par:
            i = par[i]
            M = _trs(nodes[i]) @ M
        return M
    return {nodes[i].get('name'): world(i) for i in range(len(nodes)) if nodes[i].get('name')}


def _skin(mj, mb, W):
    """pell lineal de les malles LOD 0 de mj amb les matrius de món W → (posicions, normals, uv, índexs)."""
    import numpy as np
    P, N, U, I, base = [], [], [], [], 0
    for nd in mj['nodes']:
        if 'mesh' not in nd or 'skin' not in nd or 'LOD' in (mj['meshes'][nd['mesh']].get('name') or ''):
            continue
        sk = mj['skins'][nd['skin']]
        ibm = _glb_acc(mj, mb, sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        S = np.array([W.get(mj['nodes'][jn].get('name'), np.eye(4)) @ ibm[k] for k, jn in enumerate(sk['joints'])])
        for pr in mj['meshes'][nd['mesh']]['primitives']:
            at = pr['attributes']
            p = _glb_acc(mj, mb, at['POSITION'])
            nrm = _glb_acc(mj, mb, at['NORMAL']) if 'NORMAL' in at else np.zeros_like(p)
            uv = _glb_acc(mj, mb, at['TEXCOORD_0']) if 'TEXCOORD_0' in at else np.zeros((len(p), 2))
            J = _glb_acc(mj, mb, at['JOINTS_0']).astype(int)
            Wt = _glb_acc(mj, mb, at['WEIGHTS_0'])
            M = np.einsum('nc,ncij->nij', Wt, S[J])
            P.append(np.einsum('nij,nj->ni', M[:, :3, :3], p) + M[:, :3, 3])
            n2 = np.einsum('nij,nj->ni', M[:, :3, :3], nrm)
            N.append(n2 / np.maximum(np.linalg.norm(n2, axis=1, keepdims=True), 1e-9))
            U.append(uv)
            idx = _glb_acc(mj, mb, pr['indices']).reshape(-1) if 'indices' in pr else np.arange(len(p))
            I.append(idx + base)
            base += len(p)
    if not P:
        return None
    return np.vstack(P).astype(np.float32), np.vstack(N).astype(np.float32), np.vstack(U).astype(np.float32), \
        np.concatenate(I).astype(np.uint32)


SUMMON_FPS = 12   # fotogrames per segon dels clips cuits de les invocacions (la mà: ~2,5 MB a 12)


def posed_mesh(mesh_glb, anim_glb, out, clips=()):
    """malla amb pell (GLB de Divine) → malla fixa amb la pose del primer fotograma del clip (GLB de Divine amb conform
    a l'esquelet base): pell lineal Σ w·(món(os) · inversa del lligam). Només el LOD 0 (malles sense «LOD» al nom).
    Torna la posició (món del personatge) de cada os del clip a la pose. [I: el primer punt de control de la corba de
    Granny és el valor a t = 0 (corbes fixades als extrems)]
    `clips` = [(nom, GLB del clip amb conform)]: cada clip es cuina a SUMMON_FPS com a morph targets (diferències respecte
    de la malla de base, posició i normal); torna també {nom: {de, n, fps, s}} (primer target, fotogrames, durada)."""
    import numpy as np
    mj, mb = _glb_read(mesh_glb)
    aj, ab = _glb_read(anim_glb)
    W = _pose_world(aj, ab, 0.0)
    sk = _skin(mj, mb, W)
    if sk is None:
        raise ValueError('sense malla amb pell: ' + mesh_glb)
    pos, nrm, uv0, idx = sk
    targets, frames = [], {}
    for name, glb in clips:
        cj, cb = _glb_read(glb)
        dur = _clip_len(cj, cb)
        n = max(2, int(round(dur * SUMMON_FPS)) + 1)
        frames[name] = {'de': len(targets), 'n': n, 'fps': SUMMON_FPS, 's': round(dur, 4)}
        for f in range(n):
            p2, n2, _, _ = _skin(mj, mb, _pose_world(cj, cb, dur * f / (n - 1)))
            targets.append([('POSITION', (p2 - pos).astype(np.float32)), ('NORMAL', (n2 - nrm).astype(np.float32))])
    _write_glb(out, [('POSITION', pos, 'VEC3'), ('NORMAL', nrm, 'VEC3'),
                     ('TEXCOORD_0', uv0, 'VEC2'), ('TEXCOORD_1', uv0.copy(), 'VEC2'),
                     ('COLOR_0', np.ones((len(pos), 4), np.float32), 'VEC4')],
               idx, 'divas3d export_fx.py posed_mesh', targets, {'fotogrames': frames} if frames else None)
    bones = {k: [round(float(x), 4) for x in M[:3, 3]] for k, M in W.items() if k.startswith('Dummy_')}
    box = [pos.min(0).round(4).tolist(), pos.max(0).round(4).tolist()]
    return (bones, box, frames) if clips else (bones, box)


def summons_of(E, entry):
    """Summon(plantilla, torns, …) de SpellProperties/SpellSuccess → [(plantilla, torns, condició, actiu, motiu)]. Qui
    llança a l'app no té cap passiva: IF(HasPassive(…)) no s'hi compleix, IF(not HasPassive(…)) sí [I: com conditions()].
    L'últim element són els estats que s'apliquen a la criatura."""
    out = []
    for k in ('SpellProperties', 'SpellSuccess'):
        for seg in (bs.field(E, entry, k) or '').split(';'):
            m = re.search(r'Summon\(\s*([0-9a-fA-F-]{36})\s*,\s*([^)]*)\)', seg)
            if not m:
                continue
            args = [a.strip().strip("'") for a in m.group(2).split(',')]
            cond = (re.search(r'IF\((.*)\):\s*Summon', seg) or [None, ''])[1]
            pos = re.findall(r'(?<!not )HasPassive\(\s*\'?(\w+)', cond)
            # Summon(plantilla, torns, AIHelper, ?, StackId, estats…): els estats van a la criatura invocada
            out.append((m.group(1), args[0], cond, not pos, [f'cal la passiva {p}' for p in pos], [a for a in args[4:] if a]))
    return out


def summon(fx, tpl, turns, done, statuses=(), S=None, meis=None):
    """invocació → efecte sintètic `SUMMON_<visual>` (format d'effects/*.json): un component Model amb la malla posada
    (fx/summon/<visual>.glb) i el material del VisualBank; a `invocacio`, les dades de la plantilla, els ossos Dummy_* a
    la pose i els efectes del clip d'aparèixer (esdeveniments TextKeyType 2: os, efecte, temps). Torna (nom, entrades
    dels efectes del clip, notes)."""
    import resolve
    notes = []
    p = resolve.plan(tpl)
    parts = [x for x in p['parts'] if x.get('gr2')]
    if not parts or not p['skeleton'].get('gr2'):
        return None, [], ['plantilla sense malla o esquelet']
    vis = parts[0]
    name = 'SUMMON_' + vis['name']
    skel_id = p['skeleton']['id']
    anims = resolve.banks.execute("SELECT name, json FROM res WHERE bank='AnimationBank' AND json LIKE ?",
                                  (f'%{skel_id}%',)).fetchall()
    pick = lambda *pats: next((a for pat in pats for a in sorted(anims) if re.search(pat, a[0])), None)
    idle = pick(r'IDLE_Still_Combat', r'IDLE_Still', r'IDLE')
    spawn = pick(r'UTIL_Spawn')
    work = os.path.join(CACHE, 'summon')
    os.makedirs(work, exist_ok=True)
    gr2 = [x['gr2'] for x in parts] + [p['skeleton']['gr2']]
    idle_gr2 = bs.s(json.loads(idle[1]).get('SourceFile')) if idle else None
    spawn_gr2 = bs.s(json.loads(spawn[1]).get('SourceFile')) if spawn else None
    src = _extract(gr2 + ([idle_gr2] if idle_gr2 else []))
    mesh_glb = os.path.join(work, os.path.basename(vis['gr2'])[:-4] + '.glb')
    if not os.path.exists(mesh_glb):
        bg3x.run(['-a', 'convert-model', '-s', os.path.abspath(src[0]), '-d', mesh_glb])
    anim_glb = mesh_glb
    if idle_gr2:
        anim_glb = os.path.join(work, os.path.basename(idle_gr2)[:-4] + '.glb')
        if not os.path.exists(anim_glb):
            bg3x.run(['-a', 'convert-model', '-s', os.path.abspath(src[-1]), '-d', anim_glb, '-e', 'conform',
                      '--conform-path', os.path.abspath(src[len(parts)])])
    else:
        notes.append('sense clip d\'estar quiet: pose de lligam')
    # clips cuits (la criatura es mou, v7.57): aparèixer un cop i estar quiet en bucle, com a morph targets
    clips = []
    if spawn_gr2 and spawn_gr2 != idle_gr2:
        sp_src = _extract([spawn_gr2])[0]
        spawn_glb = os.path.join(work, os.path.basename(spawn_gr2)[:-4] + '.glb')
        if not os.path.exists(spawn_glb):
            bg3x.run(['-a', 'convert-model', '-s', os.path.abspath(sp_src), '-d', spawn_glb, '-e', 'conform',
                      '--conform-path', os.path.abspath(src[len(parts)])])
        clips.append(('aparicio', spawn_glb))
    if idle_gr2:
        clips.append(('quiet', anim_glb))
    rel = f'fx/summon/{vis["name"]}.glb'
    got = posed_mesh(mesh_glb, anim_glb, os.path.join(FX, rel[3:]), clips)
    bones, bounds = got[0], got[1]
    frames = got[2] if len(got) > 2 else {}
    mid = next((o['material'] for o in vis['objects'] if o['lod'] == 0 and o['material']), None)
    mname = material(fx, mid) if mid else None
    if not mname:
        notes.append(f'material {mid} fora de l\'índex d\'efectes')
    dur = 6.0 * float(turns) if re.match(r'^[\d.]+$', turns or '') else 60.0   # «Permanent»: 60 s [I]
    comps = [{'tipus': 'Model', 'nom': 'cos', 't0': 0.0, 't1': dur, 'pista': 0, 'malla': rel, 'mat': mname,
              'props': {}, 'invocacio': 'cos'}]
    ents = []
    if spawn:
        for ev in json.loads(spawn[1]).get('Events') or []:
            if bs.s(ev.get('TextKeyType')) != 2:
                continue
            for pr in ev.get('Properties') or []:
                en, bone = bs.s(pr.get('Effect')), bs.s(pr.get('Bone')) or ''
                n = effect(fx, fx['byname'][en], done) if en in fx['byname'] else None
                if not n:
                    notes.append(f'efecte {en} del clip {spawn[0]} no trobat')
                    continue
                ents.append({'nom': n, 'actiu': True, 'ossos': [bone] if bone else [], 'font': [], 'invocacio': 'clip',
                             'retard': round(float(bs.s(ev.get('Time')) or 0), 4), 'clau': bs.s(ev.get('ID')),
                             'marques': ['HardAttach'] if bs.s(pr.get('HardAttach')) else []})
    # estats de la criatura (Summon(…, estats)): el seu StatusEffect, als seus ossos, des que apareix
    for st in statuses:
        se = bs.field(S, st, 'StatusEffect') if S else None
        if not se:
            continue
        effs, _ = field_effects(fx, se, meis, done)
        for e in effs:
            e.update({'invocacio': 'estat', 'estat': st, 'retard': 0.0})
            ents.append(e)
    t = resolve.find_template(tpl)
    out = {'nom': name, 'lsfx': f'RootTemplates character {tpl}', 'durada': dur, 'bucle': False,
           'fases': [{'d': dur, 'n': 1}], 'comps': comps,
           'invocacio': {'plantilla': tpl, 'nom': t[1] if t else None, 'visual': vis['name'], 'gr2': vis['gr2'],
                         'esquelet': p['skeleton']['gr2'], 'pose': idle[0] if idle else None,
                         'aparicio': spawn[0] if spawn else None, 'ossos': bones, 'caixa': bounds, 'torns': turns}}
    if frames:
        out['invocacio']['fotogrames'] = frames
    if notes:
        out['invocacio']['notes'] = notes
    json.dump(out, open(os.path.join(FX, 'effects', name + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    done.add(name)
    return name, ents, notes


def keys_by_rig(E, sm, typ):
    """claus de text (VFX_Prepare_*, VFX_Somatic_*, Cast…) dels clips que fa cada esquelet per a aquesta màgia (A2)."""
    out = {}
    for rig, rm in (sm.get('rigs') or {}).items():
        got = rm.get(typ)
        if not got:
            continue
        ent = got.get('bg3') or sm['conjurs'][typ]['bg3']
        k = bs.rig_keys(rig, bs.field(E, ent, 'SpellAnimation'))
        if k:
            out[rig] = k
    return out


def main(argv):
    if '--llums' in argv:
        return light_templates()
    want = [a for a in argv if not a.startswith('--')]
    sm = bs.jload(os.path.join(SHEETS, 'spells-map.json'))
    E = bs.spells()
    fx = bs.fx_index()
    meis = bs.mei_paths()
    tm = bs.projectile_templates()
    S = bs.statuses()
    os.makedirs(FX, exist_ok=True)
    sp_path = os.path.join(FX, 'spells.json')
    spells = bs.jload(sp_path) if os.path.exists(sp_path) else {}
    mp = os.path.join(FX, 'materials.json')
    # amb una llista de tipus es conserven els materials de les altres màgies; sense, es refan tots
    if want and os.path.exists(mp):
        MATS.update(bs.jload(mp))
    done = set()
    for typ in [t for t in bs.TYPES if not want or t in want]:
        entry = (sm['conjurs'].get(typ) or {}).get('bg3')
        if not entry or entry not in E:
            continue
        fases, proj = roles(fx, E, entry, meis, tm, S, done)
        for stype, radius, turns in surfaces_of(E, entry):
            n, notes = surface(fx, stype, radius, turns, done)
            if n:
                fases['superficie'] = {'camp': f'CreateSurface({radius:g},{turns:g},{stype})', 'qui': 'posicio',
                                       'efectes': [{'nom': n, 'actiu': True, 'ossos': [], 'font': []}]}
            else:
                fases['superficie_absent'] = {'camp': f'CreateSurface {stype}', 'efectes': [], 'nota': notes}
        # invocació (fase nova «invocacio»: el codi v6.95 la carrega però no la pinta)
        for tpl, turns, cond, on, why, sts in summons_of(E, entry):
            if not on or 'invocacio' in fases:
                continue
            n, ents, notes = summon(fx, tpl, turns, done, sts, S, meis)
            if n:
                fases['invocacio'] = {'camp': f'Summon({tpl},{turns})' + (f' IF({cond})' if cond else ''), 'qui': 'posicio',
                                      'efectes': [{'nom': n, 'actiu': True, 'ossos': [], 'font': [], 'invocacio': 'cos'}] + ents}
                if notes:
                    fases['invocacio']['nota'] = notes
        sp = {'bg3': entry, 'fases': fases,
              'stats': {k: bs.field(E, entry, k) for k in STATS if bs.field(E, entry, k) not in (None, '')},
              'claus': keys_by_rig(E, sm, typ)}
        if proj:
            sp['projectil'] = proj
        if bs.TYPES[typ].get('nota'):
            sp['nota'] = bs.TYPES[typ]['nota']
        spells[typ] = sp
        print(f'{typ:18} {entry:32}', {k: f'{sum(e["actiu"] for e in v["efectes"])}/{len(v["efectes"])}' for k, v in fases.items()})
        json.dump(MATS, open(mp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        json.dump(spells, open(sp_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if TEX_MISS:
        json.dump(sorted(TEX_MISS), open(os.path.join(FX, 'tex_absents.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
        print('textures absents', len(TEX_MISS), '→ fx/tex_absents.json')
    light_templates()
    print('efectes', len(done), '· materials', len(MATS))


if __name__ == '__main__':
    main(sys.argv[1:])
