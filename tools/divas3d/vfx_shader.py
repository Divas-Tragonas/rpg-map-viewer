"""Shaders compilats dels materials d'efecte de BG3: python vfx_shader.py <material font> [passades]

<material font> = nom (VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_01) o ruta .lsf del material font.
Per a cada passada (per defecte FOR = endavant, la que pinta els efectes transparents) extreu
`<font>_ST_<passada>_DX11.bshd`, en treu els blocs DXBC i els desassembla amb D3DDisassemble
(d3dcompiler_47.dll del sistema). També escriu el mapa de paràmetres del material font
(ParameterName → registre tN / sN / byte de cbN), llegit del `.lsf` del material font.

Escriu WORK/build/shaders/<font>/{<passada>_<n>_<vs|ps|…>.asm, params.json}. Només llegeix el joc;
no escriu a WORK/extract (extreu amb Divine directament a build/shaders/raw).
Format i fórmules: docs/3d-bg3-lsfx.md §7.
"""
import ctypes, json, os, re, struct, sys
import bg3x
from divas3d_config import BUILD, BG3_DATA

OUT = os.path.join(BUILD, 'shaders')
RAW = os.path.join(OUT, 'raw')


def get(path):
    """fitxer intern del joc → ruta local (WORK/extract si ja hi és; si no, build/shaders/raw)."""
    loc = bg3x.local(path)
    if os.path.exists(loc):
        return loc
    dst = os.path.join(RAW, path.replace('/', os.sep))
    if not os.path.exists(dst):
        pk = bg3x.pak_of(path)
        if not pk:
            raise FileNotFoundError(path)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        bg3x.run(['-a', 'extract-single-file', '-s', os.path.join(BG3_DATA, pk.replace('/', os.sep)), '-d', dst, '-f', path])
    return dst


def lsj(path):
    src = get(path)
    dst = os.path.join(RAW, 'lsj', os.path.basename(src) + '.lsj')
    if not os.path.exists(dst):
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        bg3x.run(['-a', 'convert-resource', '-s', src, '-d', dst])
    return json.load(open(dst, encoding='utf-8-sig'))


_d3d = None


def disasm(blob):
    global _d3d
    if _d3d is None:
        _d3d = ctypes.WinDLL('d3dcompiler_47.dll')
        _d3d.D3DDisassemble.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint, ctypes.c_char_p, ctypes.POINTER(ctypes.c_void_p)]
    out = ctypes.c_void_p()
    buf = ctypes.create_string_buffer(blob, len(blob))
    hr = _d3d.D3DDisassemble(buf, len(blob), 0, None, ctypes.byref(out))
    if hr != 0:
        return None
    vt = ctypes.cast(ctypes.cast(out, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
    get_ptr = ctypes.WINFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p)(vt[3])
    get_size = ctypes.WINFUNCTYPE(ctypes.c_size_t, ctypes.c_void_p)(vt[4])
    release = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vt[2])
    text = ctypes.string_at(get_ptr(out), get_size(out)).decode('utf-8', 'replace')
    release(out)
    return text


def dxbc_blocks(data):
    i = 0
    while True:
        i = data.find(b'DXBC', i)
        if i < 0:
            return
        size = struct.unpack_from('<I', data, i + 24)[0]
        if 32 < size <= len(data) - i:
            yield data[i:i + size]
            i += size
        else:
            i += 4


def find_source(name):
    if name.endswith('.lsf'):
        return name
    rows = bg3x.find("path LIKE ? AND path LIKE '%.lsf'", (f'%/{name}.lsf',))
    if not rows:
        raise SystemExit(f'material font no trobat: {name}')
    return sorted(rows, key=lambda r: ('Patch' not in r[0], r[1]))[0][1]


def params(src_lsf):
    """mapa ParameterName → registres, i valors per defecte del material font."""
    j = lsj(src_lsf)
    out = {}

    def walk(n, kind=None):
        if isinstance(n, dict):
            pn = n.get('ParameterName')
            if isinstance(pn, dict):
                # només la passada endavant (FOR): byte dins de cb1 per als escalars/vectors, tN/sN per a les textures
                e = {}
                for k, v in n.items():
                    if k.startswith('Static') and k not in ('StaticForward',):
                        continue
                    if isinstance(v, dict) and 'value' in v:
                        e[k] = v['value']
                    elif isinstance(v, list) and v and isinstance(v[0], dict):
                        e[k] = [{kk: vv.get('value') for kk, vv in x.items() if isinstance(vv, dict) and 'value' in vv} for x in v]
                if 'StaticForward' in e and isinstance(e['StaticForward'], int):
                    e['cb1'] = f"cb1[{e['StaticForward'] // 16}].{'xyzw'[(e['StaticForward'] % 16) // 4]}"
                elif isinstance(e.get('StaticForward'), list) and e['StaticForward']:
                    sf = e['StaticForward'][0]
                    e['reg'] = f"t{sf.get('DxPsIndex')}" if kind == 'Texture2DParameters' else f"s{sf.get('DxPsIndex')}"
                    if sf.get('DxVsIndex', -1) >= 0:
                        e['reg_vs'] = sf['DxVsIndex']
                out.setdefault(kind or '?', []).append(e)
            for k, v in n.items():
                walk(v, k if k.endswith('Parameters') else kind)
        elif isinstance(n, list):
            for x in n:
                walk(x, kind)
    walk(j)
    return out


STATE_RE = re.compile(r'Alpha|Refract|Channel|BlendState|DepthState|Raster|SceneColor|Order|Priority|Pass')


def state(src_lsf):
    """estat de pintat del material font: els atributs solts del node que porta `BlendStateID` (canal, passada, mescla)"""
    out = {}

    def walk(n):
        if isinstance(n, dict):
            if 'ParameterName' in n:
                return
            if 'BlendStateID' in n:
                for k, v in n.items():
                    if isinstance(v, dict) and STATE_RE.search(k) and isinstance(v.get('value'), (bool, int, float)):
                        out[k] = v['value']
            for v in n.values():
                walk(v)
        elif isinstance(n, list):
            for x in n:
                walk(x)
    walk(lsj(src_lsf))
    return out


def passes_of(src):
    base = src[:-4]
    rows = bg3x.find("path LIKE ?", (base + '_ST_%_DX11.bshd',))
    ms = [re.search(r'_(STI?_\w+?)_DX11\.bshd$', r[1]) for r in rows]
    return sorted({m.group(1) for m in ms if m})


def main(argv):
    name = argv[0]
    passes = argv[1:] or ['FOR']
    if passes == ['all']:
        passes = passes_of(find_source(name))
    src = find_source(name)
    base = src[:-4]
    tag = os.path.basename(base)
    od = os.path.join(OUT, tag)
    os.makedirs(od, exist_ok=True)
    json.dump({'source': src, 'passes': passes_of(src), 'params': params(src)}, open(os.path.join(od, 'params.json'), 'w', encoding='utf-8'), indent=1)
    for ps in passes:
        rel = f'{base}_{ps if ps.startswith("ST") else "ST_" + ps}_DX11.bshd'
        try:
            data = open(get(rel), 'rb').read()
        except FileNotFoundError:
            print('  no hi és:', rel)
            continue
        for n, blk in enumerate(dxbc_blocks(data)):
            t = disasm(blk)
            if not t:
                continue
            m = re.search(r'^\s*(vs|ps|gs|hs|ds|cs)_\d_\d', t, re.M)
            kind = m.group(1) if m else 'x'
            p = os.path.join(od, f'{ps}_{n}_{kind}.asm')
            open(p, 'w', encoding='utf-8').write(t)
            print(' ', os.path.relpath(p, OUT), len(t.splitlines()), 'línies')
    print('paràmetres:', os.path.join(od, 'params.json'))


if __name__ == '__main__':
    main(sys.argv[1:])
