"""blender -b -P inspect_glb.py -- in.glb [out.png]
Importa un GLB, escriu un JSON amb malles, ossos, animacions i caixa contenidora, i
opcionalment en fa un render de prova (EEVEE, càmera de 3/4, figura de 1,8 m al costat)."""
import bpy, sys, json, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
src = argv[0]
png = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.data.objects if o.type == 'MESH']
arms = [o for o in bpy.data.objects if o.type == 'ARMATURE']
mn = Vector((1e9, 1e9, 1e9)); mx = -mn
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
info = {
    'meshes': [(o.name, len(o.data.vertices), [m.name for m in o.data.materials]) for o in meshes],
    'armatures': [(a.name, len(a.data.bones), [b.name for b in a.data.bones][:12]) for a in arms],
    'actions': [(a.name, round(a.frame_range[1] - a.frame_range[0], 1)) for a in bpy.data.actions],
    'bbox_min_blender_zup': [round(v, 3) for v in mn], 'bbox_max_blender_zup': [round(v, 3) for v in mx],
}
print('INFO_JSON ' + json.dumps(info))

if png:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.render.resolution_x = 800; sc.render.resolution_y = 600
    sc.render.film_transparent = False
    world = bpy.data.worlds.new('w'); sc.world = world
    world.use_nodes = True; world.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    # figura de referència 1,8 m
    bpy.ops.mesh.primitive_cylinder_add(radius=0.15, depth=1.8, location=(mx.x + 0.6, 0, 0.9))
    bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0))
    ctr = (mn + mx) / 2
    size = max((mx - mn).length, 2.0)
    cam_data = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_data)
    sc.collection.objects.link(cam); sc.camera = cam
    # Blender: -Y = davant
    cam.location = ctr + Vector((size * 0.9, -size * 1.1, size * 0.6))
    d = ctr - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3
    so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), 0, math.radians(30))
    sc.render.filepath = png
    bpy.ops.render.render(write_still=True)
