"""Prepara les textures d'un pla (resolve.py) en PNG llestos per a glTF.

  python prepare_textures.py <pla.json>   → escriu <pla>.tex.json amb les rutes dels PNG

Per a cada material:
  · textura virtual (GTex): s'extreu el .gts + .gtp i vtextract en treu les capes 0/1/2.
      capa 0 = color (RGB, A), capa 1 = normal (X a l'alfa, Y al verd), capa 2 = físic
      (R metall, G rugositat, B oclusió)  [verificat visualment amb el llop, 2026-12-19]
  · textures normals (.dds): texconv → PNG.
Sortida glTF: *_bm.png (sRGB, alfa si cal), *_nm.png (OpenGL, Y amunt), *_pm.png (R oclusió,
G rugositat, B metall)."""
import json, os, re, subprocess, sys
import numpy as np
import zlib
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


def _lin_oklab(c):
    m1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]], np.float32)
    m2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]], np.float32)
    return np.cbrt(np.maximum(c @ m1.T, 0)) @ m2.T


def _oklab_lin(c):
    m2i = np.array([[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728],
                    [1, -0.0894841775, -1.2914855480]], np.float32)
    m1i = np.array([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965],
                    [-0.0041960863, -0.7034186147, 1.7076147010]], np.float32)
    return (c @ m2i.T) ** 3 @ m1i.T


def recolor(rgb, r):
    """Recolorit natural (compose `recolor`, v7.60): canvia el to de la textura a l'espai OKLab i en conserva
    la lluminositat i les variacions, perquè un drac vermell passi a blau o verd sense semblar pintat a sobre.
    r = {"to_hue": graus OKLab (blau ~250, verd ~145, vermell ~30), "spread": quant es conserva la variació de
    to (0,4), "sat": ×croma, "light": ×lluminositat, "min_chroma": per sota, el píxel és neutre i només el
    toca `light`, "tint": [r,g,b] sRGB que es barreja (multiplicat) amb `tint_mix`}."""
    lab = _lin_oklab(srgb_to_lin(rgb[..., :3]).reshape(-1, 3))
    L, a, b = lab[:, 0], lab[:, 1], lab[:, 2]
    C, h = np.hypot(a, b), np.arctan2(b, a)
    w = np.clip(C / max(r.get('min_chroma', 0.02), 1e-4), 0, 1)
    if 'to_hue' in r:
        # to mitjà ponderat per la croma; la diferència de cada píxel s'escala amb `spread`
        hm = np.arctan2((np.sin(h) * C).sum(), (np.cos(h) * C).sum())
        d = np.angle(np.exp(1j * (h - hm)))
        hn = np.radians(r['to_hue']) + d * r.get('spread', 0.4)
        h = np.where(w > 0, hn, h)
    elif 'hue' in r:
        h = h + np.radians(r['hue']) * w
    C = C * (1 + (r.get('sat', 1.0) - 1) * w)
    L = np.clip(L * r.get('light', 1.0) + r.get('lift', 0.0), 0, 1)
    out = _oklab_lin(np.stack([L, C * np.cos(h), C * np.sin(h)], -1)).reshape(rgb.shape[:-1] + (3,))
    if r.get('tint'):
        t = srgb_to_lin(np.array(r['tint'], np.float32))
        k = r.get('tint_mix', 0.5)
        out = out * (1 - k) + out * t / max(float(t.mean()), 1e-3) * k
    res = rgb.copy()
    res[..., :3] = lin_to_srgb(np.clip(out, 0, 1))
    return res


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


def skin_albedo(hmvy, vectors, scalars, clea=None, brow=None, marques=None, seed=0):
    """Pell de BG3 (CHAR_Skin_*): no porta textura de color. HMVY = màscares on es concentra cada pigment
    (R hemoglobina: llavis, orelles, nas; G melanina; B venes; A groguesa/pigues) i CLEA = detall (R cavitats
    i porus, G celles, B llavis, A oclusió). Aproximació: to de pell clar → melanina (enfosqueix) → toc
    vermell, blavós i groguenc per les màscares → celles amb el color del cabell, llavis, cavitats i
    oclusió. Resultat en sRGB. (Fase 9: abans només es barrejava la HMVY amb colors purs i la cara sortia
    tacada de vermell, sense celles ni detall.)"""
    def col(n, d):
        v = vec3(vectors.get(n))
        return v if v is not None else np.array(d, np.float32)
    def amt(n, d):
        try:
            return float(scalars.get(n, d))
        except (TypeError, ValueError):
            return d
    sh = hmvy.shape[:2] + (1,)
    H, M, V, Y = (hmvy[..., i:i + 1] for i in range(4))
    base = np.ones(sh, np.float32) * np.array([0.70, 0.46, 0.34], np.float32)      # lineal, pell clara
    mel = np.clip(M * amt('MelaninAmount', 0.3) * 0.75, 0, 0.92)
    base = base * (1 - mel) + col('MelaninColor', (.019, .008, .001)) * 4 * mel
    base = base * (1 - np.clip(H * amt('HemoglobinAmount', 0.5) * 0.7, 0, 1) * np.array([0, .45, .5], np.float32))
    base = base * (1 - np.clip(V * amt('VeinAmount', 0.5) * 0.12, 0, 1) * np.array([.4, .2, 0], np.float32))
    base = base * (1 - np.clip(Y * amt('YellowingAmount', 0.3) * 0.5, 0, 1) * np.array([.1, .3, .6], np.float32))
    if clea is not None:
        if clea.shape[:2] != sh[:2]:
            from PIL import Image
            clea = np.stack([np.asarray(Image.fromarray((clea[..., c] * 255).astype('uint8')).resize(sh[1::-1]),
                                        np.float32) / 255 for c in range(4)], -1)
        cav, brows, lips, ao = (clea[..., i:i + 1] for i in range(4))
        base = base * (1 - lips * 0.35 * np.array([0.1, .5, .45], np.float32))
        b = srgb_to_lin(np.array(brow if brow is not None else HAIR_DEFAULT, np.float32)) * 0.7
        brows = np.clip(brows * 1.6, 0, 0.9)
        base = base * (1 - brows) + b * brows
        base = base * (0.55 + 0.45 * cav) * (0.45 + 0.55 * ao)
    if marques:
        base = skin_marks(base, M, H, clea, marques, seed)
    return lin_to_srgb(np.clip(base, 0, 1))


SKIN_MARQUES = {'variacio': 0.0, 'pigues': 0.25, 'lunars': 2}   # v7.57: les taques de to (variacio) es dibuixen per
# textura i no quadren a la costura cap-cos, i a 1,0 semblaven una malaltia: ara no n'hi ha per defecte


def _blur(x, r):
    k = max(1, int(r))
    # caixa separable (prou per a soroll suau)
    c = np.cumsum(np.pad(x, ((k, k), (0, 0)), mode='wrap'), 0)
    x = (c[2 * k:] - c[:-2 * k]) / (2 * k)
    c = np.cumsum(np.pad(x, ((0, 0), (k, k)), mode='wrap'), 1)
    return (c[:, 2 * k:] - c[:, :-2 * k]) / (2 * k)


def skin_marks(base, M, H, clea, m, seed):
    """Varietat de pell (v7.22, compose `skin_marques`, molt subtil per defecte): `variacio` (taques de to
    suaus, més o menys sang), `pigues` (pics de melanina on la HMVY ja en posa) i `lunars` (quants lunars
    petits, on no hi ha celles, llavis ni ulls). Cada personatge té el seu dibuix (llavor = id del model)."""
    m = dict(SKIN_MARQUES, **(m or {}))
    rng = np.random.default_rng(seed)
    hh, ww = base.shape[:2]
    if float(m['variacio']) > 0:
        n = _blur(rng.standard_normal((hh, ww)).astype(np.float32), ww / 48)
        n = _blur(n, ww / 96)
        n = (n / (n.std() + 1e-6))[..., None]
        base = base * (1 + float(m['variacio']) * 0.12 * np.clip(n, -2.5, 2.5) * np.array([0.45, 1.0, 0.9], np.float32))
    if float(m['pigues']) > 0:
        sp = rng.random((hh, ww)).astype(np.float32)
        sp = (sp > 1 - 0.0035 * float(m['pigues'])).astype(np.float32)
        sp = np.clip(_blur(sp, max(1, ww / 700)) * 6, 0, 1)
        where = np.clip(M[..., 0] * 1.5, 0, 1)
        if clea is not None:
            where = where * np.clip(1 - clea[..., 1] * 3, 0, 1) * np.clip(1 - clea[..., 2] * 3, 0, 1)
        a = np.clip(sp * where * 0.45, 0, 0.45)[..., None]
        base = base * (1 - a * np.array([0.35, 0.55, 0.65], np.float32))
    k = int(m['lunars'] or 0)
    if k > 0 and clea is not None:
        ok = (clea[..., 3] > 0.85) & (clea[..., 1] < 0.03) & (clea[..., 2] < 0.03) & (H[..., 0] < 0.5) & (M[..., 0] > 0.15)
        ys, xs = np.nonzero(ok[::8, ::8])
        if len(ys):
            yy, xx = np.mgrid[0:hh, 0:ww]
            for i in rng.choice(len(ys), size=min(k, len(ys)), replace=False):
                cy, cx = ys[i] * 8, xs[i] * 8
                r = ww / 650 * (0.8 + 0.6 * rng.random())
                y0, y1, x0, x1 = max(0, int(cy - 4 * r)), min(hh, int(cy + 4 * r)), max(0, int(cx - 4 * r)), min(ww, int(cx + 4 * r))
                d2 = ((yy[y0:y1, x0:x1] - cy) ** 2 + (xx[y0:y1, x0:x1] - cx) ** 2) / (r * r)
                a = np.clip(1.4 - d2, 0, 1)[..., None] * 0.65
                base[y0:y1, x0:x1] = base[y0:y1, x0:x1] * (1 - a * np.array([0.55, 0.7, 0.75], np.float32))
    return base


def eye_albedo(region, colors, vectors, scalars):
    """Ull de BG3 (CHAR_Eye_Parallax): sense textura de color. ColorsMask: R escleròtica (amb venetes), G dibuix
    de l'iris, B anell del límbus, A segon color de l'iris (vora de la pupil·la). RegionMask: R ombra de la
    parpella, B pupil·la (negre), A disc de la còrnia/iris. Aproximació, en sRGB."""
    def col(n, d):
        v = vec3(vectors.get(n))
        return v if v is not None else np.array(d, np.float32)
    sec = float(scalars.get('SecondaryColourIntensity', 1.0) or 0)
    sclera = np.clip(col('Eyes_ScleraColour', (.4, .32, .29)) * 1.7, 0, 0.8) * (0.7 + 0.3 * colors[..., 0:1])
    iris = col('Eyes_IrisColour', (.3, .15, .06)) * (1 - colors[..., 3:4] * sec * 0.6) + \
        col('Eyes_IrisSecondaryColour', (.6, .4, .2)) * colors[..., 3:4] * sec * 0.6
    iris = iris * (0.35 + 0.9 * colors[..., 1:2]) * (1 - 0.7 * colors[..., 2:3])
    w = np.clip(region[..., 3:4] + colors[..., 1:2] * 3 + colors[..., 2:3] * 2, 0, 1)   # disc sencer de l'iris
    out = sclera * (1 - w) + iris * w
    pupil = 1 - region[..., 2:3]
    out = out * (1 - pupil) + 0.005 * pupil
    out = out * (0.45 + 0.55 * region[..., 0:1])
    return lin_to_srgb(np.clip(out, 0, 1))


HAIR_DEFAULT = (0.23, 0.15, 0.09)   # castany fosc (sRGB) quan el personatge no en diu cap


HAIR_VARIACIO = {'contrast': 0.6, 'tons': 0.4, 'canes': 0.0, 'reflexos': 0.0}


def hair_albedo(mska, rgb, variacio=None):
    """Cabell de BG3 (CHAR_Hair): no porta textura de color; el motor el pinta amb el color triat al
    creador de personatges. La MSKA dona R = id de cada fil, G = profunditat (capes de dins), B = arrel i A = alfa.
    Color × (variació per fil, `IDContrast`) × (arrel més fosca) × (capes de dins més fosques, `DepthColorIntensity`).
    v7.22, compose `hair_variacio` (com el creador del joc): `contrast` (diferència de clar/fosc entre fils, 0,6),
    `tons` (petit canvi de to entre fils, 0,4), `canes` (proporció de fils grisos, `Graying_Intensity`, 0) amb
    `color_canes`, `reflexos` (fils més clars, `Highlight_Intensity`, 0) amb `color_reflexos` (sRGB)."""
    v = dict(HAIR_VARIACIO, **(variacio or {}))
    col = np.array(rgb, np.float32)
    idc = mska[..., 0:1]
    # dos nombres a l'atzar per fil (la R és constant al llarg de cada fil)
    h1 = np.mod(np.sin(idc * 4321.17) * 43758.5453, 1.0)
    h2 = np.mod(np.sin(idc * 1234.56 + 1.7) * 24634.6345, 1.0)
    var = 1 + float(v['contrast']) * (idc - 0.53) * 1.2
    tone = 1 + float(v['tons']) * (h2 - 0.5) * np.array([0.16, 0.05, -0.10], np.float32)
    root = 1 - 0.45 * mska[..., 2:3]
    depth = 1 - 0.25 * (1 - mska[..., 1:2])
    out = col * var * tone * root * depth
    if float(v['reflexos']) > 0:
        hc = np.array(v.get('color_reflexos') or np.clip(col * 1.9 + 0.06, 0, 1), np.float32)
        w = ((h1 > 1 - float(v['reflexos']) * 0.6) * 0.65).astype(np.float32)
        out = out * (1 - w) + hc * w * var * root
    if float(v['canes']) > 0:
        gc = np.array(v.get('color_canes') or (0.62, 0.61, 0.60), np.float32)
        w = (h1 < float(v['canes'])).astype(np.float32) * 0.85
        out = out * (1 - w) + gc * w * (0.85 + 0.3 * idc) * (1 - 0.25 * mska[..., 2:3])
    out = np.clip(out, 0, 1)
    # alfa reforçada: amb el tall a 0.5, als mipmaps petits (vista de token) els fils desapareixien i
    # el personatge semblava calb
    alpha = np.clip(mska[..., 3:4] * 1.6, 0, 1)
    return np.concatenate([out, alpha], -1)


# Models que ja fan servir la pell del shader i els colors del CharacterVisual a la roba (v6.72, hobgoblin).
# La fórmula no dona el verd dels goblins: no s'estén a totes les criatures fins que es resolgui
SHADER_SKIN_MODELS = {'hobgoblin', 'bugbear'}
CV_TINT_MODELS = {'hobgoblin'}
# Models als quals els pigments de la pell els posa el CharacterVisual (preset «02Skin Properties»), no el material:
# el bugbear (Bugbears_Male → SKIN_BUGBEAR_Ginger). Sense, la pell sortia amb el verd sàlvia dels goblins
CV_SKIN_MODELS = {'bugbear'}


def creature_skin_shader(hm, cancel, clea, vectors, scalars, nonskin=None):
    """Pell de CHAR_Skin_Head_Creature com el joc: passada G-buffer (_ST_DEF_DX11, desassemblada), sense
    maquillatge, tatuatges, brutícia ni sang. hm = HMVY, cancel = CancelMSK, clea = CLEA (H,W,4 en 0..1).
    Colors lineals; retorna l'albedo en sRGB. Fórmula a docs/3d-bg3-motor.md §5."""
    def col(n, d):
        x = vec3(vectors.get(n))
        return x if x is not None else np.array(d, np.float32)
    def amt(n, d):
        try:
            return float(scalars.get(n, d))
        except (TypeError, ValueError):
            return d
    mdt, mdm = amt('MelaninDarkThreshold', 0.9), amt('MelaninDarkMultiplier', 2.0)
    inv = 1 - hm[..., 1]
    a = np.clip(inv / mdt, 0, 1)
    b = np.clip((inv - mdt) / max(1 - mdt, 1e-4), 0, 1)
    m = (b * (mdm - a * mdt) + a * mdt + amt('MelaninAmount', 0.6)) * (1 - cancel[..., 1])
    mel = 1 - np.exp(-np.maximum(m, 1e-4) ** 2)
    h = np.clip(hm[..., 0] * amt('HemoglobinAmount', 1.0), 0, 1)
    hb = 1 - np.exp(-np.maximum(h, 1e-4) ** 2)
    c = np.abs(col('MelaninColor', [.0077, .0039, .0019]))[None, None] ** mel[..., None]
    hc = np.maximum(np.abs(col('HemoglobinColor', [.331, .0366, .0366])), 1e-4)[None, None] ** hb[..., None]
    vein = np.clip(hm[..., 2] * amt('VeinAmount', 0.7), 0, 1)[..., None]
    c = c * (hc + (col('VeinColor', [0, .421, .73]) - hc) * vein)
    c = c + (c * col('YellowingColor', [1, .789, .184]) - c) * (hm[..., 3] * amt('YellowingAmount', 0.3))[..., None]
    t = c * np.array([0.95222, 0.744098, 0.595243], np.float32)
    lum = (t * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(-1, keepdims=True)
    c = lum + (1 - hb * mel)[..., None] * (t - lum)
    if clea is not None:
        c = c + (col('Body_Hair_Color', [.107, .055, .0165]) * clea[..., 0:1] - c) * clea[..., 1:2]
    ns = col('NonSkinColor', [.1686, .1373, .1137]) * (nonskin[..., :3] if nonskin is not None else 1)
    c = c + (ns - c) * cancel[..., 0:1]
    return lin_to_srgb(np.clip(c, 0, 1))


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
    log = ''
    # una textura pot tenir tessel·les en altres fitxers de pàgines (.gtp) del mateix .gts: vtextract ho diu amb
    # «Could not find file …_<pàgina>.gtp»; s'extreuen i es torna a provar (l'espasa gran en necessita una segona)
    for _ in range(8):
        if all(os.path.exists(h) for h in have):
            break
        r = subprocess.run([VTEXTRACT, bg3x.local(gts_path), outdir, gtex], capture_output=True, text=True)
        log = (r.stdout + r.stderr).strip()
        print(log[-400:])
        miss = re.findall(r"Could not find file '[^']*?([^'\\/]+\.gtp)'", log)
        if not miss:
            break
        more = [r_[1] for m in set(miss) for r_ in bg3x.find('name=?', (m.lower(),))]
        if not more:
            break
        bg3x.extract(more)
    if not any(os.path.exists(h) for h in have):
        # abans quedava en silenci sense cap textura i el model sortia de color pla (l'espasa gran)
        raise RuntimeError(f'vtextract no ha tret cap capa de {gtex} ({os.path.basename(gts_path)}): {log[-200:] or "sense sortida"}')
    return [dds_png(h, outdir) if os.path.exists(h) else None for h in have]


def fur_idmsk(m, tex_all, work, name, out):
    """Cobertura dels fils del pelatge CHAR_Fur_IDmsk. Llegit del SPIR-V de la passada de profunditat
    (CHAR_Fur_IDmsk_ST_DEP): alfa = IDMsk.a × (1 − smoothstep(DitherSoftenMinimum, DitherSoftenMaximum, IDMsk.b)),
    amb 0,6 i 1,0 per defecte. B és l'arrel → punta: l'arrel queda sòlida i la punta s'esvaeix.
    La IDMsk sovint ve amb Enabled = false (la del shader per defecte, FUR_Atlas_A_MSKA a l'ós-mussol): abans es
    descartava i el pelatge es pintava com un material normal (targetes opaques amb colors d'un altre lloc del cos).
    Abans també es feia servir la R (variació per fil), que no és l'alfa."""
    idm = next((t for k, t in tex_all.items() if k.lower() == 'idmsk' and t.get('dds')), None)
    if not idm:
        return
    a = tex_png(idm, work)
    sc = m.get('scalars') or {}
    def num(keys, d):
        for k in keys:
            try:
                return float(sc[k])
            except (KeyError, TypeError, ValueError):
                pass
        return d
    lo = num(('DitherSoftenMinimum', 'DitherSoftenMin'), 0.6)
    hi = num(('DitherSoftenMaximum', 'DitherSoftenMax'), 1.0)
    x = np.clip((a[..., 2] - lo) / max(hi - lo, 1e-3), 0, 1)
    out['mask'] = save(a[..., 3] * (1 - x * x * (3 - 2 * x)), os.path.join(work, f'{name}_mask.png'), 'L')


def fur_plain(m, tex_all, cv_vecs, work, name, out):
    """Pelatge CHAR_Fur (sense IDmsk; p. ex. la pell de l'espatlla de l'ogre = trol) i plomes CHAR_Feathers
    (ós-mussol; el SPIR-V de CHAR_Feathers_ST_DEF/DEP fa el mateix). Llegit del shader compilat
    del joc (CHAR_Fur_ST_DEP/DEF_DX11.bshd, desassemblat amb D3DDisassemble):
      · passada de profunditat: descarta amb tramat segons basecolor.A (UV 0)  → alfa = basecolor.A
      · G-buffer: albedo = Body_color_texture.rgb mostrejat a l'UV 1 × paràmetre «Color» (+ brutícia i sang, 0
        per defecte); normal = Fur_normalmap (UV 0); físic = Fur_physicalmap (UV 0). El RGB del basecolor
        NO es fa servir.
    Els paràmetres poden venir amb Enabled = false (valor del .lsf); el «Color» el pot imposar el CharacterVisual
    (MaterialOverrides sense MaterialResource = tots els materials; l'ogre el posa a 1 0.21 0.17).
    Sortida com el pelatge IDmsk: bm = color del cos (assemble.py el cou a l'UV 1 als colors de vèrtex) i
    mask = cobertura dels fils (UV 0)."""
    bc, body = tex_all.get('basecolor') or {}, tex_all.get('Body_color_texture') or {}
    if not (bc.get('dds') and body.get('dds')):
        return
    a = tex_png(bc, work)
    out['mask'] = save(a[..., 3], os.path.join(work, f'{name}_mask.png'), 'L')
    col = next((c for c in (vec3(cv_vecs.get('Color')), vec3((m.get('vectors') or {}).get('Color'))) if c is not None),
               np.ones(3, np.float32))
    b = tex_png(body, work)
    b[..., :3] = lin_to_srgb(srgb_to_lin(b[..., :3]) * col)
    b[..., 3] = 1
    out['bm'] = save(b, os.path.join(work, f'{name}_bm.png'))
    out['tint'] = f"Body_color_texture ({body.get('name')}, UV 1) × Color {tuple(round(float(x), 3) for x in col)}"


def feathers_armor(m, tex_all, cv_vecs, work, name, out):
    """Plomes d'equip (CHAR_Feathers_Armor: el plomall de la caputxa del goblin arquer i del xaman). Fins ara no
    en sortia cap textura i es pintaven com quadrats blancs. Textures: Feather_BMA (color gris + alfa dels fils),
    Feather_MSK (R, G, B = pes de PrimaryColor, SecondaryColor i TetriaryColor), Feather_NormalMap (DXT5nm).
    Aproximació **[I]** (no s'ha desassemblat el shader): cada color es dessatura amb el seu valor de
    «Desaturation» (x, y, z per a cada color), la barreja pesada multiplica l'albedo lineal i on la suma de pesos
    no arriba a 1 queda el gris de la textura. El CharacterVisual (Goblins_Male_Ranger_Preset_A) porta els
    mateixos colors que el material."""
    bma, mk = tex_all.get('Feather_BMA') or {}, tex_all.get('Feather_MSK') or {}
    if not (bma.get('dds') and mk.get('dds')):
        return
    vecs = dict(m.get('vectors') or {}, **{k: x for k, x in cv_vecs.items()
                                          if k in ('PrimaryColor', 'SecondaryColor', 'TetriaryColor', 'Desaturation')})
    cols = [vec3(vecs.get(k)) for k in ('PrimaryColor', 'SecondaryColor', 'TetriaryColor')]
    des = vec3(vecs.get('Desaturation'))
    des = des if des is not None else np.zeros(3, np.float32)
    a = tex_png(bma, work)
    w = tex_png(mk, work)[..., :3]
    tint = np.zeros(a.shape[:2] + (3,), np.float32)
    for i, c in enumerate(cols):
        if c is None:
            continue
        lum = float(c @ np.array([0.2126, 0.7152, 0.0722], np.float32))
        c = c + (lum - c) * float(des[i])
        tint += w[..., i:i + 1] * c
    tot = w.sum(-1, keepdims=True)
    tint = np.where(tot > 1, tint / np.maximum(tot, 1e-6), tint + (1 - tot))
    # l'albedo gris de la textura (~0,7 sRGB) és el to de base: es normalitza perquè el color triat no surti fosc
    lin = srgb_to_lin(a[..., :3])
    lin = lin / max(float(lin.mean()), 1e-3) * 0.5 * tint
    b = np.concatenate([lin_to_srgb(np.clip(lin, 0, 1)), a[..., 3:4]], -1)
    out['bm'] = save(b, os.path.join(work, f'{name}_bm.png'))
    nmt = tex_all.get('Feather_NormalMap') or {}
    if nmt.get('dds'):
        n = tex_png(nmt, work)
        out['nm'] = save(normal_from(n[..., 3], n[..., 1]), os.path.join(work, f'{name}_nm.png'), 'RGB')
    out['tint'] = 'aprox (plomes: Feather_MSK × Primary/Secondary/TetriaryColor dessaturats)'


def prepare(plan_path):
    plan = json.load(open(plan_path, encoding='utf-8'))
    work = os.path.join(BUILD, 'tex', plan['id'])
    os.makedirs(work, exist_ok=True)
    cv_name = (plan.get('character_visual') or {}).get('name') or ''
    outfit, outfit_name = outfit_colors(cv_name)
    cv_vecs = cv_vectors(cv_name)
    hair_rgb = tuple((plan.get('compose') or {}).get('hair_color') or HAIR_DEFAULT)
    beard_rgb = None
    if not (plan.get('compose') or {}).get('hair_color') and vec3(cv_vecs.get('Hair_Color')) is not None:
        # sense composició: el color de cabell i barba del CharacterVisual (lineal al joc; hair_color és sRGB)
        hair_rgb = tuple(round(float(x), 3) for x in lin_to_srgb(vec3(cv_vecs['Hair_Color'])))
        if vec3(cv_vecs.get('Beard_Color')) is not None:
            beard_rgb = tuple(round(float(x), 3) for x in lin_to_srgb(vec3(cv_vecs['Beard_Color'])))
    # el pelatge agafa el color del cos (Body_color_texture) ja tenyit amb els colors del material del cos
    body_vecs = {}
    for m in plan['materials'].values():
        if 'fur' not in (m.get('shader') or '').lower() and any(k in (m.get('vectors') or {}) for k in WEIGHT_TINTS):
            body_vecs = dict(m.get('vectors') or {})
            break
    skin_bodies = []
    for mid, m in plan['materials'].items():
        name = (m.get('name') or mid).replace(' ', '_')
        out = {}
        shader = (m.get('shader') or '').lower()
        # resolve.py també porta els paràmetres amb Enabled = false (valor per defecte del shader, que el joc
        # mostreja igual). De moment només els fa servir el pelatge CHAR_Fur (vegeu fur_plain); la resta de
        # camins continua amb els activats, com abans (canviar-ho tocaria tints de molts models)
        tex_all = m.get('textures', {})
        tex = {k: t for k, t in tex_all.items() if t.get('enabled', True)}
        try:
            if shader.endswith('/char_fur.lsf') or shader.endswith('/char_feathers.lsf'):
                # plomes (v6.56): abans, la basecolor grisa × el to mitjà de tot el cos × 1,3, igual per a totes les
                # plomes; les dels flancs de l'ós-mussol sortien beix clar (#977e6e) i al joc són marró fosc (#7b5b4a)
                fur_plain(m, tex_all, cv_vecs, work, name, out)
            elif shader.endswith('/char_feathers_armor.lsf'):
                feathers_armor(m, tex_all, cv_vecs, work, name, out)
            elif 'char_fur_idmsk' in shader:
                fur_idmsk(m, tex_all, work, name, out)
            if m.get('vt'):
                l0, l1, l2 = vt_layers(m['vt']['gtex'], work)
                if l0 and 'char_skin' in shader and 'creature' not in shader:
                    # pell del cos (CHAR_Skin_Body): la capa 0 de la textura virtual és gairebé plana (no és el
                    # color); es pinta amb el to mitjà de la cara quan s'acaben els materials (fase 9: sortia vermella)
                    skin_bodies.append((m, name))
                elif l0:
                    out['bm'] = save(load(l0), os.path.join(work, f'{name}_bm.png'))
                if l1:
                    a = load(l1)
                    out['nm'] = save(normal_from(a[..., 3], a[..., 1]), os.path.join(work, f'{name}_nm.png'), 'RGB')
                if l2:
                    a = load(l2)
                    pm = np.stack([a[..., 2], a[..., 1], a[..., 0]], -1)
                    out['pm'] = save(pm, os.path.join(work, f'{name}_pm.png'), 'RGB')
            for pname, t in tex.items():
                if not t.get('dds'):
                    continue
                low = pname.lower()
                is_bm = t.get('role') == 'BM'
                is_nm = t.get('role') == 'NM' and 'wrinkle' not in low
                if not (is_bm or is_nm) or (is_bm and 'bm' in out):
                    continue
                bg3x.extract([t['dds']])
                png = dds_png(bg3x.local(t['dds']), os.path.join(work, 'dds'))
                if is_bm:
                    out['bm'] = save(load(png), os.path.join(work, f'{name}_bm.png'))
                elif is_nm:
                    a = load(png)
                    # format DXT5nm (X a l'alfa, R buit): els caps i les pells ho fan servir. Llegir X de la R
                    # inclinava totes les normals i la cara sortia a facetes (fase 9)
                    xc = 3 if a.shape[-1] == 4 and a[..., 0].std() < 0.02 and a[..., 3].std() > 0.02 else 0
                    out['nm'] = save(normal_from(a[..., xc], a[..., 1]), os.path.join(work, f'{name}_nm.png'), 'RGB')
            # Tints (prompt §6.6.4): pell sense textura de color → de la HMVY; roba/armadura → màscara MSKColor.
            # Ulls: les màscares venen amb Enabled = false (són les del shader per defecte, que el joc mostreja
            # igual); filtrant-les, tots els ulls sortien d'un color pla (el Gota)
            if 'char_eye' in shader and tex_all.get('RegionMask', {}).get('dds') and tex_all.get('ColorsMask', {}).get('dds'):
                # Color dels ulls triat per al personatge (compose «ulls»: {"iris": [r,g,b], "iris2": [r,g,b]} lineals):
                # mana sobre el del material (el Gota i en Dror, castanys en lloc de taronja/groc)
                ev = dict(m.get('vectors', {}))
                ulls = (plan.get('compose') or {}).get('ulls') or {}
                for k, n in (('iris', 'Eyes_IrisColour'), ('iris2', 'Eyes_IrisSecondaryColour')):
                    if ulls.get(k):
                        ev[n] = ' '.join(str(x) for x in ulls[k])
                rgb = eye_albedo(tex_png(tex_all['RegionMask'], work), tex_png(tex_all['ColorsMask'], work),
                                 ev, m.get('scalars', {}))
                out['bm'] = save(np.concatenate([rgb, np.ones(rgb.shape[:2] + (1,), np.float32)], -1),
                                 os.path.join(work, f'{name}_bm.png'))
                out['tint'] = 'aprox (ull de les màscares' + (', personatge)' if ulls else ')')
            hm = tex.get('HMVY')
            if 'bm' not in out and hm and hm.get('dds'):
                a = tex_png(hm, work)
                sc = dict(m.get('scalars', {}), **((plan.get('compose') or {}).get('skin') or {}))
                cl = tex.get('CLEA')
                clea = tex_png(cl, work) if cl and cl.get('dds') and 'creature' not in shader else None
                brow = (plan.get('compose') or {}).get('brow_color') or (plan.get('compose') or {}).get('hair_color')
                marques = (plan.get('compose') or {}).get('skin_marques', SKIN_MARQUES if plan.get('compose') else None)
                rgb = creature_skin(a) if 'creature' in shader else skin_albedo(a, m.get('vectors', {}), sc, clea, brow, marques, seed=zlib.crc32(str(plan.get('id')).encode()))
                if 'creature' in shader and plan['id'] in SHADER_SKIN_MODELS:
                    cm, cl2 = tex.get('CancelMSK'), tex.get('CLEA')
                    cancel = tex_png(cm, work) if cm and cm.get('dds') else np.zeros_like(a)
                    sv = dict(m.get('vectors', {}), **cv_vecs) if plan['id'] in CV_SKIN_MODELS else m.get('vectors', {})
                    rgb = creature_skin_shader(a, cancel, tex_png(cl2, work) if cl2 and cl2.get('dds') else None,
                                               sv, sc)
                    out['tint_skin'] = 'shader (CHAR_Skin_Head_Creature)'
                st = (plan.get('compose') or {}).get('skin_tint')
                if st and 'creature' not in shader:   # p. ex. drows: pell gris fosca (multiplica l'sRGB)
                    rgb = np.clip(rgb * np.array(st, np.float32), 0, 1)
                out['bm'] = save(np.concatenate([rgb, np.ones(rgb.shape[:2] + (1,), np.float32)], -1), os.path.join(work, f'{name}_bm.png'))
                out['tint'] = out.pop('tint_skin', None) or 'aprox (pell de la HMVY)'
            ms = tex.get('ID_Depth_Root_Alpha_MSKA')
            if 'bm' not in out and (shader.endswith('char_hair.lsf') or shader.endswith('char_scalp.lsf')) and ms and ms.get('dds'):
                a = tex_png(ms, work)
                # beard_color: una barba d'un altre color que el cabell (la rossa clara queda verdosa damunt la pell)
                bc = (plan.get('compose') or {}).get('beard_color')
                bc = bc or beard_rgb
                rgb_h = tuple(bc) if bc and 'beard' in name.lower() else hair_rgb
                out['bm'] = save(hair_albedo(a, rgb_h, (plan.get('compose') or {}).get('hair_variacio')), os.path.join(work, f'{name}_bm.png'))
                out['tint'] = f'aprox (cabell {rgb_h})'
            mk = tex.get('MSKColor')
            if out.get('bm') and mk and mk.get('dds'):
                used, src = [], 'material'
                vecs = m.get('vectors', {})
                if plan['id'] in CV_TINT_MODELS:
                    # el CharacterVisual mana sobre els valors del material (MaterialOverrides)
                    vecs = dict(vecs, **{k: x for k, x in cv_vecs.items() if k in MSK_TONES})
                    src = 'material + CharacterVisual'
                if not any(k in MSK_TONES for k in vecs) and outfit:
                    vecs, src = outfit, f'preset {outfit_name}'
                if m.get('vectors_def'):
                    # els colors desactivats són els per defecte del shader (vegeu resolve.material): queden per sota
                    # dels activats. Sense cap color activat ni preset, l'armadura dels goblins sortia blanca
                    had = any(k in MSK_TONES for k in vecs)
                    vecs = dict({k: x for k, x in m['vectors_def'].items() if k in MSK_TONES}, **vecs)
                    src = f'{src} + shader' if had else 'shader (per defecte)'
                tints = (plan.get('compose') or {}).get('tints')
                if tints:   # colors triats per al personatge (fase 9): manen sobre els del material
                    vecs, src = dict(vecs, **tints), 'personatge'
                # i per peça: {"tints_peca": {"<tros del nom del material>": {...}}} (el gambesó i el tabard d'en
                # Sildar fan servir tots dos Cloth_*, però han de ser de colors diferents)
                for key, tv in ((plan.get('compose') or {}).get('tints_peca') or {}).items():
                    if key.lower() in (m.get('name') or '').lower():
                        vecs, src = dict(vecs, **tv), f'personatge ({key})'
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
            elif out.get('bm') and 'fur' in shader and not out.get('tint'):
                # pelatge sense màscara de pesos (p. ex. l'ós-goblin, textura FUR_B genèrica, gairebé blanca): es
                # tenyeix amb el primer color del material, conservant el detall de la textura (fase 9)
                fv = {**(m.get('vectors') or {}), **{k: v for k, v in cv_vecs.items() if k in WEIGHT_TINTS}}
                c = next((vec3(fv.get(k)) for k in ('Color_01', 'Color_02', 'Color_03') if vec3(fv.get(k)) is not None), None)
                if c is not None:
                    bm = load(out['bm'])
                    lin = srgb_to_lin(bm[..., :3])
                    bm[..., :3] = lin_to_srgb(np.clip(lin / max(float(lin.mean()), 1e-3) * c * 0.5, 0, 1))   # el color del material és per a pell clara
                    save(bm, out['bm'])
                    out['tint'] = 'color del material sobre el pelatge genèric'
            # foc dels cossos d'efecte (compose `vfx_foc`: [trossos del nom], v7.60): el joc pinta les flames del
            # mirmidó de foc amb un shader d'efecte que només porta una textura de dades (BC5, soroll a R i G) i una
            # rampa de color que aquí no arriba. Es fa la rampa a mà: intensitat del soroll → vermell fosc, taronja,
            # groc. L'app la fa brillar (env.ts, materials *_Unlit_)
            vd = tex_all.get('VFXData_BC5_Texture')
            if (not out.get('bm') and vd and vd.get('dds') and
                    any(k.lower() in (m.get('name') or '').lower() for k in ((plan.get('compose') or {}).get('vfx_foc') or []))):
                a = tex_png(vd, work)
                x = np.clip(a[..., 0] * 0.85, 0, 1)[..., None]
                ramp = np.array([[0.2, 0.015, 0.0], [0.7, 0.13, 0.01], [0.95, 0.38, 0.04], [1.0, 0.68, 0.2]], np.float32)
                t = x * 3
                i = np.clip(np.floor(t).astype(int), 0, 2)
                f = t - i
                rgb = ramp[i[..., 0]] * (1 - f) + ramp[i[..., 0] + 1] * f
                out['bm'] = save(np.concatenate([rgb, np.ones(rgb.shape[:2] + (1,), np.float32)], -1),
                                 os.path.join(work, f'{name}_bm.png'))
                out['tint'] = 'foc fet a mà (soroll VFX → rampa)'
            # recolorit natural per material (compose `recolor`: [{"mat": tros del nom o "*", ...}], v7.60)
            for rc in ((plan.get('compose') or {}).get('recolor') or []):
                if out.get('bm') and (rc.get('mat', '*') == '*' or rc['mat'].lower() in (m.get('name') or '').lower()):
                    save(recolor(load(out['bm']), rc), out['bm'])
                    out['tint'] = (out.get('tint') or 'textura') + f" + recolor {rc.get('to_hue', rc.get('hue', ''))}"
        except Exception as e:
            out['error'] = str(e)[:300]
            print('ERR', name, e)
        # «AlphaTest_2S» també és tall d'alfa (abans només es reconeixia «AlphaTested»); les plomes (CHAR_Feathers)
        # són targetes amb alfa i sortien com a plaques blanques opaques (ós-mussol, fase 9)
        alpha = 'cut' if ('alphatest' in shader or 'fur' in shader or 'hair' in shader or 'scalp' in shader or 'feather' in shader) else 'opaque'
        # Materials que el motor no pinta: Helper_Invisible, i els que no són al MaterialBank (malles intermèdies
        # de la simulació de roba, que surten com un tros de roba blanca).
        if 'helper_invisible' in shader or m.get('estat') == 'no_resol':
            alpha = 'hide'
        elif 'lashesshadow' in shader or 'eyeshadow' in name.lower() or 'tearline' in shader:
            # la «tearline» és una pel·lícula humida transparent damunt l'ull: opaca, tapava l'iris
            alpha = 'hide'
        m['out'] = out
        m['alpha'] = m.get('alpha') or alpha
        m['double_sided'] = alpha == 'cut'
        print(name, alpha, {k: os.path.basename(x) if isinstance(x, str) and k != 'error' else x for k, x in out.items()})
    if skin_bodies:
        heads = [x['out']['bm'] for x in plan['materials'].values()
                 if 'char_skin_head' in (x.get('shader') or '').lower() and x.get('out', {}).get('bm')]
        if heads:
            col = load(heads[0])[..., :3].reshape(-1, 3).mean(0)
        else:
            col = lin_to_srgb(np.array([0.60, 0.40, 0.29], np.float32))
        for m, name in skin_bodies:
            flat = np.ones((64, 64, 4), np.float32)
            flat[..., :3] = col
            m['out']['bm'] = save(flat, os.path.join(work, f'{name}_bm.png'))
            m['out']['tint'] = 'to mitjà de la pell de la cara'
    dst = plan_path.replace('.json', '.tex.json')
    json.dump(plan, open(dst, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    return dst


if __name__ == '__main__':
    print(prepare(sys.argv[1]))
