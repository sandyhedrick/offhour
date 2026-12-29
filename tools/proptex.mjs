// Prop textures: p_<name>.webp colour (alpha for leaves) and p_<name>_n.webp (R/G surface direction, B roughness).
import sharp from 'sharp';
import { existsSync } from 'node:fs';
const A = 'blender/assets/models/',
  J = {
    boulder: ['namaqualand_boulder_04', '', 1024],
    rock: ['namaqualand_boulder_06', '', 1024],
    lounge: ['mid_century_lounge_chair', '', 1024],
    arm_legs: ['modern_arm_chair_01', '_legs', 512],
    arm_seat: ['modern_arm_chair_01', '_pillow', 1024],
    side: ['side_table_01', '', 512],
    stool: ['wooden_stool_01', '', 512],
    vase_a: ['ceramic_vase_01', '', 512],
    vase_b: ['ceramic_vase_04', '', 512],
    vase_c: ['ceramic_vase_02', '', 512],
    twigs: ['dry_branches_medium_01', '', 512],
    pachira_bark: ['pachira_aquatica_01', '_bark', 512],
    pachira_leaf: ['pachira_aquatica_01', '_leaves', 1024, 1],
    tree_bark: ['island_tree_01', '', 1024],
    tree_leaf: ['island_tree_01', '_leaves', 1024, 1],
    tree_twig: ['island_tree_01', '_branches', 512],
  };
await Promise.all(
  Object.entries(J).map(async ([n, [a, s, N, leaf]]) => {
    const f = k => {
        for (const r of ['1k', '2k']) {
          const p = `${A}${a}/textures/${a}${s}_${k}_${r}.jpg`;
          if (existsSync(p)) return p;
        }
      },
      raw = p => sharp(p).resize(N, N).removeAlpha().raw().toBuffer(),
      col = await raw(f('diff')),
      nor = await raw(f('nor_gl')),
      rg = f('rough') ? await raw(f('rough')) : await raw(f('arm')),
      o = Buffer.alloc(N * N * 3),
      ch = leaf ? 4 : 3,
      c = Buffer.alloc(N * N * ch);
    for (let i = 0; i < N * N; i++) {
      o[i * 3] = nor[i * 3];
      o[i * 3 + 1] = nor[i * 3 + 1];
      o[i * 3 + 2] = rg[i * 3 + 1];
      for (let k = 0; k < 3; k++) c[i * ch + k] = col[i * 3 + k];
      if (leaf) {
        const l = col[i * 3] + col[i * 3 + 1] + col[i * 3 + 2];
        c[i * 4 + 3] = l > 40 ? 255 : 0;
      }
    }
    // Bleed leaf colour outwards so edges don't go dark when shrunk.
    if (leaf)
      for (let it = 0; it < 12; it++) {
        const q = Buffer.from(c);
        for (let y = 1; y < N - 1; y++)
          for (let x = 1; x < N - 1; x++) {
            const i = y * N + x;
            if (q[i * 4] + q[i * 4 + 1] > 30) continue;
            let m = 0,
              r = [0, 0, 0];
            for (const d of [-1, 1, -N, N]) {
              const j = i + d;
              if (q[j * 4] + q[j * 4 + 1] > 30) {
                m++;
                for (let k = 0; k < 3; k++) r[k] += q[j * 4 + k];
              }
            }
            if (m) for (let k = 0; k < 3; k++) c[i * 4 + k] = r[k] / m;
          }
      }
    const a1 = await sharp(c, { raw: { width: N, height: N, channels: ch } })
        .webp({ quality: 80, alphaQuality: 80, exact: true })
        .toFile(`public/tex/p_${n}.webp`),
      b1 = await sharp(o, { raw: { width: N, height: N, channels: 3 } })
        .webp({ quality: 72 })
        .toFile(`public/tex/p_${n}_n.webp`);
    console.log(n, a1.size >> 10, '+', b1.size >> 10, 'KB');
  }),
);
