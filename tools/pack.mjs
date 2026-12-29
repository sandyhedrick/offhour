// Packs every model and light file in a build folder and checks that each one unpacks to exactly the same bytes.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { encode, decode, kindOf } from '../src/unpack.js';
export function pack(dir, write = true) {
  let a = 0,
    b = 0;
  for (const d of ['models', 'bake'])
    for (const f of readdirSync(`${dir}/${d}`).filter(f => f.endsWith('.bin'))) {
      const p = `${dir}/${d}/${f}`,
        q = readFileSync(p);
      if (q.readUInt32LE(0) === 0x3150464f) continue;
      const buf = q.buffer.slice(q.byteOffset, q.byteOffset + q.length),
        k = kindOf(`${d}/${f}`),
        e = encode(buf, k);
      if (!e || Buffer.compare(Buffer.from(decode(e.slice(), k)), q)) throw new Error('pack: ' + p);
      const z = deflateRawSync(e, { level: 9 }),
        h = Buffer.alloc(8);
      h.writeUInt32LE(0x3150464f, 0);
      h.writeUInt32LE(q.length, 4);
      if (write) writeFileSync(p, Buffer.concat([h, z]));
      a += q.length;
      b += z.length;
    }
  console.log(`packed ${(a / 1048576).toFixed(1)} MB to ${(b / 1048576).toFixed(1)} MB`);
}
if (process.argv[1]?.endsWith('pack.mjs')) pack(process.argv[2] || 'dist', process.argv[3] !== 'test');
