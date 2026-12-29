# The garden outside the tailoring windows: one still, hung well behind the glass so it moves with real parallax.
import bpy, math, os, random

H = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
random.seed(4)


def col(asset):
    a = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f"{H}/assets/models/{asset}/{asset}.gltf")
    c = bpy.data.collections.new(asset)
    for o in set(bpy.data.objects) - a:
        [k.objects.unlink(o) for k in list(o.users_collection)]
        c.objects.link(o)
    for m in bpy.data.materials:
        if "leaves" in m.name and m.use_nodes:
            nt = m.node_tree
            b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
            im = next((x for x in nt.nodes if x.type == "TEX_IMAGE" and x.image and "diff" in x.image.filepath), None)
            if im:
                nt.links.new(im.outputs[0], b.inputs["Base Color"])
                t = nt.nodes.new("ShaderNodeBsdfTranslucent")
                mx = nt.nodes.new("ShaderNodeMixShader")
                mx.inputs[0].default_value = 0.45
                out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
                nt.links.new(im.outputs[0], t.inputs[0])
                nt.links.new(b.outputs[0], mx.inputs[1])
                nt.links.new(t.outputs[0], mx.inputs[2])
                nt.links.new(mx.outputs[0], out.inputs[0])
    return c


def put(c, x, y, s, r):
    e = bpy.data.objects.new("i", None)
    e.instance_type = "COLLECTION"
    e.instance_collection = c
    e.location = (x, y, 0)
    e.scale = (s,) * 3
    e.rotation_euler[2] = r
    S.collection.objects.link(e)


J, T, F = col("jacaranda_tree"), col("island_tree_01"), col("fern_02")
# Camera looks along -x from the middle of the room.
for x, y, s in [
    (-26, -13, 0.62),
    (-33, 3, 0.7),
    (-27, 17, 0.6),
    (-44, -8, 0.8),
    (-46, 14, 0.85),
    (-45, -26, 0.8),
    (-44, 30, 0.8),
]:
    put(J, x, y, s, random.random() * 6)
for x, y, s in [
    (-15.5, -7.5, 1.05),
    (-17, 7.8, 1.15),
    (-19, 0.5, 0.8),
    (-20, -15, 1.2),
    (-21, 16, 1.1),
    (-23, -4, 1.3),
    (-24, 5, 1.2),
    (-23, 11, 1.4),
    (-24, -10.5, 1.4),
    (-25, 22, 1.4),
    (-25, -20, 1.4),
]:
    put(T, x, y, s, random.random() * 6)
for i in range(420):
    put(F, -7 - random.random() ** 0.8 * 20, random.uniform(-22, 22), random.uniform(1.3, 2.6), random.random() * 6)


def mat(n, c, r=0.9):
    m = bpy.data.materials.new(n)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*c, 1)
    b.inputs["Roughness"].default_value = r
    return m


bpy.ops.mesh.primitive_plane_add(size=300)
g = bpy.context.object
g.data.materials.append(mat("grass", (0.10, 0.13, 0.035)))
bpy.ops.mesh.primitive_cube_add(size=1, location=(-29, 0, 1.0))
w = bpy.context.object
w.scale = (0.4, 120, 2.0)
w.data.materials.append(mat("wall", (0.62, 0.54, 0.42)))
W = S.world = bpy.data.worlds.new("w")
W.use_nodes = True
n = W.node_tree
e = n.nodes.new("ShaderNodeTexEnvironment")
import glob

e.image = bpy.data.images.load([f for f in glob.glob(f"{H}/assets/hdri/*") if "kloofendal" in f][0])
n.links.new(e.outputs[0], n.nodes["Background"].inputs[0])
n.nodes["Background"].inputs[1].default_value = 0.9
L = bpy.data.lights.new("s", "SUN")
L.energy = 5
L.angle = 0.01
L.color = (1, 0.9, 0.74)
o = bpy.data.objects.new("s", L)
S.collection.objects.link(o)
from mathutils import Vector

o.rotation_euler = Vector((-1, -0.42, 0.98)).to_track_quat("Z", "Y").to_euler()
C = bpy.data.cameras.new("c")
C.angle = math.radians(90)
C.shift_y = 0.12
c = bpy.data.objects.new("c", C)
c.location = (0, 0, 1.7)
c.rotation_euler = (math.pi / 2, 0, math.pi / 2)
S.collection.objects.link(c)
S.camera = c
S.render.engine = "CYCLES"
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "OPTIX"
p.get_devices()
[setattr(d, "use", d.type == "OPTIX") for d in p.devices]
S.cycles.device = "GPU"
S.cycles.samples = 96
S.cycles.use_denoising = True
S.cycles.transparent_max_bounces = 16
S.render.resolution_x, S.render.resolution_y = 2048, 1024
S.view_settings.view_transform = "AgX"
S.view_settings.exposure = 0.9
S.render.image_settings.file_format = "PNG"
S.render.filepath = f"{H}/out/garden.png"
bpy.ops.render.render(write_still=True)
print("GARDEN done")
