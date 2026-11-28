import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { cosmeticById } from '../game/Cosmetics.js';

// Shared, cached primitives. Two couriers exist at most (player + ghost), but
// caching keeps the ghost free and makes a cosmetic swap allocation-free.
const gc = new Map();
const keyed = (k, make) => { if (!gc.has(k)) gc.set(k, make()); return gc.get(k); };
const rbox = (w, h, d) => keyed(`r${w},${h},${d}`, () =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(0.035, Math.min(w, h, d) * 0.3)));
const cap = (r, len) => keyed(`c${r},${len}`, () => new THREE.CapsuleGeometry(r, Math.max(0.01, len), 3, 8));
const sph = (r) => keyed(`s${r}`, () => new THREE.SphereGeometry(r, 12, 8));
/** Darken a hex colour by a factor — used for jacket shadow panels. */
function mulHex(hex, k) {
  const r = Math.round(((hex >> 16) & 255) * k);
  const g = Math.round(((hex >> 8) & 255) * k);
  const b = Math.round((hex & 255) * k);
  return (r << 16) | (g << 8) | b;
}

/**
 * The lead courier, built from primitives.
 *
 * This is an honest procedural stand-in for a rigged character: layered jacket
 * shapes, a cross-body pack with a lit capsule window, an asymmetric strap and
 * an amber hood marker give it a distinct silhouette from behind at phone
 * scale. Limbs are animated by code (run cycle, lean, tuck, slide, stumble),
 * with stride length driven by speed so the feet do not skate.
 *
 * Replacing it with a skinned GLTF model later only requires matching the
 * `update(dt, state)` contract.
 */
export class Courier {
  constructor(materials, cosmeticId = 'harbor-standard', { ghost = false } = {}) {
    this.M = materials;
    this.ghost = ghost;
    this.root = new THREE.Group();
    this.phase = 0;
    this.lean = 0;
    this.state = 'idle';
    this.stateT = 0;
    this.mats = {};
    this._build(cosmeticById(cosmeticId));
    if (ghost) this._makeGhost();
  }

  _mat(color, opts = {}) {
    if (this.ghost) return this.M.ghost;
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, ...opts });
    return m;
  }

  _build(c) {
    const g = this.root;
    const P = (color, o = {}) => this._mat(color, o);
    const jacket = P(c.jacket, { roughness: 0.55, metalness: 0.02, envMapIntensity: 0.9 });
    const jacketDark = P(mulHex(c.jacket, 0.72), { roughness: 0.6, envMapIntensity: 0.7 });
    const accent = P(c.accent, {
      roughness: 0.42, metalness: 0.05, envMapIntensity: 1.0,
      emissive: this.ghost ? 0x000000 : c.accent, emissiveIntensity: this.ghost ? 0 : 0.22
    });
    const trousers = P(c.trousers, { roughness: 0.82, envMapIntensity: 0.5 });
    const trousersDark = P(mulHex(c.trousers, 0.78), { roughness: 0.85, envMapIntensity: 0.4 });
    const shoes = P(c.shoes, { roughness: 0.55, metalness: 0.05, envMapIntensity: 0.8 });
    const packM = P(c.pack, { roughness: 0.68, envMapIntensity: 0.7 });
    const skin = P(0x8d6342, { roughness: 0.85, envMapIntensity: 0.25 });
    const glove = P(mulHex(c.trousers, 0.85), { roughness: 0.78 });
    const capsuleM = this.ghost ? this.M.ghost : new THREE.MeshStandardMaterial({
      color: c.capsule, emissive: c.capsule, emissiveIntensity: 2.2, roughness: 0.2, metalness: 0.1
    });
    this.mats = { jacket, jacketDark, accent, trousers, trousersDark, shoes, packM, capsuleM, skin, glove };

    const add = (parent, geo, mat, pos, rot, scale) => {
      const m = new THREE.Mesh(geo, mat);
      if (pos) m.position.set(...pos);
      if (rot) m.rotation.set(...rot);
      if (scale) m.scale.set(...scale);
      m.castShadow = !this.ghost;
      m.receiveShadow = false;
      parent.add(m);
      return m;
    };

    // ---- skeleton ---------------------------------------------------------
    // Proportions are roughly 7.5 heads at 1.75 m. Limbs are capsules and the
    // body is bevelled, so the silhouette has no hard cube corners anywhere.
    this.hips = new THREE.Group();
    this.hips.position.y = 0.95;
    g.add(this.hips);

    this.torso = new THREE.Group();
    this.hips.add(this.torso);

    // pelvis + tapered torso: narrow waist, wider chest
    add(this.torso, rbox(0.34, 0.20, 0.25), trousersDark, [0, -0.02, 0]);
    add(this.torso, rbox(0.38, 0.26, 0.26), jacketDark, [0, 0.16, 0]);
    add(this.torso, rbox(0.44, 0.30, 0.28), jacket, [0, 0.40, 0]);
    // jacket shell over the chest, a touch proud of the body so it reads as cloth
    add(this.torso, rbox(0.47, 0.22, 0.31), jacket, [0, 0.36, 0], [0.06, 0, 0]);
    // flared hem, the main silhouette cue from behind
    add(this.torso, rbox(0.50, 0.14, 0.34), jacket, [0, 0.14, 0.01], [0.16, 0, 0]);
    add(this.torso, rbox(0.51, 0.04, 0.35), jacketDark, [0, 0.075, 0.01], [0.16, 0, 0]);

    // shoulders
    add(this.torso, sph(0.105), jacket, [-0.235, 0.50, 0]);
    add(this.torso, sph(0.105), jacket, [0.235, 0.50, 0]);
    // amber shoulder / hood marker — the readable brand mark at phone scale
    this.marker = add(this.torso, rbox(0.42, 0.075, 0.27), accent, [0, 0.555, -0.01]);
    add(this.torso, rbox(0.13, 0.08, 0.22), accent, [-0.20, 0.515, 0.02], [0, 0, 0.25]);

    // asymmetric strap across the back
    add(this.torso, rbox(0.075, 0.60, 0.05), accent, [0.07, 0.30, -0.15], [0, 0, 0.40]);
    add(this.torso, rbox(0.075, 0.46, 0.05), jacketDark, [0.05, 0.30, 0.15], [0, 0, 0.40]);

    // hood bundle
    add(this.torso, sph(0.14), jacketDark, [0, 0.58, -0.13], null, [1.15, 0.72, 0.9]);

    // ---- pack with a lit capsule window -----------------------------------
    const pack = new THREE.Group();
    pack.position.set(-0.13, 0.30, -0.19);
    pack.rotation.z = 0.14;
    this.torso.add(pack);
    add(pack, rbox(0.26, 0.32, 0.17), packM, [0, 0, 0]);
    add(pack, rbox(0.28, 0.05, 0.19), accent, [0, -0.14, 0]);
    add(pack, rbox(0.20, 0.04, 0.17), packM, [0, 0.13, 0]);
    // the capsule itself: a small bright emitter, which the bloom pass picks up
    add(pack, new THREE.CylinderGeometry(0.045, 0.045, 0.11, 10), capsuleM, [0, 0, -0.095], [Math.PI / 2, 0, 0]);
    add(pack, new THREE.TorusGeometry(0.062, 0.012, 6, 14), accent, [0, 0, -0.092]);
    this.pack = pack;

    // ---- head -------------------------------------------------------------
    this.head = new THREE.Group();
    this.head.position.y = 0.60;
    this.torso.add(this.head);
    add(this.head, new THREE.CylinderGeometry(0.055, 0.065, 0.09, 8), skin, [0, 0.02, 0]);
    add(this.head, rbox(0.185, 0.215, 0.195), skin, [0, 0.145, 0]);
    // Cap: it covers most of the skull. Bare skin on top caught the rim light
    // and read as a white helmet at phone scale.
    add(this.head, rbox(0.205, 0.145, 0.21), jacketDark, [0, 0.225, -0.005]);
    add(this.head, rbox(0.20, 0.045, 0.10), jacketDark, [0, 0.19, -0.145]);
    add(this.head, rbox(0.125, 0.035, 0.07), accent, [0, 0.225, -0.135]);
    // raised hood collar behind the neck
    add(this.head, rbox(0.26, 0.14, 0.13), jacket, [0, 0.06, -0.12], [-0.25, 0, 0]);

    // ---- limbs ------------------------------------------------------------
    const limb = (x, y, upperLen, upperR, lowerLen, lowerR, matU, matL, foot) => {
      const hip = new THREE.Group();
      hip.position.set(x, y, 0);
      const knee = new THREE.Group();
      knee.position.y = -upperLen;
      add(hip, cap(upperR, upperLen - upperR * 2), matU, [0, -upperLen / 2, 0]);
      add(knee, cap(lowerR, lowerLen - lowerR * 2), matL, [0, -lowerLen / 2, 0]);
      add(hip, sph(upperR * 1.05), matU, [0, 0, 0]);
      add(knee, sph(lowerR * 1.12), matL, [0, 0, 0]);
      if (foot) {
        add(knee, rbox(0.115, 0.07, 0.245), foot, [0, -lowerLen - 0.02, 0.045]);
        add(knee, rbox(0.105, 0.03, 0.10), foot, [0, -lowerLen - 0.052, 0.10]);
      } else {
        add(knee, rbox(0.085, 0.10, 0.09), matL, [0, -lowerLen - 0.03, 0.01]);
      }
      hip.add(knee);
      return { hip, knee };
    };
    this.legL = limb(-0.105, -0.06, 0.40, 0.077, 0.40, 0.058, trousers, trousers, shoes);
    this.legR = limb(0.105, -0.06, 0.40, 0.077, 0.40, 0.058, trousers, trousers, shoes);
    this.hips.add(this.legL.hip, this.legR.hip);
    this.armL = limb(-0.245, 0.48, 0.27, 0.055, 0.28, 0.046, jacket, glove, null);
    this.armR = limb(0.245, 0.48, 0.27, 0.055, 0.28, 0.046, jacket, glove, null);
    this.torso.add(this.armL.hip, this.armR.hip);

    // contact shadow blob keeps the runner grounded even with shadows off
    if (!this.ghost) {
      this.blob = new THREE.Mesh(
        new THREE.CircleGeometry(0.42, 20),
        new THREE.MeshBasicMaterial({ color: 0x120c06, transparent: true, opacity: 0.34, depthWrite: false })
      );
      this.blob.rotation.x = -Math.PI / 2;
      this.blob.position.y = 0.02;
      g.add(this.blob);
    }
  }

  _makeGhost() {
    this.root.traverse((o) => {
      if (o.isMesh) { o.material = this.M.ghost; o.castShadow = false; o.renderOrder = 2; }
    });
  }

  setCosmetic(id) {
    if (this.ghost) return;
    const c = cosmeticById(id);
    this.mats.jacket.color.setHex(c.jacket);
    this.mats.jacketDark.color.setHex(mulHex(c.jacket, 0.72));
    this.mats.trousersDark.color.setHex(mulHex(c.trousers, 0.78));
    this.mats.accent.color.setHex(c.accent);
    if (this.mats.accent.emissive) this.mats.accent.emissive.setHex(c.accent);
    this.mats.trousers.color.setHex(c.trousers);
    this.mats.shoes.color.setHex(c.shoes);
    this.mats.packM.color.setHex(c.pack);
    this.mats.capsuleM.color.setHex(c.capsule);
    if (this.mats.capsuleM.emissive) this.mats.capsuleM.emissive.setHex(c.capsule);
    this.mats.glove.color.setHex(mulHex(c.trousers, 0.85));
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateT = 0;
  }

  /**
   * @param {number} dt seconds
   * @param {{speed:number, mode:string, lean:number, groundY:number, y:number}} s
   */
  update(dt, s) {
    this.stateT += dt;
    const mode = s.mode || 'run';
    this.setState(mode);
    const speed = Math.max(0, s.speed || 0);
    // Stride length grows with speed; cadence follows from it, so foot contact
    // stays believable instead of the feet sliding.
    const stride = 1.5 + Math.min(1.4, speed * 0.055);
    const cadence = speed / stride;
    if (mode === 'run' || mode === 'stumble') this.phase += dt * cadence * Math.PI;
    const p = this.phase;

    // lane lean, smoothed
    this.lean += ((s.lean || 0) - this.lean) * Math.min(1, dt * 12);
    this.root.rotation.z = -this.lean * 0.3;
    this.torso.rotation.y = this.lean * 0.18;

    const L = this.legL, R = this.legR, AL = this.armL, AR = this.armR;
    const reset = () => {
      L.hip.rotation.x = R.hip.rotation.x = 0;
      L.knee.rotation.x = R.knee.rotation.x = 0;
      AL.hip.rotation.x = AR.hip.rotation.x = 0;
      AL.knee.rotation.x = AR.knee.rotation.x = 0;
      this.hips.rotation.x = 0; this.torso.rotation.x = 0; this.head.rotation.x = 0;
      this.hips.position.y = 0.95; this.torso.position.y = 0;
    };

    switch (mode) {
      case 'idle': {
        reset();
        const b = Math.sin(this.stateT * 2.2) * 0.02;
        this.hips.position.y = 0.95 + b;
        this.torso.rotation.x = 0.06;
        AL.hip.rotation.x = 0.12; AR.hip.rotation.x = -0.12;
        break;
      }
      case 'run': {
        reset();
        const swing = 0.95, kneeBend = 0.9;
        L.hip.rotation.x = Math.sin(p) * swing;
        R.hip.rotation.x = Math.sin(p + Math.PI) * swing;
        L.knee.rotation.x = -Math.max(0, Math.sin(p - 0.9)) * kneeBend;
        R.knee.rotation.x = -Math.max(0, Math.sin(p + Math.PI - 0.9)) * kneeBend;
        AL.hip.rotation.x = Math.sin(p + Math.PI) * 0.8;
        AR.hip.rotation.x = Math.sin(p) * 0.8;
        AL.knee.rotation.x = -0.6 - Math.max(0, Math.sin(p)) * 0.3;
        AR.knee.rotation.x = -0.6 - Math.max(0, Math.sin(p + Math.PI)) * 0.3;
        // vertical bob at twice stride frequency, forward pitch with speed
        this.hips.position.y = 0.95 + Math.abs(Math.sin(p)) * 0.055;
        this.torso.rotation.x = 0.16 + Math.min(0.12, speed * 0.004);
        this.head.rotation.x = -this.torso.rotation.x * 0.6;
        break;
      }
      case 'air': {
        reset();
        const t = Math.min(1, this.stateT * 3.2);
        // tuck on the way up, reach for the landing on the way down
        const falling = (s.vy ?? 0) < 0;
        const tuck = falling ? 0.5 : 1.0;
        L.hip.rotation.x = 1.15 * tuck * t; R.hip.rotation.x = 0.55 * tuck * t;
        L.knee.rotation.x = -1.5 * tuck * t; R.knee.rotation.x = -0.9 * tuck * t;
        AL.hip.rotation.x = -0.9 * t; AR.hip.rotation.x = -1.3 * t;
        AL.knee.rotation.x = -0.7; AR.knee.rotation.x = -0.4;
        this.torso.rotation.x = falling ? 0.1 : 0.26;
        break;
      }
      case 'slide': {
        reset();
        // feet-first slide: hips drop and rotate back, trailing leg extended
        this.hips.position.y = 0.42;
        this.hips.rotation.x = -0.95;
        this.torso.rotation.x = 0.5;
        L.hip.rotation.x = 1.5; L.knee.rotation.x = -0.3;
        R.hip.rotation.x = 0.7; R.knee.rotation.x = -1.4;
        AL.hip.rotation.x = -1.1; AR.hip.rotation.x = 0.5;
        this.head.rotation.x = 0.3;
        break;
      }
      case 'stumble': {
        const w = Math.sin(this.stateT * 26) * 0.16;
        this.root.rotation.z = -this.lean * 0.3 + w;
        this.torso.rotation.x = 0.42;
        this.head.rotation.x = -0.25;
        AL.hip.rotation.x = -1.4 + w; AR.hip.rotation.x = -1.0 - w;
        break;
      }
      case 'crash': {
        const t = Math.min(1, this.stateT * 2.4);
        this.hips.position.y = 0.95 - 0.55 * t;
        this.hips.rotation.x = -0.4 * t;
        this.torso.rotation.x = 1.1 * t;
        this.head.rotation.x = -0.5 * t;
        L.hip.rotation.x = 1.6 * t; R.hip.rotation.x = 0.4 * t;
        L.knee.rotation.x = -1.2 * t; R.knee.rotation.x = -0.4 * t;
        AL.hip.rotation.x = -2.0 * t; AR.hip.rotation.x = -1.4 * t;
        break;
      }
      case 'glance': {
        // route-choice glance: head and shoulders turn toward the chosen side
        const dir = Math.sign(s.lean || 1) || 1;
        this.head.rotation.y = dir * 0.5 * Math.min(1, this.stateT * 5);
        this.torso.rotation.y = dir * 0.2;
        L.hip.rotation.x = Math.sin(p) * 0.9;
        R.hip.rotation.x = Math.sin(p + Math.PI) * 0.9;
        break;
      }
      case 'pose': {
        reset();
        this.torso.rotation.x = -0.06;
        AL.hip.rotation.x = -0.4; AR.hip.rotation.x = 0.2;
        this.hips.position.y = 0.95 + Math.sin(this.stateT * 2) * 0.02;
        this.head.rotation.y = Math.sin(this.stateT * 0.8) * 0.12;
        break;
      }
      default: reset();
    }

    if (this.blob) {
      const air = Math.max(0, (s.y || 0) - (s.groundY || 0));
      this.blob.position.y = 0.015 - (s.y || 0);
      this.blob.material.opacity = Math.max(0.05, 0.3 - air * 0.12);
      this.blob.scale.setScalar(Math.max(0.5, 1 - air * 0.12));
    }
  }

  dispose() {
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
        if (o.material && o.material !== this.M.ghost) o.material.dispose?.();
      }
    });
  }
}
