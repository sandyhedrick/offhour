// Finds folds in a finished mesh and stores how deep each point sits (-127 ridge .. 127 crease) in the spare byte of the model file.
// Usage on existing models: node tools/cavity.mjs [name...]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export function cavity(P, T, N) {
  const n = P.length / 3,
    out = new Float32Array(n);
  let Q = Float32Array.from(P),
    done = 0;
  for (const [it, unit, w] of [
    [2, 0.0012, 0.45],
    [14, 0.0045, 0.75],
  ]) {
    for (; done < it; done++) {
      const S = Q.slice(),
        m = new Float32Array(n).fill(1);
      for (let t = 0; t < T.length; t += 3)
        for (let k = 0; k < 3; k++) {
          const a = T[t + k],
            b = T[t + ((k + 1) % 3)];
          m[a]++;
          for (let c = 0; c < 3; c++) S[a * 3 + c] += Q[b * 3 + c];
          m[b]++;
          for (let c = 0; c < 3; c++) S[b * 3 + c] += Q[a * 3 + c];
        }
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) S[i * 3 + c] /= m[i];
      Q = S;
    }
    for (let i = 0; i < n; i++) {
      let d = 0;
      for (let c = 0; c < 3; c++) d += (Q[i * 3 + c] - P[i * 3 + c]) * N[i * 3 + c];
      out[i] += Math.tanh(d / unit) * w;
    }
  }
  return out;
}
export function stamp(url) {
  const f = readFileSync(url),
    n = f.readUInt32LE(0),
    m = f.readUInt32LE(4),
    big = f.readUInt32LE(8),
    P = new Float32Array(n * 3),
    N = new Float32Array(n * 3),
    T = new Uint32Array(m),
    o = 16 + n * 16;
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      P[i * 3 + k] = (f.readInt16LE(16 + i * 16 + k * 2) / 32767) * 2.2;
      N[i * 3 + k] = f.readInt8(16 + i * 16 + 12 + k) / 127;
    }
  for (let i = 0; i < m; i++) T[i] = big ? f.readUInt32LE(o + i * 4) : f.readUInt16LE(o + i * 2);
  const c = cavity(P, T, N);
  for (let i = 0; i < n; i++) f.writeInt8(Math.round(Math.max(-1, Math.min(1, c[i])) * 127), 16 + i * 16 + 15);
  writeFileSync(url, f);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const d = new URL('../public/models/', import.meta.url),
    w = process.argv.slice(2);
  for (const f of readdirSync(d)) if (!w.length || w.includes(f.replace('.bin', ''))) stamp(new URL(f, d));
}
