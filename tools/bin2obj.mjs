// Model .bin -> .obj, so Blender can read the display figures. node tools/bin2obj.mjs name out.obj
import { readFileSync, writeFileSync } from 'node:fs';
import { parseModel } from '../src/models.js';
const [, , n, out] = process.argv,
  b = readFileSync(new URL(`../public/models/${n}.bin`, import.meta.url)),
  g = parseModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
  P = g.attributes.position.array,
  I = g.index.array,
  L = [];
for (let i = 0; i < P.length; i += 3) L.push(`v ${P[i].toFixed(5)} ${P[i + 1].toFixed(5)} ${P[i + 2].toFixed(5)}`);
for (let i = 0; i < I.length; i += 3) L.push(`f ${I[i] + 1} ${I[i + 1] + 1} ${I[i + 2] + 1}`);
writeFileSync(out, L.join('\n'));
