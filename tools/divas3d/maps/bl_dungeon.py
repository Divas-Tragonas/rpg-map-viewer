"""Blender (sense finestra): genera la masmorra de prova (3 sales, un passadís, 2 portes, columnes,
una tarima i torxes) amb textures CC0 de Poly Haven, i la desa com a .blend.

    blender -b -P bl_dungeon.py -- textures.json sortida.blend

Convencions (les mateixes que llegeix import_map): Z amunt, metres, 1 casella = 1,5 m. Una casella
(cx, cy) de la imatge cenital és X ∈ [1,5·cx, 1,5·(cx+1)], Y ∈ [−1,5·(cy+1), −1,5·cy] (y de la
imatge cap avall = −Y de Blender). Noms que entén l'importador: «Porta*» (porta → portal del
UVTT), «Torxa*» (llum). La resta de malles són escenari.
"""
import json, math, sys
import bpy, bmesh
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
TEX = json.load(open(argv[0], encoding='utf-8'))
OUT = argv[1]
C = 1.5          # casella (m)
H = 3.0          # alçada de les parets
TILE = 2.0       # metres per repetició de textura

# --- Planta (caselles) -----------------------------------------------------------------------------
W, HH = 24, 16
floor = set()


def rect(x0, y0, x1, y1):
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            floor.add((x, y))


rect(1, 1, 6, 6)        # Sala A (entrada)
rect(14, 1, 21, 6)      # Sala B (columnes)
rect(9, 9, 16, 13)      # Sala C (tarima)
rect(8, 3, 12, 3)       # Passadís
rect(10, 4, 10, 8)      # Pas cap a la sala C (arc a (10, 8))
DOORS = [((7, 3), 'v'), ((13, 3), 'v')]   # 'v': la paret és vertical (porta orientada en Y)
ARCH = (10, 8)
for d, _ in DOORS:
    floor.add(d)
floor.add(ARCH)

walls = set()
for (x, y) in floor:
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            n = (x + dx, y + dy)
            if n not in floor:
                walls.add(n)

# --- Escena neta ------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene


def material(name, tex, emissive=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    if emissive:
        bsdf.inputs['Base Color'].default_value = (*emissive, 1)
        bsdf.inputs['Emission Color'].default_value = (*emissive, 1)
        bsdf.inputs['Emission Strength'].default_value = 6.0
        return m
    t = TEX[tex]
    img = nt.nodes.new('ShaderNodeTexImage')
    img.image = bpy.data.images.load(t['diff'])
    nt.links.new(img.outputs['Color'], bsdf.inputs['Base Color'])
    if 'rough' in t:
        r = nt.nodes.new('ShaderNodeTexImage')
        r.image = bpy.data.images.load(t['rough'])
        r.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(r.outputs['Color'], bsdf.inputs['Roughness'])
    if 'nor' in t:
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = bpy.data.images.load(t['nor'])
        n.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(n.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m


M_FLOOR = material('Terra', 'cobblestone_floor_01')
M_WALL = material('Paret', 'castle_brick_07')
M_STONE = material('Pedra', 'medieval_blocks_02')
M_WOOD = material('Fusta', 'wood_planks')
M_FLAME = material('Flama', None, emissive=(1.0, 0.55, 0.15))


def world_uv(bm, tile=TILE):
    """UV de projecció per cares (eix dominant de la normal), en coordenades del món."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for lp in f.loops:
            co = lp.vert.co
            if ax == 2:
                lp[uv].uv = (co.x / tile, co.y / tile)
            elif ax == 0:
                lp[uv].uv = (co.y / tile, co.z / tile)
            else:
                lp[uv].uv = (co.x / tile, co.z / tile)


def add_box(bm, x0, y0, z0, x1, y1, z1):
    r = bmesh.ops.create_cube(bm, size=1.0)
    for v in r['verts']:
        v.co.x = x0 + (v.co.x + 0.5) * (x1 - x0)
        v.co.y = y0 + (v.co.y + 0.5) * (y1 - y0)
        v.co.z = z0 + (v.co.z + 0.5) * (z1 - z0)


def obj_from_bm(name, bm, mat):
    bm.normal_update()
    world_uv(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    scn.collection.objects.link(ob)
    return ob


def cell_box(cx, cy):
    return cx * C, -(cy + 1) * C, (cx + 1) * C, -cy * C   # x0, y0, x1, y1


# Terra (un quad per casella, soldats després)
bm = bmesh.new()
for (x, y) in floor:
    x0, y0, x1, y1 = cell_box(x, y)
    vs = [bm.verts.new(p) for p in ((x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0))]
    bm.faces.new(vs)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
obj_from_bm('Terra', bm, M_FLOOR)

# Parets: una tapa per casella i només les cares laterals que donen fora de la paret (sense cares
# interiors entre caselles: amb el sostre tallat es veuria l'interior). Les llindes de les portes i
# de l'arc són caselles de paret de 2,4 a 3 m.
bm = bmesh.new()
LINTEL = {d for d, _ in DOORS} | {ARCH}


def quad(pts):
    bm.faces.new([bm.verts.new(p) for p in pts])


def span(c):
    """Alçades (de, a) del bloc d'una casella, o None si no n'hi ha."""
    if c in walls:
        return (0.0, H)
    if c in LINTEL:
        return (2.4, H)
    return None


for c in walls | LINTEL:
    z0, z1 = span(c)
    x0, y0, x1, y1 = cell_box(*c)
    quad([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)])
    if z0 > 0:
        quad([(x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0)])
    # Costats: (veí, vèrtexs a, b del costat en sentit antihorari vist de fora)
    for (dx, dy), (a2, b2) in (((1, 0), ((x1, y1), (x1, y0))), ((-1, 0), ((x0, y0), (x0, y1))),
                                ((0, -1), ((x0, y1), (x1, y1))), ((0, 1), ((x1, y0), (x0, y0)))):
        nb = span((c[0] + dx, c[1] + dy))
        # La part del costat que el veí no tapa.
        parts = [(z0, z1)] if nb is None else [(lo, hi) for lo, hi in ((z0, min(z1, nb[0])), (max(z0, nb[1]), z1)) if hi - lo > 1e-6]
        for lo, hi in parts:
            quad([(a2[0], a2[1], lo), (b2[0], b2[1], lo), (b2[0], b2[1], hi), (a2[0], a2[1], hi)])
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj_from_bm('Parets', bm, M_WALL)

# Portes (tancades: un tauló de fusta al mig de la casella)
for i, ((cx, cy), ori) in enumerate(DOORS, 1):
    x0, y0, x1, y1 = cell_box(cx, cy)
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    bm = bmesh.new()
    if ori == 'v':
        add_box(bm, mx - 0.06, y0 + 0.02, 0, mx + 0.06, y1 - 0.02, 2.38)
    else:
        add_box(bm, x0 + 0.02, my - 0.06, 0, x1 - 0.02, my + 0.06, 2.38)
    obj_from_bm(f'Porta_{i}', bm, M_WOOD)

# Columnes a la sala B
for i, (cx, cy) in enumerate([(16, 2), (19, 2), (16, 5), (19, 5)], 1):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.35, radius2=0.35, depth=H)
    for v in bm.verts:
        v.co += Vector(((cx + 0.5) * C, -(cy + 0.5) * C, H / 2))
    obj_from_bm(f'Columna_{i}', bm, M_STONE)

# Tarima a la sala C (per provar el mapa d'alçades)
bm = bmesh.new()
x0, _, _, y1 = cell_box(13, 10)
_, y0, x1, _ = cell_box(15, 12)
add_box(bm, x0, y0, 0, x1, y1, 0.45)
obj_from_bm('Tarima', bm, M_STONE)

# Torxes: suport + flama + llum puntual. (x, y) en metres de Blender, i cap on mira la paret.
TORCHES = [(1.5 + 0.12, -3.5 * C, 'E'), (33.0 - 0.12, -3.5 * C, 'W'), (12.5 * C, -21.0 + 0.12, 'N'),
           (10.5 * C, -4.5 - 0.12, 'S')]
for i, (x, y, _d) in enumerate(TORCHES, 1):
    bm = bmesh.new()
    add_box(bm, x - 0.04, y - 0.04, 1.6, x + 0.04, y + 0.04, 2.0)
    obj_from_bm(f'Torxa_{i}_suport', bm, M_WOOD)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.08)
    for v in bm.verts:
        v.co += Vector((x, y, 2.08))
    obj_from_bm(f'Torxa_{i}_flama', bm, M_FLAME)
    ld = bpy.data.lights.new(f'Torxa_{i}', 'POINT')
    ld.color = (1.0, 0.62, 0.3)
    ld.energy = 120.0
    ld.shadow_soft_size = 0.1
    lo = bpy.data.objects.new(f'Torxa_{i}', ld)
    lo.location = (x, y, 2.15)
    scn.collection.objects.link(lo)

bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('DUNGEON', json.dumps({'out': OUT, 'floor': len(floor), 'walls': len(walls), 'doors': len(DOORS),
                             'torches': len(TORCHES)}))
