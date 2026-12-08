// Big-screen display: renders the course and runs the game.
import * as THREE from './vendor/three.module.js';
import {
  CLUBS, SURFACES, HOLES, CLUB_DISTANCES, CUP_R, surfaceAt, makeTrees, holeBounds,
  launch, stepBall, simulateShot, pickClub, scoreName, lieFor,
  heightAt, slopeAt, waterLevels, CUP_DEPTH, COURSES, themeOf, surfaceColor, ellLocal, playLine,
} from './course.js';

const $ = (id) => document.getElementById(id);
const MAX_STROKES = 10;
const MAX_PLAYERS = 6;   // keep in sync with MAX_PLAYERS in server.py
const AWAY_GRACE = 90;   // seconds a player who left the controller page (switched apps) keeps their turn
const UP = new THREE.Vector3(0, 1, 0);

// =====================================================================  renderer
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe8f7, 260, 1100);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 4000);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

scene.add(new THREE.HemisphereLight(0xe6f4ff, 0x4d7a3a, 1.4));
const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 250 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

// Sky dome with a vertical gradient.
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(2500, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x3d8fe0) }, bottom: { value: new THREE.Color(0xd8eefa) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y * 2.2, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, h), 1.0); }',
  }),
);
scene.add(sky);

const groundMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...SURFACES.ob.color.map(c => c / 255), THREE.SRGBColorSpace), roughness: 1 });
const hemi = scene.children.find(o => o.isHemisphereLight);
const DEFAULT_LOOK = { sky: [0x3d8fe0, 0xd8eefa], fog: 0xcfe8f7, ground: 0x4d7a3a, hills: [0x3f7a3a, 0x4c8a45],
  light: { sun: 0xfff4e0, sunI: 2.4, hemi: 0xe6f4ff, hemiI: 1.4 } };
function applyTheme(h) {
  const T = { ...DEFAULT_LOOK, ...themeOf(h) };
  sky.material.uniforms.top.value.set(T.sky[0]);
  sky.material.uniforms.bottom.value.set(T.sky[1]);
  scene.fog.color.set(T.fog);
  hemi.groundColor.set(T.ground);
  hemi.color.set(T.light.hemi); hemi.intensity = T.light.hemiI;
  sun.color.set(T.light.sun); sun.intensity = T.light.sunI;
  groundMat.color.setRGB(...surfaceColor(h, 'ob').map(c => c / 255), THREE.SRGBColorSpace);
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

// =====================================================================  course
let courseGroup = null, flagGroup = null, trees = [];

function buildHole(h) {
  if (typeof clearFx === 'function') clearFx();
  stopDrama();
  if (courseGroup) { scene.remove(courseGroup); disposeTree(courseGroup); }
  courseGroup = new THREE.Group();
  scene.add(courseGroup);
  const look = applyTheme(h);
  buildWindFx(h);

  // Paint the surface map into a texture.
  const b = holeBounds(h, 95);
  const W = b.maxX - b.minX, D = b.maxZ - b.minZ;
  const ppm = Math.min(3, 2048 / Math.max(W, D));
  const cw = Math.ceil(W * ppm), ch = Math.ceil(D * ppm);
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(cw, ch);
  let k = 0;
  for (let py = 0; py < ch; py++) {
    const z = b.minZ + (py + 0.5) / ppm;
    for (let px = 0; px < cw; px++) {
      const x = b.minX + (px + 0.5) / ppm;
      const s = surfaceAt(h, x, z);
      const c = surfaceColor(h, s);
      let n = ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 10; // grain
      if (s === 'fairway' || s === 'tee') n += (Math.floor((z + x * 0.15) / 8) % 2 ? 9 : -3);
      else if (s === 'green') n += (Math.floor((x - z * 0.3) / 2.5) % 2 ? 7 : 0);
      else if (s === 'rough' || s === 'ob' || s === 'waste') n += Math.sin(x * 0.21) * Math.cos(z * 0.17) * 8;
      img.data[k++] = c[0] + n; img.data[k++] = c[1] + n; img.data[k++] = c[2] + n * 0.6; img.data[k++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  // Terrain mesh: a grid displaced by the height field.
  const cx0 = (b.minX + b.maxX) / 2, cz0 = (b.minZ + b.maxZ) / 2;
  const geo = new THREE.PlaneGeometry(W, D, Math.ceil(W / 1.5), Math.ceil(D / 1.5)).rotateX(-Math.PI / 2);
  const gp = geo.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, heightAt(h, gp.getX(i) + cx0, gp.getZ(i) + cz0, true));
  geo.computeVertexNormals();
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
  const course = new THREE.Mesh(geo, courseMat);
  course.position.set(cx0, 0, cz0);
  course.receiveShadow = true;
  courseGroup.add(course);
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
    const wm = w.kind === 'lava' ? mat(0xff5a1e, { emissive: 0xff3a0a, emissiveIntensity: 1.3, roughness: 0.55 })
      : w.kind === 'ice' ? mat(0xdaf0fa, { roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.92 })
      : mat(0x3b8fd8, { roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.85 });
    const m = new THREE.Mesh(g, wm);
    m.position.set(w.c[0], levels[i] + (w.kind === 'ice' ? 0.01 : 0), w.c[1]);
    if (w.kind === 'lava') m.userData.lava = true;
    courseGroup.add(m);
  });

  // Trees (instanced).
  trees = makeTrees(h);
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1, 6).translate(0, 0.5, 0);
  const coneGeo = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
  const blobGeo = new THREE.IcosahedronGeometry(1, 1);
  const trunks = new THREE.InstancedMesh(trunkGeo, mat(0x6b4a2b), trees.length);
  const cones = new THREE.InstancedMesh(coneGeo, mat(0xffffff, { flatShading: true }), trees.length);
  const blobs = new THREE.InstancedMesh(blobGeo, mat(0xffffff, { flatShading: true }), trees.length);
  const fronds = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8, 1, true).translate(0, -0.5, 0),
    mat(0xffffff, { flatShading: true, side: THREE.DoubleSide }), trees.length);
  const cacti = new THREE.InstancedMesh(new THREE.CapsuleGeometry(1, 1, 4, 8), mat(0x5d8a4a, { flatShading: true }), trees.length * 3);
  const caps = new THREE.InstancedMesh(coneGeo, mat(0xf6fafc, { flatShading: true }), look.snowCaps ? trees.length : 0);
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
      M.compose(v3(t.x + top.x, t.y + top.y + 0.6, t.z + top.z), q, v3(t.r * 1.5, 1.6, t.r * 1.5));
      fronds.setMatrixAt(nf, M); fronds.setColorAt(nf++, col);
    } else if (t.kind === 0) {
      M.compose(v3(t.x, t.y + trunkH * 0.6, t.z), q, v3(t.r * 1.15, t.h - trunkH * 0.6, t.r * 1.15));
      cones.setMatrixAt(nc, M); cones.setColorAt(nc++, col);
      if (look.snowCaps) {   // white top 40% of the cone
        const ch = (t.h - trunkH * 0.6) * 0.42;
        M.compose(v3(t.x, t.y + t.h - ch + 0.02, t.z), q, v3(t.r * 1.15 * 0.44, ch, t.r * 1.15 * 0.44));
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
  for (const m of [trunks, cones, blobs, fronds, cacti, caps]) { m.castShadow = true; m.receiveShadow = true; courseGroup.add(m); }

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
    const smoke = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mat(0x5a4a48, { transparent: true, opacity: 0.55, roughness: 1 }));
    smoke.scale.set(90, 60, 90); smoke.position.set(vx, 330, vz);
    courseGroup.add(cone, glow, smoke);
  }

  // Tee markers.
  for (const s of [-3.5, 3.5]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), mat(0xffffff));
    m.position.set(h.tee[0] + s, heightAt(h, h.tee[0] + s, h.tee[1] + 1.5) + 0.15, h.tee[1] + 1.5);
    courseGroup.add(m);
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
  buildMinimap(h);
}

/** Putting grid on the green: 1 m grid lines plus arrows pointing downhill (blue = gentle, red = steep). */
let greenGrid = null;
function buildGreenGrid(h) {
  const g = h.green, R = g.r + 0.5;
  const pts = [], cols = [];
  const push = (x, z, c) => { pts.push(x, heightAt(h, x, z) + 0.04, z); cols.push(c.r, c.g, c.b); };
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
  swing.add(cyl(hands, headPos, 0.012, steel));
  const clubHead = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.05), steel);
  clubHead.position.copy(headPos); clubHead.castShadow = true; swing.add(clubHead);

  g.visible = false;
  scene.add(g);
  return { group: g, upper, swing, angle: 0, queue: [], seg: null, live: null, liveT: 0 };
}

/** Fade a golfer (0..1) — used while its player holds the aim controls. */
function setGolferAlpha(gf, a) {
  if (Math.abs((gf.alpha ?? 1) - a) < 0.005) return;
  gf.alpha = a;
  const solid = a > 0.995;
  // Opaque materials compile with alpha forced to 1, so switching transparency needs a recompile.
  const flip = gf.solid !== solid;
  gf.solid = solid;
  gf.group.traverse((o) => {
    if (!o.isMesh) return;
    o.material.transparent = !solid; o.material.opacity = a; o.material.depthWrite = solid;
    if (flip) o.material.needsUpdate = true;
    o.castShadow = solid;
  });
}

/** Place a golfer addressing a ball at `pos` aiming along `aim`. */
function placeGolfer(gf, pos, aim, putter) {
  const d = dirOf(aim);
  const f = v3(-d.z, 0, d.x);               // facing the ball, target on the golfer's left
  const stand = 0.75;                       // = club head reach in makeGolfer (pivot z 0.15 + head z 0.6), so the club meets the ball
  const gx = pos.x - f.x * stand, gz = pos.z - f.z * stand;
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
    // follow the phone's live club angle (smoothed)
    gf.angle += (gf.live - gf.angle) * (1 - Math.exp(-22 * dt));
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
  if (!actx) actx = new AudioContext();
  if (actx.state === 'suspended') actx.resume();
  $('soundHint').style.display = 'none';
}
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', unlockAudio);
function tone(freq, dur, type = 'sine', vol = 0.25, delay = 0) {
  if (!actx || actx.state !== 'running') return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
}
function noise(dur, filterFreq, vol = 0.3, type = 'lowpass') {
  if (!actx || actx.state !== 'running') return;
  const len = Math.floor(actx.sampleRate * dur);
  const buf = actx.createBuffer(1, len, actx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = actx.createBufferSource(); src.buffer = buf;
  const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
  const g = actx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(actx.destination); src.start();
}
const sfx = {
  hit: () => { noise(0.08, 2500, 0.5, 'highpass'); tone(1800, 0.06, 'triangle', 0.2); },
  putt: () => tone(950, 0.07, 'triangle', 0.25),
  bounce: () => tone(300, 0.05, 'sine', 0.12),
  tree: () => { noise(0.3, 1200, 0.35); tone(180, 0.1, 'square', 0.08); },
  splash: () => noise(0.7, 700, 0.5),
  cup: () => { tone(500, 0.08, 'triangle', 0.3); tone(380, 0.1, 'triangle', 0.3, 0.09); tone(660, 0.25, 'sine', 0.2, 0.35); tone(880, 0.35, 'sine', 0.2, 0.5); },
  cheer: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.15, i * 0.12)),
  turn: () => tone(700, 0.12, 'sine', 0.12),
};


// ---- crowd (synthesised: a chorus of detuned voices through a vowel filter + applause claps) ----
function crowdVoices({ n = 9, f0 = 200, f1 = 160, dur = 1.4, vowel0 = 700, vowel1 = 500, vol = 0.12, attack = 0.18 } = {}) {
  if (!actx || actx.state !== 'running') return;
  const t = actx.currentTime;
  const out = actx.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(vol, t + attack);
  out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4;
  f.frequency.setValueAtTime(vowel0, t); f.frequency.linearRampToValueAtTime(vowel1, t + dur);
  f.connect(out).connect(actx.destination);
  for (let i = 0; i < n; i++) {
    const o = actx.createOscillator(); o.type = 'sawtooth';
    const k = 0.75 + Math.random() * 0.6, d = Math.random() * 0.12;      // mixed voices, ragged start
    o.frequency.setValueAtTime(f0 * k, t + d); o.frequency.exponentialRampToValueAtTime(f1 * k, t + dur);
    const g = actx.createGain(); g.gain.value = 1 / n;
    o.connect(g).connect(f); o.start(t + d); o.stop(t + dur + 0.05);
  }
}
function applause(dur = 2, vol = 0.35, density = 90) {
  if (!actx || actx.state !== 'running') return;
  const sr = actx.sampleRate, len = Math.floor(sr * dur);
  const buf = actx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  const claps = Math.floor(density * dur);
  for (let c = 0; c < claps; c++) {
    const at = Math.floor(Math.pow(Math.random(), 1.6) * len);         // denser at the start
    const L = Math.floor(sr * (0.004 + Math.random() * 0.01)), a = 0.4 + Math.random() * 0.6;
    for (let i = 0; i < L && at + i < len; i++) d[at + i] += (Math.random() * 2 - 1) * a * (1 - i / L) ** 3;
  }
  for (let i = 0; i < len; i++) d[i] *= Math.min(1, (len - i) / (sr * 0.6));  // fade out
  const src = actx.createBufferSource(); src.buffer = buf;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 0.6;
  const g = actx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(actx.destination); src.start();
}
const crowd = {
  ooh: () => crowdVoices({ f0: 230, f1: 150, dur: 1.5, vowel0: 650, vowel1: 380, vol: 0.13 }),     // water / OB: sympathy
  aah: () => crowdVoices({ f0: 260, f1: 170, dur: 1.2, vowel0: 1300, vowel1: 650, vol: 0.12, attack: 0.08 }), // so close!
  whoa: () => crowdVoices({ f0: 170, f1: 260, dur: 1.4, vowel0: 600, vowel1: 1100, vol: 0.1 }),   // big hit in the air
  clap: (k = 1) => applause(1.4 + k, 0.22 + 0.12 * k, 50 + 50 * k),
  roar: (k = 1) => { crowdVoices({ n: 14, f0: 240, f1: 330, dur: 1.6 + k, vowel0: 900, vowel1: 1500, vol: 0.12 + 0.05 * k, attack: 0.1 }); applause(2 + k, 0.3 + 0.1 * k, 110); },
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
function ring(pos, { color = 0xffffff, from = 0.2, to = 3, dur = 0.45, opacity = 0.9, width = 0.18 } = {}) {
  const m = new THREE.Mesh(new THREE.RingGeometry(1 - width, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  m.position.set(pos.x, pos.y + 0.04, pos.z);
  scene.add(m);
  fx.rings.push({ m, from, to, dur, opacity, t: 0 });
}

/** Floating text that sits above a world point (e.g. carry distance). */
function worldTag(pos, text, { color = '#fff', size = 40, dur = 2.6, rise = 4 } = {}) {
  const el = document.createElement('div');
  el.className = 'fxTag'; el.textContent = text;
  el.style.color = color; el.style.fontSize = size + 'px';
  document.body.append(el);
  fx.tags.push({ el, p: v3(pos.x, pos.y + 1.5, pos.z), dur, rise, t: 0 });
}

/** Ground effect for a ball arriving on surface `s` (landing / splash). k = strength 0..1. */
function groundBurst(pos, s, k = 1, dir = null) {
  const h = G.hole;
  if (s === 'water') {
    spray(pos, 26 * k + 8, { color: [215, 235, 255], speed: 3.5, up: 1.8, size: 0.07, life: 1.0, spread: 0.5 });
    ring(pos, { color: 0xe8f6ff, to: 2.6, dur: 0.9, opacity: 0.8, width: 0.12 });
    ring(pos, { color: 0xe8f6ff, from: 0.1, to: 1.5, dur: 0.7, opacity: 0.6, width: 0.15 });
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
    if (u >= 1) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); fx.rings.splice(i, 1); }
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
  if (windFx.pts) { scene.remove(windFx.pts); windFx.pts.geometry.dispose(); windFx.pts.material.dispose(); }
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
    pos[i * 3] = q.x; pos[i * 3 + 1] = heightAt(h, q.x, q.z, true) + q.hy; pos[i * 3 + 2] = q.z;
  }
  windFx.pts.geometry.attributes.position.needsUpdate = true;
}

// =====================================================================  shot prediction & drama
/** Run the (deterministic) physics ahead on a copy of the ball: apex, landing, where it stops, holed or not. */
function predictShot(ball) {
  const b = structuredClone(ball);
  const pr = { apexT: 0, apexY: -1e9, land: null, landT: 0, holed: false, endT: 0, minCup: 1e9, minCupT: 0 };
  const step = 1 / 120;
  let t = 0;
  while ((b.state === 'air' || b.state === 'roll') && t < 30) {
    const ev = stepBall(b, G.hole, G.wind, step, trees);
    t += step;
    if (b.state === 'air' && b.p.y > pr.apexY) { pr.apexY = b.p.y; pr.apexT = t; }
    if (ev === 'land' && !pr.land) { pr.land = { ...b.p }; pr.landT = t; }
    if (b.state !== 'air') {
      const dc = Math.hypot(b.p.x - G.hole.pin[0], b.p.z - G.hole.pin[1]);
      if (dc < pr.minCup) { pr.minCup = dc; pr.minCupT = t; }
    }
  }
  pr.endT = t; pr.stop = { ...b.p }; pr.holed = b.state === 'holed'; pr.wet = b.state === 'water';
  if (!pr.land) { pr.land = { ...b.p }; pr.landT = t; }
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
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=display`);
  ws.onmessage = (ev) => onServer(JSON.parse(ev.data));
  ws.onclose = () => { if (!replaced) setTimeout(connect, 1500); };
}
const toPlayer = (id, msg) => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'to', id, msg }));

// =====================================================================  game state
const G = {
  phase: 'lobby',           // lobby | intro | aim | swing | flight | result | scorecard | final | waiting
  players: new Map(),       // id -> {id, name, color, connected}
  roster: [],               // players in the current game
  holeIdx: 0, hole: HOLES[0], courseIdx: 0, round: COURSES[0].holes.map(i => HOLES[i]),
  wind: { x: 0, z: 0, speed: 0 },
  cur: null, aim: 0, clubIdx: 0, turnId: 1,
  ball: null, flightT: 0, phaseT: 0, timer: null,
  shotFrom: null, shotDir: 0, resultCb: null,
};

function onServer(m) {
  if (m.type === 'replaced') {
    replaced = true;
    banner('Display opened in another window', 'Reload this page to use it here', 1e9, '#ffd84d');
    return;
  }
  if (m.type === 'hello') {
    $('joinUrl').textContent = m.joinUrl;
    G.players.clear();
    for (const p of m.players) G.players.set(p.id, p);
    music.status = m.spotify || null;
    refreshSpotifyLine();
    refreshLobby();
    broadcastState();
  } else if (m.type === 'player_joined') {
    G.players.set(m.player.id, m.player);
    const r = G.roster.find(p => p.id === m.player.id);
    if (r) {
      r.name = m.player.name;
      if (r.awaySince) { r.awaySince = 0; banner(`${r.name} is back`, '', 1200, r.color); }
      if (G.cur === r && G.phase === 'aim') { clearTimeout(G.awayTimer); refreshHud(); }
    }
    else if (G.phase !== 'lobby' && G.phase !== 'final') addToRoster(m.player, true);
    refreshLobby(); refreshRoster();
    if (G.phase === 'waiting') nextTurn();
    sendState(m.player.id);
  } else if (m.type === 'player_left') {
    const p = G.players.get(m.id);
    if (p) p.connected = false;
    refreshLobby(); refreshRoster();
    const r = G.roster.find(q => q.id === m.id);
    if (r && !r.awaySince) r.awaySince = Date.now();   // switching apps: keep their place, don't skip
    if (G.cur && G.cur.id === m.id) G.padHeld = G.aimHeld = false;
    if (G.cur === r && G.phase === 'aim') waitForAway(r);
    for (const q of G.players.values()) if (q.connected) sendState(q.id); // host may have changed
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
    id: p.id, name: p.name, color: p.color,
    scores: late ? Array(G.holeIdx).fill(null) : [],
    strokes: 0, holed: false, pos: { x: G.hole.tee[0], z: G.hole.tee[1] }, prev: null,
    ...makeBall(p.color), golfer: makeGolfer(p.color),
  };
  G.roster.push(r);
  if (late) teeUp(r, G.roster.length - 1);
  return r;
}

function clearRoster() {
  for (const r of G.roster) {
    for (const o of [r.ball, r.marker, r.golfer.group]) { scene.remove(o); disposeTree(o); }
  }
  G.roster = [];
}

function teeUp(r, i) {
  const n = Math.max(1, G.roster.length);
  r.pos = { x: G.hole.tee[0] + (i - (n - 1) / 2) * 1.0, z: G.hole.tee[1] };
  r.strokes = 0; r.holed = false; r.prev = null; r.skipHole = false;
  r.ball.visible = r.markerOn = true;
}

function distToPin(pos) { return Math.hypot(G.hole.pin[0] - pos.x, G.hole.pin[1] - pos.z); }
const totalOf = (r) => r.scores.reduce((a, s) => a + (s ?? 0), 0);
const parOf = (r) => r.scores.reduce((a, s, i) => a + (s == null ? 0 : G.round[i].par), 0);

function stateFor(id) {
  const host = hostId() === id;
  const scores = () => [...G.roster].sort((a, b) => (totalOf(a) - parOf(a)) - (totalOf(b) - parOf(b)))
    .map(r => ({ name: r.name, color: r.color, total: totalOf(r), toPar: totalOf(r) - parOf(r) }));
  switch (G.phase) {
    case 'lobby':
      return { phase: 'lobby', title: "You're in!",
        text: host ? 'You are the host. Pick a course, then start when everyone has joined.' : `Course: ${COURSES[G.courseIdx].name} · waiting for the host…`,
        choices: host ? COURSES.map((c, i) => ({ type: 'course', value: i, label: c.name, sub: c.desc, on: i === G.courseIdx })) : null,
        hostAction: host ? { type: 'start', label: 'Start Game' } : null };
    case 'scorecard':
      return { phase: 'scorecard', title: `Hole ${G.holeIdx + 1} complete`, text: 'Next hole starting soon…', scores: scores(),
        hostAction: host ? { type: 'next', label: 'Next Hole ▶' } : null };
    case 'final': {
      const s = scores();
      return { phase: 'final', title: s.length ? `🏆 ${s[0].name} wins!` : 'Game over', text: 'Final standings', scores: s,
        choices: host ? COURSES.map((c, i) => ({ type: 'course', value: i, label: c.name, sub: c.desc, on: i === G.courseIdx })) : null,
        hostAction: host ? { type: 'again', label: `Play ${COURSES[G.courseIdx].name} ▶` } : null };
    }
    case 'waiting': {
      const away = G.roster.filter(r => !r.holed && !r.skipHole).map(r => r.name).join(', ');
      return { phase: 'wait', title: 'Waiting for players…', text: `${away} stepped away`,
        hostAction: host ? { type: 'skip_away', label: 'Skip them this hole ▶' } : null };
    }
  }
  const me = G.roster.find(r => r.id === id);
  const holeTxt = `Hole ${G.holeIdx + 1} · Par ${G.hole.par}`;
  if (G.phase === 'intro') return { phase: 'wait', title: holeTxt, text: G.hole.name };
  if (G.cur && G.cur.id === id) {
    if (G.phase === 'aim') {
      const c = CLUBS[G.clubIdx];
      return { phase: 'turn', turnId: G.turnId, dist: Math.round(distToPin(G.cur.pos)),
        club: { name: c.name, putter: !!c.putter, max: Math.round(CLUB_DISTANCES[G.clubIdx].total) } };
    }
    return { phase: 'watch', title: 'Watch the ball!', text: holeTxt };
  }
  return { phase: 'wait', title: G.cur ? `${G.cur.name}'s turn` : holeTxt,
    text: me ? `${holeTxt} · You: ${me.holed ? 'holed out' : me.strokes + ' strokes'}` : holeTxt };
}
function sendState(id) {
  if (!connected(id)) return;
  toPlayer(id, { type: 'state', ...stateFor(id) });
  toPlayer(id, musicFor(id));
}
function broadcastState() { for (const p of G.players.values()) if (p.connected) sendState(p.id); }

function handleInput(id, m) {
  const isHost = hostId() === id;
  if (m.type === 'start' && G.phase === 'lobby' && isHost) return startGame();
  if (m.type === 'course' && (G.phase === 'lobby' || G.phase === 'final') && isHost && COURSES[m.value]) {
    G.courseIdx = m.value; refreshLobby(); previewCourse(); return broadcastState();
  }
  if (m.type === 'next' && G.phase === 'scorecard' && isHost) return advanceHole();
  if (m.type === 'skip_away' && G.phase === 'waiting' && isHost) {
    for (const r of G.roster) if (!r.holed && !connected(r.id)) r.skipHole = true;
    return nextTurn();
  }
  if (m.type === 'again' && G.phase === 'final' && isHost) return startGame();
  if (m.type === 'music' && isHost) return musicCommand(String(m.action || ''));
  if (!G.cur || G.cur.id !== id) return;
  if (m.type === 'pad') { G.padHeld = !!m.held; return; }
  if (m.type === 'aiming') { G.aimHeld = !!m.on; return; }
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
      const gf = G.cur.golfer;
      const a = +m.a;
      if (Number.isFinite(a)) { gf.live = Math.max(-2.7, Math.min(0.6, a)); gf.liveT = performance.now(); gf.queue = []; gf.seg = null; }
      if (Number.isFinite(+m.f)) G.face = { f: +m.f, l: !!m.l, t: performance.now() };
    } else if (m.type === 'swing_start') {
      const gf = G.cur.golfer;
      if (!liveActive(gf)) {            // phone isn't streaming its pose: play a canned backswing
        gf.queue = []; gf.seg = null;
        golferTo(gf, putter ? -0.55 : -2.3, putter ? 0.5 : 0.8);
      }
    } else if (m.type === 'swing_cancel') {
      const gf = G.cur.golfer;
      gf.queue = []; gf.seg = null; gf.live = null;
      golferTo(gf, 0, 0.4);
    } else if (m.type === 'shot' && m.turnId === G.turnId) {
      takeShot(+m.power || 0, +m.curve || 0, !!m.l);
    }
  }
}

// =====================================================================  flow
function startGame() {
  clearTimeout(G.timer);
  clearRoster();
  const C = COURSES[G.courseIdx];
  G.round = C.holes ? C.holes.map(i => HOLES[i])
    : [...HOLES].map(h => [Math.random(), h]).sort((a, b) => a[0] - b[0]).slice(0, C.random).map(x => x[1]);
  G.holeIdx = 0; G.hole = G.round[0];
  for (const p of G.players.values()) if (p.connected) addToRoster(p);
  if (!G.roster.length) return;
  $('lobby').classList.remove('on');
  startHole();
}

function startHole() {
  clearTimeout(G.timer);
  G.hole = G.round[G.holeIdx];
  buildHole(G.hole);
  G.roster.forEach((r, i) => teeUp(r, i));
  const calm = Math.random() < 0.2;
  const speed = calm ? 0 : (0.5 + Math.random() * 5) * (themeOf(G.hole).wind ?? 1);
  const a = Math.random() * Math.PI * 2;
  G.wind = { x: Math.sin(a) * speed, z: Math.cos(a) * speed, speed };
  flagGroup.rotation.y = a - Math.PI / 2;
  G.cur = null;
  for (const r of G.roster) r.golfer.group.visible = false;
  aimLine.visible = aimRing.visible = false;
  $('scorecard').classList.remove('on');
  $('hud').classList.add('on');
  setPhase('intro');
  const len = Math.round(Math.hypot(G.hole.pin[0] - G.hole.tee[0], G.hole.pin[1] - G.hole.tee[1]));
  banner(`Hole ${G.holeIdx + 1} · Par ${G.hole.par}`, `${G.hole.name} — ${len} m`, 3800);
  refreshHud(); refreshRoster(); broadcastState();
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
  G.padHeld = false; G.aimHeld = false;
  duckMusic(false);
  const todo = G.roster.filter(r => !r.holed && !r.skipHole);
  if (!todo.length) return endHole();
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
  updateAimGuide();
  refreshHud(); refreshRoster();
  banner(`${cur.name}'s turn`, `Stroke ${cur.strokes + 1}`, 1600, cur.color);
  sfx.turn();
  if (!connected(cur.id)) waitForAway(cur);
  broadcastState();
}

function takeShot(power, curve, lefty = false) {
  const r = G.cur, club = CLUBS[G.clubIdx];
  G.turnId++;
  setPhase('swing');
  duckMusic(true);
  aimLine.visible = aimRing.visible = false;
  // Over-swinging (> 100%) adds a little extra but makes the shot wild.
  if (power > 1) {
    const over = power - 1;
    curve += (Math.random() - 0.5) * over * 4;
    power = 1 + over * 0.35;
  }
  const gf = r.golfer;
  const back = club.putter ? -0.55 : -2.3;
  const wasLive = liveActive(gf);
  gf.queue = []; gf.seg = null; gf.live = null;
  if (wasLive) {
    // The phone already swung through impact: strike right away so the ball leaves in sync.
    golferTo(gf, 0, Math.min(0.12, 0.02 + Math.abs(gf.angle) * 0.08), (t) => t * t, () => launchBall(power, curve, lefty));
  } else {
    if (gf.angle > back * 0.8) golferTo(gf, back, club.putter ? 0.35 : 0.3);
    golferTo(gf, 0, club.putter ? 0.22 : 0.12, (t) => t * t, () => launchBall(power, curve, lefty));
  }
  golferTo(gf, club.putter ? 0.6 : 2.6, club.putter ? 0.3 : 0.35, (t) => 1 - (1 - t) * (1 - t));
  broadcastState();
}

// Putts have no sidespin, so the face angle steers the start line instead
// (a real putter face sets most of the start direction).
const PUTT_FACE_K = 0.6, PUTT_FACE_MAX = 5;   // start-line degrees per face degree, cap

function launchBall(power, curve, lefty = false) {
  const r = G.cur, club = CLUBS[G.clubIdx];
  const surf = surfaceAt(G.hole, r.pos.x, r.pos.z);
  const { lie, spinLie } = lieFor(surf, club);
  const face = curve * 14;                                  // degrees, + = ball goes right
  const off = club.putter ? Math.max(-PUTT_FACE_MAX, Math.min(PUTT_FACE_MAX, face * PUTT_FACE_K)) : 0;
  const L = launch(club, Math.max(0.02, power), G.aim - off * Math.PI / 180, lie, curve, spinLie);
  G.faceShot = { f: face, l: lefty, putter: !!club.putter, off, t: performance.now() };
  G.ball = { p: { x: r.pos.x, y: heightAt(G.hole, r.pos.x, r.pos.z), z: r.pos.z }, ...L, landed: null };
  r.prev = { ...r.pos };
  r.strokes++;
  G.shotFrom = { ...r.pos };
  G.shotDir = G.aim;
  G.flightT = 0; G.simT = 0;
  G.mmTrail = [{ x: r.pos.x, z: r.pos.z }];
  trailReset();
  r.markerOn = false;
  (club.putter ? sfx.putt : sfx.hit)();
  impactFx({ x: r.pos.x, y: G.ball.p.y, z: r.pos.z }, power, !!club.putter);
  G.bigHit = !club.putter && power >= 0.95;
  // Look ahead: where will this ball go? Used for the camera and the dramatic close-up.
  const pr = G.pred = predictShot(G.ball);
  const putt = !!club.putter, len = Math.hypot(pr.stop.x - r.pos.x, pr.stop.z - r.pos.z);
  pr.dramatic = !pr.wet && (
    (pr.holed && (r.strokes === 1 || r.strokes <= G.hole.par - 2)) ||       // hole-in-one / eagle or better
    (pr.holed && !putt) ||                                                    // chip-in
    (pr.holed && putt && len >= 6) ||                                         // long putt drops
    (!pr.holed && pr.minCup < CUP_R + 0.12 && pr.endT - pr.minCupT < 3.5 && (!putt || len >= 3)));  // agonising near miss
  stopDrama();
  setPhase('flight');
  refreshHud(); refreshRoster(); broadcastState();
}

function updateFlight(dt) {
  const r = G.cur, b = G.ball;
  G.flightT += dt;
  if (G.pred?.dramatic && !drama.on && !G.pred.dramaDone && G.pred.endT - G.simT <= 3 && G.simT > 0.4) {
    G.pred.dramaDone = true; startDrama();
  }
  const step = 1 / 120;
  let n = Math.ceil(dt / step);
  while (n-- > 0 && (b.state === 'air' || b.state === 'roll')) {
    const vy = b.v?.y ?? 0, sp = Math.hypot(b.v?.x ?? 0, b.v?.z ?? 0);
    const ev = stepBall(b, G.hole, G.wind, step, trees);
    G.simT += step;
    const putter = CLUBS[G.clubIdx].putter;
    if (ev === 'tree') { sfx.tree(); crowd.ooh(); }
    else if (ev === 'land') {
      sfx.bounce();
      const s = surfaceAt(G.hole, b.p.x, b.p.z);
      groundBurst(b.p, s, Math.min(1, (-vy + sp * 0.3) / 25), { x: b.v.x / (sp || 1), z: b.v.z / (sp || 1) });
      if (!putter) {
        const carry = Math.round(Math.hypot(b.p.x - G.shotFrom.x, b.p.z - G.shotFrom.z));
        const big = carry >= 220;
        worldTag(b.p, big ? `🔥 ${carry} m` : `${carry} m`, { color: big ? '#ffd84d' : '#fff', size: big ? 52 : 40 });
        if (big) crowd.whoa();
      }
    } else if (ev === 'bounce') { sfx.bounce(); if (-vy > 3) groundBurst(b.p, surfaceAt(G.hole, b.p.x, b.p.z), 0.25); }
    else if (ev === 'water') {
      sfx.splash(); groundBurst(b.p, b.hazard === 'lava' ? 'lava' : 'water', 1); crowd.ooh();
    }
    else if (ev === 'holed') sfx.cup();
    else if (ev === 'lip') { sfx.bounce(); banner('Lip out!', '', 1200, '#ffd84d'); crowd.aah(); }
  }
  if (G.flightT > 30 && (b.state === 'air' || b.state === 'roll')) b.state = 'stop';
  G.mmTrail.push({ x: b.p.x, z: b.p.z });
  if (b.state === 'holed') r.ball.position.set(b.p.x, heightAt(G.hole, b.p.x, b.p.z) + 0.09, b.p.z);  // then sinks in the frame loop
  else r.ball.position.set(b.p.x, b.p.y + 0.09, b.p.z);
  if (b.state === 'air' || (b.state === 'roll' && G.flightT < 15)) trailPush(b.p);
  if (b.state !== 'air' && b.state !== 'roll') resolveShot();
}

function resolveShot() {
  stopDrama();
  const r = G.cur, b = G.ball;
  const club = CLUBS[G.clubIdx];
  const moved = Math.hypot(b.p.x - G.shotFrom.x, b.p.z - G.shotFrom.z);
  let title, sub = club.putter ? '' : `${Math.round(moved)} m`, color = '#fff', penalty = false;
  if (b.state === 'holed') {
    r.holed = true;
    r.pos = { x: G.hole.pin[0], z: G.hole.pin[1] };
    title = scoreName(r.strokes, G.hole.par);
    if (r.strokes < G.hole.par || r.strokes === 1) { color = '#ffd84d'; sfx.cheer(); crowd.roar(r.strokes === 1 ? 2 : 1); }
    else crowd.clap(r.strokes === G.hole.par ? 0.7 : 0.3);
    sub = `${r.name} · ${r.strokes} stroke${r.strokes > 1 ? 's' : ''}`;
  } else {
    const s = b.state === 'water' ? 'water' : surfaceAt(G.hole, b.p.x, b.p.z);
    if (s === 'water' || s === 'ob') {
      penalty = true;
      r.strokes++;
      r.ball.visible = false;
      title = s === 'water' ? (b.hazard === 'lava' ? 'Into the lava!' : 'Splash!') : 'Out of bounds!';
      sub = '+1 penalty stroke';
      if (s === 'ob') crowd.ooh();
      color = '#ff8a7a';
    } else {
      r.pos = { x: b.p.x, z: b.p.z };
      const d = distToPin(r.pos);
      title = { green: d < 3 ? 'Great shot!' : 'On the green', fairway: 'Fairway', tee: 'Fairway', rough: 'Rough', sand: 'Bunker!' }[s] || SURFACES[s].label;
      if (club.putter && d < 0.8) crowd.aah();                       // so close
      else if (!club.putter && s === 'green') crowd.clap(d < 3 ? 1 : 0.5);   // stuck it on the green
      else if (!club.putter && G.bigHit && (s === 'fairway' || s === 'tee')) crowd.clap(0.4);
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
  refreshRoster();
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

function finishGame() {
  setPhase('final');
  showScorecard(true);
  sfx.cheer();
  broadcastState();
}

// =====================================================================  UI
let bannerTimer = null;
function banner(title, sub = '', ms = 2000, color = '#fff') {
  const el = $('banner');
  el.textContent = title;
  el.style.color = color;
  if (sub) { const s = document.createElement('small'); s.textContent = sub; s.style.color = '#fff'; el.append(s); }
  el.classList.add('on');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.remove('on'), ms);
}

function previewCourse() {
  const C = COURSES[G.courseIdx];
  if (G.phase === 'lobby' && C.holes) { G.hole = HOLES[C.holes[0]]; buildHole(G.hole); }
}
function refreshLobby() {
  const C = COURSES[G.courseIdx];
  $('courseLine').innerHTML = '';
  const b = document.createElement('b'); b.textContent = `Course: ${C.name}`;
  const holes = C.holes ? C.holes.map(i => HOLES[i]) : null;
  $('courseLine').append(b, ` — ${C.desc}` + (holes ? ` · ${holes.length} holes, par ${holes.reduce((a, h) => a + h.par, 0)}` : ''));
  const slots = $('slots');
  slots.innerHTML = '';
  const ps = [...G.players.values()].filter(p => p.connected);
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const p = ps[i];
    const d = document.createElement('div');
    d.className = 'slot' + (p ? ' filled' : '');
    if (p) {
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = p.color; dot.style.borderColor = '#17351f';
      const n = document.createElement('span'); n.textContent = p.name + (p.id === hostId() ? ' (host)' : '');
      d.append(dot, n);
    } else d.textContent = `Player ${i + 1}`;
    slots.append(d);
  }
}

function refreshRoster() {
  const box = $('roster');
  box.innerHTML = '';
  for (const r of G.roster) {
    const d = document.createElement('div');
    if (!connected(r.id)) d.className = 'off';
    if (!connected(r.id) && r.awaySince) d.title = 'away';
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = r.color;
    const n = document.createElement('span');
    const tp = totalOf(r) - parOf(r);
    n.textContent = `${r.name} — ${r.holed ? '✔' : ''} ${r.strokes} (${tp > 0 ? '+' + tp : tp === 0 ? 'E' : tp})`;
    if (G.cur === r) n.style.fontWeight = '800';
    d.append(dot, n); box.append(d);
  }
}

function refreshHud() {
  const h = G.hole;
  $('hiHole').textContent = `Hole ${G.holeIdx + 1} · Par ${h.par}`;
  const r = G.cur;
  const tn = $('turnName');
  tn.innerHTML = '';
  if (r) {
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = r.color;
    const n = document.createElement('span'); n.textContent = `${r.name} · Stroke ${Math.min(r.strokes + (G.phase === 'aim' ? 1 : 0), MAX_STROKES)}`;
    tn.append(dot, n);
    const dh = heightAt(h, h.pin[0], h.pin[1]) - heightAt(h, r.pos.x, r.pos.z);
    const elev = Math.abs(dh) >= 0.3 ? ` · ${dh > 0 ? '▲ uphill' : '▼ downhill'} ${Math.abs(dh).toFixed(1)} m` : '';
    $('hiDist').textContent = `${distToPin(r.pos).toFixed(distToPin(r.pos) < 20 ? 1 : 0)} m to pin${elev}`;
    $('hiLie').textContent = `Lie: ${SURFACES[surfaceAt(h, r.pos.x, r.pos.z)].label}`;
    const c = CLUBS[G.clubIdx];
    $('clubBox').innerHTML = '';
    $('clubBox').append(c.name);
    const sm = document.createElement('small');
    sm.textContent = c.putter ? 'Gentle swing for short putts' : `Full swing ≈ ${Math.round(CLUB_DISTANCES[G.clubIdx].total)} m`;
    $('clubBox').append(sm);
    $('clubBox').style.display = G.phase === 'aim' || G.phase === 'swing' ? 'block' : 'none';
  } else {
    $('hiDist').textContent = `${Math.round(Math.hypot(h.pin[0] - h.tee[0], h.pin[1] - h.tee[1]))} m`;
    $('hiLie').textContent = h.name;
    $('clubBox').style.display = 'none';
  }
  $('windTxt').textContent = G.wind.speed < 0.3 ? 'Calm' : `${G.wind.speed.toFixed(1)} m/s`;
  $('windArrow').style.visibility = G.wind.speed < 0.3 ? 'hidden' : 'visible';
}

function showScorecard(final) {
  $('scorecard').classList.add('on');
  $('scTitle').textContent = final ? 'Final Scorecard' : `Hole ${G.holeIdx + 1} complete`;
  const ranked = [...G.roster].sort((a, b) => (totalOf(a) - parOf(a)) - (totalOf(b) - parOf(b)));
  $('scSub').textContent = final && ranked.length ? `🏆 ${ranked[0].name} wins!` : 'Next hole starting soon… (host can skip on their phone)';
  const t = document.createElement('table'); t.className = G.round.length > 18 ? 'sc wide xwide' : G.round.length > 9 ? 'sc wide' : 'sc';
  const head = document.createElement('tr');
  const cells = ['Hole', ...G.round.map((_, i) => i + 1), 'Total'];
  for (const c of cells) { const th = document.createElement('th'); th.textContent = c; head.append(th); }
  t.append(head);
  const parRow = document.createElement('tr');
  for (const c of ['Par', ...G.round.map(h => h.par), G.round.reduce((a, h) => a + h.par, 0)]) { const td = document.createElement('td'); td.textContent = c; parRow.append(td); }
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
    const st = { path: [] };
    const sim = simulateShot(h, r.pos, club, 1, G.aim, lie, null, 0, spinLie, st);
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
  if (!st) return;
  if (!st.configured) { el.textContent = '🎵 Spotify (optional): add your Client ID to spotify.json – see README.'; return; }
  if (!st.loggedIn) {
    const a = document.createElement('a');
    a.href = '/spotify/login'; a.className = 'spBtn'; a.textContent = '🎵 Connect Spotify';
    el.append(a);
    return;
  }
  el.textContent = music.np.active
    ? `🎵 Spotify connected · playing on ${music.np.device}. The host can control music from their phone.`
    : '🎵 Spotify connected · start some music in the Spotify app (PC or phone).';
}

function onMusic(np) {
  music.np = np; music.at = performance.now();
  const on = !!np.active && !!np.title;
  $('music').classList.toggle('on', on);
  if (on) {
    $('mTitle').textContent = np.title;
    $('mArtist').textContent = np.artist + (np.ducked ? '  · 🔉 lowered' : '');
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
  for (const p of G.players.values()) if (p.connected) toPlayer(p.id, musicFor(p.id));
}

let toastTimer = null;
function toast(text) {
  const el = $('toast');
  el.textContent = text; el.classList.add('on');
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
  const L = Math.hypot(h.pin[0] - h.tee[0], h.pin[1] - h.tee[1]);
  const f = [(h.pin[0] - h.tee[0]) / L, (h.pin[1] - h.tee[1]) / L], rt = [-f[1], f[0]];
  const toLocal = (x, z) => { const dx = x - h.tee[0], dz = z - h.tee[1]; return [dx * rt[0] + dz * rt[1], dx * f[0] + dz * f[1]]; };
  let sMin = -30, sMax = 30, uMin = -18, uMax = L + h.green.r + 12;
  for (const [x, z] of [...h.path, h.green.c]) {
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

  // Background: surface colours with hill shading from the height field.
  const bg = document.createElement('canvas');
  bg.width = MM_W; bg.height = MM_H;
  const c = bg.getContext('2d');
  const img = c.createImageData(MM_W, MM_H);
  const H = new Float32Array((MM_W + 1) * (MM_H + 1));
  for (let py = 0; py <= MM_H; py++) for (let px = 0; px <= MM_W; px++) {
    const [x, z] = unmap(px, py); H[py * (MM_W + 1) + px] = heightAt(h, x, z, true);
  }
  for (let py = 0; py < MM_H; py++) for (let px = 0; px < MM_W; px++) {
    const [x, z] = unmap(px + 0.5, py + 0.5);
    const col = surfaceColor(h, surfaceAt(h, x, z));
    const i0 = py * (MM_W + 1) + px;
    const shade = 1 + Math.max(-0.35, Math.min(0.35, ((H[i0] - H[i0 + 1]) + (H[i0] - H[i0 + MM_W + 1])) * 0.9 / scale));
    const k = (py * MM_W + px) * 4;
    img.data[k] = col[0] * shade; img.data[k + 1] = col[1] * shade; img.data[k + 2] = col[2] * shade; img.data[k + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  c.fillStyle = 'rgba(20, 60, 20, 0.75)';
  for (const t of makeTrees(h)) {
    const [px, py] = mm.map(t.x, t.z);
    if (px < -5 || py < -5 || px > MM_W + 5 || py > MM_H + 5) continue;
    c.beginPath(); c.arc(px, py, Math.max(1.2, t.r * scale), 0, Math.PI * 2); c.fill();
  }
  mm.bg = bg;
}

function drawMinimap() {
  if (!mm.bg || !$('hud').classList.contains('on')) return;
  const el = $('minimap'), ctx = el.getContext('2d');
  ctx.setTransform(mm.dpr, 0, 0, mm.dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mm.bg, 0, 0, MM_W, MM_H);
  const h = G.hole;

  // pin
  const [fx, fy] = mm.map(h.pin[0], h.pin[1]);
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(fx, fy, 2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 13); ctx.stroke();
  ctx.fillStyle = '#e63b2e'; ctx.beginPath(); ctx.moveTo(fx, fy - 13); ctx.lineTo(fx + 8, fy - 10); ctx.lineTo(fx, fy - 7); ctx.fill();

  // aim line + predicted landing
  if (G.cur && (G.phase === 'aim' || G.phase === 'swing')) {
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

function updateCamera(dt) {
  const h = G.hole;
  const tee = v3(h.tee[0], heightAt(h, h.tee[0], h.tee[1]), h.tee[1]), pin = v3(h.pin[0], heightAt(h, h.pin[0], h.pin[1]), h.pin[1]);
  const holeDir = pin.clone().sub(tee).normalize();
  let k = 3;
  switch (G.phase) {
    case 'lobby': case 'final': case 'scorecard': {
      const pv = previewHole && PREVIEW.get('view');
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
        const gb = groundY(b.x, b.z), pr = G.pred, st = G.ball.state;
        const land = pr ? v3(pr.land.x, groundY(pr.land.x, pr.land.z), pr.land.z) : bp;
        const side = v3(d.z, 0, -d.x);
        if (st === 'air' && G.ball.v.y > 0 && G.phase === 'flight') {
          // 1) launch: low chase close to the turf, racing up after the ball
          tPos.copy(bp).addScaledVector(d, -9); tPos.y = gb + 1.1 + (b.y - gb) * 0.35;
          tLook.copy(bp).addScaledVector(d, 6);
          k = 5;
        } else if (st === 'air' && G.phase === 'flight') {
          // 2) past the apex: pull back and look down on where it is going to land
          tPos.copy(land).addScaledVector(d, -24).addScaledVector(side, 9); tPos.y = land.y + 22;
          tLook.copy(bp).lerp(land, 0.55);
          k = 1.6;
        } else {
          // 3) on the ground: follow it to rest
          tPos.copy(bp).addScaledVector(d, -12).addScaledVector(side, 3); tPos.y = gb + 7;
          tLook.copy(bp);
          k = 2.2;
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
  const a = 1 - Math.exp(-k * dt);
  camPos.lerp(tPos, a);
  camLook.lerp(tLook, Math.min(1, a * 1.5));
  camera.position.copy(camPos);
  camera.lookAt(camLook);

  // Keep the shadow map centred where we look.
  sun.target.position.copy(camLook);
  sun.position.copy(sun.target.position).add(v3(-40, 90, -30));

  // Wind arrow relative to the view direction.
  const camYaw = Math.atan2(camLook.x - camPos.x, camLook.z - camPos.z);
  const windYaw = Math.atan2(G.wind.x, G.wind.z);
  $('windArrow').style.transform = `rotate(${-(windYaw - camYaw) * 180 / Math.PI}deg)`;
}

// =====================================================================  loop
let last = performance.now();
// ---- clubface meter: live while the pad is held, then shows the result for a moment
const fmEl = $('faceMeter');
let fmKey = '';
function faceWords(f, lefty, putter) {
  const a = Math.abs(f), right = f > 0, away = right !== lefty, arrowL = right ? '' : '← ', arrowR = right ? ' →' : '';
  if (putter) {
    if (a < 1.5) return { txt: 'Square – on line', col: '#7dff7d' };
    return { txt: `${arrowL}${right ? 'Push' : 'Pull'} ${(a * PUTT_FACE_K).toFixed(1)}°${arrowR}`, col: a < 4 ? '#ffd84d' : '#ff6b5b' };
  }
  if (a < 2.5) return { txt: 'Square – straight', col: '#7dff7d' };
  if (a < 9) return { txt: `${arrowL}${away ? 'Fade' : 'Draw'}${arrowR}`, col: '#ffd84d' };
  return { txt: `${arrowL}${away ? 'Slice' : 'Hook'}${arrowR}`, col: '#ff6b5b' };
}
function updateFaceMeter(now) {
  const putter = !!CLUBS[G.clubIdx]?.putter;
  let d = null, done = false;
  if (G.face && ((G.phase === 'aim' && G.padHeld && now - G.face.t < 1500) || (G.phase === 'swing' && now - G.face.t < 5000))) d = { f: G.face.f, l: G.face.l, putter };
  else if (G.faceShot && now - G.faceShot.t < 2800) { d = G.faceShot; done = true; }
  fmEl.classList.toggle('on', !!d);
  if (!d) { fmKey = ''; return; }
  const range = d.putter ? 8 : 20, sq = d.putter ? 1.5 : 2.5, mid = d.putter ? 4 : 9;
  const key = `${d.putter}|${d.l}`;
  if (key !== fmKey) {          // zone colours depend on the club; end labels on handedness
    fmKey = key;
    const pc = (x) => `${50 + x / range * 50}%`;
    $('fmBar').style.background = `linear-gradient(90deg, #ff6b5b 0 ${pc(-mid)}, #ffd84d ${pc(-mid)} ${pc(-sq)}, #7dff7d ${pc(-sq)} ${pc(sq)}, #ffd84d ${pc(sq)} ${pc(mid)}, #ff6b5b ${pc(mid)} 100%)`;
    $('fmL').textContent = d.putter ? '← pull' : d.l ? '← slice' : '← hook';
    $('fmR').textContent = d.putter ? 'push →' : d.l ? 'hook →' : 'slice →';
  }
  $('fmNeedle').style.left = `${50 + Math.max(-1, Math.min(1, d.f / range)) * 50}%`;
  const w = faceWords(d.f, d.l, d.putter);
  $('fmLabel').textContent = w.txt; $('fmLabel').style.color = w.col;
  fmEl.classList.toggle('done', done);
}

function frame(now) {
  const rdt = Math.max(0, Math.min(0.05, (now - last) / 1000));   // rAF time can be slightly behind performance.now() on the first frame
  last = now;
  const dt = rdt * timeScale(rdt);            // game time (slow motion after a big strike)
  G.phaseT += dt;
  if (G.phase === 'flight') updateFlight(dt);
  updateFx(dt);
  updateTags(rdt);
  updateWindFx(dt, now);
  updateFaceMeter(now);
  for (const r of G.roster) {
    updateGolfer(r.golfer, dt);
    // fade while aiming, holding the pad, and through the whole swing (incl. the follow-through after launch)
    const swinging = G.phase === 'swing' || (G.phase === 'flight' && G.flightT < 1);
    const target = r === G.cur && (((G.aimHeld || G.padHeld) && G.phase === 'aim') || swinging) ? 0.3 : 1;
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
    r.marker.visible = !!r.markerOn && !G.padHeld;          // hidden while the swing pad is held
    r.marker.rotation.y += dt * 2;
  }
  if (flagGroup) flagGroup.children[1].rotation.y = Math.sin(now / 250) * 0.15 * Math.min(1, G.wind.speed / 3);
  aimRing.rotation.y += dt;
  if (greenGrid) greenGrid.visible = !!G.cur && !G.padHeld && CLUBS[G.clubIdx].putter && ['aim', 'swing', 'flight', 'result'].includes(G.phase);
  updateCamera(dt);
  drawMinimap();
  updateMusicProgress(now);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}


// Dev preview (no server connection): /?preview=<hole#>&view=tee|green|orbit
const PREVIEW = new URLSearchParams(location.search);
const previewHole = +PREVIEW.get('preview');
if (previewHole) {
  G.hole = HOLES[previewHole - 1] || HOLES[0];
  buildHole(G.hole);
  $('lobby').classList.remove('on'); $('hud').classList.add('on');
  $('hiHole').textContent = `Hole ${previewHole} · Par ${G.hole.par}`; $('hiLie').textContent = G.hole.name;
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
  buildHole(HOLES[0]);
  refreshLobby();
  connect();
}
requestAnimationFrame(frame);
