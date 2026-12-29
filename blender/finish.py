# From draped cloth to a store model: finer mesh, rolled hems, pockets, buttons, zip, cords. finish.py -- [name ...]
import sys, os, struct, math, numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sew import HERE, ss, welded, grid
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from mathutils import Vector

S = 2.2


def normals(P, F):
    n = np.zeros_like(P)
    f = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    for k in range(3):
        np.add.at(n, F[:, k], f)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-12)


def edges(F):
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    return e


def smoother(P, F, n, lam=0.5):
    e = edges(F)
    a = np.r_[e[:, 0], e[:, 1]]
    b = np.r_[e[:, 1], e[:, 0]]
    c = np.maximum(np.bincount(a, minlength=len(P)), 1)
    for _ in range(n):
        P = P * (1 - lam) + lam * np.stack([np.bincount(a, P[b, k], len(P)) for k in range(3)], 1) / c[:, None]
    return P


def loop(P, F):
    """One Loop subdivision. Returns points, faces and the edge list the new points sit on."""
    e = np.sort(edges(F), axis=1)
    u, inv, cnt = np.unique(e, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    m = len(F)
    n = len(P)
    opp = np.concatenate([F[:, 2], F[:, 0], F[:, 1]])
    bd = cnt == 1
    o = np.stack([np.bincount(inv, P[opp, k], len(u)) for k in range(3)], 1)
    mid = P[u[:, 0]] + P[u[:, 1]]
    E = np.where(bd[:, None], mid * 0.5, mid * 0.375 + o * 0.125 * np.minimum(1, 2 / cnt)[:, None])
    a, b = np.r_[u[:, 0], u[:, 1]], np.r_[u[:, 1], u[:, 0]]
    val = np.bincount(a, minlength=n)
    s = np.stack([np.bincount(a, P[b, k], n) for k in range(3)], 1)
    beta = np.where(val == 3, 3 / 16, 3 / (8 * np.maximum(val, 1)))
    Q = P * (1 - val * beta)[:, None] + s * beta[:, None]
    ub = u[bd]
    a, b = np.r_[ub[:, 0], ub[:, 1]], np.r_[ub[:, 1], ub[:, 0]]
    vb = np.bincount(a, minlength=n)
    s = np.stack([np.bincount(a, P[b, k], n) for k in range(3)], 1)
    k = vb == 2
    Q[k] = P[k] * 0.75 + s[k] * 0.125
    Q[vb > 2] = P[vb > 2]
    i = n + inv
    A, B, C = i[:m], i[m : 2 * m], i[2 * m :]
    F2 = np.concatenate([np.stack(x, 1) for x in ((F[:, 0], A, C), (A, F[:, 1], B), (C, B, F[:, 2]), (A, B, C))])
    return np.concatenate([Q, E]), F2, u


def split(F):  # midpoints only, for the unwelded copy: same order of faces as loop()
    e = np.sort(edges(F), axis=1)
    u, inv = np.unique(e, axis=0, return_inverse=True)
    return u, inv.ravel()


def dist(p, A, B):
    d = np.full(len(p), 9.0)
    for a, b in zip(A, B):
        e = b - a
        t = np.clip(((p - a) @ e) / (e @ e + 1e-12), 0, 1)
        d = np.minimum(d, np.linalg.norm(p - a - t[:, None] * e, axis=1))
    return d


class Out:
    def __init__(s):
        s.P, s.N, s.UV, s.D, s.K, s.F, s.F1, s.n = [], [], [], [], [], [], [], 0

    def add(s, P, N, UV, D, F, kind=0, F1=None):
        s.P.append(P)
        s.N.append(N)
        s.UV.append(UV)
        s.D.append(D)
        s.K.append(np.full(len(P), kind))
        s.F.append(F + s.n)
        s.F1.append((F if F1 is None else F1) + s.n)
        s.n += len(P)


class Cloth:
    """Finished surface, addressable by pattern piece and flat coordinates."""

    def __init__(s, r, sub=1):
        W, F, ok = welded(r)
        s.r = r
        F0 = r["F"][ok]
        Fw = F[ok]
        use = np.unique(Fw)
        mp = -np.ones(len(W), int)
        mp[use] = np.arange(len(use))
        W = W[use]
        Fw = mp[Fw]
        # flat copy: drop unused points
        fu = np.unique(F0)
        m0 = -np.ones(len(r["P"]), int)
        m0[fu] = np.arange(len(fu))
        w0 = mp[r["weld"][fu]]
        F0 = m0[F0]
        UV = r["UV"][fu]
        pid = r["pid"][fu]
        # distance to the nearest sewn edge and to the nearest open edge, on the flat pattern
        D = np.full((len(fu), 2), 9.0)
        e = edges(F0)
        k_ = np.sort(e, axis=1)
        u, inv, cnt = np.unique(k_, axis=0, return_inverse=True, return_counts=True)
        b = u[cnt == 1]
        ew = np.sort(edges(Fw), axis=1)
        uw, cw = np.unique(ew, axis=0, return_counts=True)
        openw = {tuple(x) for x in uw[cw == 1]}
        op = np.array([tuple(sorted((w0[a], w0[c]))) in openw for a, c in b])
        nm = r["names"]
        segs = {}
        for p in np.unique(pid):
            q = pid == p
            bb = pid[b[:, 0]] == p
            trim = r["nb"][p] == 0
            sw = bb & ~op
            fr = bb & op
            if trim:
                x = UV[b[:, 0]][:, 1] + UV[b[:, 1]][:, 1]
                v0 = UV[q][:, 1].min() * 2
                edge0 = np.abs(x - v0) < 1e-6
                sw, fr = bb & edge0, bb & ~edge0 & op
            segs[p] = (UV[b[sw]], UV[b[fr]])
        s.F1 = F0.copy()
        s.Fw1 = Fw.copy()
        for _ in range(sub):
            W, Fw2, uw = loop(W, Fw)
            u, inv = split(F0)
            m = len(F0)
            n = len(UV)
            i = n + inv
            A, B, C = i[:m], i[m : 2 * m], i[2 * m :]
            F2 = np.concatenate(
                [np.stack(x, 1) for x in ((F0[:, 0], A, C), (A, F0[:, 1], B), (C, B, F0[:, 2]), (A, B, C))]
            )
            UV = np.concatenate([UV, UV[u].mean(1)])
            D = np.full((len(UV), 2), 9.0)
            pid = np.concatenate([pid, pid[u[:, 0]]])
            w = np.zeros(len(UV), int)
            w[F2] = Fw2
            w0 = w
            F0, Fw = F2, Fw2
        # Measured on the finished mesh: a triangle with all corners on a seam still has its middle away from it.
        for p, S_ in segs.items():
            q = np.where(pid == p)[0]
            for k, e in enumerate(S_):
                if len(e):
                    D[q, k] = dist(UV[q], e[:, 0], e[:, 1])
        s.W, s.Fw, s.F, s.UV, s.D, s.pid, s.w = W, Fw, F0, UV, D, pid, w0
        s.N = normals(W, Fw)
        s.names = list(nm)
        s.trees = {}

    def at(s, piece, uv, lift=0.0):
        """Point and normal on the cloth at flat coordinates."""
        if piece not in s.trees:
            p = s.names.index(piece)
            f = s.F[s.pid[s.F[:, 0]] == p]
            s.trees[piece] = (f, BVHTree.FromPolygons([(x, y, 0) for x, y in s.UV], [tuple(q) for q in f]))
        f, t = s.trees[piece]
        _, _, i, _ = t.find_nearest(Vector((uv[0], uv[1], 0)))
        a, b, c = f[i]
        A, B, C = s.UV[a], s.UV[b], s.UV[c]
        M = np.array([B - A, C - A]).T
        g, h = np.linalg.solve(M, np.asarray(uv) - A)
        k = np.array([1 - g - h, g, h])
        w = s.w[[a, b, c]]
        n = k @ s.N[w]
        n /= np.linalg.norm(n)
        return k @ s.W[w] + n * lift, n


def rims(c, o, th, faced, deep=0.012):
    """Hems: the open edge rolls over and runs back inside, so cloth shows its thickness."""
    e = np.concatenate([c.F[:, [0, 1]], c.F[:, [1, 2]], c.F[:, [2, 0]]])
    ew = c.w[e]
    opp = np.concatenate([c.F[:, 2], c.F[:, 0], c.F[:, 1]])
    key = {(a, b) for a, b in ew}
    k = np.array([(b, a) not in key for a, b in ew])
    e, opp = e[k], opp[k]
    vs = np.unique(e)
    m = {v: i for i, v in enumerate(vs)}
    inn = np.zeros((len(vs), 3))
    for (a, b), q in zip(e, opp):
        d = c.W[c.w[q]] - (c.W[c.w[a]] + c.W[c.w[b]]) / 2
        t = c.W[c.w[b]] - c.W[c.w[a]]
        t = t / (np.linalg.norm(t) + 1e-9)
        d = d - t * (d @ t)
        d /= np.linalg.norm(d) + 1e-9
        inn[m[a]] += d
        inn[m[b]] += d
    # corners shared across pattern pieces get one common direction
    g = np.zeros((len(c.W), 3))
    np.add.at(g, c.w[vs], inn)
    inn = g[c.w[vs]]
    inn /= np.linalg.norm(inn, axis=1)[:, None] + 1e-9
    P0 = c.W[c.w[vs]]
    N = c.N[c.w[vs]]
    n = len(vs)
    T = th if np.ndim(th) else np.full(n, th)
    T = np.array([th.get(c.names[c.pid[v]], th[""]) if isinstance(th, dict) else th for v in vs])
    T = T[:, None]
    # The turned-in allowance follows the cloth; where a second layer already covers the inside there is none.
    t = BVHTree.FromPolygons([tuple(p) for p in c.W], [tuple(f) for f in c.Fw])
    I = P0 + inn * deep
    IN = N.copy()
    for i in range(n):
        q, _, f, d = t.find_nearest(Vector(I[i]), 0.02)
        if q is not None:
            nq = c.N[c.Fw[f]].mean(0)
            I[i] = q
            IN[i] = nq / (np.linalg.norm(nq) + 1e-9) if nq @ N[i] > 0 else N[i]
    k_ = faced[c.w[vs]]
    I[k_] = P0[k_]
    IN[k_] = N[k_]
    TI = np.where(k_[:, None], T, np.maximum(T * 1.05, 0.0022))
    rings = [
        (P0, N),
        (P0 - inn * T * 0.35 - N * T * 0.15, N * 0.6 - inn * 0.8),
        (P0 - inn * T * 0.35 - N * T * 0.85, -N * 0.6 - inn * 0.8),
        (P0 - N * T, -N),
        (I - IN * TI, -IN),
    ]
    P = np.concatenate([x[0] for x in rings])
    Q = np.concatenate([x[1] for x in rings])
    Q /= np.linalg.norm(Q, axis=1)[:, None]
    uv = c.UV[vs]
    UV = np.concatenate([uv, uv + 0.001, uv + 0.002, uv + 0.003, uv + 0.014])
    D = np.concatenate([np.stack([np.full(n, 9.0), np.full(n, x)], 1) for x in (0.0, 0.0, 0.03, 0.03, 0.03)])
    F = []
    for a, b in e:
        a, b = m[a], m[b]
        for k in range(4):
            F += [(b + k * n, a + k * n, a + (k + 1) * n), (b + k * n, a + (k + 1) * n, b + (k + 1) * n)]
    o.add(P, Q, UV, D, np.array(F))


def patch(c, o, piece, f, nu, nv, lift=0.0028, th=0.0022, F0=None):
    """A pocket or flap lying on the cloth: f(s, t) gives flat coordinates for s, t in 0..1."""
    g = np.array([[f(i / nu, j / nv) for j in range(nv + 1)] for i in range(nu + 1)]).reshape(-1, 2)
    X = [c.at(piece, q) for q in g]
    P = np.array([x[0] for x in X])
    N = np.array([x[1] for x in X])
    I = np.arange((nu + 1) * (nv + 1)).reshape(nu + 1, nv + 1)
    ring = np.r_[I[:, 0], I[-1, 1:], I[-2::-1, -1], I[0, -2:0:-1]]
    top = np.zeros(len(g), bool)
    top[I[:, 0]] = True
    P = P + N * (lift + 0.0015 * top[:, None])
    D = np.stack([np.full(len(g), 9.0), dist(g, g[ring], g[np.roll(ring, -1)])], 1)
    F = grid(nu, nv)
    f0 = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    F = F if (f0 * N[F[:, 0]]).sum() > 0 else F[:, ::-1]
    Nn = normals(P, F)
    o.add(P, Nn, g, D, F)
    n = len(ring)
    R = np.concatenate([P[ring], P[ring] - N[ring] * (lift + 0.002)])
    c0 = P.mean(0)
    on = P[ring] - c0
    on -= N[ring] * (on * N[ring]).sum(1)[:, None]
    on /= np.linalg.norm(on, axis=1)[:, None]
    k = np.arange(n)
    q = (k + 1) % n
    F = np.concatenate([np.stack([k, q, k + n], 1), np.stack([q, q + n, k + n], 1)])
    f0 = np.cross(R[F[:, 1]] - R[F[:, 0]], R[F[:, 2]] - R[F[:, 0]])
    F = F if (f0 * np.r_[on, on][F[:, 0]]).sum() > 0 else F[:, ::-1]
    o.add(R, np.r_[on * 0.8 + N[ring] * 0.6, on], np.r_[g[ring], g[ring]], np.full((2 * n, 2), 9.0) * [1, 0], F)


def button(c, o, piece, uv, r=0.0056, h=0.0026, lift=0.002, holes=4):
    p, n = c.at(piece, uv, lift)
    u = np.cross([0, 1, 0], n)
    u /= np.linalg.norm(u)
    v = np.cross(n, u)
    prof = [(0, h * 0.62), (0.55, h * 0.62), (0.68, h * 0.7), (0.78, h), (0.92, h), (1, h * 0.75), (1, 0)]
    m = 24
    P, N, D = [], [], []
    for i, (a, z) in enumerate(prof):
        a0, z0 = prof[max(0, i - 1)]
        a1, z1 = prof[min(len(prof) - 1, i + 1)]
        nr, nz = -(z1 - z0), (a1 - a0) * r
        l = math.hypot(nr, nz) or 1
        nr, nz = (0, 1) if i == 0 else (nr / l, nz / l)
        for k in range(m):
            t = k / m * 2 * math.pi
            d = u * math.cos(t) + v * math.sin(t)
            P.append(p + d * a * r + n * z)
            N.append(d * -nr * -1 if False else d * nr + n * nz)
            D.append((a * math.cos(t) * 0.01 + 0.02, a * math.sin(t) * 0.01 + 0.02))
    F = [(i * m + k, (i + 1) * m + k, i * m + (k + 1) % m) for i in range(len(prof) - 1) for k in range(m)] + [
        (i * m + (k + 1) % m, (i + 1) * m + k, (i + 1) * m + (k + 1) % m)
        for i in range(len(prof) - 1)
        for k in range(m)
    ]
    P, N, F = np.array(P), np.array(N), np.array(F)
    f0 = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    F = F if (f0 * N[F[:, 1]]).sum() > 0 else F[:, ::-1]
    o.add(P, N, np.array(D), np.full((len(P), 2), 9.0), F, kind=1)


def cord(o, pts, r, kind=2, tip=0.022):
    pts = np.array(pts)
    for _ in range(3):
        q = pts.copy()
        q[1:-1] = pts[1:-1] * 0.5 + (pts[:-2] + pts[2:]) * 0.25
        pts = q
    T = np.gradient(pts, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    m = 10
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    P, N, UV = [], [], []
    for i, (p, t) in enumerate(zip(pts, T)):
        u = np.cross(t, [0, 0, 1.0])
        u /= np.linalg.norm(u)
        v = np.cross(t, u)
        rr = r * (1.25 if s[-1] - s[i] < tip else 1) * (0 if i == len(pts) - 1 else 1)
        for k in range(m + 1):
            a = k / m * 2 * math.pi
            d = u * math.cos(a) + v * math.sin(a)
            P.append(p + d * rr)
            N.append(d)
            UV.append((k / m * 2 * math.pi * r, s[i]))
    F = grid(len(pts) - 1, m)
    P, N = np.array(P), np.array(N)
    f0 = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    F = F if (f0 * N[F[:, 0]]).sum() > 0 else F[:, ::-1]
    o.add(P, N, np.array(UV), np.full((len(P), 2), 9.0), F, kind=kind)


def zipper(c, o, y0, y1, w=0.006):
    """Zip tape along the front join: teeth are drawn by the shader."""
    v = np.arange(y0, y1, -0.006 if y1 < y0 else 0.006)
    rows = [(-w, 0.0006), (-w * 0.62, 0.0032), (0, 0.0040), (w * 0.62, 0.0032), (w, 0.0006)]
    mid = np.array([(c.at("frontR", (0.0005, q))[0] + c.at("frontL", (0.0005, q))[0]) / 2 for q in v])
    nn = np.array([c.at("frontR", (0.0005, q))[1] * [0, 1, 1] + [0, 0, 0.4] for q in v])
    nn /= np.linalg.norm(nn, axis=1)[:, None]
    for _ in range(6):
        mid[1:-1] = mid[1:-1] * 0.5 + (mid[:-2] + mid[2:]) * 0.25
        nn[1:-1] = nn[1:-1] * 0.5 + (nn[:-2] + nn[2:]) * 0.25
    P = np.array([m + np.array([x, 0, 0]) + n * (z + 0.004) for m, n in zip(mid, nn) for x, z in rows])
    UV = np.array([(x, q) for q in v for x, z in rows])
    F = grid(len(v) - 1, 4)
    f0 = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    F = F if f0[:, 2].sum() > 0 else F[:, ::-1]
    o.add(P, normals(P, F), UV, np.full((len(P), 2), 9.0), F, kind=3)
    p = P[2]
    cord(
        o,
        [
            p + [0, 0.002, 0.003],
            p + [0, -0.012, 0.006],
            p + [0, -0.026, 0.0065],
            p + [0, -0.034, 0.006],
            p + [0, -0.036, 0.006],
        ],
        0.0022,
        kind=1,
        tip=0,
    )


def pocket(x0, x1, y0, y1, cut=0.0, round_=0.0):
    def f(s, t):
        x = x0 + (x1 - x0) * s
        y = y0 + (y1 - y0) * t
        e = 1 - abs(2 * s - 1)
        return (x, y + (cut * (1 - e) * t if cut else 0))

    return f


def trims(name, c, o):
    if name == "shirt":
        for i in range(7):
            button(c, o, "frontR", (0.0, -0.075 - 0.030 - i * 0.092))
        patch(c, o, "frontR", pocket(0.066, 0.186, -0.215, -0.345, cut=0.014), 14, 14)
    if name == "coat":
        for i in range(3):
            button(c, o, "frontR", (0.004, -0.385 - i * 0.125), r=0.0125, h=0.0042, lift=0.0025)
        for s in "RL":
            patch(
                c,
                o,
                "front" + s,
                lambda a, b: (0.105 + 0.165 * a, -0.625 - 0.058 * b - 0.016 * (1 - a)),
                18,
                8,
                lift=0.004,
                th=0.004,
            )
        patch(c, o, "frontR", lambda a, b: (0.115 + 0.095 * a, -0.300 + 0.016 * a - 0.024 * b), 12, 4, lift=0.004)
        for s in "RL":
            for k in range(3):
                button(c, o, "sl" + s, (-0.045, 0.570 - 0.032 - k * 0.020), r=0.0070, h=0.003)
    if name == "hoodie":

        def f(a, b):
            w = 0.165 - 0.050 * ss(0.18, 1, b)
            return ((2 * a - 1) * w, -0.575 + 0.215 * b)

        patch(c, o, "front", lambda a, b: f(a, 1 - b), 30, 20, lift=0.004)
        for s in (-1, 1):
            cord(
                o,
                [
                    c.at("front", (s * (0.034 + 0.004 * math.sin(k / 26 * 5)), -0.122 - 0.235 * k / 26), 0.0065)[0]
                    for k in range(27)
                ],
                0.0026,
            )
    if name in ("wide", "straight"):
        button(c, o, "wbF", (0.012, -0.020), r=0.0075, h=0.003)
        for s in "RL":
            patch(c, o, "B" + s, lambda a, b: (0.045 + 0.115 * a, -0.105 - 0.013 * b), 12, 2, lift=0.0012)
        for u in (-0.17, -0.07, 0.07, 0.17):
            for w in ("wbF", "wbB"):
                patch(
                    c,
                    o,
                    w,
                    lambda a, b, u=u: (u - 0.006 + 0.012 * a, 0.003 - 0.052 * b if False else -0.0005 - 0.039 * b),
                    2,
                    6,
                    lift=0.004,
                )
    if name == "puffer":
        zipper(c, o, -0.090, -0.652)


def clear(c, under, gap):
    """Keeps an outer garment outside whatever is worn beneath it."""
    from sew import load_obj

    for n in under:
        if n.endswith(".obj"):
            V, F = load_obj(f"{HERE}/assets/{n}")
        else:
            u = Cloth(dict(np.load(f"{HERE}/out/{n}.npz")), sub=0)
            V, F = u.W, u.Fw
        t = BVHTree.FromPolygons([tuple(p) for p in V], [tuple(q) for q in F])
        # Push out where needed, spread over a few centimetres so folds, facings and lapels move as one.
        for _ in range(6):
            s_ = np.zeros(len(c.W))
            M = np.zeros_like(c.W)
            for i, p in enumerate(c.W):
                q, m, _, d = t.find_nearest(Vector(p), 0.03)
                if q is None or m.dot(Vector(c.N[i])) < 0.2:
                    continue
                s = (Vector(p) - q).dot(m)
                if s < gap:
                    s_[i] = gap - s
                    M[i] = np.array(m)
            hit = np.where(s_ > 2e-4)[0]
            if not len(hit):
                break
            kd = KDTree(len(hit))
            for k, i in enumerate(hit):
                kd.insert(Vector(c.W[i]), k)
            kd.balance()
            D = np.zeros_like(c.W)
            for i, p in enumerate(c.W):
                near = kd.find_range(Vector(p), 0.03)
                if not near:
                    continue
                j = hit[[x[1] for x in near]]
                w = (1 - (np.array([x[2] for x in near]) / 0.03) ** 2) ** 2
                v = (M[j] * (w * s_[j])[:, None]).sum(0)
                l = np.linalg.norm(v)
                if l > 1e-9:
                    D[i] = v / l * (w * s_[j]).max()
            c.W = c.W + smoother(D, c.Fw, 3)
            c.N = normals(c.W, c.Fw)


def overlap(c, gap):
    """Buttoned fronts: the under side stays under the top side."""
    p = np.array(c.names)[c.pid]
    f = c.F[p[c.F[:, 0]] == "frontR"]
    t = BVHTree.FromPolygons([tuple(x) for x in c.W], [tuple(q) for q in c.w[f]])
    lap = p == "lapel"
    low = np.unique(
        c.w[((p == "frontL") & (c.UV[:, 0] < 0.12)) | (lap & (c.UV[:, 0] > 0.90 * c.UV[lap, 0].max(initial=1)))]
    )
    seam = set(c.w[np.isin(p, ["stand", "fall"])].tolist())
    M = np.zeros(len(c.W))
    for i in low:
        x = Vector(c.W[i])
        q, n, _, d = t.find_nearest(x, 0.03)
        if q is None or i in seam:
            continue
        n = n if n.dot(Vector(c.N[i])) > 0 else -n
        s = (x - q).dot(n)
        if d * d - s * s < 0.006**2 and s > -gap:
            M[i] = s + gap
    c.W = (
        c.W
        - c.N
        * np.maximum(M, smoother(np.repeat(M[:, None], 3, 1), c.Fw, 3)[:, 0])[:, None]
        * np.isin(np.arange(len(c.W)), low)[:, None]
    )
    c.N = normals(c.W, c.Fw)


def facing(c, o, th, y0=1.12):
    """Turned-back cloth (collars, lapels, hoods) shows its other side: give it a real second layer there."""
    from sew import load_obj

    V, F = load_obj(f"{HERE}/assets/mannequin.obj")
    A = np.concatenate([c.W, V])
    t = BVHTree.FromPolygons([tuple(p) for p in A], [tuple(q) for q in np.concatenate([c.Fw, F + len(c.W)])])
    m = c.W[c.Fw].mean(1)
    n = -c.N[c.Fw].mean(1)
    n /= np.linalg.norm(n, axis=1)[:, None] + 1e-9
    show = np.zeros(len(m), bool)
    rng = np.random.default_rng(1)
    for i in np.where(m[:, 1] > y0)[0]:
        for k in range(6):
            d = n[i] + rng.normal(size=3) * 0.38 * (k > 0)
            d /= np.linalg.norm(d)
            if t.ray_cast(Vector(m[i] + n[i] * 0.0015), Vector(d), 0.5)[0] is None:
                show[i] = True
                break
    for _ in range(3):
        v = np.zeros(len(c.W), bool)
        v[c.Fw[show].ravel()] = True
        show = v[c.Fw].any(1) & (m[:, 1] > y0 - 0.02)
    mask = np.zeros(len(c.W), bool)
    if not show.any():
        return mask
    f = c.F[show]
    vs, inv = np.unique(f, return_inverse=True)
    f = inv.reshape(-1, 3)[:, ::-1]
    w = c.w[vs]
    o.add(c.W[w] - c.N[w] * (th + 0.0004), -c.N[w], c.UV[vs], c.D[vs], f)
    mask[w] = True
    return mask


def bib(c, coat):
    """The part of a shirt that shows in the opening of a coat, tucked safely inside it."""
    t = BVHTree.FromPolygons([tuple(p) for p in coat.W], [tuple(q) for q in coat.Fw])
    D = np.zeros(len(c.W))
    for i, p in enumerate(c.W):
        n = Vector(c.N[i])
        q, _, _, d = t.ray_cast(Vector(p), -n, 0.03)
        if q is not None:
            D[i] = d + 0.004
        else:
            q, _, _, d = t.find_nearest(Vector(p), 0.005)
            if q is not None:
                D[i] = 0.005 - d
    e = edges(c.Fw)
    for _ in range(9):
        m = D.copy()
        np.maximum.at(m, e[:, 0], D[e[:, 1]] * 0.93)
        np.maximum.at(m, e[:, 1], D[e[:, 0]] * 0.93)
        D = m
    D = smoother(D[:, None], c.Fw, 6)[:, 0] if False else D
    c.W = c.W - c.N * D[:, None]
    from sew import load_obj

    V, F = load_obj(f"{HERE}/assets/mannequin.obj")
    t = BVHTree.FromPolygons([tuple(p) for p in V], [tuple(q) for q in F])
    for i, p in enumerate(c.W):
        q, m, _, d = t.find_nearest(Vector(p), 0.05)
        if q is not None and (Vector(p) - q).dot(m) < 0.002:
            c.W[i] = np.array(q + m * 0.002)
    c.W = smoother(c.W, c.Fw, 3)
    c.N = normals(c.W, c.Fw)
    m = c.W[c.Fw].mean(1)
    return ((np.abs(m[:, 0]) < np.minimum(0.165, 0.028 + (m[:, 1] - 1.155) * 0.9)) & (m[:, 2] > 0)) | (
        (m[:, 1] > 1.44) & (np.abs(m[:, 0]) < 0.085) & (m[:, 2] > -0.03)
    )


UNDER = dict(
    tee=["mannequin.obj", "straight", "wide"],
    knit=["mannequin.obj", "straight"],
    hoodie=["mannequin.obj", "straight"],
    shirt=["mannequin.obj", "straight"],
    puffer=["mannequin.obj", "straight"],
    coat=["mannequin.obj", "straight"],
    dress=["mannequin_f.obj"],
    wide=["mannequin.obj"],
    straight=["mannequin.obj"],
)
RIB = dict(
    knit=["cuffR", "cuffL", "ribF", "ribB", "neckband"], hoodie=["cuffR", "cuffL", "ribF", "ribB"], tee=["neckband"]
)
GAP = dict(coat=0.010)
THICK = dict(
    coat=0.0042,
    puffer=0.010,
    hoodie=0.0038,
    knit=0.0040,
    shirt=0.0016,
    tee=0.0020,
    dress=0.0012,
    wide=0.0024,
    straight=0.0024,
)


def finish(name, only=None):
    out = {"wide": "trousers"}.get(name, name)
    inner = name == "tee_in"
    name = "tee" if inner else name
    r = dict(np.load(f"{HERE}/out/{name}.npz"))
    c = Cloth(r)
    keep = None
    if inner:
        k = Cloth(dict(np.load(f"{HERE}/out/coat.npz")))
        clear(k, UNDER["coat"], GAP["coat"])
        keep = bib(c, k)
    else:
        clear(c, UNDER[name], GAP.get(name, 0.0055 if name in ("tee", "knit", "hoodie", "shirt") else 0.0035))
        clear(c, ["mannequin.obj"], 0.003)
        if name in ("coat", "shirt"):
            overlap(c, THICK[name] + 0.0015)
    o = Out()
    n1 = len(c.UV)
    P = c.W[c.w]
    N = c.N[c.w]
    o.add(P, N, c.UV, c.D, c.F if keep is None else c.F[keep], F1=c.F1 if keep is None else c.F[keep])
    if keep is None:
        rims(
            c,
            o,
            {"": THICK[name]},
            facing(c, o, THICK[name]) if name in ("coat", "shirt", "hoodie", "puffer") else np.zeros(len(c.W), bool),
        )
        trims(name, c, o)
    # folds: how far each point sits below its smoothed surroundings
    cav = np.zeros(len(c.W))
    Q = c.W
    done = 0
    for it, unit, w in ((4, 0.0022, 0.3), (40, 0.0100, 0.7)):
        Q = smoother(Q, c.Fw, it - done)
        done = it
        cav += np.tanh(((Q - c.W) * c.N).sum(1) / unit) * w
    P, N, UV, D, K, F, F1 = (np.concatenate(x) for x in (o.P, o.N, o.UV, o.D, o.K, o.F, o.F1))
    C = np.zeros(len(P))
    C[:n1] = cav[c.w]
    n = len(P)
    big = n > 65535
    b = bytearray(16 + n * 16)
    struct.pack_into("<4I", b, 0, n, F.size, int(big), F1.size)
    A = np.zeros(n, dtype=[("p", "<i2", 3), ("u", "<i2", 2), ("d", "u1", 2), ("n", "i1", 3), ("c", "i1")])
    A["p"] = np.clip(np.round(P / S * 32767), -32767, 32767)
    A["u"] = np.round(np.clip(UV, -1.6, 1.6) / 2 * 32767)
    A["d"] = np.clip(np.round(D * 5000), 0, 250)
    A["d"][K > 0, 0] = 250 + K[K > 0]
    rib = np.zeros(n, bool)
    rib[:n1] = np.isin(np.array(c.names)[c.pid], RIB.get(name, []))
    A["d"][rib, 0] = 254
    A["n"] = np.round(N / (np.linalg.norm(N, axis=1)[:, None] + 1e-9) * 127)
    A["c"] = np.round(np.clip(C, -1, 1) * 127)
    b[16:] = A.tobytes()
    t = "<u4" if big else "<u2"
    open(f"{HERE}/../public/models/{out}.bin", "wb").write(bytes(b) + F.astype(t).tobytes() + F1.astype(t).tobytes())
    print(
        "FINISHED",
        name,
        n,
        "points",
        len(F),
        "/",
        len(F1),
        "triangles",
        (len(b) + (F.size + F1.size) * (4 if big else 2)) // 1024,
        "KB",
        "y",
        P[:, 1].min().round(3),
        P[:, 1].max().round(3),
        flush=True,
    )


if __name__ == "__main__":
    import traceback

    for n in sys.argv[sys.argv.index("--") + 1 :] or [*THICK, "tee_in"]:
        try:
            finish(n)
        except Exception:
            print("Error in", n)
            traceback.print_exc()
