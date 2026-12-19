# usage: blender -b --factory-startup --python scripts/boat-pixel.py -- <Kenney Watercraft Kit/Models/GLB format> <out dir> 12 108 boat-speed-j
# Render Kenney watercraft models as small pixel sprites: orthographic side view, a little from above, bow to the right,
# one sample (no anti-aliasing), then crop to the opaque pixels, add a 1 px dark outline, and write 1x and 4x PNGs.
import bpy, sys, math, mathutils, numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]
src_dir, out_dir, elev, width_px = argv[0], argv[1], float(argv[2]), int(argv[3])
names = argv[4:]
OUTLINE = np.array([0.110, 0.122, 0.180, 1.0])  # dark navy, close to the diver sprite's darkest tone

def save(arr, path):
    h, w = arr.shape[:2]
    img = bpy.data.images.new('o', w, h, alpha=True)
    img.pixels.foreach_set(arr[::-1].astype(np.float32).ravel())  # Blender images are bottom-up
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img)

for name in names:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f'{src_dir}/{name}.glb')
    sc = bpy.context.scene
    meshes = [o for o in sc.objects if o.type == 'MESH']
    pts = [o.matrix_world @ mathutils.Vector(c) for o in meshes for c in o.bound_box]
    lo = mathutils.Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = mathutils.Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    ctr, dim = (lo + hi) / 2, hi - lo
    along_x = dim.x >= dim.y
    L = max(dim.x, dim.y)
    res_x, res_y = width_px + 8, width_px // 2 + 8
    cam_d = bpy.data.cameras.new('cam'); cam_d.type = 'ORTHO'; cam_d.ortho_scale = L * res_x / width_px
    cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
    e = math.radians(elev); D = L * 4
    off = mathutils.Vector((0, -D * math.cos(e), D * math.sin(e))) if along_x else mathutils.Vector((D * math.cos(e), 0, D * math.sin(e)))
    cam.location = ctr + off
    cam.rotation_euler = (-off).to_track_quat('-Z', 'Y').to_euler()
    r = sc.render; r.film_transparent = True; r.resolution_x, r.resolution_y = res_x, res_y; r.resolution_percentage = 100
    r.filter_size = 0.0
    sc.view_settings.view_transform = 'Standard'
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: r.engine = eng; break
        except TypeError: pass
    sc.eevee.taa_render_samples = 1
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 0.55
    sun_d = bpy.data.lights.new('sun', 'SUN'); sun_d.energy = 2.2; sun_d.angle = math.radians(10)
    sun = bpy.data.objects.new('sun', sun_d); sc.collection.objects.link(sun)
    ldir = (off.normalized() * 0.55 + mathutils.Vector((0, 0, 1)) + mathutils.Vector((0, -0.35, 0))).normalized()
    sun.rotation_euler = ldir.to_track_quat('Z', 'Y').to_euler()
    for m in bpy.data.materials:
        if m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    n.inputs['Roughness'].default_value = 1.0
                    if 'Specular IOR Level' in n.inputs: n.inputs['Specular IOR Level'].default_value = 0.0
    raw = f'{out_dir}/{name}-raw.png'; r.filepath = raw
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(raw)
    a = np.array(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], 4)[::-1]  # top-down
    a = a[:, ::-1]  # the models face left; mirror so the bow points right
    on = a[..., 3] >= 0.5
    a[..., 3] = on.astype(np.float32); a[~on] = 0
    ys, xs = np.nonzero(on)
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    a = np.pad(a, ((1, 1), (1, 1), (0, 0)))
    on = a[..., 3] > 0
    nb = np.zeros_like(on)
    nb[1:] |= on[:-1]; nb[:-1] |= on[1:]; nb[:, 1:] |= on[:, :-1]; nb[:, :-1] |= on[:, 1:]
    a[nb & ~on] = OUTLINE
    save(a, f'{out_dir}/{name}.png')
    save(np.repeat(np.repeat(a, 4, axis=0), 4, axis=1), f'{out_dir}/{name}-x4.png')
    print('PIXEL', name, 'size', a.shape[1], 'x', a.shape[0])
