// Offline path tracer. Bakes bounced light for each room into lightmaps (walls, floor, ceiling)
// and per-vertex data (everything else). Usage: node tools/bake.mjs [room...] [--q=1]
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { parse } from '../src/models.js';
import { buildRoom, MODELS_FOR, UNLIT, CLEAR } from '../src/rooms.js';
const RANGE = 6;
const root = p => fileURLToPath(new URL('../' + p, import.meta.url));

if (isMainThread) {
  const args = process.argv.slice(2),
    Q = +(args.find(a => a.startsWith('--q='))?.slice(4) ?? 1),
    ids = args.filter(a => !a.startsWith('--'));
  const sharp = (await import('sharp')).default;
  mkdirSync(root('public/bake'), { recursive: true });
  const load = n => {
    const b = readFileSync(root(`public/models/${n}.bin`));
    return parse(n, b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  };
  for (const id of ids.length ? ids : Object.keys(MODELS_FOR)) {
    const t0 = Date.now(),
      models = Object.fromEntries(MODELS_FOR[id].map(n => [n, load(n)])),
      r = buildRoom(id, models),
      look = r.look;
    // Collect occluders with a flat albedo per triangle.
    const P = [],
      A = [],
      push = (g, m, col) => {
        const p = g.attributes.position,
          c = g.attributes.color,
          ix = g.index,
          v = new T.Vector3();
        for (let i = 0; i < ix.count; i += 3) {
          for (let k = 0; k < 3; k++) {
            v.fromBufferAttribute(p, ix.getX(i + k)).applyMatrix4(m);
            P.push(v.x, v.y, v.z);
          }
          const j = ix.getX(i);
          c ? A.push(c.getX(j), c.getY(j), c.getZ(j)) : A.push(col.r, col.g, col.b);
        }
      };
    const I4 = new T.Matrix4(),
      C = h => new T.Color(h).multiplyScalar(0.92);
    push(r.S.walls, I4, C(look.wall));
    push(r.S.floor, I4, C(look.floor));
    push(r.S.ceiling, I4, C(look.ceil));
    for (const m of r.meshes) if (!CLEAR.has(m.key)) push(m.geo, m.matrix, null);
    for (const p of r.parts) push(models[p.model], p.matrix, C(p.color));
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(new SharedArrayBuffer(P.length * 4)), 3));
    geo.attributes.position.array.set(P);
    const alb = new Float32Array(new SharedArrayBuffer(A.length * 4));
    alb.set(A);
    const bvh = new MeshBVH(geo, { maxLeafSize: 6, indirect: true, useSharedArrayBuffer: true }),
      ser = MeshBVH.serialize(bvh, { cloneBuffers: false });
    // Sample points.
    const pts = [],
      nor = [],
      sets = [],
      v = new T.Vector3(),
      n = new T.Vector3(),
      nm = new T.Matrix3();
    const S = r.S,
      b = S.bounds,
      sizeW = b.x1 - b.x0,
      sizeD = b.z1 - b.z0,
      R4 = x => Math.max(16, Math.round(x / 4) * 4);
    const lm = (name, w, h, f, mode) => {
      const s = { name, mode, w, h, start: pts.length / 3, n: w * h };
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const q = f((x + 0.5) / w, (y + 0.5) / h);
          pts.push(...q.p);
          nor.push(...q.n);
        }
      sets.push(s);
    };
    const tex = 26,
      lo = 9,
      fl = (u, w) => ({ p: [b.x0 + u * sizeW, 0, b.z0 + w * sizeD], n: [0, 1, 0] }),
      ce = (u, w) => ({ p: [b.x0 + u * sizeW, S.H, b.z0 + w * sizeD], n: [0, -1, 0] });
    for (const [mode, d] of [
      ['D', tex],
      ['I', lo],
    ]) {
      lm('walls', R4(S.per * d), R4(S.H * d), S.wallAt.bind(S), mode);
      lm('floor', R4(sizeW * d * 1.3), R4(sizeD * d * 1.3), fl, mode);
      lm('ceiling', R4(sizeW * d * 0.6), R4(sizeD * d * 0.6), ce, mode);
    }
    const vs = [],
      vert = (g, m, tag) => {
        const p = g.attributes.position,
          q = g.attributes.normal;
        nm.getNormalMatrix(m);
        vs.push({
          g,
          tag,
          fine: !!g.attributes.aRest,
          leaf: tag.startsWith('leaf') || tag.startsWith('door'),
          start: pts.length / 3,
          n: p.count,
        });
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m);
          n.fromBufferAttribute(q, i).applyMatrix3(nm).normalize();
          pts.push(v.x, v.y, v.z);
          nor.push(n.x, n.y, n.z);
        }
      };
    const vStart = pts.length / 3;
    for (const m of r.meshes) if (!UNLIT.has(m.key)) vert(m.geo, m.matrix, m.group + '/' + m.key);
    for (const p of r.parts) vert(models[p.model], p.matrix, p.model);
    const N = pts.length / 3,
      sh = (T0, n) => new T0(new SharedArrayBuffer(n * T0.BYTES_PER_ELEMENT)),
      sp = sh(Float32Array, N * 3),
      sn = sh(Float32Array, N * 3),
      mode = sh(Uint8Array, N),
      D = sh(Float32Array, N * 3),
      I = sh(Float32Array, N * 3),
      dir = sh(Float32Array, N * 3),
      ctr = sh(Int32Array, 1);
    sp.set(pts);
    sn.set(nor);
    mode.fill(3);
    for (const s of sets) mode.fill(s.mode === 'D' ? 1 : 2, s.start, s.start + s.n);
    const nw = Math.min(24, Math.max(1, os.cpus().length - 8));
    let rays = 0;
    await Promise.all(
      Array.from(
        { length: nw },
        (_, k) =>
          new Promise((ok, no) => {
            const w = new Worker(new URL(import.meta.url), {
              workerData: {
                pos: geo.attributes.position.array,
                ser,
                alb,
                sp,
                sn,
                mode,
                D,
                I,
                dir,
                ctr,
                lights: r.lights,
                N,
                Q,
                k,
              },
            });
            w.on('message', m => (rays += m));
            w.on('error', no);
            w.on('exit', ok);
          }),
      ),
    );

    // Lightmaps: sharp direct light plus denoised, upsampled bounce light.
    const enc = x => Math.sqrt(Math.min(1, Math.max(0, x / RANGE)));
    const blur = (src, w, h, wrap, it) => {
      let a = src;
      for (let k = 0; k < it; k++) {
        const o = new Float32Array(a.length);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++)
            for (let c = 0; c < 3; c++) {
              let s = 0,
                m = 0;
              for (let j = -1; j < 2; j++)
                for (let i = -1; i < 2; i++) {
                  let X = x + i,
                    Y = y + j;
                  if (wrap) X = (X + w) % w;
                  if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
                  const g = (i ? 1 : 2) * (j ? 1 : 2);
                  s += a[(Y * w + X) * 3 + c] * g;
                  m += g;
                }
              o[(y * w + x) * 3 + c] = s / m;
            }
        a = o;
      }
      return a;
    };
    for (let k = 0; k < 3; k++) {
      const d = sets[k],
        i = sets[k + 3],
        wrap = k === 0,
        id0 = D.subarray(d.start * 3, (d.start + d.n) * 3),
        ii = blur(I.slice(i.start * 3, (i.start + i.n) * 3), i.w, i.h, wrap, 2),
        db = blur(id0, d.w, d.h, wrap, 1),
        out = Buffer.alloc(d.n * 3);
      for (let y = 0; y < d.h; y++)
        for (let x = 0; x < d.w; x++) {
          const fx = ((x + 0.5) / d.w) * i.w - 0.5,
            fy = ((y + 0.5) / d.h) * i.h - 0.5,
            x0 = Math.floor(fx),
            y0 = Math.floor(fy),
            a = fx - x0,
            e = fy - y0,
            g = (X, Y, c) =>
              ii[
                (Math.min(i.h - 1, Math.max(0, Y)) * i.w +
                  (wrap ? (X + i.w) % i.w : Math.min(i.w - 1, Math.max(0, X)))) *
                  3 +
                  c
              ];
          const dz = Math.random() - 0.5;
          for (let c = 0; c < 3; c++) {
            const q =
              (g(x0, y0, c) * (1 - a) + g(x0 + 1, y0, c) * a) * (1 - e) +
              (g(x0, y0 + 1, c) * (1 - a) + g(x0 + 1, y0 + 1, c) * a) * e;
            out[(y * d.w + x) * 3 + c] = enc(q + db[(y * d.w + x) * 3 + c]) * 255 + dz;
          }
        }
      await sharp(out, { raw: { width: d.w, height: d.h, channels: 3 } })
        .webp({ lossless: true, effort: 5 })
        .toFile(root(`public/bake/${id}-${d.name}.webp`));
    }
    // Vertices: smooth the bounce term over the mesh, then pack rgb + main light direction.
    const nv = N - vStart,
      buf = Buffer.alloc(nv * 6);
    for (const s of vs) {
      const ix = s.g.index.array,
        o = s.start * 3;
      for (let it = 0; it < (s.leaf ? 40 : s.fine ? 14 : 3); it++) {
        const a = new Float32Array(s.n * 3),
          m = new Float32Array(s.n);
        for (let i = 0; i < s.n; i++) {
          m[i] = 1;
          for (let c = 0; c < 3; c++) a[i * 3 + c] = I[o + i * 3 + c];
        }
        for (let t = 0; t < ix.length; t += 3)
          for (let k = 0; k < 3; k++) {
            const p = ix[t + k],
              q = ix[t + ((k + 1) % 3)];
            m[p]++;
            m[q]++;
            for (let c = 0; c < 3; c++) {
              a[p * 3 + c] += I[o + q * 3 + c];
              a[q * 3 + c] += I[o + p * 3 + c];
            }
          }
        for (let i = 0; i < s.n; i++) for (let c = 0; c < 3; c++) I[o + i * 3 + c] = a[i * 3 + c] / m[i];
      }
      // Dense garment meshes need more passes to cover the same distance on the cloth. Main direction is smoothed with the light.
      for (const D2 of s.fine || s.leaf ? [D, dir] : [D])
        for (let it = 0; it < (s.leaf ? 14 : s.tag === 'dress' ? 40 : s.fine ? 9 : 1); it++) {
          const A = D2.slice(o, o + s.n * 3),
            a = A.slice(),
            m = new Float32Array(s.n).fill(1);
          for (let t = 0; t < ix.length; t += 3)
            for (let k = 0; k < 3; k++) {
              const p = ix[t + k],
                q = ix[t + ((k + 1) % 3)];
              m[p] += 0.25;
              m[q] += 0.25;
              for (let c = 0; c < 3; c++) {
                a[p * 3 + c] += A[q * 3 + c] * 0.25;
                a[q * 3 + c] += A[p * 3 + c] * 0.25;
              }
            }
          for (let i = 0; i < s.n; i++) for (let c = 0; c < 3; c++) D2[o + i * 3 + c] = a[i * 3 + c] / m[i];
        }
      for (let i = 0; i < s.n; i++) {
        const e = (s.start - vStart + i) * 6,
          q = o + i * 3,
          l = Math.hypot(dir[q], dir[q + 1], dir[q + 2]) || 1;
        for (let c = 0; c < 3; c++) {
          buf[e + c] = Math.min(255, Math.max(0, enc(D[q + c] + I[q + c]) * 255));
          buf.writeInt8(Math.round((dir[q + c] / l) * 127), e + 3 + c);
        }
      }
    }
    writeFileSync(root(`public/bake/${id}.bin`), buf);
    let mean = 0;
    for (let i = 0; i < sets[1].n * 3; i++) mean += D[sets[1].start * 3 + i];
    mean /= sets[1].n * 3;
    let mi = 0;
    for (let i = 0; i < sets[4].n * 3; i++) mi += I[sets[4].start * 3 + i];
    mi /= sets[4].n * 3;
    console.log(
      `${id}: ${(N / 1000).toFixed(0)}k points, ${(P.length / 9000).toFixed(0)}k tris, ${(rays / 1e6).toFixed(0)}M rays, ${((Date.now() - t0) / 1000).toFixed(1)}s, floor direct ${mean.toFixed(2)} bounce ${mi.toFixed(2)}, verts ${((nv * 6) / 1024).toFixed(0)}KB`,
    );
  }
} else {
  const { pos, ser, alb, sp, sn, mode, D, I, dir, ctr, lights, N, Q, k } = workerData;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  const bvh = MeshBVH.deserialize(ser, geo, { setIndex: false }),
    ray = new T.Ray(),
    O = ray.origin,
    W = ray.direction;
  let rays = 0;
  let sd = 12345 + k * 7919;
  const rnd = () => {
    sd |= 0;
    sd = (sd + 0x6d2b79f5) | 0;
    let t = Math.imul(sd ^ (sd >>> 15), 1 | sd);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const smp = { x: 0, y: 0, z: 0, d: 0, r: 0, g: 0, b: 0 },
    ss = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
  // Area lights use stratified samples, shared out so rooms with many lights cost the same.
  const rects = lights.filter(l => l.type === 'rect').length,
    nRect = Math.max(2, Math.round(Math.sqrt(Math.max(9, 110 / rects) * Q))) ** 2;
  let strat = 0,
    si = 0;
  // Unshadowed contribution of one light sample; radiance is stored divided by pi.
  const light = (L, px, py, pz, nx, ny, nz) => {
    let x, y, z, d, w;
    if (L.type === 'sun') {
      x = L.d[0] + (rnd() - 0.5) * 2 * L.r;
      y = L.d[1] + (rnd() - 0.5) * 2 * L.r;
      z = L.d[2] + (rnd() - 0.5) * 2 * L.r;
      d = 60;
      const c = x * nx + y * ny + z * nz;
      if (c <= 0) return 0;
      w = c / Math.PI;
    } else {
      const a = strat ? (((si % strat) + rnd()) / strat) * 2 - 1 : rnd() * 2 - 1,
        b = strat ? ((((si / strat) | 0) + rnd()) / strat) * 2 - 1 : rnd() * 2 - 1;
      if (L.type === 'rect') {
        x = L.p[0] + a * L.u[0] + b * L.v[0];
        y = L.p[1] + a * L.u[1] + b * L.v[1];
        z = L.p[2] + a * L.u[2] + b * L.v[2];
      } else {
        x = L.p[0] + a * L.r;
        y = L.p[1];
        z = L.p[2] + b * L.r;
      }
      x -= px;
      y -= py;
      z -= pz;
      d = Math.hypot(x, y, z) + 1e-5;
      x /= d;
      y /= d;
      z /= d;
      const c = x * nx + y * ny + z * nz;
      if (c <= 0) return 0;
      if (L.type === 'rect') {
        const e = -(x * L.n[0] + y * L.n[1] + z * L.n[2]);
        if (e <= 0) return 0;
        w = (c * e * L.A) / Math.PI / Math.max(d * d, 0.02);
      } else {
        const e = -(x * L.d[0] + y * L.d[1] + z * L.d[2]);
        if (e <= L.co) return 0;
        w = (c * ss(L.co, L.ci, e)) / (d * d) / Math.PI;
      }
    }
    smp.x = x;
    smp.y = y;
    smp.z = z;
    smp.d = d;
    smp.r = L.c[0] * w;
    smp.g = L.c[1] * w;
    smp.b = L.c[2] * w;
    return smp.r + smp.g + smp.b;
  };
  const vis = (px, py, pz) => {
    O.set(px, py, pz);
    W.set(smp.x, smp.y, smp.z);
    rays++;
    return !bvh.raycastFirst(ray, T.DoubleSide, 0, smp.d - 0.03);
  };
  const keep = {};
  // Pick one light in proportion to its unshadowed strength.
  const oneLight = (px, py, pz, nx, ny, nz, out) => {
    let sum = 0;
    out[0] = out[1] = out[2] = 0;
    for (const L of lights) {
      const w = light(L, px, py, pz, nx, ny, nz);
      if (w <= 0) continue;
      sum += w;
      if (rnd() * sum < w) Object.assign(keep, smp, { w });
    }
    if (!sum) return;
    Object.assign(smp, keep);
    if (vis(px, py, pz)) {
      const s = sum / keep.w;
      out[0] = keep.r * s;
      out[1] = keep.g * s;
      out[2] = keep.b * s;
    }
  };
  const e3 = [0, 0, 0];
  for (;;) {
    const a = Atomics.add(ctr, 0, 256);
    if (a >= N) break;
    for (let i = a; i < Math.min(N, a + 256); i++) {
      const q = i * 3,
        m = mode[i],
        nx = sn[q],
        ny = sn[q + 1],
        nz = sn[q + 2],
        off = m === 3 ? 0.006 : 0.004,
        px = sp[q] + nx * off,
        py = sp[q + 1] + ny * off,
        pz = sp[q + 2] + nz * off;
      let dx = 0,
        dy = 0,
        dz = 0;
      if (m & 1) {
        let r = 0,
          g = 0,
          b = 0;
        for (const L of lights) {
          const ns = L.type === 'rect' ? nRect : L.type === 'sun' ? 16 : 8,
            wn = 1 / ns;
          strat = L.type === 'rect' ? Math.round(Math.sqrt(ns)) : 0;
          for (let s = 0; s < ns; s++) {
            si = s;
            const w = light(L, px, py, pz, nx, ny, nz);
            if (w > 1e-5) {
              if (vis(px, py, pz)) {
                r += smp.r * wn;
                g += smp.g * wn;
                b += smp.b * wn;
                dx += smp.x * w * wn;
                dy += smp.y * w * wn;
                dz += smp.z * w * wn;
              }
            } else if (L.type === 'spot' || L.type === 'sun') {
              if (s > 1 && w === 0) break;
            }
          }
        }
        strat = 0;
        D[q] = r;
        D[q + 1] = g;
        D[q + 2] = b;
      }
      if (m & 2) {
        const ns = Math.round((m === 2 ? 220 : 36) * Q);
        let r = 0,
          g = 0,
          b = 0;
        for (let s = 0; s < ns; s++) {
          let ox = px,
            oy = py,
            oz = pz,
            ax = nx,
            ay = ny,
            az = nz,
            tr = 1,
            tg = 1,
            tb = 1;
          for (let k = 0; k < 4; k++) {
            const u = rnd() * 2 - 1,
              ph = rnd() * 6.2831853,
              h = Math.sqrt(1 - u * u);
            let wx = ax + h * Math.cos(ph) * 0.999,
              wy = ay + u * 0.999,
              wz = az + h * Math.sin(ph) * 0.999;
            const l = Math.hypot(wx, wy, wz);
            wx /= l;
            wy /= l;
            wz /= l;
            O.set(ox, oy, oz);
            W.set(wx, wy, wz);
            rays++;
            const hit = bvh.raycastFirst(ray, T.DoubleSide, 0, 40);
            if (!hit) break;
            const f = hit.faceIndex * 3,
              nn = hit.face.normal,
              sg = nn.x * wx + nn.y * wy + nn.z * wz > 0 ? -1 : 1;
            ax = nn.x * sg;
            ay = nn.y * sg;
            az = nn.z * sg;
            ox = hit.point.x + ax * 0.003;
            oy = hit.point.y + ay * 0.003;
            oz = hit.point.z + az * 0.003;
            tr *= alb[f];
            tg *= alb[f + 1];
            tb *= alb[f + 2];
            oneLight(ox, oy, oz, ax, ay, az, e3);
            const cl = Math.min(1, 9 / (e3[0] + e3[1] + e3[2] + 1e-6)),
              cr = tr * e3[0] * cl,
              cg = tg * e3[1] * cl,
              cb = tb * e3[2] * cl;
            r += cr;
            g += cg;
            b += cb;
            if (k === 0) {
              const w = (cr + cg + cb) / ns;
              dx += wx * w;
              dy += wy * w;
              dz += wz * w;
            }
            if (k > 0) {
              const pz0 = Math.max(tr, tg, tb);
              if (rnd() > pz0) break;
              tr /= pz0;
              tg /= pz0;
              tb /= pz0;
            }
          }
        }
        I[q] = r / ns;
        I[q + 1] = g / ns;
        I[q + 2] = b / ns;
      }
      dir[q] = dx + nx * 0.02;
      dir[q + 1] = dy + ny * 0.02;
      dir[q + 2] = dz + nz * 0.02;
    }
  }
  parentPort.postMessage(rays);
}
