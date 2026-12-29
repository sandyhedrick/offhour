import * as T from 'three';
import { TURN_GLSL, turnUniforms } from './relight.js';
const RANGE = '6.0';
const loader = new T.TextureLoader(),
  BASE = import.meta.env.BASE_URL,
  texs = {};
let maxAniso = 8;
export const setAniso = n => {
  maxAniso = Math.min(8, n);
};
export function tex(name) {
  if (!texs[name]) {
    const t = (texs[name] = loader.load(`${BASE}tex/${name}.webp`));
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = maxAniso;
  }
  return texs[name];
}
export const texturesReady = () =>
  new Promise(r => {
    const f = () => (Object.values(texs).every(t => t.image) ? r() : setTimeout(f, 30));
    f();
  });

// scale: texture repeats per metre. rough/spec: highlight shape. sheen: soft edge glow of fibres.
export const FABRICS = {
  jersey: { tex: 'jersey', tone: 0.8, scale: 3.4, bump: 0.8, rough: 0.92, spec: 0.012, sheen: 0.18, stitch: 1 },
  fleece: { tex: 'fleece', tone: 0.8, scale: 3, bump: 0.8, rough: 0.95, spec: 0.012, sheen: 0.3, stitch: 1 },
  chunky: { tex: 'chunky', tone: 0.9, scale: 7.5, bump: 1.3, rough: 0.95, spec: 0.01, sheen: 0.28, stitch: 0 },
  twill: { tex: 'twill', scale: 3.2, tone: 0.8, bump: 0.8, rough: 0.9, spec: 0.016, sheen: 0.08, stitch: 1 },
  poplin: { tex: 'poplin', scale: 3.4, tone: 0.6, bump: 0.6, rough: 0.88, spec: 0.018, sheen: 0.06, stitch: 1 },
  wool: { tex: 'melton', scale: 2.6, tone: 0.85, bump: 0.9, rough: 0.95, spec: 0.012, sheen: 0.24, stitch: 0.5 },
  tweed: { tex: 'tweed', scale: 3, tone: 0.95, bump: 0.8, rough: 0.92, spec: 0.012, sheen: 0.18, stitch: 0.4 },
  linen: { tex: 'linen', scale: 3, tone: 0.9, bump: 0.8, rough: 0.9, spec: 0.02, sheen: 0.08, stitch: 1 },
  nylon: { tex: 'nylon', scale: 5, tone: 0.3, bump: 0.4, rough: 0.34, spec: 0.055, sheen: 0.0, stitch: 1 },
  leather: { tex: 'nylon', scale: 9, tone: 0.12, bump: 0.12, rough: 0.42, spec: 0.045, sheen: 0.0 },
  satin: {
    tex: 'satin',
    scale: 3,
    tone: 0.45,
    bump: 0.3,
    rough: 0.55,
    spec: 0.03,
    sheen: 0.12,
    metal: 0.2,
    stitch: 0.6,
  },
};
export const G = {
  uTime: { value: 0 },
  uRes: { value: new T.Vector2(1, 1) },
  uFlip: { value: 1 },
  tRefl: { value: null },
};

const VERT = /* glsl */ `
  attribute vec3 aBake; attribute vec3 aDir;
  #ifdef SCAN
  varying vec2 vST;
  #endif
  #ifdef CLOTH
  attribute vec3 aRest; varying vec3 vRest, vLining;
  #ifdef SEWN
  attribute vec3 aEdge; varying vec3 vEdge;
  #endif
  #endif
  #if defined(CLOTH) || defined(SKIN)
  attribute float aCav; varying float vCav;
  ${TURN_GLSL}
  #endif
  #ifdef VCOL
  attribute vec3 color; varying vec3 vCol;
  #endif
  uniform vec3 uFill; uniform mat4 uRoomInv; varying vec3 vP, vN, vBake, vDir, vO, vON;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.);
    vP = (uRoomInv * w).xyz; vN = mat3(uRoomInv) * mat3(modelMatrix) * normal; vO = position; vON = normal;
    vBake = max(aBake * aBake * ${RANGE}, uFill); vDir = aDir;
    #ifdef CLOTH
    vRest = aRest;
    #ifdef SEWN
    vEdge = aEdge;
    #endif
    #endif
    #if defined(CLOTH) || defined(SKIN)
    vCav = aCav; turned(vN, vBake, vDir);
    #endif
    #ifdef CLOTH
    vLining = around(-normalize(vN));
    #endif
    #ifdef SCAN
    vST = uv;
    #endif
    #ifdef VCOL
    vCol = color;
    #endif
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const LIB = /* glsl */ `
  uniform samplerCube tEnv; uniform float uEnvMax, uFlip, uEnv; uniform vec3 uCam;
  float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
  vec3 tri(sampler2D t, vec3 p, vec3 n, float s, out vec3 bump) {
    vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z;
    vec3 a = texture2D(t, vec2(p.z, p.y) * s).rgb, b = texture2D(t, vec2(p.x, p.y) * s).rgb, c = texture2D(t, vec2(p.x, p.z) * s).rgb;
    vec3 na = vec3(0., a.z * 2. - 1., a.y * 2. - 1.), nb = vec3(b.y * 2. - 1., b.z * 2. - 1., 0.), nc = vec3(c.y * 2. - 1., 0., c.z * 2. - 1.);
    bump = na * w.x + nb * w.z + nc * w.y; return vec3(a.x * w.x + b.x * w.z + c.x * w.y);
  }
  // Baked light + baked main direction gives cheap but directional diffuse, highlight and room reflection.
  vec3 shade(vec3 alb, vec3 N, vec3 Ng, vec3 bake, vec3 dir, float rough, float spec, float metal, float sheen, float cav) {
    vec3 V = normalize(uCam - vP), L = normalize(dir + Ng * .001); float nv = clamp(dot(N, V), .02, 1.);
    float k = (.32 + .68 * max(dot(N, L), 0.)) / (.32 + .68 * max(dot(Ng, L), 0.)), li = lum(bake);
    vec3 E = bake * clamp(k, .25, 2.2) * cav, F0 = mix(vec3(spec), alb, metal);
    vec3 F = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - nv, 5.);
    float occ = mix(clamp(li * 3.2, 0., 1.), .85, metal * .9) * cav;
    vec3 env = textureLod(tEnv, reflect(-V, N), rough * uEnvMax).rgb * uEnv;
    vec3 H = normalize(L + V); float a = rough * rough + .004, d = dot(N, H); d = d * d * (a * a - 1.) + 1.;
    float ggx = min(a * a / (3.1416 * d * d), 24.) * .25 / mix(1., max(dot(N, V), .15), .5);
    vec3 c = alb * E * (1. - metal);
    c += env * F * occ + bake * F0 * ggx * max(dot(N, L), 0.) * 2.6;
    c += bake * sheen * pow(1. - nv, 3.) * mix(vec3(1.), alb * 2.2, .6);
    return c;
  }`;

// Construction details drawn from the garment's rest pose, so stitches and ribs follow the drape exactly.
const DETAIL = {
  common: /* glsl */ `
    const vec3 SH = vec3(.18, 1.42, -.02), EL = vec3(.325, 1.195, -.025), WR = vec3(.448, .985, .02);
    float armT(vec3 p) { p.x = abs(p.x); float l1 = distance(SH, EL), l2 = distance(EL, WR), u = dot(p - SH, EL - SH) / l1, v = dot(p - EL, WR - EL) / l2; return v > 0. ? l1 + v : min(u, l1); }
    float armA(vec3 p) { p.x = abs(p.x); vec3 a = normalize(WR - SH), c = p - SH; vec3 q = cross(a, vec3(0., 0., 1.)); return atan(dot(c, normalize(q)), p.z - mix(SH.z, WR.z, clamp(dot(c, a) / .52, 0., 1.))); }
    bool isArm(vec3 p) { return abs(p.x) > (p.y < 1.26 ? .213 + (1.26 - p.y) * .36 : .213) && p.y > .8; }
    float crew(vec3 p, float r) { vec3 q = (vec3(p.x, p.y + .42 * p.z - 1.575, p.z)) / vec3(.094 * r, .086 * r, .104 * r); return (length(q) - 1.) * .09; }
    float line(float d, float w) { float f = fwidth(d) + 1e-5; return (1. - smoothstep(w, w + f * 1.5, abs(d))) * clamp(w * 2.5 / f, 0., 1.); }
    float dash(float s) { return smoothstep(.15, .35, abs(fract(s * 260.) - .5) * 2.) ; }
    float band(float d, float w) { float f = fwidth(d) + 1e-5; return smoothstep(-f, f, d) * smoothstep(-f, f, w - d); }
    float ribs(float a, float n) { float f = fwidth(a) * n; return (cos(a * n) * .5 + .5) * clamp(1.6 - f * .8, 0., 1.); }
  `,
  shoes: `float sl = 1. - smoothstep(.0262, .0268, r.y); alb = mix(alb, vec3(.72, .69, .62), sl); g += line(r.y - .0275, .0012) * .9;`,
  none: '',
};
const FRAG = /* glsl */ `
  varying vec3 vP, vN, vBake, vDir, vO, vON;
  uniform vec3 uColor, uColorB; uniform float uWipe, uTone, uScale, uBump, uRough, uSpec, uSheen, uMetal, uHover, uHem;
  #ifdef MAP
  uniform sampler2D tMap;
  #endif
  #ifdef SCAN
  uniform sampler2D tCol, tNor; varying vec2 vST;
  #endif
  #ifdef VCOL
  varying vec3 vCol;
  #endif
  ${LIB}
  #ifdef CLOTH
  varying vec3 vRest, vLining;
  #ifdef SEWN
  varying vec3 vEdge; uniform float uStitch;
  #endif
  ${DETAIL.common}
  #endif
  #if defined(CLOTH) || defined(SKIN)
  varying float vCav;
  #endif
  void main() {
    bool front = gl_FrontFacing == (uFlip > 0.);
    vec3 Ng = normalize(vN), N = Ng, alb = uColor; float metal = uMetal, cav = 1., rough = uRough;
    #ifdef VCOL
    alb = vCol;
    #endif
    #ifdef SCAN
    vec4 tc = texture2D(tCol, vST); vec3 tn = texture2D(tNor, vST).rgb; alb = pow(tc.rgb, vec3(2.2)) * uColor; rough = clamp(tn.b, .25, 1.);
    #ifdef LEAF
    if (tc.a < .45) discard;
    front = true; alb *= vec3(1.05, 1.18, .8);
    #else
    { vec3 q0 = dFdx(vP), q1 = dFdy(vP); vec2 s0 = dFdx(vST), s1 = dFdy(vST); float dt = s0.x * s1.y - s1.x * s0.y; dt = abs(dt) < 1e-12 ? 1e-12 : dt; vec3 Tu = normalize((q0 * s1.y - q1 * s0.y) / dt + 1e-6), Tv = normalize((q1 * s0.x - q0 * s1.x) / dt + 1e-6); vec2 bn = tn.xy * 2. - 1.; N = normalize(Ng + (Tu * bn.x - Tv * bn.y) * uBump); }
    #endif
    #endif
    #ifdef CLOTH
    float edge = uWipe * 1.5 - .2 - (vO.y / 1.8) + sin(vO.x * 31. + vO.z * 17. + vO.y * 9.) * .012;
    alb = mix(uColor, uColorB, smoothstep(0., .02, edge));
    #endif
    #ifdef MAP
    #ifdef SEWN
    // Fabric follows the flat pattern pieces, so the weave runs with the grain and breaks at every seam.
    vec2 uv = vRest.xy; vec3 q0 = dFdx(vP), q1 = dFdy(vP); vec2 s0 = dFdx(uv), s1 = dFdy(uv); float dt = s0.x * s1.y - s1.x * s0.y; dt = abs(dt) < 1e-12 ? 1e-12 : dt;
    vec3 Tu = normalize((q0 * s1.y - q1 * s0.y) / dt + 1e-6), Tv = normalize((q1 * s0.x - q0 * s1.x) / dt + 1e-6);
    vec3 tx = texture2D(tMap, uv * uScale).rgb; float tone = tx.x; vec2 bn = tx.yz * 2. - 1.; if (vEdge.z > .5 && vEdge.z < 3.5) { bn = vec2(0.); tone = .5; }
    N = normalize(Ng + (Tu * bn.x + Tv * bn.y) * uBump); alb *= mix(1., tone * 2., uTone);
    #else
    vec3 bp; float tone = tri(tMap, vO, normalize(vON), uScale, bp).x;
    vec3 wb = bp;
    // Bump is authored in object space; the baked parts only ever rotate about y, so derive the rotation from vN/vON.
    vec2 p0 = normalize(vON.xz + 1e-5), p1 = normalize(Ng.xz + 1e-5); float cs = dot(p0, p1), sn = p0.x * p1.y - p0.y * p1.x;
    wb.xz = vec2(cs * wb.x - sn * wb.z, sn * wb.x + cs * wb.z);
    N = normalize(Ng + wb * uBump); alb *= mix(1., tone * 2., uTone);
    #endif
    #endif
    #ifdef SKIN
    cav *= 1. - .42 * smoothstep(.04, .9, vCav);
    #endif
    #ifdef CLOTH
    vec3 r = vRest; float h = 0., g = 0.;
    #ifdef SEWN
    float kind = floor(vEdge.z + .5);
    if (kind < .5 || kind > 3.5) {
      // Seams: a shallow valley, the join itself, and a row of stitches beside it. Hems: two rows of stitches.
      vec2 gs = vec2(dFdx(vEdge.x) * s1.y - dFdy(vEdge.x) * s0.y, dFdy(vEdge.x) * s0.x - dFdx(vEdge.x) * s1.x) / dt, gh = vec2(dFdx(vEdge.y) * s1.y - dFdy(vEdge.y) * s0.y, dFdy(vEdge.y) * s0.x - dFdx(vEdge.y) * s1.x) / dt;
      float as = dot(uv, vec2(-gs.y, gs.x)) / max(length(gs), .2), ah = dot(uv, vec2(-gh.y, gh.x)) / max(length(gh), .2), fd = clamp(1.6 - fwidth(as) * 700., 0., 1.), fe = clamp(1.6 - fwidth(ah) * 700., 0., 1.);
      float ds = mix(1., smoothstep(.25, .4, abs(fract(as * 330.) - .5) * 2.), fd), dh = mix(1., smoothstep(.25, .4, abs(fract(ah * 330.) - .5) * 2.), fe);
      h -= exp(-vEdge.x * vEdge.x * 90000.) * 1.1; g += line(vEdge.x, .0007) * .95 + line(vEdge.x - .0055, .0005) * ds * .6 * uStitch;
      float hw = uHem; g += (line(vEdge.y - hw, .0005) + line(vEdge.y - hw - .005, .0005) * .8) * dh * .6 * uStitch; h -= exp(-pow((vEdge.y - hw - .0025) * 260., 2.)) * .5 * uStitch;
      if (kind > 3.5) { float f = fwidth(uv.x) * 1250., rb = cos(uv.x * 1250.) * .5 + .5; h += rb * 2.6 * clamp(1.7 - f * .7, 0., 1.); alb *= mix(1., .62 + .5 * rb, clamp(1.7 - f * .7, 0., 1.)); }
    } else if (kind < 1.5) { alb = mix(uColor, vec3(lum(uColor)), .4) * .42 + .025; vec2 b = abs(uv - .02) - .0021; float ho = 1. - smoothstep(.0009, .0013, length(b)); g += ho; alb *= 1. - .7 * ho; }
    else if (kind < 2.5) { float w = sin((uv.x * 2. + uv.y) * 1400.) * .5 + .5; h += w * .9; alb = mix(alb, vec3(lum(alb)) * 1.25 + .05, .35) * (.7 + .4 * w); }
    else { float z = abs(uv.x), te = step(.5, fract(uv.y * 210. + step(0., uv.x) * .5)) * step(z, .0028); float zp = 1. - smoothstep(.0028, .0033, z); alb = mix(uColor * .55, vec3(.52) * (.3 + .7 * te), zp); metal = zp * .9; h += zp * te; }
    #else
    bool arm = isArm(r); float t = arm ? armT(r) : 0.;
    DETAILS
    #endif
    // Height to normal through screen derivatives.
    vec3 dpx = dFdx(vP), dpy = dFdy(vP); float hh = (h * 1.1 - g * .9) * .001; vec3 r1 = cross(dpy, Ng), r2 = cross(Ng, dpx); float det = dot(dpx, r1);
    vec3 gr = sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2); vec3 nb = normalize(abs(det) * N - gr); N = normalize(mix(N, nb, .8)); cav *= 1. - .5 * clamp(g, 0., 1.); cav *= 1. - .38 * smoothstep(0., 1., vCav) + .1 * smoothstep(0., 1., -vCav);
    #endif
    if (!front) { N = -N; Ng = -Ng; cav *= .3; }
    vec3 bk = vBake;
    #ifdef CLOTH
    if (!front) bk = max(bk, vLining * .8);
    #endif
    vec3 c = shade(alb, N, Ng, bk, vDir * (front ? 1. : -1.), mix(rough, .3, step(.5, metal)), uSpec, metal, uSheen, cav);
    #ifdef CLOTH
    c += uColorB * vBake * exp(-pow(abs(edge - .03) * 26., 2.)) * step(.001, uWipe) * step(uWipe, .999) * 1.4;
    #endif
    c *= 1. + uHover * .16;
    gl_FragColor = vec4(c, 1.);
  }`;

// Distance of the hem stitching from the edge, per garment.
const HEM = { shirt: 0.006, dress: 0.008, coat: 0.009, tee: 0.02, straight: 0.03, trousers: 0.034, hoodie: 0.014 };
export function roomUniforms() {
  return {
    uRoomInv: { value: new T.Matrix4() },
    uCam: { value: new T.Vector3() },
    tEnv: { value: null },
    uEnvMax: { value: 6 },
    uEnv: { value: 1 },
  };
}
function baked(U, o) {
  const defines = {};
  if (o.map) defines.MAP = 1;
  if (o.scan) defines.SCAN = 1;
  if (o.leaf) defines.LEAF = 1;
  if (o.vcol) defines.VCOL = 1;
  if (o.cloth) defines.CLOTH = 1;
  if (o.cloth && o.cloth !== 'shoes') defines.SEWN = 1;
  if (o.skin) defines.SKIN = 1;
  return new T.ShaderMaterial({
    defines,
    side: T.DoubleSide,
    vertexShader: VERT,
    fragmentShader: FRAG.replace('DETAILS', DETAIL[o.cloth] || ''),
    uniforms: {
      ...U,
      ...(o.cloth || o.skin ? o.turn || turnUniforms() : {}),
      uFlip: G.uFlip,
      tMap: { value: o.map ? tex(o.map) : null },
      ...(o.scan ? { tCol: { value: tex('p_' + o.scan) }, tNor: { value: tex('p_' + o.scan + '_n') } } : {}),
      uColor: { value: new T.Color(o.color || '#fff') },
      uColorB: { value: new T.Color(o.color || '#fff') },
      uWipe: { value: 0 },
      uHover: { value: 0 },
      uFill: { value: new T.Color(0, 0, 0) },
      uTone: { value: o.tone ?? 0.6 },
      uScale: { value: o.scale ?? 1 },
      uBump: { value: o.bump ?? 0.5 },
      uRough: { value: o.rough ?? 0.7 },
      uSpec: { value: o.spec ?? 0.04 },
      uSheen: { value: o.sheen ?? 0 },
      uStitch: { value: o.stitch ?? 0 },
      uHem: { value: HEM[o.cloth] ?? 0.018 },
      uMetal: { value: o.metal ?? 0 },
    },
  });
}
export const clothMaterial = (U, model, fabric, color, turn) => {
  const f = FABRICS[fabric];
  return baked(U, { ...f, turn, map: f.tex, color, cloth: model });
};
export const skinMaterial = (U, color, turn) =>
  baked(U, { turn, color, rough: 0.46, spec: 0.04, sheen: 0.04, skin: true });
export const propMaterial = (U, key) =>
  key.startsWith('scan:')
    ? baked(U, {
        scan: key.slice(5),
        leaf: key.endsWith('leaf'),
        bump: 1,
        spec: 0.03,
        ...(key.endsWith('rock') || key.endsWith('boulder') ? {} : {}),
      })
    : baked(U, {
        vcol: true,
        ...{
          paint: { rough: 0.5, spec: 0.035 },
          metal: { rough: 0.28, spec: 0.5, metal: 1 },
          plaster: { map: 'plaster', scale: 0.4, tone: 0.24, bump: 0.3, rough: 0.95, spec: 0.01 },
          stone: { map: 'travertine', scale: 0.7, tone: 0.5, bump: 0.5, rough: 0.55, spec: 0.04 },
          wood: { map: 'oak', scale: 0.9, bump: 0.5, rough: 0.55, spec: 0.04 },
          cloth: { map: 'wool', scale: 6, bump: 0.6, rough: 0.9, spec: 0.015, sheen: 0.2 },
        }[key],
      });

// ---------- walls, floor, ceiling ----------
const SV = /* glsl */ `uniform mat4 uRoomInv; varying vec3 vP, vN; varying vec2 vUv; void main() { vec4 w = modelMatrix * vec4(position, 1.); vP = (uRoomInv * w).xyz; vN = normal; vUv = uv; gl_Position = projectionMatrix * viewMatrix * w; }`;
export function surfaceMaterial(U, kind, look, lm, S) {
  const floor = kind === 'floor';
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    defines: {
      TONE: (floor
        ? { concrete: 0.75, travertine: 0.55, oak: 0.85, wetfloor: 1, herringbone: 1 }[look.floorTex]
        : kind === 'walls'
          ? (look.wallTone ?? 0.24)
          : 0.24
      ).toFixed(2),
      ...(floor && look.pool ? { POOL: 1 } : {}),
      ...(floor && look.wet ? { WET: 1 } : {}),
      ...(floor ? { FLOOR: 1 } : kind === 'walls' ? { WALL: 1 } : {}),
    },
    vertexShader: SV,
    uniforms: {
      ...U,
      uPool: { value: new T.Vector3(...(look.pool || [0, 0, 0])) },
      uTime: G.uTime,
      uFlip: G.uFlip,
      uRes: G.uRes,
      tRefl: G.tRefl,
      tLM: { value: lm },
      tMap: { value: tex(floor ? look.floorTex : look.wallTex) },
      uColor: { value: new T.Color(floor ? look.floor : kind === 'walls' ? look.wall : look.ceil) },
      uScale: { value: floor ? look.floorScale : look.wallScale },
      uSize: { value: new T.Vector2(S.per, S.H) },
      uGloss: { value: look.gloss },
      uBlur: { value: look.blur },
      uLM: { value: new T.Vector2(1 / lm.image.width, 1 / lm.image.height) },
    },
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN; varying vec2 vUv; uniform sampler2D tLM, tMap, tRefl; uniform vec3 uColor, uCam; uniform float uScale, uGloss, uBlur; uniform vec2 uSize, uRes, uLM; uniform vec3 uPool; uniform float uTime;
      vec3 L(vec2 u) { vec3 c = texture2D(tLM, u).rgb; return c * c * ${RANGE}; }
      void main() {
        #ifdef WALL
        vec2 m = vUv * uSize;
        #else
        vec2 m = vP.xz;
        #endif
        vec3 t = texture2D(tMap, m * uScale).rgb; float t2 = texture2D(tMap, m * uScale * .23 + .37).r; vec2 n = t.yz * 2. - 1.;
        vec2 u = vUv; vec3 e = L(u) * .5 + (L(u + uLM * vec2(.6, .6)) + L(u + uLM * vec2(-.6, .6)) + L(u + uLM * vec2(.6, -.6)) + L(u - uLM * .6)) * .125;
        vec3 alb = uColor * mix(1., t.r * 2., TONE) * mix(1., t2 * 2., TONE * .45), c;
        #ifdef WALL
        c = alb * e * (1. + n.y * .2 + n.x * .05);
        #else
        c = alb * e * (1. + (n.x + n.y) * .18);
        #endif
        #ifdef FLOOR
        vec3 V = uCam - vP; float d = length(V); V /= d; float f = pow(1. - max(V.y, 0.), 5.), F = (.045 + .8 * f) * uGloss;
        vec2 s = gl_FragCoord.xy / uRes + n * .022 * uBlur; float lod = uBlur * (1.6 + (t.r + t2 - 1.) * 2.2);
        #ifdef WET
        float a0 = texture2D(tMap, m * .071 + .13).r + texture2D(tMap, m * .19 + .5).r * .6, wet = smoothstep(.79, .87, a0); lod = mix(lod, .35, wet); F = mix(F, .05 + .85 * f + .1, wet); c *= 1. - .55 * wet; s = mix(s, gl_FragCoord.xy / uRes, wet);
        #endif
        #ifdef POOL
        float pr = length(m - uPool.xy), wa = 1. - smoothstep(uPool.z - .012, uPool.z - .002, pr); if (wa > 0.) { vec2 q = m * 5.5; vec2 rp = vec2(cos(q.x + sin(q.y * .7 + uTime * .8) * 1.4 + uTime) + .6 * cos(q.y * 1.9 - q.x * .8 - uTime * 1.3), cos(q.y * 1.1 + sin(q.x * .8 - uTime * .7) * 1.4 - uTime * .9) + .6 * cos(q.x * 2.1 + q.y * .6 + uTime * 1.1)); s = mix(s, gl_FragCoord.xy / uRes + rp * vec2(.0022, .006) / (1. + d * .25), wa); lod = mix(lod, .4, wa); F = mix(F, .07 + .93 * f, wa); vec3 deep = texture2D(tMap, (m + rp * .012) * uScale * 1.3).r * 2. * uColor * vec3(.30, .36, .35) * e; c = mix(c, deep * (1. + .35 * pow(max(0., rp.x * rp.y), 2.)), wa); }
        #endif
        float o = exp2(lod) * 1.3; vec2 px = o / uRes;
        vec3 r = textureLod(tRefl, s, lod).rgb * .3 + (textureLod(tRefl, s + px * vec2(1., .5), lod).rgb + textureLod(tRefl, s + px * vec2(-.6, 1.3), lod).rgb + textureLod(tRefl, s - px * vec2(1., .6), lod).rgb + textureLod(tRefl, s + px * vec2(.5, -1.4), lod).rgb) * .175;
        c = c * (1. - F) + r * F * mix(1., .6 + t2 * .8, .7);
        #endif
        gl_FragColor = vec4(c, 1.);
      }`,
  });
}
export function emissiveMaterial(key, U) {
  const body = {
    sky: 'float r = length(vO.xz) / 2.7; c = mix(vec3(3.1, 2.7, 2.35), vec3(1.7, 2., 2.6), r) ;',
    glow: 'c = mix(vec3(3.4, 2.3, 1.3), vec3(2.3, 1.9, 1.9), smoothstep(-4., 4., vO.z));',
    tube: 'c = vec3(6.2, 7., 8.4);',
    red: 'float r = length(vec2(vO.x + .6, vO.y - 1.98)) / 1.72; c = mix(vec3(.98, .075, .012), vec3(.72, .014, .005), smoothstep(-1., 1., vO.y - 2.2)) * (1.08 - .35 * r * r);',
    halo: 'float r = length(vec2(vO.x + .6, vO.y - 1.98)) / 1.72; c = vec3(.34, .010, .003) * exp(-max(r - 1., 0.) * 2.6) * smoothstep(.99, 1.01, r) * smoothstep(4.6, 3.2, abs(vO.x));',
    shaft:
      'vec3 V = normalize(uCam - vP); float e = pow(abs(dot(normalize(vNN), V)), 1.6); float k = sin(vO.x * 3.1 + vO.y * .9) * .5 + sin(vO.z * 4.3 - vO.y * .7) * .5; c = vec3(1., .8, .56) * .06 * e * (1. + k * .22) * smoothstep(0., 1.6, vO.y) * smoothstep(5.9, 4.6, vO.y);',
    view: 'c = pow(texture2D(tV, vec2(1. - abs(mod(vST.x * 3.5 - 1.25, 2.) - 1.), vST.y)).rgb, vec3(2.2)) * vec3(3.1, 3., 2.8); c = mix(c, vec3(2.4, 2.35, 2.25), .22);',
    _: 'float y = vO.y; float n = sin(vO.z * 1.3 + sin(y * 1.1) * 1.2) * .5 + sin(vO.z * 2.9 + y * 1.7) * .25 + sin(y * 3.1 - vO.z * 4.3) * .12; float tr = smoothstep(2.3, .9, y + n * 1.1); c = mix(vec3(2.5, 2.75, 3.1), vec3(3.2, 2.9, 2.4), smoothstep(5., 1.5, y)); c = mix(c, vec3(1.05, 1.25, .72) * (1. + n * .4), tr * .75);',
  }[key];
  const add = key === 'shaft' || key === 'halo';
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    ...(add ? { transparent: true, depthWrite: false, blending: T.AdditiveBlending } : {}),
    uniforms: { ...U, tV: { value: key === 'view' ? tex('garden') : null } },
    vertexShader:
      'uniform mat4 uRoomInv; varying vec3 vO, vP, vNN; varying vec2 vST; void main() { vO = position; vST = uv; vNN = normal; vP = (uRoomInv * modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vO, vP, vNN; varying vec2 vST; uniform vec3 uCam; uniform sampler2D tV; void main() { vec3 c; ${body} gl_FragColor = vec4(c, 1.); }`,
  });
}
