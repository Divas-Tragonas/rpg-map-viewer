"""blender -b -P assemble.py -- config.json
Ajunta les peces d'un personatge de BG3 en un sol GLB sense animacions.

config: {"skeleton": base.glb, "parts": [{"glb":..., "objects": {mesh_name: material_id}}],
         "materials": {id: {"name","out":{"bm","nm","pm","mask"},"alpha","double_sided"}},
         "out": model.glb, "blend": debug.blend, "decimate": 1.0}
- L'esquelet sencer (amb els dummies) ve de l'esquelet base: les animacions hi van per nom d'os.
- Les malles de LOD0 de cada peça es lliguen a aquest esquelet (mateixos noms d'ossos).
- Importació amb bone_heuristic='BLENDER' perquè el repòs dels ossos no canviï (round trip)."""
import bpy, sys, json, re, os
import numpy as np

cfg = json.load(open(sys.argv[sys.argv.index('--') + 1], encoding='utf-8'))
bpy.ops.wm.read_factory_settings(use_empty=True)


def imp(path):
    before = set(bpy.data.objects)
    if path.lower().endswith('.dae'):
        bpy.ops.wm.collada_import(filepath=path)
    else:
        bpy.ops.import_scene.gltf(filepath=path, bone_heuristic='BLENDER', guess_original_bind_pose=False)
    return [o for o in bpy.data.objects if o not in before]


skel_objs = imp(cfg['skeleton'])
arm = [o for o in skel_objs if o.type == 'ARMATURE'][0]
arm.name = 'Skeleton'
bone_names = {b.name for b in arm.data.bones}
for o in skel_objs:
    if o.type == 'MESH':
        bpy.data.objects.remove(o)

def copy_missing_bones(src, dst):
    """Afegeix a dst els ossos de src que no hi són (facials del cap...), amb el pare pel nom."""
    have = {b.name for b in dst.data.bones}
    todo = [b for b in src.data.bones if b.name not in have]
    if not todo:
        return []
    m = dst.matrix_world.inverted() @ src.matrix_world
    data = [(b.name, m @ b.head_local, m @ b.tail_local, (m.to_3x3() @ b.matrix_local.to_3x3()),
             b.parent.name if b.parent else None) for b in todo]
    bpy.context.view_layer.objects.active = dst
    bpy.ops.object.mode_set(mode='EDIT')
    eb = dst.data.edit_bones
    for name, h, t, rot, par in data:
        e = eb.new(name)
        e.head, e.tail = h, t
        e.align_roll(rot.col[2])
    for name, h, t, rot, par in data:
        if par and par in eb:
            eb[name].parent = eb[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    return [d[0] for d in data]


kept = []
missing_bones = set()
added_bones = []
for part in cfg['parts']:
    objs = imp(part['glb'])
    for a in [o for o in objs if o.type == 'ARMATURE']:
        added_bones += copy_missing_bones(a, arm)
    bone_names = {b.name for b in arm.data.bones}
    want = part['objects']
    for o in objs:
        if o.type != 'MESH':
            continue
        base = re.sub(r'\.\d{3}$', '', o.name)
        if base not in want:
            bpy.data.objects.remove(o)
            continue
        mw = o.matrix_world.copy()
        o.parent = arm
        o.matrix_world = mw
        for m in o.modifiers:
            if m.type == 'ARMATURE':
                m.object = arm
        if not any(m.type == 'ARMATURE' for m in o.modifiers):
            m = o.modifiers.new('Armature', 'ARMATURE'); m.object = arm
        missing_bones |= {g.name for g in o.vertex_groups} - bone_names
        o['material_id'] = want[base]
        o.name = base
        kept.append(o)
    for o in list(bpy.data.objects):
        if o.type == 'ARMATURE' and o != arm:
            bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type == 'EMPTY':
        bpy.data.objects.remove(o)


def tex(nt, path, non_color=False):
    n = nt.nodes.new('ShaderNodeTexImage')
    n.image = bpy.data.images.load(path)
    if non_color:
        n.image.colorspace_settings.name = 'Non-Color'
    return n


def uvnode(nt, ob, idx):
    n = nt.nodes.new('ShaderNodeUVMap')
    uvs = ob.data.uv_layers
    n.uv_map = uvs[min(idx, len(uvs) - 1)].name if len(uvs) else ''
    return n


_img_cache = {}


def _pixels(path):
    if path not in _img_cache:
        im = bpy.data.images.load(path)
        w, h = im.size
        px = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        _img_cache[path] = (w, h, px.reshape(h, w, 4))
    return _img_cache[path]


def bake_fur_colors(ob, bm_path):
    """Color del cos (mostrejat a l'UV 1) → atribut de color per vèrtex de cantonada 'FurCol'."""
    w, h, px = _pixels(bm_path)
    uvs = ob.data.uv_layers
    src = uvs[1] if len(uvs) > 1 else uvs[0]
    if 'FurCol' in ob.data.color_attributes:
        ob.data.color_attributes.remove(ob.data.color_attributes['FurCol'])
    for ca in list(ob.data.color_attributes):
        ob.data.color_attributes.remove(ca)
    ca = ob.data.color_attributes.new('FurCol', 'BYTE_COLOR', 'CORNER')
    n = len(src.data)
    uv = np.empty(n * 2, dtype=np.float32)
    src.data.foreach_get('uv', uv)
    uv = uv.reshape(n, 2) % 1.0
    xs = np.clip((uv[:, 0] * w).astype(int), 0, w - 1)
    ys = np.clip((uv[:, 1] * h).astype(int), 0, h - 1)
    col = px[ys, xs].copy()
    # els píxels del PNG són sRGB i 'color' espera lineal (glTF COLOR_0 és lineal): sense això el
    # pelatge sortia molt més clar que el cos (v6.38)
    c = np.clip(col[:, :3], 0, 1)
    col[:, :3] = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    col[:, 3] = 1.0
    ca.data.foreach_set('color', col.ravel())
    # el segon UV ja no cal (glTF exportaria TEXCOORD_1 inútil)
    while len(uvs) > 1:
        uvs.remove(uvs[1])


def fur_rgba(mask_path):
    """Màscara L → RGBA blanca amb la màscara a l'alfa."""
    out = mask_path[:-4] + '_rgba.png'
    if not os.path.exists(out):
        w, h, p = _pixels(mask_path)
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[..., 3] = p[..., 0]
        im = bpy.data.images.new('furmask', w, h, alpha=True)
        im.pixels.foreach_set(rgba.ravel())
        im.filepath_raw = out; im.file_format = 'PNG'; im.save()
    return out


mats_cache = {}
report = []
for o in kept:
    mid = o['material_id']
    md = cfg['materials'].get(mid, {})
    if md.get('alpha') == 'hide':
        report.append((o.name, 'hide'))
        bpy.data.objects.remove(o)
        continue
    key = (mid, len(o.data.uv_layers), o.name if 'mask' in md.get('out', {}) else '')
    if key not in mats_cache:
        name = md.get('name') or mid
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes['Principled BSDF']
        out = md.get('out', {})
        is_fur = 'mask' in out
        if is_fur and out.get('bm'):
            # glTF: un sol UV per textura. El color del cos (UV 1) es cou als colors de vèrtex
            # i la màscara de fils (UV 0) va a l'alfa d'una textura blanca: color = vèrtex × textura.
            bake_fur_colors(o, out['bm'])
            mk = tex(nt, fur_rgba(out['mask']), True)
            nt.links.new(uvnode(nt, o, 0).outputs[0], mk.inputs[0])
            vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'FurCol'
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            nt.links.new(mk.outputs['Color'], mix.inputs[6]); nt.links.new(vc.outputs['Color'], mix.inputs[7])
            nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
            nt.links.new(mk.outputs['Alpha'], bsdf.inputs['Alpha'])
            bsdf.inputs['Roughness'].default_value = 0.85
        elif out.get('bm'):
            t = tex(nt, out['bm'])
            nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
            if md.get('alpha') == 'cut':
                nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha'])
        else:
            low = name.lower()
            col = (0.30, 0.18, 0.05, 1) if 'eye' in low else (0.55, 0.5, 0.45, 1)
            bsdf.inputs['Base Color'].default_value = col
            bsdf.inputs['Roughness'].default_value = 0.2 if 'eye' in low else 0.7
        if out.get('nm') and not is_fur:
            t = tex(nt, out['nm'], True)
            nm = nt.nodes.new('ShaderNodeNormalMap')
            nt.links.new(t.outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        if out.get('pm'):
            t = tex(nt, out['pm'], True)
            sep = nt.nodes.new('ShaderNodeSeparateColor')
            nt.links.new(t.outputs['Color'], sep.inputs['Color'])
            nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
            nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
        elif out.get('bm'):
            bsdf.inputs['Roughness'].default_value = 0.75
        if md.get('alpha') == 'cut':
            mat.blend_method = 'CLIP' if hasattr(mat, 'blend_method') else None
            try:
                mat.surface_render_method = 'DITHERED'
            except Exception:
                pass
            mat.alpha_threshold = 0.5 if hasattr(mat, 'alpha_threshold') else None
        mat.use_backface_culling = not md.get('double_sided')
        mats_cache[key] = mat
    o.data.materials.clear()
    o.data.materials.append(mats_cache[key])
    report.append((o.name, mats_cache[key].name, len(o.data.uv_layers)))

dec = cfg.get('decimate', 1.0)
if dec < 1.0:
    for o in [x for x in bpy.data.objects if x.type == 'MESH']:
        m = o.modifiers.new('Decimate', 'DECIMATE'); m.ratio = dec
        bpy.context.view_layer.objects.active = o
        # el decimate ha d'anar abans de l'armadura
        while o.modifiers.find('Decimate') > 0:
            bpy.ops.object.modifier_move_up(modifier='Decimate')
        bpy.ops.object.modifier_apply(modifier='Decimate')

os.makedirs(os.path.dirname(cfg['out']), exist_ok=True)
if cfg.get('blend'):
    bpy.ops.wm.save_as_mainfile(filepath=cfg['blend'])
bpy.ops.export_scene.gltf(filepath=cfg['out'], export_format='GLB', export_animations=False,
                          export_skins=True, export_yup=True, export_apply=False,
                          export_image_format='AUTO')
print('ASSEMBLE_JSON ' + json.dumps({'meshes': report, 'bones': len(bone_names),
                                     'missing_bones': sorted(missing_bones), 'added_bones': len(added_bones)}))
