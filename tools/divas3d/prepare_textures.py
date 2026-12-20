"""Prepara les textures d'un pla (resolve.py) en PNG llestos per a glTF.

  python prepare_textures.py <pla.json>   → escriu <pla>.tex.json amb les rutes dels PNG

Per a cada material:
  · textura virtual (GTex): s'extreu el .gts + .gtp i vtextract en treu les capes 0/1/2.
      capa 0 = color (RGB, A), capa 1 = normal (X a l'alfa, Y al verd), capa 2 = físic
      (R metall, G rugositat, B oclusió)  [verificat visualment amb el llop, 2026-12-19]
  · textures normals (.dds): texconv → PNG.
Sortida glTF: *_bm.png (sRGB, alfa si cal), *_nm.png (OpenGL, Y amunt), *_pm.png (R oclusió,
G rugositat, B metall)."""
import json, os, subprocess, sys
import numpy as np
from PIL import Image
import bg3x
from divas3d_config import TEXCONV, BUILD, TOOLS

VTEXTRACT = os.path.join(TOOLS, 'lslib', 'Packed', 'Tools', 'vtextract.exe')
MAX = 2048
FLIP_GREEN = False   # canvia-ho si el relleu surt invertit amb la llum de prova


def dds_png(dds_abs, outdir):
    os.makedirs(outdir, exist_ok=True)
    out = os.path.join(outdir, os.path.splitext(os.path.basename(dds_abs))[0] + '.png')
    if not os.path.exists(out):
        r = subprocess.run([TEXCONV, '-nologo', '-y', '-ft', 'png', '-f', 'R8G8B8A8_UNORM', dds_abs, '-o', outdir],
                           capture_output=True, text=True)
        if not os.path.exists(out):
            raise RuntimeError(f'texconv {dds_abs}: {r.stdout[-300:]}')
    return out


def load(p):
    im = Image.open(p).convert('RGBA')
    if max(im.size) > MAX:
        im = im.resize((MAX, MAX * im.size[1] // im.size[0]), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255.0


def save(a, p, mode='RGBA'):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), mode).save(p)
    return p


def normal_from(x, y):
    x = x * 2 - 1
    y = y * 2 - 1
    if FLIP_GREEN:
        y = -y
    z = np.sqrt(np.clip(1 - x * x - y * y, 0, 1))
    return np.stack([x * 0.5 + 0.5, y * 0.5 + 0.5, z * 0.5 + 0.5], -1)


# Màscara de color de roba i armadura (MSKColor / MSKcloth): cada regió porta un to pur i cada to és un
# paràmetre de color del material (taula de bg3.wiki, Modding:Clothing_Texture_Maps). Negre = sense tint.
MSK_TONES = {
    'Cloth_Primary': (1, .5, 0), 'Cloth_Secondary': (1, 0, 0), 'Cloth_Tertiary': (1, .5, .5),
    'Leather_Primary': (.5, 0, 1), 'Leather_Secondary': (0, 0, 1), 'Leather_Tertiary': (.5, .5, 1),
    'Metal_Primary': (0, 1, .5), 'Metal_Secondary': (0, 1, 0), 'Metal_Tertiary': (.5, 1, .5),
    'Accent_Color': (1, 0, .5), 'Custom_1': (0, .5, 1), 'Custom_2': (.5, 1, 0),
}
TINT_GREY = 0.6   # albedo lineal que es considera «neutre»: el tint multiplica albedo/TINT_GREY


def srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def vec3(s):
    try:
        v = [float(x) for x in str(s).split()]
        return np.array(v[:3], np.float32) if len(v) >= 3 else None
    except ValueError:
        return None


def apply_tints(bm, msk, vectors):
    """bm: albedo sRGB (H,W,4); msk: màscara (H,W,4). Retorna l'albedo tenyit i quants paràmetres s'han fet servir."""
    if msk.shape[:2] != bm.shape[:2]:
        msk = np.asarray(Image.fromarray((msk * 255).astype(np.uint8)).resize(bm.shape[1::-1], Image.NEAREST)) / 255.0
    q = np.round(msk[..., :3] * 2) / 2
    lin = srgb_to_lin(bm[..., :3])
    used = []
    for name, tone in MSK_TONES.items():
        col = vec3(vectors.get(name))
        if col is None:
            continue
        sel = np.all(np.abs(q - np.array(tone)) < 0.01, -1)
        if not sel.any():
            continue
        lin[sel] = np.clip(lin[sel] / TINT_GREY * col, 0, 1)
        used.append(name)
    out = bm.copy()
    out[..., :3] = lin_to_srgb(lin)
    return out, used


# Màscara de pesos (MSKcloth dels shaders CHAR_BASE_*_MSK_* i del pelatge): R, G i B són quant pesa
# Color_01, Color_02 i Color_03 a cada punt; on la suma és 0 (boca, nas, ungles) l'albedo queda igual.
WEIGHT_TINTS = ('Color_01', 'Color_02', 'Color_03')


def apply_weight_tint(bm, msk, vectors):
    """Tint per pesos: l'albedo lineal es multiplica per la barreja dels colors. Retorna (albedo, usats)."""
    cols = [vec3(vectors.get(n)) for n in WEIGHT_TINTS]
    if all(c is None for c in cols):
        return bm, []
    if msk.shape[:2] != bm.shape[:2]:
        msk = np.asarray(Image.fromarray((msk * 255).astype(np.uint8)).resize(bm.shape[1::-1], Image.BILINEAR)) / 255.0
    w = msk[..., :3].astype(np.float32)
    tot = w.sum(-1, keepdims=True)
    w = np.where(tot > 1, w / np.maximum(tot, 1e-6), w)
    s = np.clip(w.sum(-1, keepdims=True), 0, 1)
    mix = np.zeros(bm.shape[:2] + (3,), np.float32)
    used = []
    for i, (n, c) in enumerate(zip(WEIGHT_TINTS, cols)):
        if c is None:
            c = np.ones(3, np.float32)
        else:
            used.append(n)
        mix += w[..., i:i + 1] * c
    lin = srgb_to_lin(bm[..., :3]) * ((1 - s) + mix)
    out = bm.copy()
    out[..., :3] = lin_to_srgb(lin)
    return out, used


def cv_vectors(cv_name):
    """Colors que el CharacterVisual imposa a tots els seus materials (MaterialOverrides: paràmetres i
    presets). P. ex. WOLF_Brown_A canvia Color_01..03; WOLF_A no en canvia cap."""
    import sqlite3
    from divas3d_config import INDEX
    if not cv_name:
        return {}
    db = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
    val = lambda x: x.get('value') if isinstance(x, dict) else x
    r = db.execute("SELECT json FROM res WHERE bank='CharacterVisualBank' AND name=?", (cv_name,)).fetchone()
    vecs = {}
    if not r:
        return vecs
    def take(ps):
        for p in ps or []:
            if val(p.get('Enabled')) is not False and val(p.get('Parameter')):
                vecs[val(p.get('Parameter'))] = val(p.get('Value'))
    for mo in json.loads(r[0]).get('MaterialOverrides', []):
        for mp in mo.get('MaterialPresets', []) or []:
            for o in (mp.get('Object') or []):
                pr = db.execute("SELECT json FROM res WHERE id=? AND bank='MaterialPresetBank'",
                                (val(o.get('MaterialPresetResource')),)).fetchone()
                for pre in (json.loads(pr[0]).get('Presets', []) if pr else []):
                    take((pre.get('Vector3Parameters') or []) + (pre.get('VectorParameters') or []))
        take((mo.get('Vector3Parameters') or []) + (mo.get('VectorParameters') or []))
    return vecs


def skin_albedo(hmvy, vectors, scalars):
    """Pell de BG3 (CHAR_Skin_*): el color surt de la textura HMVY (R hemoglobina, G melanina, B venes,
    A groguesa) barrejada amb els colors del material. Aproximació: es parteix d'un to clar i cada pigment
    hi tira amb la seva quantitat; resultat en sRGB."""
    def col(n, d):
        v = vec3(vectors.get(n))
        return v if v is not None else np.array(d, np.float32)
    def amt(n, d):
        try:
            return float(scalars.get(n, d))
        except (TypeError, ValueError):
            return d
    base = np.ones(hmvy.shape[:2] + (3,), np.float32) * 0.8
    layers = [('YellowingColor', (1, .62, 0), 'YellowingAmount', 3),
              ('VeinColor', (0, .27, .59), 'VeinAmount', 2),
              ('HemoglobinColor', (.59, .01, .01), 'HemoglobinAmount', 0),
              ('MelaninColor', (.019, .008, .001), 'MelaninAmount', 1)]
    for cname, cd, aname, ch in layers:
        w = np.clip(hmvy[..., ch:ch + 1] * amt(aname, 0.5), 0, 1)
        base = base * (1 - w) + col(cname, cd) * w
    return lin_to_srgb(base)


def creature_skin(hmvy):
    """Pell de criatura (CHAR_Skin_Head_Creature, p. ex. goblins): la HMVY ja porta el color de l'espècie
    (verd, llavis, orelles). Es fa servir com a albedo, una mica dessaturat i enfosquit perquè el verd
    pur de la textura no surti fluorescent. Aproximació: colors_tint = aprox."""
    rgb = hmvy[..., :3]
    lum = (rgb * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(-1, keepdims=True)
    # cap a un verd sàlvia apagat (v6.38: abans sortia verd llimona): poca saturació, i el contrast de la
    # lluminositat es reforça una mica perquè no quedi pla
    lum = np.clip((lum - lum.mean()) * 1.6 + lum.mean(), 0, 1)
    return np.clip((rgb * 0.3 + lum * 0.7) * np.array([0.88, 0.74, 0.70], np.float32), 0, 1)


def outfit_colors(cv_name):
    """Colors de l'equip quan el material no en porta: el preset de color («02 Colour») que fa servir el
    CharacterVisual o una variant seva (mateix nom + sufix). Retorna (vectors, nom)."""
    import sqlite3
    from divas3d_config import INDEX
    db = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
    val = lambda x: x.get('value') if isinstance(x, dict) else x
    rows = db.execute("SELECT name, json FROM res WHERE bank='CharacterVisualBank' AND (name=? OR name LIKE ?) ORDER BY name<>?, name",
                      (cv_name, cv_name + '%', cv_name)).fetchall()
    for _, j in rows:
        for mo in json.loads(j).get('MaterialOverrides', []):
            for mp in mo.get('MaterialPresets', []) or []:
                for o in (mp.get('Object') or []):
                    pid = val(o.get('MaterialPresetResource'))
                    if not pid:
                        continue
                    r = db.execute("SELECT name, json FROM res WHERE id=? AND bank='MaterialPresetBank'", (pid,)).fetchone()
                    if not r:
                        continue
                    vecs = {}
                    for pr in json.loads(r[1]).get('Presets', []):
                        for p in (pr.get('Vector3Parameters') or []) + (pr.get('VectorParameters') or []):
                            if val(p.get('Enabled')) is not False and val(p.get('Parameter')) in MSK_TONES:
                                vecs[val(p.get('Parameter'))] = val(p.get('Value'))
                    if vecs:
                        return vecs, r[0]
    return {}, None


def tex_png(t, work):
    bg3x.extract([t['dds']])
    return load(dds_png(bg3x.local(t['dds']), os.path.join(work, 'dds')))


def vt_layers(gtex, workdir):
    gtp = bg3x.find('name LIKE ?', (f'%\\_{gtex}.gtp',))
    gtp = [r for r in gtp if r[1].lower().endswith(f'_{gtex}.gtp')] or bg3x.find('name LIKE ?', (f'%{gtex}.gtp',))
    if not gtp:
        raise FileNotFoundError(f'gtp {gtex}')
    gtp_path = gtp[0][1]
    gts_path = gtp_path[: -len(f'_{gtex}.gtp')] + '.gts'
    bg3x.extract([gts_path, gtp_path])
    outdir = os.path.join(workdir, 'vt')
    os.makedirs(outdir, exist_ok=True)
    have = [os.path.join(outdir, f'{gtex}_{i}.dds') for i in range(3)]
    if not all(os.path.exists(h) for h in have):
        r = subprocess.run([VTEXTRACT, bg3x.local(gts_path), outdir, gtex], capture_output=True, text=True)
        print(r.stdout.strip())
    return [dds_png(h, outdir) if os.path.exists(h) else None for h in have]


def prepare(plan_path):
    plan = json.load(open(plan_path, encoding='utf-8'))
    work = os.path.join(BUILD, 'tex', plan['id'])
    os.makedirs(work, exist_ok=True)
    cv_name = (plan.get('character_visual') or {}).get('name') or ''
    outfit, outfit_name = outfit_colors(cv_name)
    cv_vecs = cv_vectors(cv_name)
    # el pelatge agafa el color del cos (Body_color_texture) ja tenyit amb els colors del material del cos
    body_vecs = {}
    for m in plan['materials'].values():
        if 'fur' not in (m.get('shader') or '').lower() and any(k in (m.get('vectors') or {}) for k in WEIGHT_TINTS):
            body_vecs = dict(m.get('vectors') or {})
            break
    for mid, m in plan['materials'].items():
        name = (m.get('name') or mid).replace(' ', '_')
        out = {}
        shader = (m.get('shader') or '').lower()
        try:
            if m.get('vt'):
                l0, l1, l2 = vt_layers(m['vt']['gtex'], work)
                if l0:
                    out['bm'] = save(load(l0), os.path.join(work, f'{name}_bm.png'))
                if l1:
                    a = load(l1)
                    out['nm'] = save(normal_from(a[..., 3], a[..., 1]), os.path.join(work, f'{name}_nm.png'), 'RGB')
                if l2:
                    a = load(l2)
                    pm = np.stack([a[..., 2], a[..., 1], a[..., 0]], -1)
                    out['pm'] = save(pm, os.path.join(work, f'{name}_pm.png'), 'RGB')
            for pname, t in m.get('textures', {}).items():
                if not t.get('dds'):
                    continue
                low = pname.lower()
                is_bm = t.get('role') == 'BM'
                is_nm = t.get('role') == 'NM' and 'wrinkle' not in low
                is_fur_mask = 'fur' in shader and low == 'idmsk'
                if not (is_bm or is_nm or is_fur_mask) or (is_bm and 'bm' in out):
                    continue
                bg3x.extract([t['dds']])
                png = dds_png(bg3x.local(t['dds']), os.path.join(work, 'dds'))
                if is_bm:
                    out['bm'] = save(load(png), os.path.join(work, f'{name}_bm.png'))
                elif is_nm:
                    a = load(png)
                    out['nm'] = save(normal_from(a[..., 0], a[..., 1]), os.path.join(work, f'{name}_nm.png'), 'RGB')
                elif is_fur_mask:
                    a = load(png)
                    out['mask'] = save(a[..., 0], os.path.join(work, f'{name}_mask.png'), 'L')
            # Tints (prompt §6.6.4): pell sense textura de color → de la HMVY; roba/armadura → màscara MSKColor.
            tex = m.get('textures', {})
            hm = tex.get('HMVY')
            if 'bm' not in out and hm and hm.get('dds'):
                a = tex_png(hm, work)
                rgb = creature_skin(a) if 'creature' in shader else skin_albedo(a, m.get('vectors', {}), m.get('scalars', {}))
                out['bm'] = save(np.concatenate([rgb, np.ones(rgb.shape[:2] + (1,), np.float32)], -1), os.path.join(work, f'{name}_bm.png'))
                out['tint'] = 'aprox (pell de la HMVY)'
            mk = tex.get('MSKColor')
            if out.get('bm') and mk and mk.get('dds'):
                used, src = [], 'material'
                vecs = m.get('vectors', {})
                if not any(k in MSK_TONES for k in vecs) and outfit:
                    vecs, src = outfit, f'preset {outfit_name}'
                if any(k in MSK_TONES for k in vecs):
                    bm, used = apply_tints(load(out['bm']), tex_png(mk, work), vecs)
                    if used:
                        save(bm, out['bm'])
                out['tint'] = (f'màscara ({src}): ' + ', '.join(used)) if used else 'textura (sense colors)'
            mc = tex.get('MSKcloth')
            if out.get('bm') and mc and mc.get('dds'):
                vecs = dict(body_vecs if 'fur' in shader else (m.get('vectors') or {}))
                vecs.update({k: v for k, v in cv_vecs.items() if k in WEIGHT_TINTS})
                bm, used = apply_weight_tint(load(out['bm']), tex_png(mc, work), vecs)
                if used:
                    save(bm, out['bm'])
                    src = 'cos' if 'fur' in shader else 'material'
                    out['tint'] = f'pesos ({src}' + (f' + {cv_name}' if any(k in cv_vecs for k in WEIGHT_TINTS) else '') + '): ' + ', '.join(used)
        except Exception as e:
            out['error'] = str(e)[:300]
            print('ERR', name, e)
        alpha = 'cut' if ('alphatested' in shader or 'fur' in shader or 'hair' in shader) else 'opaque'
        # Materials que el motor no pinta: Helper_Invisible, i els que no són al MaterialBank (malles intermèdies
        # de la simulació de roba, que surten com un tros de roba blanca).
        if 'helper_invisible' in shader or m.get('estat') == 'no_resol':
            alpha = 'hide'
        elif 'lashesshadow' in shader or 'eyeshadow' in name.lower():
            alpha = 'hide'
        m['out'] = out
        m['alpha'] = m.get('alpha') or alpha
        m['double_sided'] = alpha == 'cut'
        print(name, alpha, {k: os.path.basename(x) if isinstance(x, str) and k != 'error' else x for k, x in out.items()})
    dst = plan_path.replace('.json', '.tex.json')
    json.dump(plan, open(dst, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    return dst


if __name__ == '__main__':
    print(prepare(sys.argv[1]))
