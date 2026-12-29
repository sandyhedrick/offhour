// Signed distance helpers plus the mannequin body. Units are metres, y up.
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  x -= cx;
  y -= cy;
  z -= cz;
  const k0 = Math.hypot(x / rx, y / ry, z / rz),
    k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
export function cone(x, y, z, a, b, r1, r2) {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2],
    px = x - a[0],
    py = y - a[1],
    pz = z - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - h * bx, py - h * by, pz - h * bz) - mix(r1, r2, h);
}
// Straight limb whose radius follows a smooth profile, so joints stay free of rings.
export function limb(x, y, z, a, b, rs) {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2],
    px = x - a[0],
    py = y - a[1],
    pz = z - a[2],
    h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  const t = h * (rs.length - 1),
    i = Math.min(rs.length - 2, t | 0),
    u = t - i,
    g = k => rs[clamp(k, 0, rs.length - 1)],
    A = g(i - 1),
    B = g(i),
    C = g(i + 1),
    D = g(i + 2);
  const r = 0.5 * (2 * B + (C - A) * u + (2 * A - 5 * B + 4 * C - D) * u * u + (3 * B - A - 3 * C + D) * u * u * u);
  return Math.hypot(px - h * bx, py - h * by, pz - h * bz) - r;
}
// Elliptic column with radii that vary along y.
export const column = (x, z, rx, rz, cz = 0) => (Math.hypot(x / rx, (z - cz) / rz) - 1) * Math.min(rx, rz);

export const SH = [0.18, 1.42, -0.02],
  EL = [0.325, 1.195, -0.025],
  WR = [0.448, 0.985, 0.02];
const L1 = Math.hypot(EL[0] - SH[0], EL[1] - SH[1], EL[2] - SH[2]);
const L2 = Math.hypot(WR[0] - EL[0], WR[1] - EL[1], WR[2] - EL[2]);
export const ARM = L1 + L2;
// Distance travelled along the arm from the shoulder (unclamped past the wrist).
export function armT(x, y, z) {
  x = Math.abs(x);
  const u = ((x - SH[0]) * (EL[0] - SH[0]) + (y - SH[1]) * (EL[1] - SH[1]) + (z - SH[2]) * (EL[2] - SH[2])) / L1;
  const v = ((x - EL[0]) * (WR[0] - EL[0]) + (y - EL[1]) * (WR[1] - EL[1]) + (z - EL[2]) * (WR[2] - EL[2])) / L2;
  return v > 0 ? L1 + v : Math.min(u, L1);
}
export const isArm = (x, y) => Math.abs(x) > (y < 1.26 ? 0.213 + (1.26 - y) * 0.36 : 0.213) && y > 0.8;
export function arm(x, y, z, r0, r1, r2) {
  x = Math.abs(x);
  return smin(cone(x, y, z, SH, EL, r0, r1), cone(x, y, z, EL, WR, r1, r2), 0.02);
}
export const SEAM = 1.535; // where the separate head meets the neck
// Head and body meet in a circle around the axis the head turns on, so any head angle gives the same clean joint.
export const JOINT = 0.0525,
  joint = (x, z, r, fem) => (fem ? Math.hypot(x * 0.9, z * 0.95 + 0.009) - r * 0.92 : Math.hypot(x, z + 0.009) - r);
export function torso(x, y, z, fem = 0) {
  const X = Math.hypot(x, 0.045);
  x = Math.abs(x); // X rounds off the centre line, for an abstract rather than anatomical body
  let d = ell(x, y, z, 0, 1.275, -0.012, 0.148, 0.2, 0.104);
  d = smin(d, ell(X, y, z, 0.066, 1.315, 0.04, 0.076, 0.085, 0.044), 0.08);
  d = smin(d, ell(X, y, z, 0.078, 1.34, -0.068, 0.068, 0.11, 0.036), 0.08);
  d = smin(d, ell(x, y, z, 0, 1.085, -0.002, fem ? 0.106 : 0.12, 0.17, fem ? 0.08 : 0.086), 0.06);
  d = smin(d, ell(x, y, z, 0, 0.955, -0.002, 0.154, 0.115, 0.104), 0.07);
  d = smin(d, ell(X, y, z, 0.07, 0.915, -0.036, 0.082, 0.1, 0.068), 0.08);
  if (fem) d = smin(d, ell(X, y, z, 0.07, 1.292, 0.068, 0.056, 0.058, 0.05), 0.045);
  d = smin(d, cone(x, y, z, [0, 1.515, -0.03], [0.162, 1.428, -0.022], 0.043, 0.049), 0.065);
  return d;
}
export const neck = (x, y, z) => {
  const t = clamp((y - 1.42) / (SEAM - 1.42), 0, 1.9);
  return Math.max(joint(x, z + 0.012 * (1 - t), mix(0.0585, JOINT, Math.min(1, t))) * 0.99, 1.4 - y, y - 1.64);
};
export function legs(x, y, z) {
  x = Math.abs(x);
  let d = limb(x, y, z, [0.086, 0.9, 0], [0.1, 0.5, 0.008], [0.084, 0.082, 0.07, 0.057, 0.05]);
  d = smin(d, limb(x, y, z, [0.1, 0.5, 0.008], [0.108, 0.09, -0.022], [0.05, 0.05, 0.049, 0.04, 0.032, 0.031]), 0.004);
  d = smin(d, ell(x, y, z, 0.105, 0.365, -0.026, 0.044, 0.13, 0.044), 0.03);
  d = smin(d, ell(x, y, z, 0.108, 0.036, -0.042, 0.03, 0.036, 0.034), 0.03);
  d = smin(d, cone(x, y, z, [0.109, 0.06, 0.0], [0.121, 0.022, 0.105], 0.032, 0.022), 0.035);
  d = smin(d, cone(x, y, z, [0.109, 0.024, -0.03], [0.12, 0.018, 0.09], 0.024, 0.021), 0.03);
  d = smin(d, ell(x, y, z, 0.122, 0.014, 0.112, 0.041, 0.017, 0.05), 0.022);
  return Math.max(d, -y);
}
// Arm frame at the wrist: D runs down the arm, F points forward, I towards the body.
const nrm = v => {
    const l = Math.hypot(...v);
    return v.map(q => q / l);
  },
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const D = nrm([WR[0] - EL[0], WR[1] - EL[1], WR[2] - EL[2]]),
  F = nrm([-D[0] * D[2], -D[1] * D[2], 1 - D[2] * D[2]]),
  I = crs(F, D).map((v, _, a) => (a[0] > 0 ? -v : v));
const loc = (x, y, z) => {
  const p = [Math.abs(x) - WR[0], y - WR[1], z - WR[2]];
  return [dot(p, D), dot(p, F), dot(p, I)];
};
const at = (d, f, i) => [0, 1, 2].map(k => WR[k] + D[k] * d + F[k] * f + I[k] * i);
export const upper = (x, y, z) => limb(Math.abs(x), y, z, SH, EL, [0.053, 0.049, 0.043, 0.038, 0.0355]);
const WE = [0, 1, 2].map(i => WR[i] + D[i] * 0.04);
export const fore = (x, y, z) => limb(Math.abs(x), y, z, EL, WE, [0.0355, 0.0372, 0.035, 0.0285, 0.0232, 0.0222]);
const FI = [
  [0.0275, 0.071, 0.0083],
  [0.0092, 0.081, 0.0087],
  [-0.0092, 0.075, 0.0083],
  [-0.0265, 0.058, 0.0074],
].map(([f, l, r]) => [
  at(0.088 - Math.abs(f) * 0.25, f, 0.002),
  at(0.088 + l * 0.52, f * 0.98, 0.009),
  at(0.088 + l * 0.92, f * 0.92, 0.03),
  r,
]);
const TH = [at(0.03, 0.024, 0.006), at(0.066, 0.046, 0.017), at(0.098, 0.047, 0.029)];
export function hand(x, y, z) {
  const [d, f, i] = loc(x, y, z),
    ax = Math.abs(x);
  let h = ell(d, f, i, 0.056, 0, 0, 0.056, 0.0405, 0.0165);
  h = smin(h, ell(d, f, i, 0.004, 0, 0, 0.05, 0.0255, 0.0205), 0.03);
  for (const [a, b, c, r] of FI)
    h = smin(h, smin(cone(ax, y, z, a, b, r * 1.08, r), cone(ax, y, z, b, c, r, r * 0.8), 0.004), 0.009);
  h = smin(
    h,
    smin(cone(ax, y, z, TH[0], TH[1], 0.0135, 0.0102), cone(ax, y, z, TH[1], TH[2], 0.0102, 0.0078), 0.006),
    0.016,
  );
  return Math.max(h, 0.0035 - d);
}
const smax = (a, b, k) => -smin(-a, -b, k);
const limbs = (x, y, z) => smin(upper(x, y, z), Math.max(fore(x, y, z), loc(x, y, z)[0] - 0.001), 0.004);
export const trunk = (x, y, z, fem = 0) => {
  const r = sstep(1.44, SEAM + 0.01, y),
    t = torso(x, y, z, fem) + 0.075 * r * r;
  let d = smin(smin(t, neck(x, y, z), 0.05), legs(x, y, z), 0.035);
  // Just under the joint the neck becomes an exact circle; above it, it narrows and continues inside the head.
  if (y > SEAM - 0.02)
    d = mix(
      d,
      joint(x, z, JOINT - 0.004 * sstep(SEAM - 0.001, SEAM + 0.012, y), fem),
      sstep(SEAM - 0.02, SEAM - 0.003, y),
    );
  return y > SEAM ? Math.max(d, y - SEAM - 0.022) : d;
};
export const figure = (x, y, z, fem = 0) => smin(trunk(x, y, z, fem), limbs(x, y, z), 0.045);
export const body = (x, y, z) => Math.min(figure(x, y, z), hand(x, y, z));
// The women's figure shares the pose but is narrower through the shoulders and waist.
export const FEM = [0.9, 1, 0.95],
  fem = f => (x, y, z) => f(x / FEM[0], y, z / FEM[2], 1) * 0.92;
// Low leather sneaker, one per side.
const HE = [0.107, -0.042],
  TO = [0.123, 0.118],
  AX = (() => {
    const a = TO[0] - HE[0],
      b = TO[1] - HE[1],
      l = Math.hypot(a, b);
    return [a / l, b / l, l];
  })();
export function shoe(x, y, z) {
  x = Math.abs(x);
  const px = x - HE[0],
    pz = z - HE[1],
    u = px * AX[0] + pz * AX[1],
    v = px * AX[1] - pz * AX[0],
    h = clamp(u / AX[2], 0, 1);
  const d2 =
    Math.hypot(u - h * AX[2], v + 0.004 * Math.sin(h * 3.1)) -
    mix(0.0365, 0.046, sstep(0.1, 0.9, h)) +
    0.0055 * Math.sin(h * Math.PI);
  const sole = smax(d2 - 0.0035, Math.abs(y - 0.0135) - 0.0125, 0.005),
    top = mix(0.1, 0.06, sstep(-0.01, 0.115, u));
  let up = smax(d2 + 0.016 * clamp(y / 0.09, 0, 1) ** 2, y - top, 0.035);
  // Tongue, laces and heel tab.
  if (u > 0.03 && u < 0.115) {
    const lace = Math.abs((((u - 0.042) / 0.0135) % 1) - 0.5);
    up -= 0.0022 * sstep(0.28, 0.05, lace) * sstep(0.024, 0.017, Math.abs(v)) * sstep(0.04, 0.055, y);
  }
  up +=
    0.0012 * Math.exp(-(((u - 0.122) / 0.0016) ** 2)) +
    0.0012 *
      Math.exp(-(((Math.abs(v) - 0.023) / 0.0016) ** 2)) *
      sstep(0.03, 0.045, y) *
      sstep(0.12, 0.1, u) *
      sstep(0.02, 0.03, u);
  return Math.max(smin(sole, Math.max(up, 0.004 - y), 0.0025), 0.001 - y);
}

// Relaxed stance: arms are modelled out to the side, then lowered and bent at the elbow.
export const POSE = { 1: { a: 0.37, b: 0.32 }, [-1]: { a: 0.33, b: 0.22 } },
  PV = [0.172, 1.425];
export function poseArm(p, s, k, fore, n) {
  let x = p[0] * s,
    y = p[1],
    z = p[2];
  if (fore) {
    const t = -POSE[s].b * k * fore,
      c = Math.cos(t),
      q = Math.sin(t);
    if (n) {
      [y, z] = [y * c - z * q, y * q + z * c];
    } else {
      const u = y - EL[1],
        w = z - EL[2];
      y = EL[1] + u * c - w * q;
      z = EL[2] + u * q + w * c;
    }
  }
  const t = -POSE[s].a * k,
    c = Math.cos(t),
    q = Math.sin(t);
  if (n) return [(x * c - y * q) * s, x * q + y * c, z];
  const u = x - PV[0],
    w = y - PV[1];
  return [(PV[0] + u * c - w * q) * s, PV[1] + u * q + w * c, z];
}

// Naive surface nets. Returns welded verts and triangles, wound outward.
export function mesh(f, lo, hi, h) {
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / h) + 1),
    [X, Y, Z] = n;
  const v = new Float32Array(X * Y * Z),
    id = (i, j, k) => i + X * (j + Y * k);
  for (let k = 0; k < Z; k++)
    for (let j = 0; j < Y; j++)
      for (let i = 0; i < X; i++) v[id(i, j, k)] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const cell = new Int32Array(X * Y * Z).fill(-1),
    P = [];
  for (let k = 0; k < Z - 1; k++)
    for (let j = 0; j < Y - 1; j++)
      for (let i = 0; i < X - 1; i++) {
        let c = 0,
          sx = 0,
          sy = 0,
          sz = 0;
        const e = (a, b, ax) => {
          const p = v[id(i + a[0], j + a[1], k + a[2])],
            q = v[id(i + b[0], j + b[1], k + b[2])];
          if (p < 0 === q < 0) return;
          const t = p / (p - q);
          c++;
          sx += a[0] + (ax === 0 ? t : 0);
          sy += a[1] + (ax === 1 ? t : 0);
          sz += a[2] + (ax === 2 ? t : 0);
        };
        for (let a = 0; a < 2; a++)
          for (let b = 0; b < 2; b++) {
            e([0, a, b], [1, a, b], 0);
            e([a, 0, b], [a, 1, b], 1);
            e([a, b, 0], [a, b, 1], 2);
          }
        if (!c) continue;
        cell[id(i, j, k)] = P.length / 3;
        P.push(lo[0] + (i + sx / c) * h, lo[1] + (j + sy / c) * h, lo[2] + (k + sz / c) * h);
      }
  const T = [],
    quad = (a, b, c, d, flip, alt) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (flip) [b, d] = [d, b];
      alt ? T.push(a, b, c, a, c, d) : T.push(a, b, d, b, c, d);
    };
  for (let k = 1; k < Z - 1; k++)
    for (let j = 1; j < Y - 1; j++)
      for (let i = 1; i < X - 1; i++) {
        const s = v[id(i, j, k)] < 0,
          alt = (i + j + k) & 1;
        if (s !== v[id(i + 1, j, k)] < 0)
          quad(
            cell[id(i, j, k)],
            cell[id(i, j - 1, k)],
            cell[id(i, j - 1, k - 1)],
            cell[id(i, j, k - 1)],
            s ? 1 : 0,
            alt,
          );
        if (s !== v[id(i, j + 1, k)] < 0)
          quad(
            cell[id(i, j, k)],
            cell[id(i, j, k - 1)],
            cell[id(i - 1, j, k - 1)],
            cell[id(i - 1, j, k)],
            s ? 1 : 0,
            alt,
          );
        if (s !== v[id(i, j, k + 1)] < 0)
          quad(
            cell[id(i, j, k)],
            cell[id(i - 1, j, k)],
            cell[id(i - 1, j - 1, k)],
            cell[id(i, j - 1, k)],
            s ? 1 : 0,
            alt,
          );
      }
  const out = { P: Float32Array.from(P), T: Uint32Array.from(T) };
  // Orientation check against the field gradient.
  let vote = 0;
  for (let t = 0; t < out.T.length; t += 300) {
    const [a, b, c] = [out.T[t] * 3, out.T[t + 1] * 3, out.T[t + 2] * 3],
      q = out.P;
    const ux = q[b] - q[a],
      uy = q[b + 1] - q[a + 1],
      uz = q[b + 2] - q[a + 2],
      wx = q[c] - q[a],
      wy = q[c + 1] - q[a + 1],
      wz = q[c + 2] - q[a + 2];
    const g = grad(f, q[a], q[a + 1], q[a + 2]);
    vote += Math.sign((uy * wz - uz * wy) * g[0] + (uz * wx - ux * wz) * g[1] + (ux * wy - uy * wx) * g[2]);
  }
  if (vote < 0)
    for (let t = 0; t < out.T.length; t += 3) {
      const s = out.T[t + 1];
      out.T[t + 1] = out.T[t + 2];
      out.T[t + 2] = s;
    }
  return out;
}
export function grad(f, x, y, z, e = 0.002) {
  const gx = f(x + e, y, z) - f(x - e, y, z),
    gy = f(x, y + e, z) - f(x, y - e, z),
    gz = f(x, y, z + e) - f(x, y, z - e),
    l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}
export function edgesOf(T) {
  const m = new Map(),
    K = 2 ** 26;
  for (let t = 0; t < T.length; t += 3)
    for (let i = 0; i < 3; i++) {
      const a = T[t + i],
        b = T[t + ((i + 1) % 3)],
        o = T[t + ((i + 2) % 3)],
        k = a < b ? a * K + b : b * K + a;
      const e = m.get(k);
      if (e) e.o.push(o);
      else m.set(k, { a, b, o: [o] });
    }
  return [...m.values()];
}
export function normals(P, T) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3,
      b = T[t + 1] * 3,
      c = T[t + 2] * 3;
    const ux = P[b] - P[a],
      uy = P[b + 1] - P[a + 1],
      uz = P[b + 2] - P[a + 2],
      wx = P[c] - P[a],
      wy = P[c + 1] - P[a + 1],
      wz = P[c + 2] - P[a + 2];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[i + k] += n[k];
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l;
    N[i + 1] /= l;
    N[i + 2] /= l;
  }
  return N;
}
