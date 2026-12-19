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
        except Exception as e:
            out['error'] = str(e)[:300]
            print('ERR', name, e)
        alpha = 'cut' if ('alphatested' in shader or 'fur' in shader or 'hair' in shader) else 'opaque'
        if 'lashesshadow' in shader or 'eyeshadow' in name.lower():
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
