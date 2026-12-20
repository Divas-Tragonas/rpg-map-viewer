"""Blender (sense finestra): importa un escenari, el normalitza i en treu tot el que l'app necessita.

    blender -b -P bl_import_map.py -- <fitxer> <carpeta_sortida> <px_per_metre> <escala|auto> <tall_sostre_m>

Fa (vegeu import_map.py, que és qui el crida):
 1. Obre GLB/glTF/FBX/OBJ/DAE/BLEND.
 2. Normalitza: Z amunt (Blender), metres (amb factor d'escala donat o proposat), terra principal a
    z = 0 i la cantonada de dalt a l'esquerra de la imatge cenital a l'origen (X ≥ 0, Y ≤ 0), alineada
    a la graella de 1,5 m. Així el GLB (Y amunt) cau al mateix lloc que el mapa 2D: x = px / pxPerMetre,
    z = py / pxPerMetre.
 3. Renderitza la imatge cenital ortogràfica (EEVEE, llum neutra, fons transparent).
 4. Mapa d'alçades per raigs des de dalt de tot (alçada del terra fins al tall de sostre; portes i
    torxes no compten).
 5. Parets: secció horitzontal a 1,2 m; només les cares que donen a un lloc amb terra (no les de
    fora de la masmorra). Portes («Porta*») → portals; llums de Blender → llums.
 6. Exporta src.glb (Y amunt, sense llums) i meta.json.
"""
import json, math, os, sys
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT, PPM, ESCALA, TALL = argv[0], argv[1], int(argv[2]), argv[3], float(argv[4])
C = 1.5
CUT_Z = 1.2          # alçada de la secció de parets (m sobre el terra)
HM_PPM = 8           # resolució del mapa d'alçades (mostres per metre)
MAX_PX = 8192
os.makedirs(OUT, exist_ok=True)
log = {'avisos': []}

# --- 1. Obrir ---------------------------------------------------------------------------------------
ext = os.path.splitext(SRC)[1].lower()
if ext == '.blend':
    bpy.ops.wm.open_mainfile(filepath=SRC)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=SRC)
    elif ext == '.fbx':
        bpy.ops.import_scene.fbx(filepath=SRC)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=SRC)
    elif ext == '.dae':
        bpy.ops.wm.collada_import(filepath=SRC)
    else:
        raise SystemExit(f'format no suportat: {ext}')
scn = bpy.context.scene
for o in list(scn.objects):
    if o.type not in ('MESH', 'LIGHT', 'EMPTY', 'CURVE'):
        bpy.data.objects.remove(o, do_unlink=True)


def meshes():
    return [o for o in scn.objects if o.type == 'MESH' and not o.hide_render]


def is_prop(o):
    """Portes i torxes: ni fan terra ni fan paret (les portes surten com a portals)."""
    n = o.name.lower()
    return n.startswith('porta') or n.startswith('door') or n.startswith('torxa') or n.startswith('torch')


def world_bbox(objs):
    lo = Vector((1e18,) * 3); hi = Vector((-1e18,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


# Un sol arrel per moure-ho tot de cop.
root = bpy.data.objects.new('_arrel', None)
scn.collection.objects.link(root)
for o in list(scn.objects):
    if o is not root and o.parent is None:
        o.parent = root


def apply_root():
    bpy.context.view_layer.update()


# --- 2. Escala ----------------------------------------------------------------------------------------
lo, hi = world_bbox(meshes())
dims = hi - lo
log['dimensions_originals'] = [round(d, 3) for d in dims]
if ESCALA == 'auto':
    # Un pis fa 2,5–3 m i una porta uns 2 m. Si l'escenari és absurd, proposem un factor.
    k = 1.0
    span = max(dims.x, dims.y)
    if span > 2000:
        k = 0.01           # centímetres
    elif span > 300 and dims.z > 50:
        k = 0.0254 if dims.z < 400 else 0.01
    elif span < 2:
        k = 100.0
    if k != 1.0:
        log['avisos'].append(f'dimensions estranyes ({span:.1f} × {dims.z:.1f}); escala proposada {k}')
    escala = k
else:
    escala = float(ESCALA)
log['escala'] = escala
root.scale = (escala, escala, escala)
apply_root()

# --- Terra principal: la z més freqüent (ponderada per àrea) de les cares que miren amunt ---------
hist = {}
for o in meshes():
    if is_prop(o):
        continue
    mw = o.matrix_world
    nm = mw.to_3x3().inverted_safe().transposed()
    for p in o.data.polygons:
        n = (nm @ p.normal).normalized()
        if n.z > 0.9:
            z = round((mw @ p.center).z / 0.05) * 0.05
            a = p.area * escala * escala
            hist[z] = hist.get(z, 0) + a
floor_z = max(hist.items(), key=lambda kv: kv[1])[0] if hist else (lo.z * escala)
log['terra_z_original'] = round(floor_z, 3)

lo, hi = world_bbox(meshes())
x0 = math.floor((lo.x + 0.01) / C) * C - C
y1 = math.ceil((hi.y - 0.01) / C) * C + C
root.location = (-x0, -y1, -floor_z)
apply_root()
lo, hi = world_bbox(meshes())
wM = math.ceil((hi.x - 0.01) / C) * C + C
hM = math.ceil((-lo.y - 0.01) / C) * C + C
ppm = PPM
while max(wM, hM) * ppm > MAX_PX and ppm > 8:
    ppm -= 4
if ppm != PPM:
    log['avisos'].append(f'escenari gran: px_per_metre {PPM} → {ppm} (màx. {MAX_PX} px)')
W, H = int(round(wM * ppm)), int(round(hM * ppm))
alt_max = max(hi.z, 0.5)
log.update({'px_per_metre': ppm, 'mida_casella_px': C * ppm, 'limits_xz': [0, 0, wM, hM],
            'imatge': [W, H], 'alcada_escena_m': round(hi.z, 3)})

# --- Geometria en coordenades del món (triangles) -------------------------------------------------
dg = bpy.context.evaluated_depsgraph_get()


def tris(objs):
    vs, fs = [], []
    for o in objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        mw = o.matrix_world
        base = len(vs)
        vs.extend(mw @ v.co for v in me.vertices)
        fs.extend(tuple(base + i for i in t.vertices) for t in me.loop_triangles)
        ev.to_mesh_clear()
    return vs, fs


scen = [o for o in meshes() if not is_prop(o)]
V, F = tris(scen)
bvh = BVHTree.FromPolygons(V, F)

def ground(x, y, top):
    """Primer terra (cara que mira amunt) baixant des de `top`. Les cares que miren avall (sotes de
    llindes, sostres, l'interior d'una paret) es travessen."""
    z = top
    for _ in range(16):
        hit = bvh.ray_cast(Vector((x, y, z)), Vector((0, 0, -1)), z + 50)
        if hit[0] is None:
            return None
        if hit[1].z > 0.5:
            return hit[0].z
        z = hit[0].z - 1e-3
    return None


def floor_at(x, y):
    g = ground(x, y, CUT_Z - 0.2)
    return g is not None and g < CUT_Z - 0.4


# --- 4. Mapa d'alçades ---------------------------------------------------------------------------
hw, hh = int(math.ceil(wM * HM_PPM)), int(math.ceil(hM * HM_PPM))
top = TALL
heights = []
for j in range(hh):
    for i in range(hw):
        x = (i + 0.5) / HM_PPM
        y = -(j + 0.5) / HM_PPM
        gz = ground(x, y, top)
        heights.append(round(gz, 3) if gz is not None else -1.0)
open(os.path.join(OUT, 'heights.json'), 'w').write(json.dumps({'w': hw, 'h': hh, 'ppm': HM_PPM, 'v': heights}))


# --- 5. Parets: secció a CUT_Z ------------------------------------------------------------------------
segs = []
for (a, b, c) in F:
    pa, pb, pc = V[a], V[b], V[c]
    zs = (pa.z - CUT_Z, pb.z - CUT_Z, pc.z - CUT_Z)
    if min(zs) >= 0 or max(zs) <= 0:
        continue
    n = (pb - pa).cross(pc - pa)
    n2 = Vector((n.x, n.y))
    if n2.length < 1e-6 or abs(n.z) / n.length > 0.7:
        continue
    pts = []
    for (p, q, dp, dq) in ((pa, pb, zs[0], zs[1]), (pb, pc, zs[1], zs[2]), (pc, pa, zs[2], zs[0])):
        if (dp < 0) != (dq < 0):
            t = dp / (dp - dq)
            pts.append(p.lerp(q, t))
    if len(pts) != 2:
        continue
    n2.normalize()
    mid = (pts[0] + pts[1]) / 2
    # Només si al davant de la cara hi ha terra (dins d'una sala o passadís).
    if not floor_at(mid.x + n2.x * 0.3, mid.y + n2.y * 0.3):
        continue
    segs.append(((pts[0].x, pts[0].y), (pts[1].x, pts[1].y)))


def merge_lines(segs):
    """Uneix els trams col·lineals que es toquen (una paret de caixes o una columna surten a trossos)."""
    lines = {}
    for (a, b) in segs:
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy)
        if L < 1e-4:
            continue
        ux, uy = dx / L, dy / L
        if ux < -1e-6 or (abs(ux) <= 1e-6 and uy < 0):
            ux, uy = -ux, -uy
        off = round(-uy * a[0] + ux * a[1], 3)
        k = (round(ux, 3), round(uy, 3), off)
        t0, t1 = sorted((ux * a[0] + uy * a[1], ux * b[0] + uy * b[1]))
        lines.setdefault(k, []).append([t0, t1])
    out = []
    for (ux, uy, off), iv in lines.items():
        iv.sort()
        P = lambda t: (ux * t - uy * off, uy * t + ux * off)
        cur = iv[0][:]
        for s_, e in iv[1:] + [[1e18, 1e18]]:
            if s_ <= cur[1] + 2e-3:
                cur[1] = max(cur[1], e)
            else:
                out.append((P(cur[0]), P(cur[1])))
                cur = [s_, e]
    return out


walls = merge_lines(segs)

# Portes: el tram central del tauló, en la direcció llarga.
doors = []
for o in meshes():
    n = o.name.lower()
    if not (n.startswith('porta') or n.startswith('door')):
        continue
    l, h = world_bbox([o])
    if (h.x - l.x) >= (h.y - l.y):
        ym = (l.y + h.y) / 2; doors.append(((l.x, ym), (h.x, ym)))
    else:
        xm = (l.x + h.x) / 2; doors.append(((xm, l.y), (xm, h.y)))

lights = []
for o in scn.objects:
    if o.type == 'LIGHT' and o.data.type in ('POINT', 'SPOT'):
        p = o.matrix_world.translation
        c = o.data.color
        abast = max(4.0, min(15.0, math.sqrt(max(o.data.energy, 1)) * 0.9))
        lights.append({'x': round(p.x, 3), 'y': round(p.z, 3), 'z': round(-p.y, 3),
                       'color': '#%02x%02x%02x' % tuple(int(max(0, min(1, v)) * 255) for v in c),
                       'intensitat': round(min(3.0, o.data.energy / 60.0), 2), 'abast': round(abast, 2)})


def g(p):
    """Blender (m) → caselles del UVTT (origen a la cantonada de la imatge)."""
    return {'x': round(p[0] / C, 4), 'y': round(-p[1] / C, 4)}


log['parets'] = [[g(a), g(b)] for a, b in walls]
log['portes'] = [[g(a), g(b)] for a, b in doors]
log['llums'] = lights
log['mapa_casella'] = [round(wM / C), round(hM / C)]

# --- 3. Imatge cenital ---------------------------------------------------------------------------------
for o in scn.objects:
    if o.type == 'LIGHT':
        o.hide_render = True
scn.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items} else 'BLENDER_EEVEE'
scn.render.resolution_x, scn.render.resolution_y = W, H
scn.render.resolution_percentage = 100
scn.render.film_transparent = True
scn.render.image_settings.file_format = 'PNG'
scn.render.image_settings.color_mode = 'RGBA'
scn.view_settings.view_transform = 'Standard'
try:
    scn.eevee.taa_render_samples = 16
except AttributeError:
    pass
world = bpy.data.worlds.new('neutre'); scn.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.75, 0.75, 0.75, 1); bg.inputs['Strength'].default_value = 0.7
sun_d = bpy.data.lights.new('_sol', 'SUN'); sun_d.energy = 2.2; sun_d.angle = math.radians(8)
sun = bpy.data.objects.new('_sol', sun_d); scn.collection.objects.link(sun)
sun.rotation_euler = (math.radians(25), math.radians(-15), 0)
cam_d = bpy.data.cameras.new('_cenital'); cam_d.type = 'ORTHO'; cam_d.ortho_scale = max(wM, hM)
cam_d.clip_start = 0.1; cam_d.clip_end = 1000
cam = bpy.data.objects.new('_cenital', cam_d); scn.collection.objects.link(cam)
cam.location = (wM / 2, -hM / 2, hi.z + 20); cam.rotation_euler = (0, 0, 0)
scn.camera = cam
scn.render.filepath = os.path.join(OUT, 'cenital.png')
bpy.ops.render.render(write_still=True)

# --- 6. GLB ------------------------------------------------------------------------------------------------
bpy.data.objects.remove(cam, do_unlink=True); bpy.data.objects.remove(sun, do_unlink=True)
for o in list(scn.objects):
    if o.type == 'LIGHT':
        bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'src.glb'), export_format='GLB', export_yup=True,
                          export_apply=True, export_lights=False, export_cameras=False)
json.dump(log, open(os.path.join(OUT, 'meta.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print('IMPORT_MAP', json.dumps({k: log[k] for k in ('escala', 'px_per_metre', 'imatge', 'limits_xz', 'avisos')}),
      'parets', len(walls), 'portes', len(doors), 'llums', len(lights))
