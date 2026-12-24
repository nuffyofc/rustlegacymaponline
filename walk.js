// First-person walking: gravity, jumping, and solid terrain, buildings, rocks and tree trunks.
import * as THREE from 'three';

const R = 0.4, SPHERES = [0.45, 0.95, 1.4], CELL = 8, ROCK_CELL = 64, REACH = 14;
const key = (a, b) => (a + 4096) * 16384 + b + 4096;

export function createWalker({ S, geo, ground, treesNear }) {
  const verts = k => new Float32Array(geo, S.meshes[k].pos, S.meshes[k].n * 3), index = k => new Uint32Array(geo, S.meshes[k].idx, S.meshes[k].ni);
  const add = (map, k, v) => { const l = map.get(k); if (l) l.push(v); else map.set(k, [v]); };
  const v = new THREE.Vector3(), m = new THREE.Matrix4();
  const world = (k, matrix) => {
    const p = verts(k), out = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) v.fromArray(p, i).applyMatrix4(matrix).toArray(out, i);
    return out;
  };
  // buildings and props: every triangle in a fine grid, in world space
  const fixed = [], fixedGrid = new Map();
  for (const o of S.objs) {
    const p = world(o.mesh, m.fromArray(o.m)), ix = index(o.mesh);
    for (let i = 0; i < ix.length; i += 3) {
      const t = []; for (let j = 0; j < 3; j++) t.push(p[ix[i + j] * 3], p[ix[i + j] * 3 + 1], p[ix[i + j] * 3 + 2]);
      const id = fixed.push(t) - 1;
      for (let a = Math.floor(Math.min(t[0], t[3], t[6]) / CELL); a <= Math.floor(Math.max(t[0], t[3], t[6]) / CELL); a++)
        for (let b = Math.floor(Math.min(t[2], t[5], t[8]) / CELL); b <= Math.floor(Math.max(t[2], t[5], t[8]) / CELL); b++) add(fixedGrid, key(a, b), id);
    }
  }
  // rocks: only their bounds are stored; triangles are unpacked when the player is near
  const rocks = [], rockGrid = new Map();
  for (const r of S.rocks) {
    const p = verts(r.mesh), box = new THREE.Box3().setFromArray(p), centre = box.getCenter(new THREE.Vector3()), rad = box.getSize(new THREE.Vector3()).length() / 2;
    for (let i = 0; i < r.count; i++) {
      const mat = new THREE.Matrix4().fromArray(new Float32Array(geo, r.off + i * 64, 16)), c = centre.clone().applyMatrix4(mat), q = rad * mat.getMaxScaleOnAxis();
      const id = rocks.push({ mesh: r.mesh, mat, c, q }) - 1;
      for (let a = Math.floor((c.x - q) / ROCK_CELL); a <= Math.floor((c.x + q) / ROCK_CELL); a++)
        for (let b = Math.floor((c.z - q) / ROCK_CELL); b <= Math.floor((c.z + q) / ROCK_CELL); b++) add(rockGrid, key(a, b), id);
    }
  }

  let tris = [], trees = [], gx = 1e9, gz = 1e9;
  const gather = (x, z) => {
    if (Math.hypot(x - gx, z - gz) < 5) return;
    gx = x; gz = z; tris = []; trees = treesNear(x, z);
    const push = t => {
      const b = [Math.min(t[0], t[3], t[6]), Math.max(t[0], t[3], t[6]), Math.min(t[1], t[4], t[7]), Math.max(t[1], t[4], t[7]), Math.min(t[2], t[5], t[8]), Math.max(t[2], t[5], t[8])];
      if (b[1] < x - REACH || b[0] > x + REACH || b[5] < z - REACH || b[4] > z + REACH) return;
      const a = new THREE.Vector3(t[0], t[1], t[2]), c = new THREE.Vector3(t[3], t[4], t[5]), d = new THREE.Vector3(t[6], t[7], t[8]);
      const tri = new THREE.Triangle(a, c, d), n = tri.getNormal(new THREE.Vector3());
      if (n.lengthSq() > 0.5) tris.push({ tri, b, up: Math.abs(n.y) });
    };
    const seen = new Set(), g = (q, s) => Math.floor(q / s);
    for (let a = g(x - REACH, CELL); a <= g(x + REACH, CELL); a++) for (let b = g(z - REACH, CELL); b <= g(z + REACH, CELL); b++) for (const i of fixedGrid.get(key(a, b)) || []) seen.add(i);
    for (const i of seen) push(fixed[i]);
    const near = new Set();
    for (let a = g(x - REACH, ROCK_CELL); a <= g(x + REACH, ROCK_CELL); a++) for (let b = g(z - REACH, ROCK_CELL); b <= g(z + REACH, ROCK_CELL); b++) for (const i of rockGrid.get(key(a, b)) || []) near.add(i);
    for (const i of near) {
      const r = rocks[i]; if (Math.hypot(r.c.x - x, r.c.z - z) > r.q + REACH * 1.42) continue;
      const p = world(r.mesh, r.mat), ix = index(r.mesh);
      for (let j = 0; j < ix.length; j += 3) { const t = []; for (let k = 0; k < 3; k++) t.push(p[ix[j + k] * 3], p[ix[j + k] * 3 + 1], p[ix[j + k] * 3 + 2]); push(t); }
    }
  };

  const pos = new THREE.Vector3(), vel = new THREE.Vector3(), c = new THREE.Vector3(), cp = new THREE.Vector3(), n = new THREE.Vector3();
  let onGround = 0;                                        // seconds of "still counts as standing" left
  const floor = (x, z) => Math.max(ground(x, z), S.sea - 1.1);   // shallow wading depth
  const land = () => { if (vel.y < 0) vel.y = 0; onGround = 0.12; };
  const collide = () => {
    for (let pass = 0; pass < 3; pass++) {
      let hit = false;
      for (const h of SPHERES) for (const t of tris) {
        c.set(pos.x, pos.y + h, pos.z); const b = t.b;
        if (b[0] > c.x + R || b[1] < c.x - R || b[2] > c.y + R || b[3] < c.y - R || b[4] > c.z + R || b[5] < c.z - R) continue;
        t.tri.closestPointToPoint(c, cp); n.subVectors(c, cp); const d = n.length();
        if (d >= R || d < 1e-5) continue;
        n.divideScalar(d); hit = true; const depth = R - d, low = h === SPHERES[0], flat = Math.hypot(n.x, n.z);
        if (low && n.y > 0.05 && ((n.y > 0.6 && t.up > 0.5) || (t.up < 0.1 && cp.y - pos.y < 0.38))) { pos.y += Math.min(depth / Math.max(n.y, 0.25), 0.12); land(); }   // floors and steps
        else if (flat < 0.35) { pos.y += n.y * depth; if (n.y < 0 && vel.y > 0) vel.y = 0; else if (n.y > 0) land(); }                                                    // ceilings
        else { const push = Math.min(depth / flat, 0.3); pos.x += n.x / flat * push; pos.z += n.z / flat * push; }                                                        // walls
      }
      if (!hit) break;
    }
    for (const t of trees) {
      if (t.bush || pos.y > t.y + 8) continue;
      const dx = pos.x - t.x, dz = pos.z - t.z, d = Math.hypot(dx, dz), r = R + t.r;
      if (d < r && d > 1e-4) { pos.x += dx / d * (r - d); pos.z += dz / d * (r - d); }
    }
  };
  const slope = (x, z) => [(ground(x + 1, z) - ground(x - 1, z)) / 2, (ground(x, z + 1) - ground(x, z - 1)) / 2];

  const step = (dt, fwd, side, yaw, run, jump) => {
    if (!dt) return;
    const len = Math.hypot(fwd, side) || 1, speed = (run ? 9 : 4.5) * (pos.y < S.sea - 0.6 ? 0.5 : 1), s = Math.sin(yaw), k = Math.cos(yaw);
    let wx = (-s * fwd + k * side) / len * speed, wz = (-k * fwd - s * side) / len * speed;
    const [sx, sz] = slope(pos.x, pos.z), steep = Math.hypot(sx, sz);
    if (steep > 1.2 && pos.y < ground(pos.x, pos.z) + 0.3) {              // too steep to climb: only sideways or down
      const up = (wx * sx + wz * sz) / steep; if (up > 0) { wx -= sx / steep * up; wz -= sz / steep * up; }
    }
    const ease = 1 - Math.exp(-dt * (onGround > 0 ? 12 : 3));
    vel.x += (wx - vel.x) * ease; vel.z += (wz - vel.z) * ease;
    if (jump && onGround > 0) { vel.y = 6; onGround = 0; }
    const count = Math.max(1, Math.ceil(Math.max(vel.length() * dt / 0.15, dt / 0.02))), h = dt / count;
    for (let i = 0; i < count; i++) {
      const stood = onGround > 0; onGround -= h; vel.y = Math.max(-45, vel.y - 18 * h);
      pos.addScaledVector(vel, h); gather(pos.x, pos.z); collide();
      const f = floor(pos.x, pos.z);
      if (pos.y <= f + (stood && vel.y <= 0 ? 0.25 : 0)) { pos.y = f; land(); }
    }
  };
  const place = (x, y, z) => { pos.set(x, Math.max(y, floor(x, z)), z); vel.set(0, 0, 0); gather(x, z); };

  // is this spot open ground, clear of objects, with nothing overhead?
  const isOpen = (x, z) => {
    const y = ground(x, z); if (y < S.sea + 2 || Math.hypot(...slope(x, z)) > 0.35) return false;
    gather(x, z); c.set(x, y + 1.2, z);
    for (const t of trees) if (Math.hypot(t.x - x, t.z - z) < 2) return false;
    for (const t of tris) {
      t.tri.closestPointToPoint(c, cp); if (cp.distanceTo(c) < 1.1) return false;
      const { a, b, c: d } = t.tri, w = (b.z - d.z) * (a.x - d.x) + (d.x - b.x) * (a.z - d.z); if (Math.abs(w) < 1e-6) continue;
      const u = ((b.z - d.z) * (x - d.x) + (d.x - b.x) * (z - d.z)) / w, q = ((d.z - a.z) * (x - d.x) + (a.x - d.x) * (z - d.z)) / w;
      if (u >= 0 && q >= 0 && u + q <= 1 && u * a.y + q * b.y + (1 - u - q) * d.y > y + 0.6) return false;
    }
    return true;
  };
  return { pos, vel, step, place, isOpen, standing: () => onGround > 0 };
}
