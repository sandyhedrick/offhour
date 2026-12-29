// Runtime: loads rooms, walks the camera, runs door transitions, draws reflection + scene + lens.
import * as T from 'three';
import { loadModel, lighter } from './models.js';
import { fetchBin } from './unpack.js';
import { buildRoom, MODELS_FOR, UNLIT, DOOR } from './rooms.js';
import { PRODUCTS, ROOMS, BRAND, ORDER } from './catalog.js';
import {
  G,
  setAniso,
  texturesReady,
  roomUniforms,
  clothMaterial,
  skinMaterial,
  propMaterial,
  surfaceMaterial,
  emissiveMaterial,
} from './materials.js';
import { Post } from './post.js';
import { turnUniforms, fitLight } from './relight.js';

const V = (x, y, z) => new T.Vector3(x, y, z),
  clamp = T.MathUtils.clamp,
  lerp = T.MathUtils.lerp,
  damp = T.MathUtils.damp;
const ss = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  },
  wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const io = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const cr = (a, b, c, d, t) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
const BASE = import.meta.env.BASE_URL,
  SANS = '"Hanken Grotesk Variable", system-ui, sans-serif',
  SERIF = '"Bodoni Moda Variable", Didot, serif';

// Product framing: how far to raise the aim point (m) and how close to step in.
const FRAME = { top: [0.23, 0.68], coat: [0.06, 0.8], dress: [-0.05, 0.88], trousers: [-0.42, 0.72] };
const ZOOM = 4.5,
  TAU = Math.PI * 2;
export class Gallery extends EventTarget {
  constructor(canvas) {
    super();
    this.canvas = canvas;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.coarse = matchMedia('(pointer: coarse)').matches;
    const r = (this.r = new T.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    }));
    r.outputColorSpace = T.LinearSRGBColorSpace;
    r.info.autoReset = false;
    r.toneMapping = T.NoToneMapping;
    setAniso(r.capabilities.getMaxAnisotropy());
    this.scene = new T.Scene();
    this.scene.matrixWorldAutoUpdate = true;
    this.cam = new T.PerspectiveCamera(50, 1, 0.05, 60);
    this.mir = new T.PerspectiveCamera();
    this.mir.matrixAutoUpdate = this.mir.matrixWorldAutoUpdate = false;
    this.post = new Post(r);
    G.tRefl.value = this.post.refl.texture;
    this.rooms = new Map();
    this.room = null;
    this.s = 0;
    this.goal = 0;
    this.pose = { p: V(0, 1.6, 0), yaw: 0, pitch: 0, fov: 50 };
    this.vel = 0;
    this.pulse = 0;
    this.ptr = new T.Vector2();
    this.par = new T.Vector2();
    this.orbit = 0;
    this.orbitGoal = 0;
    this.focus = 0;
    this.open = null;
    this.shift = 0;
    this.shiftY = 0;
    this.panel = { x: 0, y: 0 };
    this.lift = 0;
    // Close-up: the visible rectangle within the full view (left, top, width), as fractions.
    this.view = { x: 0, y: 0, k: 1 };
    this.viewGoal = { x: 0, y: 0, k: 1 };
    this.maxDpr = Math.min(devicePixelRatio || 1, this.coarse ? 1.5 : 1.75);
    this.scaleQ = 1;
    this.ft = 16;
    this.wake = 0;
    this.last = performance.now();
    this.anims = new Set();
    this.stats = { frames: 0, cpu: 0 };
    addEventListener('resize', () => this.resize());
    this.resize();
    this.input();
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
  }
  emit(n, d) {
    this.dispatchEvent(new CustomEvent(n, { detail: d }));
  }
  touch(ms = 700) {
    this.wake = Math.max(this.wake, performance.now() + ms);
  }
  resize() {
    const w = Math.max(2, innerWidth),
      h = Math.max(2, innerHeight);
    this.w = w;
    this.h = h;
    this.r.setPixelRatio(1);
    const d = this.maxDpr * this.scaleQ;
    this.r.setSize(Math.round(w * d), Math.round(h * d), false);
    this.post.size(Math.round(w * d), Math.round(h * d));
    this.cam.aspect = w / h;
    this.touch();
  }

  // ---------- loading ----------
  load(id, onStep = () => {}) {
    if (!this.rooms.has(id)) {
      const p = this._load(id, onStep);
      p.catch(() => this.rooms.delete(id));
      this.rooms.set(id, p);
    }
    return this.rooms.get(id);
  }
  async _load(id, step) {
    const names = MODELS_FOR[id],
      total = names.length + 5;
    let n = 0;
    const tick = v => {
      step(++n / total);
      return v;
    };
    const img = s => new T.TextureLoader().loadAsync(`${BASE}bake/${id}-${s}.webp`).then(tick);
    const [bin, walls, floor, ceiling, ...models] = await Promise.all([
      fetchBin(`${BASE}bake/${id}.bin`).then(tick),
      img('walls'),
      img('floor'),
      img('ceiling'),
      ...names.map(m => loadModel(m).then(tick)),
      document.fonts.load(`400 40px ${SANS}`, 'Offhour'),
      document.fonts.load(`500 40px ${SERIF}`, 'Offhour'),
    ]);
    const M = Object.fromEntries(names.map((k, i) => [k, models[i]])),
      R = buildRoom(id, M),
      U = roomUniforms(),
      root = new T.Group();
    R.root = root;
    R.U = U;
    R.M = {};
    let o = 0;
    const u8 = new Uint8Array(bin),
      i8 = new Int8Array(bin);
    walls.wrapS = T.RepeatWrapping;
    for (const t of [walls, floor, ceiling]) {
      t.flipY = false;
      t.generateMipmaps = false;
      t.minFilter = T.LinearFilter;
    }
    const bake = (src, m) => {
      const c = src.attributes.position.count,
        g = new T.BufferGeometry(),
        a = new Uint8Array(c * 4),
        b = new Int8Array(c * 4);
      for (let i = 0; i < c; i++, o += 6)
        for (let k = 0; k < 3; k++) {
          a[i * 4 + k] = u8[o + k];
          b[i * 4 + k] = i8[o + 3 + k];
        }
      for (const [k, v] of Object.entries(src.attributes)) g.setAttribute(k, v);
      g.setIndex(src.index);
      const A = new T.InterleavedBuffer(a, 4),
        B = new T.InterleavedBuffer(b, 4);
      g.setAttribute('aBake', new T.InterleavedBufferAttribute(A, 3, 0, true));
      g.setAttribute('aDir', new T.InterleavedBufferAttribute(B, 3, 0, true));
      g.boundingSphere = src.boundingSphere || (src.computeBoundingSphere(), src.boundingSphere);
      return new T.Mesh(g, m);
    };
    for (const [k, g] of [
      ['walls', R.S.walls],
      ['floor', R.S.floor],
      ['ceiling', R.S.ceiling],
    ]) {
      const m = (R[k] = new T.Mesh(g, surfaceMaterial(U, k, R.look, { walls, floor, ceiling }[k], R.S)));
      root.add(m);
    }
    for (const [d, L, D] of [
      ['in', 'leafIn', 'doorIn'],
      ['out', 'leafOut', 'doorOut'],
    ]) {
      const g = R.doors[d];
      g.group = new T.Group();
      g.swing = new T.Group();
      g.swing.matrixAutoUpdate = false;
      g.swing.matrix.copy(g.leaf);
      g.group.add(g.swing);
      root.add(g.group);
      g.keys = [L, D];
    }
    const mats = {};
    for (const m of R.meshes) {
      const mesh = UNLIT.has(m.key)
        ? new T.Mesh(m.geo, emissiveMaterial(m.key, U))
        : bake(m.geo, (mats[m.group === 'static' ? m.key : 'door' + m.key] ||= propMaterial(U, m.key)));
      // Doors were baked shut; give their hidden faces some spill light for when they swing open.
      if (m.group !== 'static' && mesh.material.uniforms.uFill)
        mesh.material.uniforms.uFill.value.set(R.look.ambient).multiplyScalar(R.id === 'night' ? 4 : 0.34);
      // Clothes on the rails: always a little lighter, much lighter in the floor.
      if (m.group === 'static' && m.key === 'cloth' && m.geo.index) {
        const a = lighter(m.geo, 0.009),
          b = lighter(m.geo, 0.024);
        (R.lod ||= []).push({ g: mesh.geometry, lod: [a, a, b], at: V(0, 0, 0), rail: true });
      }
      const host = m.group.startsWith('leaf')
        ? R.doors[m.group === 'leafIn' ? 'in' : 'out'].swing
        : m.group.startsWith('door')
          ? R.doors[m.group === 'doorIn' ? 'in' : 'out'].group
          : root;
      host.add(mesh);
    }
    R.items = {};
    for (const p of R.people) Object.assign(p, { light: turnUniforms(), meshes: [], turn: 0, turnGoal: 0, spin: 0 });
    for (const p of R.parts) {
      const at = V().setFromMatrixPosition(p.matrix),
        who = R.people.reduce((a, b) =>
          Math.hypot(b.pos[0] - at.x, b.pos[2] - at.z) < Math.hypot(a.pos[0] - at.x, a.pos[2] - at.z) ? b : a,
        );
      const mesh = bake(
        M[p.model],
        p.skin ? skinMaterial(U, p.color, who.light) : clothMaterial(U, p.model, p.fabric, p.color, who.light),
      );
      mesh.userData.base = p.matrix;
      who.meshes.push(mesh);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(p.matrix);
      root.add(mesh);
      if (p.product) R.items[p.product] = mesh;
      const src = M[p.model],
        sewn = src.userData.lod,
        lod = (src.userData.far ||= sewn
          ? [sewn[0], sewn[1], lighter({ attributes: src.attributes, index: sewn[1] }, 0.022)]
          : [src.index, lighter(src, 0.011), lighter(src, 0.02)]);
      (R.lod ||= []).push({ g: mesh.geometry, lod, at: V().setFromMatrixPosition(p.matrix) });
    }
    for (const p of R.people) {
      fitLight(p.meshes, p.light);
      await new Promise(r => setTimeout(r));
    }
    if (o !== u8.length) console.warn(`Light data for "${id}" is out of date. Run: npm run make:light`);
    R.people.forEach(p => {
      p.box = new T.Box3(V(-0.46, 0, -0.26).add(V(p.pos[0], p.pos[1], p.pos[2])), V(0.46, 1.84, 0.26).add(V(...p.pos)));
    });
    for (const t of R.texts) root.add(this.text(t, R));
    // Unwrapped yaw per stop, so the walk always turns the short way round.
    let yaw = null;
    R.stops.forEach(s => {
      const d = V(...s.look).sub(V(...s.cam));
      let y = Math.atan2(-d.x, -d.z);
      s.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      s.yaw = yaw = yaw === null ? y : yaw + wrap(y - yaw);
    });
    await texturesReady();
    this.probe(R);
    step(1);
    return R;
  }
  // One reflection probe per room; also warms up shaders and uploads so the first visit doesn't hitch.
  probe(R) {
    const rt = new T.WebGLCubeRenderTarget(128, {
        type: T.HalfFloatType,
        generateMipmaps: true,
        minFilter: T.LinearMipmapLinearFilter,
      }),
      c = new T.CubeCamera(0.1, 50, rt),
      vis = [...this.scene.children].map(o => [o, o.visible]);
    vis.forEach(([o]) => (o.visible = false));
    const t = R.stops[Math.min(2, R.stops.length - 1)].cam;
    c.position.set(t[0] * 0.5, 1.7, t[2] * 0.5);
    this.scene.add(R.root, c);
    R.root.visible = true;
    R.root.traverse(o => {
      o.frustumCulled = false;
    });
    G.uRes.value.set(128, 128);
    G.uFlip.value = -1;
    R.U.uCam.value.copy(c.position);
    const e = R.U.uEnv.value;
    R.U.uEnv.value = 0;
    R.U.tEnv.value = this.black ||= new T.WebGLCubeRenderTarget(1, { type: T.HalfFloatType }).texture;
    c.update(this.r, this.scene);
    R.U.uEnv.value = e;
    R.U.tEnv.value = rt.texture;
    R.U.uEnvMax.value = 6.5;
    R.U.uEnv.value = R.id === 'night' ? 1.25 : 0.9;
    G.uFlip.value = 1;
    this.scene.remove(c);
    R.root.traverse(o => {
      o.frustumCulled = true;
    });
    R.root.visible = false;
    vis.forEach(([o, v]) => (o.visible = v));
    this.r.setRenderTarget(null);
    this.touch();
  }
  text(t, R) {
    const px = 1600,
      c = document.createElement('canvas'),
      x = c.getContext('2d'),
      title = t.kind === 'title',
      next = ROOMS[R.next],
      here = ROOMS[R.id];
    c.width = px;
    c.height = title ? 760 : 1000;
    x.fillStyle = '#fff';
    x.textBaseline = 'alphabetic';
    if (title) {
      const big = R.id === 'atrium' ? BRAND.name : here.title,
        sub = R.id === 'atrium' ? `${here.title}. ${here.note}` : here.note;
      let s = 420;
      x.font = `500 ${s}px ${SERIF}`;
      s = Math.min(420, (s * 1560) / x.measureText(big).width);
      x.font = `500 ${s}px ${SERIF}`;
      x.letterSpacing = `${-s * 0.045}px`;
      x.fillText(big, 0, 440);
      x.letterSpacing = '0px';
      x.font = `400 76px ${SANS}`;
      x.fillText(sub, 10, 610);
    } else {
      x.font = `400 92px ${SANS}`;
      x.fillText('Next room', 6, 130);
      let s = 330;
      x.font = `500 ${s}px ${SERIF}`;
      s = Math.min(330, (s * 1560) / x.measureText(next.title).width);
      x.font = `500 ${s}px ${SERIF}`;
      x.letterSpacing = `${-s * 0.04}px`;
      x.fillText(next.title, 0, 460);
      x.letterSpacing = '0px';
      x.font = `400 92px ${SANS}`;
      x.fillText(next.name, 6, 620);
    }
    const tx = new T.CanvasTexture(c);
    tx.anisotropy = 8;
    const h = (t.w * c.height) / px,
      g = new T.PlaneGeometry(t.w, h, t.curve ? 40 : 1, 1);
    if (t.curve) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i) / t.curve;
        p.setX(i, Math.sin(a) * t.curve);
        p.setZ(i, t.curve - Math.cos(a) * t.curve);
      }
    }
    const m = new T.Mesh(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        uniforms: {
          t: { value: tx },
          c: { value: new T.Color(R.ink).multiplyScalar(R.id === 'soft' ? 1.05 : R.id === 'night' ? 0.8 : 1) },
        },
        vertexShader:
          'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader:
          'varying vec2 vUv; uniform sampler2D t; uniform vec3 c; void main() { float a = texture2D(t, vUv).a; gl_FragColor = vec4(c, a * .94); }',
      }),
    );
    m.position.set(...t.p);
    m.rotation.y = t.ry;
    m.userData.sign = true;
    return m;
  }
  async start(id) {
    this.show(await this.load(id));
    this.s = this.goal = 0;
    this.follow();
    this.pulse = 1;
    this.anim(this.reduced ? 1 : 2600, t => {
      this.introT = 1 - io(t);
      this.pulse = Math.max(this.pulse, (1 - t) * 0.9);
      this.post.U.uFade.value = 1 - ss(0, 0.45, t);
    });
    this.preload();
  }
  show(R) {
    this.room?.root && (this.room.root.visible = false);
    this.room = R;
    if (!R.root.parent) this.scene.add(R.root);
    R.root.visible = true;
    R.root.position.set(0, 0, 0);
    R.root.rotation.set(0, 0, 0);
    R.root.updateMatrixWorld(true);
    for (const d of ['in', 'out']) {
      R.doors[d].group.visible = true;
      this.swing(R.doors[d], 0);
    }
    this.exposure = R.look.exposure;
    this.bg(R.look.bg);
    this.emit('room', R);
    this.stop = -1;
  }
  bg(c) {
    this.r.setClearColor(new T.Color(c), 1);
  }
  preload() {
    const R = this.room;
    (window.requestIdleCallback || setTimeout)(
      async () => {
        for (const id of [R.next, R.prev]) {
          if (this.room !== R || this.busy) return;
          await this.load(id).catch(() => {});
          await new Promise(r => setTimeout(r, 250));
        }
      },
      { timeout: 2500 },
    );
  }

  // ---------- motion ----------
  anim(ms, f) {
    return new Promise(res => {
      const a = { t0: performance.now(), ms, f, res };
      this.anims.add(a);
      this.touch(ms + 400);
    });
  }
  swing(d, a) {
    d.swing.matrix.copy(d.leaf).multiply(new T.Matrix4().makeRotationY(a));
    d.swing.matrixWorldNeedsUpdate = true;
  }
  fovFor(f) {
    const a = this.w / this.h;
    return a >= 1.25
      ? f
      : clamp((2 * Math.atan(Math.tan((f * Math.PI) / 360) * Math.pow(1.25 / a, 0.62)) * 180) / Math.PI, f, 82);
  }
  at(R, s) {
    const S = R.stops,
      n = S.length;
    s = clamp(s, 0, n - 1);
    const i = Math.min(n - 2, Math.floor(s)),
      t = s - i,
      e = t * t * (3 - 2 * t),
      q = lerp(t, e, 0.55),
      g = k => S[clamp(k, 0, n - 1)],
      A = g(i - 1),
      B = g(i),
      C = g(i + 1),
      D = g(i + 2),
      c = f => cr(f(A), f(B), f(C), f(D), q);
    return {
      p: V(
        c(s => s.cam[0]),
        c(s => s.cam[1]),
        c(s => s.cam[2]),
      ),
      yaw: lerp(B.yaw, C.yaw, e),
      pitch: lerp(B.pitch, C.pitch, e),
      fov: lerp(B.fov || 46, C.fov || 46, e),
    };
  }
  follow() {
    const p = this.at(this.room, this.s),
      i = Math.round(this.s),
      st = this.room.stops[i],
      near = 1 - clamp(Math.abs(this.s - i) * 3, 0, 1);
    if (st.product) {
      const fo = this.focus * near,
        e = fo * fo * (3 - 2 * fo),
        [aim, zoom] = FRAME[PRODUCTS[st.product].model] || FRAME.top,
        L = V(...st.look),
        d = p.p.clone().sub(L),
        a = this.orbit * near,
        z = lerp(1, zoom, e);
      L.y += aim * e;
      const y = d.y;
      d.applyAxisAngle(V(0, 1, 0), a).multiplyScalar(z);
      d.y = y * z;
      p.p.copy(L).add(d);
      this.dist = Math.hypot(d.x, d.z);
      p.yaw += a;
      p.p.y += this.lift * near;
      p.pitch = lerp(p.pitch, Math.atan2(L.y - p.p.y, Math.hypot(d.x, d.z)), near * this.focus);
    }
    if (this.introT) {
      p.p.y += this.introT * 0.5;
      p.pitch -= this.introT * 0.1;
      p.p.z -= 0;
      p.fov += this.introT * 16;
      p.yaw += this.introT * 0.35;
    }
    this.pose = p;
  }
  // Drag the reader's scroll into a position along the walk.
  walk(d) {
    if (this.busy || !this.room) return;
    if (this.open) {
      if (Math.abs(d) > 0.01) this.emit('dismiss');
      return;
    }
    const n = this.room.stops.length - 1;
    this.dir = Math.sign(d);
    this.goal = clamp(this.goal + d, 0, n);
    this.idleAt = performance.now();
    if (d > 0 && this.goal >= n && this.s > n - 0.12) {
      this.push = (this.push || 0) + d;
      if (this.push > 0.6) {
        this.push = 0;
        this.go(this.room.next);
      }
    } else this.push = 0;
    this.touch();
  }
  to(i) {
    if (this.busy) return;
    this.goal = clamp(i, 0, this.room.stops.length - 1);
    this.idleAt = 0;
    this.touch(2500);
  }
  step(d) {
    if (this.busy || !this.room) return;
    const n = this.room.stops.length - 1,
      k = Math.round(this.goal) + d;
    if (k > n) return this.go(this.room.next);
    if (k < 0) return this.go(this.room.prev, 'in');
    this.to(k);
  }
  visit(room, product) {
    const f = () => {
      const i = this.room.stops.findIndex(s => s.product === product);
      if (i >= 0) {
        this.to(i);
        this.emit('visit', product);
      }
    };
    if (this.room.id === room) f();
    else this.go(room).then(ok => ok && f());
  }

  async go(id, via = 'out') {
    if (this.busy || !this.room || id === this.room.id) return false;
    this.busy = true;
    this.emit('leave', { id });
    const A = this.room,
      n = A.stops.length - 1,
      da = A.doors[via],
      db0 = via === 'out' ? 'in' : 'out';
    try {
      const pending = this.load(id);
      let ready = false;
      pending.then(
        () => (ready = true),
        () => {},
      );
      setTimeout(() => !ready && this.emit('waiting', true), 350);
      // 1. Sweep along the walk to the door.
      const s0 = this.s,
        s1 = via === 'out' ? n : 0,
        dist = Math.abs(s1 - s0);
      this.goal = s1;
      const approach = this.anim(this.reduced ? 1 : clamp(500 + dist * 520, 600, 2300), t => {
        this.s = lerp(s0, s1, io(t));
        this.follow();
      });
      const [B] = await Promise.all([pending, approach]);
      this.emit('waiting', false);
      // Leaving through the entrance: step back and turn to face it, clear of the door's swing.
      if (via === 'in') {
        const a = this.pose.p.clone(),
          b = V(0, 1.6, 3.1).applyMatrix4(da.matrix),
          ya = this.pose.yaw,
          yb = ya + wrap(Math.atan2(da.n[0], da.n[1]) - ya),
          pa = this.pose.pitch,
          fa = this.pose.fov;
        await this.anim(this.reduced ? 1 : 1300, t => {
          const e = io(t);
          this.pose.p.lerpVectors(a, b, e);
          this.pose.yaw = lerp(ya, yb, e);
          this.pose.pitch = lerp(pa, 0, e);
          this.pose.fov = lerp(fa, 46, e);
          this.vel = Math.sin(t * Math.PI) * 0.9;
        });
      }
      // 2. Hang the next room behind this door.
      const db = B.doors[db0],
        m = da.matrix
          .clone()
          .multiply(new T.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -DOOR.depth))
          .multiply(db.matrix.clone().invert());
      if (!B.root.parent) this.scene.add(B.root);
      m.decompose(B.root.position, B.root.quaternion, B.root.scale);
      B.root.updateMatrixWorld(true);
      B.root.visible = true;
      db.group.visible = false;
      const turn = new T.Euler().setFromQuaternion(B.root.quaternion, 'YXZ').y;
      const land = via === 'out' ? 0 : B.stops.length - 2,
        L = B.stops[land],
        P0 = this.pose.p.clone(),
        W = q => V(...q).applyMatrix4(da.matrix),
        P1 = W([0, 1.6, 0.9]),
        P2 = W([0, 1.6, -1.1]),
        P3 = V(...L.cam).applyMatrix4(B.root.matrix);
      const y0 = this.pose.yaw,
        yd = y0 + wrap(Math.atan2(da.n[0], da.n[1]) - y0),
        y3 = yd + wrap(L.yaw + turn - yd),
        pt0 = this.pose.pitch,
        f0 = this.pose.fov,
        f3 = L.fov || 46,
        curve = new T.CatmullRomCurve3([P0, P1, P2, P3], false, 'centripetal'),
        l01 = P0.distanceTo(P1),
        l12 = 2,
        l23 = P2.distanceTo(P3),
        tot = l01 + l12 + l23,
        u1 = (l01 + 0.9) / tot;
      this.next = B;
      const e0 = A.look.exposure,
        e1 = B.look.exposure;
      let crossed = false;
      await this.anim(this.reduced ? 1 : 3300, t => {
        const open = ss(0, 0.44, t),
          u = ss(0.08, 1, t),
          e = lerp(u, u * u * (3 - 2 * u), 0.35),
          k = clamp((e - u1) / (1 - u1), 0, 1);
        this.swing(da, -1.86 * open);
        curve.getPointAt(clamp(e, 0, 1), this.pose.p);
        this.pose.yaw = lerp(lerp(y0, yd, ss(0, 0.2, t)), y3, ss(0.05, 1, k));
        this.pose.pitch = lerp(lerp(pt0, 0, ss(0, 0.3, t)), L.pitch, ss(0, 1, k));
        const bell = Math.exp(-Math.pow((e - u1) / 0.17, 2));
        this.pulse = Math.max(this.pulse, bell);
        this.bend = bell;
        this.pose.fov = lerp(f0, f3, ss(u1 * 0.6, 1, e)) + bell * 20;
        this.exposure = lerp(e0, e1, ss(u1 - 0.22, u1 + 0.3, e)) * (1 + 0.18 * bell);
        if (e > u1 && !crossed) {
          crossed = true;
          this.bg(B.look.bg);
          this.emit('theme', B);
        }
      });
      // 3. Re-origin on the new room. Everything visible keeps its place on screen.
      this.next = null;
      A.root.visible = false;
      this.swing(da, 0);
      this.show(B);
      this.s = this.goal = land;
      this.bend = 0;
      this.follow();
      this.par.set(0, 0);
      this.busy = false;
      this.emit('arrived', B);
      this.preload();
      return true;
    } catch (err) {
      console.error(err);
      this.next = null;
      this.swing(da, 0);
      this.busy = false;
      this.emit('waiting', false);
      this.emit('failed', id);
      return false;
    }
  }

  // ---------- products ----------
  setColor(id, hex, instant) {
    for (const p of this.rooms.values())
      p.then?.(R => {
        const m = R.items[id];
        if (!m) return;
        const u = m.material.uniforms,
          c = new T.Color(hex);
        if (u.uColorB.value.equals(c)) return;
        if (u.uWipe.value > 0) u.uColor.value.copy(u.uColorB.value);
        u.uColorB.value.copy(c);
        const tok = (m.userData.tok = {});
        if (instant || this.reduced) {
          u.uColor.value.copy(c);
          u.uWipe.value = 0;
          this.touch();
          return;
        }
        this.anim(1100, t => {
          if (m.userData.tok !== tok) return;
          u.uWipe.value = Math.max(0.001, io(t));
          if (t >= 1) {
            u.uColor.value.copy(c);
            u.uWipe.value = 0;
          }
        });
      });
  }
  setOpen(id) {
    const was = this.open;
    this.open = id;
    this.orbitGoal = 0;
    if (was !== id) this.unzoom();
    this.facing = -1;
    this.touch(1500);
  }

  // ---------- turn and zoom ----------
  get figure() {
    return this.open ? this.room?.people.find(p => p.product === this.open) : null;
  }
  turnBy(a) {
    const p = this.figure;
    if (!p) return;
    p.spin = 0;
    const q = Math.PI / 4;
    p.turnGoal = Math.round((p.turnGoal + a) / q) * q;
    this.touch(1500);
  }
  pose3(p, a) {
    p.turn = a;
    const c = Math.cos(a),
      s = Math.sin(a);
    p.light.uTurn.value.set(c, s);
    const m = (this.tm ||= new T.Matrix4()).makeRotationY(a);
    m.setPosition(p.pos[0] * (1 - c) - p.pos[2] * s, 0, p.pos[2] * (1 - c) + p.pos[0] * s);
    for (const o of p.meshes) {
      o.matrix.multiplyMatrices(m, o.userData.base);
      o.matrixWorldNeedsUpdate = true;
    }
  }
  // Zoom by a factor while the point (x, y), in screen fractions, stays where it is.
  zoomBy(f, x, y) {
    if (!this.open || this.busy) return;
    const g = this.viewGoal,
      k = clamp(g.k / f, 1 / ZOOM, 1),
      [cx, cy] = this.centre();
    x ??= cx;
    y ??= cy;
    g.x += x * (g.k - k);
    g.y += y * (g.k - k);
    g.k = k;
    this.hold2();
  }
  panBy(dx, dy) {
    const g = this.viewGoal;
    g.x -= dx * g.k;
    g.y -= dy * g.k;
    this.hold2();
  }
  centre() {
    return [(1 - this.panel.x) / 2, (1 - this.panel.y) / 2];
  }
  hold2() {
    const g = this.viewGoal,
      [cx, cy] = this.centre(),
      r = 1 - g.k,
      mx = cx * (1 - g.k),
      my = cy * (1 - g.k);
    g.x = clamp(g.x, mx - cx * 0.72 * r, mx + cx * 0.72 * r);
    g.y = clamp(g.y, my - cy * r, my + cy * r);
    this.touch(1200);
    this.emit('zoom', 1 / g.k);
  }
  unzoom() {
    Object.assign(this.viewGoal, { x: 0, y: 0, k: 1 });
    this.touch(1200);
    this.emit('zoom', 1);
  }
  settle(dt) {
    for (const p of this.room.people) {
      const held = this.open === p.product;
      if (!held && p.turnGoal % TAU) {
        p.turnGoal = Math.round(p.turnGoal / TAU) * TAU;
        p.spin = 0;
      }
      if (held && p.spin && !this.dragging) {
        p.turnGoal += p.spin * dt;
        p.spin = damp(p.spin, 0, 3.2, dt);
        if (Math.abs(p.spin) < 0.02) p.spin = 0;
        this.touch(200);
      }
      if (p.turn !== p.turnGoal) {
        let a = this.reduced ? p.turnGoal : damp(p.turn, p.turnGoal, held ? 9 : 4, dt);
        if (Math.abs(a - p.turnGoal) < 4e-4) {
          a = p.turnGoal;
          if (!held) a = p.turnGoal = 0;
        }
        this.pose3(p, a);
        this.touch(200);
      }
      if (held) {
        const q = ((Math.round(p.turn / (Math.PI / 4)) % 8) + 8) % 8;
        if (q !== this.facing) {
          this.facing = q;
          this.emit('facing', q);
        }
      }
    }
    const v = this.view,
      g = this.viewGoal;
    if (v.k !== g.k || v.x !== g.x || v.y !== g.y) {
      const e = this.reduced ? 1 : 1 - Math.exp(-dt * 9);
      for (const i of ['x', 'y', 'k']) {
        v[i] += (g[i] - v[i]) * e;
        if (Math.abs(v[i] - g[i]) < 1e-5) v[i] = g[i];
      }
      this.touch(200);
    }
  }

  // ---------- input ----------
  input() {
    const c = this.canvas;
    let down = null;
    addEventListener(
      'wheel',
      e => {
        if (e.target.closest?.('.scrolls')) return;
        e.preventDefault();
        const d = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 30 : 1);
        if (this.open)
          return this.zoomBy(
            Math.exp(-clamp(d, -160, 160) * (e.ctrlKey ? 0.01 : 0.0022)),
            e.clientX / this.w,
            e.clientY / this.h,
          );
        if (e.ctrlKey) return;
        this.walk(clamp(d, -160, 160) * 0.0021);
      },
      { passive: false },
    );
    const pts = new Map();
    let pinch = null;
    const span = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    c.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && this.open) {
        pinch = span();
        if (down) down.m = 99;
        c.setPointerCapture(e.pointerId);
        return;
      }
      if (pts.size > 1) return;
      this.dragging = true;
      const p = this.figure;
      if (p) {
        p.spin = 0;
        p.turnGoal = p.turn;
      }
      down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, m: 0 };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
      this.ptr.set((e.clientX / this.w) * 2 - 1, (e.clientY / this.h) * 2 - 1);
      this.touch();
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size > 1) {
        const q = span();
        this.panBy((q.x - pinch.x) / this.w, (q.y - pinch.y) / this.h);
        this.zoomBy(q.d / Math.max(1, pinch.d), q.x / this.w, q.y / this.h);
        pinch = q;
        return;
      }
      if (down) {
        const dx = e.clientX - down.lx,
          dy = e.clientY - down.ly;
        down.lx = e.clientX;
        down.ly = e.clientY;
        down.m += Math.abs(dx) + Math.abs(dy);
        const st = this.room?.stops[Math.round(this.s)];
        if (this.open) {
          const p = this.figure,
            now = performance.now();
          if (p && down.m > 4) {
            const a = dx * 0.0085 * Math.pow(this.viewGoal.k, 0.7);
            p.turnGoal += a;
            p.spin = lerp(p.spin, a / Math.max(0.008, (now - (down.t || now - 16)) / 1000), 0.4);
            down.t = now;
            if (this.viewGoal.k < 1) this.panBy(0, dy / this.h);
            if (Math.abs(p.turnGoal) > 0.3) this.emit('used');
          }
        } else if (e.pointerType === 'mouse' && st?.product) {
          this.orbitGoal = clamp(this.orbitGoal - dx * 0.0055, -0.95, 0.95);
        } else if (down.m > 6) this.walk(-(Math.abs(dy) > Math.abs(dx) ? dy : dx) * 0.0042);
      } else if (e.pointerType === 'mouse') {
        const h = this.pick(e.clientX, e.clientY),
          k = h?.product || h?.door || null;
        if (k !== this.hot) {
          this.hot = k;
          this.emit('hover', h);
          c.style.cursor = this.open && k === this.open ? '' : k ? 'pointer' : 'grab';
        }
      }
    });
    const up = e => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size) {
        if (down) {
          const q = [...pts.values()][0];
          down.lx = q.x;
          down.ly = q.y;
        }
        return;
      }
      this.dragging = false;
      const fig = this.figure;
      if (fig) {
        if (!down?.t || performance.now() - down.t > 90) fig.spin = 0;
        fig.spin = clamp(fig.spin, -7, 7);
      }
      if (!down) return;
      const m = down.m;
      down = null;
      if (!this.open) this.orbitGoal = 0;
      this.touch(1200);
      if (e.type === 'pointerup' && m < 8) {
        const h = this.pick(e.clientX, e.clientY);
        if (this.open && (h?.product === this.open || this.viewGoal.k < 1)) {
          this.viewGoal.k < 0.99 ? this.unzoom() : this.zoomBy(2.6, e.clientX / this.w, e.clientY / this.h);
          this.emit('used');
        } else if (h?.product) {
          const i = this.room.stops.findIndex(s => s.product === h.product);
          this.to(i);
          this.emit('pick', h.product);
        } else if (h?.door) this.go(h.door === 'out' ? this.room.next : this.room.prev, h.door);
        else if (this.open) this.emit('dismiss');
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }
  pick(x, y) {
    if (this.busy || !this.room) return null;
    const ray = (this.rayc ||= new T.Raycaster());
    ray.setFromCamera(new T.Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.cam);
    let best = null,
      bd = 1e9;
    const hit = V(0, 0, 0);
    for (const p of this.room.people)
      if (ray.ray.intersectBox(p.box, hit)) {
        const d = hit.distanceTo(ray.ray.origin);
        if (d < bd) {
          bd = d;
          best = { product: p.product };
        }
      }
    for (const k of ['in', 'out']) {
      const d = this.room.doors[k],
        inv = d.matrix.clone().invert(),
        r = ray.ray.clone().applyMatrix4(inv);
      if (r.intersectBox(new T.Box3(V(-DOOR.w / 2, 0, -0.1), V(DOOR.w / 2, DOOR.h, 0.05)), hit)) {
        const q = hit.distanceTo(r.origin);
        if (q < bd) {
          bd = q;
          best = { door: k };
        }
      }
    }
    return best;
  }

  // ---------- frame ----------
  frame(now) {
    requestAnimationFrame(this.frame);
    const raw = now - this.last;
    this.last = now;
    const dt = Math.min(raw, 50) / 1000;
    if (!this.room || this.hold) return;
    for (const a of this.anims) {
      const t = clamp((now - a.t0) / a.ms, 0, 1);
      a.f(t);
      if (t >= 1) {
        this.anims.delete(a);
        a.res();
      }
    }
    if (!this.busy) {
      if (this.idleAt && now - this.idleAt > 170) {
        const k =
          this.dir > 0
            ? Math.ceil(this.goal - 0.1)
            : this.dir < 0
              ? Math.floor(this.goal + 0.1)
              : Math.round(this.goal);
        this.goal = damp(this.goal, k, 5, dt);
        if (Math.abs(this.goal - k) < 1e-3) {
          this.goal = k;
          this.idleAt = 0;
        }
      }
      const s0 = this.s;
      this.s = this.reduced ? this.goal : damp(this.s, this.goal, 3.6, dt);
      if (Math.abs(this.s - this.goal) < 2e-4) this.s = this.goal;
      this.vel = damp(this.vel, (this.s - s0) / Math.max(dt, 1e-3), 8, dt);
      if (this.s !== this.goal || this.idleAt) this.touch(300);
      this.orbit = damp(this.orbit, this.orbitGoal, 6, dt);
      this.focus = damp(this.focus, this.open ? 1 : 0, 2.3, dt);
      if (Math.abs(this.focus - (this.open ? 1 : 0)) > 0.002) this.touch(200);
      this.follow();
      const st = Math.round(this.s);
      if (st !== this.stop) {
        this.stop = st;
        this.emit('stop', { i: st, stop: this.room.stops[st] });
      }
      this.emitProgress();
    } else this.vel = damp(this.vel, 0, 6, dt);
    this.settle(dt);
    // Water keeps moving, at half rate, while someone is looking at it.
    if (this.room.look.pool && !this.reduced && !this.coarse && !this.open) {
      if (now > this.wake && !this.anims.size) {
        this.skip = !this.skip;
        if (!this.skip) this.draw(dt * 2);
        return;
      }
    }
    if (now > this.wake && !this.anims.size) {
      this.idle = true;
      return;
    }
    if (this.idle) {
      this.idle = false;
      this.warm = 6;
    }
    this.adapt(raw);
    const t0 = performance.now();
    this.draw(dt);
    this.stats.cpu = lerp(this.stats.cpu, performance.now() - t0, 0.1);
    this.stats.frames++;
  }
  emitProgress() {
    if (this.s !== this.ps) {
      this.ps = this.s;
      this.emit('progress', this.s / (this.room.stops.length - 1));
    }
  }
  // Lower the internal resolution if the GPU can't hold ~50 fps, and raise it back when there is room.
  adapt(raw) {
    if (this.warm > 0) {
      this.warm--;
      return;
    }
    if (raw > 200) return;
    this.ft = lerp(this.ft, raw, 0.06);
    this.tick = (this.tick || 0) + 1;
    if (this.tick < 45) return;
    if (this.ft > 21 && this.scaleQ > 0.5) {
      this.scaleQ = Math.max(0.5, this.scaleQ * 0.86);
      this.tick = 0;
      this.ft = 16;
      this.resize();
    } else if (this.ft < 11.5 && this.scaleQ < 1) {
      this.scaleQ = Math.min(1, this.scaleQ * 1.1);
      this.tick = -240;
      this.resize();
    }
  }
  draw(dt) {
    const c = this.cam,
      p = this.pose,
      q = this.reduced ? 0 : 1;
    this.par.lerp(this.busy || this.coarse ? (this.zero ||= new T.Vector2()) : this.ptr, 1 - Math.exp(-dt * 3));
    this.pulse = damp(this.pulse, 0, 3.2, dt);
    const yaw = p.yaw - this.par.x * 0.05 * q,
      pitch = clamp(p.pitch - this.par.y * 0.03 * q, -1.2, 1.2);
    c.position.copy(p.p);
    c.position.x += Math.cos(yaw) * this.par.x * 0.07 * q;
    c.position.z -= Math.sin(yaw) * this.par.x * 0.07 * q;
    c.rotation.set(pitch, yaw, this.vel * -0.008 * q, 'YXZ');
    c.fov = Math.min(105, this.fovFor(p.fov));
    this.shift = damp(this.shift, this.open && !this.busy ? this.panel.x : 0, 5, dt);
    this.shiftY = damp(this.shiftY, this.open && !this.busy ? this.panel.y : 0, 5, dt);
    const z = this.view;
    if (z.k < 1 || Math.abs(this.shift) + Math.abs(this.shiftY) > 0.001)
      c.setViewOffset(
        this.w,
        this.h,
        (this.shift / 2 + z.x) * this.w,
        (this.shiftY / 2 + z.y) * this.h,
        this.w * z.k,
        this.h * z.k,
      );
    else c.clearViewOffset();
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    if (!this.reduced) G.uTime.value += dt;
    this.paint(c, null);
  }
  paint(c, target) {
    const r = this.r,
      rooms = [this.room, this.next].filter(Boolean),
      P = this.post,
      inv = new T.Matrix4();
    r.info.reset();
    // Mirrored camera: same projection, view reflected in the floor plane.
    const M = this.mir;
    M.projectionMatrix.copy(c.projectionMatrix);
    M.projectionMatrixInverse.copy(c.projectionMatrixInverse);
    M.matrixWorld.makeScale(1, -1, 1).multiply(c.matrixWorld);
    M.matrixWorldInverse.copy(M.matrixWorld).invert();
    // Full detail only up close; lighter meshes further away and in the floor reflection.
    const detail = mirror => {
      for (const R of rooms)
        for (const o of R.lod) {
          const d = o.at.distanceTo(R.U.uCam.value),
            k = o.rail
              ? mirror
                ? 2
                : 0
              : mirror
                ? d < 3.2 && !this.coarse
                  ? 1
                  : 2
                : d < (this.coarse ? 1.9 : 4.2)
                  ? 0
                  : this.coarse && d > 4.6
                    ? 2
                    : 1;
          if (o.g.index !== o.lod[k]) o.g.setIndex(o.lod[k]);
        }
    };
    for (const R of rooms) {
      R.root.updateMatrixWorld();
      inv.copy(R.root.matrixWorld).invert();
      R.U.uRoomInv.value.copy(inv);
      R.U.uCam.value.set(c.position.x, -c.position.y, c.position.z).applyMatrix4(inv);
      R.floor.visible = false;
    }
    detail(true);
    G.uFlip.value = -1;
    r.setRenderTarget(P.refl);
    r.clear();
    r.render(this.scene, M);
    G.uFlip.value = 1;
    for (const R of rooms) {
      R.U.uCam.value.copy(c.position).applyMatrix4(R.root.matrixWorld.clone().invert());
      R.floor.visible = true;
    }
    detail(false);
    G.uRes.value.set(P.rt.width, P.rt.height);
    r.setRenderTarget(P.rt);
    r.clear();
    r.render(this.scene, c);
    const U = P.U,
      k = this.reduced ? 0.25 : 1,
      v = Math.min(1.4, Math.abs(this.vel));
    U.uCA.value = (0.011 + v * 0.03 + this.pulse * 0.105) * k;
    U.uDir.value.set(clamp(this.vel, -1.4, 1.4) * 0.006 * k, 0);
    U.uBend.value = (0.025 + (this.bend || 0) * 0.42 + v * 0.03) * k;
    U.uExp.value = this.exposure;
    U.uSeed.value = (U.uSeed.value + 1.618) % 97;
    U.uBloom.value = this.room.id === 'night' ? 0.17 : 0.1;
    P.blur(this.busy ? 0 : this.focus, this.dist || 2, c);
    P.render(target);
  }
}
export { ORDER };
