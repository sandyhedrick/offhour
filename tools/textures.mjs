// Tileable material maps. Packing: R = tone, G/B = tangent normal xy. All generated, no photographs.
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
const out = new URL('../public/tex/', import.meta.url);
mkdirSync(out, { recursive: true });
const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const sm = t => t * t * t * (t * (t * 6 - 15) + 10),
  mod = (a, n) => ((a % n) + n) % n,
  cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  ss = (a, b, x) => {
    const t = cl((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
const vn = (u, v, fx, fy, s) => {
  const x = u * fx,
    y = v * fy,
    i = Math.floor(x),
    j = Math.floor(y),
    a = sm(x - i),
    b = sm(y - j),
    h = (p, q) => hash(mod(p, fx), mod(q, fy), s);
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
};
const fbm = (u, v, fx, fy, s, o = 5, g = 0.5) => {
  let r = 0,
    a = 1,
    w = 0;
  for (let k = 0; k < o; k++) {
    r += a * vn(u, v, fx << k, fy << k, s + k);
    w += a;
    a *= g;
  }
  return r / w;
};
async function make(name, N, f, str) {
  const H = new Float32Array(N * N),
    C = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const [h, c] = f(x / N, y / N);
      H[y * N + x] = h;
      C[y * N + x] = c;
    }
  const o = Buffer.alloc(N * N * 3);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x,
        dx = (H[y * N + ((x + 1) % N)] - H[y * N + ((x + N - 1) % N)]) * str,
        dy = (H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x]) * str,
        l = Math.hypot(dx, dy, 1);
      o[i * 3] = cl(C[i]) * 255;
      o[i * 3 + 1] = ((-dx / l) * 0.5 + 0.5) * 255;
      o[i * 3 + 2] = ((dy / l) * 0.5 + 0.5) * 255;
    }
  const r = await sharp(o, { raw: { width: N, height: N, channels: 3 } })
    .webp({ quality: 86, smartSubsample: true })
    .toFile(new URL(name + '.webp', out).pathname.replace(/^\/(\w:)/, '$1').replace(/%20/g, ' '));
  console.log(name, ((r.size / 1024) | 0) + 'KB');
}
const jobs = [
  () =>
    make(
      'plaster',
      1024,
      (u, v) => {
        const w = fbm(u, v, 4, 4, 3, 4) - 0.5,
          a = fbm(u + w * 0.25, v + w * 0.12, 5, 9, 11, 6, 0.55),
          b = fbm(u, v, 48, 60, 31, 4),
          tr = Math.pow(Math.abs(fbm(u + w * 0.3, v, 9, 14, 51, 4) - 0.5) * 2, 0.5);
        return [a * 0.7 + b * 0.18 + tr * 0.12, 0.5 + (a - 0.5) * 0.62 + (b - 0.5) * 0.14 + (tr - 0.55) * 0.1];
      },
      9,
    ),
  () =>
    make(
      'concrete',
      1024,
      (u, v) => {
        const a = fbm(u, v, 3, 3, 5, 7, 0.58),
          b = fbm(u, v, 90, 90, 9, 3),
          p = ss(0.8, 0.9, fbm(u, v, 70, 70, 77, 2)),
          c = ss(0.012, 0, Math.abs(fbm(u + a * 0.1, v, 3, 4, 91, 6, 0.55) - 0.47));
        return [a * 0.3 + b * 0.06 - p * 0.06, 0.5 + (a - 0.5) * 0.95 + (b - 0.5) * 0.16 - p * 0.06 - c * 0.05];
      },
      3,
    ),
  () =>
    make(
      'travertine',
      1024,
      (u, v) => {
        const w = fbm(u, v, 2, 4, 5, 5) - 0.5,
          y = v + w * 0.1,
          bands = fbm(u, y, 2, 26, 9, 5, 0.6),
          fine = fbm(u, y, 6, 90, 19, 3),
          pit = ss(0.7, 0.8, fbm(u, y, 22, 110, 33, 3)) * ss(0.45, 0.6, bands);
        return [bands * 0.12 - pit * 0.5, 0.52 + (bands - 0.5) * 0.85 + (fine - 0.5) * 0.24 - pit * 0.26];
      },
      3,
    ),
  () =>
    make(
      'oak',
      1024,
      (u, v) => {
        const n = 8,
          i = Math.floor(u * n),
          fu = u * n - i,
          off = hash(i, 3, 7),
          vv = v * 2 + off,
          j = Math.floor(vv),
          fv = vv - j,
          id = hash(i, mod(j, 2) + (off > 0.5 ? 2 : 0), 12),
          g = fbm(mod(u + id, 1), mod(v + id * 0.37, 1), 24, 2, 21, 5, 0.6),
          ring = Math.sin((g * 9 + u * 60) * 3.1) * 0.5 + 0.5,
          pore = ss(0.6, 0.85, vn(u, v, 420, 20, 5));
        const gap = Math.max(ss(0.022, 0.006, Math.min(fu, 1 - fu)), ss(0.004, 0.001, Math.min(fv, 1 - fv)));
        return [
          g * 0.06 - pore * 0.03 - gap * 0.5,
          0.52 + (id - 0.5) * 0.26 + (g - 0.5) * 0.5 + (ring - 0.5) * 0.08 - pore * 0.1 - gap * 0.38,
        ];
      },
      4,
    ),
  // Fabrics
  () =>
    make(
      'jersey',
      512,
      (u, v) => {
        const n = 40,
          m = 52,
          x = u * n,
          i = Math.floor(x),
          f = x - i,
          y = v * m + Math.abs(f - 0.5) * 1.5,
          q = y - Math.floor(y),
          l = Math.sin(f * Math.PI) ** 0.6 * (0.55 + 0.45 * Math.sin(q * Math.PI)),
          s = 1 - ss(0.1, 0, Math.abs(f - 0.5)) * 0.5;
        const z = fbm(u, v, 80, 80, 4, 2);
        return [l * s + z * 0.25, 0.5 + (l * s - 0.55) * 0.34 + (fbm(u, v, 6, 6, 8, 4) - 0.5) * 0.18 + (z - 0.5) * 0.2];
      },
      1.5,
    ),
  () =>
    make(
      'chunky',
      512,
      (u, v) => {
        const n = 8,
          m = 14,
          x = u * n,
          i = Math.floor(x),
          f = x - i,
          sd = f < 0.5 ? f * 2 : 2 - f * 2,
          y = v * m + (1 - sd) * 0.9,
          q = y - Math.floor(y),
          a = Math.max(0, 1 - ((sd - 0.52) / 0.5) ** 2),
          l = Math.sqrt(a) * (0.35 + 0.65 * Math.sqrt(Math.sin(q * Math.PI))),
          z = fbm(u, v, 60, 90, 4, 3);
        return [l + z * 0.2, 0.5 + (l - 0.6) * 0.55 + (z - 0.5) * 0.36];
      },
      4,
    ),
  () =>
    make(
      'twill',
      512,
      (u, v) => {
        const a = u * 52 + v * 52,
          f = a - Math.floor(a),
          t = Math.sin(f * Math.PI),
          c = v * 104 - Math.floor(v * 104),
          z = fbm(u, v, 64, 64, 6, 3);
        return [t * 0.8 + Math.sin(c * Math.PI) * 0.25 + z * 0.3, 0.5 + (t - 0.6) * 0.26 + (z - 0.5) * 0.34];
      },
      1.4,
    ),
  () =>
    make(
      'wool',
      512,
      (u, v) => {
        const w = fbm(u, v, 8, 8, 2, 3) - 0.5,
          a = fbm(u + w * 0.1, v + w * 0.13, 40, 40, 6, 4, 0.62),
          b = Math.abs(fbm(u + w * 0.2, v, 30, 60, 16, 4) - 0.5) * 2;
        return [a * 0.8 + b * 0.5, 0.5 + (a - 0.5) * 0.6 + (b - 0.3) * 0.18];
      },
      2.2,
    ),
  () =>
    make(
      'nylon',
      512,
      (u, v) => {
        const g = Math.max(
            ss(0.09, 0.02, Math.abs(u * 20 - Math.round(u * 20))),
            ss(0.09, 0.02, Math.abs(v * 20 - Math.round(v * 20))),
          ),
          a = fbm(u, v, 10, 10, 6, 5, 0.6),
          z = vn(u, v, 256, 256, 9);
        return [a * 1.7 + g * 0.12 + z * 0.05, 0.5 + g * 0.03 + (a - 0.5) * 0.1];
      },
      3.2,
    ),
];
await Promise.all(jobs.map(j => j()));
