import { BufferGeometry, BufferAttribute } from 'three';
import { fetchBin } from './unpack.js';
const cache = new Map();
export const SCALE = 2.2;
// Layout per vertex (16 bytes): int16 position xyz, int16 rest-pose xyz, int8 normal xyz, int8 fold depth.
// Sewn clothes (4th header word > 0) store flat pattern coordinates instead of a rest pose, plus the distance to the nearest
// seam and to the nearest open edge (values above 250 mark buttons, cords, zips and ribbing), and a second, lighter set of triangles.
export function parseModel(buf) {
  const d = new DataView(buf),
    n = d.getUint32(0, true),
    m = d.getUint32(4, true),
    big = d.getUint32(8, true),
    light = d.getUint32(12, true);
  const i16 = new Int16Array(buf, 16, n * 8),
    i8 = new Int8Array(buf, 16, n * 16),
    P = new Float32Array(n * 3),
    R = new Float32Array(n * 3),
    N = new Float32Array(n * 3),
    C = new Float32Array(n);
  for (let i = 0; i < n; i++) C[i] = i8[i * 16 + 15] / 127;
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      P[i * 3 + k] = (i16[i * 8 + k] / 32767) * SCALE;
      R[i * 3 + k] = (i16[i * 8 + 3 + k] / 32767) * SCALE;
      N[i * 3 + k] = i8[i * 16 + 12 + k] / 127;
    }
  const g = new BufferGeometry(),
    off = 16 + n * 16;
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(N, 3));
  g.setAttribute('aRest', new BufferAttribute(R, 3));
  if (light) {
    const E = new Float32Array(n * 3),
      u8 = new Uint8Array(buf, 16, n * 16);
    for (let i = 0; i < n; i++) {
      const s = u8[i * 16 + 10];
      R[i * 3] = (i16[i * 8 + 3] / 32767) * 2;
      R[i * 3 + 1] = (i16[i * 8 + 4] / 32767) * 2;
      R[i * 3 + 2] = 0;
      E[i * 3] = s > 250 ? 0.05 : s / 5000;
      E[i * 3 + 1] = u8[i * 16 + 11] / 5000;
      E[i * 3 + 2] = s > 250 ? s - 250 : 0;
    }
    g.setAttribute('aEdge', new BufferAttribute(E, 3));
  }
  g.setAttribute('aCav', new BufferAttribute(C, 1));
  g.setIndex(new BufferAttribute(big ? new Uint32Array(buf, off, m) : new Uint16Array(buf, off, m), 1));
  if (light) {
    const l = new BufferAttribute(
      big ? new Uint32Array(buf, off + m * 4, light) : new Uint16Array(buf, off + m * 2, light),
      1,
    );
    g.userData.lod = [g.index, l, l];
  }
  g.computeBoundingSphere();
  return g;
}
// Scanned props: textured, no garment data. Header: points, indices, size in metres.
export function parseProp(buf) {
  const d = new DataView(buf),
    n = d.getUint32(0, true),
    m = d.getUint32(4, true),
    s = d.getFloat32(8, true),
    i16 = new Int16Array(buf, 16, n * 8),
    i8 = new Int8Array(buf, 16, n * 16),
    P = new Float32Array(n * 3),
    N = new Float32Array(n * 3),
    U = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      P[i * 3 + k] = (i16[i * 8 + k] / 32767) * s;
      N[i * 3 + k] = i8[i * 16 + 10 + k] / 127;
    }
    U[i * 2] = i16[i * 8 + 3] / 4096;
    U[i * 2 + 1] = i16[i * 8 + 4] / 4096;
  }
  const g = new BufferGeometry(),
    off = 16 + n * 16;
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(N, 3));
  g.setAttribute('uv', new BufferAttribute(U, 2));
  g.setIndex(new BufferAttribute(n > 65535 ? new Uint32Array(buf, off, m) : new Uint16Array(buf, off, m), 1));
  return g;
}
export const parse = (name, buf) => (name.startsWith('p_') ? parseProp : parseModel)(buf);
export function loadModel(name) {
  if (!cache.has(name))
    cache.set(
      name,
      fetchBin(`${import.meta.env.BASE_URL}models/${name}.bin`).then(b => parse(name, b)),
    );
  return cache.get(name);
}
// Lighter index buffer over the same vertices: points in one small cell that face the same way collapse to a single
// representative, so the two sides of thin cloth (collars, hems) never fuse. Collars and hoods (rest height above 1.7) keep more detail.
export function lighter(g, cell) {
  const P = g.attributes.position.array,
    N = g.attributes.normal.array,
    Q = g.attributes.aRest?.array,
    full = cell,
    I = g.index.array,
    n = P.length / 3,
    rep = new Uint32Array(n),
    map = new Map(),
    same = (a, b) => N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2] > 0;
  for (let i = 0; i < n; i++) {
    cell = Q && Q[i * 3 + 1] > 1.7 ? Math.min(full, 0.009) : full;
    const k =
        (Math.floor(P[i * 3] / cell) + 4096) * 67108864 +
        (Math.floor(P[i * 3 + 1] / cell) + 4096) * 8192 +
        Math.floor(P[i * 3 + 2] / cell) +
        4096,
      list = map.get(k),
      r = list?.find(j => same(i, j));
    if (r === undefined) {
      list ? list.push(i) : map.set(k, [i]);
      rep[i] = i;
    } else rep[i] = r;
  }
  // Merging can fold a triangle inside out; its neighbours already cover that spot.
  const flipped = (a, b, c) => {
    const ux = P[b] - P[a],
      uy = P[b + 1] - P[a + 1],
      uz = P[b + 2] - P[a + 2],
      vx = P[c] - P[a],
      vy = P[c + 1] - P[a + 1],
      vz = P[c + 2] - P[a + 2];
    return (
      (uy * vz - uz * vy) * (N[a] + N[b] + N[c]) +
        (uz * vx - ux * vz) * (N[a + 1] + N[b + 1] + N[c + 1]) +
        (ux * vy - uy * vx) * (N[a + 2] + N[b + 2] + N[c + 2]) <
      0
    );
  };
  const out = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = rep[I[t]],
      b = rep[I[t + 1]],
      c = rep[I[t + 2]];
    if (a !== b && b !== c && a !== c && !flipped(a * 3, b * 3, c * 3)) out.push(a, b, c);
  }
  return new BufferAttribute(n > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1);
}
