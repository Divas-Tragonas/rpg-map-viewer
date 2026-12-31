"""Cares repetides als DAE (recanvi B de gr2_glb): una peça de roba de dues capes (cara de fora i cara de dins
amb els mateixos vèrtexs i l'ordre girat, p. ex. la faldilla de la túnica del sectari) té dues cares sobre els
mateixos tres vèrtexs. L'importador de Blender no admet dues cares amb el mateix conjunt de vèrtexs i en
descarta una: a la túnica es perdien 928 de 4852 triangles, una capa o l'altra a l'atzar, i amb el
backface culling sortien forats triangulars. El GLB de Divine (recanvi A) no té el problema perquè no
comparteix els vèrtexs entre cares amb normals diferents.

Aquí cada cara repetida passa a fer servir còpies dels seus vèrtexs (posició i pesos de la pell), i Blender
les conserva totes.
  python dae_dups.py entrada.dae sortida.dae   → escriu el fitxer i diu quantes cares ha separat
"""
import sys
import xml.etree.ElementTree as ET
import numpy as np

NS = '{http://www.collada.org/2005/11/COLLADASchema}'


def _fmt(a):
    return ' '.join(repr(float(x)) if isinstance(x, float) else str(x) for x in a)


def fix(src, dst):
    ET.register_namespace('', NS[1:-1])
    tree = ET.parse(src)
    root = tree.getroot()
    skins = {s.get('source', '').lstrip('#'): s for s in root.iter(NS + 'skin')}
    report = {}
    for geom in root.iter(NS + 'geometry'):
        mesh = geom.find(NS + 'mesh')
        if mesh is None:
            continue
        vin = mesh.find(NS + 'vertices').find(NS + 'input')
        psrc = next(s for s in mesh.findall(NS + 'source') if s.get('id') == vin.get('source').lstrip('#'))
        fa = psrc.find(NS + 'float_array')
        pos = np.array(fa.text.split(), dtype=np.float64).reshape(-1, 3)
        extra = []          # índex de la posició original de cada vèrtex afegit
        nsplit = 0
        for tri in mesh.findall(NS + 'triangles'):
            inputs = tri.findall(NS + 'input')
            voff = int(next(i for i in inputs if i.get('semantic') == 'VERTEX').get('offset'))
            nin = max(int(i.get('offset')) for i in inputs) + 1
            pe = tri.find(NS + 'p')
            p = np.array(pe.text.split(), dtype=np.int64).reshape(-1, 3, nin)
            seen = set()
            for f in range(len(p)):
                k = tuple(sorted(p[f, :, voff]))
                if len(set(k)) < 3:
                    continue
                if k in seen:
                    for c in range(3):
                        extra.append(int(p[f, c, voff]))
                        p[f, c, voff] = len(pos) + len(extra) - 1
                    nsplit += 1
                else:
                    seen.add(k)
            pe.text = ' '.join(map(str, p.reshape(-1)))
        if not extra:
            continue
        pos = np.vstack([pos, pos[extra]])
        fa.text = ' '.join(f'{x:.9g}' for x in pos.reshape(-1))
        fa.set('count', str(pos.size))
        psrc.find(f'{NS}technique_common/{NS}accessor').set('count', str(len(pos)))
        # els pesos de la pell van per índex de posició: les còpies hereten els de l'original
        sk = skins.get(geom.get('id'))
        if sk is not None:
            vw = sk.find(NS + 'vertex_weights')
            nin = max(int(i.get('offset')) for i in vw.findall(NS + 'input')) + 1
            vc = np.array(vw.find(NS + 'vcount').text.split(), dtype=np.int64)
            v = np.array(vw.find(NS + 'v').text.split(), dtype=np.int64)
            start = np.concatenate([[0], np.cumsum(vc)[:-1]]) * nin
            add_v = [v[start[i]:start[i] + vc[i] * nin] for i in extra]
            vw.find(NS + 'vcount').text = ' '.join(map(str, np.concatenate([vc, vc[extra]])))
            vw.find(NS + 'v').text = ' '.join(map(str, np.concatenate([v] + add_v)))
            vw.set('count', str(len(vc) + len(extra)))
        report[geom.get('name')] = nsplit
    tree.write(dst, encoding='utf-8', xml_declaration=True)
    return report


def strip_normals(dae, mesh_names):
    """Treu NORMAL, TEXTANGENT i TEXBINORMAL de les malles indicades (Blender les recalcula). L'importador DAE de
    Blender 4.5 peta (EXCEPTION_ACCESS_VIOLATION a mesh_normals_corner_custom_set) amb algunes malles que diu que
    tenen «unsupported loops (holes)», com la barba del bugbear; sense normals pròpies no passa per aquell camí."""
    ET.register_namespace('', NS[1:-1])
    tree = ET.parse(dae)
    n = 0
    for geom in tree.getroot().iter(NS + 'geometry'):
        if not any(geom.get('name', '').startswith(m) for m in mesh_names):
            continue
        for tri in geom.iter(NS + 'triangles'):
            ins = tri.findall(NS + 'input')
            nin = max(int(i.get('offset')) for i in ins) + 1
            p = np.array(tri.find(NS + 'p').text.split(), dtype=np.int64).reshape(-1, nin)
            drop = [i for i in ins if i.get('semantic') in ('NORMAL', 'TEXTANGENT', 'TEXBINORMAL')]
            keep = [i for i in ins if i not in drop]
            offs = sorted({int(i.get('offset')) for i in keep})
            for i in drop:
                tri.remove(i)
            for i in keep:
                i.set('offset', str(offs.index(int(i.get('offset')))))
            tri.find(NS + 'p').text = ' '.join(map(str, p[:, offs].reshape(-1)))
            n += 1
    tree.write(dae, encoding='utf-8', xml_declaration=True)
    return n


if __name__ == '__main__':
    print(fix(sys.argv[1], sys.argv[2]))
