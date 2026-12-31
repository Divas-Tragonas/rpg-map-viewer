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
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type == 'MESH' and o.data.shape_keys:
            # caps de companys (Gale, Withers): l'app no fa servir les expressions i el glTF les exportava
            # totes amb pes 1 (en Sildar sortia amb la boca oberta). Es queda la forma de base, i així el
            # cap també es pot delmar i subdividir com els altres.
            o.shape_key_clear()
    return new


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


def retarget(a, meshes):
    """Peça feta per a un altre esquelet (cabells i barbes humans en un nan, un mitjà o un elf): la malla
    és a la posició de repòs d'aquell esquelet. Es posa l'esquelet de la peça en la postura de repòs del
    personatge (ossos comuns; els propis de la peça els segueixen pel pare), s'aplica a la malla i
    aquella postura passa a ser el repòs de la peça. Retorna la distància màxima entre ossos (m)."""
    # només els ossos que mouen vèrtexs (o els seus pares, si són propis de la peça): diferències en ossos que
    # la malla no fa servir (columna, arrel) no la desplacen. Mesurant tots els ossos, els cabells de dona
    # (ben col·locats) es reajustaven igualment i quedaven enfonsats fins a les orelles (fase 9).
    used = set()
    for o in meshes:
        idx = {g.index: g.name for g in o.vertex_groups}
        for v in o.data.vertices:
            for g in v.groups:
                if g.weight > 0.01 and g.group in idx:
                    used.add(idx[g.group])
    anchors = set()
    for n in used:
        b = a.data.bones.get(n)
        while b is not None and b.name not in arm.data.bones:
            b = b.parent
        if b is not None:
            anchors.add(b.name)
    common = [b for b in a.data.bones if b.name in anchors]
    if not common:
        return 0.0
    diff = max(((a.matrix_world @ b.head_local) - (arm.matrix_world @ arm.data.bones[b.name].head_local)).length
               for b in common)
    if diff < 0.005:
        return 0.0
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = a
    bpy.ops.object.mode_set(mode='POSE')
    depth = lambda b: len(b.parent_recursive)
    for b in sorted(a.data.bones, key=depth):
        if b.name in arm.data.bones:
            a.pose.bones[b.name].matrix = a.matrix_world.inverted() @ arm.matrix_world @ arm.data.bones[b.name].matrix_local
            bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in meshes:
        mods = [m for m in o.modifiers if m.type == 'ARMATURE' and m.object == a]
        if not mods:
            continue
        if o.data.shape_keys:
            continue   # no es pot aplicar amb shape keys; queda com estava
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mods[0].name)
        m = o.modifiers.new('Armature', 'ARMATURE'); m.object = a
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = a
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return diff


# Codis del canal G (0-255) del color de vèrtex del cos nu de BG3 per a cada VertexColorMaskSlot
# (bg3.wiki «Modding:VertexColorMaskSlots»; quadren amb els 12 valors de HUM_M_NKD_Body_A). El motor
# no pinta els vèrtexs del cos amb el codi d'una part que alguna peça equipada declara: així les botes
# no deixen sortir els peus ni la cuirassa el tors.
MASK_G = {'Torso': 50, 'Shoulders': 30, 'upperarm': 65, 'lowerarm': 80, 'wrists': 58, 'hands': 95,
          'Thighs': 185, 'knees': 15, 'shins': 36, 'feet': 150, 'decolletage_01': 110, 'decolletage_02': 130,
          'Underwear_Bra': 208, 'Underwear_Panties': 213, 'Underwear_Panties_Tail': 213, 'Private_Parts': 40,
          'ModestyLeaf': 5, 'Nipple Covers': 45, 'Sleeves': 56, 'Pants': 20}


def mask_body(o, slots):
    """Treu les cares del cos nu que toquen un vèrtex d'una part amagada (el motor el descarta; un
    triangle amb un vèrtex descartat no es pinta). Retorna [cares abans, cares tretes, {codi: vèrtexs}]."""
    codes = {MASK_G[s] for s in slots if s in MASK_G}
    me = o.data
    ca = me.color_attributes[0] if len(me.color_attributes) else None
    if not codes or ca is None:
        return None
    n = len(ca.data)
    col = np.empty(n * 4, dtype=np.float32)
    ca.data.foreach_get('color', col)
    g = np.rint(col.reshape(n, 4)[:, 1] * 255).astype(int)
    if ca.domain == 'CORNER':
        vg = np.full(len(me.vertices), -1)
        vi = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get('vertex_index', vi)
        vg[vi] = g
    else:
        vg = g
    # Blender desa el color importat amb una conversió de color que mou el byte ±1 (110 → 109, 150 → 151,
    # 185 → 184: sense això els peus, les cuixes i l'escot no s'amagaven). Cada vèrtex va al codi conegut més
    # proper si és a ±1; els codes més propers entre ells (0x38 i 0x3A) són a 2 i no es confonen.
    known = np.array(sorted(set(MASK_G.values())))
    near = known[np.abs(vg[:, None] - known[None, :]).argmin(1)]
    vg = np.where(np.abs(vg - near) <= 1, near, vg)
    hidden = np.isin(vg, list(codes))
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    faces = [f for f in bm.faces if any(hidden[v.index] for v in f.verts)]
    total = len(bm.faces)
    bmesh.ops.delete(bm, geom=faces, context='FACES')
    bm.to_mesh(me); bm.free()
    u, c = np.unique(vg, return_counts=True)
    return [total, len(faces), {int(a): int(b) for a, b in zip(u, c)}]


def fix_up_axis(a, objs):
    """Peça en un altre eix vertical (el DAE del cos del gul, GHOUL_A_Body: Divine no en pot fer el GLB i el DAE
    surt amb Y amunt, sense girar). Els ossos comuns quadren amb l'esquelet base després d'un gir de 90° a l'eix X,
    però el reajust (retarget) posava cada os en l'orientació de l'os base, i els ossos del DAE (tots +Y, sense
    l'orientació del fitxer) en tenen una altra: braços i cames retorçats. Si un gir dels eixos fa quadrar els caps
    dels ossos (< 5 mm), es gira la peça sencera i s'aplica; aleshores el reajust ja no cal. Retorna el gir (graus)."""
    from mathutils import Matrix
    import math
    common = [b for b in a.data.bones if b.name in arm.data.bones]
    if len(common) < 3:
        return 0
    def err(R):
        return max(((R @ a.matrix_world @ b.head_local) - (arm.matrix_world @ arm.data.bones[b.name].head_local)).length
                   for b in common)
    if err(Matrix.Identity(4)) < 0.05:
        return 0
    for deg in (90, -90):
        R = Matrix.Rotation(math.radians(deg), 4, 'X')
        if err(R) < 0.005:
            roots = [o for o in objs if o.parent is None or o.parent not in objs]
            for o in roots:
                o.matrix_world = R @ o.matrix_world
            bpy.context.view_layer.update()
            bpy.ops.object.select_all(action='DESELECT')
            for o in objs:
                if o.type in ('ARMATURE', 'MESH'):
                    o.select_set(True)
            bpy.context.view_layer.objects.active = a
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
            return deg
    return 0


masked = {}
kept = []
axis_fixed = []
missing_bones = set()
added_bones = []
retargeted = []


def top_z(meshes):
    """Alçada màxima (món) de les malles tal com es veuen (amb l'esquelet aplicat)."""
    dg = bpy.context.evaluated_depsgraph_get()
    z = None
    for o in meshes:
        e = o.evaluated_get(dg)
        me = e.to_mesh()
        for v in me.vertices:
            w = (e.matrix_world @ v.co).z
            z = w if z is None else max(z, w)
        e.to_mesh_clear()
    return z


head_top = None
for part in cfg['parts']:
    objs = imp(part['glb'])
    pname = os.path.basename(part['glb'])
    meshes = [o for o in objs if o.type == 'MESH' and re.sub(r'\.\d{3}$', '', o.name) in part['objects']]
    if re.search(r'_NKD_Head_', pname) and meshes:
        head_top = top_z(meshes)
    for a in [o for o in objs if o.type == 'ARMATURE']:
        g = fix_up_axis(a, objs)
        if g:
            axis_fixed.append([pname, g])
        skip = bool(os.environ.get('DIVAS_NO_RETARGET'))
        if not skip and pname.upper().startswith('HAIR_') and head_top is not None and meshes:
            # cabells que ja coronen el cap (dalt de tot entre 1 cm per sota i 10 cm per sobre): ja són al
            # seu lloc i no es reajusten (alguns cabells de dona tenen l'esquelet desplaçat però la malla bé)
            t = top_z(meshes)
            skip = t is not None and head_top - 0.01 <= t <= head_top + 0.10
        d = 0 if skip else retarget(a, [o for o in objs if o.type == 'MESH'])
        if d:
            retargeted.append([os.path.basename(part['glb']), round(d, 3)])
        added_bones += copy_missing_bones(a, arm)
    bone_names = {b.name for b in arm.data.bones}
    want = part['objects']
    k0 = len(kept)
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
        if part.get('naked_body') and cfg.get('hide_body_slots'):
            r = mask_body(o, cfg['hide_body_slots'])
            if r:
                masked[base] = r
        kept.append(o)
    # peça escalada (compose «escala_peces», p. ex. la boina d'en Volo al Gota, feta per a un cap de gnom): al
    # voltant del centre horitzontal de la peça i d'una alçada «pivot» (fracció de la caixa des de baix), en repòs
    if part.get('escala'):
        from mathutils import Vector
        pm = kept[k0:]
        pts = [o.matrix_world @ v.co for o in pm for v in o.data.vertices]
        if pts:
            lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
            hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
            piv = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z + (hi.z - lo.z) * part.get('pivot', 0.3)))
            k = part['escala']
            for o in pm:
                inv = o.matrix_world.inverted()
                for v in o.data.vertices:
                    w = o.matrix_world @ v.co
                    v.co = inv @ (piv + (w - piv) * k)
    for o in list(bpy.data.objects):
        if o.type == 'ARMATURE' and o != arm:
            bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type == 'EMPTY':
        bpy.data.objects.remove(o)


# --- Pas «roba» (v6.71) -------------------------------------------------------------------------------------
# BG3 mou les faldilles i capes amb una simulació (ClothParams + ClothProxyMapping): els pesos de la malla visible
# només són l'objectiu d'una molla, i la simulació no deixa estirar cap aresta més de ×1,2. Nosaltres pintem només
# els pesos: la faldilla del hobgoblin té cada meitat del panell al seu genoll al 100 % i s'obria pel mig com una
# cortina (arestes ×90 a idle, ×153 a walk). Només a les malles amb costures L↔R (arestes entre un vèrtex simulat
# de la cama L i un de la R), a la franja del mig (|x| < CLOTH_HALF, escalat amb la separació dels malucs): el pes
# total de la cama es reparteix entre L i R amb un fos suau per x i una part CLOTH_ROOT × R passa a l'arrel; cap a
# les vores de la franja es fon amb els pesos originals. Diagnosi: WORK/evidence/hobgoblin-falda.
CLOTH_HALF = 0.20      # m, per a malucs a ±0,111 m (hobgoblin)
CLOTH_ROOT = 0.30


def cloth_reweight(o, a):
    me = o.data
    if not len(me.color_attributes) or not o.vertex_groups:
        return None
    ca = me.color_attributes[0]
    n = len(ca.data)
    col = np.empty(n * 4, dtype=np.float32)
    ca.data.foreach_get('color', col)
    r = col.reshape(n, 4)[:, 0]
    if ca.domain == 'CORNER':
        cw = np.zeros(len(me.vertices), dtype=np.float32)
        vi = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get('vertex_index', vi)
        np.maximum.at(cw, vi, r)
    else:
        cw = r
    bones = a.data.bones
    hl, hr = bones.get('Hip_L'), bones.get('Hip_R')
    if hl is None or hr is None:
        return None
    xl, xr = (a.matrix_world @ hl.head_local).x, (a.matrix_world @ hr.head_local).x
    if abs(xl - xr) < 1e-4:
        return None
    sgn = 1.0 if xl > xr else -1.0
    half = CLOTH_HALF * abs(xl - xr) / 0.222
    side = {}
    for b in bones:
        for h, s in ((hl, 'L'), (hr, 'R')):
            if b == h or h in b.parent_recursive:
                side[b.name] = s
    swap = lambda nm, s: re.sub(r'_%s(?=_|$)' % s, '_' + ('R' if s == 'L' else 'L'), nm)
    root = 'Root_M' if 'Root_M' in bones else None
    idx = {g.index: g.name for g in o.vertex_groups}
    ss = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(min(1.0, max(0.0, (x - e0) / (e1 - e0))))
    W, lab = {}, {}
    for vtx in me.vertices:
        w = {}
        for g in vtx.groups:
            if g.weight > 0:
                w[idx[g.group]] = w.get(idx[g.group], 0.0) + g.weight
        W[vtx.index] = w
        wl = sum(x for k, x in w.items() if side.get(k) == 'L')
        wr = sum(x for k, x in w.items() if side.get(k) == 'R')
        if cw[vtx.index] > 0 and wl + wr > 0.3:
            lab[vtx.index] = 'L' if wl > 2 * wr else ('R' if wr > 2 * wl else None)
    # Només on el problema hi és: costures entre un vèrtex de la cama L i un de la R (el panell del mig de la
    # faldilla del hobgoblin). Aplicat a tota la roba, empitjorava el minotaure, el bard i el cavaller negre.
    seams = [e for e in me.edges if {lab.get(e.vertices[0]), lab.get(e.vertices[1])} == {'L', 'R'}]
    rep = {'vertices': len(me.vertices), 'simulats': int((cw > 0).sum()), 'costures': len(seams), 'repartits': 0,
           'mig_m': round(half, 3), 'arrel': CLOTH_ROOT}
    if not seams:
        return rep
    for vtx in me.vertices:
        c = float(cw[vtx.index])
        if c <= 0:
            continue
        x = sgn * (o.matrix_world @ vtx.co).x
        g_ = 1.0 - ss(0.5 * half, half, abs(x))     # 1 a la franja del mig, 0 fora de ±mig
        if g_ <= 0:
            continue
        w = W[vtx.index]
        leg = {k: x_ for k, x_ in w.items() if k in side}
        tot = sum(leg.values())
        if tot <= 0:
            continue
        dist = {}   # repartiment per os, expressat al costat L
        for k, x_ in leg.items():
            kl = k if side[k] == 'L' else swap(k, 'R')
            dist[kl] = dist.get(kl, 0.0) + x_ / tot
        if any(swap(k, 'L') not in bones or k not in bones for k in dist):
            continue   # sense os simètric: no es toca
        f = ss(-half, half, x)
        nw = {k: x_ for k, x_ in w.items() if k not in side}
        for kl, s_ in dist.items():
            nw[kl] = nw.get(kl, 0.0) + tot * s_ * f
            kr = swap(kl, 'L')
            nw[kr] = nw.get(kr, 0.0) + tot * s_ * (1 - f)
        if root:
            s_ = sum(nw.values()) or 1.0
            nw = {k: x_ / s_ * (1 - CLOTH_ROOT * c) for k, x_ in nw.items()}
            nw[root] = nw.get(root, 0.0) + CLOTH_ROOT * c
        so = sum(w.values()) or 1.0      # fos amb els pesos originals segons la franja
        mix = {k: (1 - g_) * w.get(k, 0.0) / so + g_ * nw.get(k, 0.0) for k in set(w) | set(nw)}
        top = sorted(mix.items(), key=lambda kv: -kv[1])[:4]
        s_ = sum(x_ for _, x_ in top) or 1.0
        for g in list(vtx.groups):
            o.vertex_groups[g.group].remove([vtx.index])
        for k, x_ in top:
            if x_ / s_ > 1e-4:
                (o.vertex_groups.get(k) or o.vertex_groups.new(name=k)).add([vtx.index], x_ / s_, 'REPLACE')
        rep['repartits'] += 1
    return rep


cloth_report = {}
if not os.environ.get('DIVAS_NO_CLOTH'):
    cloth_render = {nm for p in cfg['parts'] for nm in (p.get('cloth') or {}).get('render', [])}
    for o in kept:
        if o.name in cloth_render and o.name in bpy.data.objects:
            r = cloth_reweight(o, arm)
            if r:
                cloth_report[o.name] = r
# ------------------------------------------------------------------------------------------------------------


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
    # es refà si la màscara és més nova: abans es reaprofitava sempre i, amb una màscara nova, el GLB sortia igual
    if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(mask_path):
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
            # ulls sense textura de color: marró fosc i poc brillants (amb 0.30/0.18 i rugositat 0.2
            # sortien daurats amb el mapa d'entorn)
            col = (0.12, 0.08, 0.05, 1) if 'eye' in low else (0.55, 0.5, 0.45, 1)
            bsdf.inputs['Base Color'].default_value = col
            bsdf.inputs['Roughness'].default_value = 0.35 if 'eye' in low else 0.7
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
subdivided = []
if dec < 1.0:
    # les malles amb shape keys no es poden delmar (el cap d'en Withers, v7.60): queden senceres
    for o in [x for x in bpy.data.objects if x.type == 'MESH' and not x.data.shape_keys]:
        m = o.modifiers.new('Decimate', 'DECIMATE'); m.ratio = dec
        bpy.context.view_layer.objects.active = o
        # el decimate ha d'anar abans de l'armadura
        while o.modifiers.find('Decimate') > 0:
            bpy.ops.object.modifier_move_up(modifier='Decimate')
        bpy.ops.object.modifier_apply(modifier='Decimate')

# Alta qualitat: el joc tessel·la les cares en temps real; aquí fem una subdivisió
# Catmull-Clark (nivell 1) al cap i a les orelles perquè el perfil no es vegi poligonal.
if dec >= 1.0 and not os.environ.get('DIVAS_NO_SUBDIV') and cfg.get('subdivisio', True):
    for o in [x for x in bpy.data.objects if x.type == 'MESH']:
        n = o.name
        if '_NKD_Head_' in n and not any(k in n for k in ('Eyes', 'Mouth', 'Tear', 'Lashes')):
            if o.data.shape_keys:
                continue
            # el joc parteix els vèrtexs a les costures d'UV: soldar-los o la subdivisió hi obre esquerdes
            import bmesh
            bm = bmesh.new(); bm.from_mesh(o.data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
            bm.to_mesh(o.data); bm.free()
            if hasattr(o.data, 'free_normals_split'):
                pass
            try:
                bpy.context.view_layer.objects.active = o
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
            except Exception:
                pass
            for poly in o.data.polygons:
                poly.use_smooth = True
            m = o.modifiers.new('Subdiv', 'SUBSURF'); m.levels = 1; m.render_levels = 1
            m.boundary_smooth = 'PRESERVE_CORNERS'; m.uv_smooth = 'PRESERVE_BOUNDARIES'
            bpy.context.view_layer.objects.active = o
            while o.modifiers.find('Subdiv') > 0:
                bpy.ops.object.modifier_move_up(modifier='Subdiv')
            bpy.ops.object.modifier_apply(modifier='Subdiv')
            subdivided.append(n)


# --- Ulleres fetes a mà (compose «ulleres») -----------------------------------------------------------------
# BG3 no té ulleres rodones (només les del cirurgià, amb lupes). Muntura fina de geometria pròpia: dos anells
# davant dels ulls, pont i patilles fins a les orelles, tot amb pes 1 a l'os del cap (es mou amb el cap).
# Mides a partir de la malla dels ulls i del cap en repòs. {"radi": 0.018, "gruix": 0.0011, "color": [r,g,b]}
def add_glasses(spec):
    from mathutils import Vector
    import bmesh, math
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    eyes = [o for o in meshes if 'NKD_Head' in o.name and 'Eyes' in o.name and 'Eyeshadow' not in o.name]
    heads = [o for o in meshes if '_NKD_Head_' in o.name and not any(k in o.name for k in
             ('Eye', 'Mouth', 'Tear', 'Lash', 'Ears', 'Scalp'))]
    if not eyes or not heads:
        return None
    ep = [eyes[0].matrix_world @ v.co for v in eyes[0].data.vertices]
    hp = [heads[0].matrix_world @ v.co for v in heads[0].data.vertices]
    def box(pts):
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        return lo, hi
    sides = []
    for s in (1, -1):
        pts = [p for p in ep if p.x * s > 0]
        lo, hi = box(pts)
        sides.append(((lo + hi) / 2, (hi.x - lo.x) / 2))
    mid = (sides[0][0] + sides[1][0]) / 2
    hlo, hhi = box(hp)
    hc = (hlo + hhi) / 2
    fwd = Vector((mid.x - hc.x, mid.y - hc.y, 0)).normalized()
    up = Vector((0, 0, 1))
    R = spec.get('radi', 0.018)
    t = spec.get('gruix', 0.0011)
    ring_d = spec.get('davant', 0.014)
    near = [p for p in hp if abs(p.z - mid.z) < 0.02]
    bm = bmesh.new()

    def tube(pts, closed=False, n=6):
        rings = []
        for i, p in enumerate(pts):
            a = pts[(i + 1) % len(pts)] if (closed or i + 1 < len(pts)) else p
            b = pts[i - 1] if (closed or i > 0) else p
            d = (a - b).normalized()
            u = d.cross(up)
            if u.length < 1e-4:
                u = d.cross(fwd)
            u.normalize()
            w = d.cross(u).normalized()
            rings.append([bm.verts.new(p + t * (math.cos(k * 2 * math.pi / n) * u + math.sin(k * 2 * math.pi / n) * w))
                          for k in range(n)])
        segs = len(rings) if closed else len(rings) - 1
        for i in range(segs):
            r0, r1 = rings[i], rings[(i + 1) % len(rings)]
            for k in range(n):
                bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))

    centers = []
    for (c, r_eye), s in zip(sides, (1, -1)):
        side = Vector((c.x - mid.x, c.y - mid.y, 0)).normalized()
        cc = c + fwd * (r_eye + ring_d)
        centers.append((cc, side))
        tube([cc + R * (math.cos(a) * side + math.sin(a) * up) for a in
              [k * 2 * math.pi / 40 for k in range(40)]], closed=True)
        # patilla: de la vora de fora fins a l'orella, arran del costat del cap
        hw = max(abs((p - hc).dot(side)) for p in near) if near else 0.075
        p0 = cc + side * R
        back = hc + side * (hw + 0.004) + up * (cc.z - hc.z)
        ear = back - fwd * (fwd.dot(back - hc) + 0.01)
        tube([p0, p0 + side * 0.008 - fwd * 0.006, back + fwd * 0.01, ear, ear - up * 0.02 - fwd * 0.01])
    # pont entre els dos anells, una mica per sobre del centre
    (c1, s1), (c2, s2) = centers
    a1 = c1 - s1 * R * 0.94 + up * R * 0.35
    a2 = c2 - s2 * R * 0.94 + up * R * 0.35
    m = (a1 + a2) / 2 + up * 0.003 + fwd * 0.002
    tube([a1, m, a2])
    me = bpy.data.meshes.new('Ulleres_Mesh')
    bm.to_mesh(me); bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    ob = bpy.data.objects.new('Ulleres_Mesh', me)
    bpy.context.scene.collection.objects.link(ob)
    bone = 'Head_M' if 'Head_M' in bone_names else next((b for b in bone_names if 'Head' in b), None)
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    ob.parent = arm
    mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
    mat = bpy.data.materials.new('Ulleres')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*spec.get('color', [0.30, 0.22, 0.10]), 1)
    bsdf.inputs['Metallic'].default_value = 0.9
    bsdf.inputs['Roughness'].default_value = 0.35
    me.materials.append(mat)
    report.append(('Ulleres_Mesh', 'Ulleres', 0))
    return {'radi': R, 'ulls': [list(map(lambda x: round(x, 4), s[0])) for s in sides], 'os': bone}


def cut_moustache(spec):
    """Compose «sense_bigoti» (v7.23): treu el bigoti d'una barba que el porta (el joc no té barba de collar
    sense bigoti). Es buiden les cares de la barba damunt la línia dels llavis i a prop del mig de la boca (en
    repòs), i es conserven la perilla, les galtes i les patilles. La línia i l'amplada surten de la malla de
    l'interior de la boca. spec = {"peca": subcadena del nom de la malla (p. ex. «BEARD_»), "marge": m per
    damunt del centre de la boca (0,004), "ample": factor sobre la meitat de l'amplada de la boca (1,25)}.
    Amb "arc": {"baix": m per sota del centre de la boca al mig (0,008), "orella": m respecte dels ulls a l'amplada
    del cap (-0,035), "corba": exponent de la corba (1,6)}, el tall segueix un arc des de l'orella fins a sota la
    boca i es treu tot el que queda per sobre (bigoti i les bandes de les galtes que hi pugen)."""
    import bmesh
    if spec is True:
        spec = {}
    key = spec.get('peca', 'BEARD_')
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    mouth = [o for o in meshes if 'Mouth_Interior' in o.name]
    beards = [o for o in meshes if key.lower() in o.name.lower()]
    if not mouth or not beards:
        return None
    mp = [mouth[0].matrix_world @ v.co for v in mouth[0].data.vertices]
    cx = (min(p.x for p in mp) + max(p.x for p in mp)) / 2
    cz = (min(p.z for p in mp) + max(p.z for p in mp)) / 2
    half = (max(p.x for p in mp) - min(p.x for p in mp)) / 2 * float(spec.get('ample', 1.25))
    zline = cz + float(spec.get('marge', 0.004))
    # tall en arc (v7.24): des de l'orella baixa cap a sota la boca; es treu tot el que queda per sobre
    arc = spec.get('arc')
    if arc:
        eyes = [o for o in meshes if 'NKD_Head' in o.name and 'Eyes' in o.name and 'Eyeshadow' not in o.name]
        heads = [o for o in meshes if '_NKD_Head_' in o.name and not any(k in o.name for k in
                 ('Eye', 'Mouth', 'Tear', 'Lash', 'Ears', 'Scalp'))]
        ez = None
        if eyes:
            ep = [eyes[0].matrix_world @ v.co for v in eyes[0].data.vertices]
            ez = sum(p.z for p in ep) / len(ep)
        hx = 0.075
        if heads and ez is not None:
            hp = [heads[0].matrix_world @ v.co for v in heads[0].data.vertices]
            band = [abs(p.x - cx) for p in hp if abs(p.z - ez) < 0.03]
            hx = max(band) if band else hx
        z_mid = cz - float(arc.get('baix', 0.008))
        z_ear = (ez if ez is not None else cz + 0.07) + float(arc.get('orella', -0.035))
        corba = float(arc.get('corba', 1.6))

        # perilla (v7.25): sota el llavi, una franja de mig ample «perilla» × meitat de la boca queda tallada a
        # z_mid; fora d'ella el tall baixa «galta» m més i puja seguint la mandíbula fins a l'orella
        pw = float(arc.get('perilla', 0)) * half / float(spec.get('ample', 1.25))
        z_low = z_mid - float(arc.get('galta', 0))

        def zcut(dx):
            if pw and dx < pw:
                return z_mid
            t = min(1.0, max(0.0, (dx - pw) / max(hx - pw, 1e-3)))
            z0 = z_low if pw else z_mid
            return z0 + (z_ear - z0) * t ** corba
    removed = 0
    for o in beards:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        mw = o.matrix_world
        dead = []
        for f in bm.faces:
            c = mw @ f.calc_center_median()
            if arc:
                if c.z > zcut(abs(c.x - cx)):
                    dead.append(f)
            elif c.z > zline and abs(c.x - cx) < half:
                dead.append(f)
        bmesh.ops.delete(bm, geom=dead, context='FACES')
        bm.to_mesh(o.data)
        bm.free()
        removed += len(dead)
    report.append(('sense_bigoti', [o.name for o in beards], removed))
    return removed


cut = cut_moustache(cfg['sense_bigoti']) if cfg.get('sense_bigoti') else None
print('SENSE_BIGOTI', cut)


def beard_darken(strength):
    """Pell més fosca sota la barba (v7.27), com el «BeardDarken» del CHAR_Skin_Head_v3 del joc: allà el motor
    enfosqueix la pell amb el color de la barba on n'hi ha. Aquí: per a cada vèrtex del cap, la distància a la
    malla de la barba (ja retallada per «sense_bigoti») → pes 1 a menys de 4 mm i 0 a partir de 12 mm; els pesos
    s'escampen a l'UV del cap (mitjana amb desenfocament) i la textura de color es multiplica per
    (1 − pes·força) tenyit amb el color mitjà de la barba. Compose «barba_fosca»: força (0,16) o false."""
    from mathutils.bvhtree import BVHTree
    import bmesh
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    beards = [o for o in meshes if 'beard_' in o.name.lower() and not o.get('hairEdge')]
    heads = [o for o in meshes if '_NKD_Head_' in o.name and not any(k in o.name for k in
             ('Eye', 'Mouth', 'Tear', 'Lash', 'Ears', 'Scalp'))]
    if not beards or not heads:
        return None
    bm = bmesh.new()
    for b in beards:
        t = bmesh.new(); t.from_mesh(b.data); t.transform(b.matrix_world)
        tmp = bpy.data.meshes.new('_tmp'); t.to_mesh(tmp); t.free()
        bm.from_mesh(tmp); bpy.data.meshes.remove(tmp)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    # color mitjà de la barba (textura de color, on l'alfa > 0,5)
    tint = np.array([0.25, 0.18, 0.12], np.float32)
    for b in beards:
        mat = b.data.materials[0] if b.data.materials else None
        im = next((n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and
                   n.image.colorspace_settings.name != 'Non-Color'), None) if mat and mat.node_tree else None
        if im:
            w, h, px = _pixels(bpy.path.abspath(im.filepath))
            a = px[..., 3] > 0.5
            if a.any():
                tint = px[a][:, :3].mean(0).astype(np.float32)
            break
    done = []
    for hd in heads:
        mat = hd.data.materials[0] if hd.data.materials else None
        node = next((n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and
                     n.image.colorspace_settings.name != 'Non-Color'), None) if mat and mat.node_tree else None
        if not node or not hd.data.uv_layers:
            continue
        mw = hd.matrix_world
        vw = np.zeros(len(hd.data.vertices), np.float32)
        for i, v in enumerate(hd.data.vertices):
            hit = tree.find_nearest(mw @ v.co, 0.012)
            if hit[0] is not None:
                d = hit[3]
                vw[i] = 1.0 - min(1.0, max(0.0, (d - 0.004) / 0.008))
        if not vw.any():
            continue
        uvl = hd.data.uv_layers.active.data
        n = len(uvl)
        uv = np.empty(n * 2, np.float32); uvl.foreach_get('uv', uv); uv = uv.reshape(n, 2) % 1.0
        li = np.empty(n, np.int32); hd.data.loops.foreach_get('vertex_index', li)
        R = 256
        xs = np.clip((uv[:, 0] * R).astype(int), 0, R - 1); ys = np.clip((uv[:, 1] * R).astype(int), 0, R - 1)
        acc = np.zeros((R, R), np.float32); cnt = np.zeros((R, R), np.float32)
        np.add.at(acc, (ys, xs), vw[li]); np.add.at(cnt, (ys, xs), 1.0)

        def blur(a, r=3, it=3):
            for _ in range(it):
                for ax in (0, 1):
                    c = np.cumsum(np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in (0, 1)], mode='edge'), axis=ax)
                    a = (np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)) / (2 * r + 1)
            return a
        W = np.where(cnt > 0, acc / np.maximum(cnt, 1e-6), 0)
        Wb = blur(W) / np.maximum(blur((cnt > 0).astype(np.float32)), 1e-3)
        Wb = np.clip(Wb, 0, 1)
        src = bpy.path.abspath(node.image.filepath)
        w, h, px = _pixels(src)
        yi = (np.arange(h) * R // h).clip(0, R - 1); xi = (np.arange(w) * R // w).clip(0, R - 1)
        Wf = Wb[yi][:, xi][..., None] * float(strength)
        out = px.copy()
        out[..., :3] = px[..., :3] * (1 - Wf + Wf * np.clip(tint * 1.6, 0, 1))
        im = bpy.data.images.new(hd.name + '_barba', w, h, alpha=True)
        im.pixels.foreach_set(out.ravel())
        im.filepath_raw = os.path.join(os.path.dirname(cfg['out']), hd.name + '_barba.png')
        im.file_format = 'PNG'; im.save()
        node.image = im
        done.append(hd.name)
    report.append(('barba_fosca', done, float(strength)))
    return done


bf = cfg.get('barba_fosca', 0.16)
print('BARBA_FOSCA', beard_darken(bf) if bf else None)


def _uv_splat(objs_vals, R=256):
    """Valors per vèrtex de diverses malles → graella UV R×R (mitjana desenfocada); cobertura a part."""
    acc = np.zeros((R, R), np.float32); cnt = np.zeros((R, R), np.float32)
    for ob, vals in objs_vals:
        uvl = ob.data.uv_layers.active.data
        n = len(uvl)
        uv = np.empty(n * 2, np.float32); uvl.foreach_get('uv', uv); uv = uv.reshape(n, 2) % 1.0
        li = np.empty(n, np.int32); ob.data.loops.foreach_get('vertex_index', li)
        xs = np.clip((uv[:, 0] * R).astype(int), 0, R - 1); ys = np.clip((uv[:, 1] * R).astype(int), 0, R - 1)
        np.add.at(acc, (ys, xs), vals[li]); np.add.at(cnt, (ys, xs), 1.0)

    def blur(a, r=3, it=3):
        for _ in range(it):
            for ax in (0, 1):
                c = np.cumsum(np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in (0, 1)], mode='edge'), axis=ax)
                a = (np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)) / (2 * r + 1)
        return a
    W = np.where(cnt > 0, acc / np.maximum(cnt, 1e-6), 0)
    return np.clip(blur(W) / np.maximum(blur((cnt > 0).astype(np.float32)), 1e-3), 0, 1)


def sss_mask():
    """Màscara de pell fina per al SSS (v7.34), a l'alfa de la textura de color del cap: el joc no en porta (la
    dispersió de BG3 va per perfil, sense mapa) i la curvatura marcava arrugues i solcs. Com a les màscares de
    gruix dels artistes: orelles, nas i llavis blancs, parpelles a mitges, la resta gairebé negra. Es fa per
    regions a partir de punts de referència de la geometria en repòs: ulls (malla dels ulls), boca (interior de
    la boca), punta del nas (el punt més avançat entre ulls i boca) i orelles (els costats més amples del cap a
    l'alçada dels ulls, o la malla d'orelles). El visor la llegeix si el material porta l'extra «sss_mask»."""
    from mathutils import Vector
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    eyes = [o for o in meshes if 'NKD_Head' in o.name and 'Eyes' in o.name and 'Eyeshadow' not in o.name]
    mouth = [o for o in meshes if 'Mouth_Interior' in o.name]
    skin = [o for o in meshes if '_NKD_Head_' in o.name and not any(k in o.name for k in
            ('Eye', 'Mouth', 'Tear', 'Lash', 'Scalp')) and o.data.uv_layers]
    if not eyes or not mouth or not skin:
        return None
    ep = [eyes[0].matrix_world @ v.co for v in eyes[0].data.vertices]
    mp = [mouth[0].matrix_world @ v.co for v in mouth[0].data.vertices]
    cx = sum(p.x for p in mp) / len(mp)
    eL = [p for p in ep if p.x < cx]; eR = [p for p in ep if p.x >= cx]
    if not eL or not eR:
        return None
    ec = [sum(l, Vector()) / len(l) for l in (eL, eR)]
    s = (ec[0] - ec[1]).length                      # distància entre ulls
    mc = sum(mp, Vector()) / len(mp)
    emid = (ec[0] + ec[1]) / 2
    allp = [(o, o.matrix_world @ v.co) for o in skin for v in o.data.vertices]
    hc = sum((p for _, p in allp), Vector()) / len(allp)
    fwd = Vector((mc.x - hc.x, mc.y - hc.y, 0)).normalized()
    band = [p for _, p in allp if mc.z < p.z < emid.z and abs(p.x - cx) < 0.25 * s]
    tip = max(band, key=lambda p: p.dot(fwd)) if band else emid + fwd * 0.4 * s
    hxmax = max(abs(p.x - cx) for _, p in allp)
    ear_w = [abs(p.x - cx) for _, p in allp if mc.z - 0.3 * s < p.z < emid.z + 0.4 * s]
    ear_x = max(ear_w) if ear_w else hxmax

    def seg_dist(p, a, b):
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.dot(ab), 1e-9)))
        return (p - (a + ab * t)).length

    def sm(e0, e1, x):
        t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
        return t * t * (3 - 2 * t)
    bridge = emid + fwd * 0.25 * s
    base = 0.08
    per = []
    for o in skin:
        mw = o.matrix_world
        vals = np.empty(len(o.data.vertices), np.float32)
        ears_obj = 'Ears' in o.name
        for i, v in enumerate(o.data.vertices):
            p = mw @ v.co
            if ears_obj:
                vals[i] = 1.0; continue
            # nas: con, ample a la punta i les ales (0,32·s) i estret al pont (0,1·s)
            ab = bridge - tip
            tn = max(0.0, min(1.0, (p - tip).dot(ab) / max(ab.dot(ab), 1e-9)))
            rn = 0.32 * s * (1 - tn) + 0.1 * s * tn
            nose = 1 - sm(0.55 * rn, rn, seg_dist(p, tip, bridge))
            d = p - mc
            lr = ((d.x / (0.52 * s)) ** 2 + (d.z / (0.2 * s)) ** 2) ** 0.5
            lips = (1 - sm(0.7, 1.1, lr)) * (1 - sm(0.0, 0.25 * s, -d.dot(fwd) - 0.1 * s))
            # parpelles: només la de dalt, a mitges (la bossa de sota l'ull i l'entrecella no)
            lid = max((1 - sm(0.3, 0.5, (p - c).length / s)) * sm(-0.02 * s, 0.06 * s, p.z - c.z) for c in ec) * 0.45
            ear = sm(0.86, 0.97, abs(p.x - cx) / max(ear_x, 1e-6)) * (1 - sm(0.3 * s, 0.6 * s, abs(p.z - emid.z + 0.15 * s)))
            vals[i] = max(base, nose, lips, lid, ear)
        per.append((o, vals))
    done = []
    imgs = {}
    for o, vals in per:
        mat = o.data.materials[0] if o.data.materials else None
        node = next((n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and
                     n.image.colorspace_settings.name != 'Non-Color'), None) if mat and mat.node_tree else None
        if node:
            imgs.setdefault(node.image.name, (node, mat, []))[2].append((o, vals))
    for name, (node, mat, ov) in imgs.items():
        M = _uv_splat(ov)
        im = node.image
        w, h = im.size
        px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(h, w, 4)
        R = M.shape[0]
        yi = (np.arange(h) * R // h).clip(0, R - 1); xi = (np.arange(w) * R // w).clip(0, R - 1)
        px[..., 3] = M[yi][:, xi]
        out = bpy.data.images.new(name + '_sss', w, h, alpha=True)
        out.pixels.foreach_set(px.ravel())
        out.filepath_raw = os.path.join(os.path.dirname(cfg['out']), bpy.path.clean_name(name) + '_sss.png')
        out.file_format = 'PNG'; out.save()
        out.alpha_mode = 'CHANNEL_PACKED'
        node.image = out
        mat['sss_mask'] = 1
        done.append(name)
    report.append(('sss_mask', done))
    return done


print('SSS_MASK', sss_mask() if cfg.get('sss_mask', True) else None)
glasses = add_glasses(cfg['ulleres']) if cfg.get('ulleres') else None
if glasses:
    print('ULLERES', glasses)

os.makedirs(os.path.dirname(cfg['out']), exist_ok=True)
# ombres de contacte cuites (bake_ao.py, v7.37): cfg «ao» = mida de l'atles (0 = sense)
if cfg.get('ao', 0):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import bake_ao
    print('AO_BAKE', bake_ao.bake(int(cfg['ao']), samples=int(cfg.get('ao_samples', 64)),
                                  png=os.path.splitext(cfg['out'])[0] + '_ao.png'))
if cfg.get('blend'):
    bpy.ops.wm.save_as_mainfile(filepath=cfg['blend'])
bpy.ops.export_scene.gltf(filepath=cfg['out'], export_format='GLB', export_animations=False,
                          export_skins=True, export_yup=True, export_apply=False,
                          export_image_format='AUTO', export_extras=True)
print('ASSEMBLE_JSON ' + json.dumps({'meshes': report, 'bones': len(bone_names),
                                     'missing_bones': sorted(missing_bones), 'added_bones': len(added_bones),
                                     'retargeted': retargeted, 'axis_fixed': axis_fixed, 'subdivided': subdivided,
                                     'hide_body_slots': cfg.get('hide_body_slots', []), 'masked': masked,
                                     'cloth': cloth_report}))
