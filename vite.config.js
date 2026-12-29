import { defineConfig } from 'vite';
import { pack } from './tools/pack.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
// Dev only: lets the thumbnail tool (src/dev.js) write into public/thumbs.
const saver = {
  name: 'save-thumbs',
  apply: 'serve',
  configureServer(s) {
    s.middlewares.use('/__thumb', (req, res) => {
      const n = new URL(req.url, 'http://x').searchParams.get('n');
      if (req.method !== 'POST' || !/^[a-z]+-\d(-d)?$/.test(n || '')) {
        res.statusCode = 400;
        return res.end();
      }
      const b = [];
      req.on('data', d => b.push(d));
      req.on('end', async () => {
        await mkdir('public/thumbs', { recursive: true });
        await writeFile(`public/thumbs/${n}.webp`, Buffer.concat(b));
        res.end('ok');
      });
    });
  },
};
// Production only: squeezes models and light data; the site unpacks them on arrival.
const packer = {
  name: 'pack-bins',
  apply: 'build',
  closeBundle() {
    pack('dist');
  },
};
export default defineConfig({
  base: './',
  plugins: [saver, packer],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
