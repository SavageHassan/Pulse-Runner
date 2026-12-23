import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { muscle, pair, rigid, sculpt, scalyHide, toSkin } from './Sculpt.js';

/** T-rex body for the animated skeleton in trex.glb, in that file's units (about 8 to the metre). */
const LEG = (s) => (s < 0 ? 'R' : 'L');
const MUSCLES = [
  // Trunk and tail
  muscle('Hips', [0, 9.5, 0.1], 2.35, [0, 9.4, 2.6], 2.4, { s: [0.88, 1.08, 1], k: 1 }),
  muscle('Torso', [0, 9.5, 2.8], 2.35, [0, 10.6, 5.7], 1.85, { s: [0.9, 1.08, 1], k: 1 }),
  muscle('Shoulders', [0, 11.0, 5.8], 1.75, [0, 12.5, 7.4], 1.42, { s: [0.88, 1, 1], k: 1 }),
  muscle('Neck', [0, 12.5, 7.4], 1.42, [0, 13.7, 9.0], 1.18, { s: [0.86, 1, 1], k: 0.9 }),
  muscle('Tail1', [0, 9.6, -0.8], 2.15, [0, 9.15, -4.4], 1.45, { s: [0.86, 1, 1], k: 1 }),
  muscle('Tail2', [0, 9.15, -4.4], 1.45, [0, 8.95, -7.4], 0.98, { s: [0.88, 1, 1], k: 0.7 }),
  muscle('Tail3', [0, 8.95, -7.4], 0.98, [0, 9.5, -11.4], 0.52, { k: 0.5 }),
  muscle('Tail4', [0, 9.5, -11.4], 0.52, [0, 9.7, -14.4], 0.26, { k: 0.4 }),
  muscle('Tail5', [0, 9.7, -14.4], 0.26, [0, 9.9, -16.4], 0.10, { k: 0.3 }),
  // Skull: deep at the back, long square snout, jaw hanging open
  muscle('Head', [0, 14.2, 9.9], 1.25, [0, 14.25, 10.8], 1.12, { s: [0.95, 0.95, 1], k: 0.7 }),
  muscle('Head', [0, 14.12, 10.9], 0.95, [0, 13.92, 14.1], 0.70, { s: [0.92, 0.95, 1], k: 0.4 }),
  muscle('Head', [0, 12.95, 10.0], 0.78, [0, 12.05, 13.5], 0.46, { s: [1.08, 0.78, 1], k: 0.28 }),
  ...pair((s) => [
    muscle('Head', [s * 0.82, 13.55, 10.0], 0.62, [s * 0.72, 13.0, 10.5], 0.42, { k: 0.45 }),
    muscle('Head', [s * 0.50, 14.72, 11.4], 0.30, [s * 0.40, 14.38, 14.0], 0.26, { k: 0.35 }),
    muscle('Head', [s * 0.55, 13.70, 11.4], 0.42, [s * 0.40, 13.52, 14.1], 0.36, { k: 0.3 }),
    muscle('Head', [s * 0.40, 12.55, 11.0], 0.38, [s * 0.26, 12.15, 13.4], 0.30, { k: 0.25 }),
    muscle('Head', [s * 0.84, 15.02, 10.55], 0.30, [s * 0.92, 14.98, 11.45], 0.20, { k: 0.3 }),
    muscle('Head', [s * 1.24, 14.52, 11.05], 0.36, undefined, undefined, { cut: true, k: 0.2 }),
    muscle('Head', [s * 0.46, 14.18, 14.62], 0.15, undefined, undefined, { cut: true, k: 0.1 }),
    // Arms
    muscle('Torso', [s * 1.45, 10.0, 4.9], 0.85, undefined, undefined, { k: 0.7 }),
    muscle(`FrontUpLeg${LEG(s)}`, [s * 1.95, 9.8, 4.9], 0.62, [s * 2.07, 8.25, 5.3], 0.36, { k: 0.35 }),
    muscle(`FrontLowLeg${LEG(s)}`, [s * 2.07, 8.2, 5.35], 0.37, [s * 1.7, 7.5, 6.45], 0.22, { k: 0.2 }),
    ...[-0.17, 0.17].map((o) => muscle(`FrontFoot${LEG(s)}`, [s * 1.68 + o * 0.5, 7.48, 6.5], 0.17, [s * 1.62 + o * 1.6, 6.95, 7.05], 0.09, { k: 0.1 })),
    // Legs: thigh forward to the knee, shin back to the ankle, then up on the toes
    muscle(`BackUpLeg${LEG(s)}`, [s * 1.75, 9.5, 0.3], 2.15, [s * 2.7, 6.3, 1.7], 1.12, { s: [0.72, 1, 1], k: 0.8 }),
    muscle(`BackUpLeg${LEG(s)}`, [s * 2.7, 6.4, 1.4], 1.10, [s * 2.88, 3.4, -1.2], 0.52, { s: [0.85, 1, 1], k: 0.5 }),
    muscle(`BackLowLeg${LEG(s)}`, [s * 2.88, 3.35, -1.25], 0.54, [s * 2.9, 0.95, -0.35], 0.50, { k: 0.3 }),
    ...[-0.85, 0, 0.85].map((o) => muscle(`BackFoot${LEG(s)}`, [s * 2.9 + o * 0.25, 0.62, -0.3], 0.46, [s * 2.9 + o * 1.25, 0.32, 1.9 - Math.abs(o) * 0.55], 0.27, { k: 0.18 })),
    muscle(`BackFoot${LEG(s)}`, [s * 2.55, 0.6, -0.5], 0.25, [s * 2.35, 0.3, -1.2], 0.15, { k: 0.2 })
  ])
];
// Scutes down the spine, each riding the bone it sits on
const SPINE = [['Neck', 13.4, 7.6], ['Shoulders', 12.6, 6.2], ['Torso', 11.9, 4.4], ['Torso', 12.0, 3.0], ['Hips', 12.0, 1.6], ['Hips', 12.0, 0.2], ['Tail1', 11.7, -1.4], ['Tail1', 11.2, -2.8], ['Tail2', 10.7, -4.4], ['Tail2', 10.3, -5.9], ['Tail3', 9.95, -7.5], ['Tail3', 9.95, -9.0], ['Tail3', 10.0, -10.6]];

const ss = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const rgb = (h) => new THREE.Color(h);
const BACK = rgb(0x2c3a1e), FLANK = rgb(0x74803c), BELLY = rgb(0xd6c79a), STRIPE = rgb(0x161a10), RUST = rgb(0x8c4a22), MOUTH = rgb(0x7a1f26);

function paint(x, y, z, nx, ny, nz) {
  const c = FLANK.clone(), wob = Math.sin(y * 1.1 + Math.sin(z * 0.6) * 1.3) * 0.9;
  c.lerp(BACK, ss(ny, -0.05, 0.75));
  const stripe = ss(Math.sin(z * 1.45 + wob + Math.abs(x) * 0.25), 0.25, 0.8) * ss(ny, -0.55, 0.15) * ss(y, 3.5, 7);
  c.lerp(STRIPE, stripe * 0.72);
  const leg = ss(y, 7.2, 3.2);
  c.lerp(BELLY, ss(-ny, 0.05, 0.65) * 0.95 * (1 - leg));
  c.lerp(BACK, leg * 0.55);
  let gloss = 0;
  if (z > 9.4 && y > 11.5) {
    c.lerp(RUST, ss(ny, 0.15, 0.7) * 0.65 * ss(z, 9.4, 10.6));
    const lip = 13.42 - (z - 10) * 0.02, floor = 13.3 - (z - 10) * 0.30;
    const inside = z > 10.7 && Math.abs(x) < 0.74 && ((ny < -0.45 && y < lip && y > floor - 0.1) || (ny > 0.45 && y < floor + 0.12));
    if (inside) { c.copy(MOUTH); gloss = 1; }
  }
  return [c.r, c.g, c.b, gloss];
}

let baked = null;
function build(bones) {
  if (baked) return baked;
  const scutes = SPINE.map(([b, y, z]) => {
    const p = toSkin(MUSCLES, [0, y + 2, z], [0, -1, 0]);
    return muscle(b, [0, p[1] - 0.05, z], 0.26, [0, p[1] + 0.24, z - 0.35], 0.06, { s: [0.55, 1, 1.5], k: 0.18 });
  });
  const all = [...MUSCLES, ...scutes];
  const isHead = (z, y) => z > 9.1 && y > 11.2;
  const body = sculpt({ muscles: all, cell: 0.21, falloff: 0.9, bones, paint, clip: (x, y, z, d) => Math.max(d, Math.min(z - 9.3, y - 11.2)) });
  const head = sculpt({ muscles: all.filter((m) => /Head|Neck|Shoulders/.test(m.bone)), cell: 0.105, falloff: 0.7, bones, paint, clip: (x, y, z, d) => Math.max(d, 9.0 - z, 11.0 - y) });
  const hide = BufferGeometryUtils.mergeGeometries([body, head]);

  const H = bones.indexOf('Head'), up = new THREE.Vector3(0, 1, 0), teeth = [], claws = [];
  const spike = (list, bone, from, dir, len, r) => {
    const g = new THREE.ConeGeometry(r, len, 7, 1).translate(0, len / 2 - r * 0.6, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(...dir).normalize())).translate(...from);
    list.push(rigid(g, bone));
  };
  for (const s of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const t = i / 12, z = 11.0 + t * 3.35, w = 0.80 - t * 0.34, mid = 13.15 - (z - 10.6) * 0.17;
      const big = 0.75 + 0.45 * Math.sin(i * 2.1) ** 2;
      const u = toSkin(MUSCLES, [s * w, mid, z], [0, 1, 0], 2), l = toSkin(MUSCLES, [s * (w - 0.14), mid, z - 0.12], [0, -1, 0], 2);
      if (u[1] - mid < 1.2) spike(teeth, H, u, [s * 0.10, -1, -0.22], 0.34 * big, 0.115);
      if (i < 12 && mid - l[1] < 1.2) spike(teeth, H, l, [s * 0.12, 1, -0.12], 0.24 * big, 0.095);
    }
    const S = LEG(s), foot = bones.indexOf(`BackFoot${S}`), hand = bones.indexOf(`FrontFoot${S}`);
    for (const o of [-0.85, 0, 0.85]) spike(claws, foot, [s * 2.9 + o * 1.27, 0.34, 2.0 - Math.abs(o) * 0.55], [o * 0.3, -0.28, 1], 0.62, 0.21);
    for (const o of [-0.17, 0.17]) spike(claws, hand, [s * 1.62 + o * 1.6, 6.93, 7.07], [0, -0.9, 0.35], 0.38, 0.09);
  }
  const eyes = [], pupils = [], lids = [];
  for (const s of [-1, 1]) {
    const put = (list, g, dx, dy = 0, dz = 0) => list.push(rigid(g.translate(s * (0.88 + dx), 14.52 + dy, 11.05 + dz), H));
    put(eyes, new THREE.SphereGeometry(0.32, 20, 16), 0);
    put(pupils, new THREE.SphereGeometry(0.13, 14, 12).scale(0.4, 1.7, 0.8), 0.30, 0, 0.05);
    // Heavy upper lid: what turns a button eye into a predator's
    put(lids, new THREE.SphereGeometry(0.365, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42).rotateZ(-s * 0.42).rotateX(0.18), 0);
  }
  const merge = (l) => BufferGeometryUtils.mergeGeometries(l);
  baked = { hide, teeth: merge(teeth), claws: merge(claws), eyes: merge(eyes), pupils: merge(pupils), lids: merge(lids) };
  return baked;
}

/** Swap the toy body in trex.glb for the sculpted one; the skeleton and its clips stay. */
export function sculptRex(meshes) {
  const host = meshes[0], bones = host.skeleton.bones.map((b) => b.name);
  if (!bones.includes('Tail1')) return;   // stand-in human while trex.glb loads: building on it would cache a broken body
  const parts = build(bones);
  const std = (name, o) => Object.assign(new THREE.MeshStandardMaterial(o), { name });
  const mats = {
    hide: scalyHide(std('RexHide', { vertexColors: true, roughness: 0.68 }), { size: 2.9, depth: 0.007 }),
    teeth: std('RexIvory', { color: 0xf0e6c8, roughness: 0.32 }),
    claws: std('RexClaw', { color: 0x1b1814, roughness: 0.35 }),
    eyes: std('RexIris', { color: 0xe39a1c, roughness: 0.07 }),
    pupils: std('RexPupil', { color: 0x050505, roughness: 0.05 }),
    lids: std('RexLid', { color: 0x2a2616, roughness: 0.7 })
  };
  for (const [k, geo] of Object.entries(parts)) {
    const m = new THREE.SkinnedMesh(geo, mats[k]);
    m.name = mats[k].name;
    m.userData.sculpted = true;
    m.position.copy(host.position); m.quaternion.copy(host.quaternion); m.scale.copy(host.scale);
    host.parent.add(m);
    m.bind(host.skeleton, host.bindMatrix);
  }
  for (const m of meshes) { m.removeFromParent(); }
}
