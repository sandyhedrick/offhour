// Compact binary files: numbers stored as differences, split into byte planes, then deflated. Used by the build (pack) and the site (unpack).
// Layout: 'OFP1', u32 full size, then deflate of the planes. `plan` describes a file as runs of [offset, count, stride, [field widths]].
export const plan = (buf, kind) => {
  if (kind === 'bake') return [[0, buf.byteLength / 6, 6, [1, 1, 1, 1, 1, 1]]];
  const d = new DataView(buf),
    n = d.getUint32(0, true),
    m = d.getUint32(4, true),
    prop = kind === 'prop',
    big = prop ? n > 65535 : d.getUint32(8, true),
    light = prop ? 0 : d.getUint32(12, true),
    w = big ? 4 : 2;
  return [
    [16, n, 16, [2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1]],
    [16 + n * 16, m + light, w, [w]],
  ];
};
const get = (u, o, w) =>
  w === 1 ? u[o] : w === 2 ? u[o] | (u[o + 1] << 8) : u[o] | (u[o + 1] << 8) | (u[o + 2] << 16) | (u[o + 3] << 24);
const bits = w => 32 - w * 8;
export function encode(buf, kind) {
  const u = new Uint8Array(buf),
    out = new Uint8Array(u.length),
    head = kind === 'bake' ? 0 : 16;
  out.set(u.subarray(0, head));
  let p = head;
  for (const [off, n, st, fs] of plan(buf, kind)) {
    let f = 0;
    for (const w of fs) {
      let a = 0;
      for (let i = 0; i < n; i++) {
        const v = get(u, off + i * st + f, w),
          s = ((v - a) << bits(w)) >> bits(w),
          z = (s << 1) ^ (s >> 31);
        a = v;
        for (let k = 0; k < w; k++) out[p + k * n + i] = z >>> (k * 8);
      }
      p += n * w;
      f += w;
    }
  }
  return p === u.length ? out : null;
}
export function decode(src, kind) {
  const out = new Uint8Array(src.length),
    head = kind === 'bake' ? 0 : 16;
  out.set(src.subarray(0, head));
  let p = head;
  for (const [off, n, st, fs] of plan(kind === 'bake' ? src.buffer : out.buffer, kind)) {
    let f = 0;
    for (const w of fs) {
      let a = 0;
      for (let i = 0; i < n; i++) {
        let z = 0;
        for (let k = 0; k < w; k++) z |= src[p + k * n + i] << (k * 8);
        a = (a + ((z >>> 1) ^ -(z & 1))) | 0;
        const o = off + i * st + f;
        for (let k = 0; k < w; k++) out[o + k] = a >>> (k * 8);
      }
      p += n * w;
      f += w;
    }
  }
  return out.buffer;
}
export const kindOf = url => (url.includes('bake/') ? 'bake' : url.includes('/p_') ? 'prop' : 'model');
export async function fetchBin(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const b = await r.arrayBuffer();
  if (new DataView(b).getUint32(0, true) !== 0x3150464f) return b;
  const raw = new Uint8Array(
    await new Response(
      new Blob([new Uint8Array(b, 8)]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
    ).arrayBuffer(),
  );
  return decode(raw, kindOf(url));
}
