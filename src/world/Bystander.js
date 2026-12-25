import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { reach, turnHead } from './Vendor.js';
import { buildPatang } from './Patang.js';

/** What each kind of passer-by may be up to. Strollers walk; the rest stand about their business. */
const HABITS = {
  npcChaiwala: ['hawker', 'chai', 'sweep'],
  npcUncle: ['paper', 'chai', 'sweep', 'phone', 'stroll'],
  npcShopper0: ['bags', 'phone', 'bags', 'chai'],
  npcShopper1: ['phone', 'bags', 'paper', 'bags'],
  npcShopper2: ['kite', 'phone', 'chai', 'stroll'],
  npcKid: ['kite', 'ball', 'ball', 'stroll']
};
export const WALKS = new Set(['stroll', 'bags']);
export const pickHabit = (kind, roll) => { const h = HABITS[kind] || ['stroll']; return h[Math.floor(roll * h.length)]; };

const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
/** One coloured piece, placed; each prop is melted into a single mesh, so it costs one draw. */
const bit = (geo, hex, x = 0, y = 0, z = 0, ry = 0) => {
  const n = geo.attributes.position.count, c = new THREE.Color(hex), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo.translate(x, y, z).rotateY(ry);
};
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rod = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n);

/** The thing in their hands, centred where it is held. */
const PROPS = {
  phone: () => [bit(box(0.085, 0.17, 0.018), 0x10141c), bit(box(0.072, 0.145, 0.004), 0x9fe0ff, 0, 0, -0.011)],
  chai: () => [bit(rod(0.048, 0.036, 0.1, 10), 0xf4efe2), bit(rod(0.041, 0.041, 0.004, 10), 0x7a4320, 0, 0.049)],
  paper: () => [-1, 1].flatMap((s) => {
    const x = s * 0.14, leaf = [[0.28, 0.4, 0, 0, 0xf3ecd9, 0], [0.23, 0.045, 0, 0.15, 0x23262d, 1], [0.1, 0.12, -0.06, 0.03, 0x7c8794, 1]];
    for (let i = 0; i < 4; i++) leaf.push([0.23, 0.012, 0, -0.07 - i * 0.03, 0x8b8778, 1]);
    return leaf.flatMap(([w0, h, dx, y, hex, up]) => (up ? [-1, 1] : [0]).map((z) => bit(box(w0, h, 0.005), hex, x + dx, y, z * 0.004, -s * 0.3)));
  }),
  sweep: () => [bit(rod(0.016, 0.016, 1.2, 6), 0x9a6a3a, 0, -0.3), bit(rod(0.03, 0.15, 0.3, 8), 0xd9b04a, 0, -1.0)],
  bags: () => [[0xe11d6b, -0.05], [0xf6b521, 0.06]].flatMap(([hex, x]) => [bit(box(0.07, 0.27, 0.24), hex, x, -0.29), bit(box(0.008, 0.16, 0.1), 0xfff4dc, x, -0.09)]),
  ball: () => [bit(new THREE.SphereGeometry(0.075, 12, 10), 0xe23b2e)],
  kite: () => [bit(rod(0.007, 0.007, 1, 4), 0xfff8e8)]   // the string; the patang hangs on its end
};
const shapes = new Map();
function buildProp(act) {
  if (!shapes.has(act)) shapes.set(act, mergeGeometries(PROPS[act]()));
  const mesh = new THREE.Mesh(shapes.get(act), skin);
  if (act !== 'kite') return mesh;
  const g = new THREE.Group(), kite = buildPatang();
  kite.scale.setScalar(1.6);
  g.add(kite, mesh);
  g.userData = { kite, line: mesh };
  return g;
}

const UP = new THREE.Vector3(0, 1, 0), [v, w, d] = Array.from({ length: 3 }, () => new THREE.Vector3());

/** Hands, head and prop for whatever this one is doing, laid over the standing or walking clip. */
export function busyCrowd(npc, t) {
  const u = npc.userData, act = u.activity, b = u.bones;
  if (!b) return;
  const make = Object.hasOwn(PROPS, act);
  if (u.propFor !== act) {
    if (u.held) u.held.visible = false;
    u.propFor = act;
    u.held = null;
    if (make) {
      u.things ||= {};
      if (!u.things[act]) npc.add(u.things[act] = buildProp(act));
      u.held = u.things[act];
      u.held.visible = true;
    }
  }
  if (!make && act !== 'chat') return;

  npc.updateMatrixWorld(true);
  const size = u.size || 1, ph = u.phase || 0, held = u.held;
  // Hands go up, point or push out when the chase comes close; someone just looking keeps at it
  const k = u.mood === 'calm' || u.mood === 'watch' || !u.mood ? 1 : 1 - (u.care || 0);
  const at = (x, y, z) => npc.localToWorld(v.set(x * size, y * size, z * size));   // own frame, +x is their left
  const hand = (S) => npc.worldToLocal(b[`${S}Hand`].getWorldPosition(w));
  if (held) held.rotation.set(0, 0, 0);

  if (act === 'chat') {
    // They take turns: one talks with the hands while the other nods
    const say = Math.max(0, Math.sin(t * 0.9 + ph)), s = Math.sin(t * 5.2 + ph);
    if (say > 0) {
      reach(b, 'Right', at(-0.24, 1.08 + 0.16 * say + s * 0.07, 0.36), k * Math.min(1, say * 3));
      reach(b, 'Left', at(0.24, 1.04 + 0.12 * say - s * 0.06, 0.34), k * Math.min(1, say * 3));
    } else turnHead(npc, 0, 0.12 * Math.max(0, Math.sin(t * 6 + ph)));
  } else if (act === 'phone') {
    if (u.mood === 'watch') {   // worth filming
      reach(b, 'Right', at(-0.1, 1.4, 0.42)); reach(b, 'Left', at(0.1, 1.36, 0.42));
      held.position.copy(hand('Right')).lerp(hand('Left'), 0.5); held.position.y += 0.1; held.rotation.z = Math.PI / 2;
    } else {
      reach(b, 'Right', at(-0.15, 1.40, 0.10), k);
      reach(b, 'Left', at(0.26, 1.06 + Math.sin(t * 3.1 + ph) * 0.09, 0.34 + Math.sin(t * 2.3 + ph) * 0.06), k);
      held.position.copy(hand('Right')); held.position.y += 0.05; held.rotation.set(0.25, -Math.PI / 2, 0);
      turnHead(npc, Math.sin(t * 0.8 + ph) * 0.3, 0.08);
    }
  } else if (act === 'chai') {
    const sip = Math.min(1, Math.max(0, Math.sin(t * 1.1 + ph) * 2.2));
    reach(b, 'Right', at(-0.22 + 0.16 * sip, 1.08 + 0.21 * sip, 0.34 - 0.12 * sip), k);
    held.position.copy(hand('Right')); held.position.z += 0.07; held.position.y += 0.03; held.rotation.x = -0.7 * sip;
    turnHead(npc, 0, -0.14 * sip);
  } else if (act === 'paper') {
    const turn = Math.max(0, Math.sin(t * 0.7 + ph) - 0.9) * 10;   // now and then a page is turned
    reach(b, 'Right', at(-0.25 + 0.22 * turn, 1.2, 0.36), k); reach(b, 'Left', at(0.25, 1.2, 0.36), k);
    const a = hand('Right').clone(); held.position.copy(k < 0.5 ? a : hand('Left').clone().add(npc.worldToLocal(at(-0.25, 1.2, 0.36))).multiplyScalar(0.5));
    held.position.z += 0.04; held.rotation.x = -0.4; held.rotation.y = Math.PI;
    turnHead(npc, Math.sin(t * 1.3 + ph) * 0.12, 0.3);
  } else if (act === 'sweep') {
    const s = Math.sin(t * 3.4 + ph);
    reach(b, 'Left', at(0.04 + s * 0.05, 1.16, 0.3), k); reach(b, 'Right', at(-0.08 + s * 0.12, 0.92, 0.36), k);
    held.position.copy(hand('Right'));
    held.quaternion.setFromUnitVectors(UP, d.set(-s * 0.42, 0.92 * size, -0.42).normalize());
    held.scale.setScalar(Math.min(1.1, held.position.y / (1.12 * d.y)));   // bristles just touch the pavement
    turnHead(npc, 0, 0.42);
  } else if (act === 'ball') {
    const c = ((t * 1.15 + ph) % 1 + 1) % 1, dip = Math.max(0, 0.12 - Math.min(c, 1 - c)) * 0.9;
    reach(b, 'Right', at(-0.16, 1.12 - dip, 0.36), k); reach(b, 'Left', at(0.2, 0.98, 0.3), k);
    held.position.copy(hand('Right')); held.position.y += 0.09 + (k > 0.5 ? 4 * c * (1 - c) * 0.85 : 0); held.position.z += 0.05;
    turnHead(npc, 0, 0.1 - 1.3 * c * (1 - c));
  } else if (act === 'kite') {
    const tug = Math.sin(t * 4.2 + ph), { kite, line } = held.userData;
    reach(b, 'Right', at(-0.1, 1.42 + tug * 0.11, 0.3), k); reach(b, 'Left', at(0.13, 1.2 - tug * 0.11, 0.32), k);
    const from = hand('Right');
    kite.position.set(2.4 + Math.sin(t * 0.9 + ph) * 0.8, 5.6 + Math.sin(t * 1.4 + ph) * 0.45 + tug * 0.08, 1.2);
    kite.rotation.set(0.3, -Math.PI / 2 * Math.sign(npc.position.x || 1), Math.sin(t * 1.7 + ph) * 0.4);
    held.position.set(0, 0, 0);
    d.subVectors(kite.position, from);
    line.position.copy(from).addScaledVector(d, 0.5);
    line.scale.y = d.length();
    line.quaternion.setFromUnitVectors(UP, d.normalize());
    turnHead(npc, 0.5, -0.5);
  } else if (act === 'bags') held.position.copy(hand('Left'));
}
