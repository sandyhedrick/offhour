// Light on the figures is baked for one pose. To turn a figure, fit the light arriving around it as a smooth
// function of direction (second-order spherical harmonics), then re-aim the baked light by the ratio between
// the direction a point faces now and the one it was baked in. Folds and contact shadows stay as baked.
import * as T from 'three';
const N = 9,
  basis = (x, y, z, b) => {
    b[0] = 1;
    b[1] = x;
    b[2] = y;
    b[3] = z;
    b[4] = x * y;
    b[5] = y * z;
    b[6] = x * z;
    b[7] = 3 * y * y - 1;
    b[8] = x * x - z * z;
    return b;
  };
export const turnUniforms = () => ({
  uTurn: { value: new T.Vector2(1, 0) },
  uSH: { value: Array.from({ length: N }, () => new T.Vector3()) },
  uSD: { value: Array.from({ length: 4 }, () => new T.Vector3()) },
  uMin: { value: new T.Vector3(1, 1, 1) },
});

// Least squares: (rows' W rows) c = rows' W values, for three value columns at once.
function solve(rows, vals, w, n) {
  const m = Array.from({ length: n }, () => new Float64Array(n + 3));
  for (let s = 0; s < w.length; s++)
    for (let i = 0; i < n; i++) {
      const a = rows[s * N + i] * w[s],
        r = m[i];
      for (let j = 0; j < n; j++) r[j] += a * rows[s * N + j];
      for (let k = 0; k < 3; k++) r[n + k] += a * vals[s * 3 + k];
    }
  for (let i = 0; i < n; i++) m[i][i] += w.length * 0.004;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
    [m[i], m[p]] = [m[p], m[i]];
    for (let j = 0; j < n; j++)
      if (j !== i) {
        const f = m[j][i] / m[i][i];
        for (let k = i; k < n + 3; k++) m[j][k] -= f * m[i][k];
      }
  }
  return m.map((r, i) => [r[n] / r[i], r[n + 1] / r[i], r[n + 2] / r[i]]);
}
export function fitLight(meshes, u) {
  const rows = [],
    E = [],
    D = [],
    b = new Float64Array(N),
    v = new T.Vector3();
  for (const m of meshes) {
    const g = m.geometry.attributes,
      c = g.position.count,
      step = Math.max(1, Math.floor(c / 2500));
    for (let i = 0; i < c; i += step) {
      v.fromBufferAttribute(g.normal, i).transformDirection(m.userData.base);
      rows.push(...basis(v.x, v.y, v.z, b));
      for (const a of ['getX', 'getY', 'getZ']) {
        const e = g.aBake[a](i);
        E.push(e * e * 6);
        D.push(g.aDir[a](i));
      }
    }
  }
  const n = E.length / 3,
    w = new Float64Array(n).fill(1);
  let c;
  // Points in folds receive less than their direction should: lean the fit towards the unshadowed ones.
  for (let it = 0; it < 4; it++) {
    c = solve(rows, E, w, N);
    for (let s = 0; s < n; s++) {
      let f = 0,
        e = 0;
      for (let k = 0; k < 3; k++) {
        e += E[s * 3 + k];
        for (let i = 0; i < N; i++) f += rows[s * N + i] * c[i][k];
      }
      w[s] = e < f ? 0.25 : 1;
    }
  }
  c.forEach((q, i) => u.uSH.value[i].set(...q));
  solve(rows, D, w.fill(1), 4).forEach((q, i) => u.uSD.value[i].set(...q));
  const mean = [0, 0, 0];
  E.forEach((e, i) => (mean[i % 3] += e / n));
  u.uMin.value.set(...mean).multiplyScalar(0.12);
}
export const TURN_GLSL = /* glsl */ `
  uniform vec2 uTurn; uniform vec3 uSH[9], uSD[4], uMin;
  vec3 around(vec3 n) { return max(uSH[0] + uSH[1] * n.x + uSH[2] * n.y + uSH[3] * n.z + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * n.x * n.z + uSH[7] * (3. * n.y * n.y - 1.) + uSH[8] * (n.x * n.x - n.z * n.z), uMin); }
  void turned(vec3 n, inout vec3 light, inout vec3 dir) {
    if (uTurn.x > .99999) return;
    n = normalize(n); vec3 o = vec3(uTurn.x * n.x - uTurn.y * n.z, n.y, uTurn.y * n.x + uTurn.x * n.z);
    light *= clamp(around(n) / around(o), .08, 7.); dir += mat3(uSD[1], uSD[2], uSD[3]) * (n - o);
  }`;
