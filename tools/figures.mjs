// Makes the display figures, their heads and shoes, and the garments that hang on the rails.
// Usage: node tools/figures.mjs [name...]
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import * as S from './sdf.mjs';
import { head, EYE } from './head.mjs';
import { stamp } from './cavity.mjs';
const { smin, cone, ell, column, clamp, mix, sstep, arm, armT, isArm, ARM } = S;

const infl = (x, y, z, k) => smin(S.torso(x, y, z), S.neck(x, y, z), 0.05) - k;
const crew =
  (r = 1, dy = 0) =>
  (x, y, z) =>
    Math.min(
      ell(x, y + 0.42 * z, z, 0, 1.575 + dy, 0, 0.094 * r, 0.086 * r, 0.104 * r),
      Math.abs(x) < 0.15 ? 1.575 + dy - y : 1,
    );
// Column prefab: widths interpolated through [y, rx, rz] rows, closed near the shoulders.
const col = rows => (x, y, z) => {
  let i = 0;
  while (i < rows.length - 2 && y < rows[i + 1][0]) i++;
  const a = rows[i],
    b = rows[i + 1],
    t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1),
    s = t * t * (3 - 2 * t);
  const rx = mix(a[1], b[1], s),
    rz = mix(a[2], b[2], s);
  const top = y - (rows[0][0] - 0.28 * Math.abs(x));
  const d = column(x, z, rx, rz, -0.004);
  return top > -0.06 ? -smin(-d, -top, 0.09) : d;
};
const sleeve =
  (r0, r1, r2, k = 0.05) =>
  (d, x, y, z) =>
    smin(d, arm(x, y, z, r0, r1, r2), k);
const top = (rows, slv, k = 0.012) => {
  const c = col(rows);
  return (x, y, z) => slv(smin(c(x, y, z), infl(x, y, z, k), 0.05), x, y, z);
};
const cutTop = (hem, len, nk) => (x, y, z) => Math.min(isArm(x, y) ? len - armT(x, y, z) : y - hem, nk(x, y, z));
const alongArm = (x, dx, dy) => {
  const s = Math.sign(x) || 1;
  return Math.abs(dx * s * 0.5 - dy * 0.86);
};
const hanger = (hem, w) => (x, y, z) => {
  const ax = Math.abs(x);
  return Math.min(
    cone(ax, y, z, [0, 1.475, 0], [w, 1.41, 0.004], 0.022, 0.03),
    Math.max(Math.abs(z) - 0.012, ax - w, y - (1.45 - 0.36 * ax), hem - y),
  );
};
const G = {
  coat_h: {
    lo: [-0.58, 0.3, -0.36],
    hi: [0.58, 1.66, 0.36],
    h: 0.019,
    collide: hanger(0.42, 0.185),
    sdf: top(
      [
        [1.475, 0.21, 0.125],
        [1.25, 0.216, 0.142],
        [0.95, 0.222, 0.156],
        [0.4, 0.262, 0.2],
      ],
      sleeve(0.077, 0.076, 0.07, 0.035),
      0.018,
    ),
    cut: (x, y, z) =>
      Math.min(cutTop(0.52, ARM + 0.012, crew(0.92))(x, y, z), z > 0 && y < 0.93 ? Math.abs(x + 0.03) - 0.007 : 1),
    scale: (x, y, z, dx, dy) =>
      isArm(x, y)
        ? 1 + 0.07 * alongArm(x, dx, dy) ** 2
        : y < 0.95
          ? 1 + ((0.12 * (0.95 - y)) / 0.55) * (1 - Math.abs(dy))
          : 1.0,
    bend: 0.9,
    collar: { up: 0.036, leaf: 0.07, tip: 0.035 },
  },
  shirt_h: {
    lo: [-0.58, 0.55, -0.27],
    hi: [0.58, 1.66, 0.27],
    h: 0.018,
    collide: hanger(0.72, 0.185),
    sdf: top(
      [
        [1.47, 0.206, 0.114],
        [1.25, 0.21, 0.136],
        [0.6, 0.218, 0.148],
      ],
      sleeve(0.075, 0.077, 0.066, 0.035),
      0.014,
    ),
    cut: cutTop(0.83, ARM - 0.012, crew(0.86)),
    scale: (x, y, z, dx, dy) =>
      isArm(x, y) ? (armT(x, y, z) > ARM - 0.05 ? 0.86 : 1 + 0.12 * alongArm(x, dx, dy) ** 2) : 1 + 0.03 * Math.abs(dy),
    bend: 0.6,
    collar: { up: 0.03, leaf: 0.056, tip: 0.026 },
  },
};

function gridSDF(f, lo, hi, h) {
  const n = lo.map((l, i) => Math.ceil((hi[i] - l) / h) + 1),
    v = new Float32Array(n[0] * n[1] * n[2]);
  let p = 0;
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++) v[p++] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const X = n[0],
    XY = n[0] * n[1],
    g = new Float32Array(3);
  return {
    g,
    at(x, y, z) {
      const a = clamp((x - lo[0]) / h, 0, n[0] - 1.001),
        b = clamp((y - lo[1]) / h, 0, n[1] - 1.001),
        c = clamp((z - lo[2]) / h, 0, n[2] - 1.001);
      const i = a | 0,
        j = b | 0,
        k = c | 0,
        u = a - i,
        w = b - j,
        t = c - k,
        o = i + X * j + XY * k;
      const v000 = v[o],
        v100 = v[o + 1],
        v010 = v[o + X],
        v110 = v[o + X + 1],
        v001 = v[o + XY],
        v101 = v[o + XY + 1],
        v011 = v[o + XY + X],
        v111 = v[o + XY + X + 1];
      const x00 = v000 + (v100 - v000) * u,
        x10 = v010 + (v110 - v010) * u,
        x01 = v001 + (v101 - v001) * u,
        x11 = v011 + (v111 - v011) * u;
      const y0 = x00 + (x10 - x00) * w,
        y1 = x01 + (x11 - x01) * w;
      g[0] =
        ((v100 - v000) * (1 - w) + (v110 - v010) * w) * (1 - t) + ((v101 - v001) * (1 - w) + (v111 - v011) * w) * t;
      g[1] = (x10 - x00) * (1 - t) + (x11 - x01) * t;
      g[2] = y1 - y0;
      return y0 + (y1 - y0) * t;
    },
  };
}
function adjacency(n, T) {
  const A = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [T[t], T[t + 1], T[t + 2]];
    A[a].add(b).add(c);
    A[b].add(a).add(c);
    A[c].add(a).add(b);
  }
  return A.map(s => [...s]);
}
function relax(P, T, f, it, fixed) {
  const A = adjacency(P.length / 3, T);
  for (let k = 0; k < it; k++) {
    const Q = P.slice();
    for (let i = 0; i < A.length; i++) {
      if (fixed?.[i] || !A[i].length) continue;
      let x = 0,
        y = 0,
        z = 0;
      for (const j of A[i]) {
        x += Q[j * 3];
        y += Q[j * 3 + 1];
        z += Q[j * 3 + 2];
      }
      const m = A[i].length;
      x = mix(Q[i * 3], x / m, 0.6);
      y = mix(Q[i * 3 + 1], y / m, 0.6);
      z = mix(Q[i * 3 + 2], z / m, 0.6);
      if (f) {
        const d = f(x, y, z),
          g = S.grad(f, x, y, z);
        x -= g[0] * d;
        y -= g[1] * d;
        z -= g[2] * d;
      }
      P[i * 3] = x;
      P[i * 3 + 1] = y;
      P[i * 3 + 2] = z;
    }
  }
}
function compact(P, T) {
  const m = new Int32Array(P.length / 3).fill(-1),
    Q = [];
  const U = T.map(i => {
    if (m[i] < 0) {
      m[i] = Q.length / 3;
      Q.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    }
    return m[i];
  });
  return { P: Float32Array.from(Q), T: Uint32Array.from(U) };
}
function largest(P, T) {
  const r = Array.from({ length: P.length / 3 }, (_, i) => i),
    find = i => {
      while (r[i] !== i) i = r[i] = r[r[i]];
      return i;
    };
  for (let t = 0; t < T.length; t += 3) {
    r[find(T[t])] = find(T[t + 1]);
    r[find(T[t])] = find(T[t + 2]);
  }
  const c = {};
  for (let t = 0; t < T.length; t += 3) {
    const k = find(T[t]);
    c[k] = (c[k] || 0) + 1;
  }
  const best = +Object.entries(c).sort((a, b) => b[1] - a[1])[0][0],
    K = [];
  for (let t = 0; t < T.length; t += 3) if (find(T[t]) === best) K.push(T[t], T[t + 1], T[t + 2]);
  return compact(P, K);
}
function boundary(T) {
  const e = S.edgesOf(T).filter(e => e.o.length === 1),
    dir = new Set();
  for (let t = 0; t < T.length; t += 3) for (let i = 0; i < 3; i++) dir.add(T[t + i] + '_' + T[t + ((i + 1) % 3)]);
  return e.map(({ a, b }) => (dir.has(a + '_' + b) ? [a, b] : [b, a]));
}

function build(name) {
  const g = G[name],
    f = g.sdf;
  let { P, T } = S.mesh(f, g.lo, g.hi, g.h);
  relax(P, T, f, 4);
  const keep = [];
  for (let t = 0; t < T.length; t += 3) {
    let c = [0, 0, 0];
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) c[k] += P[T[t + i] * 3 + k] / 3;
    if (g.cut(...c) > 0) keep.push(T[t], T[t + 1], T[t + 2]);
  }
  ({ P, T } = largest(P, keep));
  const n = P.length / 3,
    onB = new Uint8Array(n);
  boundary(T).forEach(([a, b]) => (onB[a] = onB[b] = 1));
  for (let i = 0; i < n; i++)
    if (onB[i])
      for (let k = 0; k < 4; k++) {
        let x = P[i * 3],
          y = P[i * 3 + 1],
          z = P[i * 3 + 2],
          d = clamp(g.cut(x, y, z) - 0.0004, -0.012, 0.012),
          q = S.grad(g.cut, x, y, z, 0.0015);
        x -= q[0] * d;
        y -= q[1] * d;
        z -= q[2] * d;
        d = f(x, y, z);
        q = S.grad(f, x, y, z);
        P[i * 3] = x - q[0] * d;
        P[i * 3 + 1] = y - q[1] * d;
        P[i * 3 + 2] = z - q[2] * d;
      }
  relax(P, T, f, 6, onB);
  const rest = P.slice();

  // Constraints: stretch along edges, bend across shared edges.
  const E = S.edgesOf(T),
    ci = [],
    cr = [],
    cs = [];
  const add = (a, b, s) => {
    const dx = P[b * 3] - P[a * 3],
      dy = P[b * 3 + 1] - P[a * 3 + 1],
      dz = P[b * 3 + 2] - P[a * 3 + 2],
      l = Math.hypot(dx, dy, dz) || 1e-6;
    const m = g.scale(
      (P[a * 3] + P[b * 3]) / 2,
      (P[a * 3 + 1] + P[b * 3 + 1]) / 2,
      (P[a * 3 + 2] + P[b * 3 + 2]) / 2,
      dx / l,
      dy / l,
      dz / l,
    );
    ci.push(a, b);
    cr.push(l * m);
    cs.push(s);
  };
  const ord = E.map((_, i) => i);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Sweep from the top down: one pass then carries support from the shoulders to the hem.
  ord.sort((i, j) => P[E[j].a * 3 + 1] + P[E[j].b * 3 + 1] - (P[E[i].a * 3 + 1] + P[E[i].b * 3 + 1]));
  for (const i of ord) {
    add(E[i].a, E[i].b, 0.95);
    if (E[i].o.length === 2) add(E[i].o[0], E[i].o[1], 0.045 * g.bend);
  }
  const C = Uint32Array.from(ci),
    R = Float32Array.from(cr),
    K = Float32Array.from(cs),
    V = new Float32Array(n * 3),
    O = new Float32Array(n * 3);
  const col3 = gridSDF(g.collide, [-0.6, -0.06, -0.3], [0.6, 2, 0.3], 0.009);
  for (let i = 0; i < n; i++) {
    const a =
        0.0025 *
          Math.sin(P[i * 3] * 41 + 2 * Math.sin(P[i * 3 + 1] * 17)) *
          Math.cos(P[i * 3 + 2] * 37 + P[i * 3 + 1] * 9) +
        (rnd() - 0.5) * 0.0008,
      q = S.grad(f, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    for (let k = 0; k < 3; k++) P[i * 3 + k] += q[k] * a;
  }
  const FR = 130,
    SUB = 8,
    dt = 1 / 60 / SUB,
    sep = g.h * 0.82,
    H = sep;
  let pairs = new Int32Array(0);
  for (let fr = 0; fr < FR; fr++) {
    // Self collision candidates refreshed every other frame through a spatial hash.
    if (fr % 3 === 0) {
      const map = new Map(),
        key = (a, b, c) => (a + 512) * 1048576 + (b + 512) * 1024 + (c + 512),
        list = [];
      for (let i = 0; i < n; i++) {
        const k = key(Math.floor(P[i * 3] / H), Math.floor(P[i * 3 + 1] / H), Math.floor(P[i * 3 + 2] / H));
        const b = map.get(k);
        b ? b.push(i) : map.set(k, [i]);
      }
      for (let i = 0; i < n; i++) {
        const a = Math.floor(P[i * 3] / H),
          b = Math.floor(P[i * 3 + 1] / H),
          c = Math.floor(P[i * 3 + 2] / H);
        for (let u = -1; u < 2; u++)
          for (let v = -1; v < 2; v++)
            for (let w = -1; w < 2; w++) {
              const q = map.get(key(a + u, b + v, c + w));
              if (q)
                for (const j of q)
                  if (j > i) {
                    const r = Math.hypot(
                      rest[i * 3] - rest[j * 3],
                      rest[i * 3 + 1] - rest[j * 3 + 1],
                      rest[i * 3 + 2] - rest[j * 3 + 2],
                    );
                    if (r > g.h * 3) list.push(i, j);
                  }
            }
      }
      pairs = Int32Array.from(list);
    }
    const damp = fr > FR - 40 ? 0.97 : 0.9965;
    for (let s = 0; s < SUB; s++) {
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 3; k++) {
          const q = i * 3 + k;
          O[q] = P[q];
          const a = k === 1 ? -2.4 : 0;
          V[q] = (V[q] + a * dt) * damp;
          P[q] += V[q] * dt;
        }
      for (let it = 0; it < 5; it++)
        for (let e = 0; e < R.length; e++) {
          const c = it % 2 ? R.length - 1 - e : e;
          const a = C[c * 2] * 3,
            b = C[c * 2 + 1] * 3,
            dx = P[b] - P[a],
            dy = P[b + 1] - P[a + 1],
            dz = P[b + 2] - P[a + 2],
            l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9,
            w = ((l - R[c]) / l) * 0.5 * K[c];
          P[a] += dx * w;
          P[a + 1] += dy * w;
          P[a + 2] += dz * w;
          P[b] -= dx * w;
          P[b + 1] -= dy * w;
          P[b + 2] -= dz * w;
        }
      if (s % 3 === 0)
        for (let c = 0; c < pairs.length; c += 2) {
          const a = pairs[c] * 3,
            b = pairs[c + 1] * 3,
            dx = P[b] - P[a],
            dy = P[b + 1] - P[a + 1],
            dz = P[b + 2] - P[a + 2],
            l2 = dx * dx + dy * dy + dz * dz;
          if (l2 < sep * sep && l2 > 1e-12) {
            const l = Math.sqrt(l2),
              w = ((l - sep) / l) * 0.3;
            P[a] += dx * w;
            P[a + 1] += dy * w;
            P[a + 2] += dz * w;
            P[b] -= dx * w;
            P[b + 1] -= dy * w;
            P[b + 2] -= dz * w;
          }
        }
      for (let i = 0; i < n; i++) {
        const q = i * 3;
        const d = col3.at(P[q], P[q + 1], P[q + 2]) - 0.0045;
        if (d < 0) {
          const m = col3.g,
            l = Math.hypot(m[0], m[1], m[2]) || 1;
          P[q] -= (m[0] / l) * d;
          P[q + 1] -= (m[1] / l) * d;
          P[q + 2] -= (m[2] / l) * d;
          for (let k = 0; k < 3; k++) P[q + k] += (O[q + k] - P[q + k]) * 0.35;
        }
        if (P[q + 1] < 0.004) {
          P[q + 1] = 0.004;
          P[q] = mix(P[q], O[q], 0.5);
          P[q + 2] = mix(P[q + 2], O[q + 2], 0.5);
        }
        for (let k = 0; k < 3; k++) V[q + k] = clamp((P[q + k] - O[q + k]) / dt, -3, 3);
      }
    }
  }
  let bad = 0;
  for (const v of P) if (!Number.isFinite(v) || Math.abs(v) > 2.2) bad++;
  // Light fairing that keeps silhouettes.
  relax(P, T, null, 2, onB);
  const BN = Array.from({ length: n }, () => []);
  boundary(T).forEach(([a, b]) => {
    BN[a].push(b);
    BN[b].push(a);
  });
  const loopSmooth = (A3, it) => {
    for (let k = 0; k < it; k++) {
      const Q = A3.slice();
      for (let i = 0; i < n; i++)
        if (BN[i].length === 2)
          for (let c = 0; c < 3; c++)
            A3[i * 3 + c] = Q[i * 3 + c] * 0.5 + (Q[BN[i][0] * 3 + c] + Q[BN[i][1] * 3 + c]) * 0.25;
    }
  };
  loopSmooth(P, 6);

  // Hem allowance: turn open edges inward so the cloth reads with thickness.
  let Pa = [...P],
    Ra = [...rest],
    Ta = [...T];
  const N0 = S.normals(P, T),
    B = boundary(T),
    A = adjacency(n, T),
    ring = [new Map(), new Map(), new Map()];
  const inward = i => {
    const v = [0, 0, 0];
    for (const j of A[i])
      if (!onB[j]) for (let k = 0; k < 3; k++) v[k] += P[j * 3 + k] - P[i * 3 + k];
    const l = Math.hypot(...v) || 1;
    return v.map(q => q / l);
  };
  const IN = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) if (onB[i]) IN.set(inward(i), i * 3);
  loopSmooth(IN, 8);
  loopSmooth(N0, 8);
  const rv = (i, lv) => {
    const m = ring[lv];
    if (m.has(i)) return m.get(i);
    const d = IN.subarray(i * 3, i * 3 + 3),
      t = name[0] === 'c' ? 0.0035 : 0.0025,
      [a, b] = [
        [-0.0012, 0.5],
        [0.002, 1],
        [0.013, 1.7],
      ][lv],
      id = Pa.length / 3;
    for (let k = 0; k < 3; k++) {
      Pa.push(P[i * 3 + k] + d[k] * a - N0[i * 3 + k] * t * b);
      Ra.push(rest[i * 3 + k]);
    }
    m.set(i, id);
    return id;
  };
  for (const [a, b] of B) {
    let p = a,
      q = b;
    for (let l = 0; l < 3; l++) {
      const c = rv(a, l),
        d = rv(b, l);
      Ta.push(p, c, q, q, c, d);
      p = c;
      q = d;
    }
  }

  if (g.collar) {
    const bins = 72,
      acc = Array.from({ length: bins }, () => [0, 0, 0]);
    for (let i = 0; i < n; i++)
      if (onB[i] && rest[i * 3 + 1] > 1.42 && Math.abs(rest[i * 3]) < 0.12) {
        const b = (((Math.atan2(P[i * 3], P[i * 3 + 2]) / (2 * Math.PI) + 1) % 1) * bins) | 0;
        acc[b][0] += Math.hypot(P[i * 3], P[i * 3 + 2]);
        acc[b][1] += P[i * 3 + 1];
        acc[b][2]++;
      }
    let prof = acc.map((a, i) => {
      let r = 0,
        y = 0,
        c = 0;
      for (let k = -5, e = 5; k <= e; k++) {
        if (k === e && !c && e < 40) e++;
        const q = acc[(i + k + bins) % bins];
        r += q[0];
        y += q[1];
        c += q[2];
      }
      return [r / c, y / c];
    });
    prof = prof.map(([r, y], i) => {
      const m = prof[(bins - 1 - i + bins) % bins];
      return [(r + m[0]) / 2, (y + m[1]) / 2];
    });
    const top = [];
    for (let i = 0; i < n; i++) if (P[i * 3 + 1] > 1.3) top.push(i * 3);
    const cs = g.collar,
      U = 96,
      Vn = 14,
      ga = 0.1,
      cp = [],
      ct = [];
    for (let u = 0; u <= U; u++) {
      const th = ga + ((2 * Math.PI - 2 * ga) * u) / U,
        b = (th / (2 * Math.PI)) * bins,
        i0 = Math.floor(b) % bins,
        i1 = (i0 + 1) % bins,
        fr = b % 1,
        r = mix(prof[i0][0], prof[i1][0], fr),
        y = mix(prof[i0][1], prof[i1][1], fr);
      const front = Math.pow(Math.max(0, Math.cos(th)), 5),
        leaf = cs.leaf + cs.tip * front,
        up = cs.up * (1 - 0.45 * front);
      for (let v = 0; v <= Vn; v++) {
        const t = v / Vn;
        let rr, yy;
        if (t < 0.36) {
          const s = t / 0.36;
          rr = r + 0.002 - 0.004 * s;
          yy = y - 0.006 + up * s;
        } else {
          const s = (t - 0.36) / 0.64,
            fold = Math.sin((Math.min(1, s * 3) * Math.PI) / 2);
          rr = r - 0.002 + 0.01 * fold + leaf * 0.62 * s;
          yy = y - 0.006 + up + 0.003 * Math.sin(Math.min(1, s * 4) * Math.PI) - leaf * 0.86 * s;
        }
        const spread = t > 0.36 ? 0.16 * front * (t - 0.36) * (th < Math.PI ? 1 : -1) : 0;
        let x = Math.sin(th + spread) * rr,
          z = Math.cos(th + spread) * rr;
        if (t > 0.4)
          for (let k = 0; k < 8; k++) {
            const d = f(x, yy, z) - 0.011;
            if (d >= 0) break;
            const q = S.grad(f, x, yy, z);
            x -= q[0] * d;
            yy -= q[1] * d;
            z -= q[2] * d;
          }
        // Rest the leaf on the draped cloth rather than on the pattern shape.
        if (t > 0.5)
          for (let k = 0; k < 3; k++) {
            let bd = 1e9,
              b = 0;
            for (const j of top) {
              const d = (P[j] - x) ** 2 + (P[j + 1] - yy) ** 2 + (P[j + 2] - z) ** 2;
              if (d < bd) {
                bd = d;
                b = j;
              }
            }
            const d = (x - P[b]) * N0[b] + (yy - P[b + 1]) * N0[b + 1] + (z - P[b + 2]) * N0[b + 2],
              e = (clamp(d, 0.005, mix(0.016, 0.0065, (t - 0.5) * 2)) - d) * (d < 0.005 ? 1 : (t - 0.5) * 2);
            x += N0[b] * e;
            yy += N0[b + 1] * e;
            z += N0[b + 2] * e;
          }
        cp.push(x, yy, z);
      }
    }
    for (let u = 0; u < U; u++)
      for (let v = 0; v < Vn; v++) {
        const a = u * (Vn + 1) + v,
          b = a + Vn + 1;
        ct.push(a, b, a + 1, a + 1, b, b + 1);
      }
    for (let k = 0; k < 14; k++) {
      const Q = cp.slice();
      for (let u = 1; u < U; u++)
        for (let v = 6; v < Vn; v++)
          for (let c = 0; c < 3; c++) {
            const a = (u * (Vn + 1) + v) * 3 + c;
            cp[a] = Q[a] * 0.5 + (Q[a - (Vn + 1) * 3] + Q[a + (Vn + 1) * 3] + Q[a - 3] + Q[a + 3]) * 0.125;
          }
      // Edges are faired along their own length, keeping the four corners.
      const line = (i, j, k) => {
          for (let c = 0; c < 3; c++) cp[j * 3 + c] = Q[j * 3 + c] * 0.4 + (Q[i * 3 + c] + Q[k * 3 + c]) * 0.3;
        },
        W = Vn + 1;
      for (let u = 1; u < U; u++) line((u - 1) * W + Vn, u * W + Vn, (u + 1) * W + Vn);
      for (const u of [0, 1, U - 1, U]) for (let v = 1; v < Vn; v++) line(u * W + v - 1, u * W + v, u * W + v + 1);
    }
    const Cp = Float32Array.from(cp),
      Cn = S.normals(Cp, ct),
      m = Cp.length / 3,
      o = Pa.length / 3;
    // Rest y is shifted by +10 cm so the shader can tell collar cloth from the body.
    for (const s of [1, -1])
      for (let i = 0; i < m; i++)
        for (let k = 0; k < 3; k++) {
          Pa.push(Cp[i * 3 + k] + Cn[i * 3 + k] * 0.0018 * s);
          Ra.push(Cp[i * 3 + k] + (k === 1 ? 0.3 : 0));
        }
    for (let t = 0; t < ct.length; t += 3)
      Ta.push(o + ct[t], o + ct[t + 1], o + ct[t + 2], o + m + ct[t], o + m + ct[t + 2], o + m + ct[t + 1]);
    for (const [a, b] of boundary(ct)) Ta.push(o + a, o + m + a, o + b, o + b, o + m + a, o + m + b);
  }
  Pa = Float32Array.from(Pa);
  Ta = Uint32Array.from(Ta);
  let ext = [9, -9, 9, -9, 9, -9];
  for (let i = 0; i < Pa.length; i += 3)
    for (let k = 0; k < 3; k++) {
      ext[k * 2] = Math.min(ext[k * 2], Pa[i + k]);
      ext[k * 2 + 1] = Math.max(ext[k * 2 + 1], Pa[i + k]);
    }
  return { P: Pa, R: Float32Array.from(Ra), T: Ta, info: `bad=${bad} ext=${ext.map(v => v.toFixed(2))}` };
}
// Display figure: body plus two finer hands, joined at the wrist. The women's figure is the same pose, scaled and reshaped.
function mannequin(fem) {
  const P = [],
    T = [],
    N = [];
  const put = (f, lo, hi, h, flip) => {
    const m = S.mesh(f, lo, hi, h),
      o = P.length / 3;
    relax(m.P, m.T, f, 4);
    for (let i = 0; i < m.P.length; i += 3) {
      const p = [m.P[i], m.P[i + 1], m.P[i + 2]],
        n = S.grad(f, ...p, 0.0015);
      if (flip) {
        p[0] *= -1;
        n[0] *= -1;
      }
      P.push(...p);
      N.push(...n);
    }
    for (let t = 0; t < m.T.length; t += 3)
      flip ? T.push(o + m.T[t], o + m.T[t + 2], o + m.T[t + 1]) : T.push(o + m.T[t], o + m.T[t + 1], o + m.T[t + 2]);
  };
  put((x, y, z) => S.figure(x, y, z, fem), [-0.53, -0.03, -0.18], [0.53, 1.57, 0.2], 0.009);
  const lo = [0.4, 0.76, -0.06],
    hi = [0.6, 1.02, 0.14];
  put(S.hand, lo, hi, 0.0036);
  put(S.hand, lo, hi, 0.0036, true);
  for (let i = 0; i < P.length; i += 3) {
    const [x, y] = [Math.abs(P[i]), P[i + 1]],
      s = Math.sign(P[i]) || 1;
    if (y > 1.5 || y < 0.74) continue;
    const l = y < 1.26 ? 0.213 + (1.26 - y) * 0.36 : 0.213,
      w = sstep(-0.045, 0.03, x - l);
    if (!w) continue;
    const e = sstep(-0.05, 0.05, S.armT(P[i], y, P[i + 2]) - 0.27),
      p = S.poseArm([P[i], y, P[i + 2]], s, w, e),
      n = S.poseArm([N[i], N[i + 1], N[i + 2]], s, w, e, true);
    for (let k = 0; k < 3; k++) {
      P[i + k] = p[k];
      N[i + k] = n[k];
    }
  }
  if (fem)
    for (let i = 0; i < P.length; i += 3) {
      let l = 0;
      for (let k = 0; k < 3; k++) {
        P[i + k] *= S.FEM[k];
        N[i + k] /= S.FEM[k];
        l += N[i + k] ** 2;
      }
      for (let k = 0; k < 3; k++) N[i + k] /= Math.sqrt(l);
    }
  return {
    P: Float32Array.from(P),
    T: Uint32Array.from(T),
    R: Float32Array.from(P),
    N: Float32Array.from(N),
    info: '',
  };
}
// Hard pieces meshed straight from their distance function, with normals taken from it so fine sculpting survives.
function solid(f, lo, hi, h, floor = -1) {
  let m = S.mesh(f, lo, hi, h);
  relax(m.P, m.T, f, 3);
  if (floor > 0) {
    // Heads: trim at the joint, settle the rim on it exactly, then turn it inward so it reads as solid.
    const K = [];
    for (let t = 0; t < m.T.length; t += 3)
      if ((m.P[m.T[t] * 3 + 1] + m.P[m.T[t + 1] * 3 + 1] + m.P[m.T[t + 2] * 3 + 1]) / 3 > floor)
        K.push(m.T[t], m.T[t + 1], m.T[t + 2]);
    m = compact(m.P, K);
    const B = boundary(m.T),
      on = new Uint8Array(m.P.length / 3);
    B.forEach(([a, b]) => (on[a] = on[b] = 1));
    for (let i = 0; i < on.length; i++) if (on[i]) m.P[i * 3 + 1] = floor;
    relax(m.P, m.T, f, 4, on);
    for (let i = 0; i < on.length; i++)
      if (on[i])
        for (let k = 0; k < 4; k++) {
          const d = f(m.P[i * 3], floor, m.P[i * 3 + 2]),
            g = S.grad(f, m.P[i * 3], floor, m.P[i * 3 + 2]);
          m.P[i * 3] -= g[0] * d;
          m.P[i * 3 + 2] -= g[2] * d;
        }
    const P = [...m.P],
      T = [...m.T],
      id = new Map(),
      rim = i => {
        if (!id.has(i)) {
          const x = m.P[i * 3],
            z = m.P[i * 3 + 2] + 0.009,
            l = Math.hypot(x, z);
          id.set(i, P.length / 3);
          P.push(x - (x / l) * 0.005, floor + 0.0012, z - 0.009 - (z / l) * 0.005);
        }
        return id.get(i);
      };
    for (const [a, b] of B) {
      const c = rim(a),
        d = rim(b);
      T.push(a, c, b, b, c, d);
    }
    m = { P: Float32Array.from(P), T: Uint32Array.from(T) };
  }
  const N = new Float32Array(m.P.length);
  for (let i = 0; i < N.length; i += 3) N.set(S.grad(f, m.P[i], Math.max(floor, m.P[i + 1]), m.P[i + 2], 0.0009), i);
  return { ...m, R: m.P, N, info: '' };
}
const FIG = {
  mannequin: () => mannequin(0),
  mannequin_f: () => mannequin(1),
  shoes: () => solid(S.shoe, [-0.19, -0.01, -0.11], [0.19, 0.13, 0.19], 0.0042),
  ...Object.fromEntries(
    ['m', 'f', 'w'].map(k => [
      'head_' + k,
      () => solid(head(k), [-0.13, 1.51, -0.19], [0.13, EYE + 0.14, 0.15], 0.004, S.SEAM),
    ]),
  ),
};
function save(name, { P, R, T }, N) {
  const n = P.length / 3,
    big = n > 65535,
    head = 16,
    out = new ArrayBuffer(head + n * 16 + T.length * (big ? 4 : 2)),
    d = new DataView(out);
  d.setUint32(0, n, true);
  d.setUint32(4, T.length, true);
  d.setUint32(8, big ? 1 : 0, true);
  const q = v => clamp(Math.round((v / 2.2) * 32767), -32767, 32767);
  for (let i = 0; i < n; i++) {
    const o = head + i * 16;
    for (let k = 0; k < 3; k++) {
      d.setInt16(o + k * 2, q(P[i * 3 + k]), true);
      d.setInt16(o + 6 + k * 2, q(R[i * 3 + k]), true);
      d.setInt8(o + 12 + k, Math.round(clamp(N[i * 3 + k], -1, 1) * 127));
    }
  }
  const I = big ? new Uint32Array(out, head + n * 16) : new Uint16Array(out, head + n * 16);
  I.set(T);
  writeFileSync(new URL(`../public/models/${name}.bin`, import.meta.url), new Uint8Array(out));
  stamp(new URL(`../public/models/${name}.bin`, import.meta.url));
  return out.byteLength;
}

if (isMainThread) {
  mkdirSync(new URL('../public/models', import.meta.url), { recursive: true });
  const want = process.argv.slice(2),
    q = want.length ? want : [...Object.keys(FIG), ...Object.keys(G)];
  const run = () => {
    const name = q.shift();
    if (!name) return;
    const w = new Worker(new URL(import.meta.url), { workerData: name });
    w.on('message', m => console.log(m));
    w.on('error', e => console.error(name, e));
    w.on('exit', run);
  };
  for (let i = 0; i < Math.min(12, os.cpus().length >> 1); i++) run();
} else {
  const t0 = Date.now(),
    name = workerData,
    m = FIG[name] ? FIG[name]() : build(name);
  const N = m.N || S.normals(m.P, m.T);
  const b = save(name, m, N);
  parentPort.postMessage(
    `${name}: ${m.P.length / 3} verts, ${m.T.length / 3} tris, ${(b / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)}s ${m.info}`,
  );
}
