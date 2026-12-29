// Room layouts. Pure geometry, no DOM: the light baker (Node) and the site (browser) both build from this
// file in the same order, so baked light always matches. After editing, run `npm run make:light`.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PRODUCTS, ORDER } from './catalog.js';

export const DOOR = { w: 1.12, h: 2.36, depth: 0.32 };
const lin = hex => new T.Color(hex);
const V = (x, y, z) => new T.Vector3(x, y, z);

// ---------- small geometry kit ----------
const xf = (g, p = [0, 0, 0], ry = 0, rx = 0, rz = 0) =>
  g.applyMatrix4(
    new T.Matrix4().compose(V(...p), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), V(1, 1, 1)),
  );
const seg = (l, s) => Math.max(1, Math.ceil(l / s));
const box = (w, h, d, p, ry = 0, s = 0.16) => xf(new T.BoxGeometry(w, h, d, seg(w, s), seg(h, s), seg(d, s)), p, ry);
const cyl = (r, h, p, n = 24, r2 = r, s = 0.2) => xf(new T.CylinderGeometry(r, r2, h, n, seg(h, s)), p);
const tube = (a, b, r, n = 10) => {
  const A = V(...a),
    B = V(...b),
    l = A.distanceTo(B),
    g = new T.CylinderGeometry(r, r, l, n, seg(l, 0.3));
  return g.applyMatrix4(
    new T.Matrix4().compose(
      A.clone().add(B).multiplyScalar(0.5),
      new T.Quaternion().setFromUnitVectors(V(0, 1, 0), B.sub(A).normalize()),
      V(1, 1, 1),
    ),
  );
};
// Rounded puck: plinths, benches.
function puck(r, h, bev, p, n = 120) {
  const pts = [
    [0, 0],
    [r - bev, 0],
  ];
  for (let i = 0; i <= 6; i++) {
    const a = ((i / 6) * Math.PI) / 2;
    pts.push([r - bev + Math.sin(a) * bev, bev - Math.cos(a) * bev]);
  }
  for (let i = 1; i < 4; i++) pts.push([r, bev + ((h - 2 * bev) * i) / 4]);
  for (let i = 0; i <= 6; i++) {
    const a = ((i / 6) * Math.PI) / 2;
    pts.push([r - bev + Math.cos(a) * bev, h - bev + Math.sin(a) * bev]);
  }
  for (let i = 23; i >= 0; i--) pts.push([((r - bev) * i) / 24 + 0.0001, h]);
  return xf(
    new T.LatheGeometry(
      pts.map(q => new T.Vector2(...q)),
      n,
    ),
    p,
  );
}
const pot = (p, r) =>
  xf(
    new T.LatheGeometry(
      [
        [0, 0],
        [r * 0.72, 0],
        [r * 0.8, 0.02],
        [r * 0.93, 0.18],
        [r, 0.36],
        [r * 1.02, 0.45],
        [r, 0.465],
        [r * 0.93, 0.465],
        [r * 0.9, 0.44],
        [r * 0.88, 0.38],
      ].map(q => new T.Vector2(...q)),
      56,
    ),
    p,
  );
const rim = (r0, r1, h, p, n = 120) =>
  xf(
    new T.LatheGeometry(
      [
        [r1, 0],
        [r1, h - 0.012],
        [r1 - 0.012, h],
        [(r0 + r1) / 2, h],
        [r0 + 0.012, h],
        [r0, h - 0.012],
        [r0, -0.02],
      ].map(q => new T.Vector2(...q)),
      n,
    ),
    p,
  );
// Folded knit or shirt: a soft slab whose front edge is a rolled fold.
function folded(w, d, h, seed) {
  const g = new T.BoxGeometry(w, h, d, 14, 4, 12),
    a = g.attributes.position;
  for (let i = 0; i < a.count; i++) {
    let x = (a.getX(i) / w) * 2,
      y = (a.getY(i) / h) * 2,
      z = (a.getZ(i) / d) * 2;
    const e = Math.pow(Math.max(Math.abs(x) ** 7, Math.abs(z) ** 6), 1.4),
      pinch = 1 - 0.75 * e;
    const n = Math.sin(x * 2.3 + seed * 3) * Math.cos(z * 2.9 + seed) * 0.16;
    a.setXYZ(
      i,
      ((x * w) / 2) * (1 - 0.035 * y * y),
      ((y * pinch + (y > 0 ? n * (1 - e) : 0)) * h) / 2,
      ((z * d) / 2) * (1 - 0.045 * y * y),
    );
  }
  g.computeVertexNormals();
  return g;
}

// Average colour of each scan, for the light it bounces.
const SCAN = {
  boulder: '#8d7a66',
  rock: '#8a6f5a',
  lounge: '#6d4a33',
  arm_legs: '#5c4433',
  arm_seat: '#8d877c',
  side: '#6b4c33',
  stool: '#8a6a4a',
  vase_a: '#c9c2b6',
  vase_b: '#8f7f6c',
  vase_c: '#6f6257',
  twigs: '#6e5c48',
  pachira_bark: '#6b5d48',
  pachira_leaf: '#4c6a2c',
  tree_bark: '#6a5c4b',
  tree_leaf: '#5a7030',
  tree_twig: '#6a5a44',
};
class Kit {
  scan(models, name, p, ry = 0, s = 1) {
    const g = models['p_' + name].clone(),
      n = g.attributes.position.count,
      c = lin(SCAN[name]),
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.applyMatrix4(new T.Matrix4().compose(V(...p), new T.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(s, s, s)));
    g.setAttribute('color', new T.BufferAttribute(a, 3));
    (this.groups.static['scan:' + name] ||= []).push(g);
  }
  tree(models, p, ry, s) {
    for (const k of ['tree_bark', 'tree_twig', 'tree_leaf']) this.scan(models, k, p, ry, s);
  }
  potted(models, p, ry, s, color) {
    this.add('stone', color, pot(p, 0.3));
    this.add('paint', '#2b241d', cyl(0.25, 0.02, [p[0], 0.4, p[2]], 32));
    for (const k of ['pachira_bark', 'pachira_leaf']) this.scan(models, k, [p[0], 0.38, p[2]], ry, s);
  }
  constructor() {
    this.groups = { static: {}, doorIn: {}, doorOut: {}, leafIn: {}, leafOut: {} };
    this.group = 'static';
  }
  add(key, color, ...gs) {
    const c = lin(color),
      G = this.groups[this.group];
    for (const g0 of gs) {
      const g = g0.index ? g0 : g0.setIndex([...Array(g0.attributes.position.count).keys()]),
        n = g.attributes.position.count,
        a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      const o = new T.BufferGeometry();
      o.setIndex(g.index);
      o.setAttribute('position', g.attributes.position);
      o.setAttribute('normal', g.attributes.normal);
      o.setAttribute('color', new T.BufferAttribute(a, 3));
      if (key === 'view') o.setAttribute('uv', g.attributes.uv);
      (G[key] ||= []).push(o);
    }
  }
}

// ---------- shells: walls with openings, floor, ceiling ----------
// plan: closed list of [x, z]; edges: { i: [openings] } where an opening is {s,w,y0,y1,arch} centred at s metres along the edge.
function shell(plan, H, openings, ceilingHole) {
  const n = plan.length,
    L = [];
  let per = 0;
  const cx = plan.reduce((a, p) => a + p[0], 0) / n,
    cz = plan.reduce((a, p) => a + p[1], 0) / n;
  for (let i = 0; i < n; i++) {
    const a = plan[i],
      b = plan[(i + 1) % n],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    L.push({ a, b, l, s: per });
    per += l;
  }
  const P = [],
    N = [],
    U = [],
    I = [];
  const edge = i => {
    const { a, b, l } = L[i],
      tx = (b[0] - a[0]) / l,
      tz = (b[1] - a[1]) / l;
    let nx = -tz,
      nz = tx;
    if ((cx - a[0]) * nx + (cz - a[1]) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    return { a, tx, tz, nx, nz, l, at: (s, o = 0) => [a[0] + tx * s + nx * o, a[1] + tz * s + nz * o] };
  };
  // Vertex normals are shared between short (curved) neighbours for smooth rotundas.
  const nor = i => {
      const e = edge(i);
      return [e.nx, e.nz];
    },
    curved = i => L[i].l < 0.7;
  L.forEach((e, i) => {
    const E = edge(i),
      sh = new T.Shape(
        [
          [0, 0],
          [e.l, 0],
          [e.l, H],
          [0, H],
        ].map(q => new T.Vector2(...q)),
      );
    for (const o of openings[i] || []) {
      const h = new T.Path(),
        x0 = o.s - o.w / 2,
        x1 = o.s + o.w / 2,
        y0 = Math.max(o.y0, 0.0005);
      if (o.arch) {
        const r = o.w / 2;
        h.moveTo(x0, y0);
        h.lineTo(x1, y0);
        h.lineTo(x1, o.y1 - r);
        h.absarc(o.s, o.y1 - r, r, 0, Math.PI, false);
        h.lineTo(x0, y0);
      } else {
        h.moveTo(x0, y0);
        h.lineTo(x1, y0);
        h.lineTo(x1, o.y1);
        h.lineTo(x0, o.y1);
        h.lineTo(x0, y0);
      }
      sh.holes.push(h);
    }
    const g = new T.ShapeGeometry(sh, 24),
      q = g.attributes.position,
      base = P.length / 3,
      n0 = nor(i);
    const pn = curved(i) && curved((i + n - 1) % n) ? nor((i + n - 1) % n) : n0,
      nn = curved(i) && curved((i + 1) % n) ? nor((i + 1) % n) : n0;
    for (let k = 0; k < q.count; k++) {
      const s = q.getX(k),
        y = q.getY(k),
        [x, z] = E.at(s),
        t = s / e.l;
      P.push(x, y, z);
      const ax = t < 0.5 ? (n0[0] + pn[0]) / 2 : (n0[0] + nn[0]) / 2,
        az = t < 0.5 ? (n0[1] + pn[1]) / 2 : (n0[1] + nn[1]) / 2,
        m = Math.hypot(ax, az);
      N.push(ax / m, 0, az / m);
      U.push((e.s + s) / per, y / H);
    }
    const flip = new T.Vector3(E.tx, 0, E.tz).cross(V(0, 1, 0)).dot(V(E.nx, 0, E.nz)) < 0;
    for (let k = 0; k < g.index.count; k += 3) {
      const [a, b, c] = [g.index.getX(k), g.index.getX(k + 1), g.index.getX(k + 2)];
      flip ? I.push(base + a, base + c, base + b) : I.push(base + a, base + b, base + c);
    }
  });
  const mk = (p, nn, u, idx) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nn, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(u, 2));
    g.setIndex(idx);
    return g;
  };
  const xs = plan.map(p => p[0]),
    zs = plan.map(p => p[1]),
    b = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  const flat = (y, up, hole) => {
    const s = new T.Shape(plan.map(p => new T.Vector2(p[0], p[1])));
    if (hole) s.holes.push(hole);
    const g = new T.ShapeGeometry(s, 48),
      q = g.attributes.position,
      p = [],
      nn = [],
      u = [],
      idx = [];
    for (let k = 0; k < q.count; k++) {
      p.push(q.getX(k), y, q.getY(k));
      nn.push(0, up, 0);
      u.push((q.getX(k) - b.x0) / (b.x1 - b.x0), (q.getY(k) - b.z0) / (b.z1 - b.z0));
    }
    for (let k = 0; k < g.index.count; k += 3) {
      const [A, B, C] = [0, 1, 2].map(d => g.index.getX(k + d));
      up > 0 ? idx.push(A, C, B) : idx.push(A, B, C);
    }
    return mk(p, nn, u, idx);
  };
  return {
    per,
    H,
    bounds: b,
    edge,
    edges: L,
    walls: mk(P, N, U, I),
    floor: flat(0, 1),
    ceiling: flat(H, -1, ceilingHole),
    // Lightmap texel -> world, used by the baker.
    wallAt(u, v) {
      const s = u * per;
      let i = L.length - 1;
      while (i > 0 && L[i].s > s) i--;
      const E = edge(i),
        [x, z] = E.at(Math.min(s - L[i].s, L[i].l));
      return { p: [x, v * H, z], n: [E.nx, 0, E.nz] };
    },
  };
}

// ---------- doors ----------
function doorway(K, which, frame, colors) {
  // frame: { p:[x,z] centre on the wall line, n:[x,z] inward normal }. Local space: +z points into the room.
  const { w, h, depth } = DOOR,
    ry = Math.atan2(frame.n[0], frame.n[1]),
    place = g => xf(g, [frame.p[0], 0, frame.p[1]], ry),
    j = 0.07;
  K.group = which === 'in' ? 'doorIn' : 'doorOut';
  K.add(
    'paint',
    colors.frame,
    ...[-1, 1].map(s => place(box(0.03, h, depth, [s * (w / 2 - 0.013), h / 2, -depth / 2], 0, 0.12))),
    place(box(w, 0.03, depth, [0, h - 0.013, -depth / 2], 0, 0.12)),
    ...[-1, 1].map(s => place(box(j, h + j, 0.03, [s * (w / 2 + j / 2 - 0.004), (h + j) / 2, 0.012], 0, 0.12))),
    place(box(w + j * 2, j, 0.03, [0, h + j / 2, 0.012], 0, 0.12)),
  );
  K.add('paint', '#4a4744', place(box(w, 0.012, depth + 0.02, [0, 0.0, -depth / 2], 0, 0.1)));
  K.group = which === 'in' ? 'leafIn' : 'leafOut';
  // Leaf is authored around its hinge and positioned by leafMatrix.
  const lw = w - 0.07;
  K.add('paint', colors.leaf, box(lw, h - 0.05, 0.045, [lw / 2, h / 2 - 0.005, 0], 0, 0.09));
  // Two raised panels on each face.
  for (const [y0, y1] of [
    [0.17, 0.84],
    [1.2, h - 0.2],
  ])
    for (const sd of [-1, 1]) {
      const x0 = 0.15,
        x1 = lw - 0.15,
        t = 0.018,
        z = sd * 0.0255;
      K.add(
        'paint',
        colors.leaf,
        ...[y0, y1].map(y => box(x1 - x0 + t, t, 0.012, [(x0 + x1) / 2, y, z], 0, 0.06)),
        ...[x0, x1].map(x => box(t, y1 - y0, 0.012, [x, (y0 + y1) / 2, z], 0, 0.06)),
        box(x1 - x0 - 0.075, y1 - y0 - 0.075, 0.007, [(x0 + x1) / 2, (y0 + y1) / 2, sd * 0.024], 0, 0.06),
      );
    }
  K.add(
    'metal',
    '#8d8a84',
    ...[1, -1].flatMap(s => [
      tube([lw - 0.075, 1.04, 0.02 * s], [lw - 0.075, 1.04, 0.07 * s], 0.011),
      tube([lw - 0.075, 1.04, 0.066 * s], [lw - 0.215, 1.04, 0.066 * s], 0.0105),
      xf(new T.CylinderGeometry(0.027, 0.027, 0.008, 24), [lw - 0.075, 1.04, 0.026 * s], 0, Math.PI / 2),
      xf(new T.CylinderGeometry(0.021, 0.021, 0.008, 20), [lw - 0.075, 0.955, 0.026 * s], 0, Math.PI / 2),
    ]),
  );
  K.group = 'static';
  const base = new T.Matrix4().compose(
    V(frame.p[0], 0, frame.p[1]),
    new T.Quaternion().setFromAxisAngle(V(0, 1, 0), ry),
    V(1, 1, 1),
  );
  return {
    ...frame,
    ry,
    matrix: base,
    leaf: base.clone().multiply(new T.Matrix4().makeTranslation(-lw / 2, 0, -0.035)),
  };
}

// ---------- furniture ----------
function stack(K, x, y, z, ry, cols, seed, w = 0.36, d = 0.28) {
  let h = y;
  cols.forEach((c, i) => {
    const t = 0.05 + 0.012 * Math.sin(seed * 7 + i * 5);
    K.add(
      'cloth',
      c,
      xf(
        folded(w, d, t, seed + i),
        [x + 0.006 * Math.sin(i * 9 + seed), h + t / 2, z + 0.006 * Math.cos(i * 7 + seed)],
        ry + 0.03 * Math.sin(i * 4 + seed),
      ),
    );
    h += t * 0.93;
  });
}
function rail(K, models, x, z, ry, len, items, metal = '#1d1d1f') {
  const top = 1.72,
    m = g => xf(g, [x, 0, z], ry),
    h = len / 2;
  K.add(
    'metal',
    metal,
    ...[
      m(tube([-h, top, 0], [h, top, 0], 0.014, 14)),
      ...[-1, 1].flatMap(s => [
        m(tube([s * h, 0.02, 0], [s * h, top, 0], 0.014, 14)),
        m(tube([s * h, 0.02, -0.24], [s * h, 0.02, 0.24], 0.014, 14)),
      ]),
      m(tube([-h, 0.2, 0], [h, 0.2, 0], 0.01)),
    ],
  );
  items.forEach(([model, color], i) => {
    const px = -h + 0.2 + (len - 0.4) * (items.length > 1 ? i / (items.length - 1) : 0.5),
      tw = Math.PI / 2 + 0.16 * Math.sin(i * 5.3 + 1),
      src = models[model].clone();
    src.deleteAttribute('aRest');
    K.add('cloth', color, m(xf(src, [px, 0.135, 0], tw)));
    const hook = new T.TorusGeometry(0.024, 0.0025, 6, 16, Math.PI * 1.35).rotateZ(-0.5);
    K.add(
      'metal',
      '#9a9a9a',
      m(xf(hook, [px, top + 0.004, 0], tw)),
      m(xf(tube([0, 1.49, 0], [0, 1.585, 0], 0.0028, 6), [px, 0.112, 0], tw)),
    );
  });
}
const track = (K, pts, y, aims) => {
  for (let i = 0; i + 1 < pts.length; i++)
    K.add('metal', '#151515', tube([pts[i][0], y, pts[i][1]], [pts[i + 1][0], y, pts[i + 1][1]], 0.016, 8));
  aims.forEach(({ p, d }) => {
    const D = V(...d).normalize(),
      a = V(...p);
    K.add(
      'metal',
      '#151515',
      tube([p[0], y, p[2]], p, 0.007, 6),
      tube(a.toArray(), a.clone().addScaledVector(D, 0.15).toArray(), 0.034, 18),
    );
  });
};

// ---------- lights ----------
const spot = (p, to, color, I, deg = 24, soft = 0.45) => {
  const d = V(...to)
      .sub(V(...p))
      .normalize(),
    c = lin(color);
  return {
    type: 'spot',
    p,
    d: d.toArray(),
    c: [c.r * I, c.g * I, c.b * I],
    co: Math.cos((deg * Math.PI) / 180),
    ci: Math.cos((deg * (1 - soft) * Math.PI) / 180),
    r: 0.035,
  };
};
const rect = (p, u, v, n, color, I) => {
  const c = lin(color);
  return { type: 'rect', p, u, v, n, c: [c.r * I, c.g * I, c.b * I], A: 4 * Math.hypot(...u) * Math.hypot(...v) };
};

// Mannequin looking at `look`, plus the clothes it wears. The first garment is the one for sale unless `main` says otherwise.
// Which head each figure has, how far it turns (radians), and its shoes. The dresses are shown barefoot on the women's figure.
const CAST = {
  hoodie: ['m', 0.3, '#dedad0'],
  mac: ['m', -0.22, '#26251f'],
  tee: ['w', 0.24, '#dedad0'],
  wide: ['w', -0.2, '#26251f'],
  overshirt: ['m', -0.28, '#8a6a4a'],
  chunky: ['w', -0.24, '#d5cab4'],
  merino: ['m', 0.26, '#3a2a22'],
  knitdress: ['f', 0.22],
  lounge: ['w', 0.2, '#d5cab4'],
  puffer: ['m', 0.22, '#d8d8d6'],
  signal: ['w', 0.25, '#1b1b1d'],
  storm: ['m', 0.24, '#1b1b1d'],
  after: ['w', -0.26, '#d8d8d6'],
  slip: ['f', 0.26],
  camel: ['m', 0.2, '#3a2a22'],
  poplin: ['w', 0.22, '#26251f'],
  linen: ['m', 0.2, '#dedad0'],
};
// Finish of the display figures.
const SKIN = '#9d8c79',
  GRAPHITE = '#38332f';
const person = (id, x, z, ry, extra = [], y = 0, skin = SKIN) => ({
  product: id,
  pos: [x, y, z],
  ry,
  skin,
  cast: CAST[id],
  wear: [{ model: PRODUCTS[id].model, product: true }, ...extra],
});
const tr = color => ({ model: 'straight', fabric: 'wool', color }),
  shirtU = (color, model = 'tee') => ({ model, fabric: 'jersey', color });

const viewOf = (pl, dist = 2.75, side = 0, h = 1.42) => {
  const a = pl.ry + side;
  return {
    cam: [pl.pos[0] + Math.sin(a) * dist, h + pl.pos[1] * 0.5, pl.pos[2] + Math.cos(a) * dist],
    look: [pl.pos[0], 1.07 + pl.pos[1], pl.pos[2]],
    product: pl.product,
  };
};

const BUILD = {
  atrium(K, models) {
    const R = 6.8,
      H = 4.9,
      plan = [],
      openings = {},
      aIn = Math.PI,
      aOut = 1.36,
      half = 0.115,
      pt = a => [Math.sin(a) * R, -Math.cos(a) * R],
      hole = { s: 0, w: DOOR.w, y0: 0, y1: DOOR.h };
    const arcs = [
      [aOut + half, aIn - half],
      [aIn + half, aOut - half + 2 * Math.PI],
    ];
    arcs.forEach(([a0, a1]) => {
      const n = Math.ceil((a1 - a0) / 0.075);
      for (let i = 0; i <= n; i++) plan.push(pt(a0 + ((a1 - a0) * i) / n));
    });
    const iIn = Math.ceil((arcs[0][1] - arcs[0][0]) / 0.075),
      iOut = plan.length - 1,
      el = i => Math.hypot(plan[(i + 1) % plan.length][0] - plan[i][0], plan[(i + 1) % plan.length][1] - plan[i][1]);
    openings[iIn] = [{ ...hole, s: el(iIn) / 2 }];
    openings[iOut] = [{ ...hole, s: el(iOut) / 2 }];
    const oc = 2.7,
      circ = new T.Path().absarc(0, 0, oc, 0, Math.PI * 2, true),
      S = shell(plan, H, openings, circ);
    const collar = new T.CylinderGeometry(oc * 0.93, oc, 0.95, 96, 8, true);
    collar.scale(-1, 1, 1);
    collar.computeVertexNormals();
    K.add('paint', '#e4e0d8', xf(collar, [0, H + 0.475, 0]));
    const top = H + 0.95;
    K.add('sky', '#ffffff', xf(new T.CircleGeometry(oc, 64), [0, top + 0.02, 0], 0, Math.PI / 2));
    for (let i = -3; i <= 3; i++) {
      const o = i * 0.72,
        l = Math.sqrt(oc * oc * 0.86 - o * o);
      K.add(
        'paint',
        '#8d9298',
        box(0.035, 0.07, l * 2, [o, top - 0.05, 0], 0, 0.5),
        box(l * 2, 0.07, 0.035, [0, top - 0.05, o], 0, 0.5),
      );
    }
    K.add('stone', '#b9b0a0', puck(0.92, 0.3, 0.03, [0, 0, 0]));
    K.add('stone', '#a89f90', rim(2.3, 2.52, 0.045, [0, 0, 0]));
    // Stone base and a slim ledge around the rotunda, broken at the doors.
    for (const [a0, a1] of [
      [aOut + 0.1, aIn - 0.1],
      [aIn + 0.1, aOut - 0.1 + 2 * Math.PI],
    ])
      for (const [y0, y1, d] of [
        [0, 0.16, 0.07],
        [4.5, 4.58, 0.16],
      ]) {
        const g = new T.CylinderGeometry(R - d, R - d, y1 - y0, 90, 1, true, Math.PI - a1, a1 - a0);
        const f = new T.RingGeometry(R - d, R, 90, 1, a0 - Math.PI / 2, a1 - a0);
        f.rotateX(y1 < 1 ? -Math.PI / 2 : Math.PI / 2);
        if (y1 < 1) f.scale(1, 1, -1);
        for (const q of y1 < 1 ? [g, f] : [g]) {
          const ix = q.index.array;
          for (let i = 0; i < ix.length; i += 3) {
            const t = ix[i];
            ix[i] = ix[i + 1];
            ix[i + 1] = t;
          }
        }
        g.computeVertexNormals();
        f.computeVertexNormals();
        const A = f.attributes.normal;
        for (let i = 0; i < A.count; i++) A.setXYZ(i, 0, y1 < 1 ? 1 : -1, 0);
        const B = g.attributes.normal,
          Q = g.attributes.position;
        for (let i = 0; i < B.count; i++) {
          const l = Math.hypot(Q.getX(i), Q.getZ(i));
          B.setXYZ(i, -Q.getX(i) / l, 0, -Q.getZ(i) / l);
        }
        K.add('stone', '#b3a897', xf(g, [0, (y0 + y1) / 2, 0]), xf(f, [0, y1 < 1 ? y1 : y0, 0]));
      }
    // A tree in the light, among boulders.
    const tx = 3.0,
      tz = 2.05;
    K.tree(models, [tx, 0.02, tz], 2.1, 0.97);
    K.add('stone', '#4d4538', puck(1.02, 0.07, 0.03, [tx, 0, tz], 72));
    K.scan(models, 'boulder', [4.55, -0.1, 3.0], 0.6, 0.62);
    K.scan(models, 'rock', [2.05, -0.03, 2.75], 1.2, 0.85);
    K.scan(models, 'rock', [3.65, -0.03, 1.1], 3.3, 0.6);
    // Planting and stones between the figures.
    const by = (a, r) => [Math.sin(a) * r, 0, -Math.cos(a) * r];
    K.potted(models, by(-1.72, 6.05), 0.4, 1.3, '#a4927a');
    K.potted(models, by(0.98, 6.05), 2.6, 1.2, '#a4927a');
    K.scan(
      models,
      'boulder',
      by(-0.95, 6.0).map((v, i) => (i === 1 ? -0.1 : v)),
      1.9,
      0.5,
    );
    K.scan(models, 'rock', by(-0.8, 5.75), 0.7, 0.7);
    K.scan(models, 'rock', by(-1.98, 6.15), 2.2, 0.9);
    K.scan(
      models,
      'boulder',
      by(-2.72, 6.0).map((v, i) => (i === 1 ? -0.1 : v)),
      0.4,
      0.55,
    );
    const sun = V(-0.42, 1, -0.3).normalize();
    K.add(
      'shaft',
      '#ffffff',
      (() => {
        const g = new T.CylinderGeometry(oc * 0.9, oc * 0.9, top, 72, 24, true),
          p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i) + top / 2,
            k = (top - y) / sun.y;
          p.setXYZ(i, p.getX(i) - sun.x * k, y, p.getZ(i) - sun.z * k);
        }
        return g;
      })(),
    );
    const at = (id, a, r, extra) => person(id, Math.sin(a) * r, -Math.cos(a) * r, -a, extra);
    const people = [
      at('mac', -2.2, 5.35, [tr('#2b2b2e'), shirtU('#d9d4c8', 'tee_in')]),
      at('tee', -1.32, 5.35, [tr('#8f8471')]),
      at('wide', -0.62, 5.35, [shirtU('#dcd8cf')]),
      at('overshirt', 0.62, 5.35, [tr('#39383a')]),
      person('hoodie', 0, 0, -0.32, [tr('#1f1f21')], 0.3),
    ];
    const lights = [
        rect([0, top - 0.12, 0], [2.1, 0, 0], [0, 0, 2.1], [0, -1, 0], '#e9ebff', 9),
        { type: 'sun', d: sun.toArray(), c: [17, 12.6, 8.4], r: 0.012 },
      ],
      aims = [];
    for (const p of [-2.2, -1.32, -0.62, 0, 0.62])
      for (const o of p === 0 ? [-0.14, 0.14] : [0]) {
        const a = p + o,
          s = [Math.sin(a) * 4.05, 4.45, -Math.cos(a) * 4.05],
          t = [Math.sin(a) * (p ? 5.7 : 6.8), p ? 1.25 : 2.6, -Math.cos(a) * (p ? 5.7 : 6.8)];
        lights.push(spot(s, t, '#ffe8cc', p ? 105 : 95, p ? 21 : 19, 0.6));
        aims.push({
          p: s,
          d: V(...t)
            .sub(V(...s))
            .toArray(),
        });
      }
    for (const a of [-2.55, -2.2, -1.76, -1.32, -0.97, -0.62, -0.31, 0, 0.31, 0.62, aOut - 0.24])
      lights.push(
        spot(
          [Math.sin(a) * 5.75, 4.3, -Math.cos(a) * 5.75],
          [Math.sin(a) * 6.8, 1.2, -Math.cos(a) * 6.8],
          '#ffe2bf',
          21,
          27,
          0.75,
        ),
      );
    {
      const a = aOut,
        s = [Math.sin(a) * 4.05, 4.45, -Math.cos(a) * 4.05],
        t = [Math.sin(a) * 6.7, 1.7, -Math.cos(a) * 6.7];
      lights.push(spot(s, t, '#ffe8cc', 40, 22, 0.6));
      aims.push({
        p: s,
        d: V(...t)
          .sub(V(...s))
          .toArray(),
      });
    }
    const ring = [];
    for (let i = 0; i <= 64; i++)
      ring.push([Math.sin((i / 64) * 6.28319) * 4.05, -Math.cos((i / 64) * 6.28319) * 4.05]);
    track(K, ring, 4.62, aims);
    for (let i = 0; i < 6; i++)
      K.add(
        'metal',
        '#151515',
        tube(
          [Math.sin(i * 1.047 + 0.3) * 4.05, 4.62, -Math.cos(i * 1.047 + 0.3) * 4.05],
          [Math.sin(i * 1.047 + 0.3) * 4.05, H, -Math.cos(i * 1.047 + 0.3) * 4.05],
          0.005,
          6,
        ),
      );
    const w = R - 0.02;
    return {
      S,
      people,
      lights,
      doors: {
        in: { p: [0, R * Math.cos(half)], n: [0, -1] },
        out: {
          p: [Math.sin(aOut) * R * Math.cos(half), -Math.cos(aOut) * R * Math.cos(half)],
          n: [-Math.sin(aOut), Math.cos(aOut)],
        },
      },
      look: {
        wall: '#d8cbb6',
        wallTex: 'limewash',
        wallScale: 0.4,
        wallTone: 0.9,
        floor: '#9a9183',
        floorTex: 'wetfloor',
        floorScale: 0.3,
        ceil: '#ddd5c6',
        gloss: 0.7,
        blur: 0.9,
        pool: [0, 0, 2.3],
        door: { frame: '#cfcac0', leaf: '#dedad2' },
        exposure: 1.27,
        ambient: '#cfcac0',
        bg: '#cfcbc2',
      },
      stops: [
        { cam: [0.7, 1.75, 5.7], look: [-0.25, 1.75, -4], fov: 58 },
        { ...viewOf(people[4], 3.1, -0.25, 1.5) },
        viewOf(people[0], 2.8, -0.72),
        viewOf(people[1], 2.8, -0.68),
        viewOf(people[2], 2.8, -0.62),
        viewOf(people[3], 2.8, 0.72),
      ],
      texts: [
        { kind: 'title', p: [0, 3.42, -w], ry: 0, w: 4.8, curve: R },
        {
          kind: 'next',
          p: [Math.sin(aOut - 0.24) * w, 1.62, -Math.cos(aOut - 0.24) * w],
          ry: -(aOut - 0.24),
          w: 1.05,
          curve: R,
        },
      ],
      ink: '#1b1a18',
    };
  },

  soft(K, models) {
    const W = 4.3,
      D = 5.6,
      H = 3.75,
      plan = [
        [-W, D],
        [W, D],
        [W, -D],
        [-W, -D],
      ];
    const an = 2.05,
      ah = 2.85,
      dep = 1.0,
      arch = s => ({ s, w: an, y0: 0, y1: ah, arch: true }),
      zs = [3.15, 0, -3.15],
      doorX = 2.35;
    const openings = {
      0: [{ s: W, w: DOOR.w, y0: 0, y1: DOOR.h }],
      1: zs.map(z => arch(D - z)),
      2: [{ s: W - doorX, w: DOOR.w, y0: 0, y1: DOOR.h }],
      3: zs.map(z => arch(z + D)),
    };
    const slotW = 0.85,
      slotL = 3.9,
      hole = new T.Path(
        [
          [-slotW, -slotL],
          [-slotW, slotL],
          [slotW, slotL],
          [slotW, -slotL],
        ].map(q => new T.Vector2(...q)),
      );
    const S = shell(plan, H, openings, hole),
      wall = '#d0bda1',
      lights = [];
    // Niches: arched tunnel, back wall and floor, each lit from a hidden strip at the crown.
    for (const sx of [-1, 1])
      for (const z of zs) {
        const r = an / 2,
          prof = [];
        for (let i = 0; i <= 12; i++) prof.push([-r, ((ah - r) * i) / 12]);
        for (let i = 1; i < 24; i++) {
          const a = Math.PI - (Math.PI * i) / 24;
          prof.push([Math.cos(a) * r, ah - r + Math.sin(a) * r]);
        }
        for (let i = 12; i >= 0; i--) prof.push([r, ((ah - r) * i) / 12]);
        const P = [],
          I = [],
          n = 9;
        prof.forEach(([a, y]) => {
          for (let k = 0; k <= n; k++) P.push(sx * (W + (dep * k) / n), y, z + a);
        });
        for (let i = 0; i + 1 < prof.length; i++)
          for (let k = 0; k < n; k++) {
            const a = i * (n + 1) + k,
              b = a + n + 1;
            sx < 0 ? I.push(a, b, a + 1, a + 1, b, b + 1) : I.push(a, a + 1, b, a + 1, b + 1, b);
          }
        const t = new T.BufferGeometry();
        t.setAttribute('position', new T.Float32BufferAttribute(P, 3));
        t.setIndex(I);
        t.computeVertexNormals();
        K.add('plaster', '#d2bd9d', t, box(0.04, ah + 0.1, an + 0.1, [sx * (W + dep + 0.02), ah / 2, z], 0, 0.1));
        K.add('stone', '#c4b9a5', box(dep + 0.02, 0.03, an, [sx * (W + dep / 2), -0.013, z], 0, 0.1));
        lights.push(
          rect([sx * (W + 0.42), ah - 0.09, z], [0.16, 0, 0], [0, 0, 0.42], [sx * 0.2, -0.98, 0], '#ffe6c8', 26),
        );
      }
    // Ceiling light well.
    const wy = 0.55;
    for (const s of [-1, 1])
      K.add(
        'paint',
        '#ded8ca',
        box(0.03, wy, slotL * 2, [s * (slotW + 0.014), H + wy / 2, 0], 0, 0.2),
        box(slotW * 2, wy, 0.03, [0, H + wy / 2, s * (slotL + 0.014)], 0, 0.2),
      );
    {
      const s = V(1.25, 1, 0.32).normalize();
      lights.push({ type: 'sun', d: s.toArray(), c: [23, 14.5, 7.4], r: 0.012 });
    }
    K.add(
      'glow',
      '#ffe9cf',
      xf(new T.PlaneGeometry(slotW * 2 + 0.05, slotL * 2 + 0.05), [0, H + wy, 0], 0, Math.PI / 2),
    );
    lights.push(rect([0, H + wy - 0.03, 0], [slotW * 0.97, 0, 0], [0, 0, slotL * 0.97], [0, -1, 0], '#ffe3bd', 6.5));
    // Oak slats across the ceiling, open under the skylight.
    for (let z = -D + 0.25; z < D; z += 0.42)
      for (const s of [-1, 1])
        K.add(
          'wood',
          '#7d5a3a',
          box(W - slotW - 0.03, 0.15, 0.055, [(s * (W + slotW + 0.03)) / 2, H - 0.075, z], 0, 0.35),
        );
    K.scan(models, 'lounge', [-2.95, 0, -4.45], 0.75, 1);
    K.scan(models, 'side', [-1.95, 0, -4.95], 0.3, 1);
    K.scan(models, 'vase_b', [-1.98, 0.55, -4.95], 0, 1);
    K.scan(models, 'vase_a', [0.18, 0.81, 1.35], 0, 0.85);
    K.scan(models, 'vase_c', [-0.2, 0.81, 1.32], 0, 0.7);
    K.scan(models, 'stool', [1.05, 0, 0.55], 0.4, 1);
    K.potted(models, [3.72, 0, -4.95], 1.2, 1.25, '#8f7a62');
    // Table with folded knits.
    K.add(
      'stone',
      '#d3c6ae',
      box(1.05, 0.09, 2.9, [0, 0.765, 0], 0, 0.1),
      box(0.8, 0.72, 0.16, [0, 0.36, 0.95], 0, 0.1),
      box(0.8, 0.72, 0.16, [0, 0.36, -0.95], 0, 0.1),
    );
    const cs = ['#ddd2bb', '#a35a3c', '#2e4236', '#54303f', '#c0b096', '#4b545e', '#7a5233', '#c4b598'];
    [-1.05, -0.36, 0.36, 1.05].forEach((z, i) =>
      [-0.24, 0.24].forEach((x, k) =>
        stack(
          K,
          x,
          0.81,
          z,
          k ? Math.PI / 2 + Math.PI : Math.PI / 2,
          Array.from({ length: 2 + ((i * 3 + k * 2) % 4) }, (_, q) => cs[(i * 2 + k * 3 + q * (k ? 1 : 0)) % 8]),
          i * 2 + k,
        ),
      ),
    );
    // Shelves in the middle niches.
    for (const sx of [-1, 1])
      for (let l = 0; l < 4; l++) {
        const y = 0.42 + l * 0.52;
        K.add('wood', '#8a6a48', box(0.5, 0.035, an - 0.02, [sx * (W + dep - 0.26), y, 0], 0, 0.1));
        if (l < 3)
          [-0.68, -0.23, 0.23, 0.68].forEach((z, k) =>
            stack(
              K,
              sx * (W + dep - 0.27),
              y + 0.018,
              z,
              sx < 0 ? Math.PI / 2 : -Math.PI / 2,
              Array.from(
                { length: 2 + ((l * 5 + k * 3 + (sx > 0 ? 1 : 0)) % 4) },
                () => cs[(l * 3 + k + (sx > 0 ? 4 : 0)) % 8],
              ),
              l * 4 + k + sx,
            ),
          );
      }
    const people = [
      person('chunky', -W - 0.36, zs[0], Math.PI / 2, [tr('#4a4038')], 0, SKIN),
      person('knitdress', W + 0.36, zs[0], -Math.PI / 2, [], 0, SKIN),
      person('merino', W + 0.36, zs[2], -Math.PI / 2, [tr('#b9ab90')], 0, SKIN),
      person('lounge', -W - 0.36, zs[2], Math.PI / 2, [tr('#a49679')], 0, SKIN),
    ];
    lights.push(
      spot([doorX, 3.6, -3.6], [doorX, 1.4, -5.6], '#fff0dd', 30, 30, 0.7),
      spot([-1.6, 3.6, -3.2], [-1.6, 1.7, -5.6], '#fff0dd', 34, 30, 0.7),
    );
    for (const p of people) {
      const [x, , z] = p.pos,
        s = Math.sign(x);
      lights.push(spot([x - s * 2.3, 3.55, z + 0.9], [x, 1.15, z], '#ffeeda', 46, 20, 0.6));
    }
    const c = (pl, d, s) => viewOf(pl, d, s);
    return {
      S,
      people,
      lights,
      doors: { in: { p: [0, D], n: [0, -1] }, out: { p: [doorX, -D], n: [0, 1] } },
      look: {
        wall,
        wallTex: 'limewash',
        wallScale: 0.45,
        wallTone: 1,
        floor: '#b9a68a',
        floorTex: 'wetfloor',
        floorScale: 0.34,
        ceil: '#cdb896',
        gloss: 0.5,
        blur: 1.1,
        door: { frame: '#7d5a3a', leaf: '#8b6643' },
        exposure: 1.25,
        ambient: '#c2ab87',
        bg: '#9c8461',
      },
      stops: [
        { cam: [0, 1.62, 5.0], look: [0, 1.4, -2], fov: 62 },
        c(people[0], 2.75, -0.42),
        c(people[1], 2.75, 0.42),
        c(people[2], 2.75, 0.4),
        c(people[3], 2.75, -0.4),
      ],
      texts: [
        { kind: 'title', p: [-1.6, 1.95, -D + 0.012], ry: 0, w: 2.9 },
        { kind: 'next', p: [doorX - 1.25, 1.62, -D + 0.012], ry: 0, w: 0.95 },
      ],
      ink: '#f1ead9',
    };
  },

  night(K, models) {
    const W = 4.7,
      D = 6.2,
      H = 4.1,
      plan = [
        [-W, D],
        [W, D],
        [W, -D],
        [-W, -D],
      ],
      doorZ = -3.9;
    const S = shell(plan, H, {
        0: [{ s: W, w: DOOR.w, y0: 0, y1: DOOR.h }],
        1: [{ s: D - doorZ, w: DOOR.w, y0: 0, y1: DOOR.h }],
      }),
      lights = [];
    for (let i = 0; i < 3; i++) {
      const z = 4.4 - i * 2.9;
      K.add('tube', '#dfeaff', tube([-3.3, H - 0.42, z], [3.3, H - 0.42, z], 0.022, 12));
      K.add(
        'metal',
        '#0c0c0d',
        box(6.7, 0.05, 0.05, [0, H - 0.375, z], 0, 0.6),
        ...[-2.6, 2.6].map(x => tube([x, H - 0.35, z], [x, H, z], 0.004, 5)),
      );
      lights.push(rect([0, H - 0.45, z], [3.3, 0, 0], [0, 0, 0.022], [0, -1, 0], '#dfe9ff', 46));
    }
    // The red wall: a backlit panel at the far end.
    K.add('red', '#ff2a12', xf(new T.CircleGeometry(1.72, 96), [-0.6, 1.98, -D + 0.14]));
    K.add(
      'paint',
      '#0d0d0e',
      xf(new T.CylinderGeometry(1.76, 1.76, 0.12, 96, 1, true), [-0.6, 1.98, -D + 0.07], 0, Math.PI / 2),
    );
    K.add('halo', '#ff2a12', xf(new T.PlaneGeometry(9.3, 4.1), [0, 2.05, -D + 0.16]));
    lights.push(rect([-0.6, 1.98, -D + 0.17], [1.52, 0, 0], [0, 1.52, 0], [0, 0, 1], '#ff260a', 5.2));
    K.scan(models, 'boulder', [-3.55, -0.12, -4.75], 2.2, 0.72);
    K.scan(models, 'rock', [2.35, -0.03, -5.35], 0.5, 1.15);
    K.scan(models, 'rock', [1.7, -0.03, -5.0], 2.4, 0.55);
    K.scan(models, 'boulder', [3.75, -0.12, 5.35], 4.0, 0.42);
    const people = [
      person('puffer', -3.1, 2.4, Math.PI / 2 - 0.2, [tr('#1c1c1f')], 0.16, GRAPHITE),
      person('signal', 3.0, 1.5, -Math.PI / 2 - 0.1, [tr('#232326')], 0.16, GRAPHITE),
      person('storm', -3.0, -1.6, Math.PI / 2 - 0.15, [tr('#1a1a1c'), shirtU('#2c2d31', 'tee_in')], 0.16, GRAPHITE),
      person('after', -0.6, -3.7, 0.12, [tr('#3b3b3e')], 0.16, GRAPHITE),
    ];
    for (const p of people) {
      const [x, , z] = p.pos;
      K.add('paint', '#151516', box(1.05, 0.13, 1.05, [x, 0.095, z], p.ry, 0.12));
      K.add('tube', '#e8f0ff', box(0.99, 0.028, 0.99, [x, 0.016, z], p.ry, 0.4));
      for (const s of [-1, 1])
        for (const f of [0, 1]) {
          const a = p.ry + (f * Math.PI) / 2,
            d = 0.51;
          lights.push(
            rect(
              [x + Math.sin(a) * d * s, 0.02, z + Math.cos(a) * d * s],
              [Math.cos(a) * 0.49, 0, -Math.sin(a) * 0.49],
              [0, 0.012, 0],
              [Math.sin(a) * s, 0, Math.cos(a) * s],
              '#dfeaff',
              5,
            ),
          );
        }
      const fx = Math.sin(p.ry),
        fz = Math.cos(p.ry);
      lights.push(
        spot(
          [x + fx * 1.7 + fz * 0.9, 3.7, z + fz * 1.7 - fx * 0.9],
          [x, 1.15, z],
          '#fff1e0',
          p.product === 'after' ? 120 : 60,
          20,
          0.6,
        ),
      );
    }
    rail(
      K,
      models,
      -W + 0.42,
      0.45,
      Math.PI / 2,
      1.7,
      [
        ['coat_h', '#17181b'],
        ['coat_h', '#1f3a44'],
        ['coat_h', '#c9c3b5'],
        ['coat_h', '#17181b'],
        ['coat_h', '#54202a'],
        ['coat_h', '#a4a9b1'],
      ],
      '#8f9296',
    );
    rail(
      K,
      models,
      W - 0.42,
      -0.9,
      Math.PI / 2,
      1.9,
      [
        ['coat_h', '#c43a1d'],
        ['coat_h', '#17181b'],
        ['coat_h', '#17181b'],
        ['coat_h', '#a4a9b1'],
        ['coat_h', '#1f3a44'],
        ['coat_h', '#17181b'],
      ],
      '#8f9296',
    );
    lights.push(
      spot([-2.6, 3.7, 0.45], [-W + 0.4, 1.1, 0.45], '#fff1e0', 26, 26, 0.6),
      spot([2.6, 3.7, -0.9], [W - 0.4, 1.1, -0.9], '#fff1e0', 26, 26, 0.6),
      spot([2.9, 3.7, doorZ + 0.6], [W, 1.4, doorZ + 0.3], '#fff1e0', 18, 32, 0.7),
      spot([2.6, 3.7, 4.2], [W, 1.9, 4.0], '#fff1e0', 20, 28, 0.7),
    );
    return {
      S,
      people,
      lights,
      doors: { in: { p: [0, D], n: [0, -1] }, out: { p: [W, doorZ], n: [-1, 0] } },
      look: {
        wall: '#58585c',
        wallTex: 'concretewall',
        wallScale: 0.36,
        wallTone: 1,
        floor: '#2b2b2e',
        floorTex: 'wetfloor',
        floorScale: 0.28,
        wet: true,
        ceil: '#1a1a1c',
        gloss: 1.0,
        blur: 0.8,
        door: { frame: '#1c1c1e', leaf: '#26262a' },
        exposure: 1.35,
        ambient: '#1b1c20',
        bg: '#0b0b0d',
      },
      stops: [
        { cam: [-0.2, 1.55, 5.6], look: [-0.45, 1.6, -3], fov: 60 },
        viewOf(people[0], 2.8, -0.66),
        viewOf(people[1], 2.8, 0.72),
        viewOf(people[2], 2.8, -0.55),
        viewOf(people[3], 3.0, 0.3),
      ],
      texts: [
        { kind: 'title', p: [W - 0.012, 1.95, 4.0], ry: -Math.PI / 2, w: 2.7 },
        { kind: 'next', p: [W - 0.012, 1.62, doorZ + 1.22], ry: -Math.PI / 2, w: 0.95 },
      ],
      ink: '#eceae6',
    };
  },

  hall(K, models) {
    const W = 3.9,
      D = 7.4,
      H = 4.9,
      plan = [
        [-W, D],
        [W, D],
        [W, -D],
        [-W, -D],
      ],
      wz = [5.0, 1.7, -1.6, -4.9],
      ww = 1.9,
      y0 = 0.28,
      y1 = 4.35,
      doorX = -0.0;
    const S = shell(plan, H, {
        0: [{ s: W, w: DOOR.w, y0: 0, y1: DOOR.h }],
        2: [{ s: W - doorX, w: DOOR.w, y0: 0, y1: DOOR.h }],
        3: wz.map(z => ({ s: z + D, w: ww, y0, y1 })),
      }),
      lights = [];
    // Low sun through tall windows.
    lights.push({ type: 'sun', d: V(-1, 0.98, 0.42).normalize().toArray(), c: [14, 11.8, 9], r: 0.006 });
    const t = 0.36;
    for (const z of wz) {
      K.add(
        'paint',
        '#e3dfd6',
        ...[-1, 1].map(s => box(t, y1 - y0, 0.03, [-W - t / 2, (y0 + y1) / 2, z + s * (ww / 2 + 0.013)], 0, 0.055)),
        ...[y0 - 0.013, y1 + 0.013].map(y => box(t, 0.03, ww + 0.05, [-W - t / 2, y, z], 0, 0.055)),
      );
      K.add(
        'paint',
        '#2c2b2a',
        ...[-ww / 2 + 0.03, 0, ww / 2 - 0.03].map(o =>
          box(0.05, y1 - y0, o ? 0.055 : 0.04, [-W - t + 0.05, (y0 + y1) / 2, z + o], 0, 0.4),
        ),
        ...[0, 1, 2, 3, 4].map(k =>
          box(0.05, 0.045, ww, [-W - t + 0.05, y0 + 0.02 + ((y1 - y0 - 0.04) * k) / 4, z], 0, 0.4),
        ),
      );
      lights.push(
        rect([-W - 0.1, (y0 + y1) / 2, z], [0, 0, ww * 0.47], [0, (y1 - y0) * 0.48, 0], [1, 0, 0], '#dde8f7', 8.5),
      );
    }
    K.add('paint', '#ece8e0', box(0.03, 0.14, D * 2, [W - 0.015, 0.07, 0], 0, 0.25));
    const people = [
      person('slip', 1.7, 4.0, -Math.PI / 2 - 0.35, [], 0, SKIN),
      person('camel', 2.1, 0.9, -Math.PI / 2 - 0.15, [tr('#d0c4ad'), shirtU('#ece7dc', 'tee_in')], 0, SKIN),
      person('poplin', 2.1, -2.0, -Math.PI / 2 + 0.05, [tr('#6d6252')], 0, SKIN),
      person('linen', 1.7, -4.9, -Math.PI / 2 + 0.35, [shirtU('#2a2b2e')], 0, SKIN),
    ];
    for (const p of people) {
      const [x, , z] = p.pos;
      lights.push(spot([x - 1.5, 4.5, z + 0.8], [x + 0.2, 1.1, z], '#fff0da', 34, 20, 0.6));
    }
    rail(
      K,
      models,
      3.42,
      2.45,
      Math.PI / 2,
      1.7,
      [
        ['shirt_h', '#e6e5e1'],
        ['shirt_h', '#9fb4c9'],
        ['shirt_h', '#e6e5e1'],
        ['shirt_h', '#dccb93'],
        ['shirt_h', '#38383b'],
        ['shirt_h', '#ad7f50'],
      ],
      '#a8834f',
    );
    rail(
      K,
      models,
      3.42,
      -0.6,
      Math.PI / 2,
      1.7,
      [
        ['coat_h', '#ad7f50'],
        ['coat_h', '#38383b'],
        ['coat_h', '#d6cbb5'],
        ['coat_h', '#ad7f50'],
        ['coat_h', '#6d6252'],
      ],
      '#a8834f',
    );
    K.add('view', '#ffffff', xf(new T.PlaneGeometry(112, 16), [-16, 5.54, 0], Math.PI / 2));
    K.tree(models, [-7.0, -0.6, 3.1], 0.4, 1.12);
    K.scan(models, 'arm_legs', [-2.65, 0, -6.35], 0.75, 1);
    K.scan(models, 'arm_seat', [-2.65, 0, -6.35], 0.75, 1);
    K.scan(models, 'side', [-1.75, 0, -6.75], 0.2, 1);
    K.scan(models, 'vase_a', [-1.75, 0.55, -6.75], 0, 0.8);
    K.scan(models, 'stool', [3.3, 0, 1.0], 0.3, 1);
    K.potted(models, [3.15, 0, -6.65], 2.4, 1.3, '#cfc6b6');
    // Bench under the windows.
    K.add(
      'cloth',
      '#b9ae9a',
      ...[
        [-2.95, 0.05],
        [-2.95, -3.25],
      ].map(([x, z]) => {
        const g = new T.BoxGeometry(0.62, 0.17, 2.2, 14, 5, 48),
          a = g.attributes.position;
        for (let i = 0; i < a.count; i++) {
          const px = a.getX(i) / 0.31,
            py = a.getY(i) / 0.085,
            pz = a.getZ(i) / 1.1,
            e = Math.max(Math.abs(px) ** 8, Math.abs(pz) ** 30);
          a.setY(i, py * 0.085 * (1 - 0.4 * e));
          a.setX(i, a.getX(i) * (1 - 0.05 * py * py));
        }
        g.computeVertexNormals();
        return xf(g, [x, 0.4, z]);
      }),
    );
    K.add(
      'wood',
      '#8f6c45',
      ...[0.05, -3.25].flatMap(z => [
        box(0.6, 0.05, 2.18, [-2.95, 0.295, z], 0, 0.12),
        ...[-0.9, 0.9].map(o => box(0.5, 0.27, 0.06, [-2.95, 0.135, z + o], 0, 0.1)),
      ]),
    );
    lights.push(spot([doorX - 1.8, 4.4, -4.6], [doorX - 1.9, 1.8, -D], '#fff0da', 22, 28, 0.7));
    return {
      S,
      people,
      lights,
      doors: { in: { p: [0, D], n: [0, -1] }, out: { p: [doorX, -D], n: [0, 1] } },
      look: {
        wall: '#dcd6cb',
        wallTex: 'limewash',
        wallScale: 0.45,
        wallTone: 0.7,
        floor: '#a07a55',
        floorTex: 'herringbone',
        floorScale: 0.42,
        ceil: '#e4e1da',
        gloss: 0.4,
        blur: 1.6,
        door: { frame: '#d6d1c6', leaf: '#8a6a4a' },
        exposure: 0.92,
        ambient: '#d5d0c6',
        bg: '#d9d5cc',
      },
      stops: [
        { cam: [-0.9, 1.65, 6.7], look: [0.35, 1.5, -3], fov: 60 },
        viewOf(people[0], 2.8, 0.85),
        viewOf(people[1], 2.8, 0.75),
        viewOf(people[2], 2.8, 0.62),
        viewOf(people[3], 2.8, -0.75),
      ],
      texts: [
        { kind: 'title', p: [-2.2, 2.05, -D + 0.012], ry: 0, w: 2.6 },
        { kind: 'next', p: [doorX + 1.25, 1.62, -D + 0.012], ry: 0, w: 0.95 },
      ],
      ink: '#1b1a18',
    };
  },
};

export const MODELS_FOR = {
  atrium: [
    'mannequin',
    'head_m',
    'head_w',
    'shoes',
    'coat',
    'tee_in',
    'tee',
    'trousers',
    'straight',
    'shirt',
    'hoodie',
    'p_boulder',
    'p_rock',
    'p_tree_bark',
    'p_tree_twig',
    'p_tree_leaf',
    'p_pachira_bark',
    'p_pachira_leaf',
  ],
  soft: [
    'mannequin',
    'head_m',
    'head_w',
    'shoes',
    'mannequin_f',
    'head_f',
    'knit',
    'dress',
    'hoodie',
    'straight',
    'p_lounge',
    'p_side',
    'p_stool',
    'p_vase_a',
    'p_vase_b',
    'p_vase_c',
    'p_pachira_bark',
    'p_pachira_leaf',
  ],
  night: [
    'mannequin',
    'head_m',
    'head_w',
    'shoes',
    'puffer',
    'coat',
    'tee_in',
    'tee',
    'hoodie',
    'straight',
    'coat_h',
    'p_boulder',
    'p_rock',
  ],
  hall: [
    'mannequin',
    'head_m',
    'head_w',
    'shoes',
    'mannequin_f',
    'head_f',
    'dress',
    'coat',
    'tee_in',
    'shirt',
    'trousers',
    'straight',
    'tee',
    'shirt_h',
    'coat_h',
    'p_arm_legs',
    'p_arm_seat',
    'p_side',
    'p_stool',
    'p_vase_a',
    'p_pachira_bark',
    'p_pachira_leaf',
    'p_tree_bark',
    'p_tree_twig',
    'p_tree_leaf',
  ],
};

export function buildRoom(id, models) {
  const K = new Kit(),
    r = BUILD[id](K, models);
  r.id = id;
  r.next = ORDER[(ORDER.indexOf(id) + 1) % ORDER.length];
  r.prev = ORDER[(ORDER.indexOf(id) + ORDER.length - 1) % ORDER.length];
  r.doors.in = doorway(K, 'in', r.doors.in, r.look.door);
  r.doors.out = doorway(K, 'out', r.doors.out, r.look.door);
  // The last stop is the exit door itself.
  const o = r.doors.out;
  r.stops.push({ cam: [o.p[0] + o.n[0] * 3.3, 1.6, o.p[1] + o.n[1] * 3.3], look: [o.p[0], 1.38, o.p[1]], door: true });
  r.meshes = [];
  for (const [group, keys] of Object.entries(K.groups))
    for (const [key, list] of Object.entries(keys))
      r.meshes.push({
        group,
        key,
        geo: mergeGeometries(list),
        matrix: group === 'leafIn' ? r.doors.in.leaf : group === 'leafOut' ? r.doors.out.leaf : new T.Matrix4(),
      });
  // Placements expand to one entry per body part, in a fixed order shared with the baker.
  r.parts = r.people.flatMap(p => {
    const matrix = new T.Matrix4().compose(
      V(...p.pos),
      new T.Quaternion().setFromAxisAngle(V(0, 1, 0), p.ry),
      V(1, 1, 1),
    );
    const pr = PRODUCTS[p.product];
    const [head, turn, shoe] = p.cast,
      hm = matrix.clone().multiply(
        new T.Matrix4()
          .makeRotationY(turn)
          .premultiply(new T.Matrix4().makeTranslation(0, 0, -0.009))
          .multiply(new T.Matrix4().makeTranslation(0, 0, 0.009)),
      );
    return [
      { model: head === 'f' ? 'mannequin_f' : 'mannequin', color: p.skin, skin: true },
      { model: 'head_' + head, color: p.skin, skin: true, matrix: hm },
      ...(shoe ? [{ model: 'shoes', fabric: 'leather', color: shoe }] : []),
      ...p.wear.map(w =>
        w.product ? { model: w.model, fabric: pr.fabric, color: pr.colors[0].hex, product: p.product } : w,
      ),
    ].map(x => ({ matrix, ...x, owner: p.product }));
  });
  return r;
}
export const UNLIT = new Set(['sky', 'glow', 'tube', 'red', 'view', 'shaft', 'halo']);
// Light passes straight through these.
export const CLEAR = new Set(['sky', 'glow', 'view', 'shaft', 'halo']);
