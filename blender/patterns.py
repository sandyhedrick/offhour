# The clothes themselves: flat pattern pieces and how they are sewn together.
import math, numpy as np
from sew import Piece, bez, line, length, ss, raise_arms, load_obj, HERE, arm_line, slim_hands


def ellipse(W, a):
    """Curve of perimeter 4W with half-width a: returns s -> (x, z)."""
    lo, hi = 0.02, 1.5
    for _ in range(50):
        b = (lo + hi) / 2
        t = np.linspace(0, math.pi / 2, 200)
        q = np.stack([a * np.sin(t), b * np.cos(t)], 1)
        if length(q) > W:
            hi = b
        else:
            lo = b
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
    return lambda u: (math.copysign(np.interp(abs(u), s, q[:, 0]), u), np.interp(abs(u), s, q[:, 1]))


def torso(W, HPS, a=0.20, zc=-0.012, top=1.36, flare=0):
    e = ellipse(W, a)

    def at(side):
        def place(u, v):
            x, z = e(np.clip(u, -W, W))
            y = HPS + v
            k = math.sqrt(max(0.0, 1 - ((y - top) / 0.17) ** 2)) if y > top else 1
            return (
                x * (1 + flare * max(0, top - y)) + (0 if abs(u) <= W else math.copysign(abs(u) - W, u)),
                y + 0.012,
                zc + side * (z * k + 0.004),
            )

        return place

    return at


FEM = False
_axis = {}


def arm_axis(phi):
    if (phi, FEM) not in _axis:
        k = 0.93 if FEM else 1.0
        V = load_obj(f"{HERE}/assets/{'mannequin_f' if FEM else 'mannequin'}.obj")[0]
        _axis[(phi, FEM)] = arm_line(raise_arms(slim_hands(V, k), phi - 11, k), phi, k)
    return _axis[(phi, FEM)]


def arm_place(s, phi=55, start=0.0, width=lambda t: 0.4):
    """Tube round the raised arm, wide enough to clear it. t = distance down from the shoulder point, seam underneath."""
    p = math.radians(phi)
    up0 = np.array([math.cos(p), math.sin(p), 0.0])
    S, C, D, rad, wr = arm_axis(phi)

    def place(u, t):
        T = max(0, t + start)
        at = lambda X: np.array([np.interp(T, S, X[:, k]) for k in range(3)])
        c, d = at(C), at(D)
        d = d / np.linalg.norm(d)
        up = up0 - d * (up0 @ d)
        up /= np.linalg.norm(up)
        f = np.cross(d, up)
        f = f if f[2] > 0 else -f
        r0 = width(t) / (2 * math.pi)
        a = u / r0
        r = max(r0, (np.interp(T, S, rad) + 0.010) * ss(0.12, 0.2, T))
        q = c + up * (r * math.cos(a) + 0.018 * (1 - ss(0.05, 0.2, T))) + f * (r * math.sin(a))
        return (q[0] * s, q[1], q[2])

    return place


def body_block(W, HPS, len_f, neck=0.088, nf=0.10, nb=0.024, sh=0.235, slope=0.045, ah=0.27, hem=None, place=None):
    hem = hem or W
    o = []
    for nm, nd in (("front", nf), ("back", nb)):
        neckr = bez((0, -nd), (neck * 0.62, -nd), (neck, -nd * 0.45), (neck, 0))
        arm = bez((sh, -slope), (sh - 0.018, -slope - ah * 0.45), (sh - 0.012, -ah + 0.012), (W, -ah))
        shd = line((neck, 0), (sh, -slope))
        side = line((W, -ah), (hem, -len_f))
        m = lambda p: (np.asarray(p) * (-1, 1))[::-1]
        o.append(
            Piece(
                nm,
                [
                    ("neckR", neckr),
                    ("shR", shd),
                    ("armR", arm),
                    ("sideR", side),
                    ("hem", line((hem, -len_f), (-hem, -len_f))),
                    ("sideL", m(side)),
                    ("armL", m(arm)),
                    ("shL", m(shd)),
                    ("neckL", m(neckr)),
                ],
                place(1 if nm == "front" else -1),
            )
        )
    return o


BODY_SEAMS = [
    ("front", "shR", "back", "shR", False),
    ("front", "shL", "back", "shL", False),
    ("front", "sideR", "back", "sideR", False),
    ("front", "sideL", "back", "sideL", False),
]


def sleeve(name, s, arm_len, cap, L, cuff, ease=1.02, phi=55, bend=0):
    """Cap sewn to front+back armholes (arm_len each). v = distance from shoulder point (positive down)."""
    lo, hi = 0.05, 0.5
    f = lambda bw, k=1: np.stack([(t := np.linspace(0, 1, 60)) * bw * k, cap * (1 - np.cos(t * math.pi)) / 2], 1)
    for _ in range(40):
        bw = (lo + hi) / 2
        lo, hi = (bw, hi) if length(f(bw)) < arm_len * ease else (lo, bw)
    w = lambda t: 2 * np.interp(t, [0, cap, L], [bw * 1.0, bw, cuff])
    R, Lc = f(bw), f(bw, -1)
    # +u is the front of the body for both arms.
    return Piece(
        name,
        [
            ("capF", R),
            ("underF", line((bw, cap), (cuff, L))),
            ("cuff", line((cuff, L), (-cuff, L))),
            ("underB", line((-cuff, L), (-bw, cap))),
            ("capB", Lc[::-1]),
        ],
        arm_place(s, phi, width=w),
    ), bw


def sleeve_seams(n, side):
    return [
        (n, "capF", "front", "arm" + side, side == "L"),
        (n, "capB", "back", "arm" + side, side == "R"),
        (n, "underF", n, "underB", True),
    ]


def band(name, w, h, place, segs=1):
    return Piece(
        name,
        [
            ("top", line((-w, 0), (w, 0))),
            ("endR", line((w, 0), (w, -h))),
            ("bot", line((w, -h), (-w, -h))),
            ("endL", line((-w, -h), (-w, 0))),
        ],
        place,
    )


HOLD = [("back", "neckR", 0, 1), ("back", "neckL", 0, 1)]
HOLD2 = HOLD + [("frontR", "sh", 0, 1), ("frontL", "sh", 0, 1)]


def tee():
    W, HPS, ln = 0.285, 1.495, 0.70
    P = torso(W, HPS)
    b = body_block(W, HPS, ln, place=P)
    al = length(b[0].edge("armR"))
    out, seams = b, list(BODY_SEAMS)
    for n, s, sd in (("slR", 1, "R"), ("slL", -1, "L")):
        p, bw = sleeve(n, s, al, 0.115, 0.27, 0.172)
        out.append(p)
        seams += sleeve_seams(n, sd)
    return dict(
        pieces=out,
        seams=seams,
        hold=HOLD,
        after=lambda r, L: neckband(r, L, 0.020),
        under=(1.06, 0.004),
        cloth=dict(density=0.20, stretch=300, shear=25, bend=1.5e-6),
    )


# ---------- heavier tops ----------
def crew(
    W,
    HPS,
    ln,
    sleeve_len,
    cuffw,
    cap=0.10,
    ribs=True,
    neck=0.095,
    nf=0.095,
    sh=0.255,
    ah=0.285,
    cuff=0.07,
    hem=0.075,
    collar=0.022,
    bend=6,
    gather=0.80,
    cg=0.75,
    name=None,
    cl=None,
    rib=0,
):
    """Sweatshirt: body, sleeves, ribbed neck, cuffs and hem."""
    P = torso(W, HPS, a=0.215)
    b = body_block(W, HPS, ln, neck=neck, nf=nf, sh=sh, ah=ah, place=P)
    al = length(b[0].edge("armR"))
    out, seams = b, list(BODY_SEAMS)
    for n, s, sd in (("slR", 1, "R"), ("slL", -1, "L")):
        p, bw = sleeve(n, s, al, cap, sleeve_len, cuffw)
        out.append(p)
        seams += sleeve_seams(n, sd)
        cw = cuffw * cg
        ap = arm_place(s, start=sleeve_len + 0.004, width=lambda t: 2 * cuffw)
        c = band("cuff" + sd, cw, cuff, lambda u, v, ap=ap: ap(u * cuffw / cw, -v))
        out.append(c)
        seams += [(c.name, "top", n, "cuff", True), (c.name, "endR", c.name, "endL", True)]
    e = ellipse(W, 0.215)
    hw = W * gather
    for side, nm, ref in ((1, "ribF", "front"), (-1, "ribB", "back")):

        def pl(u, v, side=side):
            x, z = e(u / gather)
            return (x, HPS - ln - 0.004 + v + 0.012, -0.012 + side * (z + 0.004))

        out.append(band(nm, hw, hem, pl))
        seams.append((nm, "top", ref, "hem", True))
    seams += [("ribF", "endR", "ribB", "endR", False), ("ribF", "endL", "ribB", "endL", False)]
    if collar:
        for side, nm, ref in ((1, "nkF", "front"), (-1, "nkB", "back")):
            half = length(b[0 if side > 0 else 1].edge("neckR"))
            g = 0.88
            r = 0.085

            def pn(u, v, side=side, half=half):
                a = u / (half * g) * math.pi / 2
                return (
                    math.sin(a) * r,
                    HPS + 0.012 - (0.075 if side > 0 else 0.015) * math.cos(a) + (v + collar),
                    -0.012 + side * math.cos(a) * r,
                )

            q = Piece(
                nm,
                [
                    ("top", line((-half * g, 0), (half * g, 0))),
                    ("endR", line((half * g, 0), (half * g, -collar))),
                    ("botR", line((half * g, -collar), (0, -collar))),
                    ("botL", line((0, -collar), (-half * g, -collar))),
                    ("endL", line((-half * g, -collar), (-half * g, 0))),
                ],
                pn,
            )
            out.append(q)
            seams += [(nm, "botR", ref, "neckR", True), (nm, "botL", ref, "neckL", True)]
        seams += [("nkF", "endR", "nkB", "endR", False), ("nkF", "endL", "nkB", "endL", False)]
    return dict(
        pieces=out,
        seams=seams,
        after=(lambda r, L: neckband(r, L, rib)) if rib else None,
        hold=HOLD,
        under=(1.06, 0.004),
        cloth=dict(dict(density=0.42, stretch=300, shear=25, bend=1.2e-5, thick=0.003), **(cl or {})),
    )


def knit():
    return crew(0.295, 1.50, 0.62, 0.430, 0.128, neck=0.090, nf=0.090, collar=0, rib=0.024, bend=5)


def sweat():
    return crew(0.310, 1.505, 0.62, 0.436, 0.130, collar=0, neck=0.10, nf=0.10, bend=5)


# ---------- legs ----------
def trouser(W=0.245, hemw=0.165, L=1.04, top=1.055, rise=0.272, wb=0.04, bend=2.5, hipx=0.172, pleat=0.0, cl=None):
    """Two fronts, two backs, waistband. W = half hip width of one quarter panel pair."""
    out, seams = [], []
    waist = 0.186 + pleat
    crotch = {"F": 0.045, "B": 0.085}
    for s, sd in ((1, "R"), (-1, "L")):
        for side, nm in ((1, "F"), (-1, "B")):
            cx = crotch[nm]
            q = W
            gc = (q - 0.065) / 2
            out_e = bez((waist, 0), (waist + 0.030, -0.06), (q - 0.002, -0.11), (q, -0.19))
            out2 = line((q, -0.19), (gc + hemw, -L))
            inn = bez((gc - hemw, -L), (gc - hemw + 0.004, -L * 0.62), (-cx - 0.03, -rise - 0.2), (-cx, -rise))
            cr = bez((-cx, -rise), (-cx * 0.35, -rise + 0.006), (0.0, -rise + 0.05), (0.0, -rise * 0.45))
            cu = line((0, -rise * 0.45), (0, 0))
            outer = np.concatenate([out_e, out2[1:]])

            def pl(u, v, side=side, s=s, q=q, cx=cx, hemw=hemw, gc=gc):
                y = top + v
                k = ss(-0.12, -0.34, v)
                wl = np.interp(-v, [0, 0.3, L], [waist, q, gc + hemw])
                # Above the crotch: wrap the hips. Below: a tube round each leg.
                a1 = np.clip(u / wl, -0.4, 1) * math.pi / 2
                hx = 0.192 - 0.052 * ss(-0.12, 0, v)
                x1, z1 = math.sin(a1) * hx, math.cos(a1) * 0.145
                lo = np.interp(-v, [rise, L], [-cx, gc - hemw])
                t = np.clip((u - lo) / (wl - lo), 0, 1) * math.pi
                r = (wl - lo) / math.pi
                x2, z2 = 0.095 + 0.012 * ss(-0.4, -1, v) - math.cos(t) * max(r, 0.08), math.sin(t) * max(r * 0.95, 0.09)
                return (s * (x1 * (1 - k) + x2 * k), y, side * (z1 * (1 - k) + z2 * k) - 0.006)

            out.append(
                Piece(
                    nm + sd,
                    [
                        ("waist", line((0, 0), (waist, 0))),
                        ("outer", outer),
                        ("hem", line((gc + hemw, -L), (gc - hemw, -L))),
                        ("inner", inn),
                        ("cr", np.concatenate([cr, cu[1:]])),
                    ],
                    pl,
                )
            )
        seams += [("F" + sd, "outer", "B" + sd, "outer", False), ("F" + sd, "inner", "B" + sd, "inner", False)]
    seams += [("FR", "cr", "FL", "cr", False), ("BR", "cr", "BL", "cr", False)]
    ww = 0.131
    for side, nm, r in ((1, "wbF", "F"), (-1, "wbB", "B")):

        def pw(u, v, side=side):
            a = u / (2 * 0.118 * 1.0) * math.pi
            a = u / waist * math.pi / 2
            return (math.sin(a) * ww, top + 0.004 + wb + v, side * math.cos(a) * 0.102 - 0.006)

        w = waist
        out.append(
            Piece(
                nm,
                [
                    ("top", line((-w / 1.0, 0), (w, 0))),
                    ("endR", line((w, 0), (w, -wb))),
                    ("botR", line((w, -wb), (0, -wb))),
                    ("botL", line((0, -wb), (-w, -wb))),
                    ("endL", line((-w, -wb), (-w, 0))),
                ],
                lambda u, v, pw=pw: pw(u, v),
            )
        )
        seams += [(nm, "botR", r + "R", "waist", True), (nm, "botL", r + "L", "waist", False)]
    seams += [("wbF", "endR", "wbB", "endR", False), ("wbF", "endL", "wbB", "endL", False)]
    return dict(
        pieces=out,
        seams=seams,
        after=crease,
        hold=[("wbF", "top", 0, 1), ("wbB", "top", 0, 1)],
        raise_deg=0,
        extra=("shoes",),
        settle=(35, 60),
        cloth=dict(dict(density=0.30, stretch=500, shear=30, bend=6e-6, thick=0.003), **(cl or {})),
    )


def wide():
    return trouser(W=0.243, hemw=0.150, L=0.965)


def straight():
    return trouser(W=0.237, hemw=0.112, L=0.955)


def dress():
    """Sleeveless, close through the body, cut wide from the hip: front and back with waist shaping."""
    global FEM
    FEM = True
    HPS = 1.488
    P = torso(0.235, HPS, a=0.185, top=1.345)
    out = []
    for nm, nd in (("front", 0.15), ("back", 0.05)):
        neck = bez((0, -nd), (0.055, -nd), (0.088, -nd * 0.5), (0.094, 0))
        shd = line((0.094, 0), (0.150, -0.030))
        arm = bez((0.150, -0.030), (0.142, -0.13), (0.150, -0.225), (0.222, -0.235))
        side = np.concatenate(
            [
                bez((0.222, -0.235), (0.212, -0.33), (0.190, -0.38), (0.194, -0.44)),
                bez((0.194, -0.44), (0.205, -0.55), (0.262, -0.68), (0.40, -1.17))[1:],
            ]
        )
        hem = bez((0.40, -1.17), (0.30, -1.200), (0.14, -1.222), (0, -1.222))
        m = lambda p: (np.asarray(p) * (-1, 1))[::-1]
        pl = P(1 if nm == "front" else -1)

        def place(u, v, pl=pl):
            w = np.interp(-v, [0.235, 0.44, 0.68, 1.23], [0.235, 0.235, 0.27, 0.41])
            x, y, z = pl(np.clip(u / w, -1, 1) * 0.235, v)
            k = 1 + 0.75 * ss(-0.5, -1.2, v)
            return (x * k, y, -0.012 + (z + 0.012) * k)

        out.append(
            Piece(
                nm,
                [
                    ("neckR", neck),
                    ("shR", shd),
                    ("armR", arm),
                    ("sideR", side),
                    ("hemR", hem),
                    ("hemL", m(hem)),
                    ("sideL", m(side)),
                    ("armL", m(arm)),
                    ("shL", m(shd)),
                    ("neckL", m(neck)),
                ],
                place,
            )
        )
    return dict(
        pieces=out,
        seams=list(BODY_SEAMS),
        body="mannequin_f",
        hold=[("back", "shR", 0, 1), ("back", "shL", 0, 1), ("front", "shR", 0, 1), ("front", "shL", 0, 1)],
        raise_deg=0,
        pinw=1.0,
        snap=1,
        settle=(35, 60),
        cloth=dict(density=0.22, stretch=300, shear=15, bend=1.2e-6, thick=0.002),
    )


# ---------- open-front pieces: shirt, coat, puffer ----------
def open_front(W, HPS, ln, neck, nf, nb, sh, slope, ah, ext, hem=None, a=0.215, back_vent=0, lapel=None):
    """Back in one piece, two fronts that overlap by 2*ext at the centre. The wearer's left (x<0... store x>0 is the figure's left) lies on top."""
    P = torso(W, HPS, a=a)
    b = body_block(W, HPS, ln, neck=neck, nf=nf, nb=nb, sh=sh, slope=slope, ah=ah, hem=hem, place=P)
    back = b[1]
    f = dict(b[0].outline)
    out = [back]
    hw = hem or W
    pf = P(1)

    def widen(pl):
        def g(u, v):
            k = 1 + (hw / W - 1) * ss(-ah, -ln, v)
            x, y, z = pl(np.clip(u / k, -W, W), v)
            return (x * k, y, -0.012 + (z + 0.012) * k)

        return g

    back.place = widen(P(-1))
    for s, sd in ((1, "R"), (-1, "L")):
        o = [
            ("neck" + sd, f["neckR"]),
            ("sh", f["shR"]),
            ("arm", f["armR"]),
            ("side", f["sideR"]),
            ("hem", line((hw, -ln), (-ext, -ln))),
            ("cf", line((-ext, -ln), (-ext, -nf))),
            ("ext", line((-ext, -nf), (0, -nf))),
        ]
        o[0] = ("neck", f["neckR"])
        lift = (0.034 if ext > 0.03 else 0.012) if s > 0 else 0.0

        def pl(u, v, s=s, lift=lift, g=widen(pf)):
            x, y, z = g(max(u, -W), v)
            return (x * s, y, z + lift * (1 - ss(0.02, 0.12, u)))

        out.append(Piece("front" + sd, o, pl))
    seams = []
    for sd in "RL":
        seams += [
            ("front" + sd, "sh", "back", "sh" + sd, sd == "L"),
            ("front" + sd, "side", "back", "side" + sd, sd == "L"),
        ]
    return out, seams, f


def set_sleeves(out, seams, al, cap, sl, cw, names=("R", "L"), cuff=None, cg=0.6, phi=55):
    for s, sd in ((1, "R"), (-1, "L")):
        n = "sl" + sd
        p, bw = sleeve(n, s, al, cap, sl, cw, phi=phi)
        out.append(p)
        seams += [
            (n, "capF", "front" + sd, "arm", False),
            (n, "capB", "back", "arm" + sd, sd == "R"),
            (n, "underF", n, "underB", True),
        ]
        if cuff:
            w = cw * cg
            ap = arm_place(s, phi, start=sl + 0.004, width=lambda t: 2 * cw)
            c = band("cuff" + sd, w, cuff, lambda u, v, ap=ap, w=w: ap(u * cw / w, -v))
            out.append(c)
            seams += [(c.name, "top", n, "cuff", True), (c.name, "endR", c.name, "endL", True)]


def neck_curve(nf, r=0.082, y0=1.51, zc=-0.012, dip=None):
    """Centre front -> round the neck -> centre front, as position by angle a in [-pi, pi], 0 = centre back."""
    dip = dip or nf * 0.80
    return lambda a, out=0.0: (
        math.sin(a) * (r + out),
        y0 - dip * ss(0.35 * math.pi, math.pi, abs(a)),
        zc - math.cos(a) * (r + out),
    )


def collar(out, seams, f, back, ext, stand, fall, point, spread, nf, r, y0, dip=None, gap=0.0):
    """Two-piece collar: a stand sewn to the neckline and a fall folded over it."""
    nfL, nbL = length(f["neckR"]), length(dict(back.outline)["neckR"])
    T = nfL + nbL
    N = neck_curve(nf, r, y0, dip=dip)
    an = lambda u: np.clip(u / T, -1.12, 1.12) * math.pi

    def ps(u, v, k=0.0):
        a = an(u)
        x, y, z = N(np.clip(a, -math.pi, math.pi), k)
        if abs(a) > math.pi:
            x += (abs(a) - math.pi) * r * (-1 if a > 0 else 1) * 1.0
            z += 0.006 * (1 if a > 0 else -1)
        return x, y + v, z

    e = ext
    o = [
        ("nR", line((T, 0), (nbL, 0))),
        ("nbR", line((nbL, 0), (0, 0))),
        ("nbL", line((0, 0), (-nbL, 0))),
        ("nL", line((-nbL, 0), (-T, 0))),
        ("eL", line((-T, 0), (-T - e, 0.004), (-T - e, stand * 0.7), (-T, stand))),
        ("t", line((-T, stand), (T, stand))),
        ("eR", line((T, stand), (T + e, stand * 0.7), (T + e, 0.004), (T, 0))),
    ]
    out.append(Piece("stand", o[::1], ps))
    seams += [
        ("stand", "nR", "frontR", "neck", False),
        ("stand", "nbR", "back", "neckR", True),
        ("stand", "nbL", "back", "neckL", True),
        ("stand", "nL", "frontL", "neck", True),
    ]
    # The fall: v = 0 on the fold, positive outwards and down.
    c = lambda s: line((s * (T - gap), 0), (s * (T - gap + spread), point))
    outer = np.concatenate(
        [
            bez((T - gap + spread, point), (T * 0.72, fall + 0.012), (T * 0.4, fall), (0, fall)),
            bez((0, fall), (-T * 0.4, fall), (-T * 0.72, fall + 0.012), (-T + gap - spread, point))[1:],
        ]
    )

    def pf(u, v):
        x, y, z = ps(np.clip(u, -T, T), stand, 0.004)
        a = np.clip(an(u), -math.pi, math.pi)
        w = 0.010 + v * 0.55
        h = 0.004 * math.sin(min(1, v / 0.012) * math.pi) - max(0, v - 0.006) * 0.80
        d = 1 - 0.55 * ss(0.8 * math.pi, math.pi, abs(a))
        ex = math.sin(a) * w * d
        ez = -math.cos(a) * w
        return (
            x + ex + (0.018 * v / point) * (1 if u > 0 else -1) * ss(0.7 * math.pi, math.pi, abs(a)),
            y + h,
            z + ez + 0.002,
        )

    out.append(
        Piece(
            "fall", [("t", line((-T + gap, 0), (T - gap, 0))), ("cR", c(1)), ("outer", outer), ("cL", c(-1)[::-1])], pf
        )
    )
    seams.append(("fall", "t", "stand", "t", False))


from mathutils.bvhtree import BVHTree
from mathutils import Vector
from sew import second, welded, boundary, grid, append


def rim(P, F, near, tol=0.0):
    """The open edge closest to a point, as an ordered closed loop of positions and vertex numbers."""
    L = [l for l in boundary(F) if len(l) > 12]
    l = min(L, key=lambda l: np.linalg.norm(P[l] - near, axis=1).min())
    return P[l], l


def body_solid():
    V, F = load_obj(f"{HERE}/assets/{'mannequin_f' if FEM else 'mannequin'}.obj")
    H, G = load_obj(f"{HERE}/assets/head_m.obj")
    return [(V, F), (H, G)]


def fold_line(P, F, r, label_y):
    """Neckline from centre front (x>0 side) round the back to centre front (x<0), smoothed and evenly spaced."""
    p, l = rim(P, F, np.array([0, 1.52, -0.09]))
    up = p[:, 1] > label_y
    i = int(np.argmax(p[:-1, 2])) if up.all() else int(np.argmin(up[:-1]))
    p = np.roll(p[:-1], -i, 0)
    p = np.concatenate([p, p[:1]]) if up.all() else p
    up = p[:, 1] > label_y
    k = np.where(up)[0]
    q = p[k[0] : k[-1] + 1]
    return q if q[len(q) // 4, 0] > 0 else q[::-1]


def resample3(p, n):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    t = np.linspace(0, s[-1], n + 1)
    return np.stack([np.interp(t, s, p[:, k]) for k in range(3)], 1), s[-1]


def smooth3(p, n=6):
    for _ in range(n):
        q = p.copy()
        q[1:-1] = p[1:-1] * 0.5 + (p[:-2] + p[2:]) * 0.25
        p = q
    return p


def neckband(r, L, h=0.022, lean=0.45, name="neckband"):
    """Ribbed neckband: continues the cloth inwards and up from the raw neckline."""
    L = 0.020  # trims are laid out coarsely and smoothed later
    P, F, ok = welded(r)
    F = F[ok]
    q = fold_line(P, F, r, 1.25)
    q, T = resample3(q, int(np.ceil(0.55 / (L * 0.5))))
    q = q[:-1]
    n = len(q)
    for _ in range(6):
        q = q * 0.5 + (np.roll(q, 1, 0) + np.roll(q, -1, 0)) * 0.25
    body = BVHTree.FromPolygons([tuple(x) for x in body_solid()[0][0]], [tuple(f) for f in body_solid()[0][1]])
    c = q.mean(0)
    I = c - q
    I[:, 1] = 0
    I /= np.linalg.norm(I, axis=1)[:, None]
    m = max(3, round(h / (L * 0.4)))
    A = np.zeros((n + 1, m + 1, 3))
    UV = np.zeros((n + 1, m + 1, 2))
    for i in range(n + 1):
        for j in range(m + 1):
            k = j / m
            y = q[i % n] + I[i % n] * h * k * lean + [0, h * k * 0.9, 0]
            z, nn, _, d = body.find_nearest(Vector(y))
            e = (Vector(y) - z).dot(nn)
            if e < 0.004:
                y = np.array(z + nn * 0.004)
            A[i, j] = y
            UV[i, j] = (i / n * T, h * k)
    return append(r, A.reshape(-1, 3), grid(n, m), UV.reshape(-1, 2), name, ring=n * (m + 1))


def turn_down(r, L, width, stand, label_y, name="collar", gap=0.0035, trim=None, fine=0.020, cross=False):
    """Collar and lapels. The stand rises from the neckline; the fall is laid down from the fold in small steps, sliding over the garment where it touches."""
    L = fine
    P, F, ok = welded(r)
    F = F[ok]
    q = fold_line(P, F, r, label_y)
    if cross:
        k = int(np.argmin(q[:, 2]))
        past = [i for i in range(k, len(q)) if q[i, 0] > 0.004]
        q = q[: past[0]] if past else q  # the under side ends where the fronts cross
    if trim is not None:
        k = int(np.argmin(q[:, 2]))
        a = max([i for i in range(k // 3) if q[i, 0] < trim] + [-1]) + 1
        b = min([i for i in range(len(q) - (len(q) - k) // 3, len(q)) if q[i, 0] > -trim] + [len(q)])
        q = q[a:b]
    q = smooth3(q)
    l = L * 0.55
    n = int(np.ceil(np.linalg.norm(np.diff(q, axis=0), axis=1).sum() / l))
    q, T = resample3(q, n)
    q = smooth3(q, 10)
    t = np.linspace(0, 1, n + 1)
    tree = BVHTree.FromPolygons([tuple(x) for x in P], [tuple(f) for f in F])
    c = np.array([0, 0, -0.012])
    O = q - c
    O[:, 1] = 0
    O /= np.linalg.norm(O, axis=1)[:, None]
    tan = np.gradient(q, axis=0)
    tan /= np.linalg.norm(tan, axis=1)[:, None]
    nor = np.array([tree.find_nearest(Vector(x))[1] for x in q])
    nor *= np.sign((nor * (P[F].mean((0, 1)) * 0 + O + [0, 0.3, 0])).sum(1))[:, None]
    nor = smooth3(nor, 20)
    D = np.cross(tan, nor)
    side = O * [1, 0, 0.3] + [0, -0.6, 0]
    D *= np.sign((D * side).sum(1))[:, None]
    D = smooth3(D, 20)
    D /= np.linalg.norm(D, axis=1)[:, None]
    k_ = 1 - ss(0.35, 0.62, np.abs(t - 0.5) * 2)
    D[:, 1] -= 1.6 * k_
    D = smooth3(D, 6)
    D /= np.linalg.norm(D, axis=1)[:, None]  # behind the neck the fall hangs
    st = np.array([stand(x) for x in t])
    w = np.array([width(x) for x in t])
    ns = max(2, round(st.max() / l))
    nw = max(5, round(w.max() / l))
    A = np.zeros((n + 1, ns + 1 + nw, 3))
    UV = np.zeros((n + 1, ns + 1 + nw, 2))
    for i in range(n + 1):
        for a in range(ns + 1):
            k = a / ns
            A[i, a] = q[i] + [0, st[i] * k, 0] - O[i] * 0.004 * k * min(1, st[i] / 0.02)
            UV[i, a] = (t[i] * T, -st[i] * (1 - k))
        x = A[i, ns] + O[i] * 0.004 + nor[i] * 0.002
        h = w[i] / nw
        for a in range(1, nw + 1):
            y = x + D[i] * h
            z, m, _, d = tree.find_nearest(Vector(y))
            m = np.array(m)
            m = m * (1 if m @ nor[i] > 0 else -1)
            z = np.array(z)
            s = (y - z) @ m
            if d < 0.03 and s < gap:
                y = z + m * gap
                e = y - x
                y = x + e / (np.linalg.norm(e) + 1e-9) * h
            A[i, ns + a] = x = y
            UV[i, ns + a] = (t[i] * T, w[i] * a / nw)
    for _ in range(3):
        B_ = A.copy()
        B_[1:-1] = A[1:-1] * 0.5 + (A[:-2] + A[2:]) * 0.25
        A = B_
    return append(r, A.reshape(-1, 3), grid(n, ns + nw), UV.reshape(-1, 2), name)


def shirt(W=0.300, ln=0.76, bend=2.2, cl=None, cw=0.125, sl=0.455):
    HPS, nf = 1.505, 0.075
    out, seams, f = open_front(W, HPS, ln, 0.080, nf, 0.018, 0.245, 0.045, 0.275, 0.017)
    set_sleeves(out, seams, length(f["armR"]), 0.105, sl, cw, cuff=0.062, cg=0.82)
    t = [("frontR", (0.0, -nf - 0.012 - i * 0.088), "frontL", (0.0, -nf - 0.012 - i * 0.088)) for i in range(8)]
    t = [
        ("frontR", (x, -nf - 0.008 - i * 0.03), "frontL", (-x, -nf - 0.008 - i * 0.03))
        for i in range(23)
        for x in (0.0, 0.017, -0.017)
    ]
    collar(out, seams, f, out[0], 0.017, 0.030, 0.046, 0.074, 0.012, nf, 0.082, 1.505)
    for p in out[-2:]:
        p.thick = 14

    def after(r, L):
        return turn_down(
            r,
            L,
            lambda t: 0.052 + 0.030 * ss(0.32, 0.5, abs(t - 0.5)),
            lambda t: 0.030 - 0.010 * ss(0.3, 0.5, abs(t - 0.5)),
            1.425,
            trim=0.003,
        )

    return dict(
        pieces=out,
        seams=seams,
        tacks=t,
        hold=HOLD,
        free=[("stand", "fall")],
        under=(1.06, 0.004),
        cloth=dict(dict(density=0.22, stretch=500, shear=30, bend=5e-6), **(cl or {})),
    )


def coat():
    """Overcoat, below the knee: deep V with notched lapels, buttoned from the waist."""
    HPS, nf, ln, ext = 1.522, 0.36, 1.06, 0.05
    out, seams, f = open_front(0.312, HPS, ln, 0.092, nf, 0.022, 0.240, 0.040, 0.290, ext, hem=0.345, a=0.235)
    for p in out[1:]:
        o = dict(p.outline)
        v = bez((-ext, -nf), (0.012, -nf * 0.70), (0.066, -nf * 0.24), (0.092, 0))
        p.outline = [
            ("neck", v),
            ("sh", o["sh"]),
            ("arm", o["arm"]),
            ("side", o["side"]),
            ("hem", o["hem"]),
            ("cf", line((-ext, -ln), (-ext, -nf))),
        ]
        if p.name == "frontL":
            v = bez((0.0, -nf + 0.03), (0.030, -nf * 0.66), (0.066, -nf * 0.24), (0.092, 0))
            p.outline[0] = ("neck", v)
            p.outline[-1] = ("cf", line((-ext, -ln), (-ext, -nf - 0.10), (-0.030, -nf - 0.03), (0.0, -nf + 0.03)))
    set_sleeves(out, seams, length(f["armR"]), 0.135, 0.570, 0.140)
    t = [
        ("frontR", (x, -nf - 0.02 - i * 0.04), "frontL", (-x, -nf - 0.02 - i * 0.04))
        for i in range(12)
        for x in (0.0, 0.05, -0.05)
    ]

    def width(t):
        a = abs(t - 0.5) * 2  # 0 centre back .. 1 bottom of the lapel; the under side stops where the fronts cross
        end = 1.0 if t < 0.5 else 0.97
        fall = 0.070 + 0.012 * ss(0.25, 0.5, a)
        lap = 0.104 * max(0, min(1, (end - a) / (end - 0.56))) ** 0.8
        notch = 0.052 * max(0, 1 - abs(a - 0.535) / 0.022)
        return max(0.004, (fall if a < 0.535 else lap * 1.02) - notch)

    def after(r, L):
        return turn_down(
            r,
            L,
            width,
            lambda t: 0.034 * ss(0.62, 0.30, abs(t - 0.5) * 2) + 0.003,
            1.522 - nf - 0.004,
            name="lapel",
            gap=0.006,
            fine=0.014,
            cross=True,
        )

    return dict(
        pieces=out,
        seams=seams,
        tacks=t,
        hold=HOLD2,
        settle=(45, 60),
        after=after,
        under=(1.10, 0.004),
        cloth=dict(density=0.48, stretch=600, shear=45, bend=4e-5, thick=0.010),
    )


def hoodie():
    g = sweat()
    FR, BK = (dict(p.outline) for p in g["pieces"][:2])
    nF, nB = length(FR["neckR"]), length(BK["neckR"])
    T = nF + nB
    # Two-panel hood sewn into the neckline, first held out behind the head, then dropped.
    H = 0.355
    top = np.concatenate(
        [
            bez((T, 0), (T + 0.020, 0.10), (T + 0.016, 0.20), (T - 0.012, 0.27)),
            bez((T - 0.012, 0.27), (T - 0.045, 0.345), (T - 0.09, H), (T - 0.135, H))[1:],
            bez((T - 0.135, H), (0.09, H), (0.06, H - 0.004), (0.022, H - 0.010))[1:],
        ]
    )
    face = bez((0.022, H - 0.010), (0.016, 0.24), (0.0, 0.10), (0, 0))
    N = neck_curve(0.10, 0.095, 1.515)
    for s, sd in ((1, "R"), (-1, "L")):

        def pl(u, v, s=s):
            a = min(u / T, 1.0) * math.pi
            x0, y0, z0 = N(math.pi - a)
            x0 = abs(x0)
            k = ss(0.0, 0.10, v)
            d = np.min(np.linalg.norm(top - (u, v), axis=1))
            w = 0.115 * min(1, (d + 0.004) / 0.09) ** 0.5
            z1 = 0.075 - u * 0.95
            th = math.radians(76) * k
            q = v
            x = x0 * (1 - k) + w * k
            return (
                s * max(x, 0.003),
                y0 * (1 - k) + 1.52 * k + q * math.cos(th) + (z1 + 0.10) * math.sin(th) * 0.45 * k,
                (z0 * (1 - k) + (z1 * (1 - 0.35 * k) - 0.02) * k) - q * math.sin(th),
            )

        g["pieces"].append(
            Piece(
                "hood" + sd,
                [("nF", line((0, 0), (nF, 0))), ("nB", line((nF, 0), (T, 0))), ("top", top), ("hemf", face)],
                pl,
                thick=4,
            )
        )
        g["seams"] += [
            ("hood" + sd, "nF", "front", "neck" + sd, sd == "L"),
            ("hood" + sd, "nB", "back", "neck" + sd, sd == "R"),
        ]
    g["seams"].append(("hoodR", "top", "hoodL", "top", False))
    g["forms"] = [(0, 1.492, -0.150, 0.092, 0.040, 0.050)]
    g["cloth"]["damp"] = 5
    return g

    def after(r, L):
        L = 0.020
        P, F, ok = welded(r)
        F = F[ok]
        q = fold_line(P, F, r, 1.30)
        q, T = resample3(smooth3(q), n := int(np.ceil(0.62 / (L * 0.75))))
        q = smooth3(q, 8)
        mir = np.array([-1.0, 1, 1])
        q = (q + q[::-1] * mir) / 2
        t = np.linspace(0, 1, n + 1)
        c = np.array([0, 0, -0.02])
        O = q - c
        O[:, 1] = 0
        O /= np.linalg.norm(O, axis=1)[:, None]
        V, UV = [], []
        nv = int(np.ceil(0.62 / (L * 0.85)))
        for i in range(n + 1):
            b = ss(0.52, 1.0, math.sin(t[i] * math.pi))
            front = np.array(
                [
                    (0, 0),
                    (0.003, 0.015),
                    (0.007, 0.030),
                    (0.012, 0.042),
                    (0.018, 0.048),
                    (0.025, 0.046),
                    (0.031, 0.036),
                    (0.036, 0.020),
                    (0.038, 0.004),
                    (0.039, -0.014),
                ]
            )
            bk = np.array(
                [
                    (0, 0),
                    (0.010, 0.014),
                    (0.022, -0.005),
                    (0.028, -0.085),
                    (0.036, -0.185),
                    (0.060, -0.232),
                    (0.092, -0.200),
                    (0.108, -0.115),
                    (0.100, -0.030),
                    (0.082, 0.028),
                ]
            )
            path = front * (1 - b) + bk * b
            p = np.array(path)
            s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
            x = np.linspace(0, s[-1], nv + 1)
            o, h = np.interp(x, s, p[:, 0]), np.interp(x, s, p[:, 1])
            o = np.convolve(np.pad(o, 3, "edge"), np.ones(7) / 7, "valid")
            h = np.convolve(np.pad(h, 3, "edge"), np.ones(7) / 7, "valid")
            o -= o[0]
            h -= h[0]
            for k in range(nv + 1):
                V.append(q[i] + O[i] * (o[k] + 0.004) + np.array([0, h[k], 0]))
                UV.append((t[i] * T, x[k]))
        V, UV = np.array(V), np.array(UV)
        G = grid(n, nv)
        X = V.reshape(n + 1, nv + 1, 3)
        tree = BVHTree.FromPolygons([tuple(x) for x in P], [tuple(f) for f in F])
        for it in range(12):
            Y = X.copy()
            Y[1:-1, 1:-1] = X[1:-1, 1:-1] * 0.5 + (X[:-2, 1:-1] + X[2:, 1:-1] + X[1:-1, :-2] + X[1:-1, 2:]) * 0.125
            X = Y
            for i in range(n + 1):
                for k in range(1, nv + 1):
                    z, m, _, d = tree.find_nearest(Vector(X[i, k]))
                    g_ = 0.005 + 0.012 * (k < nv * 0.8) * (k > nv * 0.45)
                    if m is not None and d < 0.06 and (Vector(X[i, k]) - z).dot(m) < g_:
                        X[i, k] = np.array(z + m * g_)

        def out(X, g):
            for i in range(n + 1):
                for k in range(1, nv + 1):
                    z, m, _, d = tree.find_nearest(Vector(X[i, k]))
                    if m is not None and d < 0.06 and (Vector(X[i, k]) - z).dot(m) < g:
                        X[i, k] = np.array(z + m * g)
            return X

        # Both halves alike, then smoothed and set back outside the body of the hoodie.
        for it in range(5):
            X = (X + X[::-1] * mir) / 2
            Y = X.copy()
            Y[1:-1, 1:-1] = X[1:-1, 1:-1] * 0.5 + (X[:-2, 1:-1] + X[2:, 1:-1] + X[1:-1, :-2] + X[1:-1, 2:]) * 0.125
            X = out(Y, 0.006)
        X = X.reshape(-1, 3)
        return append(r, X, G, UV, "hood")

    g["after"] = after
    return g


def relax(P, F, n):
    """Irons out small folds; open edges only move along themselves."""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    b = np.zeros(len(P), bool)
    for l in boundary(F):
        b[l] = True
    k = ~b[e[:, 0]] | b[e[:, 1]]
    e = np.concatenate([e[k], e[:, ::-1][~b[e[:, 1]] | b[e[:, 0]]]])
    for _ in range(n):
        c = np.bincount(e[:, 0], minlength=len(P))
        m = np.stack([np.bincount(e[:, 0], P[e[:, 1], k], len(P)) for k in range(3)], 1)
        P = np.where(c[:, None] > 0, P * 0.4 + 0.6 * m / np.maximum(c, 1)[:, None], P)
    return P


def crease(r, L):
    """Pressed crease down the middle of each trouser leg."""
    P, F, ok = welded(r)
    N = np.zeros_like(P)
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    [np.add.at(N, F[:, k], fn) for k in range(3)]
    N /= np.linalg.norm(N, axis=1)[:, None] + 1e-9
    nm = r["names"][r["pid"]]
    leg = np.isin(nm, ["FR", "FL", "BR", "BL"])
    u, v = r["UV"].T
    w = np.where(leg, ss(-0.10, -0.30, v) * np.exp(-np.abs(u - 0.095) / 0.011), 0)
    a = np.zeros(len(P))
    np.maximum.at(a, r["weld"], w)
    P = P + N * a[:, None] * 0.007
    return dict(r, P=P[r["weld"]])


def puffer():
    HPS, nf, ln = 1.530, 0.085, 0.66
    out, seams, f = open_front(0.305, HPS, ln, 0.100, nf, 0.02, 0.265, 0.040, 0.300, 0.0, a=0.24)
    set_sleeves(out, seams, length(f["armR"]), 0.115, 0.500, 0.165)
    seams.append(("frontR", "cf", "frontL", "cf", False))
    T = length(f["neckR"]) + length(dict(out[0].outline)["neckR"])
    N = neck_curve(nf, 0.098, 1.545)

    def ps(u, v):
        x, y, z = N(np.clip(u / T, -1, 1) * math.pi, 0.004)
        return x, y + v, z

    nb = length(dict(out[0].outline)["neckR"])
    h = 0.075
    out.append(
        Piece(
            "stand",
            [
                ("nR", line((T, 0), (nb, 0))),
                ("nbR", line((nb, 0), (0, 0))),
                ("nbL", line((0, 0), (-nb, 0))),
                ("nL", line((-nb, 0), (-T, 0))),
                ("eL", line((-T, 0), (-T, h))),
                ("t", line((-T, h), (T, h))),
                ("eR", line((T, h), (T, 0))),
            ],
            ps,
        )
    )
    seams += [
        ("stand", "nR", "frontR", "neck", False),
        ("stand", "nbR", "back", "neckR", True),
        ("stand", "nbL", "back", "neckL", True),
        ("stand", "nL", "frontL", "neck", True),
        ("stand", "eR", "stand", "eL", True),
    ]

    def after(r, L):
        # Quilting: rows are held where they drape while overfilled cloth between them pushes out.
        P, F, ok = welded(r)
        F = F[ok]
        v = np.zeros(len(P))
        P = relax(P, F, 14)
        nm = r["names"][r["pid"]]
        q = r["UV"][:, 1].copy()
        sl = np.char.startswith(nm, "sl")
        st = nm == "stand"
        q = np.where(sl, -q - 0.02, np.where(st, q * 0.95 + 0.004, q))
        v[r["weld"]] = q
        pitch = np.zeros(len(P))
        pitch[r["weld"]] = np.where(st, 0.0375, 0.078)
        x = v / pitch
        d = np.abs(x - np.round(x)) * pitch
        pin = np.where(d < L * 0.36, 0.95, 0.0)
        N_ = np.zeros_like(P)
        fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
        [np.add.at(N_, F[:, k], fn) for k in range(3)]
        N_ /= np.linalg.norm(N_, axis=1)[:, None] + 1e-9
        V = P + N_ * (0.004 + 0.026 * np.sqrt(np.clip(np.sin(np.clip(d / pitch, 0, 0.5) * math.pi), 0, 1)))[:, None]
        X = second(
            V,
            F,
            pin,
            [],
            frames=22,
            bend=2.0,
            mass=0.15,
            thick=0.004,
            selfd=0.004,
            tension=40,
            shear=10,
            shrink=-0.045,
            pressure=2.5,
            gravity=0.5,
            air=3,
        )
        s = dict(r, P=X[r["weld"]], quilt=np.array([1]))
        return s

    return dict(
        pieces=out,
        seams=seams,
        hold=HOLD,
        settle=(45, 55),
        after=after,
        cloth=dict(density=0.30, stretch=500, shear=60, bend=6e-5, thick=0.014),
    )
