# Quick studio render of draped garments: blender -b -P look.py -- out.png "tee:cotton_jersey:#ddd" angles centreY half [body]
import bpy, sys, os, math, numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sew import load_obj, B, HERE


def main(a):
    global sc
    out, items, angles, cy, half = a[0], a[1].split(","), [float(x) for x in a[2].split(",")], float(a[3]), float(a[4])
    fem = len(a) > 5 and a[5] == "f"
    px = int(a[6]) if len(a) > 6 else 640
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    pr = bpy.context.preferences.addons["cycles"].preferences
    pr.compute_device_type = "OPTIX"
    pr.get_devices()
    [setattr(d, "use", d.type == "OPTIX") for d in pr.devices]
    sc.cycles.device = "GPU"
    sc.cycles.samples = 24
    sc.render.use_persistent_data = True
    print("DEV", [(d.name, d.type, d.use) for d in pr.devices])
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    hx = lambda h: (
        tuple(
            (lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)(int(h[i : i + 2], 16) / 255)
            for i in (1, 3, 5)
        )
        + (1,)
    )

    def mat(name, col, rough=0.5, tex=None, sheen=0, scale=2.0, coat=0):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        N, K = m.node_tree.nodes, m.node_tree.links
        b = N["Principled BSDF"]
        b.inputs["Base Color"].default_value = hx(col)
        b.inputs["Roughness"].default_value = rough
        b.inputs["Sheen Weight"].default_value = sheen
        b.inputs["Sheen Roughness"].default_value = 0.4
        b.inputs["Coat Weight"].default_value = coat
        if tex:
            uv = N.new("ShaderNodeUVMap")
            mp = N.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (scale,) * 3
            K.new(uv.outputs[0], mp.inputs[0])

            def im(k):
                i = N.new("ShaderNodeTexImage")
                i.image = bpy.data.images.load(f"{HERE}/assets/tex/{tex}_{k}.jpg")
                i.image.colorspace_settings.name = "Non-Color"
                K.new(mp.outputs[0], i.inputs[0])
                return i

            n = N.new("ShaderNodeNormalMap")
            n.inputs[0].default_value = 0.9
            K.new(im("nor").outputs[0], n.inputs[1])
            K.new(n.outputs[0], b.inputs["Normal"])
            K.new(im("rough").outputs[0], b.inputs["Roughness"])
        return m

    def add(V, F, m, UV=None):
        me = bpy.data.meshes.new("m")
        me.from_pydata([B(p) for p in V], [], [tuple(f) for f in F])
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        if UV is not None:
            l = me.uv_layers.new()
            l.data.foreach_set("uv", UV[np.array([x.vertex_index for x in me.loops])].ravel())
        me.materials.append(m)
        o = bpy.data.objects.new("o", me)
        sc.collection.objects.link(o)
        return o

    skin = mat("skin", "#8a7c6d", 0.38, coat=0.25)
    add(*load_obj(f"{HERE}/assets/{'mannequin_f' if fem else 'mannequin'}.obj"), skin)
    add(*load_obj(f"{HERE}/assets/{'head_f' if fem else 'head_m'}.obj"), skin)
    for it in items:
        n, tex, col = it.split(":")[:3]
        r = np.load(f"{HERE}/out/{n}.npz")
        W = r["weld"]
        k = W.max() + 1
        P = np.zeros((k, 3))
        P[W] = r["P"]
        F = W[r["F"]]
        ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])
        F0 = r["F"][ok]
        F = F[ok]
        me = bpy.data.meshes.new("g")
        me.from_pydata([B(p) for p in P], [], [tuple(f) for f in F])
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        l = me.uv_layers.new()
        l.data.foreach_set(
            "uv", r["UV"][F0.ravel()].ravel() if len(me.polygons) == len(F0) else np.zeros(len(me.loops) * 2)
        )
        me.materials.append(mat(n, col, 0.8, tex, 0.5, 3.0))
        o = bpy.data.objects.new("g", me)
        sc.collection.objects.link(o)
        so = o.modifiers.new("s", "SOLIDIFY")
        so.thickness = 0.0022
        so.offset = 0
        sb = o.modifiers.new("b", "SUBSURF")
        sb.levels = sb.render_levels = 1
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.56, 0.6, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.35
    rig = bpy.data.objects.new("rig", None)
    sc.collection.objects.link(rig)

    def area(p, size, e, c=(1, 1, 1)):
        d = bpy.data.lights.new("a", "AREA")
        d.size = size
        d.energy = e
        d.color = c
        o = bpy.data.objects.new("a", d)
        o.location = B(p)
        o.rotation_euler = (
            (__import__("mathutils").Vector(B((0, 1.2, 0))) - o.location).to_track_quat("-Z", "Y").to_euler()
        )
        sc.collection.objects.link(o)
        o.parent = rig

    area((-1.9, 2.5, 1.5), 0.7, 95, (1, 0.95, 0.88))
    area((2.4, 1.6, -0.6), 1.2, 45, (0.85, 0.92, 1))
    area((0, 3.2, 0), 1.5, 25)
    add(
        [(-6, -0.02, -6), (6, -0.02, -6), (6, -0.02, 6), (-6, -0.02, 6)],
        [(0, 2, 1), (0, 3, 2)],
        mat("bg", "#8d8a85", 0.9),
    )
    cd = bpy.data.cameras.new("c")
    cd.lens_unit = "FOV"
    cam = bpy.data.objects.new("c", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    D = 3.2
    cd.angle = 2 * math.atan(half / D)
    sc.render.resolution_x = sc.render.resolution_y = px
    cam.parent = rig
    cam.location = B((0, cy + 0.1, D))
    cam.rotation_euler = (
        (__import__("mathutils").Vector(B((0, cy, 0))) - cam.location).to_track_quat("-Z", "Y").to_euler()
    )
    ims = []
    for i, an in enumerate(angles):
        rig.rotation_euler = (0, 0, math.radians(an))
        sc.render.filepath = f"{out}.{i}.png"
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(f"{out}.{i}.png")
        ims.append(np.array(im.pixels[:]).reshape(px, px, 4))
        os.remove(f"{out}.{i}.png")
    A = np.concatenate(ims, 1)
    im = bpy.data.images.new("x", A.shape[1], A.shape[0])
    im.pixels = A.ravel()
    im.filepath_raw = out
    im.file_format = "PNG"
    im.save()
    print("LOOK", out)


jobs = [[]]
for x in sys.argv[sys.argv.index("--") + 1 :]:
    jobs.append([]) if x == "--next" else jobs[-1].append(x)
for j in filter(None, jobs):
    try:
        main(j)
    except Exception as e:
        print("Error", j[1], repr(e))
