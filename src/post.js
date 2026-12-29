// HDR target -> bloom -> lens pass (spectral chromatic aberration, barrel distortion, tone mapping, grain).
import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const mat = (fs, u) =>
  new T.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
const LEVELS = 5;
export class Post {
  constructor(renderer) {
    this.r = renderer;
    const o = { type: T.HalfFloatType, depthBuffer: false };
    this.rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 });
    this.rt.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType);
    this.soft = new T.WebGLRenderTarget(4, 4, o);
    this.fz = 0;
    this.refl = new T.WebGLRenderTarget(4, 4, {
      type: T.HalfFloatType,
      generateMipmaps: true,
      minFilter: T.LinearMipmapLinearFilter,
    });
    this.mips = Array.from({ length: LEVELS }, () => new T.WebGLRenderTarget(4, 4, o));
    this.quad = new FullScreenQuad();
    this.down = mat(
      `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first; vec3 s(vec2 o) { vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(12.)); return first > .5 ? c / (1. + .12 * max(c.r, max(c.g, c.b))) * smoothstep(.85, 2.2, max(c.r, max(c.g, c.b))) : c; }
      void main() { gl_FragColor = vec4(s(vec2(0.)) * .25 + (s(vec2(1.)) + s(vec2(-1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.))) * .125 + (s(vec2(2., 0.)) + s(vec2(-2., 0.)) + s(vec2(0., 2.)) + s(vec2(0., -2.))) * .0625, 1.); }`,
      { t: { value: null }, px: { value: new T.Vector2() }, first: { value: 0 } },
    );
    this.up = mat(
      `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; void main() { vec3 c = texture2D(t, vUv).rgb * .25; for (int i = 0; i < 4; i++) { float a = float(i) * 1.5708; vec2 d = vec2(cos(a), sin(a)); c += texture2D(t, vUv + d * px).rgb * .125; c += texture2D(t, vUv + vec2(d.x - d.y, d.x + d.y) * px).rgb * .0625; } gl_FragColor = vec4(c, 1.); }`,
      { t: { value: null }, px: { value: new T.Vector2() } },
    );
    this.up.blending = T.AdditiveBlending;
    this.up.transparent = true;
    this.U = {
      t: { value: this.rt.texture },
      tB: { value: this.mips[0].texture },
      uCA: { value: 0 },
      uBend: { value: 0 },
      uExp: { value: 1 },
      uBloom: { value: 0.16 },
      uAsp: { value: 1 },
      uSeed: { value: 0 },
      uVig: { value: 0.22 },
      uFade: { value: 0 },
      uFadeC: { value: new T.Color('#e9e6df') },
      uDir: { value: new T.Vector2() },
    };
    // Shallow focus while a product is open: a spiral gather whose radius grows with distance behind the garment.
    this.dof = mat(
      `varying vec2 vUv; uniform sampler2D t, tD; uniform vec2 px; uniform float uF, uD, uN, uR; float z(vec2 u) { float d = texture2D(tD, u).r * 2. - 1.; return 2. * uN * 60. / (60. + uN - d * (60. - uN)); } float coc(float z) { return (smoothstep(uD + .3, uD + 2.4, z) + .5 * smoothstep(uD - .6, uD - 1.4, z)) * uF; } float h(vec2 p) { return fract(52.98 * fract(dot(p, vec2(.0671, .00584)))); }
      void main() { float c = coc(z(vUv)); vec3 a = texture2D(t, vUv).rgb, s = a; float w = 1.; if (c > .02) { float r0 = h(gl_FragCoord.xy) * 6.283; for (int i = 0; i < 28; i++) { float f = sqrt((float(i) + .5) / 28.), g = float(i) * 2.39996 + r0; vec2 u = vUv + vec2(cos(g), sin(g)) * f * c * uR * px; float k = smoothstep(f * c * .5, f * c, coc(z(u)) + .02); s += min(texture2D(t, u).rgb, vec3(6.)) * k; w += k; } } gl_FragColor = vec4(s / w, 1.); }`,
      {
        t: { value: this.rt.texture },
        tD: { value: this.rt.depthTexture },
        px: { value: new T.Vector2() },
        uF: { value: 0 },
        uD: { value: 2 },
        uN: { value: 0.05 },
        uR: { value: 10 },
      },
    );
    this.lens = mat(
      /* glsl */ `
      varying vec2 vUv; uniform sampler2D t, tB; uniform float uCA, uBend, uExp, uBloom, uAsp, uSeed, uVig, uFade; uniform vec3 uFadeC; uniform vec2 uDir;
      vec3 neutral(vec3 c) { const float S = .8 - .04, D = .15; float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04; c -= o; float p = max(c.r, max(c.g, c.b)); if (p < S) return c; float d = 1. - S, n = 1. - d * d / (p + d - S); c *= n / p; return mix(c, vec3(n), 1. - 1. / (D * (p - n) + 1.)); }
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        vec2 c = vUv - .5, a = c * vec2(uAsp, 1.); float r2 = dot(a, a) / (.25 * uAsp * uAsp + .25);
        // Barrel bend, normalised so the corners never pull in empty pixels.
        vec2 q = c * (1. + uBend * r2) / (1. + uBend);
        float j = (hash(gl_FragCoord.xy) - .5) / ${'float(N)'}; vec3 s = vec3(0.), w = vec3(0.);
        vec2 off = q * (.12 + r2) * uCA + uDir * r2;
        for (int i = 0; i < N; i++) {
          float k = (float(i) + .5) / float(N) + j * step(.0125, uCA), x = k * 2. - 1.;
          vec3 b = clamp(vec3(-x * 1.9, 1. - abs(x) * 1.5, x * 1.9), 0., 1.);
          s += texture2D(t, .5 + q - off * x).rgb * b; w += b;
        }
        vec3 col = s / w + texture2D(tB, .5 + q).rgb * uBloom;
        col *= uExp * (1. - uVig * smoothstep(.25, 1.25, r2));
        col = neutral(col); col = mix(col * 12.92, 1.055 * pow(max(col, 0.), vec3(1. / 2.4)) - .055, step(.0031308, col));
        col += (hash(gl_FragCoord.xy + uSeed) - .5) * .02;
        gl_FragColor = vec4(mix(col, uFadeC, uFade), 1.);
      }`,
      this.U,
    );
    this.lens.defines = { N: 9 };
  }
  size(w, h) {
    this.rt.setSize(w, h);
    this.soft.setSize(w, h);
    this.refl.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.U.uAsp.value = w / h;
    let a = w,
      b = h;
    for (const m of this.mips) {
      a = Math.max(2, a >> 1);
      b = Math.max(2, b >> 1);
      m.setSize(a, b);
    }
  }
  pass(m, target, clear = true) {
    this.quad.material = m;
    this.r.setRenderTarget(target);
    const ac = this.r.autoClear;
    this.r.autoClear = clear;
    this.quad.render(this.r);
    this.r.autoClear = ac;
  }
  blur(f, d, cam) {
    this.fz = f;
    const u = this.dof.uniforms;
    u.uF.value = f;
    u.uD.value = d;
    u.uN.value = cam.near;
    u.uR.value = this.rt.height * 0.0135;
    u.px.value.set(1 / this.rt.width, 1 / this.rt.height);
  }
  render(target = null) {
    const sharp = this.fz < 0.01;
    if (!sharp) this.pass(this.dof, this.soft);
    this.U.t.value = (sharp ? this.rt : this.soft).texture;
    let src = this.rt;
    this.mips.forEach((m, i) => {
      const u = this.down.uniforms;
      u.t.value = src.texture;
      u.px.value.set(1 / src.width, 1 / src.height);
      u.first.value = i ? 0 : 1;
      this.pass(this.down, m);
      src = m;
    });
    for (let i = LEVELS - 1; i > 0; i--) {
      const u = this.up.uniforms,
        s = this.mips[i];
      u.t.value = s.texture;
      u.px.value.set(1.2 / s.width, 1.2 / s.height);
      this.pass(this.up, this.mips[i - 1], false);
    }
    this.pass(this.lens, target);
  }
}
