"""DAE (de Divine convert-model) → GLB amb POSITION, NORMAL, TEXCOORD_0/1 i COLOR_0 (v6.95).

Divine no pot escriure GLB d'algunes malles d'efecte (falla a GLTFExporter.ExportMeshExtensions), però sí DAE.
A més, el GLB de Divine posa l'alfa del color de vèrtex a 0; el DAE només porta RGB. Aquí: color = RGB del DAE,
alfa = 1 **[I]** (el que el joc posi a l'alfa de vèrtex no arriba per cap dels dos camins).
  python dae_glb.py entrada.dae sortida.glb
"""
import json, struct, sys
import xml.etree.ElementTree as ET
import numpy as np

NS = '{http://www.collada.org/2005/11/COLLADASchema}'


def _floats(el):
    return np.array([float(x) for x in (el.text or '').split()], dtype=np.float32)


def convert(dae, glb):
    root = ET.parse(dae).getroot()
    sources = {}
    for s in root.iter(NS + 'source'):
        fa = s.find(NS + 'float_array')
        acc = s.find(f'{NS}technique_common/{NS}accessor')
        if fa is None or acc is None:
            continue
        stride = int(acc.get('stride', '1'))
        sources[s.get('id')] = _floats(fa).reshape(-1, stride)
    verts = {}
    for v in root.iter(NS + 'vertices'):
        inp = v.find(NS + 'input')
        verts[v.get('id')] = inp.get('source').lstrip('#')
    P, N, U0, U1, U2, U3, C = [], [], [], [], [], [], []
    idx_all = []
    base = 0
    for geom in root.iter(NS + 'geometry'):
        for tri in geom.iter(NS + 'triangles'):
            inputs = tri.findall(NS + 'input')
            nin = max(int(i.get('offset')) for i in inputs) + 1
            p = np.array([int(x) for x in tri.find(NS + 'p').text.split()], dtype=np.int64).reshape(-1, nin)
            cols = {}
            uvsets = []
            for i in inputs:
                sem, src, off = i.get('semantic'), i.get('source').lstrip('#'), int(i.get('offset'))
                if sem == 'VERTEX':
                    cols['P'] = (sources[verts.get(src, src)], off)
                elif sem == 'NORMAL':
                    cols['N'] = (sources[src], off)
                elif sem == 'TEXCOORD':
                    uvsets.append((int(i.get('set', len(uvsets))), sources[src], off))
                elif sem == 'COLOR' and 'C' not in cols:
                    cols['C'] = (sources[src], off)
            uvsets.sort(key=lambda x: x[0])
            # vèrtexs únics per combinació d'índexs
            key, inv = np.unique(p, axis=0, return_inverse=True)
            inv = inv.reshape(-1)
            src, off = cols['P']
            P.append(src[key[:, off], :3])
            n = len(key)
            N.append(cols['N'][0][key[:, cols['N'][1]], :3] if 'N' in cols else np.zeros((n, 3), np.float32))
            if uvsets:
                u = uvsets[0][1][key[:, uvsets[0][2]], :2].copy()
                u[:, 1] = 1 - u[:, 1]
                U0.append(u)
                if len(uvsets) > 1:
                    u1 = uvsets[1][1][key[:, uvsets[1][2]], :2].copy()
                    u1[:, 1] = 1 - u1[:, 1]
                    U1.append(u1)
                else:
                    U1.append(u.copy())
                # UV 2 i 3 (els VAT de cossos rígids fan servir la 3 per a les cares interiors)
                for j, L in ((2, U2), (3, U3)):
                    if len(uvsets) > j:
                        uj = uvsets[j][1][key[:, uvsets[j][2]], :2].copy()
                        uj[:, 1] = 1 - uj[:, 1]
                        L.append(uj)
                    else:
                        L.append(np.zeros((n, 2), np.float32))
            else:
                U2.append(np.zeros((n, 2), np.float32))
                U3.append(np.zeros((n, 2), np.float32))
                U0.append(np.zeros((n, 2), np.float32))
                U1.append(np.zeros((n, 2), np.float32))
            if 'C' in cols:
                c = cols['C'][0][key[:, cols['C'][1]]]
                if c.shape[1] == 3:
                    c = np.hstack([c, np.ones((n, 1), np.float32)])
                C.append(c[:, :4])
            else:
                C.append(np.ones((n, 4), np.float32))
            idx_all.append(inv + base)
            base += n
    if not P:
        raise ValueError('sense triangles: ' + dae)
    pos = np.vstack(P).astype(np.float32)
    nor = np.vstack(N).astype(np.float32)
    ln = np.linalg.norm(nor, axis=1, keepdims=True)
    nor = np.where(ln > 0, nor / np.maximum(ln, 1e-9), nor)
    uv0 = np.vstack(U0).astype(np.float32)
    uv1 = np.vstack(U1).astype(np.float32)
    uv2 = np.vstack(U2).astype(np.float32)
    uv3 = np.vstack(U3).astype(np.float32)
    col = np.clip(np.vstack(C), 0, 1).astype(np.float32)
    idx = np.concatenate(idx_all).astype(np.uint32)
    has_uv1 = any(len(x) for x in U1)
    arrays = [('POSITION', pos, 'VEC3'), ('NORMAL', nor, 'VEC3'), ('TEXCOORD_0', uv0, 'VEC2')]
    if has_uv1:
        arrays.append(('TEXCOORD_1', uv1, 'VEC2'))
    if np.any(uv3):
        arrays += [('TEXCOORD_2', uv2, 'VEC2'), ('TEXCOORD_3', uv3, 'VEC2')]
    arrays.append(('COLOR_0', col, 'VEC4'))
    bin_ = bytearray()
    views, accs, attrs = [], [], {}
    for name, a, typ in arrays:
        off = len(bin_)
        bin_ += a.tobytes()
        while len(bin_) % 4:
            bin_ += b'\0'
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': a.nbytes, 'target': 34962})
        acc = {'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(a), 'type': typ}
        if name == 'POSITION':
            acc['min'] = pos.min(0).tolist()
            acc['max'] = pos.max(0).tolist()
        accs.append(acc)
        attrs[name] = len(accs) - 1
    off = len(bin_)
    bin_ += idx.tobytes()
    views.append({'buffer': 0, 'byteOffset': off, 'byteLength': idx.nbytes, 'target': 34963})
    accs.append({'bufferView': len(views) - 1, 'componentType': 5125, 'count': len(idx), 'type': 'SCALAR'})
    gl = {'asset': {'version': '2.0', 'generator': 'divas3d dae_glb.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
          'nodes': [{'mesh': 0}], 'meshes': [{'primitives': [{'attributes': attrs, 'indices': len(accs) - 1}]}],
          'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    js = json.dumps(gl, separators=(',', ':')).encode()
    while len(js) % 4:
        js += b' '
    with open(glb, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
        f.write(struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))
    return len(pos), len(idx) // 3


if __name__ == '__main__':
    print(convert(sys.argv[1], sys.argv[2]))
