# Scanned props (Poly Haven, CC0) to light store models. props.py -- [name ...]
# Bin: u32 points, u32 indices, f32 size, u32 0; per point int16 xyz, int16 uv (/4096), int8 normal, pad to 16 bytes; u16/u32 indices.
import bpy, os, sys, struct, numpy as np

H = os.path.dirname(os.path.abspath(__file__))
O = f"{H}/../public/models"
# name: (asset, object filter, material index or None, triangles, scale, texture stem)
P = dict(
    boulder=("namaqualand_boulder_04", None, 0, 7000, 1),
    rock=("namaqualand_boulder_06", None, 0, 3600, 1),
    lounge=("mid_century_lounge_chair", None, 0, 6200, 1),
    arm_legs=("modern_arm_chair_01", None, 0, 3600, 1),
    arm_seat=("modern_arm_chair_01", None, 1, 3308, 1),
    side=("side_table_01", None, 0, 2756, 1),
    stool=("wooden_stool_01", None, 0, 3200, 1),
    vase_a=("ceramic_vase_01", None, 0, 2600, 1),
    vase_b=("ceramic_vase_04", None, 0, 2600, 1),
    vase_c=("ceramic_vase_02", None, 0, 2600, 1),
    twigs=("dry_branches_medium_01", "_a", 0, 5000, 1),
    pachira_bark=("pachira_aquatica_01", "bark_d", 0, 3000, 1),
    pachira_leaf=("pachira_aquatica_01", "leaves_d", 0, 9000, 1),
    tree_bark=("island_tree_01", None, 0, 6000, 1),
    tree_leaf=("island_tree_01", None, 1, 0, 1),
    tree_twig=("island_tree_01", None, 2, 15000, 1),
)


def load(asset, filt):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f"{H}/assets/models/{asset}/{asset}.gltf")
    return [o for o in bpy.data.objects if o.type == "MESH" and (not filt or o.name.endswith(filt))]


def arrays(o):
    me = o.data
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    f = np.empty(n * 3, int)
    me.loop_triangles.foreach_get("vertices", f)
    l = np.empty(n * 3, int)
    me.loop_triangles.foreach_get("loops", l)
    m = np.empty(n, int)
    me.loop_triangles.foreach_get("material_index", m)
    v = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", v)
    v = v.reshape(-1, 3)
    M = np.array(o.matrix_world)
    v = v @ M[:3, :3].T + M[:3, 3]
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers[0].data.foreach_get("uv", uv)
    nn = np.empty(len(me.loops) * 3)
    me.corner_normals.foreach_get("vector", nn)
    return (
        v,
        f.reshape(-1, 3),
        uv.reshape(-1, 2)[l].reshape(-1, 3, 2),
        (nn.reshape(-1, 3)[l] @ M[:3, :3].T).reshape(-1, 3, 3),
        m,
    )


def islands(n, F):
    p = np.arange(n)
    while True:
        a = np.minimum(np.minimum(p[F[:, 0]], p[F[:, 1]]), p[F[:, 2]])
        q = p.copy()
        for k in range(3):
            np.minimum.at(q, F[:, k], a)
        q = q[q]
        if (q == p).all():
            return p
        p = q


def make(V, F):
    me = bpy.data.meshes.new("x")
    me.from_pydata(V.tolist(), [], F.tolist())
    o = bpy.data.objects.new("x", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def write(name, P_, UV, N, F):
    P_ = np.stack([P_[:, 0], P_[:, 2], -P_[:, 1]], 1)
    N = np.stack([N[:, 0], N[:, 2], -N[:, 1]], 1)
    N /= np.linalg.norm(N, axis=1)[:, None] + 1e-9
    A = np.zeros(len(P_), dtype=[("p", "<i2", 3), ("u", "<i2", 2), ("n", "i1", 3), ("_", "u1", 3)])
    s = float(np.abs(P_).max())
    A["p"] = np.round(P_ / s * 32767)
    A["u"] = np.round(np.clip(np.stack([UV[:, 0], 1 - UV[:, 1]], 1), -7.9, 7.9) * 4096)
    A["n"] = np.round(N * 127)
    key = np.unique(A, return_index=True, return_inverse=True)
    B = A[key[1]]
    F = key[2].ravel()[F]
    open(f"{O}/p_{name}.bin", "wb").write(
        struct.pack("<IIfI", len(B), F.size, s, 0)
        + B.tobytes()
        + F.astype("<u2" if len(B) < 65536 else "<u4").tobytes()
    )
    print("PROP", name, len(B), "points", len(F), "triangles", P_.min(0).round(2), P_.max(0).round(2), flush=True)


def go(name):
    asset, filt, mat, want, sc = P[name]
    o = load(asset, filt)[0]
    if name == "tree_leaf":
        return leaves(name, o, mat)
    if name == "tree_twig":  # keep the largest branches before thinning
        v, f, uv, n, m = arrays(o)
        s = m == mat
        f = f[s]
        u = np.unique(f)
        r = -np.ones(len(v), int)
        r[u] = np.arange(len(u))
        w = np.unique(np.round(v[u], 5), axis=0, return_inverse=True)[1].ravel()
        g = islands(w.max() + 1, w[r[f]])
        ids = g[w[r[f][:, 0]]]
        cnt = np.bincount(ids)
        c = np.where(cnt)[0]
        ctr = v[f].mean(1)
        size = np.zeros(len(cnt))
        lo = np.full((len(cnt), 3), 9e9)
        hi = -lo
        np.minimum.at(lo, ids, ctr)
        np.maximum.at(hi, ids, ctr)
        size = np.linalg.norm(hi - lo, axis=1)
        size[cnt == 0] = 0
        order = np.argsort(-size)
        keep = np.isin(ids, order[np.cumsum(cnt[order]) < 90000])
        print("twigs", len(c), "kept", len(np.unique(ids[keep])))
        bm = o.data
        sel = np.zeros(len(bm.polygons), bool)
        tri = np.empty(len(bm.loop_triangles), int)
        bm.loop_triangles.foreach_get("polygon_index", tri)
        sel[tri[np.where(s)[0][keep]]] = True
    else:
        bm = o.data
        mi = np.empty(len(bm.polygons), int)
        bm.polygons.foreach_get("material_index", mi)
        sel = mi == mat
    import bmesh

    b = bmesh.new()
    b.from_mesh(bm)
    b.faces.ensure_lookup_table()
    bmesh.ops.delete(b, geom=[b.faces[i] for i in np.where(~sel)[0]], context="FACES")
    b.to_mesh(bm)
    b.free()
    bpy.context.view_layer.objects.active = o
    k = sum(len(p.vertices) - 2 for p in bm.polygons)
    if k > want:
        d = o.modifiers.new("d", "DECIMATE")
        d.ratio = want / k
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        o.modifiers.clear()
        o.data = me
    v, f, uv, n, m = arrays(o)
    if name in ("twigs", "pachira_bark", "pachira_leaf"):
        c = np.array({"twigs": (-0.38, 0, 0)}.get(name, (4.05, 0.05, 0)))
        v = v - c
    if name not in ("pachira_leaf",):  # soft normals from the thinned mesh
        nn = np.zeros_like(v)
        w = np.unique(np.round(v, 4), axis=0, return_inverse=True)[1].ravel()
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        acc = np.zeros((w.max() + 1, 3))
        [np.add.at(acc, w[f[:, k]], fn) for k in range(3)]
        nn = acc[w]
        nn /= np.linalg.norm(nn, axis=1)[:, None] + 1e-12
        g = fn / (np.linalg.norm(fn, axis=1)[:, None] + 1e-12)
        c = nn[f]
        hard = np.einsum("ijk,ik->ij", c, g) < (0.55 if name in ("side", "lounge", "arm_legs", "stool") else -2)
        c = np.where(hard[..., None], g[:, None], c)
        n = c
    write(name, v[f].reshape(-1, 3), uv.reshape(-1, 2), n.reshape(-1, 3), np.arange(len(f) * 3).reshape(-1, 3))


def leaves(name, o, mat, want=7600, grow=1.5):
    """Each leaf becomes one bent card, lying where the scanned leaf lay; fewer, slightly larger leaves."""
    v, f, uv, n, m = arrays(o)
    s = m == mat
    f, uv = f[s], uv[s]
    u, inv = np.unique(f, return_inverse=True)
    f = inv.reshape(-1, 3)
    v = v[u]
    w = np.unique(np.round(v, 5), axis=0, return_inverse=True)[1].ravel()
    g = islands(w.max() + 1, w[f])
    ids = np.unique(g[w[f[:, 0]]], return_inverse=True)[1].ravel()
    k = ids.max() + 1
    rng = np.random.default_rng(3)
    order = np.argsort(ids, kind="stable")
    st = np.r_[0, np.where(np.diff(ids[order]))[0] + 1, len(ids)]
    print("leaves", k)
    X, T, N, F = [], [], [], []
    for i in rng.permutation(k)[:want]:
        t = order[st[i] : st[i + 1]]
        p = v[f[t]].reshape(-1, 3)
        q = uv[t].reshape(-1, 2)
        a, b = q.min(0), q.max(0)
        if (b - a).max() > 0.5 or (b - a).min() < 0.02:
            continue
        c = p.mean(0)
        Q = np.c_[q, np.ones(len(q))]
        M, *_ = np.linalg.lstsq(Q, p, rcond=None)
        y = [a[1], (a[1] + b[1]) / 2, b[1]]
        base = len(X)
        axis = np.cross(M[0], M[1])
        axis /= np.linalg.norm(axis) + 1e-9
        r = c - np.array([0, 0, 2.6])
        r[2] = r[2] * 0.8 + 0.9
        r /= np.linalg.norm(r)
        nn = axis * (1 if axis @ r > 0 else -1) * 0.45 + r * 0.75
        for j, yy in enumerate(y):
            for xx in (a[0], b[0]):
                z = np.array([xx, yy, 1]) @ M
                X.append(c + (z - c) * grow + axis * (0.006 if j == 1 else -0.006))
                T.append((xx, yy))
                N.append(nn)
        for j in range(2):
            z = base + j * 2
            F += [(z, z + 1, z + 3), (z, z + 3, z + 2)]
    write(name, np.array(X), np.array(T), np.array(N), np.array(F))


import traceback

for n in sys.argv[sys.argv.index("--") + 1 :]:
    try:
        go(n)
    except Exception:
        print("Error", n)
        traceback.print_exc()
