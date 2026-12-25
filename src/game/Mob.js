import { easyAt } from './Trail.js';
import { chaseVendor, restVendor, vendorHome } from '../world/Vendor.js';

/**
 * Places in the chase: metres to the side of the runner's path and metres back. Chacha has the middle and Sheru
 * the front of the right. Filled from the front, kept to the end, and always reached from behind, so nobody
 * runs through anybody.
 */
export const SEATS = [
  { side: 1, beside: 0.95, back: 3.8 }, { side: -1, beside: -0.88, back: 5.0 },
  { side: 1, beside: 0.95, back: 5.0 }, { side: -1, beside: -0.88, back: 6.2 },
  { side: 1, beside: 0.95, back: 6.2 }, { side: -1, beside: -0.88, back: 7.4 }, { side: 1, beside: 0.95, back: 7.4 }
];
const KERB = 3.35;   // metres from the middle of the street to the pavement
export const FAR = 10;   // metres back: well behind the camera
const RETURN = 1.3;   // seconds from there to his place

/**
 * Metres behind the runner, `t` seconds after setting off from a standstill `from` metres back: they leave him
 * behind while he gets going, then he runs them down. `level` is when he is as fast as they are.
 */
export function comeUp(t, from, to, speed) {
  const level = 2 * (FAR - from) / Math.max(8, speed);
  if (t < level) { const u = t / level; return { back: from + (FAR - from) * (2 * u - u * u), up: 0 }; }
  const u = Math.min(1, (t - level) / RETURN), up = u * u * (3 - 2 * u);
  return { back: FAR + (to - FAR) * up, up };
}

/** From `a` to his spot, swinging out by `wide` so nobody runs through the arrest. */
export const onTheWay = (a, to, k) => ({
  beside: a.beside + (to.beside - a.beside) * k + to.wide * Math.sin(Math.PI * k),
  ahead: a.ahead + (to.ahead - a.ahead) * k
});

// Best seen first, on either side: past Chacha on the left, over Sheru on the right; then out wide, level or a step behind
const ROUND = [[1.25, 2, 0.6], [0, -0.6, -1.2]].flatMap((row) => [[1.45, 0.75], [1.8, 1.05], [2.2, 1.7], [2.6, 2.1]].flatMap(([L, R]) => row.map((ahead) => ({ ahead, 1: L, [-1]: -R }))))
  .filter((c) => c.ahead > 0 || c[-1] < -1.5);   // the camera looks past Sheru's shoulder
const HELD = [{ beside: 0.25, ahead: 0.1 }, { beside: -0.92, ahead: 0.1 }];   // the runner with Chacha, and Sheru

/**
 * Where up to four of them stand round the arrest: never in a vehicle, a barrier or each other, nor on the way there.
 * Null for whoever has no room.
 */
export function standRound(men, blocked) {
  const taken = [];
  const apart = (q, list, d) => list.every((o) => Math.hypot(o.beside - q.beside, o.ahead - q.ahead) >= d);
  return men.map((a) => {
    if (taken.length === 4) return null;
    for (const c of ROUND) for (const side of [a.side, -a.side]) for (const out of [0.7, 0, 1.4, -0.7]) {
      const to = { beside: c[side], ahead: c.ahead, wide: out * side };
      if (blocked(to.beside, to.ahead, 0.4) || !apart(to, HELD, 0.95) || !apart(to, taken, 0.7)) continue;
      let clear = true;
      for (let k = 0.2; clear && k < 1; k += 0.05) { const q = onTheWay(a, to, k); clear = !blocked(q.beside, q.ahead, 0.3) && apart(q, HELD, 0.6); }
      if (clear) { taken.push(to); return to; }
    }
    return null;
  });
}

/** Everybody the runner has stolen from, on their heels until the police have them. */
export class Mob {
  constructor(scene) { this.scene = scene; this.list = []; this.away = 0; }

  /** @param {object} sn the track's stall entry @param {object} r the runner */
  join(sn, r) {
    const stall = sn.obj, { vendor, tools, side } = stall.userData, home = vendorHome(side);
    if (tools.stream) tools.stream.visible = false;
    const free = SEATS.filter((q) => !this.list.some((m) => m.seat === q)), seat = free.find((q) => q.side === side) || free[0];
    if (!seat) return;   // shortcut: seven are as many as there is room to see, the eighth shouts from the stall
    const x = side * 4.22 + home.x;
    const m = { sn, vendor, seat, side: seat.side, t: 0, speed: 0, from: r.z - sn.z - home.z, start: x, x, v: r.effSpeed || r.speed, yaw: home.yaw, tools: [tools.R, tools.L].filter(Boolean) };
    sn.out = true;
    this.scene.add(vendor, ...m.tools);
    this.list.push(m);
  }

  _leave(m) {
    const { sn } = m, stall = sn.obj;
    stall.add(m.vendor, ...m.tools);
    m.vendor.rotation.order = 'XYZ';
    restVendor(stall);
    m.vendor.visible = false;
    for (const tool of m.tools) tool.visible = true;
    sn.out = false;
    if (sn.retired) sn.pool.release(stall);
  }

  clear() { for (const m of this.list) this._leave(m); this.list.length = 0; this.away = 0; }

  _show(m, on) { m.vendor.visible = on; for (const tool of m.tools) tool.visible = on; }

  /** @param {boolean} gone the runner is where nobody can follow: up on the roofs, or in the bike chase */
  update(dt, t, r, trail, gone, pass = (z, x) => ({ x, up: 0, duck: 0 })) {
    // Nobody keeps up with a flying carpet: they drop back, and catch up once it lands
    this.away = gone ? FAR : r.power?.jetpack ? Math.min(FAR, this.away + 7 * dt) : this.away * Math.exp(-1.1 * dt);
    const v = r.effSpeed || r.speed, street = r.worldX - r.x;
    for (const m of this.list) {
      m.t += dt;
      const { back: own, up } = comeUp(m.t, m.from, m.seat.back, m.v), back = own + this.away, on = easyAt(trail, r.z - back);
      // Off the pavement and into his file while nobody can see him
      const across = Math.min(1, up * 2.5), path = on ? on.x - street : r.x;
      const was = m.x, wasBack = m.back ?? back;
      const by = pass(r.z - back, street + path + m.seat.beside);
      m.x = m.start + (by.x - street - m.start) * across;
      m.back = back;
      m.speed = dt > 0 ? Math.max(0, v - (back - wasBack) / dt) : v;
      const kerb = 0.22 * (1 - Math.min(1, Math.max(0, across - 0.2) / 0.3));
      const yaw = dt > 0 ? Math.atan2((m.x - was) / dt, Math.max(4, m.speed)) : m.yaw;
      m.yaw += (yaw - m.yaw) * (1 - Math.exp(-14 * dt));
      m.vendor.position.set(street + m.x, kerb + Math.max(on?.y || 0, by.up) * across, r.worldZ - back);
      m.vendor.rotation.set(0.10 + 0.5 * by.duck, m.yaw, 0, 'YXZ');
      this._show(m, !gone);
      if (!gone) chaseVendor(m, dt, t, { speed: m.speed, grab: Math.max(0, 1 - m.t / 0.55), stop: 0 });
    }
  }

  /** Caught: they come round and give him a piece of their mind. `k` 0..1 brings them up. */
  gather(dt, t, k, spot, face, street) {
    const lx = spot.fz, lz = -spot.fx;
    if (this.list.some((m) => !m.a)) {
      const near = [...this.list].sort((a, b) => a.seat.back - b.seat.back);
      for (const m of near) {
        const { x, z } = m.vendor.position, dx = x - spot.stopX, dz = z - spot.stopZ;
        m.a = { x, z, beside: dx * lx + dz * lz, ahead: dx * spot.fx + dz * spot.fz };
      }
      standRound(near.map((m) => ({ side: m.side, ...m.a })), spot.blocked).forEach((to, i) => {
        const { beside, ahead } = near[i].a;   // no room up there: he stops where he is
        near[i].to = to || (ahead < -2 && !spot.blocked(beside, ahead, 0.3) ? { beside, ahead, wide: 0 } : null);
      });
    }
    for (const m of this.list) {
      const { a, to } = m, p = m.vendor.position;
      if (!to) { this._show(m, false); continue; }
      const at = onTheWay(a, to, k), wx = p.x, wz = p.z;
      p.set(spot.stopX + lx * at.beside + spot.fx * at.ahead, p.y, spot.stopZ + lz * at.beside + spot.fz * at.ahead);
      p.y += ((Math.abs(p.x - street) > KERB ? 0.22 : 0) - p.y) * (1 - Math.exp(-16 * dt));
      const go = dt > 0 ? Math.hypot(p.x - wx, p.z - wz) / dt : 0, aim = Math.atan2(face.x - p.x, face.z - p.z);
      m.yaw += Math.atan2(Math.sin(aim - m.yaw), Math.cos(aim - m.yaw)) * Math.min(1, dt * 9);
      m.vendor.rotation.set(0.06, m.yaw, 0, 'YXZ');
      this._show(m, true);
      chaseVendor(m, dt, t, { speed: go, grab: 0, stop: k >= 1 ? 1 : 0 });
    }
  }

  clearLens(near) { for (const m of this.list) if (m.vendor.visible && near(m.vendor)) this._show(m, false); }
}
