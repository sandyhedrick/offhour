# Pattern cutting, sewing and draping. Everything here is metres in the store's axes: x right, y up, z towards the front.
import bpy, math, numpy as np, os, time
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from mathutils.bvhtree import BVHTree
import functools

print = functools.partial(print, flush=True)
HERE = os.path.dirname(os.path.abspath(__file__))
B = lambda p: (p[0], -p[2], p[1])  # store -> Blender
U = lambda p: (p[0], p[2], -p[1])  # Blender -> store
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def bez(a, b, c, d, n=60):
    t = np.linspace(0, 1, n)[:, None]
    a, b, c, d = map(np.array, (a, b, c, d))
    return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t**3 * d


def line(*p):
    return np.array(p, float)


def length(p):
    return float(np.linalg.norm(np.diff(np.asarray(p, float), axis=0), axis=1).sum())


def resample(p, n):
    p = np.asarray(p, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    t = np.linspace(0, s[-1], n + 1)
    return np.stack([np.interp(t, s, p[:, k]) for k in range(2)], 1)


class Piece:
    """outline: [(label, points)] walked in order; place(u, v) puts flat cloth around the body. counts: samples per label, shared by seams."""

    def __init__(self, name, outline, place, thick=1.0, elastic=1.0):
        self.name, self.outline, self.place, self.thick, self.elastic = (
            name,
            outline,
            place,
            thick,
            elastic,
        )  # thick: bending multiplier, elastic: how short it wants to be round the body

    def edge(self, label):
        return dict(self.outline)[label]

    def cut(self, L, counts):
        pts, self.idx = [], {}
        self.outline = [(l, p) for l, p in self.outline if length(p) > 1e-6]
        for label, p in self.outline:
            n = counts.get((self.name, label)) or max(1, round(length(p) / L))
            q = resample(p, n)
            s = len(pts)
            pts += [tuple(x) for x in q[:-1]]
            self.idx[label] = (s, n)
        m = len(pts)
        self.idx = {k: [(s + i) % m for i in range(n + 1)] for k, (s, n) in self.idx.items()}
        P = np.array(pts)
        lo, hi = P.min(0), P.max(0)
        rng = np.random.default_rng(3)
        G = []
        h = L
        A, Bb = P, np.roll(P, -1, 0)
        ys = np.arange(lo[1], hi[1], h)
        for j, y in enumerate(ys):
            x = np.arange(math.floor(lo[0] / L) * L, hi[0], L)
            G.append(np.stack([x, np.full_like(x, y)], 1))
        G = np.concatenate(G)
        G += rng.normal(0, L * 0.02, G.shape)
        # Keep grid points inside the outline and clear of it.
        inside = np.zeros(len(G), bool)
        d = np.full(len(G), 9.0)
        for a, b in zip(A, Bb):
            c = (a[1] > G[:, 1]) != (b[1] > G[:, 1])
            with np.errstate(divide="ignore", invalid="ignore"):
                inside ^= c & (G[:, 0] < (b[0] - a[0]) * (G[:, 1] - a[1]) / (b[1] - a[1]) + a[0])
            e = b - a
            t = np.clip(((G - a) @ e) / (e @ e + 1e-12), 0, 1)
            d = np.minimum(d, np.linalg.norm(G - a - t[:, None] * e, axis=1))
        G = G[inside & (d > L * 0.6)]
        V = np.concatenate([P, G])
        vo, _, fo, ov, _, _ = delaunay_2d_cdt([Vector(v) for v in V], [(i, (i + 1) % m) for i in range(m)], [], 1, 1e-7)
        mp = {o[0]: i for i, o in enumerate(ov) if o}
        back = {i: k for k, i in mp.items()}
        self.uv = V
        self.tris = np.array([[back[i] for i in f] for f in fo if all(i in back for i in f)])
        self.nb = m
        a, b, c = (V[self.tris[:, k]] for k in range(3))
        flip = np.cross(b - a, c - a) < 0
        self.tris[flip] = self.tris[flip][:, ::-1]
        self.pos = np.array([self.place(u, v) for u, v in V])
        return self


def load_obj(path):
    V, F = [], []
    for l in open(path):
        if l[0] == "v":
            V.append([float(x) for x in l.split()[1:4]])
        elif l[0] == "f":
            F.append([int(x) - 1 for x in l.split()[1:4]])
    return np.array(V), np.array(F)


J = np.array([0.178, 1.405, -0.012])  # shoulder joint


def raise_arms(V, deg, sc=1.0):
    """Lifts both arms sideways by deg, blending over the shoulder."""
    P = V.copy()
    j = J * (sc, 1, 1)
    for s in (-1, 1):
        x = P[:, 0] * s
        r = np.stack([x - j[0], P[:, 1] - j[1]], 1)
        # Along the arm (11 degrees from vertical), and only the arm: outside the line from armpit to shoulder.
        w = ss(0.0, 0.05, (x - (0.165 * sc)) + (1.30 - P[:, 1]).clip(0) * 0.16) * (P[:, 1] > 0.55) * (P[:, 1] < 1.5)
        w = np.where((P[:, 1] < 1.12) & (x > np.where(P[:, 1] < 0.8, 0.2, 0.18) * sc), 1, w)
        w = np.where((P[:, 1] < 1.12) & (x <= np.where(P[:, 1] < 0.8, 0.2, 0.18) * sc), 0, w)
        a = np.radians(deg) * w
        c, n = np.cos(a), np.sin(a)
        nx = r[:, 0] * c - r[:, 1] * n
        ny = r[:, 0] * n + r[:, 1] * c
        k = w > 0
        P[k, 0] = (nx + j[0])[k] * s
        P[k, 1] = (ny + j[1])[k]
    return P


def arm_line(V, phi, sc=1.0):
    """Centre line of the right-hand-side (x > 0) arm, following elbow and wrist: distance from shoulder, points, directions, radius."""
    p = math.radians(phi)
    d = np.array([math.sin(p), -math.cos(p), 0.0])
    o = J * (sc, 1, 1)
    A = V[(V[:, 0] > 0.19 * sc)]
    A = A[((A - o) @ d) > 0.06]
    t = (A - o) @ d
    A = A[np.linalg.norm((A - o) - t[:, None] * d, axis=1) < 0.24]
    s = np.arange(0, 0.80, 0.02)
    C = o + s[:, None] * d
    D = np.tile(d, (len(s), 1))
    rad = np.full(len(s), 0.055)
    for it in range(6):
        C2 = C.copy()
        good = np.zeros(len(s), bool)
        for k in range(5, len(s)):
            r = A - C[k]
            h = r @ D[k]
            w = r - h[:, None] * D[k]
            q = (np.abs(h) < 0.012) & (np.linalg.norm(w, axis=1) < 0.13)
            if q.sum() < 8:
                continue
            e = w[q]
            m = (e.max(0) + e.min(0)) / 2
            C2[k] = C[k] + m
            rad[k] = np.linalg.norm(e - m, axis=1).max()
            good[k] = True
        g = np.where(good)[0]
        last = g.max()
        C2 = np.concatenate([C[:1], C2[g]])
        si = np.r_[0, s[g]]
        C2 = np.stack([np.interp(s, si, C2[:, a]) for a in range(3)], 1)
        for _ in range(3):
            B_ = C2.copy()
            B_[1:-1] = C2[1:-1] * 0.5 + (C2[:-2] + C2[2:]) * 0.25
            C2 = B_
        C2 = C2[: last + 1]
        x = C2[-1] - C2[-4]
        x /= np.linalg.norm(x)
        C2 = np.concatenate([C2, C2[-1] + np.arange(1, 12)[:, None] * 0.02 * x])
        a = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C2, axis=0), axis=1))]
        C = np.stack([np.interp(s, a, C2[:, z]) for z in range(3)], 1)
        D = np.gradient(C, axis=0)
        D /= np.linalg.norm(D, axis=1)[:, None]
    end = a[last]
    k = (s > 0.38) & (s < end - 0.10)
    w = np.where(k)[0][np.argmin(rad[k])]
    return s, C, D, rad, s[w]


def slim_hands(V, sc=1.0):
    """Hands shrink to the width of the wrist while dressing, so cuffs slide over them."""
    P = V.copy()
    for sg in (-1, 1):
        M = V * (sg, 1, 1)
        s, C, D, rad, wr = arm_line(M, 11, sc)
        k = (M[:, 0] > 0.2 * sc) & (M[:, 1] < 1.05)
        q = M[k]
        i = np.argmin(np.linalg.norm(q[:, None] - C[None], axis=2), axis=1)
        h = ((q - C[i]) * D[i]).sum(1)
        t = s[i] + h
        ax = C[i] + h[:, None] * D[i]
        e = q - ax
        l = np.linalg.norm(e, axis=1)
        lim = np.interp(wr, s, rad) * 0.9
        m = np.where(t > wr - 0.01, np.minimum(1, lim / np.maximum(l, 1e-6)), 1)
        P[k] = (ax + e * m[:, None]) * (sg, 1, 1)
    return P


def new_mesh(name, V, F, E=()):
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(p) for p in V], [tuple(e) for e in E], [tuple(f) for f in F])
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def sew(
    pieces,
    seams,
    body="mannequin",
    extra=(),
    L=0.010,
    raise_deg=44,
    settle=None,
    pinw=0.6,
    snap=0,
    under=None,
    forms=(),
    free=(),
    cloth=None,
    tacks=(),
    hold=(),
    stiff=None,
    push=0.006,
    log=print,
):
    """seams: (pieceA, labelA, pieceB, labelB, reversed). tacks: (pieceA, (u,v), pieceB, (u,v)) for buttons. Returns welded data."""
    t0 = time.time()
    C = dict(cloth or {})
    bpy.ops.wm.read_factory_settings(use_empty=True)
    by = {p.name: p for p in pieces}
    counts = {}
    for a, la, b, lb, _ in seams:
        n = max(1, round((length(by[a].edge(la)) + length(by[b].edge(lb))) / 2 / L))
        n = counts.get((a, la)) or counts.get((b, lb)) or n
        counts[(a, la)] = counts[(b, lb)] = n
    off, V, F, Rest, UV, pid = {}, [], [], [], [], []
    n = 0
    ux = 0
    for k, p in enumerate(pieces):
        p.cut(L, counts)
        off[p.name] = n
        V.append(p.pos)
        F.append(p.tris + n)
        UV.append(p.uv)
        w = p.uv[:, 0].max() - p.uv[:, 0].min()
        r = np.zeros((len(p.uv), 3))
        r[:, 0] = p.uv[:, 0] - p.uv[:, 0].min() + ux
        r[:, 1] = p.uv[:, 1]
        Rest.append(r)
        ux += w + 0.1
        pid.append(np.full(len(p.uv), k))
        n += len(p.uv)
    V, F, Rest, UV, pid = map(np.concatenate, (V, F, Rest, UV, pid))
    E = []
    for a, la, b, lb, rev in seams:
        ia, ib = [off[a] + i for i in by[a].idx[la]], [off[b] + i for i in by[b].idx[lb]]
        ib = ib[::-1] if rev else ib
        E += [(x, y) for x, y in zip(ia, ib) if x != y]
    nsew = len(E)
    for a, q, b, r in tacks:
        ia = off[a] + int(np.argmin(np.linalg.norm(by[a].uv - q, axis=1)))
        ib = off[b] + int(np.argmin(np.linalg.norm(by[b].uv - r, axis=1)))
        E.append((ia, ib))
    parts = [(off[p.name], off[p.name] + len(p.uv)) for p in pieces]
    # Body: arms start raised and come down to the pose of the finished figure.
    bv, bf = load_obj(f"{HERE}/assets/{body}.obj")
    fem = body.endswith("_f")
    scl = 0.93 if fem else 1.0
    if extra:
        for x in extra:
            xv, xf = x if isinstance(x, tuple) else load_obj(f"{HERE}/assets/{x}.obj")
            bf = np.concatenate([bf, xf + len(bv)])
            bv = np.concatenate([bv, xv])
    bv = slim_hands(bv, scl)
    if not raise_deg and not fem:
        bf = bf[
            ~(np.abs(bv[bf][:, :, 0]).min(1) > np.where(bv[bf][:, :, 1].mean(1) > 0.9, 0.185, 0.21))
        ]  # trousers: hands out of the way
    up = raise_arms(bv, raise_deg, scl)
    tree = BVHTree.FromPolygons([tuple(p) for p in up], [tuple(f) for f in bf])
    for _ in range(3):
        for i, p in enumerate(V):
            q, nn, _, d = tree.find_nearest(Vector(p), 0.12)
            if q is None:
                continue
            s = (Vector(p) - q).dot(nn)
            if s < push:
                V[i] = np.array(q + nn * (push + 0.002))
    keep = {off[a] + i for a, l, *_ in hold if l == "top" for i in by[a].idx[l]}
    held = {off[a] + i for a, l, x0, x1 in hold for i in by[a].idx[l] if x0 <= abs(by[a].uv[i][0]) <= x1}
    # Shoulder seams lie along the ridge of the shoulder and the back neckline curves behind the neck, resting on the body.
    for a, l, x0, x1 in hold:
        for i in by[a].idx[l]:
            u = abs(by[a].uv[i][0])
            if l == "top":
                continue
            if not snap:
                q, nn, _, d = tree.find_nearest(Vector(V[off[a] + i]), 0.08)
                if q is not None:
                    V[off[a] + i] = np.array(q + nn * (push + 0.001))
                continue
            if not x0 <= u <= x1:
                continue
            nk = max(abs(by[a].uv[j][0]) for j in by[a].idx[l]) if l.startswith("neck") else 0
            z = -0.012 - (0.048 * math.sqrt(max(0, 1 - (u / nk) ** 2)) if nk else 0)
            x = 0.985 * u * (1 if a == "frontR" else -1 if a == "frontL" else np.sign(by[a].uv[i][0]))
            for g_ in range(40):  # out from the neck until the cloth can lie on the shoulder
                f = 1 + g_ * 0.03
                q, nn, _, d = tree.ray_cast(Vector((x * f, 1.9, -0.012 + (z + 0.012) * f)), Vector((0, -1, 0)), 0.8)
                if q is not None and q[1] < 1.497:
                    V[off[a] + i] = np.array(q) + [0, push, 0]
                    break
    # Every piece faces outwards, whichever side of the body it was placed on.
    for a, b in parts:
        k = (F[:, 0] >= a) & (F[:, 0] < b)
        f = F[k]
        n = np.cross(V[f[:, 1]] - V[f[:, 0]], V[f[:, 2]] - V[f[:, 0]])
        c = V[f].mean(1)
        acc = 0
        for i in range(0, len(f), max(1, len(f) // 200)):
            q, nn, _, d = tree.find_nearest(Vector(c[i]))
            acc += float(n[i] @ np.array(Vector(c[i]) - q)) * (1 if (Vector(c[i]) - q).dot(nn) > 0 else -1)
        if acc < 0:
            F[k] = f[:, ::-1]

    # Hems, plackets, collars and waistbands are folded double or interfaced, so they bend less.
    def fold(p):
        w = np.ones(len(p.uv)) * p.thick
        for l, i in p.idx.items():
            if l.startswith("hem") or l in ("cuff", "cf", "ext"):
                A = p.uv[i]
                d = np.min(np.linalg.norm(p.uv[:, None] - A[None], axis=2), axis=1)
                w = np.maximum(w, 1 + (stiff or 3) * ss(0.028, 0.016, d))
        return w

    import subprocess, json, tempfile

    d = tempfile.mkdtemp(prefix="drape-")
    w = lambda n, x, t: (np.ascontiguousarray(x, dtype=t).tofile(f"{d}/{n}"), f"{d}/{n}")[1]
    steps = 20 if raise_deg else 0
    ps = [w(f"b{k}", raise_arms(bv, raise_deg * (1 - k / max(1, steps)), scl), "<f4") for k in range(steps + 1)]
    hv, hf = load_obj(f"{HERE}/assets/{'head_f' if fem else 'head_m'}.obj")
    lo, hi = (
        (np.array([-0.8, 0.3, -0.3]), np.array([0.8, 1.8, 0.3]))
        if raise_deg
        else (np.array([-0.5, -0.1, -0.3]), np.array([0.5, 1.8, 0.3]))
    )  # one size for all, so the body is only measured once
    job = dict(
        V=w("V", V, "<f4"),
        F=w("F", F, "<i4"),
        UV=w("UV", UV, "<f4"),
        pid=w("pid", pid, "<i4"),
        stiff=w("s", np.concatenate([fold(p) for p in pieces]), "<f4"),
        shrink=w("k", np.concatenate([np.full(len(p.uv), p.elastic) for p in pieces]), "<f4"),
        sew=[[int(x), int(y)] for x, y in E[:nsew]],
        tacks=[[int(x), int(y), 0.006] for x, y in E[nsew:]],
        bodyF=w("bf", bf, "<i4"),
        poses=ps,
        fixed=[[w("hv", hv, "<f4"), w("hf", hf, "<i4")]],
        box=dict(lo=lo.tolist(), hi=hi.tolist()),
        pins=[[int(i), 0.02, int(i in keep)] for i in sorted(held)],
        under=under,
        forms=list(forms),
        free=[[pieces.index(by[a]), pieces.index(by[b])] for a, b in free],
        cloth=C,
        out=f"{d}/out",
    )
    json.dump(job, open(f"{d}/job.json", "w"))
    log(f"{len(V)} verts {len(F)} tris {nsew} stitches, setup {time.time() - t0:.0f}s")
    subprocess.run(["node", f"{HERE}/../tools/drape.mjs", f"{d}/job.json"], check=True)
    P = np.fromfile(f"{d}/out", "<f4").reshape(-1, 3).astype(float)
    import shutil

    shutil.rmtree(d)
    # Weld the stitches: seam partners share one position but keep their own flat coordinates.
    par = list(range(len(P)))

    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i

    for a, b in E[:nsew]:
        par[find(a)] = find(b)
    g = np.array([find(i) for i in range(len(P))])
    u, inv = np.unique(g, return_inverse=True)
    cnt = np.bincount(inv)
    W = np.stack([np.bincount(inv, P[:, k]) / cnt for k in range(3)], 1)
    seam_v = np.zeros(len(P), bool)
    seam_v[np.array(E[:nsew]).ravel()] = True
    return dict(
        P=W[inv],
        weld=inv,
        F=F,
        UV=UV,
        pid=pid,
        seam=seam_v,
        names=np.array([p.name for p in pieces]),
        nb=np.array([p.nb for p in pieces]),
        off=np.array([off[p.name] for p in pieces]),
    )


def _curves(sk):
    act = sk.animation_data.action
    if hasattr(act, "fcurves") and len(getattr(act, "fcurves", [])):
        return list(act.fcurves)
    out = []
    for l in act.layers:
        for st in l.strips:
            for bag in st.channelbags:
                out += list(bag.fcurves)
    return out


def boundary(F):
    """Open edges of a welded triangle mesh as ordered loops of vertex numbers."""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    S = {tuple(x) for x in e}
    nx = {}
    for a, b in e:
        if (b, a) not in S:
            nx[int(a)] = int(b)
    out = []
    while nx:
        a = next(iter(nx))
        l = [a]
        while a in nx:
            a = nx.pop(a)
            l.append(a)
        out.append(l)
    return out


def second(
    V,
    F,
    pins,
    solids,
    frames=60,
    tension=40,
    shear=16,
    bend=4,
    mass=0.3,
    thick=0.003,
    selfd=0.004,
    shrink=0.0,
    pressure=0.0,
    gravity=9.81,
    air=2.0,
    damp=8,
    log=print,
    rest=None,
    friction=20,
):
    """A further drape with some vertices held: collars, hoods and quilting."""
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    for v, f in solids:
        c = new_mesh("solid", v, f)
        c.modifiers.new("c", "COLLISION")
        c.collision.thickness_outer = thick
        c.collision.thickness_inner = 0.004
        c.collision.cloth_friction = friction
        c.collision.damping = 0.8
    ob = new_mesh("cloth", V, F)
    m = ob.modifiers.new("cloth", "CLOTH")
    s = m.settings
    s.quality = 8
    s.mass = mass
    s.tension_stiffness = tension
    s.compression_stiffness = tension * 0.8
    s.shear_stiffness = shear
    s.bending_stiffness = bend
    s.tension_damping = s.compression_damping = damp
    s.shear_damping = damp * 0.6
    s.bending_damping = 0.6
    s.air_damping = air
    s.shrink_min = shrink
    if rest is not None:
        ob.shape_key_add(name="Basis")
        rk = ob.shape_key_add(name="rest", from_mix=False)
        rk.data.foreach_set("co", np.array([B(p) for p in rest]).ravel())
        rk.value = 0
        s.rest_shape_key = rk
    if pins is not None:
        g = ob.vertex_groups.new(name="pin")
        [g.add([int(i)], float(w), "REPLACE") for i, w in enumerate(pins) if w > 0]
        s.vertex_group_mass = "pin"
        s.pin_stiffness = 20
    if pressure:
        s.use_pressure = True
        s.uniform_pressure_force = pressure
    c = m.collision_settings
    c.collision_quality = 4
    c.distance_min = thick
    c.use_self_collision = selfd > 0
    c.self_distance_min = max(selfd, 0.001)
    c.self_friction = 8
    m.point_cache.frame_start = 1
    m.point_cache.frame_end = frames
    sc.gravity = (0, 0, -gravity)
    sc.frame_start = 1
    sc.frame_end = frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    P = np.array([U(v.co) for v in ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices])
    log(
        f"  second pass {len(V)} verts {frames} frames {time.time() - t0:.0f}s, y {P[:, 1].min():.2f}..{P[:, 1].max():.2f}"
    )
    return P


def welded(r):
    k = r["weld"].max() + 1
    P = np.zeros((k, 3))
    P[r["weld"]] = r["P"]
    F = r["weld"][r["F"]]
    ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])
    return P, F, ok


def grid(nu, nv):
    """Triangles of a (nu+1) x (nv+1) sheet, alternating diagonals."""
    f = []
    for i in range(nu):
        for j in range(nv):
            a = i * (nv + 1) + j
            b, c, d = a + 1, a + nv + 1, a + nv + 2
            f += [(a, c, b), (b, c, d)] if (i + j) % 2 else [(a, c, d), (a, d, b)]
    return np.array(f)


def append(r, P, F, UV, name, seam=None, ring=None):
    """Adds a second-pass piece to a finished garment."""
    n = len(r["P"])
    w = r["weld"].max() + 1
    return dict(
        r,
        P=np.concatenate([r["P"], P]),
        weld=np.r_[r["weld"], w + np.arange(len(P)) % (ring or len(P))],
        F=np.concatenate([r["F"], F + n]),
        UV=np.concatenate([r["UV"], UV]),
        pid=np.r_[r["pid"], np.full(len(P), len(r["names"]))],
        seam=np.r_[r["seam"], np.zeros(len(P), bool) if seam is None else seam],
        names=np.append(r["names"], name),
        nb=np.append(r["nb"], 0),
        off=np.append(r["off"], n),
    )
