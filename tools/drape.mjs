// Cloth solver: drapes sewn pattern pieces on the mannequin. Real units (metres, kg, N). Called by blender/sew.py:  node tools/drape.mjs job.json
// Small-step XPBD. Warp and weft hardly stretch, the diagonal shears easily, bending follows the fabric's own stiffness: that is what makes it hang like cloth and not like paper.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
const job = JSON.parse(readFileSync(process.argv[2])),
  t0 = Date.now(),
  log = (...a) => console.log('  ', ...a, ((Date.now() - t0) / 1000).toFixed(1) + 's');
const f32 = p => {
    const b = readFileSync(p);
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  },
  i32 = p => {
    const b = readFileSync(p);
    return new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  };
const C = Object.assign(
  {
    density: 0.2,
    stretch: 400,
    shear: 30,
    bend: 2e-5,
    thick: 0.002,
    self: 0.006,
    mu: 0.3,
    damp: 2.5,
    sub: 20,
    sewT: 0.5,
    armT: 0.9,
    settle: 1.6,
    seamBend: 1,
  },
  job.cloth,
);

// ---- body as distance fields, one per arm position
const { lo, hi } = job.box;
for (let k = 0; k < 3; k++) {
  lo[k] = Math.floor(lo[k] * 10) / 10;
  hi[k] = Math.ceil(hi[k] * 10) / 10;
}
const g = 0.0075,
  nx = Math.ceil((hi[0] - lo[0]) / g) + 1,
  ny = Math.ceil((hi[1] - lo[1]) / g) + 1,
  nz = Math.ceil((hi[2] - lo[2]) / g) + 1,
  BAND = 0.026;
const cache = tmpdir() + '/drape-fields';
mkdirSync(cache, { recursive: true });
function field(V, F) {
  const k = `${cache}/${createHash('sha1').update(V).update(F).update([lo, hi, g, BAND].join()).digest('hex')}`;
  if (existsSync(k)) {
    const D = f32(k);
    if (D.length === nx * ny * nz) return D;
  }
  const D = field_(V, F);
  writeFileSync(k, D);
  return D;
}
function field_(V, F) {
  const D = new Float32Array(nx * ny * nz).fill(9),
    A = new Float32Array(D.length).fill(9);
  for (let t = 0; t < F.length; t += 3) {
    const a = F[t] * 3,
      b = F[t + 1] * 3,
      c = F[t + 2] * 3,
      ax = V[a],
      ay = V[a + 1],
      az = V[a + 2],
      ux = V[b] - ax,
      uy = V[b + 1] - ay,
      uz = V[b + 2] - az,
      vx = V[c] - ax,
      vy = V[c + 1] - ay,
      vz = V[c + 2] - az;
    let nX = uy * vz - uz * vy,
      nY = uz * vx - ux * vz,
      nZ = ux * vy - uy * vx;
    const nl = Math.hypot(nX, nY, nZ);
    if (nl < 1e-14) continue;
    nX /= nl;
    nY /= nl;
    nZ /= nl;
    const uu = ux * ux + uy * uy + uz * uz,
      uv = ux * vx + uy * vy + uz * vz,
      vv = vx * vx + vy * vy + vz * vz,
      det = uu * vv - uv * uv;
    const r = (o, n, k) => [
        Math.max(0, Math.floor((Math.min(V[a + k], V[b + k], V[c + k]) - BAND - o) / g)),
        Math.min(n - 1, Math.ceil((Math.max(V[a + k], V[b + k], V[c + k]) + BAND - o) / g)),
      ],
      [i0, i1] = r(lo[0], nx, 0),
      [j0, j1] = r(lo[1], ny, 1),
      [k0, k1] = r(lo[2], nz, 2);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (let k = k0; k <= k1; k++) {
          const px = lo[0] + i * g - ax,
            py = lo[1] + j * g - ay,
            pz = lo[2] + k * g - az,
            h = px * nX + py * nY + pz * nZ,
            id = (i * ny + j) * nz + k;
          if (Math.abs(h) > A[id] + 1e-7 || Math.abs(h) > BAND) continue;
          const pu = px * ux + py * uy + pz * uz,
            pv = px * vx + py * vy + pz * vz;
          let s = (vv * pu - uv * pv) / det,
            q = (uu * pv - uv * pu) / det;
          if (s < 0 || q < 0 || s + q > 1) {
            // nearest point on the outline
            const c1 = Math.min(1, Math.max(0, pu / uu)),
              c2 = Math.min(1, Math.max(0, pv / vv)),
              ww = uu + vv - 2 * uv,
              c3 = Math.min(1, Math.max(0, (pv - pu + uu - uv) / ww));
            let best = 1e9;
            for (const [x, y] of [
              [c1, 0],
              [0, c2],
              [1 - c3, c3],
            ]) {
              const d = (px - x * ux - y * vx) ** 2 + (py - x * uy - y * vy) ** 2 + (pz - x * uz - y * vz) ** 2;
              if (d < best) {
                best = d;
                s = x;
                q = y;
              }
            }
          }
          const d = Math.hypot(px - s * ux - q * vx, py - s * uy - q * vy, pz - s * uz - q * vz),
            sg = h < 0 ? -d : d;
          if (d < A[id] - 1e-7 || (d < A[id] + 1e-7 && Math.abs(h) > 0.7 * d)) {
            A[id] = Math.min(d, A[id]);
            D[id] = sg;
          }
        }
  }
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      let s = 1,
        o = (i * ny + j) * nz;
      for (let k = 0; k < nz; k++) {
        const d = D[o + k];
        if (d === 9) D[o + k] = s * BAND;
        else s = d < 0 ? -1 : 1;
      }
    }
  return D;
}
const BF = i32(job.bodyF),
  poses = job.poses.map(p => field(f32(p), BF));
for (const [v, f] of job.fixed || []) {
  const D = field(f32(v), i32(f));
  for (const P of poses) for (let i = 0; i < P.length; i++) if (D[i] < P[i]) P[i] = D[i];
}
// Soft forms that hold a shape open while it is draped (inside a hood): ellipsoids, centre and radii.
for (const [x, y, z, a, b, c] of job.forms || [])
  for (const P of new Set(poses))
    for (let i = 0, o = 0; i < nx; i++)
      for (let j = 0; j < ny; j++)
        for (let k = 0; k < nz; k++, o++) {
          const X = lo[0] + i * g - x,
            Y = lo[1] + j * g - y,
            Z = lo[2] + k * g - z,
            q = Math.hypot(X / a, Y / b, Z / c),
            d = q < 1e-6 ? -Math.min(a, b, c) : (q * (q - 1)) / Math.hypot(X / (a * a), Y / (b * b), Z / (c * c));
          if (d < P[o]) P[o] = Math.max(-BAND, d);
        }
log('body', nx, ny, nz, 'x', poses.length);

// ---- cloth
const V0 = f32(job.V),
  F0 = i32(job.F),
  UV0 = f32(job.UV),
  pid0 = i32(job.pid),
  nT = F0.length / 3;
let n = V0.length / 3;
const SF = job.stiff ? f32(job.stiff) : new Float32Array(n).fill(1); // bending multiplier per point (facings, collars, waistbands)
const LS = job.shrink ? f32(job.shrink) : new Float32Array(n).fill(1); // elastic: how short this point's cloth wants to be along u
const free = new Set((job.free || []).flatMap(([a, b]) => [a * 99 + b, b * 99 + a])); // fold lines: no resistance
const cot = (l0, a, b) => {
  const c = (a * a + b * b - l0 * l0) / (2 * a * b);
  return c / Math.sqrt(Math.max(1e-6, 1 - c * c));
};
function build(map, count) {
  const m = new Float64Array(count),
    E = new Map(),
    key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  for (let t = 0; t < nT; t++) {
    const v = [F0[3 * t], F0[3 * t + 1], F0[3 * t + 2]],
      p = v.map(i => [UV0[2 * i], UV0[2 * i + 1]]),
      area = Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0])) / 2;
    const w = v.map(i => map[i]);
    if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue;
    for (const i of w) m[i] += (area * C.density) / 3;
    for (let e = 0; e < 3; e++) {
      const a = e,
        b = (e + 1) % 3,
        c = (e + 2) % 3,
        dx = p[b][0] - p[a][0],
        dy = p[b][1] - p[a][1],
        l = Math.hypot(dx, dy),
        lb = Math.hypot(p[c][0] - p[a][0], p[c][1] - p[a][1]),
        la = Math.hypot(p[c][0] - p[b][0], p[c][1] - p[b][1]);
      const s = (LS[v[a]] + LS[v[b]]) / 2,
        rl = Math.hypot(dx * s, dy),
        c2 = ((dx * dx - dy * dy) / (l * l)) ** 2,
        k = C.shear + (C.stretch - C.shear) * c2 * c2,
        q = key(w[a], w[b]),
        r = E.get(q),
        side = {
          o: w[c],
          cA: cot(la, l, lb),
          cB: cot(lb, l, la),
          A: area,
          k,
          rl,
          a: w[a],
          b: w[b],
          sf: (SF[v[a]] + SF[v[b]]) / 2,
          pid: pid0[v[0]],
        };
      if (r) r.push(side);
      else E.set(q, [side]);
    }
  }
  const ne = E.size,
    ea = new Int32Array(ne),
    eb = new Int32Array(ne),
    er = new Float64Array(ne),
    ek = new Float64Array(ne),
    hv = [],
    hk = [],
    ha = [];
  let i = 0;
  for (const S of E.values()) {
    ea[i] = S[0].a;
    eb[i] = S[0].b;
    er[i] = S.reduce((s, x) => s + x.rl, 0) / S.length;
    ek[i] = 1 / (S.reduce((s, x) => s + x.k, 0) / S.length);
    i++;
    if (S.length === 2) {
      const [x, y0] = S,
        y = y0.a === x.a ? y0 : { ...y0, cA: y0.cB, cB: y0.cA };
      if (x.o === y.o) continue;
      const seam = x.pid === y.pid ? 1 : free.has(x.pid * 99 + y.pid) ? 0.01 : C.seamBend,
        B = C.bend * Math.max(x.sf, y.sf) * seam;
      hv.push(x.a, x.b, x.o, y.o);
      hk.push(x.cB + y.cB, x.cA + y.cA, -x.cA - x.cB, -y.cA - y.cB);
      ha.push((x.A + y.A) / (3 * B));
    }
  }
  // shuffled so no direction is favoured
  let sd = 7;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647,
    sh = (n, f) => {
      for (let i = n - 1; i > 0; i--) f(i, Math.floor(rnd() * (i + 1)));
    },
    sw = (A, w) => (i, j) => {
      for (let k = 0; k < w; k++) {
        const t = A[i * w + k];
        A[i * w + k] = A[j * w + k];
        A[j * w + k] = t;
      }
    };
  const HV = Int32Array.from(hv),
    HK = Float64Array.from(hk),
    HA = Float64Array.from(ha),
    f = [sw(ea, 1), sw(eb, 1), sw(er, 1), sw(ek, 1)],
    h = [sw(HV, 4), sw(HK, 4), sw(HA, 1)];
  sh(ne, (i, j) => f.forEach(q => q(i, j)));
  sh(HA.length, (i, j) => h.forEach(q => q(i, j)));
  const N = Array.from({ length: count }, () => new Set());
  for (let k = 0; k < ne; k++) {
    N[ea[k]].add(eb[k]);
    N[eb[k]].add(ea[k]);
  }
  const near = N.map((s, i) => {
    const o = new Set(s);
    for (const j of s) for (const k of N[j]) o.add(k);
    o.delete(i);
    return o;
  });
  return { w: m.map(x => (x > 0 ? 1 / x : 0)), ea, eb, er, ek, HV, HK, HA, near };
}
let M = build(
    Int32Array.from({ length: n }, (_, i) => i),
    n,
  ),
  X = Float64Array.from(V0),
  Q = new Float64Array(n * 3),
  U = new Float64Array(n * 3);
const sew = job.sew,
  tacks = job.tacks || [],
  h = 1 / 60 / C.sub,
  h2 = h * h,
  frames = Math.round((C.sewT + C.armT + C.settle) * 60),
  sewF = Math.round(C.sewT * 60),
  armF = Math.round(C.armT * 60);
let gap0 = sew.map(([a, b]) =>
    Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]),
  ),
  welded = null,
  tk = tacks,
  pins = (job.pins || []).map(([i, k, s]) => [i, k, s, V0.slice(3 * i, 3 * i + 3)]);
let P0, P1, PT;
const S = new Float64Array(4);
function dist(D, x, y, z) {
  let i = (x - lo[0]) / g,
    j = (y - lo[1]) / g,
    k = (z - lo[2]) / g;
  if (!(i > 0 && j > 0 && k > 0 && i < nx - 1 && j < ny - 1 && k < nz - 1)) {
    S[0] = BAND;
    S[1] = S[2] = S[3] = 0;
    return;
  }
  const a = i | 0,
    b = j | 0,
    c = k | 0,
    u = i - a,
    v = j - b,
    w = k - c,
    o = (a * ny + b) * nz + c,
    sx = ny * nz,
    sy = nz,
    d000 = D[o],
    d001 = D[o + 1],
    d010 = D[o + sy],
    d011 = D[o + sy + 1],
    d100 = D[o + sx],
    d101 = D[o + sx + 1],
    d110 = D[o + sx + sy],
    d111 = D[o + sx + sy + 1];
  const x00 = d000 + (d100 - d000) * u,
    x01 = d001 + (d101 - d001) * u,
    x10 = d010 + (d110 - d010) * u,
    x11 = d011 + (d111 - d011) * u,
    y0 = x00 + (x10 - x00) * v,
    y1 = x01 + (x11 - x01) * v;
  S[0] = y0 + (y1 - y0) * w;
  S[3] = (y1 - y0) / g;
  S[2] = ((x10 - x00) * (1 - w) + (x11 - x01) * w) / g;
  S[1] =
    (((d100 - d000) * (1 - v) + (d110 - d010) * v) * (1 - w) + ((d101 - d001) * (1 - v) + (d111 - d011) * v) * w) / g;
}
let pa = new Int32Array(4e6),
  np = 0;
const HS = 1 << 17,
  head = new Int32Array(HS),
  next = new Int32Array(2e5);
function pairs(r) {
  head.fill(-1);
  np = 0;
  const hc = (i, j, k) => ((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) & (HS - 1),
    r2 = r * r;
  for (let i = 0; i < n; i++) {
    const x = X[3 * i],
      y = X[3 * i + 1],
      z = X[3 * i + 2],
      a = Math.floor(x / r),
      b = Math.floor(y / r),
      c = Math.floor(z / r),
      nr = M.near[i];
    for (let p = a - 1; p <= a + 1; p++)
      for (let q = b - 1; q <= b + 1; q++)
        for (let s = c - 1; s <= c + 1; s++)
          for (let j = head[hc(p, q, s)]; j >= 0; j = next[j]) {
            const d = (X[3 * j] - x) ** 2 + (X[3 * j + 1] - y) ** 2 + (X[3 * j + 2] - z) ** 2;
            if (
              d < r2 &&
              !nr.has(j) &&
              np < pa.length - 2 &&
              Math.floor(X[3 * j] / r) === p &&
              Math.floor(X[3 * j + 1] / r) === q &&
              Math.floor(X[3 * j + 2] / r) === s
            ) {
              pa[np++] = i;
              pa[np++] = j;
            }
          }
    const k = hc(a, b, c);
    next[i] = head[k];
    head[k] = i;
  }
}
const thickAt = y => C.thick + (job.under ? job.under[1] * Math.min(1, Math.max(0, (job.under[0] - y) / 0.03)) : 0);
for (let fr = 0; fr < frames; fr++) {
  if (fr === sewF) {
    // stitches closed: from here every seam is one line of cloth
    const par = Int32Array.from({ length: n }, (_, i) => i),
      find = i => {
        while (par[i] !== i) i = par[i] = par[par[i]];
        return i;
      };
    for (const [a, b] of sew) par[find(a)] = find(b);
    const id = new Map();
    welded = Int32Array.from({ length: n }, (_, i) => {
      const r = find(i);
      if (!id.has(r)) id.set(r, id.size);
      return id.get(r);
    });
    const c = id.size,
      Y = new Float64Array(c * 3),
      W = new Float64Array(c * 3),
      k = new Float64Array(c);
    for (let i = 0; i < n; i++) {
      k[welded[i]]++;
      for (let a = 0; a < 3; a++) {
        Y[3 * welded[i] + a] += X[3 * i + a];
        W[3 * welded[i] + a] += U[3 * i + a];
      }
    }
    for (let i = 0; i < c * 3; i++) {
      Y[i] /= k[(i / 3) | 0];
      W[i] = 0;
    }
    const g1 = Math.max(
      ...sew.map(([a, b]) => Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2])),
    );
    X = Y;
    U = W;
    Q = new Float64Array(c * 3);
    n = c;
    M = build(welded, c);
    tk = tacks.map(([a, b, d]) => [welded[a], welded[b], d]).filter(([a, b]) => a !== b);
    pins = pins.filter(p => p[2]).map(([i, k, s, t]) => [welded[i], k, s, t]);
    log('sewn: widest gap', (g1 * 1000).toFixed(1), 'mm,', n, 'points', M.ea.length, 'edges');
    for (const [a, b] of tk) {
      M.near[a].add(b);
      M.near[b].add(a);
    }
  }
  const sT = Math.min(1, (fr + 1) / (sewF * 0.8)),
    q = Math.min(1, Math.max(0, (fr - sewF) / armF)),
    e = q * q * (3 - 2 * q) * (poses.length - 1);
  P0 = Math.min(poses.length - 1, e | 0);
  P1 = Math.min(poses.length - 1, P0 + 1);
  PT = e - P0;
  const gr = -9.81 * (fr < sewF ? 0.15 : 1),
    dm = Math.exp(-(fr < sewF ? 12 : fr > frames - 25 ? 8 : C.damp) * h),
    { w, ea, eb, er, ek, HV, HK, HA } = M,
    ne = ea.length,
    nh = HA.length,
    A = poses[P0],
    B = poses[P1],
    st = C.self;
  for (let s = 0; s < C.sub; s++) {
    if (s % 5 === 0) pairs(st + 0.004);
    for (let i = 0; i < n; i++) {
      const o = 3 * i;
      if (!w[i]) continue;
      U[o + 1] += gr * h;
      for (let a = o; a < o + 3; a++) {
        let v = U[a] * dm;
        if (v > 6) v = 6;
        else if (v < -6) v = -6;
        Q[a] = X[a];
        X[a] += v * h;
      }
    }
    for (let z = 0; z < ne; z++) {
      const i = z,
        a = ea[i] * 3,
        b = eb[i] * 3,
        dx = X[b] - X[a],
        dy = X[b + 1] - X[a + 1],
        dz = X[b + 2] - X[a + 2],
        l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l < 1e-9) continue;
      const c = l - er[i],
        wa = w[ea[i]],
        wb = w[eb[i]],
        k = c / (wa + wb + (ek[i] * (c < 0 ? 4 : 1)) / h2) / l;
      X[a] += dx * k * wa;
      X[a + 1] += dy * k * wa;
      X[a + 2] += dz * k * wa;
      X[b] -= dx * k * wb;
      X[b + 1] -= dy * k * wb;
      X[b + 2] -= dz * k * wb;
    }
    for (let i = 0; i < nh; i++) {
      const o = 4 * i,
        a = HV[o] * 3,
        b = HV[o + 1] * 3,
        c = HV[o + 2] * 3,
        d = HV[o + 3] * 3,
        ka = HK[o],
        kb = HK[o + 1],
        kc = HK[o + 2],
        kd = HK[o + 3],
        wa = w[HV[o]] * ka,
        wb = w[HV[o + 1]] * kb,
        wc = w[HV[o + 2]] * kc,
        wd = w[HV[o + 3]] * kd,
        den = 1 / (wa * ka + wb * kb + wc * kc + wd * kd + HA[i] / h2);
      for (let x = 0; x < 3; x++) {
        const l = -(ka * X[a + x] + kb * X[b + x] + kc * X[c + x] + kd * X[d + x]) * den;
        X[a + x] += wa * l;
        X[b + x] += wb * l;
        X[c + x] += wc * l;
        X[d + x] += wd * l;
      }
    }
    const link = (a, b, r, k) => {
      const wa = w[a],
        wb = w[b];
      a *= 3;
      b *= 3;
      const dx = X[b] - X[a],
        dy = X[b + 1] - X[a + 1],
        dz = X[b + 2] - X[a + 2],
        l = Math.hypot(dx, dy, dz);
      if (l <= r || l < 1e-9) return;
      const c = ((l - r) / (wa + wb) / l) * k;
      X[a] += dx * c * wa;
      X[a + 1] += dy * c * wa;
      X[a + 2] += dz * c * wa;
      X[b] -= dx * c * wb;
      X[b + 1] -= dy * c * wb;
      X[b + 2] -= dz * c * wb;
    };
    if (!welded) for (let i = 0; i < sew.length; i++) link(sew[i][0], sew[i][1], gap0[i] * (1 - sT), 1);
    for (const [a, b, r] of tk) link(a, b, r, welded ? 1 : 0.05);
    for (let i = 0; i < np; i += 2) {
      const ia = pa[i],
        ib = pa[i + 1],
        a = ia * 3,
        b = ib * 3,
        dx = X[b] - X[a],
        dy = X[b + 1] - X[a + 1],
        dz = X[b + 2] - X[a + 2],
        l2 = dx * dx + dy * dy + dz * dz;
      if (l2 >= st * st || l2 < 1e-12) continue;
      const l = Math.sqrt(l2),
        wa = w[ia],
        wb = w[ib],
        k = ((l - st) / (wa + wb) / l) * 0.5;
      X[a] += dx * k * wa;
      X[a + 1] += dy * k * wa;
      X[a + 2] += dz * k * wa;
      X[b] -= dx * k * wb;
      X[b + 1] -= dy * k * wb;
      X[b + 2] -= dz * k * wb;
      // layers rub on each other
      const f = 0.1;
      for (let x = 0; x < 3; x++) {
        const va = X[a + x] - Q[a + x],
          vb = X[b + x] - Q[b + x],
          m = (va + vb) / 2;
        X[a + x] += (m - va) * f;
        X[b + x] += (m - vb) * f;
      }
    }
    for (let i = 0; i < n; i++) {
      const o = 3 * i,
        x = X[o],
        y = X[o + 1],
        z = X[o + 2];
      dist(A, x, y, z);
      let d = S[0],
        gx = S[1],
        gy = S[2],
        gz = S[3];
      if (PT > 0) {
        dist(B, x, y, z);
        d += (S[0] - d) * PT;
        gx += (S[1] - gx) * PT;
        gy += (S[2] - gy) * PT;
        gz += (S[3] - gz) * PT;
      }
      const t = thickAt(y);
      if (d >= t) continue;
      const l = Math.hypot(gx, gy, gz);
      if (l < 0.05) continue;
      gx /= l;
      gy /= l;
      gz /= l;
      const p = Math.min(t - d, 0.002);
      X[o] += gx * p;
      X[o + 1] += gy * p;
      X[o + 2] += gz * p;
      let tx = X[o] - Q[o],
        ty = X[o + 1] - Q[o + 1],
        tz = X[o + 2] - Q[o + 2];
      const m = tx * gx + ty * gy + tz * gz;
      tx -= m * gx;
      ty -= m * gy;
      tz -= m * gz;
      const tl = Math.hypot(tx, ty, tz);
      if (tl > 1e-12) {
        const k = Math.min(1, (C.mu * p) / tl);
        X[o] -= tx * k;
        X[o + 1] -= ty * k;
        X[o + 2] -= tz * k;
      }
    }
    for (const [i, k, , t] of pins) for (let a = 0; a < 3; a++) X[3 * i + a] += (t[a] - X[3 * i + a]) * k;
    for (let i = 0; i < n * 3; i++) U[i] = (X[i] - Q[i]) / h;
  }
  if (fr % 40 === 39 || fr === frames - 1) {
    let a = 9,
      b = -9,
      v = 0,
      st_ = 0;
    for (let i = 0; i < n; i++) {
      a = Math.min(a, X[3 * i + 1]);
      b = Math.max(b, X[3 * i + 1]);
      v += Math.hypot(U[3 * i], U[3 * i + 1], U[3 * i + 2]) / n;
    }
    for (let i = 0; i < ne; i++) {
      const p = 3 * ea[i],
        q = 3 * eb[i];
      if (Math.hypot(X[p] - X[q], X[p + 1] - X[q + 1], X[p + 2] - X[q + 2]) > er[i] * 1.1) st_++;
    }
    log(
      'frame',
      fr + 1,
      '/',
      frames,
      'y',
      a.toFixed(3),
      b.toFixed(3),
      'speed',
      (v * 1000).toFixed(1),
      'mm/s, over-stretched',
      ((st_ / ne) * 100).toFixed(2) + '%',
    );
    if (!isFinite(v)) process.exit(1);
  }
}
const out = new Float32Array(V0.length);
for (let i = 0; i < welded.length; i++) for (let a = 0; a < 3; a++) out[3 * i + a] = X[3 * welded[i] + a];
writeFileSync(job.out, out);
