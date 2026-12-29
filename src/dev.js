// Dev-only helpers, stripped from production builds. In the console: await dev.thumbs() re-renders every product image.
import { PRODUCTS } from './catalog.js';
const wait = ms => new Promise(r => setTimeout(r, ms));
const V3 = (a, b) => a.map((v, i) => v - b[i]);
window.dev = {
  // Advance the store without waiting for the browser's frame clock (background tabs are throttled).
  async run(ms = 2500) {
    const g = window.g,
      raf = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    const end = performance.now() + ms;
    while (performance.now() < end) {
      g.last = performance.now() - 16;
      g.touch();
      g.frame(performance.now());
      await wait(12);
    }
    window.requestAnimationFrame = raf;
    raf(g.frame);
    return [g.room?.id, g.s, g.busy];
  },
  // Contact sheet of a running transition, for checking motion frame by frame.
  async strip(run, times, cols = 4, w = 400) {
    const g = window.g,
      h = Math.round((w * innerHeight) / innerWidth),
      c = document.createElement('canvas'),
      x = c.getContext('2d');
    c.width = w * cols;
    c.height = h * Math.ceil(times.length / cols);
    const draw = g.draw.bind(g);
    let i = 0,
      t0 = performance.now();
    g.draw = dt => {
      draw(dt);
      if (i < times.length && performance.now() - t0 >= times[i]) {
        x.drawImage(g.canvas, (i % cols) * w, ((i / cols) | 0) * h, w, h);
        i++;
      }
    };
    run(g);
    await this.run(times.at(-1) + 900);
    delete g.draw;
    document.getElementById('strip')?.remove();
    c.id = 'strip';
    c.style.cssText = 'position:fixed;inset:0;z-index:99;width:100%;background:#000';
    c.onclick = () => c.remove();
    document.body.append(c);
    return i;
  },
  // Contact sheet of figures: look([[id, angle, height, distance, field of view], ...], columns)
  async look(list, cols = 4, w = 480, h = 600) {
    const g = window.g;
    g.hold = true;
    const c = document.createElement('canvas'),
      x = c.getContext('2d');
    c.width = w * cols;
    c.height = h * Math.ceil(list.length / cols);
    g.r.setSize(w * 1.5, h * 1.5, false);
    g.post.size(w * 1.5, h * 1.5);
    let i = 0;
    for (const [id, a = 0, y = 1.2, d = 2.1, fov = 34] of list) {
      const R = await g.load(PRODUCTS[id].room);
      g.show(R);
      g.hold = true;
      const s = R.stops.find(s => s.product === id),
        L = s.look,
        b = Math.atan2(s.cam[0] - L[0], s.cam[2] - L[2]) + a,
        m = g.cam,
        Y = y + L[1] - 1.07;
      m.clearViewOffset();
      m.aspect = w / h;
      m.fov = fov;
      m.position.set(L[0] + Math.sin(b) * d, Y + 0.1, L[2] + Math.cos(b) * d);
      m.lookAt(L[0], Y, L[2]);
      m.updateProjectionMatrix();
      m.updateMatrixWorld();
      g.vel = g.pulse = g.bend = 0;
      g.focus = 0;
      g.dist = d;
      g.exposure = R.look.exposure;
      g.paint(m, null);
      x.drawImage(g.canvas, (i % cols) * w, ((i / cols) | 0) * h, w, h);
      i++;
      await wait(0);
    }
    document.getElementById('strip')?.remove();
    c.id = 'strip';
    c.style.cssText = 'position:fixed;inset:0;z-index:99;width:100%;height:100%;object-fit:contain;background:#000';
    c.onclick = () => c.remove();
    document.body.append(c);
    g.hold = false;
    g.resize();
    return i;
  },
  async thumbs(only) {
    const g = window.g;
    g.hold = true;
    let n = 0;
    const W = 960,
      H = 1200,
      out = document.createElement('canvas');
    out.width = 480;
    out.height = 600;
    const x = out.getContext('2d');
    for (const [id, p] of Object.entries(PRODUCTS)) {
      if (only && !only.includes(id)) continue;
      const R = await g.load(p.room);
      g.show(R);
      g.hold = true;
      g.r.setSize(W, H, false);
      g.post.size(W, H);
      R.root.traverse(o => {
        if (o.userData.sign) o.visible = false;
      });
      const s = R.stops.find(s => s.product === id),
        L = s.look,
        c = g.cam,
        low = p.model === 'trousers',
        long = p.model === 'dress' || p.model === 'coat';
      const k = long ? 1 : low ? 0.82 : 0.72,
        y = L[1] - 1.07 + (low ? 0.62 : long ? 1.0 : 1.18);
      c.clearViewOffset();
      c.aspect = W / H;
      c.fov = 44;
      c.position.set(L[0] + (s.cam[0] - L[0]) * k, y + 0.12, L[2] + (s.cam[2] - L[2]) * k);
      c.lookAt(L[0], y, L[2]);
      c.updateProjectionMatrix();
      c.updateMatrixWorld();
      g.vel = g.pulse = g.bend = 0;
      g.focus = 0.75;
      g.dist = Math.hypot(s.cam[0] - L[0], s.cam[2] - L[2]) * k;
      for (let i = 0; i < p.colors.length; i++) {
        g.setColor(id, p.colors[i].hex, true);
        await wait(0);
        g.exposure = R.look.exposure;
        g.paint(c, null);
        x.drawImage(g.canvas, 0, 0, 480, 600);
        const b = await new Promise(r => out.toBlob(r, 'image/webp', 0.86));
        const q = await fetch(`/__thumb?n=${id}-${i}`, { method: 'POST', body: b });
        if (q.ok) n++;
      }
      g.setColor(id, p.colors[0].hex, true);
      // Fabric close-ups.
      const sq = document.createElement('canvas');
      sq.width = sq.height = 640;
      const y2 = L[1] - 1.07 + (low ? 0.5 : 1.24),
        q2 = V3(s.cam, L);
      g.r.setSize(1280, 1280, false);
      g.post.size(1280, 1280);
      c.aspect = 1;
      c.fov = 24;
      const a = Math.atan2(q2[0], q2[2]) + 0.42;
      c.position.set(L[0] + Math.sin(a) * 0.95, y2 + 0.12, L[2] + Math.cos(a) * 0.95);
      c.lookAt(L[0], y2, L[2]);
      if (low) {
        c.position.x += Math.cos(a) * 0.13;
        c.position.z -= Math.sin(a) * 0.13;
      }
      g.focus = 0;
      c.updateProjectionMatrix();
      c.updateMatrixWorld();
      for (let i = 0; i < p.colors.length; i++) {
        g.setColor(id, p.colors[i].hex, true);
        await wait(0);
        g.paint(c, null);
        sq.getContext('2d').drawImage(g.canvas, 0, 0, 640, 640);
        const b = await new Promise(r => sq.toBlob(r, 'image/webp', 0.82));
        if ((await fetch(`/__thumb?n=${id}-${i}-d`, { method: 'POST', body: b })).ok) n++;
      }
      g.setColor(id, p.colors[0].hex, true);
    }
    for (const p of g.rooms.values())
      (await p).root.traverse(o => {
        if (o.userData.sign) o.visible = true;
      });
    g.hold = false;
    g.resize();
    return n;
  },
};
// First view of each room, or any stops: rooms([['atrium', 0], ...])
window.dev.rooms = async (
  list = [
    ['atrium', 0],
    ['soft', 0],
    ['night', 0],
    ['hall', 0],
  ],
  cols = 2,
  w = 800,
  h = 500,
) => {
  const g = window.g;
  g.hold = true;
  const c = document.createElement('canvas'),
    x = c.getContext('2d');
  c.width = w * cols;
  c.height = h * Math.ceil(list.length / cols);
  g.r.setSize(w * 1.5, h * 1.5, false);
  g.post.size(w * 1.5, h * 1.5);
  let i = 0;
  for (const [id, s] of list) {
    const R = await g.load(id);
    g.show(R);
    const p = g.at(R, s),
      m = g.cam;
    m.clearViewOffset();
    m.aspect = w / h;
    m.fov = p.fov;
    m.position.copy(p.p);
    m.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    m.updateProjectionMatrix();
    m.updateMatrixWorld();
    g.vel = g.pulse = g.bend = g.focus = 0;
    g.exposure = R.look.exposure;
    g.paint(m, null);
    x.drawImage(g.canvas, (i % cols) * w, ((i / cols) | 0) * h, w, h);
    i++;
    await wait(0);
  }
  document.getElementById('strip')?.remove();
  c.id = 'strip';
  c.style.cssText = 'position:fixed;inset:0;z-index:99;width:100%;height:100%;object-fit:contain;background:#000';
  c.onclick = () => c.remove();
  document.body.append(c);
  g.hold = false;
  g.resize();
  return i;
};
