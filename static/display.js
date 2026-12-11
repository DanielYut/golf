// Big-screen display: renders the course and runs the game.
import * as THREE from './vendor/three.module.min.js';
import {
  CLUBS, SURFACES, HOLES, CLUB_DISTANCES, CUP_R, surfaceAt, makeTrees, holeBounds,
  launch, stepBall, simulateShot, pickClub, scoreName, lieFor, setWet,
  heightAt, slopeAt, waterLevels, CUP_DEPTH, COURSES, themeOf, surfaceColor, ellLocal, playLine, obstaclesOf, LIFT_SPAN, distToPath, PRACTICE, moversOf, moverAt,
} from './course.js';
import { groundArrays } from './ground.js';

const $ = (id) => document.getElementById(id);
const tl = I18N.t;   // language pack (static/i18n.js)
const MAX_STROKES = 10;
const MAX_PLAYERS = 6;   // keep in sync with MAX_PLAYERS in server.py
const AWAY_GRACE = 90;   // seconds a player who left the controller page (switched apps) keeps their turn
const UP = new THREE.Vector3(0, 1, 0);

// =====================================================================  renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
// Tablets / phones used as a (remote) screen: cap the resolution at 1 CSS pixel and the frame rate
// (see frame()) so they stay cool and keep their battery; the GPU savings are invisible at arm's length.
const HANDHELD = matchMedia('(pointer: coarse)').matches;
const PR_MAX = Math.min(devicePixelRatio, HANDHELD ? 1 : 2), PR_MIN = Math.min(PR_MAX, 0.6);
let pixelRatio = Math.min(PR_MAX, 1.25);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;   // keeps the bright cartoon colours, rolls off highlights
renderer.toneMappingExposure = 1.0;
$('view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe8f7, 260, 1100);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 4000);

addEventListener('keydown', (e) => {
  if (e.target?.tagName === 'INPUT') return;
  if (e.key === 'l' || e.key === 'L') switchLang();   // L: 中文 / English
  else if (e.key === 'Escape' && !$('dlg')?.classList.contains('on')) {
    e.stopImmediatePropagation();                     // (the dialog it opens would take this same Esc as "cancel")
    askEndMatch();
  }
});
/** Esc on the big screen: end the match (after a yes) and take everyone back to the lobby. */
async function askEndMatch() {
  if (WATCH || G.phase === 'lobby' || !G.roster.length) return;
  if (!await Dialog.ask(tl('End this match? Everyone goes back to the lobby.'), { ok: 'End match', danger: true })) return;
  if (G.phase !== 'lobby') backToLobby('Match ended', 'Back in the lobby');
}
$('reelSkip').onclick = () => { if (!WATCH) endReel(); };

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  perf.ceil = PR_MAX; perf.floor = PR_MIN; perf.tried = null;
});

// ---- adaptive resolution: hold ~60 fps on any GPU by trading render resolution for frame rate.
// Too slow -> lower the pixel ratio (and remember that ceiling); steady headroom -> raise it again.
const perf = { acc: 0, n: 0, good: 0, ceil: PR_MAX, floor: PR_MIN, tried: null };
function setPixelRatio(pr) {
  pixelRatio = pr; perf.settle = true;
  renderer.setPixelRatio(pr);
}
function adaptResolution(ms) {
  if (ms > 120) return;                                   // one-off hitches (building a hole) don't count
  perf.acc += ms; perf.n++;
  if (perf.acc < 1000) return;
  const avg = perf.acc / perf.n;
  perf.acc = perf.n = 0;
  if (perf.settle) { perf.settle = false; return; }        // the second after a change includes re-allocating buffers
  if (avg > 19) {                                         // below ~52 fps
    perf.good = 0;
    const t = perf.tried;
    if (t && avg > t.avg * 0.95) {
      // the last step down didn't help (something other than pixels is the limit): undo it and stop there
      perf.tried = null; perf.floor = perf.ceil = t.pr;
      setPixelRatio(t.pr);
    } else if (pixelRatio > perf.floor + 0.01) {
      perf.tried = { pr: pixelRatio, avg };
      perf.ceil = pixelRatio * 0.95;
      setPixelRatio(Math.max(perf.floor, pixelRatio * (avg > 30 ? 0.75 : 0.87)));
    }
    return;
  }
  perf.tried = null;
  if (avg < 17.6 && ++perf.good >= 4) {
    perf.good = 0;
    const up = Math.min(PR_MAX, perf.ceil, pixelRatio * 1.12);
    if (up > pixelRatio + 0.01) setPixelRatio(up);
  }
}

scene.add(new THREE.HemisphereLight(0xe6f4ff, 0x4d7a3a, 1.4));
const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 250 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
const SUN_OFFSET = new THREE.Vector3(-40, 90, -30);      // sun sits here relative to what the camera looks at
const SUN_DIR = SUN_OFFSET.clone().normalize();
// the shadow camera's own x / y axes (it looks along -SUN_DIR with y up), for snapping it to whole texels
const SUN_X = new THREE.Vector3(0, 1, 0).cross(SUN_DIR).normalize(), SUN_Y = SUN_DIR.clone().cross(SUN_X);

function lightLevels() {
  sun.intensity = sun.userData.base ?? 2.4;
  hemi.intensity = hemi.userData.base ?? 1.12;
  scene.environmentIntensity = 0.55;
}

// Sky: zenith/horizon gradient, sun disc + glow, horizon haze and slowly drifting clouds.
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {
    top: { value: new THREE.Color(0x3d8fe0) }, bottom: { value: new THREE.Color(0xd8eefa) },
    sunDir: { value: SUN_DIR }, sunColor: { value: new THREE.Color(0xfff4e0) },
    clouds: { value: 0.5 }, cloudColor: { value: new THREE.Color(0xffffff) }, time: { value: 0 },
  },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform vec3 top, bottom, sunColor, cloudColor, sunDir; uniform float clouds, time; varying vec3 vP;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
    void main() {
      vec3 d = normalize(vP);
      float h = d.y;
      vec3 col = mix(bottom, top, pow(clamp(h * 1.6, 0.0, 1.0), 0.75));
      col = mix(col, bottom * 0.92, smoothstep(0.0, -0.2, h));                 // haze below the horizon
      float s = max(dot(d, sunDir), 0.0);
      if (h > -0.02) {
        vec2 uv = d.xz / (h + 0.12) * 1.1 + vec2(time * 0.006, time * 0.003);
        float n = fbm(uv * 1.4);
        float c = smoothstep(0.62 - clouds * 0.32, 0.9, n) * smoothstep(-0.02, 0.18, h);
        vec3 cc = cloudColor * (0.78 + 0.3 * n) + sunColor * 0.25 * pow(s, 6.0);
        col = mix(col, cc, c * 0.9);
        s *= 1.0 - c * 0.85;                                                    // clouds dim the sun
      }
      col += sunColor * (pow(s, 900.0) * 8.0 + pow(s, 24.0) * 0.45 + pow(s, 4.0) * 0.12);
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(2500, 48, 24), skyMat);
scene.add(sky);
// The same sky, small, in its own scene: rendered into an environment map so water, balls and
// metal reflect it and everything gets soft sky-coloured ambient light.
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMat));
const pmrem = new THREE.PMREMGenerator(renderer);
// The sky reflection map depends only on the theme: render it once per theme (~100 ms) and reuse it.
const envCache = new Map();
function refreshEnvironment(key) {
  let rt = envCache.get(key);
  if (!rt) {
    const t = skyMat.uniforms.time.value; skyMat.uniforms.time.value = 0;
    rt = pmrem.fromScene(envScene, 0.02);
    skyMat.uniforms.time.value = t;
    envCache.set(key, rt);
  }
  scene.environment = rt.texture;
}
scene.environmentIntensity = 0.55;

const groundMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...SURFACES.ob.color.map(c => c / 255), THREE.SRGBColorSpace), roughness: 1 });
const hemi = scene.children.find(o => o.isHemisphereLight);
const DEFAULT_LOOK = { sky: [0x3d8fe0, 0xd8eefa], fog: 0xcfe8f7, ground: 0x4d7a3a, hills: [0x3f7a3a, 0x4c8a45],
  light: { sun: 0xfff4e0, sunI: 2.4, hemi: 0xe6f4ff, hemiI: 1.4 } };
// Sky detail per theme (clouds 0 = clear .. 1 = overcast).
const SKY_FX = {
  meadow: { clouds: 0.5 }, desert: { clouds: 0.12 }, autumn: { clouds: 0.45 }, alpine: { clouds: 0.5 },
  links: { clouds: 0.85, cloudColor: 0xf4f6f8 }, winter: { clouds: 0.7, cloudColor: 0xeef2f6 },
  volcano: { clouds: 0.65, cloudColor: 0x6a4a44 }, sakura: { clouds: 0.35, cloudColor: 0xfff2f6 },
  candy: { clouds: 0.45, cloudColor: 0xfff0f8 }, maya: { clouds: 0.55, cloudColor: 0xf2f4ee },
};
// Weather over the theme's own look: rain greys the sky and dims the sun; fog closes in on the course.
// grey = what sky/fog/sun blend toward (by mix); fog = [near, far] in metres.
const WEATHER_LOOK = {
  rain: { grey: 0x7d8792, mix: 0.65, clouds: 1, cloudColor: 0x8b929a, sun: 0.45, hemi: 0.8, fog: [70, 520] },
  fog:  { grey: 0xdde2e6, mix: 0.85, clouds: 1, cloudColor: 0xe6eaed, sun: 0.6, hemi: 1.0, fog: [6, 125] },
  gale: { clouds: 0.9 },
  chaos: { grey: 0x434b55, mix: 0.75, clouds: 1, cloudColor: 0x5a616a, sun: 0.3, hemi: 0.7, fog: [50, 420] },
};
function applyTheme(h) {
  const T = { ...DEFAULT_LOOK, ...themeOf(h) };
  const fx = SKY_FX[h.theme || 'meadow'] || SKY_FX.meadow;
  const W = WEATHER_LOOK[G.weather] || {}, grey = new THREE.Color(W.grey ?? 0), k = W.grey != null ? W.mix : 0;
  skyMat.uniforms.top.value.set(T.sky[0]).lerp(grey, k);
  skyMat.uniforms.bottom.value.set(T.sky[1]).lerp(grey, k);
  skyMat.uniforms.sunColor.value.set(T.light.sun).lerp(grey, k);
  skyMat.uniforms.clouds.value = Math.max(fx.clouds, W.clouds ?? 0);
  skyMat.uniforms.cloudColor.value.set(W.cloudColor ?? fx.cloudColor ?? 0xffffff);
  scene.fog.color.set(T.fog).lerp(grey, k);
  [scene.fog.near, scene.fog.far] = W.fog || [260, 1100];
  hemi.groundColor.set(T.ground);
  hemi.color.set(T.light.hemi); hemi.userData.base = T.light.hemiI * 0.8 * (W.hemi ?? 1);     // the sky environment adds the rest
  sun.color.set(T.light.sun); sun.userData.base = T.light.sunI * (W.sun ?? 1);
  lightLevels();
  groundMat.color.setRGB(...surfaceColor(h, 'ob').map(c => c / 255), THREE.SRGBColorSpace);
  refreshEnvironment(`${h.theme || 'meadow'}|${W.grey != null ? G.weather : ''}`);
  return T;
}

// =====================================================================  helpers
const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...opts });
function cyl(a, b, r, material, r2 = r) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, len, 10), material);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  m.castShadow = true;
  return m;
}
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const dirOf = (angle) => v3(Math.sin(angle), 0, Math.cos(angle));
const ease = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
function disposeTree(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) { m.map?.dispose(); m.dispose(); }
  });
}
/** renderer.compileAsync, except that a material disposed before its program is ready (its course torn
 *  down meanwhile) drops out of the wait: three.js's own version throws in its polling timer and never resolves. */
function compileAsync(sc, cam, target = null) {
  return new Promise((resolve) => {
    const mats = renderer.compile(sc, cam, target), props = renderer.properties;
    const check = () => {
      for (const m of mats) { const p = props.get(m).currentProgram; if (!p || p.isReady()) mats.delete(m); }
      if (mats.size) setTimeout(check, 10); else resolve(sc);
    };
    check();
  });
}

// =====================================================================  water / lava
const waterTime = { value: 0 };
const GLSL_NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
`;
/**
 * Material for a water ellipse: shallow-to-deep colour toward the middle, animated wave normals
 * (so the sky reflection ripples), foam along the shore and around islands. Lava: slowly flowing
 * glowing veins under a dark crust. Ice: smooth and reflective.
 */
function waterMaterial(w, look = {}) {
  const kind = w.kind === 'lava' ? 1 : w.kind === 'ice' ? 2 : 0;
  const liq = look.liquid || {}, opaque = liq.opacity === 1;
  const m = kind === 1 ? new THREE.MeshStandardMaterial({ color: 0x2a0a04, emissive: 0xffffff, roughness: 0.7, envMapIntensity: 0.2 })
    : kind === 2 ? new THREE.MeshStandardMaterial({ color: 0xdaf0fa, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.92, envMapIntensity: 1.2 })
    : new THREE.MeshStandardMaterial({ color: liq.color ?? 0x2f86d0, roughness: opaque ? 0.22 : 0.05, metalness: 0, transparent: !opaque, opacity: 0.86, envMapIntensity: opaque ? 0.7 : 1.6 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uTime: waterTime, uKind: { value: kind }, uRot: { value: w.rot || 0 },
      uFoam: { value: new THREE.Color().setRGB(...(liq.foam || [1, 1, 1])) }, uOpaque: { value: opaque ? 1 : 0 },
      uC: { value: new THREE.Vector2(w.c[0], w.c[1]) }, uR: { value: new THREE.Vector2(w.rx, w.rz) },
      uIsle: { value: new THREE.Vector3(w.isle?.c[0] ?? 0, w.isle?.c[1] ?? 0, w.isle?.r ?? 0) },
    });
    sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uTime, uRot, uOpaque; uniform vec2 uC, uR; uniform vec3 uIsle, uFoam; uniform int uKind; varying vec3 vWPos;\n' + GLSL_NOISE +
      sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 wp = vWPos.xz, dl = wp - uC;
          float cr = cos(uRot), sr = sin(uRot);
          float edge = length(vec2(dl.x * cr - dl.y * sr, dl.x * sr + dl.y * cr) / uR);   // 0 middle .. 1 shore
          float isleD = uIsle.z > 0.0 ? distance(wp, uIsle.xy) - uIsle.z : 1e3;           // metres from an island shore
          if (uKind == 0) {
            float deep = smoothstep(0.95, 0.3, edge);
            diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(1.1, 1.3, 1.05), vec3(1.3, 1.15, 1.0), uOpaque),
                                   diffuseColor.rgb * mix(vec3(0.4, 0.55, 0.8), vec3(0.62, 0.52, 0.48), uOpaque), deep);
            float n = fbm(wp * 0.35 + vec2(uTime * 0.15, -uTime * 0.1));
            float foam = smoothstep(0.935, 0.99, edge + n * 0.04) + smoothstep(2.5, 0.4, isleD + n * 1.2);
            foam = clamp(foam, 0.0, 1.0) * (0.65 + 0.35 * sin(uTime * 1.5 + n * 6.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, foam * 0.85);
            diffuseColor.a = mix(mix(mix(0.72, 0.95, deep), 1.0, foam), 1.0, uOpaque);
          }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          if (uKind == 0) {
            vec2 g = 0.060 * vec2(0.8, 0.6) * cos(dot(wp, vec2(0.8, 0.6)) * 0.9 + uTime * 1.6)
                   + 0.045 * vec2(-0.5, 0.86) * cos(dot(wp, vec2(-0.5, 0.86)) * 1.4 + uTime * 2.1)
                   + 0.030 * vec2(0.95, -0.3) * cos(dot(wp, vec2(0.95, -0.3)) * 2.3 + uTime * 2.7);
            vec2 q = wp * 0.8 + uTime * vec2(0.3, 0.2);
            g += 0.12 * vec2(noise(q + vec2(0.6, 0.0)) - noise(q - vec2(0.6, 0.0)), noise(q + vec2(0.0, 0.6)) - noise(q - vec2(0.0, 0.6)));
            normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x, 1.0, -g.y)), 0.0)).xyz);
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (uKind == 1) {
            float f = fbm(wp * 0.09 + vec2(uTime * 0.03, uTime * 0.017));
            float f2 = fbm(wp * 0.25 - vec2(uTime * 0.05, 0.0));
            float crust = smoothstep(0.48, 0.62, f * 0.7 + f2 * 0.3);
            float pulse = 0.85 + 0.15 * sin(uTime * 2.0 + f2 * 8.0);
            float vein = smoothstep(0.5, 0.25, abs(f2 - 0.5) * 2.0 + crust);          // hottest streaks: yellow
            vec3 hot = mix(vec3(1.0, 0.16, 0.015), vec3(1.0, 0.45, 0.05), vein) * 1.4 * pulse;
            totalEmissiveRadiance = mix(hot, vec3(0.06, 0.012, 0.0), crust);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.02, 0.02), crust);
          }`);
  };
  return m;
}

// =====================================================================  course
// =====================================================================  wind sway
const windU = { value: new THREE.Vector3(0, 0, 1) };   // (dir.x, speed, dir.z) for swaying foliage
function updateWind() {
  const ws = G.wind.speed || 0;
  windU.value.set(ws ? G.wind.x / ws : 0, ws, ws ? G.wind.z / ws : 1);
}

// =====================================================================  tree models
/** Average normals of vertices that share a position, so displaced/merged shapes shade smoothly. */
function smoothNormals(g) {
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, acc = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 1e3)},${Math.round(p.getY(i) * 1e3)},${Math.round(p.getZ(i) * 1e3)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i), a = acc.get(k) || [0, 0, 0];
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); acc.set(k, a);
  }
  for (let i = 0; i < p.count; i++) { const a = acc.get(key(i)), l = Math.hypot(...a) || 1; n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
  return g;
}
/** Fake ambient occlusion baked into vertex colours: darker underneath and inside. */
function bakeAO(g, lo, hi, dark = 0.5) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, (p.getY(i) - lo) / (hi - lo)));
    const v = dark + (1 - dark) * t * t * (3 - 2 * t);
    c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function mergeGeos(list) {
  const parts = list.map(g => (g.index ? g.toNonIndexed() : g));
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const arr = new Float32Array(parts.reduce((n, g) => n + g.attributes[name].array.length, 0));
    let o = 0; for (const g of parts) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}
// Broadleaf canopy: a sphere pushed out into a few leafy clusters, with small-scale lumps.
const canopyGeo = (() => {
  const g = new THREE.IcosahedronGeometry(1, 4), p = g.attributes.position, v = new THREE.Vector3();
  const lobes = [[0.2, 1, 0.1], [0.9, 0.3, 0.2], [-0.7, 0.4, 0.6], [-0.3, 0.2, -0.95], [0.5, -0.2, -0.7], [-0.8, -0.1, -0.4], [0.3, 0.5, 0.9]]
    .map(d => new THREE.Vector3(...d).normalize());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 0.82;
    for (const l of lobes) r += 0.2 * Math.pow(Math.max(0, v.dot(l)), 6);
    r += 0.05 * Math.sin(v.x * 11 + v.y * 7) * Math.sin(v.z * 9 - v.y * 5);
    if (v.y < 0) r *= 1 + v.y * 0.25;            // flatter underside
    p.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  return bakeAO(smoothNormals(g), -0.8, 0.7, 0.42);
})();
// Pine: three stacked, slightly drooping tiers.
const pineGeo = (() => {
  const tiers = [[0, 0.5, 1], [0.3, 0.42, 0.76], [0.56, 0.44, 0.5]].map(([y, h, r]) => {
    const c = new THREE.ConeGeometry(r, h, 14, 2, false).translate(0, y + h / 2, 0);
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) - y) < 1e-4) {            // jagged, drooping rim
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const k = 1 + 0.12 * Math.sin(a * 7 + y * 30);
        p.setXYZ(i, p.getX(i) * k, y - 0.05 * k, p.getZ(i) * k);
      }
    }
    return c;
  });
  const g = mergeGeos(tiers);
  return bakeAO(smoothNormals(g), 0, 1, 0.5);
})();
// Palm crown: arching fronds with a folded midrib, hub at the origin, tips drooping to y = -1.
const palmGeo = (() => {
  const pos = [], idx = [], SEG = 10, NF = 9;
  for (let f = 0; f < NF; f++) {
    const a = f / NF * Math.PI * 2 + (f % 2) * 0.2, ca = Math.cos(a), sa = Math.sin(a);
    const lift = 0.35 - (f % 3) * 0.12;
    const o = pos.length / 3;
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, d = t * (0.9 + (f % 2) * 0.12), y = lift * t - (1 + lift) * t * t;
      const w = 0.2 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.1)), 0.6);
      for (const k of [-1, 0, 1]) {
        const px = ca * d - sa * w * k, pz = sa * d + ca * w * k;
        pos.push(px, y + (k ? -0.05 * w * 4 : 0), pz);
      }
      if (i) { const b = o + (i - 1) * 3; idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return bakeAO(smoothNormals(g), -1, 0.2, 0.6);
})();
/** Make an instanced foliage material sway in the wind (more at the top). */
function swaying(m, amp, tips = false) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterTime; sh.uniforms.uWind = windU;
    sh.vertexShader = 'uniform float uTime; uniform vec3 uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz;
        float sw = sin(uTime * 1.1 + ip.x * 0.21 + ip.z * 0.17) * 0.6 + sin(uTime * 2.7 + ip.x * 0.5 + transformed.y * 2.0) * 0.25;
        float k = ${amp.toFixed(3)} * (0.35 + uWind.y * 0.12) * ${tips ? 'length(transformed.xz) * 1.6' : 'max(transformed.y + 1.0, 0.0)'};
        transformed.xz += (uWind.xz * (0.6 + 0.4 * sw) + vec2(sw, -sw) * 0.3) * k;
      #endif`);
  };
  return m;
}

// =====================================================================  props (obstacles)
// Built in each prop's own frame (x across the hole, z along it, y up, size 1) to match the
// collision shapes in course.js PROP_KINDS; the group is then placed, turned and scaled.
const propAnim = [];                       // per-frame animations of the current hole's props
const ROCK_TINT = { desert: 0xb98256, volcano: 0x2c2628, winter: 0x8d96a0, links: 0x9a9888, sakura: 0x8f8c86, alpine: 0x858a84, maya: 0xa49c7e, candy: 0xe0b8a0 };
function lumpy(r, h, seed, detail = 2) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + 0.16 * Math.sin(v.x * 4.1 + seed) * Math.sin(v.z * 3.7 - seed * 1.3) + 0.08 * Math.sin(v.y * 7 + seed * 2.1);
    p.setXYZ(i, v.x * r * n, Math.max(-0.4, v.y) * h * n, v.z * r * n);
  }
  g.computeVertexNormals();
  return g;
}
function gable(w, d, hgt) {                 // a prism roof: ridge along z
  const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, hgt); sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
}
const PROP_BUILD = {
  rock(g, q, h, seed) {
    g.add(new THREE.Mesh(lumpy(2.4, 1.8, seed), mat(ROCK_TINT[h.theme] ?? 0x8d8a80, { flatShading: true, roughness: 0.9 })));
    if (h.theme === 'winter') { const c = new THREE.Mesh(lumpy(1.9, 0.5, seed + 1), mat(0xf4f8fb, { flatShading: true })); c.position.y = 1.45; g.add(c); }
  },
  boulder(g, q, h, seed) {
    g.add(new THREE.Mesh(lumpy(4.2, 3.6, seed, 3), mat(ROCK_TINT[h.theme] ?? 0x8d8a80, { flatShading: true, roughness: 0.92 })));
    const b2 = new THREE.Mesh(lumpy(2.2, 1.6, seed + 3), mat(ROCK_TINT[h.theme] ?? 0x8d8a80, { flatShading: true }));
    b2.position.set(3.4, 0, 1.6); g.add(b2);
    if (h.theme === 'winter') { const c = new THREE.Mesh(lumpy(3.4, 0.9, seed + 1), mat(0xf4f8fb, { flatShading: true })); c.position.y = 2.9; g.add(c); }
  },
  butte(g, q, h, seed) {
    // layered sandstone: a stack of slightly offset, banded drums
    const bands = [0xc08a5a, 0xa9704a, 0xc99868, 0xb07850, 0xd2a070];
    for (let i = 0; i < 5; i++) {
      const y0 = i * 4.4, r0 = 9 - i * 0.5, r1 = 9 - (i + 1) * 0.5;
      const geo = new THREE.CylinderGeometry(r1 * (0.97 + 0.05 * Math.sin(i * 3 + seed)), r0, 4.4, 11, 1).translate(Math.sin(i * 1.7 + seed) * 0.5, y0 + 2.2, Math.cos(i * 2.3) * 0.4);
      g.add(new THREE.Mesh(geo, mat(bands[i], { flatShading: true, roughness: 0.95 })));
    }
    const cap = new THREE.Mesh(lumpy(6.6, 0.8, seed, 1), mat(0xb4804e, { flatShading: true })); cap.position.y = 22; g.add(cap);
  },
  wall(g, q, h, seed) {
    const stone = mat(ROCK_TINT[h.theme] ?? 0x8e8a7e, { flatShading: true, roughness: 0.95 });
    const rnd = (i) => ((Math.sin(i * 12.9898 + seed) * 43758.5453) % 1 + 1) % 1;
    // it follows the ground along its length: each stone sits on the ground under it (as its hitbox does)
    const c = Math.cos(q.yaw), sn = Math.sin(q.yaw), k = q.size;
    const lift = (x) => (heightAt(h, q.x + x * k * c, q.z - x * k * sn) - 0.15 - q.y) / k;
    let i = 0;
    for (let row = 0; row < 3; row++) for (let x = -9 + (row % 2) * 0.6; x < 9; ) {
      const w = 0.9 + rnd(i++) * 0.9, hh = 0.42 + rnd(i++) * 0.1, cx = x + Math.min(w, 9 - x) / 2;
      const b = new THREE.Mesh(new THREE.BoxGeometry(Math.min(w, 9 - x) - 0.06, hh, 1.1 - row * 0.15), stone);
      b.position.set(cx, lift(cx) + row * 0.43 + hh / 2, (rnd(i++) - 0.5) * 0.1);
      b.rotation.y = (rnd(i++) - 0.5) * 0.06;
      g.add(b); x += w;
    }
  },
  windmill(g, q, h, seed) {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(2.8, 4.4, 12, 16).translate(0, 6, 0), mat(0xf1ece2, { roughness: 0.85 })));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 3.4, 4, 16).translate(0, 13.9, 0), mat(0x8a3a2a, { roughness: 0.7 })));
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.6, 0.4), mat(0x5a3a22)); door.position.set(0, 1.3, -4.2); g.add(door);
    for (const y of [5, 8.5]) { const w = new THREE.Mesh(new THREE.BoxGeometry(1, 1.2, 0.3), mat(0x2b3a4a, { roughness: 0.3 })); w.position.set(0, y, -(4.4 - y * 0.13) + 0.05); g.add(w); }
    const hub = new THREE.Group(); hub.position.set(0, 11, -3.6);
    const wood = mat(0x7a5a3a), sail = mat(0xf6f1e6, { side: THREE.DoubleSide, roughness: 0.9 });
    hub.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.8, 10).rotateX(Math.PI / 2), wood));
    for (let k = 0; k < 4; k++) {
      const arm = new THREE.Group(); arm.rotation.z = k * Math.PI / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.25, 7.5, 0.25).translate(0, 3.9, 0), wood);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 5.6).translate(0.85, 4.6, -0.05), sail);
      arm.add(spar, cloth); hub.add(arm);
    }
    g.add(hub);
    propAnim.push((dt) => { hub.rotation.z += dt * (0.4 + G.wind.speed * 0.12); });
  },
  barn(g, q, h, seed) {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(12, 5, 9).translate(0, 2.5, 0), mat(0xa8342a, { roughness: 0.85 })));
    g.add(new THREE.Mesh(gable(13, 9.8, 2.8).rotateY(Math.PI / 2).translate(0, 5, 0), mat(0x4a3a34, { roughness: 0.8 })));
    const trim = mat(0xf2eee6);
    const door = new THREE.Mesh(new THREE.BoxGeometry(4, 3.6, 0.2), mat(0x8a2a22)); door.position.set(0, 1.8, -4.55); g.add(door);
    for (const sgn of [-1, 1]) { const x = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.25, 0.1), trim); x.position.set(0, 1.8, -4.68); x.rotation.z = sgn * 0.73; g.add(x); }
    const loft = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 0.2), trim); loft.position.set(0, 5.6, -4.6); g.add(loft);
  },
  cabin(g, q, h, seed) {
    const log = mat(0x7a5232, { roughness: 0.9 });
    for (let i = 0; i < 8; i++) {   // stacked logs
      const y = 0.24 + i * 0.47;
      for (const [w, d, x, z, rot] of [[9.4, 0, 0, 3.5, 1], [9.4, 0, 0, -3.5, 1], [7.4, 0, 4.5, 0, 0], [7.4, 0, -4.5, 0, 0]]) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, w, 8).rotateZ(Math.PI / 2), log);
        if (!rot) m.rotation.y = Math.PI / 2;
        m.position.set(x, y + (rot ? 0 : 0.23), z); g.add(m);
      }
    }
    g.add(new THREE.Mesh(gable(10.4, 8.6, 2.3).translate(0, 3.8, 0), mat(0x3e4a3a, { roughness: 0.8 })));
    const ch = new THREE.Mesh(new THREE.BoxGeometry(1, 2.4, 1).translate(2.6, 5.4, 1.5), mat(0x6e6a64, { flatShading: true })); g.add(ch);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.3, 0.2), mat(0x4a3020)); door.position.set(0, 1.15, -3.75); g.add(door);
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1, 0.15), mat(0xffd890, { emissive: 0xffb050, emissiveIntensity: 0.6 })); win.position.set(2.6, 2, -3.75); g.add(win);
  },
  lighthouse(g, q, h, seed) {
    for (let i = 0; i < 5; i++) {
      const r0 = 3.4 - i * 0.22, r1 = 3.4 - (i + 1) * 0.22;
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 4, 20).translate(0, i * 4 + 2, 0), mat(i % 2 ? 0xc8302a : 0xf4f2ee, { roughness: 0.6 })));
    }
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 0.4, 20).translate(0, 20.2, 0), mat(0x2a2a2e)));
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.2, 14).translate(0, 21.5, 0),
      mat(0xfff4c0, { emissive: 0xffe08a, emissiveIntensity: 2.2, roughness: 0.2 }));
    g.add(lamp);
    g.add(new THREE.Mesh(new THREE.ConeGeometry(1.9, 1.8, 14).translate(0, 23.5, 0), mat(0xc8302a)));
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.3), mat(0x3a3a40)); door.position.set(0, 1.2, -3.35); g.add(door);
    propAnim.push((dt, now) => { lamp.material.emissiveIntensity = 1.6 + 1.2 * Math.max(0, Math.sin(now / 600)); });
  },
  igloo(g, q, h, seed) {
    // snow blocks: a canvas brick pattern on a dome, an entrance tunnel facing the tee
    const tex = (() => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
      x.fillStyle = '#f4f8fc'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#c4d2de'; x.lineWidth = 2;
      for (let r = 0; r < 8; r++) { const y = r * 16; x.beginPath(); x.moveTo(0, y); x.lineTo(256, y); x.stroke();
        for (let k = 0; k < 16; k++) { const bx = k * 16 + (r % 2) * 8; x.beginPath(); x.moveTo(bx, y); x.lineTo(bx, y + 16); x.stroke(); } }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); return t;
    })();
    const snow = mat(0xffffff, { map: tex, roughness: 0.6 });
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(4.6, 3.4, 4.6), snow));
    const tun = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.6, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0, -4.6), snow);
    g.add(tun);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(1.05, 16, 0, Math.PI).rotateY(Math.PI), mat(0x1c2630));
    hole.position.z = -5.92; g.add(hole);
  },
  snowman(g, q, h, seed) {
    const snow = mat(0xf8fbff, { roughness: 0.7 });
    for (const [r, y] of [[1.1, 0.9], [0.8, 2.2], [0.55, 3.2]]) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), snow); m.position.y = y; g.add(m); }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.5, 8).rotateX(-Math.PI / 2), mat(0xf07a20)); nose.position.set(0, 3.2, -0.75); g.add(nose);
    for (const x of [-0.2, 0.2]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0x111111)); e.position.set(x, 3.38, -0.5); g.add(e); }
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.6, 14).translate(0, 3.95, 0), mat(0x1a1a1e)); g.add(hat);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.13, 8, 20).rotateX(Math.PI / 2), mat(0xc8302a)); scarf.position.y = 2.75; g.add(scarf);
  },
  volcano(g, q, h, seed) {
    const geo = new THREE.CylinderGeometry(5, 22, 16, 30, 6, true), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = p.getY(i), a = Math.atan2(z, x);
      const k = 1 + 0.09 * Math.sin(a * 5 + seed) + 0.06 * Math.sin(a * 11 + y * 0.5);
      p.setXYZ(i, x * k, y + 8, z * k);
    }
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat(0x5a4842, { flatShading: true, roughness: 0.95 })));
    // glowing lava streaks running down the flanks
    const streak = mat(0x2a0a04, { emissive: 0xff5a14, emissiveIntensity: 1.8 });
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + seed, s = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.2, 15, 6, 1, true), streak);
      s.position.set(Math.cos(a) * 13.2, 8, Math.sin(a) * 13.2);
      s.lookAt(Math.cos(a) * 30, -14, Math.sin(a) * 30); s.rotateX(Math.PI / 2);
      g.add(s);
    }
    const lava = new THREE.Mesh(new THREE.CircleGeometry(5.2, 24).rotateX(-Math.PI / 2), mat(0x2a0a04, { emissive: 0xff6a1a, emissiveIntensity: 2.4 }));
    lava.position.y = 14.6; g.add(lava);
    const puffs = [];
    const smokeM = mat(0x4a4040, { transparent: true, opacity: 0.5, roughness: 1, depthWrite: false });
    for (let k = 0; k < 7; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), smokeM.clone()); puffs.push(m); g.add(m); }
    propAnim.push((dt, now) => {
      puffs.forEach((m, k) => {
        const t = ((now / 7000) + k / puffs.length) % 1;
        m.position.set(Math.sin(k * 2.3) * 2 + t * 6 * (G.wind.x || 0.3), 15 + t * 28, Math.cos(k * 1.7) * 2 + t * 6 * (G.wind.z || 0.2));
        m.scale.setScalar(2.5 + t * 9);
        m.material.opacity = 0.55 * (1 - t) * Math.min(1, t * 6);
      });
      lava.material.emissiveIntensity = 2.1 + 0.5 * Math.sin(now / 400);
    });
  },
  spire(g, q, h, seed) {
    const geo = new THREE.CylinderGeometry(0.25, 2.2, 8, 5, 3).translate(0, 4, 0), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + p.getY(i) * 0.06 * Math.sin(seed));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat(h.theme === 'desert' ? 0xb57a4e : 0x1d1820, { flatShading: true, roughness: h.theme === 'desert' ? 0.95 : 0.25, metalness: 0.1 })));
    const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 1.1, 4, 5).translate(0, 2, 0), mat(h.theme === 'desert' ? 0xa86e44 : 0x241c26, { flatShading: true, roughness: 0.3 }));
    s2.position.set(1.8, 0, 0.6); s2.rotation.z = -0.25; g.add(s2);
  },
  pagoda(g, q, h, seed) {
    const wall = mat(0xf0e6d4, { roughness: 0.8 }), red = mat(0xb8322a, { roughness: 0.7 }), roof = mat(0x2e3238, { roughness: 0.6 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.8, 9.6).translate(0, 0.4, 0), mat(0x8c8a84, { flatShading: true })));
    let y = 0.8;
    for (let i = 0; i < 3; i++) {
      const w = 7.6 - i * 1.7, bh = 3 - i * 0.3;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(w, bh, w).translate(0, y + bh / 2, 0), i ? red : wall));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {   // corner posts
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, bh, 0.4).translate(sx * w / 2, y + bh / 2, sz * w / 2), red); g.add(post);
      }
      y += bh;
      const rf = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.42, w * 0.95, 1.3, 4, 1).rotateY(Math.PI / 4).translate(0, y + 0.65, 0), roof);
      g.add(rf); y += 1.1;
    }
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 3.2, 8).translate(0, y + 1.6, 0), mat(0xc9a24a, { metalness: 0.7, roughness: 0.3 }));
    g.add(sp);
  },
  torii(g, q, h, seed) {
    const red = mat(0xd2402a, { roughness: 0.55 }), black = mat(0x1c1a1c, { roughness: 0.5 });
    for (const x of [-4.2, 4.2]) {
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 7.4, 14).translate(x, 3.7, 0), red));
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.6, 14).translate(x, 0.3, 0), black));
    }
    g.add(new THREE.Mesh(new THREE.BoxGeometry(11, 0.45, 0.5).translate(0, 6.3, 0), red));
    const top = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.6, 1.0).translate(0, 7.45, 0), black); g.add(top);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.5, 0.8).translate(0, 7.0, 0), red));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.1, 0.4).translate(0, 6.85, 0), red));
  },
  lantern(g, q, h, seed) {
    const stone = mat(0x9a968e, { flatShading: true, roughness: 0.95 });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, 0.35, 6).translate(0, 0.18, 0), stone));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 1.2, 8).translate(0, 0.95, 0), stone));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.5, 0.25, 6).translate(0, 1.65, 0), stone));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 0.65).translate(0, 2.05, 0), mat(0xffe2a0, { emissive: 0xffb860, emissiveIntensity: 0.9 })));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.55, 6).translate(0, 2.6, 0), stone));
  },
  // ---- farm
  hay(g, q, h, seed) {
    const straw = mat(0xd8b860, { roughness: 1 }), end = mat(0xc4a04a, { roughness: 1 });
    for (const [x, z, ry] of [[-1.2, 0, 0.3], [1.0, 0.4, -0.5], [0, -1.6, 1.2]]) {
      const b = new THREE.Group();
      b.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.5, 18), [straw, end, end]));
      // bale lies on its side; spiral lines on the ends come from the darker caps
      b.rotation.set(0, ry, Math.PI / 2); b.position.set(x, 0.9, z); g.add(b);
    }
  },
  cow(g, q, h, seed) {
    const white = mat(0xf4f2ee, { roughness: 0.8 }), black = mat(0x222222, { roughness: 0.8 }), pink = mat(0xe8a8a0);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.95, 2.0).translate(0, 1.15, 0), white); g.add(body);
    for (const [x, y, z, w, d] of [[0.3, 1.4, 0.3, 0.42, 0.7], [-0.3, 1.0, -0.4, 0.42, 0.6], [0.2, 1.1, -0.7, 0.62, 0.4]]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), black); sp.position.set(x, y + 0.36, z); g.add(sp);
    }
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.7).translate(0, 1.5, 1.25), white); g.add(head);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.2).translate(0, 1.35, 1.65), pink); g.add(nose);
    for (const x of [-0.38, 0.38]) { const ear = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.15).translate(x, 1.72, 1.1), black); g.add(ear); }
    for (const x of [-0.32, 0.32]) for (const z of [-0.75, 0.75]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.22).translate(x, 0.35, z), white); g.add(leg);
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08).translate(0, 1.15, -1.05), white); g.add(tail);
    propAnim.push((dt, now) => { head.rotation.x = Math.max(0, Math.sin(now / 1800 + seed)) * 0.5; tail.rotation.x = Math.sin(now / 300 + seed) * 0.3; });
  },
  scarecrow(g, q, h, seed) {
    const wood = mat(0x7a5a3a), shirt = mat([0xc8402a, 0x3a6ab0, 0x5a8a3a][Math.abs(Math.round(seed)) % 3], { roughness: 0.95 });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.6, 8).translate(0, 1.3, 0), wood));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8).rotateZ(Math.PI / 2).translate(0, 1.9, 0), wood));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.35).translate(0, 1.75, 0), shirt));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10).translate(0, 2.5, 0), mat(0xe8d090)));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.6, 0.5, 16).translate(0, 2.85, 0), mat(0xc8a050, { roughness: 1 })));
  },
  balloon(g, q, h, seed) {
    // a hot-air balloon hanging over the course (the envelope and the basket both block shots)
    const tex = (() => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 8; const x = c.getContext('2d');
      const cols = [['#e8402a', '#f6d23a'], ['#2a7ae8', '#f4f4f4'], ['#8a3ad8', '#f69a2a'], ['#2ab87a', '#f4e04a']][Math.abs(Math.round(seed * 3)) % 4];
      for (let i = 0; i < 16; i++) { x.fillStyle = cols[i % 2]; x.fillRect(i * 16, 0, 16, 8); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const env = new THREE.Mesh(new THREE.SphereGeometry(4, 32, 20).scale(1, 1.18, 1), mat(0xffffff, { map: tex, roughness: 0.55 }));
    env.position.y = 24;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 0.8, 2.2, 20, 1, true).translate(0, 19.6, 0), mat(0xffffff, { map: tex, side: THREE.DoubleSide }));
    const basket = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.5).translate(0, 18.6 - 0.55, 0), mat(0x8a6034, { roughness: 1 }));
    const ropes = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([-0.7, 0.7].flatMap(x => [-0.7, 0.7].flatMap(z => [v3(x, 18.6, z), v3(x * 1.4, 20.6, z * 1.4)]))),
      new THREE.LineBasicMaterial({ color: 0x3a2a1a }));
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 10).translate(0, 19.3, 0), new THREE.MeshBasicMaterial({ color: 0xffb040 }));
    const bob = new THREE.Group(); bob.add(env, neck, basket, ropes, flame); g.add(bob);
    propAnim.push((dt, now) => { bob.position.y = Math.sin(now / 2600 + seed) * 0.6; bob.rotation.y += dt * 0.05; flame.visible = Math.sin(now / 900 + seed * 5) > 0.3; });
  },
  // ---- desert
  arch(g, q, h, seed) {
    const sand = [0xc08a5a, 0xae7448, 0xc99868];
    for (const x of [-7, 7]) for (let i = 0; i < 3; i++) {
      const r0 = 3 - i * 0.27, r1 = 3 - (i + 1) * 0.27;
      const geo = new THREE.CylinderGeometry(r1, r0, 3.7, 9).translate(x + Math.sin(i * 2 + seed + x) * 0.3, i * 3.7 + 1.85, 0);
      g.add(new THREE.Mesh(geo, mat(sand[i], { flatShading: true, roughness: 0.95 })));
    }
    // the span: a lumpy bridge of rock
    const span = new THREE.Mesh(lumpy(1, 1, seed, 2).scale(9.6, 1.9, 2.6), mat(0xb67e50, { flatShading: true, roughness: 0.95 }));
    span.position.y = 11.2; g.add(span);
  },
  saguaro(g, q, h, seed) {
    const green = mat(0x4f7f3f, { roughness: 0.7 });
    g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.62, 6, 6, 12).translate(0, 3.6, 0), green));
    for (const [side, y, hh] of [[-1, 2.6, 2.2], [1, 3.6, 1.8]]) {
      const elbow = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 1.0, 5, 10).rotateZ(Math.PI / 2).translate(side * 1.0, y, 0), green);
      const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, hh, 5, 10).translate(side * 1.6, y + hh / 2 + 0.2, 0), green);
      g.add(elbow, up);
    }
  },
  cairn(g, q, h, seed) {
    const stone = mat(ROCK_TINT[h.theme] ?? 0x8d8a80, { flatShading: true, roughness: 0.95 });
    let y = 0;
    for (let i = 0; i < 5; i++) {
      const r = 1.3 - i * 0.2, hh = 0.55 - i * 0.03;
      const m = new THREE.Mesh(lumpy(r, hh, seed + i, 1), stone);
      m.position.set(Math.sin(i * 2.4 + seed) * 0.1, y + hh * 0.9, Math.cos(i * 1.9) * 0.1); m.rotation.y = i * 1.3;
      g.add(m); y += hh * 1.6;
    }
  },
  // ---- autumn
  pumpkins(g, q, h, seed) {
    const orange = mat(0xe8771e, { roughness: 0.6 }), stem = mat(0x4a5a2a);
    for (const [x, z, r] of [[0, 0, 1.0], [1.7, 0.6, 0.8], [-1.4, 1.1, 0.7]]) {
      const geo = new THREE.SphereGeometry(r, 24, 14), p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {   // ribs
        const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 - 0.07 * Math.abs(Math.cos(a * 4));
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.8, p.getZ(i) * k);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, orange); m.position.set(x, r * 0.75, z); g.add(m);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.35, 6), stem); st.position.set(x, r * 1.6, z); st.rotation.z = 0.3; g.add(st);
    }
  },
  logpile(g, q, h, seed) {
    const bark = mat(0x6a4a2e, { roughness: 1 }), cut = mat(0xd8b884, { roughness: 1 });
    const rows = [[-1.95, -0.65, 0.65, 1.95], [-1.3, 0, 1.3], [-0.65, 0.65]];
    rows.forEach((row, r) => row.forEach(z => {
      const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 5, 12), [bark, cut, cut]);
      lg.rotation.z = Math.PI / 2; lg.position.set(0, 0.35 + r * 0.58, z * 0.62);   // logs lie across the hole
      g.add(lg);
    }));
  },
  // ---- links
  boat(g, q, h, seed) {
    // an old rowing boat pulled up on the grass: the lower half of a stretched ellipsoid, open on top
    const paint = mat([0x2a6ab0, 0xc8402a, 0x2a8a6a][Math.abs(Math.round(seed)) % 3], { roughness: 0.7, side: THREE.DoubleSide });
    const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.5, 1.2, 4.2), paint);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 6, 40).rotateX(Math.PI / 2).scale(1.5, 1, 4.2), mat(0xe8e0d0));
    const tilt = new THREE.Group(); tilt.add(hull, rim);
    for (const z of [-1.2, 1.2]) tilt.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.45).translate(0, -0.2, z), mat(0x9a7a50)));
    tilt.position.y = 1.15; tilt.rotation.z = 0.15; g.add(tilt);
    // the oar lies on the grass beside it, at the ground's own height there (the boat leans with the slope, the ground may not)
    const k = q.size, c = Math.cos(q.yaw), sn = Math.sin(q.yaw), ox = (2.3 * c + 0.4 * sn) * k, oz = (-2.3 * sn + 0.4 * c) * k;
    const plane = q.y + (q.tilt ? q.tilt[0] * ox + q.tilt[1] * oz : 0);
    const oar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 3.6), mat(0xb08a5a));
    oar.position.set(2.3, (heightAt(h, q.x + ox, q.z + oz) - plane) / k + 0.05, 0.4); oar.rotation.y = 0.3; g.add(oar);
  },
  ruins(g, q, h, seed) {
    const stone = mat(0xd8d2c0, { roughness: 0.9 }), worn = mat(0xc4bca8, { flatShading: true, roughness: 1 });
    for (const [x, z, hh] of [[-4, 0, 7], [0, 1.5, 3.5], [4, 0, 7]]) {
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, hh, 14).translate(x, hh / 2, z), stone));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.4, 2.1).translate(x, 0.2, z), worn));
      if (hh > 4) g.add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.45, 2.0).translate(x, hh + 0.1, z), worn));
    }
    g.add(new THREE.Mesh(new THREE.BoxGeometry(10.2, 1.0, 1.6).translate(0, 7.1, 0), worn));
    const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.85, 3.2, 14).rotateZ(Math.PI / 2).translate(1.5, 0.8, -2.6), stone);
    fallen.rotation.y = 0.4; g.add(fallen);
  },
  // ---- winter
  crystal(g, q, h, seed) {
    const ice = mat(0xbfe6ff, { roughness: 0.06, metalness: 0.1, emissive: 0x3a7aaa, emissiveIntensity: 0.35, flatShading: true,
      transparent: true, opacity: 0.88 });
    for (const [x, z, r, hh, tx, tz] of [[0, 0, 1.6, 6.5, 0.05, 0.08], [1.6, 0.5, 0.9, 3.6, -0.3, 0.2], [-1.1, 0.7, 0.7, 2.8, 0.35, -0.1]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, r, hh, 6).translate(0, hh / 2, 0), ice);
      m.position.set(x, 0, z); m.rotation.set(tx, seed, tz); g.add(m);
    }
  },
  skilift(g, q, h, seed) {
    // A chairlift line along the hole: three towers on their own ground, cables sagging between them and
    // looping round a bull wheel on each end tower, chairs going up one side and down the other.
    const k = q.size, c = Math.cos(q.yaw), sn = Math.sin(q.yaw), W = 2.3, SAG = 1.2;
    const ground = (lx, lz) => (heightAt(h, q.x + (lx * c + lz * sn) * k, q.z + (-lx * sn + lz * c) * k) - q.y) / k;
    const Z = [-LIFT_SPAN, 0, LIFT_SPAN];
    // tower tops 11 m up, raised where needed so the cables keep 5 m over the snow between towers
    const top = Z.map(z => Math.max(ground(-W, z), ground(0, z), ground(W, z)) + 11);
    const cableY = (z) => {                                // cable height at z (between the end towers)
      const i = Math.min(Z.length - 2, Math.max(0, Math.floor((z - Z[0]) / LIFT_SPAN))), t = (z - Z[i]) / LIFT_SPAN;
      return top[i] + (top[i + 1] - top[i]) * t - SAG * 4 * t * (1 - t) - 0.3;
    };
    for (let i = 0; i < Z.length - 1; i++) {
      let need = 0;
      for (let s = 1; s < 12; s++) {
        const z = Z[i] + LIFT_SPAN * s / 12;
        need = Math.max(need, Math.max(ground(-W, z), ground(W, z)) + 5 - cableY(z));
      }
      if (need > 0) { top[i] += need; top[i + 1] += need; }
    }
    const steel = mat(0x8a929a, { metalness: 0.6, roughness: 0.4 }), dark = mat(0x2a2a2e);
    Z.forEach((z, i) => {
      const y0 = ground(0, z) - 0.4, hgt = top[i] - y0;
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, hgt, 10).translate(0, y0 + hgt / 2, z), steel));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 0.6, 0.35, 0.45).translate(0, top[i], z), steel));
      if (i === 0 || i === Z.length - 1) {                 // end tower: the bull wheel the cable turns round
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(W, W, 0.3, 28).translate(0, top[i] - 0.3, z), dark));
      } else {
        for (const x of [-W, W]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.25, 12).rotateX(Math.PI / 2).translate(x, top[i] - 0.25, z), dark));
      }
    });
    // the cable loop: up the +x side, round the far wheel, down the -x side, round the near wheel
    const z0 = Z[0], z1 = Z[Z.length - 1], L = z1 - z0, arc = Math.PI * W, loop = 2 * L + 2 * arc;
    const at = (u) => {                                    // point and heading on the loop, u in metres
      u = ((u % loop) + loop) % loop;
      if (u < L) return { x: W, z: z0 + u, yaw: 0 };
      if ((u -= L) < arc) { const a = u / W; return { x: W * Math.cos(a), z: z1 + W * Math.sin(a), yaw: -a }; }
      if ((u -= arc) < L) return { x: -W, z: z1 - u, yaw: Math.PI };
      u -= L; const a = u / W; return { x: -W * Math.cos(a), z: z0 - W * Math.sin(a), yaw: Math.PI - a };
    };
    const pts = [];
    for (let s = 0; s <= 160; s++) { const p = at(loop * s / 160); pts.push(new THREE.Vector3(p.x, cableY(Math.max(z0, Math.min(z1, p.z))), p.z)); }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x2a2a2e })));
    // chairs: one shared set of shapes, spaced evenly round the loop
    const hanger = new THREE.BoxGeometry(0.07, 2.2, 0.07).translate(0, -1.1, 0), seatG = new THREE.BoxGeometry(1.6, 0.12, 0.6).translate(0, -2.2, 0.1);
    const backG = new THREE.BoxGeometry(1.6, 0.6, 0.1).translate(0, -1.9, -0.2), red = mat(0xc8302a);
    const chairs = Array.from({ length: 8 }, () => {
      const ch = new THREE.Group();
      ch.add(new THREE.Mesh(hanger, steel), new THREE.Mesh(seatG, red), new THREE.Mesh(backG, red));
      g.add(ch); return ch;
    });
    const period = 70;                                     // seconds for a chair to go round once
    propAnim.push((dt, now) => {
      const base = (now / 1000 / period + seed) * loop;
      chairs.forEach((ch, i) => {
        const p = at(base + i * loop / chairs.length);
        ch.position.set(p.x, cableY(Math.max(z0, Math.min(z1, p.z))), p.z);
        ch.rotation.y = p.yaw;
      });
    });
  },
  // ---- volcano
  geyser(g, q, h, seed) {
    g.add(new THREE.Mesh(lumpy(2.4, 1.2, seed, 2), mat(0xb8a890, { flatShading: true, roughness: 1 })));
    const pool = new THREE.Mesh(new THREE.CircleGeometry(0.8, 18).rotateX(-Math.PI / 2), mat(0x7ac8d8, { roughness: 0.1, emissive: 0x1a4a58 }));
    pool.position.y = 1.18; g.add(pool);
    const steamM = mat(0xffffff, { transparent: true, opacity: 0.4, roughness: 1, depthWrite: false });
    const puffs = Array.from({ length: 8 }, () => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), steamM.clone()); g.add(m); return m; });
    const period = 9 + (Math.abs(seed) % 4);
    propAnim.push((dt, now) => {
      const cyc = (now / 1000 + seed * 3) % period, erupt = cyc < 2.6;   // an eruption every ~10 s
      puffs.forEach((m, k) => {
        const t = ((now / 1400) + k / puffs.length) % 1;
        const hgt = erupt ? 2 + t * 16 : 1.5 + t * 4;
        m.position.set(Math.sin(k * 2.1) * (0.3 + t), hgt, Math.cos(k * 1.3) * (0.3 + t));
        m.scale.setScalar(erupt ? 0.8 + t * 2.4 : 0.5 + t * 1.2);
        m.material.opacity = (erupt ? 0.65 : 0.25) * (1 - t);
      });
    });
  },
  lavarock(g, q, h, seed) {
    g.add(new THREE.Mesh(lumpy(3.2, 2.6, seed, 2), mat(0x241c1c, { flatShading: true, roughness: 0.85 })));
    // glowing cracks: a slightly smaller emissive copy pokes through the crust
    const glow = new THREE.Mesh(lumpy(3.05, 2.5, seed + 0.7, 2), mat(0x2a0a04, { emissive: 0xff4a10, emissiveIntensity: 1.6 }));
    g.add(glow);
    propAnim.push((dt, now) => { glow.material.emissiveIntensity = 1.2 + 0.6 * Math.sin(now / 700 + seed); });
  },
  // ---- sakura
  bamboo(g, q, h, seed) {
    const stalk = mat(0x7aa84a, { roughness: 0.5 }), leaf = mat(0x5a9a3a, { side: THREE.DoubleSide, roughness: 0.7 });
    const rnd = (i) => ((Math.sin(i * 91.7 + seed * 13) * 43758.5453) % 1 + 1) % 1;
    for (let i = 0; i < 14; i++) {
      const a = rnd(i) * 6.28, r = Math.sqrt(rnd(i + 50)) * 1.9, hh = 7 + rnd(i + 9) * 4;
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, hh, 7).translate(0, hh / 2, 0), stalk);
      st.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); st.rotation.z = (rnd(i + 3) - 0.5) * 0.12; g.add(st);
      for (let k = 0; k < 4; k++) {
        const lf = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 1.3).translate(0, 0.65, 0), leaf);
        lf.position.set(st.position.x, hh * (0.55 + k * 0.12), st.position.z);
        lf.rotation.set(0.9 + rnd(i * 4 + k) * 0.5, rnd(i * 7 + k) * 6.28, 0, 'YXZ'); g.add(lf);
      }
    }
  },
  bell(g, q, h, seed) {
    const red = mat(0xb8322a, { roughness: 0.6 }), roof = mat(0x2e3238, { roughness: 0.6 });
    for (const x of [-2, 2]) for (const z of [-2, 2]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 4.4, 10).translate(x, 2.2, z), red));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3.6, 1.4, 4).rotateY(Math.PI / 4).translate(0, 5.1, 0), roof));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.3, 4.6).translate(0, 0.15, 0), mat(0x8c8a84)));
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.85, 1.6, 18, 1, false).translate(0, -0.8, 0), mat(0x6a5a3a, { metalness: 0.7, roughness: 0.35 }));
    bell.position.y = 4.3; g.add(bell);
    propAnim.push((dt, now) => { bell.rotation.x = Math.sin(now / 900 + seed) * 0.04; });
  },
};
// =====================================================================  candy & maya props
const TEXC = {};
function canvasTex(key, w, hh, draw, rep) {
  if (TEXC[key]) return TEXC[key];
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  draw(c.getContext('2d'), w, hh);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return (TEXC[key] = t);
}
const rgbCol = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
const LOLLY_PALS = [[[255, 92, 138], [255, 255, 255]], [[90, 200, 120], [255, 240, 120]], [[150, 110, 255], [120, 220, 255], [255, 255, 255]], [[255, 150, 60], [255, 230, 90]]];
/** A lollipop swirl: coloured bands winding out from the middle. */
const swirlTex = (cols) => canvasTex('swirl' + cols.join('|'), 256, 256, (g, w) => {
  const img = g.createImageData(w, w), n = cols.length;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const dx = x - w / 2 + 0.5, dy = y - w / 2 + 0.5, r = Math.hypot(dx, dy) / (w / 2);
    const v = Math.atan2(dy, dx) / (Math.PI * 2) + r * 1.4;
    const c = cols[((Math.floor(v * n * 2) % n) + n) % n], k = (y * w + x) * 4, sh = r > 0.95 ? 0.85 : 1;
    img.data[k] = c[0] * sh; img.data[k + 1] = c[1] * sh; img.data[k + 2] = c[2] * sh; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
});
const stripeTex = (a, b, rx, ry) => {
  const t = canvasTex('stripe' + a + b, 64, 64, (g) => {
    g.fillStyle = a; g.fillRect(0, 0, 64, 64); g.fillStyle = b;
    for (let i = -64; i < 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 13, 0); g.lineTo(i + 77, 64); g.lineTo(i + 64, 64); g.closePath(); g.fill(); }
  }, true).clone();
  t.repeat.set(rx, ry); t.needsUpdate = true; return t;
};
const waffleTex = () => {
  const t = canvasTex('waffle', 128, 128, (g) => {
    g.fillStyle = '#d9a058'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#a8703a'; g.lineWidth = 5;
    for (let i = -128; i <= 256; i += 32) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke();
      g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke();
    }
  }, true).clone();
  t.repeat.set(5, 2); t.needsUpdate = true; return t;
};
/** Carved glyph panels for a stela (a few variants). */
const glyphTex = (seed) => canvasTex('glyph' + (Math.floor(Math.abs(seed) * 3) % 4), 128, 256, (g, w, hh) => {
  let st = Math.floor(Math.abs(seed) * 1000) + 7;
  const rnd = () => ((st = (st * 9301 + 49297) % 233280) / 233280);
  g.fillStyle = '#a8a088'; g.fillRect(0, 0, w, hh);
  g.strokeStyle = '#6e6754'; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, hh - 16);
  for (let r = 0; r < 5; r++) for (let c = 0; c < 2; c++) {
    const x = 18 + c * 48, y = 20 + r * 46;
    g.fillStyle = '#8f8870'; g.fillRect(x, y, 40, 38);
    g.fillStyle = '#5f5948';
    for (let k = 0; k < 3; k++) {
      if (rnd() < 0.4) { g.beginPath(); g.arc(x + 9 + rnd() * 22, y + 9 + rnd() * 20, 4 + rnd() * 5, 0, 7); g.fill(); }
      else g.fillRect(x + 4 + rnd() * 20, y + 4 + rnd() * 22, 6 + rnd() * 12, 3 + rnd() * 6);
    }
  }
});
/** The sun stone: rings of carved glyphs and sun rays round a face. */
const sunTex = () => canvasTex('sunstone', 256, 256, (g) => {
  const C = 128;
  g.fillStyle = '#a49b80'; g.fillRect(0, 0, 256, 256);
  const ring = (r, lw) => { g.strokeStyle = '#6f6852'; g.lineWidth = lw; g.beginPath(); g.arc(C, C, r, 0, 7); g.stroke(); };
  ring(122, 6); ring(100, 4); ring(70, 4); ring(40, 4);
  g.fillStyle = '#7c755e';
  for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; g.save(); g.translate(C + Math.cos(a) * 111, C + Math.sin(a) * 111); g.rotate(a); g.fillRect(-6, -6, 12, 12); g.restore(); }
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.2;
    g.beginPath(); g.moveTo(C + Math.cos(a - 0.12) * 72, C + Math.sin(a - 0.12) * 72); g.lineTo(C + Math.cos(a) * 98, C + Math.sin(a) * 98);
    g.lineTo(C + Math.cos(a + 0.12) * 72, C + Math.sin(a + 0.12) * 72); g.fill();
  }
  g.fillStyle = '#5f5947'; g.beginPath(); g.arc(C, C, 30, 0, 7); g.fill();
  g.fillStyle = '#a49b80'; g.fillRect(C - 14, C - 10, 8, 6); g.fillRect(C + 6, C - 10, 8, 6); g.fillRect(C - 8, C + 8, 16, 5);
});
/** A flat disc standing upright (facing along z), textured on both faces. */
const candyDisc = (r, t, side, face) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, t, 48).rotateX(Math.PI / 2), [side, face, face]);
const CANDY = [0xff5c8a, 0x5ad17a, 0xffc93c, 0x9a6cff, 0xff8f3c, 0x4fc3ff];
const pickOf = (arr, seed, i = 0) => arr[Math.abs(Math.floor(seed * 7 + i * 3)) % arr.length];
/** Many small pieces (sprinkles, beans, sugar) as one instanced mesh. */
function bits(geo, material, n, place, colors) {
  const im = new THREE.InstancedMesh(geo, material, n), M = new THREE.Matrix4(), qq = new THREE.Quaternion(), col = new THREE.Color(), P = v3(0, 0, 0);
  for (let i = 0; i < n; i++) {
    place(i, P, qq);
    M.compose(P, qq, v3(1, 1, 1)); im.setMatrixAt(i, M);
    if (colors) im.setColorAt(i, col.setHex(colors[i % colors.length]));
  }
  return im;
}

Object.assign(PROP_BUILD, {
  // ---------------------------------------------------------------- candy
  lollipop(g, q, h, seed) {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 8.4, 10).translate(0, 4.2, 0), mat(0xfffaf4, { roughness: 0.6 })));
    const pal = pickOf(LOLLY_PALS, seed);
    const spin = new THREE.Group(); spin.position.y = 10.4; g.add(spin);
    spin.add(candyDisc(3.2, 0.9, mat(rgbCol(pal[0]), { roughness: 0.2 }), mat(0xffffff, { map: swirlTex(pal), roughness: 0.2 })));
    const bow = mat(0xff4f7a, { roughness: 0.5 });
    for (const sx of [-1, 1]) g.add(new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 8).rotateZ(sx * Math.PI / 2).translate(sx * 0.6, 7.0, 0), bow));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8).translate(0, 7.0, 0), bow));
    propAnim.push((dt) => { spin.rotation.z += dt * 0.35; });
  },
  candycane(g, q, h, seed) {
    for (const x of [-4.5, 4.5]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 6.5, 18).translate(x, 3.25, 0), mat(0xffffff, { map: stripeTex('#ffffff', '#e8283c', 2, 3), roughness: 0.25 })));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.55, 16, 48, Math.PI).translate(0, 6.5, 0), mat(0xffffff, { map: stripeTex('#ffffff', '#e8283c', 12, 1), roughness: 0.25 })));
    const bow = mat(0x2fb36a, { roughness: 0.5 });
    for (const sx of [-1, 1]) g.add(new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.6, 8).rotateZ(sx * Math.PI / 2).translate(sx * 0.8, 11.0, -0.4), bow));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8).translate(0, 11.0, -0.5), bow));
  },
  gumdrop(g, q, h, seed) {
    const c = pickOf(CANDY, seed);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(2.3, 2.8, 2.3),
      mat(c, { roughness: 0.3, emissive: c, emissiveIntensity: 0.08 })));
    g.add(bits(new THREE.BoxGeometry(0.1, 0.1, 0.1), mat(0xffffff, { roughness: 0.15 }), 180, (i, P, qq) => {   // sugar crystals
      const a = i * 2.39996, y = (i * 0.618) % 1, r = Math.sqrt(1 - y * y);
      P.set(Math.cos(a) * r * 2.32, y * 2.82, Math.sin(a) * r * 2.32); qq.setFromEuler(new THREE.Euler(i, i * 2, 0));
    }));
  },
  cupcake(g, q, h, seed) {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(3.0, 2.3, 2.6, 20).translate(0, 1.3, 0), mat(pickOf(CANDY, seed, 1), { flatShading: true, roughness: 0.6 })));
    const fr = mat(pickOf([0xffd6e6, 0xfff4e0, 0xc8f0ff, 0xe8d4ff], seed), { roughness: 0.45 });
    const lv = [[2.7, 0.75, 3.0], [2.1, 0.65, 3.9], [1.4, 0.55, 4.7]];
    for (const [R, tb, y] of lv) g.add(new THREE.Mesh(new THREE.TorusGeometry(R, tb, 12, 32).rotateX(Math.PI / 2).translate(0, y, 0), fr));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.4, 16).translate(0, 5.5, 0), fr));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12).translate(0, 6.6, 0), mat(0xd01830, { roughness: 0.15 })));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.7, 5).rotateZ(0.4).translate(0.15, 7.3, 0), mat(0x4a7a2a)));
    g.add(bits(new THREE.CapsuleGeometry(0.06, 0.25, 2, 6), mat(0xffffff, { roughness: 0.4 }), 72, (i, P, qq) => {
      const [R, tb, y] = lv[i % 3], a = i * 2.4;
      P.set(Math.cos(a) * (R + tb * 0.7), y + tb * 0.7, Math.sin(a) * (R + tb * 0.7)); qq.setFromEuler(new THREE.Euler(i, i * 0.7, 0));
    }, CANDY));
  },
  donut(g, q, h, seed) {
    const spin = new THREE.Group(); spin.position.y = 5.4; g.add(spin);
    spin.add(new THREE.Mesh(new THREE.TorusGeometry(3.6, 1.5, 24, 48), mat(0xd8975a, { roughness: 0.75 })));
    const ic = mat(pickOf([0xff8fb8, 0x6b3a22, 0xfff2f6, 0x9fd8ff], seed), { roughness: 0.25 });
    for (const sz of [-1, 1]) spin.add(new THREE.Mesh(new THREE.TorusGeometry(3.6, 1.35, 20, 48).scale(1, 1, 0.75).translate(0, 0, sz * 0.62), ic));
    spin.add(bits(new THREE.CapsuleGeometry(0.07, 0.3, 2, 6), mat(0xffffff, { roughness: 0.4 }), 140, (i, P, qq) => {
      const a = i * 2.39996, d = Math.cos(i * 1.7) * 1.0, rr = 3.6 + d, sz = i % 2 ? 1 : -1;
      P.set(Math.cos(a) * rr, Math.sin(a) * rr, sz * (0.62 + Math.sqrt(Math.max(0, 1.35 * 1.35 - d * d)) * 0.75)); qq.setFromEuler(new THREE.Euler(0, 0, i));
    }, CANDY));
    propAnim.push((dt) => { spin.rotation.z += dt * 0.25; });
  },
  gingerhouse(g, q, h, seed) {
    const ginger = mat(0xb8743a, { roughness: 0.85 }), icing = mat(0xfffaf4, { roughness: 0.45 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(10, 6, 8).translate(0, 3, 0), ginger));
    const roof = new THREE.Mesh(gable(9.4, 11.4, 2.8), icing); roof.rotation.y = Math.PI / 2; roof.position.y = 6; g.add(roof);
    for (const z of [-4.05, 4.05]) g.add(new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.32, 0.32).translate(0, 6, z), icing));
    for (const x of [-5.05, 5.05]) for (const z of [-4.05, 4.05]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 0.3).translate(x, 3, z), icing));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 3.0, 0.3).translate(0, 1.5, -4.1), mat(0x4a2616, { roughness: 0.4 })));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.12, 6, 20, Math.PI).translate(0, 3.0, -4.15), icing));
    for (const x of [-3, 3]) {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 0.2).translate(x, 3.6, -4.08), mat(0xffd860, { emissive: 0xffb020, emissiveIntensity: 0.6 })));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 0.3).translate(x, 3.6, -4.15), icing));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.9, 0.3).translate(x, 3.6, -4.15), icing));
    }
    for (const x of [-5.4, 5.4]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 6.4, 12).translate(x, 3.2, -4.4), mat(0xffffff, { map: stripeTex('#ffffff', '#e8283c', 1, 3), roughness: 0.25 })));
    for (let i = 0; i < 6; i++) g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.45, 0.55, 0.45).translate(-4.2 + i * 1.7, 8.7, 0), mat(CANDY[i % CANDY.length], { roughness: 0.3 })));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 1.1).translate(2.8, 8.0, 2.0), ginger));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.3, 1.3).translate(2.8, 9.15, 2.0), icing));
  },
  icecream(g, q, h, seed) {
    g.add(new THREE.Mesh(new THREE.ConeGeometry(2.3, 5.6, 28, 1, true).rotateX(Math.PI).translate(0, 2.8, 0), mat(0xffffff, { map: waffleTex(), roughness: 0.85, side: THREE.DoubleSide })));
    const flav = mat(pickOf([0xffb6cf, 0xfff2d2, 0x8a4a2a, 0xa8f0c8], seed), { roughness: 0.55 });
    g.add(new THREE.Mesh(new THREE.SphereGeometry(2.6, 28, 18).translate(0, 7.0, 0), flav));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.45, 10, 30).rotateX(Math.PI / 2).translate(0, 5.6, 0), flav));
    for (let i = 0; i < 6; i++) { const a = i * 1.3 + seed; g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.7 + (i % 3) * 0.4, 4, 8).translate(Math.cos(a) * 2.25, 5.0 - (i % 3) * 0.25, Math.sin(a) * 2.25), flav)); }
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10).translate(0, 9.8, 0), mat(0xd01830, { roughness: 0.15 })));
  },
  cake(g, q, h, seed) {
    const sponge = mat(0xfff6ec, { roughness: 0.7 }), pink = mat(pickOf([0xff9cc0, 0x9fd8ff, 0xb8f0c0], seed), { roughness: 0.4 });
    for (const [r, y, hh] of [[4.2, 0, 2.4], [3.1, 2.4, 2.2], [2.0, 4.6, 2.2]]) {
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, hh, 36).translate(0, y + hh / 2, 0), sponge));
      g.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.24, 8, 40).rotateX(Math.PI / 2).translate(0, y + hh, 0), pink));
      g.add(new THREE.Mesh(new THREE.TorusGeometry(r + 0.03, 0.16, 8, 40).rotateX(Math.PI / 2).translate(0, y + 0.2, 0), pink));
    }
    const berry = mat(0xe0283a, { roughness: 0.25 });
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; g.add(new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8).scale(1, 1.25, 1).translate(Math.cos(a) * 3.6, 2.75, Math.sin(a) * 3.6), berry)); }
    const flames = [];
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2, x = Math.cos(a) * 1.3, z = Math.sin(a) * 1.3;
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.0, 8).translate(x, 7.3, z), mat(CANDY[i % CANDY.length])));
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6).scale(1, 2, 1), new THREE.MeshBasicMaterial({ color: 0xffc040 }));
      f.position.set(x, 8.0, z); flames.push(f); g.add(f);
    }
    propAnim.push((dt, now) => { flames.forEach((f, i) => { f.scale.y = 0.8 + 0.35 * Math.abs(Math.sin(now / 120 + i * 1.7)); }); });
  },
  cookie(g, q, h, seed) {
    const dough = mat(0xc98b4a, { roughness: 0.9, flatShading: true });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.9, 40).rotateX(Math.PI / 2).translate(0, 3.7, 0), dough));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 1.6).translate(0, 0.25, 0), dough));
    const chip = mat(0x3a2014, { roughness: 0.55 });
    for (let i = 0; i < 18; i++) {
      const a = i * 2.39996 + seed, r = Math.sqrt((i + 0.5) / 18) * 3.0, sz = i % 2 ? 1 : -1;
      g.add(new THREE.Mesh(lumpy(0.38, 0.32, i + seed, 1).rotateX(sz * Math.PI / 2).translate(Math.cos(a) * r, 3.7 + Math.sin(a) * r, sz * 0.42), chip));
    }
  },
  jellybeans(g, q, h, seed) {
    g.add(bits(new THREE.CapsuleGeometry(0.28, 0.32, 4, 10), mat(0xffffff, { roughness: 0.2 }), 110, (i, P, qq) => {
      const r = Math.sqrt((i + 0.5) / 110) * 2.6, a = i * 2.39996 + seed;
      P.set(Math.cos(a) * r, 0.2 + Math.sqrt(Math.max(0, 1 - (r / 2.8) ** 2)) * 1.3 * (0.4 + ((i * 0.37) % 1) * 0.6), Math.sin(a) * r);
      qq.setFromEuler(new THREE.Euler(i * 1.3, i * 0.7, Math.PI / 2 + i));
    }, [0xff3c5a, 0xffd23c, 0x3cc86a, 0x8a4cff, 0xff8a2c, 0x3cb4ff, 0xffffff, 0xff9ad0]));
  },
  chocobar(g, q, h, seed) {
    const choc = mat(0x4a2616, { roughness: 0.4 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(14, 3.4, 1.4).translate(0, 1.7, 0), choc));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) for (const sz of [-1, 1]) {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.4, 0.3).translate(-6.1 + i * 1.65, 0.92 + j * 1.6, sz * 0.8), choc));
    }
    g.add(new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.6, 2.3).translate(4.8, 1.8, 0), mat(0xc8202c, { roughness: 0.6 })));     // paper wrapper
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.5, 2.2).translate(2.3, 1.75, 0), mat(0xd8dce4, { metalness: 0.9, roughness: 0.25 })));  // foil
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 2.36).translate(4.8, 1.8, 0), mat(0xffd84a, { roughness: 0.45, metalness: 0.3 })));
  },
  macaron(g, q, h, seed) {
    const cols = [0xffa8c8, 0xb8f0c0, 0xd8c0ff, 0xffe28a, 0x9fd8ff];
    for (let i = 0; i < 3; i++) {
      const y = i * 1.47, shell = mat(pickOf(cols, seed, i), { roughness: 0.6 });
      for (const yy of [y + 0.32, y + 1.12]) g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 28, 12).scale(2.0, 0.42, 2.0).translate(0, yy, 0), shell));
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.85, 0.36, 28).translate(0, y + 0.72, 0), mat(0xfff6ea, { roughness: 0.5 })));
      g.add(new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.12, 6, 36).rotateX(Math.PI / 2).translate(0, y + 0.45, 0), shell));
    }
  },

  // ---------------------------------------------------------------- maya
  pyramid(g, q, h, seed) {
    const stone = mat(0xb3a884, { flatShading: true, roughness: 0.95 }), dark = mat(0x8f8566, { flatShading: true, roughness: 0.95 });
    const moss = mat(0x4f7a34, { flatShading: true, roughness: 1 });
    [18, 15, 12, 9, 6].forEach((hx, i) => {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 4.0, hx * 2).translate(0, i * 4.4 + 2.0, 0), stone));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(hx * 2 + 0.4, 0.4, hx * 2 + 0.4).translate(0, i * 4.4 + 4.2, 0), dark));
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(lumpy(1.6 + k * 0.4, 0.5, seed + i * 3 + k, 1), moss);
        const a = seed * 2 + i * 1.7 + k * 2.1; m.position.set(Math.sin(a) * hx * 0.8, i * 4.4 + 4.3, Math.cos(a) * hx * 0.8); g.add(m);
      }
    });
    // the grand staircase up the front, between two balustrades
    for (let k = 0; k < 22; k++) {
      const zf = -18.4 + k * 0.56, d = -5.8 - zf;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(6, 1.0, d).translate(0, k + 0.5, zf + d / 2), stone));
    }
    const ang = Math.atan2(22, 12.6), len = Math.hypot(22, 12.6);
    for (const sx of [-3.4, 3.4]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, len), dark);
      b.position.set(sx, 11.4, -12.1); b.rotation.x = -ang; g.add(b);
    }
    // the temple on top: doorway, painted band, roof comb
    g.add(new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.5, 6).translate(0, 24.75, 0), stone));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.8, 6.2).translate(0, 26.8, 0), mat(0xa2452f, { roughness: 0.9 })));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 3.0, 0.3).translate(0, 23.5, -3.0), mat(0x1c1814)));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(5.0, 3.0, 0.8).translate(0, 29.0, 0.6), stone));
  },
  shrine(g, q, h, seed) {
    const stone = mat(0xb6ab88, { flatShading: true, roughness: 0.95 }), ochre = mat(0xa2452f, { roughness: 0.9 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(12, 3, 12).translate(0, 1.5, 0), stone));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(9, 3, 9).translate(0, 4.5, 0), stone));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(6, 5, 5.2).translate(0, 8.5, 0), stone));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.9, 5.4).translate(0, 10.4, 0), ochre));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 0.3).translate(0, 7.3, -2.6), mat(0x1c1814)));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(4.0, 2.4, 0.6).translate(0, 12.0, 0.6), stone));
    for (let k = 0; k < 12; k++) {
      const zf = -6.3 + k * 0.28, d = -2.6 - zf;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.5, d).translate(0, k * 0.5 + 0.25, zf + d / 2), stone));
    }
  },
  stela(g, q, h, seed) {
    const stone = mat(0xa8a088, { flatShading: true, roughness: 0.95 }), carved = mat(0xffffff, { map: glyphTex(seed), roughness: 0.95 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 4.6, 0.9).translate(0, 2.3, 0), [stone, stone, stone, stone, carved, carved]));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.5, 14).translate(0, 0.25, -1.5), stone));
    g.add(new THREE.Mesh(lumpy(0.9, 0.35, seed, 1).translate(0.3, 4.6, 0), mat(0x4f7a34, { flatShading: true, roughness: 1 })));
  },
  ballcourt(g, q, h, seed) {
    const stone = mat(0xb9ae8a, { flatShading: true, roughness: 0.95 }), ochre = mat(0xa2452f, { roughness: 0.9 });
    for (const sx of [-1, 1]) {
      // outer face vertical, the inner face a sloping bench (playing surface)
      const sh = new THREE.Shape(); sh.moveTo(-1.8, -3); sh.lineTo(-1.8, 4.4); sh.lineTo(0.6, 4.4); sh.lineTo(1.8, 0); sh.lineTo(1.8, -3); sh.closePath();
      const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 26, bevelEnabled: false }).translate(0, 0, -13), stone);
      wall.position.x = sx * 9; wall.scale.x = -sx; g.add(wall);
      g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 26).translate(sx * 9.6, 4.55, 0), ochre));
      // the stone hoop high on the bench
      g.add(new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.26, 10, 24).rotateY(Math.PI / 2).translate(sx * 7.9, 3.6, 0), stone));
    }
    for (const z of [-8, 0, 8]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.14, 20).translate(0, 0.2, z), ochre));
  },
  serpent(g, q, h, seed) {
    const stone = mat(0xa8a084, { flatShading: true, roughness: 0.9 }), green = mat(0x3f8a5a, { roughness: 0.7 }), red = mat(0xb03a2e, { roughness: 0.6 });
    const white = mat(0xf2ece0, { roughness: 0.5 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.2, 4.4).translate(0, 0.6, 0.2), stone));               // lower jaw
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.3, 3.6).translate(0, 2.0, 0.6), stone));               // upper jaw / skull
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.5, 1.6).translate(0, 1.35, -1.0), mat(0x3a1a14)));     // open mouth
    for (const sx of [-0.8, 0.8]) g.add(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.7, 6).rotateX(Math.PI).translate(sx, 1.15, -1.55), white));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 1.6).translate(0, 1.25, -2.4), red));            // forked tongue
    for (const sx of [-1.1, 1.1]) {
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8).translate(sx, 2.35, -1.05), mat(0x1a1612)));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.5).translate(sx, 2.75, -1.0), stone));
    }
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.16, 6, 14, Math.PI).translate(0, 2.65, -1.2), stone));   // snout curl
    for (let i = -3; i <= 3; i++) {                                                                        // feather crest
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.0, 0.35).translate(0, 1.0, 0), i % 2 ? green : red);
      f.position.set(i * 0.38, 2.5, 2.1); f.rotation.z = -i * 0.22; f.rotation.x = 0.35; g.add(f);
    }
  },
  sunstone(g, q, h, seed) {
    const stone = mat(0x9c9378, { flatShading: true, roughness: 0.95 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.9, 2.4).translate(0, 0.45, 0), stone));
    const d = candyDisc(3.3, 1.0, stone, mat(0xffffff, { map: sunTex(), roughness: 0.95 })); d.position.y = 4.2; g.add(d);
    for (const sx of [-2.2, 2.2]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 1.2).translate(sx, 1.5, 0), stone));
  },
  jaguar(g, q, h, seed) {
    const ped = mat(0x9c9278, { flatShading: true, roughness: 0.95 }), gold = mat(0xd09a38, { roughness: 0.45, metalness: 0.3 }), spot = mat(0x2a2018);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.0, 4.0).translate(0, 0.5, 0), ped));
    g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 2.0, 6, 12).rotateX(Math.PI / 2).translate(0, 2.0, 0.2), gold));
    for (const sx of [-0.5, 0.5]) for (const sz of [-1.1, 1.3]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 1.1, 8).translate(sx, 1.5, sz), gold));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10).scale(1, 0.9, 1.05).translate(0, 2.55, -1.5), gold));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.5).translate(0, 2.35, -2.0), gold));
    for (const sx of [-0.35, 0.35]) g.add(new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.35, 6).translate(sx, 3.15, -1.45), gold));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.13, 6, 16, Math.PI).rotateY(Math.PI / 2).translate(0, 2.1, 1.9), gold));
    for (let i = 0; i < 18; i++) {
      const a = i * 2.39996, zz = -0.9 + (i / 18) * 2.2;
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 4).scale(1, 0.35, 1).translate(Math.cos(a) * 0.68, 2.0 + Math.sin(a) * 0.68, zz), spot));
    }
  },
  mayaarch(g, q, h, seed) {
    const stone = mat(0xb0a582, { flatShading: true, roughness: 0.95 }), dark = mat(0x8f8566, { flatShading: true, roughness: 0.95 });
    const moss = mat(0x4f7a34, { flatShading: true, roughness: 1 });
    for (const sx of [-1, 1]) {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 6.2, 3.0).translate(sx * 4.6, 3.1, 0), stone));
      for (let k = 0; k < 3; k++) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 3.04).translate(sx * (3.3 - k * 0.6), 4.6 + k * 0.6, 0), stone)); // corbel steps
    }
    g.add(new THREE.Mesh(new THREE.BoxGeometry(12.4, 3.4, 3.0).translate(0, 7.9, 0), stone));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.4, 3.3).translate(0, 9.7, 0), dark));
    for (let i = 0; i < 5; i++) g.add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 0.3).translate(-4.8 + i * 2.4, 7.9, -1.6), dark));   // glyph frieze
    g.add(new THREE.Mesh(lumpy(2.4, 0.6, seed, 1).translate(-2, 9.8, 0.3), moss));
    for (let i = 0; i < 5; i++) {
      const len = 1.5 + (i % 3) * 1.1;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, len, 0.12).translate(-5 + i * 2.3 + (i % 2) * 0.6, 6.2 - len / 2, -1.55), moss));   // hanging vines
    }
  },
  brazier(g, q, h, seed) {
    const stone = mat(0x8f8670, { flatShading: true, roughness: 0.9 });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.2, 10).translate(0, 0.6, 0), stone));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 0.6, 1.0, 12, 1, true).translate(0, 1.7, 0), mat(0x8f8670, { flatShading: true, side: THREE.DoubleSide })));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.12, 12).translate(0, 2.0, 0), mat(0x2a0a04, { emissive: 0xff4010, emissiveIntensity: 1.4 })));
    // glowing teardrop flames, layered red -> yellow, flickering
    const drop = new THREE.LatheGeometry([[0, 0], [0.55, 0.22], [0.7, 0.6], [0.58, 1.0], [0.34, 1.5], [0.12, 1.9], [0, 2.2]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
    const flames = [[0xff4a10, 1.0, 0.55], [0xff9a20, 0.72, 0.6], [0xffe080, 0.42, 0.7]].map(([c, k, op], i) => {
      const f = new THREE.Mesh(drop, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }));
      f.position.set(Math.sin(i * 2.1) * 0.15, 1.95, Math.cos(i * 2.1) * 0.15); f.scale.setScalar(k); f.userData.k = k; g.add(f); return f;
    });
    propAnim.push((dt, now) => flames.forEach((f, i) => {
      const k = now / (90 + i * 30) + seed * 3;
      const s0 = f.userData.k;
      f.scale.set(s0 * (0.85 + 0.15 * Math.sin(k * 1.3)), s0 * (0.75 + 0.45 * Math.abs(Math.sin(k))), s0 * (0.85 + 0.15 * Math.cos(k * 1.7)));
      f.rotation.z = Math.sin(k * 0.7) * 0.12; f.rotation.y += dt * (1 + i);
    }));
  },
  macaw(g, q, h, seed) {
    const wood = mat(0x6b4a2b, { roughness: 0.9 });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 3.6, 8).translate(0, 1.8, 0), wood));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6).rotateZ(Math.PI / 2).translate(0, 3.4, 0), wood));
    const bird = new THREE.Group(); bird.position.set(0.3, 3.55, 0); g.add(bird);
    const red = mat(0xd8262a, { roughness: 0.6 }), blue = mat(0x1e5ad8, { roughness: 0.6 }), yel = mat(0xffc81e, { roughness: 0.6 });
    bird.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.45, 4, 10).rotateX(0.35), red));
    const head = new THREE.Group(); head.position.set(0, 0.55, -0.12); bird.add(head);
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), red));
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6).translate(0.12, 0.02, -0.14), mat(0xf6f2ea)));
    head.add(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 8).rotateX(-Math.PI / 2 - 0.6).translate(0, -0.05, -0.3), mat(0xe8e0cc)));
    const wings = [-1, 1].map((sx) => {
      const w = new THREE.Group(); w.position.set(sx * 0.24, 0.12, 0.05); bird.add(w);
      w.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55, 0.42).translate(0, -0.2, 0.05), blue));
      w.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.2, 0.4).translate(0, 0.08, 0.02), yel));
      return w;
    });
    for (const [c, x] of [[red, -0.05], [blue, 0.07]]) bird.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.1, 0.05).translate(x, -0.75, 0.3).rotateX(0.3), c));
    propAnim.push((dt, now) => {
      const t = now / 1000 + seed;
      head.rotation.y = Math.sin(t * 0.9) * 0.6; head.rotation.x = Math.max(0, Math.sin(t * 2.3)) * 0.3;
      const flap = Math.sin(t * 0.5) > 0.85 ? Math.sin(t * 22) * 0.9 : 0;
      wings[0].rotation.z = -flap; wings[1].rotation.z = flap;
    });
  },
});

// ---- see-through scenery: trees and props between the camera and the player (or the ball in flight)
// are cut away with a screen-door dither inside a capsule round the line of sight. Done in the shaders,
// so it costs nothing on the CPU, needs no transparency sorting or recompiles, and shadows stay put.
const occU = { uOccA: { value: new THREE.Vector3() }, uOccB: { value: new THREE.Vector3() }, uOccOn: { value: 0 }, uOccR: { value: 3 } };
const OCC_VERT = `
  { vec4 occW = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      occW = instanceMatrix * occW;
    #endif
    vOccW = (modelMatrix * occW).xyz; }`;
const OCC_FRAG = `
  if (uOccOn > 0.0) {
    vec3 ab = uOccB - uOccA; float L = max(length(ab), 0.01);
    float t = clamp(dot(vOccW - uOccA, ab) / (L * L), 0.0, 1.0);
    float f = smoothstep(uOccR, uOccR * 0.5, distance(vOccW, uOccA + ab * t))
            * (1.0 - smoothstep(L - 1.5, L - 0.5, t * L)) * uOccOn;   // never right at / behind the player
    ivec2 q = ivec2(gl_FragCoord.xy) & 3;
    if (f > 0.0 && (OCC_BAYER[q.x + q.y * 4] + 0.5) / 16.0 < f * 0.85) discard;
  }`;
/** Let every mesh under `root` be cut away when it hides the player (patches each material once). */
function occludable(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || m.userData.occ || !m.isMeshStandardMaterial && !m.isMeshLambertMaterial && !m.isMeshPhongMaterial && !m.isMeshBasicMaterial) continue;
      m.userData.occ = true;
      const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey();
      m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        Object.assign(sh.uniforms, occU);
        sh.vertexShader = 'varying vec3 vOccW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + OCC_VERT);
        sh.fragmentShader = 'uniform vec3 uOccA, uOccB; uniform float uOccOn, uOccR; varying vec3 vOccW;\n'
          + 'const float OCC_BAYER[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);\n'
          + sh.fragmentShader.replace('void main() {', 'void main() {' + OCC_FRAG);
      };
      m.customProgramCacheKey = () => prevKey + '|occ';
      m.needsUpdate = true;
    }
  });
}
/** Aim the cut-away at who/what the camera is following this frame. */
function updateOcclusion(dt) {
  let tgt = null;
  const r = G.cur;
  if (r && (G.phase === 'flight' || G.phase === 'result')) tgt = occU.uOccB.value.copy(r.ball.position);
  else if (r && (G.phase === 'aim' || G.phase === 'swing')) tgt = occU.uOccB.value.copy(r.golfer.group.position).add(r.ball.position).multiplyScalar(0.5).setY(r.golfer.group.position.y + 1.0);
  occU.uOccA.value.copy(camera.position);
  const on = tgt ? 1 : 0;
  occU.uOccOn.value += (on - occU.uOccOn.value) * Math.min(1, dt * 6);
  if (occU.uOccOn.value < 0.01) occU.uOccOn.value = 0;
}

// =====================================================================  eruption
// On Ember Isle the volcano on the horizon can blow: once a hole at most, between two turns. The camera turns
// to it, the ground shakes, lava bombs fly out of the crater, and everyone still playing the hole takes a
// stroke. The show is mirrored to viewer screens (wx); the penalty is the host's.
const ERUPT_P = 0.08;                          // chance at each change of turn (about one hole in two)
let volc = null;                               // the horizon volcano of this hole, when it has one
const erupt = { on: false, t: 0, bombs: [] };
function volcanoErupts() {
  if (!volc || G.practice || G.replay || G.eruptHole === G.hole || !G.roster.some(r => r.strokes > 0) || Math.random() >= ERUPT_P) return false;
  G.eruptHole = G.hole;
  const hit = G.roster.filter(r => !r.holed && !r.skipHole && r.strokes < MAX_STROKES - 1);
  for (const r of hit) { r.strokes++; toPlayer(r.id, { type: 'struck', why: 'volcano' }); }
  wx.erupt(hit.map(r => [r.pos.x, r.pos.z]));
  banner('The volcano erupts!', 'Everyone still on the hole: +1 stroke', 4000, '#ff8a4a');
  refreshHud(); refreshRoster(); broadcastState();
  G.timer = setTimeout(nextTurn, 4800);
  return true;
}
function updateEruption(dt) {
  if (!erupt.on) return;
  const e = erupt, t = e.t += dt;
  for (const b of e.bombs) {                   // each leaves the crater in its turn, then falls
    if (t < b.delay) continue;
    b.v.y -= 45 * dt;
    b.m.position.addScaledVector(b.v, dt);
    b.m.visible = b.m.position.y > -20;
  }
  if (volc) {                                  // the crater flares, the plume swells and darkens, then settles back
    const f = Math.max(0, Math.min(1, t / 0.6)) * Math.max(0, Math.min(1, (10 - t) / 4));
    volc.glow.scale.setScalar(1 + 0.6 * f);
    volc.glow.material.color.setHex(0xff6a20).lerp(TMPC.setHex(0xfff0a0), f * 0.7);
    volc.smoke.scale.set(90 + 70 * f, 60 + 60 * f, 90 + 70 * f);       // the ash cloud boils up above the fountain
    volc.smoke.position.y = 330 + 260 * f;
    volc.smoke.material.color.setHex(0x5a4a48).lerp(TMPC.setHex(0x221a1a), f);
    const jet = Math.max(0, Math.min(1, t / 0.4)) * Math.max(0, Math.min(1, (4.5 - t) / 2));   // the fountain of lava
    volc.jet.visible = jet > 0;
    volc.jet.scale.set(0.6 + 0.4 * jet, 260 * jet * (0.9 + 0.1 * Math.sin(t * 23)), 0.6 + 0.4 * jet);
    volc.jet.material.opacity = 0.95 * jet;
  }
  if (t > 10) {
    e.on = false;
    if (volc) volc.jet.visible = false;
    for (const b of e.bombs) b.m.removeFromParent();
    e.bombs.length = 0;
  }
}
const TMPC = new THREE.Color();

// =====================================================================  movers
// The things wandering about the playing area (course.js lays out their tracks and does the knocks). Each is
// drawn where its track puts it at world time G.wt: during a flight that's the ball's own clock, so what the
// ball hits is where it's seen; otherwise the clock just runs on.
const movers = [];
const MOVER_BUILD = {
  sheep(g, sd) {
    const wool = mat(0xf2efe6, { roughness: 1 }), dark = mat(0x2a2522);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 10).scale(1, 0.85, 1.3).translate(0, 0.95, 0), wool);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.55).translate(0, 1.25, 1.05), dark);
    g.add(body, head);
    const legs = [];
    for (const x of [-0.3, 0.3]) for (const z of [-0.5, 0.5]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.6, 0.16).translate(0, -0.3, 0), dark);
      l.position.set(x, 0.6, z); legs.push(l); g.add(l);
    }
    return (s, dt, now) => { const a = Math.sin(now / 140 + sd * 9) * 0.5 * Math.min(1, s.sp / 0.6); legs.forEach((l, i) => { l.rotation.x = i % 3 ? a : -a; }); };
  },
  tumbleweed(g) {
    const twig = mat(0x9a7448, { wireframe: true }), core = mat(0x7a5a36, { wireframe: true });
    const r = new THREE.Group();
    r.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 2), twig), new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1).rotateY(0.7), core));
    r.position.y = 0.95; g.add(r);
    return (s) => { r.rotation.x = s.roll / 0.95; };
  },
  bale(g) {
    const hay = mat(0xd8b860, { roughness: 1 }), band = mat(0x8a6a30);
    const r = new THREE.Group();
    r.add(new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.5, 20).rotateZ(Math.PI / 2), hay));
    for (const x of [-0.4, 0.4]) r.add(new THREE.Mesh(new THREE.CylinderGeometry(1.07, 1.07, 0.08, 20).rotateZ(Math.PI / 2).translate(x, 0, 0), band));
    r.position.y = 1.05; g.add(r);
    return (s) => { r.rotation.x = s.roll / 1.05; };
  },
  snowball(g) {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 2), mat(0xf6f9ff, { roughness: 0.9, flatShading: true }));
    r.position.y = 1.3; g.add(r);
    return (s) => { r.rotation.x = s.roll / 1.3; };
  },
  lavaball(g) {
    const r = new THREE.Group();
    r.add(new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 1), mat(0x2a1a16, { roughness: 0.95, flatShading: true, emissive: 0x3a0c00 })));
    r.add(new THREE.Mesh(new THREE.DodecahedronGeometry(1.33, 1), mat(0x401000, { emissive: 0xff3a00, emissiveIntensity: 1.1, wireframe: true })));
    r.position.y = 1.3; g.add(r);
    return (s) => { r.rotation.x = s.roll / 1.3; };
  },
  stoneball(g) {
    const stone = mat(0x8c8676, { roughness: 0.95, flatShading: true }), cut = mat(0x5a5648, { roughness: 1 });
    const r = new THREE.Group();
    r.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 2), stone));
    for (const a of [0, Math.PI / 2]) r.add(new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.07, 6, 28).rotateY(a), cut));
    r.position.y = 1.5; g.add(r);
    return (s) => { r.rotation.x = s.roll / 1.5; };
  },
  penguin(g, sd) {
    const black = mat(0x1e2228), white = mat(0xf4f4f0), orange = mat(0xf09020);
    const b = new THREE.Group();
    b.add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10).scale(1, 1.35, 0.9).translate(0, 0.72, 0), black));
    b.add(new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 10).scale(1, 1.3, 0.7).translate(0, 0.66, 0.2), white));
    b.add(new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 8).rotateX(Math.PI / 2).translate(0, 1.12, 0.48), orange));
    for (const x of [-0.18, 0.18]) b.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.3).translate(x, 0.03, 0.12), orange));
    g.add(b);
    return (s, dt, now) => { b.rotation.z = Math.sin(now / 160 + sd * 9) * 0.16 * Math.min(1, s.sp / 0.5); };
  },
  gull(g, sd) { return bird(g, sd, 0xf4f4f2, 0x9aa2aa, 0x222222, 0xf0b020, 1.0, 120); },
  crane(g, sd) { return bird(g, sd, 0xfafaf6, 0xfafaf6, 0x1a1a1a, 0xd02020, 1.25, 260); },
  gumball(g, sd) {
    const cols = [0xff4466, 0x44aaff, 0xffcc22, 0x66dd55, 0xbb66ff];
    const r = new THREE.Mesh(new THREE.SphereGeometry(1.1, 22, 16), mat(cols[Math.floor(sd * cols.length)], { roughness: 0.15, metalness: 0.05 }));
    g.add(r);
    return (s) => { const q = Math.max(0, 1 - (s.y - s.g - 1.1) / 0.5); r.scale.set(1 + q * 0.12, 1 - q * 0.15, 1 + q * 0.12); };
  },
};
/** A bird seen from the side: body, wings that flap, a beak (and for the crane a red crown, black wing tips). */
function bird(g, sd, cBody, cWing, cTip, cBeak, k, flapMs) {
  const body = mat(cBody), wingM = mat(cWing, { side: THREE.DoubleSide }), tip = mat(cTip, { side: THREE.DoubleSide });
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.32 * k, 12, 8).scale(1, 0.9, 2.2), body));
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.2 * k, 10, 8).translate(0, 0.12 * k, 0.72 * k), body));
  g.add(new THREE.Mesh(new THREE.ConeGeometry(0.06 * k, 0.32 * k, 6).rotateX(Math.PI / 2).translate(0, 0.1 * k, 1.0 * k), mat(cBeak)));
  const wings = [-1, 1].map(sx => {
    const w = new THREE.Group();
    w.add(new THREE.Mesh(new THREE.PlaneGeometry(1.1 * k, 0.5 * k).rotateX(-Math.PI / 2).translate(sx * 0.55 * k, 0, 0), wingM));
    w.add(new THREE.Mesh(new THREE.PlaneGeometry(0.4 * k, 0.42 * k).rotateX(-Math.PI / 2).translate(sx * 1.3 * k, 0, -0.04 * k), tip));
    w.position.y = 0.08 * k; g.add(w);
    return [w, sx];
  });
  return (s, dt, now) => { const a = Math.sin(now / flapMs * Math.PI + sd * 9) * 0.6; for (const [w, sx] of wings) w.rotation.z = sx * a; };
}
function buildMovers(h) {
  movers.length = 0;
  for (const m of moversOf(h)) {
    const g = new THREE.Group(), anim = MOVER_BUILD[m.k]?.(g, m.seed);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const along = m.a ? Math.atan2(m.b[0] - m.a[0], m.b[1] - m.a[1]) : 0;
    courseGroup.add(g);
    movers.push({ h, m, g, anim, along, yaw: null, s: {} });
  }
  updateMovers(0, performance.now());
}
const MVS = {};
function updateMovers(dt, now) {
  for (const M of movers) {
    const { m, g, s } = M, roll = m.K.move === 'roll' || m.K.move === 'hop';
    moverAt(M.h, m, G.wt || 0, MVS);
    s.sp = Math.hypot(MVS.vx, MVS.vz); s.y = MVS.y; s.g = MVS.g;
    s.roll = MVS.u * (m.len || 0);
    g.position.set(MVS.x, MVS.y, MVS.z);
    let yaw;
    if (m.K.move === 'fly') { yaw = Math.atan2(MVS.vx, MVS.vz); g.rotation.z = -0.35 * m.dir; }
    else yaw = roll ? M.along : M.along + (MVS.fwd > 0 ? 0 : Math.PI);         // a roller keeps its axle, a walker turns round
    if (M.yaw == null || !dt) M.yaw = yaw;
    else { let d = yaw - M.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); M.yaw += d * Math.min(1, dt * 3); }
    g.rotation.y = M.yaw;
    M.anim?.(s, dt, now);
  }
}

function makeProp(h, q, i, occ = true) {
  const g = new THREE.Group();
  PROP_BUILD[q.k]?.(g, q, h, h.seed * 0.37 + i * 1.91);
  g.position.set(q.x, q.y, q.z);
  g.rotation.y = q.yaw;
  if (q.tilt) g.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), v3(-q.tilt[0], 1, -q.tilt[1]).normalize()));
  g.scale.setScalar(q.size);
  g.traverse(o => { if (o.isMesh && !o.material.transparent) { o.castShadow = true; o.receiveShadow = true; } });
  if (occ) occludable(g);
  return g;
}
function buildProps(h) {
  propAnim.length = 0;
  obstaclesOf(h);                            // sets each prop's base height (and adds the theme's scenery)
  const still = [];
  (h.propsW || []).forEach((q, i) => {
    if (!q.scenery) { courseGroup.add(makeProp(h, q, i)); return; }
    const n = propAnim.length, g = makeProp(h, q, i, false);
    if (propAnim.length > n && q.k === 'windmill') { occludable(g); courseGroup.add(g); return; }   // its sails keep turning
    propAnim.length = n;                       // off the fairways a cow can stand still and a flame needn't flicker
    still.push(g);
  });
  if (still.length) { const s = mergeStill(still); occludable(s); courseGroup.add(s); }
}
/**
 * The scenery that doesn't move, drawn as one mesh per kind of material instead of a few meshes per thing
 * (dozens of lanterns or lollipops would otherwise cost hundreds of draw calls a frame). Materials are matched
 * by what they look like, since every prop makes its own.
 */
function mergeStill(groups) {
  const out = new THREE.Group(), buckets = new Map(), plain = THREE.Material.prototype.onBeforeCompile;
  for (const g of groups) {
    g.updateMatrixWorld(true);
    const meshes = [];
    g.traverse(o => { if (o.isMesh && !o.isInstancedMesh) meshes.push(o); });
    for (const o of meshes) {
      const A = o.geometry.attributes, attrs = Object.keys(A).sort().map(n => n + A[n].itemSize).join(',');
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      // a mesh with several materials (a log's bark and its cut ends): each part goes to its own material's pile
      const parts = Array.isArray(o.material) ? geo.groups.map(gr => {
        const sub = new THREE.BufferGeometry();
        for (const n in geo.attributes) sub.setAttribute(n, geo.attributes[n]);
        const src = geo.index, ix = new Uint32Array(gr.count);
        for (let i = 0; i < gr.count; i++) ix[i] = src ? src.getX(gr.start + i) : gr.start + i;
        sub.setIndex(new THREE.BufferAttribute(ix, 1));
        return [o.material[gr.materialIndex], sub];
      }) : [[o.material, geo]];
      for (const [m, part] of parts) {
        if (!m) continue;
        const own = m.onBeforeCompile !== plain || m.map || m.transparent || !m.isMeshStandardMaterial;
        const key = own ? m.uuid : [m.color.getHex(), m.emissive.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.flatShading, m.side, m.vertexColors, attrs].join('|');
        let b = buckets.get(key);
        if (!b) buckets.set(key, b = { m, gs: [], shadow: o.castShadow });
        b.gs.push(part);
      }
      o.removeFromParent();
    }
    let left = false;
    g.traverse(o => { if (o !== g && !o.isGroup) left = true; });
    if (left) out.add(g);                               // anything that isn't a plain mesh stays as it was
  }
  for (const { m, gs, shadow } of buckets.values()) {
    const mesh = new THREE.Mesh(gs.length > 1 ? mergeGeoms(gs) : gs[0], m);
    mesh.castShadow = shadow; mesh.receiveShadow = !m.transparent;
    out.add(mesh);
  }
  return out;
}
function mergeGeoms(gs) {
  const names = Object.keys(gs[0].attributes).filter(n => gs.every(g => g.attributes[n]?.itemSize === gs[0].attributes[n].itemSize));
  let nv = 0, ni = 0;
  for (const g of gs) { const c = g.attributes.position.count; nv += c; ni += g.index ? g.index.count : c; }
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const sz = gs[0].attributes[n].itemSize, arr = new Float32Array(nv * sz);
    let o = 0;
    for (const g of gs) {
      const a = g.attributes[n];
      for (let i = 0; i < a.count; i++) for (let c = 0; c < sz; c++) arr[o++] = a.getComponent(i, c);
    }
    out.setAttribute(n, new THREE.BufferAttribute(arr, sz));
  }
  const idx = new Uint32Array(ni);
  let o = 0, base = 0;
  for (const g of gs) {
    const c = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[o++] = base + g.index.getX(i);
    else for (let i = 0; i < c; i++) idx[o++] = base + i;
    base += c;
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}
/**
 * In quiet moments on the start screen and in the lobby, compile every course's own shaders ahead (its
 * props and water, on the driver's threads), so the first pick of a course swaps as quickly as a return to
 * it. Their materials are kept: three.js drops a compiled program once no material uses it.
 */
const warmKept = [];
let warmQueue = null;
function warmCourses() {
  if (warmQueue) return;
  warmQueue = COURSES.filter(c => c.holes && c.holes.length <= 4).map(c => HOLES[c.holes[0]]);
  const next = () => {
    if (!warmQueue.length) return;
    if (G.phase !== 'lobby' || warming || lobbyCompiling || snapEl.classList.contains('on')) { setTimeout(next, 500); return; }
    const h = warmQueue.shift(), sc = new THREE.Scene(), anims = propAnim.length;
    obstaclesOf(h);
    (h.propsW || []).forEach((q, i) => sc.add(makeProp(h, q, i)));
    propAnim.length = anims;                   // not animated: nothing here is ever drawn
    const look = { ...DEFAULT_LOOK, ...themeOf(h) };
    for (const w of h.water) sc.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), waterMaterial(w, look)));
    sc.traverse(o => { if (o.material) warmKept.push(...[].concat(o.material)); });
    const go = () => setTimeout(next, 150);
    compileAsync(sc, camera, scene).then(go, go);   // the real scene's lights, fog and environment
  };
  setTimeout(next, 1200);
}
function updateProps(dt, now) { for (const f of propAnim) f(dt, now); }

let courseGroup = null, flagGroup = null, trees = [];

/**
 * Split an instanced mesh into one per `cell`-metre square of the course. One mesh for the whole hole
 * has one bounding sphere round everything, so every tree is drawn every frame - twice, with the shadow
 * pass. Per-cell meshes let three.js skip whole blocks outside the view and outside the sun's shadow box.
 */
function chunkInstances(im, cell) {
  if (!im.count) return [];
  const groups = new Map(), M = new THREE.Matrix4(), col = new THREE.Color();
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, M);
    const k = Math.floor(M.elements[12] / cell) + ',' + Math.floor(M.elements[14] / cell);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  }
  const out = [];
  for (const idx of groups.values()) {
    const c = new THREE.InstancedMesh(im.geometry, im.material, idx.length);
    idx.forEach((i, j) => {
      im.getMatrixAt(i, M); c.setMatrixAt(j, M);
      if (im.instanceColor) { im.getColorAt(i, col); c.setColorAt(j, col); }
    });
    c.computeBoundingSphere();
    c.boundingSphere.radius += 1.5;          // room for the wind sway done in the shader
    out.push(c);
  }
  return out;
}

// ---- the ground of a hole (surface texture + terrain mesh) is the slow part of building it, so a worker
// (static/ground.js) works it out ahead - while the previous hole's scorecard is up, or the moment a course
// is picked in the lobby - and the page keeps drawing meanwhile.
const groundCache = new Map();   // hole -> { res, done: [callbacks], asked }
let terrainGrid = null;          // heights of the built hole's terrain mesh, for groundFast()
let groundWorker = null, groundBusy = null, groundNext = null;   // the hole being worked out / the one waiting
try {
  groundWorker = new Worker(new URL('./ground.js', import.meta.url), { type: 'module' });
  groundWorker.onmessage = ({ data }) => {
    const h = HOLES[data.id];
    if (data.res.trees) h._trees ??= data.res.trees;       // makeTrees(h) is the same everywhere: no need to redo it
    const e = groundCache.get(h);
    if (e && !e.res) groundReady(e, data.res);
    groundBusy = null;
    const n = groundNext; groundNext = null;
    if (n) askWorker(n);
  };
  groundWorker.onerror = (ev) => {             // no module workers here: work in idle time on the page instead
    ev.preventDefault?.();
    groundWorker = null;
    for (const h of [groundBusy, groundNext]) { const e = h && groundCache.get(h); if (e && !e.res) { e.asked = false; prepareGroundSoon(h); } }
    groundBusy = groundNext = null;
  };
} catch { groundWorker = null; }
function askWorker(h) {
  const e = groundCache.get(h);
  if (!e || e.res) return;
  if (groundBusy) {                            // only the newest waits: a quick run of picks skips the ones between
    const old = groundNext && groundCache.get(groundNext);
    if (old && groundNext !== h) old.asked = false;
    groundNext = h; return;
  }
  groundBusy = h;
  groundWorker.postMessage({ id: HOLES.indexOf(h), hole: HOLES.indexOf(h) });
}
function groundEntry(h) {
  let e = groundCache.get(h);
  if (!e) {
    e = { res: null };
    groundCache.set(h, e);
    if (groundCache.size > 4) groundCache.delete(groundCache.keys().next().value);   // the built hole + what's next (or the last few picks)
  }
  return e;
}
/** The worker's arrays as three.js geometry (blocks sharing one set of vertices) and texture pixels;
 *  then whoever was waiting for them. */
function groundReady(e, a) {
  if (a) groundObjects(e, a);
  const cbs = e.done || []; e.done = null;
  for (const f of cbs) f();
}
function groundObjects(e, a) {
  const attrs = { position: new THREE.BufferAttribute(a.pos, 3), normal: new THREE.BufferAttribute(a.nrm, 3), uv: new THREE.BufferAttribute(a.uv, 2) };
  const parts = a.parts.map(({ idx, box }) => {
    const part = new THREE.BufferGeometry();
    for (const k in attrs) part.setAttribute(k, attrs[k]);
    part.setIndex(new THREE.BufferAttribute(idx, 1));
    part.boundingBox = new THREE.Box3(v3(box[0], box[1], box[2]), v3(box[3], box[4], box[5]));
    part.boundingSphere = part.boundingBox.getBoundingSphere(new THREE.Sphere());
    return part;
  });
  e.res = { b: a.b, cx0: a.cx0, cz0: a.cz0, parts, image: new ImageData(a.px4, a.cw, a.ch), grid: a.grid };
  e.it = null;
}
/** The ground for hole h, working it out now if it isn't ready (the worker's answer, if any, is dropped). */
function prepareGround(h) {
  const e = groundEntry(h);
  if (!e.res) {
    const it = e.it || groundArrays(h);
    let r; do r = it.next(); while (!r.done);
    groundReady(e, r.value);
  }
  return e.res;
}
/** Get hole h's ground ready in the background; done() runs once it is (right away if it already is). */
function prepareGroundSoon(h, done) {
  if (!h) return;
  const e = groundEntry(h);
  if (done) (e.done ||= []).push(done);
  if (e.res) { groundReady(e, null); return; }
  if (e.asked) return;
  e.asked = true;
  if (groundWorker) return askWorker(h);
  // no worker: small slices in the idle time the browser reports between frames
  e.it = groundArrays(h);
  const idle = window.requestIdleCallback;
  const next = () => (idle ? idle(step, { timeout: 120 }) : setTimeout(step, 4));
  const step = (dl) => {
    if (e.res || !e.it) return;
    const t0 = performance.now(), budget = dl && !dl.didTimeout ? Math.min(10, dl.timeRemaining() - 1) : 3;
    let r; do r = e.it.next(); while (!r.done && performance.now() - t0 < budget);
    if (r.done) groundReady(e, r.value); else next();
  };
  next();
}
/** Terrain height from the built mesh's grid (bilinear): for visuals that run every frame. */
function groundFast(x, z) {
  const g = terrainGrid;
  const fx = g ? (x - g.x0) / g.sx : -1, fz = g ? (z - g.z0) / g.sz : -1;
  if (fx < 0 || fz < 0 || fx >= g.nx - 1 || fz >= g.nz - 1) return heightAt(G.hole, x, z, true);
  const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * g.nx + ix, y = g.y;
  return (y[i] * (1 - tx) + y[i + 1] * tx) * (1 - tz) + (y[i + g.nx] * (1 - tx) + y[i + g.nx + 1] * tx) * tz;
}

function buildHole(h) {
  if (typeof clearFx === 'function') clearFx();
  stopDrama();
  if (courseGroup) { scene.remove(courseGroup); disposeTree(courseGroup); }
  if (warming) warmAgain = true;             // a warm-up under way was for the course just taken down
  courseGroup = new THREE.Group();
  volc = null; erupt.on = false; erupt.bombs.length = 0;
  scene.add(courseGroup);
  const look = applyTheme(h);
  buildWindFx(h);

  const gnd = prepareGround(h);             // usually ready: built ahead while the previous scorecard was up
  const { b, cx0, cz0, parts } = gnd;
  terrainGrid = gnd.grid;
  const tex = new THREE.Texture(gnd.image);
  tex.needsUpdate = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const courseMat = mat(0xffffff, { map: tex, roughness: 0.95 });
  // Cut the cup hole out of the ground so the cup is a real depression.
  courseMat.onBeforeCompile = (sh) => {
    sh.uniforms.uCup = { value: new THREE.Vector2(h.pin[0], h.pin[1]) };
    sh.uniforms.uCupR = { value: CUP_R };
    sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform vec2 uCup;\nuniform float uCupR;\nvarying vec3 vWPos;\n' + sh.fragmentShader.replace('void main() {',
      'void main() {\n  if (distance(vWPos.xz, uCup) < uCupR) discard;');
  };
  for (const part of parts) {
    const course = new THREE.Mesh(part, courseMat);
    course.position.set(cx0, 0, cz0);
    course.receiveShadow = true;
    courseGroup.add(course);
  }
  // Flat surroundings outside the course (terrain fades to height 0 at its edges).
  const FAR = 3000;
  for (const [x0, x1, z0, z1] of [[b.minX - FAR, b.maxX + FAR, b.maxZ, b.maxZ + FAR], [b.minX - FAR, b.maxX + FAR, b.minZ - FAR, b.minZ],
                                   [b.minX - FAR, b.minX, b.minZ, b.maxZ], [b.maxX, b.maxX + FAR, b.minZ, b.maxZ]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), groundMat);
    m.position.set((x0 + x1) / 2, -0.02, (z0 + z1) / 2);
    m.receiveShadow = true;
    courseGroup.add(m);
  }

  // Water surfaces (glossy overlay).
  const levels = waterLevels(h);
  h.water.forEach((w, i) => {
    let g;
    if (w.isle) {
      // ellipse with a round hole for the island (shape is in x/y, then laid flat: y -> -z)
      const sh = new THREE.Shape(); sh.absellipse(0, 0, w.rx * 1.02, w.rz * 1.02, 0, Math.PI * 2, false);
      const [ilx, ilz] = ellLocal(w, w.isle.c[0], w.isle.c[1]);       // island centre in the ellipse's own frame
      const hole = new THREE.Path(); hole.absarc(ilx, -ilz, w.isle.r - 0.6, 0, Math.PI * 2, true);
      sh.holes.push(hole);
      g = new THREE.ShapeGeometry(sh, 64).rotateX(-Math.PI / 2);
    } else g = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2).scale(w.rx * 1.02, 1, w.rz * 1.02);
    if (w.rot) g.rotateY(w.rot);                                           // bent holes turn their water too
    const wm = waterMaterial(w, look);
    const m = new THREE.Mesh(g, wm);
    m.position.set(w.c[0], levels[i] + (w.kind === 'ice' ? 0.01 : 0), w.c[1]);
    if (w.kind === 'lava') m.userData.lava = true;
    courseGroup.add(m);
  });

  // Trees (instanced).
  trees = makeTrees(h);
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1, 6).translate(0, 0.5, 0);
  const coneGeo = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, mat(look.trunk ?? 0x6b4a2b, { roughness: look.trunk ? 0.5 : 1 }), trees.length);
  const cones = new THREE.InstancedMesh(pineGeo, swaying(mat(0xffffff, { vertexColors: true, roughness: 0.9 }), 0.035), trees.length);
  const blobs = new THREE.InstancedMesh(canopyGeo, swaying(mat(0xffffff, { vertexColors: true, roughness: 0.85 }), 0.05), trees.length);
  const fronds = new THREE.InstancedMesh(palmGeo, swaying(mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 }), 0.06, true), trees.length);
  const cacti = new THREE.InstancedMesh(new THREE.CapsuleGeometry(1, 1, 4, 8), mat(0x5d8a4a, { roughness: 0.7 }), trees.length * 3);
  const caps = new THREE.InstancedMesh(pineGeo, swaying(mat(0xf6fafc, { vertexColors: true }), 0.035), look.snowCaps ? trees.length : 0);
  let ns = 0;
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  const tilt = new THREE.Quaternion();
  let nc = 0, nb = 0, nf = 0, nk = 0, nt = 0;
  trees.forEach((t, i) => {
    if (t.kind === 3) {
      // cactus: a column with one or two arms
      const r = t.r * 0.7, hh = t.h;
      M.compose(v3(t.x, t.y + hh / 2 - 0.2, t.z), q, v3(r, Math.max(0.1, hh / 2 - r), r)); cacti.setMatrixAt(nk++, M);
      for (const side of i % 2 ? [-1, 1] : [1]) {
        const a = (i * 1.7) % Math.PI, ax = Math.cos(a) * side, az = Math.sin(a) * side;
        M.compose(v3(t.x + ax * r * 2.2, t.y + hh * (0.45 + (i % 3) * 0.08), t.z + az * r * 2.2), q, v3(r * 0.7, hh * 0.18, r * 0.7));
        cacti.setMatrixAt(nk++, M);
      }
      return;
    }
    const trunkH = t.kind === 2 ? t.h * 0.86 : t.kind ? t.h * 0.45 : t.h * 0.3;
    tilt.setFromAxisAngle(v3(Math.cos(i), 0, Math.sin(i)), t.kind === 2 ? 0.12 : 0);
    M.compose(v3(t.x, t.y - 0.2, t.z), tilt, t.kind === 2 ? v3(0.6, trunkH + 0.2, 0.6) : v3(1, trunkH + 0.2, 1)); trunks.setMatrixAt(nt++, M);
    const pal = t.kind === 0 && look.coneLeaves ? look.coneLeaves : look.leaves;
    if (pal) { const c = pal[i % pal.length]; col.setHSL(c[0] + ((i * 7) % 5) * 0.006, c[1], c[2] + (i % 4) * 0.02); }
    else col.setHSL(0.27 + (i % 7) * 0.012, 0.5, 0.22 + (i % 5) * 0.025);
    if (t.kind === 2) {
      // palm: a drooping umbrella of fronds at the top of a tall, leaning trunk
      const top = v3(0, trunkH, 0).applyQuaternion(tilt);
      col.setHSL(0.24 + (i % 5) * 0.01, 0.55, 0.3);
      const yaw = new THREE.Quaternion().setFromAxisAngle(UP, i * 2.39);
      M.compose(v3(t.x + top.x, t.y + top.y + 0.6, t.z + top.z), yaw, v3(t.r * 1.5, 1.6, t.r * 1.5));
      fronds.setMatrixAt(nf, M); fronds.setColorAt(nf++, col);
    } else if (t.kind === 0) {
      M.compose(v3(t.x, t.y + trunkH * 0.6, t.z), q, v3(t.r * 1.15, t.h - trunkH * 0.6, t.r * 1.15));
      cones.setMatrixAt(nc, M); cones.setColorAt(nc++, col);
      if (look.snowCaps) {   // white top 40% of the cone
        const ch = (t.h - trunkH * 0.6) * 0.5;
        M.compose(v3(t.x, t.y + t.h - ch + 0.03, t.z), q, v3(t.r * 1.15 * 0.52, ch, t.r * 1.15 * 0.52));
        caps.setMatrixAt(ns++, M);
      }
    } else {
      const ry = (t.h - trunkH) / 2;
      M.compose(v3(t.x, t.y + trunkH + ry * 0.8, t.z), q, v3(t.r * 1.2, ry * 1.1, t.r * 1.2));
      blobs.setMatrixAt(nb, M); blobs.setColorAt(nb++, col);
    }
  });
  cones.count = nc; blobs.count = nb; fronds.count = nf; cacti.count = nk; trunks.count = nt;
  caps.count = ns;
  for (const m of [trunks, cones, blobs, fronds, cacti, caps]) {
    for (const c of chunkInstances(m, 70)) { c.castShadow = true; c.receiveShadow = true; occludable(c); courseGroup.add(c); }
  }

  buildProps(h);
  buildMovers(h);

  // Distant hills.
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + h.seed;
    const r = 700 + (i % 3) * 140;
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), mat(look.hills[i % 2], { roughness: 1 }));
    hill.scale.set(160 + (i % 4) * 40, 50 + (i % 5) * 18, 160 + (i % 3) * 50);
    hill.position.set(cx + Math.sin(a) * r, -10, cz + Math.cos(a) * r);
    courseGroup.add(hill);
  }

  if (look.volcano) {
    // a smoking volcano on the horizon beyond the green, glowing at the crater
    const dx = h.pin[0] - h.tee[0], dz = h.pin[1] - h.tee[1], L = Math.hypot(dx, dz);
    const vx = h.pin[0] + dx / L * 850 + 150, vz = h.pin[1] + dz / L * 850;
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(45, 320, 260, 28, 1, true), mat(0x2a2222, { roughness: 1, flatShading: true }));
    cone.position.set(vx, 110, vz);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(44, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff6a20, fog: false }));
    glow.position.set(vx, 238, vz);
    const smoke = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mat(0x5a4a48, { transparent: true, opacity: 0.55, roughness: 1, depthWrite: false }));
    smoke.scale.set(90, 60, 90); smoke.position.set(vx, 330, vz);
    courseGroup.add(cone, glow, smoke);
    // the lava fountain of an eruption, hidden until then (a cone 1 m tall, stretched up out of the crater)
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(9, 34, 1, 18, 1, true).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xffa040, fog: false, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    jet.position.set(vx, 232, vz); jet.visible = false; jet.renderOrder = 3;
    courseGroup.add(jet);
    volc = { x: vx, z: vz, top: 238, glow, smoke, jet };
  }
  if (look.pyramids) {
    // step pyramids rising out of the jungle beyond the green
    const dx = h.pin[0] - h.tee[0], dz = h.pin[1] - h.tee[1], L = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
    const far = mat(0x8a8466, { roughness: 1, flatShading: true });
    for (const [d, side, k] of [[900, 260, 1], [780, -340, 0.7], [1080, -40, 0.55]]) {
      const px = h.pin[0] + dx / L * d + dz / L * side, pz = h.pin[1] + dz / L * d - dx / L * side;
      for (let i = 0; i < 6; i++) {
        const b2 = new THREE.Mesh(new THREE.BoxGeometry((220 - i * 34) * k, 26 * k, (220 - i * 34) * k), far);
        b2.position.set(px, -10 + (i + 0.5) * 26 * k, pz); b2.rotation.y = yaw; courseGroup.add(b2);
      }
      const t = new THREE.Mesh(new THREE.BoxGeometry(40 * k, 34 * k, 34 * k), far);
      t.position.set(px, -10 + 156 * k + 17 * k, pz); t.rotation.y = yaw; courseGroup.add(t);
    }
  }
  if (look.lollies) {
    // giant lollipops on the horizon
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2 + h.seed * 0.3, r = 620 + (i % 3) * 90, x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
      const pal = LOLLY_PALS[i % LOLLY_PALS.length];
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 160, 8).translate(0, 80, 0), mat(0xfffaf4));
      stick.position.set(x, -10, z);
      const d = candyDisc(48, 10, mat(rgbCol(pal[0]), { roughness: 0.3 }), mat(0xffffff, { map: swirlTex(pal), roughness: 0.3 }));
      d.position.set(x, 180, z); d.rotation.y = a;
      courseGroup.add(stick, d);
    }
  }

  // Cup + flag.
  const hp = heightAt(h, h.pin[0], h.pin[1]);
  const cup = new THREE.Group();
  cup.position.set(h.pin[0], hp, h.pin[1]);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(CUP_R, CUP_R, CUP_DEPTH, 32, 1, true), mat(0x3a3a3a, { side: THREE.BackSide }));
  wall.position.y = -CUP_DEPTH / 2 + 0.01;
  const liner = new THREE.Mesh(new THREE.CylinderGeometry(CUP_R * 0.99, CUP_R * 0.99, 0.05, 32, 1, true), mat(0xf4f4f4, { side: THREE.BackSide }));
  liner.position.y = -0.02;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(CUP_R, 32).rotateX(-Math.PI / 2), mat(0x141414));
  bottom.position.y = -CUP_DEPTH;
  cup.add(wall, liner, bottom);
  courseGroup.add(cup);
  flagGroup = new THREE.Group();
  flagGroup.position.set(h.pin[0], hp, h.pin[1]);
  flagGroup.add(cyl(v3(0, -CUP_DEPTH, 0), v3(0, 2.6, 0), 0.03, mat(0xf5f5f5)));
  const flagShape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 2.6, 0, 0, 2.05, 0, 1.0, 2.33, 0], 3));
  flagShape.computeVertexNormals();
  const flag = new THREE.Mesh(flagShape, mat(0xe63b2e, { side: THREE.DoubleSide }));
  flag.castShadow = true;
  flagGroup.add(flag);
  courseGroup.add(flagGroup);

  greenGrid = buildGreenGrid(h);
  courseGroup.add(greenGrid);
  if (h.practice) buildRange(h);
  mm.bg = null; mm.hole = h;                 // drawn the first time the HUD shows it (not in the lobby)
}

/** The practice range, like a real one: a covered row of hitting bays (roof, posts, back wall, dividers, mats,
 *  ball baskets), target greens with flags and distance boards out on the range, balls lying about, floodlights,
 *  and tall safety nets down both sides and across the far end. */
function buildRange(h) {
  const yaw = Math.atan2(h.axis[0], h.axis[1]), F = h.axis, Lf = [h.axis[1], -h.axis[0]];   // forward; the golfer's left
  const at = (s, off) => [h.tee[0] + F[0] * s + Lf[0] * off, h.tee[1] + F[1] * s + Lf[1] * off];
  const y0 = heightAt(h, h.tee[0], h.tee[1]);
  // ---- the bay building, built in its own frame: x = left, z = forward, the hitting line at z = 0
  const bld = new THREE.Group();
  bld.position.set(h.tee[0], y0, h.tee[1]); bld.rotation.y = yaw;
  const box = (w, hh, d, x, y, z, m, cast = true) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);
    o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; bld.add(o); return o;
  };
  const BW = 3.6, N = 15, W = BW * N, ROOF = 5.4, D0 = 0.6, D1 = -8.6;       // bay width and count; roof height; front/back
  const white = mat(0xf2efe6, { roughness: 0.7 }), green = mat(0x1f5a3a, { roughness: 0.6 }), wood = mat(0xb89a74, { roughness: 0.8 });
  box(W + 0.6, 0.3, D0 - D1 + 0.6, 0, ROOF + 0.3, (D0 + D1) / 2, green);                                    // roof
  box(W + 0.4, 0.06, D0 - D1 + 0.4, 0, ROOF + 0.12, (D0 + D1) / 2, mat(0xf4f2ec, { roughness: 0.9 }), false);   // white ceiling
  box(W + 0.7, 0.55, 0.12, 0, ROOF - 0.05, D0 + 0.3, white);                                                // fascia
  // the floor and mats lie flush with the ground (drawn over it), so the golfer's feet and the ball sit on them, not in them
  const flat = (c, k) => mat(c, { roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -2 * k });
  box(W + 0.6, 0.06, D0 - D1, 0, -0.028, (D0 + D1) / 2 - 0.2, flat(0x9a9890, 1), false);   // concrete floor
  box(W + 0.6, ROOF, 0.25, 0, ROOF / 2, D1 - 0.1, white);                                                    // back wall
  for (let k = 0; k <= N; k += 3) for (const z of [D0, D1 + 0.3]) box(0.28, ROOF, 0.28, -W / 2 + k * BW, ROOF / 2, z, white);   // posts
  const turf = flat(0x2f7d3a, 2), rubber = flat(0x222222, 3), basket = mat(0x2a6e3f, { roughness: 0.6 });
  const balls = [];
  for (let k = 0; k < N; k++) {
    const x = -W / 2 + (k + 0.5) * BW;
    box(1.5, 0.02, 1.9, x - 0.3, -0.006, -0.35, turf, false);                 // the hitting mat, the ball in it
    box(1.1, 0.02, 1.6, x + 1.0, -0.005, -0.3, rubber, false);               // the stance mat beside it, where the golfer stands
    if (k) box(0.05, 0.95, 2.0, x - BW / 2, 0.475, -1.9, wood);                // low dividers between bays
    const bk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.32, 12), basket);
    bk.position.set(x - 1.3, 0.16, -1.2); bk.castShadow = true; bld.add(bk);   // the basket on the far side of the ball
    balls.push([x - 1.3, 0.34, -1.2]);
  }
  // a small heap of balls in each basket (one instanced mesh for every ball on the range)
  const ballGeo = new THREE.SphereGeometry(0.055, 8, 6), ballMat = mat(0xfafafa, { roughness: 0.4 });
  const heap = new THREE.InstancedMesh(ballGeo, ballMat, balls.length * 6), m4 = new THREE.Matrix4();
  balls.forEach(([x, y, z], i) => { for (let j = 0; j < 6; j++) heap.setMatrixAt(i * 6 + j, m4.makeTranslation(x + Math.cos(j) * 0.1 * (j % 3), y + (j > 3 ? 0.06 : 0), z + Math.sin(j) * 0.1 * (j % 3))); });
  bld.add(heap);
  courseGroup.add(bld);

  // ---- out on the range
  let seed = h.seed;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const strewn = new THREE.InstancedMesh(ballGeo, ballMat, 420);
  for (let i = 0; i < strewn.count; i++) {
    const s = 25 + rnd() ** 0.8 * 230, off = (rnd() - 0.5) * 70, [x, z] = at(s, off);
    strewn.setMatrixAt(i, m4.makeTranslation(x, heightAt(h, x, z) + 0.05, z));
  }
  courseGroup.add(strewn);
  const cols = [0xe63b2e, 0xf2c230, 0x2f9e44, 0x3b82f6, 0x9b5de5], pole = mat(0xf5f5f5);
  const tgreen = mat(0x7ccf5a, { roughness: 0.9 });
  h.targets.forEach(([d, off], i) => {                        // staggered left and right, so the far ones show
    const [x, z] = at(d, off), y = heightAt(h, x, z), r = 6 + d / 50;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    // a target green following the turf, a coloured ring round it and the flag in the middle
    const disc = new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2), ring = new THREE.RingGeometry(r, r + 0.8, 48).rotateX(-Math.PI / 2);
    for (const geo of [disc, ring]) { const pa = geo.attributes.position; for (let k = 0; k < pa.count; k++) pa.setY(k, heightAt(h, x + pa.getX(k), z + pa.getZ(k)) - y + (geo === disc ? 0.04 : 0.06)); }
    const dm = new THREE.Mesh(disc, tgreen); dm.receiveShadow = true; g.add(dm);
    g.add(new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: cols[i], transparent: true, opacity: 0.75, depthWrite: false })));
    g.add(cyl(v3(0, 0, 0), v3(0, 3.6, 0), 0.05, pole));
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8).translate(0.65, 3.2, 0), mat(cols[i], { side: THREE.DoubleSide }));
    flag.rotation.y = yaw + Math.PI / 2; flag.castShadow = true;
    g.add(flag);
    // the distance board, readable from the bays
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const c = cv.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#' + cols[i].toString(16).padStart(6, '0'); c.fillRect(0, 0, 256, 18);
    c.fillStyle = '#1d2a22'; c.font = '900 76px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(`${d} m`, 128, 74);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const k = 1 + d / 120, board = new THREE.Mesh(new THREE.PlaneGeometry(3.2 * k, 1.6 * k), new THREE.MeshBasicMaterial({ map: tex }));
    const bx = Math.cos(yaw) * (r + 2.5), bz = -Math.sin(yaw) * (r + 2.5);
    board.position.set(bx, heightAt(h, x + bx, z + bz) - y + 0.9 * k + 0.3, bz);
    board.rotation.y = yaw + Math.PI;
    const legs = cyl(v3(bx, heightAt(h, x + bx, z + bz) - y, bz), v3(bx, board.position.y, bz), 0.06, pole);
    g.add(legs, board);
    courseGroup.add(g);
  });
  // ---- safety nets: poles and netting down both sides and across the far end
  const NH = 22, len = 320, cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const nc = cv.getContext('2d'); nc.strokeStyle = 'rgba(30,40,35,0.9)'; nc.lineWidth = 3;
  nc.beginPath(); nc.moveTo(0, 0); nc.lineTo(64, 0); nc.moveTo(0, 0); nc.lineTo(0, 64); nc.stroke();
  const netTex = new THREE.CanvasTexture(cv); netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  const netMat = (w) => { const t = netTex.clone(); t.needsUpdate = true; t.repeat.set(w / 1.2, NH / 1.2);
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }); };
  const netPole = mat(0x5a5f58, { roughness: 0.7 });
  const wall = (s0, o0, s1, o1) => {
    const [x0, z0] = at(s0, o0), [x1, z1] = at(s1, o1), w = Math.hypot(x1 - x0, z1 - z0);
    const yb = Math.min(heightAt(h, x0, z0), heightAt(h, x1, z1));
    const net = new THREE.Mesh(new THREE.PlaneGeometry(w, NH), netMat(w));
    net.position.set((x0 + x1) / 2, yb + NH / 2, (z0 + z1) / 2); net.rotation.y = Math.atan2(x1 - x0, z1 - z0) - Math.PI / 2;
    courseGroup.add(net);
    const n = Math.max(1, Math.round(w / 40));
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, y = heightAt(h, x, z);
      const p = cyl(v3(x, y, z), v3(x, y + NH + 0.5, z), 0.22, netPole); p.castShadow = true; courseGroup.add(p);
    }
  };
  wall(-6, h.nets, len, h.nets); wall(-6, -h.nets, len, -h.nets); wall(len, h.nets, len, -h.nets);
  // floodlights at the ends of the building, aimed down the range
  for (const side of [1, -1]) {
    const [x, z] = at(-4, side * (W / 2 + 3)), y = heightAt(h, x, z);
    const p = cyl(v3(x, y, z), v3(x, y + 14, z), 0.18, netPole); p.castShadow = true; courseGroup.add(p);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 0.5), mat(0x3a3d3a, { emissive: 0x222222 }));
    lamp.position.set(x, y + 14.2, z); lamp.rotation.set(-0.5, yaw, 0, 'YXZ'); courseGroup.add(lamp);
  }
}

/** Putting grid on the green: 1 m grid lines plus arrows pointing downhill (blue = gentle, red = steep). */
let greenGrid = null;
function buildGreenGrid(h) {
  const g = h.green, R = g.r + 0.5;
  const pts = [], cols = [];
  const push = (x, z, c) => { pts.push(x, groundFast(x, z) + 0.04, z); cols.push(c.r, c.g, c.b); };   // on the ground as drawn
  const white = new THREE.Color(0.75, 0.85, 0.75);
  const inside = (x, z) => Math.hypot(x - g.c[0], z - g.c[1]) < R;
  for (let a = -R; a <= R; a += 1) {
    for (let t = -R; t < R; t += 0.5) {
      for (const [x0, z0, x1, z1] of [[a, t, a, t + 0.5], [t, a, t + 0.5, a]]) {
        const ax = g.c[0] + x0, az = g.c[1] + z0, bx = g.c[0] + x1, bz = g.c[1] + z1;
        if (inside(ax, az) && inside(bx, bz)) { push(ax, az, white); push(bx, bz, white); }
      }
    }
  }
  const col = new THREE.Color();
  for (let x = -g.r; x <= g.r; x += 1.5) {
    for (let z = -g.r; z <= g.r; z += 1.5) {
      const px = g.c[0] + x + 0.75, pz = g.c[1] + z + 0.75;
      if (Math.hypot(px - g.c[0], pz - g.c[1]) > g.r - 0.5 || Math.hypot(px - h.pin[0], pz - h.pin[1]) < 0.5) continue;
      const { gx, gz } = slopeAt(h, px, pz);
      const m = Math.hypot(gx, gz);
      if (m < 0.003) continue;
      const dx = -gx / m, dz = -gz / m, len = Math.min(1.1, 0.3 + m * 20);
      // light blue = gentle (<1.5%), yellow = medium (<3%), red = steep
      col.setHSL(m < 0.015 ? 0.55 : m < 0.03 ? 0.14 : 0.0, 1, m < 0.015 ? 0.75 : 0.6);
      const tx = px + dx * len / 2, tz = pz + dz * len / 2;
      push(px - dx * len / 2, pz - dz * len / 2, col); push(tx, tz, col);
      for (const s of [1, -1]) { push(tx, tz, col); push(tx - dx * 0.25 + s * dz * 0.15, tz - dz * 0.25 - s * dx * 0.15, col); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
  lines.visible = false;
  return lines;
}

// =====================================================================  golfer & balls
function makeGolfer(color) {
  const g = new THREE.Group();
  const shirt = mat(color), pants = mat(0x2c3e50), skin = mat(0xf1c27d), shoe = mat(0x222222);
  const steel = mat(0xd0d0d0, { metalness: 0.8, roughness: 0.3 });
  for (const s of [-1, 1]) {
    g.add(cyl(v3(0.17 * s, 0.06, 0.08), v3(0.11 * s, 0.92, 0.0), 0.075, pants, 0.09));
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.26), shoe);
    foot.position.set(0.17 * s, 0.04, 0.12); foot.castShadow = true; g.add(foot);
  }
  const upper = new THREE.Group();          // twists during the swing
  upper.position.set(0, 0.95, 0);
  g.add(upper);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.38, 6, 12), shirt);
  torso.position.set(0, 0.3, 0.08); torso.rotation.x = 0.35; torso.castShadow = true;
  upper.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), skin);
  head.position.set(0, 0.7, 0.28); head.castShadow = true; upper.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), shirt);
  cap.position.copy(head.position).add(v3(0, 0.03, 0)); upper.add(cap);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.14), shirt);
  brim.position.copy(head.position).add(v3(0, 0.05, 0.15)); upper.add(brim);

  const swing = new THREE.Group();          // arms + club rotate around local z
  swing.position.set(0, 0.45, 0.15);        // shoulder pivot (relative to upper)
  upper.add(swing);
  const headPos = v3(0, -1.32, 0.6);         // club head at address, relative to pivot
  const hands = headPos.clone().multiplyScalar(0.42);
  for (const s of [-1, 1]) swing.add(cyl(v3(0.17 * s, 0, 0), hands, 0.05, skin));
  const glove = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mat(0xffffff));
  glove.position.copy(hands); swing.add(glove);
  const shaft = cyl(hands, headPos, 0.012, steel);
  swing.add(shaft);
  const heads = clubHeads(steel);
  for (const h of Object.values(heads)) { h.position.copy(headPos); h.visible = false; swing.add(h); }

  g.visible = false;
  scene.add(g);
  const gf = { group: g, upper, swing, shaft, steel, graphite: mat(0x202024, { roughness: 0.4 }), heads, angle: 0, queue: [], seg: null, live: null, liveT: 0 };
  setClubLook(gf, CLUBS[0]);
  return gf;
}
/**
 * A head for each kind of club, in the swing's frame at the club's sole: x points at the target (the face
 * looks that way), z runs heel to toe away from the golfer. Woods: a big round dark head with a silver face;
 * irons: a thin chrome blade, laid back more the higher the number; the wedges taller and more open still,
 * the sand wedge in gunmetal with a wide sole; the putter: a flat black mallet with a white sight line.
 */
function clubHeads(steel) {
  const dark = mat(0x1a1a20, { metalness: 0.5, roughness: 0.3 }), face = mat(0xc8ccd2, { metalness: 0.8, roughness: 0.35 });
  const chrome = mat(0xe2e4e8, { metalness: 0.9, roughness: 0.2 }), gun = mat(0x6c727c, { metalness: 0.7, roughness: 0.45 });
  const white = mat(0xf4f4f4);
  const wood = (k) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 18, 12).scale(0.9 * k, 0.55 * k, 1.15 * k).translate(-0.01 * k, 0.01, 0.01), dark));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.05 * k, 0.12 * k).translate(0.052 * k, 0.01, 0.01), face));
    return g;
  };
  const blade = (loft, hgt, len, m, sole = 0) => {
    const g = new THREE.Group(), b = new THREE.Group();
    b.add(new THREE.Mesh(new THREE.BoxGeometry(0.024, hgt, len).translate(0, hgt / 2 - 0.03, 0.01), m));
    b.add(new THREE.Mesh(new THREE.BoxGeometry(0.03 + sole, 0.014, len * 0.95).translate(-sole / 2, -0.025, 0.01), m));   // the sole
    b.rotation.z = loft;                                          // laid back: the face looks up the more the loft
    g.add(b);
    return g;
  };
  const putter = new THREE.Group();
  putter.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.11, 16, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0.01, -0.03, 0.01), dark));
  putter.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.002, 0.006).translate(0.012, 0.016, 0.01), white));
  const heads = {
    driver: wood(1.15), '3w': wood(0.9),
    '5i': blade(0.3, 0.05, 0.09, chrome), '7i': blade(0.42, 0.054, 0.088, chrome), '9i': blade(0.56, 0.058, 0.086, chrome),
    pw: blade(0.7, 0.064, 0.086, chrome), sw: blade(0.9, 0.068, 0.088, gun, 0.02), putter,
  };
  for (const h of Object.values(heads)) h.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return heads;
}
/** Show the head of the club in hand (and a graphite shaft on the woods). */
function setClubLook(gf, club) {
  for (const [id, h] of Object.entries(gf.heads)) h.visible = id === club.id;
  const shaftMat = club.id === 'driver' || club.id === '3w' ? gf.graphite : gf.steel;
  const p = gf.parts?.find(q => q.o === gf.shaft);
  if (p) {                                                       // the fading look swaps materials: keep both in step
    if (p.solid !== shaftMat) { p.solid = shaftMat; if (!gf.fades.has(shaftMat)) gf.fades.set(shaftMat, Object.assign(shaftMat.clone(), { transparent: true, depthWrite: false })); p.fade = gf.fades.get(shaftMat); }
    gf.shaft.material = gf.shaft.material.transparent ? p.fade : p.solid;
  } else gf.shaft.material = shaftMat;
}

/** Fade a golfer (0..1) — used while its player holds the aim controls. */
function golferParts(gf) {
  if (gf.parts) return gf.parts;
  gf.fades = new Map();                       // solid material -> its see-through twin
  gf.parts = [];
  gf.group.traverse((o) => {
    if (!o.isMesh) return;
    if (!gf.fades.has(o.material)) gf.fades.set(o.material, Object.assign(o.material.clone(), { transparent: true, depthWrite: false }));
    gf.parts.push({ o, solid: o.material, fade: gf.fades.get(o.material) });
  });
  return gf.parts;
}
function setGolferLook(gf, solid, a = 1) {
  for (const p of golferParts(gf)) { p.o.material = solid ? p.solid : p.fade; p.o.castShadow = solid; }
  if (!solid) for (const m of gf.fades.values()) m.opacity = a;
}
function setGolferAlpha(gf, a) {
  if (Math.abs((gf.alpha ?? 1) - a) < 0.005) return;
  gf.alpha = a;
  setGolferLook(gf, a > 0.995, a);
}
function disposeGolfer(gf) {
  if (gf.parts) setGolferLook(gf, true);
  scene.remove(gf.group); disposeTree(gf.group);
  for (const m of gf.fades?.values() || []) m.dispose();
}

/**
 * Compile every shader this hole will use *now*, while the hole intro is on screen, so nothing compiles
 * in the middle of a turn: golfers (solid and faded), balls, markers, aim guides, trail, impact rings,
 * particles and the close-up depth of field.
 */
let warming = false, warmAgain = false, warmDone = [];
/** Make everything a turn can show visible and un-culled, run fn, then put it all back. */
function withEverything(fn) {
  const shown = [];
  const show = (o) => { if (o && !o.visible) { o.visible = true; shown.push(o); } };
  for (const r of G.roster) { show(r.golfer.group); show(r.ball); show(r.marker); }
  show(aimLine); show(aimRing); show(trail); show(greenGrid);
  const rm = ringPool.pop() || new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 8), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  rm.visible = true; scene.add(rm);
  const fxN = fxMesh.count; fxMesh.count = Math.max(1, fxN);
  // regardless of where the intro camera / shadow frustum points, so objects that are off-screen right
  // now (other golfers, the impact ring, far props) still get their programs built
  const culled = [];
  scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
  try { fn(); } catch (e) { console.warn('warm-up', e); }
  for (const o of culled) o.frustumCulled = true;
  fxMesh.count = fxN;
  scene.remove(rm); ringPool.push(rm);
  for (const o of shown) o.visible = false;
}
/** Both golfer looks (solid and faded while swinging) get compiled. */
function bothLooks(fn) {
  fn();
  if (!G.roster.length) return;                // no golfers (the lobby): one look is all there is
  for (const r of G.roster) setGolferLook(r.golfer, false, 0.3);
  fn();
  for (const r of G.roster) setGolferLook(r.golfer, (r.golfer.alpha ?? 1) > 0.995, r.golfer.alpha ?? 1);
}
/** ready(): called once the shaders are ready and the screen draws again. */
function warmUp(ready) {
  if (ready) warmDone.push(ready);
  if (warming) { warmAgain = true; return; }
  warming = true;                              // frame() holds the last picture until the shaders are ready
  // 1) start compiling every program on the GPU driver's own threads (KHR_parallel_shader_compile):
  //    the page keeps running instead of freezing for a second or two on the first frame.
  const pending = [];
  withEverything(() => bothLooks(() => pending.push(compileAsync(scene, camera))));
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    if (warmAgain) { warmAgain = warming = false; warmUp(); return; }   // the scene changed meanwhile: warm what's there now
    // 2) one real render into a single screen pixel: the shadow-map depth variants, which compile()
    //    doesn't build; everything else is ready by now, so this is quick.
    withEverything(() => {
      renderer.setScissor(0, 0, 1, 1); renderer.setScissorTest(true);
      bothLooks(() => { renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); });
    });
    renderer.setScissorTest(false);
    warming = false;
    const cbs = warmDone; warmDone = [];
    for (const f of cbs) f();
  };
  Promise.all(pending).then(finish, finish);
  setTimeout(finish, 5000);                    // never hold the screen for long, whatever happens
}

/** Place a golfer addressing a ball at `pos` aiming along `aim`. */
function placeGolfer(gf, pos, aim, putter, club = CLUBS[G.clubIdx]) {
  setClubLook(gf, club);
  const d = dirOf(aim);
  const f = v3(-d.z, 0, d.x);               // facing the ball, target on the golfer's left
  const stand = 0.75;                       // = club head reach in makeGolfer (pivot z 0.15 + head z 0.6), so the club meets the ball
  const back = 0.17;                        // and a step back along the line: the club head rests just behind the ball, not in it
  const gx = pos.x - f.x * stand - d.x * back, gz = pos.z - f.z * stand - d.z * back;
  gf.group.position.set(gx, Math.min(heightAt(G.hole, gx, gz), heightAt(G.hole, pos.x, pos.z)), gz);
  gf.group.rotation.y = Math.atan2(f.x, f.z);
  gf.group.visible = true;
}

function golferTo(gf, to, dur, easing = ease, onEnd = null) { gf.queue.push({ to, dur, easing, onEnd }); }
function golferReset(gf) { gf.queue = []; gf.seg = null; gf.angle = 0; gf.live = null; }
const liveActive = (gf) => gf.live != null && performance.now() - gf.liveT < 400;
function updateGolfer(gf, dt) {
  if (!gf.seg && gf.queue.length) { gf.seg = { ...gf.queue.shift(), from: gf.angle, t: 0 }; }
  const s = gf.seg;
  if (s) {
    s.t += dt;
    const u = Math.min(1, s.t / s.dur);
    gf.angle = s.from + (s.to - s.from) * s.easing(u);
    if (u >= 1) { gf.seg = null; s.onEnd?.(); }
  } else if (liveActive(gf)) {
    // follow the phone's live club angle, led a little along its current motion to hide the
    // network + sensor delay; the lead fades out if poses stop arriving (club held still)
    const age = performance.now() - gf.liveT;
    const lead = age < 80 ? Math.max(-0.3, Math.min(0.3, (gf.liveV || 0) * 0.04)) * (1 - age / 80) : 0;
    const target = Math.max(-2.7, Math.min(0.6, gf.live + lead));
    gf.angle += (target - gf.angle) * (1 - Math.exp(-60 * dt));
  }
  gf.swing.rotation.z = gf.angle;
  gf.upper.rotation.y = -gf.angle * 0.22;
}

function makeBall(color) {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), mat(0xffffff, { roughness: 0.35 }));
  ball.castShadow = true;
  const marker = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.7, 12).rotateX(Math.PI), mat(color, { emissive: color, emissiveIntensity: 0.35 }));
  scene.add(ball, marker);
  return { ball, marker };
}

// Trail for the ball in flight.
const TRAIL_N = 400;
const trailGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }));
trail.frustumCulled = false;
scene.add(trail);
let trailCount = 0;
function trailReset() { trailCount = 0; trailGeo.setDrawRange(0, 0); }
function trailPush(p) {
  if (trailCount >= TRAIL_N) return;
  trailGeo.attributes.position.setXYZ(trailCount++, p.x, p.y + 0.05, p.z);
  trailGeo.attributes.position.needsUpdate = true;
  trailGeo.setDrawRange(0, trailCount);
}

// Aim guide.
const aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v3(), v3()]),
  new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: 0.85 }));
const aimRing = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.3, 40).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
scene.add(aimLine, aimRing);
aimLine.visible = aimRing.visible = false;

// =====================================================================  audio
let actx = null;
function unlockAudio() {
  if (!actx) { actx = new AudioContext(); bus(); prepareSounds(); }
  if (actx.state === 'suspended') actx.resume();
  $('soundHint').style.display = 'none';
}
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', unlockAudio);
// A game screen nobody can see (a background tab, a minimised window) stays silent: an old tab left open
// in another room can't be mistaken for this one. Sound comes back as soon as it's in front again.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) keepAwake();
  if (!actx) return;
  if (document.hidden) actx.suspend(); else actx.resume();
});
// keep a tablet / TV used as the big screen from dimming or sleeping mid-game
let screenLock = null;
function keepAwake() {
  if (document.hidden || screenLock || !navigator.wakeLock) return;
  navigator.wakeLock.request('screen').then((l) => { screenLock = l; l.addEventListener('release', () => { screenLock = null; }); }).catch(() => {});
}
keepAwake();
// Every sound goes through one gentle limiter, so a strike landing on the swoosh (or a pile-up of
// effects) is held just under full scale instead of clipping. The trim in front cancels the
// limiter's automatic make-up gain: anything quieter comes out exactly as loud as before. It is made
// with the audio context: a fresh limiter swallows the first ~0.1 s it hears, so it settles in silence.
let sfxBus = null;
function bus() {
  if (sfxBus) return sfxBus;
  const lim = actx.createDynamicsCompressor();
  lim.threshold.value = -3; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
  lim.connect(actx.destination);
  sfxBus = actx.createGain(); sfxBus.gain.value = 0.87;
  sfxBus.connect(lim);
  return sfxBus;
}
function tone(freq, dur, type = 'sine', vol = 0.25, delay = 0) {
  if (!actx || actx.state !== 'running') return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(bus()); o.start(t); o.stop(t + dur);
}
// a fading noise burst of each length is made once and played again (no new buffer on every bounce)
const noiseBufs = new Map();
function noise(dur, filterFreq, vol = 0.3, type = 'lowpass', delay = 0) {
  if (!actx || actx.state !== 'running') return;
  let buf = noiseBufs.get(dur);
  if (!buf) {
    const len = Math.floor(actx.sampleRate * dur);
    buf = actx.createBuffer(1, len, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    noiseBufs.set(dur, buf);
  }
  const src = actx.createBufferSource(); src.buffer = buf;
  const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
  const g = actx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(bus()); src.start(actx.currentTime + delay);
}
/**
 * The club cutting the air: two bands of noise - a low "whoo" of the air pushed aside and a bright
 * "sh" off the shaft and head - plus a faint whistle, all climbing in pitch as the club speeds up.
 * The club is fastest just past the ball, so the swoosh peaks a moment after contact and carries on
 * through the follow-through: it is heard on both sides of the strike instead of hiding under it.
 * Faster swings are louder and higher. tp: seconds from start to contact; tail: the follow-through.
 */
function whoosh(delay, power, putter = false, tp = 0.3, tail = 0.34) {
  if (putter || !actx || actx.state !== 'running') return;   // a putting stroke is silent until the tock
  const t = actx.currentTime + Math.max(0, delay), p = Math.min(1.1, Math.max(0.05, power));
  const top = t + Math.max(0.02, tp) + 0.03, end = top + tail;
  const f1 = 900 + 2100 * p;
  // band-passed noise is much quieter than its gain suggests: these levels put the whoosh on par with the impact
  const peak = 0.5 + 0.9 * p ** 1.3;
  const out = actx.createGain();
  out.gain.setValueAtTime(peak * 0.06, t);                 // faint at the top of the downswing...
  out.gain.exponentialRampToValueAtTime(peak * 0.4, t + (top - t) * 0.7);
  out.gain.exponentialRampToValueAtTime(peak, top);        // ...loudest just past the ball...
  out.gain.exponentialRampToValueAtTime(peak * 0.3, top + tail * 0.4);
  out.gain.exponentialRampToValueAtTime(0.0001, end);      // ...and gone as the club wraps round
  out.connect(bus());
  const src = actx.createBufferSource(); src.buffer = whiteNoise(); src.loop = true;
  const hi = actx.createBiquadFilter(); hi.type = 'bandpass'; hi.Q.value = 1.5;
  hi.frequency.setValueAtTime(350, t); hi.frequency.exponentialRampToValueAtTime(f1, top);
  hi.frequency.exponentialRampToValueAtTime(f1 * 0.5, end);
  const lo = actx.createBiquadFilter(); lo.type = 'bandpass'; lo.Q.value = 1;
  lo.frequency.setValueAtTime(150, t); lo.frequency.exponentialRampToValueAtTime(300 + 260 * p, top);
  lo.frequency.exponentialRampToValueAtTime(160, end);
  const lg = actx.createGain(); lg.gain.value = 0.9;
  src.connect(hi).connect(out); src.connect(lo).connect(lg).connect(out);
  src.start(t, Math.random() * 1.5); src.stop(end + 0.02);
  const o = actx.createOscillator(), og = actx.createGain();   // the shaft "sings": a thin tone gliding with the noise
  o.type = 'sine'; o.frequency.setValueAtTime(525, t); o.frequency.exponentialRampToValueAtTime(f1 * 1.2, top);
  o.frequency.exponentialRampToValueAtTime(f1 * 0.6, end);
  og.gain.value = 0.045;
  o.connect(og).connect(out); o.start(t); o.stop(end + 0.02);
}
/** Two seconds of white noise, made once: the whoosh plays a random stretch of it. */
let whiteBuf = null;
function whiteNoise() {
  if (whiteBuf) return whiteBuf;
  const len = actx.sampleRate * 2;
  whiteBuf = actx.createBuffer(1, len, actx.sampleRate);
  const d = whiteBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return whiteBuf;
}
/**
 * The strike itself, by club: modal synthesis (a contact click, the head's ringing modes, the body thump),
 * rendered once per kind and replayed with the power deciding loudness and brightness.
 *  - wood (driver, 3 wood): a big hollow titanium head - a bright "ting" with a ringing tail
 *  - iron: a solid forged blade compressing the ball - a short, dense "click"
 *  - wedge: like an iron but softer and duller (more loft, slower head)
 */
const STRIKES = {
  wood:  { len: 0.42, click: [0.9, 0.0012], thump: [118, 0.55, 0.045],
           modes: [[1720, 0.34, 0.085], [2480, 0.26, 0.07], [3290, 0.2, 0.055], [4630, 0.13, 0.04], [6350, 0.08, 0.028], [8100, 0.04, 0.02]] },
  iron:  { len: 0.18, click: [1, 0.0007], thump: [205, 0.5, 0.022],
           modes: [[2650, 0.2, 0.02], [3900, 0.15, 0.014], [5400, 0.1, 0.01], [1480, 0.12, 0.016]] },
  wedge: { len: 0.16, click: [0.8, 0.0009], thump: [180, 0.45, 0.02],
           modes: [[2200, 0.13, 0.014], [3300, 0.09, 0.01], [1250, 0.1, 0.013]] },
};
const strikeBufs = {};
function strikeBuffer(kind) {
  if (strikeBufs[kind]) return strikeBufs[kind];
  const P = STRIKES[kind], sr = actx.sampleRate, len = Math.floor(sr * P.len);
  const buf = actx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  for (const [f, a, tau] of P.modes) {                       // the head ringing: damped sines, slightly detuned pairs
    const w = 2 * Math.PI * f / sr, w2 = w * 1.004, k = Math.exp(-1 / (tau * sr));
    for (let i = 0, e = a; i < len && e > 1e-5; i++, e *= k) d[i] += e * (Math.sin(w * i) + 0.5 * Math.sin(w2 * i + 1)) / 1.5;
  }
  const [tf, ta, tt] = P.thump, tk = Math.exp(-1 / (tt * sr));   // the body: a low thump that drops in pitch
  for (let i = 0, ph = 0, e = ta; i < len && e > 1e-5; i++, e *= tk) {
    ph += 2 * Math.PI * tf * (1 + 0.6 * Math.exp(-i / (sr * 0.006))) / sr;
    d[i] += e * Math.sin(ph);
  }
  const [ca, ct] = P.click, cl = Math.floor(sr * ct * 6);    // the contact: a sharp, bright click
  for (let i = 0, prev = 0; i < cl; i++) { const n = Math.random() * 2 - 1; d[i] += ca * (n - prev) * Math.exp(-i / (sr * ct)); prev = n; }
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
  for (let i = 0; i < len; i++) d[i] *= 0.9 / peak;
  return (strikeBufs[kind] = buf);
}
function strike(kind, p) {
  const src = actx.createBufferSource(); src.buffer = strikeBuffer(kind);
  src.playbackRate.value = 0.97 + Math.random() * 0.06;      // no two shots quite the same
  const f = actx.createBiquadFilter(); f.type = 'lowpass';
  f.frequency.value = 1800 + 14000 * p * p;                  // a soft swing is duller as well as quieter
  const g = actx.createGain(); g.gain.value = 0.25 + 0.75 * p;
  src.connect(f).connect(g).connect(bus()); src.start();
}
/** Impact: what the club is made of and what's under the ball both change the sound. */
function impactSound(club, power, surf) {
  if (!actx || actx.state !== 'running') return;
  const p = Math.min(1.1, Math.max(0.05, power)) * 0.8;
  if (club.putter) {                                     // a soft "tock"
    tone(1150, 0.05, 'sine', 0.1 + 0.18 * p); tone(620, 0.06, 'triangle', 0.06 + 0.1 * p);
    return;
  }
  const wood = club.id === 'driver' || club.id === '3w';
  strike(wood ? 'wood' : club.id === 'pw' || club.id === 'sw' ? 'wedge' : 'iron', p);
  if (surf === 'sand') noise(0.45, 1600, 0.3 + 0.3 * p, 'lowpass', 0.01);            // splash of sand
  else if (!wood && ['fairway', 'rough', 'fringe', 'ob'].includes(surf)) noise(0.16, 650, 0.18 + 0.25 * p, 'lowpass', 0.015);  // divot
  else if (surf === 'rough' || surf === 'waste') noise(0.2, 900, 0.15 + 0.2 * p, 'lowpass', 0.01);                          // grass/dirt tearing
}
/**
 * Holed: the ball drops onto the bottom of the cup - a hollow knock on the plastic liner over a soft
 * thud of the ground beneath - and bounces to rest, each rebound lower, so quicker and quieter.
 * Flown straight in, it rings off the flagstick first. Rendered once per kind, like the strikes.
 */
const cupBufs = {};
function cupBuffer(dunk) {
  if (cupBufs[dunk]) return cupBufs[dunk];
  const sr = actx.sampleRate, len = Math.floor(sr * 1.0);
  const buf = actx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  const ring = (i0, modes, a) => {                         // damped sines from sample i0
    for (const [f, m, tau] of modes) {
      const w = 2 * Math.PI * f / sr, k = Math.exp(-1 / (tau * sr));
      for (let i = i0, e = a * m; i < len && e > 1e-5; i++, e *= k) d[i] += e * Math.sin(w * (i - i0));
    }
  };
  const LINER = [[610, 0.8, 0.02], [1290, 0.55, 0.013], [2180, 0.35, 0.009], [3350, 0.2, 0.006], [170, 0.6, 0.03]];
  let t = 0;
  if (dunk) { ring(0, [[2870, 0.45, 0.12], [4190, 0.3, 0.09], [6350, 0.15, 0.06]], 1); t = 0.05; }   // tink off the pin
  // a 10 cm drop, then each bounce about 60 % as long and 55 % as loud as the one before
  for (let k = 0, gap = 0.16, a = 1; k < 7; k++, t += gap, gap *= 0.62, a *= 0.55) {
    const i0 = Math.floor(t * sr);
    ring(i0, LINER, a);
    for (let i = 0, prev = 0; i < sr * 0.004 && i0 + i < len; i++) {   // the click of contact
      const n = Math.random() * 2 - 1; d[i0 + i] += a * 0.6 * (n - prev) * Math.exp(-i / (sr * 0.0007)); prev = n;
    }
  }
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
  for (let i = 0; i < len; i++) d[i] *= 0.9 / peak;
  return (cupBufs[dunk] = buf);
}
/** Render the synthesised sounds ahead, one per idle moment once there is an audio context: the first
 *  strike with each kind of club and the first ball in the cup would otherwise work theirs out (10-15 ms)
 *  in the very frame they are heard in. */
function prepareSounds() {
  const jobs = [whiteNoise, () => strikeBuffer('iron'), () => strikeBuffer('wood'), () => strikeBuffer('wedge'),
    () => cupBuffer(false), () => cupBuffer(true)];
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 50));
  const next = () => { const f = jobs.shift(); if (f) { f(); idle(next, { timeout: 2000 }); } };
  idle(next, { timeout: 2000 });
}
/** v: the ball's speed going in (m/s); dunk: flown in without touching the green. Then a little chime. */
function cupSound(v = 1, dunk = false) {
  if (!actx || actx.state !== 'running') return;
  const src = actx.createBufferSource(); src.buffer = cupBuffer(!!dunk);
  src.playbackRate.value = 0.97 + Math.random() * 0.06;
  const g = actx.createGain(); g.gain.value = 0.6 + 0.4 * Math.min(1, v / 3);
  src.connect(g).connect(bus());
  src.start(actx.currentTime + (dunk ? 0 : 0.12));          // a rolling ball first falls to the bottom
  tone(660, 0.25, 'sine', 0.13, 0.55); tone(880, 0.35, 'sine', 0.13, 0.7);
}
const sfx = {
  bounce: () => tone(300, 0.05, 'sine', 0.12),
  tree: () => { noise(0.3, 1200, 0.35); tone(180, 0.1, 'square', 0.08); },   // off a branch or a trunk
  leaves: () => noise(0.35, 2600, 0.3, 'bandpass'),                         // brushing through a canopy
  thud: () => { noise(0.12, 600, 0.45); tone(120, 0.12, 'sine', 0.3); },
  splash: () => noise(0.7, 700, 0.5),
  cup: (v, dunk) => cupSound(v, dunk),
  cheer: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.15, i * 0.12)),
  turn: () => tone(700, 0.12, 'sine', 0.12),
};


// =====================================================================  effects
// Impact rings, particles (turf, sand, water, lava, ice), slow motion and floating distance tags.
const FX_MAX = 500;
const fxMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }), FX_MAX);
fxMesh.frustumCulled = false;
{ const c = new THREE.Color(); for (let i = 0; i < FX_MAX; i++) fxMesh.setColorAt(i, c); }
fxMesh.count = 0;
scene.add(fxMesh);
const fx = { parts: [], rings: [], tags: [], slow: 0 };
const fxM = new THREE.Matrix4(), fxQ = new THREE.Quaternion(), fxC = new THREE.Color();

/** Spray `n` particles from `pos`: colour [r,g,b] (0-255, jittered), speed, upward bias, size, life (s). */
function spray(pos, n, { color, speed = 4, up = 1, size = 0.06, life = 0.9, grav = 9.8, drag = 1.5, spread = 1, dir = null } = {}) {
  for (let i = 0; i < n && fx.parts.length < FX_MAX; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.35 + Math.random() * 0.65);
    let vx = Math.cos(a) * s * spread, vz = Math.sin(a) * s * spread;
    if (dir) { vx += dir.x * speed * 0.6; vz += dir.z * speed * 0.6; }
    const j = 0.85 + Math.random() * 0.3;
    fx.parts.push({
      p: v3(pos.x, pos.y + 0.03, pos.z), v: v3(vx, s * up * (0.6 + Math.random() * 0.8), vz),
      c: [Math.min(255, color[0] * j), Math.min(255, color[1] * j), Math.min(255, color[2] * j)],
      size: size * 2.2 * (0.6 + Math.random() * 0.8), life: life * (0.6 + Math.random() * 0.6), t: 0, grav, drag,
    });
  }
}

/** Expanding flat ring on the ground (impact flash, water ripple). */
const ringGeos = new Map(), ringPool = [];
function ring(pos, { color = 0xffffff, from = 0.2, to = 3, dur = 0.45, opacity = 0.9, width = 0.18 } = {}) {
  if (!ringGeos.has(width)) ringGeos.set(width, new THREE.RingGeometry(1 - width, 1, 48).rotateX(-Math.PI / 2));
  const m = ringPool.pop() || new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  m.geometry = ringGeos.get(width);
  m.material.color.set(color); m.material.opacity = opacity;
  m.position.set(pos.x, pos.y + 0.04, pos.z);
  m.scale.set(from, 1, from);
  m.visible = true;
  scene.add(m);
  fx.rings.push({ m, from, to, dur, opacity, t: 0 });
}

/** Floating text that sits above a world point (e.g. carry distance). */
function worldTag(pos, text, { color = '#fff', size = 40, dur = 2.6, rise = 4 } = {}) {
  const el = document.createElement('div');
  el.className = 'fxTag'; el.textContent = tl(text);
  el.style.color = color; el.style.fontSize = size + 'px';
  document.body.append(el);
  fx.tags.push({ el, p: v3(pos.x, pos.y + 1.5, pos.z), dur, rise, t: 0 });
}

/** Ground effect for a ball arriving on surface `s` (landing / splash). k = strength 0..1. */
function groundBurst(pos, s, k = 1, dir = null) {
  const h = G.hole;
  if (s === 'water') {
    const choco = themeOf(h).liquid?.opacity === 1;
    spray(pos, 26 * k + 8, { color: choco ? [120, 68, 40] : [215, 235, 255], speed: 3.5, up: 1.8, size: 0.07, life: 1.0, spread: 0.5 });
    ring(pos, { color: choco ? 0xc89870 : 0xe8f6ff, to: 2.6, dur: 0.9, opacity: 0.8, width: 0.12 });
    ring(pos, { color: choco ? 0xc89870 : 0xe8f6ff, from: 0.1, to: 1.5, dur: 0.7, opacity: 0.6, width: 0.15 });
  } else if (s === 'lava') {
    spray(pos, 30 * k + 10, { color: [255, 130, 40], speed: 4, up: 2, size: 0.08, life: 1.1, spread: 0.6 });
    spray(pos, 12, { color: [70, 60, 60], speed: 1.2, up: 2.5, size: 0.35, life: 1.8, grav: -1.5, drag: 1 });  // smoke
    ring(pos, { color: 0xffb060, to: 2.2, dur: 0.6, opacity: 0.9 });
  } else if (s === 'sand' || s === 'waste') {
    spray(pos, 34 * k + 6, { color: surfaceColor(h, s), speed: 2.6, up: 1.4, size: 0.09, life: 1.1, drag: 2.5, dir });
    spray(pos, 6 * k + 2, { color: surfaceColor(h, s), speed: 0.8, up: 1, size: 0.3, life: 1.3, grav: 0.5, drag: 1.5 });  // dust puff
  } else if (s === 'ice') {
    spray(pos, 18 * k + 4, { color: [235, 248, 255], speed: 3, up: 0.8, size: 0.05, life: 0.7, dir });
    ring(pos, { color: 0xffffff, to: 1.4, dur: 0.35, opacity: 0.7 });
  } else {
    const c = surfaceColor(h, s === 'ob' ? 'rough' : s);
    spray(pos, 16 * k + 4, { color: [c[0] * 0.8, c[1] * 0.85, c[2] * 0.7], speed: 2.8, up: 1.2, size: 0.05, life: 0.8, dir });
    if (k > 0.5) spray(pos, 4, { color: [110, 80, 50], speed: 2, up: 1.4, size: 0.06, life: 0.8, dir });       // a bit of soil
  }
}

/** Strike effects: flash ring + divot spray and (for big hits) a moment of slow motion. */
function impactFx(pos, power, putter) {
  const s = surfaceAt(G.hole, pos.x, pos.z);
  if (putter) { ring(pos, { to: 0.8, dur: 0.3, opacity: 0.6 }); return; }
  ring(pos, { to: 2 + power * 3, dur: 0.4, opacity: 0.95, width: 0.14 });
  ring(pos, { color: 0xfff2b0, from: 0.1, to: 1 + power * 1.5, dur: 0.3, opacity: 0.8, width: 0.3 });
  groundBurst(pos, s, Math.min(1, power), dirOf(G.aim));
  if (power >= 0.92) fx.slow = 0.75;            // full swing: slow-mo as the ball leaves
}

/** Time scale for the game world (slow motion right after a big strike). */
function timeScale(dt) {
  if (drama.on) return 0.5;
  if (fx.slow <= 0) return 1;
  fx.slow = Math.max(0, fx.slow - dt);
  return fx.slow > 0.25 ? 0.3 : 0.3 + 0.7 * (1 - fx.slow / 0.25);
}

const _tagV = new THREE.Vector3();
function updateFx(dt) {
  let n = 0;
  for (let i = fx.parts.length - 1; i >= 0; i--) {
    const q = fx.parts[i];
    q.t += dt;
    if (q.t >= q.life) { fx.parts.splice(i, 1); continue; }
    q.v.y -= q.grav * dt;
    q.v.multiplyScalar(Math.exp(-q.drag * dt));
    q.p.addScaledVector(q.v, dt);
    const gy = heightAt(G.hole, q.p.x, q.p.z, true);
    if (q.p.y < gy) { q.p.y = gy; q.v.set(q.v.x * 0.3, 0, q.v.z * 0.3); }
  }
  for (const q of fx.parts) {
    const k = q.size * (1 - (q.t / q.life) ** 2);
    fxM.compose(q.p, fxQ, _tagV.set(k, k, k));
    fxMesh.setMatrixAt(n, fxM);
    fxMesh.setColorAt(n++, fxC.setRGB(q.c[0] / 255, q.c[1] / 255, q.c[2] / 255, THREE.SRGBColorSpace));
  }
  fxMesh.count = n;
  if (n) { fxMesh.instanceMatrix.needsUpdate = true; fxMesh.instanceColor.needsUpdate = true; }

  for (let i = fx.rings.length - 1; i >= 0; i--) {
    const r = fx.rings[i];
    r.t += dt;
    const u = Math.min(1, r.t / r.dur), e = 1 - (1 - u) ** 3;
    const sc = r.from + (r.to - r.from) * e;
    r.m.scale.set(sc, 1, sc);
    r.m.material.opacity = r.opacity * (1 - u);
    if (u >= 1) { scene.remove(r.m); ringPool.push(r.m); fx.rings.splice(i, 1); }
  }
}
// Tags run on real time (not slowed).
function updateTags(dt) {
  for (let i = fx.tags.length - 1; i >= 0; i--) {
    const tg = fx.tags[i];
    tg.t += dt;
    const u = tg.t / tg.dur;
    if (u >= 1) { tg.el.remove(); fx.tags.splice(i, 1); continue; }
    _tagV.copy(tg.p); _tagV.y += tg.rise * (1 - (1 - u) ** 2);
    _tagV.project(camera);
    const vis = _tagV.z < 1;
    tg.el.style.display = vis ? 'block' : 'none';
    tg.el.style.left = ((_tagV.x + 1) / 2 * innerWidth) + 'px';
    tg.el.style.top = ((1 - _tagV.y) / 2 * innerHeight) + 'px';
    tg.el.style.opacity = String(u < 0.12 ? u / 0.12 : u > 0.7 ? (1 - u) / 0.3 : 1);
    tg.el.style.transform = `translate(-50%, -100%) scale(${u < 0.12 ? 0.6 + 0.4 * u / 0.12 : 1})`;
  }
}
function clearFx() {
  for (const tg of fx.tags) tg.el.remove();
  for (const r of fx.rings) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); }
  fx.parts.length = fx.rings.length = fx.tags.length = 0; fx.slow = 0; fxMesh.count = 0;
}


// =====================================================================  wind particles
// Seeds / leaves / snow / petals / dust / embers drifting with the wind: their speed and direction *are* the wind.
const WIND_FX = {
  meadow:  { n: 650, colors: [[255, 255, 255], [248, 246, 232]], size: 0.22, fall: 0.12, flutter: 0.5 },           // dandelion seeds
  desert:  { n: 750, colors: [[230, 206, 160], [214, 186, 136]], size: 0.13, fall: 0.05, flutter: 0.35 },          // dust
  autumn:  { n: 520, colors: [[232, 122, 40], [204, 72, 30], [236, 182, 52], [170, 92, 40]], size: 0.34, fall: 0.55, flutter: 1.2 }, // leaves
  alpine:  { n: 650, colors: [[255, 255, 255]], size: 0.18, fall: 0.45, flutter: 0.5 },
  links:   { n: 650, colors: [[244, 244, 232], [222, 226, 200]], size: 0.17, fall: 0.08, flutter: 0.5 },
  winter:  { n: 950, colors: [[255, 255, 255], [236, 246, 255]], size: 0.2, fall: 0.75, flutter: 0.6 },            // snow
  volcano: { n: 600, colors: [[255, 160, 60], [255, 104, 30], [255, 210, 100]], size: 0.15, fall: -0.35, flutter: 0.5, glow: true }, // embers
  sakura:  { n: 620, colors: [[255, 192, 216], [250, 172, 202], [255, 222, 234]], size: 0.28, fall: 0.32, flutter: 1.0 }, // petals
  candy:   { n: 800, colors: [[255, 80, 120], [255, 210, 60], [90, 190, 255], [120, 230, 120], [255, 255, 255], [200, 120, 255]], size: 0.15, fall: 0.4, flutter: 0.35 }, // sprinkles
  maya:    { n: 130, colors: [[60, 140, 255], [255, 200, 40], [255, 120, 40], [120, 255, 200]], size: 0.3, fall: 0, flutter: 1.5 },  // butterflies
};
const WIND_R = 40, WIND_H = 14;
const windTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const windFx = { pts: null, data: null, cfg: null };
function buildWindFx(h) {
  if (windFx.pts) { scene.remove(windFx.pts); windFx.pts.geometry.dispose(); windFx.pts.material.dispose(); windFx.pts = null; }
  buildRain(); buildBolt();
  if (wetWeather()) return;                    // no seeds or petals floating about in the rain
  const cfg = WIND_FX[h.theme || 'meadow'] || WIND_FX.meadow;
  const n = cfg.n, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const data = [];
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const cc = cfg.colors[i % cfg.colors.length];
    c.setRGB(cc[0] / 255, cc[1] / 255, cc[2] / 255, THREE.SRGBColorSpace);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    data.push({ k: 0.8 + Math.random() * 0.4, ph: Math.random() * 100, hy: 0.3 + Math.random() * WIND_H, x: 0, z: 0, init: false });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: cfg.size * 3, map: windTex, vertexColors: true, transparent: true, depthWrite: false,
    sizeAttenuation: true, opacity: 0.95, blending: cfg.glow ? THREE.AdditiveBlending : THREE.NormalBlending });
  // keep every particle readable: at least 2 px far away, at most ~20 px right in front of the camera
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n  gl_PointSize = clamp(gl_PointSize, 2.0, 20.0);'); };
  windFx.pts = new THREE.Points(geo, m);
  windFx.pts.frustumCulled = false;
  windFx.data = data; windFx.cfg = cfg;
  scene.add(windFx.pts);
}
function updateWindFx(dt, now) {
  if (!windFx.pts) return;
  const { data, cfg } = windFx, h = G.hole;
  // centre the cloud a little in front of the camera so it fills the view
  const fwd = v3(camLook.x - camPos.x, 0, camLook.z - camPos.z).normalize();
  const cx = camPos.x + fwd.x * WIND_R * 0.6, cz = camPos.z + fwd.z * WIND_R * 0.6;
  const pos = windFx.pts.geometry.attributes.position.array;
  const t = now / 1000;
  for (let i = 0; i < data.length; i++) {
    const q = data[i];
    if (!q.init) { q.x = cx + (Math.random() * 2 - 1) * WIND_R; q.z = cz + (Math.random() * 2 - 1) * WIND_R; q.init = true; }
    const fl = cfg.flutter;
    q.x += (G.wind.x * q.k + Math.sin(t * 1.3 + q.ph) * fl) * dt;
    q.z += (G.wind.z * q.k + Math.cos(t * 1.1 + q.ph * 1.7) * fl) * dt;
    q.hy += (-cfg.fall * q.k + Math.sin(t * 2.1 + q.ph) * fl * 0.4) * dt;
    if (q.hy < 0.2) q.hy += WIND_H; else if (q.hy > WIND_H + 0.3) q.hy -= WIND_H;
    if (q.x - cx > WIND_R) q.x -= 2 * WIND_R; else if (cx - q.x > WIND_R) q.x += 2 * WIND_R;
    if (q.z - cz > WIND_R) q.z -= 2 * WIND_R; else if (cz - q.z > WIND_R) q.z += 2 * WIND_R;
    pos[i * 3] = q.x; pos[i * 3 + 1] = groundFast(q.x, q.z) + q.hy; pos[i * 3 + 2] = q.z;
  }
  windFx.pts.geometry.attributes.position.needsUpdate = true;
}

// Rain: short streaks falling past the camera, slanted by the wind (one draw call, ~1600 lines).
const RAIN_N = 1600, RAIN_R = 32, RAIN_H = 22, RAIN_V = 13;
const rainFx = { lines: null, drops: null };
function buildRain() {
  if (rainFx.lines) { scene.remove(rainFx.lines); rainFx.lines.geometry.dispose(); rainFx.lines.material.dispose(); rainFx.lines = null; }
  if (!wetWeather()) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_N * 6), 3));
  rainFx.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xc8d2dc, transparent: true, opacity: 0.45, depthWrite: false }));
  rainFx.lines.frustumCulled = false;
  rainFx.drops = Array.from({ length: RAIN_N }, () => ({ x: 0, z: 0, y: Math.random() * RAIN_H, k: 0.85 + Math.random() * 0.3, init: false }));
  scene.add(rainFx.lines);
}
function updateRain(dt) {
  updateBolt(dt);
  if (!rainFx.lines) return;
  const fwd = v3(camLook.x - camPos.x, 0, camLook.z - camPos.z).normalize();
  const cx = camPos.x + fwd.x * RAIN_R * 0.5, cz = camPos.z + fwd.z * RAIN_R * 0.5, base = camPos.y - RAIN_H * 0.5;
  const pos = rainFx.lines.geometry.attributes.position.array, wx = G.wind.x * 0.7, wz = G.wind.z * 0.7, len = 0.045;
  for (let i = 0; i < RAIN_N; i++) {
    const d = rainFx.drops[i];
    if (!d.init) { d.x = cx + (Math.random() * 2 - 1) * RAIN_R; d.z = cz + (Math.random() * 2 - 1) * RAIN_R; d.init = true; }
    const vy = RAIN_V * d.k;
    d.x += wx * dt; d.z += wz * dt; d.y -= vy * dt;
    if (d.y < 0) d.y += RAIN_H;
    if (d.x - cx > RAIN_R) d.x -= 2 * RAIN_R; else if (cx - d.x > RAIN_R) d.x += 2 * RAIN_R;
    if (d.z - cz > RAIN_R) d.z -= 2 * RAIN_R; else if (cz - d.z > RAIN_R) d.z += 2 * RAIN_R;
    const y = base + d.y, j = i * 6;
    pos[j] = d.x; pos[j + 1] = y; pos[j + 2] = d.z;
    pos[j + 3] = d.x - wx * len; pos[j + 4] = y + vy * len; pos[j + 5] = d.z - wz * len;
  }
  rainFx.lines.geometry.attributes.position.needsUpdate = true;
}

// Chaos: lightning. The sky flashes now and then (each screen its own) with thunder after it; a strike on
// the player whose turn it is (mirrored to viewer screens) costs a stroke.
const STRIKE_P = 0.22, BOLT_N = 22;   // strike chance with the club as high as it goes (it falls with the square of the height)
const bolt = { line: null, until: 0, flash: 0, next: 0, shake: 0 };
function buildBolt() {
  if (bolt.line) { scene.remove(bolt.line); bolt.line.geometry.dispose(); bolt.line.material.dispose(); bolt.line = null; }
  bolt.flash = 0; lightLevels();
  bolt.next = performance.now() + (G.weather === 'chaos' ? 3000 + Math.random() * 5000 : 12000 + Math.random() * 15000);
  if (G.weather !== 'chaos') return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_N * 6), 3));
  // the same kind of material as the rain streaks: drawn with the program the rain already compiled
  bolt.line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xf6f9ff, transparent: true, opacity: 1, depthWrite: false }));
  bolt.line.frustumCulled = false; bolt.line.visible = false;
  scene.add(bolt.line);
}
/** Thunder: a rolling rumble in three overlapping waves (vol 1 = overhead, less = further off). */
function thunder(delay, vol = 1) {
  noise(3.5, 110, 0.75 * vol, 'lowpass', delay);
  noise(1.2, 320, 0.35 * vol, 'lowpass', delay + 0.08);
  noise(2.4, 170, 0.45 * vol, 'lowpass', delay + 0.6 + Math.random() * 0.5);
}
// Rain on the course: a steady hiss and a lower wash, breathing slowly, with drips here and there; heavier
// in chaos. It fades in and out with the weather (and starts once sound is unlocked).
const rainSnd = { src: null, out: null, level: 0, dripAt: 0 };
function updateRainSound(now) {
  const want = !actx || actx.state !== 'running' ? -1 : G.weather === 'chaos' ? 0.26 : G.weather === 'rain' ? 0.17 : 0;
  if (want < 0 || want === rainSnd.level) { if (want > 0 && now > rainSnd.dripAt) drip(now); return; }
  rainSnd.level = want;
  if (want && !rainSnd.src) {
    const t = actx.currentTime;
    const src = actx.createBufferSource(); src.buffer = whiteNoise(); src.loop = true;
    const hiss = actx.createBiquadFilter(); hiss.type = 'bandpass'; hiss.frequency.value = 3200; hiss.Q.value = 0.5;
    const wash = actx.createBiquadFilter(); wash.type = 'lowpass'; wash.frequency.value = 700;
    const wg = actx.createGain(); wg.gain.value = 0.8;
    const out = actx.createGain(); out.gain.setValueAtTime(0.0001, t);
    const lfo = actx.createOscillator(), depth = actx.createGain();   // the shower swells and eases
    lfo.frequency.value = 0.13; depth.gain.value = 0.25; lfo.connect(depth).connect(out.gain);
    const level = actx.createGain(); level.gain.value = 1;
    src.connect(hiss).connect(out); src.connect(wash).connect(wg).connect(out); out.connect(level).connect(bus());
    src.start(t, Math.random() * 1.5); lfo.start(t);
    rainSnd.src = src; rainSnd.lfo = lfo; rainSnd.out = level; rainSnd.gain = out;
  }
  if (!rainSnd.src) return;
  const t = actx.currentTime;
  rainSnd.gain.gain.cancelScheduledValues(t);
  rainSnd.gain.gain.setTargetAtTime(Math.max(0.0001, want), t, 0.6);
  if (!want) {                                     // faded out: stop it a little later
    const { src, lfo } = rainSnd; rainSnd.src = null;
    src.stop(t + 3); lfo.stop(t + 3);
  }
}
function drip(now) {
  rainSnd.dripAt = now + 60 + Math.random() * (G.weather === 'chaos' ? 90 : 160);
  noise(0.03, 2500 + Math.random() * 3000, 0.05 + Math.random() * 0.07, 'bandpass');
}
function updateBolt(dt) {
  const now = performance.now();
  updateRainSound(now);
  if (!wetWeather()) return;
  if (now > bolt.next) {                // far-off lightning: a flash, the thunder a moment later (in rain now and then, faintly)
    const chaos = G.weather === 'chaos';
    bolt.flash = Math.max(bolt.flash, chaos ? 0.5 + Math.random() * 0.3 : 0.2);
    thunder(chaos ? 0.4 + Math.random() * 1.6 : 1.5 + Math.random() * 2, chaos ? 1 : 0.5);
    bolt.next = now + (chaos ? 5000 + Math.random() * 9000 : 20000 + Math.random() * 25000);
  }
  if (bolt.line && bolt.line.visible && now > bolt.until) bolt.line.visible = false;
  if (bolt.flash > 0) {
    bolt.flash = Math.max(0, bolt.flash - dt * 4);
    const k = 1 + 5 * bolt.flash * (0.75 + 0.25 * Math.sin(now / 23));   // flickers as it fades
    sun.intensity = (sun.userData.base ?? 2.4) * k; hemi.intensity = (hemi.userData.base ?? 1.12) * k;
    if (!bolt.flash) lightLevels();
  }
}
const wx = {
  /** A bolt straight down onto ground point (x, z). */
  strike(x, z) {
    if (bolt.line) {
      const pos = bolt.line.geometry.attributes.position.array, y0 = heightAt(G.hole, x, z);
      let px = x + (Math.random() - 0.5) * 16, pz = z + (Math.random() - 0.5) * 16, py = y0 + 90;
      for (let i = 0; i < BOLT_N; i++) {
        const f = (i + 1) / BOLT_N, j = i * 6, jag = (1 - f) * 5;
        const nx = i === BOLT_N - 1 ? x : x + (px - x) * 0.2 + (Math.random() - 0.5) * jag;
        const nz = i === BOLT_N - 1 ? z : z + (pz - z) * 0.2 + (Math.random() - 0.5) * jag, ny = y0 + 90 * (1 - f);
        pos[j] = px; pos[j + 1] = py; pos[j + 2] = pz; pos[j + 3] = nx; pos[j + 4] = ny; pos[j + 5] = nz;
        px = nx; py = ny; pz = nz;
      }
      bolt.line.geometry.attributes.position.needsUpdate = true;
      bolt.line.visible = true; bolt.until = performance.now() + 380;
    }
    bolt.flash = 1;
    noise(0.3, 2400, 0.7, 'highpass'); thunder(0.05);
  },
  /** The volcano blows (see volcanoErupts): the show, and a +1 over each ball at (x, z). */
  erupt(tags = []) {
    if (!volc) return;
    for (const b of erupt.bombs) b.m.removeFromParent();
    erupt.bombs.length = 0; erupt.on = true; erupt.t = 0;
    const geo = new THREE.IcosahedronGeometry(1, 0), m = new THREE.MeshBasicMaterial({ color: 0xff7a24, fog: false, transparent: true });
    for (let i = 0; i < 70; i++) {                // seen from a kilometre away: big ones
      const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 60;
      const p0 = v3(volc.x, volc.top, volc.z), mesh = new THREE.Mesh(geo, m);
      mesh.scale.setScalar(10 + Math.random() * 14); mesh.position.copy(p0); mesh.visible = false; mesh.renderOrder = 3;   // over the ash
      courseGroup.add(mesh);
      erupt.bombs.push({ m: mesh, p0, delay: Math.random() * 2.2, v: v3(Math.cos(a) * s, 90 + Math.random() * 70, Math.sin(a) * s) });
    }
    bolt.shake = 1.6;
    const el = $('boltFlash');
    el.classList.add('lava'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    setTimeout(() => el.classList.remove('lava'), 1000);
    noise(5, 60, 1, 'lowpass'); noise(2.5, 180, 0.7, 'lowpass', 0.15); thunder(0.5, 1); thunder(1.6, 0.6);
    for (const [x, z] of tags) worldTag({ x, y: heightAt(G.hole, x, z) + 2.5, z }, '+1', { color: '#ff7a3a', size: 72, dur: 3.2, rise: 5 });
  },
  /** A player hit: the whole screen flashes white, the camera jolts, a big +1 over them. */
  struck(x, z) {
    const el = $('boltFlash');
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    bolt.shake = 0.7;
    worldTag({ x, y: heightAt(G.hole, x, z) + 2.5, z }, '+1', { color: '#ff5a4a', size: 72, dur: 2.8, rise: 5 });
    noise(0.12, 5000, 0.5, 'highpass', 0.02);
  },
};

// =====================================================================  weather
// Picked in the lobby by the host; "random" rolls each hole (fair: everyone plays the hole in the same weather).
const WEATHERS = {
  sunny: { label: 'Sunny', sub: 'Clear skies, the usual breeze' },
  rain:  { label: 'Rain', sub: 'Wet turf: less bounce and roll, slower greens' },
  fog:   { label: 'Fog', sub: 'No aim line, and you can barely see the flag' },
  gale:  { label: 'Gale', sub: 'Strong wind that shifts between shots' },
  chaos: { label: 'Chaos', sub: 'Gale, rain and lightning: the higher you raise the club, the likelier a strike (+1 stroke)' },
};
const wetWeather = () => G.weather === 'rain' || G.weather === 'chaos';

// =====================================================================  balls
// Each player picks a ball in the lobby. Every ball gives something and costs something; the last two are
// bets on the weather: a big help when the hole's weather is theirs, a cost when it isn't. When the host
// has fixed the weather (no gamble) a winning bet pays half.
// mods: dist = distance change on full swings (not putts), curve = sidespin x, wind = wind felt x,
// wet = how much wet turf affects it (x), drag = rolling resistance x.
const BALLS = {
  standard: { label: 'Standard ball', sub: 'No tricks, no surprises', look: ['#f4f4f2', 'dimples'] },
  rocket:   { label: 'Rocket ball', sub: '+6% distance, but a miss curves 1.4 times as much', mods: { dist: 0.06, curve: 1.4 }, look: ['#ff6a3d', 'flames'] },
  gyro:     { label: 'Gyro ball', sub: 'Curves half as much, -4% distance', mods: { dist: -0.04, curve: 0.5 }, look: ['#3d8bff', 'ring'] },
  storm:    { label: 'Storm ball', sub: 'Gale or chaos: wind -60%, +8% distance. Otherwise -5% distance',
              bet: () => G.weather === 'gale' || G.weather === 'chaos', win: { wind: 0.4, dist: 0.08, curve: 0.7 }, lose: { dist: -0.05 },
              betOn: 'Weather bonus: gale, chaos', look: ['#7a6cc4', 'swirl'] },
  jungle:   { label: 'Jungle ball', sub: 'Rain or chaos: ignores wet turf, +5% distance. Otherwise -15% roll',
              bet: () => G.weather === 'rain' || G.weather === 'chaos', win: { wet: 0, dist: 0.05 }, lose: { drag: 1.18 },
              betOn: 'Weather bonus: rain, chaos', look: ['#3fae5a', 'drops'] },
};
/** What the ball of roster entry r does on this hole: { speed, curve, wind, wet, drag }. */
function ballMods(r) {
  const B = BALLS[r?.ballKind] || BALLS.standard;
  const m = { dist: 0, curve: 1, wind: 1, wet: 1, drag: 1, ...B.mods };
  if (B.bet) {
    if (B.bet()) {
      const k = WEATHERS[G.weatherPick] ? 0.5 : 1;            // a fixed forecast pays half
      const w = B.win;
      m.dist = (w.dist ?? 0) * k; m.curve = 1 + ((w.curve ?? 1) - 1) * k; m.wind = 1 + ((w.wind ?? 1) - 1) * k;
      m.wet = 1 + ((w.wet ?? 1) - 1) * k;
    } else Object.assign(m, B.lose);
  }
  return { speed: 1 + m.dist * 1.1, curve: m.curve, wind: m.wind, wet: (wetWeather() ? 1 : 0) * m.wet, drag: m.drag };
}
// The lobby line-up's bars (0..5): [always, with the weather bet won] - the second part shows striped.
const BALL_STATS = {
  standard: { dist: [3], ctrl: [3], wind: [3], wet: [3] },
  rocket:   { dist: [4.5], ctrl: [1.5], wind: [3], wet: [3] },
  gyro:     { dist: [2], ctrl: [5], wind: [3], wet: [3] },
  storm:    { dist: [2, 4.5], ctrl: [3, 4], wind: [3, 5], wet: [3] },
  jungle:   { dist: [3, 4], ctrl: [3], wind: [3], wet: [2, 5] },
};
const STAT_NAMES = { dist: 'Distance', ctrl: 'Control', wind: 'Wind resist', wet: 'Wet turf' };
/** A ball's picture for the line-up (drawn once per kind): its colour, its pattern, a shine. */
const ballPics = new Map();
function ballPic(kind) {
  if (ballPics.has(kind)) return ballPics.get(kind);
  const S = 96, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = S / 2 - 3, [col, pat] = (BALLS[kind] || BALLS.standard).look;
  g.save(); g.beginPath(); g.arc(S / 2, S / 2, R, 0, Math.PI * 2); g.clip();
  g.fillStyle = col; g.fillRect(0, 0, S, S);
  g.lineCap = 'round';
  if (pat === 'dimples') {
    g.fillStyle = 'rgba(0,0,0,.08)';
    for (let y = 8; y < S; y += 11) for (let x = 8 + (y % 22 ? 5 : 0); x < S; x += 11) { g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill(); }
  } else if (pat === 'flames') {
    g.strokeStyle = '#ffd23d'; g.lineWidth = 9;
    for (const o of [-22, 6, 34]) { g.beginPath(); g.moveTo(o, S + 4); g.quadraticCurveTo(o + 30, S / 2, o + 56, -4); g.stroke(); }
  } else if (pat === 'ring') {
    g.fillStyle = '#fff'; g.fillRect(0, S / 2 - 9, S, 18);
    g.fillStyle = '#1d4fa8'; g.fillRect(0, S / 2 - 2, S, 4);
  } else if (pat === 'swirl') {
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 6;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(S / 2, S / 2, 12 + i * 13, i * 2.1, i * 2.1 + 3.6); g.stroke(); }
  } else if (pat === 'drops') {
    g.fillStyle = '#1f6e35';
    for (const [x, y] of [[26, 30], [60, 22], [44, 56], [74, 58], [22, 72], [56, 84]]) {
      g.beginPath(); g.moveTo(x, y - 10); g.quadraticCurveTo(x + 8, y + 2, x, y + 6); g.quadraticCurveTo(x - 8, y + 2, x, y - 10); g.fill();
    }
  }
  const sh = g.createRadialGradient(S * 0.36, S * 0.32, 2, S / 2, S / 2, R);   // light from the top left
  sh.addColorStop(0, 'rgba(255,255,255,.75)'); sh.addColorStop(0.3, 'rgba(255,255,255,.1)');
  sh.addColorStop(0.75, 'rgba(0,0,0,.05)'); sh.addColorStop(1, 'rgba(0,0,0,.4)');
  g.fillStyle = sh; g.fillRect(0, 0, S, S);
  g.restore();
  const url = c.toDataURL();
  ballPics.set(kind, url);
  return url;
}
/** The lobby line-up: a card per player with their ball and what it does. */
let lineupKinds = new Map();
function refreshLineup() {
  const box = $('lineup'), ps = [...G.players.values()].filter(p => p.connected);
  const half = WEATHERS[G.weatherPick] ? 0.5 : 1;            // a fixed forecast: bets pay half
  const key = ps.map(p => `${p.id}:${p.name}:${p.color}:${G.ballPick.get(p.id) || 'standard'}`).join('|') + half + I18N.lang;
  if (box.dataset.k === key) return;
  const before = lineupKinds;
  lineupKinds = new Map(ps.map(p => [p.id, G.ballPick.get(p.id) || 'standard']));
  box.dataset.k = key;
  box.innerHTML = '';
  for (const p of ps) {
    const kind = G.ballPick.get(p.id) || 'standard', B = BALLS[kind], st = BALL_STATS[kind];
    const card = document.createElement('div'); card.className = 'lu'; card.style.borderColor = p.color;
    if (before.has(p.id) && before.get(p.id) !== kind) card.classList.add('pop');   // just switched
    const img = document.createElement('img'); img.src = ballPic(kind); img.alt = '';
    const nm = document.createElement('b'); nm.textContent = p.name; nm.style.color = p.color;
    const bl = document.createElement('div'); bl.className = 'bn'; bl.textContent = tl(B.label);
    card.append(img, nm, bl);
    for (const [k, [base, win]] of Object.entries(st)) {
      const row = document.createElement('div'); row.className = 'st';
      const l = document.createElement('span'); l.textContent = tl(STAT_NAMES[k]);
      const bar = document.createElement('i'), a = document.createElement('u');
      a.style.width = `${base / 5 * 100}%`; bar.append(a);
      if (win != null) { const w = document.createElement('s'); w.style.width = `${(win - base) * half / 5 * 100}%`; bar.append(w); }
      row.append(l, bar); card.append(row);
    }
    if (B.betOn) { const bt = document.createElement('div'); bt.className = 'bet'; bt.textContent = tl(B.betOn); card.append(bt); }
    box.append(card);
  }
}
/** Set the turf for r's ball (the aim guide and the shot both use it); returns its mods. */
function useBall(r) { const m = ballMods(r); setWet(m.wet, m.drag); return m; }
const ballChoices = (id) => Object.entries(BALLS).map(([value, b], i) =>
  ({ type: 'ball', value, label: b.label, sub: b.sub, on: value === (G.ballPick.get(id) || 'standard'), head: i ? undefined : 'Your ball',
     extra: b.bet && WEATHERS[G.weatherPick] ? 'The host fixed the weather: a winning bet pays half' : undefined }));
const windyWeather = () => G.weather === 'gale' || G.weather === 'chaos';
// How likely each weather is on a random roll, by the hole's theme (%); chaos is always 5%.
const WEATHER_ODDS = {
  // each theme has a weather of its own: sunny meadows and candy, rainy maples, cherry trees and jungle,
  // fog in the mountains, the snow and the ash, wind over the desert and the coast
  meadow:  { sunny: 40, rain: 25, fog: 15, gale: 15, chaos: 5 },
  desert:  { sunny: 35, rain: 10, fog: 10, gale: 40, chaos: 5 },
  autumn:  { sunny: 20, rain: 40, fog: 20, gale: 15, chaos: 5 },
  alpine:  { sunny: 20, rain: 15, fog: 40, gale: 20, chaos: 5 },
  links:   { sunny: 15, rain: 20, fog: 15, gale: 45, chaos: 5 },
  winter:  { sunny: 20, rain: 10, fog: 35, gale: 30, chaos: 5 },
  volcano: { sunny: 15, rain: 15, fog: 40, gale: 25, chaos: 5 },
  sakura:  { sunny: 30, rain: 35, fog: 20, gale: 10, chaos: 5 },
  candy:   { sunny: 45, rain: 25, fog: 10, gale: 15, chaos: 5 },
  maya:    { sunny: 15, rain: 45, fog: 25, gale: 10, chaos: 5 },
};
const oddsOf = (h) => WEATHER_ODDS[h.theme || 'meadow'] || WEATHER_ODDS.meadow;
/** The odds line for the course picked in the lobby ('' for the mixed ones: their holes differ). */
function oddsText() {
  const C = COURSES[G.courseIdx];
  if (!C.holes || C.holes.length > 4) return '';
  return Object.entries(oddsOf(HOLES[C.holes[0]])).sort((a, b) => b[1] - a[1])            // the course's own weather first
    .map(([w, p]) => `${tl(WEATHERS[w].label)} ${p}%`).join(' · ');
}
const WEATHER_PICKS = { random: { label: 'Random weather', sub: 'Each hole brings its own weather' }, ...WEATHERS };
const wLabel = (w) => w.label;
function weatherBanner() {
  const w = WEATHERS[G.weather];
  if (w) banner(wLabel(w), w.sub, 2600);
}
/** Gale: between shots the wind swings up to ±17° and ±15% around the hole's own. */
function gust() {
  const b = G.windBase || G.wind;
  const a = Math.atan2(b.x, b.z) + (Math.random() - 0.5) * 0.6, speed = b.speed * (0.85 + Math.random() * 0.3);
  G.wind = { x: Math.sin(a) * speed, z: Math.cos(a) * speed, speed };
  if (flagGroup) flagGroup.rotation.y = a - Math.PI / 2;
}
function rollWeather() {
  if (WEATHERS[G.weatherPick]) return G.weatherPick;
  let r = Math.random() * 100;
  for (const [w, p] of Object.entries(oddsOf(G.hole))) if ((r -= p) < 0) return w;
  return 'sunny';
}
function keptPublic() {
  try { return sessionStorage.getItem('golf_public') !== '0'; } catch { return true; }
}
function keptWeather() {
  let w = 'random';
  try { w = sessionStorage.getItem('golf_weather') || w; sessionStorage.removeItem('golf_weather'); } catch {}
  return WEATHER_PICKS[w] ? w : 'random';
}
const PRAC_COURSE = COURSES.findIndex(c => c.practice);   // the range has its own room, from the start screen
const courseChoices = () => COURSES.flatMap((c, i) => c.practice ? [] :
  [{ type: 'course', value: i, label: c.name, sub: c.desc, on: i === G.courseIdx, head: i ? undefined : 'Course' }]);
const weatherChoices = () => Object.entries(WEATHER_PICKS).map(([value, w], i) =>
  ({ type: 'weather', value, label: wLabel(w), sub: value === 'random' && oddsText() || w.sub, on: value === G.weatherPick, head: i ? undefined : 'Weather' }));

// =====================================================================  shot prediction & drama
/** Run the (deterministic) physics ahead on a copy of the ball: apex, landing, where it stops, holed or
 *  not; then onDone(pr). Ten seconds of it at once (the whole flight), the rest of a long roll over the
 *  next frames, so the frame the ball leaves in doesn't also work out half a minute of rolling. */
function predictShot(ball, onDone) {
  const pr = { b: structuredClone(ball), t: 0, apexT: 0, apexY: -1e9, land: null, landT: 0, endT: 0, minCup: 1e9, minCupT: 0, done: false, onDone };
  return predictMore(pr, 1200);
}
function predictMore(pr, steps) {
  const b = pr.b, step = 1 / 120, pin = G.hole.pin;
  for (; steps > 0 && (b.state === 'air' || b.state === 'roll') && pr.t < 30; steps--) {
    const ev = stepBall(b, G.hole, G.shotWind || G.wind, step, trees), t = pr.t += step;
    if (b.state === 'air' && b.p.y > pr.apexY) { pr.apexY = b.p.y; pr.apexT = t; }
    if (ev === 'land' && !pr.land) { pr.land = { ...b.p }; pr.landT = t; }
    if (b.state !== 'air') {
      const dc = Math.hypot(b.p.x - pin[0], b.p.z - pin[1]);
      if (dc < pr.minCup) { pr.minCup = dc; pr.minCupT = t; }
    }
  }
  if (!steps) return pr;                                 // more next frame
  pr.done = true; pr.endT = pr.t; pr.stop = { ...b.p }; pr.holed = b.state === 'holed'; pr.wet = b.state === 'water';
  if (!pr.land) { pr.land = { ...b.p }; pr.landT = pr.t; }
  pr.onDone?.(pr);
  return pr;
}
const drama = { on: false, beat: null, side: 1 };
function heartbeat() { tone(58, 0.14, 'sine', 0.55); tone(52, 0.12, 'sine', 0.45, 0.2); }
function startDrama() {
  drama.on = true; drama.side = Math.random() < 0.5 ? -1 : 1;
  const b = G.ball.p;
  drama.u = v3(G.hole.pin[0] - b.x, 0, G.hole.pin[1] - b.z).normalize();   // approach direction
  heartbeat(); clearInterval(drama.beat); drama.beat = setInterval(heartbeat, 820);
}
function stopDrama() { drama.on = false; clearInterval(drama.beat); drama.beat = null; }

// =====================================================================  networking
let ws = null, replaced = false;
// =====================================================================  rooms, modes and remote viewers
// Local: one big screen, everyone scans its QR code. Online: the same game in a numbered room; friends
// elsewhere open /watch?room=N (or type N on the start screen) and see it on their own screen. The display
// stays the only game engine: it sends viewers a snapshot at every state change, forwards the current
// player's live inputs, and sends each shot so viewers fly the ball with the same (deterministic) physics.
const QS = new URLSearchParams(location.search);
const WATCH = location.pathname === '/watch';
const cleanRoom = (s) => String(s || '').replace(/[^0-9a-z]/gi, '').slice(0, 8).toUpperCase();
let ROOM = cleanRoom(QS.get('room'));
// online: a room for a round (played here, from anywhere, or both); practice: the range, single player; watch: a viewer
let MODE = WATCH ? 'watch' : QS.get('mode') === 'practice' ? 'practice' : 'online';
let viewerIds = [];              // viewer screens in this room (server ids)
let fxLocal = 0;                 // > 0 while running effects that viewers produce themselves (ball flight)
let pendingSync = null, pendingAt = 0;
let viewerJoined = false;        // a viewer that was in the room keeps retrying (e.g. the server restarted)

// Direct links (WebRTC) to each phone and viewer screen; the server WebSocket is the fallback.
const rtcHost = WATCH ? null : RTCLink.host({
  sendSignal: (to, data) => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'rtc', to, data })),
  onMessage: (key, msg) => { if (key.startsWith('p:')) onServer({ type: 'input', id: +key.slice(2), msg }); },
});
const rtcPeer = WATCH ? RTCLink.peer({
  sendSignal: (data) => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'rtc', data })),
  onMessage: (m) => onViewer(m),
}) : null;
const toViewers = (msg, quick = false) => {
  if (WATCH || !viewerIds.length) return;
  const direct = viewerIds.filter(id => rtcHost.send('v:' + id, msg, quick));
  if (direct.length < viewerIds.length && ws?.readyState === 1) ws.send(JSON.stringify({ type: 'viewers', msg, skip: direct }));
};
function mirrorFx(fn, a) { if (!fxLocal && !G.replay) toViewers({ type: 'vfx', fn, a }); }
for (const [name, obj] of [['sfx', sfx], ['wx', wx]]) {
  for (const k of Object.keys(obj)) {
    const f = obj[k];
    obj[k] = (...a) => { mirrorFx(`${name}.${k}`, a); fxLocal++; try { return f(...a); } finally { fxLocal--; } };
  }
}

function keptCourse() {
  let i = 0;
  try { i = +sessionStorage.getItem('golf_course') || 0; sessionStorage.removeItem('golf_course'); } catch {}
  return COURSES[i] ? i : 0;
}
// A deploy while this page stays open: the server's build changes, and the page reloads itself once it is
// on the start screen or in a lobby (never mid-game; the room and its players come straight back).
let build = null, staleBuild = false;
function checkBuild(b) {
  if (!b) return;
  if (build == null) build = b;
  else if (b !== build) staleBuild = true;
  reloadIfStale();
}
function reloadIfStale() {
  if (!staleBuild || (G.phase !== 'lobby' && !WATCH) || $('dlg')?.classList.contains('on')) return;
  try { sessionStorage.setItem('golf_course', G.courseIdx); sessionStorage.setItem('golf_weather', G.weatherPick); } catch {}   // the reloaded lobby keeps the picks
  replaced = true; location.reload();
}

function connect() {
  // the room's owner key (stored when the server opened the room for this browser) lets a reload or a
  // reconnect after a server restart get the same room back; without it the server opens a new one
  let key = '';
  if (!WATCH && ROOM) try { key = localStorage.getItem('golf_owner_' + ROOM) || ''; } catch {}
  const q = `role=${WATCH ? 'viewer' : 'display'}${ROOM ? '&room=' + ROOM : ''}${key ? '&key=' + encodeURIComponent(key) : ''}`;
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?${q}`);
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); WATCH ? onViewer(m) : onServer(m); };
  ws.onclose = () => { if (!replaced) setTimeout(connect, 1500); };
}
const toPlayer = (id, msg) => rtcHost?.send('p:' + id, msg) || (ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'to', id, msg })));

function setRoom(code, qr) {
  ROOM = code;
  $('qr').src = qr ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr) : `/qr.svg?room=${ROOM}`;
  setRoomUrl();
  refreshRoomLine();
}

/** A reload reopens this room (once a mode is picked: a room opened on the press alone stays out of the URL). */
function setRoomUrl() { if (!WATCH && modeSet && ROOM) history.replaceState(null, '', `/?room=${ROOM}&mode=${MODE}`); }

function refreshRoomLine() {
  const el = $('roomLine');
  el.innerHTML = '';
  reportRoom();
  if (!ROOM) return;
  const num = document.createElement('div'); num.className = 'num';
  num.textContent = tl('Room {code}', { code: ROOM });
  el.append(num);
  if (MODE === 'online' || MODE === 'practice') {   // listed on everyone's start screen to watch, unless the host says no
    const b = document.createElement('button'); b.id = 'pubBtn'; b.type = 'button';
    b.className = G.public ? 'on' : '';
    b.textContent = tl(G.public ? 'Public: anyone can watch from the room list' : 'Private: watch only with the room number');
    b.onclick = () => {
      G.public = !G.public;
      try { sessionStorage.setItem('golf_public', G.public ? '1' : '0'); } catch {}
      refreshRoomLine();
    };
    el.append(b);
  }
  if (MODE === 'watch') {
    const s = document.createElement('small');
    s.textContent = tl("Watching a friend's game · players here can scan the QR code");
    el.append(s);
  }
}

/** Everything a viewer needs to draw the game as it is now. */
function snapshot() {
  return {
    type: 'sync', wt: G.wt || 0, phase: G.phase, courseIdx: G.courseIdx, round: G.round.map(h => HOLES.indexOf(h)), holeIdx: G.holeIdx,
    hole: HOLES.indexOf(G.hole), wind: G.wind, weather: G.weather, weatherPick: G.weatherPick, balls: [...G.ballPick], cur: G.cur?.id ?? null, aim: G.aim, clubIdx: G.clubIdx, turnId: G.turnId,
    practice: !!G.practice, drill: G.curDrill, padHeld: !!G.padHeld, aimHeld: !!G.aimHeld, players: [...G.players.values()].map(({ key, ...p }) => p),
    roster: G.roster.map(r => ({ id: r.id, name: r.name, color: r.color, ballKind: r.ballKind, scores: r.scores, strokes: r.strokes, holed: r.holed,
      pos: r.pos, prev: r.prev, skipHole: !!r.skipHole, awaySince: r.awaySince || 0, markerOn: !!r.markerOn, ballVis: r.ball.visible, prac: r.prac })),
  };
}
function sendSync() { if (!G.replay) toViewers(snapshot()); }

// ---- viewer side
function onViewer(m) {
  if (m.type === 'rtc') { rtcPeer.handleSignal(m.data); return; }
  if (m.type === 'hello') {
    viewerJoined = true;
    checkBuild(m.build);
    rtcPeer.start();
    setRoom(m.room, m.qr); roomReady();
    if (!m.display) banner("The host's screen isn't connected", 'Waiting for it…', 1e9, '#ffd84d');
  } else if (m.type === 'closed') {
    replaced = true;
    location.replace('/');
  } else if (m.type === 'noroom') {
    if (viewerJoined) { banner("The host's screen isn't connected", 'Waiting for it…', 1e9, '#ffd84d'); return; }   // retry on close
    replaced = true;
    showModePick(tl('Room {code} not found', { code: ROOM }));
  } else if (m.type === 'display') {
    if (m.on) banner('', '', 1);
    else banner("The host's screen isn't connected", 'Waiting for it…', 1e9, '#ffd84d');
  } else if (m.type === 'sync') { if (G.replay) endReel(); applySync(m); }
  else if (m.type === 'vreel') startReel(m.clips);
  else if (m.type === 'vin') { if (G.cur) handleInput(G.cur.id, m.msg); }
  else if (m.type === 'vshot') { if (Number.isFinite(m.wt)) G.wt = m.wt; if (G.cur && G.phase === 'aim') swingShot(+m.power || 0, +m.curve || 0, !!m.lefty); }
  else if (m.type === 'vfx') {
    if (m.fn === 'banner') banner(...m.a);
    else { const [o, k] = String(m.fn).split('.'); ({ sfx, wx })[o]?.[k]?.(...(m.a || [])); }
  }
}

const localShot = () => G.phase === 'swing' || G.phase === 'flight';
function applySync(s) {
  if (localShot()) {
    // our own copy of the shot is still in the air: keep it, apply the result once it lands
    if (s.phase === 'swing' || s.phase === 'flight') { G.players = new Map(s.players.map(p => [p.id, p])); return; }
    pendingSync = s; pendingAt = performance.now();
    return;
  }
  pendingSync = null;
  if (Number.isFinite(s.wt)) G.wt = s.wt;
  G.players = new Map(s.players.map(p => [p.id, p]));
  const prevPhase = G.phase, prevTurn = G.turnId;
  G.courseIdx = s.courseIdx; G.round = s.round.map(i => HOLES[i]); G.holeIdx = s.holeIdx;
  const hole = HOLES[s.hole] || HOLES[0], newHole = hole !== G.hole;
  const weather = WEATHERS[s.weather] ? s.weather : 'sunny', newWeather = weather !== G.weather;
  G.weather = weather; G.weatherPick = s.weatherPick || G.weatherPick; setWet(wetWeather());
  G.ballPick = new Map(s.balls || []);
  if (newHole) { snapCover(); G.hole = hole; buildHole(hole); }
  else if (newWeather) { applyTheme(G.hole); buildWindFx(G.hole); }
  const warm = newHole || newWeather || s.roster.length !== G.roster.length;
  G.wind = s.wind;
  if (flagGroup) flagGroup.rotation.y = Math.atan2(s.wind.x, s.wind.z) - Math.PI / 2;
  // roster: keep existing balls/golfers, add or remove the rest
  const old = new Map(G.roster.map(r => [r.id, r]));
  for (const r of G.roster) {
    if (!s.roster.some(q => q.id === r.id)) { for (const o of [r.ball, r.marker]) { scene.remove(o); disposeTree(o); } disposeGolfer(r.golfer); }
  }
  G.roster = s.roster.map(q => {
    const r = old.get(q.id) || { id: q.id, ...makeBall(q.color), golfer: makeGolfer(q.color) };
    Object.assign(r, { prac: q.prac, name: q.name, color: q.color, ballKind: q.ballKind, scores: q.scores, strokes: q.strokes, holed: q.holed, pos: q.pos, prev: q.prev,
      skipHole: q.skipHole, awaySince: q.awaySince, markerOn: q.markerOn });
    r.ball.visible = q.ballVis;
    return r;
  });
  G.cur = G.roster.find(r => r.id === s.cur) || null;
  G.practice = !!s.practice; G.curDrill = s.drill;
  G.aim = s.aim; G.clubIdx = s.clubIdx; G.padHeld = s.padHeld; G.aimHeld = s.aimHeld;
  if (G.cur) useBall(G.cur);
  // joined mid-shot (no local copy of it): just show where things are
  const phase = s.phase === 'swing' || s.phase === 'flight' ? 'result' : s.phase;
  const entering = newHole || phase !== prevPhase || s.turnId !== prevTurn;
  G.turnId = s.turnId;
  if (entering) {
    setPhase(phase);
    $('modePick').classList.remove('on');
    $('lobby').classList.toggle('on', phase === 'lobby');
    $('hud').classList.toggle('on', phase !== 'lobby');
    if (phase === 'scorecard' || phase === 'final') showScorecard(phase === 'final');
    else $('scorecard').classList.remove('on');
    if (phase !== 'result') trailReset();
    if (phase !== 'aim') aimLine.visible = aimRing.visible = false;
    for (const r of G.roster) if (r !== G.cur || (phase !== 'aim' && phase !== 'result')) r.golfer.group.visible = false;
    if (phase === 'aim' && G.cur) {
      golferReset(G.cur.golfer);
      placeGolfer(G.cur.golfer, G.cur.pos, G.aim, CLUBS[G.clubIdx].putter);
      updateAimGuide();
    }
  }
  refreshLobby(); refreshHud(); refreshRoster();
  if (warm) warmUp(newHole ? revealHole : undefined);
}

/** Viewer: our copy of the shot has stopped. The display decides the result; show where the ball is meanwhile. */
function viewerLanded() {
  stopDrama();
  const r = G.cur, b = G.ball;
  if (b.state === 'holed') { r.holed = true; r.pos = { x: G.hole.pin[0], z: G.hole.pin[1] }; }
  else if (b.state === 'water' || ['water', 'ob'].includes(surfaceAt(G.hole, b.p.x, b.p.z))) r.ball.visible = false;
  else r.pos = { x: b.p.x, z: b.p.z };
  setPhase('result');
  refreshHud(); refreshRoster();
}

// ---- the public room list: this room tells the server what it is playing whenever that changes
let infoSent = '';
function reportRoom() {
  if (WATCH || ws?.readyState !== 1 || !ROOM) return;
  const lobby = G.phase === 'lobby';
  const info = { mode: MODE, public: G.public, phase: lobby ? 'lobby' : G.practice ? 'practice' : 'playing',
    course: COURSES[G.courseIdx].name, hole: lobby ? 0 : G.holeIdx + 1, holes: lobby ? 0 : G.round.length, practice: !!G.practice || MODE === 'practice',
    players: (lobby ? [...G.players.values()].filter(p => p.connected) : G.roster).map(p => p.name) };
  const js = JSON.stringify(info);
  if (js === infoSent) return;
  infoSent = js;
  ws.send(JSON.stringify({ type: 'info', info }));
}
/** Start screen: the rooms that can be watched right now; a tap opens one as a viewer. */
async function refreshRooms() {
  if (!$('modePick').classList.contains('on') || document.hidden) return;
  let list = [];
  try { list = (await (await fetch('/rooms', { cache: 'no-store' })).json()).rooms || []; } catch { return; }
  const box = $('roomList');
  box.innerHTML = '';
  const h = document.createElement('div'); h.className = 'head'; h.textContent = tl('Playing now · tap to watch'); box.append(h);
  if (!list.length) {
    const e = document.createElement('div'); e.className = 'none'; e.textContent = tl('No one is playing right now'); box.append(e);
    return;
  }
  for (const r of list) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'roomItem'; b.dataset.room = r.room;
    const code = document.createElement('b'); code.textContent = r.room;
    const what = document.createElement('span');
    what.textContent = r.practice ? tl('Practice Range') + (r.phase === 'lobby' ? ' · ' + tl('In the lobby') : '')
      : r.phase === 'lobby' ? tl('In the lobby') : `${tl(r.course)} · ${tl('Hole {n} of {m}', { n: r.hole, m: r.holes })}`;
    const who = document.createElement('small');
    who.textContent = r.players.join('、') + (r.viewers ? ' · ' + tl('{n} watching', { n: r.viewers }) : '');
    b.append(code, what, who);
    b.onclick = () => { location.href = `/watch?room=${r.room}`; };
    box.append(b);
  }
}
setInterval(refreshRooms, 5000);

// ---- start screen: choose a mode, or watch a friend's room
function showModePick(err = '') {
  pickView('main');
  $('lobby').classList.remove('on');
  $('modePick').classList.remove('busy');
  modeSet = false;
  $('modePick').classList.add('on');
  slideCourseIn('pickBrand');
  $('pickErr').textContent = err;
  refreshOnline(); refreshRooms();
  document.activeElement?.blur?.();   // nothing starts out in typing mode; the room box is focused only when tapped
}
// The lobby opens once the server has given the room its number and QR code, so they appear together
// with the rest of the panel instead of popping in a moment later (at most a short wait, then it opens anyway).
// The start panel slides out on the click and the lobby's slides in as soon as the room is there (the
// connection is already opened on the press itself), so it reads as one movement, not a pause.
let lobbyWait = 0, leaveT = 0, modeSet = !!ROOM;
const LEAVE_MS = 200;
function startMode(mode) {
  MODE = mode; modeSet = true;
  const ci = mode === 'practice' ? PRAC_COURSE : COURSES[G.courseIdx].practice ? 0 : G.courseIdx;
  if (mode !== 'watch' && ci !== G.courseIdx) { G.courseIdx = ci; refreshLobby(); previewCourse(); }
  refreshRoomLine();
  clearTimeout(lobbyWait);
  lobbyWait = setTimeout(showLobby, 2000);
  if (!$('modePick').classList.contains('on')) showLobby();   // opened straight from a link: nothing to wait behind
  else { $('modePick').classList.add('busy'); leaveT = performance.now(); }
  if (!ws || ws.readyState > 1) connect();
  else if (ROOM) { setRoomUrl(); roomReady(); }              // opened on the press: the room is already here
}
function showLobby() {
  clearTimeout(lobbyWait);
  if ($('lobby').classList.contains('on') || G.phase !== 'lobby') return;
  const wait = $('modePick').classList.contains('busy') ? LEAVE_MS - (performance.now() - leaveT) : 0;
  if (wait > 0) { lobbyWait = setTimeout(showLobby, wait); return; }   // let the start panel finish leaving
  $('modePick').classList.remove('on', 'busy');
  $('lobby').classList.add('on');
  slideCourseIn();                                   // the course name comes in with the lobby, as on a new pick
  setTimeout(refreshOnline, 300);
}
/** The room is known: open the lobby as soon as its QR code is ready to draw. */
function roomReady() {
  const img = $('qr');
  (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(showLobby);
}
/** Start screen views: main (Play / Practice Range), play (create or join), join (room number and the room list). */
function pickView(v) {
  $('modePick').dataset.view = v;
  $('pickErr').textContent = '';
  if (v === 'join') refreshRooms();
}
for (const id of ['mCreate', 'mPractice']) $(id).addEventListener('pointerdown', () => { if (!ws && !WATCH) connect(); });
$('mPlay').onclick = () => pickView('play');
$('mJoinOpen').onclick = () => pickView('join');
$('pickBack').onclick = () => pickView($('modePick').dataset.view === 'join' ? 'play' : 'main');
$('mCreate').onclick = () => { unlockAudio(); startMode('online'); };
$('mPractice').onclick = () => { unlockAudio(); startMode('practice'); };
$('mJoin').onclick = () => {
  const code = cleanRoom($('roomCode').value);
  if (!code) { $('roomCode').focus(); return; }
  location.href = `/watch?room=${code}`;
};
// how many people are playing right now (all rooms), on the start screen and in the lobby
async function refreshOnline() {
  const shown = ['modePick', 'lobby'].filter(id => $(id).classList.contains('on'));
  if (!shown.length || document.hidden) return;
  try {
    const o = await (await fetch('/online', { cache: 'no-store' })).json();
    const txt = tl('Online now: {p} players · {r} rooms', { p: o.players, r: o.rooms });
    $('pickOnline').textContent = $('lobbyOnline').textContent = txt;
  } catch {}
}
setInterval(refreshOnline, 10000);
setTimeout(refreshOnline, 300);
$('roomCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('mJoin').click(); });
// ← in the lobby: back to the start screen. The host's room is closed for everyone in it.
// Done in place (no reload), so the 3D scene, the course and the compiled shaders stay ready for the next game.
$('homeBtn').onclick = async () => {
  if (WATCH) { replaced = true; return location.replace('/'); }   // a viewer page is a different page
  const n = [...G.players.values()].filter(p => p.connected).length;
  if (n && !await Dialog.ask(tl('Close room {code}? {n} player(s) will be disconnected.', { code: ROOM, n }),
    { ok: 'Close room', danger: true })) return;
  if (!ws && !ROOM) return;                              // already gone home (a second click)
  const old = ws; ws = null;
  if (old) {
    old.onmessage = null;
    if (old.readyState === 1) {
      old.onclose = null;
      old.send(JSON.stringify({ type: 'close' }));   // the server ends the room for everyone, then hangs up
      setTimeout(() => { try { old.close(); } catch {} }, 1500);
    } else { old.onclose = null; try { old.close(); } catch {} }
  }
  rtcHost?.dropAll();
  try { localStorage.removeItem('golf_owner_' + ROOM); } catch {}
  ROOM = ''; viewerIds = [];
  clearTimeout(G.emptyT); G.emptyT = null;
  clearTimeout(G.timer); clearTimeout(G.awayTimer); stopDrama();
  G.players.clear(); clearRoster();
  G.cur = null; G.liveSw = null; G.padHeld = G.aimHeld = false;
  aimLine.visible = aimRing.visible = false;
  $('hud').classList.remove('on'); $('scorecard').classList.remove('on');
  if (G.phase !== 'lobby') { setPhase('lobby'); previewCourse(); }
  $('qr').removeAttribute('src');
  history.replaceState(null, '', '/');
  refreshLobby(); refreshRoomLine();
  showModePick();
};

// =====================================================================  game state
const G = {
  phase: 'lobby',           // lobby | intro | aim | swing | flight | result | scorecard | final | waiting | reel (highlights)
  players: new Map(),       // id -> {id, name, color, connected}
  roster: [],               // players in the current game
  holeIdx: 0, hole: HOLES[0], courseIdx: keptCourse(), round: COURSES[0].holes.map(i => HOLES[i]),
  wind: { x: 0, z: 0, speed: 0 },
  weatherPick: keptWeather(), weather: 'sunny',   // the host's pick; the weather on this hole
  ballPick: new Map(),      // player id -> ball kind, picked in the lobby
  public: keptPublic(),     // online rooms show in everyone's room list to watch (the host can turn it off)
  practice: false, drill: new Map(), curDrill: 'range',
  pracSet: { putt: 0, spot: null, weather: 'sunny', wind: 2, dir: 0 },   // the range's settings (see setPractice)   // practice range: on; each player's drill; the one on the turn
  cur: null, aim: 0, clubIdx: 0, turnId: 1,
  ball: null, flightT: 0, phaseT: 0, timer: null,
  shotFrom: null, shotDir: 0, resultCb: null,
};

function onServer(m) {
  if (m.type === 'replaced') {
    replaced = true; viewerIds = [];
    banner('Display opened in another window', 'Reload this page to use it here', 1e9, '#ffd84d');
    return;
  }
  if (m.type === 'hello') {
    infoSent = '';                               // a new connection: the server needs the room's summary again
    if (ROOM && m.room !== ROOM) { G.players.clear(); clearTimeout(G.emptyT); if (G.phase !== 'lobby') backToLobby(); }   // not our room any more: start clean
    setRoom(m.room, m.qr);
    if (!$('lobby').classList.contains('on') && $('modePick').classList.contains('busy')) roomReady();
    checkBuild(m.build);
    if (m.owner) try { localStorage.setItem('golf_owner_' + m.room, m.owner); } catch {}
    viewerIds = m.viewerIds || [];
    // If the server restarted it has forgotten the room's players while our game still has them: hand
    // them back (id, name, colour, token key) so each phone reclaims its own place when it reconnects,
    // instead of being numbered afresh in reconnect order and taking over someone else's ball and score.
    const back = new Map();
    for (const p of [...G.players.values(), ...G.roster]) if (p.key && !m.players.some(q => q.id === p.id)) back.set(p.id, p);
    ws.send(JSON.stringify({ type: 'restore', players: [...back.values()].map(p => ({ id: p.id, name: p.name, color: p.color, key: p.key })) }));
    G.players.clear();
    for (const p of m.players) G.players.set(p.id, p);
    for (const p of back.values()) G.players.set(p.id, { id: p.id, name: p.name, color: p.color, key: p.key, connected: false });
    music.status = m.spotify || null;
    refreshSpotifyLine();
    refreshLobby();
    broadcastState();
  } else if (m.type === 'viewers') {
    viewerIds = m.ids || [];
    sendSync();
  } else if (m.type === 'rtc') {
    rtcHost.handleSignal(m.from, m.data);
  } else if (m.type === 'player_joined') {
    G.players.set(m.player.id, m.player);
    clearTimeout(G.emptyT); G.emptyT = null;
    const r = G.roster.find(p => p.id === m.player.id);
    if (r) {
      r.name = m.player.name;
      if (r.awaySince) { r.awaySince = 0; banner(`${r.name} is back`, '', 1200, r.color); }
      if (G.cur === r && G.phase === 'aim') { clearTimeout(G.awayTimer); refreshHud(); }
    }
    else if (G.phase !== 'lobby' && G.phase !== 'final' && !G.practice) {
      addToRoster(m.player, true);
      banner(`${m.player.name} joined`, '', 1800, m.player.color);   // so the room can see who came in
    }
    refreshLobby(); refreshRoster();
    if (G.phase === 'waiting') nextTurn();
    sendState(m.player.id, true);
    sendSync();
  } else if (m.type === 'player_gone') {
    const r = G.roster.find(q => q.id === m.id);
    G.players.delete(m.id); lastSent.delete(m.id);
    if (r) {
      banner(`${r.name} left the game`, '', 1800, r.color);
      removeFromRoster(r);
    }
    refreshLobby(); refreshRoster();
    for (const q of G.players.values()) if (q.connected) sendState(q.id);   // host may have changed
    sendSync();
    checkEmpty();
  } else if (m.type === 'player_left') {
    const p = G.players.get(m.id);
    if (p) p.connected = false;
    checkEmpty();
    refreshLobby(); refreshRoster();
    const r = G.roster.find(q => q.id === m.id);
    if (r && !r.awaySince) r.awaySince = Date.now();   // switching apps: keep their place, don't skip
    if (G.cur && G.cur.id === m.id) G.padHeld = G.aimHeld = false;
    if (G.cur === r && G.phase === 'aim') waitForAway(r);
    for (const q of G.players.values()) if (q.connected) sendState(q.id); // host may have changed
    sendSync();
  } else if (m.type === 'input') {
    handleInput(m.id, m.msg);
  } else if (m.type === 'music') {
    onMusic(m);
  } else if (m.type === 'spotify_status') {
    music.status = m; refreshSpotifyLine(); broadcastMusic(true);
  }
}

const connected = (id) => G.players.get(id)?.connected;
function hostId() {
  const ids = [...G.players.values()].filter(p => p.connected).map(p => p.id);
  return ids.length ? Math.min(...ids) : null;
}

function addToRoster(p, late = false) {
  const r = {
    id: p.id, name: p.name, color: p.color, key: p.key,
    scores: late ? Array(G.holeIdx).fill(null) : [],
    strokes: 0, holed: false, pos: { x: G.hole.tee[0], z: G.hole.tee[1] }, prev: null, ballKind: G.ballPick.get(p.id) || 'standard',
    ...makeBall(p.color), golfer: makeGolfer(p.color),
  };
  G.roster.push(r);
  if (late) teeUp(r, G.roster.length - 1);
  return r;
}

function clearRoster() {
  for (const r of G.roster) {
    for (const o of [r.ball, r.marker]) { scene.remove(o); disposeTree(o); }
    disposeGolfer(r.golfer);
  }
  G.roster = [];
}

/** A player quit for good: take their ball and golfer off the course and carry on without them. */
function removeFromRoster(r) {
  const i = G.roster.indexOf(r);
  if (i < 0) return;
  G.roster.splice(i, 1);
  for (const o of [r.ball, r.marker]) { scene.remove(o); disposeTree(o); }
  disposeGolfer(r.golfer);
  if (!G.roster.length) return;               // checkEmpty() ends the game
  if (G.replay) {                              // their highlight was playing: on to the next one
    if (G.replay.r === r) { clearTimeout(G.timer); stopDrama(); G.cur = null; setPhase('reel'); nextClip(); }
    return;
  }
  if (G.cur === r) {
    // it was their turn (maybe mid-flight): drop the shot and move on to the next player
    clearTimeout(G.timer); clearTimeout(G.awayTimer); stopDrama();
    G.cur = null; G.liveSw = null; G.padHeld = G.aimHeld = false;
    aimLine.visible = aimRing.visible = false;
    if (!['intro', 'scorecard', 'final'].includes(G.phase)) { setPhase('waiting'); nextTurn(); }
  } else if (G.phase === 'waiting') nextTurn();
}

/** No players left in a running game: end it and go back to the lobby (right away if the last one quit,
 *  after a few minutes if everyone just disconnected and nobody came back). */
function checkEmpty() {
  if (G.phase === 'lobby' || WATCH) return;
  if (!G.roster.length) return backToLobby();
  if (hostId() == null && !G.emptyT) G.emptyT = setTimeout(() => { G.emptyT = null; if (hostId() == null) backToLobby(); }, 180000);
}
function backToLobby(title = 'Everyone left the game', sub = 'Back in the lobby') {
  setMapBig(false); G.practice = false;
  if (G.replay) { G.replay = null; $('reel').classList.remove('on'); setWet(wetWeather()); }
  clearTimeout(G.timer); clearTimeout(G.awayTimer); clearTimeout(G.emptyT); G.emptyT = null;
  stopDrama();
  clearRoster();
  G.cur = null; G.liveSw = null; G.padHeld = G.aimHeld = false;
  aimLine.visible = aimRing.visible = false;
  setPhase('lobby');
  if (G.weather !== 'sunny') {                 // the lobby is always fair weather (and quiet)
    G.weather = 'sunny'; setWet(0); applyTheme(G.hole); buildWindFx(G.hole);
  }
  $('hud').classList.remove('on'); $('scorecard').classList.remove('on'); $('lobby').classList.add('on');
  slideCourseIn();
  previewCourse();
  refreshLobby(); refreshRoster();
  banner(title, sub, 2500);
  broadcastState();
  reloadIfStale();
}

function teeUp(r, i) {
  const n = Math.max(1, G.roster.length);
  r.pos = { x: G.hole.tee[0] + (i - (n - 1) / 2) * 1.0, z: G.hole.tee[1] };
  r.strokes = 0; r.holed = false; r.prev = null; r.skipHole = false; r.shots = [];
  r.ball.visible = r.markerOn = true;
}

function distToPin(pos) { return Math.hypot(G.hole.pin[0] - pos.x, G.hole.pin[1] - pos.z); }
const totalOf = (r) => r.scores.reduce((a, s) => a + (s ?? 0), 0);
const parOf = (r) => r.scores.reduce((a, s, i) => a + (s == null ? 0 : G.round[i].par), 0);

function stateFor(id) {
  const host = hostId() === id;
  if (G.replay) return { phase: 'wait', title: 'Highlights', text: 'Watch the big screen', hostAction: host ? { type: 'skip_reel', label: 'Skip highlights ▶' } : null };
  const scores = () => [...G.roster].sort((a, b) => (totalOf(a) - parOf(a)) - (totalOf(b) - parOf(b)))
    .map(r => ({ name: r.name, color: r.color, total: totalOf(r), toPar: totalOf(r) - parOf(r) }));
  switch (G.phase) {
    case 'lobby':
      if (MODE === 'practice') return { phase: 'lobby', title: 'Practice Range',
        text: host ? 'Practise hitting and putting' : `${G.players.get(hostId())?.name || ''} is practising (single player)`,
        choices: ballChoices(id), hostAction: host ? { type: 'start', label: 'Start practice' } : null };
      return { phase: 'lobby', title: "You're in!",
        text: host ? 'You are the host. Pick a course, then start when everyone has joined.' : `Course: ${COURSES[G.courseIdx].name} · waiting for the host…`,
        choices: host ? [...ballChoices(id), ...(COURSES[G.courseIdx].practice ? [] : weatherChoices()), ...courseChoices()] : ballChoices(id),   // the range sets its weather on the phone
        hostAction: host ? { type: 'start', label: 'Start Game' } : null };
    case 'scorecard':
      return { phase: 'scorecard', title: `Hole ${G.holeIdx + 1} complete`, text: 'Next hole starting soon…', scores: scores(),
        hostAction: host ? { type: 'next', label: 'Next Hole ▶' } : null };
    case 'final': {
      const s = scores();
      return { phase: 'final', title: s.length ? `🏆 ${s[0].name} wins!` : 'Game over', text: 'Final standings · back to the lobby soon', scores: s,
        hostAction: host ? { type: 'lobby', label: 'Back to the lobby ▶' } : null };
    }
    case 'waiting': {
      const away = G.roster.filter(r => !r.holed && !r.skipHole).map(r => r.name).join(', ');
      return { phase: 'wait', title: 'Waiting for players…', text: `${away} stepped away`,
        hostAction: host ? { type: 'skip_away', label: 'Skip them this hole ▶' } : null };
    }
  }
  const me = G.roster.find(r => r.id === id);
  const holeTxt = `Hole ${G.holeIdx + 1} · Par ${G.hole.par}`;
  if (G.phase === 'intro') return G.practice ? { phase: 'wait', title: 'Practice Range', text: me ? 'Range or putting: pick on your phone' : `${G.roster[0]?.name || ''} is practising (single player)`, choices: me ? drillChoices(id) : undefined }
    : { phase: 'wait', title: holeTxt, text: G.hole.name };
  if (G.cur && G.cur.id === id) {
    if (G.phase === 'aim') {
      // the whole bag goes along, so the phone can switch clubs on the tap without waiting for the echo
      const clubs = CLUBS.map((c, i) => ({ name: c.name, putter: !!c.putter, max: Math.round(CLUB_DISTANCES[i].total) }));
      return { phase: 'turn', turnId: G.turnId, dist: Math.round(distToPin(G.cur.pos)), ci: G.clubIdx, clubs, club: clubs[G.clubIdx],
        ...(G.practice ? { drill: G.curDrill, range: G.curDrill === 'range', canEnd: host, pset: { ...G.pracSet, ball: G.cur.ballKind || 'standard' }, ana: G.curDrill === 'range' && G.cur.prac?.last ? { a: G.cur.prac.last, s: pracSummary(G.cur.prac) } : undefined, green: G.curDrill === 'putt' ? greenInfo(G.cur) : undefined,
          balls: Object.entries(BALLS).map(([v, b]) => [v, b.label]),
          weathers: PRAC_WEATHER.map(v => [v, WEATHERS[v].label]), puttMax: PUTT_MAX, windMax: WIND_MAX } : {}) };
    }
    return { phase: 'watch', title: 'Watch the ball!', text: holeTxt };
  }
  if (G.practice) return me ? { phase: 'wait', title: 'Practice Range', text: pracLine(me), choices: drillChoices(id),
    hostAction: host ? { type: 'end_practice', label: 'End practice' } : null }
    : { phase: 'wait', title: 'Practice Range', text: `${G.roster[0]?.name || ''} is practising (single player)` };
  return { phase: 'wait', title: G.cur ? `${G.cur.name}'s turn` : holeTxt,
    text: me ? `${holeTxt} · You: ${me.holed ? 'holed out' : me.strokes + ' strokes'}` : holeTxt };
}
// What each phone was last sent: a state or music panel identical to it isn't sent again (a broadcast
// after one player's change used to re-send everyone the same thing, and each phone rebuilt its screen).
const lastSent = new Map();   // player id -> { state, music } as sent (JSON)
function sendOnce(id, key, msg) {
  const sent = lastSent.get(id) || lastSent.set(id, {}).get(id), js = JSON.stringify(msg);
  if (sent[key] === js) return;
  sent[key] = js;
  toPlayer(id, msg);
}
/** fresh: the phone has just (re)connected and has nothing yet. */
function sendState(id, fresh = false) {
  if (WATCH || !connected(id)) return;
  if (fresh) lastSent.delete(id);
  sendOnce(id, 'state', { type: 'state', ...stateFor(id) });
  sendOnce(id, 'music', musicFor(id));
}
function broadcastState() {
  if (WATCH) return;
  reportRoom();
  for (const p of G.players.values()) if (p.connected) sendState(p.id);
  sendSync();
}

function handleInput(id, m) {
  const isHost = hostId() === id;
  if (G.replay) {                              // only the host's skip and music while the highlights play
    if (m.type === 'skip_reel' && isHost) endReel();
    else if (m.type === 'music' && isHost) musicCommand(String(m.action || ''));
    return;
  }
  if (m.type === 'start' && G.phase === 'lobby' && isHost) return startGame();
  if (m.type === 'course' && (G.phase === 'lobby' || G.phase === 'final') && isHost && COURSES[m.value] && !COURSES[m.value].practice && MODE !== 'practice') {
    G.courseIdx = m.value; refreshLobby(); previewCourse(); return broadcastState();
  }
  if (m.type === 'weather' && (G.phase === 'lobby' || G.phase === 'final') && isHost && WEATHER_PICKS[m.value]) {
    G.weatherPick = m.value; refreshLobby(); return broadcastState();
  }
  if (m.type === 'ball' && (G.phase === 'lobby' || G.phase === 'final') && BALLS[m.value]) {
    G.ballPick.set(id, m.value); refreshLobby(); return broadcastState();
  }
  if (m.type === 'next' && G.phase === 'scorecard' && isHost) return advanceHole();
  if (G.practice && G.phase !== 'lobby') {
    if (m.type === 'drill' && DRILLS[m.value]) {
      G.drill.set(id, m.value);
      if (G.cur?.id === id && G.phase === 'aim') { practiceSetup(G.cur); return; }   // on the turn: straight there
      return broadcastState();
    }
    if (m.type === 'end_practice' && isHost) return backToLobby('Practice over', 'Back in the lobby');
    if (m.type === 'pracset' && G.roster.some(r => r.id === id)) {
      const r = G.roster.find(q => q.id === id);
      if (BALLS[m.ball]) { r.ballKind = m.ball; G.ballPick.set(id, m.ball); }   // try another ball: kept for the next match too
      return setPractice(m);
    }
  }
  if (m.type === 'skip_away' && G.phase === 'waiting' && isHost) {
    for (const r of G.roster) if (!r.holed && !connected(r.id)) r.skipHole = true;
    return nextTurn();
  }
  if ((m.type === 'lobby' || m.type === 'again') && G.phase === 'final' && isHost) return endMatch();
  if (m.type === 'music' && isHost) return musicCommand(String(m.action || ''));
  if (!G.cur || G.cur.id !== id) return;
  G.inputAt = performance.now();             // the player is doing something: full frame rate (see frame())
  if (!WATCH && m.type !== 'shot') toViewers({ type: 'vin', msg: m }, m.type === 'pose');
  if (m.type === 'pad') { G.padHeld = !!m.held; return; }
  if (m.type === 'aiming') { G.aimHeld = !!m.on; return; }
  if (m.type === 'map') { setMapBig(!!m.on && G.phase === 'aim'); return; }
  const putter = !!CLUBS[G.clubIdx].putter;
  if (G.phase === 'aim') {
    if (m.type === 'club') {
      G.clubIdx = (G.clubIdx + (m.dir > 0 ? 1 : -1) + CLUBS.length) % CLUBS.length;
      golferReset(G.cur.golfer);
      placeGolfer(G.cur.golfer, G.cur.pos, G.aim, CLUBS[G.clubIdx].putter);
      updateAimGuide(); refreshHud(); sendState(id);
    } else if (m.type === 'aim') {
      const d = Math.max(-5, Math.min(5, +m.delta || 0));
      G.aim -= d * Math.PI / 180 * (putter ? 0.4 : 1);   // "right" on the phone turns right on screen
      placeGolfer(G.cur.golfer, G.cur.pos, G.aim, putter);
      updateAimGuide();
    } else if (m.type === 'pose') {
      if (m.s && m.s <= (G.poseS || 0)) return;              // arrived out of order on the fast channel: older than one we used
      G.poseS = m.s || 0;
      const gf = G.cur.golfer;
      const a = +m.a;
      if (Number.isFinite(a)) {
        const na = Math.max(-2.7, Math.min(0.6, a)), ds = m.s && gf.liveS ? (m.s - gf.liveS) / 1000 : 0;
        // club angular speed from the phone's own timestamps (immune to network jitter), lightly smoothed
        gf.liveV = ds > 0.004 && ds < 0.1 && gf.live != null ? (gf.liveV || 0) * 0.4 + (na - gf.live) / ds * 0.6 : 0;
        gf.liveS = m.s || 0; gf.live = na; gf.liveT = performance.now(); gf.queue = []; gf.seg = null; liveWhoosh(a, putter);
        G.raise = Math.max(G.raise || 0, -na); }
      if (Number.isFinite(+m.f)) G.face = { f: +m.f, l: !!m.l, t: performance.now() };
    } else if (m.type === 'swing_start') {
      G.liveSw = null;
      const gf = G.cur.golfer;
      if (!liveActive(gf)) {            // phone isn't streaming its pose: play a canned backswing
        gf.queue = []; gf.seg = null;
        golferTo(gf, putter ? -0.55 : -2.3, putter ? 0.5 : 0.8);
      }
    } else if (m.type === 'swing_cancel') {
      G.liveSw = null;
      const gf = G.cur.golfer;
      gf.queue = []; gf.seg = null; gf.live = null;
      golferTo(gf, 0, 0.4);
    } else if (m.type === 'shot' && m.turnId === G.turnId) {
      G.swingInfo = { power: +m.power || 0, curve: +m.curve || 0, face: +m.face || 0, lefty: !!m.l, sw: cleanSw(m.sw) };
      takeShot(+m.power || 0, +m.curve || 0, !!m.l);
    }
  }
}

/**
 * The phone streams the club angle while you swing (negative = backswing). As soon as the club
 * is clearly coming down fast, start the whoosh so it peaks about when the club reaches the ball;
 * the strike itself can then happen the moment the shot arrives, with no added delay.
 */
function liveWhoosh(a, putter) {
  const now = performance.now();
  const sw = G.liveSw ||= { min: 0, a, t: now, done: false };
  const dt = (now - sw.t) / 1000, v = dt > 0.005 ? (a - sw.a) / dt : 0;     // rad/s, > 0 on the way down
  sw.min = Math.min(sw.min, a);
  if (!sw.done && sw.min < (putter ? -0.25 : -0.9) && a > sw.min + (putter ? 0.08 : 0.3) && v > (putter ? 0.6 : 2.5)) {
    sw.done = true;
    const eta = Math.max(0.05, Math.min(0.3, -a / v));                     // time left until the club is back at the ball
    whoosh(0, Math.min(1.1, -sw.min / (putter ? 0.55 : 2.3)), putter, eta);
  }
  sw.a = a; sw.t = now;
}

// =====================================================================  flow
function startGame() {
  clearTimeout(G.timer);
  previewWant = null;                          // a lobby preview still on its way is no longer wanted
  clearRoster();
  const C = COURSES[G.courseIdx];
  G.round = C.holes ? C.holes.map(i => HOLES[i])
    : HOLES.filter(h => !h.practice).map(h => [Math.random(), h]).sort((a, b) => a[0] - b[0]).slice(0, C.random).map(x => x[1]);
  G.holeIdx = 0; G.hole = G.round[0]; G.reel = [];
  G.practice = !!C.practice;
  // the practice range is single player for now: the host practises, everyone else watches
  for (const p of G.players.values()) if (p.connected && (!G.practice || p.id === hostId())) addToRoster(p);
  if (!G.roster.length) return;
  $('lobby').classList.remove('on');
  startHole();
}

function startHole() {
  clearTimeout(G.timer);
  G.hole = G.round[G.holeIdx];
  G.weather = G.practice ? G.pracSet.weather : rollWeather(); setWet(wetWeather());
  snapCover();                               // the last picture covers building the hole and warming it up
  buildHole(G.hole);
  G.roster.forEach((r, i) => teeUp(r, i));
  const tw = themeOf(G.hole).wind ?? 1;
  const speed = windyWeather() ? (6 + Math.random() * 3) * Math.max(1, tw)                 // never calm
    : Math.random() < (G.weather === 'fog' ? 0.5 : 0.2) ? 0                                   // fog hangs in still air
    : (0.5 + Math.random() * 5) * tw * (G.weather === 'fog' ? 0.4 : 1);
  const a = Math.random() * Math.PI * 2;
  G.wind = G.windBase = { x: Math.sin(a) * speed, z: Math.cos(a) * speed, speed };
  flagGroup.rotation.y = a - Math.PI / 2;
  if (G.practice) pracWind();                  // the range: the wind the player set
  G.cur = null;
  for (const r of G.roster) r.golfer.group.visible = false;
  aimLine.visible = aimRing.visible = false;
  $('scorecard').classList.remove('on');
  $('hud').classList.add('on');
  setPhase('intro');
  const len = Math.round(Math.hypot(G.hole.pin[0] - G.hole.tee[0], G.hole.pin[1] - G.hole.tee[1]));
  if (G.practice) banner('Practice Range', 'Range or putting: pick on your phone', 3800);
  else banner(`Hole ${G.holeIdx + 1} · Par ${G.hole.par}`, `${G.hole.name} — ${len} m`, 3800);
  if (G.weather !== 'sunny') setTimeout(() => G.phase === 'intro' && weatherBanner(), 3900);
  refreshHud(); refreshRoster(); broadcastState();
  warmUp(revealHole);
  G.timer = setTimeout(nextTurn, 4500);
}

function setPhase(p) { G.phase = p; G.phaseT = 0; }

const awayLeft = (r) => r.awaySince ? AWAY_GRACE - (Date.now() - r.awaySince) / 1000 : Infinity;

/** The current player left the controller page: hold their turn for the rest of the grace period. */
function waitForAway(r) {
  clearTimeout(G.awayTimer);
  const left = Math.max(0, awayLeft(r));
  banner(`${r.name} stepped away`, `Their turn waits up to ${Math.ceil(left)} s`, 2500, r.color);
  G.awayTimer = setTimeout(nextTurn, left * 1000 + 50);
}

function nextTurn() {
  clearTimeout(G.timer); clearTimeout(G.awayTimer);
  G.padHeld = false; G.aimHeld = false; setMapBig(false);
  duckMusic(false);
  if (G.practice) return practiceTurn();
  const todo = G.roster.filter(r => !r.holed && !r.skipHole);
  if (!todo.length) return endHole();
  if (volcanoErupts()) return;
  // Players who are here play first; someone who briefly switched apps keeps their place
  // (if only they are left, we wait for them up to AWAY_GRACE seconds).
  const present = todo.filter(r => connected(r.id));
  const live = present.length ? present : todo.filter(r => awayLeft(r) > 0);
  if (!live.length) {
    setPhase('waiting'); G.cur = null;
    banner('Waiting for players…', `${todo.map(r => r.name).join(', ')} — reopen the controller to continue`, 3000);
    refreshHud(); refreshRoster(); broadcastState();
    return;
  }
  if (windyWeather() && G.cur) gust();
  // Farthest from the hole plays first (ties: roster order).
  let cur = live[0];
  for (const r of live) if (distToPin(r.pos) > distToPin(cur.pos) + 0.01) cur = r;
  if (G.cur && G.cur !== cur) G.cur.golfer.group.visible = false;
  G.cur = cur;
  // Aim along the hole: straight at the pin when it's in reach and in view, else round the dogleg.
  const tgt = playLine(G.hole, cur.pos, CLUB_DISTANCES[0].total);
  G.aim = Math.atan2(tgt.x - cur.pos.x, tgt.z - cur.pos.z);
  G.clubIdx = pickClub(G.hole, cur.pos, surfaceAt(G.hole, cur.pos.x, cur.pos.z) === 'green' || surfaceAt(G.hole, cur.pos.x, cur.pos.z) === 'fringe', tgt);
  G.turnId++;
  golferReset(cur.golfer);
  placeGolfer(cur.golfer, cur.pos, G.aim, CLUBS[G.clubIdx].putter);
  setPhase('aim');
  useBall(cur);
  updateAimGuide();
  refreshHud(); refreshRoster();
  sfx.turn();
  G.raise = 0;                                 // how high this player has had the club (lightning likes it high)
  banner(`${cur.name}'s turn`, `Stroke ${cur.strokes + 1}`, 1600, cur.color);
  if (!connected(cur.id)) waitForAway(cur);
  broadcastState();
}

// =====================================================================  practice range
// Its own rules: no par, no score, no penalties. Single player for now (the host; anyone else watches), but the
// turns already go round in order. The drill is picked on the phone, right on the turn: hitting from a bay on
// the tee line, or putts on the green.
const DRILLS = { range: { label: 'Range', sub: 'Hit from a bay: distance and line' }, putt: { label: 'Putting', sub: 'Putts of the length you set' } };
const PUTT_MAX = 20, WIND_MAX = 15;
const PRAC_WEATHER = ['sunny', 'rain', 'fog'];   // the wind is set by hand on the range: no gale or chaos
/** The range's settings, changed from the phone: putt length (0 = random), weather, wind speed and where it
 *  blows to (degrees from straight down the range, + = to the left). */
function setPractice(m) {
  const s = G.pracSet;
  if (m.putt != null) { s.putt = Math.max(0, Math.min(PUTT_MAX, Math.round(+m.putt) || 0)); s.spot = null; }
  if (m.spot !== undefined) s.spot = puttSpot(m.spot);
  if (PRAC_WEATHER.includes(m.weather)) s.weather = m.weather;
  if (m.wind != null) s.wind = Math.max(0, Math.min(WIND_MAX, Math.round(+m.wind) || 0));
  if (m.dir != null) s.dir = ((Math.round((+m.dir || 0) / 45) * 45) % 360 + 360) % 360;
  if (s.weather !== G.weather) {
    G.weather = s.weather; setWet(wetWeather());
    applyTheme(G.hole); buildWindFx(G.hole); warmUp();
  }
  pracWind();
  if (G.cur && G.phase === 'aim') {
    if ((m.putt != null || m.spot !== undefined) && G.curDrill === 'putt') return practiceSetup(G.cur);   // a new putt of that length, or from there
    useBall(G.cur); updateAimGuide();
  }
  refreshHud(); broadcastState();
}
/** A spot picked on the phone's green map, from the cup [dx, dz] (m): kept on the putting surface, 1-20 m out; null = none. */
function puttSpot(v) {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const h = PRACTICE, dx = +v[0], dz = +v[1];
  if (!isFinite(dx) || !isFinite(dz)) return null;
  const d = Math.hypot(dx, dz);
  if (d < 1 || d > PUTT_MAX) return null;
  const x = h.pin[0] + dx, z = h.pin[1] + dz;
  if (Math.hypot(x - h.green.c[0], z - h.green.c[1]) > h.green.r - 0.6) return null;
  return [Math.round(dx * 10) / 10, Math.round(dz * 10) / 10];
}
/** The putting green for the phone's map: its size, the cup, the slope and ridge (the phone works the heights out), the ball. */
function greenInfo(r) {
  const h = G.hole, T = h.terrain || {}, p = h.pin;
  return { r: h.green.r, c: [h.green.c[0] - p[0], h.green.c[1] - p[1]], s: T.greenSlope || [0, 0], tier: T.tier || null,
    ball: [Math.round((r.pos.x - p[0]) * 10) / 10, Math.round((r.pos.z - p[1]) * 10) / 10] };
}
function pracWind() {
  const s = G.pracSet, h = G.hole, a = Math.atan2(h.axis[0], h.axis[1]) + s.dir * Math.PI / 180;
  G.wind = G.windBase = { x: Math.sin(a) * s.wind, z: Math.cos(a) * s.wind, speed: s.wind };
  if (flagGroup) flagGroup.rotation.y = a - Math.PI / 2;
}
const drillChoices = (id) => Object.entries(DRILLS).map(([value, d], i) =>
  ({ type: 'drill', value, label: d.label, sub: d.sub, on: value === (G.drill.get(id) || 'range'), head: i ? undefined : 'Practice' }));
const pracOf = (r) => r.prac ||= { n: 0, best: 0, sum: 0, made: 0, tries: 0 };
function pracLine(r) {
  const P = pracOf(r), parts = [];
  if (P.n) parts.push(tl('Range: {n} balls · longest {b} m', { n: P.n, b: P.best }));
  if (P.tries) parts.push(tl('Putts holed {m}/{t}', { m: P.made, t: P.tries }));
  return parts.join(' · ') || tl('No balls hit yet');
}
// ---- swing and ball-flight analysis of each range ball (the report is drawn by I18N.swingReport)
/** The phone's swing timing, checked: back / down in ms, the top in degrees, hand speed in m/s. */
function cleanSw(sw) {
  if (!sw || typeof sw !== 'object') return null;
  const n = (v, lo, hi) => { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : null; };
  const o = { bk: n(sw.bk, 1, 8000), dn: n(sw.dn, 1, 3000), top: n(sw.top, 0, 720), hands: n(sw.hands, 0, 60) };
  return o.bk && o.dn ? o : null;
}
/** One tip for this ball, the most useful first: over-swinging, the face at impact, then the tempo. [text, vars] */
function swingTip(a) {
  if (a.power > 100) return ['Over-swung: stay within 100% for a straighter ball', {}];
  if (Math.abs(a.face) >= 6) return [a.face > 0 ? 'Face {d}° right at impact: let the forearms turn over through the ball'
    : 'Face {d}° left at impact: hold the release a little longer, face square through the ball', { d: Math.round(Math.abs(a.face)) }];
  if (a.tempo && a.tempo < 2) return ['Quick backswing (tempo {r}:1): take it back slower, about 3:1', { r: a.tempo.toFixed(1) }];
  if (a.tempo && a.tempo > 4.5) return ['Hesitant downswing (tempo {r}:1): swing through without stopping, about 3:1', { r: a.tempo.toFixed(1) }];
  if (Math.abs(a.side) > Math.max(8, a.total * 0.08)) return ['Square face, but off the line: check your aim and stance before the swing', {}];
  return ['Good ball: keep that rhythm', {}];
}
function analyseShot(r, total, side) {      // side: + = right of the line
  const S = G.swingInfo || {}, P = pracOf(r), sw = S.sw;
  const a = { club: CLUBS[G.clubIdx].name, carry: G.carry ?? total, total, side: Math.round(side * 10) / 10, apex: Math.round(G.apex || 0),
    power: Math.round((S.power || 0) * 100), face: Math.round(S.face || 0), curve: Math.round((S.curve || 0) * 100) / 100, lefty: !!S.lefty };
  if (sw) { a.bk = sw.bk; a.dn = sw.dn; a.tempo = Math.round(sw.bk / sw.dn * 10) / 10; if (sw.hands) a.hands = sw.hands; }
  a.tip = swingTip(a);
  P.last = a;
  (P.log ||= []).push([a.side, a.total, a.tempo || 0]);
  if (P.log.length > 40) P.log.shift();
}
/** This session's range balls in brief: how many, the average miss, the spread, how many straight, the tempo, and a tendency. */
function pracSummary(P) {
  const L = P?.log || [];
  if (!L.length) return null;
  const n = L.length, side = L.reduce((s, x) => s + x[0], 0) / n;
  const spread = Math.sqrt(L.reduce((s, x) => s + (x[0] - side) ** 2, 0) / n);
  const straight = Math.round(100 * L.filter(x => Math.abs(x[0]) <= Math.max(5, x[1] * 0.05)).length / n);
  const tp = L.filter(x => x[2]), tempo = tp.length ? Math.round(tp.reduce((s, x) => s + x[2], 0) / tp.length * 10) / 10 : 0;
  const tip = n >= 3 && side > 6 ? 'most balls finish right of the line' : n >= 3 && side < -6 ? 'most balls finish left of the line'
    : n >= 3 && spread > 15 ? 'the line varies a lot: the same swing every time' : '';
  return { n, side: Math.round(side * 10) / 10, spread: Math.round(spread), straight, tempo, tip };
}
/** The big screen's analysis panel: on the range, for the player on the turn (viewers draw it from the sync too). */
function refreshAna() {
  const el = $('anaPanel'), r = G.cur, P = r?.prac;
  const rep = G.practice && G.curDrill === 'range' && P?.last ? I18N.swingReport(P.last, pracSummary(P)) : null;
  el.classList.toggle('on', !!rep);
  if (!rep) return;
  const key = JSON.stringify([rep, I18N.lang]);
  if (el.dataset.k === key) return;
  el.dataset.k = key;
  el.innerHTML = '';
  for (const [cls, txt] of [['head', rep.head], ['line', rep.flight], ['line', rep.shape], ['line', rep.swing], ['tip', rep.tip], ['sum', rep.sum]]) {
    if (!txt) continue;
    const d = document.createElement('div'); d.className = cls; d.textContent = txt; el.append(d);
  }
}
function practiceTurn() {
  const live = G.roster.filter(r => connected(r.id));
  if (!live.length) {
    setPhase('waiting'); G.cur = null;
    banner('Waiting for players…', '', 3000);
    refreshHud(); refreshRoster(); broadcastState();
    return;
  }
  // round the roster in order, from the one after the last player
  const i0 = G.roster.indexOf(G.cur);
  let cur = live[0];
  for (let k = 1; k <= G.roster.length; k++) { const r = G.roster[(i0 + k) % G.roster.length]; if (live.includes(r)) { cur = r; break; } }
  if (G.cur && G.cur !== cur) G.cur.golfer.group.visible = false;
  G.cur = cur;
  practiceSetup(cur);                 // single player: no "whose turn" banner or chime, the next ball is just there
}
/** Put r at their drill: a bay on the tee line facing down the range, or a fresh putt on the green. */
function practiceSetup(r) {
  const h = G.hole, drill = G.curDrill = G.drill.get(r.id) || 'range', putter = CLUBS.findIndex(c => c.putter);
  for (const q of G.roster) if (q !== r) { q.ball.visible = false; q.markerOn = false; q.golfer.group.visible = false; }
  if (drill === 'putt') {
    const sp = G.pracSet.spot;
    let p = sp ? { x: h.pin[0] + sp[0], z: h.pin[1] + sp[1] } : null;   // the spot picked on the phone
    const want = G.pracSet.putt;                // 0: a random length each time
    for (let k = 0; k < 80 && !p; k++) {
      const a = Math.random() * Math.PI * 2, d = want || 1.5 + Math.random() * 6.5;
      const q = { x: h.pin[0] + Math.sin(a) * d, z: h.pin[1] + Math.cos(a) * d };
      if (Math.hypot(q.x - h.green.c[0], q.z - h.green.c[1]) < h.green.r - 1) p = q;
    }
    r.pos = p || { x: h.pin[0], z: h.pin[1] - 3 };
    G.aim = Math.atan2(h.pin[0] - r.pos.x, h.pin[1] - r.pos.z);
    G.clubIdx = putter;
  } else {
    const n = G.roster.length, i = G.roster.indexOf(r);
    r.pos = { x: h.tee[0] + Math.max(-6, Math.min(6, Math.round(i - (n - 1) / 2))) * 3.6, z: h.tee[1] };   // the middle bays
    G.aim = Math.atan2(h.axis[0], h.axis[1]);
    G.clubIdx = r.pracClub != null && !CLUBS[r.pracClub].putter ? r.pracClub : 0;   // the club they hit last
  }
  r.strokes = 0; r.holed = false; r.prev = null; r.ball.visible = true; r.markerOn = true;
  G.turnId++;
  golferReset(r.golfer);
  placeGolfer(r.golfer, r.pos, G.aim, CLUBS[G.clubIdx].putter);
  setPhase('aim');
  useBall(r);
  updateAimGuide();
  refreshHud(); refreshRoster();
  G.raise = 0;
  if (!connected(r.id)) waitForAway(r);
  broadcastState();
}
function practiceLanded() {
  stopDrama();
  const r = G.cur, b = G.ball, P = pracOf(r), from = G.shotFrom;
  let title, sub = '', color = '#fff';
  if (G.curDrill === 'putt') {
    P.tries++;
    if (b.state === 'holed') { P.made++; r.holed = true; r.pos = { x: G.hole.pin[0], z: G.hole.pin[1] }; title = 'In the hole!'; color = '#ffd84d'; sfx.cheer(); }
    else { r.pos = { x: b.p.x, z: b.p.z }; title = `${distToPin(r.pos).toFixed(1)} m left`; }
    sub = `Putts holed ${P.made}/${P.tries}`;
  } else {
    if (!CLUBS[G.clubIdx].putter) r.pracClub = G.clubIdx;
    const dx = b.p.x - from.x, dz = b.p.z - from.z, d = dirOf(G.shotDir);
    const total = Math.round(dx * d.x + dz * d.z), off = dx * d.z - dz * d.x;     // + = left of the line
    const s = b.state === 'water' ? 'water' : surfaceAt(G.hole, b.p.x, b.p.z);
    const line = Math.abs(off) < 1.5 ? 'dead straight' : `${Math.round(Math.abs(off))} m ${off > 0 ? 'left' : 'right'} of the line`;
    if (s === 'ob' || s === 'water') { title = 'Out of bounds!'; sub = 'No penalty on the range'; r.ball.visible = false; }
    else {
      P.n++; P.sum += total; P.best = Math.max(P.best, total);
      analyseShot(r, total, -off);
      title = `${total} m`; sub = G.carry != null ? `Carry ${G.carry} m · ${line}` : line;
      if (total >= P.best && P.n > 1) color = '#ffd84d';
      r.pos = { x: b.p.x, z: b.p.z };
    }
  }
  banner(title, sub, 2400, color);
  setPhase('result');
  refreshHud(); refreshRoster(); broadcastState();
  G.timer = setTimeout(() => { trailReset(); nextTurn(); }, 2700);
}

function takeShot(power, curve, lefty = false) {
  // Over-swinging (> 100%) adds a little extra but makes the shot wild.
  if (power > 1) {
    const over = power - 1;
    curve += (Math.random() - 0.5) * over * 4;
    power = 1 + over * 0.35;
  }
  toViewers({ type: 'vshot', power, curve, lefty, wt: G.wt || 0 });
  swingShot(power, curve, lefty);
  lightningCheck(power);
}
/** Chaos: the higher the club went up this turn, the likelier lightning finds it (+1 stroke). A canned
 *  backswing (no live pose from the phone) counts as high as the power it hit with. */
function lightningCheck(power) {
  const r = G.cur;
  if (G.weather !== 'chaos' || !r || G.practice || r.strokes >= MAX_STROKES - 1) return;
  const raise = Math.max(G.raise || 0, CLUBS[G.clubIdx].putter ? 0 : Math.min(1, power) * 1.6);
  const h = Math.max(0, Math.min(1, (raise - 0.5) / 2));     // 0.5 rad and below: safe .. 2.5 rad: as high as it gets
  if (Math.random() >= STRIKE_P * h * h) return;
  r.strokes++;
  wx.strike(r.pos.x, r.pos.z);
  wx.struck(r.pos.x, r.pos.z);
  banner(`${r.name} was struck by lightning!`, '+1 penalty stroke', 3200, '#ffe066');
  toPlayer(r.id, { type: 'struck' });
  refreshHud(); refreshRoster(); broadcastState();
}

function swingShot(power, curve, lefty) {
  const r = G.cur, club = CLUBS[G.clubIdx];
  G.turnId++;
  setPhase('swing');
  setMapBig(false);
  duckMusic(true);
  aimLine.visible = aimRing.visible = false;
  const gf = r.golfer;
  const back = club.putter ? -0.55 : -2.3;
  const wasLive = liveActive(gf);
  gf.queue = []; gf.seg = null; gf.live = null;
  const heard = G.liveSw?.done;                // the whoosh already started from the phone's live downswing
  G.liveSw = null;
  if (wasLive) {
    // The phone already swung through impact: the ball leaves now, the club snaps through the last bit.
    // Without an early whoosh (e.g. a drag on the swing pad) a short one rides along with the strike.
    golferTo(gf, 0, 0.03, (t) => t * t);
    if (!heard) whoosh(0, power, !!club.putter, 0.03);
  } else {
    // no live pose: a canned backswing and downswing, whoosh peaking just before contact
    const down = club.putter ? 0.22 : 0.2;
    let toImpact = down;
    if (gf.angle > back * 0.8) {
      golferTo(gf, back, club.putter ? 0.35 : 0.3);
      toImpact += club.putter ? 0.35 : 0.3;
      if (!club.putter) noise(0.3, 500, 0.06, 'lowpass');            // clothes rustling on the backswing
    }
    golferTo(gf, 0, down, (t) => t * t, () => launchBall(power, curve, lefty));
    whoosh(toImpact - 0.26, power, !!club.putter, 0.24);
  }
  golferTo(gf, club.putter ? 0.6 : 2.6, club.putter ? 0.3 : 0.35, (t) => 1 - (1 - t) * (1 - t));
  broadcastState();
  if (wasLive) launchBall(power, curve, lefty);
}

// Putts have no sidespin, so the face angle steers the start line instead
// (a real putter face sets most of the start direction).
const PUTT_FACE_K = 0.6, PUTT_FACE_MAX = 5;   // start-line degrees per face degree, cap

function launchBall(power, curve, lefty = false) {
  const r = G.cur, club = CLUBS[G.clubIdx];
  const surf = surfaceAt(G.hole, r.pos.x, r.pos.z);
  const { lie, spinLie } = lieFor(surf, club);
  const bm = useBall(r), full = !club.putter;               // the ball's distance and curve act on full swings
  if (full) curve *= bm.curve;
  G.shotWind = { x: G.wind.x * bm.wind, z: G.wind.z * bm.wind, speed: G.wind.speed * bm.wind };
  const face = curve * 14;                                  // degrees, + = ball goes right
  const off = club.putter ? Math.max(-PUTT_FACE_MAX, Math.min(PUTT_FACE_MAX, face * PUTT_FACE_K)) : 0;
  const L = launch(club, Math.max(0.02, power), G.aim - off * Math.PI / 180, lie * (full ? bm.speed : 1), curve, spinLie);
  G.faceShot = { f: face, l: lefty, putter: !!club.putter, off, t: performance.now() };
  G.ball = { p: { x: r.pos.x, y: heightAt(G.hole, r.pos.x, r.pos.z), z: r.pos.z }, ...L, landed: null, t0: G.wt || 0, t: 0 };
  if (!WATCH) recordShot(r, bm, power);
  r.prev = { ...r.pos };
  r.strokes++;
  G.shotFrom = { ...r.pos };
  G.shotDir = G.aim;
  resetFlightCam(G.aim);
  G.flightT = 0; G.simT = 0; G.simAcc = 0;
  G.mmTrail = [{ x: r.pos.x, z: r.pos.z }];
  G.carry = null; G.apex = 0; G.apexY0 = G.ball.p.y;
  trailReset();
  r.markerOn = false;
  impactSound(club, power, surf);
  impactFx({ x: r.pos.x, y: G.ball.p.y, z: r.pos.z }, power, !!club.putter);
  G.bigHit = !club.putter && power >= 0.95;
  // Look ahead: where will this ball go? Used for the camera and the dramatic close-up.
  const putt = !!club.putter, from = { ...r.pos }, strokes = r.strokes, par = G.hole.par;
  G.pred = predictShot(G.ball, (pr) => {
    const len = Math.hypot(pr.stop.x - from.x, pr.stop.z - from.z);
    pr.dramatic = !pr.wet && (
      (pr.holed && (strokes === 1 || strokes <= par - 2)) ||                  // hole-in-one / eagle or better
      (pr.holed && !putt) ||                                                  // chip-in
      (pr.holed && putt && len >= 6) ||                                       // long putt drops
      (!pr.holed && pr.minCup < CUP_R + 0.12 && pr.endT - pr.minCupT < 3.5 && (!putt || len >= 3)));  // agonising near miss
  });
  stopDrama();
  setPhase('flight');
  refreshHud(); refreshRoster(); broadcastState();
}

function updateFlight(dt) {
  const r = G.cur, b = G.ball;
  G.flightT += dt;
  if (G.pred && !G.pred.done) predictMore(G.pred, 1200);
  if (G.pred?.dramatic && !drama.on && !G.pred.dramaDone && G.pred.endT - G.simT <= 3 && G.simT > 0.4) {
    G.pred.dramaDone = true; startDrama();
  }
  // a near miss: once it has gone by the cup (lipped out, slid past) the close-up has nothing left to show
  if (drama.on && G.pred?.done && !G.pred.holed && G.simT > G.pred.minCupT + 0.25) stopDrama();
  const step = 1 / 120;
  G.simAcc = (G.simAcc || 0) + dt;
  let n = Math.min(240, Math.floor(G.simAcc / step + 1e-9));
  G.simAcc -= n * step;
  fxLocal++;
  try {
  while (n-- > 0 && (b.state === 'air' || b.state === 'roll')) {
    const vy = b.v?.y ?? 0, sp = Math.hypot(b.v?.x ?? 0, b.v?.z ?? 0), air = b.state === 'air';
    b.pp = { x: b.p.x, y: b.p.y, z: b.p.z };
    const ev = stepBall(b, G.hole, G.shotWind || G.wind, step, trees);
    if (b.state === 'air') G.apex = Math.max(G.apex || 0, b.p.y - (G.apexY0 ?? 0));
    G.simT += step;
    const putter = CLUBS[G.clubIdx].putter;
    if (ev === 'tree') sfx.tree();
    else if (ev === 'leaves') sfx.leaves();
    else if (ev === 'prop') sfx.thud();
    else if (ev === 'land') {
      sfx.bounce();
      const s = surfaceAt(G.hole, b.p.x, b.p.z);
      groundBurst(b.p, s, Math.min(1, (-vy + sp * 0.3) / 25), { x: b.v.x / (sp || 1), z: b.v.z / (sp || 1) });
      if (!putter) {
        const carry = Math.round(Math.hypot(b.p.x - G.shotFrom.x, b.p.z - G.shotFrom.z));
        if (G.carry == null) G.carry = carry;
        const big = carry >= 220;
        worldTag(b.p, big ? `🔥 ${carry} m` : `${carry} m`, { color: big ? '#ffd84d' : '#fff', size: big ? 52 : 40 });
      }
    } else if (ev === 'bounce') { sfx.bounce(); if (-vy > 3) groundBurst(b.p, surfaceAt(G.hole, b.p.x, b.p.z), 0.25); }
    else if (ev === 'water') {
      sfx.splash(); groundBurst(b.p, b.hazard === 'lava' ? 'lava' : 'water', 1);
    }
    else if (ev === 'holed') sfx.cup(Math.hypot(sp, vy), air);
    else if (ev === 'lip') { sfx.bounce(); b.lipOut = true; }
  }
  // "Lip out!" once the ball is clear of the cup: slowed by the lip, it often drops in after all
  if (b.lipOut && (b.state === 'holed' || Math.hypot(b.p.x - G.hole.pin[0], b.p.z - G.hole.pin[1]) > CUP_R * 1.5)) {
    b.lipOut = false;
    if (b.state !== 'holed') banner('Lip out!', '', 1200, '#ffd84d');
  }
  } finally { fxLocal--; }
  if (G.flightT > 30 && (b.state === 'air' || b.state === 'roll')) b.state = 'stop';
  G.mmTrail.push({ x: b.p.x, z: b.p.z });
  if (b.state === 'holed') r.ball.position.set(b.p.x, heightAt(G.hole, b.p.x, b.p.z) + 0.09, b.p.z);  // then sinks in the frame loop
  else if (b.pp && (b.state === 'air' || b.state === 'roll')) {
    // between two physics steps: draw the ball where it is *now*, so it moves evenly every frame
    const u = Math.min(1, G.simAcc / step);
    r.ball.position.set(b.pp.x + (b.p.x - b.pp.x) * u, b.pp.y + (b.p.y - b.pp.y) * u + 0.09, b.pp.z + (b.p.z - b.pp.z) * u);
  } else r.ball.position.set(b.p.x, b.p.y + 0.09, b.p.z);
  if (b.state === 'air' || (b.state === 'roll' && G.flightT < 15)) trailPush(r.ball.position.clone().setY(r.ball.position.y - 0.09));
  if (b.state !== 'air' && b.state !== 'roll') resolveShot();
}

function resolveShot() {
  if (G.replay) return reelLanded();
  if (WATCH) return viewerLanded();
  if (G.practice) return practiceLanded();
  stopDrama();
  const r = G.cur, b = G.ball;
  const club = CLUBS[G.clubIdx];
  const moved = Math.hypot(b.p.x - G.shotFrom.x, b.p.z - G.shotFrom.z);
  let title, sub = club.putter ? '' : `${Math.round(moved)} m`, color = '#fff', penalty = false;
  if (b.state === 'holed') {
    r.holed = true;
    r.pos = { x: G.hole.pin[0], z: G.hole.pin[1] };
    title = scoreName(r.strokes, G.hole.par);
    if (r.strokes < G.hole.par || r.strokes === 1) { color = '#ffd84d'; sfx.cheer(); }
    if (r.strokes < G.hole.par && r.shots?.length)            // under par: a highlight for the end of the match
      G.reel.push({ hole: HOLES.indexOf(G.hole), n: G.holeIdx + 1, id: r.id, strokes: r.strokes, par: G.hole.par, shots: r.shots.slice(-2) });
    sub = `${r.name} · ${r.strokes} stroke${r.strokes > 1 ? 's' : ''}`;
  } else {
    const s = b.state === 'water' ? 'water' : surfaceAt(G.hole, b.p.x, b.p.z);
    if (s === 'water' || s === 'ob') {
      penalty = true;
      r.strokes++;
      r.ball.visible = false;
      title = s === 'water' ? (b.hazard === 'lava' ? 'Into the lava!' : themeOf(G.hole).liquid?.opacity === 1 ? 'Into the chocolate!' : 'Splash!') : 'Out of bounds!';
      sub = '+1 penalty stroke';
      color = '#ff8a7a';
    } else {
      r.pos = { x: b.p.x, z: b.p.z };
      const d = distToPin(r.pos);
      title = { green: d < 3 ? 'Great shot!' : 'On the green', fairway: 'Fairway', tee: 'Fairway', rough: 'Rough', sand: 'Bunker!' }[s] || SURFACES[s].label;
      if (club.putter) sub = d < 0.01 ? '' : `${d.toFixed(1)} m left`;
      else sub += ` · ${Math.round(d)} m to the pin`;
    }
    if (!r.holed && r.strokes >= MAX_STROKES) {
      r.holed = true; r.strokes = MAX_STROKES;
      title = 'Picked up'; sub = `Max ${MAX_STROKES} strokes`;
    }
  }
  banner(title, sub, 2400, color);
  setPhase('result');
  refreshHud(); refreshRoster(); broadcastState();
  G.timer = setTimeout(() => {
    if (penalty && r.prev) r.pos = { ...r.prev };
    r.ball.visible = !r.holed;
    r.markerOn = !r.holed;
    trailReset();
    nextTurn();
  }, 2800);
}

function endHole() {
  clearTimeout(G.timer);
  for (const r of G.roster) r.scores[G.holeIdx] = r.holed ? r.strokes : Math.max(r.strokes, G.hole.par + 4);
  G.cur = null;
  for (const r of G.roster) r.golfer.group.visible = false;
  setPhase('scorecard');
  refreshHud(); refreshRoster();
  showScorecard(false);
  broadcastState();
  G.timer = setTimeout(advanceHole, 15000);
}

function advanceHole() {
  clearTimeout(G.timer);
  G.holeIdx++;
  if (G.holeIdx >= G.round.length) return finishGame();
  startHole();
}

const FINAL_HOLD = 15000;   // the final standings stay up this long, then everyone is back in the lobby
function finishGame() {
  const clips = !G.replay && G.reel?.length ? pickReel(G.reel) : null;
  if (clips) { G.reel = []; return startReel(clips); }   // the highlights first, then the standings
  setPhase('final');
  showScorecard(true);
  sfx.cheer();
  broadcastState();
  clearTimeout(G.timer);
  G.timer = setTimeout(endMatch, FINAL_HOLD);
}
/** After a match: back to the lobby, same players, to pick balls, weather and course for the next one. */
function endMatch() {
  if (G.phase === 'final') backToLobby('Match over', 'Pick your ball and play again');
}

// =====================================================================  highlights
// Every shot is kept as played (ball, wind, turf): the physics is deterministic, so it flies the same way
// again. A hole finished under par puts its last two shots on the reel, played after the last hole.
const REEL_MAX = 5;
function recordShot(r, bm, power) {
  (r.shots ||= []).push({ ball: structuredClone(G.ball), wind: { ...G.shotWind }, flag: { ...G.wind }, wet: [bm.wet, bm.drag],
    ci: G.clubIdx, aim: G.aim, from: { ...r.pos }, power, weather: G.weather });
}
/** The best few (furthest under par, earliest first on a tie), in the order they were played. */
const pickReel = (reel) => reel.map((c, i) => ({ c, i }))
  .sort((a, b) => (a.c.strokes - a.c.par) - (b.c.strokes - b.c.par) || a.i - b.i)
  .slice(0, REEL_MAX).sort((a, b) => a.i - b.i).map(x => x.c);
function startReel(clips) {
  clearTimeout(G.timer); stopDrama(); setMapBig(false);
  G.replay = { clips, i: -1, weather: G.weather, wind: G.wind,
    saved: G.roster.map(r => [r, { pos: r.pos, holed: r.holed, vis: r.ball.visible, marker: r.markerOn }]) };
  for (const r of G.roster) { r.ball.visible = false; r.markerOn = false; r.golfer.group.visible = false; }
  G.cur = null; aimLine.visible = aimRing.visible = false;
  setPhase('reel');
  $('scorecard').classList.remove('on'); $('hud').classList.remove('on');
  $('reelHead').textContent = tl('Highlights'); $('reelTxt').textContent = '';
  $('reelSkip').textContent = tl('Skip'); $('reelSkip').style.display = WATCH ? 'none' : '';
  $('reel').classList.add('on');
  if (!WATCH) { toViewers({ type: 'vreel', clips }); broadcastState(); }
  banner('Highlights', '', 1800, '#ffd84d');
  G.timer = setTimeout(nextClip, 900);
}
function nextClip() {
  const R = G.replay;
  if (!R) return;
  const c = R.clips[++R.i];
  if (!c) return endReel();
  const h = HOLES[c.hole], r = G.roster.find(q => q.id === c.id);
  if (!h || !r) return nextClip();
  Object.assign(R, { c, r, shot: -1 });
  prepareGroundSoon(h, () => {
    if (G.replay !== R || R.c !== c) return;
    const w = c.shots[0].weather;
    if (h !== G.hole) { snapCover(); G.hole = h; G.weather = w; buildHole(h); warmUp(revealHole); }
    else if (w !== G.weather) { G.weather = w; applyTheme(h); buildWindFx(h); }
    const nx = R.clips[R.i + 1];
    if (nx) prepareGroundSoon(HOLES[nx.hole]);
    $('reelTxt').textContent = `${tl('Hole {n}', { n: c.n })} · ${r.name} · ${tl(scoreName(c.strokes, c.par))}`;
    $('reelTxt').style.color = r.color;
    clipShot();
  });
}
function clipShot() {
  const R = G.replay;
  if (!R) return;
  const s = R.c.shots[++R.shot];
  if (!s) { nextClip(); return; }
  const r = R.r, putter = !!CLUBS[s.ci].putter;
  for (const q of G.roster) if (q !== r) { q.ball.visible = false; q.golfer.group.visible = false; q.markerOn = false; }
  G.cur = r; G.clubIdx = s.ci; G.aim = s.aim; G.wind = s.flag; G.shotWind = s.wind;
  if (flagGroup) flagGroup.rotation.y = Math.atan2(s.flag.x, s.flag.z) - Math.PI / 2;
  setWet(s.wet[0], s.wet[1]);
  r.pos = { ...s.from }; r.holed = false; r.ball.visible = true; r.markerOn = false;
  golferReset(r.golfer); r.golfer.group.visible = true; placeGolfer(r.golfer, r.pos, s.aim, putter);
  trailReset(); stopDrama();
  setPhase('swing');                           // the camera stands behind the ball, as on the turn
  G.camCut = true;
  G.timer = setTimeout(() => {
    if (G.replay !== R) return;
    const gf = r.golfer, up = putter ? 0.35 : 0.3, down = putter ? 0.22 : 0.2;
    golferTo(gf, putter ? -0.55 : -2.3, up);
    golferTo(gf, 0, down, (t) => t * t, () => { if (G.replay === R) clipLaunch(s); });
    golferTo(gf, putter ? 0.6 : 2.6, putter ? 0.3 : 0.35, (t) => 1 - (1 - t) * (1 - t));
    whoosh(up + down - 0.26, Math.min(1, s.power), putter, 0.24);
  }, R.shot ? 900 : 1500);
}
function clipLaunch(s) {
  const club = CLUBS[s.ci];
  G.ball = structuredClone(s.ball);
  G.shotFrom = { ...s.from }; G.shotDir = s.aim;
  resetFlightCam(s.aim);
  G.flightT = 0; G.simT = 0; G.simAcc = 0;
  G.mmTrail = [{ x: s.from.x, z: s.from.z }];
  trailReset();
  impactSound(club, s.power, surfaceAt(G.hole, s.from.x, s.from.z));
  impactFx({ x: s.from.x, y: G.ball.p.y, z: s.from.z }, s.power, !!club.putter);
  G.bigHit = !club.putter && s.power >= 0.95;
  G.pred = predictShot(G.ball, (pr) => { pr.dramatic = pr.holed && !pr.wet; });
  stopDrama();
  setPhase('flight');
}
function reelLanded() {
  stopDrama();
  const R = G.replay, r = G.cur, b = G.ball;
  setPhase('result');
  if (b.state === 'holed') {
    r.holed = true; r.pos = { x: G.hole.pin[0], z: G.hole.pin[1] };
    banner(scoreName(R.c.strokes, R.c.par), r.name, 2400, '#ffd84d');
    sfx.cheer();
  } else r.pos = { x: b.p.x, z: b.p.z };
  G.timer = setTimeout(clipShot, R.shot < R.c.shots.length - 1 ? 1000 : 2800);
}
/** The reel is over (or skipped): everything back as it was, then the final standings. */
function endReel() {
  const R = G.replay;
  if (!R) return;
  G.replay = null;
  clearTimeout(G.timer); stopDrama();
  for (const [r, s] of R.saved) { r.pos = s.pos; r.holed = s.holed; r.ball.visible = s.vis; r.markerOn = s.marker; r.golfer.group.visible = false; }
  G.cur = null; G.weather = R.weather; G.wind = R.wind;
  setWet(wetWeather());
  trailReset();
  setPhase('reel');
  $('reel').classList.remove('on'); $('hud').classList.add('on');
  if (!WATCH) finishGame();
}

// =====================================================================  UI
let bannerTimer = null;
function banner(title, sub = '', ms = 2000, color = '#fff') {
  mirrorFx('banner', [title, sub, ms, color]);
  const el = $('banner');
  el.textContent = tl(title);
  el.style.color = color;
  if (sub) { const s = document.createElement('small'); s.textContent = tl(sub); s.style.color = '#fff'; el.append(s); }
  el.classList.add('on');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.remove('on'), ms);
}

/** Lobby background: the chosen course's first hole. Its ground is prepared in small slices while the
 *  current one keeps flying by, then it swaps in (picking courses quickly only builds the last one). */
let previewWant = null;
function previewCourse() {
  const C = COURSES[G.courseIdx];
  if (G.phase !== 'lobby') return;
  // a single course shows its first hole; the mixed ones (Grand Tour, random rounds) a random hole each time
  const mixed = !C.holes || C.holes.length > 4;
  const pool = HOLES.filter(x => x !== G.hole && x !== previewWant && !x.practice);
  const h = previewWant = mixed ? pool[Math.floor(Math.random() * pool.length)] : HOLES[C.holes[0]];
  prepareGroundSoon(h, () => { if (previewWant === h) lobbySwap(h); });   // worked out off the page meanwhile
}
/** The old course's last picture covers the swap. Shaders the new course is the first to need compile on
 *  the driver's threads meanwhile (instant when they're all known); then it's drawn once under the picture
 *  (uploading its ground) and dissolves in on the next frame. A pick made while shaders compile waits for
 *  them (its build would pull the materials out from under the compile). */
let lobbyCompiling = 0, lobbyNext = null;   // while compiling, frame() doesn't draw (it would wait for them)
function lobbySwap(h) {
  if (G.phase !== 'lobby' || G.hole === h) { snapReveal(); return; }
  if (lobbyCompiling) { lobbyNext = h; return; }
  snapCover();
  G.hole = h; G.weather = 'sunny'; setWet(false); buildHole(h);
  broadcastState();                          // viewer screens switch along
  const tok = lobbyCompiling = Math.random() + 1, done = () => {
    if (lobbyCompiling !== tok) return;
    lobbyCompiling = 0;
    const n = lobbyNext; lobbyNext = null;
    if (n && n === previewWant && n !== h) { lobbySwap(n); return; }
    if (previewWant !== h || G.hole !== h) return;
    renderer.render(scene, camera);
    requestAnimationFrame(() => { if (previewWant === h) snapReveal(); });
  };
  compileAsync(scene, camera).then(done, done);
  setTimeout(done, 3000);                    // never hold the picture for long, whatever happens
}
/** Cover the 3D view with a still of what's on screen now (including what's left of a dissolve still
 *  running); it keeps drifting slowly, on the compositor, however busy the page gets underneath. */
const snapEl = $('swapSnap'), snapCtx = snapEl.getContext('2d'), snapPrev = document.createElement('canvas');
let snapTimer = 0;
function snapCover() {
  clearTimeout(snapTimer);
  if (snapEl.classList.contains('on') && !snapEl.classList.contains('out')) return;   // still fully covered
  if (warming || lobbyCompiling) return;       // nothing can be drawn to copy now; the screen holds its last picture anyway
  const src = renderer.domElement, w = src.width, hh = src.height;
  const cs = getComputedStyle(snapEl), op = snapEl.classList.contains('on') ? +cs.opacity : 0;
  if (op > 0.01) {                             // a dissolve is under way: keep its picture to lay over the scene
    snapPrev.width = snapEl.width; snapPrev.height = snapEl.height;
    snapPrev.getContext('2d').drawImage(snapEl, 0, 0);
  }
  const k = op > 0.01 && cs.transform !== 'none' ? new DOMMatrix(cs.transform).a : 1;
  if (snapEl.width !== w || snapEl.height !== hh) { snapEl.width = w; snapEl.height = hh; }
  renderer.render(scene, camera);              // a WebGL canvas can only be copied right after drawing it
  snapCtx.globalAlpha = 1;
  snapCtx.drawImage(src, 0, 0);
  if (op > 0.01) {
    snapCtx.globalAlpha = op;
    snapCtx.setTransform(k, 0, 0, k, w / 2 * (1 - k), hh / 2 * (1 - k));   // its drift, scaled about the middle
    snapCtx.drawImage(snapPrev, 0, 0, w, hh);
    snapCtx.setTransform(1, 0, 0, 1, 0, 0);
  }
  snapEl.classList.remove('on', 'out'); void snapEl.offsetWidth; snapEl.classList.add('on');   // restart the drift
}
/** A new hole is built and its shaders ready: let the frame loop draw it once, then dissolve the cover. */
const revealHole = () => requestAnimationFrame(() => requestAnimationFrame(snapReveal));
function snapReveal() {
  if (!snapEl.classList.contains('on') || snapEl.classList.contains('out')) return;
  snapEl.classList.add('out');
  snapTimer = setTimeout(() => {                       // done: let the full-size copies go
    snapEl.classList.remove('on', 'out');
    snapEl.width = snapEl.height = snapPrev.width = snapPrev.height = 0;
  }, 250);
}
/** The big corner title (course name in the lobby, game name on the start screen) slides in. */
function slideCourseIn(id = 'lobbyCourse') {
  const cl = $(id);
  cl.classList.remove('swap'); void cl.offsetWidth; cl.classList.add('swap');   // restart the animation
}
function refreshLobby() {
  reportRoom();                                  // the room list sees who joined and the course
  const C = COURSES[G.courseIdx], cl = $('lobbyCourse');            // the course shown behind the panel
  if (cl.dataset.c !== `${G.courseIdx}${G.weatherPick}${I18N.lang}`) {
    const fresh = cl.dataset.c != null;            // not the first fill: animate the change
    cl.dataset.c = `${G.courseIdx}${G.weatherPick}${I18N.lang}`;
    cl.innerHTML = '';
    const b = document.createElement('b'), s = document.createElement('span'), w = document.createElement('span');
    b.textContent = tl(C.name); s.textContent = tl(C.desc);
    w.textContent = C.practice ? '' : G.weatherPick === 'random' ? oddsText() : tl(wLabel(WEATHER_PICKS[G.weatherPick]));   // random: just the odds; the range sets its own
    cl.append(b, s, w);
    if (fresh) slideCourseIn();
  }
  const slots = $('slots');
  slots.innerHTML = '';
  const ps = [...G.players.values()].filter(p => p.connected);
  for (let i = 0, n = MODE === 'practice' ? 1 : MAX_PLAYERS; i < n; i++) {   // the range is single player
    const p = ps[i];
    const d = document.createElement('div');
    d.className = 'slot' + (p ? ' filled' : '');
    if (p) {
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = p.color;
      const n = document.createElement('span'); n.textContent = p.name;
      d.append(dot, n);
      if (p.id === hostId()) {                       // a crown keeps long names readable in the narrow panel
        const c = document.createElement('span'); c.textContent = '👑'; c.title = tl(' (host)').trim().replace(/^[(（]\s*|\s*[)）]$/g, '');
        d.append(c);
      }
    } else d.textContent = tl('Player {n}', { n: i + 1 });
    slots.append(d);
  }
  refreshLineup();
}

function refreshRoster() {
  const box = $('roster');
  box.innerHTML = '';
  if (ROOM && MODE !== 'local') {
    const d = document.createElement('div'); d.className = 'room';
    d.textContent = tl('Room {code}', { code: ROOM });
    box.append(d);
  }
  for (const r of G.roster) {
    const d = document.createElement('div');
    if (!connected(r.id)) d.className = 'off';
    if (!connected(r.id) && r.awaySince) d.title = tl('away');
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = r.color;
    const n = document.createElement('span');
    const tp = totalOf(r) - parOf(r);
    n.textContent = G.practice ? `${r.name} — ${pracLine(r)}` : `${r.name} — ${r.holed ? '✔' : ''} ${r.strokes} (${tp > 0 ? '+' + tp : tp === 0 ? 'E' : tp})`;
    if (G.cur === r) n.style.fontWeight = '800';
    d.append(dot, n); box.append(d);
  }
}

function refreshHud() {
  const h = G.hole;
  refreshAna();
  $('hiHole').textContent = G.practice ? tl('Practice Range') : tl('Hole {n} · Par {p}', { n: G.holeIdx + 1, p: h.par });
  const r = G.cur;
  const tn = $('turnName');
  tn.innerHTML = '';
  if (r) {
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = r.color;
    const n = document.createElement('span'); n.textContent = G.practice ? `${r.name} · ${tl(DRILLS[G.curDrill]?.label || '')}`
      : tl('{name} · Stroke {n}', { name: r.name, n: Math.min(r.strokes + (G.phase === 'aim' ? 1 : 0), MAX_STROKES) });
    tn.append(dot, n);
    const dh = heightAt(h, h.pin[0], h.pin[1]) - heightAt(h, r.pos.x, r.pos.z);
    const elev = Math.abs(dh) >= 0.3 ? ' · ' + tl(dh > 0 ? '▲ uphill {h} m' : '▼ downhill {h} m', { h: Math.abs(dh).toFixed(1) }) : '';
    $('hiDist').textContent = G.practice && G.curDrill === 'range' ? tl('Range') + ' · ' + pracLine(r)
      : tl('{d} m to pin', { d: distToPin(r.pos).toFixed(distToPin(r.pos) < 20 ? 1 : 0) }) + (G.practice ? '' : elev);
    $('hiLie').textContent = tl('Lie: {s}', { s: tl(SURFACES[surfaceAt(h, r.pos.x, r.pos.z)].label) });
    const c = CLUBS[G.clubIdx];
    $('clubBox').innerHTML = '';
    $('clubBox').append(tl(c.name));
    const sm = document.createElement('small');
    sm.textContent = c.putter ? tl('Gentle swing for short putts') : tl('Full swing ≈ {d} m', { d: Math.round(CLUB_DISTANCES[G.clubIdx].total) });
    $('clubBox').append(sm);
    $('clubBox').style.display = G.phase === 'aim' || G.phase === 'swing' ? 'block' : 'none';
  } else {
    $('hiDist').textContent = G.practice ? tl('Range or putting: pick on your phone') : tl('{d} m', { d: Math.round(Math.hypot(h.pin[0] - h.tee[0], h.pin[1] - h.tee[1])) });
    $('hiLie').textContent = tl(h.name);
    $('clubBox').style.display = 'none';
  }
  $('windTxt').textContent = G.wind.speed < 0.3 ? tl('Calm') : `${G.wind.speed.toFixed(1)} m/s`;
  const w = WEATHERS[G.weather] || WEATHERS.sunny;
  $('weatherTxt').textContent = tl(wLabel(w));
  $('windArrow').style.visibility = G.wind.speed < 0.3 ? 'hidden' : 'visible';
}

/** L key: switch the big screen between 中文 and English (phones choose their own in Settings). */
function switchLang() {
  I18N.setLang(I18N.lang === 'zh' ? 'en' : 'zh');
  refreshLobby(); refreshSpotifyLine(); refreshRoster(); refreshRoomLine();
  if (G.hole && $('hud').classList.contains('on')) refreshHud();
  if ($('scorecard').classList.contains('on')) showScorecard(G.phase === 'final');
  fmKey = '';
  toast(I18N.lang === 'zh' ? '語言：中文' : 'Language: English');
}

function showScorecard(final) {
  $('scorecard').classList.add('on');
  $('scTitle').textContent = final ? tl('Final Scorecard') : tl('Hole {n} complete', { n: G.holeIdx + 1 });
  const ranked = [...G.roster].sort((a, b) => (totalOf(a) - parOf(a)) - (totalOf(b) - parOf(b)));
  $('scSub').textContent = final && ranked.length ? tl('🏆 {name} wins!', { name: ranked[0].name }) : tl('Next hole starting soon… (host can skip on their phone)');
  const t = document.createElement('table'); t.className = G.round.length > 18 ? 'sc wide xwide' : G.round.length > 9 ? 'sc wide' : 'sc';
  const head = document.createElement('tr');
  const cells = [tl('Hole'), ...G.round.map((_, i) => i + 1), tl('Total')];
  for (const c of cells) { const th = document.createElement('th'); th.textContent = c; head.append(th); }
  t.append(head);
  const parRow = document.createElement('tr');
  for (const c of [tl('Par'), ...G.round.map(h => h.par), G.round.reduce((a, h) => a + h.par, 0)]) { const td = document.createElement('td'); td.textContent = c; parRow.append(td); }
  t.append(parRow);
  for (const r of ranked) {
    const tr = document.createElement('tr');
    const n = document.createElement('td'); n.textContent = r.name; n.style.color = r.color; n.style.fontWeight = '800';
    n.style.textShadow = '0 0 1px #000';
    tr.append(n);
    G.round.forEach((h, i) => {
      const td = document.createElement('td');
      const s = r.scores[i];
      td.textContent = s == null ? '–' : s;
      if (s != null) td.className = s < h.par ? 'under' : s > h.par ? 'over' : '';
      tr.append(td);
    });
    const tp = totalOf(r) - parOf(r);
    const tot = document.createElement('td'); tot.className = 'tot';
    tot.textContent = `${totalOf(r)} (${tp > 0 ? '+' + tp : tp === 0 ? 'E' : tp})`;
    tr.append(tot);
    t.append(tr);
  }
  $('scTable').innerHTML = '';
  $('scTable').append(t);
}

function updateAimGuide() {
  if (G.weather === 'fog') { aimLine.visible = aimRing.visible = false; G.aimLand = null; return; }   // in fog you aim by eye
  const r = G.cur, club = CLUBS[G.clubIdx];
  const h = G.hole, d = dirOf(G.aim);
  const pts = [];
  if (club.putter) {
    // straight line along the ground (the grid shows the break)
    const len = Math.max(1, Math.min(30, distToPin(r.pos)));
    for (let t = 0; t <= len + 0.01; t += 0.5) {
      const x = r.pos.x + d.x * t, z = r.pos.z + d.z * t;
      pts.push(v3(x, heightAt(h, x, z) + 0.06, z));
    }
    aimRing.visible = false;
    G.aimLand = null;
  } else {
    // predicted full-power flight arc (no wind / curve)
    const surf = surfaceAt(h, r.pos.x, r.pos.z);
    const { lie, spinLie } = lieFor(surf, club);
    const st = { path: [] }, bm = ballMods(r);
    setWet(bm.wet, bm.drag);
    const sim = simulateShot(h, r.pos, club, 1, G.aim, lie * bm.speed, null, 0, spinLie, st);
    for (const p of st.path) pts.push(v3(p.x, p.y + 0.06, p.z));
    pts.push(v3(sim.land.x, heightAt(h, sim.land.x, sim.land.z) + 0.06, sim.land.z));
    aimRing.position.set(sim.land.x, heightAt(h, sim.land.x, sim.land.z) + 0.15, sim.land.z);
    aimRing.material.color.set(r.color);
    aimRing.visible = true;
    G.aimLand = sim.land;
  }
  aimLine.geometry.dispose();
  aimLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  aimLine.computeLineDistances();
  aimLine.visible = true;
}

// =====================================================================  music (Spotify)
// The server talks to Spotify; the display shows what's playing, relays the
// host's play/pause/skip, and lowers the music during each shot.
const music = { status: null, np: { active: false }, at: 0, duck: true, sig: '' };

function refreshSpotifyLine() {
  const el = $('spLine'), st = music.status;
  el.innerHTML = '';
  if (!st || !st.configured) return;      // lobby shows only the QR code and player slots (+ a login button when needed)
  if (!st.loggedIn) {
    const a = document.createElement('a');
    a.href = '/spotify/login'; a.className = 'spBtn'; a.textContent = tl('🎵 Connect Spotify');
    el.append(a);
  }
}

function onMusic(np) {
  music.np = np; music.at = performance.now();
  const on = !!np.active && !!np.title;
  $('music').classList.toggle('on', on);
  if (on) {
    $('mTitle').textContent = np.title;
    $('mArtist').textContent = np.artist + (np.ducked ? '  · ' + tl('🔉 lowered') : '');
    if (np.art && $('mArt').src !== np.art) $('mArt').src = np.art;
    $('mState').textContent = np.playing ? '▶' : '⏸';
  }
  refreshSpotifyLine();
  broadcastMusic(false);
}

function musicFor(id) {
  const np = music.np;
  return { type: 'music', available: !!music.status?.loggedIn, active: !!np.active, playing: !!np.playing,
    title: np.title || '', artist: np.artist || '', duck: music.duck, host: hostId() === id };
}
function broadcastMusic(force) {
  const np = music.np;
  const sig = [np.active, np.id, np.playing, music.duck, hostId(), !!music.status?.loggedIn].join('|');
  if (!force && sig === music.sig) return;
  music.sig = sig;
  for (const p of G.players.values()) if (p.connected) sendOnce(p.id, 'music', musicFor(p.id));
}

let toastTimer = null;
function toast(text) {
  const el = $('toast');
  el.textContent = tl(text); el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 4000);
}

async function spotifyPost(path, body) {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!j.ok && j.error) toast('🎵 ' + j.error);
  } catch { /* server unreachable: ignore */ }
}

function musicCommand(action) {
  if (action === 'duck_toggle') {
    music.duck = !music.duck;
    if (!music.duck) duckMusic(false, true);
    toast(music.duck ? '🔉 Music will be lowered during shots' : '🔊 Music stays at full volume');
    broadcastMusic(true);
    return;
  }
  if (!music.status?.loggedIn) return;
  if (['play', 'pause', 'toggle', 'next', 'prev'].includes(action)) spotifyPost('/spotify/cmd', { action });
}

function duckMusic(on, force = false) {
  if (!music.status?.loggedIn) return;
  if (on && (!music.duck || !music.np.playing)) return;
  if (!on && !music.np.ducked && !force) return;
  spotifyPost('/spotify/duck', { on });
}

function updateMusicProgress(now) {
  const np = music.np;
  if (!np.active || !np.duration) return;
  const p = np.progress + (np.playing ? now - music.at : 0);
  $('mProg').style.width = `${Math.min(100, p / np.duration * 100)}%`;
}

// =====================================================================  minimap
// Top-down hole map in the bottom-right corner, rotated so the tee is at the
// bottom and the pin at the top (matching the view down the hole).
const MM_W = 180, MM_H = 290;
const mm = { bg: null, map: null, dpr: 1 };
function buildMinimap(h) {
  const el = $('minimap');
  mm.dpr = Math.min(2, devicePixelRatio || 1);
  el.width = MM_W * mm.dpr; el.height = MM_H * mm.dpr;
  const L = h.axis ? 300 : Math.hypot(h.pin[0] - h.tee[0], h.pin[1] - h.tee[1]);       // the range: up it, the putting green beside
  const f = h.axis || [(h.pin[0] - h.tee[0]) / L, (h.pin[1] - h.tee[1]) / L], rt = [-f[1], f[0]];
  const toLocal = (x, z) => { const dx = x - h.tee[0], dz = z - h.tee[1]; return [dx * rt[0] + dz * rt[1], dx * f[0] + dz * f[1]]; };
  let sMin = -30, sMax = 30, uMin = Math.min(-18, toLocal(...h.green.c)[1] - h.green.r - 6), uMax = h.axis ? L : L + h.green.r + 12;
  for (const [x, z] of [...h.path, h.green.c, ...(h.corridors || []).flatMap(c => c.path)]) {
    const [sd] = toLocal(x, z);
    sMin = Math.min(sMin, sd - 32); sMax = Math.max(sMax, sd + 32);
  }
  const pad = 6;
  const scale = Math.min((MM_W - pad * 2) / (sMax - sMin), (MM_H - pad * 2) / (uMax - uMin));
  const ox = MM_W / 2 - (sMin + sMax) / 2 * scale;
  const oy = MM_H / 2 + (uMin + uMax) / 2 * scale;
  mm.scale = scale;
  mm.map = (x, z) => { const [sd, u] = toLocal(x, z); return [ox + sd * scale, oy - u * scale]; };
  const unmap = (px, py) => { const sd = (px - ox) / scale, u = (oy - py) / scale; return [h.tee[0] + sd * rt[0] + u * f[0], h.tee[1] + sd * rt[1] + u * f[1]]; };

  // Background: surface colours with hill shading from the height field. Heights come from the built
  // terrain's grid; surfaces are looked up every 4 px, and pixel by pixel only where a block's corners
  // disagree (near a boundary): a few ms at the start of a hole instead of a ~40 ms stall.
  mm.unmap = unmap; mm.bigBg = null;
  mm.bg = minimapBg(h, 1);
}
/** The minimap's picture at R pixels per map unit (R > 1: the enlarged map, sharp on a big screen). */
function minimapBg(h, R) {
  const W = Math.round(MM_W * R), HH = Math.round(MM_H * R), unmap = (px, py) => mm.unmap(px / R, py / R);
  const bg = document.createElement('canvas');
  bg.width = W; bg.height = HH;
  const c = bg.getContext('2d');
  const img = c.createImageData(W, HH);
  const H = new Float32Array((W + 1) * (HH + 1));
  for (let py = 0; py <= HH; py++) for (let px = 0; px <= W; px++) {
    const [x, z] = unmap(px, py); H[py * (W + 1) + px] = h === G.hole ? groundFast(x, z) : heightAt(h, x, z, true);
  }
  const S = 4, gw = Math.ceil(W / S) + 1, gh = Math.ceil(HH / S) + 1, coarse = new Array(gw * gh), colors = {};
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const [x, z] = unmap(Math.min(i * S, W - 1) + 0.5, Math.min(j * S, HH - 1) + 0.5);
    coarse[j * gw + i] = surfaceAt(h, x, z);
  }
  // Hill shading, lit from the top left: the slope over a few metres (so small bumps don't speckle the map),
  // eased off toward its limit (so hills read as hills without going black or white). Water, lava and ice are flat.
  const d = Math.max(1, Math.round(1.6 * R)), W1 = W + 1, k0 = R * mm.scale / (2 * d) * Math.SQRT1_2 * 1.3, lim = 0.16;
  const FLAT = { water: 1, lava: 1, ice: 1 };
  for (let py = 0; py < HH; py++) for (let px = 0; px < W; px++) {
    const r0 = ((py / S) | 0) * gw, r1 = r0 + gw, i = (px / S) | 0;
    let s = coarse[r0 + i];
    if (s !== coarse[r0 + i + 1] || s !== coarse[r1 + i] || s !== coarse[r1 + i + 1]) { const [x, z] = unmap(px + 0.5, py + 0.5); s = surfaceAt(h, x, z); }
    const col = colors[s] ??= surfaceColor(h, s);
    let shade = 1;
    if (!FLAT[s]) {
      const xa = Math.max(0, px - d), xb = Math.min(W, px + d), ya = Math.max(0, py - d), yb = Math.min(HH, py + d);
      const v = ((H[py * W1 + xb] - H[py * W1 + xa]) * 2 * d / (xb - xa) + (H[yb * W1 + px] - H[ya * W1 + px]) * 2 * d / (yb - ya)) * k0;
      shade = 1 + lim * Math.tanh(v / lim);
    }
    const k = (py * W + px) * 4;
    img.data[k] = col[0] * shade; img.data[k + 1] = col[1] * shade; img.data[k + 2] = col[2] * shade; img.data[k + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  c.setTransform(R, 0, 0, R, 0, 0);            // trees and obstacles in map units
  c.fillStyle = 'rgba(20, 60, 20, 0.75)';
  for (const t of makeTrees(h)) {
    const [px, py] = mm.map(t.x, t.z);
    if (px < -5 || py < -5 || px > MM_W + 5 || py > MM_H + 5) continue;
    c.beginPath(); c.arc(px, py, Math.max(1.2, t.r * mm.scale), 0, Math.PI * 2); c.fill();
  }
  // obstacles: grey stones / buildings with a light outline
  for (const q of h.propsW || []) {
    const [px, py] = mm.map(q.x, q.z), r = Math.max(q.scenery ? 1.5 : 2, q.R * mm.scale * (q.k === 'torii' || q.k === 'wall' ? 0.5 : 0.8) * (q.scenery ? 0.6 : 1));
    if (px < -r || py < -r || px > MM_W + r || py > MM_H + r) continue;
    c.fillStyle = q.k === 'volcano' ? '#4a2a22' : q.scenery ? 'rgba(122,116,108,0.7)' : '#7a746c';   // the scenery off the fairways: smaller, softer
    c.strokeStyle = q.scenery ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.8)'; c.lineWidth = 1;
    c.beginPath(); c.arc(px, py, r, 0, Math.PI * 2); c.fill(); c.stroke();
  }
  return bg;
}

let mmKey = '', mmAt = 0, mmBgSeen = null;
/** The player on the turn opened (or closed) the big map from the phone. Closed again at the swing. */
function setMapBig(on) {
  if (!!mm.big === on) return;
  mm.big = on; mmKey = '';
  const el = $('minimap');
  clearTimeout(mm.closeT); el.classList.remove('closing');
  if (on) { mm.closing = false; el.classList.add('big'); return; }
  // closing: the big map shrinks back into the corner (the opening played backwards), then the small one is there
  mm.closing = true; el.classList.add('closing');
  mm.closeT = setTimeout(() => { mm.closing = false; mmKey = ''; el.classList.remove('big', 'closing'); }, 220);
}
function drawMinimap() {
  if (!$('hud').classList.contains('on')) return;
  if (!mm.bg && mm.hole) buildMinimap(mm.hole);
  if (!mm.bg) return;
  // redrawn only when something on it moved (and ~15 times a second for the current ball's pulse)
  const now = performance.now(), b = G.ball, al = G.aimLand;
  const key = `${G.phase}|${G.cur?.id}|${G.aim.toFixed(3)}|${al ? al.x.toFixed(1) + ',' + al.z.toFixed(1) : ''}|${b ? b.p.x.toFixed(1) + ',' + b.p.z.toFixed(1) : ''}|${G.mmTrail?.length}|${mm.dpr}|`
    + G.roster.map(r => `${r.pos.x.toFixed(1)},${r.pos.z.toFixed(1)},${r.holed ? 1 : 0}`).join(';');
  const big = mm.big || mm.closing, el = $('minimap'), Z = big ? el.clientHeight / MM_H || 1 : 1;
  if (key === mmKey && mm.bg === mmBgSeen && Z === mm.z && now - mmAt < 66) return;
  mmKey = key; mmAt = now; mmBgSeen = mm.bg;
  // enlarged (the player asked for it on the phone): a bigger canvas and a sharper picture, same drawing
  const w = Math.round(MM_W * Z * mm.dpr);
  if (el.width !== w) { el.width = w; el.height = Math.round(MM_H * Z * mm.dpr); }
  mm.z = Z;
  if (big && !mm.bigBg) mm.bigBg = minimapBg(mm.hole, Math.min(3, Z * mm.dpr));
  const ctx = el.getContext('2d');
  ctx.setTransform(mm.dpr * Z, 0, 0, mm.dpr * Z, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(big ? mm.bigBg : mm.bg, 0, 0, MM_W, MM_H);
  const h = G.hole;

  // pin
  const [fx, fy] = mm.map(h.pin[0], h.pin[1]);
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(fx, fy, 2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 13); ctx.stroke();
  ctx.fillStyle = '#e63b2e'; ctx.beginPath(); ctx.moveTo(fx, fy - 13); ctx.lineTo(fx + 8, fy - 10); ctx.lineTo(fx, fy - 7); ctx.fill();

  // aim line + predicted landing
  if (G.cur && (G.phase === 'aim' || G.phase === 'swing') && G.weather !== 'fog') {
    const [bx, by] = mm.map(G.cur.pos.x, G.cur.pos.z);
    let tx, ty;
    if (G.aimLand) [tx, ty] = mm.map(G.aimLand.x, G.aimLand.z);
    else { const d = dirOf(G.aim), len = Math.max(1, Math.min(30, distToPin(G.cur.pos))); [tx, ty] = mm.map(G.cur.pos.x + d.x * len, G.cur.pos.z + d.z * len); }
    ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
    if (G.aimLand) {
      ctx.strokeStyle = G.cur.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tx, ty, Math.max(3, 4 * mm.scale), 0, Math.PI * 2); ctx.stroke();
    }
  }

  // flight path of the current shot
  if ((G.phase === 'flight' || G.phase === 'result') && G.mmTrail?.length) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    G.mmTrail.forEach((p, i) => { const [x, y] = mm.map(p.x, p.z); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
  }

  // the movers: where they are now
  for (const M of movers) {
    const [x, y] = mm.map(M.g.position.x, M.g.position.z);
    ctx.fillStyle = 'rgba(40,30,20,0.75)'; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
  }

  // balls
  for (const r of G.roster) {
    if (r.holed) continue;
    const flying = r === G.cur && (G.phase === 'flight' || G.phase === 'result') && G.ball;
    const [x, y] = flying ? mm.map(G.ball.p.x, G.ball.p.z) : mm.map(r.pos.x, r.pos.z);
    const big = r === G.cur ? 5 + Math.sin(performance.now() / 200) * 1 : 4;
    ctx.fillStyle = r.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, big, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
}

// =====================================================================  camera
const camPos = v3(0, 40, -60), camLook = v3(0, 0, 100);
const tPos = v3(), tLook = v3();
camera.position.copy(camPos);

const groundY = (x, z) => heightAt(G.hole, x, z);
function aimCamera(r, putter) {
  const gb = groundY(r.pos.x, r.pos.z);
  const p = v3(r.pos.x, gb, r.pos.z), d = dirOf(G.aim);
  if (putter) {
    const dist = Math.min(15, distToPin(r.pos));
    tPos.copy(p).addScaledVector(d, -(3 + dist * 0.25)); tPos.y = gb + 1.5 + dist * 0.18;
    tLook.copy(p).addScaledVector(d, Math.max(2, dist * 0.6)); tLook.y = groundY(tLook.x, tLook.z);
  } else {
    tPos.copy(p).addScaledVector(d, -6.5); tPos.y = gb + 2.6;
    tLook.copy(p).addScaledVector(d, 28); tLook.y = groundY(tLook.x, tLook.z) + 1;
  }
  tPos.y = Math.max(tPos.y, groundY(tPos.x, tPos.z) + 1.2);
}

// Flight camera: the ball's steadied heading, and where the landing camera stands (set at the apex).
const camDir = v3(0, 0, 1);
let camSpot = null;
function resetFlightCam(aim) { camDir.copy(dirOf(aim)); camDir.y = 0; camDir.normalize(); camSpot = null; }
/** Beside and a little short of the landing spot, on the side with more open ground (no trees, in bounds),
 *  far enough off to see the ball come in. A cut when the camera is far from there. */
function landingSpot(land, dir, rem) {
  const side = v3(dir.z, 0, -dir.x), h = G.hole;
  let best = null;
  for (const s of [1, -1]) {
    const p = land.clone().addScaledVector(dir, -11).addScaledVector(side, 14 * s);
    const open = (surfaceAt(h, p.x, p.z) === 'ob' ? 50 : 0) + trees.filter(t => Math.hypot(t.x - p.x, t.z - p.z) < 14).length * 8 + distToPath(p.x, p.z, h.path) * 0.2;
    if (!best || open < best.open) best = { p, open };
  }
  const p = best.p;
  p.y = Math.max(groundY(p.x, p.z), land.y) + 4.5 + Math.min(4, rem * 0.02);
  return { p, cut: camPos.distanceTo(p) > 45 };
}

// A camera held by a person: it drifts a little as they breathe, lags and leans into a turn and settles
// past it when the turn stops, and steadies through the swing. Once the ball is struck it holds still
// (the flight and where it ends up are watched without a wobble). Small rotations on top of where the
// camera points, driven through a spring so nothing ever snaps.
const hand = { p: 0, y: 0, r: 0, vp: 0, vy: 0, vr: 0, dir: null, turn: 0 };
function handheld(dt, now) {
  if (!dt) return;
  const fx = camLook.x - camPos.x, fz = camLook.z - camPos.z, yaw = Math.atan2(fx, fz);
  if (hand.dir != null) {
    let d = yaw - hand.dir; d = Math.atan2(Math.sin(d), Math.cos(d));
    const rate = Math.abs(d / dt) > 8 ? 0 : d / dt;                       // a cut isn't a turn
    hand.turn += (Math.max(-2.5, Math.min(2.5, rate)) - hand.turn) * Math.min(1, dt * 6);
  }
  hand.dir = yaw;
  // breathing shows plainly while nobody touches anything; turning (an aim control held) and the swing are
  // a little steadier than that - the camera operator is concentrating
  const calm = G.phase === 'lobby' || G.phase === 'scorecard' || G.phase === 'final' || G.phase === 'intro';
  const struck = G.phase === 'flight' || G.phase === 'result' || G.phase === 'reel';
  const busy = G.phase === 'swing' || G.aimHeld || G.padHeld || Math.abs(hand.turn) > 0.15;
  const want = struck ? 0 : calm ? 0.004 : busy ? 0.0072 : 0.011;
  hand.A = (hand.A ?? want) + (want - (hand.A ?? want)) * Math.min(1, dt * (struck ? 6 : 2.5));
  hand.lean = (hand.lean ?? 1) + ((struck ? 0 : 1) - (hand.lean ?? 1)) * Math.min(1, dt * 6);   // no leaning after the ball either
  const A = hand.A;
  const t = now / 1000, wob = (a, b, c) => (Math.sin(t * a) + 0.6 * Math.sin(t * b + 1.3) + 0.3 * Math.sin(t * c + 2.1)) / 1.9;
  const tp = A * wob(0.83, 2.1, 4.7) * 0.8;
  const ty = A * wob(0.61, 1.7, 3.9) - hand.turn * 0.007 * hand.lean;   // trailing the turn a touch
  const tr = A * wob(0.47, 1.3, 5.3) * 0.7 - hand.turn * 0.008 * hand.lean;   // and leaning into it
  const K = 38, D = 8.5, s = Math.min(dt, 0.05);
  hand.vp += (K * (tp - hand.p) - D * hand.vp) * s; hand.p += hand.vp * s;
  hand.vy += (K * (ty - hand.y) - D * hand.vy) * s; hand.y += hand.vy * s;
  hand.vr += (K * (tr - hand.r) - D * hand.vr) * s; hand.r += hand.vr * s;
  camera.rotateX(hand.p); camera.rotateY(hand.y); camera.rotateZ(hand.r);
}
function updateCamera(dt) {
  const h = G.hole;
  // the range's cup is off to the side: its views look down the range instead
  const pp = h.axis ? [h.tee[0] + h.axis[0] * 160, h.tee[1] + h.axis[1] * 160] : h.pin;
  const tee = v3(h.tee[0], heightAt(h, h.tee[0], h.tee[1]), h.tee[1]), pin = v3(pp[0], heightAt(h, pp[0], pp[1]), pp[1]);
  const holeDir = pin.clone().sub(tee).normalize();
  let k = 3;
  switch (G.phase) {
    case 'lobby': case 'final': case 'scorecard': {
      const pv = previewHole && PREVIEW.get('view');
      if (pv === 'prop') {                                       // dev: close-up of prop number &p=
        const q = h.propsW?.[+PREVIEW.get('p') || 0];
        if (q) {
          const d = q.k === 'skilift' ? LIFT_SPAN * 2.2 : Math.max(9, q.R * 2.6), mid = q.k === 'balloon' ? 21 : Math.min(q.H, 16) * 0.45;
          tPos.set(q.x - Math.sin(q.yaw - 0.6) * d, q.y + mid + d * 0.35, q.z - Math.cos(q.yaw - 0.6) * d);
          tLook.set(q.x, q.y + mid, q.z); k = 50; break;
        }
      }
      if (pv === 'mover') {                                      // dev: close-up of mover number &p=
        const M = movers[+PREVIEW.get('p') || 0];
        if (M) { const P = M.g.position; tPos.set(P.x - 7, P.y + 3.5, P.z - 7); tLook.copy(P); k = 50; break; }
      }
      if (pv === 'tee' || pv === 'green') {
        const at = pv === 'tee' ? tee : pin;
        if (!h._teeDir) { const t = playLine(h, { x: h.tee[0], z: h.tee[1] }, CLUB_DISTANCES[0].total); h._teeDir = v3(t.x - h.tee[0], 0, t.z - h.tee[1]).normalize(); }
        const dir = pv === 'tee' ? h._teeDir : holeDir;          // tee view looks down the first leg of a dogleg
        tPos.copy(at).addScaledVector(dir, pv === 'tee' ? -14 : -55); tPos.y = at.y + (pv === 'tee' ? 6 : 16);
        tLook.copy(pv === 'tee' ? tee.clone().addScaledVector(dir, 120) : pin);
        k = 50; break;
      }
      const t = performance.now() / 1000 * 0.05;
      const c = G.phase === 'lobby' ? tee.clone().lerp(pin, 0.35) : pin;
      const rad = G.phase === 'lobby' ? 140 : 45;
      tPos.set(c.x + Math.sin(t) * rad, c.y + (G.phase === 'lobby' ? 60 : 22), c.z + Math.cos(t) * rad);
      tLook.copy(c);
      k = 1.5;
      break;
    }
    case 'intro': {
      const u = ease(Math.min(1, G.phaseT / 4.2));
      const a = tee.clone().addScaledVector(holeDir, -25); a.y = tee.y + 40;
      const b = pin.clone().addScaledVector(holeDir, -55); b.y = pin.y + 30;
      tPos.copy(a).lerp(b, u);
      tLook.copy(tee).lerp(pin, 0.4 + 0.6 * u);
      if (G.phaseT < 0.05) { camPos.copy(tPos); camLook.copy(tLook); }
      k = 6;
      break;
    }
    case 'waiting': case 'aim': case 'swing':
      if (G.cur) aimCamera(G.cur, CLUBS[G.clubIdx].putter);
      k = 4;
      break;
    case 'flight': case 'result': {
      const b = G.ball.p, bp = v3(b.x, b.y, b.z);
      const d = dirOf(G.shotDir);
      if (CLUBS[G.clubIdx].putter) {
        aimCamera({ pos: G.shotFrom }, true);
        tLook.lerp(bp, 0.7);
        k = 2;
      } else {
        const gb = groundY(b.x, b.z), pr = G.pred, st = G.ball.state, v = G.ball.v || { x: 0, y: 0, z: 0 };
        const land = pr?.land ? v3(pr.land.x, groundY(pr.land.x, pr.land.z), pr.land.z) : bp;
        // the ball's own heading, steadied (a big hook or slice leaves the aim line)
        const hv = Math.hypot(v.x, v.z);
        if (hv > 3) { camDir.x += (v.x / hv - camDir.x) * Math.min(1, dt * 3); camDir.z += (v.z / hv - camDir.z) * Math.min(1, dt * 3); camDir.normalize(); }
        if (st === 'air' && v.y > 2 && G.phase === 'flight' && !camSpot) {
          // 1) launch: low chase close to the turf, racing up after the ball. Led by the ball's speed, so the
          //    smoothing doesn't let a drive run away into a dot.
          k = 5;
          tPos.copy(bp).addScaledVector(camDir, -10); tPos.y = gb + 1.2 + (b.y - gb) * 0.4;
          tPos.x += v.x * 0.7 / k; tPos.z += v.z * 0.7 / k; tPos.y += Math.max(0, v.y) * 0.25 / k;
          tLook.copy(bp).addScaledVector(camDir, 6);
          tLook.x += v.x / (k * 1.5); tLook.y += v.y / (k * 1.5); tLook.z += v.z / (k * 1.5);
        } else {
          // 2) past the apex: a camera set up beside where it will land watches it come down and roll out
          //    (cut to it on a long shot: a sweep across the sky would lose the ball on the way)
          if (!camSpot) {
            camSpot = landingSpot(land, camDir, Math.hypot(land.x - b.x, land.z - b.z));
            if (camSpot.cut) { camPos.copy(camSpot.p); camLook.copy(bp).lerp(land, 0.35); }
          }
          tPos.copy(camSpot.p);
          const far = bp.distanceTo(tPos), leash = 26;       // on a long roll, walk after the ball
          if (far > leash) tPos.lerp(bp, 1 - leash / far).setY(Math.max(tPos.y, gb + 4.5));
          tLook.copy(bp).lerp(land, st === 'air' ? 0.25 : 0);
          tLook.x += v.x * 0.12; tLook.z += v.z * 0.12;
          k = 3;
        }
        tPos.y = Math.max(tPos.y, groundY(tPos.x, tPos.z) + 1);
      }
      if (drama.on) {
        // 4) dramatic close-up: down on the turf just past the cup, the ball rolling toward us
        const pin = v3(h.pin[0], groundY(h.pin[0], h.pin[1]), h.pin[1]), u = drama.u;
        const sd = v3(u.z, 0, -u.x).multiplyScalar(drama.side);
        tPos.copy(pin).addScaledVector(u, 1.9).addScaledVector(sd, 0.7); tPos.y = groundY(tPos.x, tPos.z) + 0.22;
        tLook.copy(bp).lerp(pin, 0.6); tLook.y = pin.y + 0.05;
        k = 7;
      }
      break;
    }
  }
  if (erupt.on && erupt.t < 4 && volc) { tPos.copy(camPos); tLook.set(volc.x, volc.top + 70, volc.z); k = 2.2; }   // everyone looks at the volcano
  if (G.camCut) { G.camCut = false; camPos.copy(tPos); camLook.copy(tLook); }
  const a = 1 - Math.exp(-k * dt);
  camPos.lerp(tPos, a);
  camLook.lerp(tLook, Math.min(1, a * 1.5));
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  handheld(dt, performance.now());
  if (bolt.shake > 0) {                        // the jolt of a strike, dying away
    bolt.shake = Math.max(0, bolt.shake - dt);
    const s = bolt.shake * 0.5;
    camera.position.x += (Math.random() - 0.5) * s; camera.position.y += (Math.random() - 0.5) * s;
  }

  // Keep the shadow map centred where we look, sized to what the camera can see (the lobby's wide orbit
  // needs a much bigger box than a turn), and moved only in whole shadow-map texels so edges don't shimmer.
  const half = G.phase === 'lobby' ? 150 : G.phase === 'final' || G.phase === 'scorecard' ? 90 : 50;
  const sc = sun.shadow.camera;
  if (sc.right !== half) {
    Object.assign(sc, { left: -half, right: half, top: half, bottom: -half, far: half * 2 + 260 });
    sc.updateProjectionMatrix();
  }
  const texel = half * 2 / sun.shadow.mapSize.x;
  const sx = SUN_X.dot(camLook), sy = SUN_Y.dot(camLook);
  sun.target.position.copy(camLook)
    .addScaledVector(SUN_X, Math.round(sx / texel) * texel - sx)
    .addScaledVector(SUN_Y, Math.round(sy / texel) * texel - sy);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, half + 130);

  // Wind arrow relative to the view direction.
  const camYaw = Math.atan2(camLook.x - camPos.x, camLook.z - camPos.z);
  const windYaw = Math.atan2(G.wind.x, G.wind.z);
  $('windArrow').style.transform = `rotate(${-(windYaw - camYaw) * 180 / Math.PI}deg)`;
}

// =====================================================================  loop
let last = performance.now();
// ---- clubface meter: live while the pad is held, then shows the result for a moment
const fmEl = $('faceMeter');
let fmKey = '', fmLeft = '', fmTxt = '';
function faceWords(f, lefty, putter) {
  const a = Math.abs(f), right = f > 0, arrowL = right ? '' : '← ', arrowR = right ? ' →' : '';
  if (putter) {
    if (a < 1.5) return { txt: tl('Square – on line'), col: '#7dff7d' };
    return { txt: `${arrowL}${tl(right ? 'Push' : 'Pull')} ${(a * PUTT_FACE_K).toFixed(1)}°${arrowR}`, col: a < 4 ? '#ffd84d' : '#ff6b5b' };
  }
  if (a < 2.5) return { txt: tl('Square – straight'), col: '#7dff7d' };
  if (a < 9) return { txt: `${arrowL}${I18N.curve(right, false, lefty)}${arrowR}`, col: '#ffd84d' };
  return { txt: `${arrowL}${I18N.curve(right, true, lefty)}${arrowR}`, col: '#ff6b5b' };
}
/** The face meter's zones: square in the middle, a little open or closed either side, then a lot. */
function fmZones(putter) {
  const range = putter ? 8 : 20, sq = putter ? 1.5 : 2.5, mid = putter ? 4 : 9, pc = (x) => `${50 + x / range * 50}%`;
  return `linear-gradient(90deg, #ff6b5b 0 ${pc(-mid)}, #ffd84d ${pc(-mid)} ${pc(-sq)}, #7dff7d ${pc(-sq)} ${pc(sq)}, #ffd84d ${pc(sq)} ${pc(mid)}, #ff6b5b ${pc(mid)} 100%)`;
}
/** Draw the in-game panels (the face meter with its zones), a distance tag and the lobby once, almost
 *  invisibly, as the page loads. The GPU builds the programs for their blurs, shadows and gradients now
 *  (a quarter of a second the first time on a machine, cached after that), not in the frame of the
 *  first swing or the first shot's tag. Likewise the fonts: the first ✔ in the roster, say, had the
 *  browser open five font files in turn looking for one that has it (20+ ms in that frame), so every
 *  symbol the game shows is set once in each weight it uses. */
function warmUi(done) {
  const tag = document.createElement('div');
  tag.className = 'fxTag'; tag.textContent = '🔥 238 m';
  tag.style.cssText = 'left: 40%; top: 40%; font-size: 52px; color: #ffd84d; opacity: .002';
  const fonts = document.createElement('div');
  fonts.style.cssText = 'position: fixed; left: 0; top: 0; opacity: .002; pointer-events: none; white-space: nowrap';
  for (const w of [400, 500, 600, 700, 800, 900]) {
    const line = document.createElement('div');
    line.style.fontWeight = w;
    line.textContent = 'Par 4 第洞桿 ✔✓▲▼←→◀▶⬆·・–—…°≈± 🔥🏆👑🧭🎵♪⏸⚠';
    fonts.append(line);
  }
  document.body.append(tag, fonts);
  $('fmBar').style.background = fmZones(false);
  fmEl.classList.add('done');
  document.body.classList.add('warmui');
  let n = 0;
  const step = () => {
    if (++n < 4) { requestAnimationFrame(step); return; }
    document.body.classList.remove('warmui');
    fmEl.classList.remove('done'); tag.remove(); fonts.remove();
    done?.();
  };
  requestAnimationFrame(step);
}
function updateFaceMeter(now) {
  const putter = !!CLUBS[G.clubIdx]?.putter;
  let d = null, done = false;
  if (G.face && ((G.phase === 'aim' && G.padHeld && now - G.face.t < 1500) || (G.phase === 'swing' && now - G.face.t < 5000))) d = { f: G.face.f, l: G.face.l, putter };
  else if (G.faceShot && now - G.faceShot.t < 2800) { d = G.faceShot; done = true; }
  fmEl.classList.toggle('on', !!d);
  if (!d) { fmKey = ''; return; }
  const range = d.putter ? 8 : 20;
  const key = `${d.putter}|${d.l}`;
  if (key !== fmKey) {          // zone colours depend on the club; end labels on handedness
    fmKey = key;
    $('fmBar').style.background = fmZones(d.putter);
    $('fmL').textContent = tl(d.putter ? '← pull' : d.l ? '← slice' : '← hook');
    $('fmR').textContent = tl(d.putter ? 'push →' : d.l ? 'hook →' : 'slice →');
  }
  // touched only when they change: a new text every frame would be a new layout every frame
  const left = `${50 + Math.max(-1, Math.min(1, d.f / range)) * 50}%`, w = faceWords(d.f, d.l, d.putter);
  if (left !== fmLeft) { fmLeft = left; $('fmNeedle').style.left = left; }
  if (w.txt !== fmTxt) { fmTxt = w.txt; $('fmLabel').textContent = w.txt; $('fmLabel').style.color = w.col; }
  fmEl.classList.toggle('done', done);
}

function frame(now) {
  // Frame-rate caps (less heat and power, no visible difference): never above ~60 fps (a 120/144 Hz monitor
  // would otherwise double the GPU work), and 30 fps on calm screens - the lobby, scorecards and waiting
  // for players; tablets/phones also whenever no ball is flying. Swings and flights stay at full rate.
  // A player standing over the ball thinking (no input for a moment, the camera settled) is calm too;
  // the first touch on the phone brings full rate back on the next frame.
  const idleAim = G.phase === 'aim' && !G.aimHeld && !G.padHeld && G.phaseT > 2.5 && performance.now() - (G.inputAt || 0) > 1500;
  const calm = HANDHELD ? G.phase !== 'swing' && G.phase !== 'flight'
    : G.phase === 'lobby' || G.phase === 'scorecard' || G.phase === 'final' || G.phase === 'waiting' || idleAim;
  if (now - last < (calm ? 29 : 12.5)) { requestAnimationFrame(frame); return; }
  const rdt = Math.max(0, Math.min(0.05, (now - last) / 1000));   // rAF time can be slightly behind performance.now() on the first frame
  if (!previewHole && !calm) adaptResolution(now - last);
  last = now;
  const dt = rdt * timeScale(rdt);            // game time (slow motion after a big strike)
  G.phaseT += dt;
  if (G.phase === 'flight') updateFlight(dt);
  // the world clock (the movers): a flying ball's own clock while it's in play, so it meets them where they're seen
  const fb = G.ball;
  if (G.phase === 'flight' && fb?.t0 != null && (fb.state === 'air' || fb.state === 'roll')) G.wt = fb.t0 + fb.t;
  else G.wt = (G.wt || 0) + dt;
  updateMovers(dt, now);
  updateEruption(dt);
  if (pendingSync && (!localShot() || now - pendingAt > 6000)) { const s = pendingSync; pendingSync = null; stopDrama(); if (localShot()) setPhase('result'); applySync(s); }
  updateFx(dt);
  updateTags(rdt);
  updateWindFx(dt, now);
  updateRain(dt);
  updateProps(dt, now);
  updateFaceMeter(now);
  for (const r of G.roster) {
    updateGolfer(r.golfer, dt);
    // fade while aiming, holding the pad, and through the whole swing (incl. the follow-through after launch)
    const swinging = G.phase === 'swing' || (G.phase === 'flight' && G.flightT < 1);
    const target = r === G.cur && !G.replay && (((G.aimHeld || G.padHeld) && G.phase === 'aim') || swinging) ? 0.3 : 1;
    setGolferAlpha(r.golfer, (r.golfer.alpha ?? 1) + (target - (r.golfer.alpha ?? 1)) * Math.min(1, rdt * 12));
    const gy = groundY(r.pos.x, r.pos.z);
    if (!(G.phase === 'flight' && r === G.cur)) {
      if (r.holed) {
        const ty = gy - CUP_DEPTH + 0.09;
        r.ball.position.x = r.pos.x; r.ball.position.z = r.pos.z;
        r.ball.position.y += (ty - r.ball.position.y) * Math.min(1, dt * 10);
      } else r.ball.position.set(r.pos.x, gy + 0.09, r.pos.z);
    }
    const bob = Math.sin(now / 300 + r.id) * 0.15;
    r.marker.position.set(r.pos.x, gy + 2.2 + bob, r.pos.z);
    // only over the other players' balls (whoever is playing needs no arrow over their head), and hidden
    // while the swing pad or an aim control is held
    r.marker.visible = !!r.markerOn && r !== G.cur && !G.padHeld && !G.aimHeld;
    r.marker.rotation.y += dt * 2;
  }
  if (flagGroup) flagGroup.children[1].rotation.y = Math.sin(now / 250) * 0.15 * Math.min(1, G.wind.speed / 3);
  aimRing.rotation.y += dt;
  if (greenGrid) greenGrid.visible = !!G.cur && !G.padHeld && CLUBS[G.clubIdx].putter && G.phase === 'aim';   // gone from the stroke until the next player's turn
  updateCamera(dt);
  updateOcclusion(rdt);
  // the scorecard is idle time: build the next hole's ground now so the hole change doesn't stall
  // (once the camera has settled on the green: the first moment of the scorecard is a camera move)
  if (G.phaseT > 1.2 && G.phase === 'scorecard') prepareGroundSoon(G.round[G.holeIdx + 1]);
  else if (G.phaseT > 1.2 && G.phase === 'final') prepareGroundSoon(G.round[0]);
  updateWind();
  drawMinimap();
  updateMusicProgress(now);
  skyMat.uniforms.time.value = now / 1000;
  waterTime.value = now / 1000;
  if (!warming && !lobbyCompiling) renderer.render(scene, camera);
  requestAnimationFrame(frame);
}


// Dev preview (no server connection): /?preview=<hole#>&view=tee|green|orbit
const PREVIEW = new URLSearchParams(location.search);
const previewHole = +PREVIEW.get('preview');
if (previewHole) {
  G.hole = HOLES[previewHole - 1] || HOLES[0];
  buildHole(G.hole);
  $('lobby').classList.remove('on'); $('hud').classList.add('on');
  $('hiHole').textContent = tl('Hole {n} · Par {p}', { n: previewHole, p: G.hole.par }); $('hiLie').textContent = tl(G.hole.name);
  if (PREVIEW.get('fx')) {   // effects demo: impact at the tee + landings ahead, repeating
    const demo = () => {
      const h = G.hole, d = dirOf(Math.atan2(h.pin[0] - h.tee[0], h.pin[1] - h.tee[1]));
      G.aim = Math.atan2(d.x, d.z);
      const at = (m) => { const x = h.tee[0] + d.x * m, z = h.tee[1] + d.z * m; return { x, y: heightAt(h, x, z), z }; };
      impactFx(at(0), 1, false);
      setTimeout(() => { const p = at(22); groundBurst(p, surfaceAt(h, p.x, p.z), 1, d); worldTag(p, '🔥 238 m', { color: '#ffd84d', size: 52 }); }, 300);
      setTimeout(() => { const p = at(30); groundBurst(p, 'sand', 1, d); }, 500);
    };
    demo(); setInterval(demo, 2500);
  }
} else {
  G.hole = HOLES[COURSES[G.courseIdx].holes?.[0] ?? 0];   // the kept course pick after a reload, else the first
  buildHole(G.hole);
  // The start panel slides in once the course is drawn and the panels are warm - through the busiest
  // moments of loading it would only jump into place over a black screen - or after 1.5 s regardless.
  const intro = !WATCH && !ROOM;
  let toGo = 2;
  const ready = () => {
    if (--toGo) return;
    clearTimeout(cap);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!modeSet) showModePick(); }));
  };
  const cap = intro && setTimeout(() => { toGo = 1; ready(); }, 1500);
  warmUp(intro ? ready : undefined);
  setTimeout(RTCLink.warm, 0);               // WebRTC's half-second set-up now, while the screen is still dark and the shaders compile
  warmCourses();
  warmUi(intro ? ready : undefined);
  refreshLobby();
  if (WATCH && !ROOM) location.href = '/';
  else if (WATCH || ROOM) { if (ROOM) $('qr').src = `/qr.svg?room=${ROOM}`; startMode(MODE); }
}
requestAnimationFrame(frame);
