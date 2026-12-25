import * as THREE from 'three';
import { aim } from './LahoreCrowd.js';

/** Where the owner stands (stall frame, `side` = pavement side): at the near end of the cart, busy over the counter. */
export const vendorHome = (side) => ({ x: side * 0.12, z: -1.46, yaw: -side * 0.42 });
/** The work spot on the counter in front of the owner. */
export const WORK = { y: 0.99, z: -0.90 };

/** @param {{dz:number, gap:number}} o metres to the stall, metres to the side */
export function vendorMood({ dz, gap }) {
  if (dz > 13 || dz < -4) return 'work';
  return gap < 3 ? 'guard' : 'glance';
}

const [p, d, perp, e, w] = Array.from({ length: 5 }, () => new THREE.Vector3());
const [q1, q2, q3] = Array.from({ length: 3 }, () => new THREE.Quaternion());
const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);

/** Two-bone reach: puts the wrist on a world point with the elbow hanging low. */
export function reach(b, S, target, k = 1) {
  const arm = b[`${S}Arm`], fore = b[`${S}ForeArm`], hand = b[`${S}Hand`];
  arm.getWorldPosition(p);
  const la = fore.getWorldPosition(e).distanceTo(p), lb = hand.getWorldPosition(w).distanceTo(e);
  d.copy(target).sub(p);
  const len = Math.min(d.length(), (la + lb) * 0.985);
  d.normalize();
  const cos = Math.min(1, (la * la + len * len - lb * lb) / (2 * la * len));
  perp.copy(DOWN).addScaledVector(d, -DOWN.dot(d)).normalize();
  aim(arm, fore, e.copy(d).multiplyScalar(cos).addScaledVector(perp, Math.sqrt(Math.max(0, 1 - cos * cos))).normalize(), k);
  aim(fore, hand, d.copy(target).sub(fore.getWorldPosition(p)).normalize(), k);
}

export function turnHead(npc, yaw, pitch) {
  const head = npc.userData.bones.Head;
  q1.setFromAxisAngle(UP, yaw);
  q2.setFromAxisAngle(d.set(1, 0, 0).applyQuaternion(npc.getWorldQuaternion(q3)), pitch);
  const world = head.getWorldQuaternion(q3).premultiply(q2).premultiply(q1);
  head.quaternion.copy(head.parent.getWorldQuaternion(q1).invert().multiply(world));
}

function play(u, name) {
  const next = u.actions?.[name] || u.actions?.idle;
  if (!next || u.activeAction === next) return;
  next.reset().fadeIn(0.12).play();
  u.activeAction?.fadeOut(0.12);
  u.activeAction = next;
}

/** Back behind the counter, for a stall taken out of the pool again. */
export function restVendor(stall) {
  const { vendor, side } = stall.userData, h = vendorHome(side);
  vendor.position.set(h.x, 0, h.z);
  vendor.rotation.set(0, h.yaw, 0);
  vendor.visible = true;
  play(vendor.userData, 'idle');
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * One frame of a stall owner's day.
 * @param {object} sn the track's stall entry
 * @param {{dz:number, x:number, speed:number}} run runner: metres short of the stall, street x, speed
 */
export function updateVendor(sn, dt, t, run) {
  const stall = sn.obj, { vendor, side, kind, tools } = stall.userData, u = vendor.userData, h = vendorHome(side);
  const mood = vendorMood({ dz: run.dz, gap: Math.abs(run.x - stall.position.x) }), ease = Math.min(1, dt * 9);

  // Where he stands and which way he faces
  const dx = run.x - (stall.position.x + vendor.position.x), dz = -run.dz - vendor.position.z;
  const yaw = mood === 'guard' ? Math.atan2(dx, dz) : h.yaw;
  vendor.position.x += (h.x - (mood === 'guard' ? side * 0.3 : 0) - vendor.position.x) * ease;
  vendor.rotation.y += wrap(yaw - vendor.rotation.y) * ease;
  if (!u.bones || !u.mixer) return mood;

  play(u, 'idle');
  u.mixer.update(dt);
  stall.updateMatrixWorld(true);
  const b = u.bones, ph = u.phase || 0;
  const at = (x, y, z) => stall.localToWorld(new THREE.Vector3(x, y, z));
  const own = (x, y, z) => vendor.localToWorld(new THREE.Vector3(x, y, z));   // his own frame, +x is his left
  let point = null;   // where the tool in the right hand points
  if (mood === 'work' || mood === 'glance') {
    const cx = h.x - side * 0.08, s = Math.sin(t * 2.6 + ph), c = Math.cos(t * 2.6 + ph);
    if (kind === 'samosa') {
      reach(b, 'Right', at(cx + s * 0.07, WORK.y + 0.34, WORK.z - 0.22 + c * 0.06));
      reach(b, 'Left', at(cx + 0.26, WORK.y + 0.06, WORK.z - 0.16));
      point = at(cx + s * 0.09, WORK.y + 0.06, WORK.z + c * 0.08);
    } else if (kind === 'chai') {
      // Chai is cooled by pouring it from a height, up and down
      const lift = 0.5 + 0.5 * Math.sin(t * 1.9 + ph);
      reach(b, 'Right', at(cx - 0.12, WORK.y + 0.34 + lift * 0.34, WORK.z - 0.14));
      reach(b, 'Left', at(cx + 0.10, WORK.y + 0.09, WORK.z - 0.12));
    } else if (kind === 'golgappa') {
      const dip = Math.max(0, s);
      reach(b, 'Right', at(cx - 0.08 + dip * 0.05, WORK.y + 0.42 - dip * 0.10, WORK.z - 0.20 + dip * 0.12));
      reach(b, 'Left', at(cx + 0.24, WORK.y + 0.20, WORK.z - 0.24));
    } else {
      const a = t * 9 + ph;   // winding string onto the reel
      reach(b, 'Right', at(cx - 0.15, WORK.y + 0.22 + Math.sin(a) * 0.05, WORK.z - 0.12 + Math.cos(a) * 0.05));
      reach(b, 'Left', at(cx + 0.15, WORK.y + 0.22 - Math.sin(a) * 0.05, WORK.z - 0.12 - Math.cos(a) * 0.05));
      if (tools.reel) tools.reel.rotation.x = a;
    }
    const look = mood === 'glance' ? Math.max(-1.2, Math.min(1.2, wrap(Math.atan2(dx, dz) - vendor.rotation.y))) : 0;
    turnHead(vendor, look, mood === 'glance' ? 0 : 0.42);
  } else {
    // "Oye, hands off!": palm out, tool raised
    reach(b, 'Left', own(0.10, 1.32, 0.62));
    reach(b, 'Right', own(-0.30, 1.50 + Math.sin(t * 13) * 0.05, 0.22));
    point = own(-0.34, 2.2, 0.30);
  }

  for (const [S, tool] of [['Right', tools.R], ['Left', tools.L]]) {
    if (!tool) continue;
    stall.worldToLocal(b[`${S}Hand`].getWorldPosition(tool.position));
    if (point && S === 'Right') tool.quaternion.setFromUnitVectors(DOWN, stall.worldToLocal(point).sub(tool.position).normalize());
    else tool.quaternion.identity();
  }
  if (tools.stream) {
    const pour = mood === 'work' || mood === 'glance', top = tools.R.position.y - 0.10, bottom = WORK.y + 0.10;
    tools.stream.visible = pour;
    tools.stream.position.set(tools.R.position.x + 0.17, (top + bottom) / 2, tools.R.position.z + 0.10);
    tools.stream.scale.y = Math.max(0.01, top - bottom);
    tools.R.rotation.z = pour ? -0.55 : 0;
  }
  return mood;
}

/**
 * A robbed owner on the run, or shouting at the thief once he is held. The caller puts him in place.
 * @param {{vendor:object, side:number, tools:object[], sn:object}} m
 * @param {{speed:number, grab:number, stop:number}} o `grab` 1..0 both hands out after his goods, `stop` 1 when standing
 */
export function chaseVendor(m, dt, t, { speed, grab, stop }) {
  const v = m.vendor, u = v.userData;
  if (!u.bones || !u.mixer) return;
  play(u, stop ? 'idle' : 'run');
  // The clip covers about 4 m a second; past that the legs turn over a little quicker each time, as the police do
  if (!stop) u.activeAction.timeScale = Math.min(3, speed < 4 ? Math.max(0.5, speed / 4) : (speed / 4) ** 0.58) * (0.96 + 0.08 * Math.sin(u.phase || 0));
  u.mixer.update(dt);
  v.updateMatrixWorld(true);
  const b = u.bones, ph = (u.phase || 0) + m.side, own = (x, y, z) => v.localToWorld(new THREE.Vector3(x, y, z));
  // Arms pump with the clip; now and then the fist goes up, and it comes up and down slowly enough to read
  const fist = stop ? 0.85 + 0.15 * Math.sin(t * 2 + ph) : THREE.MathUtils.smoothstep(Math.sin(t * 1.5 + ph), 0.35, 0.8) * (1 - grab);
  if (grab > 0.02) for (const [S, x] of [['Left', 0.16], ['Right', -0.16]]) reach(b, S, own(x, 1.34, 0.85), Math.min(1, grab * 1.6));
  if (fist > 0.02) reach(b, 'Right', own(-0.30, 1.72 + Math.sin(t * 9 + ph) * 0.08, 0.30), fist);
  if (stop) reach(b, 'Left', own(0.12, 1.30, 0.60), 0.8);   // pointing him out
  const { R, L } = m.sn.obj.userData.tools;
  for (const [S, tool] of [['Right', R], ['Left', L]]) {
    if (!tool) continue;
    const hand = b[`${S}Hand`].getWorldPosition(tool.position);
    // Carries on along the forearm, tipped upright as a fist would hold it
    tool.quaternion.setFromUnitVectors(DOWN, d.copy(hand).sub(b[`${S}ForeArm`].getWorldPosition(w)).normalize().addScaledVector(UP, S === 'Right' ? 0.8 * fist : 0).normalize());
  }
}
