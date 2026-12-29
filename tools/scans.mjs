// Packs Poly Haven scans (CC0, in blender/assets/tex) into the store's maps: R = tone, G/B = surface direction.
// Usage: node tools/scans.mjs [name...]
import sharp from 'sharp';
import { existsSync } from 'node:fs';
const src = f =>
    new URL('../blender/assets/tex/' + f, import.meta.url).pathname.replace(/^\/(\w:)/, '$1').replace(/%20/g, ' '),
  out = src('../../../public/tex/');
// name: [scan, size, quality, contrast of the tone]
export const JOBS = {
  jersey: ['cotton_jersey', 1024, 82, 1],
  fleece: ['knitted_fleece', 1024, 80, 1],
  melton: ['caban', 1024, 80, 1],
  poplin: ['stretch_poplin', 1024, 80, 1],
  twill: ['terlenka', 1024, 80, 1],
  tweed: ['poly_wool_herringbone', 1024, 82, 1.2],
  linen: ['rough_linen', 1024, 80, 1.1],
  satin: ['crepe_satin', 1024, 78, 0.8],
  limewash: ['beige_wall_001', 1024, 80, 1],
  concretewall: ['concrete_wall_008', 1024, 80, 1.1],
  wetfloor: ['concrete_floor_worn_001', 1024, 80, 1.1],
  herringbone: ['herringbone_parquet', 2048, 78, 1.25],
};
const want = process.argv.slice(2);
await Promise.all(
  Object.entries(JOBS)
    .filter(([k]) => !want.length || want.includes(k))
    .map(async ([name, [id, N, q, k]]) => {
      if (!existsSync(src(id + '_nor.jpg'))) return console.log('no scan for', name);
      const col = await sharp(src(id + '_col.jpg'))
          .resize(N, N)
          .greyscale()
          .raw()
          .toBuffer(),
        nor = await sharp(src(id + '_nor.jpg'))
          .resize(N, N)
          .removeAlpha()
          .raw()
          .toBuffer(),
        ao = existsSync(src(id + '_ao.jpg'))
          ? await sharp(src(id + '_ao.jpg'))
              .resize(N, N)
              .greyscale()
              .raw()
              .toBuffer()
          : null,
        ch = nor.length / N / N;
      let m = 0;
      for (const v of col) m += Math.pow(v / 255, 2.2);
      m /= col.length;
      let dev = 0;
      const o = Buffer.alloc(N * N * 3);
      for (let i = 0; i < N * N; i++) {
        const l = Math.pow(col[i] / 255, 2.2) / m;
        dev += Math.abs(l - 1);
        o[i * 3] = Math.max(0, Math.min(255, 127.5 * Math.pow(l, k) * (ao ? 0.35 + (0.65 * ao[i]) / 255 : 1)));
        o[i * 3 + 1] = nor[i * ch];
        o[i * 3 + 2] = nor[i * ch + 1];
      }
      const r = await sharp(o, { raw: { width: N, height: N, channels: 3 } })
        .webp({ quality: q, smartSubsample: true })
        .toFile(out + name + '.webp');
      console.log(name, ((r.size / 1024) | 0) + ' KB', 'tone spread', (dev / N / N).toFixed(3));
    }),
);
