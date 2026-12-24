import * as THREE from 'three';
import { buildPatang } from './Patang.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { const k = clamp01(v); return k * k * (3 - 2 * k); };

/** Beats of the trap, in seconds of game time. */
export const TRAP = { hit: 0.4, lift: 0.75, away: 2.1, end: 3.6 };

/** Game speed while it plays: slow for the throw and the catch, then back to full. */
export const trapPace = (t) => 0.42 + 0.58 * smooth((t - 0.5) / 0.45);

/**
 * Where the caught officer is, measured from the runner: metres ahead, to the
 * side and up. `from.v` is the runner's speed: he takes a moment to be swept up to it,
 * is reeled in to where the camera sees him, above the traffic, then flown away.
 * `clock` keeps running while `t` waits for a clear sky; `duck` 1 pulls him down to pass under a gate.
 */
export function trapPath(t, from, { clock = t, duck = 0 } = {}) {
  const u = Math.max(0, t - TRAP.hit), lag = Math.min((from.v || 0) * 0.15, from.ahead * 0.4), base = from.ahead - (lag && lag * (1 - Math.exp(-from.v * u / lag)));
  const near = smooth(u), away = clamp01((t - TRAP.away) / (TRAP.end - TRAP.away));
  return {
    ahead: base + (8 - base) * near + 45 * away * away,
    side: from.side + (from.out * 2.7 - from.side) * near + Math.sin(clock * 5) * 0.35 * smooth((t - TRAP.lift) / 0.4),
    up: 3.4 * smooth((t - TRAP.hit - 0.08) / 0.75) * (1 - 0.88 * duck) + 30 * away ** 1.5
  };
}

/** The kite, its string and the small kites that go up with it. Built once, then reused. */
export class KiteTrap {
  constructor(scene) {
    this.root = new THREE.Group();
    this.kite = buildPatang(1, 'rani');
    const gold = new THREE.MeshBasicMaterial({ color: 0xffe27a });
    this.string = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 5), gold);
    this.coils = [0, 1, 2, 3].map(() => new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.016, 5, 20), gold));
    this.flock = ['shahi', 'firoza', 'sabz', 'rani', 'shahi', 'firoza', 'sabz', 'rani'].map((p) => buildPatang(0.62, p));
    this.root.add(this.kite, this.string, ...this.coils, ...this.flock);
    this.root.visible = false;
    scene.add(this.root);
  }

  hide() { this.root.visible = false; }

  _stretch(a, b) {
    this.string.position.copy(a).add(b).multiplyScalar(0.5);
    this.string.scale.y = Math.max(0.01, a.distanceTo(b));
    this.string.quaternion.setFromUnitVectors(UP, DIR.copy(b).sub(a).normalize());
  }

  /** @param {(ahead: number, side: number, up: number) => THREE.Vector3} at runner's frame to world */
  update(t, yaw, hand, man, at, { clock = t, duck = 0 } = {}) {
    this.root.visible = true;
    const caught = t >= TRAP.hit, chest = man.clone().setY(man.y + 1.05);
    if (caught) {
      const grow = clamp01((t - TRAP.hit) / 0.5), size = (1 - 0.5 * duck) * (0.7 + 0.9 * (1 - (1 - grow) ** 3) * (1 + 0.18 * Math.sin(grow * Math.PI)));
      const rise = smooth((t - TRAP.hit) / 0.4), after = clock - TRAP.hit;   // off his chest and up over his head
      this.kite.position.copy(chest).y += (0.85 - 0.35 * duck + size * 1.25) * rise;
      this.kite.scale.setScalar(size);
      this.kite.rotation.set(0.5 - 0.25 * rise, yaw + Math.PI, Math.sin(after * 6) * 0.13);
      this._stretch(chest, this.kite.position);
    } else {
      const k = smooth(t / TRAP.hit);
      this.kite.position.lerpVectors(hand, chest, k).y += Math.sin(k * Math.PI) * 1.4;
      this.kite.scale.setScalar(0.4 + 0.3 * k);
      this.kite.rotation.set(0.5, yaw + Math.PI, k * Math.PI * 4);
      this._stretch(hand, this.kite.position);
    }
    const wrap = clamp01((t - TRAP.hit) / 0.3);
    this.coils.forEach((c, i) => {
      c.visible = caught;
      c.position.copy(man).y += 0.72 + i * 0.16;
      c.rotation.set(Math.PI / 2 + Math.sin(i * 2.1) * 0.16, 0, t * 9 * (1 - wrap));
      c.scale.setScalar(2.4 - 1.4 * wrap);
    });
    this.flock.forEach((k, i) => {
      const u = t - TRAP.away - i * 0.07, s = i % 2 ? 1 : -1;
      k.visible = u > 0;
      if (!k.visible) return;
      k.position.copy(at(14 + i * 2.4 + u * 5, s * (4.6 + (i % 3) * 0.9) + Math.sin(u * 4 + i) * 0.5, 0.6 + u * (4.6 + (i % 3)) + u * u * 1.5));
      k.scale.setScalar(Math.min(1, u * 4));
      k.rotation.set(0.3, yaw + Math.PI, Math.sin(u * 5 + i) * 0.3);
    });
  }
}
const UP = new THREE.Vector3(0, 1, 0), DIR = new THREE.Vector3();
