"""Ombres de contacte (oclusió ambiental) cuites per model (v7.37).

El joc fa l'oclusió de contacte en pantalla: les textures només porten la de cada peça (PM.B, gairebé blanca a
l'espectador) i res de les dents dins la geniva o de la roba sobre el cos. Aquí es cou amb Cycles un atles propi
per a tot el model, a una UV nova «AO» comuna a totes les malles (sense solapaments), i es connecta a l'Occlusion
del node «glTF Material Output»: el GLB en surt amb `occlusionTexture` (texCoord = la UV «AO") i three.js la
carrega com a `aoMap` (vegeu src/lib/three/aoContact.ts). No toca COLOR_0 ni les UV de les textures.

Des d'assemble.py: `bake_ao.bake(size=…)` abans d'exportar. Sol, per provar-ho sobre el .blend d'un model:
  blender -b <WORK>/build/models/<id>/<id>.hi.blend -P bake_ao.py -- <sortida.glb> [mida] [dist_rel] [mostres]
"""
import bpy, os, re, sys
from mathutils import Vector


# materials que no reben l'AO (però sí que fan ombra als altres)
NO_RECEIVE = re.compile(r'eye|cornea|iris|tear', re.I)



_ALPHA = {}


def _alpha_px(img):
    """Canal alfa de la imatge com a matriu numpy (alt × ample), en memòria cau."""
    import numpy as np
    if img.name not in _ALPHA:
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        _ALPHA[img.name] = px.reshape(h, w, 4)[:, :, 3].copy()
    return _ALPHA[img.name]


def _cut_fraction(o):
    """Fracció de la superfície (per àrea) on l'alfa retalla (< 0.5): cabells, barbes i pelatge en són quasi meitat
    buits; un cos amb tall d'alfa (el drac, l'owlbear) és quasi tot opac i ha de fer i rebre ombra."""
    import numpy as np
    me = o.data
    if not me.uv_layers:
        return 0.0
    alpha_img = {}
    for si, m in enumerate(me.materials):
        if not m or not m.use_nodes:
            continue
        b = m.node_tree.nodes.get('Principled BSDF')
        if b and b.inputs['Alpha'].is_linked:
            n = b.inputs['Alpha'].links[0].from_node
            if n.type == 'TEX_IMAGE' and n.image and n.image.size[0]:
                alpha_img[si] = n.image
    if not alpha_img:
        return 0.0
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    loops = np.empty(nt * 3, dtype=np.int32); me.loop_triangles.foreach_get('loops', loops)
    mats = np.empty(nt, dtype=np.int32); me.loop_triangles.foreach_get('material_index', mats)
    area = np.empty(nt, dtype=np.float32); me.loop_triangles.foreach_get('area', area)
    uv = np.empty(len(me.loops) * 2, dtype=np.float32); me.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)[loops].reshape(nt, 3, 2)
    bary = np.array([[1/3, 1/3, 1/3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6], [.8, .1, .1], [.1, .8, .1], [.1, .1, .8]],
                    dtype=np.float32)
    tot = cut = 0.0
    for si, img in alpha_img.items():
        sel = mats == si
        if not sel.any():
            continue
        a = _alpha_px(img); h, w = a.shape
        pts = np.einsum('kj,tjc->tkc', bary, uv[sel])           # tris × mostres × 2
        x = (np.mod(pts[..., 0], 1.0) * (w - 1)).astype(np.int32)
        y = (np.mod(pts[..., 1], 1.0) * (h - 1)).astype(np.int32)
        frac = (a[y, x] < 0.5).mean(axis=1)
        tot += float(area[sel].sum()); cut += float((frac * area[sel]).sum())
    sel_other = ~np.isin(mats, list(alpha_img))
    tot += float(area[sel_other].sum())
    return cut / tot if tot else 0.0


def _is_cut(o):
    """Malla de fils (cabells, barba, pestanyes, pelatge): més d'un 25 % de la superfície retallada per l'alfa."""
    f = _cut_fraction(o)
    print('AO_CUT %s %.2f' % (o.name, f))
    return f > 0.25


def bake(size=2048, dist_rel=0.025, samples=128, png=None):
    """Cou l'AO de totes les malles visibles. dist_rel = abast dels raigs, en fracció de la diagonal del model."""
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.visible_get() and len(o.data.polygons)]
    # cabells, barbes, pestanyes i pelatge (tall d'alfa): Cycles els tractaria com a sòlids i enfosquiria tota la pell
    # de sota (la barba del mag elf, v7.41). Fora del bake: no fan ombra ni en reben
    cut = [o for o in meshes if _is_cut(o)]
    meshes = [o for o in meshes if o not in cut]
    if not meshes:
        return None
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    dist = dist_rel * (hi - lo).length

    # 1. UV «AO» comuna: còpia de la primera UV (mateixes costures: no es parteix cap vèrtex més; amb un
    #    desplegament nou, smart_project, l'espectador passava de 76 000 a 118 000 vèrtexs), illes a la mateixa
    #    escala i reempaquetades totes juntes, sense solapaments (les dents repetides comparteixen UV)
    for o in meshes:
        if len(o.data.uv_layers) >= 8:
            print('AO: massa UV a', o.name)
            return None
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
        o.data.uv_layers.active_index = 0
        uv = o.data.uv_layers.get('AO') or o.data.uv_layers.new(name='AO', do_init=True)
        o.data.uv_layers.active = uv
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.reveal()
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    # 8 px entre illes: el marge del bake (2 px) d'un objecte no pot trepitjar les illes d'un altre (v7.39: Cycles
    # omple el marge per objecte i, amb 4 px de separació i 8 de marge, les dents d'una malla tapaven les de l'altra
    # amb el seu color: talls rectes a les dents)
    bpy.ops.uv.pack_islands(margin=8.0 / size, rotate=True, margin_method='FRACTION')
    bpy.ops.object.mode_set(mode='OBJECT')

    # 2. imatge comuna, node actiu a cada material (el bake hi escriu)
    img = bpy.data.images.new('AO_bake', size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    img.generated_color = (1, 1, 1, 1)
    mats = {m for o in meshes for m in o.data.materials if m and m.use_nodes}
    nodes = {}
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = img; n.name = n.label = 'AO_bake'
        uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'AO'
        nt.links.new(uvn.outputs[0], n.inputs[0])
        nt.nodes.active = n
        nodes[m.name] = n

    sc = bpy.context.scene
    prev_engine = sc.render.engine
    sc.render.engine = 'CYCLES'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'CUDA'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        sc.cycles.device = 'GPU'
    except Exception as e:   # sense GPU: CPU (més lent, mateix resultat)
        print('AO: sense GPU', e)
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    if not sc.world:
        sc.world = bpy.data.worlds.new('World')
    sc.world.light_settings.distance = dist
    hidden = [o for o in cut if not o.hide_render]
    for o in hidden:
        o.hide_render = True
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.bake(type='AO', margin=2, use_clear=True)
    for o in hidden:
        o.hide_render = False
    sc.render.engine = prev_engine
    if png:
        img.filepath_raw = png
        img.file_format = 'PNG'
        img.save()
    else:
        img.pack()

    # 3. glTF: Occlusion (canal R) al node de grup «glTF Material Output»
    grp = bpy.data.node_groups.get('glTF Material Output')
    if not grp:
        grp = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        grp.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    # els ulls només fan d'oclusors: un globus dins la conca surt negre a les vores tapades per les parpelles
    # (l'espectador, v7.38); l'ull ja té la seva ombra de parpelles a l'app (charMaterials, eyeOcc)
    for m in mats:
        if NO_RECEIVE.search(m.name):
            continue
        nt = m.node_tree
        g = nt.nodes.new('ShaderNodeGroup'); g.node_tree = grp
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(nodes[m.name].outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Red'], g.inputs['Occlusion'])
    # les textures continuen a la primera UV
    for o in meshes:
        o.data.uv_layers.active_index = 0
    return {'meshes': len(meshes), 'cut': len(cut), 'size': size, 'dist': round(dist, 4), 'samples': samples}


if __name__ == '__main__' and '--' in sys.argv:
    a = sys.argv[sys.argv.index('--') + 1:]
    out = a[0]
    info = bake(int(a[1]) if len(a) > 1 else 2048, float(a[2]) if len(a) > 2 else 0.04,
                int(a[3]) if len(a) > 3 else 64, png=os.path.splitext(out)[0] + '_ao.png')
    print('AO', info)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False,
                              export_skins=True, export_yup=True, export_apply=False,
                              export_image_format='AUTO', export_extras=True)
