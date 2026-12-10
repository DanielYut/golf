// The ground of a hole: its surface texture (pixels) and terrain mesh (plain arrays, no three.js).
// This is the slow part of building a hole, so the display runs it in a worker (this same file) and
// the page keeps drawing; groundArrays() is also imported directly as a fallback.
import { HOLES, holeBounds, surfaceAt, surfaceColor, slopeAt, heightAt, makeTrees } from './course.js';

/** Generator (yields now and then, so it can also be run in slices): the result's typed arrays. */
export function* groundArrays(h) {
  // Paint the surface map.
  const b = holeBounds(h, 95);
  const W = b.maxX - b.minX, D = b.maxZ - b.minZ;
  const ppm = Math.min(3, 2048 / Math.max(W, D));
  const cw = Math.ceil(W * ppm), ch = Math.ceil(D * ppm);
  const px4 = new Uint8ClampedArray(cw * ch * 4);
  // Surfaces on a coarse grid (every 4 px) first; a pixel is looked up on its own only near a boundary
  // (where its block's corners disagree): ~10x fewer surfaceAt calls, identical apart from a few slivers.
  const S = 4, gw = Math.ceil(cw / S) + 1, gh = Math.ceil(ch / S) + 1, coarse = new Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    const z = b.minZ + (Math.min(j * S, ch - 1) + 0.5) / ppm;
    for (let i = 0; i < gw; i++) coarse[j * gw + i] = surfaceAt(h, b.minX + (Math.min(i * S, cw - 1) + 0.5) / ppm, z);
  }
  const colors = {};
  let k = 0;
  for (let py = 0; py < ch; py++) {
    const z = b.minZ + (py + 0.5) / ppm, r0 = ((py / S) | 0) * gw, r1 = r0 + gw;
    for (let px = 0; px < cw; px++) {
      const x = b.minX + (px + 0.5) / ppm;
      const i = (px / S) | 0, a = coarse[r0 + i];
      const s = a === coarse[r0 + i + 1] && a === coarse[r1 + i] && a === coarse[r1 + i + 1] ? a : surfaceAt(h, x, z);
      const c = colors[s] ??= surfaceColor(h, s);
      let g = Math.imul(px, 374761393) + Math.imul(py, 668265263) | 0;        // grain: integer hash, -10..10
      g = Math.imul(g ^ (g >>> 13), 1274126177);
      let n = ((g ^ (g >>> 16)) / 2147483648) * 10;
      if (s === 'fairway' || s === 'tee') n += (Math.floor((z + x * 0.15) / 8) % 2 ? 9 : -3);
      else if (s === 'green') n += (Math.floor((x - z * 0.3) / 2.5) % 2 ? 7 : 0);
      else if (s === 'rough' || s === 'ob' || s === 'waste') n += Math.sin(x * 0.21) * Math.cos(z * 0.17) * 8;
      else if (s === 'sand') {                // bunker walls lit toward the sun and shaded away, so the hollow reads
        const { gx, gz } = slopeAt(h, x, z);
        n += Math.max(-46, Math.min(46, (gx * 0.8 + gz * 0.6) * 110));
      }
      px4[k++] = c[0] + n; px4[k++] = c[1] + n; px4[k++] = c[2] + n * 0.6; px4[k++] = 255;
    }
    if (py % 8 === 7) yield;
  }
  // Terrain mesh: a flat grid (laid out like three's PlaneGeometry(W, D, segX, segZ).rotateX(-PI/2))
  // displaced by the height field.
  const segX = Math.ceil(W / 1.0), segZ = Math.ceil(D / 1.0), nx = segX + 1, nz = segZ + 1, count = nx * nz;
  const cx0 = (b.minX + b.maxX) / 2, cz0 = (b.minZ + b.maxZ) / 2, dx = W / segX, dz = D / segZ;
  const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), y = new Float32Array(count);
  for (let iz = 0, i = 0; iz < nz; iz++) {
    const lz = iz * dz - D / 2;
    for (let ix = 0; ix < nx; ix++, i++) {
      const lx = ix * dx - W / 2;
      pos[i * 3] = lx; pos[i * 3 + 1] = y[i] = heightAt(h, lx + cx0, lz + cz0, true); pos[i * 3 + 2] = lz;
      uv[i * 2] = ix / segX; uv[i * 2 + 1] = 1 - iz / segZ;
    }
    if (iz % 12 === 11) yield;
  }
  // Normals straight from the height grid (central differences).
  const nrm = new Float32Array(count * 3);
  for (let iz = 0; iz <= segZ; iz++) {
    const z0 = Math.max(0, iz - 1), z1 = Math.min(segZ, iz + 1);
    for (let ix = 0; ix <= segX; ix++) {
      const x0 = Math.max(0, ix - 1), x1 = Math.min(segX, ix + 1);
      const gx = (y[iz * nx + x1] - y[iz * nx + x0]) / ((x1 - x0) * dx);
      const gz = (y[z1 * nx + ix] - y[z0 * nx + ix]) / ((z1 - z0) * dz);
      const k = 1 / Math.hypot(gx, 1, gz), o = (iz * nx + ix) * 3;
      nrm[o] = -gx * k; nrm[o + 1] = k; nrm[o + 2] = -gz * k;
    }
    if (iz % 40 === 39) yield;
  }
  // The triangles in ~48 m blocks that share the vertex data (so normals and seams are exactly the same)
  // but each has its own bounds: blocks behind the camera or off-screen aren't drawn at all.
  const B = 48, parts = [];
  for (let z0 = 0; z0 < segZ; z0 += B) for (let x0 = 0; x0 < segX; x0 += B) {
    const z1 = Math.min(segZ, z0 + B), x1 = Math.min(segX, x0 + B);
    const idx = new Uint32Array((z1 - z0) * (x1 - x0) * 6);
    let n = 0, lo = Infinity, hi = -Infinity;
    for (let iz = z0; iz < z1; iz++) for (let ix = x0; ix < x1; ix++) {
      const a = iz * nx + ix, b2 = a + nx, c = b2 + 1, d = a + 1;          // three's PlaneGeometry winding
      idx[n++] = a; idx[n++] = b2; idx[n++] = d; idx[n++] = b2; idx[n++] = c; idx[n++] = d;
    }
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) { const v = y[iz * nx + ix]; if (v < lo) lo = v; if (v > hi) hi = v; }
    parts.push({ idx, box: [-W / 2 + x0 * dx, lo, -D / 2 + z0 * dz, -W / 2 + x1 * dx, hi, -D / 2 + z1 * dz] });
    yield;
  }
  return { b, cx0, cz0, cw, ch, px4, pos, nrm, uv, parts, grid: { x0: b.minX, z0: b.minZ, sx: dx, sz: dz, nx, nz, y } };
}

/** All of it at once. */
export function groundNow(h) {
  const it = groundArrays(h);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

// As a worker: { id, hole } in, { id, res } out (the arrays moved over, not copied) - with where the
// hole's trees stand, which the page would otherwise work out as it builds the hole.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data: { id, hole } }) => {
    const res = groundNow(HOLES[hole]);
    res.trees = makeTrees(HOLES[hole]);
    const moved = [res.px4.buffer, res.pos.buffer, res.nrm.buffer, res.uv.buffer, res.grid.y.buffer, ...res.parts.map(p => p.idx.buffer)];
    self.postMessage({ id, res }, moved);
  };
}
