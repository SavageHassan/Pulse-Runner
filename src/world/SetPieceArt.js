import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RAMP, ROOF } from '../game/SetPieces.js';
import { bakeStatic, mergeByMaterial } from './StaticBake.js';

/** Models for the big moments: the roofs, what Chacha throws, the Basant sky and the genie. */
const mats = new Map();
const paint = (color, o = {}) => {
  const key = color + JSON.stringify(o);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o }));
  return mats.get(key);
};
const put = (g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Mesh(geo, typeof mat === 'number' ? paint(mat) : mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  g.add(m);
  return m;
};
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rbox = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 2, r);
const cyl = (a, b, h, n = 10) => new THREE.CylinderGeometry(a, b, h, n);

const HALF = 4.7, HOLE = 1.5;   // half the width of the roofs, half the length of a gap between two
const GLASS = { roughness: 0.14, metalness: 0.35 };

function slab(g, a, b, tone, gaps) {
  const len = b - a, mid = (a + b) / 2, wall = [0xb4573a, 0xe3bd86, 0x5f9c94, 0xc9784f][tone % 4];
  put(g, box(HALF * 2, ROOF - 0.14, len), wall, 0, (ROOF - 0.14) / 2, mid);
  put(g, box(HALF * 2 + 0.3, 0.16, len + 0.1), 0xf1ddb4, 0, ROOF - 0.2, mid);
  put(g, box(HALF * 2, 0.12, len), [0xc4835a, 0xb9764f, 0xcb9468, 0xbd7b57][tone % 4], 0, ROOF - 0.06, mid);
  for (let z = a + 1; z < b - 0.4; z += 2) put(g, box(HALF * 2 - 0.7, 0.012, 0.07), 0x9a5c3c, 0, ROOF + 0.004, z);
  for (const s of [-1, 1]) {
    put(g, box(0.2, 0.42, len), wall, s * (HALF - 0.1), ROOF + 0.2, mid);
    put(g, box(0.32, 0.08, len), 0xf1ddb4, s * (HALF - 0.1), ROOF + 0.44, mid);
    for (let z = a + 1.6; z < b - 1; z += 3) {
      put(g, box(0.08, 1.5, 1.05), 0xf1ddb4, s * (HALF + 0.02), 2.6, z);
      put(g, box(0.08, 1.2, 0.78), paint(0x31546b, GLASS), s * (HALF + 0.05), 2.6, z);
    }
  }
  // Only the edges you leap between are picked out in white and red
  for (const [z, d] of [[a, 1], [b, -1]]) if (gaps.some((c) => Math.abs(Math.abs(c - z) - HOLE) < 0.01)) for (let i = 0; i < 9; i++) put(g, box(HALF * 2 / 9, 0.02, 0.34), i % 2 ? 0xffffff : 0xd62839, -HALF + (i + 0.5) * HALF * 2 / 9, ROOF + 0.012, z + d * 0.18);
}

const clutter = [
  (g, s, z) => { put(g, cyl(0.4, 0.4, 0.85, 14), 0x2f7fd1, s * 3.95, ROOF + 0.72, z); put(g, cyl(0.16, 0.4, 0.14, 14), 0x2f7fd1, s * 3.95, ROOF + 1.2, z); for (const y of [0.45, 0.72, 1]) put(g, cyl(0.42, 0.42, 0.05, 14), 0x24659f, s * 3.95, ROOF + y, z); put(g, box(0.8, 0.28, 0.8), 0x8a4a33, s * 3.95, ROOF + 0.14, z); },
  (g, s, z) => {   // a pigeon loft with its birds
    put(g, box(0.7, 0.95, 1.5), 0x3d7f63, s * 4.0, ROOF + 0.75, z); put(g, box(0.86, 0.08, 1.7), 0xd62839, s * 4.0, ROOF + 1.27, z);
    for (let i = 0; i < 6; i++) put(g, box(0.05, 0.26, 0.3), 0x1f2d28, s * 3.64, ROOF + (i < 3 ? 0.55 : 0.95), z - 0.46 + (i % 3) * 0.46);
    for (let i = 0; i < 4; i++) { const x = s * (3.8 + (i % 2) * 0.35), at = z - 0.6 + i * 0.4; put(g, new THREE.SphereGeometry(0.1, 8, 6), i % 2 ? 0xf7f4ee : 0x9aa3ad, x, ROOF + 1.4, at).scale.z = 1.5; put(g, new THREE.SphereGeometry(0.055, 8, 6), i % 2 ? 0xf7f4ee : 0x6c7680, x, ROOF + 1.5, at + 0.12); }
  },
  (g, s, z) => { for (let i = 0; i < 3; i++) { put(g, cyl(0.2, 0.14, 0.3, 10), 0xc2603c, s * 3.95, ROOF + 0.15, z + i * 0.55 - 0.5); put(g, new THREE.IcosahedronGeometry(0.27, 1), [0x3f9b4d, 0x5cb85a, 0x2f8544][i], s * 3.95, ROOF + 0.5, z + i * 0.55 - 0.5); put(g, new THREE.SphereGeometry(0.07, 6, 5), [0xff4f8b, 0xffc93c, 0xff7a3c][i], s * 3.85, ROOF + 0.7, z + i * 0.55 - 0.45); } },
  (g, s, z) => { put(g, cyl(0.04, 0.05, 0.9, 6), 0x59636e, s * 4.05, ROOF + 0.45, z); put(g, new THREE.SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, 0.9), 0xdfe5ea, s * 4.05, ROOF + 0.75, z, 2.2, 0, 0); put(g, cyl(0.015, 0.015, 0.5, 5), 0x59636e, s * 4.05, ROOF + 1.05, z - 0.2, 0.7); }
];

/** 48 m of rooftops. `kind` is 'up', 'down' or 'flat'; `gaps` are where to leap, metres from the start. */
export function buildRoofs(kind, gaps = []) {
  const g = new THREE.Group(), a = kind === 'up' ? RAMP : 0, b = kind === 'down' ? 48 - RAMP : 48;
  const cuts = [a, ...gaps.flatMap((z) => [z - HOLE, z + HOLE]), b];
  for (let i = 0; i < cuts.length; i += 2) {
    for (let z = cuts[i], n = i; z < cuts[i + 1] - 0.1; n++) { const to = cuts[i + 1] - z < 18 ? cuts[i + 1] : z + 12; slab(g, z, to, n + Math.round(z / 12), gaps); z = to; }
  }
  for (let i = 0, z = a + 3.5; z < b - 2; z += 5.5, i++) if (!gaps.some((c) => Math.abs(c - z) < 3)) clutter[(i * 3 + gaps.length) % 4](g, i % 2 ? 1 : -1, z);
  if (kind !== 'flat') {   // a plank ramp between the street and the first roof
    const s = kind === 'up' ? 1 : -1, z0 = kind === 'up' ? 0 : 48 - RAMP, tilt = Math.atan2(ROOF, RAMP), run = Math.hypot(ROOF, RAMP);
    const tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(RAMP, 0), new THREE.Vector2(s > 0 ? RAMP : 0, ROOF - 0.12)]);
    put(g, new THREE.ExtrudeGeometry(tri, { depth: HALF * 2 - 0.2, bevelEnabled: false }).rotateY(-Math.PI / 2), 0x9c4f35, HALF - 0.1, 0, z0);
    put(g, box(HALF * 2, 0.12, run), 0xb98650, 0, ROOF / 2 - 0.06, z0 + RAMP / 2, -s * tilt);
    for (let i = 1; i < 24; i++) { const k = i / 24; put(g, box(HALF * 2 - 0.5, 0.03, 0.1), 0x8a5f34, 0, ROOF * (s > 0 ? k : 1 - k) + 0.01, z0 + RAMP * k, -s * tilt); }
    for (const x of [-1.15, 1.15]) for (let i = 0; i < 8; i++) { const k = (i + 0.5) / 8; put(g, box(0.12, 0.03, 1.5), 0xfff3cf, x, ROOF * (s > 0 ? k : 1 - k) + 0.02, z0 + RAMP * k, -s * tilt); }
    for (const x of [-1, 1]) put(g, box(0.16, 0.34, run), 0xd62839, x * (HALF - 0.08), ROOF / 2 + 0.16, z0 + RAMP / 2, -s * tilt);
  }
  return bakeStatic(g);
}

/** A charpai: jump it. */
export function buildCot() {
  const g = new THREE.Group();
  for (const x of [-0.95, 0.95]) for (const z of [-0.42, 0.42]) { put(g, cyl(0.055, 0.075, 0.56, 8), 0xd62839, x, 0.28, z); put(g, new THREE.SphereGeometry(0.08, 8, 6), 0xf6c445, x, 0.58, z); }
  for (const z of [-0.42, 0.42]) put(g, cyl(0.045, 0.045, 1.9, 8), 0x9a5a2c, 0, 0.44, z, 0, 0, Math.PI / 2);
  for (const x of [-0.95, 0.95]) put(g, cyl(0.045, 0.045, 0.84, 8), 0x9a5a2c, x, 0.44, 0, Math.PI / 2);
  put(g, box(1.8, 0.05, 0.78), 0xf1ddb4, 0, 0.45, 0);
  for (let i = 0; i < 6; i++) put(g, rbox(0.24, 0.07, 0.84, 0.03), [0xe5398c, 0xf6c445, 0x0f9b8e][i % 3], -0.3 + i * 0.24, 0.51, 0);
  put(g, rbox(0.34, 0.15, 0.6, 0.07), 0xffffff, -0.68, 0.55, 0);
  mergeByMaterial(g);
  g.userData.kind = 'low';
  return g;
}

/** Washing on a line: slide under it. */
export function buildWashing() {
  const g = new THREE.Group();
  for (const x of [-1.08, 1.08]) { put(g, cyl(0.05, 0.06, 2.4, 8), 0x9a5a2c, x, 1.2, 0); put(g, box(0.5, 0.08, 0.5), 0x59636e, x, 0.04, 0); }
  put(g, cyl(0.014, 0.014, 2.16, 5), 0xf7f4ee, 0, 2.3, 0, 0, 0, Math.PI / 2);
  const shirt = new THREE.Shape([[-0.17, 0], [-0.17, 0.62], [-0.36, 0.48], [-0.42, 0.66], [-0.12, 0.92], [0.12, 0.92], [0.42, 0.66], [0.36, 0.48], [0.17, 0.62], [0.17, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  const cloth = new THREE.ExtrudeGeometry(shirt, { depth: 0.04, bevelEnabled: false });
  put(g, cloth, 0x2f7fd1, -0.62, 1.38, -0.02);
  put(g, cloth, 0xf6c445, 0.62, 1.38, -0.02);
  put(g, box(0.42, 1.08, 0.04), 0xe5398c, 0, 1.76, 0);
  put(g, box(0.42, 0.1, 0.05), 0xffffff, 0, 1.36, 0);
  for (const x of [-0.7, -0.54, -0.12, 0.12, 0.54, 0.7]) put(g, box(0.035, 0.12, 0.07), 0xd62839, x, 2.31, 0);
  mergeByMaterial(g);
  g.userData.kind = 'over';
  return g;
}

export function buildChappal() {
  const lit = (c) => paint(c, { emissive: c, emissiveIntensity: 0.55 }), g = new THREE.Group(), tan = lit(0xf0a04b), sole = lit(0x7a3b1c), strap = lit(0xd62839);
  put(g, rbox(0.4, 0.07, 0.6, 0.035), sole, 0, 0, 0.2); put(g, rbox(0.34, 0.07, 0.56, 0.035), sole, 0, 0, -0.24);
  put(g, rbox(0.36, 0.05, 0.56, 0.025), tan, 0, 0.05, 0.2); put(g, rbox(0.3, 0.05, 0.52, 0.025), tan, 0, 0.05, -0.24);
  for (const s of [-1, 1]) put(g, new THREE.TorusGeometry(0.2, 0.045, 6, 12, Math.PI), strap, 0, 0.05, 0.16, 0, s * 0.62);
  put(g, new THREE.TorusGeometry(0.17, 0.03, 6, 12, Math.PI), strap, 0, 0.05, -0.34);
  put(g, new THREE.SphereGeometry(0.055, 8, 6), 0xf6c445, 0, 0.26, 0.16);
  return mergeByMaterial(g);
}

export function buildMatka() {
  const g = new THREE.Group();
  const pts = [[0, 0], [0.2, 0.01], [0.37, 0.16], [0.4, 0.32], [0.3, 0.48], [0.15, 0.55], [0.15, 0.62], [0.21, 0.66], [0.17, 0.66], [0.12, 0.6]].map(([x, y]) => new THREE.Vector2(x, y - 0.3));
  put(g, new THREE.LatheGeometry(pts, 18), paint(0xd9693f, { emissive: 0xd9693f, emissiveIntensity: 0.45 }));
  for (const [r, y, c] of [[0.4, 0.02, 0xfff3cf], [0.385, 0.1, 0x0f9b8e], [0.36, -0.1, 0xf6c445]]) put(g, new THREE.TorusGeometry(r, 0.02, 5, 20), c, 0, y, 0, Math.PI / 2);
  return mergeByMaterial(g);
}

/** Where something is about to land. */
export function buildTarget() {
  const g = new THREE.Group(), red = new THREE.MeshBasicMaterial({ color: 0xff2d3d, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  for (const [a, b] of [[0.82, 1], [0, 0.3]]) g.add(new THREE.Mesh(new THREE.RingGeometry(a, b, 28), red));
  g.rotation.x = -Math.PI / 2;
  g.renderOrder = 3;
  return g;
}

/** A skyful of paper kites in one draw call. */
export function buildKiteSky(n) {
  const geo = new THREE.BufferGeometry(), p = [0, 1, 0, -0.9, 0, 0, 0, -1, 0, 0.9, 0, 0, 0, -0.9, 0, -0.28, -1.45, 0, 0.28, -1.45, 0], c = [1, 1, 1, 0.82, 0.82, 0.82, 1, 1, 1, 0.82, 0.82, 0.82, 1, 1, 1, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6]);
  const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), n), col = new THREE.Color();
  for (let i = 0; i < n; i++) m.setColorAt(i, col.set([0xe5398c, 0xf6c445, 0x18b5a5, 0xff5a36, 0x7c4dff, 0x4cc35a, 0xffffff][i % 7]));
  m.frustumCulled = false;
  return m;
}

export function buildGenie() {
  const g = new THREE.Group(), skin = paint(0x3aa0ff, { emissive: 0x1450c8, emissiveIntensity: 0.45, roughness: 0.45 }), gold = paint(0xffd23f, { roughness: 0.25, metalness: 0.5 }), dark = 0x14233f;
  const ball = (r) => new THREE.SphereGeometry(r, 18, 14);
  put(g, ball(0.42), skin, 0, 0.72, 0).scale.set(1.18, 1.05, 0.78);
  put(g, ball(0.25), skin, 0, 1.36, 0.02).scale.set(1, 1.08, 1);
  put(g, cyl(0.12, 0.17, 0.2), skin, 0, 1.13, 0);
  put(g, new THREE.TorusGeometry(0.21, 0.09, 8, 20), 0xffffff, 0, 1.54, 0, Math.PI / 2 - 0.15); put(g, ball(0.2), 0xe5398c, 0, 1.6, -0.01);
  put(g, ball(0.07), paint(0xe5233f, { roughness: 0.2, emissive: 0x7a0010 }), 0, 1.58, 0.29); put(g, new THREE.ConeGeometry(0.05, 0.3, 8), gold, 0, 1.76, 0.25, 0.2);
  for (const s of [-1, 1]) {
    put(g, ball(0.052), 0xffffff, s * 0.095, 1.41, 0.22); put(g, ball(0.028), dark, s * 0.09, 1.41, 0.262);
    put(g, rbox(0.13, 0.03, 0.04, 0.012), dark, s * 0.1, 1.49, 0.235, 0, 0, s * 0.3);
    put(g, new THREE.ConeGeometry(0.045, 0.24, 8), dark, s * 0.11, 1.27, 0.24, 0, 0, s * 1.85);
    put(g, new THREE.ConeGeometry(0.06, 0.2, 8), skin, s * 0.27, 1.42, 0, 0, 0, -s * 1.1); put(g, new THREE.TorusGeometry(0.05, 0.014, 6, 12), gold, s * 0.28, 1.27, 0.02);
    put(g, new THREE.CapsuleGeometry(0.12, 0.3, 4, 10), skin, s * 0.52, 0.82, 0.05, -0.2, 0, s * 0.35);
    put(g, new THREE.CapsuleGeometry(0.1, 0.44, 4, 10), skin, s * 0.2, 0.68 + s * 0.06, 0.4, 0, 0, Math.PI / 2 + s * 0.12);
    put(g, new THREE.TorusGeometry(0.115, 0.04, 6, 14), gold, s * 0.42, 0.66, 0.4, 0, Math.PI / 2);
  }
  put(g, new THREE.ConeGeometry(0.07, 0.24, 8), dark, 0, 1.08, 0.2, Math.PI - 0.2);
  put(g, new THREE.TorusGeometry(0.36, 0.08, 8, 22), gold, 0, 0.38, 0, Math.PI / 2).scale.y = 0.8;
  for (let i = 0; i < 9; i++) { const k = i / 9; put(g, ball(0.36 * (1 - k) + 0.05), skin, Math.sin(i * 0.8) * 0.17, 0.26 - i * 0.14, -Math.cos(i * 0.8) * 0.12 + 0.1); }
  return mergeByMaterial(g);
}
