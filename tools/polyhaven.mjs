// Downloads the CC0 scans used in the store from polyhaven.com into blender/assets. node tools/polyhaven.mjs
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
const MODELS = {
  island_tree_01: '2k',
  jacaranda_tree: '1k',
  namaqualand_boulder_04: '2k',
  namaqualand_boulder_06: '2k',
  mid_century_lounge_chair: '2k',
  modern_arm_chair_01: '2k',
  ceramic_vase_01: '1k',
  ceramic_vase_02: '1k',
  ceramic_vase_04: '1k',
  dry_branches_medium_01: '1k',
  wooden_stool_01: '1k',
  fern_02: '1k',
  pachira_aquatica_01: '1k',
  side_table_01: '1k',
};
const TEX = {
  beige_wall_001: '2k',
  concrete_wall_008: '2k',
  concrete_floor_worn_001: '2k',
  herringbone_parquet: '2k',
  caban: '2k',
  knitted_fleece: '2k',
  cotton_jersey: '2k',
  crepe_satin: '2k',
  stretch_poplin: '2k',
  rough_linen: '2k',
  poly_wool_herringbone: '2k',
  terlenka: '2k',
};
const H = { 'User-Agent': 'store-asset-fetch/1.0' },
  root = new URL('../blender/assets/', import.meta.url),
  jobs = [];
let bytes = 0;
const get = async (url, to) => {
  const f = new URL(to, root);
  if (existsSync(f)) return;
  const r = await fetch(url, { headers: H });
  if (!r.ok) return console.log('FAILED', r.status, url);
  const b = Buffer.from(await r.arrayBuffer());
  mkdirSync(new URL('./', f), { recursive: true });
  writeFileSync(f, b);
  bytes += b.length;
};
const files = async id => {
  const r = await fetch('https://api.polyhaven.com/files/' + id, { headers: H });
  if (!r.ok) {
    console.log('no', id);
    return null;
  }
  return r.json();
};
for (const [id, res] of Object.entries(MODELS)) {
  const f = await files(id);
  const g = f?.gltf?.[res]?.gltf;
  if (!g) {
    console.log('no gltf', id, f && Object.keys(f));
    continue;
  }
  jobs.push(
    [g.url, `models/${id}/${id}.gltf`],
    ...Object.entries(g.include).map(([p, v]) => [v.url, `models/${id}/${p}`]),
  );
}
for (const [id, res] of Object.entries(TEX)) {
  const f = await files(id);
  if (!f) continue;
  for (const [k, out] of [
    ['Diffuse', 'col'],
    ['nor_gl', 'nor'],
    ['Rough', 'rough'],
    ['AO', 'ao'],
    ['Displacement', 'disp'],
  ]) {
    const m = f[k]?.[res]?.jpg;
    m ? jobs.push([m.url, `tex/${id}_${out}.jpg`]) : k !== 'AO' && console.log('no', k, id, Object.keys(f).join());
  }
}
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let j; (j = jobs.shift());) await get(...j);
  }),
);
console.log((bytes / 1e6).toFixed(0) + ' MB');
